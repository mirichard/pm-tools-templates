import Ajv, { ErrorObject } from 'ajv';
import { copyBoundedDraft } from './draft-boundary';

export type FieldSchema = {
  type?: string;
  title?: string;
  properties?: Record<string, FieldSchema>;
  items?: FieldSchema;
  required?: readonly string[];
  enum?: readonly string[];
};
export type ValidationResult = { valid: boolean; errors: string[]; byField: Record<string, string[]> };
const ajv = new Ajv({ allErrors: true, strict: false });

export function validateData(schema: FieldSchema, value: Record<string, unknown>): ValidationResult {
  let draft: Record<string, unknown>;
  try { draft = copyBoundedDraft(schema, value); }
  catch { return { valid: false, errors: ['Draft exceeds supported limits or has invalid data.'], byField: Object.create(null) }; }
  const validate = ajv.compile(schema);
  const valid = !!validate(draft);
  const byField: Record<string, string[]> = Object.create(null);
  const errors = (validate.errors || []).map((e: ErrorObject) => {
    const path = e.keyword === 'required' ? `${e.instancePath}/${e.params.missingProperty}` : e.instancePath;
    const message = describeError(schema, path, e);
    (byField[path] ||= []).push(message);
    return message;
  });
  return { valid, errors, byField };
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
