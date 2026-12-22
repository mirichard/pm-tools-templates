'use strict';

const readline = require('node:readline');

const CONSENT_ENV = 'LLM_ALLOW_PROVIDER_DATA';
const CONSENT_ERROR = 'LLM_CONSENT_REQUIRED';
const PROVIDERS = new Set(['gemini', 'anthropic', 'openai']);

function consentError(message) {
  const error = new Error(message);
  error.code = CONSENT_ERROR;
  return error;
}

// Do not display credentials, input text, model names or operator-supplied
// URL paths. The full validated destination and model are part of the
// authorization identity: switching either requires a new authorization.
function transmissionIdentity({ provider, model, destination } = {}) {
  let endpoint;
  try {
    if (!PROVIDERS.has(provider) || typeof model !== 'string' || !model ||
        typeof destination !== 'string' || !destination ||
        /[\u0000-\u001f\u007f]/u.test(destination)) {
      throw new Error('Invalid transmission identity.');
    }
    endpoint = new URL(destination);
    if (!['https:', 'http:'].includes(endpoint.protocol) ||
        endpoint.username || endpoint.password || endpoint.hash) {
      throw new Error('Invalid transmission identity.');
    }
    // A validated Azure completion URL may include its public API version.
    // No other query is accepted or displayed.
    const parameters = [...endpoint.searchParams];
    if (endpoint.search && !(endpoint.protocol === 'https:' &&
        endpoint.hostname.endsWith('.openai.azure.com') && parameters.length === 1 &&
        parameters[0][0] === 'api-version' &&
        /^(?:v1|preview|\d{4}-\d{2}-\d{2}(?:-preview)?)$/.test(parameters[0][1]))) {
      throw new Error('Invalid transmission identity.');
    }
  } catch {
    throw consentError('Provider transmission authorization requires a validated destination.');
  }
  return {
    key: JSON.stringify([provider, endpoint.href, model]),
    description: `Provider: ${provider}; destination origin: ${endpoint.origin} (endpoint path omitted).`,
  };
}

function promptForApproval({ input, output, message }) {
  return new Promise(resolve => {
    if (input.destroyed || input.readableEnded) {
      resolve(false);
      return;
    }
    let reader;
    let complete = false;
    function finish(approved) {
      if (complete) return;
      complete = true;
      input.removeListener('error', fail);
      if (reader) reader.close();
      resolve(approved === true);
    }
    function fail() { finish(false); }
    try {
      reader = readline.createInterface({ input, output, terminal: true });
      input.once('error', fail);
      reader.once('close', fail);
      reader.once('SIGINT', fail);
      reader.question(message, answer => finish(/^(?:y|yes)$/i.test(answer.trim())));
    } catch {
      finish(false);
    }
  });
}

/**
 * Authorize prompt transmission once per process invocation and exact
 * provider/destination/model. Injected streams and approval callback allow
 * tests to exercise the consent boundary without real input or network.
 */
function createProviderConsent({
  env = process.env,
  input = process.stdin,
  output = process.stderr,
  askForApproval = promptForApproval,
  withInteraction = action => action(),
} = {}) {
  // Take the opt-in snapshot at startup, before an entrypoint loads .env.
  // Later environment mutations (including project .env) cannot grant consent.
  const optedIn = env[CONSENT_ENV] === 'true';
  const decisions = new Map();
  let queue = Promise.resolve();

  async function decide(description) {
    const explanation = description + '\n' +
      'This invocation may send requirement files or their contents, bundled prompts and generated intermediate data. ' +
      'They may contain sensitive information. Confirm the configured provider and its data handling before approving.\n';
    try {
      if (optedIn) {
        return await withInteraction(async () => {
          output.write(explanation + `Explicitly authorized for this invocation by ${CONSENT_ENV}=true.\n`);
          return true;
        }) === true;
      }
      if (input.isTTY !== true || output.isTTY !== true) return false;
      return await withInteraction(async () => {
        output.write(explanation);
        return await askForApproval({
          input, output,
          message: 'Allow this invocation to send prompt data to this destination? [y/N] ',
        }) === true;
      }) === true;
    } catch {
      // Prompt I/O failure or cancellation is not authorization.
      return false;
    }
  }

  return async function authorize(details) {
    const { key, description } = transmissionIdentity(details);
    if (!decisions.has(key)) {
      // Shared promises deduplicate concurrent clients; distinct destinations
      // wait for their own approval rather than competing for terminal input.
      const decision = queue.then(() => decide(description));
      queue = decision.then(() => undefined, () => undefined);
      decisions.set(key, decision);
    }
    if (await decisions.get(key) !== true) {
      throw consentError(
        description + ' Provider data transmission was not authorized. No request for this attempted transmission was sent. ' +
        'Approve interactively or deliberately set LLM_ALLOW_PROVIDER_DATA=true in the invocation environment.'
      );
    }
  };
}

// The CLI may pause its spinner while interacting with stdin. Library users
// and the live evaluation script use the default direct interaction.
let interact = action => action();
function setProviderConsentInteraction(handler) {
  if (typeof handler !== 'function') throw new TypeError('Expected provider consent interaction handler.');
  interact = handler;
}

// Entry points import this module before reading project .env so an
// untrusted project cannot opt itself into sending its data.
const authorizeProviderTransmission = createProviderConsent({
  withInteraction: action => interact(action),
});

module.exports = {
  createProviderConsent,
  authorizeProviderTransmission,
  setProviderConsentInteraction,
};
