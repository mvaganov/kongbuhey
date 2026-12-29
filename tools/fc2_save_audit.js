#!/usr/bin/env node
'use strict';
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/fc2_save_audit.js'); // failed runs -> test.js report
/**
 * tools/fc2_save_audit.js - did an fc2 save lose progress? Compares it with the player's answer history (telemetry), and repairs it.
 *
 *   node tools/fc2_save_audit.js check  [save.json] [--device D] [--list]   what the save lost, and signs of loss in the history
 *   node tools/fc2_save_audit.js repair [save.json] [--device D] [--out F]  a short text that gives back only what was lost
 *                                                                           (default: local/fc2_saves/repair_<save name>.txt)
 *
 * save.json defaults to the newest file in local/fc2_saves/. Get both halves first (on the phone: Menu > Data > Submit telemetry, then
 * Cloud save > Upload; here: node tools/fc2_telemetry.js pull, then save <id|name>). --device is only needed with several phones.
 *
 * What check reports
 *   overwritten   units whose last logged answer is newer than the save's "last seen": the answer was made and is gone. Real loss.
 *   unlocks       units answered while unlocked that the save does not own, and drops of the unlocked count between page loads
 *   level         drops of the level between page loads (the level never goes down in play)
 *   early         reviews that came due before their interval was over: the date of an earlier answer had been put back
 *   restores      logged restores (rc) and "Mature all" (mt), which explain the lines above
 *
 * Repair: paste the text into Menu > Backup / restore > Restore from text (the phone needs a build from 2026-12-29 or later). It is merged:
 * newest answer wins, nothing goes down, so playing on in the meantime is safe. Scores come from the log; after a trial, which logs no
 * score, the game's rules give it. A right answer on an overdue unit that was logged below 0 becomes 0 (the rule since 2026-12-29).
 * Lost pulls log a count, not units: the units answered since, then course order (the order pulls follow) up to that count.
 */
if (process.argv.includes('--help') || process.argv.includes('-h')) require('./cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs'), path = require('path');
const Tel = require('../fc2/telemetry.js'), Store = require('../fc2/store.js'), G = require('../fc2/game.js');
const ROOT = path.resolve(__dirname, '..'), SLACK = 5;   // seconds between an answer's date in the save and its log line

/** Stored telemetry text -> records { t (seconds), at, code, sid, f }, oldest first; only one device's when given. */
function readRecords(text, device = null) {
	return String(text).split(/\r?\n/).map(Tel.parseLine).filter(r => r && (!device || r.f.dv === device)).map(r => ({ ...r, t: Date.parse(r.at) / 1000 })).sort((a, b) => a.t - b.t);
}
/** Replay the log: Map unit -> { u: { score, tier, lastCorrect, lastSeen }, at, sid, good } after its last logged answer. */
function replay(records) {
	const out = new Map(), early = [];
	for (const r of records) {
		const id = Number(r.f.u), prev = out.get(id), p = prev ? prev.u : null;
		if (r.code === 'mt') {   // every date moved back
			const s = (Number(r.f.min) || 0) * 60;
			for (const x of out.values()) { x.u.lastSeen -= s; if (x.u.lastCorrect) x.u.lastCorrect -= s; }
			continue;
		}
		if (r.code === 'rs' && p) { p.score = Number(r.f.sc); continue; }
		if (r.code !== 'an' && r.code !== 'tt') continue;
		const t = Math.floor(r.t), trial = r.code === 'tt', due = trial || r.f.m === 'h';
		if (due && prev && prev.good && r.t - p.lastCorrect < G.T.INTERVAL[p.tier] - 60) early.push({ id, at: r.at, hours: (r.t - p.lastCorrect) / 3600, needs: G.T.INTERVAL[p.tier] / 3600, from: prev.sid, to: r.sid });
		let u;
		if (trial) u = G.answerTrial({ score: p ? p.score : G.T.ESTABLISHED, tier: Number(r.f.ti) || 0, lastCorrect: t - G.T.INTERVAL[Number(r.f.ti) || 0], lastSeen: 0 }, 0, r.f.ok === '1', t, 'ripe').unit;
		else {
			const v = Number(r.f.v), right = v > 0;
			u = { score: Number(r.f.sc), tier: Number(r.f.ti) || 0, lastCorrect: right && r.f.m !== 'p' ? t : p ? p.lastCorrect : 0, lastSeen: t };
			if (right && r.f.m === 'h') u.score = Math.max(0, u.score);
		}
		if (trial && r.f.ok !== '1') u.lastCorrect = p ? p.lastCorrect : 0;
		out.set(id, { u, at: r.at, sid: r.sid, good: u.lastCorrect === t && u.score >= G.T.ESTABLISHED });
	}
	return { units: out, early };
}
/** Units a pull may give, in course order (the order pulls follow). */
function pullOrder() {
	const { KR_EN_languageUnits: rows, DATA_SCHEMA: C } = require('../data/data.js'), alias = require('../korean/core/primitives.js').buildAliasMap(rows);
	return rows.filter(u => u && !alias.has(u[C.Id]) && !G.isNameRow(u, C) && !G.isPlaceholderRow(u, C))
		.sort((a, b) => G.packRank(a[C.Source]) - G.packRank(b[C.Source]) || (Number(a[C.PriorityScore]) || 0) - (Number(b[C.PriorityScore]) || 0) || a[C.Id] - b[C.Id]).map(u => u[C.Id]);
}

