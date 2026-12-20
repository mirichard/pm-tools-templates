#!/usr/bin/env python3
"""Verify built catalog previews, downloads, the unified search index and the guided editor route."""
from html.parser import HTMLParser
from pathlib import Path
import json
import re


class Preview(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside = False
        self.content = ''
        self.downloads = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == 'pre' and 'aria-label' in attributes:
            self.inside = True
        if tag == 'a' and 'download' in attributes:
            self.downloads.append(attributes.get('href'))

    def handle_endtag(self, tag):
        if tag == 'pre':
            self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.content += data


def main():
    root = Path(__file__).resolve().parent.parent
    output = root / 'docs/site/dist'
    catalog = json.loads((root / 'templates/templates.json').read_text())
    for template in catalog['templates']:
        source = root / (template.get('canonical_path') or template['path'])
        identity = source.stem
        download = output / 'downloads' / f'{identity}.md'
        if download.read_bytes() != source.read_bytes():
            raise ValueError(f'{identity}: download differs from canonical bytes')
        preview = Preview()
        preview.feed((output / 'templates' / identity / 'index.html').read_text())
        if preview.content != source.read_text():
            raise ValueError(f'{identity}: preview differs from canonical content')
        if f'/pm-tools-templates/downloads/{identity}.md' not in preview.downloads:
            raise ValueError(f'{identity}: canonical download link missing')
    print(f"Verified {len(catalog['templates'])} canonical previews and downloads.")
    verify_search_index(output, catalog)
    verify_customize_route(output)


def verify_customize_route(output):
    base = '/pm-tools-templates/customize/'
    html = (output / 'customize' / 'index.html').read_text()
    icon = '/pm-tools-templates/favicon.svg'
    if '<title>Customize a template · PM Template Library</title>' not in html or f'<link rel="icon" href="{icon}"' not in html:
        raise ValueError('customize route lacks the site title or icon')
    if not (output / 'favicon.svg').is_file():
        raise ValueError(f'customize route icon missing: {icon}')
    refs = [ref for ref in re.findall(r'(?:src|href)="([^"#]+)"', html)
            if not re.match(r'(?:https?:)?//', ref) and ref != icon]
    if not refs or any(not ref.startswith(base + 'assets/') for ref in refs):
        raise ValueError(f'customize route references assets outside {base}assets/: {refs}')
    for ref in refs:
        if not (output / 'customize' / ref[len(base):]).is_file():
            raise ValueError(f'customize asset missing: {ref}')
    print(f'Verified guided editor route {base} ({len(refs)} assets).')


def verify_search_index(output, catalog):
    index = output / 'search-index'
    meta = json.loads((index / 'meta.json').read_text())
    docs = meta['docs']
    templates = [doc for doc in docs if doc['kind'] == 'template']
    if len(templates) != len(catalog['templates']):
        raise ValueError('search index does not cover every catalog template')
    for doc in templates:
        if doc['href'] != f"/pm-tools-templates/templates/{doc['id']}/":
            raise ValueError(f"{doc['id']}: non-canonical search destination")
        if not (output / 'templates' / doc['id'] / 'index.html').is_file():
            raise ValueError(f"{doc['id']}: search destination not built")
    shards = index / meta['version']
    expected = {f'p{i}.json' for i in range(meta['shardCount'])} | {f'c{i}.json' for i in range(len(docs))}
    if {path.name for path in shards.iterdir()} != expected:
        raise ValueError('search index shard set is incomplete or has unexpected files')
    print(f"Verified search index {meta['version']}: {len(docs)} documents, {meta['shardCount']} postings shards.")


if __name__ == '__main__':
    main()
