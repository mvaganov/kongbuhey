/**
 * test/speech_test_test.js - the speech_test/ page in jsdom with a fake SpeechRecognition (results are fed by hand) and
 * invented lines: progress through a line word by word, finishing a line in pieces or after a restart, the stuck hint,
 * ★ (no help) vs ✓, Skip, the finish card and its way back to listen_practice (same site only), typed text, and
 * speech_test/check.js on its own. The listen_practice side ("🎤 Speak these lines") is in test/listen_practice_test.js.
 * Fixtures are invented: no book text in tests.
 *
 * @stage apps
 * @name speech_test page (jsdom: fake recognition, hints, finish, way back)
 * @order 110
 */
'use strict';
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let n = 0;
const t = async (name, fn) => { try { await fn(); n++; } catch (err) { console.error(`  [FAIL] ${name}\n${err.stack}`); process.exitCode = 1; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ADVANCE_WAIT = 150;   // longer than speech_test/app.js ADVANCE_MS / 10 (page timers are sped up in open())

const LINES = [
	{ ko: '저는 학교에 가요.', en: 'I go to school.' },
	{ ko: '물을 마셔요.', en: 'I drink water.', speaker: '가' }
];

async function open(mem) {
	const { JSDOM, VirtualConsole } = require('jsdom');
	const page = path.join(ROOT, 'speech_test', 'index.html'), errors = [], seen = { recs: [], spoken: [] };
	const vc = new VirtualConsole();
	vc.on('jsdomError', e => errors.push(e.message));
	const dom = await JSDOM.fromFile(page, {
		url: require('url').pathToFileURL(page).href, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
		beforeParse(w) {
			Object.defineProperty(w, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true });
			w.scrollTo = () => {};
			// Fake recognizer: the test calls rec.say(text, final) to deliver a result like Chrome's continuous mode does.
			w.webkitSpeechRecognition = class {
				constructor() { this.results = []; seen.recs.push(this); }
				start() { this.started = true; }
				stop() { this.stopped = true; setTimeout(() => this.onend && this.onend(), 0); }
				abort() { this.aborted = true; setTimeout(() => this.onend && this.onend(), 0); }
				say(text, final) {
					const last = this.results[this.results.length - 1];
					const r = Object.assign([{ transcript: text }], { isFinal: final });
					const idx = last && !last.isFinal ? this.results.length - 1 : this.results.length;
					this.results[idx] = r;
					this.onresult({ resultIndex: idx, results: this.results });
				}
			};
			w.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
			w.speechSynthesis = { cancel() {}, getVoices: () => [{ lang: 'ko-KR', name: 'ko' }], speak(u) { seen.spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 0); } };
		}
	});
	await new Promise(r => dom.window.addEventListener('load', r));
	const w = dom.window, d = w.document;
	// The page's own timers (the pause before the next line) run 10x faster: same order, less waiting.
	const st = w.setTimeout;
	w.setTimeout = (f, ms, ...a) => st.call(w, f, Math.ceil((ms || 0) / 10), ...a);
	const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
	const rec = () => seen.recs[seen.recs.length - 1];
	return { w, d, errors, seen, click, rec };
}

