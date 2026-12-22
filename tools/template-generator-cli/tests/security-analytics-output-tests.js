const assert = require('node:assert/strict');
const fs = require('fs-extra');
const os = require('node:os');
const path = require('node:path');
const { UsageAnalyticsCollector } = require('../src/ecosystem-gateway');

const assessment = {
  projectName: 'Private project', industry: 'software_development', teamSize: 'medium',
  duration: 'medium', complexity: 'moderate', changeFrequency: 'occasionally',
  stakeholderTypes: ['technical'], experience: 'intermediate'
};
const recommendation = { methodology: 'agile', confidence: 85, reasoning: 'Example' };
const timestamp = 1700000000000;
const session = 'session-' + timestamp + '-' + 'a'.repeat(32);

function fixture() {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-output-')));
  const directory = path.join(temp, 'analytics');
  const collector = Object.create(UsageAnalyticsCollector.prototype);
  collector.analyticsPath = directory;
  return { temp, directory, collector, close: () => fs.rmSync(temp, { recursive: true, force: true }) };
}

module.exports = [
  ['Analytics session writes preserve record format, privacy and same-millisecond history', async () => {
    const f = fixture();
    const now = Date.now;
    try {
      fs.mkdirSync(f.directory);
      Date.now = () => timestamp;
      await f.collector.captureProjectSetup(assessment, recommendation);
      await f.collector.captureProjectSetup(assessment, recommendation);
      const files = fs.readdirSync(f.directory).sort();
      assert.equal(files.length, 2);
      for (const file of files) {
        const record = JSON.parse(fs.readFileSync(path.join(f.directory, file),'utf8'));
        assert.equal(file, 'project-setup-' + record.sessionId + '.json');
        assert.deepEqual(record.assessment, assessment);
        assert.deepEqual(record.recommendation, recommendation);
        if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(f.directory, file)).mode & 0o077, 0);
      }
      assert.equal((await f.collector.getUsageInsights()).totalProjects, 2);
    } finally { Date.now = now; f.close(); }
  }],
  ['Analytics writes reject existing symlink and hard-link targets without truncating them', async () => {
    if (process.platform === 'win32') return;
    const f = fixture();
    const now = Date.now;
    try {
      fs.mkdirSync(f.directory);
      const external = path.join(f.temp, 'outside');
      fs.writeFileSync(external, 'outside sentinel');
      Date.now = () => timestamp;
      f.collector.generateSessionId = () => session;
      for (const type of ['symlink','hardlink']) {
        const old = path.join(f.directory, 'project-setup-' + timestamp + '.json');
        const fresh = path.join(f.directory, 'project-setup-' + session + '.json');
        if (type === 'symlink') { fs.symlinkSync(external, old); fs.symlinkSync(external, fresh); }
        else { fs.linkSync(external, old); fs.linkSync(external, fresh); }
        await assert.rejects(() => f.collector.captureProjectSetup(assessment, recommendation));
        assert.equal(fs.readFileSync(external,'utf8'), 'outside sentinel');
        fs.unlinkSync(old); fs.unlinkSync(fresh);
      }
    } finally { Date.now = now; f.close(); }
  }],
  ['Analytics writes and insights reject a linked analytics directory', async () => {
    if (process.platform === 'win32') return;
    const f = fixture();
    try {
      const outside = path.join(f.temp, 'outside');
      fs.mkdirSync(outside);
      fs.symlinkSync(outside, f.directory, 'dir');
      await assert.rejects(() => f.collector.captureProjectSetup(assessment,recommendation));
      assert.deepEqual(fs.readdirSync(outside), []);
      assert.ok((await f.collector.getUsageInsights()).error);
    } finally { f.close(); }
  }],
  ['Analytics write does not publish or remove substituted directory entries after open', async () => {
    if (process.platform === 'win32') return;
    const f = fixture();
    const realOpen = fs.promises.open;
    try {
      fs.mkdirSync(f.directory);
      f.collector.generateSessionId = () => session;
      let switched = false;
      fs.promises.open = async (...args) => {
        const handle = await realOpen(...args);
        if (args[0] === path.join(f.directory, 'project-setup-' + session + '.json')) {
          fs.renameSync(f.directory,path.join(f.temp,'original'));
          fs.mkdirSync(f.directory);
          fs.writeFileSync(args[0],'replacement');
          switched = true;
        }
        return handle;
      };
      await assert.rejects(() => f.collector.captureProjectSetup(assessment,recommendation));
      assert.equal(switched,true);
      assert.equal(fs.readFileSync(path.join(f.directory,'project-setup-' + session + '.json'),'utf8'),'replacement');
      assert.equal(fs.readFileSync(path.join(f.temp,'original','project-setup-' + session + '.json'),'utf8'),'');
    } finally { fs.promises.open = realOpen; f.close(); }
  }],
  ['Analytics insights count only regular JSON entries and bound enumeration', async () => {
    const f = fixture();
    const realOpenDir = fs.promises.opendir;
    try {
      fs.mkdirSync(f.directory);
      fs.writeFileSync(path.join(f.directory,'old.json'),'{}');
      fs.mkdirSync(path.join(f.directory,'directory.json'));
      assert.equal((await f.collector.getUsageInsights()).totalProjects,1);
      let reads = 0;
      let closed = false;
      fs.promises.opendir = async () => ({
        async read() { reads++; return { isFile: () => false }; },
        async close() { closed = true; }
      });
      const result = await f.collector.getUsageInsights();
      assert.match(result.error,/supported entry count/);
      assert.equal(reads,10_001);
      assert.equal(closed,true);
    } finally { fs.promises.opendir = realOpenDir; f.close(); }
  }],
];
