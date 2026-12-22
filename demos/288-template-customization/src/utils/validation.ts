import { type ErrorObject } from 'ajv';
import { compileBoundedValidator } from './bounded-validation';
import { copyBoundedDraft } from './draft-boundary';

export type FieldSchema = {
  type?: string;
  title?: string;
  properties?: Record<string, FieldSchema>;
  items?: FieldSchema;
  required?: readonly string[];
  enum?: readonly string[];
};
export type ValidationResult = { valid: boolean; completion: number; errors: string[]; byField: Record<string, string[]> };

export function validateData(schema: FieldSchema, value: Record<string, unknown>): ValidationResult {
  let draft: Record<string, unknown>;
  try { draft = copyBoundedDraft(schema, value); }
  catch { return { completion: 0, valid: false, errors: ['Draft exceeds supported limits or has invalid data.'], byField: Object.create(null) }; }
  // Work on the bounded copy only. Retain the editable original, including
  // incomplete values, for recovery and export.
  const fields: string[] = [];
  function visit(node: FieldSchema, record: Record<string, unknown>, path: string) {
    for (const [key, child] of Object.entries(node.properties || {})) {
      const field = path + '/' + key;
      const value = record[key];
      if (child.type === 'object' && value && typeof value === 'object') {
        visit(child, value as Record<string, unknown>, field);
      } else if (Array.isArray(value) && child.items && value.length) {
        const item = child.items;
        if (item.type === 'object') value.forEach((row, i) => visit(item, row, field + '/' + i));
      } else {
        if (node.required?.includes(key)) fields.push(field);
        if (typeof value === 'string' && !value.trim()) delete record[key];
      }
    }
  }
  visit(schema, draft, '');
  const { valid, errors: ajvErrors } = compileBoundedValidator(schema)(draft);
  const byField: Record<string, string[]> = Object.create(null);
  const errors = ajvErrors.map((e: ErrorObject) => {
    const path = e.keyword === 'required' ? `${e.instancePath}/${e.params.missingProperty}` : e.instancePath;
    const message = describeError(schema, path, e);
    (byField[path] ||= []).push(message);
    return message;
  });
  const issue = (path: string, message: string) => {
    (byField[path] ||= []).push(message);
    errors.push(message);
  };
  if (schema.properties?.startDate && schema.properties.endDate) {
    const start = calendarDate(draft.startDate);
    const end = calendarDate(draft.endDate);
    if (draft.startDate && !start) issue('/startDate', 'Enter a real start date as YYYY-MM-DD or MM/DD/YYYY.');
    if (draft.endDate && !end) issue('/endDate', 'Enter a real end date as YYYY-MM-DD or MM/DD/YYYY.');
    if (start && end && end < start) issue('/endDate', 'End date must be on or after the start date.');
  }
  const complete = valid && !errors.length;
  const filled = fields.filter(path => !byField[path]).length;
  const completion = complete ? 100 : Math.min(99, Math.floor(100 * filled / Math.max(1, fields.length)));
  return { valid: complete, errors, byField, completion };
}

function calendarDate(value: unknown) {
  if (typeof value !== 'string') return;
  const iso = value.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$1-$2');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith('0000')) return;
  const date = new Date(iso + 'T00:00:00Z');
  if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso) return iso;
}

// Plain-language field label from the schema titles the form displays, e.g. "Risks › item 2 › Owner".
function fieldLabel(schema: FieldSchema, path: string): string {
  const parts: string[] = [];
  let node: FieldSchema | undefined = schema;
  for (const segment of path.split('/').slice(1)) {
    if (node?.type === 'array' && /^\d+$/.test(segment)) {
      parts.push(`item ${Number(segment) + 1}`);
      node = node.items;
    } else {
      node = node?.properties?.[segment];
      parts.push(node?.title || segment);
    }
  }
  return parts.join(' › ') || 'This form';
}

const TYPE_WORDS: Record<string, string> = {
  string: 'text', number: 'a number', integer: 'a whole number', boolean: 'yes or no', array: 'a list', object: 'a group of fields'
};

function describeError(schema: FieldSchema, path: string, e: ErrorObject): string {
  const label = fieldLabel(schema, path);
  switch (e.keyword) {
    case 'required': return `${label} is required.`;
    case 'type': return `${label} must be ${TYPE_WORDS[String(e.params.type)] || 'a valid value'}.`;
    case 'enum': return `${label} must be one of the listed options.`;
    default: return `${label}: ${e.message || 'invalid value'}.`;
  }
}

// Stored drafts may be incomplete, but must have the template's data types.
export function hasDraftShape(schema: FieldSchema, value: unknown): boolean {
  try { copyBoundedDraft(schema, value, true); return true; } catch { return false; }
}
