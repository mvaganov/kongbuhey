#!/usr/bin/env node
/**
 * test/study_text_gaps_test.js - every fully ingested study text (local/studytexts.js, private) analyzes with 0 curriculum gaps
 * (tools/text_analyzer.js): no missing vocabulary or grammar. Names replaced in data.js are mapped first
 * (local/name_substitutions.json). Skipped where local/studytexts.js is absent (a fresh clone). With `node test.js <source>` and an
 * ingested source, only that text.
 *
 * @stage generation
 * @name Study texts: 0 curriculum gaps
 * @order 20
 */
'use strict';
const fs = require('fs'), path = require('path');
const T = require('./harness.js')('study text gaps');
const ROOT = path.resolve(__dirname, '..');
const { K } = require('../data/constants.js');

// Fully ingested passages that must always have 0 gaps (regression tests). A new chapter's texts are added here once ingested.
const INGESTED = ['studytext12', 'studytext21', K.STUDYTEXT22, 'studytext31', 'studytext41', 'studytext42', 'studytext51', 'studytext52', 'studytext61', 'studytext62', 'studytext71', 'studytext72', 'studytext81', 'studytext82', 'studytext101', 'studytext102', 'studytext111', 'studytext112', 'studytext121', 'studytext122', 'studytext131', 'studytext132', 'studytext141', 'studytext142', 'studytext151', 'studytext152', 'studytext161', 'studytext162'];

const STUDYTEXTS = path.join(ROOT, 'local', 'studytexts.js');
if (!fs.existsSync(STUDYTEXTS)) T.skip('local/studytexts.js not present (textbook-derived, gitignored)');
const { analyzePassage } = require('../tools/text_analyzer.js');
const studytexts = require(STUDYTEXTS);
const subsPath = path.join(ROOT, 'local', 'name_substitutions.json');
const NAME_SUBS = fs.existsSync(subsPath) ? JSON.parse(fs.readFileSync(subsPath, 'utf8')).map : {};

const keys = T.source && INGESTED.includes(T.source) ? [T.source] : INGESTED;
for (const key of keys) {
	let text = studytexts[key];
	T.check(!!text, `${key} is in local/studytexts.js`);
	if (typeof text === 'string') for (const [from, to] of Object.entries(NAME_SUBS)) text = text.split(from).join(to);
	const res = analyzePassage(text, key);
	const { missingVocabCount: v, missingGrammarCount: g } = res.summary;
	T.check(!v && !g, `${key}: 0 curriculum gaps`, `Missing vocab (${v}): ${res.missingVocab.map(x => x.text).join(', ')}\nMissing grammar (${g}): ${res.missingGrammar.map(x => x.text).join(', ')}`);
}
T.note(`${keys.length} study texts`);
T.done();
