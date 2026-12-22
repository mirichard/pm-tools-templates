'use strict';

const {isDeepStrictEqual} = require('node:util');

const DAY = 86400000;
const MIB = 1048576;
const MAX_DELETIONS = 20;
const MAX_INVENTORY_ATTEMPTS = 3;
// Leave headroom beneath the shared GITHUB_TOKEN REST limit of 1,000/hour.
const MAX_INVENTORY_REQUESTS = 450;
const RETENTION_DAYS = Object.freeze({protected: 0, security: 90, release: 90, performance: 30, quality: 30, build: 14, cache: 14, test: 7, other: 1});

function normalizeRequest(inputs = {}) {
  const action = inputs.action ?? 'analyze';
  const scope = inputs.cleanup_type ?? 'all';
  const force = inputs.force_cleanup ?? false;
  const rawRetention = inputs.retention_days ?? 30;
  const rawBudget = inputs.storage_limit_gb ?? 5;
  if (!['number', 'string'].includes(typeof rawRetention) || !['number', 'string'].includes(typeof rawBudget)) {
    throw new Error('Retention and storage budget must be numeric controls');
  }
  const retention = Number(rawRetention);
  const budget = Number(rawBudget);
  if (!['analyze', 'cleanup'].includes(action) || !['all', 'expired', 'large', 'test'].includes(scope)) {
    throw new Error('Invalid artifact lifecycle action or cleanup type');
  }
  if (![true, false, 'true', 'false'].includes(force)) throw new Error('Invalid force_cleanup flag');
  if (!Number.isSafeInteger(retention) || retention < 1 || retention > 3650) {
    throw new Error('Retention must be an integer from 1 through 3650 days');
  }
  if (!Number.isFinite(budget) || budget <= 0 || budget > 1000000) throw new Error('Invalid positive storage budget');
  return {action, scope, force: force === true || force === 'true', retention, budget};
}

function canDelete(request, eventName, ref, defaultBranch) {
  return request.action === 'cleanup' && request.force === true &&
    eventName === 'workflow_dispatch' && typeof defaultBranch === 'string' && defaultBranch.length > 0 &&
    ref === 'refs/heads/' + defaultBranch;
}

function categoryFor(name) {
  // This workflow is not an authorization to dispose of named incident
  // or remediation evidence, irrespective of its age or selected scope.
  if (/incident|remediation|recovery|forensic|evidence|legal[-_ ]?hold/i.test(name)) return 'protected';
  // Retain audit/release evidence for at least the existing documented
  // critical retention window, even if the selected scope is large or test.
  if (/security|sast|codeql|code[-_ ]?scanning|semgrep|checkov|vulnerab|sarif|audit|trivy|hadolint|gitleaks|git[-_ ]?secrets|secret[-_ ]?(?:scan|detect)|dependency|pr-vuln|grype|syft|sbom|bandit|snyk/i.test(name)) return 'security';
  if (/release|deployment|production/i.test(name)) return 'release';
  if (/performance|benchmark/i.test(name)) return 'performance';
  if (/quality|coverage/i.test(name)) return 'quality';
  if (/build/i.test(name)) return 'build';
  if (/cache/i.test(name)) return 'cache';
  if (/test|temp/i.test(name)) return 'test';
  return 'other';
}

function parseCreationTime(value) {
  // GitHub artifact created_at uses a UTC ISO8601 instant. Date.parse alone
  // accepts unrelated strings and normalizes invalid calendar dates.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) {
    throw new Error('Invalid artifact creation timestamp');
  }
  const parsed = Date.parse(value);
  const normalized = value.includes('.') ? value.replace(/\.(\d{1,3})Z$/, (_,fraction) => '.' + fraction.padEnd(3,'0') + 'Z') :
    value.replace(/Z$/, '.000Z');
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString() !== normalized) {
    throw new Error('Invalid artifact creation timestamp');
  }
  return parsed;
}

function getRecord(artifact, now) {
  if (!artifact || !Number.isSafeInteger(artifact.id) || artifact.id < 1 ||
      !Number.isSafeInteger(artifact.size_in_bytes) || artifact.size_in_bytes < 0 ||
      typeof artifact.name !== 'string' || !artifact.name) {
    throw new Error('Invalid artifact metadata; refusing cleanup');
  }
  const age = (now - parseCreationTime(artifact.created_at)) / DAY;
  if (!Number.isFinite(age) || age < 0) throw new Error('Invalid artifact creation timestamp');
  return {
    id: artifact.id, name: artifact.name, size_in_bytes: artifact.size_in_bytes,
    created_at: artifact.created_at, size_mb: artifact.size_in_bytes / MIB,
    category: categoryFor(artifact.name), age_days: age
  };
}

