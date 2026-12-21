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
// Explicit preservation duties and the changes a prohibition can forbid. Kept as closed
// lists so ordinary conversation ("don't worry", "never mind") is not extracted.
const PRESERVE_VERBS = 'preserve|retain|maintain|protect|encrypt|persist|store|log(?! (?:in|out|on)\\b)|audit|track|back up|mask|redact|lock|ensure';
const CHANGE_VERBS = 'delete|erase|purge|overwrite|modify|change|alter|edit|share|disclose|transmit|copy|truncate|drop|discard|lose|reset|rename|move|publish|print|email|upload|download|sync|cache|reuse|bypass|override|expire|unlock';
const NOUN_USE = /^\S+(?: \S+)?\s+(?:is|was|are|were|has|had|seems|looks|works|worked|takes|took)\b/i;
const BASE_IMPERATIVE = new RegExp(`^(?:${VERBS})\\b`, 'i');
const BASE_VERB = new RegExp(`^(?:${VERBS})$`, 'i');
const ADDED_IMPERATIVE = new RegExp(`^(?:${PRESERVE_VERBS}|${CHANGE_VERBS})\\b\\s*(.*)$`, 'i');
const IDIOM = /^(?:change the (?:subject|topic)|lose (?:track|sleep|time|hope|heart)|drop (?:it|the (?:subject|topic))|move on|copy that|share (?:your|my) screen|track record)\b/i;
// New verbs and stripped lead-ins also require verb (not noun) use: "Also, export is slow".
// A new-verb command aimed at a person or an unresolved "it/that" is not extracted.
const imperative = (text, leadIn = false) => {
  if (BASE_IMPERATIVE.test(text)) return !(leadIn && NOUN_USE.test(text));
  const added = text.match(ADDED_IMPERATIVE);
  return Boolean(added) && !NOUN_USE.test(text) && !IDIOM.test(text) &&
    !PERSONAL_OBJECT.test(added[1]) && !DEICTIC_OBJECT.test(added[1]);
};
const LEAD_IN = /^(?:(?:please|also|and also|and please|so please)[,]?\s+)+/i;
const REMINDER = /^(?:please\s+)?(?:do not|don't) forget to\s+/i;
const PERSONAL_OBJECT = /^(?:me|us|you|your|my|our|him|her)\b/i;
const DEICTIC_OBJECT = /^(?:it|this|that|these|those|them)\b/i;
const CONDITIONAL = /^(?:(?:only )?(?:if|after|before|when|once|while|until|upon)|unless|provided that|as soon as|in case)\s+[^,]+,\s*(.+)$/i;
const MODAL = /\b(?:shall|must|should|needs? to)\b/i;
const NEGATIVE_COMMAND = new RegExp(`^(?:do not|don't|never|under no circumstances,?(?: should (?:you|we|the \\w+))?)\\s+(?:ever\\s+)?(${VERBS}|${PRESERVE_VERBS}|${CHANGE_VERBS})\\b\\s*(.*)$`, 'i');
const NEGATIVE_REQUIREMENT = /\b(?:must|shall|should)\s+(?:not|never)\b|^no\s+[^,.;]+\s+(?:may|can|shall|must)\b|^no\s+[^,.;]+,\s*please\b|^(?:no one|nobody)\s+(?:may|shall|must|should)\b|\b(?:is|are)\s+(?:not\s+(?:allowed|permitted)|prohibited|forbidden)\b/i;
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
  const clause = normalized.match(CONDITIONAL)?.[1] ?? normalized;
  let action = clause.replace(LEAD_IN, '');
  const leadIn = action !== clause;
  if (EPISTEMIC.test(action)) return EXPLICIT_CUE.test(action) ? 'uncertain' : null;
  if (/\b(conflicts?|not decided)\b/i.test(action)) return 'conflict';
  const reminder = REMINDER.test(action);
  if (reminder) action = action.replace(REMINDER, '');
  const command = reminder ? null : action.match(NEGATIVE_COMMAND);
  // A prohibition aimed at a person in the room is conversation, not a product requirement.
  const added = command && !BASE_VERB.test(command[1]);
  if (added && (PERSONAL_OBJECT.test(command[2]) || IDIOM.test(`${command[1]} ${command[2]}`))) return null;
  if (added && DEICTIC_OBJECT.test(command[2])) return 'uncertain';
  const negative = Boolean(command) || NEGATIVE_REQUIREMENT.test(action);
  const explicit = MODAL.test(action) || imperative(action, leadIn || reminder);
  if ((UNRESOLVED_REFERENCE.test(action) && (explicit || negative)) ||
      (PROPOSED.test(action) && EXPLICIT_CUE.test(action))) return 'uncertain';
  if (negative) return 'negative';
  if (explicit) return 'candidate';
  return null;
}

