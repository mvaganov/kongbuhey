#!/usr/bin/env node
// Failed CLI runs since the last test run (tools/exit_log.js): shell pipelines can hide a failure, so list them
// loudly at the end. Entries the suite itself causes are discarded.
const _isHelpRun = process.argv.some(a => a === '--help' || a === '-h');
const _toolErrors = _isHelpRun ? [] : require('./tools/exit_log.js').takeAll();
process.env.KONGBUHEY_TEST_RUN = '1';   // child CLIs: failures the suites provoke on purpose stay out of the agent log (tools/exit_log.js)
process.on('exit', () => {
	if (_isHelpRun) return;
	require('./tools/exit_log.js').takeAll();
	if (!_toolErrors.length) return;
	console.log(`\n!!! ${_toolErrors.length} CLI run(s) FAILED since the last test run (check they were noticed and redone):`);
	for (const e of _toolErrors.slice(-20)) console.log(`!!!   ${e.at || ''} ${e.tool || '?'} exit ${e.code} ${e.args || ''}\n!!!      ${e.error || ''}`);
});

// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('./data/constants.js') : (typeof window !== 'undefined' ? window : {});
/**
 * test.js - Unified Test Runner for Kongbuhey
 *
 * Executes the complete validation pipeline with FAIL-FAST behavior, in the stages listed in STAGES below; what each stage
 * checks is in printHelp() (`node test.js --help`), the one place it is described. Stages 0-5 are inline checks of the data
 * and generator; stages 6-8 run the test/ suites, each registered in the runSuiteStage() call of its stage.
 *
 * Usage:
 *   node test.js                 # Fast default (about a minute): lint + data + sampled generation + suites
 *   node test.js --full          # Also sweep generation over every unit, CLI --help, generation bench (tools/bench_generation.js)
 *   node test.js <source>        # Validate specific source (e.g. node test.js studytext21)
 *   node test.js -v, --verbose   # Display detailed breakdown per stage
 *   node test.js --only a,b      # Only these slower checks (sweep, browser, bench, cli, sim; tools/checks.js), nothing else
 *   node test.js --repo <dir>    # Testing a copy (agents: /tmp/kb): the flag and check state go to the real repo <dir>
 *   node test.js --no-samples    # Skip the sample sentences for units added since the last commit
 *
 * Slower checks and the ]test_full.txt flag (tools/checks.js): every run notes which slower checks are due because files they
 * watch changed since they last passed, and keeps the flag file ]test_full.txt in the repo root while any is due (the pre-commit
 * hook blocks commits until then). `--full` or `--only <due checks>` (what `node tools/flags.js resolve` runs) clears it.
 */

function printHelp() {
	console.log(`test.js - Unified Fast-Failing Validation Suite for Kongbuhey (pure JS)

USAGE:
  node test.js [source] [options]

VALIDATION STAGES (fails fast on the first error):
  [0/9] Code Quality & Static Hygiene  ESLint (errors fail, warnings are counted), particle/suffix foreign keys, no magic unit
                                       ids or new Hangul literals in engine code, no trailing whitespace in data.js
  [1/9] Schema & Data Integrity        data.js rows: sequential IDs (0..N-1), Korean and English present, valid POS and
                                       PriorityScore, nouns have tags, SemanticData objects, merged aliases not referenced
  [2/9] Schema Taxonomy & Tag Hygiene  schema_summary.json valid; no ghost tag specs, unregistered or mis-cased selection
                                       tags, or starved candidate pools
  [3/9] Homonym Dictionary Sync        homonyms.js loads, has > 2,000 tokens and 0 broken confusable links
  [4/9] Generation Smoke               tools/exhaustive.js, seed 1, on fixed id ranges (--full: every unit, "Generation
                                       Sweep"): 0 morphology/validation errors; a crash test, not a correctness oracle
  [5/9] Text Analyzer Passage Check    every ingested study text (INGESTED_STUDY_TEXTS, local/studytexts.js): 0 curriculum gaps
  [6/9] Language Engine Suites         concord F1-F11, semantic sets, pronunciation, English transliteration, analyzer
                                       modules, golden sentence fixtures
  [7/9] App & Page Suites              webapp/flashcards page load (jsdom with --full), fc2 rules/wiring/UI/trace/simulator,
                                       flashcard decks, listen_practice, spreadsheet UI
  [8/9] Repo Tooling Suites            flag files and pre-commit hook, content hygiene, select.js API; with --full also the
                                       CLI --help check and the generation bench
  Each suite in 6-8 must exit 0 and report its assertion count (test/suite_summary.js).

OPTIONS:
  <source>             Target curriculum source (e.g. studytext21, class2012) for scoped validation
  -v, --verbose        Include detailed per-stage breakdown and logs
  --full               Everything, including every slower check (tools/checks.js); clears ]test_full.txt when it passes
  --only a,b           Run only these slower checks (sweep, browser, bench, cli, sim); what node tools/flags.js resolve uses
  --repo <dir>         When testing a copy: read and write the flag and check state in the real repo <dir>
  --no-samples         Skip the 3 sample sentences printed for each unit added since the last commit (tools/new_unit_samples.js)
  -h, --help           Display this help text and exit

KEY LLM WORKFLOW PATTERNS:
  Full curriculum verification:  node test.js
  Verify specific passage batch: node test.js studytext22
  Verbose stage output:          node test.js -v
`);
}

const path = require('path');
const fs = require('fs');

