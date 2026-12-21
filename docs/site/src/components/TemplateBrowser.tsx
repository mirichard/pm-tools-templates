import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { StaleSearchIndexError, createSearchClient, type SearchHit, type SearchResponse, type SnippetSegment } from '../lib/searchClient';
import { GUIDED_TEMPLATES } from '../../../../scripts/lib/site-search-core.mjs';

const guidedKey = (id: string): string | undefined => (GUIDED_TEMPLATES as Record<string, string>)[id];
const GuidedLink: React.FC<{ id: string; title: string }> = ({ id, title }) => {
  const key = guidedKey(id);
  if (!key) return null;
  return (
    <a className="btn btn-primary guided-cta" href={`/pm-tools-templates/customize/?template=${encodeURIComponent(key)}`}>
      Start guided {title.replace(/ Template$/, '')}
    </a>
  );
};

const RESULT_LIMIT = 20;
const search = createSearchClient(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/search-index`);
type SearchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | ({ status: 'ready'; query: string } & SearchResponse)
  | { status: 'error'; query: string };

type SnippetProps = {
  hit: SearchHit;
  snippetFor: SearchResponse['snippetFor'];
  // Returns true when the whole result set is already being refreshed.
  onStale: (snippetFor: SearchResponse['snippetFor']) => boolean;
  onRefresh: () => void;
};

const Snippet: React.FC<SnippetProps> = ({ hit, snippetFor, onStale, onRefresh }) => {
  const [segments, setSegments] = useState<SnippetSegment[] | 'error' | 'stale'>([]);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setSegments([]);
    snippetFor(hit, retry > 0).then(value => { if (active) setSegments(value); }, error => {
      if (!active) return;
      if (!(error instanceof StaleSearchIndexError)) setSegments('error');
      else if (!onStale(snippetFor)) setSegments('stale');
    });
    return () => { active = false; };
  }, [hit, snippetFor, retry, onStale]);
  if (segments === 'stale') return (
    <div>
      <p className="template-description">{hit.doc.description}</p>
      <span>The site was updated since these results loaded. </span>
      <button className="btn btn-secondary" aria-label={`Refresh results (${hit.doc.title} excerpt is out of date)`}
        onClick={onRefresh}>Refresh results</button>
    </div>
  );
  if (segments === 'error') return (
    <div>
      <p className="template-description">{hit.doc.description}</p>
      <span>Search excerpt unavailable. </span>
      <button className="btn btn-secondary" aria-label={`Retry excerpt for ${hit.doc.title}`}
        onClick={() => setRetry(n => n + 1)}>Retry excerpt</button>
    </div>
  );
  if (!segments.length) return <p className="template-description">{hit.doc.description}</p>;
  return (
    <p className="template-description search-snippet">
      {segments.map((segment, i) => (segment.match ? <mark key={i}>{segment.text}</mark> : <React.Fragment key={i}>{segment.text}</React.Fragment>))}
    </p>
  );
};

interface Template {
  id: string;
  title: string;
  description: string;
  path: string;
  tags: string[];
  methodology: string;
}

interface Props {
  templates: Template[];
}

const TemplateBrowser: React.FC<Props> = ({ templates }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [methodologyFilter, setMethodologyFilter] = useState('all');
  const [showFavorites, setShowFavorites] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [searchState, setSearchState] = useState<SearchState>({ status: 'idle' });
  const [retry, setRetry] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const staleRefresh = useRef<{ query: string; count: number; response?: SearchResponse['snippetFor']; scheduled: boolean }>(
    { query: '', count: 0, scheduled: false });
  const [limit, setLimit] = useState(RESULT_LIMIT);
  const focusNext = useRef<number | null>(null);
  const resultsList = useRef<HTMLOListElement>(null);
  const lastRetry = useRef(retry);
  const query = searchTerm.trim();

  const searchInput = useRef<HTMLInputElement>(null);
  const methodologySelect = useRef<HTMLSelectElement>(null);
  // Hydration keeps the server-rendered DOM, so text typed or a filter chosen before this
  // island became interactive is only in the DOM; adopt it instead of discarding it.
  useLayoutEffect(() => {
    const typed = searchInput.current?.value ?? '';
    if (typed) setSearchTerm(typed);
    const chosen = methodologySelect.current?.value;
    if (chosen && chosen !== 'all') setMethodologyFilter(chosen);
  }, []);

  useEffect(() => {
    const favs = JSON.parse(localStorage.getItem('pmtt_favs') || '[]');
    setFavorites(favs);
  }, []);

  const toggleFavorite = (id: string) => {
    const newFavorites = favorites.includes(id)
      ? favorites.filter(favId => favId !== id)
      : [...favorites, id];
    setFavorites(newFavorites);
    localStorage.setItem('pmtt_favs', JSON.stringify(newFavorites));
  };

  useEffect(() => {
    let active = true;
    const retryRequested = lastRetry.current !== retry;
    lastRetry.current = retry;
    if (!query) {
      setSearchState({ status: 'idle' });
      return;
    }
    setSearchState(state => (state.status === 'ready' ? state : { status: 'loading' }));
    search(query, retryRequested).then(
      result => { if (active) setSearchState({ status: 'ready', query, ...result }); },
      () => { if (active) setSearchState({ status: 'error', query }); }
    );
    return () => { active = false; };
  }, [query, retry, refresh]);

  // One automatic whole-result refresh per query when a deploy replaces the index
  // generation; afterwards the user refreshes explicitly. Never mix generations.
  const onStale = useCallback((snippetFor: SearchResponse['snippetFor']) => {
    const state = staleRefresh.current;
    if (state.query !== query) Object.assign(state, { query, count: 0, response: undefined, scheduled: false });
    if (state.response === snippetFor) return state.scheduled;
    state.response = snippetFor;
    state.scheduled = state.count < 1;
    if (state.scheduled) {
      state.count += 1;
      setRefresh(n => n + 1);
    }
    return state.scheduled;
  }, [query]);
  const onRefresh = useCallback(() => {
    Object.assign(staleRefresh.current, { count: 0, response: undefined, scheduled: false });
    setRetry(n => n + 1);
  }, []);

  const visibleHits = useMemo(() => {
    if (searchState.status !== 'ready') return [];
    return searchState.hits.filter(({ doc }) => {
      if (showFavorites && !(doc.kind === 'template' && favorites.includes(doc.id))) return false;
      if (methodologyFilter !== 'all' && doc.methodology !== methodologyFilter) return false;
      return true;
    });
  }, [searchState, showFavorites, favorites, methodologyFilter]);

  useEffect(() => {
    if (focusNext.current === null) return;
    resultsList.current?.children[focusNext.current]?.querySelector('a')?.focus();
    focusNext.current = null;
  }, [limit]);

  const filteredTemplates = useMemo(() => {
    return templates
      .filter(t => {
        if (showFavorites && !favorites.includes(t.id)) {
          return false;
        }
        if (methodologyFilter !== 'all' && t.methodology !== methodologyFilter) {
          return false;
        }
        if (query && !t.title.toLowerCase().includes(query.toLowerCase()) && !t.description.toLowerCase().includes(query.toLowerCase())) {
          return false;
        }
        return true;
      });
  }, [templates, query, methodologyFilter, showFavorites, favorites]);

  const methodologies = useMemo(() => {
    return ['all', ...new Set(templates.map(t => t.methodology))];
  }, [templates]);

  return (
    <div>
      {/* Header */}
      <header className="header">
        <div className="header-content">
          <div className="logo">
            <div className="logo-icon">PM</div>
            <span className="logo-text">Template Library</span>
          </div>
          <nav>
            <a href="/pm-tools-templates/favorites" className="btn btn-secondary">
              ⭐ My Favorites ({favorites.length})
            </a>
          </nav>
        </div>
      </header>

      <div className="container">
        {/* Search and Filters */}
        <div className="search-section">
          <div className="search-header">
            <h2 className="search-title">Find Your Perfect Template</h2>
            <span className="results-count" role="status" aria-live="polite" aria-atomic="true">
              {searchState.status === 'idle' && `${filteredTemplates.length} of ${templates.length} templates`}
              {searchState.status === 'loading' && 'Searching…'}
              {searchState.status === 'ready' && (
                `${visibleHits.length} ${visibleHits.length === 1 ? 'result' : 'results'} for “${searchState.query}”` +
                (visibleHits.length > RESULT_LIMIT ? ` — showing ${Math.min(limit, visibleHits.length)}` : '')
              )}
              {searchState.status === 'error' && 'Full search unavailable — showing title and description matches'}
            </span>
          </div>
          
          <div className="search-controls">
            <div className="form-group">
              <label className="form-label" htmlFor="search-input">
                🔍 Search templates and guides
              </label>
              <input
                id="search-input"
                type="search"
                className="form-input"
                placeholder="Search titles, descriptions, tags, and content..."
                maxLength={200}
                autoComplete="off"
                ref={searchInput}
                value={searchTerm}
                onChange={e => { setLimit(RESULT_LIMIT); setSearchTerm(e.target.value); }}
              />
            </div>
            
            <div className="form-group">
              <label className="form-label" htmlFor="methodology-filter">
                📋 Methodology
              </label>
              <select
                id="methodology-filter"
                className="form-select"
                ref={methodologySelect}
                value={methodologyFilter}
                onChange={e => { setLimit(RESULT_LIMIT); setMethodologyFilter(e.target.value); }}
              >
                {methodologies.map(m => (
                  <option key={m} value={m}>
                    {m === 'all' ? 'All Methodologies' : m.charAt(0).toUpperCase() + m.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            
            <div className="form-group">
              <label className="form-label">Filter</label>
              <button
                className={`btn ${showFavorites ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => { setLimit(RESULT_LIMIT); setShowFavorites(!showFavorites); }}
              >
                {showFavorites ? '⭐ Favorites Only' : '📚 Show All'}
              </button>
            </div>
          </div>
        </div>

        {searchState.status === 'error' && (
          <div className="search-error" role="alert">
            The search index could not be loaded. Showing title and description matches instead.{' '}
            <button className="btn btn-secondary" onClick={() => setRetry(n => n + 1)}>Retry full search</button>
          </div>
        )}

        {/* Results */}
        {(searchState.status === 'ready' || searchState.status === 'loading') ? (
          searchState.status === 'ready' && visibleHits.length === 0 ? (
            <div className="search-empty">
              <h3>No results for “{searchState.query}”</h3>
              <p>Every search word must appear in a template or guide. Try fewer or different words{showFavorites || methodologyFilter !== 'all' ? ', or clear the methodology and favorites filters' : ''}.</p>
            </div>
          ) : (
            <>
            <ol id="search-results" ref={resultsList} className="search-results" aria-label="Search results">
              {visibleHits.slice(0, limit).map(hit => (
                <li key={hit.doc.id} className="template-card search-result">
                  <div className="template-card-header">
                    <h3 className="template-title">
                      <a href={hit.doc.href} {...(hit.doc.kind === 'guide' ? { rel: 'noopener noreferrer' } : {})}>
                        {hit.doc.title}
                      </a>
                    </h3>
                    {hit.doc.kind === 'template' && (
                      <button
                        className="favorite-btn"
                        onClick={() => toggleFavorite(hit.doc.id)}
                        aria-pressed={favorites.includes(hit.doc.id)}
                        aria-label={`${favorites.includes(hit.doc.id) ? 'Remove' : 'Add'} ${hit.doc.title} ${favorites.includes(hit.doc.id) ? 'from' : 'to'} favorites`}
                      >
                        {favorites.includes(hit.doc.id) ? '⭐' : '☆'}
                      </button>
                    )}
                  </div>
                  {searchState.status === 'ready' && <Snippet hit={hit} snippetFor={searchState.snippetFor} onStale={onStale} onRefresh={onRefresh} />}
                  <div className="template-meta">
                    <span className="methodology-badge">{hit.doc.kind === 'template' ? '📄 Template' : '📘 Guide (GitHub source)'}</span>
                    <span className="search-path">{hit.doc.path}</span>
                  </div>
                  {hit.doc.kind === 'template' && <GuidedLink id={hit.doc.id} title={hit.doc.title} />}
                </li>
              ))}
            </ol>
            {visibleHits.length > limit && (
              <button className="btn btn-secondary" aria-controls="search-results" onClick={() => {
                focusNext.current = limit;
                setLimit(limit + RESULT_LIMIT);
              }}>Show more results</button>
            )}
            </>
          )
        ) : filteredTemplates.length === 0 ? (
          <div style={{
            textAlign: 'center',
            padding: '4rem 2rem',
            background: 'var(--bg-primary)',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--border-light)'
          }}>
            <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🔍</div>
            <h3 style={{ color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
              No templates found
            </h3>
            <p style={{ color: 'var(--text-secondary)', maxWidth: '400px', margin: '0 auto' }}>
              {showFavorites 
                ? "You haven't favorited any templates yet. Browse all templates and click the star to save your favorites."
                : "Try adjusting your search terms or methodology filter to find what you're looking for."
              }
            </p>
            {showFavorites && (
              <button 
                className="btn btn-primary" 
                onClick={() => setShowFavorites(false)}
                style={{ marginTop: '1rem' }}
              >
                Browse All Templates
              </button>
            )}
          </div>
        ) : (
          <div className="template-grid">
            {filteredTemplates.map(template => (
              <div key={template.id} className="template-card">
                <div className="template-card-header">
                  <h3 className="template-title">
                    <a href={`/pm-tools-templates/templates/${template.id}`}>
                      {template.title}
                    </a>
                  </h3>
                  <button
                    className="favorite-btn"
                    onClick={() => toggleFavorite(template.id)}
                    title={favorites.includes(template.id) ? 'Remove from favorites' : 'Add to favorites'}
                  >
                    {favorites.includes(template.id) ? '⭐' : '☆'}
                  </button>
                </div>
                
                <p className="template-description">{template.description}</p>
                
                <div className="template-meta">
                  <span className="methodology-badge">
                    📋 {template.methodology.charAt(0).toUpperCase() + template.methodology.slice(1)}
                  </span>
                </div>
                
                <GuidedLink id={template.id} title={template.title} />

                <div className="template-tags">
                  {template.tags.slice(0, 3).map(tag => (
                    <span key={tag} className="tag">{tag}</span>
                  ))}
                  {template.tags.length > 3 && (
                    <span className="tag">+{template.tags.length - 3} more</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default TemplateBrowser;
