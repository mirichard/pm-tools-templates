const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const Parser = require('../src/parser');
const { prepare, review, exportReviewed, MAX_SOURCE } = require('../src/transcript');

const bytes = Buffer.from(
  '\uFEFF[00:02:05] Zo\u00eb: The kiosk must display open lockers.\r\n' +
  '    Keep available lockers visible at d\u00e9parture.\r\n\r\n' +
  'Analyst: The kiosk shall not display receipts.\r\n' +
  'Operator: The kiosk must display receipts.\r\n' +
  'Reviewer: The kiosk must display receipts.\r\n' +
  'Maybe show the route history.\r\n' +
  'If a locker is jammed, show the help screen.\r\n' +
  'Facilitator: Can you export the queue?\r\n'
);
const metadata = { useCaseId: 'UC-LOCKERS', useCaseName: 'Open a locker', actors: ['Operator', 'Kiosk'] };
const approve = id => ({ id, action: 'approve', flow: 'Basic Flow' });
function batch(workset, decisions) {
  return { sourceDigest: workset.source.sha256, reviewVersion: workset.reviews.length,
    baseReviewDigest: workset.reviewDigest, metadata, decisions };
}
const testEnv = {
  ...process.env, GOOGLE_API_KEY: '', GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '',
  LLM_API_KEY: '', LLM_BASE_URL: '', LLM_PROVIDER: '', LLM_MODEL: '', NFR_TEST_GATE: '', NFR_TEST_EVENTS: '',
};
const cli = path.resolve(__dirname, '../src/index.js');
const pipelineMock = path.resolve(__dirname, 'nfr-pipeline-fixture.js');

