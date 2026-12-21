export type HighlightPart = { text: string; matched: boolean };

// Preserve UTF-16 offsets and ordinary case-insensitive matching without
// interpreting search text as a regular expression. Do not expand characters
// such as ß or apply non-ASCII-to-ASCII folds.
function fold(value: string): string {
  return value.split('').map(character => {
    const upper = character.toUpperCase();
    return upper.length === 1 &&
      (character.charCodeAt(0) <= 127 || upper.charCodeAt(0) > 127)
      ? upper : character;
  }).join('');
}

export function highlightLiteralParts(text: string, highlight: string): HighlightPart[] {
  if (!highlight.trim() || highlight.length > text.length) return [{ text, matched: false }];
  const haystack = fold(text);
  const needle = fold(highlight);
  const parts: HighlightPart[] = [];
  let offset = 0;
  for (let index = haystack.indexOf(needle, offset); index !== -1; index = haystack.indexOf(needle, offset)) {
    if (index > offset) parts.push({ text: text.slice(offset, index), matched: false });
    offset = index + needle.length;
    parts.push({ text: text.slice(index, offset), matched: true });
  }
  if (offset < text.length || !parts.length) parts.push({ text: text.slice(offset), matched: false });
  return parts;
}
