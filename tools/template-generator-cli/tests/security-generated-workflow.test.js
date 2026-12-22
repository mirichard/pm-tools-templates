const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const IntegrationManager = require(process.env.INTEGRATIONS_TEST_SOURCE || '../src/integrations');
const manager = new IntegrationManager();

for (const methodology of ['Agile', 'Traditional', 'Hybrid']) {
  test(methodology + ': generated workflow treats project fields as data', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'generated-workflow-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const marker = 'unexpected-command-marker';
    const hostile = 'Project $(touch ' + marker + ') "${{ github.token }}"\n::warning::synthetic';
    const assessment = { projectName: hostile, teamSize: hostile, complexity: hostile, duration: hostile, industry: hostile };
    const workflow = manager['generate' + methodology + 'GitHubWorkflow'](assessment);
    assert.ok(!workflow.includes(hostile));
    assert.ok(!workflow.includes('${{ github.token }}'));
    assert.match(workflow, /^permissions: \{\}$/m);
    assert.match(workflow, /^    permissions:\n      issues: write$/m);
    assert.doesNotMatch(workflow, /contents:|write-all|read-all/);
    if (methodology === 'Hybrid') return;
    const env = {};
    for (const match of workflow.matchAll(/^          ([A-Z_]+_B64): "([A-Za-z0-9+/=]*)"$/gm)) env[match[1]] = match[2];
    assert.equal(Object.keys(env).length, 3);
    const commands = workflow.split('        run: |\n').at(-1).split('\n').filter(Boolean).map(line => line.slice(10)).join('\n');
    const result = spawnSync('bash', ['-e', '-c', commands], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(path.join(dir, marker)), false);
    assert.ok(result.stdout.includes('Project $(touch ' + marker + ') "${{ github.token }}" ::warning::synthetic'));
    assert.ok(!result.stdout.split('\n').some(line => line.startsWith('::')));
  });
}

test('Issue form values cannot introduce a YAML key or structure', () => {
  const assessment = { projectName: 'Name: "Quoted"\nlabels: injected' };
  for (const form of [manager.generateBugReportTemplate(assessment), manager.generateFeatureRequestTemplate(assessment)]) {
    const description = form.split('\n').find(line => line.startsWith('description: '));
    assert.match(JSON.parse(description.slice('description: '.length)), /Name: "Quoted" labels: injected$/);
    assert.equal(form.split('\n').filter(line => line.startsWith('labels:')).length, 1);
  }
});

test('Setup guide uses a constrained repository slug in shell examples', () => {
  const guide = manager.generateGitHubSetupGuide({ projectName: '-Demo $(touch marker) ; "xyz"' }, { methodology: 'agile' });
  assert.match(guide, /Suggested repository name: demo-touch-marker-xyz\./);
  assert.doesNotMatch(guide, /gh repo create|git add \.|git push|Allow all actions|Admin access/);
  assert.match(guide, /git add -- README.md/);
  assert.match(guide, /git diff --cached/);
});
