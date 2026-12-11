/**
 * fc2/cloudsave.js - Menu > Data > Cloud save: the Backup / restore text, uploaded to the owner's Firebase Realtime Database (browser
 * global FC2CloudSave, or CommonJS for tools and tests). Pure: no DOM, no storage; fetch and the random source are passed in.
 *
 * One slot per player: saves/<id> (saves_dbg/<id> from a ?debug page), written with a REST PUT that replaces it. The id is the
 * clock in base 36 plus two random characters, made the first time this phone uploads. Ownership: the slot also stores a random
 * secret key, and the database rules accept a write only when the slot is new or the new data carries the same key. Nobody can read
 * the database, so nobody else learns the key. The key and id stay in this phone's localStorage, not in the backup text: a backup
 * restored on another phone uploads to a new slot. Optional name: a label the player types so the owner can find a save.
 *
 * tools/fc2_telemetry.js `saves` / `save <id|name>` reads them back with the owner's credentials.
 */
(function() {
'use strict';

const DB_URL = 'https://kbh-telemetry-default-rtdb.asia-southeast1.firebasedatabase.app';
const ID_RE = /^[a-z0-9]{8,16}$/;
const KEY_LEN = 24, NAME_MAX = 60;
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';

/** randomBytes(n) -> array-like of n bytes (crypto.getRandomValues in the browser, crypto.randomBytes in Node). */
const randChars = (n, randomBytes) => Array.from(randomBytes(n), b => B36[b % 36]).join('');
/** A new slot id: the clock in base 36 (8 characters) + 2 random characters, so two phones in the same millisecond still differ. */
const newId = (ms, randomBytes) => Math.floor(ms).toString(36).slice(-8) + randChars(2, randomBytes);
/** A new owner key (24 base-36 characters, ~124 bits). */
const newKey = randomBytes => randChars(KEY_LEN, randomBytes);
/** The name as stored: one line, trimmed, at most NAME_MAX characters ('' = none). */
const cleanName = s => Array.from(String(s || ''), c => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c)).join('').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

/** The PUT body. ident: { id, key, name }; data: the backup text; meta: { b build, at ms, dbg, lv level, ow units unlocked }. */
function payload(ident, data, meta = {}) {
	const p = { v: 1, key: ident.key, at: new Date(meta.at || Date.now()).toISOString(), b: meta.b || '-', dbg: meta.dbg ? 1 : 0, data: String(data) };
	const name = cleanName(ident.name);
	if (name) p.name = name;
	if (Number.isFinite(meta.lv)) p.lv = meta.lv;
	if (Number.isFinite(meta.ow)) p.ow = meta.ow;
	return p;
}
/**
 * Upload with fetchFn (window.fetch). path: 'saves' (real play) or 'saves_dbg'. Resolves { ok, id, bytes } or { ok: false, error,
 * status } and never rejects. A 401 on a slot this phone wrote before means its key no longer matches (or the rules changed).
 */
async function upload(fetchFn, ident, data, meta = {}, { url = DB_URL, path = 'saves' } = {}) {
	if (typeof fetchFn !== 'function') return { ok: false, error: 'no network access here (fetch is missing)' };
	if (!ident || !ID_RE.test(ident.id || '') || String(ident.key || '').length < 20) return { ok: false, error: 'no valid cloud id on this phone' };
	const body = JSON.stringify(payload(ident, data, meta));
	try {
		const res = await fetchFn(`${url}/${path}/${ident.id}.json`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
		if (!res || !res.ok) return { ok: false, status: res ? res.status : 0, error: `the database answered ${res ? res.status : 'nothing'}${res && res.status === 401 ? ' (permission denied: the cloud rules are not set up, or this slot belongs to another key)' : ''}` };
		return { ok: true, id: ident.id, bytes: body.length };
	} catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

const api = { DB_URL, ID_RE, KEY_LEN, NAME_MAX, newId, newKey, cleanName, payload, upload };
if (typeof window !== 'undefined') window.FC2CloudSave = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
