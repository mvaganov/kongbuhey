#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/usage_report.js'); // failed runs -> test.js report
/**
 * tools/usage_report.js - token use and agent workflow of this repo's Claude Code sessions (docs/agent_telemetry_design.md).
 * Reads the local transcripts (~/.claude/projects/<repo path, every non-alphanumeric character as "-">/*.jsonl, subagents included)
 * and the event log local/agent_log/ (tools/agent_log.js). Only sessions run on this machine are there.
 *
 *   node tools/usage_report.js                 one line per week (default)
 *   node tools/usage_report.js --sessions      one line per session, with its model/effort pairs and title
 *   node tools/usage_report.js --by-model      totals per model/effort pair (does a cheaper setting take more steps or fail more?)
 *   node tools/usage_report.js --turns [sid]   one line per prompt: steps, context at its start and end, tools, failures, files written
 *   node tools/usage_report.js --tools         tool calls by name, and how many failed
 *   node tools/usage_report.js --files         files read and edited most (a file every session re-reads wants a doc or a CLI)
 *   node tools/usage_report.js --context       what tool results added to the context, by tool and command (paid again every step)
 *   node tools/usage_report.js --retries       failed commands, retries right after a failure, failures repeated across sessions
 *   node tools/usage_report.js timeline [--since 2026-12-10]   event log + prompts in time order, events joined to sessions
 *   node tools/usage_report.js export          write local/agent_log/sessions/<sid8>.tsv: each transcript compressed (regenerated)
 *   node tools/usage_report.js --json          every session's totals as JSON
 *   --dir <path>  read transcripts from another folder;  --since <date>  only sessions started from that date
 *
 * Columns: prompts = turns the person started; steps = model calls (each one re-reads the whole context); out = output tokens;
 * read = cached context read (cheap per token but most of the volume); write = context written to the cache; ctx/step = mean
 * context per step (input + read + write); fail% = tool results that were errors (a refused call, a non-zero Bash exit).
 * Characters -> tokens: roughly 3-4 characters per token for English and code, fewer for Korean.
 */
'use strict';
if (process.argv.includes('--help') || process.argv.includes('-h')) require('./cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs'), path = require('path'), os = require('os');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const opt = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const DIR = opt('--dir') ? path.resolve(opt('--dir')) : path.join(os.homedir(), '.claude', 'projects', ROOT.replace(/[^A-Za-z0-9]/g, '-'));
const WRITE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);

/** A tool result that reports a failure: the harness's error flag, or a shell's non-zero exit. */
function isFailure(c) {
	if (c.is_error) return true;
	return /^Exit code [1-9]/.test(resultText(c));
}
function resultText(c) {
	return typeof c.content === 'string' ? c.content : Array.isArray(c.content) ? c.content.map(x => x.text || '').join('') : '';
}

/** The line of a failed result that says what went wrong: the first that looks like an error, else the last non-empty one. */
function errorLine(text) {
	const lines = text.replace(/^Exit code \d+\s*/, '').split('\n').map(l => l.trim()).filter(Boolean);
	const isError = l => /error|fail|cannot|can't|not found|unrecognized|unknown|denied|refused|invalid/i.test(l) && !/\b0 failed|FAILED:\s+0\b/.test(l);
	return (lines.find(isError) || lines[lines.length - 1] || '').slice(0, 100);
}

/** A path relative to the repo when inside it, with forward slashes. */
function relPath(p) {
	if (!p) return '';
	const norm = String(p).replace(/\\/g, '/'), root = ROOT.replace(/\\/g, '/');
	return norm.toLowerCase().startsWith(root.toLowerCase() + '/') ? norm.slice(root.length + 1) : norm;
}

