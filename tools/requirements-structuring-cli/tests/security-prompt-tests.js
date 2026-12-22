const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const LLMClient = require('../src/llm-client');

const names = [
  '00-detect-ambiguity.md', '01-structure-requirements.md',
  '02-correct-business-objects.md', '03-generate-ucs-template.md',
  '04-identify-gaps.md', '05-suggest-test-cases.md',
  '06-discover-implicit-reqs.md', '07-refine-from-feedback.md',
  '08-classify-quality-attributes-v1.md'
];
const selected = '01-structure-requirements.md';

async function withFixture(callback) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'prompt-input-'));
  const prompts = path.join(root, 'prompts');
  try {
    fs.mkdirSync(prompts);
    fs.mkdirSync(path.join(root,'src'));
    for (const file of ['llm-client.js','security.js','nfr-data-input.js','provider-policy.js','provider-consent.js']) {
      fs.copyFileSync(path.join(__dirname,'../src',file),path.join(root,'src',file));
    }
    const dependencies = path.join(__dirname,'../node_modules');
    if (fs.existsSync(dependencies)) fs.symlinkSync(dependencies,path.join(root,'node_modules'),'dir');
    for (const name of names) fs.writeFileSync(path.join(prompts,name),'fixture '+name);
    fs.writeFileSync(path.join(root,'outside.md'),'synthetic outside document');
    const Fixture = require(path.join(root,'src','llm-client.js'));
    const read = name => Fixture.prototype.loadPrompt.call({},name);
    await callback(root,prompts,read);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

module.exports = [
  ['Bundled prompt names are preserved and arbitrary paths are rejected',async()=>withFixture(async(root,prompts,read)=>{
    for(const name of names) {
      assert.equal(await read(name),'fixture '+name);
      const installed = path.join(__dirname,'../prompts',name);
      assert.equal(await LLMClient.prototype.loadPrompt.call({},name),fs.readFileSync(installed,'utf8'));
    }
    fs.writeFileSync(path.join(prompts,'custom.md'),'not a bundled template');
    for (const name of ['../outside.md',path.join(root,'outside.md'),'..\\outside.md','C:outside.md','custom.md','bad\0.md',null,{},'../package.json']) {
      await assert.rejects(read(name));
    }
    fs.unlinkSync(path.join(prompts,selected));
    await assert.rejects(read(selected));
  })],
  ['Bundled prompt loader rejects linked files, redirected directories and oversized input',async()=>withFixture(async(root,prompts,read)=>{
    const target = path.join(prompts,selected);
    fs.unlinkSync(target);
    fs.symlinkSync(path.join(root,'outside.md'),target);
    await assert.rejects(read(selected));
    fs.unlinkSync(target);
    fs.linkSync(path.join(root,'outside.md'),target);
    await assert.rejects(read(selected));
    fs.unlinkSync(target);
    fs.writeFileSync(target,Buffer.alloc(2_000_001,65));
    await assert.rejects(read(selected));
    fs.renameSync(prompts,path.join(root,'previous-prompts'));
    fs.writeFileSync(path.join(root,selected),'outside prompt');
    fs.symlinkSync(root,prompts,'dir');
    await assert.rejects(read(selected));
  })]
];
