/**
 * Provider authority is operator configuration, never model response data.
 * Resolve once per client and keep credential-bearing configuration internal.
 */
const dns = require('node:dns');
const { BlockList, isIP } = require('node:net');

const PROVIDERS = Object.freeze({
  gemini: Object.freeze({ model: 'gemini-2.5-flash', keyEnv: 'GEMINI_API_KEY', origin: 'https://generativelanguage.googleapis.com' }),
  anthropic: Object.freeze({ model: 'claude-sonnet-4-20250514', keyEnv: 'ANTHROPIC_API_KEY', endpoint: 'https://api.anthropic.com/v1/messages', origin: 'https://api.anthropic.com' }),
  openai: Object.freeze({ model: 'gpt-4', keyEnv: 'OPENAI_API_KEY', endpoint: 'https://api.openai.com/v1/chat/completions', origin: 'https://api.openai.com' }),
});
const providerNames = Object.keys(PROVIDERS);
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

function fail(message) {
  const error = new Error(message);
  error.code = 'LLM_PROVIDER_POLICY';
  throw error;
}

function value(env, name) {
  return typeof env[name] === 'string' ? env[name].trim() : '';
}

// Retain the configured provider/model labels even when instantiated for a
// local-only operation. Actual provider use calls resolveProviderPolicy.
function captureProviderSettings(env) {
  const explicit = value(env, 'LLM_PROVIDER').toLowerCase();
  const baseUrl = typeof env.LLM_BASE_URL === 'string' ? env.LLM_BASE_URL : '';
  const credentials = Object.freeze(Object.fromEntries(providerNames.map(name => [name, value(env, PROVIDERS[name].keyEnv)])));
  const genericCredential = value(env, 'LLM_API_KEY');
  const configuredProviders = Object.freeze(providerNames.filter(name => credentials[name]));
  const provider = explicit || (baseUrl && genericCredential ? 'openai' : configuredProviders[0]) || null;
  const model = value(env, 'LLM_MODEL') || (provider && value(env, `${provider.toUpperCase()}_MODEL`))
    || (Object.hasOwn(PROVIDERS, provider) ? PROVIDERS[provider].model : null);
  return Object.freeze({ explicit, provider, model, baseUrl, credentials, genericCredential, configuredProviders });
}

// Ordinary IPv6 and intentionally selected private HTTPS hosts are supported.
// Reject transition addresses at the literal URL and actual socket lookup.
// BlockList compares the parsed address so compressed and dotted spellings
// cannot change its classification.
const transitionNetworks = new BlockList();
for (const [network, prefix] of [
  ['::', 96],             // unspecified and IPv4-compatible (except ::1 below)
  ['::ffff:0:0', 96],     // IPv4-mapped
  ['::ffff:0:0:0', 96],   // IPv4-translated
  ['64:ff9b::', 96], ['64:ff9b:1::', 48], // NAT64
  ['2002::', 16],         // 6to4
  ['2001::', 32],         // Teredo
]) transitionNetworks.addSubnet(network, prefix, 'ipv6');

function transitionAddress(ip) {
  if (isIP(ip) !== 6) return false;
  // Normalize resolver output too, including IPv4 dotted suffixes.
  const canonical = new URL('http://[' + ip + ']/').hostname.slice(1, -1);
  if (canonical === '::1') return false;
  if (transitionNetworks.check(canonical, 'ipv6')) return true;
  const [left, right] = canonical.split('::');
  const before = left ? left.split(':') : [];
  const after = right ? right.split(':') : [];
  const words = [...before, ...Array(8 - before.length - after.length).fill('0'), ...after];
  return ['0', '200'].includes(words[4]) && words[5] === '5efe'; // ISATAP
}

function classifyHost(host) {
  if (host.startsWith('[') && transitionAddress(host.slice(1, -1))) {
    fail('LLM_BASE_URL must not use an IPv6 transition address. Configure the intended direct endpoint.');
  }
  return loopbackHosts.has(host);
}

// This callback supplies the checked result directly to the socket, avoiding
// a separate DNS check followed by an unchecked second lookup.
function providerLookup(hostname, options, callback) {
  const lookupOptions = typeof options === 'number' ? { family: options } : options;
  dns.lookup(hostname, { ...lookupOptions, all: true }, (error, records) => {
    if (error) return callback(error);

    let valid = false;
    try {
      valid = Array.isArray(records) && records.length > 0 && records.every(({ address: ip, family }) =>
        (family === 4 || family === 6) && isIP(ip) === family && !transitionAddress(ip) &&
        (hostname !== 'localhost' || ip === '127.0.0.1' || ip === '::1'));
    } catch {
      // Malformed resolver output is not a usable destination.
    }
    if (!valid) return callback(new Error('Provider address resolution failed the destination policy.'));
    if (lookupOptions?.all) return callback(null, records);
    callback(null, records[0].address, records[0].family);
  });
}

