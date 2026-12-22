import fs from 'fs';
import path from 'path';

const MAX_TEMPLATE_BYTES = 2_000_000;

/** Template display names never determine a directory or absolute pathname. */
export function templateIdFromName(name: string): string {
  const id = name.trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(id) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)) {
    throw new Error('Template names must produce a 1–100 character ID using letters, digits, hyphens or underscores');
  }
  return id;
}

function checkedDirectory(directory: string): { root: string; stat: fs.Stats } {
  const root = path.resolve(directory);
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(root) !== root) {
    throw new Error('Unsafe template directory');
  }
  return { root, stat };
}

function checkedName(name: string): string {
  if (!name.endsWith('.json') || name.length > 255 || /[\\/:\x00-\x1f]/.test(name) ||
      name === '.json' || path.basename(name) !== name) {
    throw new Error('Invalid template filename');
  }
  return name;
}

export function listTemplateFiles(directory: string): string[] {
  return fs.readdirSync(checkedDirectory(directory).root, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => checkedName(entry.name));
}

export function readTemplateFile(directory: string, name: string): string {
  const { root, stat: rootStat } = checkedDirectory(directory);
  const file = path.join(root, checkedName(name));
  // Open without a separate leaf check, then verify that the descriptor
  // refers to the current regular, unlinked entry in the same directory.
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    // Use the metadata from the checked directory itself instead of
    // a second, potentially link-following stat. Check the descriptor last,
    // immediately before reading the bounded bytes.
    const current = fs.lstatSync(file);
    const { stat: currentRoot } = checkedDirectory(directory);
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1 || current.isSymbolicLink() ||
        current.dev !== opened.dev || current.ino !== opened.ino ||
        currentRoot.dev !== rootStat.dev || currentRoot.ino !== rootStat.ino) {
      throw new Error('Template file changed');
    }
    if (opened.size > MAX_TEMPLATE_BYTES) throw new Error('Template exceeds supported size');
    const content = Buffer.alloc(MAX_TEMPLATE_BYTES + 1);
    let offset = 0;
    while (offset < content.length) {
      const count = fs.readSync(fd, content, offset, content.length - offset, null);
      if (!count) break;
      offset += count;
    }
    if (offset > MAX_TEMPLATE_BYTES) throw new Error('Template exceeds supported size');
    return content.toString('utf8', 0, offset);
  } finally {
    fs.closeSync(fd);
  }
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
  const file = path.join(checkedDirectory(root).root, checkedName(`${id}.json`));
  // Existing templates and links are never silently replaced.
  fs.writeFileSync(file, json, { encoding: 'utf8', flag: 'wx', mode: 0o644 });
  return file;
}
