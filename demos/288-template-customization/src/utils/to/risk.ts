import { tableRow } from './table';

export function toRiskMarkdown(data: any): string {
  const lines: string[] = [];
  lines.push('# Risk Register');
  lines.push('');
  const risks = Array.isArray(data?.risks) ? data.risks : [];
  if (risks.length === 0) {
    lines.push('_(no risks provided)_');
  } else {
    lines.push('| ID | Description | Probability | Impact | Mitigation | Owner |');
    lines.push('|---|---|---|---|---|---|');
    for (const r of risks) {
      lines.push(tableRow(r.id, r.description, fmtProb(r.probability), r.impact, r.mitigation, r.owner));
    }
  }
  lines.push('');
  return lines.join('\n');
}
function fmtProb(p: unknown) {
  if (typeof p !== 'number') return '';
  if (p < 0 || p > 1) return String(p) + ' (outside 0–1)';
  if (p > 0 && p < 1e-12) return String(p) + ' (probability)';
  return new Intl.NumberFormat('en-US', { style: 'percent', maximumSignificantDigits: 17 }).format(p);
}
