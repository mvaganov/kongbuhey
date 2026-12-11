if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/cli_help.js'); // failed runs -> test.js report
/**
 * tools/cli_help.js - `--help` / `-h` for CLIs that document themselves in their header comment.
 *
 *   require('./tools/cli_help.js').exitWithHeaderHelp(__filename);   // first statement, before any heavy require
 *
 * Or, for a CLI with its own HELP text: require('./tools/cli_help.js').exitWithHelp(HELP, { noArgs: true });  (wantsHelp() for
 * the bare test). Both treat --help / -h anywhere in argv (also after a subcommand) as a help request.
 *
 * With --help or -h in argv it prints the file's first /** ... *\/ block and exits 0, so help is fast and never
 * writes. Otherwise it returns and the CLI runs normally. The header is the documentation: keep usage there.
 * test/cli_help_test.js (test.js --full) checks every CLI's --help is fast, exits 0 and changes no files.
 */
'use strict';
const fs = require('fs');
const path = require('path');

/**
 * True when argv asks for help: --help or -h anywhere (also after a subcommand: `vs_tune.js ingest --help`), or `help` as the
 * first argument; with { noArgs: true } also when there are no arguments (for CLIs that do nothing useful without any).
 */
function wantsHelp(options = {}, argv = process.argv.slice(2)) {
	if (options.noArgs && argv.length === 0) return true;
	return argv.some(a => a === '--help' || a === '-h') || String(argv[0] || '').toLowerCase() === 'help';
}

/** Print text and exit 0 when wantsHelp(options); otherwise return. Call it before any heavy require. */
function exitWithHelp(text, options = {}) {
	if (!wantsHelp(options)) return;
	console.log(typeof text === 'function' ? text() : text);
	process.exit(0);
}

function exitWithHeaderHelp(file) {
	if (!process.argv.slice(2).some(a => a === '--help' || a === '-h')) return;
	// Only the CLI that was run answers: a CLI loaded as a library by another (schema_analysis.js by ingest.js) printed its own
	// help instead of the caller's until 2026-12-12.
	if (require.main && require.main.filename && path.resolve(require.main.filename) !== path.resolve(file)) return;
	const m = fs.readFileSync(file, 'utf8').match(/\/\*\*([\s\S]*?)\*\//);
	console.log(m ? m[1].replace(/^[ \t]*\* ?/gm, '').trim() : `${path.basename(file)}: no header comment (add one)`);
	process.exit(0);
}

module.exports = { exitWithHeaderHelp, exitWithHelp, wantsHelp };
