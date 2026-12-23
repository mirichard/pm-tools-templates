import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { StaleSearchIndexError, createSearchClient, type SearchHit, type SearchResponse, type SnippetSegment } from '../lib/searchClient';
import { useFavorites, useBrowseReturn } from '../lib/browseReturn';
import { GUIDED_TEMPLATES } from '../../../../scripts/lib/site-search-core.mjs';

const guidedKey = (id: string): string | undefined => (GUIDED_TEMPLATES as Record<string, string>)[id];
const GuidedLink: React.FC<{ id: string; title: string }> = ({ id, title }) => {
  const key = guidedKey(id);
  if (!key) return null;
  return (
    <div>
    <p>For a first discussion, start a short editable draft. For delegated spending and governance boards, open the comprehensive template above. Sponsor approval is separate.</p>
    <a className="btn btn-primary guided-cta" href={`/pm-tools-templates/customize/?template=${encodeURIComponent(key)}`}>
      Start guided {title.replace(/ Template$/, '')}
    </a></div>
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
  const [segments, setSegments] = useState<SnippetSegment[] | 'error' | 'stale' | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setSegments(null);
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
  if (!segments?.length) return <p data-snippet-pending={segments === null ? "true" : undefined} className="template-description">{hit.doc.description}</p>;
  return (
    <>
      {hit.doc.kind === 'template' && <p className="template-description">{hit.doc.description}</p>}
      <p className="template-description search-snippet">
        {segments.map((segment, i) => (segment.match ? <mark key={i}>{segment.text}</mark> : <React.Fragment key={i}>{segment.text}</React.Fragment>))}
      </p>
    </>
  );
};

interface Template {
  id: string;
  title: string;
  description: string;
  path: string;
  tags: string[];
  methodology: string;
  domain: string;
  task: string;
  complexity: string;
}

interface Props {
  templates: Template[];
}

const TemplateBrowser: React.FC<Props> = ({ templates }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [methodologyFilter, setMethodologyFilter] = useState('all');
  const [showFavorites, setShowFavorites] = useState(false);
  const { favorites, toggleFavorite, ready, error: favoriteError } = useFavorites();
  const [domain, setDomain] = useState('all');
  const [task, setTask] = useState('all');
  const [complexity, setComplexity] = useState('all');
  const [includeUniversal, setIncludeUniversal] = useState(false);
  const byId = useMemo(() => new Map(templates.map(t => [t.id, t])), [templates]);
  const [searchState, setSearchState] = useState<SearchState>({ status: 'idle' });
  const [retry, setRetry] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const staleRefresh = useRef<{ query: string; count: number; response?: SearchResponse['snippetFor']; scheduled: boolean }>(
    { query: '', count: 0, scheduled: false });
  const [limit, setLimit] = useState(RESULT_LIMIT);
  const focusNext = useRef<number | null>(null);
  const resultsList = useRef<HTMLOListElement>(null);
  const templateGrid = useRef<HTMLDivElement>(null);
  const favoritesFilter = useRef<HTMLButtonElement>(null);
  const removedCard = useRef<number | null>(null);

  function toggleCardFavorite(id: string, index: number) {
    if (toggleFavorite(id) && showFavorites && favorites.includes(id)) removedCard.current = index;
  }

  useLayoutEffect(() => {
    const index = removedCard.current;
    if (index === null) return;
    removedCard.current = null;
    const list = resultsList.current ?? templateGrid.current;
    const buttons = list?.querySelectorAll<HTMLButtonElement>('button.favorite-btn');
    const next = buttons?.[Math.min(index, buttons.length - 1)];
    (next ?? favoritesFilter.current)?.focus();
  }, [favorites]);
  const lastRetry = useRef(retry);
  const query = searchTerm.trim();

  const searchInput = useRef<HTMLInputElement>(null);
  const methodologySelect = useRef<HTMLSelectElement>(null);
  const facetControls = useRef<HTMLDivElement>(null);
  const universalInput = useRef<HTMLInputElement>(null);
  // Hydration keeps the server-rendered DOM, so text typed or a filter chosen before this
  // island became interactive is only in the DOM; adopt it instead of discarding it.
  useLayoutEffect(() => {
    const typed = searchInput.current?.value ?? '';
    if (typed) setSearchTerm(typed);
    const chosen = methodologySelect.current?.value;
    if (chosen && chosen !== 'all') setMethodologyFilter(chosen);
    for (const [key, set] of [['domain', setDomain], ['task', setTask], ['complexity', setComplexity]] as const) {
      const selected = facetControls.current?.querySelector<HTMLSelectElement>('#' + key + '-filter')?.value;
      if (selected && selected !== 'all') set(selected);
    }
    if (universalInput.current?.checked) setIncludeUniversal(true);
  }, []);

  useBrowseReturn(
    { searchTerm, methodologyFilter, showFavorites, limit, domain, task, complexity, includeUniversal },
    saved => {
      setSearchTerm(saved.searchTerm);
      setMethodologyFilter(saved.methodologyFilter);
      setShowFavorites(saved.showFavorites);
      setLimit(saved.limit);
      setDomain(saved.domain);
      setTask(saved.task);
      setComplexity(saved.complexity);
      setIncludeUniversal(saved.includeUniversal);
    },
    !query || ((searchState.status === 'ready' || searchState.status === 'error') && searchState.query === query)
  );

  const restrictions = [
    ['Methodology', methodologyFilter], ['Domain', domain], ['Task', task], ['Complexity', complexity]
  ].filter(([, value]) => value !== 'all').map(([label, value]) => label + ' (' + value + ')');
  if (showFavorites) restrictions.push('Favorites');
  if (includeUniversal) restrictions.push('Include Universal');
  const reporting = domain === 'Measurement' && task === 'Report';
  const charterGoal = /charter|kick.?off|start (a |my )?project|first discussion|bounded (predictive )?project|delegated spending|governance board/i;
  const drafts = [
    [charterGoal, 'project-charter', 'Project charter for a first discussion'],
    [/stakeholder|who (to|should)/i, 'stakeholder-register', 'Stakeholder register'],
    [/risk|what (could|might) go wrong/i, 'risk-register', 'Risk register'],
    [/weekly|status|progress update/i, 'status-report', 'Weekly status report']
  ] as const;
  const suggestions = drafts.filter(([pattern]) => pattern.test(query));
  const showAlternatives = restrictions.length > 0 || suggestions.length > 0 || /sprint/i.test(query);
  function reset(keepQuery = false) {
    if (!keepQuery) setSearchTerm('');
    setMethodologyFilter('all');
    setDomain('all');
    setTask('all');
    setComplexity('all');
    setIncludeUniversal(false);
    setShowFavorites(false);
    setLimit(RESULT_LIMIT);
    searchInput.current?.focus();
  }

  const matches = useCallback((method: string, card?: Template) =>
    (methodologyFilter === 'all' || method === methodologyFilter || (includeUniversal && method === 'universal')) &&
    (domain === 'all' || card?.domain === domain) &&
    (task === 'all' || card?.task === task) &&
    (complexity === 'all' || card?.complexity === complexity) &&
    (!showFavorites || (!!card && favorites.includes(card.id))),
    [methodologyFilter, includeUniversal, domain, task, complexity, showFavorites, favorites]);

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
    return searchState.hits.filter(({ doc }) => matches(doc.methodology, byId.get(doc.id)));
  }, [searchState, matches, byId]);

  useEffect(() => {
    if (focusNext.current === null) return;
    // Leave room for the first page’s pending excerpts to reflow above the focused result.
    const firstNewLink = resultsList.current?.children[focusNext.current]?.querySelector('a');
    firstNewLink?.focus({ preventScroll: true });
    firstNewLink?.scrollIntoView({ block: 'center' });
    focusNext.current = null;
  }, [limit]);

  const filteredTemplates = useMemo(() => {
    return templates
      .filter(t => {
        if (!matches(t.methodology, t)) return false;
        if (query && !t.title.toLowerCase().includes(query.toLowerCase()) && !t.description.toLowerCase().includes(query.toLowerCase())) {
          return false;
        }
        return true;
      });
  }, [templates, query, matches]);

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
          {!ready && <p aria-live="polite">Loading favorites and filter actions…</p>}
          <div className="search-header">
            <h1 className="search-title">Find a template</h1>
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
          
          {favoriteError && <p role="alert">{favoriteError}</p>}
          <p>
            <a href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/guides/`}>Choose a template</a>.
            {' '}New to project management? <a href="https://github.com/mirichard/pm-tools-templates/tree/main/quick-start-kits/first-time-pm-starter">Open the beginner kit</a>.
            {' '}Search also includes guides and simple drafts. Domain, task and complexity narrow results to catalog templates. Starter applies only to catalog records. Simple drafts are guides.
          </p>
          <div className="search-controls" ref={facetControls}>
            {([
              ['Domain', 'domain', domain, setDomain],
              ['Task', 'task', task, setTask],
              ['Complexity', 'complexity', complexity, setComplexity]
            ] as const).map(([label, field, value, set]) => (
              <div className="form-group" key={field}>
                <label className="form-label" htmlFor={field + '-filter'}>{label}</label>
                <select className="form-select" id={field + '-filter'} value={value}
                  onChange={event => { set(event.target.value); setLimit(RESULT_LIMIT); }}>
                  <option value="all">All</option>
                  {[...new Set(templates.map(t => t[field]))].sort().map(option =>
                    <option key={option} value={option}>
                      {option === 'starter' ? 'Starter (beginner)' : option.charAt(0).toUpperCase() + option.slice(1)}
                    </option>)}
                </select>
              </div>
            ))}
          </div>
          <div className="search-controls">
            <label>
              <input type="checkbox" ref={universalInput} checked={includeUniversal}
                onChange={event => { setIncludeUniversal(event.target.checked); setLimit(RESULT_LIMIT); }} />
              {' '}Include Universal with Agile, Hybrid or Traditional
            </label>
            <button type="button" className="btn btn-secondary" disabled={!ready} onClick={() => reset()}>Clear search and filters</button>
          </div>
          {showAlternatives && <aside aria-label="Search alternatives" id="resource-alternatives">
            {restrictions.length > 0 && <p><button type="button" className="btn btn-secondary" disabled={!ready}
              onClick={() => reset(true)}>Search all resources</button> Keeps your search and clears {restrictions.join(', ')}.</p>}
            {suggestions.length > 0 && <>
              <h2>Beginner drafts (unfiltered)</h2>
              <ul>{suggestions.map(([, file, label]) => <li key={file}>
                <a href={'https://github.com/mirichard/pm-tools-templates/blob/main/quick-start-kits/first-time-pm-starter/' + file + '-simple.md'}>{label} (Markdown on GitHub)</a>
              </li>)}</ul>
            </>}
            {(reporting || /sprint/i.test(query) || charterGoal.test(query)) && <>
              <h2>Related resources (unfiltered)</h2>
              <ul>
                {reporting && <>
                  <li><a href="/pm-tools-templates/templates/status-report-template/">Weekly status report</a></li>
                  <li><a href="/pm-tools-templates/templates/project-dashboard-template/">Project dashboard</a></li>
                </>}
                {/sprint/i.test(query) && <li><a href="/pm-tools-templates/templates/sprint_planning_template/">Plan a Sprint with the full planning template</a></li>}
                {charterGoal.test(query) && <>
                  <li><a href="/pm-tools-templates/templates/traditional-project-charter-template/">Lean charter for a bounded predictive project</a></li>
                  <li><a href="/pm-tools-templates/templates/project_charter_template/">Comprehensive charter for delegated spending and governance boards</a></li>
                </>}
              </ul>
            </>}
          </aside>}
          <div className="search-controls">
            <div className="form-group">
              <label className="form-label" htmlFor="search-input">
                🔍 Search templates and guides
              </label>
              <input
                id="search-input"
                aria-describedby={showAlternatives ? 'resource-alternatives' : undefined}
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
              <span className="form-label">Favorites</span>
              <button
                disabled={!ready}
                ref={favoritesFilter}
                aria-pressed={showFavorites}
                className={`btn ${showFavorites ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => { setLimit(RESULT_LIMIT); setShowFavorites(!showFavorites); }}
              >
                {showFavorites ? 'Show all templates' : 'Show All Favorites'}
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
              <h2>No results for “{searchState.query}”</h2>
              <p>Every search word must appear in a template or guide. Try fewer words or clear your filters.</p>
            </div>
          ) : (
            <>
            <ol id="search-results" ref={resultsList} className="search-results" aria-label="Search results">
              {visibleHits.slice(0, limit).map((hit, index) => (
                <li key={hit.doc.id} className="template-card search-result">
                  <div className="template-card-header">
                    <h2 className="template-title">
                      <a href={hit.doc.href} {...(hit.doc.kind === 'guide' ? { rel: 'noopener noreferrer' } : {})}>
                        {hit.doc.title}
                      </a>
                    </h2>
                    {hit.doc.kind === 'template' && (
                      <button
                        className="favorite-btn" disabled={!ready}
                        onClick={() => toggleCardFavorite(hit.doc.id, index)}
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
            <h2 style={{ color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
              No templates found
            </h2>
            <p style={{ color: 'var(--text-secondary)', maxWidth: '400px', margin: '0 auto' }}>
              {showFavorites 
                ? "No favorites match. Clear the filters or use a star to save a template."
                : "Try adjusting your search terms or methodology filter to find what you're looking for."
              }
            </p>
            {showFavorites && (
              <button 
                className="btn btn-primary" 
                disabled={!ready} onClick={() => reset()}
                style={{ marginTop: '1rem' }}
              >
                Browse All Templates
              </button>
            )}
          </div>
        ) : (
          <div ref={templateGrid} className="template-grid">
            {filteredTemplates.map((template, index) => (
              <div key={template.id} className="template-card" data-id={template.id} data-path={template.path}>
                <div className="template-card-header">
                  <h2 className="template-title">
                    <a href={`/pm-tools-templates/templates/${template.id}`}>
                      {template.title}
                    </a>
                  </h2>
                  <button
                    className="favorite-btn" disabled={!ready}
                    onClick={() => toggleCardFavorite(template.id, index)}
                    aria-pressed={favorites.includes(template.id)}
                    aria-label={`${favorites.includes(template.id) ? 'Remove' : 'Add'} ${template.title} ${favorites.includes(template.id) ? 'from' : 'to'} favorites`}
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
                
                <p>{template.domain} · {template.task} · {template.complexity}</p>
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
