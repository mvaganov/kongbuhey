/**
 * test/listen_import_test.js - listen_import/ (private practice sets from an mp3 and a script) in jsdom with a small in-memory
 * IndexedDB: the script parser, making a set in the page (a file that does not play is refused), the units found in the browser
 * equal the ones Node finds, the set as a track in listen_practice/ with its audio, 🎤 Speak, and Delete. A browser without the
 * set sees nothing of it. Fixtures are invented: no private text in tests.
 *
 * @stage apps
 * @name listen_import page (jsdom: make a set, listen, speak, delete)
 * @order 105
 */
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const Sets = require('../listen_import/sets.js');
let n = 0;
const t = async (name, fn) => { try { await fn(); n++; } catch (err) { console.error(`  [FAIL] ${name}\n${err.stack}`); process.exitCode = 1; } };
const until = async (what, f) => { for (let i = 0; i < 400; i++) { if (f()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error('timed out: ' + what); };

/** The part of IndexedDB that sets.js uses. disk: { store name: Map } is shared by the pages of one "browser". */
function fakeIndexedDB(disk) {
	const later = f => setTimeout(f, 0);
	const db = {
		createObjectStore: name => { disk[name] = new Map(); },
		transaction() {
			const tx = {}, req = result => ({ result });
			tx.objectStore = name => ({
				put: v => { disk[name].set(v.id, v); return req(v.id); }, get: id => req(disk[name].get(id)),
				getAll: () => req([...disk[name].values()]), delete: id => { disk[name].delete(id); return req(); }
			});
			later(() => tx.oncomplete());
			return tx;
		}
	};
	return { open() { const r = { result: db }; later(() => { if (!disk.sets) r.onupgradeneeded(); r.onsuccess(); }); return r; } };
}

async function open(dir, { disk, mem }, hash = '') {
	const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
	class NoPrivate extends ResourceLoader {
		fetch(url, options) { return url.includes('/local/') ? Promise.resolve(Buffer.from('')) : super.fetch(url, options); }
	}
	const page = path.join(ROOT, dir, 'index.html'), errors = [], seen = { went: [], blobs: [], playable: true };
	const vc = new VirtualConsole();
	vc.on('jsdomError', e => errors.push(e.message));
	const dom = await JSDOM.fromFile(page, {
		url: pathToFileURL(page).href + hash, runScripts: 'dangerously', resources: new NoPrivate(), pretendToBeVisual: true, virtualConsole: vc,
		beforeParse(w) {
			Object.defineProperty(w, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true });
			w.indexedDB = fakeIndexedDB(disk);
			w.TextDecoder = TextDecoder;
			w.URL.createObjectURL = b => { seen.blobs.push(b); return 'blob:fake-' + seen.blobs.length; };
			w.URL.revokeObjectURL = () => {};
			w.confirm = () => true;
			w.scrollBy = () => {};
			const media = w.HTMLMediaElement.prototype;
			media.pause = media.load = () => {};
			// jsdom loads no media: a file "plays" (12 s) or fails, as the test says.
			Object.defineProperty(media, 'duration', { get: () => 12 });
			Object.defineProperty(media, 'src', { get() { return this.getAttribute('src'); }, set(v) { this.setAttribute('src', v); setTimeout(() => this.dispatchEvent(new w.Event(seen.playable ? 'loadedmetadata' : 'error')), 0); } });
		}
	});
	const w = dom.window, d = w.document;
	await new Promise(r => w.addEventListener('load', r));
	(w.ListenPractice || w.ListenImport).go = url => seen.went.push(url);
	const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
	return { w, d, errors, seen, click };
}

const SCRIPT = '학교에 가요. 물을 마셔요!\n\n가: 3:00에 만나요.\nLet\'s meet at three.\n친구가 와요. 밥을 먹어요.\nA friend comes. We eat.';

async function main() {
	await t('parseScript: sentences, speaker, English of the line above; a line with English is not split', () => {
		assert.deepStrictEqual(Sets.parseScript(SCRIPT, true), [
			{ speaker: null, ko: '학교에 가요.', en: '' }, { speaker: null, ko: '물을 마셔요!', en: '' },
			{ speaker: '가', ko: '3:00에 만나요.', en: 'Let\'s meet at three.' },
			{ speaker: null, ko: '친구가 와요. 밥을 먹어요.', en: 'A friend comes. We eat.' }]);
		assert.strictEqual(Sets.parseScript(SCRIPT, false).length, 3);
		assert.strictEqual(Sets.parseScript('3:00에 만나요.', true)[0].speaker, null, 'a time is not a speaker');
		assert.deepStrictEqual(Sets.parseScript('Title only\n', true), []);
	});

	const phone = { disk: {}, mem: new Map() };
	let id;
	const p = await open('listen_import', phone);
	await p.w.ListenImport.ready;
	const $ = x => p.d.getElementById(x), status = () => $('status').textContent;
	const choose = (input, file) => { Object.defineProperty($(input), 'files', { value: [file], configurable: true }); $(input).dispatchEvent(new p.w.Event('change')); };

	await t('nothing is saved without a recording, without a script, or when the browser cannot play the file', async () => {
		p.click($('make'));
		assert.match(status(), /recording/);
		choose('mp3', new p.w.File([new Uint8Array([255, 243, 1, 2])], 'talk.mp3', { type: 'audio/mpeg' }));
		p.click($('make'));
		assert.match(status(), /script/);
		choose('script', new p.w.File([new Uint8Array(Buffer.from(SCRIPT))], 'my talk.txt', { type: 'text/plain' }));
		await until('the script is read', () => $('text').value);
		assert.strictEqual($('title').value, 'my talk');
		assert.strictEqual(p.d.querySelectorAll('#preview li').length, 4);
		p.seen.playable = false;
		p.click($('make'));
		await until('refused', () => /cannot play/.test(status()));
		assert.strictEqual(phone.disk.sets.size + phone.disk.audio.size, 0);
		p.seen.playable = true;
	});
	await t('Make: the set is stored with its audio bytes and, per line, the units Node\'s analyzer finds', async () => {
		p.click($('make'));
		await until('saved', () => /^(Ready|Not)/.test(status()));
		assert.match(status(), /^Ready/);
		const set = [...phone.disk.sets.values()][0];
		id = set.id;
		assert.strictEqual(set.duration, 12);
		assert.deepStrictEqual([...new Uint8Array(phone.disk.audio.get(id).data)], [255, 243, 1, 2]);
		const { lineUnits } = require('../tools/listen_build.js');
		for (const l of set.lines) assert.deepStrictEqual([...l.units], lineUnits(l.ko), l.ko);
		assert.ok(set.lines[0].units.length > 1, 'units were found');
		assert.strictEqual(p.d.querySelectorAll('#sets .line').length, 1);
	});
	await t('🎤 Speak: hands the lines to speech_test through storage, with the way back to this set\'s listening page', () => {
		p.click(p.d.querySelector('.speak-set'));
		assert.deepStrictEqual(p.seen.went, ['../speech_test/index.html']);
		const a = JSON.parse(phone.mem.get('kb.speech.assignment')), back = new URL(a.back);
		assert.strictEqual(a.lines.length, 4);
		assert.ok(back.pathname.endsWith('/listen_practice/index.html'));
		assert.strictEqual(new URLSearchParams(back.hash.slice(1)).get('t'), 'my:' + id);
	});

	await t('listen_practice: 🎧 Listen opens the set as a track with its audio, lines and progress; its name stays out of the review address', async () => {
		const href = p.d.querySelector('#sets a.go').getAttribute('href');
		const q = await open('listen_practice', phone, href.slice(href.indexOf('#')));
		await until('the recording is loaded', () => q.d.getElementById('audio').src);
		const sel = q.d.getElementById('track');
		assert.match(sel.selectedOptions[0].textContent, /^My recordings · my talk/);
		assert.strictEqual(q.d.getElementById('audio').src, 'blob:fake-1');
		assert.strictEqual(q.seen.blobs[0].size, 4);
		assert.strictEqual(q.d.querySelectorAll('#lines .line').length, 4);
		const ta = q.d.querySelector('#lines textarea');
		ta.value = '학교에 가요'; ta.dispatchEvent(new q.w.Event('input', { bubbles: true }));
		q.click(q.d.querySelector('#lines .check'));
		assert.ok(JSON.parse(phone.mem.get(`kb.listen.chk.my|${id}`))[0].done);
		q.click(q.d.querySelector('#lines .review'));
		assert.ok(q.seen.went[0].startsWith('../fc2/index.html?review=') && !decodeURIComponent(q.seen.went[0].replace(/\+/g, ' ')).includes('my talk'), q.seen.went[0]);
		// A book track again: its web address, not the recording.
		sel.value = '1'; sel.dispatchEvent(new q.w.Event('change'));
		assert.match(q.d.getElementById('audio').src, /^https:/);
		assert.deepStrictEqual(q.errors, []);
		q.w.close();
	});
	await t('another browser sees no trace of the set', async () => {
		const q = await open('listen_practice', { disk: {}, mem: new Map() });
		await until('the track list', () => q.d.getElementById('track').options.length);
		assert.ok(![...q.d.getElementById('track').options].some(o => /My recordings/.test(o.textContent)));
		q.w.close();
	});
	await t('Delete: the set, its audio, answers, scores and the copy handed to speech_test are gone', async () => {
		p.click(p.d.querySelector('.del'));
		await until('deleted', () => /None yet/.test($('sets').textContent));
		assert.strictEqual(phone.disk.sets.size + phone.disk.audio.size, 0);
		assert.deepStrictEqual([...phone.mem.keys()].filter(k => k.includes(id) || k === 'kb.speech.assignment'), []);
		assert.deepStrictEqual(p.errors, []);
	});
	p.w.close();
}

main().catch(err => { console.error(`  [FAIL] listen_import page\n${err.stack}`); process.exitCode = 1; }).then(() => {
	console.log(`listen_import page: ${n} passed${process.exitCode ? ', some FAILED' : ''}`);
});
