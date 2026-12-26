/**
 * test/listen_practice_test.js - the listen_practice/ page in jsdom with invented transcripts (the private local/ file is blocked):
 * per-line Check results and the first/last score pills, the track list's progress marks (✎ untouched, 📝 started, ✅ every line
 * all green), "Review language" (the fc2 address it opens, the audio position it saves, the message for transcripts without unit
 * lists) and the way back (#t=<track>&line=<i>: same track, results shown again). Also tools/listen_build.js lineUnits on an
 * invented sentence. The fc2 side of the review (?review=...) is in test/fc2_ui_test.js and test/fc2_sim_test.js.
 * Fixtures are invented: no book text in tests.
 *
 * @stage apps
 * @name listen_practice page (jsdom: checks, progress, line review)
 * @order 100
 */
'use strict';
require('./suite_env.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
let n = 0;
const t = async (name, fn) => { try { await fn(); n++; } catch (err) { console.error(`  [FAIL] ${name}\n${err.stack}`); process.exitCode = 1; } };

// The first track of the committed audio index; the invented transcript is filed under its key.
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'listen_practice', 'audio_index.js'), 'utf8'), ctx);
const PAGE0 = ctx.window.LISTEN_INDEX[0], TRACK = PAGE0.tracks[0], KEY = `${PAGE0.lesson}|${TRACK.section}`;
const LINES = [
	{ speaker: null, ko: '저는 학교에 가요.', en: 'I go to school.', units: [2, 3] },
	{ speaker: '가', ko: '물을 마셔요.', en: 'I drink water.', units: [5] }
];

async function open(mem, hash = '') {
	const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
	class NoPrivate extends ResourceLoader {
		fetch(url, options) { return url.includes('/local/') ? Promise.resolve(Buffer.from('')) : super.fetch(url, options); }
	}
	const page = path.join(ROOT, 'listen_practice', 'index.html'), errors = [], seen = { went: [], alerts: [] };
	const vc = new VirtualConsole();
	vc.on('jsdomError', e => errors.push(e.message));
	const dom = await JSDOM.fromFile(page, {
		url: require('url').pathToFileURL(page).href + hash, runScripts: 'dangerously', resources: new NoPrivate(), pretendToBeVisual: true, virtualConsole: vc,
		beforeParse(w) {
			Object.defineProperty(w, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true });
			w.HTMLMediaElement.prototype.pause = () => {};
			w.HTMLMediaElement.prototype.load = () => {};
			w.scrollBy = () => {};
			w.alert = m => seen.alerts.push(m);
		}
	});
	await new Promise(r => dom.window.addEventListener('load', r));
	const w = dom.window;
	w.ListenPractice.go = url => seen.went.push(url);
	await new Promise(r => setTimeout(r, 80));   // the scroll-to-line timer
	return { w, d: w.document, errors, seen };
}

