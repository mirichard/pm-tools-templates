import fs from 'node:fs';
import path from 'node:path';

export const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

// The caller supplies only an indexed Markdown path. Verify the *opened*
// inode before reading, so a replacement cannot redirect subsequent reads.
export function readPreviewFile(file, repositoryRoot) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY
      | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync(file);
    const relative = path.relative(repositoryRoot, file);
    const root = fs.realpathSync(repositoryRoot);
    if (!relative || path.isAbsolute(relative) || relative === '..' ||
        relative.startsWith('..' + path.sep) ||
        fs.realpathSync(file) !== path.join(root, relative) ||
        !opened.isFile() || opened.nlink !== 1 || !current.isFile() ||
        current.nlink !== 1 || current.dev !== opened.dev || current.ino !== opened.ino) {
      return null;
    }
    // Limit both allocation and actual reads: the checked inode may grow
    // after fstat. The extra byte detects growth without reading the remainder.
    if (opened.size > MAX_PREVIEW_BYTES) return null;
    const content = Buffer.alloc(opened.size + 1);
    let read = 0;
    while (read < content.length) {
      const count = fs.readSync(fd, content, read, content.length - read, null);
      if (count === 0) break;
      read += count;
    }
    const after = fs.fstatSync(fd);
    if (read !== opened.size || after.size !== opened.size ||
        after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs ||
        after.nlink !== 1) return null;
    return { content: content.subarray(0, read), stat: after };
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES', 'EPERM'].includes(error.code)) return null;
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
