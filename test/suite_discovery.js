'use strict';
/**
 * test/suite_discovery.js - finds the test suites (library; test.js, tools/checks.js). Every `test/*_test.js` is a suite and
 * declares how it runs in tags inside its header: the first `/** ... *\/` block of the file, which must start in its first 15
 * lines. Adding a test means adding the file: nothing else lists suites. A missing or malformed tag is an error (test.js stops
 * before running anything), never a warning.
 *
 *   @stage <stage>        required; one of STAGES below (run in that order), or manual: never run by test.js
 *   @name <text>          required; the name on test.js failure and verbose lines
 *   @order <integer>      optional (default 50); order within the stage, ties by file name
 *   @args-default <args>  optional; arguments in the default run (space separated)
 *   @args-full <args>     optional; arguments with --full and when its slower check runs (not inherited from @args-default).
 *                         {repo} stands for the real repo (test.js --repo)
 *   @full-only            optional; runs only with --full
 *   @slow <check>         optional; this suite is the tools/checks.js check <check> (run there with @args-full)
 *   @alone                optional; never overlaps another suite in a parallel run. Needed when the suite measures time or fails if
 *                         another process writes in the repo. (Two suites that write the same file need this too: better, give
 *                         each its own temp file)
 *   @echo <heading>       optional; test.js reprints the suite's report lines (two-space indent) under <heading>
 *
 * Gating: test.js runs the static stage, then the data stage, then the rest, and stops at a failure, so the cheap static and data
 * stages gate the slow ones. Within each of those, suites run side by side (test/suite_runner.js; test.js --serial: one at a time). A suite that cannot run here prints "SKIPPED: <reason>" and exits 0 (test/harness.js skip()).
 */
const fs = require('fs');
const path = require('path');

/** Stage ids in run order, with the title test.js prints. gate: the whole stage must pass before anything after it starts. */
const STAGES = [
	{ id: 'static', title: 'static checks', gate: true },          // lint, code hygiene, Hangul ratchet: seconds, catch the most common breakage
	{ id: 'data', title: 'data integrity', gate: true },           // data.js rows, tag taxonomy, homonyms
	{ id: 'generation', title: 'generation' },         // smoke generation, study-text gaps
	{ id: 'engine', title: 'language engine' },        // concord, semantic sets, pronunciation, analyzer, golden sentences
	{ id: 'apps', title: 'apps and pages' },           // webapp, fc2, flashcards, listen_practice, exam, speech_test, spreadsheet
	{ id: 'tooling', title: 'repo tooling' },          // flags and hooks, content hygiene, data tools, CLI --help, bench
];
const STAGE_IDS = STAGES.map(s => s.id);
const VALUE_TAGS = new Set(['stage', 'name', 'order', 'args-default', 'args-full', 'slow', 'echo']);
const FLAG_TAGS = new Set(['full-only', 'alone']);
const HEADER_WITHIN = 15;   // the header block must start this near the top: a JSDoc further down is not a header

/** { tags, errors } from a suite file's text: the tags of its header block comment. */
function parseHeader(text) {
	const errors = [], tags = {};
	const start = text.indexOf('/**'), end = start < 0 ? -1 : text.indexOf('*/', start);
	const startLine = start < 0 ? Infinity : text.slice(0, start).split('\n').length;
	if (start < 0 || end < 0 || startLine > HEADER_WITHIN) return { tags, errors: [`no header comment (/** ... */ starting in the first ${HEADER_WITHIN} lines) with @stage and @name tags`] };
	for (const line of text.slice(start + 3, end).split('\n')) {
		const m = line.match(/^\s*\*?\s*@([a-z][a-z-]*)(?:[ \t]+(.*?))?\s*$/);
		if (!m) continue;
		const [, tag, value = ''] = m;
		if (!VALUE_TAGS.has(tag) && !FLAG_TAGS.has(tag)) { errors.push(`unknown tag @${tag}`); continue; }
		if (tag in tags) { errors.push(`@${tag} appears twice`); continue; }
		if (FLAG_TAGS.has(tag) && value) { errors.push(`@${tag} takes no value (got "${value}")`); continue; }
		tags[tag] = FLAG_TAGS.has(tag) ? true : value;
	}
	if (!('stage' in tags)) errors.push(`no @stage tag (${STAGE_IDS.join(', ')} or manual)`);
	else if (!STAGE_IDS.includes(tags.stage) && tags.stage !== 'manual') errors.push(`@stage ${tags.stage || '(empty)'}: must be ${STAGE_IDS.join(', ')} or manual`);
	if (tags.stage !== 'manual' && !tags.name) errors.push('no @name tag (the name test.js prints)');
	if ('order' in tags && !/^-?\d+$/.test(tags.order)) errors.push(`@order ${tags.order || '(empty)'}: must be an integer`);
	for (const t of ['slow', 'echo']) if (t in tags && !tags[t]) errors.push(`@${t} needs a value`);
	return { tags, errors };
}

const splitArgs = s => (s ? s.split(/\s+/).filter(Boolean) : []);
const stageIndex = id => { const i = STAGE_IDS.indexOf(id); return i < 0 ? 99 : i; };

/**
 * Every test/*_test.js under root: { suites: [{ file, path, stage, name, order, argsDefault, argsFull, fullOnly, alone, slow, echo }]
 * sorted by stage, order, file; errors: ['file: problem'] }. checkNames: the tools/checks.js check names @slow may use (omit to
 * skip that cross-check).
 */
function discover(root, checkNames) {
	const dir = path.join(root, 'test');
	const suites = [], errors = [];
	for (const file of fs.readdirSync(dir).filter(f => f.endsWith('_test.js')).sort()) {
		const { tags, errors: errs } = parseHeader(fs.readFileSync(path.join(dir, file), 'utf8'));
		for (const e of errs) errors.push(`test/${file}: ${e}`);
		if (errs.length) continue;
		suites.push({
			file, path: path.join(dir, file), stage: tags.stage, name: tags.name || file,
			order: 'order' in tags ? parseInt(tags.order, 10) : 50, argsDefault: splitArgs(tags['args-default']),
			argsFull: splitArgs(tags['args-full']), fullOnly: !!tags['full-only'], alone: !!tags.alone, slow: tags.slow || null, echo: tags.echo || null,
		});
	}
	if (checkNames) {
		for (const s of suites) if (s.slow && !checkNames.includes(s.slow)) errors.push(`test/${s.file}: @slow ${s.slow} is not a tools/checks.js check (${checkNames.join(', ')})`);
		const bySlow = {};
		for (const s of suites) if (s.slow) (bySlow[s.slow] = bySlow[s.slow] || []).push(s.file);
		for (const [check, files] of Object.entries(bySlow)) if (files.length > 1) errors.push(`@slow ${check} is claimed by ${files.length} suites: ${files.join(', ')}`);
	}
	suites.sort((a, b) => stageIndex(a.stage) - stageIndex(b.stage) || a.order - b.order || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
	return { suites, errors };
}

/** The suites test.js runs in stage id, with their arguments for this mode ({repo} filled in). */
function forStage(root, id, { full = false, repo = root } = {}) {
	return discover(root).suites.filter(s => s.stage === id && (full || !s.fullOnly))
		.map(s => Object.assign({}, s, { args: argsFor(s, full, repo) }));
}

function argsFor(suite, full, repo) {
	return (full ? suite.argsFull : suite.argsDefault).map(a => a.split('{repo}').join(repo));
}

module.exports = { STAGES, parseHeader, discover, forStage, argsFor };
