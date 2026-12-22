// Require absolute end of input, including when the next character is a line terminator.
const ID = /^[A-Za-z][A-Za-z0-9_-]*(?![\s\S])/;

function sourceMap(entries) {
  if (!Array.isArray(entries) || !entries.length) {
    throw new Error('Source traceability: sourceRequirements must be a non-empty catalog. Re-run structure from source Markdown.');
  }
  const map = new Map();
  for (const entry of entries) {
    if (!entry || !Object.hasOwn(entry, 'id') || !Object.hasOwn(entry, 'originalText')
      || typeof entry.id !== 'string' || !ID.test(entry.id)
      || typeof entry.originalText !== 'string' || !entry.originalText.trim() || map.has(entry.id)) {
      throw new Error('Source traceability: invalid or duplicate source catalog entry. Re-run structure from source Markdown.');
    }
    map.set(entry.id, entry.originalText);
  }
  return map;
}

function stepsOf(document, kind, stage) {
  const steps = kind === 'structured' ? document?.steps : document?.basicFlow?.steps;
  if (!Array.isArray(steps) || !steps.length) throw new Error(`${stage}: expected non-empty steps for source traceability.`);
  const result = [...steps];
  if (kind === 'ucs') {
    for (const key of ['alternativeFlows', 'exceptionFlows']) {
      if (document[key] === undefined) continue;
      if (!Array.isArray(document[key])) throw new Error(`${stage}: ${key} must be an array.`);
      for (const flow of document[key]) {
        if (!Array.isArray(flow?.steps) || !flow.steps.length) throw new Error(`${stage}: ${key} flow must contain steps.`);
        result.push(...flow.steps);
      }
    }
  }
  return result;
}

/** The map comes from parser-owned input, never from this model response.
 * Membership cannot detect a wrong-but-valid ID (FR3 echoed for an FR4 step).
 * Nor does membership prove that every source requirement was represented. */
function attachSources(document, map, kind, stage) {
  const steps = stepsOf(document, kind, stage);
  steps.forEach((step, index) => {
    if (!step || typeof step !== 'object' || Array.isArray(step)) throw new Error(`${stage}: invalid step at index ${index}.`);
    // Legacy artifacts remain usable, but a model cannot invent provenance for them.
    if (map === undefined) {
      delete step.sourceRequirementId;
      delete step.sourceText;
      return;
    }
    const id = step.sourceRequirementId;
    if (typeof id !== 'string' || !ID.test(id) || !map.has(id)) {
      const shown = id === undefined ? '<missing>' : JSON.stringify(id).slice(0, 120);
      throw new Error(`${stage}: step ${JSON.stringify(step.stepId ?? index)} has missing, malformed, or unknown sourceRequirementId ${shown}. Echo an ID from the supplied source catalog; re-run from the original Markdown.`);
    }
    step.sourceText = map.get(id);
  });
  if (map === undefined) delete document.sourceRequirements;
  else document.sourceRequirements = [...map].map(([id, originalText]) => ({ id, originalText }));
  return document;
}

// A model response is not a request template. Rebuild the next user message
// from the bundled formal schema, not from arbitrary response properties.
// Source text and the catalog come exclusively from the established map.
const formalSchema = require('../schemas/formal-structure.schema.json');
const Ajv = require('ajv');
const validFormal = new Ajv({ ownProperties: true }).compile(formalSchema);
const stepFields = Object.keys(formalSchema.definitions.structuredStep.properties)
  .filter(name => name !== 'sourceText' && name !== 'sourceRequirementId');

function malformedFormal() {
  throw new Error('Cannot send malformed formal requirements. Check the formal structure and its steps.');
}

function formalRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) malformedFormal();
}

function formalText(value) {
  if (typeof value !== 'string') malformedFormal();
  return value;
}

function formalPromptData(document, map) {
  // First select only supported, own data fields, then validate the precise
  // object that will be transmitted. Unrecognized model metadata must never
  // be handed to the schema validator or forwarded to the next stage.
  formalRecord(document);
  for (const field of formalSchema.required) {
    if (!Object.hasOwn(document, field)) malformedFormal();
  }
  if (!Array.isArray(document.steps)) malformedFormal();
  const steps = document.steps.map(step => {
    formalRecord(step);
    const fields = {};
    for (const field of stepFields) {
      if (!Object.hasOwn(step, field)) continue;
      const value = step[field];
      fields[field] = value === null ? null : formalText(value);
    }
    if (map) {
      if (!Object.hasOwn(step, 'sourceRequirementId') || !map.has(step.sourceRequirementId)) {
        throw new Error('Cannot send a step without a valid source ID.');
      }
      fields.sourceRequirementId = formalText(step.sourceRequirementId);
      fields.sourceText = formalText(map.get(step.sourceRequirementId));
    }
    return fields;
  });
  const data = {
    useCaseId: formalText(document.useCaseId),
    useCaseName: formalText(document.useCaseName),
    steps,
  };
  if (Object.hasOwn(document, 'businessObjects')) {
    if (!Array.isArray(document.businessObjects)) malformedFormal();
    data.businessObjects = document.businessObjects.map(formalText);
  }
  if (map) data.sourceRequirements = Array.from(map, ([id, originalText]) => ({ id, originalText }));
  if (!validFormal(data)) malformedFormal();

  // Keep the surrounding Markdown code fence intact even for literal
  // backticks in a requirement. Decoding the JSON restores the original text.
  const json = JSON.stringify(data, null, 2).replace(/`/g, '\\u0060');
  if (json.length > 2000000) throw new Error('Formal prompt data exceeds the supported size.');
  return json;
}

module.exports = { sourceMap, attachSources, formalPromptData };
