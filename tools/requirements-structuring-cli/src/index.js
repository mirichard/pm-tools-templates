#!/usr/bin/env node

/**
 * Requirements Structuring & Validation CLI
 *
 * LLM-assisted tool implementing the framework from:
 * Li & Zheng (2025) "Enhancing Requirements via Structured Formalization
 * and Process-State Consistency Validation"
 */

// Capture operator invocation consent before loading package configuration.
// The package .env may configure a provider, but cannot authorize its send.
const { setProviderConsentInteraction } = require('./provider-consent');
require('dotenv').config({ quiet: true, path: require('path').resolve(__dirname, '..', '.env') });

const { program } = require('commander');
const chalk = require('chalk');
const fs = require('fs-extra');
const path = require('path');
const inquirer = require('inquirer');
const {
  sanitizeTerminalValue,
  buildSafeOutputPath,
  buildContainedChildPath,
  safeWriteJSON,
  safeWriteText,
  prepareGeneratedOutputRoot,
  sanitizeErrorPayload,
} = require('./security');

const RequirementsParser = require('./parser');
const RequirementsStructurer = require('./structurer');
const UCSTransformer = require('./ucs-transformer');
const TestGenerator = require('./test-generator');
const ConsistencyChecker = require('./consistency-checker');
const FeedbackLoop = require('./feedback-loop');
const ReportGenerator = require('./report-generator');
const AmbiguityDetector = require('./ambiguity-detector');
const GherkinGenerator = require('./gherkin-generator');
const NFRGenerator = require('./nfr-generator');
const { addNFROptions, normalizeNFROptions, configureNFRProvider } = require('./nfr-options');
const { loadNFRInput } = require('./nfr-input');
const { listOverlays } = require('./nfr-overlays');
const { registerTranscript } = require('./transcript-cli');
const { readCommandText, readCommandJSON, deriveSiblingName, distinctOutputPath } = require('./command-io');

function terminalLog(message) {
  const safeMessage = sanitizeTerminalValue(message);
  process.stdout.write(`${safeMessage}\n`);
}

function terminalError(message) {
  const safeMessage = sanitizeTerminalValue(message);
  process.stderr.write(`${safeMessage}\n`);
}

let activeSpinner;
setProviderConsentInteraction(async action => {
  // Ora can consume stdin and redraw over a readline question. Stop it for
  // authorization; restart only after consent has actually succeeded.
  const spinner = activeSpinner;
  const wasSpinning = spinner?.isSpinning === true;
  if (wasSpinning) spinner.stop();
  const approved = await action();
  if (approved === true && wasSpinning) spinner.start();
  return approved;
});

async function startSpinner(message) {
  const { default: ora } = await import('ora');
  activeSpinner = ora({ text: message, discardStdin: false }).start();
  return activeSpinner;
}

function spinnerFail(spinner, message) {
  const safeMessage = sanitizeTerminalValue(message);
  spinner.stop();
  process.stderr.write(`${safeMessage}\n`);
}

/**
 * #1111: mirrors Phase 0's ambiguity gate (below) -- computed elsewhere (NFRGenerator.run(),
 * via nfr-confidence.js) as a pure value, prompted on here, the same separation Phase 0 keeps
 * between AmbiguityDetector (computes readinessScore) and this file (gates on it). Called from
 * both the standalone generate-nfr command and the pipeline's NFR phase so the two invocation
 * paths behave identically. READY never prompts. NEEDS CLARIFICATION defaults to proceeding
 * (matches Phase 0's warnings gate). NOT READY still only prompts (default: decline) rather than
 * hard-blocking like Phase 0's not_ready: every candidate already ships with unbound
 * `[NEEDS INPUT: ...]` placeholders needing human binding regardless of confidence, so nothing
 * here is ever auto-approved the way an unresolved ambiguous requirement could let downstream
 * structuring silently fabricate intent -- the AC asks for an interactive pause, not an
 * unconditional halt.
 * @returns {Promise<boolean>} true to proceed, false if the user declined
 */
