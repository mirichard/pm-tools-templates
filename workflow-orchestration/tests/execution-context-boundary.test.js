import assert from 'node:assert/strict';
import {ExecutionContext} from '../src/engine/ExecutionContext.js';

function fixture() { return new ExecutionContext({executionId:'fixture-execution',workflowId:'fixture-workflow',context:{item:{value:7}}}); }

test('execution context refuses unsafe variable keys and prototype traversal',()=>{
  const c=fixture();
  for (const name of ['__proto__','constructor','item.prototype','item.__proto__','item..value']) {
    // Map storage remains prototype-neutral; unsafe selectors cannot read it.
    c.setVariable(name,1);
    assert.equal(c.getVariable(name),undefined);
    assert.equal(c.hasVariable(name),false);
  }
  assert.equal(c.getVariable('item.value'),7);
  assert.equal(c.getVariable('item.toString'),undefined);
  assert.equal(c.getVariable(null),undefined);
});

test('returned context object cannot install a getter executed by variable lookup',()=>{
  const c=fixture();
  let count=0;
  Object.defineProperty(c.getVariable('item'),'derived',{enumerable:true,get(){count++;return true;}});
  assert.equal(c.getVariable('item.derived'),undefined);
  assert.equal(c.hasVariable('item.derived'),false);
  assert.equal(count,0);
});

test('explicit step output keys resolve before nested fallback',()=>{
  const c=fixture();
  c.addStep('approval','completed',false,null,10);
  assert.equal(c.hasVariable('approval.result'),true);
  assert.equal(c.getVariable('approval.result'),false);
  assert.equal(c.getVariable('approval.status'),'completed');
  assert.equal(c.getVariable('approval.duration'),10);
});
