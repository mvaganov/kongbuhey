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
 * in its header (test/suite_discovery.js lists them and the stages). test.js runs the static stage, the data stage, then
 * the rest, and stops at a failure, so the cheap static and data stages gate the slow ones. Suites run side by side, each in its own
 * process with its own result files, collated in stage order at the end (test/suite_runner.js); --serial runs them one at a time. Then it
 * stamps the phone pages' builds (tools/stamp.js), notes the slower checks that are due and refreshes unfinished_work.txt.
 *
 * Usage:
 *   node test.js                 # Fast default (about a minute)
 *   node test.js --full          # Also a watch for files written that test/file_manifest.js does not list, and every slower check: every-unit generation, browser jsdom load, simulator, CLI --help, bench
 *   node test.js <source>        # Scope generation and study-text checks to one source (e.g. node test.js studytext21)
 *   node test.js -v, --verbose   # One line per suite instead of per stage
 *   node test.js --only a,b      # Only these slower checks (sweep, browser, bench, cli, select, datatools, bugtools, sim; tools/checks.js), nothing else
 *   node test.js --serial        # One suite at a time, in order: rules out races between suites (also: KONGBUHEY_TEST_JOBS=1)
 *   node test.js --jobs N        # At most N suites side by side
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
const { runSuites, defaultJobs, parseJobs } = require('./test/suite_runner.js');

