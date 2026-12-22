import { Script } from 'node:vm';
import { evaluateConditionExpression } from './ConditionExpression.js';

// Compile fixed code once. The pattern and input are primitive values, never
// source code. V8's execution deadline interrupts catastrophic backtracking.
const REGEX_MATCH = new Script('new RegExp(pattern, flags).test(value)', { filename: 'condition-regex.vm' });
export function boundedRegexMatch(input, expression, flags = '') {
  const value = String(input);
  const pattern = String(expression);
  if (value.length > 4096 || pattern.length > 512) {
    throw new Error('Condition regex exceeds the supported input size');
  }
  return REGEX_MATCH.runInNewContext(Object.assign(Object.create(null), { pattern, value, flags }), {
    timeout: 100,
    contextCodeGeneration: { strings: false, wasm: false }
  });
}

// Keep object condition evaluation within a finite, per-call work budget.
const conditionKeys = ['operator', 'expression', 'and', 'or', 'not', 'if'];
const budget = () => ({ remaining: 1024 });
function consume(state, depth) {
  if (depth > 64 || --state.remaining < 0) throw new Error('Condition complexity exceeds supported limits');
}
function conditionKind(condition) {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    throw new Error('Invalid condition object structure');
  }
  const keys = conditionKeys.filter(key => Object.hasOwn(condition, key));
  if (keys.length !== 1) throw new Error('Invalid or ambiguous condition object structure');
  return keys[0];
}
function registered(registry, name) {
  if (typeof name !== 'string' || !Object.hasOwn(registry, name)) {
    throw new Error('Unknown condition operator or function');
  }
  const implementation = registry[name];
  if (typeof implementation !== 'function') throw new Error('Invalid condition implementation');
  return implementation;
}
function unary(operator) {
  return operator === '!' || operator === 'exists' || operator === 'notExists' || operator.startsWith('is');
}

/**
 * Condition Evaluator
 * Evaluates conditional expressions in workflow steps
 */

export class ConditionEvaluator {
  constructor() {
    // Supported operators
    this.operators = Object.assign(Object.create(null), {
      // Comparison operators
      '==': (a, b) => a == b,
      '===': (a, b) => a === b,
      '!=': (a, b) => a != b,
      '!==': (a, b) => a !== b,
      '>': (a, b) => a > b,
      '>=': (a, b) => a >= b,
      '<': (a, b) => a < b,
      '<=': (a, b) => a <= b,
      
      // Logical operators
      '&&': (a, b) => a && b,
      '||': (a, b) => a || b,
      '!': (a) => !a,
      
      // String operators
      'contains': (a, b) => String(a).includes(String(b)),
      'startsWith': (a, b) => String(a).startsWith(String(b)),
      'endsWith': (a, b) => String(a).endsWith(String(b)),
      'matches': boundedRegexMatch,
      
      // Array operators
      'in': (a, b) => Array.isArray(b) ? b.includes(a) : false,
      'notIn': (a, b) => Array.isArray(b) ? !b.includes(a) : true,
      
      // Existence operators
      'exists': (a) => a !== undefined && a !== null,
      'notExists': (a) => a === undefined || a === null,
      
      // Type operators
      'isString': (a) => typeof a === 'string',
      'isNumber': (a) => typeof a === 'number',
      'isBoolean': (a) => typeof a === 'boolean',
      'isArray': (a) => Array.isArray(a),
      'isObject': (a) => typeof a === 'object' && a !== null && !Array.isArray(a)
    });

    // Built-in functions
    this.functions = Object.assign(Object.create(null), {
      // Math functions
      'abs': Math.abs,
      'ceil': Math.ceil,
      'floor': Math.floor,
      'round': Math.round,
      'max': Math.max,
      'min': Math.min,
      
      // String functions
      'toLowerCase': (s) => String(s).toLowerCase(),
      'toUpperCase': (s) => String(s).toUpperCase(),
      'trim': (s) => String(s).trim(),
      'length': (s) => Array.isArray(s) || typeof s === 'string' ? s.length : 0,
      
      // Date functions
      'now': () => Date.now(),
      'today': () => new Date().toISOString().split('T')[0],
      
      // Utility functions
      'isEmpty': (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0),
      'isNotEmpty': (v) => !this.functions.isEmpty(v)
    });
  }

  /**
   * Evaluate a condition expression
   */
  async evaluate(condition, context, state = budget(), depth = 0) {
    try {
      consume(state, depth);
      if (typeof condition === 'boolean') return condition;
      if (typeof condition === 'string') return this.evaluateStringExpression(condition, context);
      if (typeof condition === 'object' && condition !== null) {
        return await this.evaluateObjectExpression(condition, context, state, depth);
      }
      throw new Error('Invalid condition type');
    } catch (error) {
      throw new Error(`Condition evaluation failed: ${error.message}`, { cause: error });
    }
  }

