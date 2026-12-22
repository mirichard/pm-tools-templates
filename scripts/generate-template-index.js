#!/usr/bin/env node
// Curated template records are authoritative. Everything else (IDs, totals, statistics,
// rendered index and README counts) is reproducible without a network or clock.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { loadSiteTemplates, readRepositoryFileSnapshot, inspectRepositoryFile } = require('./lib/site-template-catalog.mjs');
const { domainResolver } = require('./sync-catalog-domains.js');

const tasks = new Set(['Report', 'Analyze', 'Decide', 'Assess', 'Plan', 'Manage risk', 'Engage',
  'Coordinate', 'Design', 'Document', 'Validate', 'Define']);
const methods = new Set(['universal', 'agile', 'traditional', 'hybrid']);
const levels = new Set(['starter', 'intermediate', 'advanced']);

function derive(records, cards, resolve) {
  if (!records.length || cards.length !== records.length) throw Error('Invalid inventory size');
  const descriptions = new Set();
  const ids = new Set();
  const paths = new Set();
  for (const [i, entry] of records.entries()) {
    const card = cards[i];
    const file = entry.canonical_path || entry.path;
    if (!/^(domains|templates|methodology-frameworks)\/[A-Za-z0-9_./-]+\.md$/.test(file) ||
        file.split('/').some(segment => !segment || segment.startsWith('.')) ||
        file !== card.path || path.basename(file, '.md') !== card.id || (entry.id !== undefined && entry.id !== card.id) ||
        ids.has(card.id) || paths.has(file)) throw Error('Invalid or duplicate identity: ' + file);
    ids.add(card.id);
    paths.add(file);
    const description = entry.description?.trim() || '';
    if (!entry.title || /[\n\r<>[\]|]/.test(entry.title) || description.length < 30 || description.length > 200 ||
        /^(?:[\w-]+\s*:|placeholder|todo|tbd|no description)|[\n\r<>|]/i.test(description) ||
        description.toLowerCase() === entry.title.toLowerCase() || descriptions.has(description.toLowerCase())) {
      throw Error('Invalid or duplicate description/title: ' + file);
    }
    descriptions.add(description.toLowerCase());
    if (entry.domain !== resolve(entry) || !tasks.has(entry.task) || !methods.has(entry.methodology) ||
        !levels.has(entry.complexity) || !Array.isArray(entry.tags) || !entry.tags.length ||
        new Set(entry.tags).size !== entry.tags.length ||
        entry.tags.some(tag => typeof tag !== 'string' || !/^[a-z0-9-]+$/.test(tag))) throw Error('Invalid facets: ' + file);
    entry.id = card.id;
  }
  const count = field => {
    const result = Object.create(null);
    for (const item of records.flatMap(entry => entry[field])) result[item] = (result[item] || 0) + 1;
    return result;
  };
  const asOf = Math.max(...records.map(entry => Date.parse(entry.updated)));
  return {
    generated: new Date(asOf).toISOString(), totalTemplates: records.length, templates: records,
    statistics: { byMethodology: count('methodology'), byComplexity: count('complexity'), byTags: count('tags'),
      recentlyUpdated: records.filter(entry => asOf - Date.parse(entry.updated) < 30 * 86400000).length }
  };
}

function indexText(cards) {
  return [
    '# Template Index', '',
    'Browse ' + cards.length + ' canonical templates. [Beginner drafts](quick-start-kits/first-time-pm-starter/README.md) and [selection guides](docs/getting-started/README.md) are separate resources.', '',
    '| Template | Purpose | Domain | Task | Methodology | Complexity | ID |',
    '|---|---|---|---|---|---|---|',
    ...cards.map(t => '| [' + t.title + '](' + t.path + ') | ' +
      [t.description, t.domain, t.task, t.methodology, t.complexity, '`' + t.id + '`'].join(' | ') + ' |'), ''
  ].join('\n');
}

function readmeText(text, count) {
  let replacements = 0;
  const output = text.replace(/\b\d+ templates(?= across six work domains| in the \[template browser\])/g, () => {
    replacements++;
    return count + ' templates';
  });
  if (replacements !== 2) throw Error('Missing or ambiguous README inventory claims');
  return output;
}

function generate(root, check) {
  root = fs.realpathSync(root);
  const manifest = readRepositoryFileSnapshot(root, 'templates/templates.json');
  const readme = readRepositoryFileSnapshot(root, 'README.md');
  const index = readRepositoryFileSnapshot(root, 'TEMPLATE_INDEX.md');
  const cards = loadSiteTemplates(root);
  const catalog = derive(JSON.parse(manifest.text).templates, cards, domainResolver(root));
  const outputs = [
    ['templates/templates.json', manifest, JSON.stringify(catalog, null, 2) + '\n'],
    ['TEMPLATE_INDEX.md', index, indexText(cards)],
    ['README.md', readme, readmeText(readme.text, cards.length)]
  ];
  for (const [name, snapshot, next] of outputs) {
    if (snapshot.text === next) continue;
    if (check) throw Error('Catalog drift: ' + name);
    // Stage under the fixed, physical repository root. Never truncate a linked target.
    const tmp = path.join(root, '.inventory-' + randomUUID());
    fs.writeFileSync(tmp, next, { flag: 'wx', mode: snapshot.stat.mode & 0o777 });
    try {
      const { absolute, stat } = inspectRepositoryFile(root, name);
      if (stat.ino !== snapshot.stat.ino || stat.dev !== snapshot.stat.dev || stat.mtimeMs !== snapshot.stat.mtimeMs ||
          stat.size !== snapshot.stat.size) throw Error('Changed during generation: ' + name);
      fs.renameSync(tmp, absolute);
    } finally {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  }
  return cards.length;
}

function main() {
  if (process.argv.slice(2).some(arg => arg !== '--check')) throw Error('Expected --check or no arguments');
  console.log(generate(process.cwd(), process.argv.includes('--check')) + ' canonical templates');
}
if (require.main === module) main();
module.exports = { generate, derive, indexText, readmeText, main };
