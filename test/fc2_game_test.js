#!/usr/bin/env node
'use strict';
/**
 * test/fc2_game_test.js - fc2 game rules (fc2/game.js), telemetry submit and cloud save (fc2/cloudsave.js), without a page.
 *
 * @stage apps
 * @name fc2 Game Rules
 * @order 20
 */
const fs = require('fs'), path = require('path');
const G = require('../fc2/game.js');
const { T, HOUR } = G;

let passed = 0, failed = 0;
const assert = (c, m) => { if (c) { passed++; console.log(`  [PASS] ${m}`); } else { failed++; console.error(`  [FAIL] ${m}`); } };
console.log('======================================================');
console.log('          FC2 GAME RULES                              ');
console.log('======================================================');

const NOW = 1e9, unit = (o = {}) => ({ ...G.blankUnit(), ...o });
const est = (tier, ago, score = 4) => unit({ score, tier, lastCorrect: NOW - ago, lastSeen: NOW - ago });

assert(G.status(unit(), NOW) === 'new', 'an untouched unit is new');
assert(G.status(unit({ score: 2, lastSeen: 5 }), NOW) === 'learning', 'score below ESTABLISHED is learning');
assert(G.status(est(0, HOUR), NOW) === 'growing' && G.status(est(0, 5 * HOUR), NOW) === 'ripe' && G.status(est(0, 13 * HOUR), NOW) === 'wilted', 'growing -> ripe -> wilted by elapsed intervals');
assert(G.decay(est(0, 5 * HOUR), NOW) === 0 && G.decay(est(0, 13 * HOUR), NOW) === 2, 'score decays one point per extra interval, derived only');

