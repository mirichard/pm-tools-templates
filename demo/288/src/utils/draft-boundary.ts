// Preserve incomplete drafts and ordinary validation messages, while putting
// a resource and trust boundary before rendering, version recovery and Ajv.
type DraftSchema = { type?: string; properties?: Record<string, DraftSchema>; items?: DraftSchema; enum?: readonly string[] };
const MAX_NODES = 2000;
const MAX_ARRAY = 200;
const MAX_TEXT = 125_000;
const MAX_STRING = 25_000;
const MAX_DEPTH = 8;
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);

export function copyBoundedDraft(schema: DraftSchema, input: unknown, strictEnums = false): Record<string, unknown> {
  let nodes = 0;
  let text = 0;
  function visit(node: DraftSchema, value: unknown, depth: number): unknown {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) throw new Error('Draft exceeds supported complexity.');
    if (node.type === 'object') {
      if (!value || typeof value !== 'object' || Array.isArray(value) ||
          (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
        throw new Error('Draft has an invalid object.');
      }
      const output: Record<string, unknown> = {};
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
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Draft contains an invalid number.');
      return value;
    }
    if (node.type === 'boolean') {
      if (typeof value !== 'boolean') throw new Error('Draft contains an invalid boolean.');
      return value;
    }
    if (node.type !== 'string' || typeof value !== 'string' || value.length > MAX_STRING ||
        (text += value.length) > MAX_TEXT) throw new Error('Draft contains invalid or oversized text.');
    if (strictEnums && node.enum && value !== '' && !node.enum.includes(value)) throw new Error('Draft contains an unexpected option.');
    return value;
  }
  return visit(schema, input, 0) as Record<string, unknown>;
}

export type StoredVersion = { name: string; data: Record<string, unknown>; createdAt: number };
const MAX_VERSIONS = 250;
const MAX_VERSION_NAME = 256;
const MAX_STORAGE_TEXT = 4_000_000;

function checkedVersion(schema: DraftSchema, input: unknown): StoredVersion {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid saved version.');
  const value = input as Partial<StoredVersion>;
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > MAX_VERSION_NAME ||
      typeof value.createdAt !== 'number' || !Number.isSafeInteger(value.createdAt) || value.createdAt < 0) {
    throw new Error('Invalid saved version metadata.');
  }
  return { name: value.name, createdAt: value.createdAt, data: copyBoundedDraft(schema, value.data, true) };
}

export function boundedVersions(schema: DraftSchema, raw: string | null): StoredVersion[] {
  if (raw === null) return [];
  if (raw.length > MAX_STORAGE_TEXT) throw new Error('Saved versions exceed supported size.');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > MAX_VERSIONS) throw new Error('Invalid saved version list.');
  const list = parsed.map(v => checkedVersion(schema, v));
  if (new Set(list.map(v => `${v.name}:${v.createdAt}`)).size !== list.length) throw new Error('Duplicate saved versions.');
  return list;
}

export function appendBoundedVersion(schema: DraftSchema, list: StoredVersion[], v: StoredVersion): {list: StoredVersion[]; serialized: string} {
  if (list.length >= MAX_VERSIONS) throw new Error('Saved version limit reached.');
  const version = checkedVersion(schema, v);
  version.createdAt = list.reduce((latest, item) => Math.max(latest, item.createdAt + 1), version.createdAt);
  if (!Number.isSafeInteger(version.createdAt)) throw new Error('Invalid version timestamp.');
  const next = [...list, version];
  const serialized = JSON.stringify(next);
  if (serialized.length > MAX_STORAGE_TEXT) throw new Error('Saved version size limit reached.');
  return {list: next, serialized};
}
