import fs from 'fs';
import path from 'path';

/** Template display names never determine a directory or absolute pathname. */
export function templateIdFromName(name: string): string {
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

function checkedDirectory(directory: string): string {
  const root = path.resolve(directory);
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(root) !== root) {
    throw new Error('Unsafe template directory');
  }
  return root;
}

function checkedName(name: string): string {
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

  constructor(directory: string) {
    this.root = checkedDirectory(directory);
    this.identity = this.inspect();
  }

  private inspect(): fs.Stats {
    const stat = fs.lstatSync(this.root);
    if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(this.root) !== this.root) {
      throw new Error('Unsafe template directory');
    }
    return stat;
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
        if (entry.isFile() && entry.name.endsWith('.json')) names.push(checkedName(entry.name));
      }
    } finally { dir.closeSync(); }
    this.checkIdentity();
    this.listed = names.sort();
    return this.listed.slice();
  }

  async read(name: string): Promise<string> {
    checkedName(name);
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
}

export function listTemplateFiles(directory: string): string[] {
  return new TemplateDirectory(directory).list();
}

export async function readTemplateFile(directory: string, name: string): Promise<string> {
  return new TemplateDirectory(directory).read(name);
}

export function writeNewTemplate(directory: string, id: string, json: string): string {
  if (templateIdFromName(id) !== id) throw new Error('Invalid template ID');
  if (Buffer.byteLength(json, 'utf8') > MAX_TEMPLATE_BYTES) throw new Error('Template exceeds supported size');
  // The CLI uses its fixed examples/templates directory; create only that
  // final directory when its real parent is available.
  const root = path.resolve(directory);
  if (!fs.existsSync(root)) {
    checkedDirectory(path.dirname(root));
    fs.mkdirSync(root);
  }
  const file = path.join(checkedDirectory(root), checkedName(`${id}.json`));
  // Existing templates and links are never silently replaced.
  fs.writeFileSync(file, json, { encoding: 'utf8', flag: 'wx', mode: 0o644 });
  return file;
}
