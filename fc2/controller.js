/**
 * fc2/controller.js - the fc2 game state and flow without any DOM (browser global FC2Controller, or CommonJS for tools/fc2_sim.js).
 *
 * FC2Core owns the state (game, unit progress, session, current card, options, notes, recently used units) and the flow that changes
 * it. fc2/app.js is the view: it renders this state, turns taps into core actions and plays effects (sound, particles, banners) for
 * the events an action returns. tools/fc2_sim.js drives the same core headless, with a simulated clock and a seeded random.
 *
 * Everything environment-specific is injected (see the constructor): the clock, the random source, the sentence generator, whether
 * speech is available, and the persistence callbacks. Rules (scores, payouts, pulls, quests) stay in fc2/game.js.
 */
(function() {
'use strict';

const isNode = typeof module !== 'undefined' && module.exports;
const G = isNode ? require('./game.js') : window.FC2Game;
const Q = isNode ? require('./queue.js') : window.FC2Queue;
const R = isNode ? require('../flashcards/render.js') : window.FlashcardRender;
const T = G.T;
// telemetry.js is optional too (a stale cached page may lack it): without it nothing is recorded.
const Tel = isNode ? require('./telemetry.js') : window.FC2Telemetry;
// themes.js too: without it no card or chapter theme is shown or set.
const Themes = isNode ? require('./themes.js') : window.FC2Themes;
// store.js is optional in the browser (a stale cached page may lack it); backups need it.
const Store = () => {
	const S = isNode ? require('./store.js') : window.FC2Store;
	if (!S) throw new Error('backup needs store.js, which did not load: reload the page');
	return S;
};

/** Options of a new player (Menu > Options). */
const DEFAULT_OPTS = { reverse: false, reverseKnown: true, studyOnly: false, studyShare: T.STUDY_SHARE, raiseAsk: true, cardThemes: true, speak: 'front', count: 3, onlyOwned: true, v: 2, sound: true, haptics: true, audioTrials: true, names: { off: [], custom: [] } };

const defaultClock = () => {
	const clock = { sec: () => Math.floor(clock.ms() / 1000), ms: () => Date.now() };
	clock.day = (offset = 0) => { const d = new Date(clock.ms() + offset * 864e5); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
	return clock;
};

class FC2Core {
	/**
	 * env:
	 *   units      Map id -> unit row (playable units plus runtime custom names)
	 *   C          DATA_SCHEMA (column indexes)
	 *   clock      { sec(), ms(), day(offset) }            default: the real clock
	 *   random     () => [0, 1)                            default: Math.random
	 *   generate   (unitId, count, options) => sentences   the sentence adapter (shared/sentence_adapter.js generateSentencesForUnit)
	 *   templateIds () => verified template ids            for the "time to use it" queue; null disables the queue
	 *   canSpeak   () => boolean                           listening trials need speech synthesis
	 *   persist    { game(), unit(id), cell(id, col, value), tel() }   called after state changes (the app writes storage; the sim keeps memory);
 *                                                      tel() after a telemetry record was added to this.tel (optional)
	 *   onSentences (id, sentences) => void                 optional: the app prefetches quizzes for a card's examples
	 *   bookSources () => G.bookSources(templates)          optional: verified-template sources (book chapters)
	 *   studyGroups () => data/study_groups.js STUDY_GROUPS optional: hand-made study groups (Study tab)
	 */
	constructor(env) {
		this.env = env;
		this.units = env.units;
		this.C = env.C;
		this.clock = env.clock || defaultClock();
		this.rand = env.random || Math.random;
		this.persist = env.persist || { game() {}, unit() {}, cell() {} };
		this.nameRows = [...this.units.values()].filter(u => G.isNameRow(u, this.C));
		const ssi = [...this.units.values()].find(u => u[this.C.Korean] === '씨' && u[this.C.PartofSpeech] === 'Grammar');   // name slots: "Name 씨, ..."
		this.ssiId = ssi ? ssi[this.C.Id] : null;
		this.g = null;
		this.prog = new Map();   // id -> { score, tier, lastCorrect, lastSeen }
		this.notes = {};
		this.opts = {};
		this.card = null;
		this.review = null;   // line review (startReview): { ids, ok, back, title, at }
		this.recent = [];
		this.session = this.newSession();
		// Telemetry (fc2/telemetry.js): record lines of this page load, oldest first. The app loads stored ones in front and saves them.
		this.tel = [];
		this.sid = Tel ? Tel.sessionId(this.clock.ms()) : '-';
	}

	// ---------- telemetry (format and codes in fc2/telemetry.js; ids and codes only, never sentence text) ----------
	/** Add one record; returns the line (null without telemetry.js). */
	logEvent(code, fields = {}) {
		if (!Tel) return null;
		const text = Tel.line(this.clock.ms(), code, this.sid, fields);
		Tel.push(this.tel, text);
		if (this.persist.tel) this.persist.tel();
		return text;
	}
	/** The session-start record (the app calls it once the game is loaded). meta: { b build, d device }. */
	logSessionStart(meta = {}) {
		const ids = this.g ? this.studySelectedIds() : [];
		return this.logEvent('ss', { b: meta.b, d: meta.d, lv: this.g && this.g.level, ow: this.g && this.g.owned.length, st: ids.join(',') });
	}
	/** Records submitted (or saved to a file): drop the first n, keep any added since. */
	telSent(n) { this.tel.splice(0, n); if (this.persist.tel) this.persist.tel(); }

	// ---------- right/wrong tally and Bonus Points (rules in game.js) ----------
	tallyOf(id) { return G.tallyOf(this.g, id); }
	bonusOf(id) { return G.bonusOf(this.g, id); }
	bonusTotal() { return G.bonusTotal(this.g); }
	/** Card back "Clear": forget one unit's right/wrong tally (Bonus Points stay). Returns the tally it had. */
	clearTally(id) {
		const t = this.tallyOf(id);
		if (this.g.tally && this.g.tally[id]) { const next = { ...this.g.tally }; delete next[id]; this.g.tally = next; }
		this.logEvent('tc', { u: id, r: t[0], w: t[1] });
		this.persist.game();
		return t;
	}

	/** Can the open card's score be raised for coins? Only a negative score, and only until the card is answered. */
	canRaise() { const k = this.card; return Boolean(k && !k.done && this.unitOf(k.id).score < 0); }
	/**
	 * Pay T.RAISE_COST to add 1 to the open card's negative score, so the unit needs fewer right answers to leave the learning queue.
	 * Not an answer: the tally, streak, combo, quests, XP, timestamps and card order stay as they are.
	 * Returns { id, score, cost }, { blocked: 'coins' }, or null when there is nothing to raise.
	 */
	raiseScore() {
		if (!this.canRaise()) return null;
		const g = this.g, id = this.card.id, u = this.unitOf(id), cost = T.RAISE_COST;
		if (g.coins < cost) return { blocked: 'coins' };
		g.coins -= cost;
		this.prog.set(id, { ...u, score: u.score + 1 });
		this.logEvent('rs', { u: id, sc: u.score + 1 });
		this.persist.unit(id);
		this.persist.game();
		return { id, score: u.score + 1, cost };
	}

	// ---------- whole-state operations ----------
	/** A fresh game (coins, levels, unlocks, upgrades reset). Unit progress is kept unless keepProgress is false. */
	newGame(keepProgress = true) {
		const old = this.g;
		this.g = G.blankGame(this.clock.sec());
		if (!keepProgress) { this.prog = new Map(); this.notes = {}; } else if (old) {   // per-unit history stays with the unit progress
			if (old.tally) this.g.tally = old.tally;
			if (old.bonus) this.g.bonus = old.bonus;
			if (old.marks) this.g.marks = old.marks;   // shown again once their themes are bought again
			if (old.groupThemes) this.g.groupThemes = old.groupThemes;
		}
		this.session = this.newSession();
		this.card = null;
		this.review = null;
		this.ensureCoreUnlocked();
		this.persist.game();
	}

	/** Backup text (Menu > Backup / restore; format in fc2/store.js). */
	backupJson() {
		const prog = new Map(this.g.owned.map(id => [id, this.unitOf(id)]));
		return Store().packBackup({ game: this.g, opts: this.opts, prog, notes: this.notes });
	}

	/**
	 * Load a backup (text or parsed object) into this state, like the app's Restore: the game and options are replaced (missing fields
	 * from the defaults), unit progress and notes are merged in. Returns { ids, noteIds, flags } for the caller to persist.
	 */
	loadBackup(textOrObj) {
		const data = Store().unpackBackup(textOrObj);
		this.g = { ...G.blankGame(this.clock.sec()), ...data.game };
		this.opts = { ...DEFAULT_OPTS, ...G.migrateOpts({ ...data.opts }) };
		for (const [id, u] of data.prog) this.prog.set(id, u);
		for (const [k, text] of Object.entries(data.notes)) this.notes[k] = text;
		this.session = this.newSession();
		this.card = null;
		this.review = null;
		return { ids: [...data.prog.keys()], noteIds: Object.keys(data.notes).map(Number), flags: data.flags };
	}

	/**
	 * Bring back progress from another copy (Menu > Recover progress, or a repair text). Per unit the newest answer wins (store.js
	 * newestOf); level and unlocks never drop (mergeGame). from: { packed, game, owned, level, src }. Returns the ids that changed;
	 * the caller persists them.
	 */
	recoverProgress({ packed, game = null, owned = [], level = 0, src = '-' }) {
		const S = Store(), has = id => this.units.has(id), l0 = this.g.level, o0 = this.g.owned.length;
		const r = S.newestOf(this.prog, packed, has);
		this.prog = r.prog;
		if (game) {
			const blank = G.blankGame(this.clock.sec()), g = S.mergeGame(this.g, game);
			this.g = { ...blank, ...g, cos: { ...blank.cos, ...g.cos }, totals: { ...blank.totals, ...g.totals } };
		}
		if (level > this.g.level) { this.g.level = level; this.g.xp = 0; }
		G.ensureUnlocked(this.g, [...owned, ...r.changed.filter(id => this.unitOf(id).lastCorrect || this.unitOf(id).score)]);
		this.g.owned = [...new Set(this.g.owned)].filter(has);
		if (this.card && r.changed.includes(this.card.id)) this.card = null;   // its status was read from the old progress
		this.logEvent('rc', { s: src, n: r.changed.length, gm: game ? 1 : '', l0, lv: this.g.level, o0, ow: this.g.owned.length });
		return r.changed;
	}

	/** Leaving the Play screen ends the combo. */
	pauseSession() { this.session.combo = 0; }
	/** Show unit id next (Review now, or a tapped word in an example). first: ahead of anything already queued. */
	queueNext(id, first = false) {
		if (first) this.session.front.unshift(id);
		else if (!this.session.front.includes(id)) this.session.front.push(id);
	}

	newSession() { return { n: 0, due: new Map(), last: null, front: [], combo: 0, round: this.newRound() }; }
	newRound() { return { n: 0, coins: 0, xp: 0, est: 0, promo: 0, harvest: 0, lapsed: 0, trials: 0 }; }

	// ---------- reading state ----------
	unitOf(id) { return this.prog.get(id) || G.blankUnit(); }
	/** Status of every owned unit except those on the retired shelf (they never come up as cards). */
	classify() {
		const off = G.retiredIds(this.g), names = this.hiddenIds();
		return G.classify(this.prog, this.g.owned.filter(id => !off.has(id) && !names.has(id)), this.clock.sec());
	}
	/**
	 * Units that are never cards: people's names (G.isNameRow; used in example sentences) and grammar placeholders (G.isPlaceholderRow).
	 * Old saves may own some: they stay owned, unshown.
	 */
	hiddenIds() {
		if (!this._placeholders) this._placeholders = [...this.units.values()].filter(u => G.isPlaceholderRow(u, this.C)).map(u => u[this.C.Id]);
		return new Set([...(this.nameRows || []).map(u => u[this.C.Id]), ...this._placeholders]);
	}
	counts(st = this.classify()) { const c = { new: 0, learning: 0, growing: 0, ripe: 0, wilted: 0, dormant: 0 }; for (const s of st.values()) c[s]++; return c; }
	/** Units that can be pulled, owned and shown: everything except people's names (course and custom) and placeholders. */
	playableUnits() { return [...this.units.values()].filter(u => !G.isNameRow(u, this.C) && !G.isPlaceholderRow(u, this.C)); }
	/** Pull candidates; `pack` is the unit's Source (where it entered data.js), not a chapter: chapters are study groups (Study tab). */
	pullCandidates() {
		const C = this.C, owned = new Set(this.g.owned);
		return this.playableUnits().filter(u => !owned.has(u[C.Id])).map(u => ({ id: u[C.Id], pack: String(u[C.Source]), priority: Number(u[C.PriorityScore]) || 0 }));
	}

	/** Units marked SemanticData.alwaysUnlocked (core grammar such as ~아요, ~습니다, 은/는) are always unlocked. */
	ensureCoreUnlocked() {
		if (!this.g) return;
		const C = this.C;
		if (!this.coreIds) this.coreIds = [...this.units.values()].filter(u => u[C.SemanticData] && u[C.SemanticData].alwaysUnlocked).map(u => u[C.Id]);
		G.ensureUnlocked(this.g, this.coreIds);
		this.ensureStudyUnlocked();
	}

	markSeen(ids) {
		const t = this.clock.sec();
		for (const id of ids) if (this.units.has(id)) { this.prog.set(id, { ...this.unitOf(id), lastSeen: t }); this.persist.cell(id, 'TimeStampLastSeen', t); }
	}

	// ---------- study group (Study tab) ----------
	/** Book sources from the environment (G.bookSources over the templates), computed once: templates do not change at runtime. */
	bookSources() { if (this._books === undefined) this._books = this.env.bookSources ? this.env.bookSources() : []; return this._books; }
	/** Study groups (G.studyGroups: data/study_groups.js via env.studyGroups, merged with the book sources), computed once. */
	studyGroups() { if (this._groups === undefined) this._groups = G.studyGroups(this.env.studyGroups ? this.env.studyGroups() : [], this.bookSources()); return this._groups; }
	/** The study set ({ id, title, core, units, groups }: the selected groups merged, G.studySource) for opts.study, or null. */
	studyInfo() { return G.studySource(this.studyGroups(), this.opts && this.opts.study); }
	studyUnits() { const f = this.studyInfo(); return f ? f.units : null; }
	/**
	 * Every unit of the study group is in the card set at once, without a pull (people's names excepted: they are not practised).
	 * Runs with ensureCoreUnlocked (load, save, new game) and setStudy. Returns how many units were added.
	 */
	ensureStudyUnlocked() {
		const f = this.studyUnits();
		if (!f || !this.g) return 0;
		const names = this.hiddenIds(), add = [...f].filter(id => this.units.has(id) && !names.has(id));
		const before = this.g.owned.length;
		G.ensureUnlocked(this.g, add);
		return this.g.owned.length - before;
	}
	/** Ids of the selected study groups (opts.study: '' = newest, 'off', an id, or an array of ids). */
	studySelectedIds() { return G.studySelected(this.studyGroups(), this.opts && this.opts.study).map(g => g.id); }
	/**
	 * Study tab: opts.study = '' (newest group), 'off', a group id or an array of group ids (several chapters at once, e.g. before an
	 * exam). Unlocks every selected unit; returns { id, added } (id: the merged set's id, or null when none is selected).
	 */
	setStudy(v) {
		this.opts.study = Array.isArray(v) ? v.slice() : v || '';
		const added = this.ensureStudyUnlocked();
		this.persist.game();
		this.card = null;
		const f = this.studyInfo();
		return { id: f ? f.id : null, added };
	}
	/** Study tab checkbox: add or remove one group from the selection (the selection becomes an explicit list). */
	toggleStudy(id, on) {
		const ids = this.studySelectedIds().filter(x => x !== id);
		return this.setStudy(on ? [...ids, id] : ids);
	}
	/** Progress of one group for the Study tab: { core, coreDone, review, reviewDone } over its unlocked units. */
	studyGroupProgress(g, st = this.classify()) {
		const r = { core: 0, coreDone: 0, review: 0, reviewDone: 0 };
		for (const id of g.units) {
			if (!st.has(id)) continue;
			const core = g.core.has(id), done = G.studyDone(this.prog.get(id), core);
			if (core) { r.core++; if (done) r.coreDone++; } else { r.review++; if (done) r.reviewDone++; }
		}
		return r;
	}
	/**
	 * Exam readiness (G.readiness) of a study group or merged set ({ core, units }; default: the ticked groups), over its practisable
	 * units: people's names excepted, retired units included (they count as known). Read-only. null when nothing is ticked.
	 */
	readiness(g = this.studyInfo()) {
		if (!g) return null;
		const names = this.hiddenIds(), ids = [...g.units].filter(id => this.units.has(id) && !names.has(id));
		return G.readiness(ids, g.core, this.prog, this.clock.sec(), G.retiredIds(this.g), this.g.tally || null);
	}
	/**
	 * The units Play picks from: classify(), or with opts.studyOnly (Study tab, default off) only the study group's units, so cards
	 * outside the group never come up, even when ripe.
	 */
	playSet() {
		const st = this.classify(), f = this.opts && this.opts.studyOnly ? this.studyInfo() : null;
		if (f) for (const id of [...st.keys()]) if (!f.units.has(id)) st.delete(id);
		return st;
	}
	/** Study cards guaranteed in every T.STUDY_WINDOW cards of Play (opts.studyShare, Study tab), while one is ready. */
	studyShare() { return Math.max(1, Math.min(T.STUDY_WINDOW - 1, Number(this.opts && this.opts.studyShare) || T.STUDY_SHARE)); }
	/** "Solid": established and not faded by waiting (or on the retired shelf). The unit of study progress. */
	isSolid(id) { return G.unitReadiness(this.prog.get(id), this.clock.sec(), G.retiredIds(this.g).has(id)) >= T.READY_BASE; }
	/** Count an answer toward today's study progress (g.studyDay = { day, cards, solid: net units made solid }). was: isSolid before it. */
	studyMark(id, was, card) {
		const f = this.studyInfo();
		if (!f || !f.units.has(id)) return;
		const t = this.studyToday();
		this.g.studyDay = { day: this.clock.day(), cards: t.cards + (card ? 1 : 0), solid: t.solid + (this.isSolid(id) ? 1 : 0) - (was ? 1 : 0) };
	}
	studyToday() { const t = this.g.studyDay; return t && t.day === this.clock.day() ? t : { cards: 0, solid: 0 }; }
	/**
	 * What the Play screen says about the study goal, or null without a study group: { solid, n (its practisable units), cards and gained
	 * (today), waiting and others (cards waiting inside and outside the groups), ready (study cards that can come up right now), share }.
	 */
	studyProgress(st = this.playSet()) {
		const f = this.studyInfo();
		if (!f) return null;
		const rd = this.readiness(f), today = this.studyToday(), r = { solid: rd.established, n: rd.n, cards: today.cards, gained: today.solid, waiting: 0, others: 0, ready: 0, share: this.studyShare() };
		for (const [id, s] of st) {
			if (s === 'growing') continue;
			if (!f.units.has(id)) { r.others++; continue; }
			r.waiting++;
			if (G.studyReady(id, st, this.session)) r.ready++;
		}
		return r;
	}
	/** Study units waiting as cards now (due, new or learning) and not done yet (G.studyDone), and units not unlocked yet. */
	studyCounts(st = this.classify()) {
		const f = this.studyInfo();
		if (!f) return null;
		let due = 0, left = 0;
		const owned = new Set(this.g.owned), names = this.hiddenIds();
		for (const id of f.units) {
			if (!owned.has(id)) { if (this.units.has(id) && !names.has(id)) left++; continue; }
			if (['wilted', 'ripe', 'dormant', 'new', 'learning'].includes(st.get(id)) && !G.studyDone(this.prog.get(id), f.core.has(id))) due++;
		}
		return { id: f.id, due, left };
	}
	/**
	 * When the next unit joins each tab's count by itself (clock seconds, null: none is growing toward it): play = the next growing unit
	 * of the Play set to turn ripe, study = the same among study units that are not done yet (done ones never count there).
	 */
	nextDue(play = this.playSet()) {
		const f = this.studyInfo(), r = { play: null, study: null };
		const soonest = (a, t) => (a === null || t < a ? t : a);
		for (const [id, s] of play) {   // the Play set always holds every study unit, also with opts.studyOnly
			if (s !== 'growing') continue;
			const u = this.unitOf(id), t = G.ripeAt(u);
			r.play = soonest(r.play, t);
			if (f && f.units.has(id) && !G.studyDone(u, f.core.has(id))) r.study = soonest(r.study, t);
		}
		return r;
	}
	/** Study tab rows: [{ id, core, score, tier, st, done }]: core first, open before done, lowest score first; null without a group. */
	studyStatus(st = this.classify()) {
		const f = this.studyInfo();
		if (!f) return null;
		const rows = [...f.units].filter(id => st.has(id)).map(id => {
			const u = this.unitOf(id), core = f.core.has(id);
			return { id, core, score: u.score, tier: u.tier, st: st.get(id), done: G.studyDone(this.prog.get(id), core) };
		});
		return rows.sort((a, b) => (b.core - a.core) || (a.done - b.done) || (a.score - b.score) || (a.id - b.id));
	}

	// ---------- line review (listen_practice/ "Review language": the units of one transcript line) ----------
	/**
	 * Start a focused review of the given units (meta: { back, title }: where the "Back to listening" card returns, and a label).
	 * Unknown ids and people's names are dropped; the rest are unlocked without a pull. While a review is on, Play shows only its
	 * units that have not had a positive answer yet; scoring works as usual. Returns { ids, added }. With no ids left the review is
	 * complete at once (the view says the line had nothing to review and offers the way back).
	 */
	startReview(ids, meta = {}) {
		const names = this.hiddenIds(), keep = [...new Set(ids.map(Number))].filter(id => this.units.has(id) && !names.has(id));
		const before = this.g.owned.length;
		G.ensureUnlocked(this.g, keep);
		this.review = { ids: keep, ok: [], back: meta.back || '', title: meta.title || '', at: this.clock.sec() };
		this.session.front = [];
		this.card = null;
		this.persist.game();
		return { ids: keep, added: this.g.owned.length - before };
	}
	/** Review units still waiting for a positive answer (retired ones are skipped: they never come up as cards). */
	reviewLeft(st = this.classify()) { const r = this.review; return r ? r.ids.filter(id => !r.ok.includes(id) && st.has(id)) : []; }
	/** True when a review is on and every one of its units has had a positive answer: the view shows the "Back" card. */
	reviewComplete() { return Boolean(this.review) && !this.reviewLeft().length; }
	/** A positive answer (self-score > 0, a passed trial, a sentence-quiz credit) for a review unit. */
	reviewMark(id) { const r = this.review; if (r && r.ids.includes(id) && !r.ok.includes(id)) r.ok = [...r.ok, id]; }
	endReview() { this.review = null; this.card = null; this.persist.game(); }

	// ---------- example sentences ----------
	templateIds() { return this.env.templateIds ? this.env.templateIds() : null; }

	// G.sentenceOptions (game.js) is shared with tools/save_inspect.js, which replays a save's generation.
	genOptions(targetId = null) {
		const ids = Q ? this.templateIds() : null, queue = ids ? Q.normalize(this.g.vq, ids) : null;
		return G.sentenceOptions({ owned: this.g.owned, opts: this.opts, unitOf: id => this.unitOf(id), now: this.clock.sec(), queue, idOf: u => u[this.C.Id], recent: this.recent || [], targetId,
			names: G.nameUse(this.nameRows || [], this.opts.names, this.C), random: this.rand });
	}

	generateFor(id) {
		try {
			const list = this.env.generate(id, this.opts.count, this.genOptions(id)), sentences = Array.from(list);
			if (sentences.length) {
				this.recent = G.pushRecent(this.recent, G.contentUnitIds(sentences));
				this.vqUsed(sentences);
				this.addressOne(sentences);
				if (this.env.onSentences) this.env.onSentences(id, sentences);
			}
			return { sentences, msg: sentences.length ? '' : this.opts.onlyOwned ? 'No examples from your unlocked units yet. They appear as you unlock more, or allow all units in the Menu.' : (list.message || 'No example sentences are available for this unit yet.') };
		} catch (_) { return { sentences: [], msg: 'Could not generate sentences for this unit.' }; }
	}

	/** Name slots: now and then one addressable example becomes "Name 씨, ...". Mutates the list in place. */
	addressOne(sentences) {
		const names = G.slotTexts(this.g, 'name');
		if (!names.length || this.rand() >= T.ADDRESS_CHANCE) return;
		const at = sentences.map((x, i) => i).filter(i => G.addressable(sentences[i].ko) && !sentences[i].address);
		if (!at.length) return;
		const i = at[Math.floor(this.rand() * at.length)], n = names[Math.floor(this.rand() * names.length)];
		sentences[i] = G.addressSentence(sentences[i], n.text, this.ssiId, n.en || n.text);
	}

	// ---------- inventory slots (game.js has the rules) ----------
	slots() { return G.slotsOf(this.g); }
	slotDo(ok) { if (ok) this.persist.game(); return ok; }
	specialize(i, kind) { return this.slotDo(G.specialize(this.g, i, kind)); }
	setSlotUnit(i, id) { return this.slotDo(G.setSlotUnit(this.g, i, id)); }
	setSlotText(i, text, en) { return this.slotDo(G.setSlotText(this.g, i, text, en)); }
	retire(id) { const ok = this.slotDo(G.retire(this.g, id, this.unitOf(id))); if (ok) { this.session.due.delete(id); this.session.front = (this.session.front || []).filter(x => x !== id); } return ok; }
	unretire(id) { return this.slotDo(G.unretire(this.g, id)); }
	unspecialize(i) { const cost = G.unspecialize(this.g, i); if (cost) this.persist.game(); return cost; }
	/** Unit ids whose right answers sparkle in quizzes. */
	sparkleIds() { return new Set(G.slotUnits(this.g, 'sparkle')); }
	/** For a sentence test: the right choice sparkles when it holds a sparkle unit that no wrong choice holds. */
	sparkleChoice(choices) {
		const sp = this.sparkleIds(), right = (choices || []).find(c => c.ok);
		if (!sp.size || !right) return false;
		const wrongIds = new Set(choices.filter(c => !c.ok).flatMap(c => c.ids || []));
		return (right.ids || []).some(id => sp.has(id) && !wrongIds.has(id));
	}

	/** A generated verified template goes to the back of the "time to use it" queue. */
	vqUsed(sentences) {
		const ids = Q ? this.templateIds() : null;
		if (!ids) return;
		const used = sentences.map(s => s.verifiedTemplateId).filter(Boolean);
		if (!used.length) return;
		this.g.vq = used.reduce((q, tid) => Q.toBack(q, ids, tid), this.g.vq);
		this.persist.game();
	}

	// ---------- trials ----------
	buildTrial(id, tier) {
		const C = this.C;
		let type = T.TRIAL_TYPES[tier];
		if (type === 'listen' && !(this.opts.audioTrials && this.env.canSpeak && this.env.canSpeak())) type = 'meaning';
		const u = this.units.get(id), n = T.TRIAL_CHOICES[tier], label = x => String(type === 'recall' ? G.shownKo(x[C.Korean]) : x[C.English]);
		// No two choices may read the same in Korean or in English once every parenthetical is dropped and case ignored (G.textKey):
		// "에 (location)" / "에 (direction)" (homonyms), "who" / "who (subject)", "-(으)로" / "-로" are each one answer to the player.
		const koK = x => G.textKey(x[C.Korean]), enK = x => G.textKey(x[C.English]);
		const owned = new Set(this.g.owned), seenKo = new Set([koK(u)]), seenEn = new Set([enK(u)]), picks = [], all = this.playableUnits();
		const pos = x => x[C.PartofSpeech] === u[C.PartofSpeech];
		const ok = x => x[C.Id] !== id && !seenKo.has(koK(x)) && !seenEn.has(enK(x));
		// Distractors: unlocked units of the same part of speech first, then the same pack, then anything.
		for (const pool of [all.filter(x => owned.has(x[C.Id]) && pos(x)), all.filter(x => pos(x) && x[C.Source] === u[C.Source]), all.filter(pos), all]) {
			for (const x of G.shuffle(pool, this.rand)) {
				if (picks.length >= n - 1) break;
				if (ok(x)) { seenKo.add(koK(x)); seenEn.add(enK(x)); picks.push(x); }
			}
		}
		return { type, tier, choices: G.shuffle([u, ...picks].map(x => ({ id: x[C.Id], label: label(x) })), this.rand) };
	}

	// ---------- sentence comprehension test ----------
	enOf(s) { return String(s.enNatural || s.en || '').trim(); }
	/** False for a verified sentence whose template has no English frame yet: its English is a word list, which would give the answer away. */
	glossOk(s) { return !s || s.glossOk !== false; }

	/**
	 * The sentence's translation (or, when rev, its Korean) plus 3 close wrong ones. Close = the same nouns: candidates are generated with those
	 * nouns preferred, then ranked by how many of the sentence's nouns they share (and how few extra nouns they bring), so only the verb,
	 * tense or other details differ. Each choice carries the unit ids of its sentence.
	 */
	buildSentenceTest(s, rev = false, cardId = null) {
		if (!this.glossOk(s)) return null;
		const C = this.C;
		const k = { id: cardId === null ? this.card.id : cardId }, mine = new Set(R.unitIdsOf(s)), right = this.enOf(s);
		const norm = t => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
		const isNoun = id => { const p = (this.units.get(id) || [])[C.PartofSpeech]; return p === 'Noun' || p === 'Pronoun'; };
		const nounsOf = ids => new Set(ids.filter(isNoun));
		const cardNoun = isNoun(k.id), nouns = nounsOf([...mine].filter(id => !(cardNoun && id === k.id)));   // when the tested unit is a noun, its slot must differ in every option
		const seen = new Set([norm(right), norm(String(s.enLiteral || ''))]), pool = [];
		const shuffle = a => G.shuffle(a, this.rand), owned = this.g.owned;
		const inIt = [...mine].filter(id => id !== k.id && owned.includes(id));
		const sources = [...(cardNoun ? [] : [k.id]), ...shuffle(inIt.filter(id => !isNoun(id))), ...shuffle(owned.filter(id => id !== k.id && !mine.has(id) && !isNoun(id))).slice(0, 5), ...shuffle(inIt.filter(isNoun))].slice(0, 10);
		// Owned set and strength mean once per quiz, not once per generation call (~30). No queue order: wrong answers follow the queue's
		// front templates every time (they never rotate it), so they come from the random seeded pick instead, which varies more.
		const genBase = this.genOptions();
		delete genBase.queueOrder;
		let perfect = 0;   // candidates with exactly the sentence's nouns: enough of them and we stop generating
		// A cheap budget first (fast); only when it finds fewer than 3 distinct wrong answers (small unlock sets) retry with a generous one.
		for (const budget of [{ n: 4, deep: 3, passes: 2, perfect: 3 }, { n: 6, deep: 4, passes: 3, perfect: 6 }]) {
			if (pool.length >= 3 && (!cardNoun || new Set(pool.map(p => p.repl.slice().sort().join())).size >= 3)) break;   // noun cards also want 3 different replacement nouns
			for (const [si, id] of sources.entries()) {
				if (perfect >= budget.perfect) break;
				let list = [];
				try { for (let pass = 0; pass < (si < budget.deep ? budget.passes : 1); pass++) list.push(...Array.from(this.env.generate(id, budget.n, { ...genBase, seedOffset: Math.floor(this.rand() * 997), preferUnitIds: nouns }))); } catch (_) { /* fewer candidates */ }
				for (const c of list) {
					const en = this.enOf(c), key = norm(en);
					if (!en || c.ko === s.ko || seen.has(key) || !this.glossOk(c)) continue;
					const ids = R.unitIdsOf(c);
					if (cardNoun && ids.includes(k.id)) continue;   // the tested noun itself never appears in a wrong answer
					seen.add(key);
					const cn = nounsOf(ids), same = [...nouns].filter(x => cn.has(x)).length, repl = [...cn].filter(x => !nouns.has(x)), off = Math.abs(repl.length - (cardNoun ? 1 : 0));
					if (same === nouns.size && off === 0) perfect++;
					pool.push({ text: rev ? String(c.ko) : en, ids, repl, score: same * 10 - off * 6 + ids.filter(x => mine.has(x)).length, r: this.rand() });
				}
			}
		}
		if (!right || pool.length < 3) return null;
		pool.sort((a, b) => b.score - a.score || a.r - b.r);
		let picked = pool.slice(0, 3);
		if (cardNoun) {   // each wrong answer swaps in a different noun: best-ranked first, no replacement noun used twice, then fill from the rest
			const used = new Set(), by = [];
			for (const p of pool) { if (by.length >= 3) break; if (p.repl.some(x => used.has(x))) continue; p.repl.forEach(x => used.add(x)); by.push(p); }
			for (const p of pool) { if (by.length >= 3) break; if (!by.includes(p)) by.push(p); }
			picked = by;
		}
		// An addressed example ("하루카 씨, ...") addresses every wrong answer the same way, or the name would give the right one away.
		const addr = t => !s.address ? t : rev ? `${s.address} 씨, ${t}` : G.addressSentence({ en: t }, s.address, null, (String(right).split(',')[0] || s.address)).en;
		return G.shuffle([{ text: rev ? String(s.ko) : right, ok: true, ids: [...mine] }, ...picked.map(p => ({ text: addr(p.text), ok: false, ids: p.ids }))], this.rand);
	}

	// ---------- the card loop ----------
	ensureQuests() {
		if (G.ensureQuests(this.g, this.clock.day(), this.g.owned.some(id => this.unitOf(id).score >= T.ESTABLISHED))) this.persist.game();
	}

	/** The next card (or null when nothing is owned), with its trial and example sentences. */
	pickCard() {
		let st = this.playSet(), pick;
		if (this.review) {   // line review: only its units still waiting for a positive answer; none left = no card (the view shows "Back")
			const all = this.classify(), left = this.reviewLeft(all);
			st = new Map(left.map(id => [id, all.get(id)]));
			pick = G.nextCard(this.g, this.prog, st, this.session, null) || (left.length ? { id: left[0], mode: G.modeOf(st.get(left[0])) } : null);
		} else pick = G.nextCard(this.g, this.prog, st, this.session, this.studyInfo(), this.studyShare());
		if (!pick) { this.card = null; return null; }
		const s = st.get(pick.id), u = this.unitOf(pick.id), trial = G.isTrial(u, this.g.h[pick.id] || 0, s);
		this.card = { id: pick.id, mode: trial ? 'trial' : pick.mode, st: s, side: 'front', shownAt: this.clock.ms(), trial: trial ? this.buildTrial(pick.id, u.tier) : null, ...this.generateFor(pick.id) };
		// Audio slot: the card is a listening test (hear it, then flip). Spotlight: picked by the spotlight rotation.
		if (!trial && G.slotUnits(this.g, 'audio').includes(pick.id) && this.env.canSpeak && this.env.canSpeak()) this.card.listen = true;
		if (pick.spotlight) this.card.spotlight = true;
		this.card.rev = this.reversedFor(pick.id);
		// Victory card: the first time the due cards run out (only practice is left), show one of the player's messages.
		if (pick.mode === 'practice' && !trial && !this.review) {
			const wins = G.slotTexts(this.g, 'victory');
			if (wins.length && !this.session.victory) { this.card.victory = wins[Math.floor(this.rand() * wins.length)].text; this.session.victory = true; }
		} else this.session.victory = false;
		return this.card;
	}

	/**
	 * English on the front for this unit's card: always with opts.reverse, or with opts.reverseKnown (default on) once the unit
	 * is established (score T.ESTABLISHED+), so a unit you recognise is then tested the other way round.
	 */
	reversedFor(id) {
		const o = this.opts || {};
		return Boolean(o.reverse || (o.reverseKnown && this.unitOf(id).score >= T.ESTABLISHED));
	}

	/** Turn the front of a learn/harvest card over. False when there is nothing to flip. */
	flip() {
		if (!this.card || this.card.side !== 'front' || this.card.mode === 'trial') return false;
		this.card.side = 'back';
		return true;
	}

	/**
	 * Book an answer for the current card: unit progress, coins, xp, quests, streak, the learning queue. Returns what the view needs for its
	 * effects: { id, ev, coins, xp, ups, crit, swift, passed, streak, combo, unit }.
	 */
	settle(res, v, tierBefore) {
		const k = this.card, g = this.g, s = this.session, id = k.id, ev = res.ev, passed = ev.kind === 'trial' && ev.promoted, wasSolid = this.isSolid(id), f = this.studyInfo(), inStudy = Boolean(f && f.units.has(id));
		this.prog.set(id, res.unit);
		this.studyMark(id, wasSolid, true);
		G.noteStudyMix(s, inStudy, k.st);
		if (res.h) g.h[id] = res.h; else delete g.h[id];
		G.tallyAdd(g, id, v);
		if (v > 0) this.reviewMark(id);
		this.persist.unit(id);
		const streak = G.touchStreak(g, this.clock.day(), this.clock.day(-1));
		s.combo++;
		const swift = (this.clock.ms() - k.shownAt) / 1000 <= T.SWIFT_SEC, crit = ev.kind === 'harvest' && this.rand() < G.critChance(g);
		const coins = G.payout(g, ev, tierBefore, { combo: s.combo, swift, crit }), xp = G.xpFor(ev);
		g.coins += coins; g.totals.earned += coins; g.totals.answers++;
		if (ev.harvested) g.totals.harvests++;
		if (passed) g.totals.trials = (g.totals.trials || 0) + 1;
		const ups = G.addXp(g, xp);
		if (res.unit.score < T.ESTABLISHED) s.due.set(id, s.n + 1 + T.LEARN_GAP[v]); else s.due.delete(id);
		s.n++; s.last = id;
		const r = s.round;
		r.kinds = [...(r.kinds || Array(r.n).fill(0)), inStudy ? 1 : 0];   // the round's pips: study card or not
		r.n++; r.coins += coins; r.xp += xp; r.est += ev.established ? 1 : 0; r.promo += ev.promoted ? 1 : 0; r.harvest += ev.harvested ? 1 : 0; r.lapsed += ev.lapsed ? 1 : 0; r.trials += passed ? 1 : 0;
		this.ensureQuests();
		G.questEvent(g, { answers: 1, established: ev.established ? 1 : 0, harvests: ev.harvested ? 1 : 0, trials: passed ? 1 : 0, combo: s.combo });
		this.persist.game();
		return { id, ev, coins, xp, ups, crit, swift, passed, streak, combo: s.combo, unit: res.unit };
	}

	/** Self-score v (-2..+2) for a flipped learn/harvest card. Null when the card cannot be scored now. */
	answerSelf(v) {
		const k = this.card;
		if (!k || k.mode === 'trial' || k.side !== 'back' || k.done) return null;
		k.done = true;
		const u = this.unitOf(k.id), ms = this.clock.ms() - k.shownAt;
		const r = this.settle(G.answer(u, this.g.h[k.id] || 0, v, this.clock.sec(), k.st), v, u.tier);
		this.logEvent('an', { u: k.id, m: Tel && Tel.MODE[k.mode], v, ms, sc: r.unit.score, ti: r.unit.tier, rv: k.rev ? 1 : '', ls: k.listen ? 1 : '' });
		return r;
	}

	/** Trial choice i: objective pass or fail; the back of the card stays up until continueCard(). Null when not answerable. */
	answerTrial(i) {
		const k = this.card;
		if (!k || k.mode !== 'trial' || k.done) return null;
		k.done = true;
		k.passed = k.trial.choices[i].id === k.id;
		const u = this.unitOf(k.id), ms = this.clock.ms() - k.shownAt;
		const r = this.settle(G.answerTrial(u, this.g.h[k.id] || 0, k.passed, this.clock.sec(), k.st), k.passed ? 1 : -1, u.tier);
		this.logEvent('tt', { u: k.id, ty: k.trial.type, ok: k.passed, ms, ti: u.tier, ch: k.trial.choices[i].id });
		k.side = 'back';
		return r;
	}

	/** After a trial's verdict: true when the card may be left (the view then advances). */
	continueCard() {
		const k = this.card;
		if (!k || !k.done || k.left) return false;
		k.left = true;
		return true;
	}

	/**
	 * Sentence comprehension test answered. Wrong: "Missed it" for the card ({ wrong: settle result }). Right: every unlocked unit in the
	 * sentence, the card's own included, gets one "Correct" answer ({ own, rows, coins, xp, ups, settled }): the quiz's extra reward is the
	 * Bonus Point, not a multiplied score. coins and xp total all rows, the card's own answer included; ups counts only the other units'
	 * level-ups (the card's own are in settled). Units waiting on a promotion trial are skipped. hooks.settled(r) runs right after the
	 * card's own answer is booked (where the view plays that answer's effects).
	 * Right also adds a Bonus Point to the card's unit (g.bonus; result .bonus = its new count). Telemetry: hooks.rev (reverse quiz) and
	 * hooks.openedMs (clock ms when the quiz opened; default: when the card was shown).
	 */
	answerSentence(s, ok, hooks = {}) {
		const k = this.card, g = this.g, now = this.clock.sec(), u = this.unitOf(k.id);
		k.done = true;
		const tel = extra => this.logEvent('sq', { u: k.id, ok, rv: hooks.rev ? 1 : '', ms: this.clock.ms() - (hooks.openedMs || k.shownAt), vt: s.verifiedTemplateId || '-', ...extra });
		if (!ok) {
			const wrong = this.settle(G.answer(u, g.h[k.id] || 0, -1, now, k.st), -1, u.tier);
			tel({});
			return { wrong, settledOut: hooks.settled ? hooks.settled(wrong) : undefined };
		}
		g.bonus = { ...g.bonus, [k.id]: G.bonusOf(g, k.id) + 1 };
		const st = this.classify(), rows = [], before = { ...u };
		let xp = 0, coins = 0, ups = 0;
		const rowOf = (id, was, r) => {
			coins += r.coins; xp += r.xp;
			return { id, coins: r.coins, xp: r.xp, harvested: r.ev.harvested, established: r.ev.established, promoted: r.ev.promoted, before: was, after: { ...this.unitOf(id) } };
		};
		for (const id of R.unitIdsOf(s)) {
			if (id === k.id || !g.owned.includes(id) || !st.has(id) || G.isTrial(this.unitOf(id), g.h[id] || 0, st.get(id))) continue;
			const was = { ...this.unitOf(id) }, r = this.creditAnswer(id, st.get(id));
			ups += r.ups; rows.push(rowOf(id, was, r));
		}
		// The card's own unit: its normal answer, with all the usual effects.
		const settled = this.settle(G.answer(u, g.h[k.id] || 0, 1, now, k.st), 1, u.tier);
		const settledOut = hooks.settled ? hooks.settled(settled) : undefined;
		const own = { ...rowOf(k.id, before, settled), own: true };
		this.persist.game();
		tel({ n: rows.length, bp: G.bonusOf(g, k.id) });
		return { settled, settledOut, own, rows: [own, ...rows], coins, xp, ups, bonus: G.bonusOf(g, k.id) };
	}

	/** True when the round is complete (the view shows the results, then nextRound()). */
	roundDone() { return this.session.round.n >= T.ROUND; }

	/** Book the end of a round; returns the finished round and the numbers the results screen shows. */
	endRound() {
		const g = this.g, r = this.session.round, c = this.counts(), need = G.xpToNext(g.level), cost = G.pullCost(g), combo = Math.min(this.session.combo, G.comboCap(g));
		g.totals.rounds++;
		G.questEvent(g, { rounds: 1 });
		this.persist.game();
		this.logEvent('ro', { n: r.n, co: r.coins, xp: r.xp });
		return { r, c, need, cost, combo };
	}

	/** A fresh round and its first card. */
	nextRound() {
		this.session.round = this.newRound();
		return this.pickCard();
	}

	// ---------- economy ----------
	/** Idle coins from growing units; returns the amount collected (0 = nothing to collect). */
	collect() {
		const now = this.clock.sec(), n = G.idleEarned(this.g, this.prog, now);
		if (!n) return 0;
		this.g.coins += n; this.g.totals.earned += n; this.g.lastCollect = now;
		this.persist.game();
		return n;
	}

	/** Why a pull is not possible now ('coins'), or '' when it is. No cap on units in learning: the class sets the pace. */
	pullBlocked() {
		const g = this.g;
		return G.pullCost(g) > g.coins ? 'coins' : '';
	}

	/** Unlock a pack of units (pack: a Source, or null for course order). Returns { ids, cost } or { blocked } ({ ids: [] } when none left). */
	/**
	 * pack: a Source name, null (course order) or G.EXAMPLES_PACK: the units that make the most verified example templates usable
	 * (env.criticalPath), then course order for any rest. Returns { ids, cost, examples: { before, after } | undefined }.
	 */
	pull(pack = null) {
		const g = this.g, cost = G.pullCost(g), blocked = this.pullBlocked(), n = G.pullSize(g), cands = this.pullCandidates();
		if (blocked) return { blocked, ids: [] };
		let ids, examples;
		if (pack === G.EXAMPLES_PACK && this.env.criticalPath) {
			const path = this.env.criticalPath(g.owned, cands.map(c => c.id), n);
			ids = path.ids.slice();
			if (ids.length < n) { const taken = new Set(ids); ids.push(...G.pickPull(cands.filter(c => !taken.has(c.id)), n - ids.length, this.rand, null)); }
			examples = { before: path.before, after: path.after };
		} else if (pack === G.BOOK_PACK) {
			// Study units not unlocked yet (none once the Study tab unlocked them) in Examples Critical Path order, then course order.
			const study = this.studyUnits() || new Set(), inStudy = cands.filter(c => study.has(c.id));
			ids = this.env.criticalPath && inStudy.length ? this.env.criticalPath(g.owned, inStudy.map(c => c.id), n).ids.slice() : [];
			if (ids.length < n) { const taken = new Set(ids); ids.push(...G.pickPull(inStudy.filter(c => !taken.has(c.id)), n - ids.length, this.rand, null)); }
			if (ids.length < n) { const taken = new Set(ids); ids.push(...G.pickPull(cands.filter(c => !taken.has(c.id)), n - ids.length, this.rand, null)); }
		} else ids = G.pickPull(cands, n, this.rand, pack === G.EXAMPLES_PACK ? null : pack || null);
		if (!ids.length) return { ids };
		g.coins -= cost; g.pulls++; g.owned.push(...ids);
		this.persist.game();
		this.logEvent('pu', { n: ids.length, pk: pack || '-' });
		this.card = null;
		return { ids, cost, examples };
	}

	/** Verified example templates the unlocked units can fully build, of all: { usable, total }; null without the verified generator. */
	examplesUsable() {
		if (!this.env.criticalPath || !this.g) return null;
		const ids = this.templateIds();
		return { usable: this.env.criticalPath(this.g.owned, [], 0).before, total: ids ? ids.length : null };
	}

	/** The next `n` units of the Examples Critical Path from the current unlocks, with usable templates after each: [{ id, gain, usable }]. */
	criticalPath(n = 10) {
		if (!this.env.criticalPath) return null;
		return this.env.criticalPath(this.g.owned, this.pullCandidates().map(c => c.id), n);
	}

	/** Buy one level of upgrade key; false when too expensive or maxed. */
	upgrade(key) {
		const g = this.g, price = G.upCost(g, key);
		if (price > g.coins || G.upLevel(g, key) >= T.UPGRADES[key].max) return false;
		g.coins -= price; g.up[key] = G.upLevel(g, key) + 1;
		this.persist.game();
		return true;
	}

	/** Buy a theme or particle style without equipping it (a theme may be wanted only for marking cards). Same result as cosmetic(). */
	buyCosmetic(key, price) {
		const g = this.g;
		if (g.cos.owned.includes(key)) return { bought: false };
		if (price > g.coins) return null;
		g.coins -= price; g.cos.owned.push(key);
		this.persist.game();
		return { bought: true };
	}
	/** Equip (buying first if needed, for price coins) a cosmetic. Returns { bought } or null when it cannot be afforded. */
	cosmetic(kind, key, price) {
		const res = this.buyCosmetic(key, price);
		if (!res) return null;
		this.g.cos[kind] = key;
		this.persist.game();
		return res;
	}

	// ---------- card and chapter themes (g.marks: unit id -> theme, g.groupThemes: study group id -> theme; only owned themes) ----------
	ownedThemes() { return Themes ? Object.keys(Themes.THEMES).filter(k => this.g.cos.owned.includes(k)) : []; }
	/** The earliest study group (chapter order) that holds a unit, as a card's core or review word; null when none does. */
	homeGroup(id) {
		if (!this._home) { this._home = new Map(); for (const g of this.studyGroups()) for (const u of g.units) if (!this._home.has(u)) this._home.set(u, g); }
		return this._home.get(id) || null;
	}
	/**
	 * Theme of a unit's card: { theme, from: 'card' | 'group' | null, group }. Its own mark wins, then the theme of its EARLIEST chapter.
	 * When that chapter has no theme the card has none, even if a later chapter it appears in has one: the theme says where a card is from.
	 */
	cardTheme(id) {
		const g = this.g, group = this.homeGroup(id), has = k => Boolean(Themes && Themes.isTheme(k) && g.cos.owned.includes(k));
		const mark = (g.marks || {})[id], chapter = group && (g.groupThemes || {})[group.id];
		return has(mark) ? { theme: mark, from: 'card', group } : has(chapter) ? { theme: chapter, from: 'group', group } : { theme: null, from: null, group };
	}
	setTheme(field, id, key) {
		if (key && !this.ownedThemes().includes(key)) return false;
		const next = { ...this.g[field] };
		if (key) next[id] = key; else delete next[id];
		this.g[field] = next;
		this.persist.game();
		return true;
	}
	/** Mark one unit's card with an owned theme; null removes the mark. False when the theme is not owned or the unit is unknown. */
	setCardTheme(id, key) { return this.units.has(id) && this.setTheme('marks', id, key); }
	/** Give a study group (chapter) an owned theme; null removes it. */
	setGroupTheme(gid, key) { return this.studyGroups().some(g => g.id === gid) && this.setTheme('groupThemes', gid, key); }
	clearMarks() { const n = Object.keys(this.g.marks || {}).length; this.g.marks = {}; this.persist.game(); return n; }

	/** Claim daily quest i (-1 = the chest); returns the coins paid (0 = nothing to claim). */
	claim(i) {
		const coins = G.claimQuest(this.g, i);
		if (coins) this.persist.game();
		return coins;
	}

	sealsAvailable() { return G.sealsAvailable(this.g, this.prog); }
	/** Bank new stars as seals (the view confirms first). Returns the seals gained, or 0 when below the minimum. */
	ascend() {
		const n = this.sealsAvailable();
		if (n < T.SEAL_MIN) return 0;
		G.ascend(this.g, this.prog);
		this.persist.game();
		return n;
	}

	// ---------- number sound board ----------
	buyNumbers() {
		const g = this.g;
		if ((g.games || {}).numbers || G.NUMBER_COST > g.coins) return false;
		g.coins -= G.NUMBER_COST; g.games = { ...g.games, numbers: 1 };
		this.persist.game();
		return true;
	}
	numberQuestion(mode, prev) { return G.numberQuestion(mode, this.rand, prev); }
	/** A right-answer streak: kept as the best when it beats it. */
	recordNumberStreak(streak) {
		const g = this.g;
		if (streak > ((g.games || {}).numbersBest || 0)) { g.games = { ...g.games, numbersBest: streak }; this.persist.game(); }
	}

	/** One right answer for a unit that is not the card being settled: everything an answer pays, without per-answer effects. */
	creditAnswer(id, st) {
		const g = this.g, ss = this.session, now = this.clock.sec(), u = this.unitOf(id), h = g.h[id] || 0;
		const res = G.answer(u, h, 1, now, st), ev = res.ev, wasSolid = this.isSolid(id);
		this.prog.set(id, res.unit);
		this.studyMark(id, wasSolid, false);
		if (res.h) g.h[id] = res.h; else delete g.h[id];
		this.reviewMark(id);
		this.persist.unit(id);
		ss.combo++;
		const coins = G.payout(g, ev, u.tier, { combo: ss.combo, swift: false, crit: false }), xp = G.xpFor(ev);
		g.coins += coins; g.totals.earned += coins; g.totals.answers++;
		if (ev.harvested) g.totals.harvests++;
		const ups = G.addXp(g, xp);
		if (res.unit.score < T.ESTABLISHED) ss.due.set(id, ss.n + 1 + T.LEARN_GAP[1]); else ss.due.delete(id);
		const r = ss.round;
		r.coins += coins; r.xp += xp; r.est += ev.established ? 1 : 0; r.harvest += ev.harvested ? 1 : 0; r.lapsed += ev.lapsed ? 1 : 0;
		G.questEvent(g, { answers: 1, established: ev.established ? 1 : 0, harvests: ev.harvested ? 1 : 0, combo: ss.combo });
		return { coins, xp, ups, ev };
	}
}

const api = { FC2Core, defaultClock, DEFAULT_OPTS };
if (typeof window !== 'undefined') window.FC2Controller = api;
if (isNode) module.exports = api;
})();
