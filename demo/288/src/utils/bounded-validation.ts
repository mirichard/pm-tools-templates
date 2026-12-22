import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';

type FieldSchema = {
  type?: string;
  properties?: Record<string, FieldSchema>;
  required?: readonly string[];
  items?: FieldSchema;
  [keyword: string]: unknown;
};
type Result = { valid: boolean; errors: ErrorObject[] };
type Plan = {
  validate: ValidateFunction;
  required: readonly string[];
  properties: [string, Plan][];
  items?: Plan;
};

const ajv = new Ajv({ strict: false });
const diagnosticAjv = new Ajv({ strict: false });
const compiled = new WeakMap<FieldSchema, (draft: Record<string, unknown>) => Result>();
// Drafts already pass copyBoundedDraft before validation. Cap diagnostic work
// independently: invalid input must not make Ajv accumulate arbitrary errors.
const MAX_DIAGNOSTICS = 2000;
const MAX_DIAGNOSTIC_CHECKS = 16000;
const localKeywords = [
  'type', 'enum', 'const', 'minLength', 'maxLength', 'pattern', 'format',
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
  'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties',
] as const;

function buildPlan(schema: FieldSchema): Plan {
  // Validate each local field/container without recursively collecting errors.
  // The full schema remains the authority for all other/cross-field constraints.
  const local = Object.fromEntries(localKeywords
    .filter(keyword => Object.prototype.hasOwnProperty.call(schema, keyword))
    .map(keyword => [keyword, schema[keyword]]));
  return {
    validate: diagnosticAjv.compile(local),
    required: schema.type === 'object' ? schema.required || [] : [],
    properties: schema.type === 'object'
      ? Object.entries(schema.properties || {}).map(([key, child]) => [key, buildPlan(child)]) : [],
    items: schema.type === 'array' && schema.items && !Array.isArray(schema.items)
      ? buildPlan(schema.items) : undefined,
  };
}

function pointer(key: string): string {
  return key.replace(/~/g, '~0').replace(/\//g, '~1');
}

// For supported forms this retains one message per invalid field and each
// missing required field, without enabling AJV's unbounded all-errors mode.
export function compileBoundedValidator(schema: FieldSchema): (draft: Record<string, unknown>) => Result {
  const cached = compiled.get(schema);
  if (cached) return cached;
  const authoritative = ajv.compile(schema);
  const plan = buildPlan(schema);
  const validate = (draft: Record<string, unknown>): Result => {
    if (authoritative(draft)) return { valid: true, errors: [] };
    // Retain the authoritative failure even when a future schema has a
    // constraint that is not represented in the local diagnostic projection.
    const first = (authoritative.errors || [])[0];
    const errors: ErrorObject[] = [];
    let checks = 0;
    const available = () => checks < MAX_DIAGNOSTIC_CHECKS && errors.length < MAX_DIAGNOSTICS;
    const visit = (node: Plan, value: unknown, path: string): void => {
      if (!available()) return;
      checks++;
      if (!node.validate(value)) {
        const error = node.validate.errors?.[0];
        if (error) errors.push({ ...error, instancePath: path + error.instancePath });
      }
      if (Array.isArray(value) && node.items) {
        for (let i = 0; i < value.length && available(); i++) visit(node.items, value[i], path + '/' + i);
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        const record = value as Record<string, unknown>;
        for (const key of node.required) {
          if (!available()) break;
          checks++;
          if (!Object.prototype.hasOwnProperty.call(record, key)) errors.push({
            keyword: 'required', instancePath: path, schemaPath: '#/required',
            params: { missingProperty: key }, message: `must have required property '${key}'`,
          });
        }
        for (const [key, child] of node.properties) {
          if (!available()) break;
          checks++;
          if (Object.prototype.hasOwnProperty.call(record, key)) visit(child, record[key], path + '/' + pointer(key));
        }
      }
    };
    visit(plan, draft, '');
    // A compound/schema-wide failure is never turned into an apparently valid
    // draft or silently hidden by the field diagnostic budget.
    if (first && !errors.some(error => error.instancePath === first.instancePath &&
      error.keyword === first.keyword && JSON.stringify(error.params) === JSON.stringify(first.params))) {
      if (errors.length >= MAX_DIAGNOSTICS) errors.pop();
      errors.push(first);
    }
    return { valid: false, errors };
  };
  compiled.set(schema, validate);
  return validate;
}
