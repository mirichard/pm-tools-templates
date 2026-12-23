import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export const base = '/pm-tools-templates/';
export const browseHref = base + '?return=results';
const key = 'pmtt_favs';

export function useFavorites() {
  const [ready, setReady] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    function read() {
      try {
        const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
        if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) throw Error();
        setFavorites([...new Set<string>(ids)]);
        setError('');
      } catch {
        setError('Favorites could not be read. Check browser storage and reload.');
      }
    }
    read();
    setReady(true);
    window.addEventListener('pageshow', read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener('pageshow', read);
      window.removeEventListener('storage', read);
    };
  }, []);
  function toggleFavorite(id: string) {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
      if (!Array.isArray(ids) || !ids.every(value => typeof value === 'string')) throw Error();
      const next = ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
      localStorage.setItem(key, JSON.stringify(next));
      setFavorites(next);
      setError('');
      return true;
    } catch {
      setError('Favorites could not be saved. Check browser storage and try again.');
      return false;
    }
  }
  return { favorites, toggleFavorite, error, ready };
}

type Fields = Record<string, string | number | boolean>;
type Snapshot<T> = { fields: T; href: string; occurrence?: number; y: number };
const sessionKey = 'pmtt_return_v1';

// History owns the snapshot for Back/Forward. A per-tab copy also survives a
// chain of related previews. Never navigate to a saved URL or use it as HTML.
export function useBrowseReturn<T extends Fields>(fields: T, restore: (value: T) => void, ready: boolean) {
  const pending = useRef<Snapshot<T> | null>(null);
  const current = useRef(fields);
  current.current = fields;
  useLayoutEffect(() => {
    try {
      const saved = history.state?.pmtt ?? (new URLSearchParams(location.search).get('return') === 'results'
        ? JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null') : null);
      if (saved && typeof saved.href === 'string' && Number.isFinite(saved.y) &&
        Object.keys(fields).every(k => typeof saved.fields?.[k] === typeof fields[k]) &&
        Number.isSafeInteger(saved.fields.limit) && saved.fields.limit > 0) {
        pending.current = saved;
        restore(saved.fields);
      }
    } catch { /* Storage can be unavailable in private browsing. */ }
    function save(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest('a');
      if (!link || !((link.origin === location.origin && link.pathname.startsWith(base)) ||
        (link.origin === 'https://github.com' && link.pathname.startsWith('/mirichard/pm-tools-templates/')))) return;
      const occurrence = Array.from(document.links).filter(a => a.href === link.href).indexOf(link);
      const snapshot = { fields: current.current, href: link.href, occurrence, y: window.scrollY };
      try {
        history.replaceState({ ...history.state, pmtt: snapshot }, '');
        sessionStorage.setItem(sessionKey, JSON.stringify(snapshot));
      } catch { /* The unfiltered browse route remains available. */ }
    }
    document.addEventListener('click', save, true);
    return () => document.removeEventListener('click', save, true);
  }, []);

  useEffect(() => {
    const saved = pending.current;
    if (!ready || !saved || !Object.keys(fields).every(k => fields[k] === saved.fields[k])) return;
    // Excerpts replace short placeholders. Wait for their final layout before
    // restoring the saved pixel position, unless the visitor acts first.
    let frame = 0;
    const results = document.getElementById('search-results');
    const observer = new MutationObserver(() => {
      if (!results?.querySelector('[data-snippet-pending]')) schedule();
    });
    // Keep navigation usable if a request hangs. Recheck after late excerpts.
    const deadline = window.setTimeout(() => apply(false), 3000);
    const events = ['keydown', 'pointerdown', 'wheel', 'touchstart'];
    const cancel = () => { pending.current = null; dispose(); };
    function dispose() {
      observer.disconnect();
      window.clearTimeout(deadline);
      cancelAnimationFrame(frame);
      events.forEach(type => window.removeEventListener(type, cancel, true));
    }
    function schedule() {
      observer.disconnect();
      window.clearTimeout(deadline);
      frame = requestAnimationFrame(() => apply(true));
    }
    const apply = (final: boolean) => {
      const link = Array.from(document.links).filter(a => a.href === saved.href)[saved.occurrence ?? 0];
      const target = link ?? document.getElementById('search-input');
      target?.focus({ preventScroll: true });
      window.scrollTo(0, saved.y);
      const bounds = target?.getBoundingClientRect();
      if (bounds && (bounds.top < 0 || bounds.bottom > innerHeight)) target?.scrollIntoView({ block: 'center' });
      if (final) { pending.current = null; dispose(); }
    };
    events.forEach(type => window.addEventListener(type, cancel, { capture: true, passive: true }));
    if (results?.querySelector('[data-snippet-pending]')) {
      observer.observe(results, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-snippet-pending'] });
    } else schedule();
    return dispose;
  }, [fields, ready]);
}
