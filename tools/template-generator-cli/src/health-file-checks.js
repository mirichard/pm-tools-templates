const fs = require('node:fs');
const path = require('node:path');

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_VISITED_ENTRIES = 20000;

function isContained(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function safeDirectory(root, directory) {
  const entry = fs.lstatSync(directory);
  return isContained(root, directory) && entry.isDirectory() && !entry.isSymbolicLink()
    && fs.realpathSync(directory) === directory;
}

function readContainedText(root, file) {
  if (!isContained(root, file)) throw new Error('File outside health-check root');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync(file);
    if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1
        || opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync(file) !== file
        || opened.size > MAX_FILE_BYTES) throw new Error('Unsafe or oversized health-check file');
    // Bound actual bytes too, even if the file grows after fstat.
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
      if (!count) break;
      offset += count;
    }
    if (offset > MAX_FILE_BYTES) throw new Error('Oversized health-check file');
    return buffer.toString('utf8', 0, offset);
  } finally {
    fs.closeSync(fd);
  }
}

function sampleMarkdown(selectedRoot, limit) {
  const root = fs.realpathSync(selectedRoot);
  const pending = [root];
  let visited = 0;
  let filesWithLinks = 0;
  let templatesAccessed = 0;
  while (pending.length && templatesAccessed < limit && visited < MAX_VISITED_ENTRIES) {
    const directory = pending.pop();
    if (!safeDirectory(root, directory)) continue;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (++visited > MAX_VISITED_ENTRIES || templatesAccessed >= limit) break;
      if (entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) pending.push(file);
      else if (entry.isFile() && entry.name.endsWith('.md')) {
        try {
          const content = readContainedText(root, file);
          templatesAccessed++;
          if (content.includes('http')) filesWithLinks++;
        } catch (error) {
          if (!['ELOOP', 'ENOENT', 'EACCES'].includes(error.code)
              && !/^(File outside|Unsafe or oversized|Oversized)/.test(error.message)) throw error;
        }
      }
    }
  }
  return { templatesAccessed, filesWithLinks };
}

function inspectAnalytics(selectedRoot, { limit = Infinity, failOnInvalid = false } = {}) {
  if (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0)) throw new Error('Invalid analytics sample limit');
  const root = fs.realpathSync(selectedRoot);
  const directory = path.join(root, 'analytics');
  try {
    if (!safeDirectory(root, directory)) throw new Error('Unsafe analytics directory');
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'no_data' };
    throw error;
  }
  const files = fs.readdirSync(directory, { withFileTypes: true }).filter(entry => entry.name.endsWith('.json'));
  // Stable sample selection for the performance measurement.
  if (limit !== Infinity) files.sort((a, b) => a.name.localeCompare(b.name));
  let validFiles = 0;
  let corruptFiles = 0;
  for (const entry of files.slice(0, limit)) {
    try {
      if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('Unsafe analytics file');
      JSON.parse(readContainedText(root, path.join(directory, entry.name)).replace(/^\uFEFF/, ''));
      validFiles++;
    } catch (error) {
      if (failOnInvalid) throw error;
      corruptFiles++;
    }
  }
  return { totalFiles: Math.min(files.length, limit), validFiles, corruptFiles, integrity: corruptFiles === 0 ? 'good' : 'degraded' };
}

// Inspect actual directory entries, not names inferred to be directories by
// their lack of a dot. Stream each directory to bound allocation and reject
// incomplete inspection rather than reporting an over-budget tree as healthy.
function inspectTemplateIntegrity(selectedRoot) {
  const root = fs.realpathSync(selectedRoot);
  const roots = ['methodology-frameworks', 'industry-specializations',
    'role-based-toolkits', 'business-stakeholder-suite'];
  const pending = roots.map(name => ({ directory: path.join(root, name), requireReadme: false }));
  let visited = 0;
  let totalTemplates = 0;
  let missingReadmes = 0;
  while (pending.length) {
    const { directory, requireReadme } = pending.pop();
    try {
      if (!safeDirectory(root, directory)) throw new Error('Unsafe template integrity directory');
    } catch (error) {
      if (error.code === 'ENOENT' && !requireReadme) continue;
      throw error;
    }
    let hasReadme = false;
    const entries = fs.opendirSync(directory);
    try {
      for (let entry; (entry = entries.readSync()) !== null;) {
        if (++visited > MAX_VISITED_ENTRIES) throw new Error('Template integrity inspection exceeds entry limit');
        // A linked entry is not a template or evidence of a valid README.
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          pending.push({ directory: path.join(directory, entry.name), requireReadme: true });
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          totalTemplates++;
          if (entry.name === 'README.md') hasReadme = true;
        }
      }
    } finally { entries.closeSync(); }
    if (requireReadme && !hasReadme) missingReadmes++;
  }
  return { totalTemplates, missingReadmes, integrity: missingReadmes === 0 ? 'good' : 'degraded' };
}

// Required paths are fixed repository directories, not arbitrary filenames.
function inspectRequiredDirectories(selectedRoot) {
  const root = fs.realpathSync(selectedRoot);
  const required = ['methodology-frameworks', 'industry-specializations',
    'role-based-toolkits', 'business-stakeholder-suite', 'tools'];
  const missingDirs = [];
  for (const name of required) {
    try {
      if (!safeDirectory(root, path.join(root, name))) missingDirs.push(name);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missingDirs.push(name);
    }
  }
  return {
    requiredDirs: required.length,
    missingDirs,
    structure: missingDirs.length === 0 ? 'complete' : 'incomplete'
  };
}

module.exports = { sampleMarkdown, inspectAnalytics, inspectTemplateIntegrity, inspectRequiredDirectories };
