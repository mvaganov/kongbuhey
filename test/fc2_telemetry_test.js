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
		const u = new URL(url), authed = u.searchParams.get('access_token') === 'tok1' || u.searchParams.get('auth') === 'secret1';
		if (!authed) return { ok: false, status: 401, json: async () => ({ error: 'Permission denied' }) };
		const node = u.pathname.replace(/^\/|\.json$/g, ''), all = db.data[node] || {}, start = u.searchParams.get('startAt');
		const out = Object.fromEntries(Object.entries(all).filter(([k]) => !start || k >= JSON.parse(start)));
		return { ok: true, status: 200, json: async () => out };
	};
	return { fetchFn, calls };
}

(async () => {
	const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'fc2tel-'));
	fs.mkdirSync(path.join(repo, 'local'));
	const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
	const db = { publicKey, data: { fc2: { '-N1': Tel.payload(subA, { d: 'devA', at }) } } };
	const srv = fakeServer(db);

	let err = null;
	try { await T.pull({ repo, fetchFn: srv.fetchFn, env: {} }); } catch (e) { err = e; }
	assert(err && /no read credentials/.test(err.message) && /apiKey/.test(err.message), 'pull without credentials says what to set up (apiKey/appId cannot read)');

	fs.writeFileSync(path.join(repo, 'local', 'kbh-firebase-adminsdk-x1.json'), JSON.stringify({ client_email: 'sa@kbh.iam', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://oauth2.googleapis.com/token' }));
	let r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	const file = T.recordsFile(repo, false), lines = () => fs.readFileSync(file, 'utf8').trim().split('\n');
	assert(r.submissions === 1 && r.added === 3 && lines().length === 3 && lines().every(l => l.endsWith('\tdv=devA')), 'service account (the console download name): signed JWT -> token -> one submission, its records stored with dv=<device>');

	db.data.fc2['-N2'] = Tel.payload(subB, { d: 'devB', at });
	r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	assert(r.submissions === 1 && r.added === 2 && lines().length === 5, 'a second pull asks from the last key and adds only the new submission');
	assert(/startAt=%22-N1%22/.test(srv.calls[srv.calls.length - 1].url), 'the incremental pull query starts at the last pulled key');
	r = await T.pull({ repo, fetchFn: srv.fetchFn, env: {} });
	assert(r.submissions === 0 && r.added === 0, 'nothing new: nothing added');

	fs.unlinkSync(path.join(repo, 'local', 'kbh-firebase-adminsdk-x1.json'));
	fs.writeFileSync(path.join(repo, 'local', 'keys.env'), 'FIREBASE_DB_SECRET=secret1\n');
	db.data.fc2_dbg = { '-D1': Tel.payload(subA.slice(1), { d: 'devA', at, dbg: true }) };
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
	assert(got.save.id === 'mj0aaaaa01' && fs.readFileSync(got.file, 'utf8') === '{"save":"A"}' && /fc2_saves/.test(got.file), 'save <name>: a case-insensitive name match writes that backup text to local/fc2_saves/<id>.json');
	let amb = null; try { await T.fetchSave('m', { repo, fetchFn: srv.fetchFn, env: {} }); } catch (e) { amb = e; }
	assert(amb && /matches 2 saves/.test(amb.message), 'save <name> matching two slots asks for the id');
	// User Reports share the inbox: pull hands them to tools/user_reports.js.
	const U = require('../tools/user_reports.js'), R = require('../fc2/report.js');
	const rep = R.make({ ms: at, salt: 'abc', text: 'Odd \u001b[31mword', about: 'ex1', place: 'play/back', ctx: { lv: 3 }, card: { u: 26, mode: 'learn', ex: [{ vt: 'vs_368', units: '26' }] } });
	db.data.fc2['-N3'] = R.payload(rep, { d: 'devA', b: 'b1' }); db.data.fc2['-N4'] = R.payload(rep, { d: 'devA', b: 'b1' });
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
	fs.writeFileSync(path.join(repo, 'local', 'user_reports.json'), '{broken');
	let broken = null; try { U.add(repo, 'x'); } catch (e) { broken = e; }
	assert(broken && fs.readFileSync(path.join(repo, 'local', 'user_reports.json'), 'utf8') === '{broken', 'an unreadable store is an error, never overwritten');

	fs.rmSync(repo, { recursive: true, force: true });
	console.log(`\nfc2 telemetry tool: ${passed} passed, ${failed} failed`);
	process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