// The REST artifact list uses offset pagination, not an atomic snapshot.
// A concurrent upload/expiry can shift pages. Never merge partial attempts
// or silently count a duplicate once: retry from page 1 on observed churn.
// The final first-page fence detects changes near the newest entries but
// cannot prove the entire remote inventory was immutable during the crawl.
async function reconcileInventory(fetchPage, {perPage = 100, maxAttempts = MAX_INVENTORY_ATTEMPTS,
  maxRequests = MAX_INVENTORY_REQUESTS, now = Date.now, onDiagnostic = () => {}} = {}) {
  if (!Number.isSafeInteger(perPage) || perPage < 1 || perPage > 100 ||
      !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_INVENTORY_ATTEMPTS ||
      !Number.isSafeInteger(maxRequests) || maxRequests < 2 || maxRequests > MAX_INVENTORY_REQUESTS) {
    throw new Error('Invalid artifact inventory request bounds');
  }
  let requests = 0;
  async function readPage(page, records) {
    if (requests >= maxRequests) throw new Error('Artifact inventory request budget exhausted');
    requests++;
    const response = await fetchPage({page, per_page: perPage});
    const data = response?.data;
    if (!data || !Number.isSafeInteger(data.total_count) || data.total_count < 0 ||
        !Array.isArray(data.artifacts) || data.artifacts.length > perPage) {
      throw new Error('Malformed artifact inventory response');
    }
    let duplicate = false;
    for (const artifact of data.artifacts) {
      const {id} = getRecord(artifact, now());
      if (records.has(id)) {
        if (!isDeepStrictEqual(records.get(id), artifact)) {
          throw new Error('Conflicting duplicate artifact inventory metadata');
        }
        duplicate = true;
      } else {
        records.set(id, artifact);
      }
    }
    return {total: data.total_count, artifacts: data.artifacts, duplicate};
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const records = new Map();
    const first = await readPage(1, records);
    const pages = Math.max(1, Math.ceil(first.total / perPage));
    const expectedLength = page => Math.max(0, Math.min(perPage, first.total - (page - 1) * perPage));
    // Diagnostics deliberately contain only fixed reasons and numeric counts,
    // not artifact names, IDs, metadata, URLs, or response bodies.
    function report(reason, page, result) {
      onDiagnostic({reason,attempt:attempt + 1,page,requests,
        expectedTotal:first.total,observedTotal:result.total,
        expectedLength:expectedLength(page),observedLength:result.artifacts.length,
        uniqueCount:records.size});
    }
    if (first.duplicate || first.artifacts.length !== expectedLength(1)) {
      report(first.duplicate ? 'duplicate-overlap' : 'page-length-mismatch',1,first);
      continue;
    }
    // Remaining pages plus one first-page fence must fit before starting.
    if (pages > maxRequests - requests) {
      report('request-budget-exhausted',1,first);
      throw new Error('Artifact inventory request budget exhausted');
    }

    let unstable = false;
    for (let page = 2; page <= pages; page++) {
      const next = await readPage(page, records);
      if (next.duplicate || next.total !== first.total || next.artifacts.length !== expectedLength(page)) {
        report(next.duplicate ? 'duplicate-overlap' :
          next.total !== first.total ? 'total-count-mismatch' : 'page-length-mismatch',page,next);
        unstable = true;
        break;
      }
    }
    if (unstable) continue;
    if (records.size !== first.total) {
      report('unique-count-mismatch',1,first);
      continue;
    }

    // Every artifact in this re-read is also validated against its earlier
    // metadata. Identical IDs here are expected; order/content/total must
    // agree with the initial first page, and no additional ID is accepted.
    const fence = await readPage(1, records);
    if (fence.total !== first.total || records.size !== first.total ||
        !isDeepStrictEqual(fence.artifacts, first.artifacts)) {
      report(fence.total !== first.total ? 'fence-total-mismatch' : 'fence-content-mismatch',1,fence);
      continue;
    }
    report('complete',1,fence);
    return [...records.values()];
  }
  throw new Error('Artifact inventory remained incomplete or changing after bounded retries');
}

function candidateFor(record, request) {
  if (record.category === 'protected') return null;
  if (record.age_days < Math.max(request.retention, RETENTION_DAYS[record.category])) return null;
  // "expired" retains the former age-based meaning. Large and test scopes
  // are narrower filters, never exceptions to the minimum age.
  if (request.scope === 'large' && record.size_mb <= 100) return null;
  if (request.scope === 'test' && !/test|temp|cache/i.test(record.name)) return null;
  return {
    ...record,
    cleanup_reason: request.scope === 'large' ? 'large' : request.scope === 'test' ? 'test' : 'expired'
  };
}

