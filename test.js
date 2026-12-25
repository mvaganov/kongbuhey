#!/usr/bin/env node
// Failed CLI runs since the last test run (tools/exit_log.js): shell pipelines can hide a failure, so list them
// loudly at the end. Entries the suite itself causes are discarded; errors that suites run on their own provoked are only counted.
const _isHelpRun = process.argv.some(a => a === '--help' || a === '-h');
const _toolErrors = _isHelpRun ? [] : require('./tools/exit_log.js').takeAll();
process.env.KONGBUHEY_TEST_RUN = '1';   // child CLIs: failures the suites provoke on purpose stay out of the agent log (tools/exit_log.js)
process.on('exit', () => {
	if (_isHelpRun) return;
	require('./tools/exit_log.js').takeAll();
	const ExitLog = require('./tools/exit_log.js'), { real, expected } = ExitLog.split(_toolErrors);
	if (expected.length) {
		const suites = [...new Set(expected.map(e => ExitLog.suiteName(e.suite)))].join(', ');
		console.log(`(${expected.length} tool error(s) inside suites run on their own that passed, not listed: ${suites}; details: ${ExitLog.keepExpected(expected)})`);
	}
	if (!real.length) return;
	console.log(`\n!!! ${real.length} CLI run(s) FAILED since the last test run (check they were noticed and redone):`);
	for (const e of real.slice(-20)) console.log(`!!!   ${e.at || ''} ${e.tool || '?'} exit ${e.code} ${e.args || ''}${e.suite && !e.end ? ` [inside ${ExitLog.suiteName(e.suite)}, which did not pass]` : ''}\n!!!      ${e.error || ''}`);
});

/**
 * test.js - the test runner for Kongbuhey. It owns no checks: every check is a test/*_test.js suite, found and ordered by the tags
 * in its header (test/suite_discovery.js lists them and the stages). test.js runs the stages in order and the suites one at a
 * time, each as a child process, and stops at the first failure, so the cheap static and data stages gate the slow ones. Then it
 * stamps the phone pages' builds (tools/stamp.js), notes the slower checks that are due and refreshes unfinished_work.txt.
 *
 * Usage:
 *   node test.js                 # Fast default (about a minute)
 *   node test.js --full          # Also every slower check: every-unit generation, browser jsdom load, simulator, CLI --help, bench
 *   node test.js <source>        # Scope generation and study-text checks to one source (e.g. node test.js studytext21)
 *   node test.js -v, --verbose   # One line per suite instead of per stage
 *   node test.js --only a,b      # Only these slower checks (sweep, browser, bench, cli, select, datatools, bugtools, sim; tools/checks.js), nothing else
 *   node test.js --repo <dir>    # Testing a copy (agents: /tmp/kb): the flag and check state go to the real repo <dir>
 *   node test.js --no-samples    # Skip the sample sentences for units added since the last commit
 *
 * Slower checks and the ]test_full.txt flag (tools/checks.js): every run notes which slower checks are due because files they
 * watch changed since they last passed, and keeps the flag file ]test_full.txt in the repo root while any is due (the pre-commit
 * hook blocks commits until then). `--full` or `--only <due checks>` (what `node tools/flags.js resolve` runs) clears it.
 *
 * A suite passes when it exits 0 and reports its assertion count (test/suite_summary.js), or prints "SKIPPED: <reason>"; and it
 * must not print a non-zero "FAILED:" total.
 */
const path = require('path');
const fs = require('fs');
const Checks = require('./tools/checks.js');
const SuiteDiscovery = require('./test/suite_discovery.js');
const { suiteAssertionCount } = require('./test/suite_summary.js');

