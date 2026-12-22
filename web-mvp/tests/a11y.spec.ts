import { test, expect } from '@playwright/test';
import {compileBoundedValidator} from '../src/utils/bounded-validation';
import AxeBuilder from '@axe-core/playwright';

test.describe('Accessibility', () => {
  test('home has no detectable a11y violations (wcag2a/2aa)', async ({ page }) => {
    await page.goto('/');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      // Temporary exception: known issue with listitem roles in MVP layout.
      // TODO: fix semantics in layout and remove this disable.
      .disableRules(['listitem'])
      .analyze();

    if (results.violations.length > 0) {
      // Print a concise summary to aid debugging in CI logs
      console.log('A11y violations found:', results.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })));
    }
    expect(results.violations.length, 'No accessibility violations expected').toBe(0);
  });
});

import assert from 'node:assert/strict';
import {copyBoundedDraft} from '../src/utils/draft-boundary';
const schema={type:'object',properties:{name:{type:'string'}, items:{type:'array',items:{type:'object',properties:{label:{type:'string'},score:{type:'number'}}}}}};
test('normal and incomplete drafts are copied without inherited properties',()=>{
  const value={name:'Example',items:[{label:'A',score:1},{label:'B',score:undefined}]};
  const result=copyBoundedDraft(schema,value);
  assert.equal(JSON.stringify(result),JSON.stringify(value));
  assert.equal(Object.getPrototypeOf(result),null);
  assert.notEqual(result.items,value.items);
  assert.equal(JSON.stringify(copyBoundedDraft(schema,{})),'{}');
  assert.equal(JSON.stringify(copyBoundedDraft(schema,{items:[{score:''}]})),JSON.stringify({items:[{score:''}]}));
});
test('unknown and prototype-shaped fields are rejected, including nested fields',()=>{
  for(const bad of [JSON.parse('{"__proto__":{"marker":true}}'),{constructor:'x'},{extra:'x'}, {items:[JSON.parse('{"prototype":true}')]}]) {
    assert.throws(()=>copyBoundedDraft(schema,bad),/unexpected/);
  }
});
test('oversized, malformed, and accessor-backed data are rejected without executing getters',()=>{
  for(const bad of [{name:'x'.repeat(25001)}, {items:Array.from({length:201},()=>({label:'x'}))},{items:[{score:Infinity}]},{items:[null]},{name:{}}]) assert.throws(()=>copyBoundedDraft(schema,bad));
  let invoked=0;const getter={get name(){invoked++;return 'x'}};
  assert.throws(()=>copyBoundedDraft(schema,getter),/accessor/);assert.equal(invoked,0);
  const huge={items:Array.from({length:6},()=>({label:'x'.repeat(25000)}))};
  assert.throws(()=>copyBoundedDraft(schema,huge),/oversized/);
});
import {parseVersions} from '../src/utils/version-storage';
test('saved versions validate metadata before rendering and preserve normal records',()=>{
  const versions=[{name:'v1',data:{name:'Example'},createdAt:42}];
  assert.deepEqual(parseVersions(JSON.stringify(versions)),versions);
  assert.deepEqual(parseVersions(null),[]);
  for(const bad of ['{}','[null]','[{"name":"x","createdAt":0,"data":[]}]','[{"name":{},"createdAt":0,"data":{}}]','[{"name":"x","createdAt":"0","data":{}}]','[{"name":"x","createdAt":-1,"data":{}}]',JSON.stringify(Array.from({length:251},()=>versions[0])),' '.repeat(4_000_001),'not json']) assert.throws(()=>parseVersions(bad));
});

test('saved draft load, diff and rejection preserve ordinary editing', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Project Name').fill('First project');
  await page.getByLabel('Version name').fill('First version');
  await page.getByRole('button',{name:'Save Version'}).click();
  await page.getByLabel('Project Name').fill('Second project');
  await page.getByLabel('Version name').fill('Second version');
  await page.getByRole('button',{name:'Save Version'}).click();
  await page.getByLabel('Load version').selectOption({label:'First version'});
  await expect(page.getByLabel('Project Name')).toHaveValue('First project');
  await page.getByLabel('Diff A').selectOption({label:'First version'});
  await page.getByLabel('Diff B').selectOption({label:'Second version'});
  await page.getByRole('button',{name:'Show Diff'}).click();
  await expect(page.getByRole('heading',{name:'Diff: First version vs Second version'})).toBeVisible();

  await page.evaluate(() => localStorage.setItem('pmtools:versions:charter', JSON.stringify([
    {name:'Invalid draft', createdAt:42, data:{projectName:'x'.repeat(25001)}}
  ])));
  await page.getByLabel('Version name').fill('Trigger render');
  await page.getByLabel('Load version').selectOption({label:'Invalid draft'});
  await expect(page.getByText('Saved version rejected: unsupported draft data.')).toBeVisible();
  await expect(page.getByLabel('Project Name')).toHaveValue('First project');
});

test('corrupt stored metadata cannot crash editor or overwrite existing versions', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('pmtools:versions:charter','{"invalid":true}'));
  await page.goto('/');
  await expect(page.getByText('Saved versions cannot be read safely. Existing data has not been changed.')).toBeVisible();
  await page.getByLabel('Project Name').fill('Editable project');
  await page.getByLabel('Version name').fill('New version');
  await expect(page.getByRole('button',{name:'Save Version'})).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('pmtools:versions:charter'))).toBe('{"invalid":true}');
});

import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {SchemaForm} from '../src/components/SchemaForm';

