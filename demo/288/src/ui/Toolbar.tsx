import React from 'react';
import { schemas } from '../utils/templates';
import { boundedVersions, appendBoundedVersion } from '../utils/draft-boundary';
type TemplateKey = keyof typeof schemas;

export type Version = { name: string; data: Record<string, unknown>; createdAt: number };

export function Toolbar({ markdown, templateKey, data, onLoadVersion, onDiffRequest }:
  { markdown: string, templateKey: TemplateKey, data: Record<string, unknown>, onLoadVersion: (v: Version)=>void, onDiffRequest: (a: Version, b: Version)=>void }) {
  const [verName, setVerName] = React.useState('');
  const [versions, setVersions] = React.useState<Version[]>([]);
  const [error, setError] = React.useState('');
  const [vA, setVA] = React.useState<string>('');
  const [vB, setVB] = React.useState<string>('');
  const refresh = React.useCallback(() => {
    try { setVersions(getVersions(templateKey)); setError(''); }
    catch { setVersions([]); setError('Saved versions could not be read. Existing storage has not been changed. Download your draft before repairing browser storage.'); }
  }, [templateKey]);
  React.useEffect(() => {
    refresh();
    setVA(''); setVB('');
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [refresh]);
  const save = () => {
    if (!verName.trim()) return;
    try {
      setVersions(saveVersion(templateKey, { name: verName.trim(), data, createdAt: Date.now() }));
      setVerName(''); setError('');
    } catch {
      setError('Version not saved. Your draft and existing saved data have been retained. Download Markdown as a backup and retry after restoring browser storage.');
    }
  };
  const load = (key: string) => {
    if (!key) return;
    try {
      const fresh = getVersions(templateKey);
      setVersions(fresh);
      const version = fresh.find(v => keyOf(v) === key);
      if (!version) throw new Error('Saved version unavailable');
      onLoadVersion(version); setError('');
    } catch { setError('Saved version unavailable. Retry to refresh; your current draft has been retained.'); }
  };

  return (<>
    <div className="toolbar" aria-label="Actions">
      <button data-testid="download-btn" className="btn btn-primary" onClick={()=>download(`${templateKey}.md`, markdown)}>Download Markdown</button>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <input data-testid="version-name" aria-label="Version name" placeholder="Version name" value={verName} onChange={e=>setVerName(e.target.value)} />
        <button data-testid="save-version-btn" className="btn" onClick={save}>Save Version</button>
      </div>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <label>Load:</label>
        <select data-testid="load-select" aria-label="Load version" value="" onChange={e => load(e.target.value)}>
          <option value="">Select…</option>
          {versions.map(v => <option key={keyOf(v)} value={keyOf(v)}>{v.name}</option>)}
        </select>
      </div>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <label>Diff:</label>
        <select data-testid="diff-a" aria-label="Diff A" value={vA} onChange={e=>setVA(e.target.value)}>
          <option value="">A…</option>
          {versions.map(v => <option key={keyOf(v)} value={keyOf(v)}>{v.name}</option>)}
        </select>
        <select data-testid="diff-b" aria-label="Diff B" value={vB} onChange={e=>setVB(e.target.value)}>
          <option value="">B…</option>
          {versions.map(v => <option key={keyOf(v)} value={keyOf(v)}>{v.name}</option>)}
        </select>
        <button data-testid="show-diff-btn" className="btn" disabled={!vA || !vB} onClick={() => {
          try {
            const fresh = getVersions(templateKey);
            setVersions(fresh);
            const a = fresh.find(x => keyOf(x) === vA);
            const b = fresh.find(x => keyOf(x) === vB);
            if (!a || !b) throw new Error('Saved version unavailable');
            onDiffRequest(a,b); setError('');
          } catch { setError('Saved versions changed or could not be read. Retry to refresh.'); }
        }}>Show Diff</button>
      </div>
    </div>
    {error && <div role="alert" className="error">{error} <button onClick={refresh}>Retry</button></div>}
  </>);
}

function download(name: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

function storageKey(templateKey: string) { return `pmtools:demo288:versions:${templateKey}`; }
export function getVersions(templateKey: TemplateKey): Version[] {
  return boundedVersions(schemas[templateKey], localStorage.getItem(storageKey(templateKey)));
}
export function saveVersion(templateKey: TemplateKey, v: Version): Version[] {
  const next = appendBoundedVersion(schemas[templateKey], getVersions(templateKey), v);
  localStorage.setItem(storageKey(templateKey), next.serialized);
  return next.list;
}
export function keyOf(v: Version) { return `${v.name}:${v.createdAt}`; }
