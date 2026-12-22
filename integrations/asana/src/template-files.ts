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

// Read and create must use the same checked descriptor boundary. In
// particular, never write the template contents through an unchecked path.
function accessTemplateFile(
  directory: string, name: string, json?: string
): string {
  const root = checkedDirectory(directory);
  const rootStat = fs.statSync(root);
  const file = path.join(root, checkedName(name));
  const flags = json === undefined
    ? fs.constants.O_RDONLY
    : fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL;
  const fd = fs.openSync(file, flags | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0), 0o644);
  try {
    // Apply the same identity check before and after descriptor operations.
    // Checking only the leaf or only the parent does not establish containment.
    function verifyOpenedEntry() {
      const opened = fs.fstatSync(fd);
      const current = fs.lstatSync(file);
      const currentRoot = fs.statSync(checkedDirectory(directory));
      if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.isSymbolicLink() ||
          current.nlink !== 1 || current.dev !== opened.dev || current.ino !== opened.ino ||
          currentRoot.dev !== rootStat.dev || currentRoot.ino !== rootStat.ino) {
        throw new Error('Template file changed');
      }
      return opened;
    }
    const opened = verifyOpenedEntry();
    if (json === undefined) {
      if (opened.size > 16 * 1024 * 1024) throw new Error('Template file exceeds 16 MiB');
      const bytes = Buffer.alloc(opened.size);
      for (let offset = 0; offset < bytes.length;) {
        const count = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
        if (count <= 0) throw new Error('Template file changed');
        offset += count;
      }
      const text = bytes.toString('utf8');
      const after = verifyOpenedEntry();
      if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs) {
        throw new Error('Template file changed');
      }
      return text;
    }
    // Write to the already verified descriptor, never reopen by pathname.
    // Explicitly account for short writes, and refuse to report success if the
    // opened inode or directory entry changed during the write.
    const bytes = Buffer.from(json, 'utf8');
    for (let offset = 0; offset < bytes.length;) {
      const count = fs.writeSync(fd, bytes, offset, bytes.length - offset, null);
      if (count <= 0) throw new Error('Template file write made no progress');
      offset += count;
    }
    const after = verifyOpenedEntry();
    if (after.size !== bytes.length) throw new Error('Template file changed');
    return file;
  } finally {
    fs.closeSync(fd);
  }
}

export function readTemplateFile(directory: string, name: string): string {
  return accessTemplateFile(directory, name);
}

export function writeNewTemplate(directory: string, id: string, json: string): string {
  if (templateIdFromName(id) !== id) throw new Error('Invalid template ID');
  // The CLI uses its fixed examples/templates directory; create only that
  // final directory when its real parent is available.
  const root = path.resolve(directory);
  if (!fs.existsSync(root)) {
    checkedDirectory(path.dirname(root));
    fs.mkdirSync(root);
  }
  // Refuse existing entries. Check the identity of the newly opened file
  // and its directory before writing any template content.
  return accessTemplateFile(root, `${id}.json`, json);
}
