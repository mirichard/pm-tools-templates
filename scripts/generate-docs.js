const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');

// The generator has exactly two output directories. Create and verify
// their fixed repository-relative paths in order, before any generated file
// is touched. A linked parent must never be used to create the child.
function requireOutputDirectories(docs, templateDocs) {
  try { fs.mkdirSync('docs'); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!fs.lstatSync('docs').isDirectory() ||
      fs.realpathSync('docs') !== docs) {
    throw new Error('Unsafe generated documentation directory');
  }
  try { fs.mkdirSync('docs/templates'); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!fs.lstatSync('docs/templates').isDirectory() ||
      fs.realpathSync('docs/templates') !== templateDocs) {
    throw new Error('Unsafe generated documentation directory');
  }
}

function inspectOutput(file, kind = 'file') {
  try {
    const st = fs.lstatSync(file);
    if (kind === 'directory') {
      if (!st.isDirectory() || fs.realpathSync(file) !== file) throw new Error('Unsafe generated documentation directory');
    } else if (!st.isFile() || st.nlink !== 1) throw new Error('Unsafe generated documentation output');
    return st;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function sameInode(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

// A directory capability binds an existing canonical directory to its original
// inode. Every generated leaf is validated before composition and every
// publication rechecks that same directory identity.
class CheckedGeneratedDirectory {
  constructor(directory) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory) ||
        path.normalize(directory) !== directory) {
      throw new Error('Unsafe generated documentation directory');
    }
    const stat = inspectOutput(directory, 'directory');
    if (!stat) {
      throw new Error('Unsafe generated documentation directory');
    }
    this.directory = directory;
    this.identity = stat;
    Object.freeze(this);
  }

  assertUnchanged() {
    const now = new CheckedGeneratedDirectory(this.directory);
    if (!sameInode(now.identity, this.identity)) {
      throw new Error('Generated documentation directory changed');
    }
  }

  child(filename) {
    // Reject cross-platform path grammar, alternate streams, device names,
    // controls, and ambiguous trailing dots/spaces rather than rewriting names.
    if (typeof filename !== 'string') throw new Error('Invalid generated output filename');
    const portable = filename.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '');
    if (!portable || portable !== filename || path.basename(portable) !== portable ||
        /[. ]$/.test(portable) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(portable)) {
      throw new Error('Invalid generated output filename');
    }
    return path.join(this.directory, portable);
  }
}

function assertStage(temporary, expected) {
  const st = inspectOutput(temporary);
  if (!st || !sameInode(st, expected)) {
    throw new Error('Generated documentation stage changed');
  }
  return st;
}

async function publishGeneratedFile(capability, filename, content) {
  capability.assertUnchanged();
  const target = capability.child(filename);
  const previous = inspectOutput(target);
  const temporary = capability.child('.docs-' + randomBytes(16).toString('hex') + '.tmp');
  let stage;
  let stageStat;
  let renamed = false;
  try {
    // The stage is owner-only while its content is incomplete. Preserve the
    // prior output's mode only immediately before verified publication.
    stage = await fs.promises.open(temporary, 'wx', 0o600);
    stageStat = await stage.stat();
    if (!stageStat.isFile() || stageStat.nlink !== 1) {
      throw new Error('Unsafe generated documentation stage');
    }
    capability.assertUnchanged();
    assertStage(temporary, stageStat);
    await stage.writeFile(content, 'utf8');
    await stage.chmod(previous ? previous.mode & 0o777 : 0o644 & ~process.umask());
    const written = await stage.stat();
    if (!sameInode(written, stageStat) || written.nlink !== 1 ||
        written.size !== Buffer.byteLength(content, 'utf8')) {
      throw new Error('Generated documentation stage changed during write');
    }
    const current = inspectOutput(target);
    capability.assertUnchanged();
    if (Boolean(previous) !== Boolean(current) ||
        (previous && !sameInode(previous, current))) {
      throw new Error('Generated documentation target changed before replacement');
    }
    // Publish only the entry confirmed to name the held descriptor. A different
    // entry at the random staging name must never become the generated output.
    const staged = assertStage(temporary, written);
    if (staged.size !== written.size || staged.mtimeMs !== written.mtimeMs ||
        staged.ctimeMs !== written.ctimeMs) {
      throw new Error('Generated documentation stage changed before replacement');
    }
    fs.renameSync(temporary, target);
    renamed = true;
    const final = await stage.stat();
    capability.assertUnchanged();
    const published = inspectOutput(target);
    if (!published || !sameInode(published, written) || final.nlink !== 1 ||
        final.size !== written.size || final.mtimeMs !== written.mtimeMs) {
      throw new Error('Generated documentation output changed during replacement');
    }
  } finally {
    // Keep the descriptor until publication/cleanup. If the pathname or
    // directory was replaced, leave that new entry untouched.
    try {
      if (stageStat && !renamed) {
        let ownStage = false;
        try {
          capability.assertUnchanged();
          assertStage(temporary, stageStat);
          ownStage = true;
        } catch (_) { /* identity could not be verified */ }
        if (ownStage) fs.unlinkSync(temporary);
      }
    } finally {
      if (stage) await stage.close();
    }
  }
}

