const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const TemplateGenerator = require('../src/generator');
const IntegrationManager = require('../src/integrations');

function fixture(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'template-generator-security-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const source = path.join(tmp, 'source');
  const project = path.join(tmp, 'project');
  const outside = path.join(tmp, 'outside');
  for (const directory of [path.join(source, 'Traditional', 'Templates'), path.join(project, 'templates'), outside]) fs.mkdirSync(directory, { recursive: true });
  const generator = new TemplateGenerator();
  generator.rootPath = source;
  const templateDir = path.join(source, 'Traditional', 'Templates');
  fs.writeFileSync(path.join(templateDir, 'valid.md'), '# {{PROJECT_NAME}}');
  fs.writeFileSync(path.join(outside, 'protected.md'), 'preserve');
  const assessment = { projectName: 'Ordinary $& project', industry: 'software_development', teamSize: 'small', complexity: 'simple', changeFrequency: 'low', duration: 'short' };
  const recommendation = { methodology: 'traditional', templates: ['valid.md'], confidence: 90, reasoning: 'Fixture' };
  return { generator, project, outside, templateDir, assessment, recommendation };
}

test('ordinary template generation preserves literal replacement text', async t => {
  const { generator, project, assessment, recommendation } = fixture(t);
  await generator.copyTemplates(project, assessment, recommendation);
  assert.equal(fs.readFileSync(path.join(project, 'templates', 'valid.md'), 'utf8'), '# Ordinary $& project');
});
test('generator rejects a template name that traverses the source root', t => {
  const { generator } = fixture(t);
  assert.throws(() => generator.findTemplateSource('../../../outside/protected.md', 'Traditional/Templates'), /simple nonempty/);
});
test('generator refuses to read a linked template file', async t => {
  const { generator, project, outside, templateDir, assessment, recommendation } = fixture(t);
  fs.symlinkSync(path.join(outside, 'protected.md'), path.join(templateDir, 'linked.md'));
  recommendation.templates = ['linked.md'];
  await assert.rejects(generator.copyTemplates(project, assessment, recommendation));
  assert.equal(fs.existsSync(path.join(project, 'templates', 'linked.md')), false);
});
for (const type of ['symlink', 'hardlink']) test('generator protects a linked output: ' + type, async t => {
  const { generator, project, outside, assessment, recommendation } = fixture(t);
  const link = type === 'symlink' ? fs.symlinkSync : fs.linkSync;
  const target = path.join(outside, 'protected.md');
  link(target, path.join(project, 'templates', 'valid.md'));
  await assert.rejects(generator.copyTemplates(project, assessment, recommendation));
  assert.equal(fs.readFileSync(target, 'utf8'), 'preserve');
});
test('generated integration workflows cannot be redirected out of the project', async t => {
  const { project, outside, assessment, recommendation } = fixture(t);
  fs.symlinkSync(outside, path.join(project, '.github'), 'dir');
  await assert.rejects(new IntegrationManager().setupGitHubIntegration(project, assessment, recommendation));
  assert.deepEqual(fs.readdirSync(outside), ['protected.md']);
});

test('generator refuses to write through an opened descriptor whose directory entry changed', t => {
  const { project, outside } = fixture(t);
  const { writeProjectFile } = require('../src/safe-project-files');
  const target = path.join(project, 'templates', 'existing.md');
  const moved = path.join(outside, 'moved.md');
  fs.writeFileSync(target, 'original bytes');
  const open = fs.openSync;
  fs.openSync = function (file, flags, mode) {
    const descriptor = open.call(fs, file, flags, mode);
    if (file === target && typeof flags === 'number' && (flags & fs.constants.O_WRONLY)) {
      fs.renameSync(target, moved);
      fs.writeFileSync(target, 'replacement bytes');
    }
    return descriptor;
  };
  try {
    assert.throws(() => writeProjectFile(project, target, 'generated content'), /Unsafe opened project file/);
  } finally {
    fs.openSync = open;
  }
  assert.equal(fs.readFileSync(moved, 'utf8'), 'original bytes');
  assert.equal(fs.readFileSync(target, 'utf8'), 'replacement bytes');
});


