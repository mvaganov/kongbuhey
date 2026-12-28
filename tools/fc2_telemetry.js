#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/fc2_telemetry.js'); // failed runs -> test.js report
/**
 * tools/fc2_telemetry.js - bring fc2 player telemetry (fc2/telemetry.js format) into local/fc2_telemetry/ and summarize it.
 *
 *   node tools/fc2_telemetry.js pull [--dbg]     download new submissions from the Firebase Realtime Database (--dbg: the ?debug
 *                                                page's fc2_dbg/ instead of fc2/); prints what was added.
 *                                                User Reports in the same inbox go to tools/user_reports.js
 *   node tools/fc2_telemetry.js import <file.tsv> a file saved by Menu > Data > "Save as a file instead"
 *   node tools/fc2_telemetry.js summary [--dbg]  per device: days, sessions, cards, right %, think time, quizzes passed
 *   node tools/fc2_telemetry.js saves [--dbg]    cloud saves (Menu > Data > Cloud save, fc2/cloudsave.js): id, upload time, level,
 *                                                units, size, the player's optional name; newest first
 *   node tools/fc2_telemetry.js save <id|name> [--dbg]  one save's backup text -> local/fc2_saves/<id>.json (a name matches as a
 *                                                case-insensitive substring and must pick one slot)
 *
 * Storage (local/ is gitignored): local/fc2_telemetry/records.tsv (records_dbg.tsv for --dbg), one record per line in the app's
 * shape plus dv=<device label>; duplicates (a file imported and also submitted) are skipped. state.json keeps the last pulled
 * submission key per path so a pull only asks for newer ones.
 *
 * Reading needs owner credentials: the database rules deny reads (.read false), and the web apiKey/appId only identify the project.
 * One of, in this order:
 *   local/firebase_service_account.json   Firebase console > Project settings > Service accounts > Generate new private key
 *     (or the downloaded file as named, local/<project>-firebase-adminsdk-<id>.json)
 *                                         (signed here with node:crypto, exchanged for a 1-hour access token; no dependency)
 *   FIREBASE_DB_SECRET in local/keys.env  Project settings > Service accounts > Database secrets (legacy, still works)
 * Nothing is deleted from the database: clear it in the Firebase console when you want to.
 */
'use strict';
if (process.argv.includes('--help') || process.argv.includes('-h')) require('./cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs'), path = require('path'), crypto = require('crypto');
const Tel = require('../fc2/telemetry.js');
const ROOT = path.resolve(__dirname, '..');

const dirOf = repo => path.join(repo, 'local', 'fc2_telemetry');
const recordsFile = (repo, dbg) => path.join(dirOf(repo), dbg ? 'records_dbg.tsv' : 'records.tsv');
const readLines = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) : []);
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } };

/** Records of one submission (or saved file) -> stored lines (record + dv=<device>); only record lines, comments dropped. */
function toStored(tsv, device) {
	return String(tsv || '').split(/\r?\n/).filter(l => Tel.parseLine(l)).map(l => `${l}\tdv=${String(device || '-').replace(/[\t\r\n=]+/g, ' ')}`);
}
/** Append lines not stored yet; returns how many were added. */
function appendNew(repo, dbg, lines) {
	const file = recordsFile(repo, dbg), have = new Set(readLines(file)), add = [];
	for (const l of lines) if (!have.has(l)) { have.add(l); add.push(l); }
	if (add.length) { fs.mkdirSync(dirOf(repo), { recursive: true }); fs.appendFileSync(file, add.join('\n') + '\n'); }
	return add.length;
}

