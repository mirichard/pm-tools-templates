#!/usr/bin/env python3
"""Fail closed unless a security scanner produced valid, non-empty evidence.

A scanner that crashes, is misconfigured or scans nothing must not be reported
as a passing check. Each subcommand validates the scanner's own output and
prints a coverage line; any problem exits 1. Findings are not failures here:
they are published to code scanning and compared against the base.
"""
import argparse
from collections import Counter, defaultdict
from types import SimpleNamespace
from urllib.parse import unquote
import json
import os
import re
import sys
from pathlib import Path


class Invalid(Exception):
    pass


def load_json(path):
    path = Path(path)
    if not path.is_file() or path.stat().st_size == 0:
        raise Invalid(f'{path}: missing or empty')
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Invalid(f'{path}: not valid JSON ({error})') from None


def check_sarif(path, tool=None):
    """Validate SARIF 2.1.0 structure and successful execution; return the runs."""
    sarif = load_json(path)
    if not isinstance(sarif, dict) or sarif.get('version') != '2.1.0':
        raise Invalid(f'{path}: not SARIF 2.1.0')
    runs = sarif.get('runs')
    if not isinstance(runs, list) or not runs:
        raise Invalid(f'{path}: SARIF has no runs')
    for run in runs:
        name = (((run or {}).get('tool') or {}).get('driver') or {}).get('name')
        if not name:
            raise Invalid(f'{path}: SARIF run has no tool name')
        if tool and not re.search(tool, name, re.I):
            raise Invalid(f'{path}: expected tool {tool!r}, found {name!r}')
        if not isinstance(run.get('results'), list):
            raise Invalid(f'{path}: SARIF run has no results array')
        for invocation in run.get('invocations') or []:
            if invocation.get('executionSuccessful') is False:
                raise Invalid(f'{path}: {name} reported an unsuccessful execution')
    return runs


def result_count(runs):
    return sum(len(run['results']) for run in runs)


def semgrep(args):
    report = load_json(args.json)
    runs = check_sarif(args.sarif, 'semgrep')
    if not isinstance(report, dict) or not isinstance(report.get('results'), list):
        raise Invalid(f'{args.json}: not a Semgrep JSON report')
    scanned = (report.get('paths') or {}).get('scanned')
    if not isinstance(scanned, list) or len(scanned) < args.min_scanned:
        raise Invalid(f'Semgrep scanned {len(scanned or [])} files; at least {args.min_scanned} required')
    errors = report.get('errors') or []
    fatal = [e for e in errors if str(e.get('level', 'error')).lower() == 'error']
    if fatal:
        raise Invalid(f'Semgrep reported {len(fatal)} fatal error(s): {str(fatal[0])[:300]}')
    rules = sum(len(((run.get('tool') or {}).get('driver') or {}).get('rules') or []) for run in runs)
    if rules == 0:
        raise Invalid('Semgrep ran without any rules')
    if result_count(runs) != len(report['results']):
        raise Invalid('Semgrep SARIF and JSON disagree on the number of findings')
    return f'Semgrep: {len(scanned)} files, {rules} rules, {len(report["results"])} findings, {len(errors)} non-fatal warnings'


def codeql(args):
    files = sorted(Path(args.sarif_dir).glob('*.sarif'))
    if len(files) != 1:
        raise Invalid(f'{args.sarif_dir}: expected exactly one CodeQL SARIF file, found {len(files)}')
    runs = check_sarif(files[0], 'codeql')
    lines = 0
    artifacts = 0
    for run in runs:
        artifacts += len(run.get('artifacts') or [])
        for metric in (run.get('properties') or {}).get('metricResults') or []:
            rule = metric.get('ruleId') or (metric.get('rule') or {}).get('id') or ''
            if rule.endswith('/summary/lines-of-code') and isinstance(metric.get('value'), int):
                lines += metric['value']
    if lines <= 0:
        raise Invalid(f'{files[0]}: CodeQL reports no positive analyzed lines-of-code metric')
    return f'CodeQL {files[0].name}: {lines} lines of code, {artifacts} artifacts, {result_count(runs)} findings'


