#!/usr/bin/env python3
"""Validate release identity and reconcile GitHub metadata without moving tags."""

import argparse
from http.client import HTTPSConnection, HTTPException
import json
import os
from pathlib import Path
import re
import ssl

DRAFT_MARKER = '<!-- repository-release-draft -->'


def version(value):
    if not isinstance(value, str) or not re.fullmatch(r'(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)', value):
        raise ValueError(f'Expected stable MAJOR.MINOR.PATCH version: {value!r}')
    return tuple(map(int, value.split('.')))


def validate(root):
    config = json.loads((root / 'release.json').read_text())
    current = config['current']
    if version(config['nextVersion']) <= version(current['version']):
        raise ValueError('nextVersion must be greater than current.version')
    if not re.fullmatch(r'[0-9a-f]{40}', current['commit']):
        raise ValueError('current.commit must be a full commit SHA')
    if current['tag'] not in ('vNext', f"v{current['version']}"):
        raise ValueError('Current release must use its numeric tag or the historical vNext alias')
    if not current['title'].strip():
        raise ValueError('Current release title is required')
    package = json.loads((root / 'package.json').read_text())
    lock = json.loads((root / 'package-lock.json').read_text())
    if any(v != current['version'] for v in (package['version'], lock['version'], lock['packages']['']['version'])):
        raise ValueError('Root package and lockfile versions must match current.version')
    return config


class GitHub:
    """Repository-scoped REST transport; no subprocess, redirects, or arbitrary hosts."""

    # One GitHub page may include 100 complete release descriptions.
    MAX_RESPONSE_BYTES = 32 * 1024 * 1024

    def __init__(self, repository):
        if not re.fullmatch(r'[A-Za-z0-9-]+/[A-Za-z0-9_.-]+', repository) or repository.split('/')[1] in ('.', '..'):
            raise ValueError('GITHUB_REPOSITORY must be owner/repository')
        self.prefix = f'/repos/{repository}'

    def __call__(self, method, path, payload=None):
        read_path = re.fullmatch(r'(?:tags|releases)(?:\?per_page=100&page=[1-9][0-9]*)?|releases/[1-9][0-9]*', path)
        create_path = path in ('releases/generate-notes', 'git/refs', 'releases')
        patch_path = re.fullmatch(r'releases/[1-9][0-9]*', path)
        if not ((method == 'GET' and read_path and payload is None)
                or (method == 'POST' and create_path and isinstance(payload, dict))
                or (method == 'PATCH' and patch_path and isinstance(payload, dict))):
            raise ValueError('Unsupported release API operation')
        token = os.environ.get('GH_TOKEN') or os.environ.get('GITHUB_TOKEN')
        if not token or not re.fullmatch(r'[!-~]+', token):
            raise ValueError('Set GH_TOKEN or GITHUB_TOKEN for remote release management')

        # Direct TLS to the fixed public API host; no redirect following or
        # external process that could resolve an unintended gh executable.
        headers = {'Accept': 'application/vnd.github+json',
                   'Authorization': f'Bearer {token}',
                   'User-Agent': 'pm-tools-release-management',
                   'X-GitHub-Api-Version': '2022-11-28'}
        body = None
        if payload is not None:
            headers['Content-Type'] = 'application/json'
            body = json.dumps(payload).encode('utf-8')
        connection = HTTPSConnection('api.github.com', timeout=30, context=ssl.create_default_context())
        try:
            connection.request(method, f'{self.prefix}/{path}', body=body, headers=headers)
            response = connection.getresponse()
            if not 200 <= response.status < 300:
                # Never print server-supplied response text or authentication data.
                raise ValueError(f'GitHub {method} {path} failed: HTTP {response.status}')
            data = response.read(self.MAX_RESPONSE_BYTES + 1)
            if len(data) > self.MAX_RESPONSE_BYTES:
                raise ValueError('GitHub release API response exceeds the size limit')
            try:
                return json.loads(data) if data else None
            except (ValueError, UnicodeError):
                raise ValueError('GitHub release API returned invalid JSON') from None
        except (OSError, HTTPException) as error:
            raise ValueError(f'GitHub {method} {path} failed: {type(error).__name__}') from None
        finally:
            connection.close()


def pages(api, endpoint):
    result = []
    page = 1
    while True:
        batch = api('GET', f'{endpoint}?per_page=100&page={page}')
        result.extend(batch)
        if len(batch) < 100:
            return result
        page += 1


