/**
 * fc2/report.js - User Reports: "Report a problem or idea" (the speech bubble with a "!") on the back of a card, the Map, the Shop, Slots
 * and the Menu. Browser global FC2Report, or CommonJS for tools and tests (the functions above "view" are pure).
 *
 * A report is the player's text, what it is about, where in the app it was written, and what was on the card (contextOf). It is first
 * stored on the phone (<ns>reports), then sent, then dropped; one that cannot be sent waits and goes out at the next report, page load
 * or return of the network. tools/user_reports.js reads them back and tracks which are resolved.
 *
 * Transport: one entry under fc2/ (fc2_dbg/ from a ?debug page) of the telemetry database, in the shape its access rules accept (v, d, b,
 * at, n, tsv: here n = 0 and tsv = ''), plus kind: 'report' and the report itself. So reports need no rules of their own.
 * From the developer's phone (one with a key, fc2/report_key.js) the report goes as signed text (body, pub, sig) instead, and can ask for
 * "Do this now" (now: 1).
 * Textbook sentences never leave the phone: an example from a verified template is sent as its template id and unit ids; only sentences
 * the generator made up are sent as text.
 */
(function() {
'use strict';

const TEXT_MAX = 2000;
/** What a report can be about. Example sentences are 'ex1', 'ex2', ... (as numbered on the card). */
const ABOUT = { card: 'This card', app: 'The app in general' };
const PLACES = { map: 'Map', play: 'Play', study: 'Study', shop: 'Shop', slots: 'Slots', menu: 'Menu' };

/** The text as stored: line breaks kept, other control characters dropped, trimmed, at most TEXT_MAX characters. */
const cleanText = s => Array.from(String(s || '').replace(/\r\n?/g, '\n'), c => (c !== '\n' && (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ? ' ' : c)).join('').trim().slice(0, TEXT_MAX);
/** Drop undefined, null and '' (the database stores no nulls), booleans become 1/0. */
const compact = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false).map(([k, v]) => [k, v === true ? 1 : v]));
/** One example sentence: { vt, units } for a verified template, { ko, en, units } for one the generator made. */
function exampleOf(s) {
	const units = [...new Set((s.eojeols || []).flatMap(e => (e.segments || []).map(x => x.unitId)).filter(Number.isInteger))].join(',');
	return s.isVerifiedStructure || s.verifiedTemplateId ? compact({ vt: s.verifiedTemplateId || '?', units }) : compact({ ko: s.ko, en: s.enNatural || s.en || s.enLiteral, units });
}
/** Where in the app: "play/back", "shop/themes", "map". */
const placeOf = (tab, { side, section } = {}) => [tab, tab === 'play' ? side : tab === 'shop' ? section : ''].filter(Boolean).join('/');
/** "play/back" -> "Play · card back" */
const placeLabel = place => { const [tab, part] = String(place).split('/'); return (PLACES[tab] || tab) + (part ? ` · ${tab === 'play' ? 'card ' : ''}${part}` : ''); };
/** The card on screen: unit id, mode, state, score, stars, English first, listening card, trial (type, choices, answer) and the examples in order. */
function cardOf(k, unit, rev) {
	return compact({ u: k.id, mode: k.mode, st: k.st, sc: unit.score, ti: unit.tier, rev, listen: k.listen,
		trial: k.trial ? compact({ ty: k.trial.type, ok: k.passed, ch: k.trial.choices.map(c => c.id).join(',') }) : null,
		ex: (k.sentences || []).length ? k.sentences.map(exampleOf) : null });
}
/** The report. id: the clock in base 36 plus `salt` (random characters, so two phones never share one). */
const make = ({ ms, salt, text, about, place, now, ctx, card }) => compact({ id: Math.floor(ms).toString(36).slice(-8) + salt, at: new Date(ms).toISOString(), text: cleanText(text), about, place, now, ctx, card });
/** The POST body (see "Transport" above). signed: { body, pub, sig } from fc2/report_key.js, sent in place of the report. */
const payload = (report, meta = {}, signed = null) => ({ v: 1, d: meta.d || '-', b: meta.b || '-', at: report.at, n: 0, dbg: meta.dbg ? 1 : 0, tsv: '', kind: 'report', ...(signed || { report }) });
/** Send one report with fetchFn (window.fetch). Resolves { ok } or { ok: false, error } and never rejects. */
async function send(fetchFn, report, meta, { url, path = 'fc2', signed = null }) {
	if (typeof fetchFn !== 'function') return { ok: false, error: 'no network access here (fetch is missing)' };
	try {
		const res = await fetchFn(`${url}/${path}.json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload(report, meta, signed)) });
		return res && res.ok ? { ok: true } : { ok: false, error: `the database answered ${res ? res.status : 'nothing'}` };
	} catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// ---------- view (browser only; every function takes the app) ----------
/** The symbol: a speech bubble with a "!". Coloured by .rp-icon (the theme's accent). */
const ICON = '<svg class="rp-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7.2L6.6 21.4A1 1 0 0 1 5 20.6V17a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z"/><path class="rp-mark" d="M12 6.4v4.4M12 13.7v.1"/></svg>';
/** The button. onCard: the wording on the back of a card. */
const button = onCard => `<button type="button" class="btn ghost report-btn" data-act="report-open">${ICON}<span>${onCard ? 'Report a problem with this card' : 'Report a problem or idea'}</span></button>`;

const waiting = app => (app.reports || (app.reports = app.local.get('reports', []) || []));
const place = app => placeOf(app.tab, { side: app.card && app.card.side, section: app.shopTab });
/** This phone's signing key (fc2/report_key.js), or null: only the developer's phone has one. */
const keyOf = app => (app.reportKey === undefined ? (app.reportKey = app.local.get('reportkey', null)) : app.reportKey);
const onCard = app => app.tab === 'play' && Boolean(app.card);

function open(app) {
	const esc = window.FlashcardRender.escapeHtml, n = waiting(app).length, k = onCard(app) ? app.card : null;
	const options = [['card', ABOUT.card], ...((k && k.sentences) || []).map((s, i) => [`ex${i + 1}`, `Example ${i + 1}: ${s.ko}`]), ['app', ABOUT.app]];
	app.openModal('Report a problem or idea', `<p class="rp-from">${ICON}<span>From: <b id="report-place">${esc(placeLabel(place(app)))}</b></span></p>
		${k ? `<label class="row">About <select id="report-about">${options.map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('')}</select></label>` : ''}
		<textarea id="report-text" rows="5" maxlength="${TEXT_MAX}" placeholder="What is wrong, or what would make it better?">${esc(app.reportDraft || '')}</textarea>
		${keyOf(app) ? '<label class="row"><input type="checkbox" id="report-now"> Do this now <small class="muted">(alerts the developer\'s computer)</small></label>' : ''}
		<p class="muted small">Sends your message, this place in the app${k ? ', what is on this card' : ''}, your level and the app version to the developer. No name or account.</p>
		<p class="muted small" id="report-msg">${n ? `${n} earlier report${n === 1 ? ' is' : 's are'} waiting to be sent.` : ''}</p>
		<div class="btn-row"><button type="button" class="btn" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-act="report-send">Send</button></div>
		${app.tab === 'menu' && window.FC2ReportKey ? '<button type="button" class="btn ghost small rp-dev" data-act="report-key">Developer\'s phone…</button>' : ''}`);
	const box = app.$('#report-text');
	box.addEventListener('input', () => { app.reportDraft = box.value; });   // closing the form by accident keeps the text
}

/** Send tapped: store it on the phone first, then try to send everything that waits. Resolves true when nothing is left waiting. */
async function submit(app) {
	const text = cleanText(app.$('#report-text').value), sel = app.$('#report-about');
	if (!text) { app.$('#report-msg').textContent = 'Write a few words first.'; return false; }
	const g = app.g, meta = app.telMeta(), salt = Array.from(window.crypto.getRandomValues(new Uint8Array(3)), b => (b % 36).toString(36)).join('');
	const report = make({ ms: Date.now(), salt, text, about: sel ? sel.value : 'app', place: place(app), now: Boolean((app.$('#report-now') || {}).checked),
		ctx: compact({ b: meta.b, lv: g.level, own: g.owned.length, study: app.core.studySelectedIds().join(','), theme: g.cos.theme, scr: `${window.innerWidth}x${window.innerHeight}` }),
		card: onCard(app) ? cardOf(app.card, app.unitOf(app.card.id), app.cardRev()) : null });
	app.reports = [...waiting(app), report];
	const kept = app.local.set('reports', app.reports);
	app.reportDraft = '';
	app.closeModal();
	const done = await flush(app);
	app.toast(done ? 'Report sent. Thank you!' : kept ? 'Saved on this phone. It will be sent later.' : 'Could not send the report');
	return done;
}

/** The signed form when this phone has a key. If signing fails the report still goes out, as an ordinary one. */
async function signedForm(app, report) {
	const Key = window.FC2ReportKey, key = keyOf(app);
	if (!Key || !key) return null;
	try { return await Key.sign(window.crypto.subtle, key, report); } catch (_) { return null; }
}

/** "Developer's phone" (the form opened from the Menu): make or forget this phone's key, and show its code. */
function keyPanel(app, msg = '') {
	const esc = window.FlashcardRender.escapeHtml, key = keyOf(app);
	app.openModal("Developer's phone", `<p class="muted">For the developer only. A key signs the reports sent from this phone, so the developer's computer can tell them from anyone else's. It adds "Do this now" to the report form.</p>
		${key ? `<p>This phone's code:</p><p class="rp-code" id="report-code">${esc(key.code)}</p><p class="muted small">On the computer: <code>node tools/user_reports.js trust ${esc(key.code)}</code>. The key stays on this phone and is not in backups.</p>` : ''}
		<p class="muted small" id="report-key-msg">${esc(msg)}</p>
		<div class="btn-row"><button type="button" class="btn" data-act="close-modal">Close</button>${key ? '<button type="button" class="btn danger" data-act="report-key-drop">Forget the key</button>' : '<button type="button" class="btn primary" data-act="report-key-new">Make a key</button>'}</div>`);
}
async function keyNew(app) {
	if (keyOf(app)) return;
	try {
		if (!window.crypto.subtle) throw new Error('this page needs https');
		const key = await window.FC2ReportKey.create(window.crypto.subtle);
		if (!app.local.set('reportkey', key)) throw new Error('it could not be saved');
		app.reportKey = key;
		keyPanel(app);
	} catch (e) { keyPanel(app, `Could not make a key: ${e.message}`); }
}
function keyDrop(app) {
	if (!window.confirm('Forget the key? Reports from this phone will count as ordinary ones until a new key is made and trusted.')) return;
	app.reportKey = null; app.local.set('reportkey', null); keyPanel(app);
}

/** Send what waits, oldest first, stopping at the first failure. One run at a time. Resolves true when nothing is left. */
function flush(app) {
	if (app.reportRun) return app.reportRun.then(() => flush(app));
	if (!waiting(app).length) return Promise.resolve(true);
	const Tel = window.FC2Telemetry, meta = app.telMeta();
	const run = async () => {
		while (app.reports.length) {
			const next = app.reports[0], signed = await signedForm(app, next), r = await send(window.fetch ? window.fetch.bind(window) : null, next, meta, { url: Tel && Tel.DB_URL, path: meta.dbg ? 'fc2_dbg' : 'fc2', signed });
			if (!r.ok) return false;
			app.reports = app.reports.filter(x => x !== next);
			app.local.set('reports', app.reports);
		}
		return true;
	};
	app.reportRun = run().finally(() => { app.reportRun = null; });
	return app.reportRun;
}
/** Page load: send what an earlier visit could not, now and whenever the network returns. */
function start(app) { flush(app); window.addEventListener('online', () => flush(app)); }
function act(app, name) { if (name === 'report-open') open(app); else if (name === 'report-send') submit(app); else if (name === 'report-key') keyPanel(app); else if (name === 'report-key-new') keyNew(app); else if (name === 'report-key-drop') keyDrop(app); }

const api = { TEXT_MAX, ABOUT, PLACES, cleanText, exampleOf, placeOf, placeLabel, cardOf, make, payload, send };
if (typeof window !== 'undefined') window.FC2Report = { ...api, ICON, button, open, submit, flush, start, act, keyPanel, keyNew };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
