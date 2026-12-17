/**
 * test/exam_test.js - the exam/ page: grading and scoring (exam/exam.js) on invented data, the private local/exam_sets.js when this
 * computer has it (validity only: no text is printed), and a jsdom playthrough of exam/index.html (answer, hand in, self-grade,
 * reload). Fixtures are invented: no handout or book text in tests.
 *
 * @stage apps
 * @name exam page: grading and jsdom playthrough
 * @order 110
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Core = require('../exam/exam.js');

const ROOT = path.resolve(__dirname, '..');
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (err) { console.error(`  [FAIL] ${name}\n${err.stack}`); process.exitCode = 1; } };

const PAPER = {
	id: 'p1', title: 'Invented paper', sections: [
		{ id: 'I', title: '(  )에 쓰십시오.', box: ['가다', '먹다'], items: [
			{ n: '1', kind: 'fill', text: '어제 학교에 (  )어요.', answer: '갔어요', half: ['가다'] },
			{ n: '2', kind: 'fill', text: '밥을 (  )어요.', answer: '먹어요', accept: ['먹었어요'] }
		] },
		{ id: 'II', title: '고르십시오.', items: [
			{ n: '1', kind: 'choice', dialog: [['가', '뭐 해요?'], ['나', '책을 (  ).']], options: ['읽어요', '읽은', '읽게', '읽기'], answer: 1 },
			{ n: '2', kind: 'ox', text: '[하늘]이 파래요.', answer: 'O' }
		] },
		{ id: 'III', title: '쓰십시오.', items: [
			{ n: '1', kind: 'write', text: '비가 오다 / 집에 있어요.', answer: '비가 와서 집에 있어요.', accept: ['비가 오니까 집에 있어요.'] },
			{ n: '2', kind: 'open', text: '주말에 뭐 했어요?', example: '친구를 만났어요.' }
		] }
	]
};
const DATA = { built: '2026-01-01', answerStatus: 'proposed', sets: [PAPER] };

t('normalize ignores spaces, punctuation and case', () => {
	assert.strictEqual(Core.normalize(' 비가 와서, 집에 있어요. '), '비가와서집에있어요');
	assert.strictEqual(Core.normalize('ABC 1'), 'abc1');
	assert.strictEqual(Core.normalize(null), '');
});
t('valid data has no problems; broken items are named', () => {
	assert.deepStrictEqual(Core.validate(DATA), []);
	const bad = JSON.parse(JSON.stringify(DATA));
	bad.sets[0].sections[1].items[0].answer = 5;
	bad.sets[0].sections[1].items[1].answer = 'yes';
	bad.sets[0].sections[2].items[1].example = '';
	bad.sets[0].sections[0].items[1].n = '1';
	const p = Core.validate(bad).join('\n');
	assert.match(p, /II#1: choice needs/);
	assert.match(p, /II#2: ox answer/);
	assert.match(p, /III#2: open needs/);
	assert.match(p, /I#1: duplicate item/);
	assert.deepStrictEqual(Core.validate({}), ['no "sets" list']);
});
t('parse reads the local .js file form and plain JSON, and refuses bad data', () => {
	const js = '// comment\nwindow.EXAM_SETS = ' + JSON.stringify(DATA) + ';\n';
	assert.strictEqual(Core.parse(js).sets[0].id, 'p1');
	assert.strictEqual(Core.parse(JSON.stringify(DATA)).sets.length, 1);
	assert.throws(() => Core.parse('{"sets": []}'), /no "sets"/);
});
t('fill: surface right, dictionary form half, spaces ignored, wrong shows a diff', () => {
	const it = PAPER.sections[0].items[0];
	assert.strictEqual(Core.grade(it, '갔어요').status, 'right');
	assert.strictEqual(Core.grade(it, ' 갔 어요 ').status, 'right');
	const half = Core.grade(it, '가다');
	assert.strictEqual(half.status, 'half'); assert.strictEqual(half.points, 0.5);
	const wrong = Core.grade(it, '갓어요');
	assert.strictEqual(wrong.status, 'wrong');
	assert.ok(wrong.diff.typed.some(p => p.cls === 'near'), 'one-jamo slip is shown as near');
	assert.strictEqual(Core.grade(it, '').status, 'blank');
	assert.strictEqual(Core.grade(PAPER.sections[0].items[1], '먹었어요').status, 'right', 'accept list');
});
t('choice and ox are exact', () => {
	const [c, o] = PAPER.sections[1].items;
	assert.strictEqual(Core.grade(c, 1).points, 1);
	assert.strictEqual(Core.grade(c, '1').points, 1);
	assert.strictEqual(Core.grade(c, 2).status, 'wrong');
	assert.strictEqual(Core.grade(o, 'O').status, 'right');
	assert.strictEqual(Core.grade(o, 'X').status, 'wrong');
});
t('write: key or accept is right; anything else waits for the self-grade, against the closest key', () => {
	const it = PAPER.sections[2].items[0];
	assert.strictEqual(Core.grade(it, '비가 와서 집에 있어요').status, 'right');
	assert.strictEqual(Core.grade(it, '비가 오니까 집에 있어요.').status, 'right');
	const g = Core.grade(it, '비가 오니까 집에 있었어요.');
	assert.strictEqual(g.status, 'check'); assert.strictEqual(g.points, 0);
	assert.strictEqual(g.diff.key, '비가 오니까 집에 있어요.');
	assert.strictEqual(Core.grade(it, '비가 와서 집에 있었어요.', true).points, 1);
	assert.strictEqual(Core.grade(PAPER.sections[2].items[1], '영화를 봤어요.').status, 'check');
});
t('score sums sections and counts unjudged answers', () => {
	const answers = { 'I#1': '가다', 'I#2': '먹어요', 'II#1': 1, 'II#2': 'X', 'III#1': '비가 와서 집에 있었어요', 'III#2': '쉬었어요' };
	const s = Core.score(PAPER, answers, { 'III#2': true });
	assert.strictEqual(s.max, 6);
	assert.strictEqual(s.points, 0.5 + 1 + 1 + 0 + 0 + 1);
	assert.strictEqual(s.unchecked, 1);
	assert.deepStrictEqual(s.sections.map(x => x.points), [1.5, 1, 1]);
});
t('runs: [x] is underlined, (  ) is a blank', () => {
	assert.deepStrictEqual(Core.runs('저는 [하얀] 눈이 (  ) 좋아요'), [{ t: '저는 ' }, { t: '하얀', u: true }, { t: ' 눈이 ' }, { t: '', blank: true }, { t: ' 좋아요' }]);
});
t('the private local/exam_sets.js (when present) is valid', () => {
	const f = path.join(ROOT, 'local', 'exam_sets.js');
	if (!fs.existsSync(f)) return;
	const problems = Core.validate(Core.parse(fs.readFileSync(f, 'utf8')));
	assert.deepStrictEqual(problems, []);
});

/** jsdom: the page with the invented data (local/ files blocked), answering, handing in, self-grading, a reload. */
async function playthrough() {
	const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
	class NoPrivate extends ResourceLoader {
		fetch(url, options) { return url.includes('/local/') ? Promise.resolve(Buffer.from('')) : super.fetch(url, options); }
	}
	const page = path.join(ROOT, 'exam', 'index.html');
	const mem = new Map();
	const errors = [];
	const open = async () => {
		const vc = new VirtualConsole();
		vc.on('jsdomError', e => errors.push(e.message));
		const dom = await JSDOM.fromFile(page, {
			url: require('url').pathToFileURL(page).href, runScripts: 'dangerously', resources: new NoPrivate(), pretendToBeVisual: true, virtualConsole: vc,
			beforeParse(w) {
				Object.defineProperty(w, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true });
				mem.set('kb.exam.data', JSON.stringify(DATA));
				w.confirm = () => true;
				w.prompt = () => 'invented note';
				w.scrollTo = () => {};
			}
		});
		await new Promise(r => dom.window.addEventListener('load', r));
		return dom.window;
	};
	let w = await open(), d = w.document;
	const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
	const type = (sel, v) => { const el = d.querySelector(sel); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
	assert.strictEqual(d.querySelectorAll('.item').length, 6, 'every item is drawn');
	assert.ok(d.querySelector('u') && d.querySelector('.blank'), 'underline and blank are drawn');
	type('input[data-key="I#1"]', '갔어요');
	click(d.querySelector('button.opt[data-key="II#1"][data-val="1"]'));
	click(d.querySelector('button.opt[data-key="II#2"][data-val="X"]'));
	type('textarea[data-key="III#1"]', '비가 와서 집에 있었어요');
	assert.match(d.getElementById('progress').textContent, /4 \/ 6/);
	click(d.querySelector('[data-flag="II#2"]'));
	assert.ok(d.querySelector('[data-flag="II#2"]').classList.contains('on'), 'flag toggles on');
	click(d.getElementById('handin'));
	assert.ok(!d.getElementById('summary').hidden, 'summary after hand-in');
	assert.match(d.getElementById('summary').textContent, /^2 \/ 6/);
	click(d.querySelector('[data-self="III#1"][data-val="1"]'));
	assert.match(d.getElementById('summary').textContent, /^3 \/ 6/);
	assert.ok(d.querySelectorAll('input:disabled, textarea:disabled').length >= 3, 'answers are locked after hand-in');
	assert.strictEqual(errors.length, 0, errors.join('\n'));
	// Reload: the graded paper, the history entry and the flag survive.
	w.close();
	w = await open(); d = w.document;
	assert.match(d.getElementById('summary').textContent, /^3 \/ 6/);
	assert.match(d.getElementById('history').textContent, /3\/6/);
	assert.match(d.getElementById('flags').textContent, /1 question/);
	const flags = JSON.parse(mem.get('kb.exam.flags'));
	assert.strictEqual(flags[0].key, 'II#2'); assert.strictEqual(flags[0].note, 'invented note');
	click(d.getElementById('again'));
	assert.ok(d.getElementById('summary').hidden && !d.getElementById('handin').hidden, 'start again clears the paper');
	assert.strictEqual(errors.length, 0, errors.join('\n'));
	w.close();
	n++;
}

playthrough().catch(err => { console.error(`  [FAIL] jsdom playthrough\n${err.stack}`); process.exitCode = 1; }).then(() => {
	console.log(`exam: ${n} passed${process.exitCode ? ', some FAILED' : ''}`);
});