function printHelp() {
	const stages = SuiteDiscovery.STAGES.map(s => `  ${s.id.padEnd(11)} ${s.title}`).join('\n');
	console.log(`test.js - Kongbuhey test runner (fails fast)

USAGE:
  node test.js [source] [options]

Runs every test/*_test.js, up to ${defaultJobs()} side by side on this computer, and stops at a failure: the static stage, then the data
stage, then all others together. Suites tagged @alone never overlap another. Each suite says in its header where
and how it runs (@stage, @name, @order, @args-default, @args-full, @full-only, @alone, @slow, @echo: test/suite_discovery.js); a
missing or malformed header stops the run before anything runs. Run one suite alone: node test/<name>_test.js.

STAGES (in order):
${stages}

OUTPUT: one line per stage (suites, assertions, their times added up, slowest suites); on a failure the failing suite's output, how to rerun
it, and the stages not run. The last lines: the verdict, the slower checks due, flag files written, unfinished work.

OPTIONS:
  <source>             Scope generation and study-text checks to one source (e.g. studytext21, class2012)
  -v, --verbose        One line per suite (name, assertions, time)
  --full               Everything, including every slower check (tools/checks.js); clears ]test_full.txt when it passes. Also fails
                       when a file not listed in test/file_manifest.js is written in the project folder during the run
  --only a,b           Run only these slower checks (sweep, browser, bench, cli, select, datatools, bugtools, sim); what node tools/flags.js resolve uses
  --serial             One suite at a time, in order; use it when a parallel failure looks like interference between suites
  --jobs N             At most N suites side by side (1 = --serial). Default from KONGBUHEY_TEST_JOBS, else ${defaultJobs()} here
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

const jobsText = jobs => (jobs > 1 ? `up to ${jobs} suites side by side` : 'one suite at a time');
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

const relOf = s => path.relative(__dirname, s.path).split(path.sep).join('/');
const rerunOf = s => `node ${relOf(s)}${s.args.length ? ' ' + s.args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ') : ''}`;

/**
 * Stops the run on failed suites. In a parallel run each is first run again, alone: that never turns the failure into a pass, it only
 * says whether the suite itself is broken or something running beside it disturbed it.
 */
async function failSuites(run, { jobs, env, notRun, watcher }) {
	const bad = run.results.filter(r => !r.ok), first = bad[0];
	const where = r => `${r.suite.stage}: ${relOf(r.suite)} (${r.suite.name})`;
	const notes = [];
	if (watcher) for (const p of (await watcher.stop()).problems) notes.push(`unexpected file write: ${p}`);   // may explain the failure
	if (jobs > 1) {
		const again = await runSuites(bad.map(r => r.suite), { jobs: 1, cwd: __dirname, env, stopOnFail: false });
		again.results.forEach((r, i) => notes.push(r.ok
			? `${where(bad[i])}: PASSED when run again alone. Still a failure: it may depend on timing or share a file with a suite that ran beside it. Compare with node test.js --serial; if so, tag it @alone (test/suite_discovery.js) or give it its own files.`
			: `${where(bad[i])}: fails alone too, so parallel running is not the cause`));
		if (again.dir) fs.rmSync(again.dir, { recursive: true, force: true });
	}
	const text = r => [r.problem, r.out, r.err].filter(Boolean).join('\n');
	for (const r of bad.slice(1)) console.log(`FAIL ${where(r)}, ${sec(r.ms)}\n${trimOutput(text(r))}\nRerun alone: ${rerunOf(r.suite)}`);
	for (const n of notes) console.log(`>>> ${n}`);
	console.log(`Full output of this run: ${run.dir}`);
	fail(`${where(first)}, ${sec(first.ms)}`, text(first), { rerun: rerunOf(first.suite), notRun });
}

async function runTests(options = {}) {
	const full = options.full || false, jobs = options.jobs || parseJobs(process.env.KONGBUHEY_TEST_JOBS);
	const repoDir = options.repoDir || __dirname;
	flagRepo = repoDir; flagBefore = readFlagFiles(repoDir);
	runStart = Date.now(); runMode = options.only ? 'only' : full ? 'full' : 'default';
	if (options.only) return runOnly(options.only, repoDir, jobs);
	let dueChecks = [];
	try { dueChecks = Checks.note(__dirname, repoDir); } catch (err) { dueChecks = [{ name: '?', changed: [`flag check failed: ${err.message}`] }]; }

	console.log(`kongbuhey tests: ${full ? '--full' : 'default'} run${options.targetSource ? `, source ${options.targetSource}` : ''}, ${jobsText(jobs)} (${PLATFORM})`);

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
	const planned = stages.map(stage => ({ stage, suites: SuiteDiscovery.forStage(__dirname, stage.id, { full, repo: repoDir }) })).filter(p => p.suites.length);
	// Serial: stage by stage. Parallel: the gate stages one by one, then all the others together (they do not depend on each other).
	const groups = [];
	for (const p of planned) {
		const last = groups[groups.length - 1];
		if (jobs > 1 && last && !p.stage.gate && !last[0].stage.gate) last.push(p); else groups.push([p]);
	}
	// --full: notice files the suites write that test/file_manifest.js does not list
	const watcher = full ? require('./test/file_watch.js').watch(__dirname, require('./test/file_manifest.js'), { serial: jobs === 1 }) : null;
	const watching = watcher ? { onStart: s => watcher.start(s), onResult: s => watcher.end(s) } : {};
	for (const [g, group] of groups.entries()) {
		const run = await runSuites(group.flatMap(p => p.suites), { jobs, cwd: __dirname, env, timesDir: repoDir, ...watching });
		if (run.results.some(r => !r.ok)) {
			await failSuites(run, { jobs, env, watcher, notRun: [...run.notRun.map(s => short(s.file)), ...groups.slice(g + 1).flat().map(p => p.stage.title)] });
		}
		for (const { stage } of group) {
			const all = run.results.filter(r => r.suite.stage === stage.id), done = all.filter(r => !r.skipped), skipped = all.filter(r => r.skipped);
			if (options.verbose) {
				console.log(`${stage.title}:`);
				for (const r of all) console.log(r.skipped ? `  ${r.suite.name}: skipped (${r.skipped})` : `  ${r.suite.name}: ${r.count.toLocaleString()} ${sec(r.ms)}`);
			}
			const n = done.length, count = done.reduce((a, r) => a + r.count, 0), ms = all.reduce((a, r) => a + r.ms, 0);
			suitesRun += n; total += count;
			skippedAll.push(...skipped.map(r => `${short(r.suite.file)}: ${r.skipped}`));
			// @echo: e.g. the bench's timing table
			for (const r of done) if (r.suite.echo) echoed.push({ heading: r.suite.echo, lines: r.out.split('\n').filter(l => /^ {2}\S/.test(l) && !/\[PASS\]/.test(l)) });
			// Name the suites that cost real time (>= 5 s), slowest first, so a long run says where it went.
			const slow = done.filter(r => r.ms >= 5000).sort((a, b) => b.ms - a.ms).slice(0, 3).map(r => `${short(r.suite.file)} ${sec(r.ms)}`);
			console.log(`${stage.title.padEnd(16)} ${String(n).padStart(2)} suite${n === 1 ? ' ' : 's'} ${count.toLocaleString().padStart(6)} assertions ${sec(ms).padStart(6)}${slow.length ? `  slowest: ${slow.join(', ')}` : ''}${skipped.length ? `  (${skipped.length} skipped)` : ''}`);
		}
	}
	for (const s of skippedAll) console.log(`skipped ${s}`);
	for (const e of echoed) { console.log(e.heading); for (const l of e.lines) console.log(l); }

	if (watcher) {
		const { problems, lost } = await watcher.stop();
		if (lost) console.log(`>>> file watch: ${lost}; only lasting changes were checked`);
		if (problems.length) {
			fail(`file manifest: ${problems.length} unexpected file write(s) in the project folder (every suite passed)`, `${problems.map(p => `  ${p}`).join('\n')}
`
				+ 'If you, an editor or another agent changed the file during the run: run it again. Otherwise make the suite use the OS temp folder, or list the file with its purpose in test/file_manifest.js.'
				+ (jobs > 1 ? '\nTo see exactly which suite wrote it: node test.js --full --serial' : ''));
		}
		console.log('files written by the suites: all listed in test/file_manifest.js');
	}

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
async function runOnly(names, repoDir, jobs) {
	const bad = names.filter(n => !Checks.NAMES.includes(n));
	if (bad.length || !names.length) { console.error(`--only: unknown check ${bad.join(', ') || '(none given)'} (checks: ${Checks.NAMES.join(', ')})`); process.exit(2); }
	console.log(`Slower checks, ${jobsText(jobs)}: ${names.join(', ')}`);
	const results = await Checks.run(__dirname, names, repoDir, { jobs });
	for (const r of results) {
		console.log(`  ${r.ok ? '[ PASS ]' : '[ FAIL ]'} ${r.name.padEnd(8)} ${(r.ms / 1000).toFixed(1)}s  ${Checks.CHECKS[r.name].desc}`);
		if (!r.ok && jobs > 1) console.log('      (to rule out interference between suites: node test.js --serial --only ' + r.name + ')');
		if (!r.ok) console.log(r.out.split('\n').filter(l => /FAIL|Error|error|FAILED/.test(l)).slice(0, 15).map(l => '      ' + l).join('\n'));
	}
	const passed = results.filter(r => r.ok).map(r => r.name);
	const left = Checks.markPassed(__dirname, repoDir, passed);
	console.log(left.length ? `Still due: ${left.map(x => x.name).join(', ')} (${Checks.FLAG} stays)` : `Nothing due: ${Checks.FLAG} removed`);
	for (const l of flagsWrittenLines()) console.log(`>>> ${l}`);
	console.log(`${passed.length}/${names.length} passed in ${sec(Date.now() - runStart)}`);
	logRun(passed.length === names.length, names.filter(n => !passed.includes(n)).join(','));
	if (passed.length < names.length) process.exit(1);
	return { success: true };
}

if (require.main === module) {
	const args = process.argv.slice(2);
	const opts = { targetSource: null, verbose: false, full: false, repoDir: null, only: null, samples: true, jobs: null };
	const jobsFrom = value => { try { return parseJobs(value); } catch (err) { console.error(err.message); process.exit(2); } };
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === '-h' || arg === '--help' || arg === 'help') { printHelp(); process.exit(0); }
		else if (arg === '-v' || arg === '--verbose') opts.verbose = true;
		else if (arg === '--full') opts.full = true;
		else if (arg === '--no-samples') opts.samples = false;
		else if (arg === '--serial') opts.jobs = 1;
		else if (arg === '--jobs') opts.jobs = jobsFrom(args[++i] || 'nothing');
		else if (arg === '--only') opts.only = String(args[++i] || '').split(',').map(x => x.trim()).filter(Boolean);
		else if (arg === '--repo') {
			opts.repoDir = path.resolve(args[++i] || '.');
			if (!fs.existsSync(path.join(opts.repoDir, 'test.js'))) { console.error(`--repo ${opts.repoDir}: not a kongbuhey checkout (no test.js)`); process.exit(2); }
		} else if (!arg.startsWith('-')) opts.targetSource = arg;
	}
	if (!opts.jobs) opts.jobs = jobsFrom(process.env.KONGBUHEY_TEST_JOBS);
	runTests(opts).catch(err => { console.error(err); process.exit(1); });
}

module.exports = { printHelp, runTests };
