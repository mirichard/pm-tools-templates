#!/usr/bin/env node
// The one required status check. Aggregates:
//  - the pass/fail result of the prerequisite jobs (changes, inventory,
//    build-test, sub-app-checks), read from `needs.<job>.result` via env vars
//  - every per-app/per-check result artifact written by run-app-check.mjs
// and fails the run on: a prerequisite job that didn't succeed, a required
// check with no result at all (missing/incomplete — e.g. cancelled or timed
// out mid-run), a required check that genuinely failed, or a tolerated
// failure whose exception has expired.
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateContract, validateRecordedResult } from './lib/coverage-contract.mjs';

const repoRoot = new URL('..', import.meta.url).pathname;
const coverage = JSON.parse(readFileSync(join(repoRoot, '.github', 'ci-coverage.json'), 'utf8'));

const resultsDir = process.env.CHECK_RESULTS_DIR || join(repoRoot, 'health-reports', 'check-results');
const selectedApps = JSON.parse(process.env.SELECTED_APPS || '[]');
const today = process.env.CI_GATE_TODAY || new Date().toISOString().slice(0, 10);

const prereqJobs = {
  changes: process.env.CHANGES_RESULT,
  inventory: process.env.INVENTORY_RESULT,
  'build-test': process.env.BUILD_TEST_RESULT,
  'sub-app-checks': process.env.SUB_APP_CHECKS_RESULT,
};
const stakeholderQualificationRequired = process.env.STAKEHOLDER_QUALIFICATION_REQUIRED === 'true';
const stakeholderQualificationResult = process.env.STAKEHOLDER_QUALIFICATION_RESULT || 'skipped';

const problems = [];
const summaryLines = ['# CI gate', ''];

// Defense in depth: the `inventory` job already runs the same validation,
// but the gate does not simply trust that a prior job passed - it
// independently re-validates the contract it is about to evaluate results
// against, per round-6 QA finding F2 ("adding expiry validation only to the
// runner does not fix the gate's trust in malformed artifacts").
const contractProblems = validateContract(coverage);
if (contractProblems.length > 0) {
  for (const p of contractProblems) problems.push(`ci-coverage.json contract: ${p}`);
}

for (const [job, result] of Object.entries(prereqJobs)) {
  const ok = result === 'success' || (job === 'sub-app-checks' && result === 'success');
  summaryLines.push(`- **${job}**: ${result || '(no result)'}`);
  if (!ok) {
    problems.push(`Prerequisite job "${job}" did not succeed (result: ${result || 'missing'}).`);
  }
}
summaryLines.push(`- **stakeholder offline qualification**: ${
  stakeholderQualificationRequired ? stakeholderQualificationResult : 'not required (not a pull request, or no relevant files changed)'
}`);
if (stakeholderQualificationRequired && stakeholderQualificationResult !== 'success') {
  problems.push(`Stakeholder offline qualification did not succeed (result: ${stakeholderQualificationResult}).`);
}

summaryLines.push('', '## Per-app required checks', '');
summaryLines.push('| App | Check | Status |', '|---|---|---|');

for (const appKey of selectedApps) {
  const app = coverage.apps[appKey];
  if (!app) {
    problems.push(`Selected app "${appKey}" has no entry in ci-coverage.json (selection/coverage drift).`);
    continue;
  }
  for (const [checkName, check] of Object.entries(app.checks)) {
    const resultPath = join(resultsDir, `${appKey}__${checkName}.json`);
    if (!check.required) {
      if (existsSync(resultPath)) {
        const r = JSON.parse(readFileSync(resultPath, 'utf8'));
        summaryLines.push(`| ${appKey} | ${checkName} | ${r.status} (not required) |`);
      }
      continue;
    }
    if (!existsSync(resultPath)) {
      problems.push(`${appKey}/${checkName} is required but produced no result (missing, cancelled, or timed out).`);
      summaryLines.push(`| ${appKey} | ${checkName} | **missing** |`);
      continue;
    }
    let r;
    try {
      r = JSON.parse(readFileSync(resultPath, 'utf8'));
    } catch {
      problems.push(`${appKey}/${checkName}: malformed result JSON`);
      continue;
    }
    const invalid = validateRecordedResult(r, appKey, checkName, check, today);
    if (invalid.length) {
      problems.push(`${appKey}/${checkName}: ${invalid.join('; ')}`);
      summaryLines.push(`| ${appKey} | ${checkName} | **invalid result** |`);
    } else if (r.status === 'passed') {
      summaryLines.push(`| ${appKey} | ${checkName} | passed |`);
    } else if (r.status === 'waived' || r.status === 'tolerated') {
      const exc = check.exception;
      summaryLines.push(`| ${appKey} | ${checkName} | ${r.status} (${exc.issue}, expires ${exc.expires}) |`);
    } else {
      problems.push(`${appKey}/${checkName} is required and failed (status: ${r.status}).`);
      summaryLines.push(`| ${appKey} | ${checkName} | **${r.status}** |`);
    }
  }
}

const summary = summaryLines.join('\n') + '\n';
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
console.log(summary);

if (problems.length > 0) {
  console.error(`\nCI gate FAILED (${problems.length} problem(s)):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log('CI gate passed: all prerequisite jobs succeeded and every required check passed or is validly excepted.');