function parseEndpoint(raw) {
  // WHATWG URL deliberately normalizes ambiguous forms. Reject those before
  // normalizing so a surprising spelling cannot acquire trusted authority.
  if (typeof raw !== 'string' || !raw || /[\s\\\u0000-\u001f\u007f]/u.test(raw) || raw.length > 2048) {
    fail('LLM_BASE_URL must be an explicit, unambiguous HTTP(S) URL.');
  }
  const authority = /^https?:\/\/([^/?#]+)/i.exec(raw)?.[1];
  if (!authority || /[@%]/.test(authority)) fail('LLM_BASE_URL must not contain embedded credentials or ambiguous authority.');
  let url;
  try { url = new URL(raw); } catch { fail('LLM_BASE_URL is not a valid HTTP(S) URL.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || raw.includes('#')) {
    fail('LLM_BASE_URL must not contain embedded credentials or fragments.');
  }
  // Reject alternate IPv4 syntax, trailing-dot origins, Unicode authority,
  // and other host rewrites rather than silently trusting the normalized host.
  const hostMatch = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d+)?$/i.exec(authority);
  if (!hostMatch || hostMatch[1].toLowerCase() !== url.hostname || url.hostname.endsWith('.')) {
    fail('LLM_BASE_URL must use a canonical host or IP address.');
  }
  const local = classifyHost(url.hostname);
  if (url.protocol === 'http:' && !local) {
    fail('Remote LLM endpoints require HTTPS; HTTP is permitted only for explicit loopback.');
  }
  // Azure legacy completion endpoints require an API version. Permit only
  // this fixed, public metadata parameter at the Azure OpenAI HTTPS origin.
  if (raw.includes('?')) {
    const parameters = [...url.searchParams.entries()];
    if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.openai\.azure\.com$/i.test(url.hostname)
      || parameters.length !== 1 || parameters[0][0] !== 'api-version'
      || !/^(?:v1|preview|\d{4}-\d{2}-\d{2}(?:-preview)?)$/.test(parameters[0][1])) {
      fail('LLM_BASE_URL must not carry query parameters except Azure OpenAI api-version.');
    }
  }
  return url;
}

function containsCredential(text, keys) {
  return keys.some(key => key && text.includes(key));
}

function resolveProviderPolicy(settings) {
  const { explicit, provider, baseUrl, credentials, genericCredential, configuredProviders } = settings;
  if (!provider) {
    fail('No LLM provider configured. Set one of these in your .env file: GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY or LLM_API_KEY with an explicit LLM_BASE_URL.');
  }
  if (!Object.hasOwn(PROVIDERS, provider)) {
    fail('Select a supported LLM_PROVIDER: gemini, anthropic or openai.');
  }
  if (!explicit && genericCredential && !baseUrl) {
    fail('Generic LLM_API_KEY requires explicit LLM_BASE_URL; select an official LLM_PROVIDER explicitly if that is intended.');
  }
  if (!explicit && configuredProviders.length > 1 && !(baseUrl && genericCredential)) {
    fail('Multiple provider credentials are configured. Select LLM_PROVIDER explicitly.');
  }
  const defaults = PROVIDERS[provider];
  const knownKeys = [...Object.values(credentials), genericCredential].filter(Boolean);
  const model = provider === 'gemini' ? settings.model?.replace(/^models\//, '') : settings.model;
  if (!model || !(provider === 'gemini' ? /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/ : /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,199}$/).test(model)) {
    fail('Configure a valid LLM model identifier without credentials or control characters.');
  }
  if (provider === 'gemini' && baseUrl) {
    fail('Gemini uses the official Google endpoint and does not accept LLM_BASE_URL.');
  }

  const endpoint = provider === 'gemini'
    ? new URL(`${defaults.origin}/v1beta/models/${model}:generateContent`)
    : parseEndpoint(baseUrl || defaults.endpoint);
  const official = endpoint.origin === defaults.origin;
  // An official key must remain confined to its provider's own HTTPS origin.
  // For any alternative origin require the generic credential explicitly tied
  // to LLM_BASE_URL, rather than silently taking a provider-specific key.
  let apiKey;
  if (official) {
    apiKey = credentials[provider] || (baseUrl ? genericCredential : '');
    if (!credentials[provider] && apiKey && providerNames.some(name => name !== provider && credentials[name] === apiKey)) {
      fail('The selected credential belongs to a different configured provider.');
    }
  } else {
    if (!baseUrl || !genericCredential || Object.values(credentials).some(key => key && key === genericCredential)) {
      fail('Custom LLM endpoints require a distinct LLM_API_KEY and explicit LLM_BASE_URL; provider-specific keys cannot be forwarded.');
    }
    apiKey = genericCredential;
  }
  if (!apiKey || !/^[\x21-\x7e]+$/.test(apiKey)) {
    fail('The selected LLM provider requires its configured API credential.');
  }
  const redactions = Object.freeze([...new Set(knownKeys)].sort((a, b) => b.length - a.length));
  // Only the documented public Ollama placeholder can also be ordinary
  // response text. Even short private local credentials remain protected.
  const localPlaceholder = classifyHost(endpoint.hostname) && !official
    && apiKey === genericCredential && apiKey === 'ollama';
  const protectedKeys = Object.freeze(redactions.filter(key => !localPlaceholder || key !== apiKey));
  // A private key, however short, must not occur in model metadata or a URL
  // shown to an operator. Check both the original spelling and normalized
  // spelling, including decoded URL characters. Authentication travels only
  // in request headers.
  if (containsCredential(model, protectedKeys)) {
    fail('Configure a valid LLM model identifier without credentials or control characters.');
  }
  for (const spelling of [baseUrl, endpoint.href]) {
    let decoded;
    try { decoded = decodeURIComponent(spelling); } catch { fail('LLM_BASE_URL contains invalid URL encoding.'); }
    if (containsCredential(spelling, protectedKeys) || containsCredential(decoded, protectedKeys)) {
      fail('LLM endpoint URL must not contain API credentials.');
    }
  }
  return Object.freeze({
    provider, model, destination: endpoint.href, apiKey, redactions,
    echoChecks: protectedKeys,
    lookup: providerLookup,
  });
}

module.exports = { captureProviderSettings, resolveProviderPolicy };
