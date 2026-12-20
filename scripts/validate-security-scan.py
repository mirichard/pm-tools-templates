#!/usr/bin/env python3
"""Fail closed unless a security scanner produced valid, non-empty evidence.

A scanner that crashes, is misconfigured or scans nothing must not be reported
as a passing check. Each subcommand validates the scanner's own output and
prints a coverage line; any problem exits 1. Findings are not failures here:
they are published to code scanning and compared against the base.
"""
import argparse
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
    if lines <= 0 and artifacts <= 0:
        raise Invalid(f'{files[0]}: CodeQL reports no analyzed source (no lines-of-code metric or artifacts)')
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
        seen[item['check_type']] = sum(int(summary.get(key) or 0) for key in ('passed', 'failed', 'skipped'))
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
        raise Invalid(f'git-secrets did not complete: {broken[0][:200]}')
    if args.exit_code != 0:
        matches = [line for line in text.splitlines() if line.strip()]
        raise Invalid(f'git-secrets found {len(matches)} prohibited pattern line(s) or failed (exit {args.exit_code})')
    return 'git-secrets: full history scanned, no prohibited patterns'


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
