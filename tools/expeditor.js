#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/expeditor.js'); // failed runs -> test.js report
/**
 * Expeditor: the soft tier of the flag system. Flag files (`]name`, see tools/flags.js) block commits until resolved; this
 * tool lists work that should be done but is not urgent (review queues, known bugs, cleanup backlogs) in unfinished_work.txt
 * in the repo root. That file is neither gitignored nor committed: it stays visible as an untracked file in `git status`, and
 * the pre-commit hook refuses a commit that stages it. `node test.js` runs this at the end of every run (pass or fail).
 *
 *   node tools/expeditor.js             refresh unfinished_work.txt (the lint count is the last one test/lint_test.js recorded)
 *   node tools/expeditor.js --lint      also run ESLint for a fresh warning count (~5 s)
 *   node tools/expeditor.js --print     print the list, write nothing
 *
 * The file changes only when its text does: one line per source with a size bucket (1, 2-5, 6-20, 21-100, over 100) instead
 * of an exact count (a source with `exact: true` shows its count, so every drop shows; one with `since` shows that start
 * date), the date each item was first seen, and the command that works it off. Sources are registered in SOURCES
 * below; adding one needs the owner's agreement (as with flags). State (first-seen dates, last lint count) is kept in
 * local/expeditor_state.json.
 */
'use strict';
require('./cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs');
const path = require('path');

const FILE_NAME = 'unfinished_work.txt';

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } };

/** Each source: id, what it is, count(ctx) -> number of items (0 or null = nothing to report), and how to work it off. */
const SOURCES = [
	{
		id: 'pending_confirmation',
		what: 'units select.js INSERT held back as possible duplicates (pending_confirmation.txt; also blocks commits)',
		count: ({ repo }) => { const p = path.join(repo, 'pending_confirmation.txt'); return fs.existsSync(p) ? (readJson(p, []).length || 1) : 0; },
		how: 'delete the real duplicates in pending_confirmation.txt, then node select.js INSERT FROMFILE pending_confirmation.txt --force',
	},
	{
		id: 'flag_inbox',
		what: '"Bad sentence" flags exported from the app and not yet judged (flagged/)',
		count: ({ repo }) => {
			const dir = path.join(repo, 'flagged');
			if (!fs.existsSync(dir)) return 0;
			const verdicts = readJson(path.join(dir, 'verdicts.json'), {});
			const ko = new Set();
			for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.json') && n !== 'verdicts.json')) {
				for (const it of (readJson(path.join(dir, f), {}).items || [])) if (it.ko && !verdicts[it.ko]) ko.add(it.ko);
			}
			return ko.size;
		},
		how: 'node tools/triage_flags.js (judge each, then promote; CLAUDE.md "Flag-review loop")',
	},
	{
		// Owner request 2026-12-29. Counts fetched reports only: this file never goes online.
		id: 'user_reports',
		what: 'open User Reports from fc2 (local/user_reports.json, as of the last pull)',
		exact: true,
		count: ({ repo }) => require('./user_reports.js').openCount(repo),
		how: 'node tools/user_reports.js pull, then show <id>; fix, then resolve <id> (steps: --help)',
	},
	{
		id: 'open_fixtures',
		what: 'golden fixtures with status "open": known generator bugs (test/golden_sentences.json)',
		count: ({ repo }) => (readJson(path.join(repo, 'test', 'golden_sentences.json'), { fixtures: [] }).fixtures || []).filter(f => f.status === 'open').length,
		how: 'node tools/vs_tune.js fixtures --open; fix the rule, set the fixture to fixed, run node test.js',
	},
	{
		id: 'native_review',
		what: 'slot fixtures marked "unsure": waiting for a native speaker\'s verdict',
		count: ({ repo }) => (readJson(path.join(repo, 'test', 'golden_sentences.json'), { fixtures: [] }).fixtures || []).filter(f => f.confidence === 'unsure').length,
		how: 'node tools/vs_tune.js fixtures --unsure (writes local/native_review.txt to share); record answers: node tools/vs_tune.js human <gid> right|wrong',
	},
	{
		id: 'expansion_queue',
		what: 'new units that may fit only-list slots (local/TODO_check_sentences_for_expansion_options.json)',
		count: ({ repo }) => (readJson(path.join(repo, 'local', 'TODO_check_sentences_for_expansion_options.json'), { items: [] }).items || []).length,
		how: 'node tools/vs_tune.js expansions (then expansion_choices)',
	},
	{
		id: 'lint_warnings',
		what: 'ESLint warnings (no-unused-vars: dead code to delete; max-lines: a file to split)',
		count: ({ lintWarnings }) => lintWarnings,
		how: 'npm run lint; delete dead code, split an over-long file along a seam (CLAUDE.md: prefer error-or-delete over a growing warning count)',
	},
	{
		// Owner request 2026-12-12: this debt stalled unseen for three weeks, so it shows its exact count (progress is visible
		// at every drop) and the date the migration started, not the date expeditor first saw it. The ratchet (test/hangul_literals_test.js) keeps the
		// baseline equal to the current count, so summing it needs no scan.
		id: 'hangul_literals',
		what: 'Hangul literals and magic unit ids in engine code (test/hangul_literals_baseline.json): rules to move into data.js',
		exact: true,
		since: '2026-11-22',
		count: ({ repo }) => Object.values(readJson(path.join(repo, 'test', 'hangul_literals_baseline.json'), { files: {} }).files || {}).reduce((a, b) => a + b, 0),
		how: 'node tools/hangul_literals.js --summary (then --compare, --by-function); migration order in docs/architecture.md section 1, bench fingerprint unchanged',
	},
];

