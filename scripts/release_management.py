#!/usr/bin/env python3
"""Validate release identity and reconcile GitHub metadata without moving tags."""

import argparse
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess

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


# Reviewed manifest fingerprint. Owner-authorized v2.5.1 publication on 2026-12-26:
# https://github.com/mirichard/pm-tools-templates/discussions/1929
# https://github.com/mirichard/pm-tools-templates/releases/tag/v2.5.1
# Original feature acceptance #1564; security remediation #1861; v2.6.0 plan #1755.
# A new owner decision requires a reviewed change here, never an auto-refresh.
APPROVED_MANIFEST = '68524d98585848d3310843db80027c1639b6779d7c56b3247ed317da41e295ce'


def approved_manifest(root):
    config = validate(root)
    canonical = json.dumps(config, sort_keys=True, separators=(',', ':')).encode('utf-8')
    if not hmac.compare_digest(hashlib.sha256(canonical).hexdigest(), APPROVED_MANIFEST):
        raise ValueError('Release manifest differs from the owner-approved decision')
    return config


def check_support_claims(text):
    # History may legitimately list older tags. Present-tense support claims
    # belong exclusively to the generated notice, including in Markdown tables.
    version_number = r'\bv?\d+\.\d+(?:\.\d+)?\b'
    claim = (r'\b(?:current(?:ly)?(?: supported)? (?:repository )?(?:release|version)|'
             r'latest (?:published )?(?:repository )?(?:release|version)|supported (?:repository )?(?:release|version)|'
             r'active ' + version_number + r' release|next draft target|'
             r'is (?:the |now )?(?:current|latest|supported))\b')
    for line in text.splitlines():
        clean = line.lower().translate(str.maketrans('', '', '*_[]`'))
        if re.search(version_number, clean) and re.search(claim, clean):
            raise ValueError('Unmanaged release or support claim outside the approved notice')


class GitHub:
    """Repository-scoped GitHub CLI transport with fixed tool and endpoint boundaries."""

    def __init__(self, repository):
        if not re.fullmatch(r'[A-Za-z0-9-]+/[A-Za-z0-9_.-]+', repository) or repository.split('/')[1] in ('.', '..'):
            raise ValueError('GITHUB_REPOSITORY must be owner/repository')
        self.prefix = f'repos/{repository}'

    def __call__(self, method, path, payload=None):
        read_path = re.fullmatch(r'(?:tags|releases)(?:\?per_page=100&page=[1-9][0-9]*)?|releases/[1-9][0-9]*', path)
        create_path = path in ('releases/generate-notes', 'git/refs', 'releases')
        patch_path = re.fullmatch(r'releases/[1-9][0-9]*', path)
        if not ((method == 'GET' and read_path and payload is None)
                or (method == 'POST' and create_path and isinstance(payload, dict))
                or (method == 'PATCH' and patch_path and isinstance(payload, dict))):
            raise ValueError('Unsupported release API operation')
        # gh is the existing supported release transport (including its local
        # credential store). Never resolve it through an empty or relative
        # PATH entry, or route a release mutation to an environment-selected host.
        tool_paths = [entry for entry in os.get_exec_path() if os.path.isabs(entry)]
        if not tool_paths:
            raise ValueError('Release management requires an absolute gh PATH')
        env = {**os.environ, 'PATH': os.pathsep.join(tool_paths)}
        options = dict(env=env, text=True, capture_output=True, check=True, shell=False, timeout=60)
        endpoint = f'{self.prefix}/{path}'
        try:
            if payload is not None:
                result = subprocess.run(
                    ['gh', 'api', '--hostname', 'github.com', '--method', method, endpoint, '--input', '-'],
                    input=json.dumps(payload), **options)
            else:
                result = subprocess.run(
                    ['gh', 'api', '--hostname', 'github.com', '--method', method, endpoint], **options)
        except subprocess.CalledProcessError as error:
            # A server-supplied error body is not a trusted diagnostic; report
            # only a numeric status or exit code, without logging credentials.
            status = re.search(r'HTTP [1-5][0-9]{2}\b', error.stderr or '')
            detail = status.group() if status else f'gh exited with status {error.returncode}'
            raise ValueError(f'GitHub {method} {path} failed: {detail}') from None
        except (OSError, subprocess.TimeoutExpired) as error:
            raise ValueError(f'GitHub {method} {path} failed: {type(error).__name__}') from None
        try:
            return json.loads(result.stdout) if result.stdout.strip() else None
        except ValueError:
            raise ValueError('GitHub release API returned invalid JSON') from None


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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--remote', action='store_true', help='Preflight GitHub state (read-only)')
    parser.add_argument('--apply', action='store_true', help='Apply and verify release metadata and draft changes')
    args = parser.parse_args()
    config = approved_manifest(Path(__file__).resolve().parents[1])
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