test('root creation refuses a redirected ancestor without creating outside directories', t => {
  const { project, outside } = fixture(t);
  const { initializeProjectRoot } = require('../src/safe-project-files');
  fs.symlinkSync(outside, path.join(project, 'redirect'), 'dir');
  assert.throws(() => initializeProjectRoot(path.join(project, 'redirect', 'nested', 'project')));
  assert.deepEqual(fs.readdirSync(outside), ['protected.md']);
});
test('short UTF-8 writes are completed and preserve ordinary replacements', t => {
  const { project } = fixture(t);
  const { writeProjectFile } = require('../src/safe-project-files');
  const target = path.join(project, 'templates', 'existing.md');
  fs.writeFileSync(target, 'old value');
  const write = fs.writeSync;
  fs.writeSync = function(fd, buffer, offset, length, position) {
    return write.call(fs, fd, buffer, offset, Math.min(2, length), position);
  };
  try {
    writeProjectFile(project, target, 'Résumé ®');
  } finally { fs.writeSync = write; }
  assert.equal(fs.readFileSync(target,'utf8'), 'Résumé ®');
});
test('read refuses oversized project template data before allocating', t => {
  const { generator, templateDir } = fixture(t);
  const { readTemplate } = require('../src/safe-project-files');
  fs.truncateSync(path.join(templateDir,'valid.md'), 4 * 1024 * 1024 + 1);
  assert.throws(() => readTemplate(generator.rootPath,'Traditional/Templates/valid.md'), /4 MiB/);
});

test('component-based project output rejects path syntax before directory creation or file write', t => {
  const { project, outside } = fixture(t);
  const { createProjectDirectory, writeProjectComponents } = require('../src/safe-project-files');
  for (const component of ['../outside', '..', '.', '/absolute', 'C:other', 'docs/nested', 'docs\\nested', '']) {
    assert.throws(() => createProjectDirectory(project, component), /simple nonempty/);
    assert.throws(() => writeProjectComponents(project, ['templates', component], 'data'), /simple nonempty/);
  }
  assert.deepEqual(fs.readdirSync(outside), ['protected.md']);
  createProjectDirectory(project, '.github', 'workflows');
  writeProjectComponents(project, ['.github', 'workflows', 'config.yml'], 'ordinary');
  assert.equal(fs.readFileSync(path.join(project, '.github', 'workflows', 'config.yml'), 'utf8'), 'ordinary');
});

test('component-based integration paths preserve standard generated workflow and setup files', async t => {
  const { project, assessment, recommendation } = fixture(t);
  await new IntegrationManager().setupGitHubIntegration(project, assessment, recommendation);
  for (const p of ['.github/workflows/project-automation.yml', '.github/ISSUE_TEMPLATE/bug_report.yml',
    '.github/ISSUE_TEMPLATE/feature_request.yml', 'integrations/github-setup.md']) {
    assert.ok(fs.statSync(path.join(project,p)).size > 0);
  }
});

test('bounded template record returns the verified descriptor metadata and preserves the legacy Buffer API', t => {
  const { generator, templateDir } = fixture(t);
  const { readTemplate, readTemplateRecord } = require('../src/safe-project-files');
  const target = path.join(templateDir, 'record.md');
  fs.writeFileSync(target, 'é');
  const relative = 'Traditional/Templates/record.md';
  const record = readTemplateRecord(generator.rootPath, relative, 2);
  assert.equal(record.content.toString('utf8'), 'é');
  const stat = fs.statSync(target);
  assert.equal(record.stats.dev, stat.dev);
  assert.equal(record.stats.ino, stat.ino);
  assert.equal(record.stats.size, stat.size);
  assert.deepEqual(readTemplate(generator.rootPath, relative), record.content);
  assert.throws(() => readTemplateRecord(generator.rootPath, relative, 1), /byte limit/);
  for (const limit of [0, 1.5, Infinity, 4 * 1024 * 1024 + 1]) {
    assert.throws(() => readTemplateRecord(generator.rootPath, relative, limit), /Invalid template byte limit/);
  }
  assert.equal(readTemplate(generator.rootPath, 'missing.md'), null);
});

