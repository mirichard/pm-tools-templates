import {test} from 'node:test';
import assert from 'node:assert/strict';
import {copyBoundedDraft, boundedVersions, appendBoundedVersion} from '../src/utils/draft-boundary.ts';

const schema={type:'object',properties:{name:{type:'string'},rows:{type:'array',items:{type:'object',properties:{label:{type:'string'},number:{type:'number'},status:{type:'string',enum:['Open','Done']}}}}}};
test('valid and incomplete drafts are independently copied',()=>{
  const original={name:'Example',rows:[{label:'first',number:2,status:'Open'},{label:'second'}]};
  const copy=copyBoundedDraft(schema,original,true);
  assert.deepEqual(copy,original);
  assert.notEqual(copy.rows,original.rows);
  assert.deepEqual(copyBoundedDraft(schema,{}),{});
  assert.deepEqual(copyBoundedDraft(schema,{rows:[{status:''}]},true),{rows:[{status:''}]});
  assert.throws(()=>copyBoundedDraft(schema,{rows:[{status:'invalid'}]},true));
});
test('unknown, oversized, accessor, and non-finite draft inputs are rejected',()=>{
  for(const value of [{name:'x'.repeat(25001)},{rows:Array.from({length:201},()=>({}))},{rows:[{number:Infinity}]},{rows:[null]},{rows:[{unexpected:1}]},JSON.parse('{"__proto__":{"marker":true}}'),{rows:Array.from({length:6},()=>({label:'x'.repeat(25000)}))}]) {
    assert.throws(()=>copyBoundedDraft(schema,value));
  }
  let count=0;
  assert.throws(()=>copyBoundedDraft(schema,{get name(){count++;return 'example'}}));
  assert.equal(count,0);
});
test('stored versions retain ordinary data, reject invalid recovery, and refuse overflowing append',()=>{
  const original=[{name:'V1',data:{name:'Draft'},createdAt:1}];
  const versions=boundedVersions(schema,JSON.stringify(original));
  assert.deepEqual(versions,original);
  const next=appendBoundedVersion(schema,versions,{name:'V2',data:{},createdAt:1});
  assert.deepEqual(boundedVersions(schema,next.serialized),[original[0],{name:'V2',data:{},createdAt:2}]);
  assert.deepEqual(versions,original);
  for(const raw of ['{}','[null]',JSON.stringify([{name:'bad',createdAt:1,data:{name:'x'.repeat(25001)}}]),JSON.stringify([...original,...original]),' '.repeat(4_000_001),JSON.stringify(Array.from({length:251},(_,i)=>({name:'v'+i,data:{},createdAt:i})))]) assert.throws(()=>boundedVersions(schema,raw));
  assert.throws(()=>appendBoundedVersion(schema,[],{name:'x'.repeat(257),data:{},createdAt:1}));
  assert.throws(()=>appendBoundedVersion(schema,Array.from({length:250},(_,i)=>({name:'v'+i,data:{},createdAt:i})),{name:'v',data:{},createdAt:1}));
});
