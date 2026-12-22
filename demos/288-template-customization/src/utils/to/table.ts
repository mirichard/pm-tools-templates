// A literal backslash must remain literal before an escaped column delimiter.
export function tableRow(...values: unknown[]): string {
  const cells = values.map(value => String(value ?? '')
    .replace(/[\r\n]/g, ' ')
    .replace(/[\\|]/g, '\\$&'));
  return '| ' + cells.join(' | ') + ' |';
}
