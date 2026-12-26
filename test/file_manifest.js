'use strict';
/**
 * test/file_manifest.js - every file in the project folder that the test workflow writes, who writes it and what it is for
 * (library, data only). Source files that people edit are not listed: git tracks those.
 *
 * `node test.js --full` watches the project folder while the suites run (test/file_watch.js) and fails when a file that is not
 * listed here is created, edited or deleted, when a listed file is written while none of its writers runs, or when a temporary
 * file is left behind. Default runs, --only and suites run by hand do not watch, so experiments do not set it off.
 *
 * Each entry:
 *   path     from the project folder, with /. * is any text without a slash, ** any text.
 *   by       who may write it: suite files; 'test.js' (the runner itself, any time); 'anyone' (also programs outside the tests).
 *   kind     'temporary': must be gone when the run ends. 'kept': stays.
 *   purpose  what the file is for: what it holds, who reads it, whether it can be deleted.
 *   shared   required when several suites that can run at the same time write it: why that is safe.
 *
 * Adding an entry: first try to do without. A suite's scratch files belong in the OS temp folder (fs.mkdtempSync). Files that must sit
 * in the project (a copy of data.js needs its relative requires) get a name of their own: _<suite>_tmp_*. The rules above are
 * checked by test/file_manifest_test.js.
 */
const FILES = [
	// ---- temporary copies: made and deleted by one suite
	{ path: 'data/_select_test_tmp_data.js*', by: ['select_test.js'], kind: 'temporary',
		purpose: 'Copy of data/data.js that select.js UPDATE and INSERT edit in the test, so the real units are never touched. In data/ because its relative requires must resolve. .tmp: select.js writes there first, then renames.' },
	{ path: 'data/_select_examples_tmp_data.js*', by: ['select_test.js'], kind: 'temporary',
		purpose: 'Second copy of data/data.js, on which every example command in `select.js --help` is run.' },
	{ path: 'data/_data_tools_test_tmp_*', by: ['data_tools_test.js'], kind: 'temporary',
		purpose: 'Copies of data.js, verified_sentences.js and homonyms.js (plus the overlay, dropped-row, draft, passage and queue files the tools put beside them) for the round trips of vs_tune, merge_units, text_analyzer, homonyms and ingest.' },
	{ path: 'test/_data_tools_test_tmp_golden.json', by: ['data_tools_test.js'], kind: 'temporary',
		purpose: 'Copy of golden_sentences.json that triage_flags.js promotes a fixture into.' },
	{ path: 'scratch/new_units__dt_ingest_test.json', by: ['data_tools_test.js'], kind: 'temporary',
		purpose: 'Draft units ingest.js writes for the test passage; ingest.js always drafts into scratch/.' },
	{ path: 'data/_hygiene_tmp_verified_sentences.js*', by: ['verified_originals_test.js'], kind: 'temporary',
		purpose: 'Copy of verified_sentences.js (and its private-text overlay) that the template writer rewrites, to prove no text is lost and none leaks.' },

	// ---- reports and generated data that stay
	{ path: 'exhaustive_output*.txt', by: ['generation_smoke_test.js'], kind: 'kept',
		purpose: 'Dashboard of tools/exhaustive.js (generated sentences with validation errors), one per sampled id range plus the latest run. Gitignored and large; safe to delete, the next run writes it again.' },
	{ path: 'data/schema_summary.json', by: ['schema_taxonomy_test.js'], kind: 'kept',
		purpose: 'Summary of the parts of speech and tags in data.js, read by select.js validation and by people. Tracked; rewritten only when data.js changed it, so commit it with the data.' },
	{ path: 'test/hangul_literals_baseline.json', by: ['hangul_literals_test.js'], kind: 'kept',
		purpose: 'Highest allowed count of Hangul literals and magic unit ids per engine file. Tracked; the test lowers it by itself when code improves, never raises it.' },
	{ path: 'local/bench_samples.json', by: ['bench_test.js'], kind: 'kept',
		purpose: 'Sentences behind the bench baseline, so a changed fingerprint can be shown as before and after. Safe to delete: the next bench with unchanged output writes it again.' },
	{ path: 'local/bench_review.txt', by: ['bench_test.js'], kind: 'kept',
		purpose: 'Changed sentences to read before confirming a new bench baseline.' },
	{ path: ']bench_baseline.txt', by: ['bench_test.js'], kind: 'kept',
		purpose: 'Flag: generation output changed and must be reviewed; blocks commits. Removed by tools/flags.js, never by hand.' },

	// ---- state of the runner and the workflow tools
	{ path: 'local/suite_times.json', by: ['test.js'], kind: 'kept',
		purpose: 'How long each suite took last time, so parallel runs start the longest first. Safe to delete.' },
	{ path: 'local/expeditor_state.json', by: ['lint_test.js', 'test.js'], kind: 'kept',
		purpose: 'State of the unfinished-work list: when each item was first seen, and the last lint warning count (written by the lint suite).' },
	{ path: 'local/check_state.json', by: ['test.js'], kind: 'kept',
		purpose: 'File hashes from when each slower check last passed; decides which checks are due. Deleting it makes all of them due.' },
	{ path: ']test_full.txt', by: ['test.js'], kind: 'kept',
		purpose: 'Flag: slower checks are due; blocks commits. Written and removed by tools/checks.js, never by hand.' },
	{ path: 'unfinished_work.txt', by: ['test.js'], kind: 'kept',
		purpose: 'List of non-blocking work (tools/expeditor.js), refreshed at the end of every run. Never committed, never gitignored.' },
	{ path: '{fc2,listen_practice,exam,speech_test,listen_import}/{version.js,index.html}', by: ['test.js'], kind: 'kept',
		purpose: 'Build stamp of the phone pages (tools/stamp.js): version.js and the ?v= values in index.html, so phones load fresh files. Written after a passed run; commit them.' },
	{ path: 'local/agent_log/*.tsv', by: ['anyone'], kind: 'kept',
		purpose: 'Log of agent events (test runs, flags, tool failures), one file a month, lines only added. Hooks of any open Claude session write it at any time. Read with tools/agent_log.js.' },
];

/** Not watched at all, with the reason. */
const IGNORED = [
	{ path: '.git/**', purpose: 'Git\'s own files: any git command, editor or agent touches them.' },
	{ path: 'node_modules/**', purpose: 'Installed packages, and the ESLint cache in node_modules/.cache.' },
	{ path: '.claude/**', purpose: 'Claude Code settings: the app saves them at any time.' },
	{ path: '.vscode/**', purpose: 'Editor settings.' },
];

module.exports = { FILES, IGNORED };
