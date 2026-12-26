'use strict';
/**
 * test/suite_runner.js - runs test suites, one at a time or several side by side (library; test.js and tools/checks.js).
 *
 * No threads and no locks: every suite is its own node process, as it is when run by hand. What keeps parallel runs safe:
 *   - each suite writes to its own files (<suite>.out, .err and .json) in a folder made for this run in the OS temp dir;
 *   - only the parent process writes shared state (check_state.json, flags, build stamps, suite times), after every suite has ended;
 *     results are read back and reported in the listed order, so the report does not depend on which suite finished first;
 *   - a suite tagged @alone (test/suite_discovery.js) starts only when nothing else runs, and nothing starts until it has ended;
 *   - after a failure nothing new starts, but suites already running are left to finish: killing one could leave its temp files.
 * With jobs = 1 the same code runs the suites strictly one after another in the listed order.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { suiteAssertionCount } = require('./suite_summary.js');

const TIMES = path.join('local', 'suite_times.json');   // how long each suite took last time: parallel runs start the longest first
const keyOf = s => [s.file, ...s.args.filter(a => /^--?\w/.test(a))].join(' ');

/** Suites side by side when nothing is asked for: half the logical processors, 1 to 6 (measured 2026-12-26: docs/architecture.md section 5). */
const defaultJobs = () => Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));

/** The number of jobs from a --jobs value or KONGBUHEY_TEST_JOBS (null: the default). Throws on anything but a whole number from 1. */
function parseJobs(value) {
	if (value === undefined || value === null || value === '') return defaultJobs();
	if (!/^[1-9]\d*$/.test(String(value))) throw new Error(`jobs: expected a whole number from 1, got "${value}"`);
	return Number(value);
}

function readTimes(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, TIMES), 'utf8')); } catch (_) { return {}; } }
/** Merges this run's times into the file (only where local/ exists). Called once, by the parent, after every suite ended. */
function saveTimes(dir, results) {
	if (!dir || !fs.existsSync(path.join(dir, 'local'))) return;
	const times = readTimes(dir);
	for (const r of results) if (r.ok) times[keyOf(r.suite)] = r.ms;
	try { fs.writeFileSync(path.join(dir, TIMES), JSON.stringify(times, null, 1) + '\n'); } catch (_) { /* only an ordering hint */ }
}

/** What a finished suite's output means: { ok, count, skipped, problem }. */
function judge(code, signal, out) {
	if (code !== 0) return { ok: false, count: 0, skipped: null, problem: signal ? `killed (${signal})` : `exit ${code}` };
	const skip = out.match(/^SKIPPED: (.*)$/m), count = suiteAssertionCount(out);
	if (skip && !(count > 0)) return { ok: true, count: 0, skipped: skip[1], problem: null };
	// A suite must report its assertions: one that exits 0 without running them (vs_tune printed its help when a test
	// required it, 2026-12-06, and 540 assertions silently stopped) fails here instead of passing.
	if (!(count > 0)) return { ok: false, count: 0, skipped: null, problem: 'exited 0 but reported no assertions (it must print "N passed", "TOTAL TESTS: N", "TOTAL: N", "RESULTS: x/N", [PASS] lines, or "SKIPPED: <reason>"). Did it exit before its tests?' };
	if (out.includes('FAILED:      ') && !out.includes('FAILED:      0')) return { ok: false, count, skipped: null, problem: 'exited 0 but its summary counts failures' };
	return { ok: true, count, skipped: null, problem: null };
}

/** Runs one suite with its output going straight to its own files, then writes its result file. */
function runOne(suite, base, { cwd, env }) {
	return new Promise(resolve => {
		const fds = [fs.openSync(base + '.out', 'w'), fs.openSync(base + '.err', 'w')], t0 = Date.now();
		let done = false;
		const finish = (code, signal, error) => {
			if (done) return;
			done = true;
			for (const fd of fds) fs.closeSync(fd);
			if (error) fs.appendFileSync(base + '.err', `could not start: ${error.message}\n`);
			const res = { ms: Date.now() - t0, ...judge(error ? -1 : code, signal, fs.readFileSync(base + '.out', 'utf8')) };
			fs.writeFileSync(base + '.json', JSON.stringify(res));
			resolve(res.ok);
		};
		const child = spawn(process.execPath, [suite.path, ...suite.args], { cwd, env, stdio: ['ignore', ...fds], windowsHide: true });
		child.on('error', err => finish(null, null, err));
		child.on('exit', (code, signal) => finish(code, signal));
	});
}

/**
 * Runs suites ({ file, path, args, alone }) and returns { results, notRun, dir } in the listed order; each result is
 * { suite, ok, ms, count, skipped, problem, out, err }. jobs: how many at most side by side. stopOnFail: start nothing new after a
 * failure (notRun lists what never started). onStart(suite) and onResult(suite, ok) are called around each suite; a promise from
 * onResult is waited for before anything else starts. timesDir: the checkout whose local/ keeps suite times. The run's folder is deleted
 * when everything passed; after a failure it stays (dir) with the full output.
 */
async function runSuites(suites, { jobs = 1, cwd, env = process.env, stopOnFail = true, timesDir = null, onStart = null, onResult = null } = {}) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tests-'));
	const base = i => path.join(dir, `${String(i).padStart(2, '0')}_${suites[i].file.replace(/\.js$/, '')}`);
	let order = suites.map((_, i) => i);
	if (jobs > 1) {	// longest first, so a long suite never starts last; unknown ones count as long. @alone suites wait for the end.
		const times = timesDir ? readTimes(timesDir) : {}, ms = i => times[keyOf(suites[i])] ?? Infinity;
		order.sort((a, b) => (suites[a].alone ? 1 : 0) - (suites[b].alone ? 1 : 0) || (ms(a) === ms(b) ? 0 : ms(b) - ms(a)) || a - b);
	}
	const started = new Set();
	let failed = false;
	await new Promise((resolve, reject) => {
		let running = 0, aloneRunning = false;
		const next = () => {
			if (failed && stopOnFail) order = [];
			while (order.length && running < jobs && !aloneRunning && !(suites[order[0]].alone && running)) {
				const i = order.shift();
				running++; started.add(i); aloneRunning = !!suites[i].alone;
				if (onStart) onStart(suites[i]);
				runOne(suites[i], base(i), { cwd, env }).then(async ok => {
					if (onResult) await onResult(suites[i], ok);
					running--; if (suites[i].alone) aloneRunning = false;
					if (!ok) failed = true;
					next();
				}).catch(reject);
			}
			if (!order.length && !running) resolve();
		};
		next();
	});
	// Collate from the result files: a suite that was started but left none is a failure, never a silent gap.
	const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return ''; } };
	const results = [...started].sort((a, b) => a - b).map(i => {
		let r;
		try { r = JSON.parse(fs.readFileSync(base(i) + '.json', 'utf8')); } catch (err) { r = { ok: false, ms: 0, count: 0, skipped: null, problem: `no result file (${err.message})` }; }
		return { suite: suites[i], ...r, out: read(base(i) + '.out'), err: read(base(i) + '.err') };
	});
	saveTimes(timesDir, results);
	const ok = results.every(r => r.ok);
	if (ok) fs.rmSync(dir, { recursive: true, force: true });
	return { results, notRun: suites.filter((_, i) => !started.has(i)), dir: ok ? null : dir };
}

module.exports = { runSuites, judge, defaultJobs, parseJobs };
