import { WorkflowEngine } from '../src/engine/WorkflowEngine.js';
import { WorkflowValidator } from '../src/engine/WorkflowValidator.js';
import { interpolateTemplateVariables, stepReferences } from '../src/engine/TemplateReferences.js';

const variables = new Map([
  ['a', 0], ['b', false], ['', null], ['step.result', 'done'],
  ['{{step.result', 'nested-prefix'], ['unicode.é', 'value']
]);
const resolve = name => variables.get(name);
const legacyInterpolation = text => text.replace(/\{\{([^}]+)\}\}/g, (match, name) => {
  const value = resolve(name.trim());
  return value === undefined ? match : value;
});
const legacyReferences = text => (text.match(/\{\{([^.}]+)\./g) || []).map(match => match.replace(/\{\{([^.]+)\..*/, '$1'));

test('linear parser matches the old interpolation and dependency grammars for ordinary and malformed strings', () => {
  const samples = [
    '{{a}} {{b}} {{ }} {{absent}}', '{{step.result}}', '{{ unicode.é }}',
    '{{{{step.result}}', '{{x}{{a}}', '{{x\n.abc}}', '{{a.{{b.', '{{.x}}',
    'prefix {{unfinished', 'begin {{x} end {{step.result}}'
  ];
  let frontier = [''];
  const alphabet = ['{', '}', '.', 'a'];
  for (let length=1; length<=7; length++) {
    frontier = frontier.flatMap(prefix => alphabet.map(char => prefix+char));
    samples.push(...frontier);
  }
  for (const text of samples) {
    expect(interpolateTemplateVariables(text, resolve)).toBe(legacyInterpolation(text));
    expect(Array.from(stepReferences(text))).toEqual(legacyReferences(text));
  }
});

test('engine and validator preserve interpolation, unique conditional dependencies and duplicate parameter errors', () => {
  const context = { getVariable: resolve };
  const parameters = { nested: { value: '{{step.result}}: {{a}}/{{b}} {{missing}}' } };
  expect(WorkflowEngine.prototype.interpolateParameters(parameters, context)).toEqual({
    nested: { value: 'done: 0/false {{missing}}' }
  });
  expect(parameters.nested.value).toBe('{{step.result}}: {{a}}/{{b}} {{missing}}');
  const validator = new WorkflowValidator();
  expect(validator.extractConditionDependencies('{{first.result}} + {{other.result}} + {{first.x}}')).toEqual(['first', 'other']);
  const errors = [];
  validator.validateDependencies({steps:[
    {name:'first'},
    {name:'second',parameters: ['{{first.result}}','{{missing.a}}','{{missing.b}}']}
  ]}, errors);
  expect(errors).toEqual([
    'Step "second" depends on non-existent step: missing',
    'Step "second" depends on non-existent step: missing'
  ]);
});

test('large unmatched opening sequences make progress and preserve valid later references', () => {
  const large = '{{-'.repeat(200000);
  const before = Date.now();
  const value = large + '} {{step.result}}';
  const context = { getVariable: resolve };
  expect(WorkflowEngine.prototype.interpolateParameters({ value }, context).value).toBe(large + '} done');
  const validator = new WorkflowValidator();
  expect(validator.extractConditionDependencies(value)).toEqual(['step']);
  const errors = [];
  validator.validateDependencies({steps:[{name:'step'}, {name:'next',parameters:{value}}]}, errors);
  expect(errors).toEqual([]);
  expect(Date.now()-before).toBeLessThan(2000);
});