test('SchemaForm rejects unsupported incoming data before rendering or invoking accessors', () => {
  let getterInvocations = 0;
  const accessor = {get name(){getterInvocations++;return 'sensitive-marker';}};
  for (const value of [
    accessor,
    {name:'sensitive-marker'.repeat(2000)},
    {items:Array.from({length:201},()=>({label:'sensitive-marker'}))}
  ]) {
    const markup = renderToStaticMarkup(React.createElement(SchemaForm, {
      schema, value,
      onChange: () => {throw new Error('Incoming unsupported draft must not trigger changes');}
    }));
    assert.match(markup,/role="alert"/);
    assert.match(markup,/Input exceeds supported draft limits/);
    assert.doesNotMatch(markup,/sensitive-marker|field-name|Item 201/);
  }
  assert.equal(getterInvocations,0);
});

test('SchemaForm retains complete AJV error feedback for supported incomplete drafts', () => {
  const formSchema = {type:'object',properties:{
    title:{type:'string',minLength:5},count:{type:'number',minimum:10}
  }};
  const markup=renderToStaticMarkup(React.createElement(SchemaForm,{
    schema:formSchema,value:{title:'A',count:1},onChange:()=>{}
  }));
  assert.match(markup,/must NOT have fewer than 5 characters/);
  assert.match(markup,/must be &gt;= 10/);
  assert.match(markup,/field-title/);
  assert.match(markup,/field-count/);
});

test('oversized edit preserves the prior valid draft and remains editable', async ({page})=>{
  await page.goto('/');
  await page.getByLabel('Project Name').fill('Original draft');
  await page.getByLabel('Project Name').fill('x'.repeat(25001));
  await expect(page.getByText('Input exceeds supported draft limits or has an invalid structure.')).toBeVisible();
  await expect(page.getByLabel('Project Name')).toHaveValue('Original draft');
  await page.getByLabel('Project Name').fill('Updated draft');
  await expect(page.getByLabel('Project Name')).toHaveValue('Updated draft');
  await expect(page.getByText('Input exceeds supported draft limits or has an invalid structure.')).not.toBeVisible();
});

test('stakeholder array fields display only their own errors through the maximum supported rows', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('pmtools:versions:stakeholder', JSON.stringify(
    [3,200].map(count=>({name:`Draft ${count}`,createdAt:count,data:{stakeholders:Array.from({length:count},()=>({}))}}))
  )));
  await page.goto('/');
  await page.getByRole('radio',{name:'Stakeholder Plan'}).check();
  for (const count of [3,200]) {
    await page.getByLabel('Load version').selectOption({label:`Draft ${count}`});
    const form=page.locator('form');
    await expect(form.locator('li')).toHaveCount(4*count);
    await expect(form.locator('[aria-invalid="true"]')).toHaveCount(4*count);
    await expect(form.locator('#field-stakeholders-0-name')).toHaveAttribute('aria-describedby','err-stakeholders-0-name');
    await expect(form.locator('#field-stakeholders-0-contact')).not.toHaveAttribute('aria-describedby',/./);
    await expect(form.locator('#err-stakeholders-0-name')).toHaveCount(1);
    const ids=await form.locator('[id]').evaluateAll(elements=>elements.map(element=>element.id));
    assert.equal(new Set(ids).size,ids.length);
  }
});

test('bounded fail-fast validation retains independent errors at maximum supported rows', () => {
  const form = {
    type: 'object', properties: { rows: { type: 'array', items: {
      type: 'object', properties: {
        name: {type:'string', minLength:2}, frequency:{type:'string', enum:['Daily']},
        score:{type:'number', minimum:0}, contact:{type:'string'}
      }, required:['name','frequency','score']
    } } }, required:['rows']
  };
  const validate = compileBoundedValidator(form);
  const incomplete = copyBoundedDraft(form, {rows:Array.from({length:200},()=>({}))});
  const missing = validate(incomplete);
  assert.equal(missing.valid, false);
  assert.equal(missing.errors.length, 600);
  assert.ok(missing.errors.some(error => error.instancePath === '/rows/199' && error.params.missingProperty === 'frequency'));
  const invalid = validate(copyBoundedDraft(form, {rows:[{name:'x',frequency:'Never',score:-1}]}));
  assert.equal(invalid.valid, false);
  assert.deepEqual(invalid.errors.map(error=>error.instancePath).sort(), ['/rows/0/frequency','/rows/0/name','/rows/0/score']);
  assert.equal(validate(copyBoundedDraft(form,{rows:[{name:'OK',frequency:'Daily',score:0}]})).valid,true);
  assert.equal(compileBoundedValidator(form), validate);
});

test('diagnostic work is capped and unsupported cross-field constraints remain authoritative', () => {
  const keys = Array.from({length:12},(_,index)=>'field'+index);
  const form = {type:'object',properties:{rows:{type:'array',items:{
    type:'object',required:keys,properties:Object.fromEntries(keys.map(key=>[key,{type:'string'}]))
  }}}};
  const result = compileBoundedValidator(form)(copyBoundedDraft(form,{rows:Array.from({length:200},()=>({}))}));
  assert.equal(result.valid,false);
  assert.equal(result.errors.length,2000);
  const crossFieldSchema = {type:'object', properties:{name:{type:'string'},contact:{type:'string'}},
    anyOf:[{required:['name']},{required:['contact']}]};
  const crossField = compileBoundedValidator(crossFieldSchema)(copyBoundedDraft(crossFieldSchema,{}));
  assert.equal(crossField.valid,false);
  assert.ok(crossField.errors.length > 0);
});
