'use strict';
/**
 * test/suite_env.js - marks a suite that runs on its own (library). Required by test/harness.js and by every suite that starts
 * child processes (test/flags_test.js checks that). Suites provoke tool failures on purpose; the mark lets the failed-CLI report
 * (tools/exit_log.js, printed by test.js) tell those from real ones:
 *   - KONGBUHEY_TEST_SUITE=<file>#<pid> is inherited by the CLIs the suite starts, and their logged failures carry it;
 *   - when the suite ends, its own exit code is logged under the same mark, so a passed run explains its tool errors and a failed
 *     run is reported.
 * Under test.js nothing is marked: the runner sees every suite's result itself.
 */
const path = require('path');

if (!process.env.KONGBUHEY_TEST_RUN && !process.env.KONGBUHEY_TEST_SUITE) {
	const run = `${path.basename(process.argv[1] || 'suite')}#${process.pid}`;
	process.env.KONGBUHEY_TEST_SUITE = run;
	process.on('exit', code => require('../tools/exit_log.js').recordSuite(run, code));
}
