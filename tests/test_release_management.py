import copy
import json
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from scripts.release_management import approved_manifest, check_support_claims, reconcile, validate, version, DRAFT_MARKER, GitHub


SHA = 'a' * 40
CONFIG = {'current': {'version': '2.3.0', 'tag': 'vNext', 'commit': SHA,
                      'title': 'Value Delivery System Upgrade'},
          'nextVersion': '2.3.1', 'legacyDraftTag': 'v0.0.1'}


class FakeGitHub:
    def __init__(self):
        self.tags = [{'name': 'vNext', 'commit': {'sha': SHA}},
                     {'name': 'v2.2.0', 'commit': {'sha': 'b' * 40}}]
        self.releases = [dict(id=1, tag_name='vNext', name='vNext', body='# vNext — Value Delivery System Upgrade',
                              draft=False, prerelease=False, published_at='2026-09-21T00:32:20Z'),
                         dict(id=2, tag_name='v0.0.1', body='Old draft', draft=True)]
        self.writes = []

    def __call__(self, method, path, payload=None):
        if method == 'GET':
            if path.startswith('tags?'):
                return copy.deepcopy(self.tags)
            if path.startswith('releases?'):
                return copy.deepcopy(self.releases)
            return copy.deepcopy(next(r for r in self.releases if r['id'] == int(path.split('/')[-1])))
        self.writes.append((method, path, payload))
        if path == 'releases/generate-notes':
            return {'body': f"Changes since {payload['previous_tag_name']}"}
        if path == 'git/refs':
            self.tags.append({'name': payload['ref'].removeprefix('refs/tags/'), 'commit': {'sha': payload['sha']}})
        elif method == 'PATCH':
            next(r for r in self.releases if r['id'] == int(path.split('/')[-1])).update(payload)
        elif path == 'releases':
            self.releases.append(dict(id=3, **payload))