  /**
   * Evaluate string-based expressions
   */
  evaluateStringExpression(expression, context) {
    // Parse variable references as values, not interpolated executable source.
    return this.evaluateJavaScriptExpression(expression, context);
  }

  /**
   * Evaluate object-based conditions
   */
  async evaluateObjectExpression(condition, context, state = budget(), depth = 0) {
    switch (conditionKind(condition)) {
      case 'operator': return this.evaluateOperatorExpression(condition, context, state, depth);
      case 'expression':
        if (typeof condition.expression !== 'string') throw new Error('Invalid condition expression');
        return this.evaluateStringExpression(condition.expression, context);
      case 'and': return this.evaluateLogicalAnd(condition.and, context, state, depth);
      case 'or': return this.evaluateLogicalOr(condition.or, context, state, depth);
      case 'not': return !(await this.evaluate(condition.not, context, state, depth + 1));
      case 'if': return this.evaluateConditional(condition, context, state, depth);
      default: throw new Error('Invalid condition object structure');
    }
  }

  /** Evaluate operator expressions using only an explicitly registered callable. */
  evaluateOperatorExpression(condition, context, state = budget(), depth = 0) {
    const operator = condition.operator;
    const implementation = registered(this.operators, operator);
    if (!Object.hasOwn(condition, 'left') || (!unary(operator) && !Object.hasOwn(condition, 'right'))) {
      throw new Error('Missing condition operand');
    }
    const leftValue = this.resolveValue(condition.left, context, state, depth + 1);
    if (unary(operator)) return Reflect.apply(implementation, this.operators, [leftValue]);
    const rightValue = this.resolveValue(condition.right, context, state, depth + 1);
    return Reflect.apply(implementation, this.operators, [leftValue, rightValue]);
  }

  async evaluateLogicalAnd(conditions, context, state = budget(), depth = 0) {
    if (!Array.isArray(conditions) || conditions.length > 1024) throw new Error('Invalid condition list');
    for (const condition of conditions) {
      if (!(await this.evaluate(condition, context, state, depth + 1))) return false;
    }
    return true;
  }

  async evaluateLogicalOr(conditions, context, state = budget(), depth = 0) {
    if (!Array.isArray(conditions) || conditions.length > 1024) throw new Error('Invalid condition list');
    for (const condition of conditions) {
      if (await this.evaluate(condition, context, state, depth + 1)) return true;
    }
    return false;
  }

  async evaluateConditional(condition, context, state = budget(), depth = 0) {
    const ifResult = await this.evaluate(condition.if, context, state, depth + 1);
    if (ifResult && Object.hasOwn(condition, 'then')) {
      return this.evaluate(condition.then, context, state, depth + 1);
    }
    if (!ifResult && Object.hasOwn(condition, 'else')) {
      return this.evaluate(condition.else, context, state, depth + 1);
    }
    return ifResult;
  }

  /**
   * Resolve a value from context or literal
   */
  resolveValue(value, context, state = budget(), depth = 0) {
    consume(state, depth);
    if (typeof value === 'string' && value.startsWith('{{') && value.endsWith('}}')) {
      // Variable reference
      const varName = value.slice(2, -2).trim();
      return context.getVariable(varName);
    }

    if (typeof value === 'string' && value.includes('{{')) {
      // String interpolation
      return this.interpolateVariables(value, context);
    }

    if (typeof value === 'object' && value !== null && Object.hasOwn(value, 'function')) {
      // Function call
      return this.evaluateFunction(value, context, state, depth);
    }

    // Literal value
    return value;
  }

  /**
   * Interpolate variables in a string
   */
  interpolateVariables(str, context) {
    // Visit each candidate region once. A run of unmatched opening braces
    // must not cause the regex engine to rescan the remaining input.
    const pieces = [];
    let from = 0;
    let cursor = 0;
    while (cursor < str.length) {
      const open = str.indexOf('{{', cursor);
      if (open === -1) break;
      const close = str.indexOf('}', open + 2);
      if (close === -1) break;
      if (close === open + 2 || str[close + 1] !== '}') {
        cursor = close + 1;
        continue;
      }
      const end = close + 2;
      const value = context.getVariable(str.slice(open + 2, close).trim());
      if (typeof value === 'symbol') throw new TypeError('Cannot convert a Symbol value to a string');
      pieces.push(str.slice(from, open), value === undefined ? str.slice(open, end) : String(value));
      from = end;
      cursor = end;
    }
    pieces.push(str.slice(from));
    return pieces.join('');
  }