function printHelp() {
	const stages = SuiteDiscovery.STAGES.map(s => `  ${s.id.padEnd(11)} ${s.title}`).join('\n');
	console.log(`test.js - Kongbuhey test runner (fails fast)

USAGE:
  node test.js [source] [options]

Runs every test/*_test.js, stage by stage, one at a time, stopping at the first failure. Each suite says in its header where
and how it runs (@stage, @name, @order, @args-default, @args-full, @full-only, @slow, @echo: test/suite_discovery.js); a
missing or malformed header stops the run before anything runs. Run one suite alone: node test/<name>_test.js.

STAGES (in order):
${stages}

OUTPUT: one line per stage (suites, assertions, time, slowest suites); on a failure the failing suite's output, how to rerun
it, and the stages not run. The last lines: the verdict, the slower checks due, flag files written, unfinished work.

OPTIONS:
  <source>             Scope generation and study-text checks to one source (e.g. studytext21, class2012)
  -v, --verbose        One line per suite (name, assertions, time)
  --full               Everything, including every slower check (tools/checks.js); clears ]test_full.txt when it passes
  --only a,b           Run only these slower checks (sweep, browser, bench, cli, select, datatools, bugtools, sim); what node tools/flags.js resolve uses
  --repo <dir>         When testing a copy: read and write the flag and check state in the real repo <dir>
  --no-samples         Skip the 3 sample sentences printed for each unit added since the last commit (tools/new_unit_samples.js)
  -h, --help           Display this help text and exit
`);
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
// The lint warning count comes from test/lint_test.js, which records it.
function expeditorLine() {
	try { const E = require('./tools/expeditor.js'); return E.summaryLine(E.run({ repo: flagRepo })); } catch (err) { return `(expeditor failed: ${err.message})`; }
}

const sec = ms => `${(ms / 1000).toFixed(1)}s`;
const short = file => file.replace(/_test\.js$/, '');

/** Stops the run: what failed, its output (trimmed when long), how to rerun it, what did not run. */
function fail(where, detail, { rerun, notRun = [] } = {}) {
	console.log(`FAIL ${where}`);
	if (detail) console.log(trimOutput(detail));
	if (rerun) console.log(`Rerun alone: ${rerun}`);
	console.log(`Stopped${notRun.length ? `; not run: ${notRun.join(', ')}` : ''} (${PLATFORM})`);
	for (const l of flagsWrittenLines()) console.log(`>>> ${l}`);
	console.log(expeditorLine());
	logRun(false, where);
	process.exit(1);
}

/** A failing suite's output: whole when short; else its failure lines and its last lines, so the reason shows without the noise. */
function trimOutput(text) {
	const lines = String(text).replace(/\s+$/, '').split('\n');
	if (lines.length <= 60) return lines.join('\n');
	const failing = lines.filter(l => /\[FAIL\]|FAIL|Error|error:|Assertion/.test(l)).slice(0, 30);
	return [...failing, `... (${lines.length} lines; the last 20:)`, ...lines.slice(-20)].join('\n');
}

/** Runs one stage's suites; returns { count, ms, skipped, timings, echoed }. Fails the run at the first failing suite. */
function runStage(stage, suites, ctx) {
	const child_process = require('child_process');
	const res = { count: 0, ms: 0, skipped: [], timings: [], echoed: [] };
	for (const s of suites) {
		const t0 = Date.now(), rel = path.relative(__dirname, s.path).split(path.sep).join('/');
		const rerun = `node ${rel}${s.args.length ? ' ' + s.args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ') : ''}`;
		const where = `${stage.id}: ${rel} (${s.name})`;
		let out;
		try {
			out = child_process.execFileSync(process.execPath, [s.path, ...s.args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024, env: ctx.env });
		} catch (err) {
			fail(`${where}, exit ${err.status}, ${sec(Date.now() - t0)}`, [err.stdout, err.stderr].filter(Boolean).join('\n') || err.message, { rerun, notRun: ctx.after });
		}
		const ms = Date.now() - t0;
		res.ms += ms;
		const skip = out.match(/^SKIPPED: (.*)$/m);
		// A suite must report its assertions: one that exits 0 without running them (vs_tune printed its help when a test
		// required it, 2026-12-06, and 540 assertions silently stopped) fails here instead of passing.
		const count = suiteAssertionCount(out);
		if (skip && !(count > 0)) { res.skipped.push(`${short(s.file)}: ${skip[1]}`); if (ctx.verbose) console.log(`  ${s.name}: skipped (${skip[1]})`); continue; }
		if (!(count > 0)) fail(where, `exited 0 but reported no assertions (it must print "N passed", "TOTAL TESTS: N", "TOTAL: N", "RESULTS: x/N", [PASS] lines, or "SKIPPED: <reason>"). Did it exit before its tests?\n--- output ---\n${out.slice(-1500)}`, { rerun, notRun: ctx.after });
		if (out.includes('FAILED:      ') && !out.includes('FAILED:      0')) fail(where, out, { rerun, notRun: ctx.after });
		res.count += count;
		res.timings.push({ file: s.file, ms });
		if (ctx.verbose) console.log(`  ${s.name}: ${count.toLocaleString()} ${sec(ms)}`);
		if (s.echo) res.echoed.push({ heading: s.echo, lines: out.split('\n').filter(l => /^ {2}\S/.test(l) && !/\[PASS\]/.test(l)) });   // @echo: e.g. the bench's timing table
	}
	return res;
}

function runTests(options = {}) {
	const full = options.full || false;
	const repoDir = options.repoDir || __dirname;
	flagRepo = repoDir; flagBefore = readFlagFiles(repoDir);
	runStart = Date.now(); runMode = options.only ? 'only' : full ? 'full' : 'default';
	if (options.only) return runOnly(options.only, repoDir);
	let dueChecks = [];
	try { dueChecks = Checks.note(__dirname, repoDir); } catch (err) { dueChecks = [{ name: '?', changed: [`flag check failed: ${err.message}`] }]; }

	console.log(`kongbuhey tests: ${full ? '--full' : 'default'} run${options.targetSource ? `, source ${options.targetSource}` : ''} (${PLATFORM})`);

	// The suites must describe themselves correctly before anything runs: a broken header would silently drop or misplace a suite.
	const discovered = SuiteDiscovery.discover(__dirname, Checks.NAMES);
	const unclaimed = Checks.NAMES.filter(c => !discovered.suites.some(s => s.slow === c));
	if (discovered.errors.length || unclaimed.length) {
		fail('suite headers (test/suite_discovery.js lists the tags)', [...discovered.errors, ...unclaimed.map(c => `tools/checks.js check ${c}: no suite is tagged @slow ${c}`)].join('\n'));
	}

	const env = Object.assign({}, process.env, options.targetSource ? { KONGBUHEY_TEST_SOURCE: options.targetSource } : {});
	const stages = SuiteDiscovery.STAGES;
	let suitesRun = 0, total = 0;
	const skippedAll = [], echoed = [];
	stages.forEach((stage, i) => {
		const suites = SuiteDiscovery.forStage(__dirname, stage.id, { full, repo: repoDir });
		if (!suites.length) return;
		if (options.verbose) console.log(`${stage.title}:`);
		const r = runStage(stage, suites, { env, verbose: options.verbose, after: stages.slice(i + 1).map(s => s.title) });
		suitesRun += suites.length - r.skipped.length; total += r.count;
		skippedAll.push(...r.skipped); echoed.push(...r.echoed);
		// Name the suites that cost real time (>= 5 s), slowest first, so a long run says where it went.
		const slow = r.timings.filter(t => t.ms >= 5000).sort((a, b) => b.ms - a.ms).slice(0, 3).map(t => `${short(t.file)} ${sec(t.ms)}`);
		const n = suites.length - r.skipped.length;
		console.log(`${stage.title.padEnd(16)} ${String(n).padStart(2)} suite${n === 1 ? ' ' : 's'} ${r.count.toLocaleString().padStart(6)} assertions ${sec(r.ms).padStart(6)}${slow.length ? `  slowest: ${slow.join(', ')}` : ''}${r.skipped.length ? `  (${r.skipped.length} skipped)` : ''}`);
	});
	for (const s of skippedAll) console.log(`skipped ${s}`);
	for (const e of echoed) { console.log(e.heading); for (const l of e.lines) console.log(l); }

	// The stamp of approval: only a fully green run stamps the phone pages' builds (fc2, listen_practice, exam, speech_test: hash of everything the page loads, ?v= cache busting, version.js).
	let stampNote;
	try { stampNote = 'builds ' + require('./tools/stamp.js').stamp(true).map(st => `${st.dir} ${st.hash}${st.stale ? ' (re-stamped)' : ''}`).join(', '); } catch (err) { stampNote = `build stamp FAILED: ${err.message}`; }
	console.log(`PASS: ${suitesRun} suites, ${total.toLocaleString()} assertions, ${sec(Date.now() - runStart)} | ${stampNote}`);

	if (full) {
		try { const left = Checks.markPassed(__dirname, repoDir, Checks.NAMES); console.log(left.length ? `>>> Still due after --full: ${left.map(x => x.name).join(', ')} (files changed during the run?)` : `All slower checks passed: ${Checks.FLAG} cleared.`); } catch (err) { console.log(`Full run passed, but recording it FAILED: ${err.message}`); }
	} else if (dueChecks.length) {
		console.log(`>>> Slower checks due (${Checks.FLAG} blocks commits): ${dueChecks.map(x => x.name).join(', ')}. Run node tools/flags.js resolve${repoDir !== __dirname ? ` --repo "${repoDir}"` : ''} before committing.`);
	}
	logRun(true);
	for (const l of flagsWrittenLines()) console.log(`>>> ${l}`);
	console.log(expeditorLine());
	// Units added since the last commit: show how the generator uses them (report only, never fails the run).
	if (options.samples !== false) {
		try { require('./tools/new_unit_samples.js').run(require('./tools/new_unit_samples.js').newUnitIds(repoDir, __dirname)); } catch (err) { console.log(`(new-unit samples failed: ${err.message})`); }
	}
	return { success: true };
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
	const opts = { targetSource: null, verbose: false, full: false, repoDir: null, only: null, samples: true };
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '-h' || arg === '--help' || arg === 'help') { printHelp(); process.exit(0); }
		else if (arg === '-v' || arg === '--verbose') opts.verbose = true;
		else if (arg === '--full') opts.full = true;
		else if (arg === '--no-samples') opts.samples = false;
		else if (arg === '--only') opts.only = String(args[++i] || '').split(',').map(x => x.trim()).filter(Boolean);
		else if (arg === '--repo') {
			opts.repoDir = path.resolve(args[++i] || '.');
			if (!fs.existsSync(path.join(opts.repoDir, 'test.js'))) { console.error(`--repo ${opts.repoDir}: not a kongbuhey checkout (no test.js)`); process.exit(2); }
		} else if (!arg.startsWith('-')) opts.targetSource = arg;
	}
	runTests(opts);
}

module.exports = { printHelp, runTests };