function bucket(n) {
	if (n <= 1) return '1';
	if (n <= 5) return '2-5';
	if (n <= 20) return '6-20';
	if (n <= 100) return '21-100';
	return 'over 100';
}

function countLint(repo) {
	const bin = path.join(repo, 'node_modules', 'eslint', 'bin', 'eslint.js');
	if (!fs.existsSync(bin)) return null;
	const r = require('child_process').spawnSync(process.execPath, [bin, '.', '--format', 'json'], { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
	try { return JSON.parse(r.stdout).reduce((s, f) => s + f.messages.filter(m => m.severity === 1).length, 0); } catch (_) { return null; }
}

/**
 * Collect every source and (unless print) write unfinished_work.txt when its text changed.
 * opts: { repo, lintWarnings (else the count test/lint_test.js recorded), print, today }. Returns { items, text, file, changed }.
 */
function run(opts = {}) {
	const repo = opts.repo || path.resolve(__dirname, '..');
	const stateFile = path.join(repo, 'local', 'expeditor_state.json');
	const state = readJson(stateFile, { firstSeen: {}, lintWarnings: null });
	if (typeof opts.lintWarnings === 'number') state.lintWarnings = opts.lintWarnings;
	const today = opts.today || new Date().toISOString().slice(0, 10);
	const items = [];
	for (const s of SOURCES) {
		let n;
		try { n = s.count({ repo, lintWarnings: state.lintWarnings }); } catch (err) { n = null; }
		if (!n) { delete state.firstSeen[s.id]; continue; }
		if (!state.firstSeen[s.id]) state.firstSeen[s.id] = s.since || today;
		items.push({ id: s.id, n, bucket: s.exact ? String(n) : bucket(n), since: state.firstSeen[s.id], what: s.what, how: s.how });
	}
	const lines = [
		'Unfinished work: not urgent, but should be done. Generated by tools/expeditor.js (node test.js refreshes it).',
		'Agents: never commit this file (the pre-commit hook refuses it) and never add it to .gitignore; it stays visible on purpose.',
		'When finishing a task, offer one of these if it is quick. Blocking work is in ]flag files instead (node tools/flags.js resolve).',
		'',
	];
	if (!items.length) lines.push('Nothing unfinished.');
	for (const it of items) lines.push(`- [${it.bucket}] ${it.what} (since ${it.since})`, `    ${it.how}`);
	const text = lines.join('\n') + '\n';
	const file = path.join(repo, FILE_NAME);
	let changed = false;
	if (!opts.print) {
		const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
		if (old !== text) { fs.writeFileSync(file, text); changed = true; }
		fs.mkdirSync(path.dirname(stateFile), { recursive: true });
		fs.writeFileSync(stateFile, JSON.stringify(state, null, 1) + '\n');
	}
	return { items, text, file, changed };
}

/** Stores the ESLint warning count (test/lint_test.js, every test.js run) for the next refresh; writes only the state file. */
function recordLintWarnings(repo, n) {
	const stateFile = path.join(repo, 'local', 'expeditor_state.json');
	const state = readJson(stateFile, { firstSeen: {}, lintWarnings: null });
	if (state.lintWarnings === n) return;
	state.lintWarnings = n;
	fs.mkdirSync(path.dirname(stateFile), { recursive: true });
	fs.writeFileSync(stateFile, JSON.stringify(state, null, 1) + '\n');
}

/** One line for the end of a test.js run. */
function summaryLine(res) {
	return res.items.length
		? `Unfinished work (${FILE_NAME}, not blocking): ${res.items.map(it => `${it.id} [${it.bucket}]`).join(', ')}${res.changed ? ' (updated)' : ''}`
		: `Unfinished work: none`;
}

if (require.main === module) {
	const args = process.argv.slice(2);
	const repo = path.resolve(__dirname, '..');
	const lintWarnings = args.includes('--lint') ? countLint(repo) : undefined;
	const res = run({ repo, lintWarnings, print: args.includes('--print') });
	process.stdout.write(res.text);
	if (!args.includes('--print')) console.log(`(${res.changed ? 'written' : 'unchanged'}: ${FILE_NAME})`);
}

module.exports = { run, summaryLine, recordLintWarnings, bucket, SOURCES, FILE_NAME };