function buildPlan(artifacts, request, now = Date.now()) {
  if (!Array.isArray(artifacts)) throw new Error('Incomplete artifact inventory');
  const categories = Object.fromEntries(Object.keys(RETENTION_DAYS).map(key => [key, 0]));
  const sizes = {...categories};
  const seen = new Set();
  const candidates = [];
  for (const artifact of artifacts) {
    const record = getRecord(artifact, now);
    if (seen.has(record.id)) throw new Error('Duplicate artifact inventory ID');
    seen.add(record.id);
    categories[record.category]++;
    sizes[record.category] += record.size_mb;
    const candidate = candidateFor(record, request);
    if (candidate) candidates.push(candidate);
  }
  candidates.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id);
  const totalSize = Object.values(sizes).reduce((sum, size) => sum + size, 0);
  const potential = candidates.reduce((sum, item) => sum + item.size_mb, 0);
  const retentionSummary = Object.fromEntries(Object.entries(categories).map(([key, value]) => [key + '_artifacts', value]));
  return {
    request, cleanup_candidates: candidates,
    summary_stats: {total_artifacts: artifacts.length, total_size_gb: totalSize / 1024,
      cleanup_candidates_count: candidates.length, categories, size_by_category_mb: sizes},
    retention_summary: {...retentionSummary, potential_savings_mb: potential}
  };
}

async function executeCleanup({plan, request, eventName, ref, defaultBranch, getArtifact, deleteArtifact, now = Date.now()}) {
  if (!canDelete(request, eventName, ref, defaultBranch)) throw new Error('Live cleanup is not explicitly authorized on the default branch');
  if (!plan || JSON.stringify(plan.request) !== JSON.stringify(request) || !Array.isArray(plan.cleanup_candidates)) {
    throw new Error('Cleanup plan does not match this request');
  }
  const candidates = plan.cleanup_candidates;
  const seen = new Set();
  // Validate the complete input before any destructive call.
  for (const candidate of candidates) {
    if (!candidate || !Number.isSafeInteger(candidate.id) || candidate.id < 1 || seen.has(candidate.id) ||
        !Number.isSafeInteger(candidate.size_in_bytes) || candidate.size_in_bytes < 0 ||
        typeof candidate.name !== 'string' || !candidate.name) throw new Error('Invalid cleanup plan record');
    parseCreationTime(candidate.created_at);
    seen.add(candidate.id);
  }
  const results = {
    attempted: 0, successful: 0, failed: 0, skipped: 0,
    deferred: Math.max(0, candidates.length - MAX_DELETIONS),
    total_size_cleaned_mb: 0, total_size_cleaned_gb: 0, errors: [],
    timestamp: new Date(now).toISOString(), cleanup_scope: request.scope, force_cleanup: true,
    deleted_ids: []
  };
  for (const prior of candidates.slice(0, MAX_DELETIONS)) {
    results.attempted++;
    try {
      const current = getRecord(await getArtifact(prior.id), now);
      if (current.id !== prior.id || current.name !== prior.name || current.created_at !== prior.created_at ||
          current.size_in_bytes !== prior.size_in_bytes || !candidateFor(current, request)) {
        results.skipped++;
        continue;
      }
      await deleteArtifact(current.id);
      results.successful++;
      results.deleted_ids.push(current.id);
      results.total_size_cleaned_mb += current.size_mb;
    } catch (error) {
      if (error?.status === 404) results.skipped++;
      else {
        results.failed++;
        results.errors.push('Artifact ' + prior.id + ': metadata or deletion request failed');
      }
    }
  }
  results.total_size_cleaned_gb = results.total_size_cleaned_mb / 1024;
  return results;
}

// Workflow outputs also feed shell numeric comparisons. Never transport
// exponential notation, which tools such as bc do not interpret as decimal.
function decimal(value) {
  if (!Number.isFinite(value) || value < 0) throw new Error('Invalid numeric artifact metric');
  const str = String(value);
  if (!str.includes('e')) return str;
  const [mantissa, exponentText] = str.split('e');
  const digits = mantissa.replace('.', '');
  const point = (mantissa.includes('.') ? mantissa.indexOf('.') : mantissa.length) + Number(exponentText);
  if (point <= 0) return '0.' + '0'.repeat(-point) + digits;
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length);
  return digits.slice(0, point) + '.' + digits.slice(point);
}