/**
 * save: a backup text or object; records: readRecords(). at: when the save was made (seconds; later answers are not lost, just later).
 * Returns { lost: [{ id, saved, logged, at, sid }], unowned, unlocks: { most, have }, level: { most, have }, drops, early, restores }.
 */
function audit(save, records, { at = Infinity } = {}) {
	const s = Store.unpackBackup(save), rec = records.filter(r => r.t <= at), { units, early } = replay(rec), owned = new Set(s.game.owned || []);
	const lost = [], unowned = [...new Set(rec.filter(r => r.f.u).map(r => Number(r.f.u)))].filter(id => !owned.has(id));   // a quiz logs its unit too
	for (const [id, x] of units) {
		if (!owned.has(id)) { lost.push({ id, saved: null, logged: x.u, at: x.at, sid: x.sid }); continue; }
		const cur = s.prog.get(id) || G.blankUnit();
		if (Math.max(cur.lastSeen, cur.lastCorrect) < x.u.lastSeen - SLACK) {
			if (!x.u.lastCorrect) x.u.lastCorrect = cur.lastCorrect;   // the log starts later than the unit's last right answer
			lost.push({ id, saved: cur, logged: x.u, at: x.at, sid: x.sid });
		}
	}
	const starts = rec.filter(r => r.code === 'ss').map(r => ({ at: r.at, lv: Number(r.f.lv) || 0, ow: Number(r.f.ow) || 0 })), drops = [];
	starts.push({ at: 'the save', lv: Number(s.game.level) || 1, ow: owned.size });
	for (let i = 1; i < starts.length; i++) for (const k of ['lv', 'ow']) if (starts[i][k] < starts[i - 1][k]) drops.push({ at: starts[i].at, what: k === 'lv' ? 'level' : 'unlocked units', from: starts[i - 1][k], to: starts[i][k] });
	const most = k => Math.max(...starts.map(x => x[k]));
	return { lost, unowned, unlocks: { most: most('ow'), have: owned.size }, level: { most: most('lv'), have: Number(s.game.level) || 1 }, drops, early, restores: rec.filter(r => r.code === 'rc' || r.code === 'mt'), owned };
}
/** The repair text for an audit. order: units in pull order, to name lost pulls. */
function repairText(a, order = pullOrder()) {
	const units = Object.fromEntries(a.lost.map(x => [x.id, [x.logged.score, x.logged.tier, x.logged.lastCorrect, x.logged.lastSeen]]));
	const add = new Set(a.unowned), want = Math.max(add.size, a.unlocks.most - a.unlocks.have);
	for (const id of order) { if (add.size >= want) break; if (!a.owned.has(id)) add.add(id); }
	return Store.packRepair({ units, owned: [...add], level: a.level.most > a.level.have ? a.level.most : 0 });
}

