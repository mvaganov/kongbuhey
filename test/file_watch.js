'use strict';
/**
 * test/file_watch.js - notices files the test suites write in the project folder and compares them with test/file_manifest.js
 * (library; used by `node test.js --full` only).
 *
 * Two views, because each misses something: change events (fs.watch) see files that exist only for a moment and say when, and a list
 * of all files (time and size) before and after sees every lasting change even if an event was lost. The operating system does not
 * say which program wrote a file, so a write is laid at the suites running at that moment: several in a parallel run, one with
 * --serial. File contents are never read. Not seen: the OS temp folder, and a second write to a file by a suite allowed to write it.
 */
const fs = require('fs');
const path = require('path');

const GRACE_MS = 500;   // parallel: an event can arrive just after its suite ended
const DRAIN_MS = 100;   // serial: wait this long after each suite instead, so its last events are not laid at the next one

/** A manifest path as a RegExp: ** any text, * no slash, {a,b} alternatives. */
function toRegExp(glob) {
	const src = glob.replace(/[.+?^$()|[\]\\]/g, '\\$&').replace(/\*\*|\*|\{([^}]*)\}/g, (m, list) => (m === '**' ? '.*' : m === '*' ? '[^/]*' : `(?:${list.split(',').join('|')})`));
	return new RegExp(`^${src}$`);
}
const compile = list => list.map(e => ({ ...e, re: toRegExp(e.path) }));

/** Map of 'path' -> 'mtime:size' for every file under root that is not ignored. */
function snapshot(root, ignored) {
	const out = new Map();
	const walk = rel => {
		let entries;
		try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch (_) { return; }   // deleted meanwhile
		for (const e of entries) {
			const p = rel ? `${rel}/${e.name}` : e.name;
			if (ignored(p) || ignored(p + '/')) continue;
			if (e.isDirectory()) walk(p);
			else if (e.isFile()) { try { const s = fs.statSync(path.join(root, p)); out.set(p, `${s.mtimeMs}:${s.size}`); } catch (_) { /* deleted meanwhile */ } }
		}
	};
	walk('');
	return out;
}

/**
 * Starts watching root. Returns { start(suite), end(suite), stop() }: call start and end around each suite (await end), then stop()
 * once: it resolves to a list of problems, one text line each (empty: every write was expected).
 */
function watch(root, { FILES, IGNORED }, { serial = false } = {}) {
	const files = compile(FILES), skip = compile(IGNORED), ignored = p => skip.some(e => e.re.test(p));
	const before = snapshot(root, ignored), runs = [], seen = new Map();
	let lost = null;
	const running = () => { const now = Date.now(); return runs.filter(r => now <= r.until).map(r => r.file); };
	const record = p => {
		if (!seen.has(p)) seen.set(p, []);
		const during = [...new Set(running())].sort().join(', '), list = seen.get(p);
		if (!list.includes(during)) list.push(during);
	};
	// An event is not yet a write: Windows also sends one when a file is only read (its last access time changes). It counts when the
	// time or size differs from what was last known, or the file came or went.
	const known = new Map(before);
	const onEvent = dir => (_, name) => {
		if (!name) { lost = 'the system dropped some change events'; return; }
		const p = (dir ? `${dir}/` : '') + String(name).split(path.sep).join('/');
		if (ignored(p) || ignored(p + '/')) return;
		let now = null;
		try { const s = fs.statSync(path.join(root, p)); if (s.isDirectory()) return; now = `${s.mtimeMs}:${s.size}`; } catch (_) { /* already deleted */ }
		if (now && known.get(p) === now) return;
		if (now) known.set(p, now); else known.delete(p);
		record(p);
	};
	// One watcher for the root's own files and one per folder below it, so the ignored folders (node_modules: thousands of reads) send nothing.
	const watchers = [];
	const add = (dir, recursive) => {
		try {
			const w = fs.watch(path.join(root, dir), { recursive }, onEvent(dir));
			w.on('error', err => { lost = err.message; });
			watchers.push(w);
		} catch (err) { lost = err.message; }
	};
	add('', false);
	for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && !ignored(e.name + '/')) add(e.name, true);

	const judgeWrite = (p, during) => {
		const entry = files.find(e => e.re.test(p));
		const when = during ? `while ${during} ran` : 'while no suite ran';
		if (!entry) return `${p}: not in test/file_manifest.js; written ${when}`;
		if (entry.by.includes('anyone') || entry.by.includes('test.js') || during.split(', ').some(s => entry.by.includes(s))) return null;
		return `${p}: only ${entry.by.join(', ')} may write it; written ${when}`;
	};
	return {
		start(suite) { runs.push({ file: suite.file, until: Infinity }); },
		async end(suite) {
			if (serial) await new Promise(r => setTimeout(r, DRAIN_MS));
			const run = runs.find(r => r.file === suite.file && r.until === Infinity);
			if (run) run.until = Date.now() + (serial ? -1 : GRACE_MS);
		},
		/** { problems, lost }: lost says why change events were missed, if they were (then only lasting changes were checked). */
		async stop() {
			await new Promise(r => setTimeout(r, DRAIN_MS));
			for (const w of watchers) w.close();
			const after = snapshot(root, ignored), problems = [];
			for (const [p, times] of seen) for (const during of times) { const bad = judgeWrite(p, during); if (bad) problems.push(bad); }
			for (const p of new Set([...before.keys(), ...after.keys()])) {
				if (before.get(p) === after.get(p)) continue;
				const entry = files.find(e => e.re.test(p));
				if (!entry && !seen.has(p)) problems.push(`${p}: not in test/file_manifest.js; ${!before.has(p) ? 'created' : !after.has(p) ? 'deleted' : 'edited'} during the run (moment unknown)`);
			}
			for (const p of after.keys()) { const e = files.find(x => x.re.test(p)); if (e && e.kind === 'temporary') problems.push(`${p}: temporary, but still there after the run${before.has(p) ? ' (it was there before too: an interrupted run may have left it)' : ''}`); }
			return { problems: problems.sort(), lost };
		},
	};
}

module.exports = { watch, toRegExp };
