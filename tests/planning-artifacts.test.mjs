import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = name => readFileSync('domains/' + name, 'utf8');
const sprint = read('delivery/templates/agile/sprint_planning_template.md');
const risk = read('uncertainty/project-lifecycle/02-planning/risk-management/risk-register-template.md');
const people = read('stakeholder/project-lifecycle/01-initiation/stakeholder-analysis/stakeholder-register-template.md');

// Compare the actual blank and populated tables, preserving column order.
function tables(source, prefix) {
  return source.split('\n\n').filter(block => block.startsWith('| ' + prefix + ' |')).map(block => {
    const [header, rule, ...records] = block.trim().split('\n').map(line =>
      line.split('|').slice(1, -1).map(cell => cell.trim().replaceAll('*', '')));
    assert.equal(header.length, rule.length);
    assert.ok(rule.every(cell => /^-{3,}$/.test(cell)));
    for (const row of records) assert.equal(row.length, header.length, 'column count');
    return { header, records };
  });
}

function pair(source, prefix) {
  const matches = tables(source, prefix);
  assert.equal(matches.length, 2, prefix);
  const [blank, filled] = matches;
  assert.deepEqual(blank.header, filled.header);
  assert.ok(blank.records.length && blank.records.every(row => row.every(Boolean)));
  assert.ok(filled.records.length);
  return filled.records.map(row => Object.fromEntries(row.map((cell, i) => {
    assert.ok(cell && !cell.includes('['), 'missing ' + filled.header[i]);
    return [filled.header[i], cell];
  })));
}

const sum = (rows, field) => rows.reduce((n, row) => n + Number(row[field]), 0);

function checkSprint(source) {
  const capacity = tables(source, 'Team Member | Role | Days Available');
  assert.deepEqual(capacity[0].header, capacity[1].header);
  const members = capacity[1].records.slice(0, -1);
  for (const row of members) assert.equal(row[2] * row[3], +row[4], 'hours per member');
  const gross = sum(members, 4);
  assert.equal(gross, +capacity[1].records.at(-1)[4], 'gross capacity');
  const focus = Number(source.match(/Team Focus Factor:\*\* \*(\d+)%/)[1]);
  const available = gross * focus / 100;
  assert.ok(source.includes(gross + ' hours × ' + focus + '% = ' + available + ' hours'));
  const velocity = tables(source, 'Sprint')[0].records;
  const average = sum(velocity.slice(0, -1), 1) / (velocity.length - 1);
  assert.equal(average, +velocity.at(-1)[1]);
  const selection = tables(source, 'ID | User Story | Acceptance Criteria');
  assert.deepEqual(selection[0].header, selection[1].header);
  const selected = selection[1].records.slice(0, -1);
  const points = sum(selected, 3);
  assert.equal(points, +selection[1].records.at(-1)[3], 'selection total');
  assert.equal(points, average - 2, 'velocity comparison');
  assert.ok(source.includes('Developers forecast ' + points + ' points'), 'forecast');
  assert.ok(source.includes('**Total Story Points:** *' + points + '*'), 'summary');
  assert.ok(source.includes('four-Sprint average of ' + average));
  const tasks = tables(source, 'Task ID')[0].records;
  const plan = pair(source, 'ID | Work including tests and review');
  const total = plan.pop();
  assert.deepEqual(plan.map(r => r.ID), selected.map(row => row[0]));
  assert.equal(sum(tasks, 2), +plan[0]['Estimated hours'], 'registration tasks');
  assert.ok(source.includes('Total Estimated Hours: ' + sum(tasks, 2)));
  const hours = sum(plan, 'Estimated hours');
  assert.equal(hours, +total['Estimated hours'], 'effort');
  assert.ok(hours <= available);
  assert.ok(source.includes('**Total Estimated Hours:** *' + hours + '*'));
  assert.ok(source.includes('Reserve ' + (available - hours) + ' hours'));
  assert.match(source, /\*\*Sprint Goal:\*\* Give visitors secure self-service access/);
  assert.match(source, /\*\*Adaptation:\*\* .*renegotiate/);
  assert.match(source, /\*\*Local practices:\*\* .*No formal readiness checklist or sign-off applies/);
  assert.doesNotMatch(source, /commit to deliver the Sprint Backlog|All selected PBIs meet Definition of Ready/i);
}

function checkRisk(source) {
  const entries = pair(source, 'ID | Type');
  const residual = pair(source, 'ID | Trigger');
  assert.deepEqual(entries.map(r => r.Type), ['Threat', 'Opportunity']);
  assert.deepEqual(residual.map(r => r.ID), ['R001', 'R002']);
  const ranks = { L: 1, M: 2, H: 3 };
  entries.forEach((row, i) => {
    assert.equal(row.ID, residual[i].ID);
    assert.equal(row['Response Strategy'], ['Mitigate', 'Enhance'][i]);
    assert.equal(ranks[row.Probability] * ranks[row.Impact], +row['Risk Score'], 'initial score');
    assert.match(row['Action and deadline'], /by \d{4}-\d{2}-\d{2}/);
    const record = residual[i];
    const score = record['Residual exposure (P × I)'].match(/^([LMH]) × ([LMH]) = ([1-9])$/);
    assert.ok(score, 'residual ranks');
    assert.equal(ranks[score[1]] * ranks[score[2]], +score[3], 'residual score');
    assert.match(record['Evidence and review date'], /2026-12-17 .+Review 2026-12-24 and .+/);
    assert.match(record['Contingency and owner'], /within one/);
  });
}

function checkPeople(source) {
  const contacts = pair(source, 'ID | Stakeholder Name');
  const decisions = pair(source, 'ID | Decision authority');
  const plan = pair(source, 'ID | Information Needs');
  assert.deepEqual(plan.map(r => r.ID), contacts.map(r => r.ID));
  assert.deepEqual(contacts.map(r => r.ID), ['S01', 'S02']);
  assert.deepEqual(decisions.map(r => r.ID), contacts.map(r => r.ID));
  for (const key of ['Decision authority', 'Approval boundaries and escalation', 'Engagement owner', 'Engagement strategy']) {
    assert.ok(decisions.every(r => r[key]));
    assert.notEqual(decisions[0][key], decisions[1][key]);
  }
  assert.match(decisions[0]['Decision authority'], /Approves launch date/);
  assert.match(decisions[1]['Decision authority'], /Advisory only/);
  for (const row of contacts) assert.match(row['Contact Info'], /channel$/);
}

for (const [label, source, verify, mutations] of [
  ['Sprint', sprint, checkSprint, [
    ['**23**', '**26**', /selection total/],
    ['forecast 23 points', 'forecast 26 points', /forecast/],
    ['**Sprint Goal:**', '', /Sprint Goal/],
    ['**Adaptation:**', '', /Adaptation/],
    ['**128**', '**136**', /effort/]
  ]],
  ['Risk', risk, checkRisk, [
    ['| Sam |', '|  |', /missing Owner/],
    ['| M | H | 6 |', '| M | H | 9 |', /initial score/],
    ['M × M = 4', 'M × M = 2', /residual score/],
    ['A team confirms all required fields match', '', /missing Trigger/]
  ]],
  ['Stakeholders', people, checkPeople, [
    ['Approves launch date under 2026-12-10 charter', '', /missing Decision authority/],
    ['| Training lead |', '|  |', /missing Engagement owner/]
  ]]
]) {
  test(label + ' worked example and rejected edits', () => {
    verify(source);
    for (const [before, after, reason] of mutations) {
      const broken = source.replace(before, after);
      assert.notEqual(broken, source);
      assert.throws(() => verify(broken), reason);
    }
  });
}
