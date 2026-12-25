#!/usr/bin/env node
/**
 * Content hygiene: textbook-derived sentence text must not live in tracked files.
 * It belongs in gitignored local/verified_originals.js (see korean/generation/verified_originals.js).
 * Everything here also passes on a fresh clone, where the local files do not exist.
 *
 * @stage tooling
 * @name Content Hygiene (textbook text stays local)
 * @order 20
 */
'use strict';
require('./suite_env.js');

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const { isOpenLicensedSource } = require('../korean/generation/verified_originals.js');
const { VERIFIED_SENTENCES, VERIFIED_TEMPLATE_SCHEMA: T } = require('../data/verified_sentences.js');
const textAnalyzer = require('../tools/text_analyzer.js');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
	if (cond) { passed++; console.log(`  [PASS] ${msg}`); } else { failed++; console.error(`  [FAIL] ${msg}`); }
}

console.log('======================================================');
console.log('       CONTENT HYGIENE (textbook text stays local)    ');
console.log('======================================================');

assert(isOpenLicensedSource('tatoeba') && isOpenLicensedSource('Tatoeba'), 'Tatoeba is an open-licensed source (text may stay inline)');
assert(!isOpenLicensedSource('krx1') && !isOpenLicensedSource('class2011') && !isOpenLicensedSource(''), 'course sources are private by default');

const privateRows = VERIFIED_SENTENCES.filter(r => !isOpenLicensedSource(r[T.Source]));
assert(privateRows.length > 0 && privateRows.every(r => r[T.OriginalKo] === ''), `all ${privateRows.length} private-source templates have blank OriginalKo`);
assert(privateRows.every(r => /^\[[^\]]*\]$/.test(r[T.Title]) || r[T.Title] === r[T.Id]), 'private-source titles are label-only (no sentence text)');

// tools/vs_tune.js edits rows in place (one element of one row): tag/rule edits and their undo are byte-identical.
{
	const vsTune = require('../tools/vs_tune.js');
	const src0 = fs.readFileSync(path.join(ROOT, 'data/verified_sentences.js'), 'utf8');
	// A row the undo can restore exactly: slot 0 with default tags and no rules (tuning batches change any fixed choice, e.g. row 0).
	const id = VERIFIED_SENTENCES.find(r => !Array.isArray(r[T.Slots][0][7]) && !(Array.isArray(r[T.Rules]) && r[T.Rules].length))[T.Id];
	const s1 = vsTune.editRules(vsTune.editSlotTags(src0, id, 0, ['x', 'y']), id, [{ slot: 0, kind: 'gap', text: 'a "quoted" [test]' }]);
	const ctx = { K: require('../data/constants.js').K };
	const row = vsTune.locateRow(s1, id);
	const parsed = new Function('K', 'return ' + s1.slice(row.start, row.end + 1))(ctx.K);
	assert(JSON.stringify(parsed[5][0][7]) === '["x","y"]' && parsed[6][0].text === 'a "quoted" [test]', 'vs_tune writes slot CustomTags and template Rules into the right row elements');
	assert(vsTune.editRules(vsTune.editSlotTags(s1, id, 0, null), id, []) === src0, 'vs_tune tag/rule edit + undo round-trips byte-identical');
}

// Writer: must keep the helpers/K import (the code outside the data block), blank private text, and keep the real overlay untouched when given another path.
const realOverlay = path.join(ROOT, 'local', 'verified_originals.js');
const overlayBefore = fs.existsSync(realOverlay) ? fs.statSync(realOverlay).mtimeMs : null;
const tmpFile = path.join(ROOT, 'data', '_hygiene_tmp_verified_sentences.js'); // beside the original so relative requires resolve
try {
	fs.copyFileSync(path.join(ROOT, 'data/verified_sentences.js'), tmpFile);
	const templates = textAnalyzer.loadVerifiedSentencesFromFile(tmpFile);
	textAnalyzer.writeVerifiedSentencesToFile(templates, tmpFile);
	const out = fs.readFileSync(tmpFile, 'utf8');
	assert(out.includes('function getTemplateLineRanges') && out.includes('var { K }'), 'writer preserves the helpers and K import (replaces only the data block)');
	const reloaded = require(tmpFile).VERIFIED_SENTENCES;
	assert(reloaded.length === VERIFIED_VALID_COUNT(templates) && reloaded.every(r => isOpenLicensedSource(r[T.Source]) || r[T.OriginalKo] === ''), 'writer output has blank OriginalKo for private templates');
	const overlayAfter = fs.existsSync(realOverlay) ? fs.statSync(realOverlay).mtimeMs : null;
	assert(overlayBefore === overlayAfter, 'writing to a custom path never touches the real local/ overlay');
	if (overlayBefore !== null) {
		const tmpOverlay = tmpFile + '.originals.js';
		const a = require(realOverlay);
		const b = fs.existsSync(tmpOverlay) ? require(tmpOverlay) : {};
		assert(Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k].ko === b[k].ko && a[k].title === b[k].title),
			'writer reproduces the local overlay exactly (no text lost or altered)');
	}
} finally {
	fs.rmSync(tmpFile, { force: true }); fs.rmSync(tmpFile + '.originals.js', { force: true });
}
function VERIFIED_VALID_COUNT(t) { return t.length; }

