const nativeFs = require('fs');
const path = require('path');

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const ANSI_ESCAPE_RE = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const CONTROL_RE = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;

function sanitizeTerminalValue(value) {
  if (value === null || value === undefined) return '';

  let text = String(value);
  text = text.replace(ANSI_ESCAPE_RE, '');
  text = text.replace(CONTROL_RE, ' ');
  text = text.replace(/\r\n|\r|\n/g, ' ');
  return text;
}

function stripJsonFences(raw) {
  if (typeof raw !== 'string') return raw;

  const fenced = raw.match(/```(?:json)?\s*\n([\s\S]*?)(?:\n```|$)/);
  if (fenced) {
    return fenced[1].trim();
  }

  const openFence = raw.match(/```(?:json)?\s*\n([\s\S]+)/);
  return openFence ? openFence[1].trim() : raw.trim();
}

function validateStructuredResponse(raw, options = {}) {
  const {
    expectedRoot = 'object',
    requiredKeys = [],
    maxDepth = 12,
    maxStringLength = 200000,
    maxArrayLength = 500,
    maxObjectKeys = 200,
    maxTotalLength = 2000000,
  } = options;

  if (raw === null || raw === undefined) {
    throw new Error('Response payload is empty.');
  }

  // Enforce a bound on the provider envelope before scanning for fences.
  // Permit small formatting overhead without changing the JSON payload limit.
  if (typeof raw !== 'string') throw new Error('Remote response must be text.');
  if (raw.length > maxTotalLength + 4096) {
    throw new Error('Remote response envelope exceeds supported size.');
  }
  const jsonString = stripJsonFences(raw);
  if (!jsonString) {
    throw new Error('No JSON content found in the remote response.');
  }
  if (jsonString.length > maxTotalLength) {
    throw new Error(`Remote response too large (${jsonString.length} bytes).`);
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch (error) {
    throw new Error(`Invalid JSON from provider: ${error.message}`);
  }

  if (expectedRoot === 'object' && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))) {
    throw new Error(`Expected a JSON object but got ${Array.isArray(parsed) ? 'array' : typeof parsed}.`);
  }
  if (expectedRoot === 'array' && !Array.isArray(parsed)) {
    throw new Error(`Expected a JSON array but got ${typeof parsed}.`);
  }

  const dangerousKeyPattern = /(?:^|[,{\s])"(?:__proto__|prototype|constructor)"\s*:/;
  if (dangerousKeyPattern.test(jsonString)) {
    throw new Error('Response contains prohibited key: __proto__/prototype/constructor');
  }

  const seen = new Set();
  function visit(value, depth) {
    if (depth > maxDepth) {
      throw new Error(`Nested response exceeds maximum allowed depth (${maxDepth}).`);
    }

    if (value === null || value === undefined) return;

    if (typeof value === 'string') {
      if (value.length > maxStringLength) {
        throw new Error(`String field exceeds maximum length (${maxStringLength}).`);
      }
      return;
    }

    if (typeof value === 'number' || typeof value === 'boolean') return;

    if (Array.isArray(value)) {
      if (value.length > maxArrayLength) {
        throw new Error(`Array exceeds maximum length (${maxArrayLength}).`);
      }
      value.forEach((entry) => visit(entry, depth + 1));
      return;
    }

    if (typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length > maxObjectKeys) {
        throw new Error(`Object exceeds maximum key count (${maxObjectKeys}).`);
      }

      for (const key of keys) {
        if (DANGEROUS_KEYS.has(key)) {
          throw new Error(`Response contains prohibited key: ${key}`);
        }
        if (typeof key === 'string' && key.length > 200) {
          throw new Error('Response key exceeds supported length.');
        }
        const child = value[key];
        if (seen.has(child)) {
          continue;
        }
        if (typeof child === 'object' && child !== null) {
          seen.add(child);
        }
        visit(child, depth + 1);
      }
    }
  }

  visit(parsed, 0);

  if (expectedRoot === 'object' && requiredKeys.length > 0) {
    for (const key of requiredKeys) {
      if (!(key in parsed)) {
        throw new Error(`Response missing required field: ${key}`);
      }
    }
  }

  return parsed;
}

// An operator may deliberately select an absolute or relative output location;
// validate the path syntax without pretending the current working directory is
// a universal containment boundary. Generated children have a separate leaf
// contract below.
function sanitizeOutputPathInput(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath) {
    throw new Error('Output path must be a non-empty string.');
  }
  if (targetPath.includes('\0')) {
    throw new Error('Output path cannot contain null bytes.');
  }
  return targetPath;
}

function buildSafeOutputPath(targetPath) {
  return path.resolve(sanitizeOutputPathInput(targetPath));
}

function sanitizeGeneratedFilename(childName) {
  if (typeof childName !== 'string' || !childName ||
      /[\\/:*?"<>|\x00-\x1f]/.test(childName) || /[. ]$/.test(childName) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(childName) ||
      childName === '.' || childName === '..' || childName !== path.basename(childName)) {
    throw new Error('Generated filenames must be simple application-controlled names.');
  }
  return childName;
}

// The boundary represents one operator-selected directory. Resolve and
// inspect the directory itself, not a file path assembled from untrusted
// segments, and check ancestors before descending, even if the requested
// directory does not exist yet.
class GeneratedDirectoryBoundary {
  constructor(rootDir) {
    this.directory = buildSafeOutputPath(rootDir);
  }
  inspect() {
    const chain = [];
    for (let current = this.directory;; current = path.dirname(current)) {
      chain.unshift(current);
      if (path.dirname(current) === current) break;
    }
    for (const current of chain) {
      let stat;
      try { stat = nativeFs.lstatSync(current); }
      catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
      if (!stat.isDirectory() || stat.isSymbolicLink() || nativeFs.realpathSync(current) !== current) {
        throw new Error('Generated output directory must not redirect through a link.');
      }
      if (current === this.directory) return stat;
    }
    return null;
  }
  verify(expected) {
    const actual = this.inspect();
    if (!expected || !actual || expected.dev !== actual.dev || expected.ino !== actual.ino) {
      throw new Error('Generated output directory changed.');
    }
  }
  child(name) {
    const filename = sanitizeGeneratedFilename(name);
    this.inspect();
    const target = path.join(this.directory, filename);
    if (path.dirname(target) !== this.directory) throw new Error('Generated output path escapes the permitted directory.');
    return target;
  }
}

function buildContainedChildPath(rootDir, childName) {
  return new GeneratedDirectoryBoundary(rootDir).child(childName);
}

function sanitizeErrorPayload(value) {
  const text = (input, limit = 400) => {
    if (input === null || input === undefined) return '';
    const sanitized = sanitizeTerminalValue(String(input));
    // A remote diagnostic is free text, not a parsed header. Do not keep
    // the rest of a field that appears to contain credentials: quoted JSON,
    // multi-part cookies and values containing spaces can defeat token-only
    // redaction and leave credential fragments in logs.
    if (/\b(?:Bearer|Basic)\s+|\b(?:authorization|api[-_]?key|x-api-key|token|secret|password|cookie|set-cookie)["']?\s*[:=]/i.test(sanitized)) {
      return '[REDACTED: credential-like diagnostic]';
    }
    return sanitized.slice(0, limit);
  };
  const source = value && typeof value === 'object' ? value : {};
  const nestedError = source.error && typeof source.error === 'object' ? source.error : {};
  const headers = source.headers && typeof source.headers === 'object' ? source.headers : {};
  const diagnostic = {};

  if (source.provider !== undefined) diagnostic.provider = text(source.provider, 100);
  if (source.status !== undefined) diagnostic.status = Number.isFinite(Number(source.status)) ? Number(source.status) : 0;
  if (source.code !== undefined || nestedError.code !== undefined) diagnostic.code = text(source.code ?? nestedError.code, 100);
  const message = source.message ?? nestedError.message ?? (typeof value === 'string' ? value : '');
  if (message) diagnostic.message = text(message, 2000);
  const requestId = source.requestId ?? source.request_id ?? headers['request-id'] ?? headers['x-request-id'];
  if (requestId !== undefined) diagnostic.requestId = text(requestId, 200);
  return diagnostic;
}

async function safeWriteText(filePath, content, encoding = 'utf8', options = {}) {
  const resolvedPath = resolveWritePath(filePath, options.rootDir);
  const validatedContent = validateDocumentContent(content);
  const directory = await prepareOutputDirectory(resolvedPath, options.rootDir);
  await writeValidatedBytes(resolvedPath, Buffer.from(validatedContent, encoding), directory, options);
  return resolvedPath;
}

async function safeWriteJSON(filePath, data, options = {}) {
  const resolvedPath = resolveWritePath(filePath, options.rootDir);
  const validatedJson = validateAndSerializeJSON(data, options);
  const directory = await prepareOutputDirectory(resolvedPath, options.rootDir);
  await writeValidatedBytes(resolvedPath, Buffer.from(validatedJson, 'utf8'), directory, options);
  return resolvedPath;
}

async function prepareOutputDirectory(filePath, generatedRoot) {
  const io = nativeFs.promises;
  const parent = path.dirname(filePath);
  if (!generatedRoot) {
    await io.mkdir(parent, { recursive: true });
    return null; // Explicit user-selected outputs retain their normal directory semantics.
  }
  // Check the nearest existing ancestor before creating any missing
  // generated directories. A redirected ancestor must not create outside files.
  let ancestor = parent;
  for (;;) {
    try {
      if (await io.realpath(ancestor) !== ancestor) throw new Error('Generated output directory is redirected.');
      break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const next = path.dirname(ancestor);
      if (next === ancestor) throw error;
      ancestor = next;
    }
  }
  await io.mkdir(parent, { recursive: true });
  const stat = await io.lstat(parent);
  if (!stat.isDirectory() || stat.isSymbolicLink() || await io.realpath(parent) !== parent) {
    throw new Error('Generated output directory must be a real directory.');
  }
  return { parent, stat };
}

// Validate the generated output root before starting provider work. The
// existing boundary prepares only the directory, never a placeholder file.
async function prepareGeneratedOutputRoot(rootDir) {
  const target = buildContainedChildPath(rootDir, '.requirements-output-boundary');
  await prepareOutputDirectory(target, rootDir);
}

async function writeValidatedBytes(filePath, bytes, directory, { exclusive = false, expectedIdentity = null, privateFile = false } = {}) {
  const io = nativeFs.promises;
  const { O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = nativeFs.constants;
  // No truncate flag: verify the actual opened inode first. Both new and
  // existing regular outputs are supported by this API.
  if (exclusive && expectedIdentity) throw new Error('Conflicting output creation options.');
  // A private trace must be newly created; rewriting a preexisting file
  // would retain its potentially broader permissions.
  if (privateFile && !exclusive) throw new Error('Private outputs require exclusive creation.');
  const creation = exclusive ? O_CREAT | O_EXCL : (expectedIdentity ? 0 : O_CREAT);
  const handle = await io.open(filePath, O_WRONLY | creation | O_NOFOLLOW | O_NONBLOCK, privateFile ? 0o600 : 0o666);
  try {
    const opened = await handle.stat();
    const current = await io.lstat(filePath);
    const safe = (stat) => stat.isFile() && stat.nlink === 1;
    const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
    if (!safe(opened) || !safe(current) || !same(opened, current) ||
        (expectedIdentity && !same(opened, expectedIdentity))) {
      throw new Error('Output changed while being opened or is not a regular single-link file.');
    }
    if (directory) {
      const currentDir = await io.lstat(directory.parent);
      if (!currentDir.isDirectory() || !same(directory.stat, currentDir) ||
          await io.realpath(directory.parent) !== directory.parent ||
          await io.realpath(filePath) !== filePath) {
        throw new Error('Generated output directory changed while being opened.');
      }
    }
    await handle.truncate(0);
    await handle.writeFile(bytes);
  } finally {
    await handle.close();
  }
}

function resolveWritePath(filePath, generatedRoot = null) {
  if (!generatedRoot) return buildSafeOutputPath(filePath);
  const resolvedPath = buildSafeOutputPath(filePath);
  const contained = buildContainedChildPath(generatedRoot, path.basename(resolvedPath));
  if (contained !== resolvedPath) throw new Error('Generated output path is outside the permitted directory.');
  return contained;
}

function validateDocumentContent(content) {
  if (typeof content !== 'string') throw new Error('Document content must be text.');
  if (content.length > 2000000) throw new Error('Document content exceeds the maximum supported size.');
  if (ANSI_ESCAPE_RE.test(content) || /[\u0000\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/.test(content)) {
    throw new Error('Document content contains unsupported control characters.');
  }
  ANSI_ESCAPE_RE.lastIndex = 0;
  return content;
}

function validateAndSerializeJSON(data, options = {}) {
  let jsonText;
  try {
    jsonText = JSON.stringify(data, null, options.spaces ?? 2);
  } catch (error) {
    throw new Error(`Unable to serialize JSON output: ${error.message}`);
  }
  const parsed = validateStructuredResponse(jsonText, {
    expectedRoot: options.expectedRoot || (Array.isArray(data) ? 'array' : 'object'),
  });
  const validatedJson = JSON.stringify(parsed, null, options.spaces ?? 2);
  if (validatedJson.length > 2000000) throw new Error('JSON output exceeds the maximum supported size.');
  return validatedJson;
}

module.exports = {
  sanitizeTerminalValue,
  validateStructuredResponse,
  buildSafeOutputPath,
  buildContainedChildPath,
  sanitizeErrorPayload,
  safeWriteText,
  safeWriteJSON,
  prepareGeneratedOutputRoot,
  validateDocumentContent,
  validateAndSerializeJSON,
  GeneratedDirectoryBoundary,
};
