#!/usr/bin/env node
/**
 * test/file_manifest_test.js - the list of files the test workflow writes (test/file_manifest.js) is complete in itself, and the
 * watcher that `node test.js --full` checks it with (test/file_watch.js) notices each kind of unexpected write, in a temp folder.
 *
 * @stage tooling
 * @name File manifest and watcher
 * @order 16
 */
'use strict';
const T = require('./harness.js')('file manifest');
const fs = require('fs'), os = require('os'), path = require('path');
const { FILES, IGNORED } = require('./file_manifest.js');
const { watch, toRegExp } = require('./file_watch.js');
const { discover } = require('./suite_discovery.js');

const suites = discover(path.resolve(__dirname, '..')).suites, suite = f => suites.find(s => s.file === f);
const say = l => l.map(e => e.path).join(', ');
T.check([...FILES, ...IGNORED].every(e => e.path && (e.purpose || '').length >= 15), 'every entry says what the file is for');
let bad = FILES.filter(e => !['temporary', 'kept'].includes(e.kind) || !Array.isArray(e.by) || !e.by.length || !e.by.every(b => b === 'test.js' || b === 'anyone' || suite(b)));
T.check(!bad.length, 'every entry has a kind and existing writers', say(bad));
bad = FILES.filter(e => e.by.filter(b => suite(b) && !suite(b).alone).length > 1 && !e.shared);
T.check(!bad.length, 'no file has two writers that can run at the same time, unless `shared` says why that is safe', say(bad));
T.check(new Set(FILES.map(e => e.path)).size === FILES.length, 'no path is listed twice');
T.check(toRegExp('data/_x_*').test('data/_x_a.js') && !toRegExp('data/_x_*').test('data/_x_a/b.js') && toRegExp('.git/**').test('.git/a/b') && toRegExp(']a.txt').test(']a.txt')
	&& toRegExp('{a,b}/c.js').test('b/c.js') && !toRegExp('a.js').test('abjs'), 'manifest paths: * stays in a folder, ** does not, {a,b} alternatives, the rest is literal');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-watch-'));
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const at = p => path.join(root, p), sleep = ms => new Promise(r => setTimeout(r, ms));
const LIST = {
	FILES: [{ path: 'out.txt', by: ['a_test.js'], kind: 'kept' }, { path: 'log.txt', by: ['anyone'], kind: 'kept' }, { path: 'data/_tmp_*', by: ['a_test.js'], kind: 'temporary' }],
	IGNORED: [{ path: '.git/**' }],
};
const A = { file: 'a_test.js' }, B = { file: 'b_test.js' };

(async () => {
	for (const d of ['data', '.git']) fs.mkdirSync(at(d));
	fs.writeFileSync(at('source.js'), '1');
	fs.writeFileSync(at('gone.js'), '1');
	const whole = new Date(1.7e12), old = new Date(1.6e12);   // whole milliseconds: utimes cannot set finer ones
	fs.utimesSync(at('source.js'), whole, whole);
	await sleep(150);   // the setup's own events are over before watching starts

	let w = watch(root, LIST, { serial: true });
	w.start(A);
	fs.writeFileSync(at('out.txt'), 'x'); fs.writeFileSync(at('log.txt'), 'x'); fs.writeFileSync(at('.git/index'), 'x');
	fs.utimesSync(at('source.js'), old, whole);   // what reading a file does on Windows: only the access time changes
	fs.writeFileSync(at('data/_tmp_1'), 'x'); await sleep(50); fs.rmSync(at('data/_tmp_1'));
	await w.end(A);
	let r = await w.stop();
	T.check(!r.lost && !r.problems.length, 'listed files written by their suite, files only read, ignored folders and removed temporary files are fine', JSON.stringify(r));

	w = watch(root, LIST, { serial: true });
	w.start(A);
	fs.writeFileSync(at('new.txt'), 'x'); fs.writeFileSync(at('data/_tmp_2'), 'x'); fs.writeFileSync(at('source.js'), '22'); fs.rmSync(at('gone.js'));
	await w.end(A);
	w.start(B);
	fs.writeFileSync(at('out.txt'), 'y'); fs.writeFileSync(at('brief.txt'), 'x'); await sleep(50); fs.rmSync(at('brief.txt'));
	await w.end(B);
	r = await w.stop();
	const has = (p, text) => r.problems.some(l => l.startsWith(p + ':') && l.includes(text));
	T.check(has('new.txt', 'while a_test.js ran'), 'a new unlisted file is reported with the suite that ran', r.problems.join('\n'));
	T.check(has('source.js', 'not in') && has('gone.js', 'not in'), 'an edited and a deleted source file are reported', r.problems.join('\n'));
	T.check(has('brief.txt', 'while b_test.js ran'), 'a file that existed only for a moment is reported', r.problems.join('\n'));
	T.check(has('out.txt', 'only a_test.js may write it; written while b_test.js ran'), 'a listed file written by another suite is reported', r.problems.join('\n'));
	T.check(has('data/_tmp_2', 'still there'), 'a temporary file left behind is reported', r.problems.join('\n'));
	T.check(r.problems.length === 6, 'and nothing else is', r.problems.join('\n'));
	T.done();
})().catch(err => { console.error(err); process.exit(1); });
