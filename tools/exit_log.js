'use strict';
/**
 * tools/exit_log.js - make failed CLI runs hard to miss.
 *
 * A shell pipeline can hide a tool's failure (`cmd | tail` reports tail's status; `a && b` silently skips b).
 * Every CLI calls watch('<name>'): a non-zero exit appends one JSON line (time, tool, code, args, last error)
 * to a log in the OS temp dir (outside the repo, so test copies of the repo share it). test.js snapshots and
 * clears the log when it starts and prints the snapshot when it exits, so failures since the last run surface.
 *
 * Failures inside a suite run on its own (node test/x_test.js) carry `suite: "<file>#<pid>"` (test/suite_env.js), and the suite's own
 * exit code is logged too. split() uses both: errors of a run that passed were provoked on purpose, so test.js only counts them and
 * keeps them in EXPECTED_LOG; a run that failed or never finished is reported, unless a later run of that suite passed.
 */
if (require.main === module) require('./cli_help.js').exitWithHeaderHelp(__filename); // a library; run directly it only prints this header
const fs = require('fs');
const os = require('os');
const path = require('path');

const LOG = path.join(os.tmpdir(), 'kongbuhey_tool_errors.log');
const EXPECTED_LOG = path.join(os.tmpdir(), 'kongbuhey_tool_errors_in_tests.log');   // the last batch split() called expected

const usesTemp = args => { const tmp = os.tmpdir().toLowerCase(); return [process.cwd(), ...args].some(a => String(a).toLowerCase().startsWith(tmp)); };

/** okCodes: exit codes that are results, not failures (vs_tune check exits 1 for "does not conform"). */
function watch(name, { okCodes = [] } = {}) {
	let last = '';
	const orig = console.error;
	console.error = (...a) => { last = a.map(String).join(' ').slice(0, 300); orig.apply(console, a); };
	process.on('uncaughtExceptionMonitor', (e) => { last = String((e && e.stack) || e).split('\n').slice(0, 2).join(' | ').slice(0, 300); });
	process.on('exit', (code) => {
		if (!code || okCodes.includes(code)) return;
		try {
			fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), suite: process.env.KONGBUHEY_TEST_SUITE, tool: name, code, cwd: process.cwd(), args: process.argv.slice(2).join(' ').slice(0, 200), error: last }) + '\n');
		} catch (_) { /* logging must never fail the tool */ }
		// the durable record for agent telemetry (the temp log above is emptied by every test.js run)
		// Not logged: failures that test suites provoke on purpose (under test.js or a suite, or a CLI pointed at a temp folder)
		if (!process.env.KONGBUHEY_TEST_RUN && !process.env.KONGBUHEY_TEST_SUITE && !usesTemp(process.argv.slice(2))) {
			try { require('./agent_log.js').append('cx', null, { t: name, c: code }); } catch (_) { /* never fail the tool */ }
		}
	});
}

/** Logs how a suite run on its own ended (test/suite_env.js); run is "<file>#<pid>". */
function recordSuite(run, code) {
	const tool = `test/${suiteName(run)}`;
	try { fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), suite: run, tool, code, end: true }) + '\n'); } catch (_) { /* logging must never fail the suite */ }
	if (code && !usesTemp(process.argv.slice(1))) {
		try { require('./agent_log.js').append('cx', null, { t: tool, c: code }); } catch (_) { /* never fail the suite */ }
	}
}
const suiteName = run => String(run).split('#')[0];

/**
 * { real, expected } from logged entries (in log order). expected: tool errors inside a suite run that passed, and everything from a
 * failed or unfinished run when a later run of the same suite passed. real: all the rest. Suite passes themselves are dropped.
 */
function split(entries) {
	const real = [], expected = [];
	entries.forEach((e, i) => {
		if (e.end && !e.code) return;
		const passedLater = e.suite && entries.slice(i + 1).some(x => x.end && !x.code && suiteName(x.suite) === suiteName(e.suite));
		(passedLater ? expected : real).push(e);
	});
	return { real, expected };
}

/** Keeps the expected errors readable after takeAll() emptied the log; returns the file. */
function keepExpected(entries) {
	try { fs.writeFileSync(EXPECTED_LOG, entries.map(e => JSON.stringify(e)).join('\n') + '\n'); } catch (_) { /* a report only */ }
	return EXPECTED_LOG;
}

/** Entries logged since the last call, then the log is emptied. */
function takeAll() {
	try {
		if (!fs.existsSync(LOG)) return [];
		const lines = fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean);
		fs.writeFileSync(LOG, '');
		return lines.map(l => { try { return JSON.parse(l); } catch (_) { return { error: l }; } });
	} catch (_) { return []; }
}

module.exports = { LOG, EXPECTED_LOG, watch, takeAll, recordSuite, split, keepExpected, suiteName };
