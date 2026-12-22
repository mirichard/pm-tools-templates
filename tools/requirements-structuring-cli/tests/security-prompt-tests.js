const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const LLMClient = require('../src/llm-client');
const security = require('../src/security');

async function withFixture(callback) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'prompt-input-'));
  const prompts = path.join(root, 'prompts');
  fs.mkdirSync(prompts);
  fs.writeFileSync(path.join(prompts,'fixture.md'),'ordinary prompt');
  fs.writeFileSync(path.join(root,'outside.md'),'synthetic outside document');
  try { await callback(root,prompts); }
  finally { fs.rmSync(root,{recursive:true,force:true}); }
}

async function readFixture(root, name) {
  return security.readContainedPrompt(root,name);
}

module.exports = [
  ['Prompt loading preserves ordinary local markdown and rejects traversal',async()=>withFixture(async(root,prompts)=>{
    assert.equal(await readFixture(prompts,'fixture.md'),'ordinary prompt');
    assert.ok((await LLMClient.prototype.loadPrompt.call({},'01-structure-requirements.md')).length > 0);
    for (const name of ['../outside.md',path.join(root,'outside.md'),'..\\outside.md','C:outside.md','fixture.md/../fixture.md','bad\0.md']) {
      await assert.rejects(readFixture(prompts,name));
    }
    await assert.rejects(readFixture(prompts,'missing.md'));
    await assert.rejects(LLMClient.prototype.loadPrompt.call({},'../package.json'));
  })],
  ['Prompt loading rejects linked files, redirected directories and oversized input',async()=>withFixture(async(root,prompts)=>{
    fs.symlinkSync(path.join(root,'outside.md'),path.join(prompts,'linked.md'));
    fs.linkSync(path.join(root,'outside.md'),path.join(prompts,'hard.md'));
    fs.writeFileSync(path.join(prompts,'large.md'),Buffer.alloc(2_000_001,65));
    for(const name of ['linked.md','hard.md','large.md']) await assert.rejects(readFixture(prompts,name));
    fs.renameSync(prompts,path.join(root,'previous-prompts'));
    fs.symlinkSync(root,prompts,'dir');
    await assert.rejects(readFixture(prompts,'outside.md'));
  })]
];
