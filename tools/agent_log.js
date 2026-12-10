#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/agent_log.js'); // failed runs -> test.js report
/**
 * tools/agent_log.js - the append-only agent event log (docs/agent_telemetry_design.md): one tab-separated line per event in
 * local/agent_log/YYYY-MM.tsv:   <ISO time> <code> <session id prefix or -> <key>=<value> ...
 * Writers: .claude/hooks/agent_log_hook.js (ss pr te cp se), test.js (tr), tools/githooks/post-commit (cm), tools/flags.js (fl),
 * tools/exit_log.js (cx). Reader: tools/usage_report.js timeline. Nothing is logged where <repo>/local/ does not exist.
 *
 *   node tools/agent_log.js commit       log the HEAD commit (the git post-commit hook runs this)
 *   node tools/agent_log.js tail [N]     print the last N events (default 20)
 *   node tools/agent_log.js codes        print the event codes and their keys
 */
'use strict';
if (process.argv.includes('--help') || process.argv.includes('-h')) require('./cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');

/** Event codes: the single source for the format (docs/agent_telemetry_design.md mirrors it). */
const CODES = Object.freeze({
	ss: 'session start: src startup/resume/clear/compact, hd git HEAD',
	pr: 'prompt submitted: n characters',
	te: 'turn end (agent stopped): hd HEAD, dt changed files, fl flag files',
	cp: 'context compaction: tg auto/manual',
	se: 'session end: rs reason',
	tr: 'test run: ok 1/0, st failed stage, s seconds, md default/full/only',
	cm: 'commit: h hash, f files, ins/del lines, ag 1 = co-authored by Claude, m subject',
	fl: 'flag file: op w/r (written/removed), nm name',
	cx: 'CLI exited non-zero: t tool, c code',
	rt: "owner's verdict: v good/rework/wrong, why",
});

const clean = v => String(v).replace(/[\t\r\n]+/g, ' ').slice(0, 200);

/** Append one event; never throws (logging must not fail the caller). Returns whether a line was written. */
function append(code, sid, fields = {}, { repo = ROOT, at = new Date() } = {}) {
	try {
		if (!fs.existsSync(path.join(repo, 'local'))) return false;
		const dir = path.join(repo, 'local', 'agent_log');
		fs.mkdirSync(dir, { recursive: true });
		const kv = Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${clean(v)}`);
		fs.appendFileSync(path.join(dir, at.toISOString().slice(0, 7) + '.tsv'), [at.toISOString(), code, sid ? String(sid).slice(0, 8) : '-', ...kv].join('\t') + '\n');
		return true;
	} catch (_) { return false; }
}

/** Parse one log line into { at, code, sid, f: { key: value } }, or null. */
function parseLine(line) {
	const p = line.split('\t');
	if (p.length < 3 || !/^\d{4}-/.test(p[0])) return null;
	const f = {};
	for (const kv of p.slice(3)) { const i = kv.indexOf('='); if (i > 0) f[kv.slice(0, i)] = kv.slice(i + 1); }
	return { at: p[0], code: p[1], sid: p[2] === '-' ? null : p[2], f };
}

/** Every event, oldest first (optionally from `since`, an ISO date or time). */
function read({ repo = ROOT, since = null } = {}) {
	const dir = path.join(repo, 'local', 'agent_log');
	if (!fs.existsSync(dir)) return [];
	const out = [];
	for (const f of fs.readdirSync(dir).filter(n => /^\d{4}-\d\d\.tsv$/.test(n)).sort()) {
		for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
			const e = line && parseLine(line);
			if (e && (!since || e.at >= since)) out.push(e);
		}
	}
	return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Log the HEAD commit (post-commit hook). */
function logCommit(repo = ROOT) {
	const { execFileSync } = require('child_process');
	const git = a => execFileSync('git', a, { cwd: repo, encoding: 'utf8', timeout: 5000 });
	const [h, subject, ...body] = git(['log', '-1', '--format=%h%n%s%n%b']).split('\n');
	let files = 0, ins = 0, del = 0;
	for (const l of git(['show', '--numstat', '--format=', 'HEAD']).split('\n').filter(Boolean)) {
		const [a, d] = l.split('\t');
		files++; ins += Number(a) || 0; del += Number(d) || 0;
	}
	return append('cm', null, { h, f: files, ins, del, ag: /Co-Authored-By: Claude/i.test(body.join('\n')) ? 1 : 0, m: subject }, { repo });
}

function main() {
	const [cmd, arg] = process.argv.slice(2);
	if (cmd === 'commit') { logCommit(); return; }
	if (cmd === 'codes') { for (const [c, d] of Object.entries(CODES)) console.log(`${c}  ${d}`); return; }
	if (cmd === 'tail' || !cmd) {
		const ev = read(), n = Number(arg) || 20;
		if (!ev.length) console.log('(no events yet in local/agent_log/)');
		for (const e of ev.slice(-n)) console.log(`${e.at.slice(0, 19)} ${e.code} ${e.sid || '-'} ${Object.entries(e.f).map(([k, v]) => `${k}=${v}`).join(' ')}`);
		return;
	}
	console.error(`unknown command "${cmd}" (commit, tail, codes; --help)`);
	process.exit(2);
}

if (require.main === module) main();
module.exports = { CODES, append, read, parseLine, logCommit };
