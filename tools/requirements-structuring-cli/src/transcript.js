const { createHash } = require('node:crypto');
const { isDeepStrictEqual, TextDecoder } = require('node:util');

const MAX_SOURCE = 1024 * 1024;
const MAX_TURNS = 5000;
const MAX_TURN = 4096;
const MAX_REVIEWS = 20;
const FLOWS = ['Basic Flow', 'Alternative Flows', 'Exception Flows'];
const ACTIONS = new Set(['approve', 'edit-and-approve', 'reject', 'needs-context']);
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]/u;
const VERBS = 'show|display|export|include|exclude|notify|list|send|require|allow|record|keep|remove|block|support|provide|limit|accept|reject|refuse|save|return|enable|disable|validate|release|open|close|queue|archive|cancel|generate';
const IMPERATIVE = new RegExp(`^(?:${VERBS})\\b`, 'i');
const CONDITIONAL = /^(?:(?:only )?(?:if|after|before|when|once|while|until|upon)|unless|provided that|as soon as|in case)\s+[^,]+,\s*(.+)$/i;
const MODAL = /\b(?:shall|must|should|needs? to)\b/i;
const NEGATIVE_COMMAND = new RegExp(`^(?:do not|don't|never)\\s+(?:${VERBS})\\b`, 'i');
const NEGATIVE_REQUIREMENT = /\b(?:must|shall|should)\s+(?:not|never)\b|^no\s+[^,.;]+\s+(?:may|can|shall|must)\b|^no\s+[^,.;]+,\s*please\b/i;
const EPISTEMIC = /\b(?:(?:do not|don't|does not|doesn't|cannot|can't|did not|didn't)\s+(?:know|tell|remember|confirm|say|think|believe)|not\s+(?:sure|certain|clear)|unclear|uncertain)\b/i;
const PROPOSED = /\b(?:maybe|perhaps|could (?:we|you|the|it|they))\b/i;
const UNRESOLVED_REFERENCE = /^(?:it|they|this|that)\s/i;
const EXPLICIT_CUE = new RegExp(`\\b(?:${VERBS}|required|mandatory|requirement|shall|must|should|need(?:s|ed)?)\\b`, 'i');

const reviewDigest = batches => createHash('sha256').update(JSON.stringify(batches)).digest('hex');

function decode(bytes, label) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`${label} must be valid UTF-8.`);
  }
}

