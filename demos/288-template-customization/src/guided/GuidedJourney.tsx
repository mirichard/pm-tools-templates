import React, { useEffect, useRef, useState } from 'react';
import { STEPS, StepKey, readProgress, sessionStore, writeProgress } from './handoff';
import type { ValidationResult } from '../utils/validation';

type Props = {
  activeTemplate: string;
  revision: Record<string, unknown>;
  onReturnToCharter: () => void;
  validation: ValidationResult;
  markdown: string;
  requiredFields: readonly string[];
  fieldTitles: Record<string, string>;
  onDownload: () => void;
};

const indexOf = (step: StepKey) => STEPS.findIndex(s => s.key === step);

export function GuidedJourney({ revision, activeTemplate, onReturnToCharter, validation, markdown, requiredFields, fieldTitles, onDownload }: Props) {
  const [initial] = useState(() => readProgress(sessionStore()));
  const [step, setStep] = useState<StepKey>('select');
  const [resumeFrom, setResumeFrom] = useState<StepKey | null>(initial.ok && initial.step && initial.step !== 'select' ? initial.step : null);
  const [storageOk, setStorageOk] = useState(initial.ok);
  const [announcement, setAnnouncement] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [downloadedDraft, setDownloadedDraft] = useState<Record<string, unknown> | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [finished, setFinished] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus();
  }, [step, finished]);

  const persist = (next: StepKey | null) => {
    if (!writeProgress(sessionStore(), next)) setStorageOk(false);
  };
  const go = (next: StepKey, message?: string) => {
    moved.current = true;
    setFinished(false);
    setDownloadedDraft(null);
    setConfirmed(false);
    setCopyError('');
    setDownloadError('');
    setStep(next);
    setResumeFrom(null);
    setAttempted(false);
    persist(next);
    const position = indexOf(next) + 1;
    setAnnouncement(message || `Step ${position} of ${STEPS.length}: ${STEPS[position - 1].label}`);
  };

  const missing = requiredFields.filter(key => validation.byField[`/${key}`]?.length);
  const names = missing.map(key => fieldTitles[key] || key).join(', ');
  const draftError = attempted && !validation.valid ? `Complete the required fields before reviewing: ${names}.` : '';
  useEffect(() => {
    if (downloadedDraft !== null && downloadedDraft !== revision) {
      setDownloadedDraft(null);
      setConfirmed(false);
      setAnnouncement('The charter has changed. Download the current draft again.');
    }
    setCopyError('');
    setDownloadError('');
  }, [revision, downloadedDraft]);
  const advanceFromDraft = () => {
    if (validation.valid) { go('review'); return; }
    setAttempted(true);
    setAnnouncement('');
    if (missing[0]) document.getElementById(`field-${missing[0]}`)?.focus();
  };

  const resume = () => {
    if (!resumeFrom) return;
    // Answers are kept in memory only; later steps need a valid draft (for example a restored saved version).
    if ((resumeFrom === 'review' || resumeFrom === 'download') && !validation.valid) {
      go('draft', 'Resumed at step 2 of 4: Draft. Unsaved answers are not kept after a reload; restore a saved version with Load or re-enter the required fields.');
    } else {
      go(resumeFrom, `Resumed at step ${indexOf(resumeFrom) + 1} of ${STEPS.length}: ${STEPS[indexOf(resumeFrom)].label}`);
    }
  };
  const restart = () => {
    go('select', 'Restarted at step 1 of 4: Select. Your fields were kept.');
  };
  const reset = () => {
    moved.current = true;
    setFinished(false); setDownloadedDraft(null); setConfirmed(false); setResumeFrom(null); setAttempted(false); setStep('select');
    setCopyError(''); setDownloadError('');
    persist(null);
    setAnnouncement('Tutorial progress cleared. Your fields and saved versions were not changed.');
  };
  const download = () => {
    if (!validation.valid) return;
    setConfirmed(false);
    setDownloadError('');
    try {
      onDownload();
      setDownloadedDraft(revision);
      setAnnouncement('Markdown download started. Open the file to continue.');
    } catch {
      setDownloadedDraft(null);
      setDownloadError('The Markdown download could not start. Try again or copy the draft for recovery.');
      setAnnouncement('');
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopyError('');
      setAnnouncement('Markdown copied for recovery. Retry the download to finish the guided steps.');
    } catch {
      setCopyError('Copy was blocked by the browser. Select the text in “Show Markdown to copy manually” instead.');
    }
  };
  const hasCurrentDownload = validation.valid && downloadedDraft === revision;
  const completedCurrentDraft = finished && hasCurrentDownload;
  const revisedAfterCompletion = finished && !hasCurrentDownload;
  const visibleStep = revisedAfterCompletion ? 'draft' : step;
  useEffect(() => {
    if (finished && !writeProgress(sessionStore(), revisedAfterCompletion ? 'draft' : null)) setStorageOk(false);
  }, [finished, revisedAfterCompletion]);

  const finish = () => {
    if (!hasCurrentDownload || !confirmed) return;
    moved.current = true;
    setFinished(true);
    setAnnouncement('Guided Project Charter complete.');
  };

  const current = indexOf(visibleStep);
  const charterActive = activeTemplate === 'charter';
  const status = !charterActive ? 'Guided Project Charter paused.'
    : revisedAfterCompletion && !draftError ? 'The charter has changed. Review and download the current draft to finish.'
    : announcement;

  return (
    <section className="panel guided" aria-labelledby="guided-h">
      <h2 id="guided-h">Guided Project Charter</h2>
      {charterActive && <ol className="steps" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s.key} aria-current={!completedCurrentDraft && i === current ? 'step' : undefined}
            className={i < current || completedCurrentDraft ? 'done' : i === current ? 'current' : ''}>
            {s.label}<span className="visually-hidden">{completedCurrentDraft || i < current ? ' (completed)' : i === current ? ' (current step)' : ''}</span>
          </li>
        ))}
      </ol>}
      <p role="status" className="guided-status">{status}</p>
      {!storageOk && (
        <p className="notice">Progress cannot be kept in this browser tab, so it will not survive a reload. You can still finish the steps and download your charter.</p>
      )}
      {charterActive && resumeFrom && (
        <div className="notice" role="group" aria-label="Resume guided steps">
          <p>You were on step {indexOf(resumeFrom) + 1} ({STEPS[indexOf(resumeFrom)].label}) earlier in this visit.</p>
          <button type="button" onClick={resume}>Resume</button>{' '}
          <button type="button" onClick={() => { setResumeFrom(null); restart(); }}>Restart</button>
        </div>
      )}
      {!charterActive ? (
        <div className="notice">
          <p>The guided steps apply to the Project Charter. Your charter answers are kept.</p>
          <button type="button" onClick={onReturnToCharter}>Return to Project Charter</button>
        </div>
      ) : completedCurrentDraft ? (
        <div>
          <h3 ref={heading} tabIndex={-1}>Your first charter draft is ready</h3>
          <p>You confirmed opening the Markdown download of this exact draft. You can share it for discussion; it is not an approved charter. Use <strong>Save Version</strong> below to keep a named copy in this browser.</p>
          <button type="button" onClick={restart}>Start again</button>
        </div>
      ) : (
        <div>
          {visibleStep === 'select' && <>
            <h3 ref={heading} tabIndex={-1}>Step 1 of 4: Project Charter selected</h3>
            <p>Create a short, editable Markdown draft for a first discussion. For delegated spending or governance boards, use the comprehensive governance charter instead. Sponsor approval is separate. It is a starting point for discussion, not project approval.</p>
            <p>You will need a project name, its purpose and its scope. Your answers stay in this browser and are not sent anywhere.</p>
            <button type="button" onClick={() => go('draft')}>Start drafting</button>
          </>}
          {visibleStep === 'draft' && <>
            <h3 ref={heading} tabIndex={-1}>Step 2 of 4: Draft</h3>
            {revisedAfterCompletion && <p>The earlier download does not contain your current changes.</p>}
            <p>Fill in <strong>Project Name</strong>, <strong>Purpose</strong> and <strong>Scope</strong> in the editor below. Success Criteria is optional. In Scope, include the first action the team should take.</p>
            {draftError && <p className="error" role="alert">{draftError}</p>}
            <div className="toolbar">
              <button type="button" onClick={() => go('select')}>Back</button>
              <button type="button" onClick={advanceFromDraft}>Next: Review</button>
            </div>
          </>}
          {visibleStep === 'review' && <>
            <h3 ref={heading} tabIndex={-1}>Step 3 of 4: Review</h3>
            <p>Read the <strong>Live Preview</strong>. Check that the purpose explains why the project exists and the scope says what is included and the first action.</p>
            <p>{validation.valid
              ? 'All required fields are complete, so the download will not carry a DRAFT warning.'
              : 'A required field is now empty, so the download would start with a DRAFT warning. Go back to Draft to complete it.'}</p>
            <p>Anything marked “(not provided)” is an open decision to discuss with your sponsor.</p>
            <div className="toolbar">
              <button type="button" onClick={() => go('draft')}>Back</button>
              <button type="button" onClick={() => (validation.valid ? go('download') : advanceFromDraft())}>Next: Download & use</button>
            </div>
          </>}
          {visibleStep === 'download' && <>
            <h3 ref={heading} tabIndex={-1}>Step 4 of 4: Download & use</h3>
            <p>Download the charter, open the file, and find its purpose, scope and first action.</p>
            <div className="toolbar">
              <button type="button" disabled={!validation.valid} onClick={download}>Download charter (.md)</button>
              <button type="button" onClick={copy}>Copy Markdown</button>
            </div>
            {copyError && <p className="error" role="alert">{copyError}</p>}
            {downloadError && <p className="error" role="alert">{downloadError}</p>}
            {!validation.valid && <p className="error">A required field is missing. Complete the draft before downloading it to finish.</p>}
            <details>
              <summary>Show Markdown to copy manually</summary>
              <label htmlFor="guided-markdown">Charter Markdown</label>
              <textarea id="guided-markdown" readOnly rows={10} value={markdown} />
            </details>
            <p>If the download does not appear, try again. Copy Markdown or use the editor toolbar to keep a backup; a backup alone does not finish the guided steps.</p>
            <label className="inline">
              <input type="checkbox" checked={hasCurrentDownload && confirmed} disabled={!hasCurrentDownload} onChange={e => setConfirmed(e.target.checked)} />
              I opened the file and found the purpose, scope and first action
            </label>
            <div className="toolbar">
              <button type="button" onClick={() => go('review')}>Back</button>
              <button type="button" disabled={!hasCurrentDownload || !confirmed} onClick={finish}>Finish</button>
            </div>
          </>}
        </div>
      )}
      <div className="toolbar guided-controls">
        <button type="button" onClick={restart}>Restart guided steps</button>
        <button type="button" onClick={reset}>Reset tutorial progress</button>
      </div>
    </section>
  );
}

export function HandoffNotice({ reason }: { reason: string }) {
  return (
    <section className="panel notice" role="region" aria-labelledby="handoff-h">
      <h2 id="handoff-h">Guided link not recognized</h2>
      <p>The guided journey did not start because {reason}. You can use the editor below, choose a template yourself, or start the guided Project Charter.</p>
      <p>
        <a href="?template=project-charter">Start the guided Project Charter</a>{' · '}
        <a href="../">Return to the Template Library</a>
      </p>
    </section>
  );
}
