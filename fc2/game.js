/**
 * fc2/game.js - pure game rules for the fc2 study game (no DOM, no storage). Browser global (window.FC2Game) or CommonJS.
 *
 * Every unit carries the four spreadsheet values: score (RecognitionScore), tier (index into LongTermRecognition),
 * lastCorrect / lastSeen (unix seconds). Everything else is derived from them and the clock:
 *   new       owned, never answered
 *   learning  score < ESTABLISHED: recycles inside the session a few cards later, no time gate
 *   growing   established and inside its interval: produces idle currency
 *   ripe      interval elapsed: a harvest (the spaced-repetition review) pays out and counts toward the next tier
 *   wilted    WILT_AFTER intervals elapsed: produces nothing; failing its review can cost a tier (capped, see classify)
 *   dormant   wilted beyond WILT_CAP: same as wilted, but without the tier risk
 * RecognitionScore decays one point per extra interval while a unit waits (derived, applied when it is next answered);
 * LongTermRecognition is durable and gives back up to 2 points per tier on a correct recovery.
 * Coins are paid per attempt and never depend on which self-score was picked.
 *
 * Trials: the harvest that would promote a unit is an objective question instead of a self-scored card (isTrial /
 * answerTrial). Passing promotes and pays PROMOTE_PAY; failing sends the unit back to learning and the trial returns
 * the next time it is ripe. Trial type by tier: Korean -> meaning, listening -> meaning, meaning -> Korean.
 * Daily quests (ensureQuests / questEvent / claimQuest) and ascension (seals: permanent coin bonus bought with stars).
 */
