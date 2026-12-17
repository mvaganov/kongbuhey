#!/usr/bin/env node
'use strict';
/**
 * test/conjugation_pin_test.js - characterization (pin) tests for the conjugator, step one of the conjugator refactor
 * (handoff.md priority 4). Pins TODAY's output, right or wrong, in test/conjugation_pin_golden.json, so a refactor shows every
 * form it changes. Changes no behaviour and judges nothing by itself: correctness lives in the golden's annotations.
 *
 * What is pinned (all through exported entry points, real units from data/data.js by id):
 *   slot:      the verified-template path that builds most verb forms the player sees. A template slot is built from an
 *              original verb's surface (buildSlotFromToken -> deduceVerbInflection: 사가지고 -> raw stem + "가지고") and realized
 *              for another verb (realizeSlot -> realizeVerbInflection). This is where 받가지고, 사으라고, 찾실 come from.
 *              Each row: one original surface; each cell: one target verb. Endings only action verbs take skip adjectives.
 *   aoStem:    conjugateAoStem(stem, conj) (korean/core/stem_engine.js), the -아/어 stem.
 *   predicate: conjugatePredicate(ko, formality, tense) (korean/core/morphology.js), the fallback generator's predicates.
 * Sentence-level repairs that run after a slot is realized are not covered: a pinned slot form is what the slot builds.
 *
 * Annotations in the golden (hand-written, kept by --update):
 *   expected_wrong: { "<cell path>": "<correct form>" }  today's pinned output is malformed; the correct form beside it.
 *   unsure:         { "<cell path>": "<note>" }          not sure whether today's form is right (left for a native speaker).
 *   Cell paths: "slot|<surface>|<target ko>", "inflection|<surface>", "aoStem|<target ko>", "predicate|<target ko>|<form>".
 *   Correct forms come from standard conjugation rules only (the owner cannot judge Korean); anything doubtful is unsure.
 * A cell whose output changes fails. A known-wrong cell that now gives its correct form fails too, with "FIXED": the refactor
 * then runs --update, which re-pins the new output and drops the expected_wrong entries it fixed (review the printed list).
 *
 * Usage:
 *   node test/conjugation_pin_test.js            check against the golden
 *   node test/conjugation_pin_test.js --update   re-pin from today's output (prints every change; keeps annotations)
 *   node test/conjugation_pin_test.js --show     print the slot matrix with annotations (for review)
 *
 * @stage engine
 * @name Conjugator pin (characterization golden)
 * @order 140
 */
if (process.argv.includes('--help') || process.argv.includes('-h')) {
	require('../tools/cli_help.js').exitWithHeaderHelp(__filename);
}
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GOLDEN = path.join(__dirname, 'conjugation_pin_golden.json');
const { KR_EN_languageUnits: U, DATA_SCHEMA: D } = require('../data/data.js');
const { K } = require('../data/constants.js');
const V = require('../korean/generation/verified_sentence_generator.js');
const { conjugateAoStem } = require('../korean/core/stem_engine.js');
const { conjugatePredicate } = require('../korean/core/morphology.js');
const { getStem } = require('../korean/core/primitives.js');

// Target verbs by unit id: vowel-final (ㅏ ㅗ ㅜ ㅣ ㅐ ㅚ ㅡ), consonant-final regular (incl. regular ㄷ ㅂ ㅅ ㅎ stems), ㄹ, ㅂ, ㄷ, ㅅ, 르, 러, ㅎ
// irregular, 하다, compound (들어주다), 있다/없다.
const TARGET_IDS = [44, 136, 150, 322, 41, 594, 1615, 151, 193, 146, 135, 1188,
	40, 365, 554, 935, 152, 328, 153, 232, 2222, 1302, 121, 82, 81,
	316, 286, 230, 315, 131, 411, 414, 147, 362, 1428, 1409,
	615, 604, 616, 394, 873, 1069, 1080, 1090, 167, 713];

