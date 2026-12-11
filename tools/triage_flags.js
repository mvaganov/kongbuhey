#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/triage_flags.js'); // failed runs -> test.js report
/**
 * tools/triage_flags.js - turn "⚐ Bad sentence" flags into regression fixtures.
 *
 * Workflow
 *   1. In the app, click "⚐ Bad sentence", then "⬇ Flags (N)" to download flags-*.json.
 *   2. Put the file(s) in flagged/ (gitignored inbox).
 *      A sentence reported in chat instead (no export): add it to the inbox yourself, on the card's unit:
 *        node tools/triage_flags.js add "딸은 북쪽을 샀어요." --unit 북쪽 --note "owner, chat"     (--unit takes an id or the Korean)
 *   3. node tools/triage_flags.js                       -> compact report of every pending flag
 *   4. The agent judges each one, then records it:
 *        node tools/triage_flags.js verdict <#|sentence> confirmed|false_positive|unsure "reason"
 *   5. node tools/triage_flags.js promote               -> confirmed verdicts become test/golden_sentences.json fixtures
 *      (status "open" while the generator still produces them, "fixed" otherwise)
 *   6. The agent fixes the generator rule, sets status to "fixed" and runs `node test.js`.
 *
 * Verdicts live in flagged/verdicts.json (keyed by sentence). Never judge a flag from memory:
 * the report shows every unit used, and reproducibility across seeds.
 *
 * Reproduction samples the target unit over TRIAGE_SEEDS seeds (default 150) twice: plain (no options, every unit can fill a slot)
 * and game (fc2's own options in a fresh game: unlocked units only, names, slot bias; test/golden_lib.js gameOptions). A sentence the
 * player saw may need the game's smaller pools. A random filler (subject, object) makes an exact repeat rare: when "no" in both, find
 * the pattern with `node tools/exhaustive.js --match "<regex>" --id <unit> --game`, and give the fixture forbiddenSubstrings.
 *
 * Examples
 *   node tools/triage_flags.js                                    # pending flags with reproduction (plain and game)
 *   node tools/triage_flags.js add "북쪽이 많을 거예요." --unit 2087   # a chat report into the inbox
 *   node tools/triage_flags.js verdict 1 confirmed "a direction is a place, not a thing to count"
 *   node tools/triage_flags.js promote                            # confirmed -> test/golden_sentences.json (open|fixed)
 *   TRIAGE_SEEDS=40 node tools/triage_flags.js                    # faster report
 *   TRIAGE_DIR=/tmp/inbox node tools/triage_flags.js add ...       # another inbox than flagged/ (tests)
 *   TRIAGE_FIXTURES=<copy.json> node tools/triage_flags.js promote # another fixture file than test/golden_sentences.json (tests)
 */
'use strict';
require('./cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs');
const path = require('path');
const { KR_EN_languageUnits: UNITS } = require('../data/data.js');
const { FIXTURE_PATH, sampleSentences, findViolations, loadFixtures } = require('../test/golden_lib.js');

const FLAG_DIR = process.env.TRIAGE_DIR ? path.resolve(process.env.TRIAGE_DIR) : path.resolve(__dirname, '..', 'flagged');   // TRIAGE_DIR: another inbox (tests)
const VERDICT_PATH = path.join(FLAG_DIR, 'verdicts.json');
const FIXTURES = process.env.TRIAGE_FIXTURES ? path.resolve(process.env.TRIAGE_FIXTURES) : FIXTURE_PATH;   // TRIAGE_FIXTURES: a copy (tests)
const VERDICTS = ['confirmed', 'false_positive', 'unsure'];

function readJson(file, fallback) {
	return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
}

function loadFlags() {
	if (!fs.existsSync(FLAG_DIR)) return [];
	const byKo = new Map();
	for (const f of fs.readdirSync(FLAG_DIR).filter(n => n.endsWith('.json') && n !== 'verdicts.json').sort()) {
		const doc = readJson(path.join(FLAG_DIR, f), {});
		for (const it of doc.items || []) if (it.ko && !byKo.has(it.ko)) byKo.set(it.ko, { ...it, file: f });
	}
	return Array.from(byKo.values());
}