async function main() {
	await t('lineUnits: the units the analyzer finds in a line, vocabulary then grammar, each once', () => {
		const B = require('../tools/listen_build.js'), { KR_EN_languageUnits: U, DATA_SCHEMA: C } = require('../data/data.js');
		const ids = B.lineUnits('저는 학교에 가요.');
		const ko = id => U.find(u => u[C.Id] === id)[C.Korean];
		assert.ok(['학교', '가다'].every(k => ids.some(id => ko(id) === k)), `학교 and 가다 found: ${ids.map(ko).join(' ')}`);
		assert.strictEqual(new Set(ids).size, ids.length, 'no id twice');
	});

	await t('transcripts --repo <dir>: reads that checkout\'s proof files and writes its local/ outputs (code runs from here)', () => {
		const os = require('os'), { spawnSync } = require('child_process');
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listen-repo-'));
		try {
			fs.mkdirSync(path.join(dir, 'local', 'listening_book2', 'pages'), { recursive: true });
			fs.writeFileSync(path.join(dir, 'local', 'listening_book2', 'pages', 'p130.proof.txt'), '@ 11-1 Test\nH 1.\nS 저는 학교에 가요.\nEN I go to school.\n');
			const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'tools', 'listen_build.js'), 'transcripts', '--repo', dir], { encoding: 'utf8' });
			assert.strictEqual(r.status, 0, r.stderr);
			const out = JSON.parse(fs.readFileSync(path.join(dir, 'local', 'listen_transcripts.json'), 'utf8'));
			assert.deepStrictEqual(Object.keys(out.sections), ['11-1|1']);
			assert.strictEqual(out.sections['11-1|1'][0].en, 'I go to school.');
		} finally { fs.rmSync(dir, { recursive: true, force: true }); }
	});

	const mem = new Map([['kb.listen.transcripts', JSON.stringify({ built: '2026-01-01', sections: { [KEY]: LINES } })]]);
	let p = await open(mem);
	const opt = () => p.d.getElementById('track').selectedOptions[0].textContent;
	const click = el => el.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true }));
	const type = (i, v) => { const ta = p.d.querySelectorAll('.line textarea')[i]; ta.value = v; ta.dispatchEvent(new p.w.Event('input', { bubbles: true })); };
	const check = i => click(p.d.querySelectorAll('.line .check')[i]);
	const pills = i => [...p.d.querySelectorAll('.line')[i].querySelectorAll('.pill')].map(x => x.textContent);

	await t('a line card per transcript line, each with Review language; an untouched track is ✎', () => {
		assert.strictEqual(p.d.querySelectorAll('.line').length, LINES.length);
		assert.strictEqual(p.d.querySelectorAll('.line .review').length, LINES.length);
		assert.match(p.d.querySelector('.line h3').textContent, /^Line 1/);
		assert.ok(opt().endsWith('✎'), opt());
	});
	await t('typing starts the track (📝); Check shows the first score, later Checks add only "last"', () => {
		type(0, '저는 학교에');
		assert.ok(opt().endsWith('📝'), opt());
		check(0);
		const first = pills(0);
		assert.strictEqual(first.length, 1, 'one Check: one pill');
		assert.match(first[0], /^1st \d+%$/);
		assert.ok(!/100%/.test(first[0]), 'a partial answer is not 100%');
		type(0, '저는 학교 가요'); check(0);
		type(0, '저는 학교에 가요'); check(0);
		const now = pills(0);
		assert.deepStrictEqual(now, [first[0], 'last 100%'], 'the first attempt stays, the last replaces the middle one');
		assert.ok(p.d.querySelectorAll('.line')[0].querySelector('.pill.done'), 'all green: the last pill is marked done');
		assert.ok(p.d.querySelectorAll('.line')[0].querySelector('.en').nextElementSibling.classList.contains('pills'), 'the pills follow the English');
		assert.ok(opt().endsWith('📝'), 'one line left: still started');
	});
	await t('every line all green: the track is ✅', () => {
		type(1, '물을 마셔요'); check(1);
		assert.ok(opt().endsWith('✅'), opt());
		const chk = JSON.parse(mem.get('kb.listen.chk.' + KEY));
		assert.strictEqual(chk[0].n, 3); assert.strictEqual(chk[0].last, 100); assert.ok(chk[0].done && chk[1].done);
	});
	await t('a new Check below 100% takes the ✅ away again', () => {
		type(1, '물을'); check(1);
		assert.ok(opt().endsWith('📝'), opt());
		type(1, '물을 마셔요'); check(1);
	});
	await t('Review language: opens fc2 with the line\'s units and a way back to this track and line; saves the position', () => {
		p.w.document.getElementById('audio').currentTime = 0;
		click(p.d.querySelectorAll('.line .review')[1]);
		assert.strictEqual(p.seen.went.length, 1);
		const u = new URL(p.seen.went[0], 'file:///x/listen_practice/index.html');
		assert.ok(p.seen.went[0].startsWith('../fc2/index.html?'), p.seen.went[0]);
		assert.strictEqual(u.searchParams.get('review'), '5');
		assert.match(u.searchParams.get('title'), /Line 2$/);
		const back = new URL(u.searchParams.get('back')), h = new URLSearchParams(back.hash.slice(1));
		assert.ok(back.pathname.endsWith('/listen_practice/index.html'), back.href);
		assert.strictEqual(h.get('t'), TRACK.url); assert.strictEqual(h.get('line'), '1');
		assert.strictEqual(mem.get('kb.listen.pos.' + TRACK.url), '0', 'the audio position is saved');
		assert.deepStrictEqual(p.errors, []);
	});
	await t('🎤 Speak these lines: hands the transcript lines and a way back to speech_test through storage', () => {
		p.seen.went.length = 0;
		click(p.d.querySelector('#lines .speak'));
		assert.deepStrictEqual(p.seen.went, ['../speech_test/index.html']);
		const a = JSON.parse(mem.get('kb.speech.assignment'));
		assert.strictEqual(a.key, KEY);
		assert.deepStrictEqual(a.lines.map(l => l.ko), LINES.map(l => l.ko));
		assert.strictEqual(a.lines[1].speaker, '가');
		assert.strictEqual(new URLSearchParams(new URL(a.back).hash.slice(1)).get('t'), TRACK.url);
		mem.delete('kb.speech.assignment');
	});
	p.w.close();

	await t('back from the review (#t=<track>&line=<i>): same track, answers and Check results shown again, address cleaned', async () => {
		mem.set('kb.listen.track', JSON.stringify('https://elsewhere.invalid/other.mp3'));   // the hash wins over the stored track
		p = await open(mem, '#' + new URLSearchParams({ t: TRACK.url, line: '1' }));
		assert.strictEqual(p.d.getElementById('track').value, '0');
		// jsdom refuses history.replaceState on file:// (SecurityError, caught by the page); browsers clear the hash there and on http.
		assert.ok(p.w.location.hash === '' || p.w.location.protocol === 'file:', p.w.location.href);
		assert.strictEqual(p.d.querySelectorAll('.line textarea')[1].value, '물을 마셔요');
		assert.ok(pills(1).length === 2 && /Transcript/.test(p.d.querySelectorAll('.line .result')[1].textContent), 'the last Check is shown again');
		assert.ok(opt().endsWith('✅'), opt());
		assert.deepStrictEqual(p.errors, []);
		p.w.close();
	});

	await t('transcripts imported before unit lists existed: Review language explains, and stays', async () => {
		const old = new Map([['kb.listen.transcripts', JSON.stringify({ sections: { [KEY]: LINES.map(({ units, ...l }) => l) } })]]);
		p = await open(old);
		click(p.d.querySelector('.line .review'));
		assert.strictEqual(p.seen.went.length, 0);
		assert.match(p.seen.alerts[0] || '', /listen_build\.js transcripts/);
		p.w.close();
	});

	await t('a line in which no unit was found: Review language says so, and stays', async () => {
		p = await open(new Map([['kb.listen.transcripts', JSON.stringify({ sections: { [KEY]: LINES.map(l => ({ ...l, units: [] })) } })]]));
		click(p.d.querySelector('.line .review'));
		assert.strictEqual(p.seen.went.length, 0);
		assert.match(p.seen.alerts[0] || '', /No flashcards/);
		p.w.close();
	});
}

main().catch(err => { console.error(`  [FAIL] listen_practice page\n${err.stack}`); process.exitCode = 1; }).then(() => {
	console.log(`listen_practice page: ${n} passed${process.exitCode ? ', some FAILED' : ''}`);
});
