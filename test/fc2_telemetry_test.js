#!/usr/bin/env node
'use strict';
/**
 * test/fc2_telemetry_test.js - tools/fc2_telemetry.js offline (<1 s): pull with a fake database and token server (service account
 * JWT signed with a throwaway key, database secret, incremental pulls, duplicates skipped), import of a saved file, summary.
 * Usage: node test/fc2_telemetry_test.js
 *
 * @stage apps
 * @name fc2 telemetry tool (offline)
 * @order 70
 */
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const T = require('../tools/fc2_telemetry.js'), Tel = require('../fc2/telemetry.js');

let passed = 0, failed = 0;
const assert = (c, m) => { if (c) { passed++; console.log(`  [PASS] ${m}`); } else { failed++; console.error(`  [FAIL] ${m}`); } };

const at = Date.UTC(2026, 11, 11, 9, 0, 0), sid = Tel.sessionId(at);
const rec = (dt, code, f) => Tel.line(at + dt, code, sid, f);
const subA = [rec(0, 'ss', { d: 'devA' }), rec(1000, 'an', { u: 5, m: 'l', v: 1, ms: 2000 }), rec(2000, 'an', { u: 6, m: 'l', v: -1, ms: 4000 })];
const subB = [rec(3000, 'sq', { u: 5, ok: 1, ms: 9000, bp: 1 }), rec(4000, 'tt', { u: 7, ty: 'meaning', ok: 0, ms: 3000 })];

/** A key as the database makes them, in order of n. */
const K = n => T.pushKeyAt(at + n * 1000);