const DATA_PATH = path.resolve(__dirname, 'data/data.js');
const HOMONYMS_PATH = path.resolve(__dirname, 'data/homonyms.js');
const SCHEMA_ANALYSIS_PATH = path.resolve(__dirname, 'schema_analysis.js');
const EXHAUSTIVE_PATH = path.resolve(__dirname, 'tools/exhaustive.js');
const TEXT_ANALYZER_PATH = path.resolve(__dirname, 'tools/text_analyzer.js');
const STUDYTEXTS_PATH = path.resolve(__dirname, 'local/studytexts.js');
const { validateLanguageUnitSemanticSelection } = require('./tools/unit_semantics.js');

// Known fully-ingested passages that must ALWAYS have 0 gaps (regression tests)
const INGESTED_STUDY_TEXTS = ["studytext12", "studytext21", K.STUDYTEXT22, "studytext31", "studytext41", "studytext42", "studytext51", "studytext52", "studytext61", "studytext62", "studytext71", "studytext72", "studytext81", "studytext82", "studytext101", "studytext102", "studytext111", "studytext112", "studytext121", "studytext122", "studytext131", "studytext132", "studytext141", "studytext142", "studytext151", "studytext152", "studytext161", "studytext162"];

// Fixed ID ranges for the default (fast) generation smoke test; --full sweeps every unit instead.
const SMOKE_RANGES = ['0-14', '700-714', '1500-1514'];

// Slower checks, their state and the ]test_full.txt flag: tools/checks.js (see the header).
const Checks = require('./tools/checks.js');

// Runs ESLint (config: eslint.config.js). Errors fail the suite; warnings are only counted.
function runEslint() {
	const eslintBin = path.resolve(__dirname, 'node_modules', 'eslint', 'bin', 'eslint.js');
	if (!fs.existsSync(eslintBin)) return { skipped: true };
	const child_process = require('child_process');
	const res = child_process.spawnSync(process.execPath, [eslintBin, '.', '--format', 'json', '--cache', '--cache-location', path.resolve(__dirname, 'node_modules', '.cache', 'eslint', '.eslintcache')], {
		cwd: __dirname, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
	});
	let report;
	try { report = JSON.parse(res.stdout); } catch (_) {
		failFast("Stage 0 (ESLint)", res.stderr || res.stdout || 'ESLint produced no parsable output');
	}
	let errors = 0, warnings = 0;
	const lines = [];
	for (const f of report) {
		for (const m of f.messages) {
			if (m.severity === 2) {
				errors++;
				if (lines.length < 15) lines.push(`  ${path.relative(__dirname, f.filePath)}:${m.line}  ${m.ruleId}  ${m.message}`);
			} else {
				warnings++;
			}
		}
	}
	if (errors > 0) {
		failFast("Stage 0 (ESLint)", `${errors} ESLint error(s):\n${lines.join('\n')}\n\nRun 'npm run lint' for the full list.`);
	}
	return { errors, warnings };
}

// Printed in the header and on every failure: seeded goldens (fc2 trace, bench hashes) can differ between Node versions and OSes.
const PLATFORM = `node ${process.version}, ${process.platform} ${process.arch}`;

// Flag files (]name in the repo root) block commits until reviewed. Any flag written or rewritten during this run, by a suite or the
// bench, is named at the end (and on failure) so it is not first discovered when the pre-commit hook refuses. ]test_full.txt has its
// own "slower checks due" line, so it is skipped here.
let flagRepo = __dirname, flagBefore = {};
// Agent telemetry (tools/agent_log.js, docs/agent_telemetry_design.md): one "tr" event per run, written into the real repo
let runStart = Date.now(), runMode = 'default';
function logRun(ok, stage = '') {
	try { require('./tools/agent_log.js').append('tr', null, { ok: ok ? 1 : 0, st: stage, s: ((Date.now() - runStart) / 1000).toFixed(0), md: runMode }, { repo: flagRepo }); } catch (_) { /* never fail the run */ }
}
function readFlagFiles(repo) {
	const out = {};
	try { for (const f of fs.readdirSync(repo)) if (f.startsWith(']')) out[f] = fs.readFileSync(path.join(repo, f), 'utf8'); } catch (err) { /* repo unreadable: no flags to report */ }
	return out;
}
function flagsWrittenLines() {
	const now = readFlagFiles(flagRepo);
	return Object.keys(now).filter(f => f !== Checks.FLAG && now[f] !== flagBefore[f]).map(f => `flag file written: review '${f}' before committing (${now[f].split('\n')[0].replace(/^\S+\s+/, '')})`);
}

// Soft tier (tools/expeditor.js): unfinished_work.txt in the repo root lists non-blocking work; refreshed at the end of every run.
let lastLintWarnings;
function expeditorLine() {
	try { const E = require('./tools/expeditor.js'); return E.summaryLine(E.run({ repo: flagRepo, lintWarnings: lastLintWarnings })); } catch (err) { return `(expeditor failed: ${err.message})`; }
}

function failFast(stageName, errorDetail) {
	console.error(`\n======================================================`);
	console.error(`[FAIL FAST] Test Suite Failed at: ${stageName}`);
	console.error(`Platform: ${PLATFORM}`);
	console.error(`======================================================`);
	console.error(errorDetail);
	for (const l of flagsWrittenLines()) console.error(`\n>>> ${l}`);
	console.error(`\n${expeditorLine()}`);
	console.error(`\nExecution aborted immediately to prevent cascading issues.`);
	logRun(false, stageName);
	process.exit(1);
}

const { suiteAssertionCount } = require('./test/suite_summary.js');

// Stage names, in run order: the progress lines, failure headers and the final "ALL N STAGES PASSED" come from this list.
const STAGES = [
	'Code Quality & Static Hygiene',
	'Schema & Data Integrity',
	'Schema Taxonomy & Tag Hygiene',
	'Homonym Dictionary Sync',
	'Generation Smoke',             // "Generation Sweep" with --full
	'Text Analyzer Passage Check',
	'Language Engine Suites',
	'App & Page Suites',
	'Repo Tooling Suites'
];
const stageLine = (n, name = STAGES[n]) => `[${n}/${STAGES.length}] ${name} `.padEnd(41, '.') + ' ';

