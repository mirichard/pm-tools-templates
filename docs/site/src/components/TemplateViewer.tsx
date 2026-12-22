import React, { useEffect, useState } from 'react';
import { base, browseHref } from '../lib/browseReturn';

interface ChangelogEntry { hash: string; date: string; message: string }
interface Props {
  templateId: string;
  title: string;
  content: string;
  source: string;
  children: React.ReactNode;
}

export default function TemplateViewer({ templateId, title, content, source, children }: Props) {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  const [tab, setTab] = useState('Preview');
  const [history, setHistory] = useState<ChangelogEntry[] | 'loading' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const id = encodeURIComponent(templateId);

  useEffect(() => {
    if (tab !== 'Version History') return;
    const controller = new AbortController();
    setHistory('loading');
    fetch(base + 'changelog/' + id + '.json', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (data.templateId !== templateId || !Array.isArray(data.changes) ||
          !data.changes.every((entry: ChangelogEntry) => typeof entry.hash === 'string' &&
            typeof entry.date === 'string' && typeof entry.message === 'string')) throw Error();
        if (!controller.signal.aborted) setHistory(data.changes);
      })
      .catch(() => { if (!controller.signal.aborted) setHistory('error'); });
    return () => controller.abort();
  }, [tab, id, templateId, retry]);

  return <div className="container viewer">
    <a href={browseHref} className="btn btn-secondary">Back to results</a>
    <h1>{title}</h1>
    {!ready && <p role="status">Loading preview controls…</p>}
    <div className="viewer-actions">
      {['Preview', 'Markdown source', 'Version History'].map(name =>
        <button disabled={!ready} key={name} type="button" aria-pressed={tab === name}
          className={tab === name ? 'btn btn-primary' : 'btn btn-secondary'}
          onClick={() => setTab(name)}>{name}</button>)}
      <a className="btn btn-secondary" href={source}>View on GitHub</a>
      <a className="btn btn-primary" download href={base + 'downloads/' + id + '.md'}>Download original (.md)</a>
    </div>
    <p>The original is one editable Markdown file. Links to companion resources need the folder structure.
      Use Preview above to follow links online, or <a href="https://github.com/mirichard/pm-tools-templates/archive/refs/heads/main.zip">download the full ZIP</a> and extract all folders before opening the template in its original location.</p>
    {!content.trim() && <p role="alert">Preview unavailable. Check the original on GitHub.</p>}
    <div hidden={tab !== 'Preview'}>{children}</div>
    <pre hidden={tab !== 'Markdown source'} aria-label={'Markdown source of ' + title}>{content}</pre>
    {tab === 'Version History' && <section>
      <h2>Version History</h2>
      {history === 'loading' ? <p role="status">Loading history…</p> :
       history === 'error' ? <p role="alert">History unavailable. <button className="btn btn-secondary" onClick={() => setRetry(n => n + 1)}>Retry history</button></p> :
       !history.length ? <p>No changelog available for this template.</p> :
       <ol>{history.map(entry => <li key={entry.hash}><time>{entry.date}</time>{' '}
         <code>{entry.hash.slice(0, 7)}</code> {entry.message}</li>)}</ol>}
    </section>}
  </div>;
}