test('source root is a fixed approved selector, never a caller-supplied path', t => {
  const { generator, outside } = fixture(t);
  const escaped = path.relative(generator.rootPath, outside);
  assert.throws(() => generator.findTemplateSource('protected.md', escaped), /Unsupported template source root/);
  assert.equal(generator.getTemplateSourceMap('__proto__'), 'Traditional/Templates');
  assert.equal(generator.getTemplateSourceMap('constructor'), 'Traditional/Templates');
});

test('industry fallback cannot normalize its inferred prefix out of industry_templates', async t => {
  const { generator, project, assessment, recommendation } = fixture(t);
  fs.writeFileSync(path.join(generator.rootPath, '.._protected.md'), 'not an approved source');
  recommendation.templates = ['.._protected.md'];
  assert.equal(generator.findTemplateSource('.._protected.md', 'Traditional/Templates'), null);
  await generator.copyTemplates(project, assessment, recommendation);
  assert.equal(fs.existsSync(path.join(project, 'templates', '.._protected.md')), false);
});

test('ordinary industry fallback still reads the correct checked source and writes customized bytes', async t => {
  const { generator, project, assessment, recommendation } = fixture(t);
  const industry = path.join(generator.rootPath, 'industry_templates', 'healthcare');
  fs.mkdirSync(industry, { recursive: true });
  const source = path.join(industry, 'healthcare_plan.md');
  fs.writeFileSync(source, '# {{PROJECT_NAME}}');
  recommendation.templates = ['healthcare_plan.md'];
  assert.equal(generator.findTemplateSource('healthcare_plan.md', 'Traditional/Templates'), source);
  await generator.copyTemplates(project, assessment, recommendation);
  assert.equal(fs.readFileSync(path.join(project, 'templates', 'healthcare_plan.md'), 'utf8'), '# Ordinary $& project');
});

test('portable template names reject alternate streams, device names, and unsupported characters', async t => {
  const { generator, project, assessment, recommendation } = fixture(t);
  for (const name of ['notes.md:payload', 'CON.md', 'LPT1.txt', 'file?.md', 'name.', 'file ']) {
    recommendation.templates = [name];
    await assert.rejects(generator.copyTemplates(project, assessment, recommendation), /Invalid portable template filename/);
  }
  assert.deepEqual(fs.readdirSync(path.join(project, 'templates')), []);
});

test('template selection reads only the approved bounded descriptor, with stable fallback precedence', async t => {
  const { generator, project, assessment, recommendation } = fixture(t);
  const alternate = path.join(generator.rootPath, 'Waterfall', 'Templates');
  fs.mkdirSync(alternate, { recursive: true });
  fs.writeFileSync(path.join(alternate, 'valid.md'), 'alternate');
  await generator.copyTemplates(project, assessment, recommendation);
  assert.equal(fs.readFileSync(path.join(project, 'templates', 'valid.md'), 'utf8'), '# Ordinary $& project');
  const original = fs.openSync;
  let reads = 0;
  fs.openSync = function (file, flags, mode) {
    if (file === path.join(generator.rootPath, 'Traditional', 'Templates', 'valid.md') &&
        typeof flags === 'number' && !(flags & fs.constants.O_WRONLY)) reads++;
    return original.call(fs, file, flags, mode);
  };
  try { await generator.copyTemplates(project, assessment, recommendation); }
  finally { fs.openSync = original; }
  assert.equal(reads, 1);
});

const Recommender = require('../src/recommender');
const inquirer = require('inquirer');

