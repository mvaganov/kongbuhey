#!/usr/bin/env node
/**
 * fc2 UI test (jsdom): loads fc2/index.html like a phone would and plays it through the real click handlers.
 * Node tests of game.js cannot see wiring bugs (a renamed data-act, a missing export, a handler that throws).
 * Covers: first free pull, one learning card, a promotion trial, the number sound board unlock and quiz.
 * Layout and animation are not checked (no canvas or real speech in jsdom): look at those on the phone.
 * Runs in the default suite (about 30 s on a slow disk, almost all of it jsdom loading). `--static` skips the jsdom run.
 *
 * @stage apps
 * @name fc2 UI (jsdom playthrough)
 * @order 40
 */
'use strict';

const path = require('path');
const ROOT = path.resolve(__dirname, '..');

let passed = 0, failed = 0;
const assert = (c, m) => { if (c) { passed++; console.log(`  [PASS] ${m}`); } else { failed++; console.error(`  [FAIL] ${m}`); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await wait(50); } return false; };

(async () => {
	console.log('======================================================');
	console.log('          FC2 UI TEST (jsdom, fc2/index.html)         ');
	console.log('======================================================');
	if (process.argv.includes('--static')) { console.log('  (skipped: --static)'); return; }

	const { JSDOM, VirtualConsole } = require('jsdom');
	const errors = [];
	const vc = new VirtualConsole();
	vc.on('jsdomError', e => errors.push(((e.detail && e.detail.message) || e.message) + (e.type ? ` [${e.type}]` : '')));
	const said = [];
	const page = path.join(ROOT, 'fc2', 'index.html');
	const dom = await JSDOM.fromFile(page, {
		url: require('url').pathToFileURL(page).href + '?debug&persist',   // debug mode: its own storage namespace and the scene list; &persist lets it save (a plain ?debug page never writes)
		runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
		beforeParse(w) {
			const mem = new Map();   // file:// pages have no localStorage in jsdom: give it one so a reload can be simulated
			Object.defineProperty(w, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true, writable: true });
			w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
			w.SpeechSynthesisUtterance = function(t) { this.text = t; };
			Object.defineProperty(w, 'speechSynthesis', { value: { speak: u => said.push(u.text), cancel() {}, getVoices: () => [] }, configurable: true });
		}
	});
	const w = dom.window, d = w.document;
	await new Promise(r => w.addEventListener('load', r));
	await w.fc2App.ready;
	const app = w.fc2App, G = w.FC2Game;
	const click = sel => { const el = d.querySelector(sel); if (!el) throw new Error('missing ' + sel); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); };
	// Every generateFor queues background quiz building (prefetchSoon) that blocks the event loop for seconds in jsdom and starves later
	// steps' timers. A step that generates many times runs inside quiet(): prefetch is stubbed and the options are restored even on failure.
	const quiet = async fn => {
		const prefetch = app.prefetchSoon, opts = { ...app.opts };
		app.prefetchSoon = () => {};
		try { return await fn(); } finally { app.prefetchSoon = prefetch; Object.assign(app.opts, opts); }
	};
	// The app's animation timers (bonus chips up to 3.6 s, the number board's next-number delay) run 10x faster inside fast(): the order of
	// events is kept, the waiting is not (it was half of this suite's run time).
	const fast = async fn => {
		const st = w.setTimeout;
		w.setTimeout = (f, ms, ...a) => st.call(w, f, Math.ceil((ms || 0) / 10), ...a);
		try { return await fn(); } finally { w.setTimeout = st; }
	};
	const step = async (name, fn) => { try { await fn(); } catch (e) { assert(false, `${name}: ${e.message}`); } };

	await step('boot', async () => {
		assert(app.debug === '' && !d.querySelector('#modal').classList.contains('hidden'), '?debug opens the scene list');
		app.closeModal();
		const tabs = app.core.studyGroups().length ? 6 : 5;   // the 📖 Study tab exists when a study group does
		assert(d.querySelectorAll('#tabs .tab').length === tabs && d.querySelector('#screen .play-big, #screen [data-act="tab"]'), `boots to a Map with ${tabs} tabs and a call to action`);
	});

	await step('build stamp', async () => {
		app.go('menu');
		const el = d.querySelector('#build-stamp');
		assert(w.FC2Version && el && el.textContent.includes(w.FC2Version.hash) && /\d{4}-\d\d-\d\d \d\d:\d\d/.test(el.textContent), 'the Menu ends with the build stamp (hash and time)');
		app.go('map');
	});

	await step('names in examples', async () => {
		app.go('menu');
		click('[data-act="names-open"]');
		const box = d.querySelector('[data-name-id]');
		assert(box && box.checked, 'Menu > Names lists the course names, ticked');
		box.checked = false; box.dispatchEvent(new w.Event('change', { bubbles: true }));
		assert(app.opts.names.off.includes(Number(box.dataset.nameId)), 'unticking a name switches it off in the options');
		d.querySelector('#name-ko').value = '민지'; d.querySelector('#name-en').value = 'Minji';
		click('[data-act="name-add"]');
		assert(app.opts.names.custom.some(c => c.ko === '민지') && d.querySelector('[data-act="reload"]'), 'adding a name saves it and offers a reload to use it');
		click('[data-act="name-rm"]');
		assert(!app.opts.names.custom.length, 'removing a custom name deletes it');
		app.opts.names = { off: [], custom: [] };
		app.closeModal();
	});

	await step('pull', async () => {
		app.go('shop');
		const coins0 = app.g.coins, owned0 = app.g.owned.length;
		const study = app.core.studyUnits() || new Set();
		assert(owned0 > 0 && app.g.owned.every(id => app.units.get(id)[w.DATA_SCHEMA.SemanticData].alwaysUnlocked || study.has(id)), 'a new game starts with the always-unlocked core units (~아요, ~습니다, 은/는, 이/가, 을/를) and the Study tab\'s group');
		click('[data-act="pull"]');
		assert(app.g.owned.length === owned0 + G.pullSize(app.g) && app.g.pulls === 1 && app.g.coins === coins0, 'the first pull is free and unlocks a pack of units');
		app.closeModal();
	});

	await step('study groups: the Study tab ticks one or more groups, unlocks them at once and lists their new and review units', async () => {
		const groups = app.core.studyGroups();
		if (!groups.length) return;
		assert(!d.querySelector(`[data-pack] option[value="${G.BOOK_PACK}"]`), 'the Shop does not pull the study group (the Study tab unlocks it)');
		app.go('menu');
		assert(!d.querySelector('select[data-opt="focus"], select[data-opt="study"]'), 'the Menu has no study select');
		app.go('study');
		const tick = (gid, on) => { const box = d.querySelector(`input[data-study-id="${gid}"]`); box.checked = on; box.dispatchEvent(new w.Event('change', { bubbles: true })); };
		const boxes = d.querySelectorAll('input[data-study-id]');
		assert(boxes.length === groups.length && !d.querySelector('select[data-study]'), 'the Study tab has one checkbox per group (no drop-down)');
		const newest = groups[groups.length - 1].id;
		assert(d.querySelector(`input[data-study-id="${newest}"]`).checked && [...boxes].filter(b => b.checked).length === 1, 'by default only the newest group is ticked');
		if (groups.length > 1) {
			tick(groups[0].id, true);
			assert(app.core.studySelectedIds().join() === [groups[0].id, newest].join() && app.core.studyInfo().groups.length === 2, 'ticking a second group studies both (exam review)');
			assert(d.querySelector(`input[data-study-id="${groups[0].id}"]`).checked, 'the tab redraws with both ticked');
			tick(groups[0].id, false);
		}
		const f = app.core.studyInfo(), names = app.core.hiddenIds();
		assert(f && [...f.units].filter(id => app.units.has(id) && !names.has(id)).every(id => app.g.owned.includes(id)), 'a ticked group has all its units unlocked (no pull)');
		const lists = d.querySelectorAll('.study-units'), rows = d.querySelectorAll('.study-units .su');
		assert(lists.length === 2 && rows.length === app.core.studyStatus().length, 'the tab lists the new units and the review units');
		const rdEl = d.querySelector('.readiness .ready-pct'), rd = app.core.readiness();
		assert(rdEl && rdEl.textContent === `${rd.pct}%` && app.core.studySelectedIds().every(gid => d.querySelector(`input[data-study-id="${gid}"]`).closest('li').querySelector('.ready-pct')),
			'the Study tab shows exam readiness for the ticked groups, and per ticked group');
		const only = d.querySelector('input[data-opt="studyOnly"]');
		assert(only && !only.checked && app.opts.studyOnly === false, 'the Study tab has "Study cards only", off by default');
		only.checked = true; only.dispatchEvent(new w.Event('change', { bubbles: true }));
		assert(app.opts.studyOnly === true && [...app.core.playSet().keys()].every(u => f.units.has(u)), 'turning it on limits Play to the group');
		const share = d.querySelector('select[data-opt="studyShare"]');
		assert(share && share.disabled, 'the study share has no effect with Study cards only, so it is disabled');
		const only2 = d.querySelector('input[data-opt="studyOnly"]') || only;
		only2.checked = false; only2.dispatchEvent(new w.Event('change', { bubbles: true }));
		assert(app.opts.studyOnly === false, 'and off again');
		const id = Number(rows[0].dataset.id);
		assert(f.core.has(id), 'new units are listed first');
		click(`.study-units .su[data-id="${id}"]`);
		assert(app.tab === 'play' && app.card && app.card.id === id, 'tapping a unit reviews it next');
		assert(/solid/.test(d.querySelector('#study-strip').textContent) && /of every 4/.test(d.querySelector('#study-strip small').textContent) && d.querySelector('#card .origin.study'),
			'Play shows study progress and the guaranteed share, and tags the card as a study card');
		app.go('study');
		tick(newest, false);
		assert(Array.isArray(app.opts.study) && !app.opts.study.length && app.core.studyUnits() === null && !d.querySelector('.study-units'), 'unticking the last group turns study off');
		app.card = null; app.go('map');   // the group's units stay unlocked: the sentence-test steps below use its book examples
	});

	await step('pull along the Examples Critical Path', async () => {
		app.go('shop');
		const opt = d.querySelector(`[data-pack] option[value="${G.EXAMPLES_PACK}"]`);
		assert(opt, 'the Shop "From" list offers the Examples Critical Path');
		const sel = d.querySelector('[data-pack]');
		sel.value = G.EXAMPLES_PACK; sel.dispatchEvent(new w.Event('change', { bubbles: true }));
		assert(app.pullPack === G.EXAMPLES_PACK, 'choosing it sets the pull source');
		const saved = { coins: app.g.coins, owned: app.g.owned.slice(), pulls: app.g.pulls, blocked: app.core.pullBlocked };
		const path = w.examplesCriticalPath(app.g.owned, app.pullCandidates().map(c => c.id), G.pullSize(app.g));
		app.g.coins = 1e6; app.core.pullBlocked = () => '';
		click('[data-act="pull"]');
		assert(path.ids.every(id => app.g.owned.includes(id)), 'the pull unlocks the next units of the path');
		assert(path.after <= path.before || /verified example sentence/.test(d.querySelector('#modal').textContent), 'the reveal says how many example sentences became usable');
		app.closeModal();
		app.core.pullBlocked = saved.blocked; app.g.coins = saved.coins; app.g.owned = saved.owned; app.g.pulls = saved.pulls; app.pullPack = ''; app.save();
		app.go('menu');
		await until(() => { const el = d.querySelector('#ex-usable'); return el && /^\d[\d,]* \/ \d/.test(el.textContent); }, 5000);
		const cell = d.querySelector('#ex-usable');
		const want = app.core.examplesUsable();
		assert(cell && cell.textContent.replace(/,/g, '') === `${want.usable} / ${want.total}`, `Menu > Progress shows the verified example sentences ready (${cell ? cell.textContent : 'missing'})`);
	});

	await step('user reports', async () => {
		const sent = [], keepFetch = w.fetch, modal = () => !d.querySelector('#modal').classList.contains('hidden');
		let up = false;
		w.fetch = async (url, init) => { if (!up) throw new Error('offline'); sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ name: '-N1' }) }; };
		for (const tab of ['map', 'shop', 'slots', 'menu']) { app.go(tab); assert(d.querySelectorAll('#screen [data-act="report-open"] svg.rp-icon').length === 1, `the report button is on the ${tab}`); }
		assert(!d.querySelector('#hud [data-act="report-open"], #tabs [data-act="report-open"]'), 'it is not in the top bar or the tabs');
		app.go('shop'); app.shopTab = 'themes'; app.renderScreen(false); click('#screen [data-act="report-open"]');
		assert(modal() && /Shop · themes/.test(d.querySelector('#report-place').textContent) && !d.querySelector('#report-about'), 'the form says where it was opened');
		click('[data-act="report-send"]');
		assert(modal() && /few words/.test(d.querySelector('#report-msg').textContent), 'an empty report is not sent');
		const type = t => { const b = d.querySelector('#report-text'); b.value = t; b.dispatchEvent(new w.Event('input', { bubbles: true })); };
		type('more themes'); app.closeModal(); click('#screen [data-act="report-open"]');
		assert(d.querySelector('#report-text').value === 'more themes', 'closing the form keeps the text');
		click('[data-act="report-send"]');
		await until(() => /Saved on this phone/.test((d.querySelector('#toast') || {}).textContent || ''));
		assert(!modal() && app.local.get('reports', []).length === 1 && !sent.length, 'offline: the report waits on the phone');
		app.shopTab = 'units'; app.go('play'); if (app.card.mode === 'trial') app.card = null, app.pickCard();
		app.flip();
		assert(d.querySelector('#card .notes').nextElementSibling.matches('[data-act="report-open"]'), 'on a card it sits right below the notes');
		up = true; click('#card [data-act="report-open"]');
		const about = d.querySelector('#report-about'), id = app.card.id;
		assert(about.value === 'card' && about.options.length === app.card.sentences.length + 2, 'a card report can name the card, one example or the app');
		if (app.card.sentences.length) about.value = 'ex1';
		type('strange example'); click('[data-act="report-send"]');
		await until(() => sent.length === 2 && !app.local.get('reports', []).length);
		const [a, b] = sent.map(x => x.body.report);
		assert(a.text === 'more themes' && a.place === 'shop/themes' && a.about === 'app' && !a.card, 'back online: the waiting report goes first');
		assert(b.place === 'play/back' && b.card.u === id && b.card.mode === app.card.mode && b.ctx.lv === app.g.level && a.id !== b.id, 'a card report carries the place, the unit and the card state');
		assert(sent.every(x => /\/fc2_dbg\.json$/.test(x.url) && ['v', 'd', 'b', 'at', 'n', 'tsv'].every(k => k in x.body) && x.body.kind === 'report'), 'sent in the shape the database rules accept (a ?debug page to fc2_dbg)');
		assert(!modal() && app.local.get('reports', []).length === 0 && /Thank you/.test(d.querySelector('#toast').textContent), 'sent reports leave the phone');
		// The developer's phone: a key made in the Menu signs reports and adds "Do this now".
		const RK = require('../fc2/report_key.js'), node = require('crypto');
		if (!w.crypto.subtle) Object.defineProperty(w.crypto, 'subtle', { value: node.webcrypto.subtle, configurable: true });
		if (!w.TextEncoder) w.TextEncoder = TextEncoder;
		w.FC2ReportKey = RK;   // jsdom's own byte arrays are refused by Node's crypto: run the same module outside the page
		assert(sent.every(x => x.body.report && !x.body.sig) && !app.reportKey, 'without a key reports are not signed');
		app.go('menu'); click('#screen [data-act="report-open"]');
		assert(!d.querySelector('#report-now'), '"Do this now" is not offered without a key');
		click('[data-act="report-key"]'); click('[data-act="report-key-new"]');
		await until(() => d.querySelector('#report-code'));
		const key = app.local.get('reportkey', null);
		assert(key && d.querySelector('#report-code').textContent === key.code && !app.backupJson().includes(key.jwk.d), 'making a key shows its code; the key is not in the backup');
		app.go('map'); click('#screen [data-act="report-open"]');
		assert(!d.querySelector('[data-act="report-key"]') && !d.querySelector('#report-now').checked, '"Do this now" is offered, off by default; the key page is only in the Menu');
		d.querySelector('#report-now').checked = true; type('do it'); click('[data-act="report-send"]');
		await until(() => sent.length === 3);
		const got = require('../tools/user_reports.js').reportOf(sent[2].body);
		assert(got && got.key === key.code && got.now === 1 && got.text === 'do it' && !sent[2].body.report && !JSON.stringify(sent[2].body).includes(key.jwk.d), 'the computer verifies the signature; the private key is never sent');
		app.reportKey = null; app.local.set('reportkey', null);
		w.fetch = keepFetch; app.card = null; app.pickCard();
	});

	await step('learn a card', async () => {
		app.go('play');
		assert(app.card && app.card.mode !== 'trial', 'Play shows a learning card');
		const keep = app.unitOf(app.card.id);
		app.prog.set(app.card.id, { ...keep, score: -5, lastSeen: 1 }); app.renderScreen(false);
		assert(/Learning -5\/3/.test(d.querySelector('.playbar .mode').textContent), 'a negative learning score is shown as it is');
		const id0 = app.card.id, coins0 = app.g.coins, tap = sel => d.querySelector(sel).click(), open = () => !d.querySelector('#modal').classList.contains('hidden');
		app.g.coins = 50; tap('.playbar .mode');
		assert(!open() && app.unitOf(id0).score === -5 && app.g.coins === 50, 'too few coins: no dialog, nothing paid');
		app.g.coins = 1000; tap('.playbar .mode');
		assert(open() && d.querySelector('#raise-skip') && app.unitOf(id0).score === -5, 'tapping the negative pill asks first');
		d.querySelector('#raise-skip').checked = true; tap('#modal .btn[data-act="close-modal"]');
		assert(!open() && app.g.coins === 1000 && app.opts.raiseAsk !== false, 'Cancel pays nothing and keeps asking');
		tap('.playbar .mode'); tap('[data-act="raise-ok"]');
		assert(!open() && app.unitOf(id0).score === -4 && app.g.coins === 900 && /Learning -4\/3/.test(d.querySelector('.playbar .mode').textContent) && app.opts.raiseAsk !== false, 'paying raises the score by 1');
		tap('.playbar .mode'); d.querySelector('#raise-skip').checked = true; tap('[data-act="raise-ok"]'); tap('.playbar .mode');
		assert(!open() && app.unitOf(id0).score === -2 && app.g.coins === 700, '"Do not show this again" skips the dialog next time');
		tap('.playbar .mode'); tap('.playbar .mode');
		assert(app.unitOf(id0).score === 0 && !d.querySelector('.playbar button.mode') && app.card.id === id0 && app.card.side === 'front', 'at 0 the pill is no longer a button; the card stays');
		app.opts.raiseAsk = true; app.g.coins = coins0; app.updateHud();
		app.prog.set(app.card.id, keep); app.renderScreen(false);
		assert(!d.querySelector('.scorebar') && d.querySelector('#tabs [data-due="play"]'), 'the front has no score buttons; a countdown sits under Play');
		app.flip();
		assert(d.querySelectorAll('#actionbar .score').length === 5 && !d.querySelector('#screen .score') && d.querySelector('#screen').nextElementSibling.id === 'actionbar',
			'the score buttons sit between the scrolling area and the tabs, not inside the scroll');
		const real = app.nextDue, soon = app.clock.sec() + 3725;
		app.nextDue = { play: soon, study: null }; app.tickDue();
		assert(/^1h 0[12]m$/.test(d.querySelector('[data-due="play"]').textContent) && (!d.querySelector('[data-due="study"]') || d.querySelector('[data-due="study"]').textContent === '–'), 'the countdowns show the time left, or – when nothing is on its way');
		app.nextDue = { play: app.clock.sec() - 1, study: null }; app.tickDue();
		assert(JSON.stringify(app.nextDue) === JSON.stringify(real), 'a countdown that ran out recounts the tabs');
		click('[data-act="score"]');
		assert(app.g.totals.answers === 1 && app.g.coins > 0, 'scoring a card is recorded and pays coins');
		await until(() => app.card && !app.card.done);   // let the card swap finish
	});

	await step('sentence test', () => fast(async () => {
		app.session = app.newSession(); app.card = null; app.go('map'); app.go('play');
		assert(app.opts.onlyOwned === true, 'examples default to unlocked units only');
		// some units have no example from a 5-unit pack (that is expected): show a card that does
		// Show the card that was checked (a fresh generateFor would draw new examples), with a testable example first:
		// verified examples without an English frame have no test.
		const showTestable = () => {
			for (const i of app.g.owned) {
				const c = app.generateFor(i);
				app.card = { id: i };
				const at = c.sentences.findIndex(x => app.buildSentenceTest(x) && app.buildSentenceTest(x));   // twice: building is random, the background build must succeed too
				if (at < 0) continue;
				if (at > 0) c.sentences.unshift(...c.sentences.splice(at, 1));
				app.card = { id: i, mode: 'learn', st: 'new', side: 'front', shownAt: Date.now(), trial: null, ...c };
				app.renderScreen(false);
				return true;
			}
			return false;
		};
		// Some random 5-unit packs have no example with 3 distinct wrong answers (the app then says "try New examples"): widen the pack like later play does.
		for (let extra = 0; extra < 4 && !showTestable(); extra++) for (let i = 0; i < 15; i++) { const nid = (extra * 15 + i) * 7 + 3; if (!app.g.owned.includes(nid) && app.units.has(nid)) app.g.owned.push(nid); }
		assert(showTestable(), 'a pack has at least one unit with a testable example');
		const id = app.card.id, answers = app.g.totals.answers;
		const prefetched = await until(() => app.card.sentences[0].preTest && app.card.sentences[0].preTest.choices, 20000);
		const pre = prefetched ? app.card.sentences[0].preTest.choices : null;
		assert(prefetched, 'the quiz for a shown example is built in the background');
		assert(!d.querySelector('button[data-act="sent-test"]'), 'no separate 🎯 test button: the sentence is the button');
		const first = d.querySelector('.sentence .s-body'), word = first.querySelector('.s-ko a[data-unit]') || first.querySelector('.s-ko') || first;   // the first example: its quiz is the pre-built one
		word.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
		assert(pre && app.stest && app.stest.choices === pre, 'tapping a word in an example starts its quiz, using the pre-built one');
		click(`[data-act="stest-pick"][data-i="0"]`);
		assert(app.stest && !app.stest.done, 'a tap in the first moments after the quiz opens does not answer it');
		app.stest.readyAt = 0;
		const seenIds = [...new Set(app.stest.choices.flatMap(c => c.ids))].filter(u => app.g.owned.includes(u));
		assert(seenIds.length > 0 && seenIds.every(u => app.unitOf(u).lastSeen > 0), 'opening a test marks every unit in the sentence and its choices as seen');
		assert(app.stest && app.stest.choices.length === 4 && app.stest.choices.filter(c => c.ok).length === 1 && d.querySelectorAll('.sent-test .choice').length === 4, 'the test offers 4 translations, one right');
		assert(app.core.buildSentenceTest({ ...app.card.sentences[0], glossOk: false }) === null && !app.core.glossOk({ glossOk: false }), 'no quiz for a verified example without an English frame (its English is a word list that gives the answer away)');
		const others = w.FlashcardRender.unitIdsOf(app.stest.s).filter(u => u !== id && app.g.owned.includes(u)).length;
		const coins0 = app.g.coins, xp0 = app.g.xp + app.g.level * 1000;
		click(`[data-act="stest-pick"][data-i="${app.stest.choices.findIndex(c => c.ok)}"]`);
		const chips = await until(() => d.querySelectorAll('.bchip').length >= 1);
		assert(chips, 'a right answer shows the sentence-clear chips');
		const cardEl = d.querySelector('#card');
		assert(app.card.id === id && cardEl.classList.contains('back') && cardEl.querySelector('.unit-en') && !d.querySelector('.scorebar'),
			'during the bonus show the card is turned to its back (meaning visible), with no score buttons');
		const moved = await until(() => app.card && app.card.id !== id && !app.card.done);
		assert(moved && app.g.totals.answers - answers === 1 + others && app.g.coins > coins0 && app.g.xp + app.g.level * 1000 > xp0, 'a right answer gives the card unit and every other unit one correct answer each, then moves on');
		showTestable();
		const id2 = app.card.id, p2 = app.unitOf(id2).score;
		click('[data-act="sent-test"]'); app.stest.readyAt = 0;
		click(`[data-act="stest-pick"][data-i="${app.stest.choices.findIndex(c => !c.ok)}"]`);
		const a2 = app.g.totals.answers;
		await until(() => app.g.totals.answers > a2);
		assert(app.unitOf(id2).score < p2 || app.unitOf(id2).score === 0, 'a wrong answer counts as Missed it for the card');
		await until(() => app.card && !app.card.done);
	}));

	await step('reverse sentence test', () => fast(async () => {
		app.opts.reverse = true;
		let id, card;   // keep the checked card, testable example first (see showTestable)
		for (const i of app.g.owned) {
			const c = app.generateFor(i); app.card = { id: i };
			const at = c.sentences.findIndex(x => app.buildSentenceTest(x, true) && app.buildSentenceTest(x, true));
			if (at < 0) continue;
			if (at > 0) c.sentences.unshift(...c.sentences.splice(at, 1));
			id = i; card = c; break;
		}
		app.card = { id, mode: 'learn', st: 'new', side: 'front', shownAt: Date.now(), trial: null, ...card };
		app.renderScreen(false);
		click('[data-act="sent-test"]'); app.stest.readyAt = 0;
		const t = app.stest, hangul = /[\uAC00-\uD7A3]/;
		assert(t && t.rev && t.choices.length === 4 && t.choices.every(c => hangul.test(c.text)) && !hangul.test(d.querySelector('.s-big').textContent), 'in reverse mode the English is shown with 4 Korean sentences to choose from');
		click(`[data-act="stest-pick"][data-i="${t.choices.findIndex(c => c.ok)}"]`);
		await until(() => app.card && app.card.id !== id && !app.card.done);
		app.opts.reverse = false;
		await until(() => app.card && !app.card.done);
	}));

	await step('sense labels stay off the card', async () => {
		// "에 (location)": the label tells homonyms apart in data.js, but on a card it gives the meaning away (and speech read it aloud)
		const id = 132, spoken = [], speak = w.speakKorean;
		if (!app.g.owned.includes(id)) app.g.owned.push(id);
		w.speakKorean = t => { spoken.push(t); };
		try {
			app.opts.reverse = false; app.opts.reverseKnown = false;
			app.core.queueNext(id, true); app.card = null; app.go('play');
			const main = d.querySelector('#card .unit-main');
			assert(app.card && app.card.id === id && main && main.textContent.trim() === '에', `the card front shows 에 without (location): "${main && main.textContent}"`);
			click('[data-act="speak-unit"]');
			assert(spoken.length && spoken.every(t => !/[A-Za-z]/.test(t)), `speech gets the Korean only: ${JSON.stringify(spoken)}`);
		} finally { w.speakKorean = speak; app.opts.reverseKnown = true; app.card = null; }
	});

	await step('trial', async () => {
		const id = app.g.owned[0], now = Math.floor(Date.now() / 1000);
		app.session = app.newSession(); app.card = null;
		app.prog.set(id, { score: 3, tier: 0, lastCorrect: now - 5 * 3600, lastSeen: now - 5 * 3600 });
		app.g.h[id] = 0;
		app.g.owned = [id];
		app.go('map'); app.go('play');
		assert(app.card && app.card.mode === 'trial' && d.querySelectorAll('.choice').length === 4, 'a ripe unit that would promote shows a 4-choice trial');
		const right = app.card.trial.choices.findIndex(c => c.id === id);
		click(`[data-act="choose"][data-i="${right}"]`);
		assert(app.prog.get(id).tier === 1, 'passing the trial promotes the unit');
	});

	await step('trial choices are never the same answer', async () => {
		// 누구 "who" and 누가 "who (subject)" are one answer to the player: they must never share a trial.
		const norm = t => String(t).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
		const C = w.DATA_SCHEMA;
		app.g.owned = [...app.units.keys()];
		let bad = 0;
		for (const id of [30, 66]) {
			for (let i = 0; i < 40; i++) {
				const labels = app.buildTrial(id, 0).choices.map(c => norm(c.label));
				if (new Set(labels).size !== labels.length) bad++;
			}
		}
		assert(app.units.get(30)[C.English] === 'who', 'fixture unit 30 is "who"');
		assert(bad === 0, `no trial offers two answers that differ only by case, spacing or a parenthetical (${bad} bad)`);
	});

	await step('screen change clears the particle canvas', async () => {
		let cleared = 0;
		const orig = w.FC2Fx.clear;
		w.FC2Fx.clear = (...a) => { cleared++; return orig.apply(w.FC2Fx, a); };
		app.go('map'); app.go('play'); app.go('map');
		w.FC2Fx.clear = orig;
		assert(typeof orig === 'function' && cleared >= 3, `every tab switch clears the effects canvas (${cleared} clears for 3 switches)`);
	});

	await step('verified sentence queue', () => quiet(async () => {
		const V = w.verifiedSentenceGenerator, ids = V.getAllVerifiedSentences().map(t => t.id), Q = w.FC2Queue;
		const unit = 79;   // 공책: two verified templates fit it
		const fits = V.listVerifiedFitsForUnit(unit, []);
		assert(fits.length >= 2 && fits.every(r => r.slots.some(s => s.role === 'target' && s.unitId === unit)), `the unit has several fitting verified templates (${fits.length})`);
		app.opts.onlyOwned = false; app.opts.count = 3;
		// 1. the front of the queue is generated first, and a generated template goes to the back
		for (const front of [fits[0].templateId, fits[1].templateId]) {
			app.g.vq = Q.toFront([], ids, front);
			const first = app.generateFor(unit).sentences[0];
			assert(first && first.verifiedTemplateId === front, `the template at the front of the queue is generated first (${front})`);
			assert(app.g.vq.indexOf(front) > app.g.vq.length - 5, `a generated template moves to the back of the queue (${front} at ${app.g.vq.indexOf(front)}/${app.g.vq.length})`);
		}
		assert(app.g.vq.length === ids.length && new Set(app.g.vq).size === ids.length, 'the stored queue holds every template exactly once');
		// 2. repeated cards rotate through the templates instead of repeating one
		app.g.vq = [];
		const seen = new Set();
		for (let i = 0; i < 4; i++) for (const s of app.generateFor(unit).sentences) if (s.verifiedTemplateId) seen.add(s.verifiedTemplateId);
		assert(fits.every(r => seen.has(r.templateId)), 'every fitting template shows up across a few cards');
		// 3. the list view: ready sentences first, locked after; a single missing unit is highlighted, several list their grammar
		app.card = { id: unit, mode: 'learn', st: 'new', side: 'front', shownAt: Date.now(), trial: null, ...app.generateFor(unit) };
		app.go('play');
		const badges = [...d.querySelectorAll('.sentence')].map(li => li.querySelector('.s-src'));
		assert(badges.length === app.card.sentences.length && badges.every((b, i) => b && b.classList.contains(app.card.sentences[i].isVerifiedStructure ? 'verified' : 'generated')),
			'every example shows where it came from (📖 verified template, ⚙ generator)');
		const target = fits.map(r => ({ ...r, need: r.missing.map(m => m.unitId) })).sort((a, b) => a.need.length - b.need.length)[0];
		app.g.owned = [unit, ...target.need.slice(0, -1)];   // everything the sentence needs except one unit
		app.vqUnit = unit;
		click('[data-act="vq-open"]');
		assert(!d.querySelector('#modal').classList.contains('hidden') && d.querySelectorAll('.vq-row').length === fits.length, 'the Queue button opens one row per fitting verified sentence');
		let rows = [...d.querySelectorAll('.vq-row')];
		assert(rows.every(r => r.querySelector('.vq-ok, .vq-lock')) && d.querySelector('.vq-grip') && d.querySelector('[data-act="vq-front"]') && d.querySelector('[data-act="vq-back"]'), 'rows show a status, a drag grip and Front / Back buttons');
		const lockedAfterReady = rows.map(r => r.classList.contains('locked')).every((l, i, a) => !l || a.slice(i).every(Boolean));
		assert(lockedAfterReady, 'sentences the owned units can build come before the ones that need an unlock');
		const one = rows.find(r => r.dataset.tid === target.templateId);
		assert(one && one.querySelector('.vq-lock:not(.many) .vq-chip.need'), 'a sentence missing exactly one unit highlights that unit');
		// Grammar has no chip in the sentence row, so a lock on several units lists the missing grammar (a phone has no hover title).
		const byTid = new Map(app.vqRows().map(r => [r.templateId, r]));
		const many = rows.filter(r => r.querySelector('.vq-lock.many'));
		assert(many.length > 0 || fits.length < 2, 'some sentence is missing several units (needed to test the lock line)');
		assert(many.every(r => { const m = byTid.get(r.dataset.tid).missing, g = m.filter(x => x.slotIndex === null).length; return r.querySelectorAll('.vq-lock.many .vq-chip.need').length === g && (g > 0 || /red word/.test(r.textContent)); }),
			'a sentence missing several units names each missing grammar unit as a chip and counts the missing words');
		// 4. reordering: Front / Back buttons and the drag move
		const tids = () => [...d.querySelectorAll('.vq-row')].map(r => r.dataset.tid);
		const group = r => r.classList.contains('locked');
		const sameGroup = [...d.querySelectorAll('.vq-row')].filter(r => group(r) === group([...d.querySelectorAll('.vq-row')].at(-1)));
		assert(sameGroup.length >= 2, 'two sentences share a group (needed to test reordering)');
		const [a, b] = sameGroup.map(r => r.dataset.tid), before = tids();
		click(`[data-act="vq-front"][data-tid="${b}"]`);
		assert(tids().indexOf(b) < tids().indexOf(a) && app.g.vq.indexOf(b) === 0, 'Front puts the sentence first in the queue and in the list');
		click(`[data-act="vq-back"][data-tid="${b}"]`);
		assert(tids().indexOf(b) > tids().indexOf(a) && app.g.vq.at(-1) === b, 'Back puts the sentence last in the queue');
		app.vqMove(b, 'near', a, false);
		assert(tids().indexOf(b) === tids().indexOf(a) - 1, 'a drag drop before another row puts it directly ahead');
		app.vqMove(b, 'near', a, true);
		assert(tids().indexOf(b) === tids().indexOf(a) + 1, 'a drop after another row puts it directly behind');
		assert(before.length === tids().length, 'reordering never adds or drops rows');
		// 5. the queue order is what the next generation uses
		app.g.vq = Q.toFront(app.g.vq, ids, b);
		assert(app.generateFor(unit).sentences[0].verifiedTemplateId === b, 'the order set in the list decides the next generated sentence');
		app.closeModal();
	}));

	await step('availability: any fitting unlocked word opens a slot; cached; swept in slices', () => quiet(async () => {
		const V = w.verifiedSentenceGenerator, tpls = V.getAllVerifiedSentences(), ids = tpls.map(t => t.id);
		// 1. A slot is open when ANY unlocked unit fits it, not only the textbook word.
		let found = null;
		for (const tpl of tpls) {
			const words = tpl.slots.map((slot, index) => ({ slot, index })).filter(x => typeof x.slot.originalUnitId === 'number');
			if (words.length < 2) continue;
			const target = words[0].slot.originalUnitId;
			if (!V.findMatchingTemplatesForUnit(target).some(m => m.template.id === tpl.id && m.slotIndex === words[0].index)) continue;
			const owned = new Set([target]);
			for (const g of tpl.slots.flatMap(sl => sl.grammar || [])) if (typeof g.unitId === 'number') owned.add(g.unitId);
			const swapped = [];
			for (const x of words.slice(1)) {
				const alt = V.getSlotCandidates(x.slot, {}).candidates.map(u => u[w.DATA_SCHEMA.Id]).find(id => id !== x.slot.originalUnitId);
				if (alt !== undefined) { owned.add(alt); swapped.push(x.slot.originalUnitId); }
			}
			if (swapped.length !== words.length - 1) continue;
			const row = V.listVerifiedFitsForUnit(target, owned).find(r => r.templateId === tpl.id);
			if (row && !row.missing.length) { found = { tpl, target, owned, swapped }; break; }
		}
		assert(found && found.swapped.every(id => !found.owned.has(id)), 'found a sentence whose textbook words are locked but other unlocked words fit its slots');
		if (found) {
			const r = V.generateVerifiedSentencesForUnit(found.target, 3, { onlyFromSet: true, allowedUnitIds: new w.Set([...found.owned]), queueOrder: [found.tpl.id, ...ids.filter(i => i !== found.tpl.id)] });
			const first = r.sentences[0];
			assert(first && first.verifiedTemplateId === found.tpl.id, 'that sentence is generated');
			assert(first && first.unitIds.every(id => found.owned.has(id)), `it uses only unlocked units (${first && first.ko})`);
		}
		// 2. Unlocking a unit re-checks only the locked slots against that one unit, in small slices.
		V.syncOwnedUnits([]);
		V.syncOwnedUnits([30]);
		let slices = 0;
		while (V.availabilityStep(0)) slices++;
		const before = V.getAvailabilityStats();
		assert(slices > 5 && before.entries === ids.length, `the first sweep is spread over many slices (${slices}) and covers every template (${before.entries})`);
		const rowsFor = () => JSON.stringify(V.listVerifiedFitsForUnit(79, [30, 80]).map(r => [r.templateId, r.missing]));
		V.syncOwnedUnits([30, 80]);
		const lazy = rowsFor();   // read before any sweep: catches up on demand
		while (V.availabilityStep(0)) slices++;
		const after = V.getAvailabilityStats();
		assert(after.slotComputes === before.slotComputes, 'an unlock recomputes no slot from scratch');
		assert(after.unitChecks - before.unitChecks <= before.lockedSlots, `an unlock checks only the new unit against locked slots (${after.unitChecks - before.unitChecks} checks, ${before.lockedSlots} locked slots)`);
		assert(after.lockedSlots < before.lockedSlots, `the new unit opens some locked slots (${before.lockedSlots} -> ${after.lockedSlots})`);
		V.syncOwnedUnits([]); V.syncOwnedUnits([30, 80]);   // cold recompute for comparison
		assert(rowsFor() === lazy, 'the incrementally updated cache gives exactly the cold-computed answer');
	}));

	await step('number board', () => fast(async () => {
		app.closeModal();
		app.g.coins = 25; app.go('shop');
		assert(!(app.g.games || {}).numbers && d.querySelector('[data-act="nb-buy"]'), 'the number board is locked and offered in the shop');
		click('[data-act="nb-buy"]');
		assert(app.g.coins === 15 && app.g.games.numbers === 1, 'buying costs 10 and unlocks it');
		assert(d.querySelectorAll('[data-act="nb-pick"]').length === 13 && said.at(-1) === app.nb.q.ko, 'the board shows 12 buttons plus 0 and speaks the number');
		const q = app.nb.q;
		click(`[data-act="nb-pick"][data-v="${q.n}"]`);
		assert(said.at(-1) === G.numberWord(q.sys, q.n), 'tapping a number speaks it');
		assert(app.nb.streak === 1 && app.nb.right === 1, 'a correct tap starts a streak');
		assert(await until(() => app.nb.done === false), 'the next number follows automatically');
		const q2 = app.nb.q;
		click(`[data-act="nb-pick"][data-v="${q2.n === 1 ? 2 : 1}"]`);
		assert(app.nb.streak === 0 && app.nb.total === 2 && app.g.games.numbersBest === 1, 'a wrong tap resets the streak and keeps the best');
		// Closing the board and opening another modal before its next-number timer fires: the board must not reopen over it
		// (it did, and made the later "force save" checks flaky).
		app.closeModal(); app.openModal('Other modal', '<p>other</p>');
		await wait(300);   // past the board's next-number timer (2 s, 10x faster in fast())
		assert(d.querySelector('#modal h2').textContent === 'Other modal', 'the number board timer does not reopen the board over another modal');
		app.closeModal();
	}));

	await step('reload', async () => {
		// Simulate closing and reopening the page: flush as pagehide would, then start a second app over the same storage.
		app.g.coins += 7; app.save(); app.flush();
		const root2 = d.querySelector('#app').cloneNode(true); root2.id = 'app2'; d.body.appendChild(root2);
		const applyScene = w.FC2Debug.apply; w.FC2Debug.apply = () => {};   // a real reload has no scene to apply
		const app2 = new w.FC2App(root2);
		await app2.ready;
		assert(app2.g.coins === app.g.coins && app2.g.level === app.g.level && app2.g.owned.join() === app.g.owned.join(), 'after a reload the coins, level and unlocked units are all still there');
		const same = [...app.prog].every(([id, u]) => { const v = app2.prog.get(id); return v && v.score === u.score && v.tier === u.tier && v.lastCorrect === u.lastCorrect && v.lastSeen === u.lastSeen; });
		assert(same && app.prog.size > 0, 'after a reload every unit keeps its score, tier, last correct and last seen');
		assert(app2.session.combo === app.session.combo && app2.session.round.n === app.session.round.n, 'after a reload the combo and round progress are still there');
		assert(app2.g.games.numbers === 1 && app2.g.games.numbersBest === app.g.games.numbersBest, 'after a reload the number board unlock and best streak are still there');
		w.localStorage.setItem('kb.fc2.dbg.game', '{not json');
		const before = d.querySelectorAll('#errbox').length;
		new w.FC2App(d.querySelector('#app').cloneNode(true));
		await wait(50);
		w.FC2Debug.apply = applyScene;
		assert(d.querySelectorAll('#errbox').length === 1 && before === 0 && w.localStorage.getItem('kb.fc2.dbg.game.corrupt') === '{not json', 'a corrupt save shows the error panel and keeps a copy of the raw text');
		d.querySelector('#errbox [data-err="dismiss"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
		assert(!d.querySelector('#errbox'), 'the error panel can be dismissed');
		// a stale cached index.html without store.js: the app still starts, and says why reload safety is off
		w.localStorage.removeItem('kb.fc2.dbg.game.corrupt'); w.localStorage.setItem('kb.fc2.dbg.game', JSON.stringify(app.g));
		const store = w.FC2Store; w.FC2Debug.apply = () => {}; delete w.FC2Store;
		const app3 = new w.FC2App(d.querySelector('#app').cloneNode(true));
		await app3.ready; await wait(50);
		w.FC2Store = store; w.FC2Debug.apply = applyScene;
		assert(/store\.js did not load/.test((d.querySelector('#errbox textarea') || {}).value || '') && app3.g, 'a missing store.js shows a clear error but the app still starts');
	});

	await step('unit editor and recovery', async () => {
		const id = app.g.owned[0], ch = (sel, v) => { const el = d.querySelector(sel); el.value = v; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
		app.go('map');
		app.tileModal(id);
		click('[data-act="unit-edit"]');
		assert(d.querySelector('[data-edit="score"]') && d.querySelector('[data-edit="tier"]') && d.querySelector('[data-edit="h"]') && d.querySelectorAll('[data-act="unit-now"]').length === 2, 'Edit values shows a score field, a star dropdown, a harvest field and two Set to now buttons');
		ch('[data-edit="score"]', '7'); ch('[data-edit="tier"]', '2'); ch('[data-edit="h"]', '1');
		app.prog.set(id, { ...app.unitOf(id), lastCorrect: 0, lastSeen: 0 });
		click('[data-act="unit-now"][data-col="lastCorrect"]'); click('[data-act="unit-now"][data-col="lastSeen"]');
		const u = app.unitOf(id), now = Math.floor(Date.now() / 1000);
		assert(u.score === 7 && u.tier === 2 && app.g.h[id] === 1 && Math.abs(u.lastCorrect - now) < 5 && Math.abs(u.lastSeen - now) < 5, 'the editor sets score, star level, harvest count and both timestamps');
		assert(JSON.parse(w.localStorage.getItem('kb.fc2.dbg.prog'))[id][0] === 7, 'an edit is saved to the progress copy immediately');
		ch('[data-edit="score"]', '99');
		assert(app.unitOf(id).score === 10, 'an out-of-range score is clamped');
		app.closeModal();

		// mirror safety: a stale page without store.js must not blank the saved progress, and an empty prog never replaces a non-empty mirror
		const keep = w.localStorage.getItem('kb.fc2.dbg.prog'), St = w.FC2Store;
		delete w.FC2Store; app.writeMirror(); w.FC2Store = St;
		assert(w.localStorage.getItem('kb.fc2.dbg.prog') === keep, 'with store.js missing the progress copy is left untouched');
		const saved = app.prog; app.prog = new Map(); app.writeMirror(); app.prog = saved;
		assert(w.localStorage.getItem('kb.fc2.dbg.prog') === keep, 'an empty progress never replaces a non-empty copy');

		// recovery: lose everything here, find it in the other save (the normal page's namespace) and restore it
		w.localStorage.setItem('kb.fc2.v1.prog', keep);
		app.prog = new Map(); app.dbPacked = {}; app.snaps = [];
		w.localStorage.setItem('kb.fc2.dbg.prog', '{}');
		click('[data-act="tab"][data-tab="menu"]');
		click('[data-act="recover-open"]');
		const rows = d.querySelectorAll('[data-act="recover"]');
		assert(rows.length >= 1 && /normal page/.test(d.querySelector('#modal').textContent), 'the Recovery panel lists the other save');
		click('[data-act="recover"][data-i="0"]');
		const back = app.unitOf(id);
		assert(back.score === 10 && back.tier === 2 && app.g.owned.includes(id), 'Restore brings the unit progress back');
		app.closeModal();
		app.go('map');
	});

	await step('line review from listen_practice: ?review=<ids>&back=<url> starts it on Play; an off-site back is dropped', async () => {
		const openWith = async (query, mem) => {
			const dom = await JSDOM.fromFile(page, {
				url: require('url').pathToFileURL(page).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
				beforeParse(w) {
					Object.defineProperty(w, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true, writable: true });
					w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
					w.SpeechSynthesisUtterance = function(t) { this.text = t; };
					Object.defineProperty(w, 'speechSynthesis', { value: { speak() {}, cancel() {}, getVoices: () => [] }, configurable: true });
				}
			});
			await new Promise(r => dom.window.addEventListener('load', r));
			await dom.window.fc2App.ready;
			return dom.window;
		};
		const mem = new Map([['kb.fc2.v1.game', JSON.stringify({ v: 1, coins: 7, owned: [] })]]);
		const back = require('url').pathToFileURL(path.join(path.dirname(page), '..', 'listen_practice', 'index.html')).href + '#line=1';
		let w = await openWith('?' + new URLSearchParams({ review: '2,16', back, title: 'Invented · Line 2' }), mem);
		let a = w.fc2App;
		assert(a.core.review && a.core.review.ids.join() === '2,16' && a.core.review.back === back, 'the review starts with its units and the way back');
		assert(a.tab === 'play' && w.document.querySelector('.review-bar') && [2, 16].includes(a.card && a.card.id), 'Play opens on a card of the line');
		assert(a.g.owned.includes(2) && a.g.owned.includes(16), 'the line\'s units are unlocked');
		assert(JSON.parse(mem.get('kb.fc2.v1.review')).ids.length === 2, 'the review is saved (a reload continues it)');
		w.close();
		w = await openWith('', mem); a = w.fc2App;
		assert(a.core.review && a.tab === 'play', 'a reload without the parameters continues the review');
		w.close();
		w = await openWith('?' + new URLSearchParams({ review: '2', back: 'https://elsewhere.invalid/x' }), mem); a = w.fc2App;
		assert(a.core.review && a.core.review.back === '', 'a back address on another site is never used');
		w.close();
	});

	await step('debug pages never save', async () => {
		// Regression: opening ?debug=<scene> staged a fake game and the debug page then saved it over the real progress.
		const writes = [], prog = JSON.stringify({ 5: [7, 2, 100, 100] }), mem = new Map([['kb.fc2.dbg.prog', prog], ['kb.fc2.dbg.game', JSON.stringify({ v: 1, coins: 4242, owned: [5] })]]);
		const dom2 = await JSDOM.fromFile(page, {
			url: require('url').pathToFileURL(page).href + '?debug=harvest-card', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
			beforeParse(w2) {
				Object.defineProperty(w2, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { writes.push(k); mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true, writable: true });
				w2.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
				w2.SpeechSynthesisUtterance = function(t) { this.text = t; };
				Object.defineProperty(w2, 'speechSynthesis', { value: { speak() {}, cancel() {}, getVoices: () => [] }, configurable: true });
			}
		});
		await new Promise(r => dom2.window.addEventListener('load', r));
		await dom2.window.fc2App.ready;
		const a2 = dom2.window.fc2App;
		a2.save(); a2.flush(); a2.markSeen([a2.g.owned[0]]);
		await wait(450);
		const staged = a2.g.owned.length > 0 && a2.g.coins !== 4242;
		dom2.window.close();
		assert(staged && writes.length === 0 && mem.get('kb.fc2.dbg.prog') === prog, 'a ?debug scene page replaces the game in memory but writes nothing to storage');
	});

	await step('normal page: saved-elsewhere card and damaged database', async () => {
		// The player's real progress ended up in the ?debug save: the normal page must notice and offer it, not show an empty map.
		const rich = {}; for (let i = 0; i < 8; i++) rich[10 + i] = [5, 1, 1000 + i, 1000 + i];
		const mem = new Map([['kb.fc2.dbg.prog', JSON.stringify(rich)], ['kb.fc2.v1.game', JSON.stringify({ v: 1, coins: 7, owned: [10, 11, 12] })]]);
		const dom3 = await JSDOM.fromFile(page, {
			url: require('url').pathToFileURL(page).href, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
			beforeParse(w3) {
				Object.defineProperty(w3, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: k => mem.delete(k) }, configurable: true, writable: true });
				w3.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
				w3.SpeechSynthesisUtterance = function(t) { this.text = t; };
				Object.defineProperty(w3, 'speechSynthesis', { value: { speak() {}, cancel() {}, getVoices: () => [] }, configurable: true });
			}
		});
		await new Promise(r => dom3.window.addEventListener('load', r));
		await dom3.window.fc2App.ready;
		const a3 = dom3.window.fc2App, d3 = dom3.window.document;
		const hint = d3.querySelector('.hint-box');
		assert(hint && /8 scored/.test(hint.textContent) && !d3.querySelector('#dbg-badge'), 'the normal page shows a "Found saved progress" card when another copy has far more');
		d3.querySelector('.hint-box [data-act="recover"]').dispatchEvent(new dom3.window.MouseEvent('click', { bubbles: true }));
		assert(a3.unitOf(10).score === 5 && a3.unitOf(17).tier === 1 && !d3.querySelector('.hint-box') && JSON.parse(mem.get('kb.fc2.v1.prog'))[17][0] === 5, 'Restore it brings the units back, hides the card and saves them to the normal save');
		// 2026-12-29: honest answers that lower scores must not make an older copy look like lost progress.
		const day = 86400, t3 = a3.clock.sec(), ids3 = [...Array(8)].map((_, i) => 10 + i);
		a3.snaps = [{ at: t3 - day, packed: Object.fromEntries(ids3.map(id => [id, [6, 1, t3 - 9 * day, t3 - 9 * day]])), game: { v: 1, level: 1, owned: [10], totals: { answers: 1 } } }];
		for (const id of ids3) a3.prog.set(id, { score: -4, tier: 1, lastCorrect: t3, lastSeen: t3 });
		a3.g.level = 9; a3.g.totals.answers = 50; a3.g.owned = [...new Set([...a3.g.owned, ...ids3])];
		const owned3 = a3.g.owned.length;
		a3.findRecoverable();
		const noHint = a3.recoverHint === null, snapAt = a3.recSources.findIndex(r => r.src === 'snap');
		a3.recoverFrom(snapAt, true);
		assert(noHint && ids3.every(id => a3.unitOf(id).score === -4) && a3.g.level === 9 && a3.g.owned.length === owned3, 'no prompt for an old copy with higher scores, and even "+ game" from it undoes no answer, level or unlock');
		assert(/\trc\t.*s=snap/.test(a3.core.tel.join('\n')), 'every restore is logged');
		a3.matureAll(60); a3.findRecoverable();
		assert(a3.recoverHint === null && /\tmt\t.*min=60/.test(a3.core.tel.join('\n')), '"Mature all" is logged and brings up no prompt');
		a3.act('backup-open', d3.body);
		d3.querySelector('#backup-text').value = dom3.window.FC2Store.packRepair({ units: { 10: [3, 1, t3 + 5, t3 + 5], 11: [9, 3, 5, 5] }, owned: [30], level: 12 });
		a3.act('restore', d3.body);
		assert(a3.unitOf(10).score === 3 && a3.unitOf(11).score === -4 && a3.g.owned.includes(30) && a3.g.level === 12 && JSON.parse(mem.get('kb.fc2.v1.prog'))[10][0] === 3, 'a repair text pasted into Backup / restore adds what was lost, keeps the rest, and is saved');
		a3.go('menu');
		assert(/Normal page/.test((d3.querySelector('#where-am-i') || {}).textContent || ''), 'the Menu says which page and URL you are on');

		// A database record left damaged by the old bulk-save bug (only lastSeen kept) is healed from the progress copy, and the heal reaches the database whole.
		const wdb = dom3.window, recs = new Map([[20, { unitId: 20, custom: { TimeStampLastSeen: 5000 } }]]);
		wdb.KongbuheyDB = class { async open() {} async loadAllUnitDataIncremental() { return [...recs.values()]; } async saveBulkUnitCellValues(cells) { for (const c of cells) { const r = recs.get(c.unitId) || { unitId: c.unitId, custom: {} }; r.custom[c.colKey] = c.value; recs.set(c.unitId, r); } return true; } };
		mem.set('kb.fc2.v1.prog', JSON.stringify({ 20: [6, 2, 4000, 5000] }));
		const root = d3.querySelector('#app').cloneNode(true);
		const a4 = new wdb.FC2App(root); await a4.ready; await wait(50);
		assert(a4.unitOf(20).score === 6 && a4.unitOf(20).tier === 2 && a4.unitOf(20).lastCorrect === 4000, 'a damaged database record is healed from the progress copy on load');
		const c20 = recs.get(20).custom;
		assert(c20.RecognitionScore === 6 && c20.LongTermRecognition === 'definitionKnown' && c20.TimeStampLastCorrect === 4000 && c20.TimeStampLastSeen === 5000, 'the healed progress is written back to the database in full');
		dom3.window.close();
	});

	await step('noun slot varies', async () => {
		const isNoun = id => (app.units.get(id) || [])[w.DATA_SCHEMA.PartofSpeech] === 'Noun';
		const nounIds = [];
		for (let id = 0; id < 400 && nounIds.length < 40; id++) if (isNoun(id)) nounIds.push(id);
		for (const id of nounIds) if (!app.g.owned.includes(id)) app.g.owned.push(id);
		let built = 0, bad = '', dup = 0;
		for (const id of nounIds) {
			if (built >= 4) break;
			const c = app.generateFor(id), s = c.sentences.find(x => w.FlashcardRender.unitIdsOf(x).includes(id));
			if (!s) continue;
			app.card = { id };
			const ch = app.buildSentenceTest(s, false, id);
			if (!ch) continue;
			built++;
			const wrong = ch.filter(x => !x.ok), mineIds = new Set(w.FlashcardRender.unitIdsOf(s));
			if (wrong.some(x => x.ids.includes(id))) bad = 'a wrong answer still contains the tested noun';
			const repl = wrong.map(x => x.ids.filter(u => isNoun(u) && !mineIds.has(u)).sort().join());
			if (new Set(repl).size !== repl.length && repl.every(Boolean)) dup++;   // rare when the unlocked pool has too little variety
		}
		assert(built >= 1 && !bad && dup <= Math.floor(built / 4), `when the tested unit is a noun, wrong answers swap in different nouns${bad ? ' (' + bad + ')' : ''} (${built} quizzes built, ${dup} with a repeated replacement)`);
	});

	await step('cheat mode, force save, lean backup', async () => {
		app.go('map');
		const id = app.g.owned[1];
		app.prog.set(id, { score: 0, tier: 0, lastCorrect: 0, lastSeen: 0 });
		click('[data-act="cheat-toggle"]');
		assert(app.cheat && d.querySelector('#cheat-min'), 'Cheat mode shows the minutes field');
		click(`.tile[data-id="${id}"]`); click(`.tile[data-id="${id}"]`);
		const u = app.unitOf(id), now = Math.floor(Date.now() / 1000);
		assert(u.score === 2 && Math.abs(u.lastCorrect - now) < 5 && !d.querySelector('#modal:not(.hidden) .unit-en'), 'in cheat mode each tap adds 1 recognition (and stamps a never-answered unit) without opening the unit');
		const typed = d.querySelector('#cheat-min'); typed.value = '90'; typed.dispatchEvent(new w.Event('input', { bubbles: true }));
		app.renderScreen(false);
		assert(d.querySelector('#cheat-min').value === '90', 'the typed minutes survive a map redraw');
		const before = { ...app.unitOf(id) }, other = app.g.owned.find(i => i !== id && app.unitOf(i).lastCorrect);
		const ob = other === undefined ? null : { ...app.unitOf(other) };
		click('[data-act="cheat-mature"]');
		assert(app.unitOf(id).lastCorrect === before.lastCorrect - 5400 && app.unitOf(id).lastSeen === before.lastSeen - 5400 && (!ob || app.unitOf(other).lastCorrect === ob.lastCorrect - 5400), 'Mature all moves every unit\'s timestamps back by the entered minutes');
		assert(JSON.parse(w.localStorage.getItem('kb.fc2.dbg.prog'))[id][2] === app.unitOf(id).lastCorrect, 'maturing is saved immediately');
		click('[data-act="cheat-toggle"]');
		app.go('menu');
		click('[data-act="force-save"]');
		await until(() => /read back|written/.test(d.querySelector('#modal').textContent), 8000);
		assert(/Everything above was written and read back/.test(d.querySelector('#modal').textContent) && !d.querySelector('#modal').textContent.includes('✖'), 'Force save writes everything and reads it back');
		app.closeModal();
		// the database path (jsdom has no IndexedDB): a faithful fake passes, one that silently drops writes is reported
		const makeDb = drop => { const m = new Map(); return { saveBulkUnitCellValues: async cells => { if (!drop) for (const c of cells) m.set(c.unitId, { ...(m.get(c.unitId) || {}), [c.colKey]: c.value }); }, loadAllUnitDataIncremental: async () => [...m].map(([unitId, custom]) => ({ unitId, custom })) }; };
		for (const [drop, label] of [[false, 'a working database reads back'], [true, 'a database that drops writes is reported']]) {
			app.db = makeDb(drop); click('[data-act="force-save"]');
			await until(() => /Everything above|did not save/.test(d.querySelector('#modal').textContent), 8000);
			const text = d.querySelector('#modal').textContent;
			assert(drop ? text.includes('✖') && /did not save/.test(text) : !text.includes('✖'), `force save: ${label}`);
			app.closeModal();
		}
		app.db = null;
		app.flags = [{ ko: 'x', flaggedAt: 'now' }];
		const backup = JSON.parse(app.backupJson());
		assert(!('flags' in backup) && backup.units && backup.game, 'the backup carries progress but no flagged sentences');
		const keep = app.flags;
		app.$('#backup-text') || app.openModal('b', '<textarea id="backup-text"></textarea><p id="backup-msg"></p>');
		d.querySelector('#backup-text').value = JSON.stringify(backup);
		app.restore();
		assert(app.flags === keep, 'restoring a backup without flags leaves your flagged sentences alone');
		app.closeModal();
	});

	await step('debug scenes', async () => {
		const F = w.FC2Debug;
		for (const name of F.names) {
			said.length = 0;
			try { app.debugScene(name); } catch (e) { assert(false, `scene ${name}: threw ${e.message}`); continue; }
			assert(d.querySelector(F.scenes[name].expect), `scene ${name} renders (${F.scenes[name].expect})`);
			if (name === 'trial-listen') assert(app.card.trial.type === 'listen' && app.card.trial.choices.length === 6 && said.at(-1) === app.units.get(app.card.id)[w.DATA_SCHEMA.Korean], 'the listening trial has 6 choices and speaks the unit on its own');
			if (name === 'trial-meaning') assert(app.card.trial.choices.length === 4, 'the meaning trial has 4 choices');
			if (name === 'trial-recall') assert(app.card.trial.type === 'recall' && app.card.trial.choices.length === 6, 'the recall trial has 6 choices');
		}
	});

	await step('generator steering', async () => {
		let rejects = 0, made = 0;
		const bias = { retries: 2, reject: () => { rejects++; return true; } };
		for (let id = 0; id < 40 && !rejects; id++) made += Array.from(w.generateSentencesForUnit(id, 3, { seedOffset: 3, slotBias: bias })).length;
		assert(rejects > 0 && made > 0, 'the slot bias is consulted by the generator and never blocks it');
		let astRejects = 0, astMade = 0;
		const astBias = { retries: 2, reject: () => { astRejects++; return true; } };
		for (let id = 0; id < 40 && !astRejects; id++) { const r = w.generateSentenceForUnit(id, { slotBias: astBias }); if (r) astMade++; }
		assert(astRejects > 0 && astMade > 0, 'the slot bias also steers the fallback (AST) generator without blocking it');
		let preferred = 0, total = 0;
		for (let id = 0; id < 60 && !preferred; id++) {
			const base = Array.from(w.generateSentencesForUnit(id, 1, { seedOffset: 5 }))[0];
			if (!base) continue;
			const ids = w.FlashcardRender.unitIdsOf(base).filter(u => u !== id);
			if (!ids.length) continue;
			const want = new Set([ids[0]]);
			const steered = Array.from(w.generateSentencesForUnit(id, 3, { seedOffset: 11, preferUnitIds: want }));
			total += steered.length; preferred += steered.filter(x => w.FlashcardRender.unitIdsOf(x).includes(ids[0])).length;
		}
		assert(total > 0 && preferred > 0, 'preferred units show up in generated sentences when they fit a slot');
	});

	await step('themes: shop, preview, card marks, chapter themes', () => quiet(async () => {
		const Th = w.FC2Themes, first = app.core.studyGroups()[0];
		app.closeModal(); app.g.cos = { owned: ['midnight', 'sparks'], theme: 'midnight', particle: 'sparks' }; app.g.marks = {}; app.g.groupThemes = {}; app.g.coins = 1100;
		app.go('shop'); click('[data-act="shop-tab"][data-k="themes"]');
		assert(d.querySelectorAll('.th-grid .th').length === Object.keys(Th.THEMES).length && !d.querySelector('[data-act="pull"]'), 'the Themes section lists every theme on its own');
		click('[data-act="theme-preview"][data-key="wood"]');
		assert(app.g.coins === 1100 && d.querySelector('#modal .th-sample[data-theme="wood"]'), 'tapping a theme you do not own shows it without buying');
		click('#modal [data-act="cosmetic"]');
		assert(app.g.coins === 800 && d.body.dataset.theme === 'wood' && d.querySelector('#modal').classList.contains('hidden'), 'Buy and use pays its price and changes the app');
		click('[data-act="theme-preview"][data-key="ice"]'); click('#modal [data-act="theme-buy"]');
		assert(app.g.coins === 0 && app.g.cos.owned.includes('ice') && d.body.dataset.theme === 'wood', 'Buy for cards only does not change the app');
		click('[data-act="theme-filter"][data-f="owned"]');
		assert(d.querySelectorAll('.th-grid .th').length === 3, 'the Owned filter lists owned themes');
		click('[data-act="theme-filter"][data-f="all"]'); click('[data-act="cosmetic"][data-key="midnight"]');
		assert(d.body.dataset.theme === 'midnight', 'one tap switches to an owned theme');
		click('[data-act="shop-tab"][data-k="particles"]');
		assert(d.querySelectorAll('.pt-list [data-act="theme-try"]').length === Object.keys(Th.PARTICLES).length && d.querySelector('[data-kind="particle"][data-key="stars"]').disabled, 'the Particles section lists every style; one you cannot afford is disabled');
		app.go('study'); click(`.study-groups [data-act="theme-pick"][data-id="${first.id}"]`);
		assert(d.querySelectorAll('#modal .th').length === 3, 'a chapter picks from the owned themes');
		click('#modal [data-act="theme-set"][data-key="ice"]');
		assert(app.g.groupThemes[first.id] === 'ice' && /Ice/.test(d.querySelector(`.study-groups [data-id="${first.id}"]`).textContent), 'the Study tab sets a chapter\'s theme');
		const id = [...first.units].find(u => app.g.owned.includes(u) && !app.core.hiddenIds().has(u));
		app.core.queueNext(id, true); app.card = null; app.go('play');
		assert(app.card.id === id && d.querySelector('#card').dataset.theme === 'ice', 'its cards show that theme');
		click('#card [data-act="theme-pick"]'); click('#modal [data-act="theme-set"][data-key="wood"]');
		assert(d.querySelector('#card').dataset.theme === 'wood' && app.g.marks[id] === 'wood', '🎨 on a card marks that card');
		app.go('map');
		assert((d.querySelector(`.tile[data-id="${id}"]`).getAttribute('style') || '').includes(Th.THEMES.wood.accent), 'the Map shows the mark on its tile');
		app.opts.cardThemes = false; app.go('play');
		assert(!d.querySelector('#card').dataset.theme, 'card and chapter themes can be hidden');
		app.opts.cardThemes = true; app.g.marks = {}; app.g.groupThemes = {}; app.shopTab = 'units';
	}));

	await step('inventory slots', () => quiet(async () => {
		app.closeModal();
		const lv = app.g.level; app.g.level = Math.max(lv, 5);
		app.renderTabs(); app.go('slots');
		const n = app.core.slots().length;
		assert(n >= 4 && d.querySelectorAll('#screen .slot.empty').length === n && d.querySelector('#tabs [data-tab="slots"] em'), 'the Slots tab lists one empty slot per level above 1, with a badge');
		click('[data-act="slot-spec"][data-i="0"][data-kind="spotlight"]');
		click('[data-act="slot-spec"][data-i="1"][data-kind="retired"]');
		click('[data-act="slot-spec"][data-i="2"][data-kind="victory"]');
		click('[data-act="slot-spec"][data-i="3"][data-kind="sparkle"]');
		assert(app.core.slots()[0].kind === 'spotlight' && app.core.slots()[1].kind === 'retired' && !d.querySelector('[data-act="slot-spec"][data-kind="retired"]'), 'choosing a job specializes a slot; only one retired shelf');
		d.querySelector('[data-slot-text="2"]').value = '<b class="yay">Done!</b>';
		click('[data-act="slot-text"][data-i="2"]'); click('[data-act="slot-preview"][data-i="2"]');
		assert(d.querySelector('#modal .victory b.yay'), 'a victory card shows the player\'s own HTML');
		app.closeModal(); app.go('shop'); click('[data-act="shop-tab"][data-k="upgrades"]');
		assert(d.querySelector('[data-act="unspec"]'), 'the Shop offers Unspecialize once a slot has a job');
		app.go('play'); if (!app.card) app.pickCard(); app.renderScreen(false);
		const id = app.card.id;
		click('[data-act="slot-pick"]'); click('[data-act="slot-put"][data-i="0"]');
		assert(app.core.slots()[0].id === id, '🎒 on a card puts its unit in a unit slot');
		app.core.setSlotUnit(3, id);
		app.card.mode = 'trial'; app.card.side = 'front'; app.card.trial = app.core.buildTrial(id, 0); app.renderScreen(false);
		assert(d.querySelectorAll('#card .choice.sparkle').length === 1 && d.querySelector('#card .choice.sparkle').textContent === app.card.trial.choices.find(c => c.id === id).label, 'the sparkle slot marks the right answer in a quiz');
		app.prog.set(id, { ...app.unitOf(id), tier: 2 });
		app.card.mode = 'learn'; app.renderScreen(false);
		click('[data-act="slot-pick"]'); click('[data-act="retire"]');
		await wait(400);
		assert(app.core.slots()[1].ids.includes(id) && !app.classify().has(id) && (!app.card || app.card.id !== id) && app.core.slots()[0].id === null, 'retiring moves the unit to the shelf, out of the card queue and its other slots');
		app.core.unretire(id); app.prog.set(id, { ...app.unitOf(id), tier: 0 });
		app.g.slots = []; app.g.level = lv; app.renderTabs();
	}));

	const real = errors.filter(e => !/concord|Cannot set property window|local[\\/]verified_originals/.test(e));
	assert(real.length === 0, `no script errors during play${real.length ? ': ' + real.slice(0, 3).join(' | ') : ''}`);
	console.log(`\nfc2 UI: ${passed} passed, ${failed} failed`);
	dom.window.close();
	process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
