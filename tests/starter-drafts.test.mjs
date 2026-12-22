import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const kit = 'quick-start-kits/first-time-pm-starter/';
const read = file => readFileSync(file, 'utf8');
const canonical = read('domains/uncertainty/project-lifecycle/02-planning/risk-management/risk-register-template.md');
const simple = read(kit + 'risk-register-simple.md');

function verifyRisk(full, draft) {
  const header = full.split('\n').find(line => line.startsWith('| ID | Trigger |'));
  assert.ok(header && header.includes('| Contingency and owner | Residual exposure (P × I) |'));
  assert.match(full, /^\| R001 \| Any rejected row .*\| Morgan stops cutover .*\| L × M = 2 \| .*rehearsal log/m);
  for (const id of ['R-04', 'R-05']) {
    const row = draft.split('\n').find(line => line.startsWith('| ' + id + ' |'));
    assert.equal(row?.split('|')[7].trim(), 'Mitigate');
  }
}

test('U11 response fields, examples and negative controls', () => {
  verifyRisk(canonical, simple);
  for (const field of ['Trigger', 'Contingency and owner', 'Residual exposure (P × I)']) {
    assert.throws(() => verifyRisk(canonical.replaceAll('| ' + field + ' |', '| |'), simple));
  }
  for (const [id, label] of [['R-04', 'Accept'], ['R-05', 'Transfer']]) {
    assert.throws(() => verifyRisk(canonical, simple.split('\n').map(line =>
      line.startsWith('| ' + id + ' |') ? line.replace('Mitigate', label) : line).join('\n')));
  }
});

// Use actual headings and table structures from the editable templates.
function fill(source, values) {
  const sections = source.split(/(?=^#{1,3} )/m);
  const output = ['Fictional draft • Library booking pilot • 2026-12-17'];
  for (const [prefix, value] of Object.entries(values)) {
    const part = sections.find(s => s.startsWith(prefix));
    assert.ok(part, 'Missing section ' + prefix);
    const [title, ...lines] = part.split('\n');
    output.push(title);
    if (Array.isArray(value)) {
      const start = lines.findIndex(l => l.startsWith('|'));
      assert.ok(start >= 0);
      output.push(lines.slice(start, start + 2).join('\n') + '\n' + value.map(row => {
        assert.equal(row.split('|').length, lines[start].split('|').length - 2, title);
        return '| ' + row + ' |';
      }).join('\n'));
    } else output.push(value);
  }
  return output.join('\n\n') + '\n';
}

test('U10/U11 follow README and fill three related editable drafts', t => {
  assert.ok(read('README.md').includes('](' + kit + 'README.md)'));
  function load(name) {
    const file = name + '-simple.md';
    assert.ok(read(kit + 'README.md').includes('](' + file + ')'));
    return read(kit + file);
  }
  const charter = fill(load('project-charter'), {
    '# Simple': 'Project Name: Library booking pilot • Date: 2026-12-01 • Project Manager: Lee',
    '## What': 'Pilot online room reservations for the East branch.',
    '## Why': 'Give patrons an alternative to telephone booking.',
    '## Success': '- Publish room calendar\n- Offer cancellations\n- Train the desk team\n- Confirm 10 of 10 scripted bookings',
    '## Key Stakeholders': ['Ali | Sponsor | Cost', 'Kim | Librarian | Coverage', 'Lee | Manager | Delivery'],
    '## Timeline': 'Start 2026-12-01. Design Dec 10, rehearsal Dec 17, validation Jan 5. End 2027-01-08.',
    '## Budget': 'Total $1,000. Personnel $800, external services $100 and contingency $100.',
    '## Top': 'R-01 Import failure — rehearse rollback. R-02 Absence — cross-train. R-03 Cost increase — cap spend.',
    '## Project Team': 'Manager Lee, sponsor Ali, librarian Kim, tester Tay and developer Pat.',
    '## Sign-Off': ['Project Sponsor | Ali | Pending | Pending', 'Key Stakeholder | Kim | Pending | Pending', 'Project Manager | Lee | Pending | Pending']
  });
  const risks = fill(load('risk-register'), {
    '# Simple': 'Project Name: Library booking pilot • Project Manager: Lee • Date Created: 2026-12-01 • Last Updated: 2026-12-17',
    '## Risk Register Table': [
      'R-01 | Import failure | Technical | 2 | 3 | 6 | Mitigate | Rehearse rollback | Lee | Active | 2026-12-17',
      'R-02 | Absence | Resource | 1 | 2 | 2 | Mitigate | Cross-train | Kim | Watchlist | 2026-12-17',
      'R-03 | Cost increase | Financial | 1 | 3 | 3 | Mitigate | Cap spend | Ali | Active | 2026-12-17'
    ]
  });
  const status = fill(load('status-report'), {
    '# Simple': 'Project Name: Library booking pilot • Project Manager: Lee • Reporting Period: 2026-12-11 to 2026-12-17 • Report Date: 2026-12-17',
    '## Project Overview': 'Enable online booking by 2027-01-08.',
    '## Executive Summary': 'Overall and schedule at risk. Budget and scope on track. Rehearsal needs a second pass due to I-1.',
    '## Key Metrics': ['% Complete | 50% | 45% | At Risk', 'Budget Spent | $400 | $400 | On Track', 'Milestones Completed | 2 | 1 | At Risk'],
    '## Accomplishments': 'Mapped fields, drafted tests and prepared rollback.',
    '## Planned': 'Fix I-1, repeat rehearsal and train staff.',
    '## Issues and Risks': 'Weekly exception summary',
    '### Current Issues': ['I-1 | Missing test data | High | Tay | Rebuild sample | 2026-12-18'],
    '### Key Risks': ['R-01 Import failure | Medium | High | Rehearse rollback | Lee'],
    '## Decisions': 'Ali to confirm test coverage by 2026-12-18.',
    '## Budget Summary': ['Personnel | $800 | $400 | $0 | $400 | $400 | 50%', 'Equipment and materials | $0 | $0 | $0 | $0 | $0 | —', 'External services | $100 | $0 | $0 | $100 | $100 | 0%', 'Contingency | $100 | $0 | $0 | $100 | $100 | 0%', 'Total | $1,000 | $400 | $0 | $600 | $600 | 40%'],
    '## Milestone Status': ['Design | 2026-12-10 | 2026-12-10 | Complete | Reviewed', 'Rehearsal | 2026-12-17 | 2026-12-19 | Delayed | I-1', 'Validation | 2027-01-05 | 2027-01-05 | Not Started | Tay'],
    '## Team Updates': 'Kim covers desk training.',
    '## Additional Notes': 'Simulated progress assumes authorization after the separate draft charter stage.'
  });
  const folder = mkdtempSync(join(tmpdir(), 'starter-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, contents] of Object.entries({ charter, risks, status })) {
    assert.match(contents, /R-01 Import failure|R-01 \| Import failure/);
    assert.doesNotMatch(contents, /\[.+?\]|YYYY/);
    const file = join(folder, name + '.md');
    writeFileSync(file, contents);
    assert.equal(read(file), contents);
    writeFileSync(file, read(file).replace('Fictional draft', 'Revised fictional draft'));
    assert.match(read(file), /^Revised fictional draft/);
    t.diagnostic(contents);
  }
});