/** The part of a shell command that names what ran: "node tools/vs_tune.js", "git diff", "sed" (set -o pipefail, cd, env stripped). */
function commandKey(cmd) {
	let c = String(cmd || '').trim();
	for (;;) {
		const before = c;
		c = c.replace(/^set -[a-z]+( pipefail)?\s*;\s*/, '').replace(/^set -[a-z]+\s*\n/, '').replace(/^cd\s+("[^"]*"|\S+)\s*(&&|;)\s*/, '')
			.replace(/^[A-Za-z_][A-Za-z0-9_]*=("[^"]*"|'[^']*'|\S+)\s*(;\s*|\n)?/, '').replace(/^(time|npx)\s+/, '').trim();
		if (c === before) break;
	}
	const w = c.split(/\s+/);
	if (w[0] === 'node' && w[1] && !w[1].startsWith('-')) return `node ${relPath(w[1].replace(/^["']|["']$/g, ''))}`;
	if (w[0] === 'node') return `node ${w[1] || ''}`.trim();
	if (['git', 'npm'].includes(w[0])) return `${w[0]} ${w[1] || ''}`.trim();
	return w[0] || '(empty)';
}

/** "claude-opus-5-5" -> "opus-5.5", "claude-haiku-5-5-20261001" -> "haiku-5.5"; anything else as given ("" when missing). */
function modelShort(id) {
	const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(String(id || ''));
	return m ? `${m[1]}-${m[2]}${m[3] ? '.' + m[3] : ''}` : String(id || '');
}
/** The model/effort pair of a step: "opus-5.5/medium". */
const pairOf = s => `${s.md || '?'}/${s.ef || '?'}`;
/** The pairs of a list of records, most steps first: "opus-5.5/medium" or "opus-5.5/medium+haiku-5.5/?". */
function pairMix(recs) {
	const n = new Map();
	for (const r of recs) if (r.c === 's') n.set(pairOf(r), (n.get(pairOf(r)) || 0) + 1);
	return [...n].sort((a, b) => b[1] - a[1]).map(([p]) => p).join('+') || '-';
}

/**
 * One transcript reduced to compact records, in order: { c: 'p' prompt | 'b' background notice | 'k' compaction summary |
 * 's' model step | 'u' tool use | 'r' tool result, at, ...fields }. All views and the export read these.
 */
function derive(records) {
	const out = [], seen = new Set(), useById = new Map();
	let title = null;
	for (const o of records) {
		if (o.type === 'custom-title' && o.customTitle) title = o.customTitle;
		const m = o.message, at = o.timestamp;
		if (!m || !at) continue;
		if (o.type === 'user') {
			const content = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content || []);
			const text = content.filter(c => c.type === 'text').map(c => c.text || '').join('\n');
			if (o.isCompactSummary) out.push({ c: 'k', at });
			else if (text && !o.isMeta && !o.isSidechain) {
				if (/^\s*<task-notification>/.test(text)) out.push({ c: 'b', at });
				else out.push({ c: 'p', at, n: text.length, t: text.replace(/\s+/g, ' ').trim().slice(0, 80) });
			}
			for (const c of content) if (c.type === 'tool_result') {
				const u = useById.get(c.tool_use_id), ok = !isFailure(c);
				out.push({ c: 'r', at, id: c.tool_use_id, ok, ch: resultText(c).length, tool: u ? u.t : '?', key: u ? u.key : '?', err: ok ? '' : errorLine(resultText(c)) });
			}
		} else if (o.type === 'assistant') {
			for (const c of m.content || []) if (c.type === 'tool_use') {
				const inp = c.input || {}, f = relPath(inp.file_path || inp.notebook_path || inp.path || '');
				const u = { c: 'u', at, id: c.id, t: c.name, f, cmd: c.name === 'Bash' || c.name === 'PowerShell' ? String(inp.command || '').slice(0, 300) : '' };
				u.key = u.cmd ? commandKey(u.cmd) : c.name;
				out.push(u);
				useById.set(c.id, u);
			}
			if (m.usage && !seen.has(m.id)) {
				seen.add(m.id);
				const x = m.usage, md = modelShort(m.model), rq = modelShort(o.requestedModel);
				const s = { c: 's', at, in: x.input_tokens || 0, rd: x.cache_read_input_tokens || 0, wr: x.cache_creation_input_tokens || 0, out: x.output_tokens || 0,
					md, ef: o.effort || o.perTurnEffort || '' };
				if (rq && rq !== md) s.rq = rq;   // asked for another model (a fallback answered)
				out.push(s);
			}
		}
	}
	return { title, recs: out };
}

/** Totals of a list of derived records. */
function totals(recs) {
	const t = { prompts: 0, steps: 0, out: 0, input: 0, read: 0, write: 0, results: 0, failures: 0 };
	for (const r of recs) {
		if (r.c === 'p') t.prompts++;
		else if (r.c === 's') { t.steps++; t.out += r.out; t.input += r.in; t.read += r.rd; t.write += r.wr; }
		else if (r.c === 'r') { t.results++; if (!r.ok) t.failures++; }
	}
	return t;
}
const addTotals = (a, b) => { const t = { ...a }; for (const k of Object.keys(b)) t[k] = (t[k] || 0) + b[k]; return t; };

function readJsonl(file) {
	const records = [];
	for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
		if (!line) continue;
		try { records.push(JSON.parse(line)); } catch (_) { /* a line cut off mid-write */ }
	}
	return records;
}

