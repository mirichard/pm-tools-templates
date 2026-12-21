import { ConditionEvaluator } from '../src/engine/ConditionEvaluator.js';
import { ExecutionContext } from '../src/engine/ExecutionContext.js';

test('condition grammar supports ordinary comparisons, variables, arrays, and allowlisted functions', async () => {
  const evaluator = new ConditionEvaluator();
  const context = new ExecutionContext({ executionId: 'fixture-execution', workflowId: 'fixture-workflow', context: { status: 'completed', score: 90, item: { value: 4 }, name: 'test project' } });
  expect(await evaluator.evaluate("{{status}} === 'completed' && {{score}} > 80", context)).toBe(true);
  expect(await evaluator.evaluate("{{name}} contains 'test'", context)).toBe(true);
  expect(await evaluator.evaluate("Math.max(2, item.value) === 4 && 2 in [1, 2, 3]", context)).toBe(true);
  expect(await evaluator.evaluate("false && noSuchFunction()", context)).toBe(false);
  expect(await evaluator.evaluate({ operator: '===', left: '{{item.value}}', right: 4 }, context)).toBe(true);
  evaluator.registerFunction('double', x => x * 2);
  expect(await evaluator.evaluate('double(3) === 6', context)).toBe(true);
});

test('condition variables are data, global and inherited calls are rejected, and prototype-shaped keys are safe', async () => {
  const evaluator = new ConditionEvaluator();
  const context = new ExecutionContext({ executionId: 'fixture-execution', workflowId: 'fixture-workflow', context: { item: { value: 4 }, text: 'false || true' } });
  expect(await evaluator.evaluate("{{text}} === 'false || true'", context)).toBe(true);
  for (const expression of ['globalThis.Date.now()', 'Math.constructor(1)', 'item.constructor', '1; 2', 'toString()', '({})']) {
    await expect(evaluator.evaluate(expression, context)).rejects.toThrow();
  }
  await expect(evaluator.evaluate({ operator: 'constructor', left: 1, right: 1 }, context)).rejects.toThrow();
  await expect(evaluator.evaluate({ operator: '===', left: { function: 'constructor', arguments: [1] }, right: 1 }, context)).rejects.toThrow();
  expect(context.getVariable('item.constructor')).toBeUndefined();
  context.setVariable('__proto__', { marker: 'fixture' });
  const snapshot = context.getAllVariables();
  expect(Object.getPrototypeOf(snapshot)).toBe(Object.prototype);
  expect(Object.hasOwn(snapshot, '__proto__')).toBe(true);
  expect(snapshot.marker).toBeUndefined();
});

test('dotted identifiers reject malformed or oversized input', async () => {
  const evaluator = new ConditionEvaluator();
  const context = new ExecutionContext({ executionId: 'fixture-execution', workflowId: 'fixture-workflow', context: { item: { value: 4 } } });
  expect(await evaluator.evaluate('{{item.value}} === 4', context)).toBe(true);
  for (const value of ['{{item..value}}', '{{item.}}', '{{.item}}', '{{' + 'a.'.repeat(1500) + '}}', 'a'.repeat(4097)]) {
    await expect(evaluator.evaluate(value, context)).rejects.toThrow();
  }
});