// Original surfaces a template slot can hold: [original unit id, surface, action verbs only?]. Each ending from a consonant-final and
// a vowel-final original where the deduction differs (vowel stems often deduce as raw stem + suffix).
const SURFACES = [
	[40, '먹어요'], [44, '가요'],
	[40, '먹었어요'], [44, '갔어요'],
	[40, '먹고'], [44, '가고'],
	[40, '먹으니까'], [44, '가니까'],
	[40, '먹으면'], [150, '사면'],
	[40, '먹을 거예요'], [44, '갈 거예요'],
	[40, '먹습니다'], [44, '갑니다'],
	[40, '먹어서'], [44, '가서'],
	[40, '먹지 않아요'],
	[40, '먹은'], [44, '간'],
	[40, '먹는', true],
	[40, '먹으러', true], [150, '사러', true],
	[554, '찾으라고', true], [150, '사라고', true],
	[40, '먹어 가지고', true], [150, '사가지고', true],
	[152, '읽으세요', true], [44, '가세요', true],
	[150, '사실 거예요', true], [44, '가셨어요', true],
	[40, '먹어 주세요', true], [150, '사 주세요', true],
	[40, '먹고 싶어요', true]
];

const PREDICATE_FORMS = [['polite', K.PRESENT], ['polite', K.PAST], ['polite', K.FUTURE], ['formal', K.PRESENT], ['formal', K.PAST], ['plain', K.PRESENT]];

function unitById(id) {
	const u = U[id];
	if (!u || u[D.Id] !== id) throw new Error(`unit #${id} not found at index ${id} of data.js`);
	return u;
}
const isAction = u => u[D.PartofSpeech] === K.ACTION_VERB;

/** Today's output for every pinned cell. */
function compute() {
	const targets = TARGET_IDS.map(unitById);
	const out = {
		targets: targets.map(u => ({ id: u[D.Id], ko: u[D.Korean], pos: u[D.PartofSpeech], conj: u[D.Conjugation] })),
		slot: [], aoStem: {}, predicate: {}
	};
	for (const [origId, surface, actionOnly] of SURFACES) {
		const slot = V.buildSlotFromToken({ surface, lexical: { unit: unitById(origId) } }, 0);
		const cells = {};
		for (const t of targets) {
			if (actionOnly && !isAction(t)) continue;
			cells[t[D.Korean]] = V.realizeSlot(slot, t).surfaceKo;
		}
		out.slot.push({ orig: origId, surface, inflection: slot.inflection, out: cells });
	}
	for (const t of targets) {
		const ko = t[D.Korean];
		out.aoStem[ko] = conjugateAoStem(getStem(ko), t[D.Conjugation]);
		out.predicate[ko] = Object.fromEntries(PREDICATE_FORMS.map(([f, tn]) => [`${f}_${tn}`, conjugatePredicate(t, f, tn)]));
	}
	return out;
}

const fmt = v => JSON.stringify(v);

/** Every pinned value by cell path: "slot|<surface>|<target>", "inflection|<surface>", "aoStem|<target>", "predicate|<target>|<form>". */
function cells(g) {
	const m = new Map();
	for (const r of g.slot) {
		m.set(`inflection|${r.surface}`, fmt(r.inflection));
		for (const [t, v] of Object.entries(r.out)) m.set(`slot|${r.surface}|${t}`, v);
	}
	for (const [t, v] of Object.entries(g.aoStem)) m.set(`aoStem|${t}`, v);
	for (const [t, forms] of Object.entries(g.predicate)) for (const [f, v] of Object.entries(forms)) m.set(`predicate|${t}|${f}`, v);
	return m;
}

/** Every difference between the golden and today; a known-wrong cell that now gives its correct form is kind 'fixed'. */
function diff(golden, now) {
	const issues = [];
	const tg = fmt(golden.targets), tn = fmt(now.targets);
	if (tg !== tn) issues.push({ kind: 'input', msg: `target units changed in data.js (id, Korean, PoS or Conjugation): pinned ${tg}\n      now ${tn}` });
	const was = cells(golden), is = cells(now), wrong = golden.expected_wrong || {};
	for (const [p, v] of is) {
		if (!was.has(p)) { issues.push({ kind: 'missing', msg: `${p} is not pinned (run --update)` }); continue; }
		if (was.get(p) === v) continue;
		if (wrong[p] !== undefined && v === wrong[p]) issues.push({ kind: 'fixed', msg: `FIXED ${p}: ${was.get(p)} -> ${v} (its expected correct form)` });
		else issues.push({ kind: 'change', msg: `${p}: pinned ${was.get(p)}, now ${v}${wrong[p] !== undefined ? ` (known wrong; correct is ${wrong[p]})` : ''}` });
	}
	for (const p of was.keys()) if (!is.has(p)) issues.push({ kind: 'missing', msg: `${p} is pinned but no longer computed (run --update)` });
	return { issues, checked: is.size + 1 };
}

