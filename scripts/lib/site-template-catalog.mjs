import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

// Both the site and repository catalog tools must enforce the same
// lexical and physical repository boundary before using a file.
export function repositoryFilePath(root, filePath) {
  if (typeof filePath !== 'string' || !filePath || filePath.includes('\0') ||
      filePath.includes('\\') || path.isAbsolute(filePath) || path.win32.isAbsolute(filePath) ||
      /^[A-Za-z]:/.test(filePath) || filePath.split('/').includes('..')) {
    throw new Error('Template path escapes repository');
  }
  const absolute = path.resolve(root, filePath);
  const relative = path.relative(root, absolute);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Template path escapes repository');
  }
  return absolute;
}

export function inspectRepositoryFile(root, filePath) {
  const absolute = repositoryFilePath(root, filePath);
  const current = fs.lstatSync(absolute);
  if (!current.isFile() || current.nlink !== 1 || fs.realpathSync(absolute) !== absolute) {
    throw new Error('Unsafe repository file');
  }
  return { absolute, stat: current };
}

export function readRepositoryFileSnapshot(root, filePath, { maxBytes = Infinity } = {}) {
  const absolute = repositoryFilePath(root, filePath);
  const fd = fs.openSync(absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(fd);
    const { stat: current } = inspectRepositoryFile(root, filePath);
    if (!opened.isFile() || opened.nlink !== 1 ||
        opened.dev !== current.dev || opened.ino !== current.ino) {
      throw new Error('Unsafe opened repository file');
    }
    let text;
    if (maxBytes !== Infinity) {
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || opened.size > maxBytes) {
        throw new Error('Repository resource exceeds size limit');
      }
      // Bound local HTTP reads, even if an opened file grows during the read.
      const bytes = Buffer.alloc(opened.size + 1);
      let length = 0;
      while (length < bytes.length) {
        const count = fs.readSync(fd, bytes, length, bytes.length - length, null);
        if (!count) break;
        length += count;
      }
      if (length !== opened.size) throw new Error('Repository file changed during read');
      text = bytes.subarray(0, length).toString('utf8');
    } else {
      text = fs.readFileSync(fd, 'utf8');
    }
    const after = fs.fstatSync(fd);
    const { stat: final } = inspectRepositoryFile(root, filePath);
    if (after.nlink !== 1 || after.dev !== final.dev || after.ino !== final.ino ||
        after.size !== opened.size || after.mtimeMs !== opened.mtimeMs ||
        after.dev !== opened.dev || after.ino !== opened.ino) {
      throw new Error('Repository file changed during read');
    }
    return { file: absolute, text, stat: after };
  } finally {
    fs.closeSync(fd);
  }
}

export function readRepositoryFile(root, filePath) {
  return readRepositoryFileSnapshot(root, filePath).text;
}


/**
 * One canonical identity per catalog entry; basename IDs preserve existing favorites.
 * @returns {Array<{id: string, title: string, description: string, path: string, tags: string[], methodology: string, task: string, complexity: string, domain: string, content: string}>}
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
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || (entry.id !== undefined && entry.id !== id)) {
      throw new Error(`Invalid site template ID for ${filePath}`);
    }
    if (ids.has(id)) throw new Error(`Duplicate site template ID: ${id}`);
    ids.add(id);
    return {
      id,
      title: entry.title || id,
      description: entry.description || 'No description available.',
      path: filePath,
      domain: entry.domain,
      task: entry.task,
      complexity: entry.complexity,
      tags: entry.tags || [],
      methodology: entry.methodology || 'universal',
      content
    };
  });
}