const STOP = new Set(['a', 'an', 'the', 'any', 'all', 'every', 'each', 'to', 'of', 'for', 'and', 'or', 'be', 'been',
  'is', 'are', 'please', 'also', 'ever', 'always', 'even', 'just', 'still', 'our', 'their', 'its', 'system']);
const stem = word => word.replace(/'s$/u, '').replace(/(?:ing|ed|es|e|s|d)$/u, '');
const terms = text => (text.match(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu) ?? []).map(word => word.toLowerCase()).filter(word => !STOP.has(word));
const PROHIBITED = /\b(?:is|are)\s+(?:not\s+(?:allowed|permitted)|prohibited|forbidden)\b/u;
const MODAL_CLAUSE = /^(.*?)\b(?:must|shall|should|needs? to|has to|have to)\s+(not\s+|never\s+)?(?:always\s+)?(.+)$/u;

// Parse an explicit requirement into a comparable action: who, verb, object terms and
// condition. Opposite polarity of the same action is a possible conflict for review.
function proposition(item) {
  if (item.label !== 'candidate' && item.label !== 'negative') return null;
  let text = item.text.toLowerCase().replace(/\u2019/gu, "'").replace(/[.!]+$/u, '');
  const conditional = text.match(CONDITIONAL);
  const condition = conditional ? terms(text.slice(0, text.length - conditional[1].length)).join(' ') : '';
  text = (conditional?.[1] ?? text).replace(LEAD_IN, '').replace(REMINDER, '');
  let subject = '', polarity = item.label === 'negative' ? 'against' : 'for', action;
  let match;
  if ((match = text.match(/^(\w+ing)\s+(.+?)\s+(?:is|are)\s+(?:not\s+(?:allowed|permitted)|prohibited|forbidden)\b/u))) {
    action = `${match[1]} ${match[2]}`;
  } else if ((match = text.match(/^(.*?)\s*\b(?:is|are)\s+(?:not\s+(?:allowed|permitted)|prohibited|forbidden)\s+(?:to|from)\s+(.+)$/u))) {
    [subject, action] = [match[1], match[2]];
  } else if ((match = text.match(/^(?:no one|nobody)\s+(?:may|can|shall|must|should)\s+(.+)$/u))) {
    action = match[1];
  } else if ((match = text.match(/^no\s+(.+?)\s+(?:may|can|shall|must|should)\s+(.+)$/u))) {
    [subject, action] = [match[1], match[2]];
  } else if ((match = text.match(MODAL_CLAUSE))) {
    [subject, action] = [match[1], match[3]];
  } else if ((match = text.match(/^(?:do not|don't|never|under no circumstances,?(?: should (?:you|we|the \w+))?)\s+(?:ever\s+)?(.+)$/u))) {
    action = match[1];
  } else if (imperative(text)) {
    action = text;
  } else if (PROHIBITED.test(text)) {
    action = text.replace(PROHIBITED, '');
  } else {
    return null;
  }
  // Passive voice moves the acted-on subject into the object: "logs must not be deleted".
  const passive = action.match(/^(?:be|get)\s+(\w+)\s*(.*)$/u);
  const [verb, ...object] = passive ? [passive[1], ...terms(`${subject} ${passive[2]}`)] : terms(action);
  if (!verb) return null;
  if (passive) subject = '';
  return { subject: terms(subject).map(stem).join(' '), verb: stem(verb), object: new Set(object.map(stem)), condition, polarity };
}

function opposed(a, b) {
  if (!a || !b || a.polarity === b.polarity || a.verb !== b.verb) return false;
  if (a.subject && b.subject && a.subject !== b.subject) return false;
  if (a.condition && b.condition && a.condition !== b.condition) return false;
  const [small, large] = a.object.size <= b.object.size ? [a.object, b.object] : [b.object, a.object];
  return [...small].every(word => large.has(word));
}

// Exact normalized duplicates and explicit opposition of the same action are review hints,
// not semantic equivalence. Each candidate links to the first witness of each kind.
function relate(candidates) {
  const statements = new Map(), byVerb = new Map();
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
    const current = proposition(item);
    if (!current) continue;
    const earlier = byVerb.get(current.verb) ?? [];
    const opposite = earlier.find(other => opposed(current, other.proposition));
    if (opposite) {
      item.relations.push({ kind: 'possible-conflict', id: opposite.item.id });
      if (!opposite.item.relations.some(({ kind }) => kind === 'possible-conflict')) {
        opposite.item.relations.push({ kind: 'possible-conflict', id: item.id });
      }
    }
    earlier.push({ item, proposition: current });
    byVerb.set(current.verb, earlier);
  }
}

// Recheck the effective reviewed wording, not just the original candidate.
// Otherwise an edit-and-approve decision can bypass the conflict guard even
// when the replacement leaves the opposing proposition unchanged.
function assertNoApprovedConflict(candidates, reviews) {
  const latest = new Map(reviews.flatMap(batch => batch.decisions.map(row => [row.id, row])));
  const approved = [...candidates.values()].flatMap(item => {
    const decision = latest.get(item.id);
    if (!decision || !['approve', 'edit-and-approve'].includes(decision.action)) return [];
    const edited = decision.action === 'edit-and-approve';
    const effective = edited ? { ...item, text: decision.replacement, label: classify(decision.replacement) } : item;
    const effectiveProposition = proposition(effective);
    const materiallyEdited = edited && !isDeepStrictEqual(proposition(item), effectiveProposition);
    return effectiveProposition ? [{ item, edited: materiallyEdited, proposition: effectiveProposition }] : [];
  });
  const byVerb = new Map();
  for (const row of approved) {
    const earlier = byVerb.get(row.proposition.verb) ?? [];
    const other = earlier.find(candidate => {
      if (!opposed(row.proposition, candidate.proposition)) return false;
      if (!row.edited && !candidate.edited) return true;
      // A reviewed narrower prohibition can coexist with a general positive
      // requirement (e.g. store card numbers, but never store unencrypted
      // card numbers). A same-scope or broader prohibition still conflicts.
      const positive = row.proposition.polarity === 'for' ? row.proposition : candidate.proposition;
      const negative = row.proposition.polarity === 'against' ? row.proposition : candidate.proposition;
      return !(negative.object.size > positive.object.size &&
        [...positive.object].every(word => negative.object.has(word)));
    });
    if (other) {
      throw new Error(`Resolve the possible conflict between ${other.item.id} and ${row.item.id}: approve at most one, ` +
        'or use edit-and-approve to state the reconciled requirement.');
    }
    earlier.push(row);
    byVerb.set(row.proposition.verb, earlier);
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
  assertNoApprovedConflict(candidates, reviews);
  return { ...workset, reviewDigest: reviewDigest(reviews), reviews };
}

function literal(text) {
  return text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/[\\`[\]]/gu, '\\$&');
}

function exportReviewed(workset, bytes) {
  const candidates = verify(workset, bytes);
  const reviews = history(workset, candidates);
  assertNoApprovedConflict(candidates, reviews);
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