function fakeServer(db) {
	const calls = [];
	const fetchFn = async (url, init = {}) => {
		calls.push({ url, init });
		if (url.startsWith('https://oauth2.googleapis.com/token')) {
			const jwt = decodeURIComponent(new URLSearchParams(init.body).get('assertion')), [h, c, s] = jwt.split('.');
			const ok = crypto.createVerify('RSA-SHA256').update(`${h}.${c}`).verify(db.publicKey, Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
			const claims = JSON.parse(Buffer.from(c.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
			return ok && claims.iss === 'sa@kbh.iam' && /firebase\.database/.test(claims.scope) ? { ok: true, status: 200, json: async () => ({ access_token: 'tok1' }) } : { ok: false, status: 400, json: async () => ({ error: 'bad jwt' }) };
		}
		const del = init.method === 'DELETE';
		const u = new URL(url), authed = u.searchParams.get('access_token') === 'tok1' || u.searchParams.get('auth') === 'secret1';
		if (!authed) return { ok: false, status: 401, json: async () => ({ error: 'Permission denied' }) };
		if (del) { const [n, k] = u.pathname.replace(/^\/|\.json$/g, '').split('/'); if (!k) throw new Error('DELETE of a whole node'); delete db.data[n][k]; return { ok: true, status: 200, json: async () => null }; }
		const node = u.pathname.replace(/^\/|\.json$/g, ''), all = db.data[node] || {}, start = u.searchParams.get('startAt'), end = u.searchParams.get('endAt');
		const out = Object.fromEntries(Object.entries(all).filter(([k]) => (!start || k >= JSON.parse(start)) && (!end || k <= JSON.parse(end))));
		return { ok: true, status: 200, json: async () => out };
	};
	return { fetchFn, calls };
}

(async () => {
	const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'fc2tel-'));
	fs.mkdirSync(path.join(repo, 'local'));
	const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
	const db = { publicKey, data: { fc2: { [K(1)]: Tel.payload(subA, { d: 'devA', at }) } } };
	const srv = fakeServer(db);

	let err = null;
	try { await T.pull({ repo, fetchFn: srv.fetchFn, env: {} }); } catch (e) { err = e; }
	assert(err && /no read credentials/.test(err.message) && /apiKey/.test(err.message), 'pull without credentials says what to set up (apiKey/appId cannot read)');

	fs.writeFileSync(path.join(repo, 'local', 'kbh-firebase-adminsdk-x1.json'), JSON.stringify({ client_email: 'sa@kbh.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://oauth2.googleapis.com/token' }));
	let r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	const file = T.recordsFile(repo, false), lines = () => fs.readFileSync(file, 'utf8').trim().split('\n');
	assert(r.submissions === 1 && r.added === 3 && lines().length === 3 && lines().every(l => l.endsWith('\tdv=devA')), 'service account (the console download name): signed JWT -> token -> one submission, its records stored with dv=<device>');

	db.data.fc2[K(2)] = Tel.payload(subB, { d: 'devB', at });
	r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	assert(r.submissions === 1 && r.added === 2 && lines().length === 5, 'a second pull asks from the last key and adds only the new submission');
	assert(new RegExp(`startAt=%22${K(1)}-%22`).test(srv.calls.filter(c => /startAt/.test(c.url)).pop().url), 'the incremental pull query starts right after the last pulled key');
	r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	assert(r.submissions === 0 && r.added === 0, 'nothing new: nothing added');

	fs.unlinkSync(path.join(repo, 'local', 'kbh-firebase-adminsdk-x1.json'));
	fs.writeFileSync(path.join(repo, 'local', 'keys.env'), 'FIREBASE_DB_SECRET=secret1\n');
	db.data.fc2_dbg = { [K(1)]: Tel.payload(subA.slice(1), { d: 'devA', at, dbg: true }) };
	r = await T.pull({ repo, dbg: true, fetchFn: srv.fetchFn, env: {} });
	assert(r.added === 2 && fs.existsSync(T.recordsFile(repo, true)) && lines().length === 5, 'database secret from local/keys.env; --dbg pulls fc2_dbg/ into its own file');

	const saved = path.join(repo, 'saved.tsv');
	fs.writeFileSync(saved, Tel.fileText([...subB, rec(5000, 'an', { u: 9, m: 'h', v: 2, ms: 1500 })], { d: 'devB', at }));
	const im = T.importFile(saved, { repo });
	assert(im.records === 3 && im.added === 1 && lines().length === 6, 'import of a saved file: records already pulled are skipped');
	let bad = null; try { T.importFile(file, { repo }); } catch (e) { bad = e; }
	assert(bad && /not an fc2 telemetry file/.test(bad.message), 'import refuses a file without the header');

	const s = T.summarize(lines());
	assert(s.devA.cards === 2 && s.devA.right === 1 && s.devA.wrong === 1 && s.devA.ms === 4000 && s.devA.sessions === 1, `summary per device: cards, right, wrong, median think time (${JSON.stringify(s.devA)})`);
	assert(s.devB.cards === 3 && s.devB.quiz === 1 && s.devB.quizOk === 1 && s.devB.right === 2 && s.devB.wrong === 1, 'summary counts quizzes and trials as answers');
	assert(/2 device\(s\)/.test(T.summaryText(lines())), 'summary text');

	const C = require('../fc2/cloudsave.js');
	db.data.saves = { mj0aaaaa01: C.payload({ key: 'k'.repeat(24), name: 'Mike' }, '{"save":"A"}', { at: at, lv: 3 }), mj0bbbbb02: C.payload({ key: 'q'.repeat(24), name: 'Mina K' }, '{"save":"B"}', { at: at + 5000 }) };
	const all = await T.listSaves({ repo, fetchFn: srv.fetchFn, env: {} });
	assert(all.length === 2 && all[0].id === 'mj0bbbbb02' && all[1].name === 'Mike' && all[1].lv === 3 && !('key' in all[0]), 'saves: every slot newest first, with name and level, never the owner key');
	const got = await T.fetchSave('mike', { repo, fetchFn: srv.fetchFn, env: {} });
	assert(got.save.id === 'mj0aaaaa01' && fs.readFileSync(got.file, 'utf8') === '{"save":"A"}' && /fc2_saves.mj0aaaaa01_20261211T090000Z\.json$/.test(got.file), 'save <name>: a case-insensitive name match writes that backup text to local/fc2_saves/<id>_<upload time>.json');
	db.data.saves.mj0aaaaa01 = C.payload({ key: 'k'.repeat(24), name: 'Mike' }, '{"save":"A2"}', { at: at + 60000 });
	const got2 = await T.fetchSave('mike', { repo, fetchFn: srv.fetchFn, env: {} });
	assert(got2.file !== got.file && fs.readFileSync(got.file, 'utf8') === '{"save":"A"}', 'a later upload is a new file: the earlier download stays');
	let amb = null; try { await T.fetchSave('m', { repo, fetchFn: srv.fetchFn, env: {} }); } catch (e) { amb = e; }
	assert(amb && /matches 2 saves/.test(amb.message), 'save <name> matching two slots asks for the id');
	// User Reports share the inbox: pull hands them to tools/user_reports.js.
	const U = require('../tools/user_reports.js'), R = require('../fc2/report.js');
	const rep = R.make({ ms: at, salt: 'abc', text: 'Odd \u001b[31mword', about: 'ex1', place: 'play/back', ctx: { lv: 3 }, card: { u: 26, mode: 'learn', ex: [{ vt: 'vs_368', units: '26' }] } });
	db.data.fc2[K(3)] = R.payload(rep, { d: 'devA', b: 'b1' }); db.data.fc2[K(4)] = R.payload(rep, { d: 'devA', b: 'b1' });
	const recs = lines().length; r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	assert(r.submissions === 2 && r.added === 0 && r.reports === 1 && lines().length === recs && U.openCount(repo) === 1, 'a report in the inbox: kept once even when sent twice, no telemetry records added');
	const text = U.showText(U.load(repo), U.find(U.load(repo), rep.id.slice(-4)));
	assert(/Play · card back/.test(text) && /26 아니요/.test(text) && /vs_368.*<== reported/.test(text) && /build b1, device devA, level 3/.test(text) && !text.includes('\u001b'), 'show: place, unit, the reported example, app version; no terminal codes');
	assert(require('../tools/expeditor.js').run({ repo, print: true }).items.some(i => i.id === 'user_reports' && i.n === 1), 'open reports are listed as unfinished work');
	let noNote = null; try { U.resolve(repo, rep.id, 'fixed', ''); } catch (e) { noNote = e; }
	U.resolve(repo, rep.id, 'fixed', 'reworded');
	assert(noNote && U.openCount(repo) === 0 && /fixed/.test(U.listText(U.load(repo), true)) && U.listText(U.load(repo)) === 'no open reports', 'resolve needs a note and closes the report');
	U.reopen(repo, rep.id); U.add(repo, 'from chat', 26);
	assert(U.openCount(repo) === 2, 'reopen, and add for a report made in chat');
	// Entries under hand-made keys (anyone may add them) must not move the pull past real ones.
	db.data.fc2['~~~~~~~~~~~~~~~~~~~~'] = R.payload({ ...rep, id: 'hacker01' }); db.data.fc2[T.pushKeyAt(Date.now() + 400 * 864e5)] = R.payload({ ...rep, id: 'hacker02' }); db.data.fc2['-Hand'] = R.payload({ ...rep, id: 'hacker03' });
	r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	assert(r.submissions === 0 && r.lastKey === K(4), 'entries under a far-future or hand-made key are ignored and do not become the last key');

	// Signed reports (fc2/report_key.js) and the watcher (tools/report_watch.js).
	const Key = require('../fc2/report_key.js'), W = require('../tools/report_watch.js'), subtle = crypto.webcrypto.subtle;
	const mine = await Key.create(subtle), other = await Key.create(subtle);
	const now = (salt, extra = {}) => R.make({ ms: at, salt, text: 'fix <this> $(now) ' + salt, about: 'app', place: 'map', now: true, ...extra });
	const put = async (n, r1, key, change) => { const s1 = key ? await Key.sign(subtle, key, r1) : null; db.data.fc2[K(n)] = { ...R.payload(r1, { d: 'devA', b: 'b1' }, s1), ...(change ? change(s1) : {}) }; };
	assert(/^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/.test(mine.code) && mine.code !== other.code && Key.readCode(mine.code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o')) === mine.code && Key.readCode('short') === null, `a key's code is 16 characters and forgiving to type (${mine.code})`);
	const told = []; let toastOk = true;
	const watcher = W.createWatcher({ repo, fetchFn: srv.fetchFn, env: {}, notify: async (t, x) => { if (!toastOk) throw new Error('no toast'); told.push([t, x]); } });
	await put(5, now('own'), mine); await put(6, now('oth'), other); await put(7, now('non'), null);
	await put(8, now('bad'), mine, s1 => ({ body: s1.body.replace('fix', 'run') }));
	await put(9, now('fak', { }), null, () => ({ report: { ...now('fak'), key: mine.code } }));
	await put(10, now('cal', { now: false }), mine);
	let c = await watcher.check();
	assert(c.added === 6 && !told.length, 'before the phone is trusted nothing is announced, but every report arrives');
	U.trust(repo, mine.code.toLowerCase(), 'my phone');
	toastOk = false; c = await watcher.check();
	assert(c.failed && !c.shown.length, 'a notification that could not be shown is reported');
	toastOk = true; c = await watcher.check();
	assert(told.length === 1 && c.shown.length === 1 && told[0][0] === 'Do this now · Map' && told[0][1] === 'fix <this> $(now) own', `then shown at the next check: only the trusted phone's "Do this now" (${JSON.stringify(told)})`);
	c = await watcher.check(); await W.createWatcher({ repo, fetchFn: srv.fetchFn, env: {}, notify: async () => told.push('again') }).check();
	assert(told.length === 1, 'each report is announced once, also after the watcher restarts');
	const D = U.load(repo), by = salt => D.reports.find(x => x.id.endsWith(salt));
	assert(U.signer(D, by('own')) && U.signer(D, by('cal')) && !['oth', 'non', 'bad', 'fak'].some(x => U.signer(D, by(x))), 'signed: only a valid signature by a trusted key (not another key, no signature, a changed text, or a claimed key)');
	assert(/my phone: signed.*DO NOW/.test(U.showText(D, by('own'))) && /not trusted/.test(U.showText(D, by('oth'))) && /unsigned: anyone/.test(U.showText(D, by('bad'))), 'show says who a report is from');
	U.trust(repo, mine.code, '', false);
	assert(!U.signer(U.load(repo), by('own')), 'untrust takes it back');
	const tokens = srv.calls.length; db.data.fc2 = {}; let refused = null;
	try { await W.createWatcher({ repo, fetchFn: async () => ({ ok: false, status: 401, json: async () => ({}) }), env: {} }).check(); } catch (e) { refused = e; }
	assert(refused && /401/.test(refused.message) && srv.calls.length === tokens, 'a refused read is an error the watcher can report');

	// Size limit: the oldest submissions go, only once they are in records.tsv; reports, other phones and the newest one stay.
	const big = (n, from) => Array.from({ length: n }, (_, i) => rec(from + i, 'an', { u: 5, m: 'l', v: 1, ms: 1000 }));
	db.data.fc2 = { [K(3)]: R.payload(rep, { d: 'devC', b: 'b1' }) };
	const sent = [0, 1, 2, 3].map(i => big(20, 1e5 + i * 1000)), one = Buffer.byteLength(JSON.stringify(Tel.payload(sent[0], { d: 'devC', at })));
	sent.forEach((l, i) => { db.data.fc2[K(20 + i)] = Tel.payload(l, { d: 'devC', at }); });
	const inDb = () => Object.keys(db.data.fc2).filter(k => db.data.fc2[k].d === 'devC' && db.data.fc2[k].tsv).length, before = lines().length;
	let p = await T.prune({ repo, fetchFn: srv.fetchFn, env: {}, limit: one * 2.5 });
	assert(p.deleted === 0 && p.kept === 3 && inDb() === 4, 'prune deletes nothing that was not pulled yet');
	r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {}, limit: one * 2.5 });
	assert(r.added === 80 && r.pruned.deleted === 2 && inDb() === 2 && !(K(20) in db.data.fc2) && K(23) in db.data.fc2 && K(3) in db.data.fc2, 'a pull with new telemetry deletes the oldest beyond the limit; the report stays');
	assert(lines().length === before + 80, 'records.tsv keeps all of it');
	p = await T.prune({ repo, fetchFn: srv.fetchFn, env: {}, limit: 1, dryRun: true });
	assert(p.deleted === 1 && inDb() === 2, '--dry-run deletes nothing, and the newest submission is never offered');
	fs.writeFileSync(file, lines().filter(l => !l.includes(sent[2][7])).join('\n') + '\n');
	p = await T.prune({ repo, fetchFn: srv.fetchFn, env: {}, limit: 1 });
	assert(p.deleted === 0 && p.kept === 1 && inDb() === 2, 'a submission with a record missing from records.tsv is kept');

	// tools/fc2_save_audit.js: a save rolled back to old scores is found from the log, and its repair text puts the answers back.
	const A = require('../tools/fc2_save_audit.js'), St = require('../fc2/store.js');
	const t0 = Math.floor(at / 1000), H = 3600, ev = (sec, code, f, s) => Tel.line((t0 + sec) * 1000, code, s, { ...f, dv: 'devA' });
	const log = A.readRecords([ev(0, 'ss', { lv: 150, ow: 4 }, 's1'), ev(10, 'an', { u: 1, m: 'h', v: 2, sc: -6, ti: 1 }, 's1'), ev(20, 'an', { u: 2, m: 'l', v: -2, sc: -3, ti: 0 }, 's1'), ev(30, 'tt', { u: 3, ok: 1, ti: 1 }, 's1'), ev(40, 'an', { u: 4, m: 'h', v: 1, sc: 5, ti: 1 }, 's1'),
		ev(5 * H, 'ss', { lv: 148, ow: 3 }, 's2'), ev(5 * H + 10, 'an', { u: 4, m: 'h', v: 1, sc: 5, ti: 1 }, 's2'), ev(9 * H, 'an', { u: 1, m: 'l', v: 1, sc: 1, ti: 1 }, 's3')].join('\n'));
	const units = { 1: [4, 1, t0 - 9e5, t0 - 9e5], 2: [3, 0, t0 - 9e5, t0 - 9e5], 4: [5, 1, t0 + 5 * H + 10, t0 + 5 * H + 10] };
	const bad3 = JSON.stringify({ app: St.BACKUP_APP, version: 1, game: { v: 1, level: 148, owned: [1, 2, 4] }, opts: {}, units, notes: {} }), au = A.audit(bad3, log, { at: t0 + 6 * H });
	assert(au.lost.map(x => x.id).sort().join() === '1,2,3' && au.unowned.join() === '3' && au.early.length === 1 && au.early[0].id === 4 && au.drops.length === 2, `audit: overwritten answers, lost unlocks, early reviews and drops; answers after the save do not count (${JSON.stringify(au.lost.map(x => x.id))})`);
	const fix = St.unpackRepair(A.repairText(au, [9, 8]));
	assert(fix.units[1][0] === 0 && fix.units[2][0] === -3 && fix.units[2][2] === t0 - 9e5 && fix.units[3][1] === 2 && !(4 in fix.units) && fix.level === 150 && fix.owned.join() === '3', 'repair: the logged answers (a right one is never below 0), stars after a trial, the level and the unlocks');
	const good = St.newestOf(new Map(Object.entries(units).map(([k, a]) => [Number(k), { score: a[0], tier: a[1], lastCorrect: a[2], lastSeen: a[3] }])), fix.units).prog;
	assert(A.audit(JSON.stringify({ app: St.BACKUP_APP, version: 1, game: { v: 1, level: 150, owned: [1, 2, 3, 4] }, opts: {}, units: St.packProg(good), notes: {} }), log, { at: t0 + 6 * H }).lost.length === 0, 'after the repair nothing is missing');

	fs.writeFileSync(path.join(repo, 'local', 'user_reports.json'), '{broken');
	let broken = null; try { U.add(repo, 'x'); } catch (e) { broken = e; }
	assert(broken && fs.readFileSync(path.join(repo, 'local', 'user_reports.json'), 'utf8') === '{broken', 'an unreadable store is an error, never overwritten');

	fs.rmSync(repo, { recursive: true, force: true });
	console.log(`\nfc2 telemetry tool: ${passed} passed, ${failed} failed`);
	process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
