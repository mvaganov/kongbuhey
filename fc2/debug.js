/**
 * fc2/debug.js - "fc2/index.html?debug=<scene>" opens the game in a ready-made state (a ripe listening trial, the sentence
 * test, the number board...) so a screen can be checked in seconds instead of after two days of play. "?debug" lists the scenes.
 * A ?debug page NEVER SAVES (scenes replace the whole game, so saving would overwrite your progress with the staged state). It reads the
 * kb.fc2.dbg.* namespace but writes nothing and never touches the unit database. Tests add &persist to exercise saving.
 * test/fc2_ui_test.js runs every scene too, so this is the one place that knows how to reach each screen.
 * Adding a screen worth checking? Add a scene here with an `expect` selector; the UI test then covers it for free.
 */
(function() {
'use strict';

const G = window.FC2Game, T = G.T;
const now = () => Math.floor(Date.now() / 1000);

function reset(app, coins = 500) {
	app.g = G.blankGame(now()); app.g.coins = coins;
	app.prog = new Map(); app.session = app.newSession(); app.card = null; app.stest = null; app.nb = null; app.core.review = null; app.shopTab = 'units'; app.themeFilter = 'all'; app.chaptersOpen = false;
	app.opts = { ...app.opts, reverse: false };
	app.closeModal(); app.applyCosmetics();
}
/** Unlock the first n units in course order (deterministic). */
const own = (app, n) => { const ids = G.pickPull(app.pullCandidates(), n, () => 0); app.g.owned.push(...ids); return ids; };
/** Give a unit a tier and score, last answered `hours` ago (default: just ripe), with h harvests banked toward the next star. */
function setUnit(app, id, tier, h = 0, hours = null, score = T.ESTABLISHED) {
	const t = now() - Math.round((hours === null ? T.INTERVAL[tier] / 3600 + 0.2 : hours) * 3600);
	app.prog.set(id, { score, tier, lastCorrect: t, lastSeen: t });
	if (h) app.g.h[id] = h; else delete app.g.h[id];
}
function show(app, tab) {
	app.tab = tab;
	if (tab === 'play' && !app.card) app.pickCard();
	app.render();
	if (tab === 'play') app.maybeSpeak('front');
}
/** A learn card whose first example can build a comprehension test (a testable example is moved to the front). */
function testableCard(app, rev) {
	app.opts = { ...app.opts, reverse: rev };
	for (const id of app.g.owned) {
		const c = app.generateFor(id);
		if (!c.sentences.length) continue;
		app.card = { id };
		// Any example will do (verified ones without an English frame have no test): move the first testable one to the front.
		// Keep the quiz that was built (as the app's prefetch does): building is random, a second build can come out empty.
		const at = c.sentences.findIndex(s => { const choices = app.buildSentenceTest(s, rev); if (choices) s.preTest = { key: `${rev}|${app.g.owned.length}`, choices }; return Boolean(choices); });
		if (at < 0) continue;
		if (at > 0) c.sentences.unshift(...c.sentences.splice(at, 1));
		app.card = { id, mode: 'learn', st: 'new', side: 'front', shownAt: Date.now(), trial: null, ...c };
		return true;
	}
	app.card = null;
	return false;
}
/** Every other theme owned, and each chapter given one, in order. */
function themed(app) {
	reset(app, 3000); own(app, 12);
	const keys = Object.keys(window.FC2Themes.THEMES).filter((k, i) => i % 2 === 0);
	app.g.cos.owned = [...new Set([...app.g.cos.owned, ...keys])];
	app.core.studyGroups().forEach((g, i) => app.core.setGroupTheme(g.id, keys[(i + 1) % keys.length]));
}
const trial = tier => app => {
	reset(app); const [id] = own(app, 6);
	setUnit(app, id, tier, T.HARVESTS_TO_PROMOTE[tier] - 1);
	app.session.front.push(id);
	show(app, 'play');
};
const sentence = (rev, open) => app => {
	reset(app); own(app, 12);
	// Generation is random and only framed verified examples are testable: unlock more units before giving up.
	for (let more = 0; more < 3 && !testableCard(app, rev); more++) own(app, 12);
	if (!app.card && !testableCard(app, rev)) { show(app, 'map'); app.toast('debug: no testable example in this pack'); return; }
	show(app, 'play');
	if (open) app.sentenceTest(0);
};

const scenes = {
	'fresh': { desc: 'Empty game, 500 냥: the first free pull', expect: '.pull-btn', setup(app) { reset(app); show(app, 'shop'); } },
	'map': { desc: 'Map with new, learning, growing, ripe and wilted units', expect: '.tile', setup(app) {
		reset(app); const ids = own(app, 12);
		setUnit(app, ids[0], 1, 0, 1); setUnit(app, ids[1], 2, 0, 5); setUnit(app, ids[2], 0, 0, 5); setUnit(app, ids[3], 0, 0, 13);
		setUnit(app, ids[4], 0, 0, 1, 1); setUnit(app, ids[5], 1, 1);
		show(app, 'map');
	} },
	'learn-card': { desc: 'A new unit card (front)', expect: '.k-learn', setup(app) { reset(app); own(app, 6); show(app, 'play'); } },
	'harvest-card': { desc: 'A ripe ★ unit: self-scored harvest', expect: '.k-harvest', setup(app) { reset(app); const [id] = own(app, 6); setUnit(app, id, 1, 0); app.session.front.push(id); show(app, 'play'); } },
	'trial-meaning': { desc: '☆ → ★ trial: see the Korean, pick the meaning (4)', expect: '.k-trial .choice', setup: trial(0) },
	'trial-listen': { desc: '★ → ★★ trial: hear the Korean, pick the meaning (6)', expect: '.k-trial .listen', setup: trial(1) },
	'trial-recall': { desc: '★★ → ★★★ trial: see the meaning, pick the Korean (6)', expect: '.k-trial .choices.ko, .k-trial .choice', setup: trial(2) },
	'sentence-card': { desc: 'A card whose examples start a sentence test when tapped', expect: '[data-act="sent-test"]', setup: sentence(false, false) },
	'sentence-test': { desc: 'Sentence test: Korean enlarged, 4 English choices', expect: '.sent-test .choice', setup: sentence(false, true) },
	'sentence-test-reverse': { desc: 'Reverse sentence test: English enlarged, 4 Korean choices', expect: '.sent-test .choices.ko', setup: sentence(true, true) },
	'numbers': { desc: 'Number sound board, unlocked', expect: '[data-act="nb-pick"]', setup(app) { reset(app, 100); app.g.games = { numbers: 1 }; show(app, 'shop'); app.nbOpen(); } },
	'error-box': { desc: 'The copyable error panel, with a sample error', expect: '#errbox textarea', setup(app) { reset(app); show(app, 'map'); window.fc2ReportError('Debug sample (not a real error)', new Error('Sample error text to copy and paste')); } },
	'shop': { desc: '3000 냥 and 30 units: the full shop (Upgrades section)', expect: '[data-act="upgrade"]', setup(app) { reset(app, 3000); own(app, 30); app.shopTab = 'upgrades'; show(app, 'shop'); } },
	'shop-themes': { desc: 'Shop > Themes: some owned, chapter themes open', expect: '.th-grid .th[data-act="theme-preview"]', setup(app) { themed(app); app.shopTab = 'themes'; app.chaptersOpen = true; show(app, 'shop'); } },
	'shop-particles': { desc: 'Shop > Particles: try, buy, use', expect: '.pt-list [data-act="theme-try"]', setup(app) { reset(app, 3000); app.shopTab = 'particles'; show(app, 'shop'); } },
	'theme-preview': { desc: 'Try a theme before buying it (Las Vegas)', expect: '#modal .th-sample .card', setup(app) { reset(app, 3000); app.shopTab = 'themes'; show(app, 'shop'); window.FC2ThemeView.preview(app, 'vegas'); } },
	'card-theme': { desc: 'A card in its chapter\'s theme; the Map and Study lists show corner marks', expect: '#card[data-theme]', setup(app) { themed(app); show(app, 'play'); } },
	'theme-pick': { desc: 'The picker behind 🎨 on a card', expect: '#modal [data-act="theme-set"]', setup(app) { themed(app); show(app, 'play'); window.FC2ThemeView.pick(app, 'card', app.card.id); } },
	'ascend': { desc: 'Enough stars banked to ascend', expect: '[data-act="ascend"]:not([disabled])', setup(app) { reset(app); app.shopTab = 'upgrades'; own(app, 12).forEach(id => setUnit(app, id, 1, 0, 1)); show(app, 'shop'); } },
	'levelup': { desc: 'One answer away from a level up', expect: '.k-learn', setup(app) { reset(app); own(app, 6); app.g.xp = G.xpToNext(1) - 1; show(app, 'play'); } },
	'study': { desc: 'Study tab: the newest study group unlocked, a few new and review units done', expect: '.study-units .su', setup(app) {
		reset(app); own(app, 6); app.core.setStudy(''); const rows = app.core.studyStatus() || [];
		rows.filter(r => r.core).slice(0, 3).forEach(r => setUnit(app, r.id, 2)); rows.filter(r => !r.core).slice(0, 4).forEach(r => setUnit(app, r.id, 0, 0, 1, 3));
		show(app, 'study');
	} },
	'study-progress': { desc: 'Play with study progress: some solid units, today\'s gain, a negative learning score, a round of mixed cards', expect: '#study-strip .bar', setup(app) {
		reset(app); own(app, 6); app.core.setStudy(''); const rows = app.core.studyStatus() || [];
		rows.slice(0, 12).forEach(r => setUnit(app, r.id, 1, 0, 1));
		if (rows[12]) { setUnit(app, rows[12].id, 0, 0, 1, -5); app.session.front.push(rows[12].id); }
		app.g.studyDay = { day: app.clock.day(), cards: 14, solid: 5 };
		Object.assign(app.session.round, { n: 5, kinds: [1, 1, 0, 1, 0] });
		show(app, 'play');
	} },
	'raise-score': { desc: 'A negative score pill tapped: pay 100 냥 to raise it by 1', expect: '#modal [data-act="raise-ok"]', setup(app) {
		reset(app); const [id] = own(app, 6); setUnit(app, id, 0, 0, 1, -5); app.session.front.push(id);
		show(app, 'play'); app.act('raise');
	} },
	'report': { desc: 'User Report form, opened from the back of a card', expect: '#modal #report-text', setup(app) {
		reset(app); own(app, 6); show(app, 'play'); app.flip(); app.act('report-open');
	} },
	'report-key': { desc: 'Developer\'s phone: the code of this phone\'s report key', expect: '#modal #report-code', setup(app) {
		reset(app); show(app, 'menu');
		app.reportKey = { jwk: {}, pub: { x: 'x', y: 'y' }, code: '0DEM-0DEM-0DEM-0DEM' };   // a sample: it cannot sign
		app.act('report-key');
	} },
	'study-away': { desc: 'Play when no study card is due: the study strip says so and the card is tagged Other', expect: '#study-strip.away', setup(app) {
		reset(app); app.core.setStudy(''); const f = app.core.studyInfo();
		if (f) for (const id of app.g.owned) if (f.units.has(id)) setUnit(app, id, 1, 0, 1);
		const out = app.pullCandidates().slice(0, 3).map(c => c.id); app.g.owned.push(...out);
		out.forEach(id => setUnit(app, id, 1, 0, 70));
		show(app, 'play');
	} },
	'card-tally': { desc: 'Back of a card: right vs wrong count, Bonus Points and Clear', expect: '#tally [data-act="tally-clear"]', setup(app) {
		reset(app); own(app, 6); show(app, 'play');
		const id = app.card.id;
		app.g.tally = { [id]: [4, 2] }; app.g.bonus = { [id]: 3 };
		app.flip();
	} },
	'map-bonus': { desc: 'Map with a Bonus Points score', expect: '#bonus-total', setup(app) {
		reset(app); const ids = own(app, 6);
		app.g.bonus = { [ids[0]]: 5, [ids[1]]: 2 };
		show(app, 'map');
	} },
	'telemetry': { desc: 'Menu > Telemetry with records waiting, after a failed submission (offers a file)', expect: '#tel-panel [data-act="tel-save"]', setup(app) {
		reset(app); own(app, 6);
		for (const id of app.g.owned.slice(0, 3)) app.core.logEvent('an', { u: id, m: 'l', v: 1, ms: 2400 });
		show(app, 'menu');
		app.telFailed('sample: the phone is offline (debug scene)');
	} },
	'cloud-save': { desc: 'Menu > Cloud save with a slot made and a name typed (nothing is uploaded)', expect: '#cloud-panel [data-act="cloud-upload"]', setup(app) {
		reset(app); own(app, 6);
		app.cloud = { id: 'mj0k3x9aq7', key: 'debugscenekeynotreal00000', name: 'Debug player', at: Date.now() - 3600e3, bytes: 52000 };
		show(app, 'menu'); app.act('cloud-open');
	} },
	'line-review': { desc: 'Line review from listen_practice/ ("Review language"): only that line\'s units, with a progress bar', expect: '.review-bar', setup(app) {
		reset(app); const ids = own(app, 6);
		app.core.startReview(ids.slice(0, 3), { back: '../listen_practice/index.html', title: '1-1 · Line 2' });
		show(app, 'play');
	} },
	'line-review-done': { desc: 'Line review finished: the big "Back to the listening test" card', expect: '.review-done [data-act="review-back"]', setup(app) {
		reset(app); const ids = own(app, 6);
		app.core.startReview(ids.slice(0, 2), { back: '../listen_practice/index.html', title: '1-1 · Line 2' });
		ids.slice(0, 2).forEach(id => app.core.reviewMark(id));
		show(app, 'play');
	} },
	'names': { desc: 'Menu > Names in examples: course names to tick, your own names to add', expect: '[data-name-id]', setup(app) { reset(app); show(app, 'menu'); app.act('names-open'); } }
};

function list(app) {
	app.openModal('Debug scenes', `<p class="muted">Open <code>?debug=name</code>. Progress is kept apart from your real game.</p><ul class="dbg-list">${
		Object.entries(scenes).map(([k, s]) => `<li><a href="?debug=${k}"><b>${k}</b></a> <small class="muted">${s.desc}</small></li>`).join('')}</ul>`);
}

function apply(app, name) {
	const scene = scenes[name];
	if (scene) scene.setup(app); else { reset(app); show(app, 'map'); list(app); }
	if (typeof document !== 'undefined' && !document.getElementById('dbg-badge')) {   // shown for the scene list too: you always know you are on a debug page
		const b = document.createElement('a');
		b.id = 'dbg-badge'; b.href = '?debug'; b.textContent = 'DEBUG: ' + (scene ? name : 'scene list') + (/[?&]persist\b/.test(location.search) ? '' : ' - nothing is saved');
		b.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99;font:bold 13px monospace;color:#fff;background:#c0392b;padding:4px 8px;text-align:center;text-decoration:none';
		document.body.appendChild(b);
	}
}

window.FC2Debug = { scenes, apply, names: Object.keys(scenes) };
})();
