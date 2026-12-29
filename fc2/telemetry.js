/**
 * fc2/telemetry.js - compact player telemetry (browser global FC2Telemetry, or CommonJS for tools and tests). Pure: no DOM, no storage.
 *
 * Same line shape as the agent event log (tools/agent_log.js, docs/agent_telemetry_design.md), so both can be read side by side:
 *   <ISO time>\t<code>\t<session id>\t<key>=<value>\t...
 * The session id is one page load (the clock in base 36). Empty values are left out. Records hold ids and codes only, never sentence
 * text (examples come from textbook templates, which stay out of anything that leaves the phone).
 *
 * FC2Core (fc2/controller.js) writes the records (core.tel); fc2/app.js keeps them in localStorage and Menu > Telemetry submits them to
 * the owner's Firebase Realtime Database with a REST POST (no SDK), or saves them as a .tsv file when that fails.
 */
(function() {
'use strict';

/** Event codes and their keys: the single source for the format. */
const CODES = Object.freeze({
	ss: 'session start (page load): b build, d device, lv level, ow units unlocked, st study group ids (comma-separated)',
	an: 'self-scored card: u unit, m mode (l learn, h harvest, p practice), v score -2..2, ms time on the card, sc score after, ti stars after, rv 1 = English on the front, ls 1 = listening card',
	tt: 'trial: u unit, ty type (meaning, listen, recall), ok 1/0, ms time on the card, ti stars before, ch chosen unit',
	sq: 'sentence quiz: u card unit, ok 1/0, rv 1 = reverse quiz, ms time in the quiz, vt verified template id (- = generator), n other units credited, bp the unit\'s Bonus Points after',
	tc: 'tally cleared: u unit, r right, w wrong (before clearing)',
	rs: 'negative score raised by 1 for coins: u unit, sc score after',
	ro: 'round end: n cards, co coins, xp',
	rc: 'saved progress restored: s source (db, mirror, snap, page, deck, backup, repair), n units changed, gm 1 = game too, l0/lv level before/after, o0/ow units unlocked before/after',
	mt: 'cheat "Mature all": min minutes every date moved back, n units',
	pu: 'pull: n units, pk pack (- = course order)',
	tb: 'tab shown: t tab (map, play, study, shop, menu)',
});
const MODE = { learn: 'l', harvest: 'h', practice: 'p', trial: 't' };
/** Stored records are capped (oldest dropped): localStorage is shared with the game save. ~70 bytes a line. */
const MAX_LINES = 10000;

const clean = v => String(v).replace(/[\t\r\n=]+/g, ' ').slice(0, 80);
/** One record line. fields: { key: value }; undefined, null and '' are left out, booleans become 1/0. */
function line(atMs, code, sid, fields = {}) {
	const kv = Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${clean(v === true ? 1 : v === false ? 0 : v)}`);
	return [new Date(atMs).toISOString(), code, sid || '-', ...kv].join('\t');
}
/** Parse a line into { at, code, sid, f }, or null (same as tools/agent_log.js parseLine). */
function parseLine(text) {
	const p = String(text).split('\t');
	if (p.length < 3 || !/^\d{4}-/.test(p[0])) return null;
	const f = {};
	for (const kv of p.slice(3)) { const i = kv.indexOf('='); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); }
	return { at: p[0], code: p[1], sid: p[2] === '-' ? null : p[2], f };
}
/** A page-load session id: the clock in base 36 (8 characters until 2059); no random draw, so seeded replays stay unchanged. */
const sessionId = ms => Math.floor(ms).toString(36).slice(-8);
/** Append and keep at most MAX_LINES (oldest dropped). Returns the array. */
function push(lines, text, max = MAX_LINES) { lines.push(text); if (lines.length > max) lines.splice(0, lines.length - max); return lines; }

/** The file a failed submission is saved as: a header line, then the records. */
function fileText(lines, meta = {}) {
	return `# fc2 telemetry v1\tdevice=${meta.d || '-'}\tbuild=${meta.b || '-'}\tsaved=${new Date(meta.at || Date.now()).toISOString()}\n${lines.join('\n')}\n`;
}

/**
 * Firebase Realtime Database (owner's project kbh-telemetry). Its access rules do not expire: nobody can read without the owner's
 * credentials, and a page may only add new entries here (never change or delete one). Cloud saves: see fc2/cloudsave.js.
 */
const DB_URL = 'https://kbh-telemetry-default-rtdb.asia-southeast1.firebasedatabase.app';
/** The POST body: one database node per submission ({ v, d device, b build, at, n, dbg, tsv }); POST gives it a push id. */
function payload(lines, meta = {}) {
	return { v: 1, d: meta.d || '-', b: meta.b || '-', at: new Date(meta.at || Date.now()).toISOString(), n: lines.length, dbg: meta.dbg ? 1 : 0, tsv: lines.join('\n') };
}
/**
 * Submit lines with fetchFn (window.fetch). path: 'fc2' (real play) or 'fc2_dbg' (a ?debug page). Resolves { ok, n, key } or
 * { ok: false, error } and never rejects.
 */
async function submit(fetchFn, lines, meta = {}, { url = DB_URL, path = 'fc2' } = {}) {
	if (typeof fetchFn !== 'function') return { ok: false, error: 'no network access here (fetch is missing)' };
	if (!lines.length) return { ok: false, error: 'nothing to send' };
	try {
		const res = await fetchFn(`${url}/${path}.json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload(lines, meta)) });
		if (!res || !res.ok) return { ok: false, error: `the database answered ${res ? res.status : 'nothing'}${res && res.status === 401 ? ' (permission denied by the database rules)' : ''}` };
		let key = null;
		try { key = (await res.json()).name || null; } catch (_) { /* the push id is only for display */ }
		return { ok: true, n: lines.length, key };
	} catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

const api = { CODES, MODE, MAX_LINES, DB_URL, line, parseLine, sessionId, push, fileText, payload, submit };
if (typeof window !== 'undefined') window.FC2Telemetry = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