def checkov(args):
    report = load_json(args.json)
    runs = check_sarif(args.sarif, 'checkov')
    reports = report if isinstance(report, list) else [report]
    seen = {}
    for item in reports:
        if not isinstance(item, dict) or 'check_type' not in item or not isinstance(item.get('summary'), dict):
            raise Invalid(f'{args.json}: not a Checkov JSON report')
        summary = item['summary']
        if summary.get('parsing_errors'):
            raise Invalid(f'Checkov {item["check_type"]}: {summary["parsing_errors"]} parsing error(s)')
        seen[item['check_type']] = sum(int(summary.get(key) or 0) for key in ('passed', 'failed'))
    missing = [name for name in args.require if seen.get(name, 0) <= 0]
    if missing:
        raise Invalid(f'Checkov evaluated no checks for required framework(s): {", ".join(missing)}')
    coverage = ', '.join(f'{name} {count} checks' for name, count in sorted(seen.items()))
    return f'Checkov: {coverage}; {result_count(runs)} findings'


def hadolint(args):
    if not args.sarif:
        raise Invalid('No Hadolint SARIF files supplied')
    total = 0
    for path in args.sarif:
        total += result_count(check_sarif(path, 'hadolint'))
    return f'Hadolint: {len(args.sarif)} Dockerfile(s), {total} findings'


def git_secrets(args):
    log = Path(args.log)
    if not log.is_file():
        raise Invalid(f'{log}: missing git-secrets output')
    text = log.read_text(encoding='utf-8', errors='replace')
    # git-secrets can exit 0 when history traversal fails, so inspect its output too.
    broken = [line for line in text.splitlines() if re.match(r'^(fatal|error):', line)]
    if broken:
        raise Invalid('git-secrets did not complete (history traversal error; raw output withheld)')
    matches = [line for line in text.splitlines() if line.strip()]
    if args.exit_code != 0 or matches:
        raise Invalid(f'git-secrets found {len(matches)} prohibited pattern line(s) or failed (exit {args.exit_code})')
    return 'git-secrets: full history scanned, no prohibited patterns'


def finding_identity(result):
    """Use semantic occurrence identity, not mutable line positions or totals."""
    if result.get('suppressions'):
        raise Invalid('Scanner result contains a suppression')
    loc = result['locations'][0]['physicalLocation']
    region = loc.get('region', {})
    detail = region.get('snippet', {}).get('text') or ''
    fingerprints = result.get('partialFingerprints', {})
    if not detail and not fingerprints.get('primaryLocationLineHash'):
        raise Invalid('Finding lacks stable occurrence identity evidence')
    identity = (result['ruleId'], loc['artifactLocation']['uri'], result['message']['text'])
    if not all(isinstance(part, str) and part for part in identity):
        raise Invalid('Finding lacks stable occurrence identity evidence')
    return (*identity, loc['artifactLocation'].get('uriBaseId', ''),
            result.get('level', 'warning'), result.get('kind', 'fail'),
            detail, json.dumps(fingerprints, sort_keys=True))


def scanner_metadata(runs, *, include_rules=True):
    # Public scanner component names, release versions and rule metadata only.
    # Neither authentication tokens nor cryptographic signatures occur here.
    metadata = []
    for run in runs:
        tool = run['tool']
        if not (tool['driver'].get('semanticVersion') or tool['driver'].get('version')):
            raise Invalid('Scanner version evidence missing')
        for component in [tool['driver'], *tool.get('extensions', [])]:
            version = component.get('semanticVersion') or component.get('version')
            metadata.append((component['name'], version,
                              tuple(sorted(json.dumps(rule, sort_keys=True) for rule in component.get('rules', [])))
                              if include_rules else ()))
    return sorted(metadata, key=repr)


