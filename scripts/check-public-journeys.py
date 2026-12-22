#!/usr/bin/env python3
"""Check the public entry cohort outside the advisory repo-wide link checks."""
from pathlib import Path
from urllib.parse import urlsplit, unquote
from functools import lru_cache
import argparse
import json
import runpy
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
github = 'https://github.com/mirichard/pm-tools-templates/blob/main/'


@lru_cache(maxsize=256)
def anchors(local):
    doc = renderer['rendered'](local.read_text(encoding='utf-8'))
    ids = {v for node in doc.elements for v in renderer['explicit_ids'](node)}
    for node in doc.elements:
        if node.tag in renderer['HEADINGS']:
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
            local = local / 'README.md'
        if not local.is_file():
            raise ValueError(f'missing anchor document: {href}')
        ids = anchors(local)
        if unquote(parts.fragment) not in ids:
            raise ValueError(f'missing fragment: {href}')
    return local


def check(built=False):
    issues, external, destinations = [], set(), set()
    local_count = fragments = 0
    routes = [(s, ROOT / s) for s in cohort]
    dist = ROOT / 'docs/site/dist'
    if built:
        routes.append(('guides/', dist / 'guides/index.html'))
    for name, source in routes:
        content = source.read_text(encoding='utf-8')
        html = name == 'guides/'
        doc = renderer['RenderedDocument'](content) if html else renderer['rendered'](content)
        links = list(renderer['link_destinations'](doc))
        if html and len(links) < 8:
            issues.append('Built guide missing entry routes')
        if name.endswith('template-selector.md') and sum(n.tag == 'h1' for n in doc.elements) != 1:
            issues.append('Selector must have one title')
        for href in links:
            try:
                if href.startswith(github):
                    result = resolve(ROOT, ROOT / 'README.md', href[len(github):])
                elif urlsplit(href).scheme or href.startswith('//'):
                    external.add(href)
                    continue
                elif html:
                    if not href.startswith(base):
                        raise ValueError(f'wrong production base: {href}')
                    result = resolve(dist, dist / 'index.html', href[len(base):] or 'index.html')
                    if result.is_dir() and not (result / 'index.html').is_file():
                        raise ValueError(f'missing index: {href}')
                else:
                    result = resolve(ROOT, source, href)
                local_count += 1
                fragments += bool(urlsplit(href).fragment)
                destinations.add((result, urlsplit(href).fragment))
            except ValueError as err:
                issues.append(f'{name}: {err}')
    for old, replacement in json.loads((ROOT / 'tests/public-route-map.json').read_text()).items():
        try:
            resolve(ROOT, ROOT / 'README.md', replacement)
        except ValueError as err:
            issues.append(f'{old} → {err}')
    print(json.dumps(dict(documents=len(routes), local=local_count + len(issues),
                          distinct_valid=len(destinations), fragments=fragments,
                          external_unverified=sorted(external), errors=issues), indent=2))
    return int(bool(issues))


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--built', action='store_true', help='Check the production-base guide after Astro build')
    sys.exit(check(args.parse_args().built))
