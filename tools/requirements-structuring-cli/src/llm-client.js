/**
 * LLM Client
 *
 * Multi-provider LLM wrapper. Supports three provider types:
 *
 *   gemini      — Google Gemini REST API (free tier available)
 *   anthropic   — Anthropic Claude native API
 *   openai      — Any OpenAI-compatible API (OpenAI, Ollama, Together, Groq,
 *                 Azure OpenAI, Mistral, LM Studio, etc.)
 *
 * Provider selection, credential authority and operator consent are checked
 * before any prompt leaves the process. The openai provider also accepts an
 * explicitly configured compatible endpoint and endpoint-specific credential.
 */

const axios = require('axios');
const http = require('node:http');
const https = require('node:https');
const { captureProviderSettings, resolveProviderPolicy } = require('./provider-policy');
const { authorizeProviderTransmission } = require('./provider-consent');
const { randomBytes } = require('node:crypto');
const path = require('path');
const nativeFs = require('node:fs');
const { readNFRData } = require('./nfr-data-input');
const { validateStructuredResponse, buildSafeOutputPath, buildContainedChildPath, safeWriteJSON } = require('./security');

// Reject redirected package data and verify the identity of the descriptor
// that will actually be read. The file and stat callbacks have fixed paths.
function readVerifiedPrompt(statFile, readFile) {
  const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
  const regular = stat => stat.isFile() && stat.nlink === 1;
  const dir = nativeFs.lstatSync(path.join(__dirname, '..', 'prompts'));
  const verifyDirectory = () => {
    const current = nativeFs.lstatSync(path.join(__dirname, '..', 'prompts'));
    if (!current.isDirectory() || !same(dir, current) ||
        nativeFs.realpathSync(path.join(__dirname, '..', 'prompts')) !== path.join(__dirname, '..', 'prompts')) {
      throw new Error('Prompt template directory changed or is redirected.');
    }
  };
  if (!dir.isDirectory()) throw new Error('Expected a real prompt directory.');
  verifyDirectory();
  const expected = statFile();
  if (!regular(expected)) throw new Error('Expected a regular single-link prompt file.');
  verifyDirectory();
  return readFile(opened => {
    const current = statFile();
    if (!regular(opened) || !regular(current) || !same(expected, opened) || !same(current, opened)) {
      throw new Error('Prompt template changed while being opened.');
    }
    verifyDirectory();
  });
}

// Never pass remote bodies, response headers, exception strings, or axios
// configuration into diagnostics: a hostile provider can echo any credential
// or confidential requirement even in an innocuous-looking error field.
function providerRequestError(label, error) {
  const status = error?.response?.status;
  const message = Number.isInteger(status) && status >= 100 && status <= 599
    ? `${label} API error (${status}). Check the provider configuration or service status.`
    : `${label} API request failed or returned invalid text. Check the provider configuration or service status.`;
  const failure = new Error(message);
  failure.code = 'LLM_PROVIDER_REQUEST';
  return failure;
}

function textResponse(value) {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error('Invalid provider response text.');
  return value;
}

// Reject a provider response containing any known credential before it can
// reach terminal reports or generated outputs. Recheck decoded JSON strings
// and property names because an escaped credential might evade raw matching.
function rejectCredentialEcho(value, keys) {
  const stack = [value];
  while (stack.length) {
    const current = stack.pop();
    if (typeof current === 'string' && keys.some(secret => current.includes(secret))) {
      const error = new Error('Provider response contains a configured credential and was rejected.');
      error.code = 'LLM_PROVIDER_REQUEST';
      throw error;
    }
    if (current && typeof current === 'object') {
      for (const [key, entry] of Object.entries(current)) stack.push(key, entry);
    }
  }
}

// Set every network boundary explicitly. The native HTTP adapter does not
// follow redirects at maxRedirects:0. Avoid implicit environment proxy routing
// and require normal TLS certificate validation even if the process has a
// permissive global TLS setting.
function requestOptions(policy, headers, timeout) {
  return {
    adapter: 'http',
    headers: { ...headers, 'Content-Type': 'application/json' },
    maxRedirects: 0,
    proxy: false,
    httpAgent: new http.Agent(),
    httpsAgent: new https.Agent({ rejectUnauthorized: true }),
    ...(policy.lookup ? { lookup: policy.lookup } : {}),
    timeout,
  };
}

