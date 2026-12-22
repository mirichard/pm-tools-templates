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

// A bound filesystem entry is a capability, not a reusable raw path. Keep
// the path private and prohibit arbitrary-path filesystem methods; operations
// recheck the owning directory and accept only an entry from that directory.
class CanonicalGeneratedDirectory {
  #path;
  #identity;
  constructor(directory) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory) ||
        path.normalize(directory) !== directory) {
      throw new Error('Unsafe generated documentation directory');
    }
    this.#path = directory;
    this.#identity = this.#inspect();
    Object.freeze(this);
  }
  #inspect() {
    const st = fs.lstatSync(this.#path);
    if (!st.isDirectory() || fs.realpathSync(this.#path) !== this.#path) {
      throw new Error('Unsafe generated documentation directory');
    }
    return st;
  }
  assertUnchanged() {
    if (!sameInode(this.#inspect(), this.#identity)) {
      throw new Error('Generated documentation directory changed');
    }
  }
  entry(filename) {
    return new GeneratedEntry(this, filename);
  }
  resolveLeaf(filename) {
    if (typeof filename !== 'string') throw new Error('Invalid generated output filename');
    const portable = filename.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '');
    if (!portable || portable !== filename || path.basename(portable) !== portable ||
        /[. ]$/.test(portable) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(portable)) {
      throw new Error('Invalid generated output filename');
    }
    this.assertUnchanged();
    return path.join(this.#path, portable);
  }
}

function sameInode(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

class GeneratedEntry {
  #directory;
  #path;
  constructor(directory, filename) {
    if (!(directory instanceof CanonicalGeneratedDirectory)) throw new Error('Invalid generated directory capability');
    this.#directory = directory;
    this.#path = directory.resolveLeaf(filename);
    Object.freeze(this);
  }
  get filename() { return this.#path; }
  inspect() {
    this.#directory.assertUnchanged();
    try {
      const stat = fs.lstatSync(this.#path);
      if (!stat.isFile() || stat.nlink !== 1) throw new Error('Unsafe generated documentation output');
      return stat;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  }
  assertIdentity(expected) {
    const stat = this.inspect();
    if (!stat || !sameInode(stat, expected)) throw new Error('Generated documentation stage changed');
    return stat;
  }
  // Creating, writing, publishing, and removing the stage are a single
  // capability operation. No caller can substitute a second source path.
  async publish(content) {
    const previous = this.inspect();
    const temporary = this.#directory.entry('.docs-' + randomBytes(16).toString('hex') + '.tmp');
    let stage;
    let stageStat;
    let renamed = false;
    try {
      stage = await fs.promises.open(temporary.#path, 'wx', 0o600);
      stageStat = await stage.stat();
      if (!stageStat.isFile() || stageStat.nlink !== 1) {
        throw new Error('Unsafe generated documentation stage');
      }
      temporary.assertIdentity(stageStat);
      await stage.writeFile(content, 'utf8');
      await stage.chmod(previous ? previous.mode & 0o777 : 0o644 & ~process.umask());
      const written = await stage.stat();
      if (!sameInode(written, stageStat) || written.nlink !== 1 ||
          written.size !== Buffer.byteLength(content, 'utf8')) {
        throw new Error('Generated documentation stage changed during write');
      }
      const current = this.inspect();
      if (Boolean(previous) !== Boolean(current) || (previous && !sameInode(previous, current))) {
        throw new Error('Generated documentation target changed before replacement');
      }
      const staged = temporary.assertIdentity(written);
      if (staged.size !== written.size || staged.mtimeMs !== written.mtimeMs || staged.ctimeMs !== written.ctimeMs) {
        throw new Error('Generated documentation stage changed before replacement');
      }
      fs.renameSync(temporary.#path, this.#path);
      renamed = true;
      const final = await stage.stat();
      const published = this.inspect();
      if (!published || !sameInode(published, written) || final.nlink !== 1 ||
          final.size !== written.size || final.mtimeMs !== written.mtimeMs) {
        throw new Error('Generated documentation output changed during replacement');
      }
    } finally {
      try {
        if (stageStat && !renamed) {
          let ownStage = false;
          try { temporary.assertIdentity(stageStat); ownStage = true; }
          catch (_) { /* Unknown substituted entry must remain untouched. */ }
          if (ownStage) fs.unlinkSync(temporary.#path);
        }
      } finally {
        if (stage) await stage.close();
      }
    }
  }
}

async function publishGeneratedFile(capability, filename, content) {
  return capability.entry(filename).publish(content);
}

function createGeneratedFilePublisher(directory) {
  const capability = new CanonicalGeneratedDirectory(directory);
  return (filename, content) => publishGeneratedFile(capability, filename, content);
}

async function replaceGeneratedFile(directory, filename, content) {
  return createGeneratedFilePublisher(directory)(filename, content);
}

function readCatalog(root) {
  if (root !== fs.realpathSync(process.cwd())) throw new Error('Unsafe documentation catalog root');
  const capability = new CanonicalGeneratedDirectory(path.resolve('templates'));
  const filename = capability.entry('templates.json').filename;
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
  const docsCapability = new CanonicalGeneratedDirectory(docs);
  const templateCapability = new CanonicalGeneratedDirectory(templateDocs);
  docsCapability.entry('index.md').inspect();
  for (const { filename } of outputs) templateCapability.entry(filename).inspect();
  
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
