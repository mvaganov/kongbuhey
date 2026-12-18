#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/listen_build.js'); // failed runs -> test.js report
/**
 * tools/listen_build.js - data for the listen_practice/ page (mp3 player + dictation check).
 *
 *   node tools/listen_build.js index         scrape the publisher's QR index pages (press.yonsei.ac.kr/qrcode/?idx=N) for the
 *                                            listening book (YK2LR) and write listen_practice/audio_index.js (committed:
 *                                            mp3 URLs and lesson labels only, no book text)
 *   node tools/listen_build.js transcripts   read the private answer-key transcriptions (local/listening_book/pages/*.proof.txt
 *                                            and local/listening_book2/pages/*.proof.txt for lessons 11-20,
 *                                            plus ch1_pairs.tsv for lesson 1) and write
 *                                              local/listen_transcripts.js    loaded by the page when opened from the repo
 *                                              local/listen_transcripts.json  to import on the phone (Menu > Import transcripts)
 *   node tools/listen_build.js transcripts --print   summary per lesson/section, writes nothing
 *   --repo <dir>   read the proof files from and write the outputs to that checkout (both commands), while the code and
 *                  data.js run from this one: run it from the fast test copy (CLAUDE.md) with --repo "$R" for the real repo
 *                  (on a mounted folder loading the analyzer takes minutes; from the copy it takes ~1 s)
 *
 * Every line also gets "units": the ids of the data.js units korean/analyzer finds in it (vocabulary, then grammar), which the
 * page's "Review language" button sends to fc2/ (?review=<ids>) for a focused flashcard review of that line.
 * Transcripts are textbook text: they stay in gitignored local/ and never go into listen_practice/.
 * Sections are keyed "<lesson>|<section>", e.g. "3-2|3~4" (the mp3 labelled 들어 봅시다 3~4 of 제3과 <2>) or "6-R|review"
 * (the single mp3 of the 제5~6과 복습 page). The proof files (PROOF FORMAT in local/ocr/book_pages.py) mark lessons with
 * "@ 3-2 Title" / "@ 6-R Title" lines, listening sections with "H 1." / "H 3~4." headings and a review's listening part with
 * "H I. Listen ..." or "H II. Listen ..."; any other H heading ends a section. A section number written another way
 * ("X 1.", "H 3~4" without the dot) is an error, so a new chapter's proof files cannot silently lose a section.
 */
'use strict';
require('./cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs');
const path = require('path');

const repoArg = process.argv.indexOf('--repo');
const REPO = repoArg > 0 && process.argv[repoArg + 1] ? path.resolve(process.argv[repoArg + 1]) : path.resolve(__dirname, '..');
if (require.main === module && !fs.existsSync(path.join(REPO, 'local'))) { console.error(`--repo ${REPO}: no local/ folder there`); process.exit(2); }
const INDEX_URL = 'https://press.yonsei.ac.kr/qrcode/?idx=';
const BOOK_DIR = 'YK2LR';            // the mp3 folder of Yonsei Korean Listening & Reading 2
const FIRST_IDX = 103;               // first index page of that book (found by probing; earlier ids are other books)
const BOOK = path.join(REPO, 'local', 'listening_book');
const BOOK2 = path.join(REPO, 'local', 'listening_book2');   // second-half book (lessons 11-20): its own pages/, page numbers restart

// ---------------------------------------------------------------------------------------------------------------------------
// index
// ---------------------------------------------------------------------------------------------------------------------------

/** Lesson id from a page title: "제3과 <2>" -> "3-2", "제5~6과 복습" -> "6-R" (reviews are filed under their last lesson, as in the book). */
function lessonFromTitle(title) {
	let m = title.match(/(\d+)\s*과\s*<\s*(\d)\s*>/);
	if (m) return `${m[1]}-${m[2]}`;
	m = title.match(/\d+\s*~\s*(\d+)\s*과\s*복습/);
	if (m) return `${m[1]}-R`;
	return null;
}

/** Section key from a link label: "들어 봅시다 3~4" -> "3~4", "따라해 봅시다" -> "repeat". */
function sectionFromLabel(label, lesson) {
	const m = label.match(/들어\s*봅시다\s*(\d+(?:\s*~\s*\d+)?)/);
	if (m) return m[1].replace(/\s/g, '');
	if (/따라/.test(label)) return 'repeat';
	if (lesson && lesson.endsWith('-R')) return 'review';
	return null;
}