// ---------------------------------------------------------------- credentials
function loadKeysFile(repo) {
	const p = path.join(repo, 'local', 'keys.env'), out = {};
	if (!fs.existsSync(p)) return out;
	for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
		const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
		if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
	}
	return out;
}
const b64url = x => Buffer.from(x).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
/** A service account's signed JWT -> OAuth access token for the Realtime Database. */
async function serviceAccountToken(sa, fetchFn, nowSec = Math.floor(Date.now() / 1000)) {
	const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
	const claims = { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email', aud, iat: nowSec, exp: nowSec + 3600 };
	const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify(claims))}`;
	const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key);
	const jwt = `${unsigned}.${sig.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}`;
	const res = await fetchFn(aud, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${jwt}` });
	const body = await res.json().catch(() => ({}));
	if (!res.ok || !body.access_token) throw new Error(`service account token refused (${res.status}): ${body.error_description || body.error || 'no token'}`);
	return body.access_token;
}
/** The query parameter that authorizes a read: { access_token } or { auth }; throws with instructions when none is set up. */
async function authParam(repo, fetchFn, env = process.env) {
	const local = path.join(repo, 'local'), named = path.join(local, 'firebase_service_account.json');
	const saFile = fs.existsSync(named) ? named : (fs.readdirSync(local).filter(f => /-firebase-adminsdk-[^/\\]*\.json$/.test(f)).sort().map(f => path.join(local, f))[0] || null);
	if (saFile) return { access_token: await serviceAccountToken(JSON.parse(fs.readFileSync(saFile, 'utf8')), fetchFn) };
	const secret = env.FIREBASE_DB_SECRET || loadKeysFile(repo).FIREBASE_DB_SECRET;
	if (secret) return { auth: secret };
	throw new Error('no read credentials: the database rules deny reads, and the web apiKey/appId cannot read.\n'
		+ '  Put a service account key in local/firebase_service_account.json (Firebase console > Project settings > Service accounts >\n'
		+ '  Generate new private key), or FIREBASE_DB_SECRET=... in local/keys.env (same page > Database secrets).');
}

// ---------------------------------------------------------------- pull / import
const PUSH = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
/** The smallest key the database can give an entry posted at ms (its keys start with the time in base 64). */
function pushKeyAt(ms) { let t = Math.floor(ms), s = ''; for (let i = 0; i < 8; i++) { s = PUSH[t % 64] + s; t = Math.floor(t / 64); } return s + '-'.repeat(12); }
/** The form of a key made by the database. The app only posts, so an entry under any other key was put there by hand. */
const isPushKey = k => /^-[-0-9A-Z_a-z]{19}$/.test(k);
/** Download submissions newer than the last pulled key into records(.dbg).tsv. User Reports among them go to
 * tools/user_reports.js. Returns { submissions, added, reports, lastKey }. */
