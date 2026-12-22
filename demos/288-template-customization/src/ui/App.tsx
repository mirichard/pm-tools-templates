import React, { useEffect, useMemo, useState } from 'react';
import { SchemaForm } from './SchemaForm';
import { MarkdownPreview } from './MarkdownPreview';
import { TemplatePicker } from './TemplatePicker';
import { Toolbar, Version, download } from './Toolbar';
import { GuidedJourney, HandoffNotice } from '../guided/GuidedJourney';
import { parseHandoff } from '../guided/handoff';
import { DiffView } from './DiffView';
import { schemas, toMarkdown } from '../utils/templates';
import { validateData } from '../utils/validation';

const emptyDraft = Object.freeze({});

function prepareDraft(template: keyof typeof schemas, data: Record<string, unknown>) {
  const validation = validateData(schemas[template], data);
  const md = toMarkdown(template, data);
  const markdown = validation.valid ? md : `> DRAFT — required information is missing or invalid. Review before use.\n\n${md}`;
  return { validation, markdown };
}

export default function App() {
  const [handoff] = useState(() => parseHandoff(window.location.search));
  const [template, setTemplate] = useState<keyof typeof schemas>('charter');
  const [drafts, setDrafts] = useState<Partial<Record<keyof typeof schemas, Record<string, unknown>>>>({});
  const [dirty, setDirty] = useState<Partial<Record<keyof typeof schemas, boolean>>>({});
  const data = drafts[template] || emptyDraft;
  const current = useMemo(() => prepareDraft(template, data), [template, data]);
  const { validation, markdown: exportedMarkdown } = current;
  const setData = (next: Record<string, unknown>, unsaved: boolean) => {
    setDrafts(previous => ({ ...previous, [template]: next }));
    setDirty(previous => ({ ...previous, [template]: unsaved }));
    setShowDiff({});
  };
  useEffect(() => {
    if (!Object.values(dirty).some(Boolean)) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const [showDiff, setShowDiff] = useState<{a?: Version, b?: Version}>({});

  const charter = drafts.charter || emptyDraft;
  const { validation: charterValidation, markdown: charterMarkdown } =
    template === 'charter' ? current : prepareDraft('charter', charter);
  const charterFieldTitles = Object.fromEntries(Object.entries(schemas.charter.properties).map(([key, def]) => [key, def.title]));

  return (
    <main className="container" id="main" tabIndex={-1}>
      {handoff.status === 'valid' && (
        <GuidedJourney
          activeTemplate={template}
          revision={charter}
          onReturnToCharter={() => { setTemplate('charter'); setShowDiff({}); }}
          validation={charterValidation}
          markdown={charterMarkdown}
          requiredFields={schemas.charter.required}
          fieldTitles={charterFieldTitles}
          onDownload={() => download('charter.md', charterMarkdown)}
        />
      )}
      {handoff.status === 'invalid' && <HandoffNotice reason={handoff.reason} />}
      <section className="panel" aria-labelledby="editor-h">
        <h2 id="editor-h">Template Editor <span className="badge">Completion: {validation.completion}%</span></h2>
        <p aria-live="polite">{validation.valid ? 'Required fields complete.' : 'DRAFT — correct the fields below. Any download will include a warning.'} Saving or downloading does not record approval.</p>
        <p>Choose a template, enter your project information, then review and download the generated Markdown document.</p>
        <p>Switching templates retains drafts during this visit. Save a named version before reloading or leaving. Versions are stored only in this browser and may be cleared; download a backup.</p>
        <TemplatePicker value={template} onChange={(t)=>{ setTemplate(t); setShowDiff({}); }} />
        <p>{dirty[template] ? "Current template has unsaved changes." : "Use Save Version to keep a named copy in this browser."}</p>
        <Toolbar
          key={template}
          markdown={exportedMarkdown}
          templateKey={template}
          data={data}
          onSaved={() => setDirty(previous => ({ ...previous, [template]: false }))}
          onLoadVersion={(v)=> {
            if (!dirty[template] || window.confirm('Replace this unsaved draft with the saved version? Cancel to keep editing.')) setData(v.data, false);
          }}
          onDiffRequest={(a,b)=> setShowDiff({ a, b })}
        />
        <SchemaForm key={'form-' + template} validation={validation} schema={schemas[template]} value={data} onChange={(next)=> setData(next, true)} />
        {!validation.valid && (
          <div aria-live="polite" className="error" style={{ marginTop: 8 }}>
            {validation.errors.map((e, i) => <div key={i}>• {e}</div>)}
          </div>
        )}
      </section>
      <section className="panel" aria-labelledby="preview-h">
        <h2 id="preview-h">Live Preview</h2>
        <div className="toolbar">
          <span className="badge">Markdown</span>
        </div>
        {showDiff.a && showDiff.b ? (
          <div>
            <h3>Saved version comparison: {showDiff.a.name} vs {showDiff.b.name}</h3>
            <p>Download uses the current draft, not this comparison.</p>
            <button onClick={() => setShowDiff({})}>Return to current preview</button>
            <DiffView a={prepareDraft(template, showDiff.a.data).markdown} b={prepareDraft(template, showDiff.b.data).markdown} />
          </div>
        ) : (
          <MarkdownPreview markdown={exportedMarkdown} />
        )}
      </section>
    </main>
  );
}
