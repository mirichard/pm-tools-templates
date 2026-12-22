import assert from 'node:assert/strict';
import { ConditionEvaluator } from '../src/engine/ConditionEvaluator.js';
import { ExecutionContext } from '../src/engine/ExecutionContext.js';

const fixture = () => [new ConditionEvaluator(), new ExecutionContext({executionId: 'fixture-execution', workflowId: 'fixture-workflow', context: {status: 'approved', attempts: 4}})];

test('explicit negative conditional branches prevent automation execution', async () => {
  const [e,c] = fixture();
  assert.equal(await e.evaluate({if: {operator: '>', left: '{{attempts}}', right: 3}, then: false, else: true}, c), false);
  assert.equal(await e.evaluate({if: false, then: true, else: false}, c), false);
  assert.equal(await e.evaluate({if: false, then: false, else: true}, c), true);
  assert.equal(await e.evaluate({if: true, then: false}, c), false);
  assert.equal(e.validateCondition({if: false, then: true, else: false}).valid, true);
});

test('negation awaits nested conditions and rejects malformed operands', async () => {
  const [e,c] = fixture();
  assert.equal(await e.evaluate({not: false}, c), true);
  assert.equal(await e.evaluate({not: {operator: '===', left: '{{status}}', right: 'other'}}, c), true);
  assert.equal(await e.evaluate({not: true}, c), false);
  assert.equal(e.validateCondition({not: false}).valid, true);
  await assert.rejects(e.evaluate({not: null}, c));
  await assert.rejects(e.evaluate({not: 0}, c));
});

test('conditions cannot select inherited operators or inherited operands', async () => {
  const [e,c] = fixture();
  for (const condition of [
    Object.create({operator:'===',left:1,right:1}),
    Object.assign(Object.create({left:1}),{operator:'===',right:1}),
    {operator:['==='],left:1,right:1},
    {operator:'===',left:undefined},
    {and:[true],operator:'===',left:1,right:1}
  ]) {
    await assert.rejects(e.evaluate(condition,c));
    assert.equal(e.validateCondition(condition).valid,false);
  }
});

test('custom registered functions and operators retain normal callable behavior', async () => {
  const [e,c] = fixture();
  e.registerFunction('twice',n=>n*2);
  e.registerOperator('equalNumber',(a,b)=>a===b);
  assert.equal(await e.evaluate({operator:'equalNumber',left:{function:'twice',arguments:[2]},right:4},c),true);
  assert.equal(await e.evaluate({operator:'===',left:{function:'isNotEmpty',arguments:['approved']},right:true},c),true);
  assert.equal(await e.evaluate({and:[true,{or:[false,true]}]},c),true);
  await assert.rejects(e.evaluate({operator:'===',left:{function:['twice'],arguments:[2]},right:4},c));
  await assert.rejects(e.evaluate({operator:'===',left:{function:'twice',arguments:{}},right:4},c));
});

test('nested condition and function traversal is bounded, including cycles', async () => {
  const [e,c] = fixture();
  let nested = true;
  for (let i=0;i<65;i++) nested={not:nested};
  await assert.rejects(e.evaluate(nested,c), /complexity/);
  assert.equal(e.validateCondition(nested).valid,false);
  const cyclic={not:null}; cyclic.not=cyclic;
  await assert.rejects(e.evaluate(cyclic,c), /complexity/);
  assert.equal(e.validateCondition(cyclic).valid,false);
  let value=1;
  for(let i=0;i<65;i++) value={function:'abs',arguments:[value]};
  await assert.rejects(e.evaluate({operator:'===',left:value,right:1},c), /complexity/);
});
