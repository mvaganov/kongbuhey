#!/usr/bin/env node
/**
 * test/data_integrity_test.js - data.js rows: sequential ids (0..N-1), Korean and English present, a valid PartofSpeech and
 * PriorityScore, nouns have SemanticTags, SemanticData is an object with domain or logic, verbs pass the strict semantic-selection
 * validation (tools/unit_semantics.js), and merged aliases (tools/merge_units.js) point at a live unit and are referenced by
 * neither verified_sentences.js nor homonyms.js. Each rule reports its first offending row.
 *
 * @stage data
 * @name Data integrity (data.js rows, aliases)
 * @order 10
 */
'use strict';
const T = require('./harness.js')('data integrity');
const { K } = require('../data/constants.js');
const { KR_EN_languageUnits: units, DATA_SCHEMA: S } = require('../data/data.js');
const { validateLanguageUnitSemanticSelection } = require('../tools/unit_semantics.js');

T.check(Array.isArray(units) && units.length > 0, 'data.js exports KR_EN_languageUnits as a non-empty array');

const VALID_POS = new Set([K.NOUN, K.PRONOUN, K.EXCLAMATION, K.DESCRIPTIVE_VERB, K.POS_GRAMMAR, K.ACTION_VERB, K.POS_ADVERB, K.NUMBER, K.DETERMINER, K.ALIAS]);
const VALID_SCORES = [0.5, 1, 2, 3, 4, 5];
const rules = [
	['every row is an array', u => Array.isArray(u) || 'row is not an array'],
	['ids are sequential (0..N-1)', (u, i) => u[S.Id] === i || `row ${i} has Id ${u[S.Id]} (${u[S.Korean]})`],
	['every unit has a Korean string', u => (typeof u[S.Korean] === 'string' && !!u[S.Korean].trim()) || `ID ${u[S.Id]}: missing or empty Korean`],
	['every unit has an English definition', u => (typeof u[S.English] === 'string' && !!u[S.English].trim()) || `ID ${u[S.Id]} (${u[S.Korean]}): missing or empty English`],
	['PartofSpeech is valid', u => VALID_POS.has(u[S.PartofSpeech]) || `ID ${u[S.Id]} (${u[S.Korean]}): '${u[S.PartofSpeech]}', expected one of ${[...VALID_POS].join(', ')}`],
	['PriorityScore is 0.5, 1, 2, 3, 4 or 5', u => VALID_SCORES.includes(u[S.PriorityScore]) || `ID ${u[S.Id]} (${u[S.Korean]}): '${u[S.PriorityScore]}'${typeof u[S.PriorityScore] === 'string' ? ' (unassigned scaffold: evaluate it and assign a numeric tier)' : ''}`],
	// A noun needs semantic tags: with none, the generator treats it as a generic thing to buy, sell or count
	// ("북쪽을 샀어요", "공과금을 팔았어요", 2026-12-05; fixtures g516-g519). Copy the tags of a similar unit.
	['every noun has SemanticTags', u => u[S.PartofSpeech] !== K.NOUN || [...(u[S.SemanticTags] || [])].length > 0
		|| `Noun ID ${u[S.Id]} (${u[S.Korean]}) has no SemanticTags; the generator would use it as a generic object. Give it the tags of a similar unit: node select.js UPDATE SET 'tags=["place","location"]' WHERE "Id = ${u[S.Id]}" (all of them: node select.js "SELECT Id, Korean WHERE PartofSpeech = 'Noun' AND tags IS EMPTY")`],
	['SemanticData is an object with domain or logic', u => {
		const v = u[S.SemanticData];
		if (!v || typeof v !== 'object' || Array.isArray(v)) return `ID ${u[S.Id]} (${u[S.Korean]}): SemanticData is ${typeof v} (${v})`;
		return !!(v.domain || v.logic) || `ID ${u[S.Id]} (${u[S.Korean]}): SemanticData has neither domain nor logic: ${JSON.stringify(v)}`;
	}],
	['verbs pass strict semantic-selection validation', u => {
		if (u[S.PartofSpeech] !== K.DESCRIPTIVE_VERB && u[S.PartofSpeech] !== K.ACTION_VERB) return true;
		try { validateLanguageUnitSemanticSelection(u, units, S, { strict: true, strictAmbiguity: true }); return true; } catch (err) { return err.message; }
	}],
];
for (const [msg, rule] of rules) {   // in order: a failed rule exits, so later rules can assume the earlier ones (rows are arrays)
	let bad = null;
	for (let i = 0; i < units.length && !bad; i++) { const r = rule(units[i], i); if (r !== true) bad = r; }
	T.check(!bad, msg, bad);
}

// Merged duplicates: an alias points at a live unit, and nothing still references it
const aliasIds = new Map(), aliasBad = [];
for (const u of units) {
	if (u[S.PartofSpeech] !== K.ALIAS) continue;
	const to = u[S.SemanticData].aliasOf, target = units[to];
	if (!target || target[S.PartofSpeech] === K.ALIAS) aliasBad.push(`Alias ID ${u[S.Id]} has aliasOf ${to}, which is missing or itself an alias`);
	aliasIds.set(u[S.Id], to);
}
T.check(!aliasBad.length, 'every alias points at a live unit', aliasBad.join('\n'));
const vsRefs = JSON.stringify(require('../data/verified_sentences.js').VERIFIED_SENTENCES.map(r => r[5].map(sl => [sl[0], (sl[6] || []).map(g => g[0])])));
const homRefs = JSON.stringify(require('../data/homonyms.js').HOMONYMS);
const refBad = [];
for (const [a, to] of aliasIds) {
	const re = new RegExp(`[\\[,]${a}[\\],]`);
	if (re.test(vsRefs)) refBad.push(`verified_sentences.js still references alias ID ${a}; use ${to}`);
	if (re.test(homRefs)) refBad.push(`homonyms.js still references alias ID ${a}; use ${to}`);
}
T.check(!refBad.length, 'no template or homonym references a merged alias', refBad.join('\n'));
T.note(`${units.length} units, ${aliasIds.size} merged aliases`);
T.done();