function createGeneratedFilePublisher(directory) {
  const capability = new CheckedGeneratedDirectory(directory);
  return (filename, content) => publishGeneratedFile(capability, filename, content);
}

async function replaceGeneratedFile(directory, filename, content) {
  return createGeneratedFilePublisher(directory)(filename, content);
}

function readCatalog(root) {
  if (root !== fs.realpathSync(process.cwd())) throw new Error('Unsafe documentation catalog root');
  const capability = new CheckedGeneratedDirectory(path.resolve('templates'));
  const filename = capability.child('templates.json');
  const fd = fs.openSync('templates/templates.json', fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync('templates/templates.json');
    if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1
        || opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync('templates/templates.json') !== filename) {
      throw new Error('Unsafe documentation catalog');
    }
    capability.assertUnchanged();
    // Cap actual bytes, not just the initial file size: a nearby writer can
    // grow a regular catalog between inspection and reading.
    const maxBytes = 8 * 1024 * 1024;
    if (opened.size > maxBytes) throw new Error('Documentation catalog exceeds 8 MiB');
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
      if (!count) break;
      offset += count;
    }
    if (offset > maxBytes) throw new Error('Documentation catalog exceeds 8 MiB');
    const final = fs.fstatSync(fd);
    const finalEntry = fs.lstatSync('templates/templates.json');
    capability.assertUnchanged();
    if (!finalEntry.isFile() || final.nlink !== 1 || finalEntry.nlink !== 1 ||
        !sameInode(final, finalEntry) || final.size !== opened.size ||
        final.mtimeMs !== opened.mtimeMs || final.ctimeMs !== opened.ctimeMs ||
        offset !== opened.size) {
      throw new Error('Documentation catalog changed during read');
    }
    return JSON.parse(buffer.toString('utf8', 0, offset));
  } finally { fs.closeSync(fd); }
}

