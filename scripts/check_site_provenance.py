"""Check the generated Pages artifact against the checkout, independent of build overrides."""
from html import unescape
from pathlib import Path
import json
import os
import re
import subprocess

REPO = 'https://github.com/mirichard/pm-tools-templates'


def check_footer(html, release, sha):
    _, found, footer = html.rpartition('<footer ')
    if not found or '</footer>' not in footer:
        raise ValueError('Missing release footer')
    footer = unescape(footer.partition('</footer>')[0])
    tag = release['current']['tag']
    expected = [
        f'href="{REPO}/tree/{sha}">Site build {sha[:12]}</a>',
        f'href="{REPO}/releases/tag/{tag}">{tag}</a>',
        f"for {release['acceptedScope']}.",
        f'href="{REPO}/issues/{release["securityIssue"]}"',
        f'href="{REPO}/issues/{release["securityIssue"]}">Security remediation record</a>',
    ]
    if not all(footer.count(item) == 1 for item in expected) or footer.count('/releases/tag/') != 1:
        raise ValueError('Stale or conflicting site build, supported release, scope or security link')


def check(output, release, sha, event_sha):
    if not re.fullmatch('[a-f0-9]{40}', sha) or (event_sha is not None and sha != event_sha):
        raise ValueError('Checkout differs from CI event')
    search = json.loads((output / 'search-index/meta.json').read_text(encoding='utf-8'))
    if search['revision'] != sha or any(
        d['kind'] == 'guide' and not d['href'].startswith(f'{REPO}/blob/{sha}/')
        for d in search['docs']
    ):
        raise ValueError('Search source differs from checkout')
    pages = ['index.html', 'favorites/index.html', 'guides/index.html']
    for doc in search['docs']:
        if doc['kind'] == 'template':
            if not re.fullmatch('[A-Za-z0-9_-]+', doc['id']):
                raise ValueError('Invalid template identity')
            pages.append(f"templates/{doc['id']}/index.html")
    for page in pages:
        try:
            check_footer((output / page).read_text(encoding='utf-8'), release, sha)
        except ValueError as error:
            raise ValueError(f'{page}: {error}') from error
    return len(pages)


if __name__ == '__main__':
    from release_management import approved_manifest
    root = Path(__file__).resolve().parents[1]
    head = subprocess.check_output(['git', 'rev-parse', '--verify', 'HEAD'], cwd=root, text=True).strip()
    total = check(root / 'docs/site/dist', approved_manifest(root), head, os.environ.get('GITHUB_SHA'))
    print(f'Verified {total} Pages footers and search source at {head}')
