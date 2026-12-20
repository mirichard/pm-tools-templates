// Search → editor selection contract v1 (#1559/#1561): exactly one `template`
// query parameter with the public key `project-charter` and nothing else.
export const GUIDED_PUBLIC_KEY = 'project-charter';
export const GUIDED_EDITOR_TEMPLATE = 'charter' as const;

export type Handoff = { status: 'none' } | { status: 'valid' } | { status: 'invalid'; reason: string };

export function parseHandoff(search: string): Handoff {
  const params = new URLSearchParams(search);
  const keys = [...params.keys()];
  if (keys.length === 0) return { status: 'none' };
  const values = params.getAll('template');
  if (values.length === 0) return { status: 'none' };
  if (values.length > 1) return { status: 'invalid', reason: 'more than one template was requested' };
  if (keys.length !== 1) return { status: 'invalid', reason: 'the link contains unexpected parameters' };
  if (values[0] !== GUIDED_PUBLIC_KEY) return { status: 'invalid', reason: 'the requested template has no guided journey' };
  return { status: 'valid' };
}

export const STEPS = [
  { key: 'select', label: 'Select' },
  { key: 'draft', label: 'Draft' },
  { key: 'review', label: 'Review' },
  { key: 'download', label: 'Download & use' }
] as const;
export type StepKey = typeof STEPS[number]['key'];

// Session progress holds only the step and template — never form answers.
export const PROGRESS_KEY = 'pmtools:guided:v1';
type Progress = { v: 1; template: typeof GUIDED_PUBLIC_KEY; step: StepKey };

export type ProgressRead = { ok: true; step: StepKey | null } | { ok: false };

export function readProgress(storage: Storage | null): ProgressRead {
  try {
    if (!storage) return { ok: false };
    const raw = storage.getItem(PROGRESS_KEY);
    if (raw === null) return { ok: true, step: null };
    const parsed = JSON.parse(raw) as Partial<Progress>;
    if (parsed?.v !== 1 || parsed.template !== GUIDED_PUBLIC_KEY || !STEPS.some(s => s.key === parsed.step)) return { ok: false };
    return { ok: true, step: parsed.step as StepKey };
  } catch {
    return { ok: false };
  }
}

export function writeProgress(storage: Storage | null, step: StepKey | null): boolean {
  try {
    if (!storage) return false;
    if (step === null) storage.removeItem(PROGRESS_KEY);
    else storage.setItem(PROGRESS_KEY, JSON.stringify({ v: 1, template: GUIDED_PUBLIC_KEY, step } satisfies Progress));
    return true;
  } catch {
    return false;
  }
}

export function sessionStore(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}