// Leak guard (only possible where the author has studytexts.js): no tracked file may contain a study-text sentence.
// Known leaks with a ceiling: the count may shrink, never grow.
const KNOWN_LEAKS = {
	'korean/generation/verified_sentence_generator.js': 99, // one textbook phrase in a literal; see handoff.md "Known gaps"
	'data/verified_sentences.js': 1 // vs_231 slot Surface holds one multi-word clause fragment
};
const studyPath = path.join(ROOT, 'local/studytexts.js');
let tracked = null;
try { tracked = cp.execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean); } catch (_) { tracked = null; }
if (!fs.existsSync(studyPath) || !tracked) {
	console.log('  [SKIP] leak scan (needs local studytexts.js and git)');
} else {
	const hangul = /[가-힣]/g;
	const sentences = new Set();
	for (const v of Object.values(require(studyPath))) {
		if (typeof v !== 'string') continue;
		for (const s of v.split(/[.!?\n]+/).map(x => x.trim().replace(/\s+/g, ' '))) if ((s.match(hangul) || []).length >= 8) sentences.add(s);
	}
	const leaks = [];
	// test/golden_sentences.json is exempt by decision 2026-11-23: its fixtures are sentences flagged by the owner and may quote the study texts.
	for (const f of tracked) {
		if (/^(node_modules|\.claude|docs\/kor_sentences|package-lock|studytexts|test\/golden_sentences\.json)/.test(f) || !/\.(js|json|md|html|txt|tsv|css)$/.test(f)) continue;
		let text;
		try { text = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\s+/g, ' '); } catch (_) { continue; }
		let n = 0;
		for (const s of sentences) if (text.includes(s)) n++;
		if (n > (KNOWN_LEAKS[f] || 0)) leaks.push(`${f} (${n})`);
	}
	assert(leaks.length === 0, `no tracked file contains a textbook sentence (${sentences.size} checked)${leaks.length ? ': ' + leaks.join(', ') + ' (file (number of textbook sentences found in it)). Textbook text must stay in gitignored local/. Move it there, or if it is deliberate add the file to KNOWN_LEAKS (allowed count) or to the skip list above.' : ''}`);
}