async function gateOnConfidence(confidenceSummary) {
  const { readinessLabel, review, total, threshold } = confidenceSummary;
  if (readinessLabel === 'READY') return true;
  const message = `NFR review: ${review} of ${total} candidate(s) are below the confidence `
    + `threshold (${threshold}) — readiness: ${readinessLabel}. Proceed anyway?`;
  const { proceedAnyway } = await inquirer.prompt([
    { type: 'confirm', name: 'proceedAnyway', message, default: readinessLabel !== 'NOT READY' },
  ]);
  return proceedAnyway;
}

// CLI Header
terminalLog(
  chalk.blue.bold(`
┌─────────────────────────────────────────────────────────────┐
│       Requirements Structuring & Validation CLI             │
│    LLM-Assisted Use Case Specification Framework            │
└─────────────────────────────────────────────────────────────┘
`)
);

program
  .name('pm-requirements')
  .description(
    'Structure natural language requirements, generate test cases, and validate consistency'
  )
  .version('1.2.0');

registerTranscript(program, terminalLog, terminalError);

// ─── init ────────────────────────────────────────────────────────────────────
program
  .command('init')
  .description('Copy the blank requirements input template to the current directory')
  .action(async () => {
    const templateSrc = path.resolve(__dirname, '..', 'templates', 'requirements-input.md');
    const root = process.cwd();
    const templateDest = buildContainedChildPath(root, 'requirements-input.md');
    let existing = null;
    try { existing = await fs.lstat(templateDest); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }

    if (existing) {
      if (!existing.isFile() || existing.nlink !== 1) {
        throw new Error('Requirements input destination must be a regular single-link file.');
      }
      const { overwrite } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'overwrite',
          message: 'requirements-input.md already exists. Overwrite?',
          default: false,
        },
      ]);
      if (!overwrite) {
        terminalLog(chalk.yellow('Skipped.'));
        return;
      }
    }

    const templateText = await fs.readFile(templateSrc, 'utf8');
    await safeWriteText(templateDest, templateText, 'utf8', {
      rootDir: root, exclusive: existing === null, expectedIdentity: existing
    });
    terminalLog(chalk.green('✓ Created requirements-input.md'));
    terminalLog(chalk.dim('  Fill in the template, then run: pm-requirements structure requirements-input.md'));
  });

// ─── detect ──────────────────────────────────────────────────────────────────
program
  .command('detect <input-file>')
  .description('Phase 0: Scan requirements for ambiguities before structuring')
  .option('-o, --output <file>', 'Save findings to Markdown report', null)
  .action(async (inputFile, opts) => {
    const spinner = await startSpinner('Scanning for ambiguities (Phase 0)...');
    try {
      const rawContent = readCommandText(inputFile);
      const detector = new AmbiguityDetector();
      const result = await detector.detect(rawContent);
      spinner.succeed('Ambiguity scan complete');

      terminalLog(detector.formatFindings(result));

      // Resolve both destinations before saving either output.
      const outputPath = opts.output ? distinctOutputPath(opts.output, inputFile) : null;
      const jsonPath = opts.output
        ? deriveSiblingName(opts.output, '.md', '.json')
        : deriveSiblingName(inputFile, '.md', '-ambiguity.json');
      const safeJsonPath = distinctOutputPath(jsonPath, inputFile, ...(outputPath ? [outputPath] : []));
      if (outputPath) {
        const markdown = detector.formatMarkdown(result);
        await safeWriteText(outputPath, markdown);
        terminalLog(chalk.green(`✓ Report saved to ${outputPath}`));
      }
      await safeWriteJSON(safeJsonPath, result, { spaces: 2 });
      terminalLog(chalk.dim(`  → ${safeJsonPath}`));
    } catch (err) {
      spinnerFail(spinner, err && err.message ? err.message : String(err));
      process.exit(1);
    }
  });