  /**
   * Evaluate the supported expression grammar without executing JavaScript.
   */
  evaluateJavaScriptExpression(expression, context) {
    try {
      return evaluateConditionExpression(expression, context, this.operators, this.functions);
    } catch (error) {
      throw new Error('Invalid or unsupported condition expression', { cause: error });
    }
  }

  /**
   * Evaluate function calls
   */
  evaluateFunction(funcDef, context, state = budget(), depth = 0) {
    const implementation = registered(this.functions, funcDef.function);
    const args = Object.hasOwn(funcDef, 'arguments') ? funcDef.arguments : [];
    if (!Array.isArray(args) || args.length > 1024) throw new Error('Invalid function arguments');
    const resolvedArgs = args.map(arg => this.resolveValue(arg, context, state, depth + 1));
    return Reflect.apply(implementation, this.functions, resolvedArgs);
  }

  /**
   * Register a custom operator
   */
  registerOperator(name, implementation) {
    if (typeof name !== 'string' || !name || ['__proto__', 'prototype', 'constructor'].includes(name)) {
      throw new Error('Prohibited registration name');
    }
    if (typeof implementation !== 'function') {
      throw new Error('Operator implementation must be a function');
    }
    
    this.operators[name] = implementation;
  }

  /**
   * Register a custom function
   */
  registerFunction(name, implementation) {
    if (typeof name !== 'string' || !name || ['__proto__', 'prototype', 'constructor'].includes(name)) {
      throw new Error('Prohibited registration name');
    }
    if (typeof implementation !== 'function') {
      throw new Error('Function implementation must be a function');
    }
    
    this.functions[name] = implementation;
  }

  /**
   * Get available operators
   */
  getOperators() {
    return Object.keys(this.operators);
  }

  /**
   * Get available functions
   */
  getFunctions() {
    return Object.keys(this.functions);
  }

  /**
   * Validate condition syntax
   */
  validateCondition(condition) {
    const errors = [];
    
    try {
      this.validateConditionStructure(condition, errors);
    } catch (error) {
      errors.push(error.message);
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Validate condition structure recursively
   */
  validateConditionStructure(condition, errors, path = '', state = budget(), depth = 0) {
    consume(state, depth);
    if (typeof condition === 'boolean' || typeof condition === 'string') return;
    const kind = conditionKind(condition);
    const validate = (value, suffix) =>
      this.validateConditionStructure(value, errors, path + suffix, state, depth + 1);
    if (kind === 'operator') {
      const operator = condition.operator;
      registered(this.operators, operator);
      if (!Object.hasOwn(condition, 'left')) errors.push(`${path}: Operator conditions must have 'left' property`);
      if (!unary(operator) && !Object.hasOwn(condition, 'right')) errors.push(`${path}: Operator requires 'right' property`);
    } else if (kind === 'and' || kind === 'or') {
      const list = kind === 'and' ? condition.and : condition.or;
      if (!Array.isArray(list) || list.length > 1024) {
        errors.push(`${path}: Condition list must be a bounded array`);
      } else {
        for (const [index, subCondition] of list.entries()) validate(subCondition, `.${kind}[${index}]`);
      }
    } else if (kind === 'not') {
      validate(condition.not, '.not');
    } else if (kind === 'if') {
      validate(condition.if, '.if');
      if (Object.hasOwn(condition, 'then')) validate(condition.then, '.then');
      if (Object.hasOwn(condition, 'else')) validate(condition.else, '.else');
    } else if (typeof condition.expression !== 'string') {
      errors.push(`${path}: 'expression' must be a string`);
    }
  }

  /**
   * Create condition examples for documentation
   */
  getConditionExamples() {
    return {
      string: [
        "{{status}} === 'completed'",
        "{{score}} > 80",
        "{{name}} contains 'test'"
      ],
      object: [
        {
          operator: '===',
          left: '{{status}}',
          right: 'completed'
        },
        {
          and: [
            { operator: '>', left: '{{score}}', right: 80 },
            { operator: '===', left: '{{approved}}', right: true }
          ]
        },
        {
          or: [
            { operator: '===', left: '{{priority}}', right: 'high' },
            { operator: '===', left: '{{urgent}}', right: true }
          ]
        },
        {
          if: { operator: '>', left: '{{attempts}}', right: 3 },
          then: false,
          else: true
        }
      ],
      functions: [
        {
          operator: '>',
          left: { function: 'length', arguments: ['{{items}}'] },
          right: 0
        },
        {
          operator: '===',
          left: { function: 'toLowerCase', arguments: ['{{status}}'] },
          right: 'success'
        }
      ]
    };
  }
}