// vs_tune ingest --pairs (book Korean/English pairs): rows carry no sentence text; Korean and book English go to the overlay.
// Fixture text is project-authored (not from a book).
{
	const vsTune = require('../tools/vs_tune.js');
	const vg = require('../korean/generation/verified_sentence_generator.js');
	const analyzer = require('../korean/analyzer/index.js');
	assert(JSON.stringify(vsTune.splitSentences('저는 학생이에요. 친구는요?  좋아요!')) === '["저는 학생이에요.","친구는요?","좋아요!"]'
		&& vsTune.splitSentences('가고 싶었는데…. 네.').length === 2, 'splitSentences splits after . ? ! … and keeps the mark');
	const rows = vsTune.parsePairsTsv('# comment\n1\t1-1\tlisten\t1(1)\t\t저는 학교에 가요.\tI go to school.\n'
		+ '1\t1-1\tlisten\t2\t민수\t저는 학교에 가요. 밥을 먹어요.\tI go to school and eat.\n1\t1-1\tlisten\t3\t\t\tEnglish only\n');
	assert(rows.length === 2 && rows[1].speaker === '민수' && rows[0].en === 'I go to school.', 'parsePairsTsv skips comments and rows without Korean');
	const existing = vg.getAllVerifiedSentences();
	const res = vsTune.pairsToTemplates(rows, { source: 'testbook', existing, analyzer, index: analyzer.getIndex() });
	const ids = Object.keys(res.overlay);
	assert(res.rows.length === ids.length && res.rows.every(r => r[T.OriginalKo] === '' && /^\[testbook #\d+\]$/.test(r[T.Title])),
		`--pairs rows have blank OriginalKo and label-only titles (${res.rows.length} rows)`);
	const first = res.overlay[ids[0]];
	assert(first && first.ko === '저는 학교에 가요.' && first.en === 'I go to school.' && first.enScope === 'sentence' && first.ref === 'p1 1-1 listen 1(1)',
		'--pairs overlay keeps the Korean, the paired English (per sentence when counts match) and the page reference');
	assert(res.dup === 1, 'a sentence already ingested in the same run is skipped as a duplicate');
	const turn = Object.values(res.overlay).find(o => o.ko === '밥을 먹어요.');
	assert(!turn || (turn.enScope === 'turn' && turn.en === 'I go to school and eat.'), 'unequal sentence counts keep the whole turn\'s English (enScope "turn")');
	assert(vsTune.substituteNames('가나다 씨와 가나 씨', { '가나': '라마', '가나다': '바사' }) === '바사 씨와 라마 씨', 'substituteNames replaces the longest name first');
	assert(vsTune.substituteNames('저는 왕샤오링이에요. 노라는 노라를 노라가 봤어요.', { '왕샤오링': '클로이', '노라': '수진' }) === '저는 클로이예요. 수진은 수진을 수진이 봤어요.'
		&& vsTune.substituteNames('에릭이랑 에릭으로', { '에릭': '다니엘' }) === '다니엘이랑 다니엘로'
		&& vsTune.substituteNames('노라 씨, 노라야', { '노라': '수진' }) === '수진 씨, 수진아',
		'substituteNames fits the attached particle or copula to the stand-in (consonant- vs vowel-final; ㄹ takes 로)');
	const named = vsTune.pairsToTemplates(vsTune.parsePairsTsv('1\t1-1\tlisten\t1\t\t가나다 씨는 학생이에요.\tX is a student.\n'),
		{ source: 'testbook', existing, analyzer, index: analyzer.getIndex(), names: { '가나다': '민수' } });
	const nv = Object.values(named.overlay)[0];
	assert(nv && nv.ko === '민수 씨는 학생이에요.' && nv.koBook === '가나다 씨는 학생이에요.', '--pairs builds templates on the project name and keeps the book name privately (koBook)');
	// suspect reads stop a real ingest: 들어 (들다/듣다) is flagged with a stable key; --use settles it only with a unit
	// that realizes the sentence, --accept keeps the read
	const susRows = vsTune.parsePairsTsv('1\t1-1\tlisten\t1\t\t노래를 들어 봤어요?\tHave you heard the song?\n');
	const sus = vsTune.pairsToTemplates(susRows, { source: 'testbook', existing, analyzer, index: analyzer.getIndex() });
	const sk = sus.suspects[0] && sus.suspects[0].key;
	assert(sus.suspects.length === 1 && /^testbook_\d+\.\d+$/.test(sk) && /also spells/.test(sus.suspects[0].why), `들어 is a suspect read (${sk})`);
	const slot = sk.split('.')[1], other = sus.rows[0][5][slot][0] === 147 ? 1102 : 147;
	const used = vsTune.pairsToTemplates(susRows, { source: 'testbook', existing, analyzer, index: analyzer.getIndex(), resolve: { accept: new Set(), use: { [sk]: 147 } } });
	const acc = vsTune.pairsToTemplates(susRows, { source: 'testbook', existing, analyzer, index: analyzer.getIndex(), resolve: { accept: new Set([sk]), use: {} } });
	assert(Object.keys(used.settled).length === 1 && Object.values(used.settled)[0] === 147 && Object.keys(acc.settled).length === 1, 'an ingest records the reads it settled (read-check hides them while they stay)');
	const bad = vsTune.pairsToTemplates(susRows, { source: 'testbook', existing, analyzer, index: analyzer.getIndex(), resolve: { accept: new Set(), use: { [sk]: 316 } } });
	// a verb another verb spells in this sentence is found through data/homonyms.js prefixes (사 -> 사다/살다) and confirmed by
	// realizing the sentence with it; a same-meaning duplicate unit is not reported
	// words lost in analysis: a sentence whose slots do not spell it is rejected; a span-4 frame keeps every word and its grammar ids
	const lost = vsTune.pairsToTemplates(vsTune.parsePairsTsv('1\t1-1\tlisten\t1\t\t저는 TV 프로그램을 자주 봐요.\tx\n1\t1-1\tlisten\t2\t\t친구에게 우산을 빌려 줄 수 있어요?\tx\n'),
		{ source: 'testbook', existing, analyzer, index: analyzer.getIndex() });
	const lend = lost.rows.length === 1 && lost.rows[0][5].find(s => String(s[1]).startsWith('빌려'));
	assert(lost.rejected === 1 && /words lost/.test(lost.log.join('\n')) && lend && lend[1] === '빌려 줄 수 있어요' && lend[6].map(g => g[0]).join() === '322,522,49',
		`ingest rejects a sentence its slots do not spell (TV dropped) and reads 빌려 줄 수 있어요 whole (${lend ? lend[1] + ' ' + lend[6].map(g => g[0]) : 'no row'})`);
	const live = vsTune.pairsToTemplates(vsTune.parsePairsTsv('1\t1-1\tlisten\t1\t\t혼자 사니까 심심해요.\tx\n'), { source: 'testbook', existing, analyzer, index: analyzer.getIndex() });
	assert(live.suspects.length === 1 && /also spells/.test(live.suspects[0].why), `사니까 (사다/살다) is a suspect read (${live.suspects.map(x => x.why).join('; ')})`);
	assert(vsTune.rowText(['vs_x_1', '[x #1]', 'x', '', '.', [], null, 'Hello.'], {}).endsWith(',null,"Hello."]'),
		'an appended row keeps its English frame after the rules (re-ingest restores English from local/ingest_undo/)');
	const standing = vsTune.pairsToTemplates(susRows, { source: 'testbook', existing, analyzer, index: analyzer.getIndex(), resolve: { accept: new Set(), use: {}, reads: { '들어 봤어요': 147 } } });
	assert(standing.suspects.length === 0 && standing.rows[0][5][slot][0] === 147, 'a standing read (local/ingest_reads.json, keyed by the slot surface) settles the suspect');
	assert(used.suspects.length === 0 && used.rows[0][5][slot][0] === 147 && acc.suspects.length === 0 && bad.fatal.length === 1 && bad.rows.length === 0 && other > 0,
		'--use <key>:<unitId> sets the slot (a unit that does not realize the sentence stops the run); --accept clears the stop');
}

// Every template's slots spell its private original (spaces and punctuation ignored; book names may be swapped for project names, and
// the overlay holds either form). Ingest once lost words and still realized: 빌려 줄 수 있어요 -> "빌려 줄" (-(으)ㄹ 수 있다 read as 주다),
// "TV" and "30%" dropped (2026-12-10). Needs the private overlay; a fresh clone skips it.
{
	const overlayPath = path.join(ROOT, 'local/verified_originals.js'), namesPath = path.join(ROOT, 'local/name_substitutions.json');
	if (!fs.existsSync(overlayPath)) console.log('  [SKIP] slot coverage of the book originals (no local/verified_originals.js)');
	else {
		const vsTune = require('../tools/vs_tune.js'), S = require('../data/verified_sentences.js').VERIFIED_SLOT_SCHEMA;
		const overlay = require(overlayPath), names = fs.existsSync(namesPath) ? JSON.parse(fs.readFileSync(namesPath, 'utf8')).map : {};
		const norm = t => String(t || '').replace(/[\s.,!?~"'“”‘’…·:;()-]/g, '');
		let checked = 0;
		const short = [];
		for (const r of VERIFIED_SENTENCES) {
			const o = overlay[r[T.Id]];
			if (!o || !o.ko) continue;
			checked++;
			const got = norm(r[T.Slots].map(s => s[S.Surface]).join(''));
			if (got !== norm(o.ko) && got !== norm(vsTune.substituteNames(o.ko, names))) short.push(r[T.Id]);
		}
		assert(checked > 0 && short.length === 0, `every template's slots spell its book original (${checked} checked)${short.length ? ': ' + short.join(', ') + ' (compare `node tools/vs_tune.js show <id>` with the original; fix the slots or re-ingest)' : ''}`);
	}
}

console.log(`\nTOTAL: ${passed + failed}  PASSED: ${passed}  FAILED: ${failed}`);
process.exit(failed > 0 ? 1 : 0);
