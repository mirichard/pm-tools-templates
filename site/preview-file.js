import fs from 'node:fs';
import path from 'node:path';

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
    return { content: fs.readFileSync(fd), stat: opened };
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES', 'EPERM'].includes(error.code)) return null;
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