// ─── structure ───────────────────────────────────────────────────────────────
program
  .command('structure <input-file>')
  .description('Phase 1: Convert natural language requirements to formal structure (Eq. 1)')
  .option('-o, --output <file>', 'Output file path', null)
  .action(async (inputFile, opts) => {
    const spinner = await startSpinner('Parsing requirements...');
    try {
      const parser = new RequirementsParser();
      const parsed = await parser.parse(inputFile);
      spinner.text = 'Structuring requirements via LLM (Phase 1)...';

      const structurer = new RequirementsStructurer();
      const structured = await structurer.structure(parsed);
      spinner.succeed('Requirements structured');

      const outputPath = opts.output || deriveSiblingName(inputFile, '.md', '-structured.json');
      const safeOutputPath = distinctOutputPath(outputPath, inputFile);
      await safeWriteJSON(safeOutputPath, structured, { spaces: 2 });
      terminalLog(chalk.green(`✓ Formal structure saved to ${safeOutputPath}`));
      terminalLog(chalk.dim(`  Business objects identified: ${(structured.businessObjects || []).join(', ')}`));
    } catch (err) {
      spinnerFail(spinner, err && err.message ? err.message : String(err));
      process.exit(1);
    }
  });

// ─── transform ───────────────────────────────────────────────────────────────
program
  .command('transform <structured-file>')
  .description('Phase 2: Convert formal structure to UCS template')
  .option('-o, --output <file>', 'Output file path', null)
  .option('--deterministic', 'Use deterministic transform (no LLM)', false)
  .action(async (structuredFile, opts) => {
    const spinner = await startSpinner('Loading structured requirements...');
    try {
      const formalStructure = readCommandJSON(structuredFile);
      const transformer = new UCSTransformer();

      let ucs;
      if (opts.deterministic) {
        spinner.text = 'Transforming to UCS template (deterministic)...';
        ucs = transformer.transformDeterministic(formalStructure);
      } else {
        spinner.text = 'Transforming to UCS template via LLM (Phase 2)...';
        ucs = await transformer.transform(formalStructure);
      }
      spinner.succeed('UCS template generated');

      const outputPath = opts.output || deriveSiblingName(structuredFile, '-structured.json', '-ucs.json');
      const safeOutputPath = distinctOutputPath(outputPath, structuredFile);
      await safeWriteJSON(safeOutputPath, ucs.toJSON ? ucs.toJSON() : ucs, { spaces: 2 });
      terminalLog(chalk.green(`✓ UCS template saved to ${safeOutputPath}`));
    } catch (err) {
      spinnerFail(spinner, err && err.message ? err.message : String(err));
      process.exit(1);
    }
  });

// ─── generate-tests ──────────────────────────────────────────────────────────
program
  .command('generate-tests <ucs-file>')
  .description('Algorithm 1: Generate test cases from UCS flows')
  .option('-o, --output <file>', 'Output file path', null)
  .action(async (ucsFile, opts) => {
    const spinner = await startSpinner('Loading UCS template...');
    try {
      const ucsData = readCommandJSON(ucsFile);
      const generator = new TestGenerator();
      const testCases = generator.generate(ucsData);
      spinner.succeed(`Generated ${testCases.length} test case(s)`);

      const outputPath = opts.output || deriveSiblingName(ucsFile, '-ucs.json', '-tests.json');
      const safeOutputPath = distinctOutputPath(outputPath, ucsFile);
      await safeWriteJSON(safeOutputPath, testCases, { spaces: 2 });
      terminalLog(chalk.green(`✓ Test cases saved to ${safeOutputPath}`));
      terminalLog(generator.formatSummary(testCases));
    } catch (err) {
      spinnerFail(spinner, err && err.message ? err.message : String(err));
      process.exit(1);
    }
  });

// ─── validate ────────────────────────────────────────────────────────────────
program
  .command('validate <ucs-file>')
  .description('Algorithms 2 & 3: Validate UCS consistency against diagrams')
  .option('--activity <file>', 'Business process model JSON (activity diagram)')
  .option('--state <files...>', 'State model JSON file(s)')
  .action(async (ucsFile, opts) => {
    try {
      const ucsData = readCommandJSON(ucsFile);
      const checker = new ConsistencyChecker();

      const options = {};

      if (opts.activity) {
        options.bpm = readCommandJSON(opts.activity);
      }

      if (opts.state) {
        options.stateModels = [];
        for (const stateFile of opts.state) {
          options.stateModels.push(readCommandJSON(stateFile));
        }
      }

      if (!opts.activity && !opts.state) {
        terminalLog(chalk.yellow('No diagram files provided. Use --activity and/or --state.'));
        return;
      }

      const results = checker.validateAll(ucsData, options);
      terminalLog(sanitizeTerminalValue(checker.formatReport(results)));

      if (results.totalViolations === 0) {
        terminalLog(chalk.green('\n✓ All consistency checks passed'));
      } else {
        terminalLog(chalk.red(`\n✗ ${results.totalViolations} violation(s) found — review and correct the UCS`));
      }
    } catch (err) {
      terminalError(chalk.red(`Error: ${sanitizeErrorPayload(err && err.message ? err.message : String(err)).message || 'Unknown error'}`));
      process.exit(1);
    }
  });

