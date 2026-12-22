import React from 'react';
import Ajv, { ErrorObject, JSONSchemaType } from 'ajv';
import {copyBoundedDraft} from '../utils/draft-boundary';

export type ValidationResult = { valid: boolean; errors: string[]; byField: Record<string, string[]> };

const ajv = new Ajv({ allErrors: true, strict: false });

type Props = {
  schema: JSONSchemaType<any> | any;
  value: Record<string, unknown>;
  onChange: (value: Record<string, unknown>, validation: ValidationResult) => void;
};

export function SchemaForm({ schema, value, onChange }: Props) {
  const validate = React.useMemo(() => ajv.compile(schema), [schema]);

  // Reject unsupported incoming drafts before reading fields, cloning values or
  // rendering arrays. Never relay an unbounded prop back to the controlled app.
  const current = React.useMemo(() => {
    try {
      const draft = copyBoundedDraft(schema, value);
      validate(draft);
      return { draft, errors: groupErrorsForRendering(schema, validate.errors || []) };
    } catch {
      return null;
    }
  }, [validate, schema, value]);
  if (!current) {
    return <p role="alert">Input exceeds supported draft limits or has an invalid structure. Load a valid draft to continue editing.</p>;
  }
  const { draft, errors: currentErrors } = current;

  const updateValue = (path: string[], next: any) => {
    const updated = setAtPath(draft, path, next);
    runValidate(updated);
  };

  const runValidate = (updated: Record<string, unknown>) => {
    let bounded: Record<string, unknown>;
    try { bounded = copyBoundedDraft(schema, updated); }
    catch {
      onChange(draft, {valid:false, errors:['Input exceeds supported draft limits or has an invalid structure.'], byField:{}});
      return;
    }
    const valid = validate(bounded);
    const ajvErrors = validate.errors || [];
    const errors = ajvErrors.map(formatAjvError);
    const byField = groupErrorsByField(ajvErrors);
    onChange(bounded, { valid: !!valid, errors, byField });
  };

  const renderField = (path: string[], key: string, def: any) => {
    const id = `field-${[...path, key].join('-')}`;
    const errId = `err-${[...path, key].join('-')}`;
    const fullPath = [...path, key];
    const val = getAtPath(draft, fullPath);
    const label = def.title || key;
    const requiredList: string[] = (path.length === 0 ? (schema.required || []) : (def.required || [])) as string[];
    const isRequired = requiredList?.includes(key) || false;

    const fieldKey = fieldPathKey(fullPath);
    const describedBy = (byFieldRef()?.[fieldKey]?.length ? errId : undefined);

    // Arrays
    if (def.type === 'array') {
      const arr = Array.isArray(val) ? val as any[] : [];
      const items = def.items || {};
      if (items.type === 'object') {
        return (
          <div key={id}>
            <label>{label}{isRequired ? ' *' : ''}</label>
            {arr.map((item, idx) => (
              <fieldset key={`${id}-${idx}`} style={{ border: '1px solid #eee', padding: 8, marginTop: 8 }}>
                <legend>Item {idx + 1}</legend>
                {Object.entries(items.properties || {}).map(([k, subDef]: any) => (
                  renderField([...fullPath, String(idx)], k as string, subDef)
                ))}
              </fieldset>
            ))}
            <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => {
                const newObj: any = {};
                Object.keys(items.properties || {}).forEach(k => newObj[k] = '');
                updateValue(fullPath, [...arr, newObj]);
              }}>Add Item</button>
              {arr.length > 0 && (
                <button type="button" onClick={() => {
                  const next = arr.slice(0, -1);
                  updateValue(fullPath, next);
                }}>Remove Last</button>
              )}
            </div>
            {renderErrors(fieldKey, errId)}
          </div>
        );
      }
      if (items.type === 'string') {
        return (
          <div key={id}>
            <label htmlFor={id}>{label}{isRequired ? ' *' : ''}</label>
            <textarea id={id} rows={4} aria-required={isRequired} aria-invalid={hasFieldError(fieldKey)} aria-describedby={describedBy}
              value={Array.isArray(val) ? (val as string[]).join('\n') : ''}
              onChange={(e) => {
                if (e.target.value.length > 125_200) {
                  onChange(draft, {valid:false, errors:['Input exceeds supported draft limits.'], byField:{}});
                  return;
                }
                updateValue(fullPath, e.target.value.split(/\r?\n/).filter(Boolean));
              }} />
            {renderErrors(fieldKey, errId)}
          </div>
        );
      }
    }

    // Objects
    if (def.type === 'object' && def.properties) {
      return (
        <fieldset key={id} style={{ border: '1px solid #eee', padding: 8, marginTop: 8 }}>
          <legend>{label}</legend>
          {Object.entries(def.properties).map(([k, subDef]: any) => renderField(fullPath, k as string, subDef))}
          {renderErrors(fieldKey, errId)}
        </fieldset>
      );
    }

    // Enums
    if (def.enum) {
      return (
        <div key={id}>
          <label htmlFor={id}>{label}{isRequired ? ' *' : ''}</label>
          <select id={id} aria-required={isRequired} aria-invalid={hasFieldError(fieldKey)} aria-describedby={describedBy}
            value={String(val ?? '')} onChange={(e) => updateValue(fullPath, e.target.value)}>
            <option value="">Select…</option>
            {def.enum.map((opt: string) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
          {renderErrors(fieldKey, errId)}
        </div>
      );
    }

    // Numbers
    if (def.type === 'number' || def.type === 'integer') {
      return (
        <div key={id}>
          <label htmlFor={id}>{label}{isRequired ? ' *' : ''}</label>
          <input id={id} type="number" aria-required={isRequired} aria-invalid={hasFieldError(fieldKey)} aria-describedby={describedBy}
            value={(val as any) ?? ''}
            onChange={(e) => updateValue(fullPath, e.target.value === '' ? undefined : Number(e.target.value))} />
          {renderErrors(fieldKey, errId)}
        </div>
      );
    }

    // Strings (textarea heuristic)
    const isTextarea = (def.type === 'string') && (label.toLowerCase().includes('scope') || label.toLowerCase().includes('purpose') || label.toLowerCase().includes('criteria') || (def.maxLength ?? 0) > 120);
    return (
      <div key={id}>
        <label htmlFor={id}>{label}{isRequired ? ' *' : ''}</label>
        {isTextarea ? (
          <textarea id={id} rows={5} aria-required={isRequired} aria-invalid={hasFieldError(fieldKey)} aria-describedby={describedBy}
            value={(val as any) ?? ''} onChange={(e) => updateValue(fullPath, e.target.value)} />
        ) : (
          <input id={id} type="text" aria-required={isRequired} aria-invalid={hasFieldError(fieldKey)} aria-describedby={describedBy}
            value={(val as any) ?? ''} onChange={(e) => updateValue(fullPath, e.target.value)} />
        )}
        {renderErrors(fieldKey, errId)}
      </div>
    );
  };

  return (
    <form onSubmit={(e) => e.preventDefault()} aria-describedby="form-help">
      {Object.entries(schema.properties || {}).map(([k, def]) => renderField([], k, def))}
      <p id="form-help" style={{ fontSize: 12, color: '#666', marginTop: 12 }}>Required fields: {(schema.required || []).join(', ') || 'None'}</p>
    </form>
  );

  function hasFieldError(fieldKey: string): boolean {
    const m = byFieldRef();
    return !!(m[fieldKey] && m[fieldKey].length);
  }
  function renderErrors(fieldKey: string, errId: string) {
    const m = byFieldRef();
    if (!m[fieldKey] || m[fieldKey].length === 0) return null;
    return (
      <ul id={errId} className="error" role="alert" aria-live="polite">
        {m[fieldKey].map((msg, i) => (<li key={i}>{msg}</li>))}
      </ul>
    );
  }
  function byFieldRef(): Record<string, string[]> {
    return currentErrors;
  }
}

function formatAjvError(e: ErrorObject): string {
  const path = e.instancePath ? e.instancePath.replace(/\//g, '.').replace(/^\./, '') : '';
  const at = path ? ` at ${path}` : '';
  return `${e.message || 'Invalid value'}${at}`;
}

// Use the exact JSON Pointer field path for inline errors. Top-level grouping
// remains available to the caller, but repeating it inside every array row
// multiplies error-list rendering by the number of fields.
function fieldPathKey(path: string[]): string {
  return path.map(key => key.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
}
function groupErrorsForRendering(schema: any, errors: ErrorObject[]): Record<string, string[]> {
  const map: Record<string, string[]> = Object.create(null);
  for (const e of errors) {
    const parts = e.instancePath ? e.instancePath.slice(1).split('/').map(key => key.replace(/~1/g, '/').replace(/~0/g, '~')) : [];
    if (e.keyword === 'required' && typeof e.params.missingProperty === 'string') parts.push(e.params.missingProperty);
    // String-array items share one textarea control; associate their errors
    // with that control instead of losing per-item errors.
    let node = schema;
    const fieldPath: string[] = [];
    for (const part of parts) {
      if (node?.type === 'array' && node.items?.type === 'string') break;
      fieldPath.push(part);
      node = node?.type === 'array' ? node.items : node?.properties?.[part];
    }
    const key = fieldPathKey(fieldPath);
    if (!key) continue;
    (map[key] ||= []).push(e.message || 'Invalid value');
  }
  return map;
}

function groupErrorsByField(errors: ErrorObject[]): Record<string, string[]> {
  const map: Record<string, string[]> = Object.create(null);
  for (const e of errors) {
    const path = e.instancePath ? e.instancePath.replace(/^\//, '') : '';
    const key = path.split('/')[0] || (e.params as any)?.missingProperty || '';
    if (!key) continue;
    const msg = e.message || 'Invalid value';
    if (!map[key]) map[key] = [];
    map[key].push(msg);
  }
  return map;
}

function getAtPath(obj: any, path: string[]): any {
  return path.reduce((acc, k) => (acc && typeof acc === 'object') ? acc[k] : undefined, obj);
}
function setAtPath(obj: any, path: string[], value: any): any {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  const clone = Array.isArray(obj) ? [...obj] : { ...(obj || {}) };
  clone[head] = rest.length ? setAtPath(clone[head], rest, value) : value;
  return clone;
}
