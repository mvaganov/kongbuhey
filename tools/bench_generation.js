#!/usr/bin/env node
/**
 * tools/bench_generation.js - the generation bench under its old name: runs test/bench_test.js with the same arguments
 * (`[--save] [--no-quiz] [--repo <dir>]`). The bench moved to test/ on 2026-12-18 so test.js finds it like every other suite;
 * this wrapper keeps `node tools/bench_generation.js --save` and older notes working. What it checks: test/bench_test.js.
 */
'use strict';
if (process.argv.includes('--help') || process.argv.includes('-h')) require('./cli_help.js').exitWithHeaderHelp(__filename);
require('./exit_log.js').watch('tools/bench_generation.js'); // failed runs -> test.js report
require('../test/bench_test.js');