/** Every session: { id, title, start, end, recs } with its subagents' records merged in time order. */
function loadSessions() {
	if (!fs.existsSync(DIR)) return [];
	const sessions = [];
	for (const e of fs.readdirSync(DIR, { withFileTypes: true })) {
		if (!e.isFile() || !e.name.endsWith('.jsonl')) continue;
		const id = e.name.slice(0, -6), d = derive(readJsonl(path.join(DIR, e.name)));
		const sub = path.join(DIR, id, 'subagents');
		if (fs.existsSync(sub)) for (const f of fs.readdirSync(sub)) if (f.endsWith('.jsonl')) d.recs.push(...derive(readJsonl(path.join(sub, f))).recs.filter(r => r.c !== 'p'));
		if (!d.recs.some(r => r.c === 's')) continue;
		d.recs.sort((a, b) => a.at.localeCompare(b.at));
		sessions.push({ id, title: d.title, start: d.recs[0].at, end: d.recs[d.recs.length - 1].at, recs: d.recs });
	}
	// --since keeps sessions active from that time (the timeline filters its rows itself)
	const since = opt('--since');
	return sessions.filter(s => !since || s.end >= since).sort((a, b) => a.start.localeCompare(b.start));
}

const K = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n));
const HEAD = 'prompts  steps    out   read  write  steps/prompt  ctx/step  fail%';
const cols = t => [String(t.prompts).padStart(7), String(t.steps).padStart(6), K(t.out).padStart(6), K(t.read).padStart(6), K(t.write).padStart(6),
	(t.steps / Math.max(1, t.prompts)).toFixed(1).padStart(13), K((t.input + t.read + t.write) / Math.max(1, t.steps)).padStart(9),
	(100 * t.failures / Math.max(1, t.results)).toFixed(0).padStart(6)].join(' ');
const weekOf = iso => { const d = new Date(iso.slice(0, 10)); return new Date(d - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); };
const ctxOf = s => s.in + s.rd + s.wr;

/** Split a session's records into turns, one per prompt (records before the first prompt are skipped). */
function turns(s) {
	const out = [];
	let cur = null;
	for (const r of s.recs) {
		if (r.c === 'p') { cur = { prompt: r, recs: [] }; out.push(cur); } else if (cur) cur.recs.push(r);
	}
	return out;
}

