const { readNFRData } = require('./nfr-data-input');
const { buildSafeOutputPath } = require('./security');

// Command-line paths are deliberately selected by the local operator, not
// derived from document data. Use the same bounded regular-file reader as
// the requirements parser, including its nonblocking/no-follow open.
function readCommandText(file) {
  if (typeof file !== 'string' || !file || file.includes('\0')) {
    throw new Error('Expected a local input filename.');
  }
  return readNFRData(file);
}

function readCommandJSON(file) {
  return JSON.parse(readCommandText(file).replace(/^\uFEFF/, ''));
}

// Do not silently reuse the input name when an optional conventional suffix
// is absent. For example, a user-selected input.txt can generate
// input.txt-structured.json without destroying the input.
function deriveSiblingName(file, suffix, replacement) {
  const stem = file.endsWith(suffix) ? file.slice(0, -suffix.length) : file;
  return stem + replacement;
}

function distinctOutputPath(output, ...inputs) {
  const target = buildSafeOutputPath(output);
  if (inputs.some(input => target === buildSafeOutputPath(input))) {
    throw new Error('The output must not replace an input file or another output.');
  }
  return target;
}

module.exports = { readCommandText, readCommandJSON, deriveSiblingName, distinctOutputPath };