for (const [method, industry, size, duration, complexity, change, expected] of [
  ['traditional', 'construction', 'small', 'short', 'simple', 'rarely', [
    'project_charter_template.md', 'project_management_plan_template.md',
    'work_breakdown_structure_template.md', 'status_report_template.md',
    'construction_project_charter.md', 'construction_risk_register.md'
  ]],
  ['agile', 'software_development', 'small', 'short', 'simple', 'constantly', [
    'product_backlog_template.md', 'sprint_planning_template.md', 'sprint_retrospective_template.md',
    'user_story_template.md', 'software_project_charter.md', 'software_risk_register.md'
  ]],
  ['hybrid', 'general', 'medium', 'medium', 'moderate', 'occasionally', [
    'hybrid_project_charter_template.md', 'hybrid_release_planning_template.md',
    'integrated_change_strategy_template.md', 'progressive_acceptance_plan_template.md'
  ]]
]) {
  test('real checkout writes the complete ' + method + ' draft set and selected GitHub files', async t => {
    const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'generator-project-')));
    t.after(() => fs.rmSync(project, { recursive: true, force: true }));
    const assessment = {
      projectName: 'Locker Pilot', industry, teamSize: size, duration, complexity,
      changeFrequency: change, stakeholderTypes: ['executive'], experience: 'beginner'
    };
    const recommendation = new Recommender().recommend(assessment);
    assert.equal(recommendation.methodology, method);
    // Supply only the human choices. All reads, transformations and writes use the CLI implementation.
    t.mock.method(inquirer, 'prompt', async ([question]) => {
      if (question.name === 'outputDir') return { outputDir: project };
      if (question.name === 'visibility') return { visibility: 'private' };
      if (question.name === 'reviewed') return { reviewed: true };
      assert.equal(question.name, 'selectedIntegrations');
      assert.ok(question.choices.every(choice => !choice.checked));
      return { selectedIntegrations: ['github'] };
    });
    await new TemplateGenerator().generateTemplates(assessment, recommendation);
    assert.deepEqual(fs.readdirSync(path.join(project, 'templates')).sort(), [...expected].sort());
    const read = file => fs.readFileSync(path.join(project, file), 'utf8');
    const summary = read('README.md');
    assert.match(summary, /Heuristic score:/);
    assert.doesNotMatch(summary, /confidence:/i);
    for (const name of expected) {
      const contents = read('templates/' + name);
      assert.ok(contents.length > 1000, name);
      assert.match(contents, /^# .+/m);
      assert.match(contents, /Draft for Locker Pilot/);
      assert.doesNotMatch(contents, /Canonical location:|\]\(\.\.\//);
      assert.ok(summary.includes('](templates/' + name + ')'));
    }
    assert.match(read('docs/SETUP_INSTRUCTIONS.md'), /Project Setup Instructions/);
    assert.ok(read('integrations/github-setup.md').length > 100);
    assert.ok(read('.github/workflows/project-automation.yml').length > 100);
  });
}

test('missing and redirected canonical sources fail before any destination prompt', async t => {
  const { generator, assessment, recommendation, outside } = fixture(t);
  const name = 'product_backlog_template.md';
  recommendation.templates = [name];
  t.mock.method(inquirer, 'prompt', () => assert.fail('preflight was bypassed'));
  const sourceDir = path.join(generator.rootPath, 'domains', 'delivery', 'templates', 'agile');
  fs.mkdirSync(sourceDir, { recursive: true });
  await assert.rejects(generator.generateTemplates(assessment, recommendation), /Missing required template/);
  fs.symlinkSync(path.join(outside, 'protected.md'), path.join(sourceDir, name));
  await assert.rejects(generator.generateTemplates(assessment, recommendation), /ELOOP|Unsafe/);
});

test('all method and industry combinations resolve including optional role and complexity drafts', () => {
  const engine = new Recommender();
  const generator = new TemplateGenerator();
  for (const methodology of ['traditional', 'agile', 'hybrid']) {
    for (const industry of ['construction', 'software_development', 'general', 'financial_services',
      'healthcare_pharmaceutical', 'information_technology']) {
      const assessment = { projectName: 'Pilot', industry, teamSize: 'large', duration: 'long',
        complexity: 'complex', changeFrequency: 'occasionally' };
      const templates = engine.getRecommendedTemplates(methodology, assessment);
      const prepared = generator.prepareTemplates(assessment, { methodology, templates });
      assert.deepEqual(prepared.map(item => item.name), templates);
      assert.equal(new Set(templates).size, templates.length);
      assert.ok(prepared.every(item => item.content.length > 1000));
      assert.ok(!templates.includes('clinical_trial_project_charter.md'));
    }
  }
});

