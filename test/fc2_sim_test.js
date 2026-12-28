#!/usr/bin/env node
'use strict';
/**
 * test/fc2_sim_test.js - the headless fc2 simulator (tools/fc2_sim.js) as a regression harness for game flow.
 * Default (~6 s, 2026-12-10): determinism by seed, a scripted session, backup round trip through fc2/store.js, policy sanity, the checks catch faults.
 * --full (~9 s, default included): 200-card, 3-day runs with every policy, fresh and from the bundled fresh state, with zero check failures.
 * Usage: node test/fc2_sim_test.js [--full]
 *
 * @stage apps
 * @name fc2 headless simulator
 * @order 60
 * @args-full --full
 * @slow sim
 */
require('./suite_env.js');
const assert = require('assert');
const path = require('path');
const { execFileSync } = require('child_process');
const sim = require('../tools/fc2_sim.js');
const Store = require('../fc2/store.js');

const FULL = process.argv.includes('--full');
const SIM = path.resolve(__dirname, '..', 'tools', 'fc2_sim.js');
let passed = 0;
const test = (name, fn) => {
	try { fn(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${e.message.split('\n').join('\n  ')}`); process.exitCode = 1; }
};

/** A fresh game, played by batch policy; returns the runner (stats, log lines) and the sim. */
function play({ seed = 3, cards = 30, days = 2, policy = 'mixed', quiz = 0.2, study } = {}) {
	const s = sim.createSim({ seed });
	s.addCustomNames();
	s.core.newGame(false);
	if (study) { s.core.opts.study = study; s.core._groups = undefined; }   // pin the study set: the default (newest chapter) changes with every ingest
	s.secPerCard = 20;
	const api = sim.makeRunner(s, null);
	const played = sim.runBatch(s, api, { cards, days, policy, quiz });
	return { s, api, played };
}
const allChecks = api => ({ ...api.stats.checks, ...api.stats.stateChecks });

// Same seed, same game: compared across separate processes, since the generator keeps module-level caches.
test('same seed replays the same game (separate processes)', () => {
	const run = () => execFileSync(process.execPath, [SIM, 'run', '--cards', '25', '--days', '1', '--seed', '5', '--log', path.join(require('os').tmpdir(), 'fc2_sim_test.jsonl')], { encoding: 'utf8' });
	const a = run(), b = run();
	assert.strictEqual(a.replace(/per-card log.*/, ''), b.replace(/per-card log.*/, ''), 'two runs with seed 5 differ');
	assert.match(a, /checks: all passed/, a);
});

test('scripted session: pull, answer, quiz, wait, collect', () => {
	const s = sim.createSim({ seed: 1 });
	s.addCustomNames();
	s.core.newGame(false);
	const api = sim.makeRunner(s, null);
	const out = ['pull', 'answer 1', 'answer 1', 'answer -1', 'quiz right', 'wait 12', 'collect'].map(c => sim.runCommand(api, c));
	assert.match(out[0], /^pulled \d+ for 0:/, out[0]);
	assert.ok(s.core.g.owned.length >= 10, `owned ${s.core.g.owned.length}: core units plus the free pull`);
	assert.strictEqual(api.stats.cards, 4);
	assert.match(out[4], /quiz right/, out[4]);
	assert.match(out[6], /collected \d+|nothing to collect/, out[6]);
	assert.ok(s.core.g.coins > 0, 'answers paid coins');
	assert.deepStrictEqual(allChecks(api), {});
	assert.throws(() => sim.runCommand(api, 'bogus'), /unknown command/);
});

test('end state is a backup the app restores (fc2/store.js) and the sim reloads', () => {
	const { s } = play({ cards: 20, days: 1 });
	const text = s.core.backupJson();
	const b = Store.unpackBackup(text);
	assert.ok(b.game && b.prog, 'unpackBackup returns game and prog');
	const t = sim.createSim({ seed: 9 });
	sim.loadInto(t, text);
	assert.deepStrictEqual(t.core.g.owned, s.core.g.owned);
	assert.strictEqual(t.core.g.coins, s.core.g.coins);
	assert.strictEqual(t.core.g.level, s.core.g.level);
	for (const id of s.core.g.owned) assert.deepStrictEqual(t.core.unitOf(id), s.core.unitOf(id), `unit ${id} progress`);
});

test('policies move the game the way their scores say', () => {
	// 320 cards: every seed 1-8 establishes 8+ units (200 left some at 0). A sentence quiz credits one answer per unit since 2026-12-25, so units
	// establish more slowly than when this played 60. Study set pinned to y2u10: the default (newest chapter) changes with every ingest.
	const good = play({ policy: 'correct', cards: 320, study: 'y2u10' }), bad = play({ policy: 'wrong', cards: 320, study: 'y2u10' });
	assert.ok(good.api.stats.established > 0, 'always-correct establishes units');
	assert.strictEqual(bad.api.stats.established, 0, 'always-wrong establishes nothing');
	assert.ok(good.s.core.g.xp + 1000 * good.s.core.g.level > bad.s.core.g.xp + 1000 * bad.s.core.g.level, 'correct out-levels wrong');
	assert.deepStrictEqual(allChecks(good.api), {});
	assert.deepStrictEqual(allChecks(bad.api), {});
});

test('the checks catch faults', () => {
	const { s } = play({ cards: 5, days: 1 });
	s.core.g.coins = -1;
	s.core.g.owned.push(s.core.g.owned[0]);
	const found = sim.stateChecks(s.core);
	assert.ok(found.includes('NEGATIVE_COINS') && found.includes('DUPLICATE_OWNED'), found.join(','));
	assert.ok(sim.sentenceChecks({ ko: '내일 학교에 갔어요.', unitsUsed: [] }).length > 0, 'tomorrow + past tense is reported');
	assert.deepStrictEqual(sim.sentenceChecks({ ko: '내일 학교에 갈 거예요.', unitsUsed: [] }), []);
});

// Quiz wrong answers generate without the queue. The generator once retried one fixed template per sentence through its whole match
// list (~217 template attempts per call for ~아요/을/를, quiz builds of 0.5-2.5 s) whenever that template could not be built (2026-12-10).
test('a sentence quiz build stays cheap with a big unlocked set (template attempts per generate call)', () => {
	const vg = require('../korean/generation/verified_sentence_generator.js');
	const { s } = play({ cards: 10, days: 1, quiz: 0 });   // the newest study group is unlocked: hundreds of units
	const core = s.core, gen = core.env.generate;
	let calls = 0, worst = 0;
	core.env.generate = (...a) => { const a0 = vg.getWorkStats().templateAttempts, r = gen(...a); calls++; worst = Math.max(worst, vg.getWorkStats().templateAttempts - a0); return r; };
	let built = 0;
	for (let i = 0; i < 4; i++) {
		core.pickCard();
		const card = core.card, sen = card && core.generateFor(card.id).sentences.find(x => core.glossOk(x));
		if (sen && core.buildSentenceTest(sen, false, card.id)) built++;
		core.card = null; core.session.n++;
	}
	core.env.generate = gen;
	assert.ok(core.g.owned.length > 100 && built > 0 && calls > 0, `owned ${core.g.owned.length}, quizzes built ${built}, generate calls ${calls}`);
	assert.ok(worst <= 60, `worst generate call made ${worst} template attempts (was ~1,200 for ~아요 before the fixed-pick cap)`);
});

test('Examples Critical Path: monotone, beats course order, pulls through the Shop option', () => {
	const vg = require('../korean/generation/verified_sentence_generator.js');
	const s = sim.createSim({ seed: 2, opts: { study: 'off' } });   // no Study tab unlocks: this measures pulls from the core grammar
	s.addCustomNames();
	s.core.newGame(false);
	s.core.ensureCoreUnlocked();
	const cands = s.core.pullCandidates().map(c => c.id);
	const p = vg.examplesCriticalPath(s.core.g.owned, cands, 40);
	assert.strictEqual(p.ids.length, 40);
	assert.strictEqual(new Set(p.ids).size, 40, 'no unit twice');
	p.steps.forEach((x, i) => assert.ok(x.usable >= (i ? p.steps[i - 1].usable : p.before), 'usable templates never drop'));
	assert.strictEqual(p.completed.length, p.after, 'completed lists every usable template once');
	p.completed.forEach((c, i) => assert.ok(c.step >= (i ? p.completed[i - 1].step : 0), 'completed is in step order (vs_tune batch --critical-path)'));
	const G = require('../fc2/game.js');
	const course = G.pickPull(s.core.pullCandidates(), 40, () => 0, null);
	const courseAfter = vg.examplesCriticalPath([...s.core.g.owned, ...course], [], 0).before;
	assert.ok(p.after >= courseAfter + 10, `critical path ${p.after} usable templates after 40 unlocks vs course order ${courseAfter}`);
	const api = sim.makeRunner(s, null);
	const out = sim.runCommand(api, 'pull examples');
	assert.match(out, /verified templates usable \d+ -> \d+/, out);
	assert.deepStrictEqual(s.core.g.owned.slice(-p.steps.slice(0, 5).length), p.ids.slice(0, 5), 'the free pull takes the first steps of the path');
	assert.match(sim.runCommand(api, 'path 3'), /^verified templates usable now: \d+\n +1 /);
});

test('study group (Study tab): the newest by default, unlocked without a pull, new units then review units first in Play', () => {
	const G = require('../fc2/game.js'), T = G.T;
	const s = sim.createSim({ seed: 2 }), core = s.core;
	s.addCustomNames();
	core.newGame(false);
	const groups = core.studyGroups(), file = require('../data/study_groups.js').STUDY_GROUPS;
	assert.ok(groups.length >= 1, 'at least one study group');
	const f = core.studyInfo(), names = core.hiddenIds(), owned = new Set(core.g.owned);
	assert.strictEqual(f.id, groups[groups.length - 1].id, "opts.study '' = the newest group");
	const def = file.find(d => d.id === f.id);
	if (def) assert.deepStrictEqual([...f.core].sort((a, b) => a - b), def.core.slice().sort((a, b) => a - b), 'core comes from data/study_groups.js, not from Source');
	assert.ok(f.units.size > f.core.size, 'the group has review units too (the rest of its sentences)');
	assert.ok([...f.units].filter(id => core.units.has(id) && !names.has(id)).every(id => owned.has(id)), 'a new game owns every unit of the group (no pull)');
	assert.ok(![...f.units].some(id => names.has(id) && owned.has(id)), "people's names in the group are not unlocked");
	assert.strictEqual(core.studyCounts().left, 0, 'nothing left to pull');
	core.pickCard();
	assert.ok(core.card && f.core.has(core.card.id), 'the first card is a new (core) unit of the group');
	const rows = core.studyStatus();
	assert.ok(rows.findIndex(r => !r.core) > rows.findLastIndex(r => r.core), 'Study tab rows: core first, then review');
	const id = core.card.id;
	core.prog.set(id, { ...core.unitOf(id), score: T.STUDY_DONE_SCORE });
	assert.ok(core.studyStatus().find(r => r.id === id).done, 'core: score 5 = done');
	const rid = rows.find(r => !r.core).id;
	core.prog.set(rid, { ...core.unitOf(rid), score: T.ESTABLISHED });
	assert.ok(core.studyStatus().find(r => r.id === rid).done, 'review: established = done');
	const api = sim.makeRunner(s, null);
	assert.match(sim.runCommand(api, 'study'), /^study \S+: core \d+\/\d+ done, review \d+\/\d+ done\nreadiness \d+%: \d+\/\d+ established, \d+ passed a trial, \d+ not started; weakest /);
	const before = JSON.stringify([...core.prog]), rd = core.readiness();
	assert.ok(rd.n > 0 && rd.unseen < rd.n && rd.weakest.every(x => f.units.has(x)), 'readiness counts the started units; weakest are units of the group');
	assert.strictEqual(JSON.stringify([...core.prog]), before, 'readiness never changes progress');
	assert.strictEqual(rd.n, [...f.units].filter(x => core.units.has(x) && !names.has(x)).length, "readiness counts the group's practisable units (names excepted)");
	assert.strictEqual(sim.runCommand(api, 'study off'), 'study off');
	assert.strictEqual(core.studyUnits(), null, "opts.study 'off' turns the study group off");
	assert.match(sim.runCommand(api, 'study newest'), /^study \S+: 0 units unlocked/, 'turning it back on: already unlocked');
});

test('next-due countdown: play and study are separate, and the count goes up when it runs out', () => {
	const T = require('../fc2/game.js').T;
	const s = sim.createSim({ seed: 4 }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	assert.deepStrictEqual(core.nextDue(), { play: null, study: null }, 'nothing growing: no countdown');
	const now = core.clock.sec(), f = core.studyInfo(), [a, b] = core.studyStatus().filter(r => r.core).map(r => r.id);
	core.prog.set(a, { score: 3, tier: 0, lastCorrect: now, lastSeen: now });              // open: back in 4 h
	core.prog.set(b, { score: T.STUDY_DONE_SCORE, tier: 0, lastCorrect: now - 3600, lastSeen: now });   // done: only Play counts it, in 3 h
	assert.deepStrictEqual(core.nextDue(), { play: now + 3 * 3600, study: now + 4 * 3600 });
	const ripe = () => core.counts(core.playSet()).ripe, due = core.studyCounts().due;
	s.ms += 3 * 3600e3 - 1000; assert.strictEqual(ripe(), 0);
	s.ms += 1000; assert.strictEqual(ripe(), 1); assert.strictEqual(core.studyCounts().due, due, 'a done unit never joins the Study count');
	s.ms += 3600e3; assert.strictEqual(core.studyCounts().due, due + 1);
	assert.ok(f.core.has(a));
	assert.match(sim.runCommand(sim.makeRunner(s, null), 'status'), /next due: play -, study -/);
});

test('study progress: solid units, today\'s gain, and the guaranteed share, also under a big backlog', () => {
	const T = require('../fc2/game.js').T, s = sim.createSim({ seed: 6 }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	const api = sim.makeRunner(s, null), f = core.studyInfo(), p0 = core.studyProgress();
	assert.ok(p0.solid === 0 && p0.cards === 0 && p0.gained === 0 && p0.ready > 0 && p0.share === T.STUDY_SHARE, JSON.stringify(p0));
	const id = core.pickCard().id;
	core.prog.set(id, { score: 2, tier: 0, lastCorrect: 0, lastSeen: core.clock.sec() });
	core.card.st = 'learning'; core.flip(); core.answerSelf(1);
	assert.ok(f.units.has(id) && core.studyProgress().solid === 1 && core.studyProgress().gained === 1 && core.studyProgress().cards === 1, 'reaching score 3 makes the unit solid');
	assert.deepStrictEqual(core.session.round.kinds, [1], 'the round remembers which cards were study cards');
	s.ms += 24 * 3600e3;
	assert.deepStrictEqual([core.studyProgress().solid, core.studyProgress().gained, core.studyProgress().cards], [0, 0, 0], 'a day later: today starts over, and the unit has faded');
	assert.strictEqual(sim.runCommand(api, 'study-share 3'), 'study cards: at least 3 of every 4');
	assert.strictEqual(core.studyProgress().share, 3);
	core.opts.studyShare = 9; assert.strictEqual(core.studyShare(), 3, 'never all four: overdue cards keep a place');
	core.setStudy('off');
	assert.strictEqual(core.studyProgress(), null, 'no group ticked: no progress');

	// A big backlog, shaped like the owner's save of 2026-12-26 (Study badge stuck at 20): hundreds of faded study units, many units being
	// relearned inside and outside the groups, and a few open ripe study units that the badge counts. No sentences: only the card order matters.
	const H = 3600, now = core.clock.sec(), at = (score, tier, hours) => ({ score, tier, lastCorrect: now - hours * H, lastSeen: now - hours * H });
	core.setStudy('');
	const names = core.hiddenIds(), group = [...f.units].filter(x => core.units.has(x) && !names.has(x));
	const outside = core.pullCandidates().filter(c => !f.units.has(c.id)).slice(0, 90).map(c => c.id), open = [...f.core].filter(x => group.includes(x)).slice(0, 19);
	core.g.owned = [...new Set([...core.g.owned, ...outside])].filter(x => f.units.has(x) || outside.includes(x));
	const inside = group.filter(x => !open.includes(x)), saved = new Map();
	open.forEach(x => saved.set(x, at(4, 1, 25)));                                                            // ripe, not done: the badge
	inside.forEach((x, i) => saved.set(x, f.core.has(x) ? at(5, 2, 100) : i % 6 === 0 ? at(-5, 1, 2) : i % 2 ? at(3, 1, 300) : at(5, 2, 100)));   // ripe, relearning, faded: all "done"
	outside.forEach((x, i) => saved.set(x, i < 20 ? at(-1, 0, 2) : at(3, 1, 400)));                           // relearning, long overdue
	core.generateFor = () => ({ sentences: [] });
	for (const share of [1, 2, 3]) {
		core.prog = new Map(saved); core.g.h = {}; core.session = core.newSession(); core.opts.studyShare = share; s.ms = now * 1000;
		assert.strictEqual(core.studyCounts().due, open.length, 'the badge counts the open units only');
		const seq = [], overdue = new Set();
		for (let i = 0; i < 80; i++) {
			const k = core.pickCard(), st = k.st;
			seq.push(f.units.has(k.id) ? 1 : 0);
			if (!f.units.has(k.id) && st !== 'learning') overdue.add(k.id);
			if (k.mode === 'trial') core.answerTrial(k.trial.choices.findIndex(c => c.id === k.id)); else { core.flip(); core.answerSelf(2); }
			s.ms += 10000;
		}
		assert.ok(seq.every((_, i) => i + 4 > seq.length || seq.slice(i, i + 4).reduce((a, b) => a + b) >= share), `backlog: at least ${share} of any 4 cards in a row are study cards (${seq.join('')})`);
		assert.ok(core.studyCounts().due <= 2, `backlog, share ${share}: the badge comes down from ${open.length} within 80 cards (now ${core.studyCounts().due})`);
		assert.ok(overdue.size >= 5, `backlog, share ${share}: overdue units outside the groups keep coming (${overdue.size})`);
	}
});

test('placeholder units (표현) never come up: not pulled, shown, studied, reviewed or offered in trials, even when an old save owns them', () => {
	const G = require('../fc2/game.js'), s = sim.createSim({ seed: 9 }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	const ph = [...core.units.values()].filter(u => G.isPlaceholderRow(u, core.C)).map(u => u[core.C.Id]), id = ph[0], n = core.g.owned.length;
	assert.ok(ph.length && ph.every(x => !core.playableUnits().some(u => u[core.C.Id] === x) && !core.pullCandidates().some(c => c.id === x)));
	core.g.owned.push(...ph); core.prog.set(id, { score: 3, tier: 1, lastCorrect: 1, lastSeen: 1 });
	core.session.front.push(id);
	assert.ok(ph.every(x => !core.classify().has(x)) && core.pickCard().id !== id, 'owned by an old save: never a card, even when queued');
	assert.deepStrictEqual(core.startReview([id]).ids, [], 'not in a line review');
	assert.strictEqual(core.g.owned.length, n + ph.length, 'the save keeps them');
});

test('raise a negative score for coins: only the score and the coins change, up to 0, never after the answer', () => {
	const T = require('../fc2/game.js').T, s = sim.createSim({ seed: 8 }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	const api = sim.makeRunner(s, null), id = core.pickCard().id, u = { score: -2, tier: 1, lastCorrect: 50, lastSeen: 60 };
	assert.match(sim.runCommand(api, 'raise'), /nothing to raise/, 'a new unit (score 0) cannot be raised');
	core.prog.set(id, u); core.g.coins = T.RAISE_COST * 2 + 50;
	const rest = () => { const { coins: _coins, ...g } = core.g; return JSON.stringify([g, [...core.session.due], core.session.n, core.session.combo, core.session.round, core.tallyOf(id), core.card.id]); };
	const before = rest();
	assert.match(sim.runCommand(api, 'raise'), /score -1 for 100 coins/);
	assert.deepStrictEqual([core.unitOf(id), core.g.coins], [{ ...u, score: -1 }, T.RAISE_COST + 50], 'one point, stars and timestamps kept');
	assert.match(core.tel[core.tel.length - 1], /\trs\t.*sc=-1/);
	sim.runCommand(api, 'raise');
	assert.deepStrictEqual([core.unitOf(id).score, core.g.coins], [0, 50]);
	assert.match(sim.runCommand(api, 'raise'), /nothing to raise/, 'it stops at 0');
	assert.strictEqual(rest(), before, 'not an answer: tally, totals, XP, streak, quests, combo, round and queue unchanged');
	core.prog.set(id, u);
	assert.match(sim.runCommand(api, 'raise'), /raise blocked/);
	assert.deepStrictEqual([core.unitOf(id).score, core.g.coins], [-2, 50], 'too few coins: nothing changes');
	core.g.coins = 500; core.card.done = true;
	assert.strictEqual(core.raiseScore(), null, 'an answered card cannot be raised');
	assert.deepStrictEqual(allChecks(api), {});
});

test('several study groups at once (exam review): units of every ticked group unlocked, merged order, toggling one off', () => {
	const s = sim.createSim({ seed: 9, opts: { study: 'off' } }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	const groups = core.studyGroups();
	if (groups.length < 2) return;
	const [a, b] = groups, names = core.hiddenIds(), api = sim.makeRunner(s, null);
	const out = sim.runCommand(api, `study ${a.id},${b.id}`);
	assert.match(out, new RegExp(`^study ${a.id}\\+${b.id}: \\d+ units unlocked`), out);
	assert.deepStrictEqual(core.studySelectedIds(), [a.id, b.id]);
	const f = core.studyInfo();
	assert.ok([...a.units, ...b.units].filter(id => core.units.has(id) && !names.has(id)).every(id => core.g.owned.includes(id)), 'both groups unlocked');
	assert.ok([...a.core, ...b.core].every(id => f.core.has(id)), 'new units of either group are new in the merged set');
	const k = core.pickCard();
	assert.ok(k && f.core.has(k.id), 'the first card is a new unit of one of the groups');
	core.toggleStudy(a.id, false);
	assert.deepStrictEqual(core.studySelectedIds(), [b.id], 'unticking one keeps the other');
	core.toggleStudy(b.id, false);
	assert.strictEqual(core.studyInfo(), null, 'nothing ticked: no study set');
	const p = core.studyGroupProgress(a);
	assert.ok(p.core > 0 && p.review > 0 && p.coreDone <= p.core, `per-group progress: ${JSON.stringify(p)}`);
});

test('study-only (Study tab option, default off): Play shows only the study group, even when other units are ripe', () => {
	const s = sim.createSim({ seed: 5 }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	assert.strictEqual(core.opts.studyOnly, false, 'default off');
	const f = core.studyInfo(), outside = core.pullCandidates().find(c => !f.units.has(c.id)).id;
	core.g.owned.push(outside);
	const now = core.clock.sec();
	core.prog.set(outside, { score: 4, tier: 0, lastCorrect: now - 5 * 3600, lastSeen: now - 5 * 3600 });   // ripe, outside the group
	assert.strictEqual(core.classify().get(outside), 'ripe');
	const api = sim.makeRunner(s, null);
	assert.strictEqual(sim.runCommand(api, 'study-only on'), 'study cards only: on');
	assert.ok(!core.playSet().has(outside), 'outside units leave the play set');
	for (let i = 0; i < 12; i++) { const k = core.pickCard(); assert.ok(k && f.units.has(k.id), `card ${i} is a study unit`); k.done = true; core.session.n++; }
	sim.runCommand(api, 'study-only off');
	assert.ok(core.playSet().has(outside), 'off: everything is back');
});

test('line review (listen_practice "Review language"): only its units, each until a right answer, then no card; scores book as usual', () => {
	const s = sim.createSim({ seed: 4, opts: { study: 'off' } }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	const name = core.nameRows[0] && core.nameRows[0][core.C.Id];
	const ids = core.pullCandidates().slice(0, 4).map(c => c.id);
	assert.ok(ids.every(id => !core.g.owned.includes(id)), 'the units start locked');
	const r = core.startReview([...ids, ids[0], 999999, ...(name ? [name] : [])], { back: '../listen_practice/index.html', title: 'L1' });
	assert.deepStrictEqual(r.ids, ids, 'unknown ids, duplicates and names are dropped');
	assert.strictEqual(r.added, ids.length, 'review units are unlocked without a pull');
	const seen = new Set();
	for (let i = 0; i < 40 && !core.reviewComplete(); i++) {
		const k = core.pickCard();
		assert.ok(k && ids.includes(k.id), `card ${i} is a review unit`);
		assert.ok(!core.review.ok.includes(k.id), 'a unit with a right answer does not come back');
		seen.add(k.id);
		const v = i === 0 ? -1 : 1, answers = core.g.totals.answers;   // the first answer is wrong
		core.flip();
		core.answerSelf(v);
		assert.strictEqual(core.g.totals.answers, answers + 1, 'the answer is booked as in normal play');
		if (v < 0) assert.ok(!core.review.ok.includes(k.id), 'a wrong answer does not count');
	}
	assert.ok(core.reviewComplete(), 'every unit got a right answer');
	assert.ok(ids.every(id => core.tallyOf(id)[0] >= 1), 'right answers are tallied as in normal play');
	assert.strictEqual(core.pickCard(), null, 'complete: no card (the view shows the way back)');
	const api = sim.makeRunner(s, null);
	assert.strictEqual(sim.runCommand(api, 'review'), `review: ${ids.length}/${ids.length} right, complete`);
	assert.strictEqual(sim.runCommand(api, 'review off'), 'review off');
	assert.ok(core.pickCard(), 'after the review, play goes on as usual');
	assert.strictEqual(core.startReview([999999], {}).ids.length, 0);
	assert.ok(core.reviewComplete(), 'a line with no course units is complete at once (nothing to review, only the way back)');
	core.endReview();
});

test('sense labels ("에 (location)") never reach a trial: no homonym sibling as a distractor, recall choices without the label', () => {
	const G = require('../fc2/game.js'), D = require('../data/data.js').DATA_SCHEMA;
	const s = sim.createSim({ seed: 7 }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	const labelled = [...core.units.values()].filter(u => /\([^)]*[A-Za-z]/.test(u[D.Korean]) && core.playableUnits().includes(u));
	const sib = new Map();
	for (const u of labelled) { const k = G.shownKo(u[D.Korean]); sib.set(k, [...(sib.get(k) || []), u[D.Id]]); }
	const [ko, ids] = [...sib.entries()].find(([, v]) => v.length >= 2);
	for (const id of ids) if (!core.g.owned.includes(id)) core.g.owned.push(id);
	for (let tier = 0; tier < 3; tier++) for (let r = 0; r < 15; r++) {
		const t = core.buildTrial(ids[0], tier);
		const others = t.choices.filter(c => c.id !== ids[0]);
		assert.ok(!others.some(c => ids.includes(c.id)), `tier ${tier}: a homonym of ${ko} is a distractor`);
		if (t.type === 'recall') assert.ok(t.choices.every(c => !/\([^)]*[A-Za-z]/.test(c.label)), `recall labels show no sense label: ${t.choices.map(c => c.label).join(', ')}`);
	}
});

test('trial choices never repeat a Korean or English text (parentheticals dropped, case ignored)', () => {
	const G = require('../fc2/game.js'), D = require('../data/data.js').DATA_SCHEMA;
	const s = sim.createSim({ seed: 8 }), core = s.core;
	s.addCustomNames(); core.newGame(false);
	let n = 0;
	for (const id of core.g.owned) for (let tier = 0; tier < 3; tier++) {
		const t = core.buildTrial(id, tier), rows = t.choices.map(c => core.units.get(c.id));
		for (const col of [D.Korean, D.English]) {
			const keys = rows.map(u => G.textKey(u[col]));
			assert.strictEqual(new Set(keys).size, keys.length, `unit ${id} tier ${tier}: repeated ${col === D.Korean ? 'Korean' : 'English'}: ${keys.join(' | ')}`);
		}
		n++;
	}
	assert.ok(n > 300, `${n} trials checked`);
});

test('inventory slots in the controller: name address, audio card, victory card, retired shelf, sim commands', () => {
	const G = require('../fc2/game.js'), s = sim.createSim({ seed: 4 }), core = s.core;
	core.newGame(false);
	const api = sim.makeRunner(s, null);
	api.pull(); api.pull();
	core.g.level = 7;
	assert.match(api.slot(), /0: empty/);
	for (const [i, kind] of ['name', 'victory', 'audio', 'spotlight', 'freeze', 'retired'].entries()) assert.doesNotMatch(api.slot(String(i), kind), /not allowed/, kind);
	assert.match(api.slot('6', 'retired'), /not allowed/, 'one retired shelf');
	api.slot('0', 'text', '하루카'); api.slot('1', 'text', '<b>Done</b>');
	const id = core.g.owned[0], other = core.g.owned[1];
	assert.match(api.slot('2', 'unit', String(id)), /🔊 audio/);
	// Name slot: with the chance forced to 1, an addressable example in a card becomes "하루카 씨, ..." (never a plain statement).
	const chance = G.T.ADDRESS_CHANCE; G.T.ADDRESS_CHANCE = 1;
	let addressed = 0;
	try {
		for (const u of core.g.owned) for (const x of core.generateFor(u).sentences) {
			if (!x.address) continue;
			addressed++;
			assert.ok(x.ko.startsWith('하루카 씨, ') && G.addressable(x.ko.slice('하루카 씨, '.length)), x.ko);
		}
	} finally { G.T.ADDRESS_CHANCE = chance; }
	assert.ok(addressed > 0, 'some example was addressed by name');
	// Audio slot: the unit's card is a listening card.
	core.session.front = [id]; core.pickCard();
	assert.ok(core.card.id === id && core.card.listen, 'an audio-slot unit gets a listening card');
	// Victory: everything growing (nothing due) -> the first practice card carries the message, once.
	const now = core.clock.sec();
	for (const u of core.g.owned) core.prog.set(u, { score: G.T.ESTABLISHED, tier: 2, lastCorrect: now, lastSeen: now });
	core.session.victory = false; core.pickCard();
	assert.strictEqual(core.card.victory, '<b>Done</b>');
	core.pickCard();
	assert.ok(!core.card.victory, 'the victory card shows once until cards are due again');
	// Retired shelf: out of the card queue.
	assert.match(api.retire(String(other)), /retired/);
	assert.ok(!core.classify().has(other) && G.retiredIds(core.g).has(other));
	assert.match(api.unretire(String(other)), /returned/);
	core.g.coins = 10000;
	assert.match(api.slot('3', 'reset'), /3: empty/, 'unspecialize through the sim');
});

test("people's names are never pulled or practised, even when an old save owns them", () => {
	const s = sim.createSim({ seed: 4 }); s.addCustomNames(); s.core.newGame(false);
	const core = s.core, names = core.hiddenIds();
	assert.ok(names.size > 0, 'the course has name rows');
	assert.ok(!core.pullCandidates().some(c => names.has(c.id)), 'a name is a pull candidate');
	const nameId = [...names][0];
	core.g.owned.push(nameId);                              // as an old save would
	assert.ok(!core.classify().has(nameId), 'an owned name is classified as a card');
	core.queueNext(nameId, true);                           // tapping the name in a sentence
	const k = core.pickCard();
	assert.ok(!k || k.id !== nameId, 'a name came up as a card');
});

test('reverseKnown (default on): an established unit (score 3+) shows English first; off, only opts.reverse does', () => {
	const s = sim.createSim({ seed: 6 }); s.addCustomNames(); s.core.newGame(false);
	const core = s.core, id = core.g.owned[0];
	assert.strictEqual(core.opts.reverseKnown, true, 'default on');
	core.prog.set(id, { ...core.unitOf(id), score: 2 });
	assert.strictEqual(core.reversedFor(id), false, 'score 2: Korean first');
	core.prog.set(id, { ...core.unitOf(id), score: 3 });
	assert.strictEqual(core.reversedFor(id), true, 'score 3: English first');
	core.opts.reverseKnown = false;
	assert.strictEqual(core.reversedFor(id), false, 'option off: Korean first');
	core.opts.reverse = true;
	assert.strictEqual(core.reversedFor(id), true, 'reverse always wins');
	core.opts.reverse = false; core.opts.reverseKnown = true;
	core.queueNext(id, true);
	const k = core.pickCard();
	assert.ok(k && k.id === id && (k.mode === 'trial' || k.rev === true), 'the picked card carries rev');
});

// The sim prints a card's sentences with the highlighted term in [brackets] (flashcards/render.js sentenceMarked, the same
// token walk as the app's <mark class="hl">). These pin the highlight bugs fixed 2026-12-01.
test('card and chapter themes: own mark first, then the earliest chapter; owned themes only; kept in backups', () => {
	const s = sim.createSim({ seed: 5 }), core = s.core;
	core.newGame();
	const api = sim.makeRunner(s, null), run = line => sim.runCommand(api, line);
	const groups = core.studyGroups(), file = require('../data/study_groups.js').STUDY_GROUPS;
	assert.deepStrictEqual(groups.map(g => g.id).filter(id => file.some(f => f.id === id)), file.map(f => f.id), 'groups are in chapter order ("earliest" relies on it)');
	const [first, second] = groups, both = [...second.units].find(u => first.units.has(u)), later = [...second.units].find(u => !first.units.has(u));
	core.g.coins = 5000;
	assert.match(run('theme group ' + first.id + ' forest'), /cannot/, 'a theme must be owned first');
	assert.match(run('theme buy forest'), /bought for 300/); assert.match(run('theme buy fire'), /bought for 2000/);
	assert.strictEqual(core.g.coins, 2700); assert.strictEqual(core.g.cos.theme, 'midnight', 'buying alone does not equip');
	run(`theme group ${second.id} fire`);
	assert.deepStrictEqual([core.cardTheme(later).theme, core.cardTheme(later).from], ['fire', 'group']);
	assert.strictEqual(core.cardTheme(both).theme, null, 'a card from an earlier chapter without a theme does not borrow a later chapter\'s');
	run(`theme group ${first.id} forest`);
	assert.strictEqual(core.cardTheme(both).theme, 'forest', 'a card in both chapters takes the earliest one');
	run(`theme card ${both} fire`);
	assert.deepStrictEqual([core.cardTheme(both).theme, core.cardTheme(both).from], ['fire', 'card'], 'its own mark wins');
	const s2 = sim.createSim({ seed: 6 }); s2.core.loadBackup(core.backupJson());
	assert.strictEqual(s2.core.cardTheme(both).theme, 'fire'); assert.strictEqual(s2.core.cardTheme(later).theme, 'fire', 'a backup carries both kinds');
	run(`theme card ${both} off`); assert.strictEqual(core.cardTheme(both).theme, 'forest');
	assert.strictEqual(core.setCardTheme(both, 'sparks'), false, 'a particle style is not a theme'); assert.strictEqual(core.setGroupTheme('nope', 'fire'), false);
	core.newGame();
	assert.strictEqual(core.cardTheme(both).theme, null, 'a reset game owns no themes, so nothing shows');
	core.g.cos.owned.push('forest'); assert.strictEqual(core.cardTheme(both).theme, 'forest', 'and the choice is back once the theme is');
});

test('highlight: render aligns segments to the sentence, fused grammar ids, one bracket over a multi-word lemma', () => {
	const R = require('../flashcards/render.js');
	const item = (ko, ...words) => ({ ko, eojeols: words.map(w => ({ segments: w.map(([t, id, also]) => ({ textKo: t, unitId: id, alsoUnitIds: also })) })) });
	const colon = item('제목: 친구를 소개합니다.', [['제목', 1]], [['친구', 2], ['를', 3]], [['소개합', 4], ['니다', 5]]);
	assert.strictEqual(R.sentenceMarked(colon, 3), '제목: 친구[를] 소개합니다.');   // punctuation inside the sentence no longer blanks it
	const past = item('보냈어요.', [['보냈', 10], ['어요', 49, [335]]]);
	assert.strictEqual(R.sentenceMarked(past, 335), '보냈[어요].');
	assert.strictEqual(R.sentenceMarked(past, 49), '보냈[어요].');
	const lemma = item('무역 회사에서 일해요.', [['무역', 7]], [['회사', 7], ['에서', 8]], [['일해', 9], ['요', 49]]);
	assert.strictEqual(R.sentenceMarked(lemma, 7), '[무역 회사]에서 일해요.');
	const fut = item('다닐 거예요.', [['다', 11], ['닐', 11, [460]]], [['거예요', 460]]);
	assert.strictEqual(R.sentenceMarked(fut, 11), '[다닐] 거예요.');
	assert.strictEqual(R.sentenceMarked(fut, 460), '다[닐 거예요].');
	assert.strictEqual(R.sentenceMarked(item('가요.', [['오', 1]]), 1), '{가요.}');   // segments that do not match: shown plain, in {braces}
	assert.ok(R.sentenceHtml(lemma, 7).startsWith('<mark class="hl">무역 회사</mark><a href="#" class="ul ul0" data-unit="8">에서</a> '));
});

test('highlight: generated sentences bracket the card unit (verified and generator paths)', () => {
	const { generateSentencesForUnit } = require('../shared/sentence_adapter.js');
	const { sentenceMarked } = require('../flashcards/render.js');
	require('../korean/index.js').setRandomSeed(7);
	const marks = id => Array.from(generateSentencesForUnit(id, 6, {})).map(x => sentenceMarked(x, id));
	const each = (id, re, why) => { const m = marks(id); assert.ok(m.length, `no sentences for ${id}`); for (const x of m) assert.match(x, re, `${id} ${why}: ${x}`); };
	each(460, /\[[^\]]* 거예요\]/, '-(으)ㄹ 거예요 brackets the fused ㄹ syllable and 거예요');
	each(646, /\[[^\] ]+\] (거예요|때)|\[[^\]]+\] 것/, '-(으)ㄹ alone brackets only the fused syllable (before 거예요, 것 or 때)');
	each(335, /\[/, '-았/었어요 is highlighted when the template tags it with the -아요 ending');
	each(653, /\[쯤\]/, '쯤 splits off a numeric phrase');
	each(786, /\[무역 회사\]/, 'a two-word noun is one bracket');
	each(800, /\[게\]/, '-게 brackets 게');
	each(1865, /\[이?라고\]/, '(이)라고 splits off a contracted noun (거라고) and a quoted word');
	// generator path: future verbs fused with ㄹ, and -게 (the final 아/어요 is the ordinary ending, not -게)
	const s = sim.createSim({ seed: 3 }); s.addCustomNames(); s.core.newGame(false);
	const gen = (id, n = 4) => Array.from(s.core.env.generate(id, n, { ...s.core.genOptions(id), onlyOwned: false })).filter(x => !x.isVerifiedStructure);
	const segOf = (x, t) => [].concat(...x.eojeols.map(e => e.segments)).find(g => g.textKo === t);
	for (const x of gen(800)) { const last = x.eojeols[x.eojeols.length - 1].segments.slice(-1)[0]; assert.notStrictEqual(last.unitId, 800, `-게 on the final ending: ${x.ko}`); }
	for (const x of gen(785)) if (/닐 /.test(x.ko)) assert.ok(segOf(x, '다닐') || (segOf(x, '닐') && segOf(x, '닐').unitId === 785), `다닐 split: ${x.ko}`);
});

test('a passed sentence quiz gives every credited unit exactly one right answer, the card unit included', () => {
	const s = sim.createSim({ seed: 1 }); s.addCustomNames(); s.core.newGame(false);
	const core = s.core, api = sim.makeRunner(s, null), answer = core.answerSentence.bind(core);
	let res = null, answers = 0, coins = 0;
	core.answerSentence = (...a) => { const n = core.g.totals.answers, c = core.g.totals.earned; res = answer(...a); answers = core.g.totals.answers - n; coins = core.g.totals.earned - c; return res; };
	sim.runCommand(api, 'pull');
	for (let i = 0; i < 20 && !(res && res.rows.length > 1); i++) { api.next(); sim.runCommand(api, 'quiz right'); if (!res || res.rows.length < 2) sim.runCommand(api, 'answer 1'); }
	assert.ok(res && res.rows.length > 1, 'a quiz crediting more than one unit could be built within 20 cards');
	assert.strictEqual(answers, res.rows.length, 'one answer booked per credited unit');
	for (const r of res.rows) assert.ok(r.after.score - r.before.score <= 1, `unit ${r.id} advances by at most 1 (${r.before.score} -> ${r.after.score})`);
	assert.ok(res.own.after.score === res.own.before.score + 1, 'the card unit advances by 1');
	assert.strictEqual(res.coins, res.rows.reduce((n, r) => n + r.coins, 0), 'the total is the sum of the rows');
	assert.strictEqual(res.coins, coins, 'and matches the coins paid');
});

test('right/wrong tally per unit and Bonus Points: answers, trials, sentence quizzes, Clear, backups, old saves', () => {
	const G = require('../fc2/game.js'), T = G.T;
	const s = sim.createSim({ seed: 1 }); s.addCustomNames(); s.core.newGame(false);
	const core = s.core, api = sim.makeRunner(s, null);
	sim.runCommand(api, 'pull');
	const cur = () => { if (!core.card || core.card.done) api.next(); return core.card.id; };
	const on = cmd => { const id = cur(); sim.runCommand(api, cmd); return id; };
	const a = on('answer 1'), b = on('answer -1'), c = on('answer 0');
	assert.deepStrictEqual(core.tallyOf(a), [1, 0], 'a positive self-score counts as right');
	assert.deepStrictEqual(core.tallyOf(b), [0, 1], 'a negative self-score counts as wrong');
	if (c !== a && c !== b) assert.deepStrictEqual(core.tallyOf(c), [0, 0], '"one more practice" (0) counts as neither');
	// Sentence quiz: right = +1 right and one Bonus Point for the card's unit only; wrong = +1 wrong, no point.
	let q = null;
	for (let i = 0; i < 12 && !q; i++) { const id = cur(), before = core.tallyOf(id), out = sim.runCommand(api, 'quiz right'); if (/units credited/.test(out)) q = { id, before }; else sim.runCommand(api, 'answer 1'); }
	assert.ok(q, 'a sentence quiz could be built within 12 cards');
	assert.strictEqual(core.bonusOf(q.id), 1, 'a passed sentence quiz adds a Bonus Point to the card unit');
	assert.strictEqual(core.bonusTotal(), 1, 'only the card unit gets the point (the other credited units do not)');
	assert.deepStrictEqual(core.tallyOf(q.id), [q.before[0] + 1, q.before[1]], 'a passed quiz counts one right answer');
	let w = null;
	for (let i = 0; i < 12 && !w; i++) { const id = cur(), before = core.tallyOf(id), out = sim.runCommand(api, 'quiz wrong'); if (/quiz wrong/.test(out)) w = { id, before }; else sim.runCommand(api, 'answer 1'); }
	assert.ok(w && core.tallyOf(w.id)[1] === w.before[1] + 1 && core.bonusTotal() === 1, 'a failed quiz counts wrong and pays no Bonus Point');
	// Trial (forced: a ripe unit one harvest from promotion, queued first): fail = wrong.
	const tid = core.g.owned.find(id => id !== q.id), t0 = core.clock.sec() - T.INTERVAL[0] - 600;
	core.prog.set(tid, { score: T.ESTABLISHED, tier: 0, lastCorrect: t0, lastSeen: t0 }); core.g.h[tid] = T.HARVESTS_TO_PROMOTE[0] - 1;
	if (core.card) core.card.done = true;
	core.queueNext(tid, true);
	const tb = core.tallyOf(tid);
	assert.match(sim.runCommand(api, 'trial wrong'), /trial .* failed/);
	assert.deepStrictEqual(core.tallyOf(tid), [tb[0], tb[1] + 1], 'a failed trial counts as wrong');
	assert.match(sim.runCommand(api, 'tally'), /right\/wrong/);
	assert.match(sim.runCommand(api, 'bonus'), /^Bonus Points 1: /);
	// Telemetry: one record per answer, ids and codes only.
	const codes = core.tel.map(l => l.split('\t')[1]);
	for (const code of ['pu', 'an', 'sq', 'tt']) assert.ok(codes.includes(code), `telemetry has a ${code} record`);
	assert.ok(core.tel.every(l => !/[ㄱ-힣]/.test(l)), 'telemetry holds no Korean text');
	assert.match(core.tel.find(l => /\tsq\t.*ok=1/.test(l)), new RegExp(`u=${q.id}\\b.*bp=1`), 'the sq record names the unit and its Bonus Points');
	// Backup round trip keeps both; Clear forgets the tally only; a new game (unit progress kept) keeps both.
	const s2 = sim.createSim({ seed: 2 }); s2.core.loadBackup(core.backupJson());
	assert.deepStrictEqual(s2.core.tallyOf(a), core.tallyOf(a), 'backup keeps the tally');
	assert.strictEqual(s2.core.bonusTotal(), 1, 'backup keeps Bonus Points');
	assert.match(sim.runCommand(api, `tally clear ${q.id}`), /cleared/);
	assert.deepStrictEqual(core.tallyOf(q.id), [0, 0], 'Clear empties the tally');
	assert.strictEqual(core.bonusOf(q.id), 1, 'Clear keeps Bonus Points');
	assert.ok(/\ttc\t/.test(core.tel[core.tel.length - 1]), 'Clear is recorded');
	core.newGame(true);
	assert.deepStrictEqual(core.tallyOf(b), [0, 1], 'a new game that keeps unit progress keeps the tally');
	assert.strictEqual(core.bonusTotal(), 1, 'and the Bonus Points');
	// An old save (no tally, no bonus) loads and plays.
	const old = JSON.parse(core.backupJson()); delete old.game.tally; delete old.game.bonus;
	const s3 = sim.createSim({ seed: 3 }); s3.core.loadBackup(old);
	assert.deepStrictEqual(s3.core.tallyOf(a), [0, 0]); assert.strictEqual(s3.core.bonusTotal(), 0);
	const api3 = sim.makeRunner(s3, null); api3.next(); const id3 = s3.core.card.id;
	sim.runCommand(api3, s3.core.card.mode === 'trial' ? 'trial right' : 'answer 1');
	assert.strictEqual(s3.core.tallyOf(id3)[0], 1, 'an old save counts from its first answer');
});

if (FULL) {
	for (const policy of Object.keys(sim.POLICIES)) {
		test(`full: 200 cards over 3 days, policy ${policy}, no check failures`, () => {
			const { api, played } = play({ policy, cards: 200, days: 3, seed: 11 });
			assert.strictEqual(played, 200);
			assert.deepStrictEqual(allChecks(api), {}, JSON.stringify(api.stats.checkEx));
		});
	}
	test('full: a JS script policy drives step commands', () => {
		const fs = require('fs'), os = require('os');
		const file = path.join(os.tmpdir(), 'fc2_sim_script_test.js');
		fs.writeFileSync(file, `module.exports.next = v => v.step === 0 ? 'pull' : v.step > 30 ? null : (v.card() && v.card().mode === 'trial' ? 'trial right' : 'answer 1');`);
		const out = execFileSync(process.execPath, [SIM, 'script', '--script', file, '--log', path.join(os.tmpdir(), 'fc2_sim_script.jsonl')], { encoding: 'utf8' });
		assert.match(out, /pulled/);
		assert.ok((out.match(/^> (answer|trial)/gm) || []).length === 30, 'thirty answers');
	});
}

if (!process.exitCode) console.log(`fc2 sim: ${passed} passed${FULL ? ' (full)' : ''}`);
