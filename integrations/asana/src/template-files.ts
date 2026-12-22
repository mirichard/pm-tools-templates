import fs from 'fs';
import path from 'path';

/** Template display names never determine a directory or absolute pathname. */
export function templateIdFromName(name: string): string {
  if (typeof name !== 'string') throw new Error('Template name must be text');
  const id = name.trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(id) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)) {
    throw new Error('Template names must produce a 1–100 character ID using letters, digits, hyphens or underscores');
  }
  return id;
}

const MAX_TEMPLATE_BYTES = 2_000_000;
const MAX_DIRECTORY_ENTRIES = 10_000;
const MAX_SESSION_BYTES = 64_000_000;

function sanitizeTemplateDirectoryInput(directory: string): string {
  if (typeof directory !== 'string' || !directory || directory.includes('\0')) {
    throw new Error('Unsafe template directory');
  }
  return directory;
}

function sanitizeTemplateFilename(name: string): string {
  if (!name.endsWith('.json') || Buffer.byteLength(name, 'utf8') > 255 ||
      /[\\/:\x00-\x1f<>"|?*]/.test(name) || name === '.json' || path.basename(name) !== name ||
      /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[ .]|$)/i.test(name)) {
    throw new Error('Invalid template filename');
  }
  return name;
}

function sameFile(a: fs.Stats, b: fs.Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

// A directory capability holds the identity of the application-selected root.
// User selections can identify existing entries, but never compose a pathname.
export class TemplateDirectory {
  private readonly root: string;
  private readonly identity: fs.Stats;
  private listed: string[] | undefined;
  private bytesRead = 0;

  constructor(directory: string, create = false) {
    this.root = path.resolve(sanitizeTemplateDirectoryInput(directory));
    if (create) this.ensureDirectory();
    this.identity = this.inspect();
  }

  // Inspect each ancestor before descending instead of following an
  // untrusted intermediate directory and checking the final realpath later.
  private inspect(): fs.Stats {
    const ancestors: string[] = [];
    for (let current = this.root;; current = path.dirname(current)) {
      ancestors.unshift(current);
      if (path.dirname(current) === current) break;
    }
    for (const current of ancestors) {
      const stat = fs.lstatSync(current);
      if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(current) !== current) {
        throw new Error('Unsafe template directory');
      }
      if (current === this.root) return stat;
    }
    throw new Error('Unsafe template directory');
  }

  private ensureDirectory(): void {
    try { this.inspect(); return; }
    catch (error: any) { if (error?.code !== 'ENOENT') throw error; }
    // Only create the leaf directory under a verified real parent.
    const parent = new TemplateDirectory(path.dirname(this.root));
    parent.checkIdentity();
    fs.mkdirSync(this.root);
    parent.checkIdentity();
  }

  private checkIdentity(): void {
    if (!sameFile(this.identity, this.inspect())) throw new Error('Template directory changed');
  }

  list(): string[] {
    this.checkIdentity();
    const names: string[] = [];
    const dir = fs.opendirSync(this.root);
    try {
      let count = 0;
      for (;;) {
        const entry = dir.readSync();
        if (entry === null) break;
        if (++count > MAX_DIRECTORY_ENTRIES) throw new Error('Template directory exceeds supported entry count');
        if (entry.isFile() && entry.name.endsWith('.json')) names.push(sanitizeTemplateFilename(entry.name));
      }
    } finally { dir.closeSync(); }
    this.checkIdentity();
    this.listed = names.sort();
    return this.listed.slice();
  }

  async read(name: string): Promise<string> {
    sanitizeTemplateFilename(name);
    let selected: string | undefined;
    for (const existing of this.listed ?? this.list()) {
      if (existing === name) { selected = existing; break; }
    }
    if (selected === undefined) throw new Error('Template file is not an eligible directory entry');
    const file = path.join(this.root, selected);
    this.checkIdentity();
    // A typed FileHandle represents an open filesystem capability, not a
    // second filename. Apply the same inode/link checks before and after I/O.
    const handle = await fs.promises.open(file, fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    try {
      const current = fs.lstatSync(file);
      this.checkIdentity();
      const opened = await handle.stat();
      if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() ||
          current.nlink !== 1 || current.isSymbolicLink() || !sameFile(current, opened)) {
        throw new Error('Template file changed');
      }
      if (opened.size > MAX_TEMPLATE_BYTES) throw new Error('Template exceeds supported size');
      const remaining = Math.min(MAX_TEMPLATE_BYTES, MAX_SESSION_BYTES - this.bytesRead);
      if (opened.size > remaining) throw new Error('Template session exceeds supported byte budget');
      const content = Buffer.alloc(remaining + 1);
      let length = 0;
      while (length < content.length) {
        const { bytesRead } = await handle.read(content, length, content.length - length, null);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      if (length > remaining) throw new Error('Template exceeds supported size or session byte budget');
      const finalEntry = fs.lstatSync(file);
      this.checkIdentity();
      const final = await handle.stat();
      if (!finalEntry.isFile() || finalEntry.nlink !== 1 || !final.isFile() || final.nlink !== 1 ||
          !sameFile(finalEntry, final) || !sameFile(opened, final) || final.size !== length ||
          final.size !== opened.size || final.mtimeMs !== opened.mtimeMs || final.ctimeMs !== opened.ctimeMs) {
        throw new Error('Template file changed during read');
      }
      this.bytesRead += length;
      return content.toString('utf8', 0, length);
    } finally { await handle.close(); }
  }

  writeNew(id: string, json: string): string {
    if (templateIdFromName(id) !== id) throw new Error('Invalid template ID');
    if (typeof json !== 'string' || Buffer.byteLength(json, 'utf8') > MAX_TEMPLATE_BYTES) {
      throw new Error('Template exceeds supported size');
    }
    return new NewTemplateFile(this.root, id, () => this.checkIdentity()).write(json);
  }
}

// A creation capability holds one validated leaf under the directory whose
// identity was pinned by TemplateDirectory. Descriptor operations receive
// document content only; no path or new destination can be supplied later.
class NewTemplateFile {
  private readonly file: string;

  constructor(root: string, id: string, private readonly checkDirectoryIdentity: () => void) {
    if (templateIdFromName(id) !== id) throw new Error('Invalid template ID');
    const filename = sanitizeTemplateFilename(`${id}.json`);
    const canonicalRoot = path.resolve(sanitizeTemplateDirectoryInput(root));
    if (canonicalRoot !== root) throw new Error('Unsafe template directory');
    this.file = path.join(canonicalRoot, filename);
    if (path.dirname(this.file) !== canonicalRoot) throw new Error('Unsafe template filename');
    this.checkDirectoryIdentity();
  }

  write(json: string): string {
    if (typeof json !== 'string' || Buffer.byteLength(json, 'utf8') > MAX_TEMPLATE_BYTES) {
      throw new Error('Template exceeds supported size');
    }
    this.checkDirectoryIdentity();

    // Exclusive creation never overwrites an existing template. Verify the
    // parent and the new descriptor before committing any bytes; a directory
    // replaced while opening must not redirect template contents elsewhere.
    const descriptor = fs.openSync(this.file, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL |
      (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0), 0o644);
    let opened: fs.Stats | undefined;
    try {
      opened = fs.fstatSync(descriptor);
      const verify = () => {
        this.checkDirectoryIdentity();
        const entry = fs.lstatSync(this.file);
        const current = fs.fstatSync(descriptor);
        if (!opened || !entry.isFile() || !current.isFile() || entry.nlink !== 1 || current.nlink !== 1 ||
            !sameFile(entry, current) || !sameFile(opened, current)) {
          throw new Error('Template file changed');
        }
      };
      verify();
      fs.writeFileSync(descriptor, json, { encoding: 'utf8' });
      fs.fsyncSync(descriptor);
      verify();
      return this.file;
    } catch (error) {
      // Clean up only our own exclusive creation in the unchanged directory.
      if (opened) {
        try {
          this.checkDirectoryIdentity();
          const current = fs.lstatSync(this.file);
          if (current.isFile() && current.nlink === 1 && sameFile(current, opened)) fs.unlinkSync(this.file);
        } catch (_) { /* never unlink through changed or inaccessible directory */ }
      }
      throw error;
    } finally { fs.closeSync(descriptor); }
  }

}

export function listTemplateFiles(directory: string): string[] {
  return new TemplateDirectory(directory).list();
}

export async function readTemplateFile(directory: string, name: string): Promise<string> {
  return new TemplateDirectory(directory).read(name);
}

export function writeNewTemplate(directory: string, id: string, json: string): string {
  // Validate the request before creating even the output directory.
  if (templateIdFromName(id) !== id) throw new Error('Invalid template ID');
  if (typeof json !== 'string' || Buffer.byteLength(json, 'utf8') > MAX_TEMPLATE_BYTES) {
    throw new Error('Template exceeds supported size');
  }
  return new TemplateDirectory(directory, true).writeNew(id, json);
}
