import { promises as fs, constants, type Stats } from 'fs';
import { dirname, join, resolve } from 'path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import type { Token, TokenStore } from '../types';

const MAX_TOKEN_BYTES = 512_000;
const MAX_ENVELOPE_BYTES = 1_000_000;

interface EncryptedToken {
  version: 1;
  algorithm: 'aes-256-gcm';
  iv: string;
  authTag: string;
  ciphertext: string;
}

// A record name must be a single canonical SHA-256 leaf, never a path.
function sanitizeTokenFilename(key: string): string {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(key)) {
    throw new Error('Invalid token-store key');
  }
  const digest = createHash('sha256').update(key, 'utf8').digest('hex');
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid token-store filename');
  return `${digest}.json`;
}


export class FileTokenStore implements TokenStore {
  constructor(
    private baseDir = process.env.TOKEN_DIR || '.tokens',
    private encodedEncryptionKey = process.env.TOKEN_ENCRYPTION_KEY
  ) {}

  private encryptionKey(): Buffer {
    if (!this.encodedEncryptionKey) {
      throw new Error('TOKEN_ENCRYPTION_KEY is required for file token storage');
    }
    const key = Buffer.from(this.encodedEncryptionKey, 'base64');
    if (key.length !== 32 || key.toString('base64') !== this.encodedEncryptionKey) {
      throw new Error('TOKEN_ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key');
    }
    return key;
  }