const unitLabel = (id) => {
	const u = UNITS[id];
	return u ? `#${id} ${u[1]} "${u[2]}" (${u[3]})` : `#${id} (unknown)`;
};

/** Hits of the exact sentence in the plain and in the game sample ({ plain: [...], game: [...] }), or null without a target unit. */
function reproduce(flag, seeds) {
	if (typeof flag.targetUnitId !== 'number') return null;
	const fx = { forbiddenKo: [flag.ko] };
	return { plain: findViolations(fx, sampleSentences(flag.targetUnitId, seeds)), game: findViolations(fx, sampleSentences(flag.targetUnitId, seeds, 3, { game: true })) };
}
function reproduction(flag, seeds) {
	const r = reproduce(flag, seeds);
	if (!r) return 'unknown target unit';
	const one = (name, hits) => hits.length ? `${name} YES (seed ${hits[0].seed}, ${hits.length}x)` : `${name} no`;
	const line = `${one('plain', r.plain)} · ${one('game', r.game)} in ${seeds} seeds`;
	return r.plain.length || r.game.length ? line : `${line} (rare, fixed, or a random filler: try exhaustive.js --match)`;
}

/** --unit: an id, or the Korean of exactly one unit (aliases skipped). */
function unitArg(v) {
	if (/^\d+$/.test(String(v))) return UNITS[Number(v)] ? Number(v) : null;
	const live = UNITS.filter(u => u[3] !== 'Alias'), bare = k => String(k).replace(/\s*\([^)]*[A-Za-z][^)]*\)/g, '').trim();
	let hits = live.filter(u => u[1] === v);
	if (!hits.length) hits = live.filter(u => bare(u[1]) === v);   // "에" -> 에 (location) / 에 (direction) / 에 (time): ambiguous
	if (!hits.length) { console.error(`--unit ${v}: no such unit (try node select.js --locate ${v})`); process.exit(1); }
	if (hits.length > 1) { console.error(`--unit ${v} is ambiguous: ${hits.map(u => `#${u[0]} ${u[2]}`).join(' | ')}; pass the id`); process.exit(1); }
	return hits.length ? hits[0][0] : null;
}

function resolveKo(flags, key) {
	if (/^#?\d+$/.test(key)) return (flags[parseInt(key.replace('#', ''), 10) - 1] || {}).ko;
	return key;
}

const [cmd = 'report', ...rest] = process.argv.slice(2);
const flags = loadFlags();
const verdicts = readJson(VERDICT_PATH, {});

if (cmd === 'report') {
	const seeds = parseInt(process.env.TRIAGE_SEEDS || '150', 10);
	const showAll = rest.includes('--all');
	const pending = flags.map((f, i) => ({ f, n: i + 1 })).filter(({ f }) => showAll || !verdicts[f.ko]);
	console.log(`${flags.length} flag(s) in flagged/, ${pending.length} ${showAll ? 'shown' : 'pending'}.`);
	for (const { f, n } of pending) {
		console.log(`\n#${n} ${f.ko}${f.note ? `   (${f.note})` : ''}`);
		if (f.enLiteral !== undefined) console.log(`   literal: ${f.enLiteral}`);
		if (f.enNatural !== undefined) console.log(`   natural: ${f.enNatural}`);
		if (f.origin !== undefined) console.log(`   origin: ${f.origin}${f.templateId ? ' [' + f.templateId + ']' : ''}  tier: ${f.tier || '-'}  mode: ${f.mode}`);
		console.log(`   target: ${typeof f.targetUnitId === 'number' ? unitLabel(f.targetUnitId) : '?'}`);
		if (f.segments) console.log(`   morphemes: ${f.segments.map(s => s.unitId === null ? s.ko : `${s.ko}#${s.unitId}`).join(' + ')}`);
		if (f.unitIds) console.log(`   units: ${f.unitIds.map(unitLabel).join(' | ')}`);
		console.log(`   reproducible: ${reproduction(f, seeds)}`);
		if (verdicts[f.ko]) console.log(`   verdict: ${verdicts[f.ko].verdict} - ${verdicts[f.ko].reason}`);
	}
} else if (cmd === 'verdict') {
	const [key, verdict, ...reasonParts] = rest;
	const ko = key && resolveKo(flags, key);
	if (!ko || !VERDICTS.includes(verdict)) {
		console.error(`usage: verdict <#|sentence> ${VERDICTS.join('|')} "reason"`);
		process.exit(1);
	}
	verdicts[ko] = { verdict, reason: reasonParts.join(' '), at: new Date().toISOString().slice(0, 10) };
	fs.mkdirSync(FLAG_DIR, { recursive: true });
	fs.writeFileSync(VERDICT_PATH, JSON.stringify(verdicts, null, 2));
	console.log(`recorded: ${ko} -> ${verdict}`);
} else if (cmd === 'promote') {
	const seeds = parseInt(process.env.TRIAGE_SEEDS || '150', 10);
	const fixtures = loadFixtures(FIXTURES);
	// Next id: one past the highest gNNN (was fixtures.length + 1, which repeats an id once any fixture is deleted).
	let lastId = fixtures.reduce((m, fx) => Math.max(m, /^g(\d+)$/.test(fx.id || '') ? Number(fx.id.slice(1)) : 0), 0);
	const have = new Set(fixtures.flatMap(fx => fx.forbiddenKo || []));
	let added = 0;
	for (const f of flags) {
		const v = verdicts[f.ko];
		if (!v || v.verdict !== 'confirmed' || have.has(f.ko)) continue;
		const r = reproduce(f, seeds), stillBad = Boolean(r && (r.plain.length || r.game.length));
		const id = 'g' + String(++lastId).padStart(3, '0');
		fixtures.push({
			id, targetUnitId: f.targetUnitId, forbiddenKo: [f.ko], forbiddenSubstrings: [],
			reason: v.reason, templateId: f.templateId || null, status: stillBad ? 'open' : 'fixed', addedAt: v.at
		});
		added++;
		console.log(`+ ${id} [${stillBad ? 'open' : 'fixed'}] ${f.ko}  (${v.reason})`);
	}
	// Keep every other top-level key of the file (only `fixtures` today); nothing new: the file is not rewritten.
	if (added) fs.writeFileSync(FIXTURES, JSON.stringify({ ...readJson(FIXTURES, {}), fixtures }, null, 2) + '\n');
	console.log(`${added} fixture(s) added; ${fixtures.length} total -> ${path.relative(process.cwd(), FIXTURES)}`);
} else if (cmd === 'add') {
	// A sentence reported outside the app (chat, a screenshot): into the inbox like an export, so verdict/promote work the same.
	const ko = rest[0], at = k => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
	const unit = at('--unit') !== undefined ? unitArg(at('--unit')) : null;
	if (!ko || ko.startsWith('--') || unit === null) {
		console.error('usage: add "<sentence>" --unit <id|korean> [--note "..."]   (the unit whose card showed it)');
		process.exit(1);
	}
	const file = path.join(FLAG_DIR, 'flags-chat.json');
	const doc = readJson(file, { source: 'reports outside the app (tools/triage_flags.js add)', items: [] });
	if (doc.items.some(it => it.ko === ko.trim())) { console.log(`already in the inbox: ${ko}`); process.exit(0); }
	doc.items.push({ ko: ko.trim(), targetUnitId: unit, note: at('--note') || '', at: new Date().toISOString().slice(0, 10) });
	fs.mkdirSync(FLAG_DIR, { recursive: true });
	fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
	console.log(`added to ${path.relative(process.cwd(), file)}: ${ko} (target ${unitLabel(unit)}); next: node tools/triage_flags.js`);
} else {
	console.error('commands: report [--all] | add "<sentence>" --unit <id|korean> [--note ".."] | verdict <#|sentence> <verdict> "reason" | promote');
	process.exit(1);
}
