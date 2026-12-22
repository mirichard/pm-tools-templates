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

function inspectOutput(file) {
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.nlink !== 1) throw new Error('Unsafe generated documentation output');
    return st;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

function replaceGeneratedFile(directory, filename, content) {
  if (typeof filename !== 'string' || filename === '.' || filename === '..' || !filename ||
      path.basename(filename) !== filename || /[\\\u0000-\u001f]/.test(filename)) {
    throw new Error('Invalid generated output filename');
  }
  if (fs.realpathSync(directory) !== directory) throw new Error('Unsafe generated documentation directory');
  const target = path.join(directory, filename);
  const previous = inspectOutput(target);
  const temporary = path.join(directory, '.docs-' + randomBytes(16).toString('hex') + '.tmp');
  let fd;
  let created = false;
  let staged;
  try {
    fd = fs.openSync(temporary, 'wx', previous ? previous.mode & 0o777 : 0o644);
    created = true;
    staged = fs.fstatSync(fd);
    fs.writeFileSync(fd, content, 'utf8');
    fs.closeSync(fd);
    fd = undefined;
    const current = inspectOutput(target);
    if (fs.realpathSync(directory) !== directory
        || Boolean(previous) !== Boolean(current)
        || (previous && (previous.dev !== current.dev || previous.ino !== current.ino))) {
      throw new Error('Generated documentation target changed before replacement');
    }
    const candidate = inspectOutput(temporary);
    if (!candidate || !staged.isFile() || staged.nlink !== 1 ||
        candidate.dev !== staged.dev || candidate.ino !== staged.ino) {
      throw new Error('Generated documentation staged file changed before replacement');
    }
    fs.renameSync(temporary, target);
    created = false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (created && staged) {
      // Never remove a different entry installed under the staging name.
      // As with publication, the last identity check cannot make portable
      // pathname-based operations atomic against all concurrent writers.
      try {
        const remaining = inspectOutput(temporary);
        if (remaining && remaining.dev === staged.dev && remaining.ino === staged.ino &&
            fs.realpathSync(directory) === directory) fs.unlinkSync(temporary);
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('Unable to clean up generated documentation staging file');
      }
    }
  }
}

function readCatalog(root) {
  const filename = path.join(root, 'templates', 'templates.json');
  const fd = fs.openSync('templates/templates.json', fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = fs.fstatSync(fd);
    const current = fs.lstatSync('templates/templates.json');
    if (!opened.isFile() || opened.nlink !== 1 || !current.isFile() || current.nlink !== 1
        || opened.dev !== current.dev || opened.ino !== current.ino || fs.realpathSync('templates/templates.json') !== filename) {
      throw new Error('Unsafe documentation catalog');
    }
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
    return JSON.parse(buffer.toString('utf8', 0, offset));
  } finally { fs.closeSync(fd); }
}

function generateDocs() {
  console.log('🔄 Generating documentation site...');
  
  const root = fs.realpathSync(process.cwd());
  const db = readCatalog(root);
  const docs = path.join(root, 'docs');
  const templateDocs = path.join(docs, 'templates');
  const names = new Set();
  const outputs = db.templates.map(template => {
    const filename = path.basename(template.path);
    if (path.extname(filename) !== '.md' || /[\\\u0000-\u001f]/.test(filename) || names.has(filename.toLowerCase())) {
      throw new Error('Invalid or duplicate generated documentation filename');
    }
    names.add(filename.toLowerCase());
    return { template, filename };
  });
  requireOutputDirectories(docs, templateDocs);
  inspectOutput(path.join(docs, 'index.md'));
  for (const { filename } of outputs) inspectOutput(path.join(templateDocs, filename));
  
  // Generate main documentation page
  let mainPage = `# Project Management Templates Documentation

> Complete documentation for all templates, including usage analytics and quality scoring.

## 📊 Repository Statistics

| Metric | Value |
|---|---|
| **Total Templates** | ${db.totalTemplates} |
| **Recently Updated** | ${db.statistics.recentlyUpdated} templates in last 30 days |
| **Most Common Tag** | ${Object.keys(db.statistics.byTags).reduce((a, b) => db.statistics.byTags[a] > db.statistics.byTags[b] ? a : b)} |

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

  replaceGeneratedFile(docs, 'index.md', mainPage);
  console.log('✅ Main documentation page generated');

  // Generate individual template documentation
  outputs.forEach(({ template, filename }) => {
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

[**➡️ View Template File**](/${template.path})

## 📈 Quality Score

*This section will be populated by future analytics tools.*

## 💬 Community Feedback

*This section will be populated by future feedback integration.*
`;
    
    replaceGeneratedFile(templateDocs, filename, templateDoc);
  });

  console.log(`✅ Individual documentation generated for ${db.totalTemplates} templates`);
  console.log('🎉 Documentation generation complete!');
}

// Also used by changelog generation to protect generated output files.
if (require.main === module) generateDocs();
module.exports = { replaceGeneratedFile };