async function pull({ repo = ROOT, dbg = false, fetchFn = globalThis.fetch, env = process.env, url = Tel.DB_URL, auth = null, now = Date.now() } = {}) {
	const node = dbg ? 'fc2_dbg' : 'fc2', stateFile = path.join(dirOf(repo), 'state.json'), state = readJson(stateFile, {});
	const q = new URLSearchParams(auth || await authParam(repo, fetchFn, env));
	const last = (state.lastKey || {})[node];
	// From just after the last key (so the last entry is not downloaded again) to tomorrow: anyone can add an entry under a key of their
	// choice, and one from the far future would otherwise become the last key and hide every later entry.
	q.set('orderBy', '"$key"'); q.set('endAt', JSON.stringify(pushKeyAt(now + 864e5)));
	if (last) q.set('startAt', JSON.stringify(last + '-'));
	const res = await fetchFn(`${url}/${node}.json?${q}`);
	if (!res.ok) throw new Error(`the database answered ${res.status}${res.status === 401 ? ' (permission denied: check the credentials)' : ''}`);
	const data = (await res.json()) || {};
	const keys = Object.keys(data).filter(k => k !== last && isPushKey(k) && k < pushKeyAt(now + 864e5)).sort((a, b) => (a < b ? -1 : 1));
	let added = 0;
	for (const k of keys) added += appendNew(repo, dbg, toStored(data[k] && data[k].tsv, data[k] && data[k].d));
	const reports = require('./user_reports.js').addSubmissions(repo, keys.map(k => data[k]));   // User Reports share the inbox (fc2/report.js)
	if (keys.length) {
		fs.mkdirSync(dirOf(repo), { recursive: true });
		fs.writeFileSync(stateFile, JSON.stringify({ ...state, lastKey: { ...(state.lastKey || {}), [node]: keys[keys.length - 1] } }, null, 1));
	}
	return { submissions: keys.length, added, reports, lastKey: keys.length ? keys[keys.length - 1] : last || null };
}
/** A saved .tsv (header "# fc2 telemetry v1\tdevice=..."): its records into records.tsv. Returns { records, added }. */
function importFile(file, { repo = ROOT, dbg = false } = {}) {
	const text = fs.readFileSync(file, 'utf8'), head = text.split(/\r?\n/, 1)[0];
	if (!/^# fc2 telemetry v1/.test(head)) throw new Error(`${file}: not an fc2 telemetry file (first line should start "# fc2 telemetry v1")`);
	const m = head.match(/\tdevice=([^\t]*)/), lines = toStored(text, m ? m[1] : '-');
	return { records: lines.length, added: appendNew(repo, dbg, lines) };
}

// ---------------------------------------------------------------- summary
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
/** Stored lines -> per-device numbers: { device: { days, sessions, cards, right, wrong, ms (median think time on cards), quiz, quizOk (= Bonus Points earned) } }. */
function summarize(lines) {
	const out = {};
	for (const l of lines) {
		const r = Tel.parseLine(l);
		if (!r) continue;
		const d = r.f.dv || r.f.d || '-', x = out[d] || (out[d] = { days: new Set(), sessions: new Set(), cards: 0, right: 0, wrong: 0, msList: [], quiz: 0, quizOk: 0 });
		x.days.add(r.at.slice(0, 10)); x.sessions.add(r.sid);
		const ok = r.code === 'an' ? Math.sign(Number(r.f.v) || 0) : (r.code === 'tt' || r.code === 'sq') ? (r.f.ok === '1' ? 1 : -1) : null;
		if (ok === null) continue;
		x.cards++;
		if (ok > 0) x.right++; else if (ok < 0) x.wrong++;
		if (r.f.ms && r.code !== 'sq') x.msList.push(Number(r.f.ms));
		if (r.code === 'sq') { x.quiz++; if (ok > 0) x.quizOk++; }
	}
	for (const x of Object.values(out)) { x.days = x.days.size; x.sessions = x.sessions.size; x.ms = median(x.msList); delete x.msList; }
	return out;
}
function summaryText(lines) {
	const s = summarize(lines), rows = Object.entries(s).sort((a, b) => b[1].cards - a[1].cards);
	if (!rows.length) return 'no records (run: node tools/fc2_telemetry.js pull)';
	const pct = (a, b) => (a + b ? `${Math.round(100 * a / (a + b))}%` : '-');
	return [`${lines.length} records, ${rows.length} device(s)`, 'device  days sessions cards right%  think(s)  quizzes passed(=Bonus Points)',
		...rows.map(([d, x]) => `${d.padEnd(7)} ${String(x.days).padStart(4)} ${String(x.sessions).padStart(8)} ${String(x.cards).padStart(5)} ${pct(x.right, x.wrong).padStart(6)} ${(x.ms === null ? '-' : (x.ms / 1000).toFixed(1)).padStart(9)} ${String(x.quiz).padStart(8)} ${String(x.quizOk).padStart(6)}`)].join('\n');
}

// ---------------------------------------------------------------- cloud saves (fc2/cloudsave.js)
/** All slots of saves/ (saves_dbg/ with dbg) -> [{ id, name, at, lv, ow, b, bytes, data }], newest upload first. Keys are not returned. */
async function listSaves({ repo = ROOT, dbg = false, fetchFn = globalThis.fetch, env = process.env, url = Tel.DB_URL } = {}) {
	const q = new URLSearchParams(await authParam(repo, fetchFn, env));
	const res = await fetchFn(`${url}/${dbg ? 'saves_dbg' : 'saves'}.json?${q}`);
	if (!res.ok) throw new Error(`the database answered ${res.status}${res.status === 401 ? ' (permission denied: check the credentials)' : ''}`);
	const data = (await res.json()) || {};
	return Object.entries(data).map(([id, s]) => ({ id, name: s.name || '', at: s.at || '', lv: s.lv, ow: s.ow, b: s.b || '-', bytes: String(s.data || '').length, data: String(s.data || '') }))
		.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
/** One save by id, or by name (case-insensitive substring; must match one slot) -> local/fc2_saves/<id>.json. Returns { save, file }. */
async function fetchSave(which, opts = {}) {
	const repo = opts.repo || ROOT, all = await listSaves(opts), w = String(which).toLowerCase();
	const hits = all.filter(s => s.id === which).concat(all.filter(s => s.id !== which && s.name.toLowerCase().includes(w)));
	if (!hits.length) throw new Error(`no save with id or name "${which}" (list them: node tools/fc2_telemetry.js saves)`);
	if (hits.length > 1 && hits[0].id !== which) throw new Error(`"${which}" matches ${hits.length} saves: ${hits.map(s => `${s.id} (${s.name})`).join(', ')}; give the id`);
	const save = hits[0], dir = path.join(repo, 'local', 'fc2_saves'), file = path.join(dir, `${save.id}${opts.dbg ? '_dbg' : ''}.json`);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(file, save.data);
	return { save, file };
}

async function main(argv) {
	const [cmd, ...rest] = argv, dbg = rest.includes('--dbg'), args = rest.filter(a => !a.startsWith('--'));
	if (cmd === 'pull') {
		const r = await pull({ dbg });
		console.log(`${r.submissions} new submission(s), ${r.added} new record(s) -> ${path.relative(ROOT, recordsFile(ROOT, dbg))}${r.reports ? `; ${r.reports} new user report(s): node tools/user_reports.js` : ''}`);
	} else if (cmd === 'import') {
		if (!args[0]) throw new Error('import needs a file: node tools/fc2_telemetry.js import <file.tsv>');
		const r = importFile(args[0], { dbg });
		console.log(`${r.records} record(s) in the file, ${r.added} new -> ${path.relative(ROOT, recordsFile(ROOT, dbg))}`);
	} else if (cmd === 'summary') console.log(summaryText(readLines(recordsFile(ROOT, dbg))));
	else if (cmd === 'saves') {
		const all = await listSaves({ dbg });
		console.log(all.length ? all.map(s => `${s.id}  ${s.at.slice(0, 16).replace('T', ' ')}  lv ${String(s.lv ?? '-').padStart(2)}  units ${String(s.ow ?? '-').padStart(4)}  ${String(Math.round(s.bytes / 1024)).padStart(5)} KB  ${s.name || '(no name)'}`).join('\n') : 'no cloud saves yet');
	} else if (cmd === 'save') {
		if (!args[0]) throw new Error('save needs an id or name: node tools/fc2_telemetry.js save <id|name> [--dbg]');
		const r = await fetchSave(args[0], { dbg });
		console.log(`${r.save.id} ${r.save.name ? `(${r.save.name}) ` : ''}uploaded ${r.save.at} -> ${path.relative(ROOT, r.file)}\n  load it: Menu > Data > Backup / restore (paste), or node tools/save_inspect.js summary ${path.relative(ROOT, r.file)}`);
	} else { console.log('usage: node tools/fc2_telemetry.js pull|import <file>|summary|saves|save <id|name> [--dbg] (details: --help)'); if (cmd) process.exitCode = 1; }
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(String(e && e.message || e)); process.exitCode = 1; });
module.exports = { pushKeyAt, isPushKey, pull, importFile, summarize, summaryText, toStored, authParam, serviceAccountToken, recordsFile, listSaves, fetchSave };
