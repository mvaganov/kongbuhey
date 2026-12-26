#!/usr/bin/env node
/**
 * test/suite_runner_test.js - the runner that starts the suites (test/suite_runner.js), on small fake suites in a temp folder:
 * the same report for serial and parallel runs, no overlap where none is allowed, and every way a suite can fail stays a failure.
 *
 * @stage tooling
 * @name Suite runner (serial and parallel)
 * @order 15
 */
'use strict';
const T = require('./harness.js')('suite runner');
const fs = require('fs'), os = require('os'), path = require('path');
const { runSuites, judge, parseJobs, defaultJobs } = require('./suite_runner.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-runner-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

/** A fake suite: records when it ran (its own file), waits, prints, exits. */
function fake(name, { ms = 0, print = `${name}: 1 passed, 0 failed`, code = 0, alone = false } = {}) {
	const file = `${name}_test.js`, p = path.join(dir, file);
	fs.writeFileSync(p, `const fs = require('fs'), t0 = Date.now();
setTimeout(() => { fs.writeFileSync(${JSON.stringify(p + '.span')}, JSON.stringify([t0, Date.now()])); console.log(${JSON.stringify(print)}); console.error('err ${name}'); process.exit(${code}); }, ${ms});`);
	return { file, path: p, args: [], alone };
}
const span = s => JSON.parse(fs.readFileSync(s.path + '.span', 'utf8'));
const overlap = (a, b) => { const [x, y] = [span(a), span(b)]; return x[0] < y[1] && y[0] < x[1]; };
const pairs = l => l.flatMap((a, i) => l.slice(i + 1).map(b => [a, b]));
const report = r => JSON.stringify(r.results.map(x => [x.suite.file, x.ok, x.count, x.skipped, x.problem, x.out, x.err]));
const go = (suites, opts) => runSuites(suites, { cwd: dir, ...opts });

(async () => {
	// The same suites both ways: identical reports, and the overlap each mode promises
	const mixed = [fake('slow', { ms: 700 }), fake('alone', { ms: 150, alone: true }), fake('quick', { ms: 300 }), fake('skips', { print: 'SKIPPED: no data' })];
	const serial = await go(mixed, { jobs: 1 });
	T.check(pairs(mixed).every(([a, b]) => !overlap(a, b)) && mixed.every((s, i) => !i || span(mixed[i - 1])[1] <= span(s)[0]), 'jobs 1: no two suites overlap, and they run in the listed order');
	const parallel = await go(mixed, { jobs: 4 });
	T.check(overlap(mixed[0], mixed[2]), 'jobs 4: independent suites do run side by side');
	T.check(mixed.every(s => s === mixed[1] || !overlap(s, mixed[1])), 'jobs 4: an @alone suite overlaps no other');
	T.check(report(serial) === report(parallel) && serial.results.map(r => r.suite.file).join() === mixed.map(s => s.file).join(), 'serial and parallel report the same results in the listed order',
		`${report(serial)}\n${report(parallel)}`);
	T.check(serial.results[3].skipped === 'no data' && serial.results[0].out.trim() === 'slow: 1 passed, 0 failed' && serial.results[0].err.trim() === 'err slow', 'each result has its own output, errors and skip reason');
	T.check(serial.dir === null && parallel.dir === null, 'a passed run keeps no folder');

	// Failures
	const bad = [fake('fails', { code: 1 }), fake('running', { ms: 500 }), fake('never')];
	const stopped = await go(bad, { jobs: 2 });
	T.check(stopped.results.map(r => [r.suite.file, r.ok]).join() === 'fails_test.js,false,running_test.js,true' && stopped.notRun.map(s => s.file).join() === 'never_test.js',
		'after a failure nothing new starts, but a running suite finishes and is reported', report(stopped));
	T.check(fs.readdirSync(stopped.dir).length === 6, 'a failed run keeps its result files (.out, .err, .json per suite)');
	const all = await go(bad, { jobs: 2, stopOnFail: false });
	T.check(all.results.length === 3 && !all.notRun.length && all.results.filter(r => !r.ok).length === 1, 'stopOnFail false runs the rest too (test.js --only)');
	const serialStop = await go(bad, { jobs: 1 });
	T.check(serialStop.results.length === 1 && serialStop.notRun.length === 2, 'jobs 1 stops right at the failure');
	for (const r of [stopped, all, serialStop]) fs.rmSync(r.dir, { recursive: true, force: true });

	T.check(!judge(0, null, 'help text').ok && !judge(0, null, 'TOTAL TESTS: 3\nFAILED:      1').ok && !judge(null, 'SIGTERM', '3 passed').ok, 'no assertions, a counted failure or a killed suite is a failure even without an exit code');
	T.check(judge(0, null, 'TOTAL TESTS: 3\nPASSED:      3\nFAILED:      0').count === 3, 'a passing summary is counted');

	// Longest first, from the recorded times; the parent alone writes them
	fs.mkdirSync(path.join(dir, 'local'));
	const two = [fake('short'), fake('long', { ms: 200 })], ends = [];
	fs.writeFileSync(path.join(dir, 'local', 'suite_times.json'), JSON.stringify({ 'short_test.js': 10, 'long_test.js': 900, 'other_test.js': 5 }));
	await go([...two, fake('last', { alone: true })], { jobs: 2, timesDir: dir, onResult: s => ends.push(s.file) });
	const times = JSON.parse(fs.readFileSync(path.join(dir, 'local', 'suite_times.json'), 'utf8'));
	T.check(times['long_test.js'] >= 200 && times['long_test.js'] !== 900 && times['other_test.js'] === 5 && ends[2] === 'last_test.js', 'suite times are updated without losing other suites\' times');

	const throws = v => { try { parseJobs(v); return false; } catch (_) { return true; } };
	T.check(parseJobs('3') === 3 && parseJobs('') === defaultJobs() && defaultJobs() >= 1 && ['0', '-1', 'x', '1.5'].every(throws), '--jobs takes whole numbers from 1');
	T.done();
})().catch(err => { console.error(err); process.exit(1); });
