import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const cases = ['ordinary','mapped','leaf-link','parent-link','hardlink','mapped-link','catalog-link',
  'catalog-hardlink','catalog-parent-link','mapping-link','decisions-link','alternate-escape','absolute','traversal'];

for (const scenario of cases) {
  test(`curated validation and domain synchronization: ${scenario}`, () => {
    const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-domain-')));
    try {
      const root = path.join(temp,'repo');
      const outside = path.join(temp,'outside');
      const templates = path.join(root,'templates');
      const meta = path.join(root,'meta');
      fs.mkdirSync(templates,{recursive:true});
      fs.mkdirSync(meta);
      fs.mkdirSync(outside);
      const file = path.join(outside,'entry.md');
      const body = '---\ndomain: Delivery\n---\n# Synthetic\n';
      fs.writeFileSync(file,body);
      fs.writeFileSync(path.join(templates,'entry.md'),body);
      const item={path:'templates/entry.md',title:'Synthetic entry',domain:'Delivery'};
      const mappings=[];
      if(scenario==='mapped'||scenario==='mapped-link'){
        mappings.push({path:item.path,domain:{primary:'Planning'}});
        item.domain='Planning';
      }
      if(scenario==='leaf-link'||scenario==='mapped-link'||scenario==='hardlink'){
        fs.unlinkSync(path.join(templates,'entry.md'));
        (scenario==='hardlink'?fs.linkSync:fs.symlinkSync)(file,path.join(templates,'entry.md'));
      }
      if(scenario==='parent-link'){
        fs.symlinkSync(outside,path.join(templates,'redirect'),'dir');
        item.path='templates/redirect/entry.md';
      }
      if(scenario==='alternate-escape') item.alternate_paths=['../outside/entry.md'];
      if(scenario==='absolute') item.path=path.join(templates,'entry.md');
      if(scenario==='traversal') item.path='templates/../templates/entry.md';
      const mapping=JSON.stringify({mappings});
      const decisions=JSON.stringify({decisions:[]});
      for (const [name,content,linked] of [
        ['domain-mapping.json',mapping,scenario==='mapping-link'],
        ['domain-review-decisions.json',decisions,scenario==='decisions-link']]) {
        if(linked){
          fs.writeFileSync(path.join(outside,name),content);
          fs.symlinkSync(path.join(outside,name),path.join(meta,name));
        } else fs.writeFileSync(path.join(meta,name),content);
      }
      const catalog=path.join(templates,'templates.json');
      const asJson=JSON.stringify({templates:[item]})+'\n';
      if(scenario==='catalog-parent-link'){
        fs.renameSync(templates,path.join(outside,'templates'));
        fs.symlinkSync(path.join(outside,'templates'),templates,'dir');
        fs.writeFileSync(catalog,asJson);
      } else if(scenario==='catalog-link'||scenario==='catalog-hardlink'){
        const external=path.join(outside,'catalog.json');
        fs.writeFileSync(external,asJson);
        (scenario==='catalog-link'?fs.symlinkSync:fs.linkSync)(external,catalog);
      } else fs.writeFileSync(catalog,asJson);
      const checks=[
        spawnSync(process.execPath,[path.join(scripts,'validate-curated-templates.js')],{cwd:root,encoding:'utf8'}),
        spawnSync(process.execPath,[path.join(scripts,'sync-catalog-domains.js'),'--check'],{cwd:root,encoding:'utf8'})
      ];
      const good=scenario==='ordinary'||scenario==='mapped';
      if(good){
        for(const r of checks) assert.equal(r.status,0,r.stderr);
        item.domain='Uncertainty';
        fs.writeFileSync(catalog,JSON.stringify({templates:[item]})+'\n');
        const updated=spawnSync(process.execPath,[path.join(scripts,'sync-catalog-domains.js')],{cwd:root,encoding:'utf8'});
        assert.equal(updated.status,0,updated.stderr);
        assert.equal(JSON.parse(fs.readFileSync(catalog,'utf8')).templates[0].domain,scenario==='mapped'?'Planning':'Delivery');
        assert.equal(fs.readFileSync(catalog,'utf8').endsWith('\n'),true);
        assert.equal(fs.readdirSync(templates).some(name=>name.startsWith('.catalog-')),false);
      }else{
        // Check both consumers and the write path: rejection must preserve external data.
        for(const r of checks) assert.notEqual(r.status,0,r.stdout);
        const update=spawnSync(process.execPath,[path.join(scripts,'sync-catalog-domains.js')],{cwd:root,encoding:'utf8'});
        assert.notEqual(update.status,0,update.stdout);
        assert.equal(fs.readFileSync(catalog,'utf8'),asJson);
      }
      assert.equal(fs.readFileSync(file,'utf8'),body);
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  });
}