{ // learning: two "Easy" answers establish; coins do not depend on the score picked
	let r = G.answer(unit(), 0, 2, NOW, 'new');
	assert(!r.ev.established && r.unit.score === 2, 'first +2 is not yet established');
	r = G.answer(r.unit, 0, 2, NOW, 'learning');
	assert(r.ev.established && r.unit.lastCorrect === NOW, 'second +2 establishes and stamps lastCorrect');
	const g = G.blankGame(NOW), m = { combo: 3, swift: false, crit: false };
	const pays = [-2, -1, 0, 1, 2].map(v => G.payout(g, G.answer(est(1, 30 * HOUR), 0, v, NOW, 'ripe').ev, 1, m));
	assert(new Set(pays).size === 1, 'harvest coins are identical for every self-score');
}
{ // harvest and promotion
	let r = G.answer(est(0, 5 * HOUR), 0, 1, NOW, 'ripe');
	assert(r.ev.harvested && r.ev.promoted && r.unit.tier === 1 && r.h === 0, 'tier 0 promotes after one ripe harvest');
	r = G.answer(est(1, 30 * HOUR), 0, 1, NOW, 'ripe');
	assert(r.ev.harvested && !r.ev.promoted && r.h === 1, 'tier 1 needs two harvests');
	r = G.answer(est(1, 30 * HOUR), 1, 1, NOW, 'ripe');
	assert(r.ev.promoted && r.unit.tier === 2, 'second harvest promotes tier 1');
	r = G.answer(est(1, 30 * HOUR), 1, 0, NOW, 'ripe');
	assert(r.ev.lapsed && r.unit.score === T.ESTABLISHED - 1 && r.h === 0 && r.unit.tier === 1 && r.unit.lastCorrect !== NOW, 'a 0 on a ripe card lapses to learning, keeps the tier');
}
{ // themes and particle styles (fc2/themes.js): what the Shop sells, and readable text in every theme
	const { THEMES, PARTICLES, GROUPS, vars, css } = require('../fc2/themes.js'), all = Object.entries(THEMES);
	const shared = Object.keys(THEMES).filter(k => k in PARTICLES);
	assert(!shared.length, `themes and particles have different keys (one owned list in the save)${shared.map(k => ' ' + k)}`);
	assert(all.every(([k, t]) => (k === 'midnight' ? t.price === 0 : [300, 800, 2000].includes(t.price)) && t.group in GROUPS && t.match in PARTICLES), 'every theme has a price of the original themes, a shop group and matching particles');
	assert(Object.entries(PARTICLES).every(([k, p]) => (k === 'sparks' ? p.price === 0 : [250, 600, 1200].includes(p.price)) && p.icon && p.name), 'every particle style has a price of the original styles');
	const names = Object.keys(vars('midnight')).join();
	assert(all.every(([k]) => Object.keys(vars(k)).join() === names && Object.values(vars(k)).every(v => v && !/undefined|NaN/.test(v))), 'every theme sets every variable, so a card in one theme takes nothing from the theme around it');
	const root = fs.readFileSync(path.join(__dirname, '..', 'fc2', 'fc2.css'), 'utf8').split('}')[0];
	assert(names.split(',').every(v => root.includes(`--${v}:`)), 'fc2.css has a default for each of them (a page without themes.js)');
	assert(!/https?:(?!\/\/www\.w3\.org\/2000\/svg)/.test(decodeURIComponent(css().replace(/%(?![0-9A-F]{2})/g, '%25'))) && css().length < 40000, `textures are code: nothing to download, ${Math.round(css().length / 1024)} KB of CSS`);
	const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
	const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
	const PAIRS = [['text', 'bg', 7], ['text', 'panel', 7], ['text', 'panel2', 7], ['muted', 'bg', 4.5], ['muted', 'panel', 4.5], ['muted', 'panel2', 4], ['accent', 'panel', 4.5], ['accent2', 'bg', 4.5], ['on', 'accent', 4.5], ['on', 'accent2', 4.5],
		['gold', 'panel', 4.5], ['ongold', 'gold', 4.5], ['hl', 'panel', 4.5], ['hl', 'panel2', 4.5], ['good', 'panel', 4], ['bad', 'panel', 4], ['badt', 'panel', 4.5], ['warn', 'panel2', 4.5], ['r1', 'panel2', 4.5], ['r2', 'panel2', 4.5]];
	const low = all.flatMap(([k]) => { const v = vars(k); return PAIRS.filter(([a, b, min]) => contrast(v[a], v[b]) < min).map(([a, b, min]) => `${k}: ${a} on ${b} ${contrast(v[a], v[b]).toFixed(1)} < ${min}`); });
	assert(!low.length, `text is readable in every theme${low.map(l => '\n    ' + l).join('')}`);
}
{ // right after a long wait: back to 0 at worst (it was as low as -6)
	for (const tier of [0, 1, 2, 3]) for (const st of ['wilted', 'dormant']) {
		const r = G.answer(est(tier, T.INTERVAL[tier] * 40, 4), 0, 1, NOW, st);
		if (r.unit.score !== 0 || r.unit.lastCorrect !== NOW || !r.ev.lapsed || r.unit.tier !== tier) assert(false, `right on a long overdue card, tier ${tier}: ${JSON.stringify(r)}`);
	}
	assert(G.answer(est(1, T.INTERVAL[1] * 40, 4), 0, -1, NOW, 'dormant').unit.score === T.MIN_SCORE, 'a right answer on a long overdue card restarts it at 0; a wrong one still falls below');
}
{ // wilt, recovery, dormancy
	let r = G.answer(est(2, 72 * HOUR * 4), 0, -1, NOW, 'wilted');
	assert(r.ev.demoted && r.unit.tier === 1, 'missing a wilted card costs a tier');
	r = G.answer(est(2, 72 * HOUR * 4), 0, -1, NOW, 'dormant');
	assert(!r.ev.demoted && r.unit.tier === 2, 'missing a dormant card does not');
	const lo = G.answer(est(0, 4 * HOUR * 6, 4), 0, 1, NOW, 'wilted'), hi = G.answer(est(3, 168 * HOUR * 6, 4), 0, 1, NOW, 'wilted');
	assert(lo.ev.lapsed && !lo.ev.harvested && hi.ev.harvested && hi.ev.recovered === 5, 'high LongTermRecognition recovers decayed score; tier 0 has to re-establish');
	const units = new Map(), owned = [];
	for (let i = 0; i < T.WILT_CAP + 5; i++) { units.set(i, est(0, 100 * HOUR + i)); owned.push(i); }
	const st = G.classify(units, owned, NOW), count = s => [...st.values()].filter(x => x === s).length;
	assert(count('wilted') === T.WILT_CAP && count('dormant') === 5, 'at most WILT_CAP units are at risk; the rest are dormant');
}
{ // practice never moves the ripening clock
	const u = est(1, HOUR), r = G.answer(u, 1, 2, NOW, 'growing');
	assert(r.ev.kind === 'practice' && r.unit.lastCorrect === u.lastCorrect && r.unit.score === u.score && r.h === 1, 'a correct early review changes only lastSeen');
	assert(G.answer(u, 1, -1, NOW, 'growing').ev.lapsed, 'an early miss lapses');
}
{ // idle income
	const g = G.blankGame(NOW - 100 * HOUR); g.owned = [1, 2];
	const units = new Map([[1, est(1, 100 * HOUR)], [2, unit({ score: 1 })]]);
	assert(G.idleEarned(g, units, NOW) === T.IDLE_RATE[1] * T.OFFLINE_CAP_H, 'idle income stops at the offline cap');
	g.lastCollect = NOW - 2 * HOUR; units.set(1, est(0, 10 * HOUR));
	assert(G.idleEarned(g, units, NOW) === 0, 'a ripe unit produces nothing until harvested');
	units.set(1, est(0, HOUR));
	assert(G.idleEarned(g, units, NOW) === T.IDLE_RATE[0] && G.idleRate(g, units, NOW) === T.IDLE_RATE[0], 'a growing unit pays its hourly rate from its last correct answer');
}
{ // xp, streak, upgrades
	const g = G.blankGame(NOW);
	assert(G.addXp(g, G.xpToNext(1) + 1) === 1 && g.level === 2 && g.xp === 1 && g.coins === T.LEVEL_COINS * 2, 'xp rolls over into a level and pays coins');
	assert(G.touchStreak(g, 'd2', 'd1') === 'reset' && g.streak.n === 1 && G.touchStreak(g, 'd3', 'd2') === 'kept' && g.streak.n === 2 && G.touchStreak(g, 'd3', 'd2') === 'same', 'day streak keeps, repeats and resets');
	assert(G.pullCost(g) === 0 && G.upCost(g, 'yield') === T.UPGRADES.yield.base, 'first pull is free; upgrade costs start at base');
}
{ // pulls and scheduling
	const cands = [{ id: 1, pack: 'SUOBI01', priority: 5 }, { id: 2, pack: 'class2012', priority: 1 }, { id: 3, pack: 'class2011', priority: 0.5 }, { id: 4, pack: 'class2011', priority: 4 }, { id: 5, pack: 'studytext12', priority: 1 }];
	assert(JSON.stringify(G.pickPull(cands, 4, () => 0)) === '[3,4,2,5]', 'pulls go pack by pack (class, then study texts), easiest PriorityScore first');
	assert(G.pickPull(cands, 1, () => 0, 'SUOBI01')[0] === 1, 'a chosen pack is pulled first');
	const g = G.blankGame(NOW); g.owned = [1, 2, 3, 4];
	const units = new Map([[1, unit({ score: 1, lastSeen: 1 })], [2, est(0, 5 * HOUR)], [3, unit()], [4, est(1, HOUR)]]);
	const st = G.classify(units, g.owned, NOW), s = { n: 0, due: new Map([[1, 5]]), last: null, front: [] };
	assert(G.nextCard(g, units, st, s).id === 2, 'a ripe card comes before new cards');
	st.set(2, 'growing');
	assert(G.nextCard(g, units, st, s).id === 3, 'then new cards');
	st.set(3, 'growing'); s.n = 5;
	assert(G.nextCard(g, units, st, s).id === 1, 'a learning card returns when its gap has passed');
	s.front = [4];
	assert(G.nextCard(g, units, st, s).mode === 'practice', 'a queued card jumps the line');
}
{ // study groups (Study tab): new (core) units, then review units, come before other due units until done
	const tpl = (id, source, ids, gr = []) => ({ id, source, slots: ids.map(u => ({ originalUnitId: u })), grammarUnitIds: gr });
	const books = G.bookSources([tpl('vs_1', 'krx1', [1]), tpl('vs_bookA_1', 'bookA', [10, 11], [50]), tpl('vs_minimal_1', 'minimal', [12]),
		tpl('vs_bookB_1', 'bookB', [20]), tpl('vs_bookA_2', 'bookA', [11, 13])], src => src === 'minimal');
	assert(JSON.stringify(books.map(b => [b.id, b.templates, [...b.units]])) === '[["bookA",2,[10,11,50,13]],["bookB",1,[20]]]',
		'bookSources: ingested (vs_<source>_n) non-open sources in the order added, with slot and grammar units');
	const groups = G.studyGroups([{ id: 'A', title: 'Chapter A', templates: 'bookA', core: [11], review: [99] }, { id: 'X', title: 'Text X', templates: null, core: [7] }], books);
	assert(JSON.stringify(groups.map(x => [x.id, x.title, [...x.core], [...x.units].sort((p, q) => p - q)])) === '[["A","Chapter A",[11],[10,11,13,50,99]],["bookB","bookB",[20],[20]],["X","Text X",[7],[7]]]',
		'studyGroups: a hand-made group takes its book\'s template units (core listed by hand, the rest review); a book without one is all core; groups without templates last');
	const two = G.studyGroups([{ id: 'C1', title: 'Chapter 1', templates: ['bookA', 'bookB'], core: [11] }], books);
	assert(two.length === 1 && JSON.stringify([...two[0].units].sort((p, q) => p - q)) === '[10,11,13,20,50]',
		'studyGroups: a group whose templates list two sources (a chapter in two books) takes both sources\' units');
	assert(G.studySource(groups, '').id === 'X' && G.studySource(groups, 'A').id === 'A' && G.studySource(groups, 'off') === null
		&& G.studySource([], '') === null, "studySource: '' = newest, a named group, 'off' = none");
	const both = G.studySource(groups, ['A', 'bookB', 'nope']);
	assert(both.id === 'A+bookB' && both.groups.length === 2 && [...both.core].sort().join() === '11,20' && [...both.units].sort((p, q) => p - q).join() === '10,11,13,20,50,99',
		'studySource: several groups at once merge (core of any group is core; unknown ids ignored)');
	assert(G.studySource(groups, []) === null && G.studySelected(groups, ['X', 'A']).map(x => x.id).join() === 'A,X', 'an empty list is none; the selection keeps the groups\' order');
	const o = G.migrateOpts({ focus: 'bookA', count: 3 });
	assert(o.study === 'bookA' && !('focus' in o) && G.migrateOpts({ focus: 'x', study: 'y' }).study === 'y', 'migrateOpts: an old "focus" option reads as "study"');
	const g = G.blankGame(NOW); g.owned = [1, 2, 3, 4, 5, 6];
	// 1 wilted (not study), 2 ripe (core), 3 new (core), 4 ripe but ★★ (core), 5 ripe and established (review: done), 6 new (review)
	const units = new Map([[1, est(0, 20 * HOUR)], [2, est(0, 5 * HOUR)], [3, unit()], [4, est(2, 80 * HOUR)], [5, est(0, 5 * HOUR)], [6, unit()]]);
	const st = G.classify(units, g.owned, NOW), s = () => ({ n: 0, due: new Map(), last: null, front: [] });
	assert(st.get(1) === 'wilted' && st.get(2) === 'ripe' && st.get(4) === 'ripe', 'study fixture statuses');
	assert(G.nextCard(g, units, st, s()).id === 1, 'without a study group the wilted card comes first');
	const study = { core: new Set([2, 3, 4]), units: new Set([2, 3, 4, 5, 6]) };
	assert(G.nextCard(g, units, st, s(), study).id === 2 && G.nextCard(g, units, st, s(), study).book, 'a due core unit comes before a wilted unit outside the group');
	st.set(2, 'growing');
	assert(G.nextCard(g, units, st, s(), study).id === 3, 'then new core units');
	st.set(3, 'growing');
	assert(G.nextCard(g, units, st, s(), study).id === 6, 'a core unit at ★★ is done, and so is an established review unit; then new review units, still before the wilted unit outside the group');
	st.set(6, 'growing');
	assert(G.nextCard(g, units, st, s(), study).id === 4, 'every open unit done or waiting: done study units that are due still get the study share');
	assert(G.nextCard(g, units, st, { ...s(), mix: [0, 1, 1] }, study).id === 1, 'once the share is met: the usual order (wilted, outside the group)');
	// The guarantee: at least `share` of any T.STUDY_WINDOW cards in a row are study units while one is ready, learning and due ones taking
	// turns, and open units before done ones even when those are wilted (a save's badge stuck at 20, 2026-12-26).
	const play = (owned, u, sg, share, n) => {
		const gi = G.blankGame(NOW); gi.owned = owned;
		const sti = G.classify(u, owned, NOW), si = { n: 0, due: new Map(), last: null, front: [] }, seen = [];
		for (let i = 0; i < n; i++) {
			const id = G.nextCard(gi, u, sti, si, sg, share).id, was = sti.get(id);
			seen.push(id); G.noteStudyMix(si, Boolean(sg && sg.units.has(id)), was);
			if (was !== 'learning') sti.set(id, 'growing');   // answered right: a due unit is out of the way, a learning one stays due
			si.last = id; si.n++;
		}
		return seen;
	};
	const many = (from, n) => Array.from({ length: n }, (_, i) => from + i), learn = () => unit({ score: 1, lastSeen: NOW });
	const out = many(100, 30), sLearn = many(200, 3), sDone = many(300, 20), sOpen = many(400, 4);
	const crowd = new Map([...out.map((id, i) => [id, i % 2 ? learn() : est(0, 20 * HOUR)]), ...sLearn.map(id => [id, learn()]), ...sDone.map(id => [id, est(1, 70 * HOUR)]), ...sOpen.map(id => [id, est(0, 5 * HOUR)])]);
	const sg = { core: new Set(sOpen), units: new Set([...sLearn, ...sDone, ...sOpen]) }, all = [...out, ...sLearn, ...sDone, ...sOpen];
	for (const share of [1, 2, 3]) {
		const seen = play(all, crowd, sg, share, 40), inS = seen.map(id => (sg.units.has(id) ? 1 : 0));
		assert(inS.every((_, i) => i + 4 > inS.length || inS.slice(i, i + 4).reduce((x, y) => x + y) >= share), `study guarantee: at least ${share} of any 4 cards in a row`);
		assert(seen.some(id => out.includes(id) && crowd.get(id).score >= T.ESTABLISHED), `share ${share}: overdue units outside the group still come up`);
		const due = seen.filter(id => id >= 300);
		assert(due.slice(0, 4).every(id => sOpen.includes(id)) && seen.indexOf(due[3]) < 36 / share, `share ${share}: the open study units come first among the due ones, and soon, while learning cards are always due`);
	}
	assert(play([1, 7, 8], new Map([[1, est(0, 20 * HOUR)], [7, learn()], [8, learn()]]), null, 2, 9)[4] === 1, `no study group: a due review every ${T.REVIEW_EVERY} cards while learning cards are always due`);
	assert(play([1, 9], new Map([[1, est(0, 20 * HOUR)], [9, est(0, 1 * HOUR)]]), { core: new Set([9]), units: new Set([9]) }, 3, 1)[0] === 1, 'no study unit ready: other cards fill in');
	assert(G.ripeAt(est(0, 0)) === NOW + T.INTERVAL[0] && G.status(est(0, 0), G.ripeAt(est(0, 0))) === 'ripe', 'ripeAt: the second a growing unit turns ripe');
	assert(G.studyDone({ tier: 0, score: T.STUDY_DONE_SCORE }) && !G.studyDone({ tier: 1, score: 4 }) && G.studyDone({ tier: 2, score: 0 }) && !G.studyDone(undefined),
		`core done: ★★ or score ${T.STUDY_DONE_SCORE}`);
	assert(G.studyDone({ tier: 0, score: T.ESTABLISHED }, false) && G.studyDone({ tier: 1, score: 0 }, false) && !G.studyDone({ tier: 0, score: 2 }, false),
		'review done: established or ★ (moved along quickly)');
	// exam readiness: learning counts up to READY_LEARN_MAX, established READY_BASE, each passed trial (tier) the rest; decay counts
	const top = T.TIERS.length - 1, near = (a, b) => Math.abs(a - b) < 1e-9;
	assert(G.unitReadiness(undefined, NOW) === 0 && G.unitReadiness(G.blankUnit(), NOW) === 0, 'readiness: an unseen unit is 0');
	assert(near(G.unitReadiness(unit({ score: 1, lastSeen: NOW }), NOW), T.READY_LEARN_MAX / T.ESTABLISHED) && G.unitReadiness(unit({ score: -2, lastSeen: NOW }), NOW) === 0,
		'readiness: a learning unit counts in proportion to its score, never below 0');
	assert(G.unitReadiness(est(0, HOUR), NOW) === T.READY_BASE && G.unitReadiness(est(top, HOUR), NOW) === 1
		&& near(G.unitReadiness(est(1, HOUR), NOW), T.READY_BASE + (1 - T.READY_BASE) / top), 'readiness: established = READY_BASE, the top tier = 1, equal steps between');
	const faded = est(1, 10 * T.INTERVAL[1]);
	assert(G.unitReadiness(faded, NOW) < T.READY_LEARN_MAX + 1e-9 && G.unitReadiness(faded, NOW, true) > T.READY_BASE, 'readiness: recognition worn below established counts as learning; a retired unit does not decay');
	const rm = new Map([[1, est(top, HOUR)], [2, unit({ score: 1, lastSeen: NOW })], [3, est(0, HOUR)]]);
	const r = G.readiness([1, 2, 3, 4], new Set([2]), rm, NOW);
	const want = Math.round(100 * T.READY_CORE_SHARE * T.READY_LEARN_MAX / T.ESTABLISHED + 100 * (1 - T.READY_CORE_SHARE) * (1 + T.READY_BASE + 0) / 3);
	assert(r.n === 4 && r.unseen === 1 && r.established === 2 && r.tested === 1 && r.pct === want, `readiness of a set: core mean x${T.READY_CORE_SHARE} + review mean x the rest, counts (${JSON.stringify(r)})`);
	assert(r.weakest.join() === '2,3', 'readiness: weakest = started units below 1, least ready first (unseen and fully ready ones left out)');
	const rt = G.readiness([1, 2, 3, 4], new Set([2]), rm, NOW, new Set(), { 1: [0, 4], 2: [20, 0], 3: [0, 20] });
	assert(rt.weakest.join() === '3,2,1' && rt.pct === r.pct, `readiness: the tally re-ranks the weakest (many misses rise, a fully ready unit with misses joins) and leaves pct alone (${rt.weakest})`);
	// right/wrong tally and Bonus Points (g.tally, g.bonus; absent in older saves)
	const gt = G.blankGame(NOW);
	assert(G.tallyOf(gt, 5).join() === '0,0' && G.bonusOf(gt, 5) === 0 && G.bonusTotal(gt) === 0 && G.tallyOf({}, 5).join() === '0,0', 'tally and Bonus Points: an old save reads as zero');
	G.tallyAdd(gt, 5, 1); G.tallyAdd(gt, 5, 2); G.tallyAdd(gt, 5, -2); G.tallyAdd(gt, 5, 0);
	assert(G.tallyOf(gt, 5).join() === '2,1', 'tallyAdd: positive = right, negative = wrong, 0 = neither');
	assert(G.tallyAcc(undefined) === 0.5 && near(G.tallyAcc([2, 1]), 3 / 5), 'tallyAcc: no answers = 0.5 (Laplace)');
	gt.bonus = { 5: 2, 9: 3 };
	assert(G.bonusTotal(gt) === 5, 'bonusTotal sums every unit');
	assert(G.readiness([], new Set(), rm, NOW).pct === 0, 'readiness of nothing is 0');
	assert(G.readiness([1, 3], new Set(), rm, NOW).pct === Math.round(100 * (1 + T.READY_BASE) / 2) && G.readiness([1], new Set([1]), rm, NOW).pct === 100, 'readiness: with only review or only core units, that kind alone');
}
{ // shownKo: the Korean a player sees and hears has no English sense label (it gives the meaning away)
	assert(G.shownKo('에 (location)') === '에' && G.shownKo('-겠다 (intention)') === '-겠다' && G.shownKo('-아/어 (informal intimate)') === '-아/어', 'shownKo drops an English parenthetical');
	assert(G.textKey('에 (location)') === '에' && G.textKey('-(으)로 (means)') === '-로' && G.textKey('Who (subject)') === 'who' && G.textKey('  To  Go ') === 'to go' && G.textKey('(이)') === '(이)', 'textKey: no parentheticals, spaces collapsed, lower case; the plain text when nothing is left');
	assert(G.shownKo('-(으)로 (means)') === '-(으)로' && G.shownKo('-(으)ㄹ까요? (suggestion)') === '-(으)ㄹ까요?' && G.shownKo('먹다') === '먹다' && G.shownKo(null) === '', 'shownKo keeps Korean parentheticals and plain units');
}
{ // trials: the promoting harvest is objective
	assert(G.isTrial(est(0, 5 * HOUR), 0, 'ripe') && !G.isTrial(est(1, 30 * HOUR), 0, 'ripe') && G.isTrial(est(1, 30 * HOUR), 1, 'ripe') && !G.isTrial(est(0, HOUR), 0, 'growing') && !G.isTrial(est(3, 999 * HOUR), 9, 'wilted'), 'only the promoting review of a ripe unit is a trial');
	let r = G.answerTrial(est(1, 30 * HOUR), 1, true, NOW, 'ripe');
	assert(r.ev.promoted && r.unit.tier === 2 && r.h === 0 && r.unit.lastCorrect === NOW, 'passing a trial promotes');
	r = G.answerTrial(est(0, 4 * HOUR * 2.5, 3), 0, true, NOW, 'ripe');
	assert(r.unit.score >= T.ESTABLISHED, 'a passed trial leaves the unit established even after decay');
	r = G.answerTrial(est(1, 30 * HOUR), 1, false, NOW, 'ripe');
	assert(r.ev.lapsed && r.unit.tier === 1 && r.unit.score === T.ESTABLISHED - 1 && r.h === 1 && G.isTrial({ ...r.unit, score: 4 }, r.h, 'ripe'), 'failing keeps the tier, goes back to learning, and the trial returns');
	assert(G.answerTrial(est(1, 999 * HOUR), 1, false, NOW, 'wilted').ev.demoted, 'failing a wilted trial costs a tier');
	const g = G.blankGame(NOW), m = { combo: 0, swift: false, crit: false };
	assert(G.payout(g, G.answerTrial(est(0, 5 * HOUR), 0, true, NOW, 'ripe').ev, 0, m) === T.HARVEST_PAY[0] + T.PROMOTE_PAY[0] && G.payout(g, G.answerTrial(est(0, 5 * HOUR), 0, false, NOW, 'ripe').ev, 0, m) === T.HARVEST_PAY[0], 'a passed trial pays the promotion bonus');
}
{ // quests and ascension
	const g = G.blankGame(NOW);
	assert(G.ensureQuests(g, 'd1', false) && g.quests.list.length === 3 && g.quests.list.every(q => !T.QUESTS[q.k].needsRipe) && !G.ensureQuests(g, 'd1', true), 'three daily quests, feasible ones only, stable for the day');
	const again = G.blankGame(NOW); G.ensureQuests(again, 'd1', false);
	assert(JSON.stringify(again.quests) === JSON.stringify(g.quests), 'quests are deterministic per day');
	const q = g.quests.list[0];
	assert(G.claimQuest(g, 0) === 0, 'an unfinished quest cannot be claimed');
	G.questEvent(g, { [q.k]: 999, combo: 999, answers: 999, established: 999, rounds: 999 });
	assert(q.have === q.need && G.claimQuest(g, 0) === q.coins && G.claimQuest(g, 0) === 0 && G.claimQuest(g, -1) === 0, 'a finished quest pays once; the bonus waits for all three');
	G.claimQuest(g, 1); G.claimQuest(g, 2);
	assert(G.claimQuest(g, -1) > 0 && G.claimQuest(g, -1) === 0 && G.ensureQuests(g, 'd2', true), 'bonus pays once; a new day rolls new quests');
	const a = G.blankGame(NOW); a.owned = [1, 2, 3, 4]; a.coins = 500; a.up = { yield: 3 };
	const units = new Map([1, 2, 3, 4].map(id => [id, est(3, HOUR)]));
	assert(G.sealsAvailable(a, units) === 12 && G.ascend(a, units) === 12 && a.seals === 12 && a.coins === 0 && !a.up.yield && G.ascend(a, units) === 0, 'ascending banks new stars as seals and resets coins and upgrades');
	assert(Math.abs(G.sealMult(a) - (1 + 12 * T.SEAL_BONUS)) < 1e-9 && G.payout(a, { kind: 'learn' }, 0, { combo: 0 }) === Math.round(T.LEARN_PAY * G.sealMult(a)), 'seals multiply coins');
	a.seals = 0; units.set(1, est(0, HOUR));
	assert(G.sealsAvailable(a, units) === 0, 'stars lost below the banked count give no seals');
}
{ // number sound board
	assert(G.NUMBER_COST === 10 && G.blankGame(NOW).games && !G.blankGame(NOW).games.numbers, 'the number board costs 10 and starts locked');
	assert(G.NUMBER_WORDS.native.length === 13 && G.NUMBER_WORDS.sino.length === 13, 'both systems cover 0-12');
	let seq = 0, prev = null, ok = true; const seen = { native: new Set(), sino: new Set() };
	for (let i = 0; i < 400; i++) {
		const q = G.numberQuestion(i % 3 === 0 ? 'native' : i % 3 === 1 ? 'sino' : 'both', () => (seq = (seq * 9301 + 49297) % 233280) / 233280, prev);
		if (!q.ko || q.n > 12 || (q.sys === 'native' && q.n < 1) || (prev && prev.sys === q.sys && prev.n === q.n)) ok = false;
		seen[q.sys].add(q.n); prev = q;
	}
	assert(ok && seen.native.size === 12 && seen.sino.size === 13, 'questions stay in range, native has no zero, no immediate repeats, every number comes up');
	assert(G.numberWord('native', 3) === G.NUMBER_WORDS.native[3] && G.numberWord('native', 0) === '공' && G.numberWord('sino', 0) === '영' && G.numberWord('sino', 12) === '십이', 'a tapped number is spoken in the question\'s system; native zero is 공');
	assert(G.numberQuestion('native', () => 0.999).n === 12 && G.numberQuestion('sino', () => 0).n === 0, 'range ends are reachable');
}
{ // reload safety: the progress mirror, the session snapshot
	const S = require('../fc2/store.js');
	const mk = (score, tier, lc, ls) => ({ score, tier, lastCorrect: lc, lastSeen: ls });
	const db = new Map([[1, mk(2, 0, 100, 100)], [2, mk(3, 1, 500, 500)]]);
	const mirror = { 1: [3, 0, 200, 200], 2: [0, 0, 500, 500], 3: [1, 0, 50, 60], 9: [1, 0, 1, 1] };
	const m = S.mergeProg(db, mirror, id => id !== 9);
	assert(m.prog.get(1).score === 3 && m.prog.get(2).score === 3 && m.prog.get(2).tier === 1, 'the mirror wins a unit only when strictly newer (equal stamps keep the database copy)');
	assert(m.prog.get(3).score === 1 && !m.prog.has(9) && m.healed.sort().join() === '1,3', 'units missing from the database come back from the mirror; unknown ids are ignored; healed lists what to rewrite');
	assert(JSON.stringify(S.packProg(new Map([[5, mk(1, 2, 3, 4)]]))) === '{"5":[1,2,3,4]}', 'progress packs compactly');
	const sess = { n: 4, combo: 7, round: { n: 4, coins: 9 }, due: new Map([[3, 8]]), last: 3 };
	const back = S.unpackSession(JSON.parse(JSON.stringify(S.packSession(sess, 1000))), 1100, 3600);
	assert(back.combo === 7 && back.n === 4 && back.round.coins === 9 && back.due.get(3) === 8 && back.last === 3, 'the session (combo, round, learning queue) survives a reload');
	assert(S.unpackSession(S.packSession(sess, 1000), 1000 + 3601, 3600) === null && S.unpackSession(null, 1, 1) === null, 'a stale or missing session is dropped');
}
{ // a database record damaged by the old bulk-save bug (only lastSeen kept) must not beat the progress copy at equal timestamps
	const S = require('../fc2/store.js');
	const db = new Map([[3, { score: 0, tier: 0, lastCorrect: 0, lastSeen: 500 }]]), mirror = { 3: [6, 2, 400, 500] };
	assert(S.mergeProg(db, mirror).prog.get(3).score === 0, 'with equal timestamps the database copy still wins by default (spreadsheet edits stay)');
	const healed = S.mergeProg(db, mirror, () => true, new Set([3]));
	assert(healed.prog.get(3).score === 6 && healed.prog.get(3).tier === 2 && healed.healed.includes(3), 'a damaged database record (missing progress columns) is healed from the progress copy');
}
{ // recovery helpers: stats, best-of merge, rolling snapshots that keep the richest copy
	const S = require('../fc2/store.js');
	const rich = { 1: [5, 2, 100, 100], 2: [3, 1, 90, 90], 3: [1, 0, 80, 80], 4: [0, 0, 0, 0] };
	const st = S.progStats(rich);
	assert(st.units === 4 && st.scored === 3 && st.established === 2 && st.stars === 3 && st.latest === 100, 'progStats counts scored, established and starred units');
	const cur = new Map([[1, { score: 0, tier: 0, lastCorrect: 0, lastSeen: 0 }], [5, { score: 4, tier: 1, lastCorrect: 50, lastSeen: 50 }]]);
	const b = S.newestOf(cur, { 1: [5, 2, 100, 100], 5: [2, 0, 10, 10], 9: [1, 0, 1, 1] }, id => id !== 9);
	assert(b.prog.get(1).score === 5 && b.prog.get(1).tier === 2 && b.prog.get(5).score === 4 && !b.prog.has(9) && b.changed.join() === '1', 'newestOf restores lost units, leaves newer ones alone, and skips invalid ids');
	// The 2026-12-29 report: a restore put old high scores (and old dates) back over newer, lower ones.
	const now = 1e6, day = 86400, old = new Map(), ids = Array.from({ length: 40 }, (_, i) => i + 1);
	for (const i of ids) old.set(i, { score: 4, tier: 1, lastCorrect: now - 10 * day, lastSeen: now - 10 * day });
	const snap = S.packProg(old), cur2 = new Map(old), stat = G.classify(cur2, ids, now);
	for (const i of ids.slice(0, 20)) cur2.set(i, G.answer(cur2.get(i), 0, i % 2 ? 2 : -2, now, stat.get(i)).unit);
	const back = S.newestOf(cur2, snap);
	assert(back.changed.length === 0 && JSON.stringify([...back.prog]) === JSON.stringify([...cur2]), 'restoring an old copy with higher scores changes no unit answered since, right or wrong');
	const wiped = new Map(ids.map(i => [i, { score: 0, tier: 0, lastCorrect: 0, lastSeen: now }]));
	assert(S.newestOf(wiped, snap).changed.length === 40, 'a wiped unit that was only shown again still gets its progress back');
	assert(S.newestOf(new Map(Object.entries(S.agePacked(snap, 3600)).map(([k, a]) => [Number(k), { score: a[0], tier: a[1], lastCorrect: a[2], lastSeen: a[3] }])), S.agePacked(snap, 3600)).changed.length === 0, '"Mature all" ages snapshots like the game, so they do not look newer');
	const g = (answers, level, xp, owned, coins) => ({ totals: { answers }, level, xp, owned, coins, cos: { owned: ['a' + answers], theme: 't' + answers } });
	const m1 = S.mergeGame(g(90, 150, 5, [1, 2, 3], 7), g(50, 148, 900, [1, 4], 99)), m2 = S.mergeGame(g(0, 1, 0, [1], 0), g(50, 148, 900, [1, 4], 99));
	assert(m1.level === 150 && m1.xp === 5 && m1.coins === 7 && m1.owned.join() === '1,2,3,4' && m1.cos.theme === 't90' && m1.cos.owned.length === 2, 'restoring an older game keeps the level and coins, and adds unlocks');
	assert(m2.level === 148 && m2.coins === 99 && m2.owned.join() === '1,4', 'restoring over a wiped game brings the game back');
	assert(S.unpackRepair(S.packRepair({ units: { 3: [1, 0, 5, 5] }, owned: [3], level: 9 })).units[3][0] === 1 && S.unpackRepair('{"app":"kongbuhey-fc2"}') === null && S.unpackRepair('x') === null, 'a repair text is told apart from a backup');
	let snaps = S.addSnapshot([], rich, 1000);
	assert(snaps.length === 1 && S.addSnapshot(snaps, rich, 1000 + 60).length === 1, 'a snapshot is skipped when the last one is recent or identical');
	snaps = S.addSnapshot(snaps, { 1: [1, 0, 5, 5] }, 1000 + 3600);
	for (let i = 0; i < 10; i++) snaps = S.addSnapshot(snaps, { 1: [0, 0, i, i], [i + 10]: [0, 0, 0, 0] }, 5000 + i * 3600);
	assert(snaps.length <= 6 && snaps.some(x => S.progStats(x.packed).scored === 3), 'the richest snapshot survives a run of poorer ones');
	assert(S.addSnapshot(snaps, {}, 999999999).length === snaps.length, 'an empty progress is never snapshotted');
}
{ // merged duplicate units (aliases, tools/merge_units.js) hand their saved state to the canonical unit
	const S = require('../fc2/store.js');
	const mk = (score, tier, lc, ls) => ({ score, tier, lastCorrect: lc, lastSeen: ls });
	const alias = new Map([[10, 1], [11, 2], [12, 3]]);
	const f = S.foldAliases({
		prog: new Map([[1, mk(1, 0, 50, 50)], [10, mk(4, 2, 40, 40)], [2, mk(5, 3, 90, 90)], [11, mk(1, 0, 99, 99)], [12, mk(2, 0, 7, 7)]]),
		mirror: { 10: [4, 2, 40, 40], 2: [5, 3, 90, 90], 11: [1, 0, 99, 99] },
		owned: [10, 1, 5, 11, 2, 12], notes: { 10: 'a', 1: 'b', 12: 'c' }
	}, alias);
	assert(f.prog.get(1).tier === 2 && f.prog.get(2).tier === 3 && f.prog.get(3).score === 2 && ![10, 11, 12].some(id => f.prog.has(id)), 'an alias\'s progress moves to its canonical unit only when more advanced (tier, then score), and never stays under the alias id');
	assert(f.moved.sort().join() === '1,3' && f.mirror[1][1] === 2 && f.mirror[2][1] === 3 && !(10 in f.mirror) && !(11 in f.mirror), 'moved lists canonical units to re-save; the localStorage mirror folds the same way');
	assert(f.owned.join() === '1,5,2,3' && f.notes[1] === 'b\n\na' && f.notes[3] === 'c' && !('10' in f.notes), 'owned units map to canonical ids without repeats; notes are carried over');
	assert(S.foldAliases({ prog: new Map([[1, mk(1, 0, 1, 1)]]), owned: [1] }, new Map()).owned.join() === '1', 'no aliases: state passes through');
}
{ // the verified-sentence "time to use it" queue
	const Q = require('../fc2/queue.js'), ids = ['a', 'b', 'c', 'd'];
	assert(Q.normalize([], ids).join() === 'a,b,c,d' && Q.normalize(undefined, ids).join() === 'a,b,c,d', 'an empty queue holds every id in the given order');
	assert(Q.normalize(['c', 'a'], ids).join() === 'b,d,c,a', 'ids never used are ahead of used ones; used ones keep their order');
	assert(Q.normalize(['c', 'x', 'c', 'a'], ids).join() === 'b,d,c,a', 'unknown and repeated ids are dropped');
	assert(Q.toBack([], ids, 'a').join() === 'b,c,d,a' && Q.toBack(['b', 'a'], ids, 'b').join() === 'c,d,a,b', 'a used id moves to the back; used again, it goes behind the others');
	assert(Q.toFront(['c', 'a'], ids, 'a').join() === 'a,b,d,c' && Q.toFront([], ids, 'd').join() === 'd,a,b,c', 'move to front puts the id ahead of never-used ids too');
	assert(Q.moveNear([], ids, 'd', 'b').join() === 'a,d,b,c' && Q.moveNear([], ids, 'a', 'c', true).join() === 'b,c,a,d' && Q.moveNear([], ids, 'a', 'a').join() === 'a,b,c,d' && Q.moveNear([], ids, 'a', 'zz').join() === 'a,b,c,d', 'moveNear places before/after a reference and ignores bad input');
	assert(Q.toBack([], ids, 'zz').join() === 'a,b,c,d' && Q.rankMap(['b'], ids).get('b') === 3 && Q.rankMap(['b'], ids).get('a') === 0, 'unknown ids change nothing; rankMap gives positions');
}
{ // fc2/index.html loads the same engine scripts as flashcards/index.html
	const srcs = dir => [...fs.readFileSync(path.join(__dirname, '..', dir, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"/g)].map(m => m[1].replace(/\?.*$/, ""));
	// data/study_groups.js is fc2's own data (the Study tab), not engine: the old flashcards page has no use for it
	const eng = l => l.filter(s => (s.startsWith('../data/') || s.startsWith('../korean/')) && s !== '../data/study_groups.js');
	const mine = srcs('fc2');
	assert(JSON.stringify(eng(mine)) === JSON.stringify(eng(srcs('flashcards'))), 'fc2/index.html loads the same data/ and korean/ scripts as flashcards/index.html');
}

// Backup format (Menu > Backup / restore) lives in store.js; tools/save_inspect.js reads saves with the same functions.
{
	const St = require('../fc2/store.js');
	const game = { ...G.blankGame(1000), owned: [5, 7], coins: 42 };
	const prog = new Map([[5, { score: 3, tier: 1, lastCorrect: 900, lastSeen: 950 }], [7, { score: 1, tier: 0, lastCorrect: 0, lastSeen: 10 }], [9, { score: 9, tier: 2, lastCorrect: 1, lastSeen: 1 }]]);
	const text = St.packBackup({ game, opts: { onlyOwned: true }, prog, notes: { 5: 'n' } });
	const back = St.unpackBackup(text);
	assert(back.game.coins === 42 && back.opts.onlyOwned === true && back.notes[5] === 'n', 'backup round trip keeps game, opts and notes');
	assert(back.prog.size === 2 && back.prog.get(5).lastSeen === 950 && !back.prog.has(9), 'backup holds the progress of owned units only');
	let threw = false; try { St.unpackBackup('{"app":"other"}'); } catch (_) { threw = true; }
	assert(threw, 'unpackBackup rejects a file that is not an fc2 backup');
	assert(St.unpackBackup({ app: 'kongbuhey-fc2', game: {}, flags: [1] }).flags.length === 1, 'older backups with flags still unpack');
}
// Sentence options (app.js genOptions and tools/save_inspect.js gen share G.sentenceOptions)
{
	const prog = new Map([[1, { score: 9, tier: 2, lastCorrect: 100, lastSeen: 100 }], [2, { score: 0, tier: 0, lastCorrect: 0, lastSeen: 0 }]]);
	const o = G.sentenceOptions({ owned: [1, 2], opts: { onlyOwned: true }, unitOf: id => prog.get(id) || G.blankUnit(), now: 100, queue: ['t1'], idOf: u => u.id, random: () => 0.5 });
	assert(o.onlyFromSet && o.allowedUnitIds.has(2) && o.queueOrder[0] === 't1' && o.seedOffset === 498, 'sentenceOptions: unlocked-only set, queue order, seed');
	assert(o.slotBias.reject({ id: 1 }) === true && o.slotBias.reject({ id: 2 }) === false, 'sentenceOptions: slot bias redraws the stronger unit, keeps the weaker');
	assert(!G.sentenceOptions({ owned: [], opts: {}, unitOf: () => null, now: 0, queue: null, idOf: u => u }).onlyFromSet, 'sentenceOptions: onlyOwned off -> no set filter');
}

// Recently used units and always-unlocked core units
{
	assert(G.pushRecent([1, 2, 3], [2, 4], 3).join() === '3,2,4', 'pushRecent moves re-used ids to the end and keeps the newest');
	assert(G.contentUnitIds([{ unitsUsed: [{ unitId: 5, kind: 'noun' }, { unitId: 49, kind: 'grammar' }] }]).join() === '5', 'contentUnitIds skips grammar');
	const prog = new Map([[1, { score: 0, tier: 0, lastCorrect: 0, lastSeen: 0 }], [2, { score: 0, tier: 0, lastCorrect: 0, lastSeen: 0 }]]);
	const o = G.sentenceOptions({ owned: [1, 2], opts: {}, unitOf: id => prog.get(id), now: 0, queue: null, idOf: u => u.id, recent: [1, 2], targetId: 2 });
	assert(o.slotBias.reject({ id: 1 }) === true && o.slotBias.reject({ id: 2 }) === false, 'a recently used unit is redrawn, except the card\'s own unit');
	const g = { owned: [7] };
	assert(G.ensureUnlocked(g, [7, 49]) === true && g.owned.join() === '7,49' && G.ensureUnlocked(g, [49]) === false, 'ensureUnlocked adds missing core units once');
	const { KR_EN_languageUnits: UNITS, DATA_SCHEMA: DS } = require('../data/data.js');
	const core = UNITS.filter(u => u && u[DS.SemanticData] && u[DS.SemanticData].alwaysUnlocked).map(u => u[DS.Korean]);
	assert(core.length === 5 && core.every(k => /^(~아요|~습니다|은 \/ 는|이 \/ 가|을 \/ 를)/.test(k)), `core always-unlocked units are ~아요, ~습니다, 은/는, 이/가, 을/를 (${core.join(', ')})`);
}

// Personal names (Menu > Names): course names switchable, custom names as runtime units; 씨 uses names only
{
	const nm = G.normalizeNames({ off: ['3', 3, 'x'], custom: [{ ko: ' 민지 ', en: 'Minji' }, { ko: '민지', en: 'dup' }, { ko: '', en: 'x' }] });
	assert(nm.off.join() === '3' && nm.custom.length === 1 && nm.custom[0].ko === '민지', 'normalizeNames trims, drops empty and duplicate names');
	const data = require('../data/data.js'), DS = data.DATA_SCHEMA, UNITS = data.KR_EN_languageUnits;
	const korean = require('../korean/index.js'), { generateSentencesForUnit } = require('../shared/sentence_adapter.js');
	const ssi = UNITS.find(u => u && u[DS.PartofSpeech] === 'Grammar' && data.hasTag(u, 'proper_noun') && data.hasTag(u, 'honorific'));
	const row = G.customNameRow({ ko: '민지', en: 'Minji' }, DS);
	data.addLearningUnit(row);
	const customId = row[DS.Id];
	const ph = UNITS.filter(u => G.isPlaceholderRow(u, DS)), row0 = (ko, pos) => { const u = []; u[DS.Korean] = ko; u[DS.PartofSpeech] = pos; return u; };
	assert(ph.length >= 7 && UNITS.every(u => !u || !String(u[DS.Korean]).includes('표현') || ph.includes(u)), `every course unit containing 표현 is a placeholder (${ph.length})`);
	assert(!G.isPlaceholderRow(row0('표현하다', 'Verb'), DS) && G.isPlaceholderRow(row0('장소 표현', 'Grammar'), DS), 'a real word such as 표현하다 would stay a unit');
	const Rp = require('../fc2/report.js');
	assert(JSON.stringify(Rp.exampleOf({ ko: '비밀', enNatural: 'secret', verifiedTemplateId: 'vs_1', isVerifiedStructure: true, eojeols: [{ segments: [{ unitId: 5 }, { unitId: null }, { unitId: 5 }] }] })) === '{"vt":"vs_1","units":"5"}'
		&& Rp.exampleOf({ ko: '가요', en: 'go', eojeols: [] }).ko === '가요', 'reports: a textbook example is sent as ids only, a generated one as text');
	assert(customId === UNITS.length - 1 && G.isNameRow(row, DS) && row[DS.Source] === G.CUSTOM_NAME_SOURCE, 'a custom name becomes a runtime unit tagged name + person');
	const nameRows = UNITS.filter(u => G.isNameRow(u, DS));
	const lesson = UNITS.filter(u => u && u[DS.Source] === 'SUOBI01' && !G.isNameRow(u, DS)).map(u => u[DS.Id]);   // verbs etc. to build with
	const opts = (names) => G.sentenceOptions({ owned: [ssi[DS.Id], ...lesson], opts: { onlyOwned: true }, unitOf: () => G.blankUnit(), now: 0, queue: null, idOf: u => u[DS.Id], names, targetId: ssi[DS.Id] });
	const gen = (names) => { const out = []; for (let s = 1; s <= 6; s++) { korean.setRandomSeed(s); out.push(...generateSentencesForUnit(ssi[DS.Id], 3, { ...opts(names), seedOffset: s, useAstOnly: true }).map(x => x.ko)); } return out; };
	const none = gen(null);
	assert(!none.some(ko => / 씨/.test(ko)), `no unlocked or listed name -> no 씨 sentence from a non-name (${none.slice(0, 2).join(' / ') || 'none'})`);
	const onlyMine = G.nameUse(nameRows, { off: nameRows.filter(u => u[DS.Id] !== customId).map(u => u[DS.Id]) }, DS);
	const mine = gen(onlyMine);
	assert(mine.length > 0 && mine.every(ko => ko.includes('민지 씨')), `with only a custom name on the list, 씨 attaches to it (${mine.slice(0, 2).join(' / ')})`);
}

{
	let x = 7; const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
	const a = G.shuffle([1, 2, 3, 4, 5, 6], rnd);
	x = 7; const b = G.shuffle([1, 2, 3, 4, 5, 6], rnd);
	assert(a.join() === b.join() && a.slice().sort().join() === '1,2,3,4,5,6', 'shuffle is a permutation fixed by the random (no random sort comparator, which differs between Node versions)');
}

// ---------- inventory slots ----------
{
	const g = G.blankGame(0);
	assert(G.slotsOf(g).length === 0, 'level 1: no inventory slots');
	g.level = 5;
	assert(G.slotsOf(g).length === 4 && G.slotsOf(g).every(x => x.kind === null), 'one empty slot per level above 1 (old saves grow their slots on read)');
	g.level = 3; assert(G.slotsOf(g).length === 4, 'slots never shrink');
	assert(G.specialize(g, 0, 'retired') && !G.specialize(g, 1, 'retired') && !G.specialize(g, 0, 'spotlight'), 'one retired shelf; a specialized slot keeps its job');
	assert(G.specialize(g, 1, 'spotlight') && G.specialize(g, 2, 'name') && G.specialize(g, 3, 'freeze') && !G.specialize(g, 9, 'audio') && !G.specialize(g, 1, 'nope'), 'specialize only empty, existing slots with a known kind');
	g.owned = [10, 11];
	assert(!G.setSlotUnit(g, 1, 99) && G.setSlotUnit(g, 1, 10) && G.slotUnits(g, 'spotlight')[0] === 10, 'a unit slot takes an unlocked unit only');
	assert(!G.retire(g, 11, { tier: 1 }) && G.retire(g, 10, { tier: 2 }) && G.retiredIds(g).has(10) && G.slotUnits(g, 'spotlight').length === 0, 'retire needs the shelf and ★★; a retired unit leaves the other slots');
	assert(G.unretire(g, 10) && !G.retiredIds(g).has(10), 'a retired unit can return to the cards');
	assert(G.setSlotText(g, 2, '  하루카 ', 'Haruka') && G.slotTexts(g, 'name')[0].text === '하루카' && G.slotTexts(g, 'name')[0].en === 'Haruka', 'name slot: Korean and English, trimmed');
	g.coins = 1000; const c1 = G.unspecCost(g), paid = G.unspecialize(g, 1);
	assert(paid === c1 && g.slots[1].kind === null && g.coins === 1000 - c1 && G.unspecCost(g) > c1, 'unspecialize empties a slot for coins, dearer each time');
	assert(G.unspecialize(G.blankGame(0), 0) === 0, 'nothing to unspecialize without slots');
	// streak freeze: covers missed days with ready slots, then recharges for a week
	g.streak = { day: '2026-11-20', n: 5 };
	assert(G.touchStreak(g, '2026-11-22', '2026-11-21') === 'frozen' && g.streak.n === 6 && g.slots[3].used === '2026-11-22', 'one missed day is covered by a ready freeze slot');
	g.streak = { day: '2026-11-23', n: 6 };
	assert(G.touchStreak(g, '2026-11-25', '2026-11-24') === 'reset' && g.streak.n === 1, 'a used freeze slot recharges before it covers again');
	g.streak = { day: '2026-11-30', n: 2 };
	assert(G.touchStreak(g, '2026-12-2', '2026-12-1') === 'frozen', 'a freeze slot is ready again a week later (month boundary)');
	g.streak = { day: '2026-12-10', n: 2 };
	assert(G.touchStreak(g, '2026-12-14', '2026-12-13') === 'reset', 'more missed days than ready freeze slots: the streak resets');
	// spotlight: a spotlighted unit comes up about every SPOTLIGHT_EVERY cards
	const f = G.blankGame(0); f.level = 2; f.owned = [1, 2, 3]; G.specialize(f, 0, 'spotlight'); G.setSlotUnit(f, 0, 3);
	const st = new Map([[1, 'growing'], [2, 'growing'], [3, 'growing']]), ses = { n: 0, due: new Map(), last: null, front: [] }, seen = [];
	for (let i = 0; i < 18; i++) { const p = G.nextCard(f, new Map(), st, ses); seen.push(p.id); ses.last = p.id; ses.n++; }
	assert(seen.filter(x => x === 3).length >= 3 && seen[0] === 3, `a spotlighted unit comes up every ${G.T.SPOTLIGHT_EVERY} cards (${seen.join(',')})`);
	const old = G.blankGame(0); old.level = 2; old.slots = [{ kind: 'focus', id: 3 }];   // a save from before the Focus -> Spotlight rename
	assert(G.slotsOf(old)[0].kind === 'spotlight' && G.slotUnits(old, 'spotlight')[0] === 3, "an old 'focus' slot reads as 'spotlight' and keeps its unit");
	// name address: only questions, requests and polite endings
	assert(G.addressable('어디 가요?') && G.addressable('같이 갑시다.') && G.addressable('저는 학생입니다.') && G.addressable('앉으십시오.') && G.addressable('뭐 먹어?'), 'addressable: questions, polite and request endings');
	assert(!G.addressable('민수가 갔어.') && !G.addressable('밥을 먹는다.') && !G.addressable('민수야, 가자.'), 'not addressable: plain statements, or a sentence that already addresses someone');
	const a = G.addressSentence({ ko: '어디 가요?', en: 'Where are you going?', enNatural: 'Where are you going?', enLiteral: 'where go?', eojeols: [{ segments: [{ textKo: '어디', unitId: 5 }] }] }, '하루카', 23, 'Haruka');
	assert(a.ko === '하루카 씨, 어디 가요?' && a.enNatural === 'Haruka, where are you going?' && a.address === '하루카' && a.eojeols.length === 3 && a.eojeols[1].segments[0].unitId === 23, 'addressSentence: "Name 씨, ..." in Korean, English and the rendered eojeols');
	assert(G.addressSentence({ ko: '가요?', en: "I'm going?" }, '민지').en === "민지, I'm going?", 'addressSentence keeps "I" capitalized');
}
{ // telemetry (fc2/telemetry.js): the agent-log line shape, ids and codes only, REST submit with an injected fetch
	const Tel = require('../fc2/telemetry.js'), at = Date.UTC(2026, 11, 10, 9, 0, 0);
	const ln = Tel.line(at, 'an', Tel.sessionId(at), { u: 12, m: 'l', v: -1, ms: 2300, rv: '', ls: undefined, ok: true, x: 'a\tb=c' });
	assert(ln === `2026-12-10T09:00:00.000Z\tan\t${Tel.sessionId(at)}\tu=12\tm=l\tv=-1\tms=2300\tok=1\tx=a b c`, `telemetry line: ISO time, code, session, key=value; empty values left out, booleans 1/0, tabs and = cleaned (${ln})`);
	const p = Tel.parseLine(ln);
	assert(p.code === 'an' && p.f.u === '12' && p.f.ok === '1' && Tel.parseLine('# header') === null, 'telemetry parseLine reads it back');
	assert(Object.keys(Tel.CODES).every(k => /^[a-z]{2}$/.test(k)), 'telemetry codes are two letters');
	const lines = []; for (let i = 0; i < 7; i++) Tel.push(lines, String(i), 5);
	assert(lines.join() === '2,3,4,5,6', 'telemetry push keeps the newest max lines');
	assert(/^# fc2 telemetry v1\tdevice=d1/.test(Tel.fileText(['x'], { d: 'd1', at })), 'telemetry file starts with a header line');
	let sent = null;
	const okFetch = async (url, init) => { sent = { url, body: JSON.parse(init.body), method: init.method }; return { ok: true, status: 200, json: async () => ({ name: '-Nabc' }) }; };
	Tel.submit(okFetch, [ln], { d: 'd1', b: 'b1', at }).then(r => {
		assert(r.ok && r.key === '-Nabc' && sent.method === 'POST' && sent.url === `${Tel.DB_URL}/fc2.json` && sent.body.tsv === ln && sent.body.n === 1 && sent.body.d === 'd1', 'telemetry submit: one POST to <db>/fc2.json with the records as tsv');
		return Tel.submit(async () => ({ ok: false, status: 401 }), [ln]);
	}).then(r => {
		assert(!r.ok && /401.*permission/.test(r.error), 'telemetry submit: a refused write says why');
		return Tel.submit(async () => { throw new Error('offline'); }, [ln]);
	}).then(r => {
		assert(!r.ok && r.error === 'offline', 'telemetry submit never rejects: a network error comes back as { ok: false }');
		return Tel.submit(null, [ln]);
	}).then(r => { assert(!r.ok, 'telemetry submit without fetch fails cleanly'); return cloudSaveChecks(); })
		.then(() => { console.log(`\nfc2 game rules: ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); });
}
/** Cloud save (fc2/cloudsave.js): slot id and owner key, the PUT body, refusals. Runs after the telemetry checks. */
function cloudSaveChecks() {
	const C = require('../fc2/cloudsave.js'), at = Date.UTC(2026, 11, 11, 9, 0, 0);
	let seed = 7;
	const rnd = n => Array.from({ length: n }, () => (seed = (seed * 131 + 17) % 251));
	const id = C.newId(at, rnd), key = C.newKey(rnd);
	assert(C.ID_RE.test(id) && id.startsWith(at.toString(36).slice(-8)) && id.length === 10, `cloud id: the clock in base 36 + 2 random characters (${id})`);
	assert(/^[a-z0-9]{24}$/.test(key) && key !== C.newKey(rnd), 'cloud key: 24 random base-36 characters, a new one each time');
	assert(C.cleanName('  Mike\tV.\n ') === 'Mike V.' && C.cleanName('x'.repeat(99)).length === C.NAME_MAX && C.cleanName(null) === '', 'cloud name: one trimmed line, capped');
	const p = C.payload({ id, key, name: '' }, '{"v":1}', { b: 'b1', at, lv: 3, ow: 40 });
	assert(p.key === key && p.data === '{"v":1}' && p.lv === 3 && p.ow === 40 && !('name' in p) && p.at === new Date(at).toISOString(), 'cloud payload: key, data, level, unlocked; no name when none was typed');
	let sent = null;
	const okFetch = async (url, init) => { sent = { url, method: init.method, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({}) }; };
	return C.upload(okFetch, { id, key, name: 'Mike' }, 'DATA', { b: 'b1', at }).then(r => {
		assert(r.ok && r.id === id && sent.method === 'PUT' && sent.url === `${C.DB_URL}/saves/${id}.json` && sent.body.name === 'Mike' && sent.body.data === 'DATA', 'cloud upload: one PUT to <db>/saves/<id>.json that replaces the slot');
		return C.upload(okFetch, { id, key }, 'DATA', {}, { path: 'saves_dbg' });
	}).then(r => {
		assert(r.ok && sent.url.endsWith(`/saves_dbg/${id}.json`), 'cloud upload: a ?debug page writes saves_dbg/');
		return C.upload(async () => ({ ok: false, status: 401 }), { id, key }, 'DATA');
	}).then(r => {
		assert(!r.ok && r.status === 401 && /another key/.test(r.error), 'cloud upload: a refused write (other key or no rules) says why');
		return C.upload(okFetch, { id: 'BAD/../x', key }, 'DATA');
	}).then(r => {
		assert(!r.ok && /no valid cloud id/.test(r.error), 'cloud upload refuses an id that is not a plain slot name (no path tricks)');
		return C.upload(async () => { throw new Error('offline'); }, { id, key }, 'DATA');
	}).then(r => assert(!r.ok && r.error === 'offline', 'cloud upload never rejects'));
}
// (the telemetry block above prints the result and exits once its async submit and cloud save checks are done)