// ─── review ──────────────────────────────────────────────────────────────────
program
  .command('review <ucs-file> <test-cases-file>')
  .description('Feedback loop: LLM-assisted gap analysis and requirement refinement')
  .option('-o, --output <file>', 'Output file for refined UCS', null)
  .action(async (ucsFile, testCasesFile, opts) => {
    try {
      const ucsData = readCommandJSON(ucsFile);
      const testCases = readCommandJSON(testCasesFile);

      const feedbackLoop = new FeedbackLoop();
      const result = await feedbackLoop.run(ucsData, testCases);

      const { passResults } = result;
      terminalLog(chalk.cyan('\n📊 Feedback Loop Summary:'));
      terminalLog(`  Gaps found: ${passResults.gaps}`);
      terminalLog(`  Additional test suggestions: ${passResults.additionalTests}`);
      terminalLog(`  Implicit requirements: ${passResults.implicitReqs}`);
      terminalLog(`  Suggestions accepted: ${passResults.accepted}`);

      if (passResults.accepted > 0) {
        const outputPath = opts.output || deriveSiblingName(ucsFile, '.json', '-refined.json');
        const safeOutputPath = distinctOutputPath(outputPath, ucsFile, testCasesFile);
        await safeWriteJSON(safeOutputPath, result.updatedUCS, { spaces: 2 });
        terminalLog(chalk.green(`\n✓ Refined UCS saved to ${safeOutputPath}`));
      }
    } catch (err) {
      terminalError(chalk.red(`Error: ${sanitizeErrorPayload(err && err.message ? err.message : String(err)).message || 'Unknown error'}`));
      process.exit(1);
    }
  });

// ─── generate-gherkin ────────────────────────────────────────────────────────
program
  .command('generate-gherkin <test-cases-file>')
  .description('Generate Gherkin .feature file from test cases')
  .requiredOption('--ucs <file>', 'UCS JSON file (needed for feature metadata)')
  .option('-o, --output <file>', 'Output .feature file path', null)
  .action(async (testCasesFile, opts) => {
    const spinner = await startSpinner('Generating Gherkin feature file...');
    try {
      const testCases = readCommandJSON(testCasesFile);
      const ucs = readCommandJSON(opts.ucs);

      const gherkin = new GherkinGenerator();
      const outputPath = opts.output || deriveSiblingName(testCasesFile, '-tests.json', '.feature');
      const safeOutputPath = distinctOutputPath(outputPath, testCasesFile, opts.ucs);
      await gherkin.generateFile(testCases, ucs, safeOutputPath);
      spinner.succeed('Gherkin feature file generated');
      terminalLog(chalk.green(`✓ Feature file saved to ${safeOutputPath}`));
    } catch (err) {
      spinnerFail(spinner, err && err.message ? err.message : String(err));
      process.exit(1);
    }
  });

