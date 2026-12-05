/**
 * Shared helpers for the golden-sentence fixtures (test/golden_sentences.json).
 *
 * A fixture records a human/LLM-triaged judgement ("this surface form is wrong"), which is the
 * only kind of correctness oracle that is independent of the generator's own rules.
 *
 * Fixture shape:
 *   id                 stable id (g001, g002, ...)
 *   targetUnitId       the unit whose details pane produced the sentence
 *   forbiddenKo        exact sentences that must never be generated for that unit
 *   forbiddenSubstrings  optional: a surface pattern that must never appear (use once the rule is understood)
 *   reason             why it is wrong (one line)
 *   status             "open"  = known bug: reported, does not fail the suite
 *                      "fixed" = regression guard: any reproduction fails the suite
 *
 * Slot fixtures (written by `node tools/vs_tune.js fixture`, checked exactly by tools/vs_tune.js slotFixtureState):
 *   templateId, slot, unitId   template T, slot i varied alone, with unit U in it
 *   expect             "bad" = must not be generated, "ok" = must stay generatable
 *   ko                 the realized sentence (documentation)
 *   confidence         "clear" | "unsure" (on the human-review list: `vs_tune.js fixtures --unsure`) | "human"
 *   gapClass           optional: the missing mechanism (vs_tune.js gap-classes) that keeps it open
 *   status             as above; an open fixture the generator now satisfies fails until `fixtures --sync`
 */
'use strict';

const path = require('path');
const korean = require('../korean/index.js');
const { generateSentencesForUnit } = require('../webapp/selector.js');

const FIXTURE_PATH = path.resolve(__dirname, 'golden_sentences.json');

let gameCore = null;
/**
 * The options fc2 itself passes for unitId (FC2Core.genOptions: examples from unlocked units only, names, slot bias, the "time to
 * use it" queue), in a fresh simulated game (core grammar + the newest study group, what a new player owns) with unitId unlocked.
 * The plain sampler passes no options, so every unit can fill a slot; a bug that needs the game's smaller pools shows up only here.
 */
function gameOptions(unitId) {
	if (!gameCore) {
		const sim = require('../tools/fc2_sim.js'), s = sim.createSim({ seed: 1 });
		s.addCustomNames(); s.core.newGame(false);
		gameCore = s.core;
	}
	const base = gameCore.g.owned;
	gameCore.g.owned = base.includes(unitId) ? base : [...base, unitId];
	try { return gameCore.genOptions(unitId); } finally { gameCore.g.owned = base; }
}

/**
 * Mirrors how the UI generates: random seedOffset in [0, 997), batch of `count`. Deterministic per seed.
 * opts.game: with fc2's own options (gameOptions) instead of none.
 */
function sampleSentences(unitId, seeds, count = 3, opts = {}) {
	const out = [];
	for (let s = 1; s <= seeds; s++) {
		korean.setRandomSeed(s);
		const batch = generateSentencesForUnit(unitId, count, { ...(opts.game ? gameOptions(unitId) : {}), seedOffset: s % 997 });
		for (const sent of batch) out.push({ seed: s, ko: String(sent.ko || '').trim() });
	}
	return out;
}

/** Returns the violations of `fixture` within a pre-generated sample. */
function findViolations(fixture, sample) {
	const exact = new Set((fixture.forbiddenKo || []).map(k => String(k).trim()));
	const subs = fixture.forbiddenSubstrings || [];
	const hits = [];
	for (const { seed, ko } of sample) {
		if (exact.has(ko)) hits.push({ seed, ko, rule: 'exact' });
		for (const sub of subs) if (sub && ko.includes(sub)) hits.push({ seed, ko, rule: `substring "${sub}"` });
	}
	return hits;
}

function loadFixtures(file = FIXTURE_PATH) {
	const fs = require('fs');
	if (!fs.existsSync(file)) return [];
	return JSON.parse(fs.readFileSync(file, 'utf8')).fixtures || [];
}

module.exports = { FIXTURE_PATH, sampleSentences, gameOptions, findViolations, loadFixtures };