def artifact_uris(runs):
    scope = set()
    for run in runs:
        for artifact in run.get('artifacts', []):
            location = artifact['location']
            uri, base = location['uri'], location.get('uriBaseId', '')
            if not isinstance(uri, str) or not uri or not isinstance(base, str):
                raise Invalid('Invalid analyzed artifact URI metadata')
            scope.add((base, uri))
    return scope


def coordinates(result):
    region = result['locations'][0]['physicalLocation'].get('region', {})
    return tuple(region.get(key) for key in ('startLine', 'startColumn', 'endLine', 'endColumn'))


def compare_occurrences(label, baseline, candidate):
    left_results = [result for run in baseline for result in run['results']]
    right_results = [result for run in candidate for result in run['results']]
    left = Counter(map(finding_identity, left_results))
    right = Counter(map(finding_identity, right_results))
    introduced = sum((right - left).values())
    removed = sum((left - right).values())
    if introduced:
        raise Invalid(f'{label}: {introduced} new finding occurrence(s), {removed} removed; baseline {sum(left.values())}, candidate {sum(right.values())}')
    # Identical semantic signatures can conceal replacement of one among
    # repeated occurrences. Require surviving coordinates to be a subset
    # of baseline coordinates; movement of ambiguous duplicates requires
    # separate reviewed source reconciliation, not a passing comparison.
    old_locations, new_locations = defaultdict(Counter), defaultdict(Counter)
    for result in left_results:
        key = finding_identity(result)
        if left[key] > 1:
            old_locations[key][coordinates(result)] += 1
    for result in right_results:
        key = finding_identity(result)
        if left[key] > 1:
            new_locations[key][coordinates(result)] += 1
    if any(new_locations[key] - old_locations[key] for key in new_locations):
        raise Invalid(f'{label}: ambiguous repeated finding moved or was replaced; independent source reconciliation required')
    return f'{label}: {sum(left.values())} -> {sum(right.values())} findings; {removed} removed, 0 introduced'


def successful_invocations(runs):
    return all(run.get('invocations') and all(
        invocation.get('executionSuccessful') is True for invocation in run['invocations'])
        for run in runs)


def semgrep_coordinates(report, runs):
    def json_id(result):
        start, end = result['start'], result['end']
        if result['extra'].get('is_ignored'):
            raise Invalid('Semgrep ignored result present')
        return (result['check_id'], result['path'], result['extra']['message'],
                start['line'], start['col'], end['line'], end['col'])
    def sarif_id(result):
        loc = result['locations'][0]['physicalLocation']
        region = loc['region']
        return (result['ruleId'], loc['artifactLocation']['uri'], result['message']['text'],
                region['startLine'], region['startColumn'], region['endLine'], region['endColumn'])
    if any(result['path'] not in report['paths']['scanned'] for result in report['results']):
        raise Invalid('Semgrep finding outside reported scanned path set')
    if Counter(map(json_id, report['results'])) != Counter(
            sarif_id(result) for run in runs for result in run['results']):
        raise Invalid('Semgrep JSON and SARIF disagree on finding locations or identities')


def codeql_lines(runs):
    return sum(metric['value'] for run in runs for metric in run['properties']['metricResults']
               if metric.get('ruleId', '').endswith('/summary/lines-of-code'))


def checkov_scope(path, runs):
    report = load_json(path)
    reports = report if isinstance(report, list) else [report]
    scope = {}
    failed = Counter()
    for item in reports:
        framework = item['check_type']
        summary = item['summary']
        if framework in scope or summary['parsing_errors'] != 0 or summary['skipped'] != 0:
            raise Invalid('Checkov duplicate framework, skipped checks or parsing errors')
        passed, failures = summary['passed'], summary['failed']
        version = summary['checkov_version']
        resources = summary['resource_count']
        if not version or not all(isinstance(v, int) and v >= 0 for v in (passed, failures, resources)):
            raise Invalid('Checkov missing or invalid coverage metadata')
        scope[framework] = (version, passed + failures, resources)
        checks = item['results']['failed_checks']
        if len(checks) != failures:
            raise Invalid('Checkov JSON failure count disagrees with its failed records')
        for check in checks:
            failed[(check['check_id'], check['repo_file_path'].lstrip('/'),
                    check['check_name'], tuple(check['file_line_range']))] += 1
    def sarif_id(result):
        loc = result['locations'][0]['physicalLocation']
        region = loc['region']
        return (result['ruleId'], unquote(loc['artifactLocation']['uri']), result['message']['text'],
                (region['startLine'], region['endLine']))
    if failed != Counter(sarif_id(result) for run in runs for result in run['results']):
        raise Invalid('Checkov JSON and SARIF disagree on finding locations or identities')
    return scope


