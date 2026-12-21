import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

export function readRepositoryFile(root, filePath) {
  if (typeof filePath !== 'string' || path.isAbsolute(filePath) || path.win32.isAbsolute(filePath)) {
    throw new Error('Template path escapes repository');
  }
  const absolute = path.resolve(root, filePath);
  const relative = path.relative(root, absolute);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Template path escapes repository');
  }
  const fd = fs.openSync(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync(absolute);
    if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1
        || opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync(absolute) !== absolute) {
      throw new Error('Unsafe opened repository file');
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}


/**
 * One canonical identity per catalog entry; basename IDs preserve existing favorites.
 * @returns {Array<{id: string, title: string, description: string, path: string, tags: string[], methodology: string, content: string}>}
 */
export function loadSiteTemplates(root = repositoryRoot) {
  root = fs.realpathSync(root);
  const catalog = JSON.parse(readRepositoryFile(root, 'templates/templates.json'));
  const ids = new Set();
  return catalog.templates.map(entry => {
    const filePath = entry.canonical_path || entry.path;
    if (path.extname(filePath) !== '.md') throw new Error(`Unsupported site template: ${filePath}`);
    const content = readRepositoryFile(root, filePath);
    if (/^\s*\*{0,2}Canonical location:?\*{0,2}\s*\[/im.test(content)) {
      throw new Error(`Catalog selects a legacy pointer: ${filePath}`);
    }
    const id = path.basename(filePath, '.md');
    if (ids.has(id)) throw new Error(`Duplicate site template ID: ${id}`);
    ids.add(id);
    return {
      id,
      title: entry.title || id,
      description: entry.description || 'No description available.',
      path: filePath,
      tags: entry.tags || [],
      methodology: entry.methodology || 'universal',
      content
    };
  });
}
