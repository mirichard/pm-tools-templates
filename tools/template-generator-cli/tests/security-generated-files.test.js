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