def verify_compare_pair(baseline, candidate):
    """Compare full scanner artifacts of same-scope revisions, not diff-aware PR output.

    Directory layout: semgrep.json and semgrep.sarif; checkov-results and
    hadolint-results as retained by SAST; secondary-js, secondary-python,
    and standalone-js each containing their single full CodeQL SARIF. This does not establish commit provenance:
    obtain full artifacts from independently verified exact-sha runs first.
    Scanner configuration and intentional scope changes need separate review.
    Checkov compact output does not prove every rule evaluated; Hadolint
    zero-result reports may omit source URI metadata and need independent
    Dockerfile input/provenance verification.
    """
    base, head = Path(baseline), Path(candidate)
    if base.resolve() == head.resolve():
        raise Invalid('Baseline and candidate must be distinct directories')
    summaries = []
    # Semgrep JSON proves scanned file coverage and catches non-fatal parser errors.
    reports = []
    sem_runs = []
    for root in (base, head):
        args = SimpleNamespace(json=root / 'semgrep.json', sarif=root / 'semgrep.sarif', min_scanned=1)
        semgrep(args)
        report = load_json(args.json)
        if report['errors'] != [] or not report.get('version'):
            raise Invalid('Semgrep reports parsing errors or lacks version evidence')
        scanned = report['paths']['scanned']
        if any(not isinstance(path, str) or not path for path in scanned) or len(set(scanned)) != len(scanned):
            raise Invalid('Semgrep malformed or duplicate scanned-file entry')
        reports.append((report['version'], set(scanned)))
        runs = check_sarif(args.sarif, 'semgrep')
        if not successful_invocations(runs):
            raise Invalid('Semgrep successful invocation evidence missing')
        semgrep_coordinates(report, runs)
        sem_runs.append(runs)
    if reports[0] != reports[1] or scanner_metadata(sem_runs[0]) != scanner_metadata(sem_runs[1]):
        raise Invalid('Semgrep version, rules or scanned path set changed')
    summaries.append(compare_occurrences('Semgrep', *sem_runs))

    # CodeQL full source coverage and exact suite metadata are mandatory.
    for label, path in (('Secondary JS CodeQL', 'secondary-js'), ('Secondary Python CodeQL', 'secondary-python'),
                        ('Standalone JS CodeQL', 'standalone-js')):
        runs = []
        configs = []
        for root in (base, head):
            folder = root / path
            codeql(SimpleNamespace(sarif_dir=folder))
            report = check_sarif(next(folder.glob('*.sarif')), 'codeql')
            if not successful_invocations(report):
                raise Invalid(f'{label}: successful invocation evidence missing')
            if any(run.get('properties', {}).get('incrementalMode') is not None for run in report):
                raise Invalid(f'{label}: incremental output is not full-scope evidence')
            config = [run.get('properties', {}).get('codeqlConfigSummary') for run in report]
            scope = artifact_uris(report)
            if not all(config) or not scope:
                raise Invalid(f'{label}: missing query-suite or artifact-scope evidence')
            for run in report:
                for result in run['results']:
                    location = result['locations'][0]['physicalLocation']['artifactLocation']
                    if (location.get('uriBaseId', ''), location['uri']) not in scope:
                        raise Invalid(f'{label}: finding outside analyzed artifact set')
            runs.append(report)
            configs.append(config)
        if (configs[0] != configs[1] or scanner_metadata(runs[0]) != scanner_metadata(runs[1])
                or artifact_uris(runs[0]) != artifact_uris(runs[1])):
            raise Invalid(f'{label}: query suite, rules, version or analyzed artifact set changed')
        if codeql_lines(runs[1]) < codeql_lines(runs[0]):
            raise Invalid(f'{label}: analyzed lines-of-code decreased; independent scope reconciliation required')
        summaries.append(compare_occurrences(label, *runs))

    # Checkov's compact report only advertises failed rule IDs, not its full rule catalog.
    # Compare framework coverage and version independently rather than treating an empty
    # failed-rule list as evidence of a rule change.
    scopes = []
    check_runs = []
    for root in (base, head):
        folder = root / 'checkov-results'
        args = SimpleNamespace(json=folder / 'results_json.json', sarif=folder / 'results_sarif.sarif',
                               require=['dockerfile', 'github_actions'])
        checkov(args)
        run = check_sarif(args.sarif, 'checkov')
        scopes.append(checkov_scope(args.json, run))
        check_runs.append(run)
    if scopes[0] != scopes[1] or scanner_metadata(check_runs[0], include_rules=False) != scanner_metadata(check_runs[1], include_rules=False):
        raise Invalid('Checkov version or framework check counts changed')
    summaries.append(compare_occurrences('Checkov', *check_runs))

    # Hadolint: compare each retained Dockerfile SARIF; do not accept missing evidence.
    hlists = [sorted((root / 'hadolint-results').glob('*.sarif')) for root in (base, head)]
    if not hlists[0] or [p.name for p in hlists[0]] != [p.name for p in hlists[1]]:
        raise Invalid('Hadolint retained report set changed or absent')
    for p, q in zip(*hlists):
        lrun, rrun = check_sarif(p, 'hadolint'), check_sarif(q, 'hadolint')
        if (scanner_metadata(lrun, include_rules=False) != scanner_metadata(rrun, include_rules=False)
                or artifact_uris(lrun) != artifact_uris(rrun)):
            raise Invalid('Hadolint version or available artifact scope changed')
        summaries.append(compare_occurrences(f'Hadolint {p.name}', lrun, rrun))
    return '; '.join(summaries)


