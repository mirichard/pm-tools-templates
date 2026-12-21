import { test } from '@jest/globals';
import assert from 'node:assert/strict';
import { ActionRegistry } from '../src/engine/ActionRegistry.js';

const registry = new ActionRegistry();
const schema = (pattern) => [{ name: 'input', type: 'string', required: true, pattern }];

test('action parameter validation preserves valid strings and regex flags', () => {
  assert.equal(registry.validateParametersAgainstSchema({input: 'abc'}, schema('^[a-z]+$')).valid, true);
  assert.equal(registry.validateParametersAgainstSchema({input: 'ABC'}, schema(/^[a-z]+$/i)).valid, true);
  assert.equal(registry.validateParametersAgainstSchema({input: '123'}, schema('^[a-z]+$')).valid, false);
});

test('invalid, oversized or expensive patterns fail closed with validation errors', () => {
  const start = performance.now();
  for (const [input, pattern] of [
    ['ok', '['],
    ['ok', 'x'.repeat(513)],
    ['a'.repeat(4097), '^a+$'],
    ['a'.repeat(32) + '!', '^(a+)+$'],
  ]) {
    const result = registry.validateParametersAgainstSchema({input}, schema(pattern));
    assert.equal(result.valid, false);
    assert.equal(result.errors.length, 1);
  }
  assert.ok(performance.now() - start < 2500);
});

test('inherited fields cannot satisfy required action parameters', () => {
  const inherited = Object.create({input: 'abc'});
  assert.equal(registry.validateParametersAgainstSchema(inherited, schema('^[a-z]+$')).valid, false);
  const own = Object.assign(Object.create(null), {input: 'abc'});
  assert.equal(registry.validateParametersAgainstSchema(own, schema('^[a-z]+$')).valid, true);
});
