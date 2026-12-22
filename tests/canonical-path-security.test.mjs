import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../scripts/', import.meta.url));
for (const scenario of ['ordinary','legacy-array','escape','absolute','leaf-link','parent-link','hardlink','directory','alternate-escape','alternate-parent-link-missing','catalog-link','alternate-missing','bare-escape','oversized-catalog','missing-templates-list','invalid-templates-list','invalid-template-record','invalid-canonical-value','invalid-bare-path-value','invalid-alternate-value','invalid-alternate-string','pathless-alternate-escape','pathless-alternate-safe']) {
  test(`canonical gate ${scenario}`,()=>{
    const temp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'canonical-path-')));
    try {
      const root=path.join(temp,'repo');
      const outside=path.join(temp,'outside');
      fs.mkdirSync(path.join(root,'scripts'),{recursive:true});
      fs.mkdirSync(path.join(root,'templates'));
      fs.mkdirSync(outside);
      const secret=path.join(outside,'example.md');
      fs.writeFileSync(secret,'outside fixture');
      fs.writeFileSync(path.join(root,'templates/valid.md'),'# Valid');
      for(const name of ['validate_canonical_paths.py','validate-canonical-paths.js','generate-docs.js']) fs.copyFileSync(path.join(source,name),path.join(root,'scripts',name));
      let selected='./templates/valid.md';
      const item={title:'Fixture',path:selected,canonical_path:selected};
      if(scenario==='escape') selected='templates/../../outside/example.md';
      if(scenario==='absolute') selected=secret;
      if(scenario==='directory') selected='templates';
      if(scenario==='leaf-link'||scenario==='hardlink'){
        selected='templates/linked.md';
        (scenario==='leaf-link'?fs.symlinkSync:fs.linkSync)(secret,path.join(root,selected));
      }
      if(scenario==='parent-link'){
        fs.symlinkSync(outside,path.join(root,'templates/linked'),'dir');
        selected='templates/linked/example.md';
      }
      Object.assign(item,{path:selected,canonical_path:selected});
      if(scenario==='alternate-escape') item.alternate_paths=['templates/../../outside/example.md'];
      if(scenario==='alternate-parent-link-missing'){
        fs.symlinkSync(outside,path.join(root,'templates/linked'),'dir');
        item.alternate_paths=['templates/linked/does-not-exist.md'];
      }
      if(scenario==='bare-escape') item.path='templates/../../outside/example.md';
      if(scenario==='alternate-missing') item.alternate_paths=['templates/missing.md'];
      if(scenario==='invalid-canonical-value') item.canonical_path=false;
      if(scenario==='invalid-bare-path-value') item.path=false;
      if(scenario==='invalid-alternate-value') item.alternate_paths=false;
      if(scenario==='invalid-alternate-string') item.alternate_paths='templates/../../outside/example.md';
      if(scenario==='pathless-alternate-escape'||scenario==='pathless-alternate-safe'){
        delete item.canonical_path;
        delete item.path;
        item.alternate_paths=[scenario==='pathless-alternate-escape'?'templates/../../outside/example.md':'./templates/valid.md'];
      }
      let data=scenario==='legacy-array'?[item]:{templates:[item]};
      if(scenario==='missing-templates-list') data={};
      if(scenario==='invalid-templates-list') data={templates:{}};
      if(scenario==='invalid-template-record') data={templates:[42]};
      const catalog=JSON.stringify(data) + (scenario==='oversized-catalog' ? ' '.repeat(8*1024*1024) : '');
      if(scenario==='catalog-link'){
        fs.writeFileSync(path.join(outside,'catalog.json'),catalog);
        fs.symlinkSync(path.join(outside,'catalog.json'),path.join(root,'templates/templates.json'));
      } else fs.writeFileSync(path.join(root,'templates/templates.json'),catalog);
      for(const [program,args] of [[process.execPath,['scripts/validate-canonical-paths.js','--strict']],['python3',['scripts/validate_canonical_paths.py']]]){
        const r=spawnSync(program,args,{cwd:root,encoding:'utf8'});
        assert.equal(r.status,scenario==='ordinary'||scenario==='legacy-array'||scenario==='pathless-alternate-safe'||(scenario==='alternate-missing'&&program===process.execPath)?0:1,`${program}: ${r.stdout} ${r.stderr}`);
      }
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
  });
}
