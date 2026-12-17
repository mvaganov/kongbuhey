/**
 * test/listen_compare_test.js - listen_practice dictation grading (listen_practice/compare.js) and the parsers of
 * tools/listen_build.js (index page, section labels). No network, no private data: fixtures are inline.
 *
 * @stage apps
 * @name listen_practice dictation grading
 * @order 90
 */
'use strict';
const assert = require('assert');
const { compare, jamoDistance } = require('../listen_practice/compare.js');
const B = require('../tools/listen_build.js');

let n = 0;
const t = (name, fn) => { fn(); n++; };
const cls = parts => parts.filter(p => p.cls).map(p => p.ch + ':' + p.cls).join(' ');

t('exact answer scores 1; spaces and punctuation are ignored', () => {
	const r = compare('민수 씨, 서울에 산 지 몇 년 됐어요?', '민수씨 서울에 산지 몇년 됐어요');   // invented: no book text in tests
	assert.strictEqual(r.score, 1);
	assert.strictEqual(r.counts.ok, r.counts.total);
});
t('one-jamo spelling slip is near, not wrong', () => {
	assert.strictEqual(jamoDistance('됐', '됬'), 1);
	const r = compare('됐어요', '됬어요');
	assert.strictEqual(cls(r.expected), '됐:near 어:ok 요:ok');
	assert.strictEqual(r.score, 2.5 / 3);
});
t('missing and extra syllables are marked', () => {
	const r = compare('학교에 가요', '학교 가요요');
	assert.strictEqual(cls(r.expected), '학:ok 교:ok 에:miss 가:ok 요:ok');
	assert.strictEqual(r.counts.extra, 1);
	assert.strictEqual(r.counts.miss, 1);
});
t('a different syllable is wrong and keeps its slot', () => {
	const r = compare('사과', '사람');
	assert.strictEqual(cls(r.expected), '사:ok 과:wrong');
	assert.strictEqual(r.counts.miss, 0);
});
t('empty answer scores 0', () => assert.strictEqual(compare('안녕하세요', '').score, 0));

t('index page parsing: lesson, sections, https', () => {
	const html = `<h1>제3과 &lt;2&gt;</h1>
		<li><a href="http://press.yonsei.ac.kr/bookmp3/YK2LR/YKLR2_03_06.mp3" download>들어 봅시다 1</a></li>
		<li><a href="http://press.yonsei.ac.kr/bookmp3/YK2LR/YKLR2_03_08.mp3" download>들어 봅시다 3~4</a></li>
		<li><a href="http://press.yonsei.ac.kr/bookmp3/YK2LR/YKLR2_03_10.mp3" download>따라해 봅시다</a></li>`;
	const p = B.parseIndexPage(html, 109);
	assert.strictEqual(p.lesson, '3-2');
	assert.deepStrictEqual(p.tracks.map(x => x.section), ['1', '3~4', 'repeat']);
	assert.ok(p.tracks.every(x => x.url.startsWith('https://')));
	assert.strictEqual(B.lessonFromTitle('제5~6과 복습'), '6-R');
	assert.strictEqual(B.sectionFromLabel('문제 2', '6-R'), 'review');
});

console.log(`listen_compare_test: ${n} passed`);