  private encrypt(token: Token): EncryptedToken {
    const json = JSON.stringify(token);
    if (Buffer.byteLength(json, 'utf8') > MAX_TOKEN_BYTES) throw new Error('Token exceeds supported size');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey(), iv, {
      authTagLength: 16
    });
    const ciphertext = Buffer.concat([
      cipher.update(json, 'utf8'),
      cipher.final()
    ]);
    return {
      version: 1,
      algorithm: 'aes-256-gcm',
      iv: iv.toString('base64'),
      authTag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64')
    };
  }

  private decrypt(envelope: EncryptedToken): Token {
    if (envelope.version !== 1 || envelope.algorithm !== 'aes-256-gcm') {
      throw new Error('Unsupported token-store encryption format');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey(),
      Buffer.from(envelope.iv, 'base64'),
      { authTagLength: 16 }
    );
    decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final()
    ]);
    return JSON.parse(plaintext.toString('utf8')) as Token;
  }

  private fileFor(key: string) {
    const root = resolve(this.baseDir);
    const file = join(root, sanitizeTokenFilename(key));
    if (dirname(file) !== root) throw new Error('Token path escapes store');
    return file;
  }

  // The configured store may be nested, but must not redirect through a link.
  // On POSIX, a shared-writable or differently owned store is not a safe boundary.
  private async checkedRoot(create: boolean): Promise<Stats | null> {
    const root = resolve(this.baseDir);
    // Inspect the complete chain from the filesystem root before touching the
    // configured store. A private leaf in a shared-writable ancestor may be
    // replaced by another user. Owner-controlled sticky parents (e.g. /tmp)
    // remain supported because their entries cannot be replaced by others.
    const ancestors: string[] = [];
    for (let ancestor = root; ; ancestor = dirname(ancestor)) {
      ancestors.unshift(ancestor);
      if (dirname(ancestor) === ancestor) break;
    }
    for (const ancestor of ancestors) {
      let st: Stats;
      try { st = await fs.lstat(ancestor); }
      catch (e: any) {
        if (e?.code !== 'ENOENT') throw e;
        if (!create) return null;
        await fs.mkdir(root, { recursive: true, mode: 0o700 });
        return this.checkedRoot(false);
      }
      if (!st.isDirectory() || st.isSymbolicLink() || resolve(await fs.realpath(ancestor)) !== ancestor) {
        throw new Error('Unsafe token-store directory');
      }
      if (process.platform !== 'win32') {
        const own = !process.getuid || st.uid === process.getuid();
        if (ancestor === root) {
          if (!own || (st.mode & 0o022) !== 0) throw new Error('Unsafe token-store directory permissions');
        } else if (!(own || st.uid === 0) || ((st.mode & 0o022) !== 0 && (st.mode & 0o1000) === 0)) {
          throw new Error('Unsafe token-store directory permissions');
        }
      }
      if (ancestor === root) return st;
    }
    return null;
  }

  private async checkFile(file: string): Promise<Stats | null> {
    try {
      const st = await fs.lstat(file);
      if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 ||
          (process.getuid && st.uid !== process.getuid()) ||
          (process.platform !== 'win32' && (st.mode & 0o077) !== 0)) {
        throw new Error('Unsafe token-store file');
      }
      return st;
    } catch (e: any) {
      if (e?.code === 'ENOENT') return null;
      throw e;
    }
  }

  private async verifyRoot(previous: Stats): Promise<void> {
    const current = await this.checkedRoot(false);
    if (!current || current.dev !== previous.dev || current.ino !== previous.ino) {
      throw new Error('Token-store directory changed');
    }
  }

  async save(key: string, token: Token): Promise<void> {
    const file = this.fileFor(key);
    const encoded = JSON.stringify(this.encrypt(token));
    if (Buffer.byteLength(encoded, 'utf8') > MAX_ENVELOPE_BYTES) throw new Error('Token record exceeds supported size');
    const root = await this.checkedRoot(true);
    if (!root) throw new Error('Token-store directory unavailable');
    await this.checkFile(file);
    const temporary = this.fileFor(randomBytes(16).toString('hex')) + '.tmp';
    const handle = await fs.open(temporary, 'wx', 0o600);
    try {
      try {
        await handle.writeFile(encoded, 'utf8');
        await handle.sync();
        const st = await handle.stat();
        const entry = await this.checkFile(temporary);
        if (!entry || st.dev !== entry.dev || st.ino !== entry.ino) {
          throw new Error('Token-store temporary file changed');
        }
        await this.verifyRoot(root);
      } finally {
        await handle.close();
      }
      // Rename replaces the directory entry, never truncates a linked target.
      await this.checkFile(file);
      await this.verifyRoot(root);
      await fs.rename(temporary, file);
    } finally {
      // Do not perform cleanup through a changed directory.
      await this.verifyRoot(root);
      await fs.unlink(temporary).catch(e => { if (e?.code !== 'ENOENT') throw e; });
    }
  }

  async load(key: string): Promise<Token | null> {
    const file = this.fileFor(key);
    const root = await this.checkedRoot(false);
    if (!root) return null;
    const entry = await this.checkFile(file);
    if (!entry) return null;
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    try {
      const st = await handle.stat();
      const current = await this.checkFile(file);
      if (!st.isFile() || st.nlink !== 1 || !current ||
          entry.dev !== st.dev || entry.ino !== st.ino ||
          current.dev !== st.dev || current.ino !== st.ino) {
        throw new Error('Token-store file changed');
      }
      await this.verifyRoot(root);
      if (st.size > MAX_ENVELOPE_BYTES) throw new Error('Token record exceeds supported size');
      // A verified file can still grow. Never allocate/read beyond the cap.
      const buffer = Buffer.alloc(MAX_ENVELOPE_BYTES + 1);
      let length = 0;
      for (;;) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
        if (bytesRead === 0) break;
        length += bytesRead;
        if (length > MAX_ENVELOPE_BYTES) throw new Error('Token record exceeds supported size');
      }
      const data = buffer.subarray(0, length).toString('utf8');
      return this.decrypt(JSON.parse(data) as EncryptedToken);
    } finally {
      await handle.close();
    }
  }

  async delete(key: string): Promise<void> {
    const file = this.fileFor(key);
    const root = await this.checkedRoot(false);
    if (!root || !(await this.checkFile(file))) return;
    await this.verifyRoot(root);
    try {
      await fs.unlink(file);
    } catch (e: any) {
      if (e?.code !== 'ENOENT') throw e;
    }
  }
}