test('reject ambiguous output roots before creating files', async t => {
  const generator = new TemplateGenerator();
  const assessment = {
    projectName: 'Locker Pilot', industry: 'construction', teamSize: 'small', duration: 'short',
    complexity: 'simple', changeFrequency: 'rarely', stakeholderTypes: ['executive'], experience: 'beginner'
  };
  const recommendation = new Recommender().recommend(assessment);
  let outputDir;
  t.mock.method(inquirer, 'prompt', async ([question]) => {
    assert.equal(question.name, 'outputDir');
    return { outputDir };
  });
  for (outputDir of ['', ' ', '../other', 'draft/../other', 'draft\\..\\other', 'C:draft', '//server/share', 'draft\nother']) {
    await assert.rejects(generator.generateTemplates(assessment, recommendation), /local project directory/);
  }
});

test('interactive generation retries with the same answers and creates only requested local files', async t => {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'draft-selection-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const sentinel = path.join(temp, 'README.md');
  fs.writeFileSync(sentinel, 'edited project');
  const profile = {
    projectName: 'Pilot', industry: 'construction', teamSize: 'small', duration: 'short',
    complexity: 'simple', changeFrequency: 'rarely', stakeholderTypes: ['executive'], experience: 'beginner'
  };
  const generator = new TemplateGenerator();
  const answers = [];
  t.mock.method(inquirer, 'prompt', async ([q]) => {
    if (q.name === 'selectedIntegrations') assert.ok(q.choices.every(c => !c.checked));
    if (q.name === 'reviewed') assert.equal(q.default, false);
    const answer = answers.shift();
    assert.ok(answer && Object.hasOwn(answer, q.name), q.name);
    return answer;
  });
  for (const [mode, charter] of [
    ['none', 'project-charter-simple.md'], ['private', 'traditional-project-charter-template.md'],
    ['restricted', 'project_charter_template.md'], ['public', 'construction_project_charter.md']
  ]) {
    const dest = path.join(temp, mode);
    const recommendation = new Recommender().recommend(profile);
    answers.push({ charter }, { outputDir: '../bad' }, { retry: true }, { outputDir: temp }, { retry: true },
      { outputDir: dest }, { selectedIntegrations: mode === 'none' ? [] : ['github'] });
    if (mode !== 'none') answers.push({ visibility: mode }, { reviewed: true });
    recommendation.templates = await generator.selectCharter(recommendation);
    const files = await generator.generateTemplates(profile, recommendation, { retry: true });
    assert.deepEqual(files.filter(name => name.includes('charter')), [charter]);
    assert.match(fs.readFileSync(path.join(dest, 'templates', charter), 'utf8'), /Draft for Pilot/);
    assert.equal(fs.existsSync(path.join(dest, '.github')), mode !== 'none');
    assert.equal(fs.existsSync(path.join(dest, 'integrations')), mode !== 'none');
    if (mode !== 'none') assert.ok(fs.readFileSync(path.join(dest, 'integrations/github-setup.md'), 'utf8').includes('(' + mode + ')'));
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'edited project');
  }
  const recommendation = new Recommender().recommend(profile);
  answers.push({ outputDir: temp }, { retry: false });
  assert.equal(await generator.generateTemplates(profile, recommendation, { retry: true }), null);
  const cancelled = path.join(temp, 'cancelled');
  answers.push({ outputDir: cancelled }, { selectedIntegrations: ['github'] }, { visibility: 'public' }, { reviewed: false });
  assert.equal(await generator.generateTemplates(profile, recommendation, { retry: true }), null);
  assert.deepEqual(fs.readdirSync(cancelled), []);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'edited project');
  assert.deepEqual(answers, []);
});
