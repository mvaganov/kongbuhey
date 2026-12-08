/**
 * test/suite_summary.js - read the assertion count a test suite prints (library; test.js stages 6-8 fail a suite that reports 0).
 */
'use strict';
/** Assertions a suite (test.js stages 6-8) reports in its output (0 when it reports none). Formats: TOTAL TESTS: N | TOTAL: N | RESULTS: x/N |
 * "N passed" | the count of [PASS] lines. */
function suiteAssertionCount(out) {
	const m = out.match(/TOTAL TESTS:\s*(\d+)/) || out.match(/TOTAL:\s*(\d+)/) || out.match(/RESULTS:\s*\d+\/(\d+)/) || out.match(/(\d+) passed/);
	return m ? parseInt(m[1], 10) : (out.match(/\[PASS\]/g) || []).length;
}

module.exports = { suiteAssertionCount };
