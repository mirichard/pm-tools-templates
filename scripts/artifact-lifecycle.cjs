'use strict';

const DAY = 86400000;
const MIB = 1048576;
const MAX_DELETIONS = 20;
const RETENTION_DAYS = Object.freeze({security: 90, release: 90, performance: 30, quality: 30, build: 14, cache: 14, test: 7, other: 1});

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
  // Retain audit/release evidence for at least the existing documented
  // critical retention window, even if the selected scope is large or test.
  if (/security|sast|codeql|semgrep|checkov|vulnerab|sarif|audit/i.test(name)) return 'security';
  if (/release|deployment|production/i.test(name)) return 'release';
  if (/performance|benchmark/i.test(name)) return 'performance';
  if (/quality|coverage/i.test(name)) return 'quality';
  if (/build/i.test(name)) return 'build';
  if (/cache/i.test(name)) return 'cache';
  if (/test|temp/i.test(name)) return 'test';
  return 'other';
}

function getRecord(artifact, now) {
  if (!artifact || !Number.isSafeInteger(artifact.id) || artifact.id < 1 ||
      !Number.isSafeInteger(artifact.size_in_bytes) || artifact.size_in_bytes < 0 ||
      typeof artifact.name !== 'string' || !artifact.name ||
      typeof artifact.created_at !== 'string' || !Number.isFinite(Date.parse(artifact.created_at))) {
    throw new Error('Invalid artifact metadata; refusing cleanup');
  }
  const age = (now - Date.parse(artifact.created_at)) / DAY;
  if (!Number.isFinite(age) || age < 0) throw new Error('Invalid artifact creation timestamp');
  return {
    id: artifact.id, name: artifact.name, size_in_bytes: artifact.size_in_bytes,
    created_at: artifact.created_at, size_mb: artifact.size_in_bytes / MIB,
    category: categoryFor(artifact.name), age_days: age
  };
}

function candidateFor(record, request) {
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
        typeof candidate.name !== 'string' || !candidate.name || typeof candidate.created_at !== 'string' ||
        !Number.isFinite(Date.parse(candidate.created_at))) throw new Error('Invalid cleanup plan record');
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

module.exports = {normalizeRequest, canDelete, buildPlan, executeCleanup, MAX_DELETIONS};
