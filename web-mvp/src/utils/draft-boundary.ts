// Preserve incomplete drafts and ordinary validation messages, while putting
// a resource and trust boundary before rendering, collaboration and Ajv.
type DraftSchema = { type?: string; properties?: Record<string, DraftSchema>; items?: DraftSchema };
const MAX_NODES = 2000;
const MAX_ARRAY = 200;
const MAX_TEXT = 125_000;
const MAX_STRING = 25_000;
const MAX_DEPTH = 8;
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);

export function copyBoundedDraft(schema: DraftSchema, input: unknown): Record<string, unknown> {
  let nodes = 0;
  let text = 0;
  function visit(node: DraftSchema, value: unknown, depth: number): unknown {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) throw new Error('Draft exceeds supported complexity.');
    if (node.type === 'object') {
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
          (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
        throw new Error('Draft has an invalid object.');
      }
      const output: Record<string, unknown> = Object.create(null);
      const props = node.properties || {};
      for (const key in value) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
        if (forbidden.has(key) || !Object.prototype.hasOwnProperty.call(props, key)) throw new Error('Draft contains an unexpected field.');
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw new Error('Draft contains an accessor.');
        if (descriptor.value !== undefined) output[key] = visit(props[key], descriptor.value, depth + 1);
      }
      return output;
    }
    if (node.type === 'array') {
      if (!Array.isArray(value) || value.length > MAX_ARRAY || !node.items) throw new Error('Draft contains an invalid or oversized list.');
      const output = [];
      for (let i = 0; i < value.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
        if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw new Error('Draft contains an invalid list entry.');
        output.push(visit(node.items, descriptor.value, depth + 1));
      }
      return output;
    }
    if (node.type === 'number' || node.type === 'integer') {
      if (value === '') return value; // Incomplete numeric form fields remain editable.
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Draft contains an invalid number.');
      return value;
    }
    if (node.type === 'boolean') {
      if (typeof value !== 'boolean') throw new Error('Draft contains an invalid boolean.');
      return value;
    }
    if (node.type !== 'string' || typeof value !== 'string' || value.length > MAX_STRING ||
        (text += value.length) > MAX_TEXT) throw new Error('Draft contains invalid or oversized text.');
    return value;
  }
  return visit(schema, input, 0) as Record<string, unknown>;
}