function parseIndexPage(html, idx) {
	const title = ((html.match(/<h1>([^<]*)<\/h1>/) || [])[1] || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
	const lesson = lessonFromTitle(title);
	const tracks = [];
	const re = /<a\s+href="([^"]+\.mp3)"[^>]*>([^<]*)<\/a>/g;
	let m;
	while ((m = re.exec(html))) {
		const label = m[2].trim() || path.basename(m[1]);
		// The publisher links http://; GitHub Pages is https and Chrome blocks mixed-content audio, and the server answers https too.
		tracks.push({ label, section: sectionFromLabel(label, lesson), url: m[1].replace(/^http:\/\//, 'https://') });
	}
	return { idx, title, lesson, tracks };
}

async function fetchIndexPage(idx) {
	const res = await fetch(INDEX_URL + idx);
	if (!res.ok) throw new Error(`idx=${idx}: HTTP ${res.status}`);
	const buf = Buffer.from(await res.arrayBuffer());
	return new TextDecoder('euc-kr').decode(buf);   // the pages declare charset=euc-kr
}

async function buildIndex() {
	const pages = [];
	for (let idx = FIRST_IDX; idx < FIRST_IDX + 200; idx++) {
		const page = parseIndexPage(await fetchIndexPage(idx), idx);
		if (!page.tracks.length || !page.tracks.every(t => t.url.includes(`/${BOOK_DIR}/`))) break;   // past the end of the book
		pages.push(page);
	}
	if (!pages.length) throw new Error('no index pages found: has the site changed?');
	const out = path.join(REPO, 'listen_practice', 'audio_index.js');
	const body = [
		'// Generated by tools/listen_build.js index: do not edit. Source: ' + INDEX_URL + '<idx> (publisher\'s QR-code pages).',
		'// Lesson labels and mp3 URLs only; the transcripts are private (local/listen_transcripts.*).',
		'window.LISTEN_INDEX = ' + JSON.stringify(pages, null, '\t') + ';',
		''
	].join('\n');
	fs.writeFileSync(out, body);
	const n = pages.reduce((s, p) => s + p.tracks.length, 0);
	console.log(`wrote ${path.relative(REPO, out)}: ${pages.length} pages (idx ${pages[0].idx}-${pages[pages.length - 1].idx}), ${n} mp3 files`);
}

// ---------------------------------------------------------------------------------------------------------------------------
// transcripts
// ---------------------------------------------------------------------------------------------------------------------------

// Headings (PROOF FORMAT in local/ocr/book_pages.py: H = heading, X = anything else, vocabulary boxes included).
const SECTION_MARK = /^H (\d+(?:~\d+)?)\.(?:\s|$)/;   // "H 1.", "H 3~4.", "H 5~7. (continues on p138)"
const REVIEW_MARK = /^H (?:I|II)\. Listen/;           // the listening part of a review unit ("@ 6-R ...")
// Any other H line (Let's read, Korean Culture, "II. Read ...") ends the open section; X lines never change it.

/** Parse the proof files in page order into { "<lesson>|<section>": [{ speaker, ko, en, page }] }. */
function parseProofs(dir) {
	const files = fs.readdirSync(dir).filter(f => /^p\d+\.proof\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10));
	const sections = {};
	let lesson = null, section = null, last = null;
	for (const f of files) {
		const page = f.match(/^p(\d+)/)[1];
		for (const raw of fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)) {
			const line = raw.trimEnd();
			if (!line || line.startsWith('#')) continue;
			let m;
			if ((m = line.match(/^@ (\d+-(?:\d|R))\b/))) {
				if (m[1] !== lesson) section = null;   // "@ 2-2 (continued)" keeps the open section
				lesson = m[1]; last = null; continue;
			}
			if (REVIEW_MARK.test(line)) { section = 'review'; last = null; continue; }
			if ((m = line.match(SECTION_MARK))) { section = m[1]; last = null; continue; }
			if (line.startsWith('H ')) { section = null; last = null; continue; }
			if (/^[XH] \d+(?:~\d+)?\.?(?:\s|$)/.test(line)) throw new Error(`${f}: "${line}": section numbers are "H <n>." (PROOF FORMAT)`);
			if (!lesson || !section) continue;
			if ((m = line.match(/^([DS]) (.*)$/))) {
				let speaker = null, ko = m[2].trim();
				const sp = m[1] === 'D' && ko.match(/^([^:：]{1,12})[:：]\s*(.*)$/);
				if (sp) { speaker = sp[1].trim(); ko = sp[2]; }
				last = { speaker, ko, en: '', page };
				(sections[`${lesson}|${section}`] = sections[`${lesson}|${section}`] || []).push(last);
			} else if ((m = line.match(/^EN (.*)$/)) && last) {
				last.en = (last.en ? last.en + ' ' : '') + m[1].trim();
			}
		}
	}
	return sections;
}