function viewTurns(sessions) {
	const only = args[args.indexOf('--turns') + 1];
	const pick = only && !only.startsWith('-') ? sessions.filter(s => s.id.startsWith(only)) : sessions;
	console.log('time              steps  ctx start>end   tools  fail  min  written  model/effort      prompt');
	for (const s of pick) {
		console.log(`## ${s.id.slice(0, 8)} ${s.title || ''}`);
		for (const t of turns(s)) {
			const steps = t.recs.filter(r => r.c === 's'), uses = t.recs.filter(r => r.c === 'u'), fails = t.recs.filter(r => r.c === 'r' && !r.ok).length;
			const written = new Set(uses.filter(u => WRITE_TOOLS.has(u.t)).map(u => u.f)).size;
			const last = t.recs.length ? t.recs[t.recs.length - 1].at : t.prompt.at, min = (new Date(last) - new Date(t.prompt.at)) / 6e4;
			const ctx = steps.length ? `${K(ctxOf(steps[0]))}>${K(ctxOf(steps[steps.length - 1]))}` : '-';
			const compacted = t.recs.some(r => r.c === 'k') ? ' [compacted]' : '';
			console.log(`${t.prompt.at.slice(5, 16).replace('T', ' ')}  ${String(steps.length).padStart(10)}  ${ctx.padStart(12)}  ${String(uses.length).padStart(6)}  ${String(fails).padStart(4)}  ${min.toFixed(0).padStart(3)}  ${String(written).padStart(7)}  ${pairMix(t.recs).padEnd(16)}  ${t.prompt.t.slice(0, 60)}${compacted}`);
		}
	}
}

function viewTools(sessions) {
	const calls = {}, fails = {};
	for (const s of sessions) for (const r of s.recs) {
		if (r.c === 'u') calls[r.t] = (calls[r.t] || 0) + 1;
		if (r.c === 'r' && !r.ok) fails[r.tool] = (fails[r.tool] || 0) + 1;
	}
	console.log('calls  failed  tool');
	for (const [n, c] of Object.entries(calls).sort((a, b) => b[1] - a[1])) console.log(`${String(c).padStart(5)} ${String(fails[n] || 0).padStart(7)}  ${n}`);
}

function viewFiles(sessions) {
	const files = new Map();
	const get = f => { if (!files.has(f)) files.set(f, { reads: 0, edits: 0, sessions: new Set() }); return files.get(f); };
	for (const s of sessions) for (const r of s.recs) {
		if (r.c !== 'u' || !r.f) continue;
		const e = get(r.f);
		if (WRITE_TOOLS.has(r.t)) e.edits++; else e.reads++;
		e.sessions.add(s.id);
	}
	console.log('reads  edits  sessions  file   (Read, Grep, Glob and edit tools; shell reads such as sed or cat count under --context)');
	for (const [f, e] of [...files].sort((a, b) => (b[1].reads + b[1].edits) - (a[1].reads + a[1].edits)).slice(0, 30)) {
		console.log(`${String(e.reads).padStart(5)}  ${String(e.edits).padStart(5)}  ${String(e.sessions.size).padStart(8)}  ${f}`);
	}
}

function viewContext(sessions) {
	const by = new Map();
	let all = 0;
	for (const s of sessions) for (const r of s.recs) {
		if (r.c !== 'r') continue;
		const k = r.tool === 'Bash' || r.tool === 'PowerShell' ? `${r.tool}: ${r.key}` : r.tool;
		if (!by.has(k)) by.set(k, { n: 0, ch: 0, max: 0 });
		const e = by.get(k);
		e.n++; e.ch += r.ch; e.max = Math.max(e.max, r.ch); all += r.ch;
	}
	console.log(`Tool results added ${K(all)} characters to the context in ${sessions.length} sessions. Each stays in every later step of its session.`);
	console.log('  chars  share  calls  mean   max  tool / command');
	for (const [k, e] of [...by].sort((a, b) => b[1].ch - a[1].ch).slice(0, 25)) {
		console.log(`${K(e.ch).padStart(7)}  ${(100 * e.ch / Math.max(1, all)).toFixed(0).padStart(4)}%  ${String(e.n).padStart(5)}  ${K(e.ch / e.n).padStart(4)}  ${K(e.max).padStart(4)}  ${k}`);
	}
}