// ─── generate-nfr ────────────────────────────────────────────────────────────
addNFROptions(program.command('generate-nfr [input-file]'))
  .description('Generate NFR candidates from structured requirements or UCS JSON')
  .option('-o, --output <dir>', 'Output directory', './output')
  .option('--list-overlays', 'List available overlays without reading input or calling an LLM')
  .option('--force', 'Overwrite existing NFR output, including manual edits')
  .action(async (inputFile, opts) => {
    const spinner = await startSpinner('Loading NFR input...');
    let restoreProvider = () => {};
    try {
      const options = normalizeNFROptions(opts);
      if (opts.listOverlays) {
        spinner.stop();
        for (const overlay of listOverlays()) terminalLog(overlay.label);
        return;
      }
      restoreProvider = configureNFRProvider(options);
      const input = await loadNFRInput(inputFile);
      const generator = new NFRGenerator();
      const baseName = path.basename(inputFile, path.extname(inputFile)).replace(/-(?:structured|ucs)(?:-refined)?$/, '');
      const result = await generator.run(input, { ...options, baseName });
      spinner.succeed('NFR classification and candidate generation complete');
      terminalLog(chalk.yellow(result.notice));
      terminalLog(chalk.green(`✓ NFR candidate report saved to ${result.reportPath}`));
      terminalLog(chalk.green(`✓ NFR classification JSON handoff saved to ${result.classificationPath}`));
      terminalLog(`  Readiness: ${result.confidenceSummary.readinessLabel} `
        + `(${result.confidenceSummary.accepted} accepted, ${result.confidenceSummary.review} need review, `
        + `${result.confidenceSummary.total} total)`);
      if (!(await gateOnConfidence(result.confidenceSummary))) {
        terminalLog(chalk.yellow('  Declined — review the low-confidence candidates before treating this run as final.'));
        process.exitCode = 1;
      }
    } catch (err) {
      spinnerFail(spinner, err && err.message ? err.message : String(err));
      process.exitCode = 1;
    } finally {
      restoreProvider();
    }
  });