function parseTurns(bytes) {
  if (bytes.length > MAX_SOURCE) throw new Error('Transcript exceeds 1 MiB.');
  const contents = decode(bytes, 'Transcript');
  if (CONTROLS.test(contents) || /\r(?!\n)/u.test(contents)) {
    throw new Error('Transcript contains binary/control characters or unsupported line endings.');
  }
  const turns = [];
  let offset = 0;
  for (const [index, rawLine] of contents.split('\n').entries()) {
    const raw = rawLine.replace(/\r$/u, '');
    const lineStart = offset;
    offset += Buffer.byteLength(rawLine) + 1;
    const bom = index === 0 && raw.startsWith('\uFEFF') ? 1 : 0;
    const line = raw.slice(bom);
    if (!line.trim()) continue;
    const lineNumber = index + 1;
    const previous = turns.at(-1);
    if (/^[ \t]/u.test(line) && previous?.endLine === index) {
      previous.endLine = lineNumber;
      previous.endByte = lineStart + Buffer.byteLength(raw);
      if (previous.endByte - previous.turnStart > MAX_TURN) throw new Error(`Turn at line ${previous.startLine} exceeds 4 KiB.`);
      continue;
    }

    const time = line.match(/^\[(\d{2}):(\d{2}):(\d{2})\][ \t]+/u);
    if (time && (+time[2] >= 60 || +time[3] >= 60)) throw new Error(`Invalid timestamp on line ${lineNumber}.`);
    const afterTime = line.slice(time?.[0].length || 0);
    const speaker = afterTime.match(/^([\p{L}\p{N}][\p{L}\p{N} .'_-]{0,59}):[ \t]+/u);
    const prefix = bom + (time?.[0].length || 0) + (speaker?.[0].length || 0);
    if (!raw.slice(prefix).trim()) throw new Error(`Missing utterance on line ${lineNumber}.`);
    if (Buffer.byteLength(raw.slice(bom)) > MAX_TURN) throw new Error(`Turn at line ${lineNumber} exceeds 4 KiB.`);
    if (turns.length === MAX_TURNS) throw new Error('Transcript exceeds 5,000 turns.');
    turns.push({
      id: `T${String(turns.length + 1).padStart(4, '0')}`,
      speaker: speaker ? speaker[1].trim() : null,
      timestamp: time ? time.slice(1).join(':') : null,
      startLine: lineNumber,
      endLine: lineNumber,
      startByte: lineStart + Buffer.byteLength(raw.slice(0, prefix)),
      endByte: lineStart + Buffer.byteLength(raw),
      turnStart: lineStart,
    });
  }
  if (!turns.length) throw new Error('Transcript has no utterances.');
  return turns.map(({ turnStart, ...turn }) => ({
    ...turn, quote: bytes.subarray(turn.startByte, turn.endByte).toString('utf8'),
  }));
}

function classify(text) {
  if (text.endsWith('?')) return null;
  // Classify the action, not the condition; the candidate and anchor keep both.
  const normalized = text.replace(/\u2019/g, "'");
  const action = normalized.match(CONDITIONAL)?.[1] ?? normalized;
  if (EPISTEMIC.test(action)) return EXPLICIT_CUE.test(action) ? 'uncertain' : null;
  if (/\b(conflicts?|not decided)\b/i.test(action)) return 'conflict';
  const negative = NEGATIVE_COMMAND.test(action) || NEGATIVE_REQUIREMENT.test(action);
  const explicit = MODAL.test(action) || IMPERATIVE.test(action);
  if ((UNRESOLVED_REFERENCE.test(action) && (explicit || negative)) ||
      (PROPOSED.test(action) && EXPLICIT_CUE.test(action))) return 'uncertain';
  if (negative) return 'negative';
  if (explicit) return 'candidate';
  return null;
}

// Exact normalized duplicates and explicit same-action opposition are review hints,
// not semantic equivalence. Index the first witness for each key, not every pair.
function relate(candidates) {
  const statements = new Map(), actions = new Map();
  for (const item of candidates) {
    const normalized = item.text.toLowerCase().replace(/[.!]+$/u, '');
    const duplicate = statements.get(normalized);
    if (duplicate) {
      if (!duplicate.relations.some(({ kind }) => kind === 'possible-duplicate')) {
        duplicate.relations.push({ kind: 'possible-duplicate', id: item.id });
      }
      item.relations.push({ kind: 'possible-duplicate', id: duplicate.id });
    } else {
      statements.set(normalized, item);
    }
    if (item.label !== 'candidate' && item.label !== 'negative') continue;
    const clause = normalized.match(/^(.*?)\b(?:must|shall|should|needs? to)\s+(?:(?:not|never)\s+)?(.+)$/u);
    const action = clause?.[2] ?? normalized.replace(/^(?:do not |don't |never )/u, '');
    if (!IMPERATIVE.test(action)) continue;
    const key = `${clause?.[1].trim() ?? ''}:${action}`;
    const polarity = item.label === 'negative' ? 'against' : 'for';
    const group = actions.get(key) ?? {};
    group[polarity] ??= item;
    actions.set(key, group);
    const opposite = group[polarity === 'for' ? 'against' : 'for'];
    if (opposite) {
      item.relations.push({ kind: 'possible-conflict', id: opposite.id });
      if (!opposite.relations.some(({ kind }) => kind === 'possible-conflict')) {
        opposite.relations.push({ kind: 'possible-conflict', id: item.id });
      }
    }
  }
}

function prepare(bytes) {
  const turns = parseTurns(bytes);
  const candidates = turns.flatMap(turn => {
    const text = turn.quote.replace(/\s+/gu, ' ').trim();
    const label = classify(text);
    return label ? [{ id: `FR-${turn.id.slice(1)}`, text, label, anchors: [turn.id], relations: [] }] : [];
  });
  relate(candidates);
  return {
    schemaVersion: 1,
    source: { sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.length },
    turns, candidates, reviewDigest: reviewDigest([]), reviews: [],
  };
}

function asObject(value, fields, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.includes(key))) {
    throw new Error(`${label} contains unexpected fields or is not an object.`);
  }
  return value;
}

function singleLine(text, label) {
  if (typeof text !== 'string' || !text.trim() || /[\t\r\n]/u.test(text) || CONTROLS.test(text) || Buffer.byteLength(text) > MAX_TURN) {
    throw new Error(`${label} must contain one nonempty plain-text line of at most 4 KiB.`);
  }
  return text.trim();
}

function reviewMetadata(value) {
  asObject(value, ['useCaseId', 'useCaseName', 'actors'], 'Use-case metadata');
  const useCaseId = singleLine(value.useCaseId, 'Use-case ID');
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(useCaseId)) throw new Error('Use-case ID must be an identifier, e.g. UC-01.');
  if (!Array.isArray(value.actors) || value.actors.length < 1 || value.actors.length > 50) {
    throw new Error('Supply 1–50 explicitly reviewed actors; do not infer missing actors.');
  }
  return { useCaseId, useCaseName: singleLine(value.useCaseName, 'Use-case name'), actors: value.actors.map(actor => singleLine(actor, 'Actor')) };
}

function normalizeReview(batch, sourceDigest, version, baseReviewDigest, candidates) {
  asObject(batch, ['sourceDigest', 'reviewVersion', 'baseReviewDigest', 'metadata', 'decisions'], 'Review');
  if (batch.sourceDigest !== sourceDigest || batch.reviewVersion !== version || batch.baseReviewDigest !== baseReviewDigest) {
    throw new Error('Review revision differs from this source or workset; review the current revision.');
  }
  if (!Array.isArray(batch.decisions) || !batch.decisions.length || batch.decisions.length > candidates.size) {
    throw new Error('Supply one or more review decisions for known candidates.');
  }
  const seen = new Set();
  const decisions = batch.decisions.map(row => {
    asObject(row, ['id', 'action', 'flow', 'replacement', 'note'], 'Candidate decision');
    const candidate = candidates.get(row.id);
    if (!candidate || seen.has(row.id)) throw new Error('Unknown or duplicate candidate ID in review.');
    seen.add(row.id);
    if (!ACTIONS.has(row.action)) throw new Error(`Invalid review action for ${row.id}.`);
    const accepted = row.action === 'approve' || row.action === 'edit-and-approve';
    const note = row.note === undefined ? undefined : singleLine(row.note, 'Review note');
    if (accepted && !FLOWS.includes(row.flow)) throw new Error(`Select a supported flow for ${row.id}.`);
    if (accepted && (candidate.relations.length || ['uncertain', 'conflict'].includes(candidate.label)) && !note) {
      throw new Error(`Explain the uncertainty or related evidence before approving ${row.id}.`);
    }
    if (!accepted && row.flow !== undefined) throw new Error(`Remove the flow from the unapproved decision ${row.id}.`);
    if (row.action !== 'edit-and-approve' && row.replacement !== undefined) throw new Error(`Unexpected replacement for ${row.id}.`);
    const replacement = row.action === 'edit-and-approve' ? singleLine(row.replacement, 'Edited requirement') : undefined;
    return {
      id: row.id, action: row.action,
      ...(accepted ? { flow: row.flow } : {}),
      ...(replacement === undefined ? {} : { replacement }),
      ...(note === undefined ? {} : { note }),
    };
  });
  return { sourceDigest, reviewVersion: version, baseReviewDigest, metadata: reviewMetadata(batch.metadata), decisions };
}

function verify(workset, bytes) {
  asObject(workset, ['schemaVersion', 'source', 'turns', 'candidates', 'reviewDigest', 'reviews'], 'Workset');
  const initial = prepare(bytes);
  if (!isDeepStrictEqual(workset.source, initial.source)) throw new Error('Transcript revision changed. Prepare and review it again.');
  if (workset.schemaVersion !== 1 || !isDeepStrictEqual(workset.turns, initial.turns) ||
      !isDeepStrictEqual(workset.candidates, initial.candidates)) {
    throw new Error('Workset evidence differs from the original transcript; prepare a new workset.');
  }
  if (!Array.isArray(workset.reviews) || workset.reviews.length > MAX_REVIEWS) throw new Error('Unsupported review history.');
  return new Map(initial.candidates.map(item => [item.id, item]));
}

function history(workset, candidates) {
  const reviews = [];
  for (const batch of workset.reviews) {
    reviews.push(normalizeReview(batch, workset.source.sha256, reviews.length, reviewDigest(reviews), candidates));
  }
  if (reviewDigest(reviews) !== workset.reviewDigest) throw new Error('Review history was modified; use the last valid workset.');
  return reviews;
}

function review(workset, bytes, batch) {
  const candidates = verify(workset, bytes);
  const reviews = history(workset, candidates);
  if (reviews.length === MAX_REVIEWS) throw new Error('Review limit reached; prepare a separate workset.');
  reviews.push(normalizeReview(batch, workset.source.sha256, reviews.length, workset.reviewDigest, candidates));
  return { ...workset, reviewDigest: reviewDigest(reviews), reviews };
}

function literal(text) {
  return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/[\\`[\]]/gu, '\\$&');
}

function exportReviewed(workset, bytes) {
  const candidates = verify(workset, bytes);
  const reviews = history(workset, candidates);
  const latest = new Map(reviews.flatMap(batch => batch.decisions.map(row => [row.id, row])));
  const approved = [...candidates.values()].flatMap(candidate => {
    const decision = latest.get(candidate.id);
    if (decision?.action !== 'approve' && decision?.action !== 'edit-and-approve') return [];
    return [{ candidate, decision, text: decision.replacement ?? candidate.text }];
  });
  if (!approved.length) throw new Error('Nothing to export. Review and approve requirements first.');
  const { useCaseId, useCaseName, actors } = reviews.at(-1).metadata;
  const markdown = [
    '## Use Case ID', useCaseId, '## Use Case Name', literal(useCaseName),
    '## Actors', ...actors.map(actor => `- ${literal(actor)}`),
    '## Preconditions',
    ...FLOWS.flatMap(flow => [`## ${flow}`, ...approved.filter(({ decision }) => decision.flow === flow)
      .map(({ candidate, text }) => `- ${candidate.id}: ${literal(text)}`)]),
    '## Postconditions', '## Business Objects', '## Related Use Cases', '',
  ].join('\n');
  const turns = new Map(workset.turns.map(turn => [turn.id, turn]));
  const exportedIds = new Set(approved.map(({ candidate }) => candidate.id));
  const evidence = {
    schemaVersion: 1, source: workset.source, reviewVersion: reviews.length, reviewDigest: workset.reviewDigest,
    requirements: approved.map(({ candidate, decision, text }) => ({
      id: candidate.id, original: candidate.text, text, flow: decision.flow,
      anchors: candidate.anchors.map(id => turns.get(id)), relations: candidate.relations,
    })),
    reviews: reviews.flatMap(batch => {
      const decisions = batch.decisions.filter(row => exportedIds.has(row.id));
      return decisions.length ? [{ reviewVersion: batch.reviewVersion, metadata: batch.metadata, decisions }] : [];
    }),
  };
  return { markdown, evidence };
}

module.exports = { prepare, review, exportReviewed, decode, MAX_SOURCE };
