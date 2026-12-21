const listEl = document.getElementById('file-list');
const contentEl = document.getElementById('content');
const searchEl = document.getElementById('search');
const consentEl = document.getElementById('consent');
const btnYes = document.getElementById('consent-yes');
const btnNo = document.getElementById('consent-no');

const consentKey = 'telemetry-consent';
let consent = localStorage.getItem(consentKey);
if (consent !== 'yes') {
  consentEl.style.display = 'flex';
} else {
  consentEl.style.display = 'none';
}
btnYes.onclick = () => { localStorage.setItem(consentKey, 'yes'); consentEl.style.display = 'none'; };
btnNo.onclick = () => { localStorage.setItem(consentKey, 'no'); consentEl.style.display = 'none'; };

// Render Marked lexer tokens as DOM nodes without an HTML parsing sink.
function safeMarkdownUrl(value, image = false) {
  if (!value) return null;
  try {
    const parsed = new URL(value, document.baseURI);
    const permitted = image ? ['https:', 'http:'] : ['https:', 'http:', 'mailto:'];
    return permitted.includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

function renderSafeMarkdown(tokens) {
  const fragment = document.createDocumentFragment();
  const appendText = (parent, value) => {
    if (typeof value === 'string') parent.appendChild(document.createTextNode(value));
  };
  const appendTag = (parent, tag) => {
    // Use literal DOM constructors only, even if the token payload is malformed.
    let node;
    switch (tag) {
      case 'h1': node = document.createElement('h1'); break;
      case 'h2': node = document.createElement('h2'); break;
      case 'h3': node = document.createElement('h3'); break;
      case 'h4': node = document.createElement('h4'); break;
      case 'h5': node = document.createElement('h5'); break;
      case 'h6': node = document.createElement('h6'); break;
      case 'p': node = document.createElement('p'); break;
      case 'blockquote': node = document.createElement('blockquote'); break;
      case 'strong': node = document.createElement('strong'); break;
      case 'em': node = document.createElement('em'); break;
      case 'del': node = document.createElement('del'); break;
      case 'code': node = document.createElement('code'); break;
      case 'pre': node = document.createElement('pre'); break;
      case 'br': node = document.createElement('br'); break;
      case 'hr': node = document.createElement('hr'); break;
      case 'a': node = document.createElement('a'); break;
      case 'img': node = document.createElement('img'); break;
      case 'ol': node = document.createElement('ol'); break;
      case 'ul': node = document.createElement('ul'); break;
      case 'li': node = document.createElement('li'); break;
      case 'input': node = document.createElement('input'); break;
      case 'table': node = document.createElement('table'); break;
      case 'thead': node = document.createElement('thead'); break;
      case 'tr': node = document.createElement('tr'); break;
      case 'tbody': node = document.createElement('tbody'); break;
      case 'th': node = document.createElement('th'); break;
      case 'td': node = document.createElement('td'); break;
      default: throw new Error('Unsupported Markdown element');
    }
    parent.appendChild(node);
    return node;
  };
  const children = (parent, token, depth) => {
    if (Array.isArray(token.tokens)) visit(parent, token.tokens, depth + 1);
    else appendText(parent, token.text);
  };
  function visit(parent, values, depth = 0) {
    if (!Array.isArray(values) || depth > 128) return;
    for (const token of values) {
      if (!token || typeof token !== 'object') continue;
      switch (token.type) {
        case 'space': case 'def': break;
        case 'heading': {
          if (Number.isInteger(token.depth) && token.depth >= 1 && token.depth <= 6) {
            children(appendTag(parent, `h${token.depth}`), token, depth);
          }
          break;
        }
        case 'paragraph': children(appendTag(parent, 'p'), token, depth); break;
        case 'blockquote': children(appendTag(parent, 'blockquote'), token, depth); break;
        case 'strong': case 'em': case 'del':
          children(appendTag(parent, token.type), token, depth); break;
        case 'text': case 'escape': children(parent, token, depth); break;
        case 'codespan': appendText(appendTag(parent, 'code'), token.text); break;
        case 'code': {
          const code = appendTag(appendTag(parent, 'pre'), 'code');
          if (typeof token.lang === 'string') {
            const lang = token.lang.split(/\s+/)[0];
            if (/^[A-Za-z0-9_+-]{1,40}$/.test(lang)) code.className = `language-${lang}`;
          }
          appendText(code, token.text);
          break;
        }
        case 'br': case 'hr': appendTag(parent, token.type); break;
        case 'link': {
          const link = appendTag(parent, 'a');
          const href = safeMarkdownUrl(token.href);
          if (href) link.setAttribute('href', href);
          if (typeof token.title === 'string') link.title = token.title;
          children(link, token, depth);
          break;
        }
        case 'image': {
          const image = appendTag(parent, 'img');
          image.alt = typeof token.text === 'string' ? token.text : '';
          image.referrerPolicy = 'no-referrer';
          if (typeof token.title === 'string') image.title = token.title;
          const src = safeMarkdownUrl(token.href, true);
          if (src) image.setAttribute('src', src);
          break;
        }
        case 'list': {
          const list = appendTag(parent, token.ordered ? 'ol' : 'ul');
          if (token.ordered && Number.isSafeInteger(token.start)) list.start = token.start;
          if (!Array.isArray(token.items)) break;
          for (const item of token.items) {
            if (!item || typeof item !== 'object') continue;
            const li = appendTag(list, 'li');
            if (item.task === true) {
              const checkbox = appendTag(li, 'input');
              checkbox.type = 'checkbox';
              checkbox.checked = item.checked === true;
              checkbox.disabled = true;
              checkbox.tabIndex = -1;
              checkbox.setAttribute('aria-hidden', 'true');
              appendText(li, ' ');
            }
            children(li, item, depth);
          }
          break;
        }
        case 'table': {
          const table = appendTag(parent, 'table');
          const header = appendTag(appendTag(table, 'thead'), 'tr');
          const body = appendTag(table, 'tbody');
          const row = (target, cells, tag) => {
            if (!Array.isArray(cells)) return;
            for (const [i, cell] of cells.entries()) {
              const element = appendTag(target, tag);
              const align = Array.isArray(token.align) ? token.align[i] : null;
              if (['left', 'center', 'right'].includes(align)) element.style.textAlign = align;
              if (cell && typeof cell === 'object') children(element, cell, depth);
            }
          };
          row(header, token.header, 'th');
          if (Array.isArray(token.rows)) {
            for (const cells of token.rows) row(appendTag(body, 'tr'), cells, 'td');
          }
          break;
        }
        case 'html': {
          // Preserve simple authored fragment anchors without interpreting markup.
          const anchor = typeof token.raw === 'string' &&
            /^\s*<a\s+id=["']([A-Za-z0-9_.:-]+)["']\s*>\s*(?:<\/a>\s*)?$/.exec(token.raw);
          if (anchor) appendTag(parent, 'a').id = anchor[1];
          // All other raw HTML is literal text (never parsed or loaded).
          else if (!/^\s*<\/a>\s*$/i.test(token.raw ?? '')) appendText(parent, token.raw);
          break;
        }
        default: appendText(parent, token.text);
      }
    }
  }
  visit(fragment, tokens);
  return fragment;
}

function textSpan(className, value) {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = value;
  return span;
}

async function fetchIndex() {
  const res = await fetch('/api/index');
  const data = await res.json();
  return data.files;
}

function groupFilesByTopLevel(files) {
  const groups = Object.create(null);
  for (const f of files) {
    const parts = f.split('/');
    const top = parts.length > 1 ? parts[0] : 'Other';
    if (!groups[top]) groups[top] = [];
    groups[top].push(f);
  }
  return groups;
}

function humanizeTitle(filePath) {
  const name = filePath.split('/').pop() || filePath;
  return name.replace(/\.md$/i, '').replace(/[_-]+/g, ' ');
}

function renderList(files) {
  listEl.replaceChildren();
  const groups = groupFilesByTopLevel(files);
  const groupNames = Object.keys(groups).sort((a, b) => a.localeCompare(b));
  for (const g of groupNames) {
    const details = document.createElement('details');
    details.className = 'group';
    details.open = true;

    const summary = document.createElement('summary');
    summary.append(textSpan('group-name', g), textSpan('count', groups[g].length));
    details.appendChild(summary);

    const ul = document.createElement('ul');
    ul.className = 'group-list';

    for (const f of groups[g]) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'file-item';
      btn.type = 'button';
      const title = humanizeTitle(f);
      btn.append(textSpan('title', title), textSpan('path', f));
      btn.addEventListener('click', () => loadFile(f, btn));
      li.appendChild(btn);
      ul.appendChild(li);
    }

    details.appendChild(ul);
    listEl.appendChild(details);
  }
}

async function loadFile(file, liEl) {
  setBusy(true);
  for (const b of listEl.querySelectorAll('button.file-item')) { b.classList.remove('active'); b.removeAttribute('aria-current'); }
  if (liEl) { liEl.classList.add('active'); liEl.setAttribute('aria-current', 'true'); }
  const etag = contentEl.dataset.etag || '';
  const res = await fetch(`/api/preview?path=${encodeURIComponent(file)}`, {
    headers: etag ? { 'If-None-Match': etag } : {}
  });
  if (res.status === 304) {
    // cache hit, do nothing
    setBusy(false);
    return;
  }
  const newEtag = res.headers.get('ETag') || '';
  const data = await res.json();
  contentEl.replaceChildren(renderSafeMarkdown(data.tokens));
  // Make task list checkboxes in markdown previews non-interactive/presentational
  for (const cb of contentEl.querySelectorAll('input[type="checkbox"]')) {
    cb.setAttribute('aria-hidden', 'true');
    cb.setAttribute('tabindex', '-1');
    cb.setAttribute('disabled', '');
  }
  contentEl.dataset.etag = newEtag;
  document.title = `${file} - PM Templates Preview`;
  // move focus to content for screen readers
  contentEl.focus();
  setBusy(false);
  if (localStorage.getItem(consentKey) === 'yes') {
    const payload = { event: 'preview', path: file, ts: new Date().toISOString() };
    void fetch('/api/telemetry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  }
}

function setBusy(b) {
  const sec = document.getElementById('preview');
  sec.setAttribute('aria-busy', String(b));
}

(async function init() {
  const files = await fetchIndex();
  let filtered = files.slice();
  renderList(filtered);
  searchEl.addEventListener('input', () => {
    const q = searchEl.value.toLowerCase();
    filtered = files.filter(f => f.toLowerCase().includes(q));
    renderList(filtered);
  });
  if (filtered.length) {
    // auto-load first item as a demo
    const firstBtn = listEl.querySelector('button.file-item');
    if (firstBtn) firstBtn.click();
  }
})();
