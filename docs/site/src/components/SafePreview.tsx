import React from 'react';
import { marked, type Token, type MarkedToken } from 'marked';
import path from 'node:path';

interface Props {
  content: string;
  filePath: string;
  files: Set<string>;
  ids: Map<string, string>;
  revision: string;
}

export function sourceUrl(file: string, revision: string, kind = 'blob') {
  return 'https://github.com/mirichard/pm-tools-templates/' + kind + '/' + revision + '/' +
    file.split('/').map(encodeURIComponent).join('/');
}

// Build only. No source-controlled attributes, HTML, image loading or URL
// schemes other than HTTP(S). Relative targets must be tracked by Git.
export function resolveLink(raw: string, { filePath, ids, files, revision }: Props) {
  if (!raw || raw !== raw.trim() || /[\p{Cc}\\]/u.test(raw) || raw.startsWith('//')) return;
  try {
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw);
      if (!url.username && !url.password) return url.href;
      return;
    }
    const [location, ...fragment] = raw.split('#');
    const file = decodeURIComponent(location);
    if (file.includes(':') || file.includes('\\') || file.includes('?')) return;
    const target = file ? path.posix.join(file.startsWith('/') ? '.' : path.posix.dirname(filePath), file).replace(/\/$/, '') : filePath;
    if (!files.has(target)) return;
    const id = ids.get(target);
    if (id && !fragment.length) return '/pm-tools-templates/templates/' + encodeURIComponent(id) + '/';
    const hash = fragment.length ? '#' + encodeURIComponent(decodeURIComponent(fragment.join('#'))) : '';
    return sourceUrl(target, revision, files.has(target + '/') ? 'tree' : 'blob') + hash;
  } catch { return; }
}

export default function SafePreview(props: Props) {
  const lines = props.content.replaceAll('\r\n', '\n').split('\n');
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1;
  const metadata = end > 0 ? lines.splice(0, end + 1).slice(1, -1) : [];
  const isRiskRegister = props.ids.get(props.filePath) === 'risk-register-template';
  let heading = 1;
  let section = 'Template';
  let tableNumber = 0;
  function render(tokens: Token[]): React.ReactNode {
    return tokens.map((token, i) => {
      const t = token as MarkedToken;
      switch (t.type) {
        case 'space': case 'def': return null;
        case 'heading': {
          heading = Math.min(t.depth + 1, heading + 1, 6);
          section = t.text;
          return React.createElement('h' + heading, { key: i }, render(t.tokens));
        }
        case 'paragraph': return <p key={i}>{render(t.tokens)}</p>;
        case 'blockquote': return <blockquote key={i}>{render(t.tokens)}</blockquote>;
        case 'list': return t.ordered ? <ol key={i} start={t.start || 1}>{render(t.items)}</ol> : <ul key={i}>{render(t.items)}</ul>;
        case 'list_item': return <li key={i}>{render(t.tokens)}</li>;
        case 'checkbox': return <span key={i}>{t.checked ? '☑ ' : '☐ '}</span>;
        case 'table': {
          const label = section + ' — table ' + (++tableNumber);
          const riskRows = isRiskRegister && t.header[0]?.text === 'ID';
          const worksheet = riskRows && tableNumber === 1;
          return <div key={i} id={worksheet ? 'risk-worksheet' : undefined}
            className={riskRows ? 'risk-grid' : undefined} role="region" aria-label={label} tabIndex={0}>
          <table aria-label={label}>
            <thead><tr>{t.header.map((cell, col) => <th scope="col" key={col}>{render(cell.tokens)}</th>)}</tr></thead>
            <tbody>{t.rows.map((row, r) => <tr key={r}>{row.map((cell, col) =>
              riskRows && col === 0 ? <th key={col} scope="row">{render(cell.tokens)}</th> :
              <td key={col}>{render(cell.tokens)}</td>)}</tr>)}</tbody>
          </table>
        </div>;
        }
        case 'code': return <pre key={i}><code>{t.text}</code></pre>;
        case 'codespan': return <code key={i}>{t.text}</code>;
        case 'strong': return <strong key={i}>{render(t.tokens)}</strong>;
        case 'em': return <em key={i}>{render(t.tokens)}</em>;
        case 'del': return <del key={i}>{render(t.tokens)}</del>;
        case 'hr': return <hr key={i} />;
        case 'br': return <br key={i} />;
        case 'link': {
          // Bare example addresses and bracketed form fields are editable
          // sample text, not calls to action or missing repository files.
          if (t.autolink && (t.href.startsWith('mailto:') || t.href.endsWith(']'))) return t.raw;
          if (t.href.startsWith('[') && t.href.endsWith(']')) return t.raw;
          if (isRiskRegister && t.href === '#risk-register') {
            return <a key={i} href="#risk-worksheet">{render(t.tokens)}</a>;
          }
          const href = resolveLink(t.href, props);
          return href ? <a key={i} href={href} rel="noopener noreferrer">{render(t.tokens)}</a>
            : <span key={i}>{render(t.tokens)} (link unavailable)</span>;
        }
        case 'text': return t.tokens ? <React.Fragment key={i}>{render(t.tokens)}</React.Fragment> : t.text;
        case 'image': case 'escape': case 'html': return t.text;
        default: return token.raw;
      }
    });
  }
  return <article className="readable-preview">
    {isRiskRegister && !lines.some(line => line.includes('](#risk-register)')) &&
      <a href="#risk-worksheet">Jump to the risk worksheet</a>}
    {!!metadata.length && <details><summary>Template metadata</summary>
      <dl>{metadata.map((line, i) => {
        const split = line.indexOf(':');
        return <React.Fragment key={i}><dt>{split > 0 ? line.slice(0, split).replaceAll('_', ' ') : 'Detail'}</dt>
          <dd>{line.slice(split + 1).trim()}</dd></React.Fragment>;
      })}</dl></details>}
    {render(marked.lexer(lines.join('\n')))}
  </article>;
}
