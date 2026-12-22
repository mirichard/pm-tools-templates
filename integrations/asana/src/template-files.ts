import fs from 'fs';
import path from 'path';
import type { FileHandle } from 'fs/promises';

export const MAX_TEMPLATE_BYTES = 2_000_000;

/** Template display names never determine a directory or absolute pathname. */
export function templateIdFromName(name: string): string {
  const id = name.trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(id) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)) {
    throw new Error('Template names must produce a 1–100 character ID using letters, digits, hyphens or underscores');
  }
  return id;
}

function checkedDirectory(directory: string): string {
  const root = path.resolve(directory);
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(root) !== root) {
    throw new Error('Unsafe template directory');
  }
  return root;
}

function checkedName(name: string): string {
  if (!name.endsWith('.json') || name.length > 255 || /[\\/:\x00-\x1f]/.test(name) ||
      name === '.json' || path.basename(name) !== name) {
    throw new Error('Invalid template filename');
  }
  return name;
}

export function listTemplateFiles(directory: string): string[] {
  return fs.readdirSync(checkedDirectory(directory), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => checkedName(entry.name));
}

// A pathname is never accepted by this byte-reader. Only an already verified
// descriptor and its expected inode are accepted; recheck the opened object
// immediately before reading, including link count and current size.
async function readVerifiedTemplateDescriptor(handle: FileHandle, expected: fs.Stats): Promise<string> {
  const opened = await handle.stat();
  if (!opened.isFile() || opened.nlink !== 1 ||
      opened.dev !== expected.dev || opened.ino !== expected.ino) {
    throw new Error('Template file changed');
  }
  if (opened.size > MAX_TEMPLATE_BYTES) throw new Error('Template file exceeds supported size');
  // Bound the actual descriptor read, including growth after fstat.
  const buffer = Buffer.alloc(MAX_TEMPLATE_BYTES + 1);
  let length = 0;
  for (;;) {
    const { bytesRead: count } = await handle.read(buffer, length, buffer.length - length, null);
    if (count === 0) break;
    length += count;
    if (length > MAX_TEMPLATE_BYTES) throw new Error('Template file exceeds supported size');
  }
  return buffer.subarray(0, length).toString('utf8');
}

export async function readTemplateFile(directory: string, name: string): Promise<string> {
  const root = checkedDirectory(directory);
  const rootStat = fs.statSync(root);
  const file = path.join(root, checkedName(name));
  // Open without a separate leaf check, then verify that the descriptor
  // refers to the current regular, unlinked entry in the same directory.
  const handle = await fs.promises.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = await handle.stat();
    const current = fs.lstatSync(file);
    const currentRoot = fs.statSync(checkedDirectory(directory));
    if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.isSymbolicLink() ||
        current.dev !== opened.dev || current.ino !== opened.ino ||
        currentRoot.dev !== rootStat.dev || currentRoot.ino !== rootStat.ino) {
      throw new Error('Template file changed');
    }
    return await readVerifiedTemplateDescriptor(handle, opened);
  } finally {
    await handle.close();
  }
}

export function writeNewTemplate(directory: string, id: string, json: string): string {
  if (Buffer.byteLength(json, 'utf8') > MAX_TEMPLATE_BYTES) throw new Error('Template exceeds supported size');
  if (templateIdFromName(id) !== id) throw new Error('Invalid template ID');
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