/** Annotations must name a pinned cell; an expected_wrong correct form must differ from the pinned one. */
function checkAnnotations(golden) {
	const c = cells(golden), problems = [];
	let n = 0;
	for (const kind of ['expected_wrong', 'unsure']) {
		for (const [p, v] of Object.entries(golden[kind] || {})) {
			n++;
			if (!c.has(p)) problems.push(`${kind} names ${p}, which is not a pinned cell`);
			else if (typeof v !== 'string' || !v) problems.push(`${kind} ${p}: value must be a non-empty string`);
			else if (kind === 'expected_wrong' && v === c.get(p)) problems.push(`expected_wrong ${p}: the correct form given is the pinned form itself (${v})`);
		}
	}
	return { problems, n };
}

function show(golden) {
	const w = golden.expected_wrong || {}, u = golden.unsure || {};
	const line = (p, label, v) => console.log(`  ${label.padEnd(16, '\u3000')} ${v}${w[p] ? `   WRONG -> ${w[p]}` : ''}${u[p] ? `   UNSURE: ${u[p]}` : ''}`);
	for (const r of golden.slot) {
		console.log(`\n${r.surface}  (orig #${r.orig}, ${fmt(r.inflection)})`);
		for (const [t, v] of Object.entries(r.out)) line(`slot|${r.surface}|${t}`, t, v);
	}
	console.log('\naoStem');
	for (const [t, v] of Object.entries(golden.aoStem)) line(`aoStem|${t}`, t, v);
	console.log('\npredicate');
	for (const [t, forms] of Object.entries(golden.predicate)) for (const [f, v] of Object.entries(forms)) line(`predicate|${t}|${f}`, `${t} ${f}`, v);
}

function update() {
	const now = compute();
	const old = fs.existsSync(GOLDEN) ? JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) : {};
	const golden = Object.assign({ _about: 'Pinned conjugator output (see test/conjugation_pin_test.js header). Cell outputs are regenerated by --update; expected_wrong (cell path -> correct form) and unsure (cell path -> note) are hand-written and kept.' }, now);
	if (old.slot) {
		const { issues } = diff(old, now);
		for (const i of issues) console.log(`  ${i.msg}`);
		console.log(`${issues.length} difference(s) re-pinned.`);
	}
	const c = cells(golden);
	const keep = (map, drop) => {
		const kept = Object.entries(map || {}).filter(([p, v]) => c.has(p) && !drop(p, v));
		return kept.length ? Object.fromEntries(kept) : undefined;
	};
	const dropped = Object.keys(old.expected_wrong || {}).filter(p => c.get(p) === old.expected_wrong[p]);
	golden.expected_wrong = keep(old.expected_wrong, p => dropped.includes(p));
	golden.unsure = keep(old.unsure, () => false);
	for (const p of dropped) console.log(`  dropped expected_wrong ${p}: now ${c.get(p)}`);
	fs.writeFileSync(GOLDEN, JSON.stringify(golden, null, '\t') + '\n');
	console.log(`Wrote ${path.relative(ROOT, GOLDEN)}.`);
}

function main() {
	if (process.argv.includes('--update')) return update();
	if (!fs.existsSync(GOLDEN)) { console.error(`[FAIL] ${path.relative(ROOT, GOLDEN)} missing: run with --update`); process.exit(1); }
	const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
	if (process.argv.includes('--show')) return show(golden);

	console.log('======================================================');
	console.log('     CONJUGATOR PIN (characterization, golden)        ');
	console.log('======================================================');
	const { issues, checked } = diff(golden, compute());
	const { problems, n } = checkAnnotations(golden);
	for (const i of issues) console.error(`  [FAIL] ${i.msg}`);
	for (const p of problems) console.error(`  [FAIL] annotation: ${p}`);
	console.log(`  pinned cells: ${checked}; known wrong: ${Object.keys(golden.expected_wrong || {}).length}; unsure: ${Object.keys(golden.unsure || {}).length}`);
	const failed = issues.length + problems.length;
	if (failed) {
		const fixed = issues.filter(i => i.kind === 'fixed').length;
		console.error(`\n${failed} difference(s)${fixed ? `, ${fixed} of them known-wrong forms now correct` : ''}. If intended: node test/conjugation_pin_test.js --update, then review the golden's diff.`);
	}
	console.log(`TOTAL TESTS: ${checked + n}`);
	process.exit(failed ? 1 : 0);
}

main();