const show = u => (u ? `score ${u.score}, ${u.tier} star(s)` : 'not unlocked');
function report(a, list) {
	const out = [`overwritten: ${a.lost.filter(x => x.saved).length} unit(s) whose last answer is missing from the save`];
	const by = {};
	for (const x of a.lost) if (x.saved) by[x.sid] = (by[x.sid] || 0) + 1;
	for (const [sid, n] of Object.entries(by)) out.push(`  ${n} answered in session ${sid} (${a.lost.find(x => x.sid === sid).at.slice(0, 16)})`);
	if (list) for (const x of a.lost) out.push(`  unit ${x.id}: logged ${x.at.slice(0, 16)} ${show(x.logged)}; save has ${show(x.saved)}`);
	out.push(`unlocks: the save has ${a.unlocks.have}, the most ever logged is ${a.unlocks.most}; ${a.unowned.length} unit(s) answered but not unlocked in the save`);
	out.push(`level: the save has ${a.level.have}, the highest logged is ${a.level.most}`);
	for (const d of a.drops) out.push(`  ${d.what} fell from ${d.from} to ${d.to} (${d.at.slice(0, 16)})`);
	out.push(`early: ${a.early.length} review(s) came back before they were due`);
	if (list) for (const e of a.early) out.push(`  unit ${e.id} ${e.at.slice(0, 16)}: after ${e.hours.toFixed(1)} h, needs ${e.needs} h (${e.from} -> ${e.to})`);
	out.push(`restores and "Mature all" logged: ${a.restores.length}`);
	for (const r of a.restores) out.push(`  ${r.at.slice(0, 16)} ${r.code} ${Object.entries(r.f).filter(([k]) => k !== 'dv').map(([k, v]) => `${k}=${v}`).join(' ')}`);
	return out.join('\n');
}

/** When a save file was made: the date in its name (fc2_telemetry.js save), else the file's own. Seconds. */
function savedAt(file) {
	const m = path.basename(file).match(/_(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/);
	return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000 : fs.statSync(file).mtimeMs / 1000;
}
function newestSave(repo = ROOT) {
	const dir = path.join(repo, 'local', 'fc2_saves'), files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json') && !/_dbg/.test(f)).map(f => path.join(dir, f)) : [];
	if (!files.length) throw new Error('no save in local/fc2_saves/ (node tools/fc2_telemetry.js save <id|name>)');
	return files.sort((a, b) => savedAt(b) - savedAt(a))[0];
}

function main(argv) {
	const [cmd, ...rest] = argv, opt = k => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
	if (cmd !== 'check' && cmd !== 'repair') { console.log('usage: node tools/fc2_save_audit.js check|repair [save.json] [--device D] [--list] [--out F] (details: --help)'); if (cmd) process.exitCode = 1; return; }
	const file = rest.find((a, i) => !a.startsWith('--') && !['--device', '--out'].includes(rest[i - 1])) || newestSave(), log = path.join(ROOT, 'local', 'fc2_telemetry', 'records.tsv');
	if (!fs.existsSync(log)) throw new Error('no telemetry yet (node tools/fc2_telemetry.js pull)');
	const text = fs.readFileSync(log, 'utf8'), device = opt('--device'), devices = new Set(readRecords(text).map(r => r.f.dv));
	if (!device && devices.size > 1) throw new Error(`telemetry from ${devices.size} phones (${[...devices].join(', ')}): say which with --device`);
	const a = audit(fs.readFileSync(file, 'utf8'), readRecords(text, device), { at: savedAt(file) });
	console.log(`${path.relative(ROOT, file)}, made ${new Date(savedAt(file) * 1000).toISOString().slice(0, 16)}\n${report(a, rest.includes('--list'))}`);
	if (cmd !== 'repair') return;
	const out = opt('--out') || path.join(path.dirname(file), `repair_${path.basename(file, '.json')}.txt`), fix = repairText(a), d = JSON.parse(fix);
	fs.writeFileSync(out, fix);
	console.log(`\nrepair: ${Object.keys(d.units).length} unit(s), ${d.owned.length} unlock(s)${d.level ? `, level ${d.level}` : ''}, ${(fix.length / 1024).toFixed(1)} KB -> ${path.relative(ROOT, out)}\n  on the phone (updated): Menu > Backup / restore, replace the text with it, Restore from text`);
}
if (require.main === module) { try { main(process.argv.slice(2)); } catch (e) { console.error(String(e && e.message || e)); process.exitCode = 1; } }
module.exports = { readRecords, replay, audit, repairText, pullOrder, savedAt, newestSave };
