/**
 * Parse the existing workflow template grammars with monotonic cursors.
 * Repeated unmatched opening braces must never cause suffix rescans.
 */
export function interpolateTemplateVariables(text, resolve) {
  const parts = [];
  let searchFrom = 0;
  let copyFrom = 0;
  while (searchFrom < text.length) {
    const start = text.indexOf('{{', searchFrom);
    if (start === -1) break;
    const contentStart = start + 2;
    const close = text.indexOf('}', contentStart);
    if (close === -1) break;
    if (close > contentStart && text[close + 1] === '}') {
      const end = close + 2;
      const found = resolve(text.slice(contentStart, close).trim());
      parts.push(text.slice(copyFrom, start));
      parts.push(found === undefined ? text.slice(start, end) : `${found}`);
      copyFrom = end;
      searchFrom = end;
    } else {
      // No candidate starting before this single closing brace can match.
      searchFrom = close + 1;
    }
  }
  parts.push(text.slice(copyFrom));
  return parts.join('');
}

/**
 * Match existing dependency prefixes '{{step.' (including unfinished
 * references), preserving historical treatment of whitespace and braces.
 * The first dot or closing brace terminates each candidate.
 */
export function* stepReferences(text) {
  let searchFrom = 0;
  while (searchFrom < text.length) {
    const start = text.indexOf('{{', searchFrom);
    if (start === -1) return;
    const contentStart = start + 2;
    let delimiter = contentStart;
    while (delimiter < text.length && text[delimiter] !== '.' && text[delimiter] !== '}') {
      delimiter++;
    }
    if (delimiter === text.length) return;
    if (delimiter > contentStart && text[delimiter] === '.') {
      yield text.slice(contentStart, delimiter);
    }
    searchFrom = delimiter + 1;
  }
}