async function main() {
	await t('check.js: words in order, a restart still finishes, near is not done, hint is the next words', () => {
		const C = require('../speech_test/check.js');
		const p = C.progress('저는 학교에 가요.', '저는 학교에');
		assert.strictEqual(p.said, 2); assert.strictEqual(p.done, false); assert.strictEqual(C.hint(p), '가요.');
		assert.ok(C.progress('저는 학교에 가요.', '저는 학교 저는 학교에 가요').done, 'starting over: the extra part does not count against the line');
		assert.ok(C.progress('저는 학교에 가요.', '저는학교에가요').done, 'spacing is ignored');
		assert.ok(!C.progress('저는 학교에 가요.', '저는 학교에 가여').done, 'one jamo off is not done');
		assert.strictEqual(C.progress('저는 학교에 가요.', '학교에 가요').said, 0, 'a missing first word holds the next-word pointer there');
		assert.deepStrictEqual(C.linesFromText(' 하나\n\n 둘 \r\n'), [{ ko: '하나' }, { ko: '둘' }]);
	});

	const back = 'file:///somewhere/listen_practice/index.html#t=x.mp3';
	const mem = new Map([['kb.speech.assignment', JSON.stringify({ key: 'k1', title: 'Lesson · Track', lines: LINES, back })]]);
	let p = await open(mem);
	const stage = () => p.d.getElementById('stage').textContent;

	await t('the assignment from listen_practice: title, first line, list, way back', () => {
		assert.strictEqual(p.d.getElementById('title').textContent, 'Lesson · Track');
		assert.match(stage(), /Line 1/); assert.match(stage(), /I go to school/);
		assert.strictEqual(p.d.querySelectorAll('#list .item').length, 2);
		assert.strictEqual(p.d.getElementById('back').href, back);
		assert.deepStrictEqual(p.errors, []);
	});
	await t('the mic starts Korean continuous recognition; words light up in order, the next one underlined', () => {
		p.click(p.d.getElementById('mic'));
		const r = p.rec();
		assert.ok(r.started); assert.strictEqual(r.lang, 'ko-KR'); assert.ok(r.continuous && r.interimResults);
		r.say('저는 학교', false);
		assert.strictEqual(p.d.querySelector('.target .w.next').textContent, '학교에', 'interim: 학교 is not yet 학교에');
		r.say('저는 학교에', true);
		assert.strictEqual(p.d.querySelector('.target .w.next').textContent, '가요.');
		assert.strictEqual(p.d.querySelector('.hint').textContent, '', 'progress made: no hint');
	});
	await t('a final result with no progress is stuck: the next words are shown and said with the mic paused, then it listens again', async () => {
		const r = p.rec();
		r.say('바나나', true);
		assert.strictEqual(p.d.querySelector('.hint').textContent, 'Next: 가요.');
		assert.ok(r.aborted, 'the mic is paused while the phone speaks');
		await sleep(10);
		assert.deepStrictEqual(p.seen.spoken, ['가요.']);
		assert.notStrictEqual(p.rec(), r, 'a new recognizer listens after the hint');
		assert.ok(p.rec().started);
		p.rec().say('바', false);
		assert.strictEqual(p.d.querySelector('.hint').textContent, 'Next: 가요.', 'the hint stays while the next try is still being heard');
	});
	await t('finishing the line (in a new recognizer session) marks ✓ (helped) and moves on', async () => {
		p.rec().say('가요', true);
		assert.ok(p.d.querySelector('.cur.done'), 'the finished line is outlined');
		await sleep(ADVANCE_WAIT);
		assert.match(stage(), /Line 2 · 가/);
		assert.strictEqual(p.d.querySelectorAll('#list .item .mk')[0].textContent, '✓');
		const res = JSON.parse(p.w.localStorage.getItem('kb.speech.res.k1'));
		assert.ok(res[0].done && !res[0].perfect); assert.strictEqual(res[0].best, 100);
	});
	await t('a line said right in one go is ★; the last line finishes with the way back to listen_practice', async () => {
		p.rec().say('물을 마셔요', true);
		await sleep(ADVANCE_WAIT);
		assert.strictEqual(p.d.querySelectorAll('#list .item .mk')[1].textContent, '★');
		const fin = p.d.getElementById('finish');
		assert.ok(!fin.hidden); assert.match(fin.textContent, /2 of 2 lines understood, 1 without help/);
		assert.strictEqual(fin.querySelector('a.go').href, back);
		assert.ok(p.seen.recs.every(r => r.stopped || r.aborted), 'listening stopped');
		assert.deepStrictEqual(p.errors, []);
	});
	await t('Say them again starts over; Skip marks ✗ and Hear takes the ★ away', async () => {
		p.click(p.d.querySelector('#finish .again'));
		assert.ok(p.d.getElementById('finish').hidden); assert.match(stage(), /Line 1/);
		p.click(p.d.getElementById('skip'));
		assert.strictEqual(p.d.querySelectorAll('#list .item .mk')[0].textContent, '✗');
		p.click(p.d.getElementById('hear'));
		await sleep(10);
		assert.strictEqual(p.seen.spoken[p.seen.spoken.length - 1], '물을 마셔요.');
		p.click(p.d.getElementById('mic'));
		p.rec().say('물을 마셔요', true);
		await sleep(ADVANCE_WAIT);
		assert.strictEqual(p.d.querySelectorAll('#list .item .mk')[1].textContent, '✓', 'heard first: ✓, not ★');
		assert.match(p.d.getElementById('finish').textContent, /1 of 2 lines/);
	});
	p.w.close();

	await t('an off-site back address is dropped (the page links to listen_practice instead); own text replaces the lines', async () => {
		const m = new Map([['kb.speech.assignment', JSON.stringify({ key: 'k2', lines: LINES, back: 'https://evil.invalid/' })]]);
		p = await open(m);
		assert.ok(p.d.getElementById('back').href.endsWith('/listen_practice/index.html'), p.d.getElementById('back').href);
		p.d.getElementById('text').value = '하나\n둘\n셋';
		p.click(p.d.getElementById('useText'));
		assert.strictEqual(p.d.querySelectorAll('#list .item').length, 3);
		assert.strictEqual(JSON.parse(m.get('kb.speech.assignment')).key, 'custom');
		p.w.close();
	});
	await t('no lines: says where lines come from, opens the text box, mic off', async () => {
		p = await open(new Map());
		assert.match(stage(), /Speak these lines/);
		assert.ok(p.d.getElementById('editor').open);
		assert.ok(p.d.getElementById('mic').disabled);
		p.w.close();
	});
}

main().catch(err => { console.error(`  [FAIL] speech_test page\n${err.stack}`); process.exitCode = 1; }).then(() => {
	console.log(`speech_test page: ${n} passed${process.exitCode ? ', some FAILED' : ''}`);
});