// ─── pipeline ────────────────────────────────────────────────────────────────
addNFROptions(program.command('pipeline <input-file>'))
  .description('Full 5-phase pipeline per Li & Zheng (2025)')
  .option('--activity <file>', 'Business process model JSON')
  .option('--state <files...>', 'State model JSON file(s)')
  .option('-o, --output-dir <dir>', 'Output directory', './output')
  .option('--output <dir>', 'Alias for --output-dir')
  .action(async (inputFile, opts) => {
    let restoreProvider = () => {};
    try {
      const nfrOptions = normalizeNFROptions(opts);
      restoreProvider = configureNFRProvider(nfrOptions);
      const outputDir = buildSafeOutputPath(opts.output || opts.outputDir);
      await prepareGeneratedOutputRoot(outputDir);
      const baseName = path.basename(inputFile, path.extname(inputFile));
      // ═══ Phase 0: Ambiguity Detection ═══════════════════════════════════════
      terminalLog(chalk.blue.bold('\n═══ Phase 0: Ambiguity Detection ═══'));
      const rawContent = readCommandText(inputFile);
      const detector = new AmbiguityDetector();
      const spinnerA = await startSpinner('Scanning for ambiguities...');
      const ambiguityResult = await detector.detect(rawContent);
      spinnerA.succeed('Ambiguity scan complete');

      terminalLog(detector.formatFindings(ambiguityResult));

      // Save ambiguity report
      const ambiguityJsonPath = buildContainedChildPath(outputDir, `${baseName}-ambiguity.json`);
      await safeWriteJSON(ambiguityJsonPath, ambiguityResult, { spaces: 2, rootDir: outputDir });
      const ambiguityMdPath = buildContainedChildPath(outputDir, `${baseName}-ambiguity-report.md`);
      await safeWriteText(ambiguityMdPath, detector.formatMarkdown(ambiguityResult), 'utf8', { rootDir: outputDir });
      terminalLog(chalk.dim(`  → ${ambiguityJsonPath}`));
      terminalLog(chalk.dim(`  → ${ambiguityMdPath}`));

      // Gate: block pipeline if NOT READY
      if (ambiguityResult.summary.readinessScore === 'not_ready') {
        terminalLog(chalk.red.bold('\n  Pipeline halted — requirements are not ready.'));
        terminalLog(chalk.red('  Resolve blockers with stakeholders and re-run.'));
        return;
      }

      if (ambiguityResult.summary.readinessScore === 'needs_clarification') {
        const { proceedAnyway } = await inquirer.prompt([
          {
            type: 'confirm',
            name: 'proceedAnyway',
            message: 'Warnings found. Proceed to structuring anyway?',
            default: true,
          },
        ]);
        if (!proceedAnyway) return;
      }

      // ═══ Phase 1: Requirement Structuring ══════════════════════════════════
      terminalLog(chalk.blue.bold('\n═══ Phase 1: Requirement Structuring ═══'));
      const parser = new RequirementsParser();
      const parsed = await parser.parse(inputFile);

      const spinner1 = await startSpinner('Structuring via LLM...');
      const structurer = new RequirementsStructurer();
      const structured = await structurer.structure(parsed);
      spinner1.succeed('Phase 1 complete');

      const structuredPath = buildContainedChildPath(outputDir, `${baseName}-structured.json`);
      await safeWriteJSON(structuredPath, structured, { spaces: 2, rootDir: outputDir });
      terminalLog(chalk.dim(`  → ${structuredPath}`));

      const { proceed: proceed1 } = await inquirer.prompt([
        { type: 'confirm', name: 'proceed', message: 'Review complete. Proceed to Phase 2?', default: true },
      ]);
      if (!proceed1) return;

      // ═══ Phase 2: UCS Template + Test Case Generation ═════════════════════
      terminalLog(chalk.blue.bold('\n═══ Phase 2: UCS Template + Test Cases ═══'));
      const spinner2 = await startSpinner('Generating UCS template...');
      const transformer = new UCSTransformer();
      const ucs = await transformer.transform(structured);
      spinner2.succeed('UCS template generated');

      const ucsPath = buildContainedChildPath(outputDir, `${baseName}-ucs.json`);
      await safeWriteJSON(ucsPath, ucs.toJSON ? ucs.toJSON() : ucs, { spaces: 2, rootDir: outputDir });

      const generator = new TestGenerator();
      const testCases = generator.generate(ucs);
      const testsPath = buildContainedChildPath(outputDir, `${baseName}-tests.json`);
      await safeWriteJSON(testsPath, testCases, { spaces: 2, rootDir: outputDir });

      terminalLog(chalk.dim(`  → ${ucsPath}`));
      terminalLog(chalk.dim(`  → ${testsPath} (${testCases.length} test cases)`));
      terminalLog(generator.formatSummary(testCases));

      // Generate Gherkin .feature file
      const gherkin = new GherkinGenerator();
      const ucsJSON2 = ucs.toJSON ? ucs.toJSON() : ucs;
      const featurePath = buildContainedChildPath(outputDir, `${baseName}.feature`);
      const safeFeaturePath = featurePath;
      await gherkin.generateFile(testCases, ucsJSON2, safeFeaturePath);
      terminalLog(chalk.dim(`  → ${safeFeaturePath} (Gherkin/BDD)`));

      // ═══ NFR Phase: after UCS, test cases and Gherkin ═════════════════════
      terminalLog(chalk.blue.bold('\n═══ NFR Phase ═══'));
      const nfrGenerator = new NFRGenerator();
      const nfrResult = await nfrGenerator.run(ucsJSON2, { ...nfrOptions, output: outputDir, baseName });
      terminalLog(chalk.yellow(nfrResult.notice));
      terminalLog(chalk.dim(`  → ${nfrResult.reportPath}`));
      terminalLog(`  Readiness: ${nfrResult.confidenceSummary.readinessLabel} `
        + `(${nfrResult.confidenceSummary.accepted} accepted, ${nfrResult.confidenceSummary.review} need review, `
        + `${nfrResult.confidenceSummary.total} total)`);
      if (!(await gateOnConfidence(nfrResult.confidenceSummary))) return;

      const { proceed: proceed2 } = await inquirer.prompt([
        { type: 'confirm', name: 'proceed', message: 'Review complete. Proceed to Phase 3?', default: true },
      ]);
      if (!proceed2) return;

      // ═══ Phase 3: Test Case Review + Iterative Refinement ═════════════════
      terminalLog(chalk.blue.bold('\n═══ Phase 3: Feedback Loop ═══'));
      const feedbackLoop = new FeedbackLoop();
      const ucsJSON = ucs.toJSON ? ucs.toJSON() : ucs;
      const feedbackResult = await feedbackLoop.run(ucsJSON, testCases);

      let currentUCS = feedbackResult.updatedUCS;
      if (feedbackResult.suggestions.length > 0) {
        const refinedPath = buildContainedChildPath(outputDir, `${baseName}-ucs-refined.json`);
        await safeWriteJSON(refinedPath, currentUCS, { spaces: 2, rootDir: outputDir });
        terminalLog(chalk.dim(`  → ${refinedPath}`));
      }

      // ═══ Phase 4: Consistency Validation — Activity Diagram ════════════════
      if (opts.activity) {
        terminalLog(chalk.blue.bold('\n═══ Phase 4: Activity Diagram Consistency ═══'));
        const bpm = readCommandJSON(opts.activity);
        const checker = new ConsistencyChecker();
        const processResult = checker.validateWithProcess(currentUCS, bpm);

        if (processResult.violations.length === 0) {
          terminalLog(chalk.green('  ✓ Rules 1 & 2: No violations'));
        } else {
          for (const v of processResult.violations) {
            terminalLog(chalk.red(`  ✗ Rule ${v.rule}: ${v.message}`));
          }
        }
      } else {
        terminalLog(chalk.dim('\n═══ Phase 4: Skipped (no --activity provided) ═══'));
      }

      // ═══ Phase 5: Consistency Validation — State Machine ══════════════════
      if (opts.state) {
        terminalLog(chalk.blue.bold('\n═══ Phase 5: State Machine Consistency ═══'));
        const checker = new ConsistencyChecker();
        for (const stateFile of opts.state) {
          const sm = readCommandJSON(stateFile);
          const stateResult = checker.validateWithState(currentUCS, sm);

          terminalLog(chalk.cyan(`  ${sm.businessObjectName}:`));
          if (stateResult.violations.length === 0) {
            terminalLog(chalk.green('    ✓ Rule 3: No violations'));
          } else {
            for (const v of stateResult.violations) {
              terminalLog(chalk.red(`    ✗ ${v.message}`));
            }
          }
        }
      } else {
        terminalLog(chalk.dim('\n═══ Phase 5: Skipped (no --state provided) ═══'));
      }

      // ═══ Generate Human-Readable Reports ══════════════════════════════════
      terminalLog(chalk.blue.bold('\n═══ Generating Reports ═══'));

      const checker = new ConsistencyChecker();
      const validationResults = { totalViolations: 0 };

      if (opts.activity) {
        const bpm = readCommandJSON(opts.activity);
        validationResults.processResult = checker.validateWithProcess(currentUCS, bpm);
        validationResults.totalViolations += validationResults.processResult.violations.length;
      }
      if (opts.state) {
        validationResults.stateResults = [];
        for (const stateFile of opts.state) {
          const sm = readCommandJSON(stateFile);
          const sr = checker.validateWithState(currentUCS, sm);
          sr.businessObjectName = sm.businessObjectName;
          validationResults.stateResults.push(sr);
          validationResults.totalViolations += sr.violations.length;
        }
      }

      const reportGen = new ReportGenerator();
      const reportFiles = await reportGen.generateAll({
        ucs: ucsJSON,
        testCases,
        validationResults: (opts.activity || opts.state) ? validationResults : null,
        refinedUcs: currentUCS !== ucsJSON ? currentUCS : null,
        outputDir,
        baseName,
      });
      reportFiles.push(nfrResult.reportPath);

      for (const f of reportFiles) {
        terminalLog(chalk.dim(`  → ${f}`));
      }

      terminalLog(chalk.green.bold('\n✓ Pipeline complete'));
      terminalLog(chalk.dim(`  All artifacts saved to ${outputDir}/`));
      terminalLog(chalk.cyan('\n  Human-readable reports (Markdown):'));
      for (const f of reportFiles) {
        terminalLog(chalk.cyan(`    • ${path.basename(f)}`));
      }
      terminalLog(chalk.cyan('\n  BDD/Gherkin:'));
      terminalLog(chalk.cyan(`    • ${baseName}.feature`));
    } catch (err) {
      if (activeSpinner?.isSpinning) activeSpinner.stop();
      const diagnostic = sanitizeErrorPayload(err && err.message ? err.message : String(err));
      terminalError(chalk.red(`Pipeline error: ${diagnostic.message || 'Unknown error'}`));
      process.exitCode = 1;
    } finally {
      restoreProvider();
    }
  });

if (require.main === module) {
  program.parse();
}

module.exports = {
  sanitizeTerminalValue,
  validateStructuredResponse: require('./security').validateStructuredResponse,
  buildSafeOutputPath,
  buildContainedChildPath,
  sanitizeErrorPayload,
  safeWriteText: require('./security').safeWriteText,
  safeWriteJSON: require('./security').safeWriteJSON,
  gateOnConfidence,
};