(function() {
'use strict';

const HOUR = 3600;
const T = {
	MIN_SCORE: -6, MAX_SCORE: 10, ESTABLISHED: 3,
	TIERS: ['unknown', 'recognized', 'definitionKnown', 'knownByDefinition'],
	INTERVAL: [4 * HOUR, 20 * HOUR, 72 * HOUR, 168 * HOUR],
	HARVESTS_TO_PROMOTE: [1, 2, 3],
	WILT_AFTER: 3, WILT_CAP: 20,
	IDLE_RATE: [2, 5, 12, 30],            // coins per hour while growing, by tier
	HARVEST_PAY: [8, 16, 32, 64], LEARN_PAY: 2, PRACTICE_PAY: 1, PROMOTE_PAY: [40, 100, 250],   // PROMOTE_PAY by the tier left behind
	TRIAL_TYPES: ['meaning', 'listen', 'recall'], TRIAL_CHOICES: [4, 6, 6],
	XP: { answer: 5, harvest: 10, establish: 15, promote: 40 },
	LEARN_GAP: { '-2': 3, '-1': 5, 0: 8, 1: 12, 2: 20 },   // cards until a learning card returns
	RAISE_COST: 100,                      // coins to raise a negative score by 1 (FC2Core.raiseScore)
	PULL_SIZE: 5, PULL_BASE: 40, PULL_STEP: 10, PULL_WINDOW: 8,
	ROUND: 10, SWIFT_SEC: 6, SWIFT_BONUS: 0.2, COMBO_STEP: 0.02, COMBO_CAP: 25,
	CRIT_BASE: 0.05, CRIT_MULT: 3, STREAK_STEP: 0.05, STREAK_CAP: 10, OFFLINE_CAP_H: 8,
	LEVEL_BASE: 40, LEVEL_STEP: 20, LEVEL_COINS: 10,
	SEAL_MIN: 10, SEAL_BONUS: 0.02, QUEST_XP: 20, QUEST_BONUS: 100,
	QUESTS: {
		answers: { name: 'Answer {n} cards', n: [30, 60, 100], coins: [40, 80, 140] },
		established: { name: 'Establish {n} units', n: [3, 6, 10], coins: [40, 80, 140] },
		rounds: { name: 'Finish {n} rounds', n: [2, 4, 8], coins: [30, 60, 120] },
		combo: { name: 'Reach a x{n} combo', n: [10, 20, 25], coins: [30, 60, 100], max: true },
		harvests: { name: 'Harvest {n} ripe units', n: [5, 12, 25], coins: [50, 100, 180], needsRipe: true },
		trials: { name: 'Pass {n} trials', n: [1, 3, 6], coins: [60, 120, 220], needsRipe: true }
	},
	UPGRADES: {
		yield: { name: 'Sharper sickle', desc: '+10% harvest pay', per: 0.1, base: 60, growth: 1.6, max: 20 },
		rate: { name: 'Busy hive', desc: '+15% idle income', per: 0.15, base: 80, growth: 1.6, max: 20 },
		cap: { name: 'Bigger store', desc: '+2h offline storage', per: 2, base: 100, growth: 1.8, max: 8 },
		luck: { name: 'Lucky charm', desc: '+2% critical harvest', per: 0.02, base: 120, growth: 1.7, max: 10 },
		combo: { name: 'Long breath', desc: '+5 combo cap', per: 5, base: 150, growth: 1.9, max: 5 },
		pull: { name: 'Wider net', desc: '+1 unit per pull', per: 1, base: 200, growth: 2.2, max: 5 }
		// (the "Bigger nursery" upgrade and the nursery cap on pulls were removed 2026-12-01: the class sets the pace, not the game;
		// old saves may still carry up.nursery, which nothing reads)
	},
	// Inventory slots: one per level above 1. An empty slot is specialized once (for good); the Shop's Unspecialize resets one for coins.
	SLOT_KINDS: {
		retired: { icon: '🗄', name: 'Retired shelf', desc: 'Units with ★★ or more that you know well enough: they leave the card queue and their recognition never drops. Holds any number.' },
		spotlight: { icon: '🎯', name: 'Spotlight', desc: 'One unit that comes up more often (about every 6 cards).' },
		audio: { icon: '🔊', name: 'Audio test', desc: 'One unit whose card is always a listening test: you hear it, then flip.' },
		sparkle: { icon: '✨', name: 'Sparkle hint', desc: 'One unit: when it is the right answer in a quiz, that answer sparkles.' },
		name: { icon: '🙋', name: 'Name', desc: 'A name you type. Now and then an example starts "Name 씨, ..." (only questions, requests and polite sentences).' },
		victory: { icon: '🏆', name: 'Victory card', desc: 'A message (HTML allowed) shown when you have cleared every due card.' },
		freeze: { icon: '🧊', name: 'Streak freeze', desc: 'Covers one missed day of your streak, then recharges for a week.' }
	},
	// Exam readiness (Study tab; G.readiness): a unit below ESTABLISHED (after decay) counts up to READY_LEARN_MAX, an established one
	// READY_BASE plus the rest by tier (each tier is a passed objective trial). New (core) units make READY_CORE_SHARE of the score and
	// review units the rest, however many of each (chapter 10: 56 new, 398 review), so the chapter's own material always counts.
	READY_LEARN_MAX: 0.3, READY_BASE: 0.5, READY_CORE_SHARE: 0.5, READY_WEAKEST: 5,
	// "Weakest" chips also weigh the unit's right/wrong tally (g.tally): rank = readiness + TALLY_WEIGHT * (accuracy - 0.5), where
	// accuracy = (right + 1) / (right + wrong + 2), so a unit with no answers yet is neutral and a few misses pull it up the list.
	TALLY_WEIGHT: 0.5,
	RETIRE_TIER: 2, STUDY_DONE_SCORE: 5, SPOTLIGHT_EVERY: 6, REVIEW_EVERY: 4, STUDY_WINDOW: 4, STUDY_SHARE: 2, FREEZE_RECHARGE_DAYS: 7, ADDRESS_CHANCE: 0.35, UNSPEC_BASE: 150, UNSPEC_GROWTH: 1.6, SLOT_TEXT_MAX: 2000
};

const clamp = (n, lo = T.MIN_SCORE, hi = T.MAX_SCORE) => Math.max(lo, Math.min(hi, n));
const tierIndex = name => Math.max(0, T.TIERS.indexOf(name));
const blankUnit = () => ({ score: 0, tier: 0, lastCorrect: 0, lastSeen: 0 });
const blankGame = now => ({
	v: 1, games: {}, coins: 0, xp: 0, level: 1, owned: [], h: {}, up: {}, pulls: 0, lastCollect: now,
	streak: { day: '', n: 0 }, cos: { owned: ['midnight', 'sparks'], theme: 'midnight', particle: 'sparks' },
	totals: { answers: 0, harvests: 0, rounds: 0, earned: 0, trials: 0 }, seals: 0, starsBanked: 0, ascensions: 0, quests: null, vq: [], slots: [], unspec: 0
});

const NUMBER_COST = 10;
const NUMBER_WORDS = {
	native: ['', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열하나', '열둘'],
	sino: ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구', '십', '십일', '십이']
};
/** What the board says for a tapped button: the system of the question asked. Native Korean has no zero, so 공 stands in. */
function numberWord(sys, n) { return sys === 'native' ? (n === 0 ? '공' : NUMBER_WORDS.native[n]) : NUMBER_WORDS.sino[n]; }
/** One number sound-board question. mode: 'both' | 'native' | 'sino'. Native Korean has no zero, so native draws 1-12. */
function numberQuestion(mode, rnd, prev) {
	const sys = mode === 'native' || mode === 'sino' ? mode : (rnd() < 0.5 ? 'native' : 'sino');
	const lo = sys === 'native' ? 1 : 0;
	let n;
	do { n = lo + Math.floor(rnd() * (13 - lo)); } while (prev && prev.sys === sys && prev.n === n);
	return { sys, n, ko: NUMBER_WORDS[sys][n] };
}

function status(u, now) {
	if (!u.lastSeen && !u.lastCorrect && !u.score) return 'new';
	if (u.score < T.ESTABLISHED) return 'learning';
	const el = now - u.lastCorrect, I = T.INTERVAL[u.tier];
	if (el < I) return 'growing';
	return el < I * T.WILT_AFTER ? 'ripe' : 'wilted';
}

/** Points RecognitionScore has lost to waiting (0 until a full interval past ripe). */
function decay(u, now) {
	if (u.score < T.ESTABLISHED) return 0;
	const I = T.INTERVAL[u.tier];
	return Math.max(0, Math.floor((now - u.lastCorrect - I) / I));
}
const effectiveScore = (u, now) => clamp(u.score - decay(u, now));
/** 0..1 progress of a growing unit toward ripe. */
const ripeness = (u, now) => u.score < T.ESTABLISHED ? 0 : Math.max(0, Math.min(1, (now - u.lastCorrect) / T.INTERVAL[u.tier]));

/** When a growing unit turns ripe (seconds): the moment it joins the due count. */
const ripeAt = u => u.lastCorrect + T.INTERVAL[u.tier];

/** units: Map id -> unit. Returns Map id -> status, with wilted units past WILT_CAP (oldest first keep the risk) marked dormant. */
function classify(units, ownedIds, now) {
	const out = new Map(), wilted = [];
	for (const id of ownedIds) {
		const u = units.get(id) || blankUnit(), s = status(u, now);
		out.set(id, s);
		if (s === 'wilted') wilted.push([id, u.lastCorrect]);
	}
	wilted.sort((a, b) => a[1] - b[1]).slice(T.WILT_CAP).forEach(([id]) => out.set(id, 'dormant'));
	return out;
}

/**
 * Apply a self-score v (-2..+2). st is the unit's status from classify(). h = harvests banked toward the next tier.
 * Returns { unit, h, ev } where ev = { kind: learn|harvest|practice, established, harvested, promoted, demoted, lapsed, recovered }.
 */
function answer(u, h, v, now, st) {
	const r = { ...u, lastSeen: now };
	const ev = { kind: 'learn', established: false, harvested: false, promoted: false, demoted: false, lapsed: false, recovered: 0 };
	if (st === 'new' || st === 'learning') {
		r.score = clamp(u.score + v);
		if (v > 0) r.lastCorrect = now;
		ev.established = r.score >= T.ESTABLISHED;
		return { unit: r, h, ev };
	}
	if (st === 'growing') { // early review: only an honest miss changes anything
		ev.kind = 'practice';
		if (v < 0) { r.score = T.ESTABLISHED + v; h = 0; ev.lapsed = true; }
		return { unit: r, h, ev };
	}
	ev.kind = 'harvest';
	const d = decay(u, now);
	if (v > 0) {
		ev.recovered = Math.min(d, 2 * u.tier);
		r.score = clamp(Math.max(0, u.score - d + ev.recovered + v));   // right after a long wait: starts over at 0 at worst, never below
		r.lastCorrect = now;
		if (r.score >= T.ESTABLISHED) {
			ev.harvested = true;
			h += 1;
			if (u.tier < T.TIERS.length - 1 && h >= T.HARVESTS_TO_PROMOTE[u.tier]) { r.tier = u.tier + 1; h = 0; ev.promoted = true; }
		} else ev.lapsed = true; // faded too far: correct, but it has to be re-established
		return { unit: r, h, ev };
	}
	r.score = clamp(Math.min(u.score - d + v, T.ESTABLISHED - 1));
	ev.lapsed = true;
	if (v < 0 && st === 'wilted' && u.tier > 0) { r.tier = u.tier - 1; ev.demoted = true; }
	return { unit: r, h: 0, ev };
}

/** True when this review is the one that would promote the unit: it is asked as an objective trial. */
function isTrial(u, h, st) {
	return (st === 'ripe' || st === 'wilted' || st === 'dormant') && u.tier < T.TIERS.length - 1 && h >= T.HARVESTS_TO_PROMOTE[u.tier] - 1;
}

/** Objective result of a trial. Pass: promoted (score at least ESTABLISHED). Fail: back to learning, trial returns when next ripe. */
function answerTrial(u, h, pass, now, st) {
	const r = { ...u, lastSeen: now }, d = decay(u, now);
	const ev = { kind: 'trial', established: false, harvested: false, promoted: false, demoted: false, lapsed: false, recovered: 0 };
	if (pass) {
		ev.recovered = Math.min(d, 2 * u.tier);
		r.score = clamp(Math.max(T.ESTABLISHED, u.score - d + ev.recovered + 1));
		r.lastCorrect = now; r.tier = u.tier + 1;
		ev.harvested = ev.promoted = true;
		return { unit: r, h: 0, ev };
	}
	r.score = T.ESTABLISHED - 1;
	ev.lapsed = true;
	if (st === 'wilted' && u.tier > 0) { r.tier = u.tier - 1; ev.demoted = true; return { unit: r, h: 0, ev }; }
	return { unit: r, h: T.HARVESTS_TO_PROMOTE[u.tier] - 1, ev };
}

const upLevel = (g, key) => (g.up && g.up[key]) || 0;
const upCost = (g, key) => { const s = T.UPGRADES[key]; return Math.round(s.base * Math.pow(s.growth, upLevel(g, key))); };
const comboCap = g => T.COMBO_CAP + upLevel(g, 'combo') * T.UPGRADES.combo.per;
const critChance = g => T.CRIT_BASE + upLevel(g, 'luck') * T.UPGRADES.luck.per;
const pullSize = g => T.PULL_SIZE + upLevel(g, 'pull');
const pullCost = g => g.pulls === 0 ? 0 : T.PULL_BASE + T.PULL_STEP * (g.pulls - 1);
const offlineCapH = g => T.OFFLINE_CAP_H + upLevel(g, 'cap') * T.UPGRADES.cap.per;
const streakMult = g => 1 + Math.min(Math.max(0, g.streak.n - 1), T.STREAK_CAP) * T.STREAK_STEP;
const xpToNext = level => T.LEVEL_BASE + T.LEVEL_STEP * level;
const sealMult = g => 1 + (g.seals || 0) * T.SEAL_BONUS;
const totalStars = (g, units) => g.owned.reduce((n, id) => n + ((units.get(id) || {}).tier || 0), 0);
const sealsAvailable = (g, units) => Math.max(0, totalStars(g, units) - (g.starsBanked || 0));
/** Ascend: bank new stars as seals (permanent coin bonus); coins and upgrades reset. Returns seals gained (0 = not enough). */
function ascend(g, units) {
	const n = sealsAvailable(g, units);
	if (n < T.SEAL_MIN) return 0;
	g.seals = (g.seals || 0) + n; g.starsBanked = totalStars(g, units); g.ascensions = (g.ascensions || 0) + 1;
	g.coins = 0; g.up = {};
	return n;
}

/** Coins for one attempt. tier = the unit's tier before the answer. m = { combo, swift, crit }. */
function payout(g, ev, tier, m) {
	const reap = ev.kind === 'harvest' || ev.kind === 'trial';
	const base = reap ? T.HARVEST_PAY[tier] + (ev.kind === 'trial' && ev.promoted ? T.PROMOTE_PAY[tier] : 0) : (ev.kind === 'practice' ? T.PRACTICE_PAY : T.LEARN_PAY);
	let mult = sealMult(g) * streakMult(g) * (1 + Math.min(m.combo, comboCap(g)) * T.COMBO_STEP);
	if (reap) mult *= (1 + upLevel(g, 'yield') * T.UPGRADES.yield.per) * (m.crit ? T.CRIT_MULT : 1);
	if (m.swift) mult *= 1 + T.SWIFT_BONUS;
	return Math.max(1, Math.round(base * mult));
}
const xpFor = ev => T.XP.answer + (ev.harvested ? T.XP.harvest : 0) + (ev.established ? T.XP.establish : 0) + (ev.promoted ? T.XP.promote : 0);

/** Adds xp, returns the number of levels gained (g is mutated). */
function addXp(g, xp) {
	g.xp += xp;
	let ups = 0;
	while (g.xp >= xpToNext(g.level)) { g.xp -= xpToNext(g.level); g.level++; ups++; g.coins += T.LEVEL_COINS * g.level; }
	return ups;
}

/** Idle coins produced by growing units since g.lastCollect (each unit stops when it turns ripe; capped by offline storage). */
function idleEarned(g, units, now) {
	const end = Math.min(now, g.lastCollect + offlineCapH(g) * HOUR);
	let sum = 0;
	for (const id of g.owned) {
		const u = units.get(id);
		if (!u || u.score < T.ESTABLISHED || !u.lastCorrect) continue;
		const a = Math.max(g.lastCollect, u.lastCorrect), b = Math.min(end, u.lastCorrect + T.INTERVAL[u.tier]);
		if (b > a) sum += T.IDLE_RATE[u.tier] * (b - a) / HOUR;
	}
	return Math.floor(sum * (1 + upLevel(g, 'rate') * T.UPGRADES.rate.per) * sealMult(g));
}
function idleRate(g, units, now) {
	let r = 0;
	for (const id of g.owned) { const u = units.get(id); if (u && status(u, now) === 'growing') r += T.IDLE_RATE[u.tier]; }
	return r * (1 + upLevel(g, 'rate') * T.UPGRADES.rate.per) * sealMult(g);
}

/** Day streak: call on the first answer of a session. dayKey = local YYYY-MM-DD, prevKey = the day before. Returns 'kept'|'same'|'reset'. */
function touchStreak(g, dayKey, prevKey) {
	if (g.streak.day === dayKey) return 'same';
	let kept = g.streak.day === prevKey, frozen = false;
	if (!kept && g.streak.day && g.streak.n > 0) {   // streak freeze slots cover the missed days, one ready slot per day
		const missed = dayDiff(g.streak.day, dayKey) - 1, ready = slotsOf(g).filter(x => x.kind === 'freeze' && freezeReady(x, dayKey));
		if (missed > 0 && missed <= ready.length) { ready.slice(0, missed).forEach(x => { x.used = dayKey; }); kept = frozen = true; }
	}
	g.streak = { day: dayKey, n: kept ? g.streak.n + 1 : 1 };
	return frozen ? 'frozen' : kept ? 'kept' : 'reset';
}

// ---------- inventory slots ----------
/** Day keys are "Y-M-D" (clock.day); whole days from a to b. */
function dayDiff(a, b) { const t = k => { const [y, m, d] = String(k).split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((t(b) - t(a)) / 864e5); }
const freezeReady = (slot, dayKey) => !slot.used || dayDiff(slot.used, dayKey) >= T.FREEZE_RECHARGE_DAYS;
const slotCount = g => Math.max(0, (g.level || 1) - 1);
/** g.slots, grown to one slot per level above 1 (never shrinks). Every reader goes through this, so old saves need no migration. */
function slotsOf(g) {
	if (!Array.isArray(g.slots)) g.slots = [];
	for (const x of g.slots) if (x && x.kind === 'focus') x.kind = 'spotlight';   // renamed 2026-12-01 (Focus -> Spotlight): saves keep 'focus' until read
	while (g.slots.length < slotCount(g)) g.slots.push({ kind: null });
	return g.slots;
}
const UNIT_KINDS = ['spotlight', 'audio', 'sparkle'], TEXT_KINDS = ['name', 'victory'];
/** Specialize empty slot i. One retired shelf only (it holds any number of units). Returns false when not allowed. */
function specialize(g, i, kind) {
	const slots = slotsOf(g), slot = slots[i];
	if (!slot || slot.kind || !T.SLOT_KINDS[kind]) return false;
	if (kind === 'retired' && slots.some(x => x.kind === 'retired')) return false;
	slots[i] = kind === 'retired' ? { kind, ids: [] } : UNIT_KINDS.includes(kind) ? { kind, id: null } : TEXT_KINDS.includes(kind) ? { kind, text: '' } : { kind, used: '' };
	return true;
}
/** Put unit id into unit slot i (null empties it). */
function setSlotUnit(g, i, id) {
	const slot = slotsOf(g)[i];
	if (!slot || !UNIT_KINDS.includes(slot.kind) || (id !== null && !g.owned.includes(id))) return false;
	slot.id = id; return true;
}
/** Text slot i: a name (text = Korean, en = how the English says it) or a victory message. */
function setSlotText(g, i, text, en = '') {
	const slot = slotsOf(g)[i];
	if (!slot || !TEXT_KINDS.includes(slot.kind)) return false;
	slot.text = String(text || '').trim().slice(0, slot.kind === 'name' ? 12 : T.SLOT_TEXT_MAX);
	if (slot.kind === 'name') slot.en = String(en || '').trim().slice(0, 30) || slot.text;
	return true;
}
const shelf = g => slotsOf(g).find(x => x.kind === 'retired') || null;
const retiredIds = g => new Set((shelf(g) || { ids: [] }).ids);
const canRetire = (g, u) => Boolean(shelf(g)) && (u ? u.tier || 0 : 0) >= T.RETIRE_TIER;
function retire(g, id, u) {
	const sh = shelf(g);
	if (!sh || !g.owned.includes(id) || !canRetire(g, u) || sh.ids.includes(id)) return false;
	sh.ids.push(id);
	for (const x of slotsOf(g)) if (UNIT_KINDS.includes(x.kind) && x.id === id) x.id = null;   // a retired unit leaves the other slots
	return true;
}
function unretire(g, id) { const sh = shelf(g); if (!sh || !sh.ids.includes(id)) return false; sh.ids = sh.ids.filter(x => x !== id); return true; }
const slotUnits = (g, kind) => slotsOf(g).filter(x => x.kind === kind && typeof x.id === 'number').map(x => x.id);
const slotTexts = (g, kind) => slotsOf(g).filter(x => x.kind === kind && x.text);
const unspecCost = g => Math.round(T.UNSPEC_BASE * Math.pow(T.UNSPEC_GROWTH, g.unspec || 0));
/** The Shop entry: reset specialized slot i to empty for coins (a retired shelf returns its units to the queue). */
function unspecialize(g, i) {
	const slot = slotsOf(g)[i], cost = unspecCost(g);
	if (!slot || !slot.kind || g.coins < cost) return 0;
	g.coins -= cost; g.unspec = (g.unspec || 0) + 1; g.slots[i] = { kind: null };
	return cost;
}
/**
 * A sentence a person can be addressed in: a question, or a polite (-요, -ㅂ/습니다) or request (-세요, -십시오, -ㅂ시다) ending.
 * "하루카 씨, 민수가 갔어" would be odd; "하루카 씨, 어디 가요?" is fine. Plain-speech statements and sentences that already address
 * someone (a vocative -아/-야 or 씨 before a comma) are skipped.
 */
function addressable(ko) {
	const t = String(ko || '').trim();
	if (!t || /,/.test(t)) return false;
	if (/\?$/.test(t)) return true;
	return /(요|니다|시오|시다)[.!]?$/.test(t);
}
/** The sentence with "Name 씨, " in front: Korean, English and the eojeols the card renders (씨 linked to its unit when given). */
function addressSentence(s, name, ssiId = null, nameEn = name) {
	const lower = en => String(en || '').replace(/^(\S+)/, w => (w === 'I' || /^I'/.test(w) || /[A-Z].*[A-Z]/.test(w) ? w : w.charAt(0).toLowerCase() + w.slice(1)));
	const pre = en => en ? `${nameEn}, ${lower(en)}` : en;
	const ejs = [{ segments: [{ textKo: name, textEn: nameEn, unitId: null }] }, { segments: [{ textKo: '씨', textEn: '(Mr./Ms.)', unitId: ssiId }, { textKo: ',', textEn: '', unitId: null }] }];
	return { ...s, ko: `${name} 씨, ${s.ko}`, en: pre(s.en), enNatural: pre(s.enNatural), enLiteral: pre(s.enLiteral), eojeols: [...ejs, ...(s.eojeols || [])], address: name };
}

// ---------- daily quests ----------
function hash(str) { let h = 2166136261; for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; }
/** Three quests per local day, the same all day. canReap = some unit is established (so harvest / trial quests are possible). */
function ensureQuests(g, dayKey, canReap) {
	if (g.quests && g.quests.day === dayKey) return false;
	const size = g.level < 5 ? 0 : g.level < 15 ? 1 : 2;
	const keys = Object.keys(T.QUESTS).filter(k => canReap || !T.QUESTS[k].needsRipe);
	let seed = hash(dayKey);
	const list = [];
	while (list.length < 3 && keys.length) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		const k = keys.splice(seed % keys.length, 1)[0], q = T.QUESTS[k];
		list.push({ k, need: q.n[size], have: 0, coins: q.coins[size], claimed: false });
	}
	g.quests = { day: dayKey, list, bonus: false };
	return true;
}
/** ev: { answers, established, rounds, harvests, trials, combo } increments (combo is a high-water mark). */
function questEvent(g, ev) {
	if (!g.quests) return;
	for (const q of g.quests.list) q.have = Math.min(q.need, T.QUESTS[q.k].max ? Math.max(q.have, ev[q.k] || 0) : q.have + (ev[q.k] || 0));
}
/** Claim quest i (or the all-done bonus with i = -1). Returns coins paid (0 = not claimable). Levels gained are in g.lastLevelUps. */
function claimQuest(g, i) {
	const qs = g.quests;
	g.lastLevelUps = 0;
	if (!qs) return 0;
	let coins = 0;
	if (i === -1) {
		if (qs.bonus || !qs.list.every(q => q.claimed)) return 0;
		qs.bonus = true; coins = T.QUEST_BONUS + 10 * g.level;
	} else {
		const q = qs.list[i];
		if (!q || q.claimed || q.have < q.need) return 0;
		q.claimed = true; coins = q.coins;
	}
	coins = Math.round(coins * sealMult(g));
	g.coins += coins; g.totals.earned += coins;
	g.lastLevelUps = addXp(g, T.QUEST_XP);
	return coins;
}

/**
 * Pack order: this semester's class packs first (numeric), then study texts, then everything else in data order.
 * A "pack" is a unit's Source: where the unit entered data.js. It is NOT a book chapter or lesson (a chapter's sentences use units
 * from many Sources). For "the units of a chapter or text" use study groups (studyGroups, data/study_groups.js).
 */
function packRank(source) {
	const s = String(source), m = /(\d+)/.exec(s), n = m ? Number(m[1]) : 0;
	if (s.startsWith('class')) return n;
	if (s.startsWith('studytext')) return 1e6 + n;
	return 2e6 + (s.startsWith('SUOBI') ? n : 1e5);
}
const rarity = priority => priority >= 5 ? 3 : priority >= 4 ? 2 : priority >= 3 ? 1 : 0; // PriorityScore 5 / 4 / 3 / lower

/**
 * Choose the next units to unlock. cands: [{ id, pack, priority }] not yet owned. Works through packs in packRank order
 * (or `pack` first when given); inside a pack, lowest PriorityScore (easiest: 0.5 ultra-simple .. 5 niche) then lowest id, picking randomly within a small window.
 */
/** Shop "From" value for the Examples Critical Path (verified_sentence_generator.examplesCriticalPath); not a Source name. */
const EXAMPLES_PACK = '@examples';
/** Shop "From" value (simulator "pull book"): units of the study group not unlocked yet, then course order. */
const BOOK_PACK = '@book';

/**
 * Book sources: ingested course text (vs_tune ingest --pairs), one entry per template source in the order the sources were added
 * (templates are appended, so the last source is the newest chapter). units = every unit the source's templates use (slot words and
 * grammar). Templates whose id is not vs_<source>_<n> (the original study texts) and open-licensed sources are not book sources.
 * templates: [{ id, source, slots: [{ originalUnitId }], grammarUnitIds }]; isOpen(source) -> true for tatoeba/minimal.
 */
function bookSources(templates, isOpen = () => false) {
	const bySource = new Map();
	for (const t of templates || []) {
		const src = t && t.source;
		if (!src || isOpen(src) || !String(t.id).startsWith(`vs_${src}_`)) continue;
		if (!bySource.has(src)) bySource.set(src, { id: src, templates: 0, units: new Set() });
		const e = bySource.get(src);
		e.templates++;
		for (const sl of t.slots || []) if (typeof sl.originalUnitId === 'number') e.units.add(sl.originalUnitId);
		for (const g of t.grammarUnitIds || []) e.units.add(g);
	}
	return [...bySource.values()];
}

/**
 * A unit's Korean as the player sees and hears it: without an English parenthetical, the sense label that tells homonyms apart in
 * data.js ("에 (location)" -> "에", "-겠다 (intention)" -> "-겠다"). Korean parentheticals stay ("-(으)로"). The label stays in the
 * data because code and tests find units by it; on a card it would give the meaning away, and speech would read it aloud.
 */
/**
 * Comparison key for "is this the same answer?": every parenthetical removed (English sense labels and Korean optional parts alike:
 * "에 (location)" and "-(으)로 (means)" -> "에", "-로"), spaces collapsed, lower case. Falls back to the plain lower-cased text
 * when nothing is left.
 */
function textKey(t) {
	const raw = String(t == null ? '' : t), k = raw.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
	return k || raw.trim().toLowerCase();
}
function shownKo(ko) { return String(ko == null ? '' : ko).replace(/\s*\([^)]*[A-Za-z][^)]*\)/g, '').trim(); }

/**
 * Study groups (Study tab): the hand-made groups of data/study_groups.js merged with the book sources found in the verified
 * templates (bookSources). A group = { id, title, core: Set (units new in it), units: Set (every unit: core, review list and the
 * units its templates use) }. Membership never comes from a unit's Source column (see data/study_groups.js). A book source with
 * no hand-made group becomes a group whose units are all core. Order: book sources in the order added (newest last), then groups
 * without templates.
 */
function studyGroups(defs, books) {
	const out = [], used = new Set();
	const make = (def, book) => {
		const core = new Set(def ? def.core || [] : book ? book.units : []), units = new Set([...core, ...(def && def.review || []), ...(book ? book.units : [])]);
		return { id: def ? def.id : book.id, title: (def && def.title) || (book && book.id), core, units };
	};
	// A group's templates may name several sources (a chapter in two books): the later ones add their units to the same group.
	const byDef = new Map();
	for (const b of books || []) {
		const def = (defs || []).find(d => [].concat(d.templates || []).includes(b.id));
		if (def && byDef.has(def)) { for (const u of b.units) byDef.get(def).units.add(u); continue; }
		if (def) used.add(def);
		const g = make(def, b);
		if (def) byDef.set(def, g);
		out.push(g);
	}
	for (const d of defs || []) if (!used.has(d)) out.push(make(d, null));
	return out;
}
/**
 * The selected study groups for opts.study: '' (or missing) = the newest group, 'off' = none, a group id (saves before 2026-12-05),
 * or an array of group ids (Study tab checkboxes; [] = none). Unknown ids are ignored.
 */
function studySelected(groups, sel) {
	if (!groups || !groups.length || sel === 'off') return [];
	if (Array.isArray(sel)) return groups.filter(g => sel.includes(g.id));
	const one = sel && groups.find(g => g.id === sel);
	return [one || groups[groups.length - 1]];
}
/**
 * The study set Play uses: the selected groups merged ({ id, title, core, units, groups }), or null when none is selected. A unit new
 * (core) in any selected group is core; every other unit of the selected groups is review. Several groups at once: exam review.
 */
function studySource(groups, sel) {
	const gs = studySelected(groups, sel);
	if (!gs.length) return null;
	const core = new Set(gs.flatMap(g => [...g.core])), units = new Set(gs.flatMap(g => [...g.units]));
	return { id: gs.map(g => g.id).join('+'), title: gs.map(g => g.title).join(' + '), core, units, groups: gs };
}
/** Options saved before 2026-12-01 call the study group "focus": read it as "study". Returns the options object. */
function migrateOpts(o) {
	if (o && o.focus !== undefined && o.study === undefined) o.study = o.focus;
	if (o) delete o.focus;
	return o;
}

function pickPull(cands, n, rng = Math.random, pack = null) {
	const sorted = cands.slice().sort((a, b) => ((a.pack === pack ? -1 : packRank(a.pack)) - (b.pack === pack ? -1 : packRank(b.pack)))
		|| (a.priority - b.priority) || (a.id - b.id));
	const out = [];
	while (out.length < n && sorted.length) {
		const first = sorted[0].pack;
		let w = 0;
		while (w < sorted.length && w < T.PULL_WINDOW && sorted[w].pack === first) w++;
		out.push(sorted.splice(Math.floor(rng() * w), 1)[0].id);
	}
	return out;
}

/**
 * A study unit is done (no longer jumps the queue). Core (new in the group): ★★ (T.RETIRE_TIER) or score T.STUDY_DONE_SCORE.
 * Review (expected to be known already, so moved along quickly): ★ or established (T.ESTABLISHED). u: progress or undefined.
 */
function studyDone(u, core = true) {
	if (!u) return false;
	return core ? (u.tier || 0) >= T.RETIRE_TIER || (u.score || 0) >= T.STUDY_DONE_SCORE : (u.tier || 0) >= 1 || (u.score || 0) >= T.ESTABLISHED;
}

/**
 * Exam readiness of one unit, 0..1, from its progress alone (it never changes progress). Recognition that waiting has worn below
 * ESTABLISHED (effectiveScore) counts as learning: 0..READY_LEARN_MAX. Established: READY_BASE, plus the rest in equal steps per tier,
 * since every tier is a passed objective trial (meaning, listening, recall); the top tier is 1. A retired unit (shelf) does not decay.
 */
function unitReadiness(u, now, retired = false) {
	if (!u || (!u.lastSeen && !u.lastCorrect && !u.score)) return 0;
	const s = retired ? clamp(u.score) : effectiveScore(u, now);
	if (s < T.ESTABLISHED) return T.READY_LEARN_MAX * Math.max(0, s) / T.ESTABLISHED;
	return T.READY_BASE + (1 - T.READY_BASE) * Math.min(u.tier || 0, T.TIERS.length - 1) / (T.TIERS.length - 1);
}
/**
 * Right/wrong tally per unit (g.tally: id -> [right, wrong]; absent in older saves). An answer counts as right when its self-score is
 * positive (or the trial / sentence quiz was passed), wrong when negative; "one more practice" (0) counts as neither.
 */
const tallyOf = (g, id) => { const t = g && g.tally && g.tally[id]; return t ? [t[0] || 0, t[1] || 0] : [0, 0]; };
function tallyAdd(g, id, v) {
	if (!v) return tallyOf(g, id);
	const t = tallyOf(g, id);
	t[v > 0 ? 0 : 1]++;
	g.tally = { ...g.tally, [id]: t };
	return t;
}
/** Accuracy with one imagined right and one wrong answer (Laplace), so no answers = 0.5 and one miss is not 0. */
const tallyAcc = t => { const r = t ? t[0] || 0 : 0, w = t ? t[1] || 0 : 0; return (r + 1) / (r + w + 2); };
/** Bonus Points (g.bonus: id -> n; absent in older saves): one per sentence quiz passed on the unit's card. Nothing spends them yet. */
const bonusOf = (g, id) => (g && g.bonus && g.bonus[id]) || 0;
const bonusTotal = g => Object.values((g && g.bonus) || {}).reduce((n, x) => n + (Number(x) || 0), 0);

/**
 * Exam readiness of a set of units (the Study tab's ticked groups, or one group). ids: the units to count; core: Set of core ids;
 * units: Map id -> progress; retired: Set of retired ids. Returns { pct (0..100: the mean unitReadiness of the core units weighted
 * READY_CORE_SHARE, of the review units the rest; one kind alone when the other is empty), n, established, tested (passed a trial: tier >= 1), unseen, weakest: up to READY_WEAKEST started ids, least ready
 * first }. Unseen units are counted (they lower pct) but are not "weakest": the Study list already shows them as new.
 * tally (optional, g.tally): id -> [right, wrong]; ranks the weakest by readiness and answer accuracy (T.TALLY_WEIGHT).
 */
function readiness(ids, core, units, now, retired = new Set(), tally = null) {
	const r = { pct: 0, n: 0, established: 0, tested: 0, unseen: 0, weakest: [] };
	const sum = [0, 0], cnt = [0, 0];   // [review, core]
	const started = [];
	for (const id of ids) {
		const u = units.get(id), x = unitReadiness(u, now, retired.has(id)), k = core && core.has(id) ? 1 : 0;
		r.n++; sum[k] += x; cnt[k]++;
		if (!u || (!u.lastSeen && !u.lastCorrect && !u.score)) { r.unseen++; continue; }
		if (x >= T.READY_BASE) r.established++;
		if ((u.tier || 0) >= 1) r.tested++;
		started.push([id, x]);
	}
	const mean = k => sum[k] / cnt[k], share = !cnt[1] ? 0 : !cnt[0] ? 1 : T.READY_CORE_SHARE;
	r.pct = r.n ? Math.round(100 * (share ? share * mean(1) : 0) + 100 * (share < 1 ? (1 - share) * mean(0) : 0)) : 0;
	const rank = ([id, x]) => tally ? x + T.TALLY_WEIGHT * (tallyAcc(tally[id]) - 0.5) : x;
	r.weakest = started.map(e => [e[0], rank(e)]).filter(([, x]) => x < 1).sort((a, b) => a[1] - b[1] || a[0] - b[0]).slice(0, T.READY_WEAKEST).map(([id]) => id);
	return r;
}

/** Book an answered card for the study guarantee: s.mix = which of the last cards were study units, s.studyKind = what the last one was. */
function noteStudyMix(s, inStudy, st) {
	s.mix = [...(s.mix || []), inStudy ? 1 : 0].slice(1 - T.STUDY_WINDOW);
	if (inStudy) s.studyKind = st === 'learning' ? 'learning' : 'review';
}
/** Is this study unit ready to be shown now? (A learning unit rests for its LEARN_GAP cards; a growing one is not due.) */
const studyReady = (id, st, s) => st.has(id) && st.get(id) !== 'growing' && (st.get(id) !== 'learning' || (s.due.get(id) || 0) <= s.n);
/**
 * The study guarantee: the study unit to show now if the last cards held too few of them, else null (also when none is ready).
 * At least `share` of any T.STUDY_WINDOW cards in a row are study units while one is ready. Learning and review/new cards take turns,
 * so neither pile can starve the other; within each, units not done yet go first (core, then review), then done ones that need work.
 */
function studyPick(g, units, st, s, study, share, not) {
	const mix = s.mix || [];
	if (!study || mix.reduce((n, x) => n + x, 0) >= share) return null;
	const rank = id => studyDone(units.get(id), study.core.has(id)) ? 2 : study.core.has(id) ? 0 : 1;
	const ORDER = { wilted: 0, ripe: 1, dormant: 2, new: 3 }, when = id => st.get(id) === 'learning' ? s.due.get(id) || 0 : (units.get(id) || {}).lastCorrect || 0;
	const ready = g.owned.filter(id => study.units.has(id) && not(id) && studyReady(id, st, s));
	const best = learning => ready.filter(id => (st.get(id) === 'learning') === learning)
		.sort((a, b) => rank(a) - rank(b) || (ORDER[st.get(a)] || 0) - (ORDER[st.get(b)] || 0) || when(a) - when(b))[0];
	const learningNext = s.studyKind !== 'learning', id = best(learningNext) ?? best(!learningNext);
	return id === undefined ? null : { id, mode: modeOf(st.get(id)), book: true };
}

/**
 * Next card for the session. st: Map id -> status (classify). s = { n: cards answered, due: Map id -> n at which a learning
 * card returns, last: id just shown, front: [ids queued by the player] }. Returns { id, mode } or null.
 */
function nextCard(g, units, st, s, study = null, share = T.STUDY_SHARE) {
	const not = id => id !== s.last || g.owned.length === 1;
	while (s.front && s.front.length) { const id = s.front.shift(); if (st.has(id)) return { id, mode: modeOf(st.get(id)) }; }
	const guaranteed = studyPick(g, units, st, s, study, share, not);
	if (guaranteed) return guaranteed;
	// Spotlight slots: a spotlighted unit comes up about every T.SPOTLIGHT_EVERY cards (the least recently seen one first).
	const spot = slotUnits(g, 'spotlight').filter(id => st.has(id) && not(id));
	if (spot.length && s.n - (s.spotAt === undefined ? -T.SPOTLIGHT_EVERY : s.spotAt) >= T.SPOTLIGHT_EVERY) {
		const id = spot.sort((a, b) => ((units.get(a) || {}).lastSeen || 0) - ((units.get(b) || {}).lastSeen || 0))[0];
		s.spotAt = s.n;
		return { id, mode: modeOf(st.get(id)), spotlight: true };
	}
	const by = (want, key, only = null) => g.owned.filter(id => want.includes(st.get(id)) && not(id) && (!only || only.has(id))).sort((a, b) => key(a) - key(b));
	const dueAt = id => s.due.has(id) ? s.due.get(id) : 0, lc = id => (units.get(id) || {}).lastCorrect || 0, ls = id => (units.get(id) || {}).lastSeen || 0;
	// Interleave: every T.REVIEW_EVERY cards a due review comes up even while learning cards wait. Without it, many units in learning (no
	// cap since 2026-12-01) keep a learning card always due and learned units wilt. Units outside the study groups go first: the study ones
	// have their own guarantee above. With a big study share few cards are left over, so reviews take every second one of those.
	// Dormant ones count too: older study units can fill all T.WILT_CAP wilted places.
	if (s.n - (s.reviewAt || 0) >= T.REVIEW_EVERY * (study && share >= T.STUDY_WINDOW - 1 ? 2 : 1)) {
		const inS = id => (study && study.units.has(id) ? 1 : 0), due = [...by(['wilted'], lc), ...by(['ripe'], lc), ...by(['dormant'], lc)].sort((a, b) => inS(a) - inS(b));
		if (due.length) { s.reviewAt = s.n; return { id: due[0], mode: 'harvest', interleaved: true }; }
	}
	const learning = by(['learning'], dueAt);
	if (learning.length && dueAt(learning[0]) <= s.n) {
		// A study unit's turn: the same turn-taking as in the guarantee, or relearned study units would fill every slot and the due ones wait.
		return (study && study.units.has(learning[0]) && studyPick(g, units, st, s, study, Infinity, not)) || { id: learning[0], mode: 'learn' };
	}
	// Study group (Study tab): core units, then review units, each due reviews first and then new ones, come before every other due
	// unit until studyDone. study = { core: Set, units: Set } (G.studyGroups) or null.
	const tiers = study ? [[...study.core].filter(id => !studyDone(units.get(id), true)), [...study.units].filter(id => !study.core.has(id) && !studyDone(units.get(id), false))] : [];
	for (const ids of tiers) {
		const only = new Set(ids);
		if (!only.size) continue;
		for (const group of [['wilted'], ['ripe'], ['dormant']]) { const l = by(group, lc, only); if (l.length) return { id: l[0], mode: 'harvest', book: true }; }
		const fresh = g.owned.filter(id => st.get(id) === 'new' && not(id) && only.has(id));
		if (fresh.length) return { id: fresh[0], mode: 'learn', book: true };
	}
	for (const group of [['wilted'], ['ripe'], ['dormant']]) { const l = by(group, lc); if (l.length) return { id: l[0], mode: 'harvest' }; }
	const fresh = g.owned.filter(id => st.get(id) === 'new' && not(id));
	if (fresh.length) return { id: fresh[0], mode: 'learn' };
	if (learning.length) return { id: learning[0], mode: 'learn' };
	const inStudy = id => (study && study.units.has(id) ? 0 : 1);
	const practice = by(['growing'], id => inStudy(id) * 1e12 + ls(id));
	return practice.length ? { id: practice[0], mode: 'practice' } : null;
}
/**
 * Fisher-Yates shuffle in place with the given random. Never sort with a random comparator (() => rnd() - 0.5): that comparator is
 * inconsistent, so the order depends on the engine's sort algorithm, and a seeded game then differs between Node versions (2026-11-26:
 * the fc2 trace passed on Node 22 and failed on Node 26).
 */
function shuffle(a, rnd = Math.random) {
	for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
	return a;
}

const modeOf = st => (st === 'new' || st === 'learning') ? 'learn' : (st === 'growing' ? 'practice' : 'harvest');

/**
 * Sentence-generation options for a card. app.js genOptions() uses this, and tools/save_inspect.js replays it on a save file, so the
 * two stay identical. onlyOwned -> sentences use unlocked units only. slotBias leans toward the units you know least: a slot filler
 * stronger than the owned average is redrawn up to twice. queue: the normalized "time to use it" template order, or null.
 */
function sentenceOptions({ owned, opts, unitOf, now, queue, idOf, random = Math.random, recent = [], targetId = null, names = null }) {
	const options = { seedOffset: Math.floor(random() * 997) };
	// names (nameUse): personal names on the Menu > Names list are always usable; names switched off are never used (except as the card).
	if (opts && opts.onlyOwned) { options.onlyFromSet = true; options.allowedUnitIds = new Set([...owned, ...(names ? names.usable : [])]); }
	if (names && names.off.size) options.excludeUnitIds = names.off;
	const strength = id => { const u = unitOf(id); return u ? effectiveScore(u, now) + u.tier : 0; };
	const mean = owned.length ? owned.reduce((n, id) => n + strength(id), 0) / owned.length : 0;
	if (queue) options.queueOrder = queue;
	// recent: content units of the last few cards' sentences (pushRecent). They are redrawn like strong units, so a small unlock set
	// does not repeat the same verb in every sentence. The card's own unit is never held back.
	const recentSet = new Set(recent);
	options.slotBias = { retries: 2, reject: unit => { const id = idOf(unit); return strength(id) > mean || (id !== targetId && recentSet.has(id)); } };
	return options;
}

// ---------- Personal names (Menu > Names): the hosts of 씨 and other name slots ----------
// A personal name is a unit tagged name + person (the generators use the same test). The player can switch data names off and add
// custom names; custom names become runtime units (Source CUSTOM_NAME_SOURCE) that are never pulled, owned or shown on the Map.
const CUSTOM_NAME_SOURCE = 'custom_name';
const tagSetHas = (t, x) => (t instanceof Set ? t.has(x) : Array.isArray(t) && t.includes(x));
function isNameRow(u, C) { return Boolean(u) && tagSetHas(u[C.SemanticTags], 'name') && tagSetHas(u[C.SemanticTags], 'person'); }
/**
 * Placeholder rows ("시간 표현", "횟수 표현", ...): headings for a grammar rule, not something to learn, so never pulled, shown or practised.
 * Only the course's Grammar rows: a real word such as 표현하다 "to express" stays a unit.
 */
function isPlaceholderRow(u, C) { return Boolean(u) && u[C.PartofSpeech] === 'Grammar' && String(u[C.Korean]).includes('표현'); }
/** opts.names -> { off: [ids], custom: [{ ko, en }] }, cleaned: trimmed, non-empty, short, no duplicate Korean. */
function normalizeNames(n) {
	const off = [...new Set(((n && n.off) || []).map(Number).filter(Number.isInteger))];
	const seen = new Set(), custom = [];
	for (const c of (n && n.custom) || []) {
		const ko = String((c && c.ko) || '').trim().slice(0, 12), en = String((c && c.en) || '').trim().slice(0, 30);
		if (!ko || !en || seen.has(ko)) continue;
		seen.add(ko); custom.push({ ko, en });
	}
	return { off, custom };
}
/** A unit row for a custom name, in data.js column order (C = DATA_SCHEMA). The Id is assigned by data.js addLearningUnit. */
function customNameRow({ ko, en }, C) {
	const row = new Array(Object.keys(C).filter(k => /^\d+$/.test(k)).length).fill('');
	row[C.Korean] = ko; row[C.English] = `${en} (name)`; row[C.PartofSpeech] = 'Noun';
	row[C.SemanticTags] = new Set(['name', 'person', 'proper_noun']); row[C.Disambiguation] = `${en} (your name)`;
	row[C.Source] = CUSTOM_NAME_SOURCE; row[C.PriorityScore] = 1; row[C.FormalityLevel] = 'Universal';
	row[C.SemanticData] = { domain: 'person', customName: true, en: { lit: en, nat: en, count: 'p' } };
	delete row[C.Id];
	return row;
}
/** { usable: ids of names that may be used, off: Set of ids that must not be } for the name units and opts.names. */
function nameUse(nameRows, namesOpt, C) {
	const off = new Set(normalizeNames(namesOpt).off);
	return { usable: nameRows.map(u => u[C.Id]).filter(id => !off.has(id)), off };
}

/** How many content units the "recently used" list keeps (about the last 3 cards of 3 sentences). */
const RECENT_KEEP = 24;
/** Append ids (most recent last), dropping older copies; keep the newest `keep`. */
function pushRecent(recent, ids, keep = RECENT_KEEP) {
	const add = [...new Set(ids)];
	return [...(recent || []).filter(x => !add.includes(x)), ...add].slice(-keep);
}
/** Content (non-grammar) unit ids used in generated sentences, from their unitsUsed lists. */
function contentUnitIds(sentences) {
	const out = [];
	for (const s of sentences || []) for (const u of (s && s.unitsUsed) || []) if (typeof u.unitId === 'number' && String(u.kind).toLowerCase() !== 'grammar') out.push(u.unitId);
	return out;
}
/** Units marked always unlocked (SemanticData.alwaysUnlocked in data.js) join game.owned. Returns true when something was added. */
function ensureUnlocked(g, ids) {
	const have = new Set(g.owned), add = ids.filter(id => !have.has(id));
	if (add.length) g.owned = [...g.owned, ...add];
	return add.length > 0;
}

const api = { noteStudyMix, studyReady, shuffle, slotsOf, specialize, setSlotUnit, setSlotText, retire, unretire, retiredIds, canRetire, slotUnits, slotTexts, unspecCost, unspecialize, addressable, addressSentence, dayDiff, freezeReady, sentenceOptions, EXAMPLES_PACK, BOOK_PACK, bookSources, shownKo, textKey, studyGroups, studySelected, studySource, migrateOpts, studyDone, unitReadiness, readiness, tallyOf, tallyAdd, tallyAcc, bonusOf, bonusTotal, CUSTOM_NAME_SOURCE, isNameRow, isPlaceholderRow, normalizeNames, customNameRow, nameUse, RECENT_KEEP, pushRecent, contentUnitIds, ensureUnlocked, NUMBER_COST, NUMBER_WORDS, numberWord, numberQuestion, T, HOUR, clamp, tierIndex, blankUnit, blankGame, status, decay, effectiveScore, ripeness, ripeAt, classify, answer, payout, xpFor, addXp, xpToNext,
	idleEarned, idleRate, touchStreak, isTrial, answerTrial, sealMult, totalStars, sealsAvailable, ascend, ensureQuests, questEvent, claimQuest, packRank, rarity, pickPull, nextCard, modeOf, upLevel, upCost, comboCap, critChance, pullSize, pullCost,
	offlineCapH, streakMult };
if (typeof window !== 'undefined') window.FC2Game = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