module.exports = async runner => {
  const test = (name, fn) => runner.test(`Transcript: ${name}`, async () => { await fn(); return true; });
  await test('preserves CRLF, BOM, Unicode byte offsets, timestamps, continuations and unknown attribution', () => {
    const data = prepare(bytes);
    assert.deepEqual(data.turns.map(turn => turn.quote), [
      'The kiosk must display open lockers.\r\n    Keep available lockers visible at d\u00e9parture.',
      'The kiosk shall not display receipts.',
      'The kiosk must display receipts.',
      'The kiosk must display receipts.',
      'Maybe show the route history.',
      'If a locker is jammed, show the help screen.',
      'Can you export the queue?',
    ]);
    for (const turn of data.turns) assert.equal(bytes.subarray(turn.startByte, turn.endByte).toString('utf8'), turn.quote);
    assert.equal(data.turns[0].startByte, Buffer.byteLength('\uFEFF[00:02:05] Zo\u00eb: '));
    assert.deepEqual(data.turns.map(({ startLine, endLine }) => [startLine, endLine]),
      [[1, 2], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9]]);
    assert.equal(data.turns[0].speaker, 'Zo\u00eb');
    assert.equal(data.turns[0].timestamp, '00:02:05');
    assert.equal(data.turns[4].speaker, null);
    assert.equal(data.turns[4].timestamp, null);
    assert(!data.candidates.some(item => item.anchors.includes('T0007')));
  });
  await test('surfaces conflicts, duplicates and uncertainty without automatically approving anything', () => {
    const data = prepare(bytes);
    assert.deepEqual(data.candidates[2].relations, [
      { kind: 'possible-conflict', id: 'FR-0002' },
      { kind: 'possible-duplicate', id: 'FR-0004' },
    ]);
    assert.equal(data.candidates[4].label, 'uncertain');
    assert.throws(() => exportReviewed(data, bytes), /Nothing to export/);
    for (const id of ['FR-0002', 'FR-0003', 'FR-0004', 'FR-0005']) {
      assert.throws(() => review(data, bytes, batch(data, [approve(id)])), /Explain the uncertainty or related evidence/);
    }
  });
  await test('keeps explicit conditions and distinguishes prohibitions from uncertain or unrelated speech', () => {
    const source = Buffer.from([
      '[00:09:17] Jo: Only after approval, send the receipt.',
      'Reviewer: Once the counter reopens, display the queue.',
      'Guide: Until the ticket is scanned, do not release the locker.',
      'If the visitor does not enter a code, show the help screen.',
      'Steward: Send a receipt only after the clerk approves.',
      'Operator: The reader must refuse expired badges.',
      'Analyst: No blocked request may enter the queue.',
      'Recorder: I do not know if the feature is required.',
      'Jo: We can\u2019t tell whether alerts are mandatory.',
      'Operator: It must reject incomplete forms.',
      'Analyst: This should not expose the maintenance code.',
      'Manager: I refuse to take a second lunch shift.',
      'Recorder: I do not know where lunch is.',
      'Facilitator: No, I do not have the minutes.',
      'Jo: Could we read that again?',
      'It rained last week.',
      'Jo: Upon receipt of the item, record its location.',
      'Guide: I don\u2019t think the kiosk must send another receipt.',
    ].join('\r\n'));
    const data = prepare(source);
    assert.deepEqual(data.candidates.map(item => [item.id, item.label]), [
      ['FR-0001', 'candidate'], ['FR-0002', 'candidate'], ['FR-0003', 'negative'],
      ['FR-0004', 'candidate'], ['FR-0005', 'candidate'], ['FR-0006', 'candidate'], ['FR-0007', 'negative'],
      ['FR-0008', 'uncertain'], ['FR-0009', 'uncertain'], ['FR-0010', 'uncertain'], ['FR-0011', 'uncertain'],
      ['FR-0017', 'candidate'], ['FR-0018', 'uncertain'],
    ]);
    assert.deepEqual(data.candidates[0].anchors, ['T0001']);
    const first = data.turns[0];
    assert.equal(first.speaker, 'Jo');
    assert.equal(first.timestamp, '00:09:17');
    assert.equal(source.subarray(first.startByte, first.endByte).toString('utf8'), 'Only after approval, send the receipt.');
    const unknown = data.turns[3];
    assert.equal(unknown.speaker, null);
    assert.equal(source.subarray(unknown.startByte, unknown.endByte).toString('utf8'), 'If the visitor does not enter a code, show the help screen.');
    assert.equal(data.candidates[9].text, 'It must reject incomplete forms.');
    assert.throws(() => review(data, source, batch(data, [approve('FR-0008')])), /Explain the uncertainty/);
    assert.throws(() => review(data, source, batch(data, [approve('FR-0010')])), /Explain the uncertainty/);
    const approved = review(data, source, batch(data, [approve('FR-0001')]));
    const result = exportReviewed(approved, source);
    assert.match(result.markdown, /FR-0001: Only after approval, send the receipt\./);
    assert(!result.markdown.includes('incomplete forms'));
  });
  await test('extracts explicit prohibitions and preservation duties beyond the base verb list without conversational false positives', () => {
    const required = [
      ['Ana: Never delete audit logs.', 'negative'],
      ['Ben: Do not overwrite the original file.', 'negative'],
      ['Under no circumstances, share customer emails with vendors.', 'negative'],
      ['Deleting signed contracts is prohibited.', 'negative'],
      ['Contractors are not allowed to export payroll data.', 'negative'],
      ['Nobody may modify an approved invoice.', 'negative'],
      ['Preserve the original upload timestamps.', 'candidate'],
      ['Retain invoices for seven years.', 'candidate'],
      ['Please keep the original file names.', 'candidate'],
      ['Don\u2019t forget to encrypt backups.', 'candidate'],
      ['Also, archive closed tickets after 90 days.', 'candidate'],
      ['Delete drafts after 30 days.', 'candidate'],
      ['Never delete it.', 'uncertain'],
    ];
    const conversation = [
      'Don\'t worry about the slides.', 'Never mind, let us move on.', 'Don\'t share your screen yet.',
      'Don\'t change the subject, Jo.', 'Store hours are nine to five.', 'Log in with your badge first.',
      'Also, export is slow today.', 'Ensure you grab coffee.', 'Print it out for me.', 'Move on to the next item.',
      'Track record matters here.', 'Lock is broken again.', 'Copy that.', 'I will email the notes.',
    ];
    const source = Buffer.from([...required.map(([line]) => line), ...conversation].join('\n'));
    const data = prepare(source);
    assert.deepEqual(data.candidates.map(item => [item.anchors[0], item.label]),
      required.map(([, label], index) => [`T${String(index + 1).padStart(4, '0')}`, label]));
    for (const item of data.candidates) {
      const turn = data.turns.find(row => row.id === item.anchors[0]);
      assert.equal(source.subarray(turn.startByte, turn.endByte).toString('utf8'), turn.quote);
      assert.equal(item.text, turn.quote.replace(/\s+/gu, ' ').trim());
    }
    assert.deepEqual(data.turns.slice(0, 2).map(turn => turn.speaker), ['Ana', 'Ben']);
    assert.equal(data.turns[2].speaker, null);
  });
  await test('links contradictory explicit requirements for any action verb, voice or subject form', () => {
    const pairs = [
      ['The system must store card numbers.', 'The system must not store card numbers.', true],
      ['Contractors must export payroll data weekly.', 'Contractors are not allowed to export payroll data.', true],
      ['Delete signed contracts after one year.', 'Signed contracts must not be deleted.', true],
      ['Delete audit logs after 90 days.', 'Never delete audit logs.', true],
      ['Deleting signed contracts is prohibited.', 'Delete signed contracts after one year.', true],
      ['Nobody may modify an approved invoice.', 'Finance must modify approved invoices on request.', true],
      ['Retain invoices for seven years.', 'Do not retain invoices.', true],
      ['Export the report to PDF.', 'Do not export the report to Excel.', false],
      ['If the user is an admin, show the delete button.', 'If the user is a guest, do not show the delete button.', false],
      ['Managers must approve refunds.', 'Clerks must not approve refunds.', false],
      ['Preserve the original upload timestamps.', 'Do not overwrite the original upload timestamps.', false],
    ];
    for (const [first, second, conflict] of pairs) {
      const data = prepare(Buffer.from(`${first}\n${second}`));
      assert.equal(data.candidates.length, 2, `${first} | ${second}`);
      const expected = conflict ? [[{ kind: 'possible-conflict', id: 'FR-0002' }], [{ kind: 'possible-conflict', id: 'FR-0001' }]] : [[], []];
      assert.deepEqual(data.candidates.map(item => item.relations), expected, `${first} | ${second}`);
    }
  });
  await test('never exports two unedited approvals of opposing requirements, including through a forged history', () => {
    const source = Buffer.from('Ana: The system must store card numbers.\nBen: The system must not store card numbers.\n');
    const data = prepare(source);
    const noted = id => ({ ...approve(id), note: 'Checked with the sponsor.' });
    assert.throws(() => review(data, source, batch(data, [noted('FR-0001'), noted('FR-0002')])),
      /Resolve the possible conflict between FR-0001 and FR-0002/);
    const first = review(data, source, batch(data, [noted('FR-0001')]));
    assert.throws(() => review(first, source, batch(first, [noted('FR-0002')])), /Resolve the possible conflict/);
    const edited = review(first, source, batch(first, [{
      id: 'FR-0002', action: 'edit-and-approve', flow: 'Exception Flows', note: 'Card data is tokenized instead.',
      replacement: 'The system must not store unencrypted card numbers.',
    }]));
    assert.match(exportReviewed(edited, source).markdown, /FR-0002: The system must not store unencrypted card numbers\./);
    const rejected = review(first, source, batch(first, [{ id: 'FR-0002', action: 'reject', note: 'Superseded.' }]));
    assert.deepEqual(exportReviewed(rejected, source).evidence.requirements.map(row => row.id), ['FR-0001']);

    const { createHash } = require('node:crypto');
    const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const forgedBatch = { sourceDigest: data.source.sha256, reviewVersion: 0, baseReviewDigest: digest([]), metadata,
      decisions: ['FR-0001', 'FR-0002'].map(id => ({ id, action: 'approve', flow: 'Basic Flow', note: 'Checked with the sponsor.' })) };
    const forged = { ...data, reviews: [forgedBatch], reviewDigest: digest([forgedBatch]) };
    assert.throws(() => exportReviewed(forged, source), /Resolve the possible conflict between FR-0001 and FR-0002/);
  });
  await test('rechecks the actual edited wording at review and export and blocks unchanged or newly introduced conflicts', () => {
    const source = Buffer.from('Retain approved invoices.\nNever retain approved invoices.\nShow the invoice summary.\n');
    const data = prepare(source);
    const first = review(data, source, batch(data, [{ ...approve('FR-0001'), note: 'Synthetic approval.' }]));
    const edit = (id, replacement) => ({ id, action: 'edit-and-approve', flow: 'Basic Flow',
      replacement, note: 'Synthetic reconciliation.' });
    for (const replacement of ['Never retain approved invoices.', 'Do not retain approved invoices',
      'Never retain invoices.']) {
      assert.throws(() => review(first, source, batch(first, [edit('FR-0002', replacement)])), /Resolve the possible conflict/);
    }
    assert.throws(() => review(first, source, batch(first, [edit('FR-0003', 'Never retain approved invoices.')])),
      /Resolve the possible conflict/);
    const rejected = review(first, source, batch(first, [{ id: 'FR-0002', action: 'reject' }]));
    const reconciled = review(rejected, source, batch(rejected, [edit('FR-0003', 'Never retain unapproved invoices.')]));
    assert.equal(exportReviewed(reconciled, source).evidence.requirements.length, 2);
    const { createHash } = require('node:crypto');
    const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
    const forgedBatch = batch(first, [edit('FR-0002', 'Never retain approved invoices.')]);
    const history = [...first.reviews, forgedBatch];
    assert.throws(() => exportReviewed({ ...first, reviews: history, reviewDigest: digest(history) }, source),
      /Resolve the possible conflict/);
  });
  await test('only current approvals export; preserves explicit edits and exact source and refuses stale evidence', async () => {
    const data = prepare(bytes);
    const first = review(data, bytes, batch(data, [approve('FR-0001'),
      { id: 'FR-0002', action: 'needs-context' },
      { id: 'FR-0003', action: 'approve', flow: 'Alternative Flows', note: 'Only after the operator asks.' },
    ]));
    const second = review(first, bytes, batch(first, [
      { id: 'FR-0001', action: 'edit-and-approve', flow: 'Basic Flow', replacement: 'Display open lockers.' },
      { id: 'FR-0003', action: 'reject', note: 'No receipt emitted by default.' },
    ]));
    const output = exportReviewed(JSON.parse(JSON.stringify(second)), bytes);
    assert.deepEqual(new Parser().parseContent(output.markdown).basicFlow.map(row => row.id), ['FR-0001']);
    assert(!output.markdown.includes('receipts'));
    assert(!output.markdown.includes('route history'));
    assert(!output.markdown.includes('Facilitator'));
    assert.equal(output.evidence.requirements[0].original, 'The kiosk must display open lockers. Keep available lockers visible at d\u00e9parture.');
    assert.equal(output.evidence.requirements[0].text, 'Display open lockers.');
    assert.equal(output.evidence.requirements[0].anchors[0].quote, data.turns[0].quote);
    assert.deepEqual(output.evidence.reviews.map(log => log.decisions.map(row => row.action)), [['approve'], ['edit-and-approve']]);
    assert.throws(() => exportReviewed(second, Buffer.concat([bytes, Buffer.from(' ')])), /revision changed/);
    const forged = structuredClone(second);
    forged.turns[0].speaker = 'Someone else';
    assert.throws(() => exportReviewed(forged, bytes), /evidence differs/);
    assert.throws(() => review(second, bytes, batch(first, [approve('FR-0001')])), /Review revision/);
    const fork = review(data, bytes, batch(data, [approve('FR-0006')]));
    assert.throws(() => review(first, bytes, batch(fork, [approve('FR-0001')])), /Review revision/);
    const forgedHistory = structuredClone(second);
    forgedHistory.reviews.at(-1).decisions[0].replacement = 'Display all lockers.';
    assert.throws(() => exportReviewed(forgedHistory, bytes), /history was modified/);
    assert.throws(() => review(data, bytes, batch(data, [approve('FR-9999')])), /Unknown or duplicate/);
    assert.throws(() => review(data, bytes, batch(data, [approve('FR-0001'), approve('FR-0001')])), /Unknown or duplicate/);
    assert.throws(() => review(data, bytes, batch(data, [{
      ...approve('FR-0001'), action: 'edit-and-approve', replacement: 'Valid text\n## Exception Flows',
    }])), /one nonempty plain-text line/);
  });
  await test('rejects malformed, binary, empty and over-limit input, and completes max-scale synthetic export below 30s', () => {
    assert.throws(() => prepare(Buffer.from([0xc3, 0x28])), /valid UTF-8/);
    assert.throws(() => prepare(Buffer.from('binary\0text')), /control/);
    assert.throws(() => prepare(Buffer.from('\r\n \n')), /no utterances/);
    assert.throws(() => prepare(Buffer.from('[00:61:01] Report: Example')), /Invalid timestamp/);
    assert.throws(() => prepare(Buffer.alloc(MAX_SOURCE + 1)), /1 MiB/);
    assert.throws(() => prepare(Buffer.from('Actor: show route\n ' + 'x'.repeat(4096))), /4 KiB/);
    assert.throws(() => prepare(Buffer.from('Show routes.\n'.repeat(5001))), /5,000 turns/);

    const line = 'Show route '.padEnd(208, 'x');
    const max = Buffer.from(`${line}\n`.repeat(4999) + line.padEnd(MAX_SOURCE - 4999 * (line.length + 1), 'x'));
    assert.equal(max.length, MAX_SOURCE);
    const start = performance.now();
    const workset = prepare(max);
    assert.equal(workset.turns.length, 5000);
    const approved = review(workset, max, batch(workset, [{
      ...approve('FR-0001'), note: 'One route is the example; duplicates are unapproved.',
    }]));
    assert.equal(exportReviewed(approved, max).evidence.requirements.length, 1);
    const elapsed = performance.now() - start;
    assert(elapsed < 30_000, `max-size transcript took ${elapsed.toFixed(1)} ms`);
    console.log(`  Transcript max-size prepare + verify/review + export: ${elapsed.toFixed(1)} ms`);
  });
  await test('executes all local commands, refuses overwrite and hands reviewed file to the existing mocked pipeline', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pm-requirements-transcript-'));
    const command = (...args) => spawnSync(process.execPath, args, { cwd: dir, env: testEnv, encoding: 'utf8', timeout: 15_000 });
    const success = (...args) => {
      const result = command(...args);
      assert.equal(result.status, 0, `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
    };
    try {
      await fs.writeFile(path.join(dir, 'input.md'), bytes);
      success(cli, 'transcript', 'prepare', 'input.md', 'workset.json');
      const data = JSON.parse(await fs.readFile(path.join(dir, 'workset.json'), 'utf8'));
      const denied = command(cli, 'transcript', 'export', 'input.md', 'workset.json', 'unreviewed');
      assert.equal(denied.status, 1);
      assert.match(denied.stderr, /Nothing to export/);
      await assert.rejects(fs.stat(path.join(dir, 'unreviewed')), { code: 'ENOENT' });
      await fs.writeFile(path.join(dir, 'decisions.json'), JSON.stringify(batch(data, [
        approve('FR-0001'), { id: 'FR-0006', action: 'approve', flow: 'Exception Flows' },
      ])));
      success(cli, 'transcript', 'review', 'input.md', 'workset.json', 'decisions.json', 'reviewed.json');
      success(cli, 'transcript', 'export', 'input.md', 'reviewed.json', 'delivery');
      const requirements = path.join(dir, 'delivery/requirements.md');
      assert.deepEqual((await new Parser().parse(requirements)).exceptionFlows.map(row => row.id), ['FR-0006']);
      const evidence = JSON.parse(await fs.readFile(path.join(dir, 'delivery/evidence.json'), 'utf8'));
      assert.deepEqual(evidence.requirements.map(row => row.id), ['FR-0001', 'FR-0006']);
      const restore = await fs.readFile(requirements, 'utf8');
      const overwrite = command(cli, 'transcript', 'export', 'input.md', 'reviewed.json', 'delivery');
      assert.equal(overwrite.status, 1);
      assert.match(overwrite.stderr, /EEXIST/);
      assert.equal(await fs.readFile(requirements, 'utf8'), restore);
      const pipeline = spawnSync(process.execPath, ['-r', pipelineMock, cli, 'pipeline', requirements, '-o', 'pipeline-output'], {
        cwd: dir, env: { ...testEnv, TRANSCRIPT_TEST_IDS: 'FR-0001,FR-0006' }, encoding: 'utf8', timeout: 15_000,
      });
      assert.equal(pipeline.status, 0, `${pipeline.error ?? ''}\n${pipeline.stdout}\n${pipeline.stderr}`);
      await fs.stat(path.join(dir, 'pipeline-output/requirements.feature'));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
};
