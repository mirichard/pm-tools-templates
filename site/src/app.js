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

// Rebuild only supported Markdown elements, never insert arbitrary parsed HTML.
// The parsed document is inert; no original element or attribute enters the live DOM.
const markdownTags = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'code', 'dd', 'del',
  'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'input', 'kbd', 'li', 'mark',
  'ol', 'p', 'pre', 's', 'samp', 'small', 'span', 'strong', 'sub', 'summary',
  'sup', 'table', 'tbody', 'td', 'th', 'thead', 'tfoot', 'tr', 'ul'
]);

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

function renderSafeMarkdown(html) {
  const parsed = new DOMParser().parseFromString(String(html ?? ''), 'text/html');
  const fragment = document.createDocumentFragment();

  function copy(node, parent, depth = 0) {
    if (depth > 128) return;
    if (node.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(node.textContent));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE ||
        node.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
        !markdownTags.has(node.localName)) return;

    const tag = node.localName;
    if (tag === 'input' && node.getAttribute('type')?.toLowerCase() !== 'checkbox') return;
    const element = document.createElement(tag);
    for (const attr of ['title', 'class']) {
      if (node.hasAttribute(attr)) element.setAttribute(attr, node.getAttribute(attr));
    }
    const anchorId = node.getAttribute('id');
    if (anchorId && /^[A-Za-z0-9_.:-]+$/.test(anchorId)) element.id = anchorId;
    if (tag === 'a') {
      const href = safeMarkdownUrl(node.getAttribute('href'));
      if (href) element.setAttribute('href', href);
    }
    if (tag === 'img') {
      const src = safeMarkdownUrl(node.getAttribute('src'), true);
      if (src) element.setAttribute('src', src);
      element.alt = node.getAttribute('alt') ?? '';
      element.referrerPolicy = 'no-referrer';
    }
    if (tag === 'input') {
      element.type = 'checkbox';
      element.checked = node.hasAttribute('checked');
      element.disabled = true;
      element.setAttribute('aria-hidden', 'true');
      element.tabIndex = -1;
    }
    if (tag === 'details' && node.hasAttribute('open')) element.open = true;
    if (tag === 'ol' && /^-?\d+$/.test(node.getAttribute('start') ?? '')) {
      element.setAttribute('start', node.getAttribute('start'));
    }
    if (tag === 'td' || tag === 'th') {
      for (const attr of ['colspan', 'rowspan']) {
        const value = node.getAttribute(attr);
        if (value && /^\d{1,3}$/.test(value)) element.setAttribute(attr, value);
      }
      const align = node.getAttribute('align');
      if (['left', 'center', 'right'].includes(align)) element.setAttribute('align', align);
    }
    for (const child of node.childNodes) copy(child, element, depth + 1);
    parent.appendChild(element);
  }

  for (const child of parsed.body.childNodes) copy(child, fragment);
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
  contentEl.replaceChildren(renderSafeMarkdown(data.html));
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