def reconcile(config, api, apply=False):
    """Preflight every identity before adding an alias or updating release metadata."""
    current = config['current']
    numeric_tag = f"v{current['version']}"
    next_tag = f"v{config['nextVersion']}"
    tags = {item['name']: item['commit']['sha'] for item in pages(api, 'tags')}
    releases = pages(api, 'releases')
    if tags.get(current['tag']) != current['commit']:
        raise ValueError('Published release tag does not identify the accepted commit')
    if numeric_tag in tags and tags[numeric_tag] != current['commit']:
        raise ValueError('Numeric tag already identifies a different commit; refusing to move it')
    if next_tag in tags:
        raise ValueError('nextVersion is already reserved by an existing tag')
    published = [r for r in releases if r['tag_name'] == current['tag'] and not r['draft']]
    if len(published) != 1 or published[0]['prerelease']:
        raise ValueError('Expected one published stable current release')
    if any(r['tag_name'] == numeric_tag and r['id'] != published[0]['id'] for r in releases):
        raise ValueError('Numeric version already has a separate release entry')
    if any(r['tag_name'] == next_tag and not r['draft'] for r in releases):
        raise ValueError('nextVersion is already published')
    drafts = [r for r in releases if r['draft'] and (r['tag_name'] in
              (next_tag, config.get('legacyDraftTag')) or DRAFT_MARKER in (r.get('body') or ''))]
    if len(drafts) > 1:
        raise ValueError('Multiple repository drafts require manual reconciliation')

    release = published[0]
    name = f"{numeric_tag} — {current['title']}"
    body = release.get('body') or ''
    if current['tag'] != numeric_tag:
        body = body.replace(f"# {current['tag']} — {current['title']}", f'# {name}', 1)
        note = (f"Version identity: `{numeric_tag}` and `{current['tag']}` identify the same "
                f"accepted commit `{current['commit']}`. The original release URL and publication date are retained.")
        if note not in body:
            body = f'{body.rstrip()}\n\n{note}\n'
    plan = {'release': name, 'commit': current['commit'], 'alias': numeric_tag,
            'nextDraft': next_tag, 'previousTag': current['tag']}
    if not apply:
        return plan

    # Generate notes before mutations; explicit previous tag excludes already shipped work.
    notes = api('POST', 'releases/generate-notes', {
        'tag_name': next_tag, 'target_commitish': 'main', 'previous_tag_name': current['tag']})
    if numeric_tag not in tags:
        api('POST', 'git/refs', {'ref': f'refs/tags/{numeric_tag}', 'sha': current['commit']})
    if release['name'] != name or release.get('body') != body:
        api('PATCH', f"releases/{release['id']}", {'name': name, 'body': body})
    draft_body = f"{DRAFT_MARKER}\n\n{notes['body']}"
    draft_data = {'tag_name': next_tag, 'target_commitish': 'main', 'name': next_tag,
                  'body': draft_body, 'draft': True, 'prerelease': False}
    if drafts:
        api('PATCH', f"releases/{drafts[0]['id']}", draft_data)
    else:
        api('POST', 'releases', draft_data)

    # Read back all externally visible mutations. Existing tag refs are never patched.
    verified_tags = {t['name']: t['commit']['sha'] for t in pages(api, 'tags')}
    verified_release = api('GET', f"releases/{release['id']}")
    if any(verified_tags.get(t) != current['commit'] for t in (numeric_tag, current['tag'])):
        raise ValueError('Release tag verification failed')
    if any(verified_release[k] != v for k, v in {'name': name, 'body': body,
            'tag_name': current['tag'], 'published_at': release['published_at']}.items()):
        raise ValueError('Release metadata verification failed')
    verified_drafts = [r for r in pages(api, 'releases') if r['tag_name'] == next_tag and r['draft']]
    if len(verified_drafts) != 1 or verified_drafts[0]['body'] != draft_body:
        raise ValueError('Draft verification failed')
    return plan


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog='Remote operations require GH_TOKEN or GITHUB_TOKEN.')
    parser.add_argument('--remote', action='store_true', help='Preflight GitHub state (read-only)')
    parser.add_argument('--apply', action='store_true', help='Apply and verify release metadata and draft changes')
    args = parser.parse_args()
    config = validate(Path(__file__).resolve().parents[1])
    if args.remote or args.apply:
        result = reconcile(config, GitHub(os.environ.get('GITHUB_REPOSITORY', '')), args.apply)
        print(json.dumps(result, indent=2))
    else:
        print('Release manifest and root package versions are consistent.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError) as error:
        raise SystemExit(f'Release validation failed: {error}') from error
