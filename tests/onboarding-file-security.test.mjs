import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const sources = process.env.ONBOARDING_TEST_SOURCE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'onboarding');
function fixture(t) {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'onboarding-security-')));
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const repo = path.join(temp, 'repo');
    const scriptDir = path.join(repo, 'onboarding');
    fs.mkdirSync(scriptDir, { recursive: true });
    for (const name of ['interactive-onboarding.js', 'safe-project-files.js']) {
        const source = path.join(sources, name);
        if (fs.existsSync(source)) fs.copyFileSync(source, path.join(scriptDir, name));
    }
    const Onboarding = createRequire(import.meta.url)(path.join(scriptDir, 'interactive-onboarding.js'));
    const app = Object.create(Onboarding.prototype);
    const project = path.join(temp, 'project');
    const external = path.join(temp, 'external');
    fs.mkdirSync(project);
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(repo, 'valid.md'), '# Valid template');
    fs.writeFileSync(path.join(external, 'secret.md'), '# Synthetic private marker');
    app.userProfile = { selectedTemplates: [], experience: 'New to PM', projectType: 'Software', methodology: 'Agile', teamSize: 'Small', timeline: 'Short' };
    return { app, project, external };
}
function template(name, source) { return { name, path: source, description: 'Fixture' }; }

test('onboarding copies ordinary templates and creates missing placeholders', async t => {
    const { app, project } = fixture(t);
    app.userProfile.selectedTemplates = [template('Valid template', 'valid.md'), template('Missing template', 'missing.md')];
    await app.copyTemplates(project);
    assert.equal(fs.readFileSync(path.join(project, 'templates', 'Valid template'), 'utf8'), '# Valid template');
    assert.match(fs.readFileSync(path.join(project, 'templates', 'Missing template'), 'utf8'), /^# Missing template/);
});
test('onboarding cannot copy a source outside its template root', async t => {
    const { app, project } = fixture(t);
    app.userProfile.selectedTemplates = [template('Unsafe template', '../external/secret.md')];
    await app.copyTemplates(project);
    assert.equal(fs.existsSync(path.join(project, 'templates', 'Unsafe template')), false);
});
test('onboarding cannot write through a redirected templates directory', async t => {
    const { app, project, external } = fixture(t);
    fs.symlinkSync(external, path.join(project, 'templates'), 'dir');
    app.userProfile.selectedTemplates = [template('Unsafe output', 'valid.md')];
    await app.copyTemplates(project);
    assert.deepEqual(fs.readdirSync(external), ['secret.md']);
});
for (const type of ['symlink', 'hardlink']) test('onboarding cannot overwrite a ' + type + ' output', async t => {
    const { app, project, external } = fixture(t);
    fs.mkdirSync(path.join(project, 'templates'));
    const target = path.join(external, 'secret.md');
    const dest = path.join(project, 'templates', 'Linked output');
    if (type === 'symlink') fs.symlinkSync(target, dest); else fs.linkSync(target, dest);
    app.userProfile.selectedTemplates = [template('Linked output', 'valid.md')];
    await app.copyTemplates(project);
    assert.equal(fs.readFileSync(target, 'utf8'), '# Synthetic private marker');
});
test('onboarding cannot use a traversing generated filename', async t => {
    const { app, project, external } = fixture(t);
    app.userProfile.selectedTemplates = [template('../../external/novel.md', 'valid.md')];
    await app.copyTemplates(project);
    assert.equal(fs.existsSync(path.join(external, 'novel.md')), false);
});
test('onboarding refuses a linked generated README', async t => {
    const { app, project, external } = fixture(t);
    fs.symlinkSync(path.join(external, 'secret.md'), path.join(project, 'README.md'));
    await assert.rejects(app.generateProjectReadme(project, 'Test project'), /Unsafe existing project file/);
    assert.equal(fs.readFileSync(path.join(external, 'secret.md'), 'utf8'), '# Synthetic private marker');
});
test('onboarding generated-file API rejects arbitrary paths and drive-relative components', t => {
    const { project } = fixture(t);
    const { writeProjectFile } = createRequire(import.meta.url)(path.join(sources, 'safe-project-files.js'));
    assert.throws(() => writeProjectFile(project, path.join(project, 'wrong.md'), 'unexpected'), /safe path components/);
    assert.throws(() => writeProjectFile(project, ['templates', '../wrong.md'], 'unexpected'));
    assert.throws(() => writeProjectFile(project, ['templates', 'C:wrong.md'], 'unexpected'));
    assert.equal(fs.existsSync(path.join(project, 'wrong.md')), false);
    writeProjectFile(project, ['templates', 'valid.md'], '# Valid');
    assert.equal(fs.readFileSync(path.join(project, 'templates', 'valid.md'), 'utf8'), '# Valid');
});

test('directory creation shares the generated-file safe-component boundary', t => {
    const { project, external } = fixture(t);
    const files = createRequire(import.meta.url)(path.join(sources, 'safe-project-files.js'));
    assert.equal(files.ensureDirectory, undefined, 'absolute-path walker is internal');
    for (const components of [
        path.join(project, 'wrong'), [], ['../external'], ['plans', '..'],
        ['C:wrong'], ['plans', 'a/b'], ['plans', 'a\\b'], [''],
    ]) {
        assert.throws(() => files.createProjectDirectory(project, components));
    }
    assert.deepEqual(fs.readdirSync(project), []);
    assert.deepEqual(fs.readdirSync(external), ['secret.md']);
    const expected = path.join(project, 'planning', 'nested');
    assert.equal(files.createProjectDirectory(project, ['planning', 'nested']), expected);
    assert.equal(files.createProjectDirectory(project, ['planning', 'nested']), expected);
    assert.equal(fs.lstatSync(expected).isDirectory(), true);
});

test('onboarding creates the six expected project folders without redirecting', async t => {
    const { app, project } = fixture(t);
    await app.createProjectStructure(project);
    await app.createProjectStructure(project);
    assert.deepEqual(fs.readdirSync(project).sort(),
        ['closure', 'documents', 'execution', 'monitoring', 'planning', 'templates']);
    for (const entry of fs.readdirSync(project)) {
        assert.equal(fs.lstatSync(path.join(project, entry)).isDirectory(), true);
    }
});

test('onboarding project structure refuses a linked directory without touching its target', async t => {
    const { app, project, external } = fixture(t);
    fs.symlinkSync(external, path.join(project, 'templates'), 'dir');
    await assert.rejects(app.createProjectStructure(project), /Unsafe project directory/);
    assert.deepEqual(fs.readdirSync(external), ['secret.md']);
    assert.equal(fs.readFileSync(path.join(external, 'secret.md'), 'utf8'), '# Synthetic private marker');
});

test('initial project setup uses the validated nested project directory', async t => {
    const { app, project } = fixture(t);
    t.mock.method(process, 'cwd', () => project);
    app.askInput = async () => 'Fixture Project';
    app.userProfile.selectedTemplates = [template('Valid template', 'valid.md')];
    await app.setupProject();
    const generated = path.join(project, 'my-projects', 'fixture-project');
    assert.equal(fs.readFileSync(path.join(generated, 'templates', 'Valid template'), 'utf8'), '# Valid template');
    assert.match(fs.readFileSync(path.join(generated, 'README.md'), 'utf8'), /^# Fixture Project/);
    assert.deepEqual(fs.readdirSync(generated).sort(),
        ['README.md', 'closure', 'documents', 'execution', 'monitoring', 'planning', 'templates']);
});