/**
 * Stages 6-8: run each suite as a child process, in order, failing fast. A suite must exit 0, report its assertion count
 * (test/suite_summary.js) and not print a non-zero "FAILED:" total. Prints the PASS line, then the suites that took >= 1 s.
 */
function runSuiteStage(n, suites) {
	const stage = `Stage ${n} (${STAGES[n]})`;
	process.stdout.write(stageLine(n));
	const child_process = require('child_process');
	let totalAssertions = 0;
	const timings = [], echoed = [];
	for (const s of suites) {
		const t0 = Date.now();
		let out;
		try {
			out = child_process.execFileSync(process.execPath, [s.path, ...(s.args || [])], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
		} catch (err) {
			failFast(`${stage}: ${s.name}`, [err.stdout, err.stderr].filter(Boolean).join('\n') || err.message);   // both streams: suites print [FAIL] lines to stderr
		}
		timings.push({ name: s.name, ms: Date.now() - t0 });
		if (s.echo) echoed.push(...out.split('\n').filter(l => s.echo.test(l)));   // e.g. the bench's timing table
		// A suite must report its assertions: one that exits 0 without running them (vs_tune printed its help when a test
		// required it, 2026-12-06, and 540 assertions silently stopped) fails here instead of passing.
		const count = suiteAssertionCount(out);
		if (!(count > 0)) failFast(`${stage}: ${s.name}`, `${path.relative(__dirname, s.path)} exited 0 but reported no assertions (it must print "TOTAL TESTS: N", "TOTAL: N", "RESULTS: x/N", "N passed" or [PASS] lines). Did it exit before its tests?\n--- output ---\n${out.slice(-1500)}`);
		totalAssertions += count;
		if (out.includes("FAILED:      ") && !out.includes("FAILED:      0")) failFast(`${stage}: ${s.name}`, out);
	}
	console.log(`[ PASS ] (${suites.length} suites, ${totalAssertions.toLocaleString()} assertions passed)`);
	// Name the suites that cost real time (>= 1 s), slowest first, so a long run says where it went.
	const slow = timings.filter(t => t.ms >= 1000).sort((a, b) => b.ms - a.ms), rest = timings.length - slow.length;
	for (const t of slow) console.log(`        ${t.name.padEnd(46, '.')} ${(t.ms / 1000).toFixed(1)}s`);
	if (slow.length && rest) console.log(`        (${rest} other suite${rest === 1 ? '' : 's'} under 1 s)`);
	if (echoed.length) { console.log('        Generation bench (ms; "was" = tools/bench_generation.js baseline):'); for (const l of echoed.filter(l => !/\[PASS\]/.test(l))) console.log('      ' + l); }
}

function runTests(options = {}) {
	const targetSource = options.targetSource || null;
	const full = options.full || false;
	const repoDir = options.repoDir || __dirname;
	flagRepo = repoDir; flagBefore = readFlagFiles(repoDir);
	runStart = Date.now(); runMode = options.only ? 'only' : full ? 'full' : 'default';
	if (options.only) return runOnly(options.only, repoDir);
	let dueChecks = [];
	try { dueChecks = Checks.note(__dirname, repoDir); } catch (err) { dueChecks = [{ name: '?', changed: [`flag check failed: ${err.message}`] }]; }
	const startTime = Date.now();

	console.log(`======================================================`);
	console.log(`               KONGBUHEY TEST SUITE                   `);
	console.log(`   ${PLATFORM}`);
	console.log(`======================================================`);
	if (targetSource) {
		console.log(`Target Source Scope: ${targetSource}`);
	}

	// -----------------------------------------------------------------------------
	// [0/9] Code Quality & Static Hygiene
	// -----------------------------------------------------------------------------
	process.stdout.write(stageLine(0));
	try {
		// 1. ESLint: undefined globals, unused code, browser purity (no fs/path in korean/core + korean/analyzer), big-file warnings
		const lint = runEslint();
		if (!lint.skipped) lastLintWarnings = lint.warnings;

		// 3. Foreign Key & Grammar Part-of-Speech Verification
		delete require.cache[DATA_PATH];
		const { KR_EN_languageUnits, DATA_SCHEMA } = require(DATA_PATH);
		const { PARTICLE_SPECS } = require('./korean/analyzer/particles.js');
		for (const spec of PARTICLE_SPECS) {
			for (const id of spec.ids) {
				const u = KR_EN_languageUnits[id];
				if (!u) {
					failFast("Stage 0 (Code Quality & Static Hygiene)", `Broken foreign key in PARTICLE_SPECS: ID ${id} for particle '${spec.text}' does not exist in data.js.`);
				}
				if (u[DATA_SCHEMA.PartofSpeech] !== K.POS_GRAMMAR) {
					failFast("Stage 0 (Code Quality & Static Hygiene)", `Invalid POS in PARTICLE_SPECS: ID ${id} ('${u[DATA_SCHEMA.Korean]}') is '${u[DATA_SCHEMA.PartofSpeech]}' instead of 'Grammar' for particle '${spec.text}'.`);
				}
			}
		}
		const { VERB_SUFFIX_RULES } = require('./data/verb_suffix_rules.js');
		for (const rule of VERB_SUFFIX_RULES) {
			for (const g of rule.grammar) {
				const u = KR_EN_languageUnits[g.id];
				if (!u) {
					failFast("Stage 0 (Code Quality & Static Hygiene)", `Broken foreign key in VERB_SUFFIX_RULES: ID ${g.id} for suffix '${rule.suffix}' does not exist in data.js.`);
				}
			}
		}

		// 4. Magic Unit ID Detection
		const analyzerDir = path.resolve(__dirname, 'korean', 'analyzer');
		const analyzerFiles = fs.readdirSync(analyzerDir).filter(f => f.endsWith('.js'));
		const MAGIC_GET_ALLOWLIST = new Set([
			'particles.js',        // Declarative particle spec table
			'token_analyzer.js',   // Pending morphology refactor
			'verb_morphology.js',  // Pending morphology refactor
		]);

		for (const f of analyzerFiles) {
			if (f === 'particles.js') continue; // particles.js defines the canonical declarative spec table
			const filePath = path.join(analyzerDir, f);
			const content = fs.readFileSync(filePath, 'utf8');
			const magicMatch = content.match(/unitId\s*:\s*\d+/);
			if (magicMatch) {
				failFast("Stage 0 (Code Quality & Static Hygiene)", `Hardcoded magic unitId found in '${path.relative(__dirname, filePath)}': '${magicMatch[0]}'. Look up unit dynamically via index or express in data.js.`);
			}
			if (!MAGIC_GET_ALLOWLIST.has(f)) {
				const magicGet = content.match(/unitById\.get\(\s*\d+\s*\)/);
				if (magicGet) {
					failFast("Stage 0 (Code Quality & Static Hygiene)", `Hardcoded magic unitId lookup found in '${path.relative(__dirname, filePath)}': '${magicGet[0]}'. Look up unit dynamically via index or express in data.js.`);
				}
			}
		}

		// 4b. Hangul literals and magic unit ids in engine code: a per-file ratchet (docs/architecture.md section 1, "Hangul constants scheme").
		{
			const r = require('child_process').spawnSync(process.execPath, [path.resolve(__dirname, 'tools', 'hangul_literals.js'), '--check', '--repo', repoDir], { encoding: 'utf8' });
			if (r.status !== 0) failFast("Stage 0 (Code Quality & Static Hygiene)", (r.stdout || '') + (r.stderr || ''));
		}

		// 5. Schema & Formatting Cleanliness
		for (let i = 0; i < KR_EN_languageUnits.length; i++) {
			const u = KR_EN_languageUnits[i];
			const ko = u[DATA_SCHEMA.Korean];
			const en = u[DATA_SCHEMA.English];
			if (typeof ko === 'string' && ko !== ko.trim()) {
				failFast("Stage 0 (Code Quality & Static Hygiene)", `Trailing whitespace in data.js at ID ${i} Korean: '${ko}'.`);
			}
			if (typeof en === 'string' && en !== en.trim()) {
				failFast("Stage 0 (Code Quality & Static Hygiene)", `Trailing whitespace in data.js at ID ${i} English: '${en}'.`);
			}
		}

		console.log(lint.skipped
			? `[ PASS ] (FK integrity, 0 magic IDs; ESLint SKIPPED: run 'npm install' to enable)`
			: `[ PASS ] (ESLint 0 errors / ${lint.warnings} warnings, FK integrity, 0 magic IDs)`);
	} catch (err) {
		failFast("Stage 0 (Code Quality & Static Hygiene)", err.stack || err.message);
	}

	// -----------------------------------------------------------------------------
	// [1/9] Schema & Data Integrity
	// -----------------------------------------------------------------------------
	process.stdout.write(stageLine(1));
	try {
		delete require.cache[DATA_PATH];
		const { KR_EN_languageUnits, DATA_SCHEMA } = require(DATA_PATH);

		if (!KR_EN_languageUnits || !Array.isArray(KR_EN_languageUnits)) {
			failFast("Stage 1 (Data Integrity)", "KR_EN_languageUnits is missing or not an array in data.js");
		}

		const idSet = new Set();
		const validPosSet = new Set([K.NOUN, K.PRONOUN, K.EXCLAMATION, K.DESCRIPTIVE_VERB, K.POS_GRAMMAR, K.ACTION_VERB, K.POS_ADVERB, K.NUMBER, K.DETERMINER, K.ALIAS]);

		for (let i = 0; i < KR_EN_languageUnits.length; i++) {
			const unit = KR_EN_languageUnits[i];
			if (!unit || !Array.isArray(unit)) {
				failFast("Stage 1 (Data Integrity)", `Row index ${i} is null, undefined, or not an array.`);
			}

			// Sequential ID check
			const id = unit[DATA_SCHEMA.Id];
			if (id !== i) {
				failFast("Stage 1 (Data Integrity)", `Non-sequential ID at row ${i}: Expected Id=${i}, but found Id=${id} (${unit[DATA_SCHEMA.Korean]}).`);
			}
			if (idSet.has(id)) {
				failFast("Stage 1 (Data Integrity)", `Duplicate Id ${id} detected at row ${i}.`);
			}
			idSet.add(id);

			// Core fields check
			const ko = unit[DATA_SCHEMA.Korean];
			const en = unit[DATA_SCHEMA.English];
			const pos = unit[DATA_SCHEMA.PartofSpeech];

			if (!ko || typeof ko !== 'string' || !ko.trim()) {
				failFast("Stage 1 (Data Integrity)", `Missing or empty Korean string at ID ${id}.`);
			}
			if (!en || typeof en !== 'string' || !en.trim()) {
				failFast("Stage 1 (Data Integrity)", `Missing or empty English definition at ID ${id} (${ko}).`);
			}
			if (!validPosSet.has(pos)) {
				failFast("Stage 1 (Data Integrity)", `Invalid PartofSpeech '${pos}' at ID ${id} (${ko}). Expected one of: ${Array.from(validPosSet).join(', ')}.`);
			}

			// Priority score check
			const score = unit[DATA_SCHEMA.PriorityScore];
			const validPriorityScores = [0.5, 1, 2, 3, 4, 5];
			if (typeof score === 'string') {
				failFast("Stage 1 (Data Integrity)", `Unassigned scaffold PriorityScore '${score}' at ID ${id} (${ko}). Must be explicitly evaluated and assigned a valid numeric tier (0.5, 1, 2, 3, 4, or 5).`);
			}
			if (typeof score !== 'number' || isNaN(score) || !validPriorityScores.includes(score)) {
				failFast("Stage 1 (Data Integrity)", `Invalid PriorityScore '${score}' at ID ${id} (${ko}). Must be one of: 0.5, 1, 2, 3, 4, 5.`);
			}

			// A noun needs semantic tags: with none, the generator treats it as a generic thing to buy, sell or count
			// ("북쪽을 샀어요", "공과금을 팔았어요", 2026-12-05; fixtures g516-g519). Copy the tags of a similar unit.
			if (pos === K.NOUN && (!unit[DATA_SCHEMA.SemanticTags] || [...unit[DATA_SCHEMA.SemanticTags]].length === 0)) {
				failFast("Stage 1 (Data Integrity)", `Noun ID ${id} (${ko}) has no SemanticTags; the generator would use it as a generic object. Give it the tags of a similar unit: node select.js UPDATE SET 'tags=["place","location"]' WHERE "Id = ${id}" (all of them: node select.js "SELECT Id, Korean WHERE PartofSpeech = 'Noun' AND tags IS EMPTY")`);
			}

			// SemanticData Object validation
			const vec = unit[DATA_SCHEMA.SemanticData];
			if (!vec || typeof vec !== 'object' || Array.isArray(vec)) {
				failFast("Stage 1 (Data Integrity)", `SemanticData at ID ${id} (${ko}) is expected to be a native JavaScript object, but found: ${typeof vec} (${vec}).`);
			}
			if (!vec.domain && !vec.logic) {
				failFast("Stage 1 (Data Integrity)", `SemanticData at ID ${id} (${ko}) is missing required 'domain' or 'logic' property: ${JSON.stringify(vec)}.`);
			}

			// Semantic argument selection rules & collocation filter validation
			if (pos === K.DESCRIPTIVE_VERB || pos === K.ACTION_VERB) {
				try {
					validateLanguageUnitSemanticSelection(unit, KR_EN_languageUnits, DATA_SCHEMA, { strict: true, strictAmbiguity: true });
				} catch (selErr) {
					failFast("Stage 1 (Data Integrity)", selErr.message);
				}
			}
		}

		// Merged duplicates (tools/merge_units.js): an alias points at a live unit, and nothing still references it.
		const aliasIds = new Map();
		for (const unit of KR_EN_languageUnits) {
			if (unit[DATA_SCHEMA.PartofSpeech] !== K.ALIAS) continue;
			const to = unit[DATA_SCHEMA.SemanticData].aliasOf, target = KR_EN_languageUnits[to];
			if (!target || target[DATA_SCHEMA.PartofSpeech] === K.ALIAS) {
				failFast("Stage 1 (Data Integrity)", `Alias ID ${unit[DATA_SCHEMA.Id]} has aliasOf ${to}, which is missing or itself an alias.`);
			}
			aliasIds.set(unit[DATA_SCHEMA.Id], to);
		}
		const vsRefs = JSON.stringify(require('./data/verified_sentences.js').VERIFIED_SENTENCES.map(r => r[5].map(sl => [sl[0], (sl[6] || []).map(g => g[0])])));
		const homRefs = JSON.stringify(require('./data/homonyms.js').HOMONYMS);
		for (const [a, to] of aliasIds) {
			const re = new RegExp(`[\\[,]${a}[\\],]`);
			if (re.test(vsRefs)) failFast("Stage 1 (Data Integrity)", `verified_sentences.js still references alias ID ${a}; use ${to}.`);
			if (re.test(homRefs)) failFast("Stage 1 (Data Integrity)", `homonyms.js still references alias ID ${a}; use ${to}.`);
		}

		console.log(`[ PASS ] (${KR_EN_languageUnits.length} units, sequential IDs 0..${KR_EN_languageUnits.length - 1}, ${aliasIds.size} merged aliases)`);
	} catch (err) {
		failFast("Stage 1 (Data Integrity)", err.stack || err.message);
	}

	// -----------------------------------------------------------------------------
	// [2/9] Schema Taxonomy & Tag Hygiene
	// -----------------------------------------------------------------------------
	process.stdout.write(stageLine(2));
	try {
		delete require.cache[SCHEMA_ANALYSIS_PATH];
		const schemaAnalysis = require(SCHEMA_ANALYSIS_PATH);
		// Refresh the committed report every run (written only when it changed, so no churn): it used to be refreshed only when
		// the unit count changed, and went stale on tag edits (2026-12-12). With --repo the real repo's copy is the one kept.
		const summary = schemaAnalysis.updateSchemaSummary(path.join(repoDir, 'data', 'schema_summary.json'));

		if (!summary || !summary.totalUnits || summary.partsOfSpeech.length === 0) {
			failFast("Stage 2 (Schema Taxonomy)", "schema summary of data.js is invalid or empty.");
		}

		// Comprehensive Semantic Taxonomy & Tag Hygiene Audit
		const audit = schemaAnalysis.auditSemanticTaxonomy(DATA_PATH);

		// Assert 0 ghost specifications
		if (audit.ghostSpecs.length > 0) {
			const ghostDetails = audit.ghostSpecs.map(g => `  - [${g.source}] Tag '${g.tag}' (field: ${g.field}) matches 0 units`).join('\n');
			failFast("Stage 2 (Tag Hygiene - Ghost Specifications)",
				`Found ${audit.ghostSpecs.length} ghost specification(s) targeting non-existent tags:\n${ghostDetails}\n` +
				`Ensure verb_argument_specs.js references tags present on units in data.js.`);
		}

		// Assert 0 invalid whitelist entries
		if (audit.invalidWhitelistEntries && audit.invalidWhitelistEntries.length > 0) {
			const details = audit.invalidWhitelistEntries.map(e => `  - Tag '${e.tag}': ${e.error}`).join('\n');
			failFast("Stage 2 (Tag Hygiene - Selection Whitelist Verification)",
				`Found ${audit.invalidWhitelistEntries.length} invalid selection tag whitelist entry/entries:\n${details}\n` +
				`Ensure all whitelisted tags have written rationale and are actively checked by the deterministic selection engine.`);
		}

		// Assert 0 unregistered selection tags
		if (audit.unregisteredSelectionTags > 0) {
			const unregDetails = audit.unregisteredList.slice(0, 5).map(u => `  - ${u.pos} '${u.korean}' (ID ${u.id}): '${u.tag}' not in ${u.expectedIn}`).join('\n');
			failFast("Stage 2 (Tag Hygiene - Unregistered Selection Tags)",
				`Found ${audit.unregisteredSelectionTags} verb(s) with unregistered selection tags:\n${unregDetails}\n` +
				`Register new selection frames in verb_argument_specs.js or correct tags in data.js.`);
		}

		// Assert 0 starved candidate pools
		if (audit.starvedVerbs > 0) {
			const starvedDetails = audit.starvedList.slice(0, 5).map(s => `  - ${s.pos} '${s.korean}' (ID ${s.id}) constraint: ${s.constraint}`).join('\n');
			failFast("Stage 2 (Tag Hygiene - Starved Candidate Pools)",
				`Found ${audit.starvedVerbs} verb(s) with 0 candidate nouns/subjects under their selection constraint:\n${starvedDetails}\n` +
				`Add compatible noun units in data.js or adjust verb selection tags.`);
		}

		// Assert 0 casing inconsistencies (e.g. properNoun vs proper_noun)
		if (audit.casingInconsistencies.length > 0) {
			const casingDetails = audit.casingInconsistencies.map(c => `  - '${c.normalized}': ${c.variants.map(v => `'${v.tag}' (${v.count})`).join(' vs ')}`).join('\n');
			failFast("Stage 2 (Tag Hygiene - Casing Inconsistencies)",
				`Found ${audit.casingInconsistencies.length} casing inconsistency collision(s):\n${casingDetails}\n` +
				`Normalize tags in data.js to canonical snake_case.`);
		}

		console.log(`[ PASS ] (${summary.partsOfSpeech.length} POS, ${summary.semanticTags.length} tags, 0 ghost specs, 0 starved pools${summary.written ? "; data/schema_summary.json refreshed" : ""})`);
	} catch (err) {
		failFast("Stage 2 (Schema Taxonomy)", err.stack || err.message);
	}

	// -----------------------------------------------------------------------------
	// [3/9] Homonym Dictionary Sync
	// -----------------------------------------------------------------------------
	process.stdout.write(stageLine(3));
	try {
		delete require.cache[HOMONYMS_PATH];
		const { HOMONYMS } = require(HOMONYMS_PATH);

		if (!HOMONYMS || typeof HOMONYMS !== 'object') {
			failFast("Stage 3 (Homonyms Sync)", "HOMONYMS object is missing or invalid in homonyms.js");
		}

		const totalTokens = Object.keys(HOMONYMS).length;
		if (totalTokens < 2000) {
			failFast("Stage 3 (Homonyms Sync)", `Suspiciously small homonyms dictionary (${totalTokens} tokens). Expected > 2,000.`);
		}

		// Verify all confusable links are non-broken
		for (const [token, entries] of Object.entries(HOMONYMS)) {
			for (const entry of entries) {
				if (typeof entry === 'string' && entry.startsWith('_')) {
					const neighbor = entry.substring(1);
					if (!HOMONYMS[neighbor]) {
						failFast("Stage 3 (Homonyms Sync)", `Broken confusable link in token '${token}': target '${neighbor}' does not exist in HOMONYMS.`);
					}
				}
			}
		}

		console.log(`[ PASS ] (${totalTokens.toLocaleString()} tokens, 0 broken links)`);
	} catch (err) {
		failFast("Stage 3 (Homonyms Sync)", err.stack || err.message);
	}

	// -----------------------------------------------------------------------------
	// [4/9] Exhaustive Generation & Morphology Verification
	// -----------------------------------------------------------------------------
	process.stdout.write(stageLine(4, full ? 'Generation Sweep (all units)' : 'Generation Smoke (sample)'));
	try {
		const child_process = require('child_process');
		// Fixed seed => deterministic runs. This is a crash/morphology smoke test, NOT a correctness oracle:
		// the validator shares rules with the generator. Linguistic correctness belongs in fixtures
		// (test/golden_sentences_test.js), which encode human/LLM-triaged judgements.
		const runExhaustive = (extraArgs) => child_process.execFileSync(
			process.execPath, [EXHAUSTIVE_PATH, '--seed', '1', ...extraArgs],
			{ encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
		const check = (out, label) => {
			if (out.includes("Validation: FAILED") || out.includes("Unused Language Units in Scope")) {
				failFast(`Stage 4 (${label})`, out);
			}
			return out;
		};

		if (targetSource) check(runExhaustive([targetSource]), 'Exhaustive Source Generation');

		let total = 0;
		for (const range of (full ? [null] : SMOKE_RANGES)) {
			const out = check(runExhaustive(range ? ['--range', range] : []), full ? 'Full Curriculum' : `Sample ${range}`);
			const match = out.match(/ALL (\d+) generated sentences PASSED/);
			total += match ? parseInt(match[1], 10) : 0;
		}
		console.log(`[ PASS ] (${total.toLocaleString()} sentences, seed 1, 0 errors${full ? '' : '; --full sweeps every unit'})`);
	} catch (err) {
		failFast("Stage 4 (Generation)", err.stdout || err.stderr || err.message);
	}

	// -----------------------------------------------------------------------------
	// [5/9] Text Analyzer Study Text Check
	// -----------------------------------------------------------------------------
	process.stdout.write(stageLine(5));
	if (!fs.existsSync(STUDYTEXTS_PATH)) {
		console.log(`[ SKIP ] (studytexts.js not present: textbook-derived content is local-only and gitignored)`);
	} else try {
		delete require.cache[TEXT_ANALYZER_PATH];
		delete require.cache[STUDYTEXTS_PATH];
		const { analyzePassage } = require(TEXT_ANALYZER_PATH);
		const studytexts = require(STUDYTEXTS_PATH);
		const subsPath = path.resolve(__dirname, 'local/name_substitutions.json');
		const NAME_SUBS = fs.existsSync(subsPath) ? JSON.parse(fs.readFileSync(subsPath, 'utf8')).map : {};

		// Test all ingested study texts for 0 gaps
		const testsToRun = targetSource && INGESTED_STUDY_TEXTS.includes(targetSource)
			? [targetSource]
			: INGESTED_STUDY_TEXTS;

		for (const textKey of testsToRun) {
			// Names replaced in data.js to distance it from the textbook: map the passage's original names to their stand-ins (local/, gitignored).
			let passageText = studytexts[textKey];
			if (typeof passageText === 'string') for (const [from, to] of Object.entries(NAME_SUBS)) passageText = passageText.split(from).join(to);
			if (!passageText) {
				failFast("Stage 5 (Text Analyzer)", `Passage key '${textKey}' not found in studytexts.js`);
			}

			const res = analyzePassage(passageText, textKey);
			if (res.summary.missingVocabCount > 0 || res.summary.missingGrammarCount > 0) {
				const missingV = res.missingVocab.map(v => v.text).join(', ');
				const missingG = res.missingGrammar.map(g => g.text).join(', ');
				failFast("Stage 5 (Text Analyzer)", `Passage '${textKey}' has unresolved curriculum gaps!\nMissing Vocab (${res.summary.missingVocabCount}): ${missingV}\nMissing Grammar (${res.summary.missingGrammarCount}): ${missingG}`);
			}
		}

		console.log(`[ PASS ] (${testsToRun.join(', ')}: 0 curriculum gaps)`);
	} catch (err) {
		failFast("Stage 5 (Text Analyzer)", err.stack || err.message);
	}

	// -----------------------------------------------------------------------------
	// [6-8] Test suites (test/*.js), one child process each, in list order. Each suite file is registered in exactly one
	// stage below; a new suite goes into the stage that matches what it tests.
	// -----------------------------------------------------------------------------
	const suite = (name, file, extra) => Object.assign({ name, path: path.resolve(__dirname, 'test', file) }, extra);

	// [6/9] Language engine: generator concord rules, semantic sets, pronunciation, analyzer, sentence fixtures
	runSuiteStage(6, [
		suite("Collocations (F1, F2)", 'collocation_test.js'),
		suite("Case Particles (F3)", 'particle_concord_test.js'),
		suite("Honorifics (F4)", 'honorific_concord_test.js'),
		suite("Temporal Concord (F5)", 'temporal_concord_test.js'),
		suite("Classifier Concord (F6)", 'counter_concord_test.js'),
		suite("Spatial & Deictic Concord (F7)", 'spatial_concord_test.js'),
		suite("Mood & Negation Concord (F8)", 'grammar_mood_test.js'),
		suite("Adverbial Concord (F9)", 'adverb_test.js'),
		suite("Clausal Connective Concord (F11)", 'clausal_connective_test.js'),
		suite("Dynamic Semantic Sets", 'dynamic_semantic_sets_test.js'),
		suite("Pronunciation Exceptions", 'pronunciation_exceptions_test.js'),
		suite("English Phonemes Transliteration", 'english_phonemes_test.js'),
		suite("Text Analyzer Modular Subsystem", 'analyzer_modular_test.js'),
		suite("Conjugator pin (characterization golden)", 'conjugation_pin_test.js'),
		suite("Golden Sentences (flag + slot fixtures, tuning ledger)", 'golden_sentences_test.js')
	]);

	// [7/9] Apps and pages: webapp/flashcards load, fc2 game, flashcard decks, listen_practice, spreadsheet UI
	runSuiteStage(7, [
		suite("Browser Load (index.html)", 'browser_load_test.js', { args: full ? [] : ['--static'] }),
		suite("fc2 Game Rules", 'fc2_game_test.js'),
		suite("fc2 Page Wiring", 'fc2_pages_test.js'),
		suite("fc2 UI (jsdom playthrough)", 'fc2_ui_test.js'),
		suite("fc2 effect trace (golden)", 'fc2_trace_test.js'),
		suite("fc2 headless simulator", 'fc2_sim_test.js', { args: full ? ['--full'] : [] }),
		suite("fc2 telemetry tool (offline)", 'fc2_telemetry_test.js'),
		suite("Flashcard Deck Logic", 'flashcard_deck_test.js'),
		suite("listen_practice dictation grading", 'listen_compare_test.js'),
		suite("listen_practice page (jsdom: checks, progress, line review)", 'listen_practice_test.js'),
		suite("exam page: grading and jsdom playthrough", 'exam_test.js'),
		suite("Spreadsheet UI & Database", 'spreadsheet_ui_test.js')
	]);

	// [8/9] Repo tooling: flag files and hooks, content hygiene, select.js; with --full the CLI --help check and the bench
	runSuiteStage(8, [
		suite("Flag files, slower-check state, pre-commit hook", 'flags_test.js'),
		suite("Content Hygiene (textbook text stays local)", 'verified_originals_test.js'),
		suite("select.js API (temp data copy)", 'select_test.js'),
		suite("Data tools API round trips (vs_tune, merge_units, text_analyzer on temp copies)", 'data_tools_test.js'),
		...(full ? [suite("CLI --help (fast, exit 0, no writes)", 'cli_help_test.js')] : []),
		...(full ? [{ name: "Generation bench (speed + output unchanged)", path: path.resolve(__dirname, 'tools', 'bench_generation.js'), args: ['--repo', repoDir], echo: /^ {2}\S/ }] : [])
	]);

	// The stamp of approval: only a fully green run stamps the phone pages' builds (fc2, listen_practice: hash of everything the page loads, ?v= cache busting, version.js).
	let stampNote = '';
	try { stampNote = ' | builds ' + require('./tools/stamp.js').stamp(true).map(st => `${st.dir} ${st.hash}${st.stale ? ' (re-stamped)' : ''}`).join(', '); } catch (err) { stampNote = ` | build stamp FAILED: ${err.message}`; }

	let sweepNote = '';
	if (full) {
		try { const left = Checks.markPassed(__dirname, repoDir, Checks.NAMES); sweepNote = left.length ? `\n>>> Still due after --full: ${left.map(x => x.name).join(', ')} (files changed during the run?)` : `\nAll slower checks passed: ${Checks.FLAG} cleared.`; } catch (err) { sweepNote = `\nFull run passed, but recording it FAILED: ${err.message}`; }
	} else if (dueChecks.length) {
		sweepNote = `\n>>> Slower checks due (${Checks.FLAG} blocks commits): ${dueChecks.map(x => x.name).join(', ')}. Run node tools/flags.js resolve${repoDir !== __dirname ? ` --repo "${repoDir}"` : ''} before committing.`;
	}

	const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(2);
	console.log(`------------------------------------------------------`);
	console.log(`OVERALL STATUS: ALL ${STAGES.length} STAGES PASSED${stampNote} (Duration: ${elapsedSec}s)${sweepNote}`);
	logRun(true);
	for (const l of flagsWrittenLines()) console.log(`>>> ${l}`);
	console.log(expeditorLine());
	console.log(`======================================================\n`);
	// Units added since the last commit: show how the generator uses them (report only, never fails the run).
	if (options.samples !== false) {
		try { require('./tools/new_unit_samples.js').run(require('./tools/new_unit_samples.js').newUnitIds(repoDir, __dirname)); } catch (err) { console.log(`(new-unit samples failed: ${err.message})`); }
	}
	return { success: true, duration: elapsedSec };
}

/** `--only a,b`: run just these slower checks (tools/checks.js), record the passes, update the flag. */
function runOnly(names, repoDir) {
	const bad = names.filter(n => !Checks.NAMES.includes(n));
	if (bad.length || !names.length) { console.error(`--only: unknown check ${bad.join(', ') || '(none given)'} (checks: ${Checks.NAMES.join(', ')})`); process.exit(2); }
	console.log(`Slower checks: ${names.join(', ')}`);
	const results = Checks.run(__dirname, names, repoDir);
	for (const r of results) {
		console.log(`  ${r.ok ? '[ PASS ]' : '[ FAIL ]'} ${r.name.padEnd(8)} ${(r.ms / 1000).toFixed(1)}s  ${Checks.CHECKS[r.name].desc}`);
		if (!r.ok) console.log(r.out.split('\n').filter(l => /FAIL|Error|error|FAILED/.test(l)).slice(0, 15).map(l => '      ' + l).join('\n'));
	}
	const passed = results.filter(r => r.ok).map(r => r.name);
	const left = Checks.markPassed(__dirname, repoDir, passed);
	console.log(left.length ? `Still due: ${left.map(x => x.name).join(', ')} (${Checks.FLAG} stays)` : `Nothing due: ${Checks.FLAG} removed`);
	for (const l of flagsWrittenLines()) console.log(`>>> ${l}`);
	logRun(passed.length === names.length, names.filter(n => !passed.includes(n)).join(','));
	if (passed.length < names.length) process.exit(1);
	return { success: true };
}

if (require.main === module) {
	const args = process.argv.slice(2);
	let targetSource = null;
	let verbose = false;
	let full = false;
	let repoDir = null;
	let only = null;
	let samples = true;

	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '-h' || arg === '--help' || arg === 'help') {
			printHelp();
			process.exit(0);
		} else if (arg === '-v' || arg === '--verbose') {
			verbose = true;
		} else if (arg === '--full') {
			full = true;
		} else if (arg === '--no-samples') {
			samples = false;
		} else if (arg === '--only') {
			only = String(args[++i] || '').split(',').map(x => x.trim()).filter(Boolean);
		} else if (arg === '--repo') {
			repoDir = path.resolve(args[++i] || '.');
			if (!fs.existsSync(path.join(repoDir, 'test.js'))) { console.error(`--repo ${repoDir}: not a kongbuhey checkout (no test.js)`); process.exit(2); }
		} else if (!arg.startsWith('-')) {
			targetSource = arg;
		}
	}

	runTests({ targetSource, verbose, full, repoDir, only, samples });
}

module.exports = {
	printHelp,
	runTests
};