function viewRetries(sessions) {
	const failed = new Map(), errs = new Map();
	let retries = 0, failures = 0;
	for (const s of sessions) {
		const results = s.recs.filter(r => r.c === 'r');
		results.forEach((r, i) => {
			if (r.ok) return;
			failures++;
			const k = `${r.tool}: ${r.key}`;
			if (!failed.has(k)) failed.set(k, { n: 0, retried: 0, last: '' });
			const e = failed.get(k);
			e.n++; e.last = r.err;
			// a retry: the same tool and command run again within the next 3 tool calls
			if (results.slice(i + 1, i + 4).some(x => x.tool === r.tool && x.key === r.key)) { e.retried++; retries++; }
			const msg = r.err.replace(/\d+/g, '#').replace(/["'`].*?["'`]/g, '"…"').slice(0, 80);
			if (!errs.has(msg)) errs.set(msg, new Set());
			errs.get(msg).add(s.id);
		});
	}
	console.log(`${failures} failed tool calls, ${retries} retried right away (same tool and command within 3 calls)`);
	console.log('failed  retried  tool: command   last error');
	for (const [k, e] of [...failed].sort((a, b) => b[1].n - a[1].n).slice(0, 20)) console.log(`${String(e.n).padStart(6)}  ${String(e.retried).padStart(7)}  ${k}   ${e.last.slice(0, 70)}`);
	const repeated = [...errs].filter(([, ids]) => ids.size > 1);
	console.log(`\nErrors seen in more than one session (${repeated.length}): a tool or doc could prevent these`);
	for (const [m, ids] of repeated.sort((a, b) => b[1].size - a[1].size).slice(0, 15)) console.log(`${String(ids.size).padStart(4)}  ${m}`);
}

/**
 * Totals per model/effort pair. Steps count under their own pair (a subagent on another model counts there); a prompt under the
 * pair of its turn's first step; a tool result under the pair of the step before it.
 */
function byModel(sessions) {
	const by = new Map();
	const get = p => { if (!by.has(p)) by.set(p, totals([])); return by.get(p); };
	for (const s of sessions) {
		let cur = null, pending = 0;
		for (const r of s.recs) {
			if (r.c === 'p') pending++;
			else if (r.c === 's') {
				cur = pairOf(r);
				const t = get(cur);
				t.steps++; t.out += r.out; t.input += r.in; t.read += r.rd; t.write += r.wr; t.prompts += pending; pending = 0;
			} else if (r.c === 'r' && cur) { const t = get(cur); t.results++; if (!r.ok) t.failures++; }
		}
	}
	return by;
}
function viewByModel(sessions) {
	console.log(`model/effort        ${HEAD}`);
	for (const [p, t] of [...byModel(sessions)].sort((a, b) => b[1].steps - a[1].steps)) console.log(`${p.padEnd(18)}  ${cols(t)}`);
	console.log('(prompts count under the first step of their turn; steps/prompt mixes in subagent steps run on other models)');
}

/** Event log merged with prompts; an event without a session id joins the session whose time window holds it. */
function viewTimeline(sessions) {
	const AgentLog = require('./agent_log.js');
	const since = opt('--since') || '';
	const owner = at => { const s = sessions.find(x => x.start <= at && at <= x.end); return s ? s.id.slice(0, 8) : '-'; };
	const rows = AgentLog.read({ since }).map(e => ({ at: e.at, line: `${e.code}  ${e.sid || owner(e.at) + '*'}  ${Object.entries(e.f).map(([k, v]) => `${k}=${v}`).join(' ')}` }));
	for (const s of sessions) for (const r of s.recs) if (r.c === 'p' && r.at >= since) rows.push({ at: r.at, line: `p   ${s.id.slice(0, 8)}  ${r.t.slice(0, 70)}` });
	rows.sort((a, b) => a.at.localeCompare(b.at));
	console.log('time                 code  session (* = joined by time)  fields');
	for (const r of rows) console.log(`${r.at.slice(0, 19).replace('T', ' ')}  ${r.line}`);
	if (!rows.length) console.log('(nothing logged yet)');
}

/** local/agent_log/sessions/<sid8>.tsv: each transcript compressed to one line per record (regenerated on every export). */
function exportSessions(sessions) {
	const dir = path.join(ROOT, 'local', 'agent_log', 'sessions');
	if (!fs.existsSync(path.join(ROOT, 'local'))) { console.log('no local/ folder: nothing exported'); return; }
	fs.mkdirSync(dir, { recursive: true });
	const clean = v => String(v).replace(/[\t\r\n]+/g, ' ');
	let lines = 0;
	for (const s of sessions) {
		const out = [`# ${s.id} ${s.title || ''} (tools/usage_report.js export; codes: docs/agent_telemetry_design.md)`];
		for (const r of s.recs) {
			const f = r.c === 'p' ? { n: r.n, t: r.t } : r.c === 's' ? { in: r.in, rd: r.rd, wr: r.wr, out: r.out, md: r.md, ef: r.ef, rq: r.rq }
				: r.c === 'u' ? { t: r.t, f: r.f, c: r.cmd.slice(0, 120) } : r.c === 'r' ? { ok: r.ok ? 1 : 0, ch: r.ch, e: r.err } : {};
			out.push([r.at, r.c, ...Object.entries(f).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => `${k}=${clean(v)}`)].join('\t'));
		}
		fs.writeFileSync(path.join(dir, s.id.slice(0, 8) + '.tsv'), out.join('\n') + '\n');
		lines += out.length;
	}
	console.log(`exported ${sessions.length} sessions, ${lines} lines -> ${path.relative(ROOT, dir)}`);
}

function main() {
	const sessions = loadSessions();
	if (!sessions.length) { console.log(`No transcripts at ${DIR} (sessions of this repo on this machine). --dir <path> reads another folder.`); return; }
	if (args.includes('--json')) { console.log(JSON.stringify(sessions.map(s => ({ id: s.id, title: s.title, start: s.start, end: s.end, ...totals(s.recs) })), null, 1)); return; }
	if (args[0] === 'export') return exportSessions(sessions);
	if (args[0] === 'timeline') return viewTimeline(sessions);
	console.log(`${sessions.length} sessions in ${DIR}`);
	if (args.includes('--turns')) return viewTurns(sessions);
	if (args.includes('--tools')) return viewTools(sessions);
	if (args.includes('--files')) return viewFiles(sessions);
	if (args.includes('--context')) return viewContext(sessions);
	if (args.includes('--retries')) return viewRetries(sessions);
	if (args.includes('--by-model')) return viewByModel(sessions);
	let all = totals([]);
	if (args.includes('--sessions')) {
		console.log(`date        ${HEAD}  session`);
		for (const s of sessions) { const t = totals(s.recs); all = addTotals(all, t); console.log(`${s.start.slice(0, 10)}  ${cols(t)}  ${s.id.slice(0, 8)} ${pairMix(s.recs)}${s.title ? '  ' + s.title : ''}`); }
	} else {
		const weeks = new Map();
		for (const s of sessions) { const w = weekOf(s.start); if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(s); }
		console.log(`week of     sessions ${HEAD}`);
		for (const [w, ss] of weeks) { const t = ss.map(s => totals(s.recs)).reduce(addTotals, totals([])); all = addTotals(all, t); console.log(`${w}  ${String(ss.length).padStart(8)} ${cols(t)}`); }
	}
	console.log(`total                ${cols(all)}`);
}

if (require.main === module) main();
module.exports = { derive, totals, commandKey, isFailure, relPath, modelShort, byModel };
