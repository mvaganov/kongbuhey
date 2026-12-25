'use strict';
/**
 * test/harness.js - the small assertion helper for suites (library). Fail-fast: the first failed check prints what and why and
 * exits 1, so the runner (test.js) shows one clear reason. done() prints the "<name>: N passed, 0 failed" line test.js counts
 * (test/suite_summary.js); failures go to stdout, so they read in order with the rest. skip(reason) prints "SKIPPED: <reason>" and exits 0 (test.js accepts it with 0 assertions).
 *
 *   const T = require('./harness.js')('data integrity');
 *   T.check(ok, 'every row has a Korean string', 'ID 12 is empty');
 *   T.done();
 *
 * Also: T.repo (the --repo <dir> argument, else the checkout), T.source (test.js <source> scope, or null), T.full (--full given).
 */
require('./suite_env.js');
const path = require('path');

module.exports = function harness(name) {
	const argv = process.argv.slice(2);
	const at = argv.indexOf('--repo');
	let passed = 0;
	return {
		repo: at >= 0 ? path.resolve(argv[at + 1] || '.') : path.resolve(__dirname, '..'),
		source: process.env.KONGBUHEY_TEST_SOURCE || null,
		full: argv.includes('--full'),
		check(ok, msg, detail) {
			if (ok) { passed++; return true; }
			console.log(`[FAIL] ${msg}${detail ? '\n' + String(detail).replace(/\s+$/, '') : ''}`);
			console.log(`${name}: ${passed} passed, 1 failed`);
			process.exit(1);
		},
		note(line) { console.log(`  ${line}`); },
		skip(reason) { console.log(`SKIPPED: ${reason}`); process.exit(0); },
		done() { console.log(`${name}: ${passed} passed, 0 failed`); process.exit(0); },
	};
};
