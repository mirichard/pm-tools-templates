const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const RequirementsParser = require('../src/parser');
const { loadNFRInput } = require('../src/nfr-input');

const groups = [
  ['requirements markdown accepts ordinary text and rejects oversized input before parsing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'requirements-file-'));
    try {
      const file = path.join(root,'input.md');
      fs.writeFileSync(file,'# Use Case ID\nUC-01\n# Use Case Name\nExample\n# Basic Flow\n1. Review');
      const parser = new RequirementsParser();
      assert.equal((await parser.parse(file)).useCaseId,'UC-01');
      assert.equal((await parser.parse(path.relative(process.cwd(),file))).useCaseId,'UC-01');
      for(const invalid of [null,undefined,42,'','bad\0.md']) await assert.rejects(parser.parse(invalid), /local requirements input filename/);
      fs.writeFileSync(file,Buffer.alloc(2_000_001,32));
      await assert.rejects(parser.parse(file), /bounded|size/);
      assert.throws(() => parser.parseContent(' '.repeat(2_000_001)), /bounded|size/);
      await assert.rejects(parser.parse(path.join(root,'missing.md')), /not found/);
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
  }],
  ['structured NFR input preserves BOM and rejects oversized whitespace before parsing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'nfr-file-'));
    try {
      const file = path.join(root,'input.json');
      const input={useCaseId:'UC-01',useCaseName:'Example',steps:[{stepId:'1',actor:'User',action:'reviews',businessObject:'Item'}]};
      fs.writeFileSync(file,'\uFEFF'+JSON.stringify(input));
      assert.deepEqual(await loadNFRInput(file),input);
      fs.appendFileSync(file,' '.repeat(2_000_000));
      await assert.rejects(loadNFRInput(file),/Unable to read/);
      await assert.rejects(loadNFRInput(root),/Unable to read/);
      await assert.rejects(loadNFRInput(path.join(root,'missing.json')),/Missing NFR input file/);
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
  }]
];
module.exports = async runner => {
  for(const [name,fn] of groups) await runner.test(name,async()=>{await fn();return true;});
};
if(require.main===module) for(const [name,fn] of groups) require('node:test').test(name,fn);
