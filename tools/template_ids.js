#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/template_ids.js'); // failed runs -> test.js report
/**
 * template_ids.js: which verified-template ids are used, which numbers are free, and the next id to give a new template.
 * Ids look like `vs_<n>` or `vs_<source>_<n>`; the prefix is the id without its trailing `_<n>`.
 *
 *   node tools/template_ids.js                       every prefix: count, number range, gaps, duplicates
 *   node tools/template_ids.js --prefix vs_ygr2u3    one prefix, plus the next free id
 *   node tools/template_ids.js --file <copy.js>      read another verified_sentences.js (default data/verified_sentences.js)
 *   node tools/template_ids.js --json                machine-readable
 *
 * Exit 1 when any id is used twice (the generator keys caches, fixtures, saves and local/verified_originals.js by id).
 * A new id is always past the highest number of its prefix: a gap is usually a deleted template whose id may still be
 * referenced (golden fixtures, the tuning ledger, phone saves, the private originals overlay), so gaps are never reused.
 * Library: idUsage(ids), nextFreeId(ids, prefix), assignFreshIds(templates, usedIds) (used by tools/text_analyzer.js).
 */
'use strict';
if (require.main === module) require('./cli_help.js').exitWithHeaderHelp(__filename);   // also a library: never answer another CLI's --help

const path = require('path');

/** 'vs_ygr2u3_12' -> { prefix: 'vs_ygr2u3', n: 12 }; an id without a trailing number -> { prefix: id, n: null }. */
function parseId(id) {
	const m = /^(.*)_(\d+)$/.exec(String(id));
	return m ? { prefix: m[1], n: Number(m[2]) } : { prefix: String(id), n: null };
}

/** Per prefix: { count, min, max, gaps: [n...], duplicates: [id...], unnumbered: [id...] }, plus overall duplicates. */
function idUsage(ids) {
	const byPrefix = new Map();
	const seen = new Set();
	const duplicates = [];
	for (const id of ids) {
		if (seen.has(id)) duplicates.push(id); else seen.add(id);
		const { prefix, n } = parseId(id);
		if (!byPrefix.has(prefix)) byPrefix.set(prefix, { prefix, count: 0, numbers: new Set(), unnumbered: [], duplicates: [] });
		const p = byPrefix.get(prefix);
		p.count++;
		if (n === null) p.unnumbered.push(id);
		else if (p.numbers.has(n)) p.duplicates.push(id);
		else p.numbers.add(n);
	}
	const prefixes = [...byPrefix.values()].map(p => {
		const nums = [...p.numbers].sort((a, b) => a - b);
		const min = nums.length ? nums[0] : null, max = nums.length ? nums[nums.length - 1] : null;
		const gaps = [];
		for (let k = 1, i = 0; max !== null && k < max; k++) { while (nums[i] < k) i++; if (nums[i] !== k) gaps.push(k); }
		return { prefix: p.prefix, count: p.count, min, max, gaps, duplicates: p.duplicates, unnumbered: p.unnumbered };
	}).sort((a, b) => a.prefix.localeCompare(b.prefix));
	return { total: ids.length, duplicates, prefixes };
}

/** The next id for a prefix: one past its highest number (never a gap; see the header). */
function nextFreeId(ids, prefix) {
	let max = 0;
	for (const id of ids) { const p = parseId(id); if (p.prefix === prefix && p.n !== null && p.n > max) max = p.n; }
	return `${prefix}_${max + 1}`;
}

/**
 * Gives every template whose id is already in usedIds (or repeats one given earlier in the list) the next free id of its
 * prefix. Mutates the templates and usedIds; returns [{ from, to }] for each renumbered template.
 */
function assignFreshIds(templates, usedIds) {
	const used = usedIds instanceof Set ? usedIds : new Set(usedIds);
	const renamed = [];
	for (const t of templates) {
		if (!t || !t.id) continue;
		if (used.has(t.id)) {
			const to = nextFreeId(used, parseId(t.id).prefix);
			renamed.push({ from: t.id, to });
			t.id = to;
		}
		used.add(t.id);
	}
	return renamed;
}

function loadIds(file) {
	delete require.cache[require.resolve(file)];
	return require(file).VERIFIED_SENTENCES.map(row => (Array.isArray(row) ? row[0] : row.id));
}

if (require.main === module) {
	const args = process.argv.slice(2);
	const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
	const file = path.resolve(opt('--file') || path.join(__dirname, '..', 'data', 'verified_sentences.js'));
	const ids = loadIds(file);
	const prefix = opt('--prefix');
	const usage = idUsage(ids);
	const rows = prefix ? usage.prefixes.filter(p => p.prefix === prefix) : usage.prefixes;
	if (args.includes('--json')) {
		console.log(JSON.stringify({ file: path.relative(process.cwd(), file), ...usage, prefixes: rows, ...(prefix ? { next: nextFreeId(ids, prefix) } : {}) }, null, 1));
	} else {
		const span = gaps => (gaps.length > 12 ? `${gaps.slice(0, 12).join(',')} ... (${gaps.length})` : gaps.join(',') || '-');
		console.log(`${usage.total} templates, ${usage.prefixes.length} prefixes, ${usage.duplicates.length} duplicate ids (${path.relative(process.cwd(), file)})`);
		for (const p of rows) {
			console.log(`  ${p.prefix.padEnd(14)} ${String(p.count).padStart(4)}  ${p.max === null ? 'unnumbered' : `${p.min}..${p.max}`}  gaps: ${span(p.gaps)}` +
				`${p.duplicates.length ? `  DUPLICATES: ${p.duplicates.join(', ')}` : ''}${p.unnumbered.length ? `  unnumbered: ${p.unnumbered.join(', ')}` : ''}`);
		}
		if (prefix) console.log(rows.length ? `next free: ${nextFreeId(ids, prefix)}` : `no template uses ${prefix}; next free: ${prefix}_1`);
		if (usage.duplicates.length) console.log(`duplicate ids: ${usage.duplicates.join(', ')}`);
	}
	process.exit(usage.duplicates.length ? 1 : 0);
}

module.exports = { parseId, idUsage, nextFreeId, assignFreshIds };
