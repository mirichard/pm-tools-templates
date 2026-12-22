import React, { useRef, useEffect } from 'react';

import { base, browseHref, useFavorites } from '../lib/browseReturn';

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

const FavoritesPage: React.FC<Props> = ({ templates }) => {
  const { favorites, error, toggleFavorite, ready } = useFavorites();
  const visible = templates.filter(t => favorites.includes(t.id));
  const returnLink = useRef<HTMLAnchorElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const next = useRef<number | null>(null);

  useEffect(() => {
    if (next.current === null) return;
    const buttons = grid.current?.querySelectorAll('button');
    (buttons?.[Math.min(next.current, buttons.length - 1)] ?? returnLink.current)?.focus();
    next.current = null;
  }, [favorites]);

  return (
    <div className="container favorites">
      <a className="btn btn-secondary" ref={returnLink} href={browseHref}>Browse Templates</a>
      <h1>Favorite Templates</h1>
      {error && <p role="alert">{error}</p>}
      {!ready && <p role="status">Loading favorites…</p>}
      {ready && !visible.length && !error && <>
        <h2>No favorites yet</h2>
        <p>Use the star button on a template to save it in this browser.</p>
      </>}
      {!!visible.length && <p>Your favorites are saved in this browser.</p>}
      <div className="template-grid" ref={grid}>
        {visible.map((template, index) => (
          <article key={template.id} className="template-card">
            <h2><a href={base + 'templates/' + encodeURIComponent(template.id) + '/'}>{template.title}</a></h2>
            <button type="button" className="btn btn-secondary"
              aria-label={`Remove ${template.title} from favorites`}
              onClick={() => { if (toggleFavorite(template.id)) next.current = index; }}>
              Remove
            </button>
            <p>{template.description}</p>
            <div className="template-meta">
              <span>{template.methodology}</span>
            </div>
            <div className="template-tags">
              {template.tags.map(tag => <span key={tag} className="tag">{tag}</span>)}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};

export default FavoritesPage;
