#!/usr/bin/env python3
"""Check the public entry cohort outside the advisory repo-wide link checks."""
from pathlib import Path
from urllib.parse import urlsplit, unquote, urljoin, quote
from functools import lru_cache
import argparse
import json
import runpy
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
renderer = runpy.run_path(str(ROOT / 'scripts/check-anchor-destinations.py'))
# Freeze the project management entry guides here. The complete starter and
# example collections also include any new Markdown artifacts added to them.
cohort = (
    'README.md', 'docs/getting-started/README.md', 'docs/getting-started/template-selector.md',
    'docs/getting-started/methodology-selector.md', 'docs/USE_CASE_PATHWAYS.md',
    'quick-start-kits/README.md', 'methodology-frameworks/README.md', 'role-based-toolkits/README.md',
    'docs/README.md', 'docs/index.md', 'CONTRIBUTING.md', 'examples/README.md',
    'NAVIGATION_GUIDE.md', 'REPOSITORY_STATUS.md',
    *sorted(str(f.relative_to(ROOT)) for pattern in ('examples/*/*.md', 'quick-start-kits/first-time-pm-starter/*.md')
            for f in ROOT.glob(pattern) if f.parent.name != 'backend-services'),
)
base = '/pm-tools-templates/'
site = "https://mirichard.github.io" + base
repo = "/mirichard/pm-tools-templates"


@lru_cache(maxsize=256)
def anchors(local):
    html = local.suffix == ".html"
    doc = renderer["RenderedDocument" if html else "rendered"](local.read_text(encoding="utf-8"))
    ids = {v for node in doc.elements for v in renderer['explicit_ids'](node)}
    for node in doc.elements:
        if not html and node.tag in renderer['HEADINGS']:
            ids.add(renderer['github_slug'](renderer['literal_text'](node)))
    return ids


def resolve(root, source, href):
    parts = urlsplit(href)
    raw = unquote(parts.path)
    local = (source.parent / raw if raw else source).resolve()
    if not local.is_relative_to(root) or not local.exists():
        raise ValueError(f'missing or out of bounds: {href}')
    if parts.fragment:
        if local.is_dir():
            local = local / ("index.html" if (local / "index.html").is_file() else "README.md")
        if not local.is_file():
            raise ValueError(f'missing anchor document: {href}')
        ids = anchors(local)
        if unquote(parts.fragment) not in ids:
            raise ValueError(f'missing fragment: {href}')
    return local


def entry_points():
    return sorted(set(cohort).union({
        'project-lifecycle/README.md', 'industry-specializations/README.md',
        'templates/hybrid/Hybrid/README.md', 'docs/domain-navigation-and-legacy-paths.md',
        'quick-start-kits/agile-transformation/README.md', 'quick-start-kits/remote-team-setup/README.md',
        *(f'domains/{name}/README.md' for name in
          ('delivery', 'measurement', 'planning', 'stakeholder', 'team', 'uncertainty')),
        *(str(f.relative_to(ROOT)) for pattern in ('quick-start-kits/**/*.md', 'docs/getting-started/**/*.md')
          for f in ROOT.glob(pattern)),
    }))


def destination(root, source, href, built, revision):
    """Return local destination or a recorded reason for a non-source edge."""
    dist = root / 'docs/site/dist'
    html = source.is_relative_to(dist)
    if html:
        href = urljoin(site + str(source.relative_to(dist)), href)
    parts = urlsplit(href)
    path = unquote(parts.path, errors='strict')
    fragment = '#' + parts.fragment if parts.fragment else ''
    if parts.hostname == 'mirichard.github.io':
        if not path.startswith(base):
            raise ValueError('wrong production base')
        rel = path[len(base):]
        if not built:
            if rel in ('', 'guides/', 'favorites/'):
                name = rel.rstrip('/') or 'index'
                return resolve(root, root / 'README.md', f'docs/site/src/pages/{name}.astro'), 'site source'
            return None, 'checked in production build'
        page = resolve(dist, dist / 'index.html', parts.path[len(base):] or 'index.html')
        if page.is_dir():
            page = page / 'index.html'
        if not page.is_file():
            raise ValueError('missing production index')
        if page == dist / 'customize/index.html' and fragment == '#main':
            # The editor renders its focusable main landmark in React. Verify
            # its source and emitted entry point here, then exercise keyboard
            # activation on the actual build in guided-journey.spec.ts.
            app = root / 'demos/288-template-customization/src/ui/App.tsx'
            if not re.search(r'<main\b[^>]*\bid="main"', app.read_text()):
                raise ValueError('missing editor main landmark')
            editor = renderer['RenderedDocument'](page.read_text())
            for script in editor.elements:
                src = dict(script.attrs).get('src', '')
                if script.tag == 'script' and src.startswith(base + 'customize/assets/'):
                    bundle = resolve(dist, dist / 'index.html', src[len(base):])
                    if re.search(r'id:[`"\']main[`"\']', bundle.read_text()):
                        return page, 'editor client landmark'
            raise ValueError('missing built editor landmark')
        return resolve(dist, page, fragment), 'site'
    if parts.hostname in ('github.com', 'raw.githubusercontent.com') and (
            path == repo or path.startswith(repo + '/')):
        rest = path[len(repo):].strip('/')
        if not rest:
            return root / 'README.md', 'source'
        kind, _, tail = rest.partition('/')
        if parts.hostname == 'raw.githubusercontent.com':
            tail = rest
        elif kind not in ('tree', 'blob', 'raw'):
            return None, 'GitHub service: ' + kind
        ref, _, name = tail.removeprefix('refs/heads/').partition('/')
        if ref not in ('main', 'HEAD', revision):
            if (re.fullmatch(r'[0-9a-f]{40}', ref) or ref in ('v2025.3.0-rc1', 'v2.2.0')
                    or tail == 'preserve/ai-insights-1320/ai-insights'):
                return None, 'historical revision: ' + ref
            raise ValueError('unrecognized repository revision')
        # A decoded GitHub path is already relative to the repository.
        result = resolve(root, root / 'README.md', quote(name or 'README.md') + fragment)
    elif parts.scheme or parts.netloc:
        return None, 'external'
    else:
        result = resolve(root, source, href)
    if result == root / 'templates/index.html':
        raise ValueError('legacy source is not the interactive browser')
    if result.is_dir():
        for name in ('README.md', 'index.md', 'index.html'):
            if (result / name).is_file():
                return result / name, 'source'
        return result, 'directory listing'
    return result, 'source'


