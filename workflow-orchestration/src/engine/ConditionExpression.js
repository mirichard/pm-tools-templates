// Restricted expression grammar for workflow conditions. Input is parsed as data;
// no source generation, global lookup, property invocation, or assignments.
const blocked = new Set(['__proto__', 'prototype', 'constructor']);
const precedence = new Map([
  ['||', 1], ['&&', 2], ['==', 3], ['!=', 3], ['===', 3], ['!==', 3],
  ['>', 4], ['>=', 4], ['<', 4], ['<=', 4], ['contains', 4],
  ['startsWith', 4], ['endsWith', 4], ['matches', 4], ['in', 4], ['notIn', 4],
  ['+', 5], ['-', 5], ['*', 6], ['/', 6], ['%', 6]
]);
const safeMath = new Map(['abs', 'ceil', 'floor', 'round', 'max', 'min', 'pow', 'sqrt'].map(name => [name, Math[name]]));

// Scan dotted identifiers once, without nested regular-expression repetition.
function identifierLength(value) {
  const first = value[0] ?? '';
  if (!/^[A-Za-z_$]$/.test(first)) return 0;
  const isPart = ch => typeof ch === 'string' && /^[A-Za-z0-9_$]$/.test(ch);
  let i = 1;
  while (isPart(value[i])) i++;
  while (value[i] === '.' && isPart(value[i + 1])) {
    i += 2;
    while (isPart(value[i])) i++;
  }
  return i;
}

function tokenize(source) {
  if (typeof source !== 'string' || source.length > 4096) throw new Error('Expression exceeds supported length');
  const tokens = [];
  let i = 0;
  const add = (kind, value) => {
    if (tokens.length >= 512) throw new Error('Expression exceeds supported token count');
    tokens.push({ kind, value });
  };
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    if (source.startsWith('{{', i)) {
      const end = source.indexOf('}}', i + 2);
      if (end < 0) throw new Error('Unclosed variable reference');
      const name = source.slice(i + 2, end).trim();
      if (!name || identifierLength(name) !== name.length) throw new Error('Invalid variable reference');
      add('variable', name);
      i = end + 2;
      continue;
    }
    if (source[i] === '"' || source[i] === "'") {
      const quote = source[i++];
      let value = '';
      let closed = false;
      while (i < source.length) {
        const ch = source[i++];
        if (ch === quote) { closed = true; break; }
        if (ch === '\\') {
          const escaped = source[i++];
          const escapes = new Map([['n', '\n'], ['r', '\r'], ['t', '\t'], ['\\', '\\'], ['"', '"'], ["'", "'"]]);
          if (!escapes.has(escaped)) throw new Error('Unsupported string escape');
          value += escapes.get(escaped);
        } else {
          value += ch;
        }
      }
      if (!closed) throw new Error('Unclosed string literal');
      add('literal', value);
      continue;
    }
    const tail = source.slice(i);
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(tail);
    if (number) {
      const value = Number(number[0]);
      if (!Number.isFinite(value)) throw new Error('Invalid number');
      add('literal', value);
      i += number[0].length;
      continue;
    }
    const nameLength = identifierLength(tail);
    if (nameLength) {
      const value = tail.slice(0, nameLength);
      if (value === 'true' || value === 'false') add('literal', value === 'true');
      else if (value === 'null') add('literal', null);
      else if (value === 'undefined') add('literal', undefined);
      else if (precedence.has(value)) add('symbol', value);
      else add('name', value);
      i += nameLength;
      continue;
    }
    const symbol = /^(===|!==|==|!=|>=|<=|&&|\|\||[()[\],!<>+*/%-])/.exec(tail);
    if (!symbol) throw new Error('Unsupported expression token');
    add('symbol', symbol[0]);
    i += symbol[0].length;
  }
  return tokens;
}

function parse(source) {
  const tokens = tokenize(source);
  let pos = 0;
  const peek = () => tokens[pos]?.value;
  const consume = expected => {
    if (tokens[pos]?.kind !== 'symbol' || peek() !== expected) throw new Error('Invalid expression grammar');
    pos++;
  };
  const sequence = (close, depth) => {
    const items = [];
    if (tokens[pos]?.kind !== 'symbol' || peek() !== close) {
      for (;;) {
        items.push(expr(1, depth + 1));
        if (tokens[pos]?.kind !== 'symbol' || peek() !== ',') break;
        consume(',');
      }
    }
    consume(close);
    return items;
  };
  function primary(depth) {
    if (depth > 64) throw new Error('Expression exceeds supported nesting');
    const token = tokens[pos++];
    if (!token) throw new Error('Missing expression operand');
    if (token.kind === 'literal' || token.kind === 'variable') return token;
    if (token.kind === 'name') {
      if (peek() === '(') {
        consume('(');
        return { kind: 'call', name: token.value, args: sequence(')', depth) };
      }
      return { kind: 'variable', value: token.value };
    }
    if (token.value === '(') {
      const value = expr(1, depth + 1);
      consume(')');
      return value;
    }
    if (token.value === '[') return { kind: 'array', items: sequence(']', depth) };
    if (['!', '+', '-'].includes(token.value)) return { kind: 'unary', op: token.value, value: primary(depth + 1) };
    throw new Error('Invalid expression operand');
  }
  function expr(min, depth) {
    let left = primary(depth);
    while (tokens[pos]?.kind === 'symbol' && (precedence.get(peek()) ?? 0) >= min) {
      const op = tokens[pos++].value;
      const right = expr(precedence.get(op) + 1, depth + 1);
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }
  const result = expr(1, 0);
  if (pos !== tokens.length) throw new Error('Unexpected expression token');
  return result;
}

export function evaluateConditionExpression(source, context, operators, functions) {
  const tree = parse(source);
  function visit(node, depth = 0) {
    if (depth > 128) throw new Error('Expression exceeds supported evaluation depth');
    const next = child => visit(child, depth + 1);
    switch (node.kind) {
      case 'literal': return node.value;
      case 'variable': {
        if (node.value.split('.').some(part => blocked.has(part))) throw new Error('Prohibited variable name');
        return context.getVariable(node.value);
      }
      case 'array': return node.items.map(next);
      case 'unary': {
        const val = next(node.value);
        if (node.op === '!') return !val;
        if (node.op === '+') return +val;
        return -val;
      }
      case 'call': {
        const name = node.name;
        const mathName = name.startsWith('Math.') ? name.slice(5) : null;
        const fn = mathName !== null ? safeMath.get(mathName) : (Object.hasOwn(functions, name) && functions[name]);
        if (typeof fn !== 'function' || name.split('.').some(part => blocked.has(part))) throw new Error('Unknown function');
        return Reflect.apply(fn, functions, node.args.map(next));
      }
      case 'binary': {
        const a = next(node.left);
        if (node.op === '&&') return a && next(node.right);
        if (node.op === '||') return a || next(node.right);
        const b = next(node.right);
        switch (node.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return a / b;
          case '%': return a % b;
          default: {
            if (!Object.hasOwn(operators, node.op)) throw new Error('Unknown operator');
            return Reflect.apply(operators[node.op], operators, [a, b]);
          }
        }
      }
      default: throw new Error('Invalid parsed expression');
    }
  }
  return visit(tree);
}