class LLMClient {
  #settings;
  #policy;

  constructor() {
    this.#settings = captureProviderSettings(process.env);
    // Labels are retained for existing local reports; only the private,
    // immutable policy governs authenticated network requests.
    this.provider = this.#settings.provider;
    this.model = this.#settings.model;

    // ── Generation params
    this.maxTokens = parseInt(process.env.LLM_MAX_TOKENS || '16384', 10);
    this.temperatureStructure = parseFloat(process.env.LLM_TEMPERATURE_STRUCTURE || '0.2');
    this.temperatureCreative = parseFloat(process.env.LLM_TEMPERATURE_CREATIVE || '0.5');
    this.timeout = parseInt(process.env.LLM_TIMEOUT || '120000', 10);

    // ── Tracing
    this.saveTraces = process.env.SAVE_LLM_TRACES === 'true';
    this.traceDir = process.env.LLM_TRACE_DIR || './traces';
  }

  /** Validate the configured provider without initiating a network request. */
  validate() {
    if (!this.#policy) this.#policy = resolveProviderPolicy(this.#settings);
  }

  /** Authorize the exact resolved destination before any prompt transmission. */
  async authorizeTransmission() {
    this.validate();
    const { provider, model, destination } = this.#policy;
    await authorizeProviderTransmission({ provider, model, destination });
  }

  /**
   * Load a prompt template from the prompts/ directory
   * @param {string} promptName - Name of a bundled template (e.g., '01-structure-requirements.md')
   * @returns {string} The prompt template content
   */
  async loadPrompt(promptName) {
    // The caller chooses a shipped template, not a filesystem path.
    // Every supported name has a fixed package-local file.
    switch (promptName) {
      case '00-detect-ambiguity.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '00-detect-ambiguity.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '00-detect-ambiguity.md'), verify)
        );
      case '01-structure-requirements.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '01-structure-requirements.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '01-structure-requirements.md'), verify)
        );
      case '02-correct-business-objects.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '02-correct-business-objects.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '02-correct-business-objects.md'), verify)
        );
      case '03-generate-ucs-template.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '03-generate-ucs-template.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '03-generate-ucs-template.md'), verify)
        );
      case '04-identify-gaps.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '04-identify-gaps.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '04-identify-gaps.md'), verify)
        );
      case '05-suggest-test-cases.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '05-suggest-test-cases.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '05-suggest-test-cases.md'), verify)
        );
      case '06-discover-implicit-reqs.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '06-discover-implicit-reqs.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '06-discover-implicit-reqs.md'), verify)
        );
      case '07-refine-from-feedback.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '07-refine-from-feedback.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '07-refine-from-feedback.md'), verify)
        );
      case '08-classify-quality-attributes-v1.md':
        return readVerifiedPrompt(
          () => nativeFs.lstatSync(path.join(__dirname, '..', 'prompts', '08-classify-quality-attributes-v1.md')),
          verify => readNFRData(path.join(__dirname, '..', 'prompts', '08-classify-quality-attributes-v1.md'), verify)
        );
      default: throw new Error('Unknown bundled prompt template.');
    }
  }

  /**
   * Send a chat completion request to the configured LLM provider
   * @param {object} options
   * @param {string} options.systemPrompt - System message content
   * @param {string} options.userPrompt - User message content
   * @param {string} [options.mode='structure'] - 'structure' (low temp) or 'creative' (higher temp)
   * @returns {string} The assistant's response content
   */
  async chat({ systemPrompt, userPrompt, mode = 'structure' }) {
    await this.authorizeTransmission();
    const policy = this.#policy;

    const temperature = mode === 'creative'
      ? this.temperatureCreative
      : this.temperatureStructure;

    let content;
    switch (policy.provider) {
      case 'gemini':
        content = await this.#chatGemini(policy, { systemPrompt, userPrompt, temperature });
        break;
      case 'anthropic':
        content = await this.#chatAnthropic(policy, { systemPrompt, userPrompt, temperature });
        break;
      case 'openai':
        content = await this.#chatOpenAI(policy, { systemPrompt, userPrompt, temperature });
    }

    rejectCredentialEcho(content, policy.echoChecks);
    if (this.saveTraces) {
      await this._saveTrace(
        [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }], policy
      );
    }

    return content;
  }

  // ─── Google Gemini (v1beta REST; same request shape as the former SDK) ──
  async #chatGemini(policy, { systemPrompt, userPrompt, temperature }) {
    try {
      const response = await axios.post(
        policy.destination,
        {
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          systemInstruction: { role: 'system', parts: [{ text: systemPrompt }] },
          generationConfig: { temperature, maxOutputTokens: this.maxTokens },
        },
        requestOptions(policy, { 'x-goog-api-key': policy.apiKey }, this.timeout)
      );
      const candidate = response.data?.candidates?.[0];
      if (candidate?.finishReason && !['STOP', 'MAX_TOKENS'].includes(candidate.finishReason)) {
        throw new Error('Provider returned blocked or unsupported completion.');
      }
      const parts = candidate?.content?.parts;
      if (!Array.isArray(parts) || parts.some(part => !part || (Object.hasOwn(part, 'text') && typeof part.text !== 'string'))) {
        throw new Error('Invalid provider response parts.');
      }
      return textResponse(parts.filter(part => !part.thought && typeof part.text === 'string').map(part => part.text).join(''));
    } catch (error) {
      throw providerRequestError('Gemini', error);
    }
  }

  // ─── Anthropic Claude (native API) ─────────────────────────────────────
  async #chatAnthropic(policy, { systemPrompt, userPrompt, temperature }) {
    try {
      const response = await axios.post(
        policy.destination,
        {
          model: policy.model,
          max_tokens: this.maxTokens,
          temperature,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        },
        requestOptions(policy, {
          'x-api-key': policy.apiKey,
          'anthropic-version': '2023-06-01',
        }, this.timeout)
      );
      return textResponse(response.data?.content?.[0]?.text);
    } catch (error) {
      throw providerRequestError('Anthropic', error);
    }
  }

  // ─── OpenAI-compatible (OpenAI, Ollama, Together, Groq, etc.) ──────────
  async #chatOpenAI(policy, { systemPrompt, userPrompt, temperature }) {
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];

    try {
      const response = await axios.post(
        policy.destination,
        { model: policy.model, messages, temperature, max_tokens: this.maxTokens },
        requestOptions(policy, { Authorization: `Bearer ${policy.apiKey}` }, this.timeout)
      );
      return textResponse(response.data?.choices?.[0]?.message?.content);
    } catch (error) {
      throw providerRequestError('LLM', error);
    }
  }

  /**
   * Send a chat request and parse the response as JSON
   * @param {object} options - Same as chat()
   * @returns {object} Parsed JSON from the response
   */
  async chatJSON(options = {}) {
    const raw = await this.chat(options);
    const expectedRoot = options.expectedRoot || 'object';

    let parsed;
    try {
      parsed = validateStructuredResponse(raw, {
        expectedRoot,
        requiredKeys: Array.isArray(options.requiredKeys) ? options.requiredKeys : [],
      });
    } catch {
      // JSON.parse and validation diagnostics can contain fragments of
      // arbitrary provider responses. Report the validation failure only.
      const error = new Error('Failed to parse validated LLM response as JSON.');
      error.code = 'LLM_PROVIDER_REQUEST';
      throw error;
    }
    if (#policy in this && this.#policy) rejectCredentialEcho(parsed, this.#policy.echoChecks);
    return parsed;
  }

  /**
   * Save prompt/response traces for debugging
   */
  async _saveTrace(messages, policy) {
    const safeTraceDir = buildSafeOutputPath(this.traceDir);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const nonce = randomBytes(16).toString('hex');
    const trace = {
      timestamp: new Date().toISOString(),
      provider: policy?.provider || this.provider,
      model: policy?.model || this.model,
      messages: messages.map(({ role, content }) => ({
        role,
        // Tracing is opt-in but still must never duplicate configured secrets.
        content: (policy?.redactions || []).reduce((text, secret) => text.split(secret).join('[REDACTED]'), content),
      })),
      response: '[REDACTED_REMOTE_RESPONSE]',
    };
    const tracePath = buildContainedChildPath(safeTraceDir, `trace-${timestamp}-${nonce}.json`);
    // Traces retain user prompts. The generated-output writer verifies the
    // directory before creating anything and only creates a new owner-only file.
    await safeWriteJSON(tracePath, trace, { spaces: 2, rootDir: safeTraceDir, privateFile: true, exclusive: true });
  }
}

module.exports = LLMClient;