def graph(root, seeds, built=False, revision=None):
    anchors.cache_clear()
    dist = root / 'docs/site/dist'
    queue = [root / s for s in seeds]
    originals = {}
    if built:
        catalog = json.loads((root / 'templates/templates.json').read_text())
        for entry in catalog['templates']:
            path = entry.get('canonical_path') or entry['path']
            originals[entry['id'] + '.md'] = resolve(root, root / 'README.md', path)
        queue.extend(dist / page for page in ('index.html', 'guides/index.html', 'favorites/index.html'))
        queue.extend(sorted(dist.glob('templates/*/index.html')))
    seen, rows, issues = set(), [], []
    for source in queue:
        if source in seen:
            continue
        seen.add(source)
        name = str(source.relative_to(root))
        if not source.is_file():
            issues.append(f'{name}: missing entry point')
            continue
        html = source.suffix == '.html'
        content = source.read_text(encoding='utf-8')
        if content.lstrip().startswith('# Placeholder directory'):
            issues.append(f'{name}: placeholder instead of usable guidance')
        doc = renderer['RenderedDocument' if html else 'rendered'](content)
        if name.endswith('template-selector.md') and sum(n.tag == 'h1' for n in doc.elements) != 1:
            issues.append('Selector must have one title')
        count = 0
        for node in doc.elements:
            attr = {'a': 'href', 'img': 'src', 'area': 'href', 'source': 'src', 'video': 'src'}.get(node.tag)
            href = (dict(node.attrs).get(attr) or '').strip()
            if not href or renderer['hidden'](node):
                continue
            count += 1
            row = dict(source=name, occurrence=count, purpose=renderer['heading_text'](node), href=href)
            rows.append(row)
            try:
                target, kind = destination(root, source, href, built, revision)
                row['kind'] = kind
                if target:
                    row['target'] = str(target.relative_to(root))
                    # Downloaded Markdown is a byte copy, not an HTML page.
                    # Follow its links at the canonical repository location.
                    if target.is_relative_to(dist / 'downloads'):
                        row['kind'] = 'download'
                        original = originals.get(target.name)
                        if not original or target.read_bytes() != original.read_bytes():
                            raise ValueError('download does not match canonical bytes')
                        target = original
                    if target.suffix.lower() in ('.md', '.html') and target.is_file():
                        queue.append(target)
            except ValueError as err:
                row['error'] = str(err)
                issues.append(f'{name} [{count}] {href}: {err}')
        if source == dist / 'guides/index.html' and count < 8:
            issues.append('Built guide missing entry routes')
    if built:
        linked = {Path(row['target']).name for row in rows if row.get('kind') == 'download'}
        for missing in sorted(originals.keys() - linked):
            issues.append(f'Missing original download link: {missing}')
    return sorted(str(p.relative_to(root)) for p in seen), rows, issues


def source_pages():
    return graph(ROOT, entry_points())[0]


def check(built=False, manifest=None, revision=None):
    pages, rows, issues = graph(ROOT, entry_points(), built, revision)
    for old, replacement in json.loads((ROOT / 'tests/public-route-map.json').read_text()).items():
        try:
            resolve(ROOT, ROOT / 'README.md', replacement)
        except ValueError as err:
            issues.append(f'{old} → {err}')
    if manifest:
        manifest.write_text(json.dumps(dict(documents=pages, routes=rows, errors=issues),
                                       ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(dict(documents=len(pages), occurrences=len(rows),
                          local=sum('target' in r for r in rows),
                          distinct_valid=len({(r['target'], urlsplit(r['href']).fragment)
                                              for r in rows if 'target' in r}),
                          fragments=sum('#' in r['href'] for r in rows),
                          errors=issues), indent=2))
    return int(bool(issues))


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--built', action='store_true', help='Include production-base routes after Astro build')
    args.add_argument('--manifest', type=Path, help='Write every occurrence and exclusion to JSON')
    args.add_argument('--revision', help='Also check GitHub URLs pinned to this build revision')
    sys.exit(check(**vars(args.parse_args())))
