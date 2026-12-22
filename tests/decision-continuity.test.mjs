import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(p, 'utf8');
const kit = name => read('quick-start-kits/first-time-pm-starter/' + name + '-simple.md');
const guide = read('project-lifecycle/02-planning/risk-management/README.md');
const plan = read('domains/measurement/project-lifecycle/02-planning/risk-management/risk-management-plan-template.md');
const risk = read('domains/uncertainty/project-lifecycle/02-planning/risk-management/risk-register-template.md');
const report = read('domains/uncertainty/project-lifecycle/04-monitoring-control/progress-tracking/status-report-template.md');
const review = read('domains/team/templates/agile/sprint_review_template.md');
const sprint = read('domains/delivery/templates/agile/sprint_planning_template.md');
const rows = s => s.split('\n').filter(l => l.startsWith('|')).map(l => l.split('|').slice(1,-1).map(c => c.trim().replaceAll('*','')));
const levels = ['Very Low','Low','Medium','High','Very High'];
const band = n => n >= 20 ? 'Critical' : n >= 15 ? 'High' : n >= 8 ? 'Medium' : n >= 4 ? 'Low' : 'Very Low';

test('Guide and plan agree for all 25 ratings and the five responses', () => {
  const matrix = rows(guide).filter(r => r.length === 6 && levels.includes(r[0]));
  assert.equal(matrix.length,5);
  const numeric = rows(plan).filter(r => r.length === 6 && levels.includes(r[0]));
  assert.equal(numeric.length,5);
  for (const [p,name] of levels.entries()) {
    for (const [i] of levels.entries()) {
      const score = (p+1)*(i+1);
      assert.equal(matrix.find(r => r[0] === name)?.[i+1], score + ' ' + band(score));
      assert.equal(Number(numeric.find(r => r[0] === name)?.[i+1]), score);
    }
  }
  const responses = [
    ['Critical','Mandatory response plan','Immediate','Project Sponsor'],
    ['High','Detailed response plan','Within 1 week','Project Manager'],
    ['Medium','Basic response plan','Within 2 weeks','Risk Owner'],
    ['Low','Monitor only','As needed','Risk Owner'],
    ['Very Low','Document only','As needed','Risk Owner']
  ];
  for (const doc of [guide,plan]) {
    assert.deepEqual(rows(doc.slice(doc.indexOf('| Risk Level |'))).filter(r => r.length === 4 && responses.some(x => x[0] === r[0])), responses);
    for (let score = 1; score <= 25; score++) {
      const bands = [...doc.matchAll(/\*\*(Critical|High|Medium|Low|Very Low) \((\d+)-(\d+)\)\*\*/g)];
      assert.deepEqual(bands.filter(([, ,lo,hi]) => score >= +lo && score <= +hi).map(m => m[1]), [band(score)]);
    }
  }
});

test('Percentage bands leave no gaps at cutoffs and do not round before scoring', () => {
  for (const [name,prob,impact] of [
    ['Very Low','0–20%','<1%'], ['Low','>20–40%','1–<5%'], ['Medium','>40–60%','5–<10%'],
    ['High','>60–80%','10–20%'], ['Very High','>80–100%','>20%']
  ]) {
    assert.ok(rows(plan).some(r => r[0] === name && r[2] === prob), name + ' probability');
    assert.ok(rows(plan).some(r => r[0] === name && r[1].startsWith(impact) && r[2].startsWith(impact)), name + ' impact');
    assert.ok(guide.includes('| '+name+' | '+prob+' | '+impact+' |'));
  }
  assert.ok(risk.includes(2/5*100 + '%'));
  assert.ok(risk.includes(2/16*100 + '%'));
  assert.match(risk,/Low × High = 8\/25/);
  assert.match(risk,/denominator.*unknown/i);
  for (const doc of [report, plan, risk]) {
    for (const strategy of ['Avoid','Mitigate','Transfer','Accept','Exploit','Enhance','Share']) assert.ok(doc.toLowerCase().includes(strategy.toLowerCase()));
  }
  for (const [id,type,owner,action,change] of [['R001','Threat','Morgan','Mitigate','6 → 2'],['R002','Opportunity','Sam','Enhance','2 → 4']]) {
    const row = rows(report).find(r => r[0] === id);
    for (const key of [type,owner,action,change,'2026-12-17','2026-12-24']) assert.ok(row.some(c => c.includes(key)), key);
  }
});

test('Stakeholder decisions have explicit limits and independent evidence', () => {
  const draft = kit('stakeholder-register');
  assert.doesNotMatch(draft,/blockers|supporters|champions/i);
  for (const label of ['Decision scope','Confirmed limits','Authority source','Escalation','Engagement owner']) assert.ok(draft.includes(label));
  assert.match(draft,/Advisory only/);
  assert.match(draft,/\$5,000/);
});

test('Starter risk ID and budget balance survive weekly reporting', () => {
  for (const file of ['risk-register','project-charter','status-report']) {
    assert.match(kit(file),/R-02.*[Vv]endor.*Procurement/);
  }
  for (const file of ['budget','status-report']) {
    const source = kit(file);
    for (const category of ['Personnel','Equipment and materials','External services','Contingency']) assert.ok(source.includes('| '+category+' |'));
    const [approved, spent, committed, unspent, available] = rows(source).find(r => r[0] === 'Example total').slice(1,6).map(n => Number(n.replace(/[$,]/g,'')));
    assert.deepEqual([approved,spent,committed],[10000,4000,3000]);
    assert.equal(approved-spent,unspent);
    assert.equal(unspent-committed,available);
  }
});

test('Portal review separates forecast and outcome and the example ends before local forms', () => {
  const actual = rows(sprint).find(r => r[0] === 'Sprint 4');
  assert.equal(+actual[1],26);
  assert.match(review,/26.*23.*decrease of 3/);
  assert.match(review,/forecast.*23.*128.*136.*8/);
  assert.doesNotMatch(review,/Improved over last sprint/);
  assert.ok(sprint.indexOf('### 9.2 Commitment Signatures') === -1);
  assert.ok(sprint.indexOf('| Team Member | Role | Signature | Date |') > sprint.indexOf('**Product and Sprint:**'));
});