async function generateDocs() {
  console.log('🔄 Generating documentation site...');
  
  const root = fs.realpathSync(process.cwd());
  const db = readCatalog(root);
  const docs = path.join(root, 'docs');
  const templateDocs = path.join(docs, 'templates');
  // Inspect every record before touching existing generated output.
  if (!db || !Array.isArray(db.templates) || !db.statistics ||
      !Number.isSafeInteger(db.totalTemplates) || db.totalTemplates !== db.templates.length ||
      !Number.isSafeInteger(db.statistics.recentlyUpdated) || db.statistics.recentlyUpdated < 0 ||
      ['byTags', 'byMethodology', 'byComplexity'].some(key => {
        const counts = db.statistics[key];
        return !counts || typeof counts !== 'object' || Array.isArray(counts) ||
          Object.values(counts).some(count => !Number.isSafeInteger(count) || count < 0);
      })) {
    throw new Error('Invalid documentation catalog metadata');
  }
  const names = new Set();
  const outputs = db.templates.map(template => {
    if (!template || typeof template.path !== 'string' ||
        template.path.split('/').some(segment => !segment || segment === '.' || segment === '..') ||
        /[\\\u0000-\u001f:]/.test(template.path) ||
        ['title', 'methodology', 'complexity', 'description'].some(key => typeof template[key] !== 'string') ||
        ['owner', 'updated'].some(key => template[key] !== undefined && typeof template[key] !== 'string') ||
        (template.size !== undefined && (!Number.isSafeInteger(template.size) || template.size < 0)) ||
        !Array.isArray(template.tags) || template.tags.some(tag => typeof tag !== 'string')) {
      throw new Error('Invalid documentation catalog template');
    }
    // Encode each verified repository-relative segment for the Markdown URL
    // (including parentheses, which encodeURIComponent does not encode).
    const href = template.path.split('/').map(segment => encodeURIComponent(segment)
      .replace(/[!'()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase())).join('/');
    const filename = path.basename(template.path);
    if (path.extname(filename) !== '.md' || /[\\\u0000-\u001f]/.test(filename) || names.has(filename.toLowerCase())) {
      throw new Error('Invalid or duplicate generated documentation filename');
    }
    names.add(filename.toLowerCase());
    return { template, filename, href };
  });
  requireOutputDirectories(docs, templateDocs);
  const docsCapability = new CheckedGeneratedDirectory(docs);
  const templateCapability = new CheckedGeneratedDirectory(templateDocs);
  inspectOutput(docsCapability.child('index.md'));
  for (const { filename } of outputs) inspectOutput(templateCapability.child(filename));
  
  // Generate main documentation page
  let mainPage = `# Project Management Templates Documentation

> Complete documentation for all templates, including usage analytics and quality scoring.

## 📊 Repository Statistics

| Metric | Value |
|---|---|
| **Total Templates** | ${db.totalTemplates} |
| **Recently Updated** | ${db.statistics.recentlyUpdated} templates in last 30 days |
| **Most Common Tag** | ${Object.keys(db.statistics.byTags).reduce((a, b) => a === null || db.statistics.byTags[a] <= db.statistics.byTags[b] ? b : a, null) ?? 'None'} |

## 📈 Template Analytics

### By Methodology

`;
  for (const [methodology, count] of Object.entries(db.statistics.byMethodology)) {
    mainPage += `- **${methodology.charAt(0).toUpperCase() + methodology.slice(1)}**: ${count} templates\n`;
  }

  mainPage += `\n### By Complexity\n\n`;
  for (const [complexity, count] of Object.entries(db.statistics.byComplexity)) {
    mainPage += `- **${complexity.charAt(0).toUpperCase() + complexity.slice(1)}**: ${count} templates\n`;
  }
  
  mainPage += `\n### Top 10 Tags\n\n`;
  const topTags = Object.entries(db.statistics.byTags).sort((a, b) => b[1] - a[1]).slice(0, 10);
  for (const [tag, count] of topTags) {
    mainPage += `- **${tag}**: ${count} templates\n`;
  }

  await publishGeneratedFile(docsCapability, 'index.md', mainPage);
  console.log('✅ Main documentation page generated');

  // Generate individual template documentation
  for (const { template, filename, href } of outputs) {
    let templateDoc = `# ${template.title}

## 📄 Template Details

| Attribute | Value |
|---|---|
| **Methodology** | ${template.methodology} |
| **Complexity** | ${template.complexity} |
| **Owner** | ${template.owner} |
| **Last Updated** | ${template.updated} |
| **Tags** | ${template.tags.join(', ')} |
| **File Size** | ${template.size} bytes |

## 💡 Usage

${template.description}

[**➡️ View Template File**](/${href})

## 📈 Quality Score

*This section will be populated by future analytics tools.*

## 💬 Community Feedback

*This section will be populated by future feedback integration.*
`;
    
    await publishGeneratedFile(templateCapability, filename, templateDoc);
  }

  console.log(`✅ Individual documentation generated for ${db.totalTemplates} templates`);
  console.log('🎉 Documentation generation complete!');
}

// Also used by changelog generation to protect generated output files.
if (require.main === module) generateDocs().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { replaceGeneratedFile, createGeneratedFilePublisher, readCatalog };