def compare(args):
    try:
        return verify_compare_pair(args.baseline, args.candidate)
    except (KeyError, TypeError, ValueError, IndexError, AttributeError, OSError) as error:
        raise Invalid(f'Incomplete or malformed comparison evidence ({type(error).__name__})') from None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='tool', required=True)
    p = sub.add_parser('semgrep'); p.add_argument('--json', required=True); p.add_argument('--sarif', required=True)
    p.add_argument('--min-scanned', type=int, default=1); p.set_defaults(func=semgrep)
    p = sub.add_parser('codeql'); p.add_argument('--sarif-dir', required=True); p.set_defaults(func=codeql)
    p = sub.add_parser('checkov'); p.add_argument('--json', required=True); p.add_argument('--sarif', required=True)
    p.add_argument('--require', nargs='*', default=[]); p.set_defaults(func=checkov)
    p = sub.add_parser('hadolint'); p.add_argument('sarif', nargs='*'); p.set_defaults(func=hadolint)
    p = sub.add_parser('git-secrets'); p.add_argument('--log', required=True)
    p.add_argument('--exit-code', type=int, required=True); p.set_defaults(func=git_secrets)
    p = sub.add_parser('compare'); p.add_argument('--baseline', required=True)
    p.add_argument('--candidate', required=True); p.set_defaults(func=compare)
    args = parser.parse_args(argv)
    try:
        line = args.func(args)
    except Invalid as error:
        print(f'::error::Security scan evidence invalid: {error}')
        return 1
    print(line)
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a', encoding='utf-8') as handle:
            handle.write(f'- {line}\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