/** Lesson 1 lives only in ch1_pairs.tsv (page lesson part item speaker ko en); item "1(2)" belongs to section "1". */
function parseCh1(file) {
	const sections = {};
	if (!fs.existsSync(file)) return sections;
	for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
		if (!raw || raw.startsWith('#')) continue;
		const [page, lesson, part, item, speaker, ko, en] = raw.split('\t');
		if (part !== 'listen' || !ko) continue;
		const section = item.replace(/\(\d+\)$/, '');
		(sections[`${lesson}|${section}`] = sections[`${lesson}|${section}`] || []).push({ speaker: speaker || null, ko, en: en || '', page });
	}
	return sections;
}

/** Unit ids (data.js) in one line of Korean, vocabulary then grammar, each once, as korean/analyzer finds them. */
function lineUnits(ko, analyzer = require('../korean/analyzer/index.js')) {
	const { DATA_SCHEMA } = require('../data/data.js');
	const r = analyzer.analyzePassage(ko, 'line');
	return [...new Set([...r.knownVocab, ...r.knownGrammar].map(x => x.unit[DATA_SCHEMA.Id]))];
}

function buildTranscripts(print) {
	const sections = Object.assign(parseCh1(path.join(BOOK, 'ch1_pairs.tsv')), fs.existsSync(path.join(BOOK, 'pages')) ? parseProofs(path.join(BOOK, 'pages')) : {},
		fs.existsSync(path.join(BOOK2, 'pages')) ? parseProofs(path.join(BOOK2, 'pages')) : {});
	const keys = Object.keys(sections);
	if (print || keys.length === 0) {
		for (const k of keys) console.log(`${k.padEnd(12)} ${String(sections[k].length).padStart(3)} lines  ${sections[k][0].ko.slice(0, 40)}`);
		if (!keys.length) { console.error('no transcripts found under ' + path.relative(REPO, BOOK)); process.exitCode = 1; }
		return;
	}
	const analyzer = require('../korean/analyzer/index.js');
	for (const k of keys) for (const line of sections[k]) line.units = lineUnits(line.ko, analyzer);
	const data = { built: new Date().toISOString(), sections };
	const json = JSON.stringify(data);
	fs.writeFileSync(path.join(REPO, 'local', 'listen_transcripts.json'), json);
	fs.writeFileSync(path.join(REPO, 'local', 'listen_transcripts.js'), '// Generated by tools/listen_build.js transcripts. Private textbook text: never commit.\nwindow.LISTEN_TRANSCRIPTS = ' + json + ';\n');
	const lines = keys.reduce((s, k) => s + sections[k].length, 0);
	console.log(`wrote local/listen_transcripts.js and .json: ${keys.length} sections, ${lines} lines`);
}

// ---------------------------------------------------------------------------------------------------------------------------

if (require.main === module) {
	const cmd = process.argv[2];
	if (cmd === 'index') buildIndex().catch(e => { console.error(e.message); process.exit(1); });
	else if (cmd === 'transcripts') buildTranscripts(process.argv.includes('--print'));
	else { console.error('usage: node tools/listen_build.js index|transcripts [--print] [--repo <dir>]   (--help for details)'); process.exit(1); }
}

module.exports = { lineUnits, lessonFromTitle, sectionFromLabel, parseIndexPage, parseProofs, parseCh1 };
