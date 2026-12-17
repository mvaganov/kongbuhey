'use strict';
/**
 * test/suite_discovery.js - finds the test suites (library; test.js stages 0 and 6-8, tools/checks.js). Every `test/*_test.js`
 * is a suite and declares how it runs in tags inside its header, the first `/** ... *\/` block of the file, which must start in
 * its first 15 lines. Adding a test means
 * adding the file: nothing else lists suites. A missing or malformed tag is an error (test.js Stage 0 fails), never a warning.
 *
 *   @stage engine|apps|tooling|manual   required; the test.js stage (6, 7, 8); manual: never run by test.js
 *   @name <text>                        required; the name on test.js failure and timing lines
 *   @order <integer>                    optional (default 50); order within the stage, ties by file name
 *   @args-default <args>                optional; arguments in the default run (space separated)
 *   @args-full <args>                   optional; arguments with --full and when its slower check runs (not inherited from
 *                                       @args-default). {repo} stands for the real repo (test.js --repo)
 *   @full-only                          optional; runs only with --full
 *   @slow <check>                       optional; this suite is the tools/checks.js check <check> (run there with @args-full)
 *   @echo <heading>                     optional; test.js reprints the suite's report lines (two-space indent) under <heading>
 */
const fs = require('fs');
const path = require('path');

const STAGE_NUMBERS = { engine: 6, apps: 7, tooling: 8 };
const VALUE_TAGS = new Set(['stage', 'name', 'order', 'args-default', 'args-full', 'slow', 'echo']);
const FLAG_TAGS = new Set(['full-only']);
const HEADER_WITHIN = 15;   // the header block must start this near the top: a JSDoc further down is not a header

/** { tags, errors } from a suite file's text: the tags of its first block comment. */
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
	if (!('stage' in tags)) errors.push('no @stage tag (engine, apps, tooling or manual)');
	else if (!(tags.stage in STAGE_NUMBERS) && tags.stage !== 'manual') errors.push(`@stage ${tags.stage || '(empty)'}: must be engine, apps, tooling or manual`);
	if (tags.stage !== 'manual' && !tags.name) errors.push('no @name tag (the name test.js prints)');
	if ('order' in tags && !/^-?\d+$/.test(tags.order)) errors.push(`@order ${tags.order || '(empty)'}: must be an integer`);
	for (const t of ['slow', 'echo']) if (t in tags && !tags[t]) errors.push(`@${t} needs a value`);
	return { tags, errors };
}

const splitArgs = s => (s ? s.split(/\s+/).filter(Boolean) : []);

/**
 * Every test/*_test.js under root: { suites: [{ file, path, stage, stageNumber, name, order, argsDefault, argsFull, fullOnly, slow,
 * echo }] sorted by stage, order, file; errors: ['file: problem'] }. checkNames: the tools/checks.js check names @slow may use
 * (omit to skip that cross-check).
 */
function discover(root, checkNames) {
	const dir = path.join(root, 'test');
	const suites = [], errors = [];
	for (const file of fs.readdirSync(dir).filter(f => f.endsWith('_test.js')).sort()) {
		const { tags, errors: errs } = parseHeader(fs.readFileSync(path.join(dir, file), 'utf8'));
		for (const e of errs) errors.push(`test/${file}: ${e}`);
		if (errs.length) continue;
		suites.push({
			file, path: path.join(dir, file), stage: tags.stage, stageNumber: STAGE_NUMBERS[tags.stage] || null, name: tags.name || file,
			order: 'order' in tags ? parseInt(tags.order, 10) : 50, argsDefault: splitArgs(tags['args-default']),
			argsFull: splitArgs(tags['args-full']), fullOnly: !!tags['full-only'], slow: tags.slow || null, echo: tags.echo || null,
		});
	}
	if (checkNames) {
		for (const s of suites) if (s.slow && !checkNames.includes(s.slow)) errors.push(`test/${s.file}: @slow ${s.slow} is not a tools/checks.js check (${checkNames.join(', ')})`);
		const bySlow = {};
		for (const s of suites) if (s.slow) (bySlow[s.slow] = bySlow[s.slow] || []).push(s.file);
		for (const [check, files] of Object.entries(bySlow)) if (files.length > 1) errors.push(`@slow ${check} is claimed by ${files.length} suites: ${files.join(', ')}`);
	}
	suites.sort((a, b) => (a.stageNumber || 99) - (b.stageNumber || 99) || a.order - b.order || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
	return { suites, errors };
}

/** The suites test.js runs in stage n, with their arguments for this mode ({repo} filled in). */
function forStage(root, n, { full = false, repo = root } = {}) {
	return discover(root).suites.filter(s => s.stageNumber === n && (full || !s.fullOnly))
		.map(s => Object.assign({}, s, { args: argsFor(s, full, repo) }));
}

function argsFor(suite, full, repo) {
	return (full ? suite.argsFull : suite.argsDefault).map(a => a.split('{repo}').join(repo));
}

module.exports = { STAGE_NUMBERS, parseHeader, discover, forStage, argsFor };