class ReleaseTests(unittest.TestCase):
    def test_api_failure_preserves_status_without_server_or_token_contents(self):
        error = subprocess.CalledProcessError(1, ['gh'], stderr='Resource not accessible (HTTP 403) secret-token')
        with patch('scripts.release_management.subprocess.run', side_effect=error), patch.dict('os.environ', {'GH_TOKEN': 'secret-token'}):
            with self.assertRaises(ValueError) as caught:
                GitHub('owner/repo')('POST', 'git/refs', {'ref': 'refs/tags/v2.3.0'})
        self.assertIn('GitHub POST git/refs failed', str(caught.exception))
        self.assertIn('HTTP 403', str(caught.exception))
        self.assertNotIn('secret-token', str(caught.exception))

    def test_api_failure_without_stderr_reports_status(self):
        with patch('scripts.release_management.subprocess.run', side_effect=subprocess.CalledProcessError(1, ['gh'])):
            with self.assertRaisesRegex(ValueError, 'gh exited with status 1'):
                GitHub('owner/repo')('GET', 'tags')

    def test_fixed_gh_command_host_payload_and_absolute_only_path(self):
        result = MagicMock(stdout='{"id":123}')
        with patch('scripts.release_management.subprocess.run', return_value=result) as run, patch.dict('os.environ', {'PATH': ':local-bin:/usr/bin:/bin'}, clear=True):
            self.assertEqual(GitHub('owner/repo')('POST', 'releases', {'draft': True}), {'id': 123})
            self.assertEqual(run.call_args.args[0],
                             ['gh', 'api', '--hostname', 'github.com', '--method', 'POST', 'repos/owner/repo/releases', '--input', '-'])
            kwargs = run.call_args.kwargs
            self.assertEqual(json.loads(kwargs['input']), {'draft': True})
            self.assertEqual(kwargs['env']['PATH'], '/usr/bin:/bin')
            self.assertFalse(kwargs['shell'])
            self.assertTrue(kwargs['check'])
            self.assertEqual(kwargs['timeout'], 60)
            # No explicit token is required here: gh retains its normal local
            # authenticated-store fallback rather than calling another host.
            self.assertNotIn('GH_TOKEN', kwargs['env'])

    def test_invalid_routes_and_relative_only_path_fail_before_launch(self):
        with patch('scripts.release_management.subprocess.run') as run:
            for method, path in [('GET', '//other.example'), ('GET', 'tags?redirect=elsewhere'),
                                 ('POST', '../other-repo'), ('PATCH', 'git/refs'), ('DELETE', 'releases/123')]:
                with self.subTest(method=method, path=path), self.assertRaisesRegex(ValueError, 'Unsupported'):
                    GitHub('owner/repo')(method, path)
            for repository in ('owner/..', 'owner/repo/extra', 'owner/repo?x=1'):
                with self.subTest(repository=repository), self.assertRaises(ValueError):
                    GitHub(repository)
            with patch.dict('os.environ', {'PATH': ':bin'}, clear=True), self.assertRaisesRegex(ValueError, 'absolute gh PATH'):
                GitHub('owner/repo')('GET', 'tags')
            run.assert_not_called()

    def test_timeout_and_invalid_json_report_safe_diagnostics(self):
        for error, expected in ((OSError('token'), 'OSError'), (subprocess.TimeoutExpired('gh', 60), 'TimeoutExpired')):
            with self.subTest(expected=expected), patch('scripts.release_management.subprocess.run', side_effect=error):
                with self.assertRaisesRegex(ValueError, expected) as caught:
                    GitHub('owner/repo')('GET', 'tags')
                self.assertNotIn('token', str(caught.exception))
        with patch('scripts.release_management.subprocess.run', return_value=MagicMock(stdout='bad-json-secret')):
            with self.assertRaisesRegex(ValueError, 'invalid JSON') as caught:
                GitHub('owner/repo')('GET', 'tags')
            self.assertNotIn('secret', str(caught.exception))

    def test_read_only_preflight(self):
        api = FakeGitHub()
        self.assertEqual(reconcile(CONFIG, api)['nextDraft'], 'v2.3.1')
        self.assertEqual(api.writes, [])

    def test_reconcile_preserves_identity_and_is_repeatable(self):
        api = FakeGitHub()
        reconcile(CONFIG, api, True)
        reconcile(CONFIG, api, True)
        self.assertEqual(len([t for t in api.tags if t['name'] == 'v2.3.0']), 1)
        self.assertEqual(len(api.releases), 2)
        self.assertEqual(api.releases[0]['tag_name'], 'vNext')
        self.assertEqual(api.releases[0]['published_at'], '2026-09-21T00:32:20Z')
        self.assertEqual(api.releases[0]['body'].count('Version identity:'), 1)
        self.assertEqual(api.releases[1]['tag_name'], 'v2.3.1')
        self.assertTrue(api.releases[1]['draft'])
        self.assertIn('Changes since vNext', api.releases[1]['body'])

    def test_collision_and_wrong_baseline_fail_before_writes(self):
        for tag in ('vNext', 'v2.3.0', 'v2.3.1'):
            with self.subTest(tag=tag):
                api = FakeGitHub()
                api.tags = [t for t in api.tags if t['name'] != tag]
                api.tags.append({'name': tag, 'commit': {'sha': 'c' * 40}})
                with self.assertRaises(ValueError):
                    reconcile(CONFIG, api, True)
                self.assertEqual(api.writes, [])

    def test_component_releases_do_not_change_repository_version(self):
        api = FakeGitHub()
        api.releases.append(dict(id=5, tag_name='v9.0.0-requirements-cli', draft=True))
        api.tags.append({'name': 'v2025.08.08', 'commit': {'sha': 'd' * 40}})
        reconcile(CONFIG, api, True)
        self.assertEqual(api.releases[2]['tag_name'], 'v9.0.0-requirements-cli')
        self.assertEqual(api.releases[1]['tag_name'], 'v2.3.1')

    def test_multiple_repository_drafts_fail(self):
        api = FakeGitHub()
        api.releases.append(dict(id=3, tag_name='v2.3.1', draft=True))
        with self.assertRaises(ValueError):
            reconcile(CONFIG, api, True)
        self.assertEqual(api.writes, [])

    def test_changed_next_version_reuses_managed_draft(self):
        api = FakeGitHub()
        reconcile(CONFIG, api, True)
        changed = copy.deepcopy(CONFIG)
        changed['nextVersion'] = '2.4.0'
        reconcile(changed, api, True)
        self.assertEqual(len(api.releases), 2)
        self.assertEqual(api.releases[1]['tag_name'], 'v2.4.0')
        self.assertIn(DRAFT_MARKER, api.releases[1]['body'])

    def test_missing_draft_created_unpublished(self):
        api = FakeGitHub()
        api.releases.pop()
        reconcile(CONFIG, api, True)
        self.assertTrue(api.releases[-1]['draft'])

    def test_readback_failure_is_reported(self):
        api = FakeGitHub()
        def corrupt(method, path, payload=None):
            result = api(method, path, payload)
            if method == 'GET' and path == 'releases/1':
                result['published_at'] = 'changed'
            return result
        with self.assertRaisesRegex(ValueError, 'verification failed'):
            reconcile(CONFIG, corrupt, True)

    def test_version_validation(self):
        self.assertGreater(version('2.10.0'), version('2.9.9'))
        for bad in ('02.3.0', '2.3', 'v2.3.0', '2.3.0-rc1', '2.3.0\n'):
            with self.subTest(value=bad), self.assertRaises(ValueError):
                version(bad)

    def test_approved_scope_and_security_decision(self):
        source = Path(__file__).resolve().parents[1]
        config = approved_manifest(source)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ('package.json', 'package-lock.json'):
                (root / name).write_bytes((source / name).read_bytes())
            for field, value in [('acceptedScope', 'Include stakeholder analysis'),
                                 ('securityIssue', 1), ('acceptanceIssue', 2),
                                 ('nextVersion', '99.0.0'), ('commit', 'c' * 40),
                                 ('title', 'Unapproved change')]:
                altered = copy.deepcopy(config)
                target = altered['current'] if field in ('commit', 'title') else altered
                target[field] = value
                (root / 'release.json').write_text(json.dumps(altered))
                with self.subTest(field=field), self.assertRaisesRegex(ValueError, 'owner-approved'):
                    approved_manifest(root)

    def test_unmanaged_support_claims(self):
        check_support_claims('The previous release was v2.4.0.\nPublished release v2.4.0 (historical).')
        for claim in ['Current supported release is v2.4.0.', '**Latest release**: [v2.4.0](old)',
                      'The latest published repository release is [v2.4.0 — Template workflows](old).',
                      'Supported repository release: v2.4.0', 'v2.4.0 is now supported',
                      'Current repository version: v2.4.0',
                      'The active v2.5 release manifest remains unchanged.', 'Next draft target: v3.0.0.']:
            with self.subTest(claim=claim), self.assertRaisesRegex(ValueError, 'Unmanaged'):
                check_support_claims(claim)

    def test_manifest_and_package_drift(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'release.json').write_text(json.dumps(CONFIG))
            (root / 'package.json').write_text(json.dumps({'version': '2.3.0'}))
            lock = {'version': '2.3.0', 'packages': {'': {'version': '2.3.0'}}}
            (root / 'package-lock.json').write_text(json.dumps(lock))
            validate(root)
            lock['packages']['']['version'] = '2.0.0'
            (root / 'package-lock.json').write_text(json.dumps(lock))
            with self.assertRaisesRegex(ValueError, 'must match'):
                validate(root)


if __name__ == '__main__':
    unittest.main()