function assessLifecycle(input) {
  const jobStates = Object.fromEntries(['discovery','storage','cleanup','policy'].map(key =>
    [key, ['success','failure','cancelled','skipped'].includes(input[key]) ? input[key] : 'unknown']));
  const count = /^[0-9]+$/;
  const numeric = /^[0-9]+(?:\.[0-9]+)?$/;
  const metricText = [input.total, input.candidates, input.usage, input.warning, input.critical];
  const [total, candidates, usage, warning, critical] = metricText.map(Number);
  const metricsValid = typeof input.total === 'string' && count.test(input.total) &&
    typeof input.candidates === 'string' && count.test(input.candidates) &&
    metricText.slice(2).every(value => typeof value === 'string' && numeric.test(value)) &&
    Number.isSafeInteger(total) && Number.isSafeInteger(candidates) && candidates <= total &&
    [usage, warning, critical].every(Number.isFinite) && warning > 0 && critical >= warning;
  const inventoryValid = jobStates.discovery === 'success' && metricsValid;
  const complete = inventoryValid && jobStates.storage === 'success' && jobStates.policy === 'success' &&
    (input.liveRequested === true ? jobStates.cleanup === 'success' : jobStates.cleanup === 'skipped');
  if (!complete) return {status:'incomplete', inventoryValid, jobStates};
  const status = usage >= critical ? 'critical' : usage >= warning ? 'warning' :
    candidates > MAX_DELETIONS ? 'attention' : 'healthy';
  return {status, inventoryValid, jobStates};
}

function renderLifecycleSummary(input) {
  const assessment = assessLifecycle(input);
  const labels = {incomplete:'Incomplete: one or more required lifecycle operations did not succeed.',
    critical:'Critical: inventory storage usage meets or exceeds the budget.',
    warning:'Warning: inventory storage usage is approaching the budget.',
    attention:'Attention: more cleanup candidates than the per-run deletion cap.',
    healthy:'Inventory and required lifecycle operations completed within configured thresholds.'};
  const icon = {success:'Passed', failure:'Failed', cancelled:'Cancelled', skipped:'Not run', unknown:'Unknown'};
  const metric = key => assessment.inventoryValid ? input[key] : 'Unavailable';
  const identity = typeof input.repository === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.repository) &&
    typeof input.runId === 'string' && /^[0-9]+$/.test(input.runId) ?
    ['**Repository:** ' + input.repository, '**Management run:** https://github.com/' + input.repository + '/actions/runs/' + input.runId, ''] : [];
  const report = [
    '# Artifact Lifecycle Management Summary', '', ...identity, '## Overall status', '',
    '**' + labels[assessment.status] + '**', '', '## Inventory snapshot', '',
    '| Metric | Value |', '|---|---|',
    '| Artifacts | ' + metric('total') + ' |',
    '| Storage usage (GB) | ' + metric('usage') + ' |',
    '| Eligible candidates | ' + metric('candidates') + ' |',
    '| Warning threshold (GB) | ' + metric('warning') + ' |',
    '| Storage budget (GB) | ' + metric('critical') + ' |', '',
    '| Component | Result |', '|---|---|',
    ...Object.entries(assessment.jobStates).map(([key, state]) => '| ' + key + ' | ' + icon[state] + ' |'), '',
    'The metrics describe a boundary-checked inventory before any deletion, not an atomic snapshot. Observed pagination overlap or drift is retried within a fixed request budget; incomplete inventory fails closed. Inspect the retained cleanup report for actual deletions or failures.', '',
    'Named incident/remediation evidence is excluded from janitorial deletion. Security and release evidence has at least a 90-day janitorial retention floor; platform expiry remains governed by the artifact origin.', '',
    'High-storage notifications are report-only. No GitHub issue is published by this workflow.', '',
    assessment.status === 'incomplete' ? 'Review the failed or missing component; do not infer success or authorize further deletion from an incomplete report.' :
      assessment.status === 'critical' || assessment.status === 'warning' ? 'Review the retained plan, identify noncritical artifacts eligible for cleanup, and decide whether to dispatch an explicitly authorized bounded cleanup.' :
      assessment.status === 'attention' ? 'Review the retained plan; candidate count exceeds the bounded live-cleanup batch.' :
      'Continue normal monitoring and preserve retention policies.', ''
  ].join('\n');
  return {status:assessment.status, report};
}

module.exports = {normalizeRequest, canDelete, reconcileInventory, buildPlan, executeCleanup, decimal, assessLifecycle, renderLifecycleSummary, MAX_DELETIONS};
