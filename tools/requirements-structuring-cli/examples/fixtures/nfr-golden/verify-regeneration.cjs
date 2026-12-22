// Re-render deterministic artifacts from recorded live handoffs; never call a provider.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.resolve(__dirname, '../../..');
const TestGenerator = require(path.join(root, 'src/test-generator'));
const GherkinGenerator = require(path.join(root, 'src/gherkin-generator'));
const ReportGenerator = require(path.join(root, 'src/report-generator'));
const { UCSTemplate } = require(path.join(root, 'src/ucs-template'));
const { generateCandidates } = require(path.join(root, 'src/nfr-candidates'));
const { formatCandidateReport } = require(path.join(root, 'src/nfr-candidate-report'));
const { computeConfidenceSummary, DEFAULT_CONFIDENCE_THRESHOLD } = require(path.join(root, 'src/nfr-confidence'));
const { buildContainedChildPath } = require(path.join(root, 'src/security'));
const { readSafeIfExists, writeSafe } = require(path.join(root, 'src/nfr-output'));

// A recorded artifact must be a bounded regular single-link file in its
// declared fixture directory. Never accept a symlink, ambiguous path, or
// other file in place of the recorded handoff.
async function readRecordedFixture(inputDir, filename) {
  const text = await readSafeIfExists(buildContainedChildPath(inputDir, filename));
  if (text === null) throw new Error(`Recorded golden artifact is missing: ${filename}`);
  return text;
}

async function verifyRegeneration() {
  const output = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'nfr-golden-regeneration-'));
  const base = 'password-reset-input';
  for (const overlay of ['neutral', 'pci-dss']) {
    const inputDir = buildContainedChildPath(__dirname, overlay);
    const input = JSON.parse(await readRecordedFixture(inputDir, base + '-ucs.json'));
    const classifications = JSON.parse(await readRecordedFixture(inputDir, base + '-nfr-classifications.json'));
    const tests = new TestGenerator().generate(UCSTemplate.fromJSON(input));
    const generation = generateCandidates(classifications, { overlay });
    assert(generation.candidates.every(c => Object.entries(c.bindings)
      .every(([name, value]) => value === `[NEEDS INPUT: ${name}]`)));
    // #1111: mirrors what NFRGenerator.run() actually computes now (a real, non-null default
    // threshold), since this script hand-builds the same `result` shape run() passes to
    // formatNFRReport rather than calling run() itself.
    const confidenceSummary = computeConfidenceSummary(generation.candidates, DEFAULT_CONFIDENCE_THRESHOLD);
    const report = new ReportGenerator().formatNFRReport({
      notice: 'NFR candidates generated; human input required for all unbound parameters.',
      input, inputKind: 'ucs', classifications, confidenceSummary,
      options: { provider: 'gemini', model: 'gemini-2.5-flash', attributes: [], confidenceThreshold: DEFAULT_CONFIDENCE_THRESHOLD, overlay },
    }) + '\n' + formatCandidateReport(generation);
    const files = {
      [base + '-tests.json']: JSON.stringify(tests, null, 2),
      [base + '.feature']: new GherkinGenerator().generate(tests, input),
      [base + '-nfr-report.md']: report,
    };
    const outputDir = buildContainedChildPath(output, overlay);
    fs.mkdirSync(outputDir, { mode: 0o700 });
    for (const [name, text] of Object.entries(files)) {
      await writeSafe(buildContainedChildPath(outputDir, name), text);
      assert.equal(text, await readRecordedFixture(inputDir, name), `${overlay}/${name} differs`);
    }
    console.log(`${overlay}: 3 deterministic files byte-identical; ${generation.candidates.length} candidates; all bindings placeholders`);
  }
  console.log(`Fresh regenerated files: ${output}`);
  console.log('Provider-derived artifacts remain recorded inputs; this does not prove live-provider repeatability.');
}

if (require.main === module) {
  verifyRegeneration().catch(error => {
    console.error('Golden regeneration failed:', error.message);
    process.exitCode = 1;
  });
}
module.exports = { readRecordedFixture };
