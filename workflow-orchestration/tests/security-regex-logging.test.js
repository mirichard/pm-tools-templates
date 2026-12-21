import { ConditionEvaluator } from '../src/engine/ConditionEvaluator.js';
import { ExecutionContext } from '../src/engine/ExecutionContext.js';
import LogMessageAction from '../src/engine/actions/log-message.js';

test('condition regex supports normal patterns but fails boundedly for pathological or oversized input', async () => {
  const evaluator = new ConditionEvaluator();
  const context = new ExecutionContext({ executionId: 'regex-test', workflowId: 'regex-test', context: { word: 'ab123', input: 'a'.repeat(4095) + '!' } });
  expect(await evaluator.evaluate({ operator: 'matches', left: '{{word}}', right: '^ab[0-9]+$' }, context)).toBe(true);
  expect(await evaluator.evaluate({ operator: 'matches', left: '{{word}}', right: '^zz' }, context)).toBe(false);
  const before = Date.now();
  await expect(evaluator.evaluate({ operator: 'matches', left: '{{input}}', right: '^(a+)+$' }, context)).rejects.toThrow();
  expect(Date.now() - before < 2000).toBe(true);
  await expect(evaluator.evaluate({ operator: 'matches', left: 'x'.repeat(4097), right: '.' }, context)).rejects.toThrow();
  await expect(evaluator.evaluate({ operator: 'matches', left: 'a', right: 'a'.repeat(513) }, context)).rejects.toThrow();
});

test('workflow log message remains a literal string instead of a formatting template', async () => {
  const action = new LogMessageAction();
  const calls = [];
  const methods = ['error', 'warn', 'debug', 'log'];
  const originals = methods.map(name => console[name]);
  try {
    for (const name of methods) console[name] = (...args) => calls.push(args);
    for (const level of ['error', 'warn', 'debug', 'info']) {
      await action.execute({ message: 'literal %s %j', level, data: { marker: 'fixture' } }, { executionId: 'fixture', workflowId: 'fixture' });
    }
    expect(calls.length).toBe(4);
    for (const args of calls) {
      expect(args[0]).toBe('%s');
      expect(args[1].endsWith('literal %s %j')).toBe(true);
      expect(args[2].marker).toBe('fixture');
    }
  } finally {
    methods.forEach((name, index) => console[name] = originals[index]);
  }
});
