#!/usr/bin/env node
/**
 * .claude/hooks/agent_log_hook.js - Claude Code hook (SessionStart, UserPromptSubmit, Stop, PreCompact, SessionEnd) that appends one
 * event to local/agent_log/ via tools/agent_log.js (docs/agent_telemetry_design.md). Silent: prints nothing (hook output would
 * enter the agent's context), always exits 0, and runs async (settings.json) so it never delays a turn.
 * Test: echo '{"hook_event_name":"Stop","session_id":"test1234"}' | node .claude/hooks/agent_log_hook.js
 */
'use strict';
const path = require('path'), fs = require('fs');
const REPO = path.resolve(__dirname, '..', '..');

function git(args) {
	try { return require('child_process').execFileSync('git', args, { cwd: REPO, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (_) { return ''; }
}

let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
	try {
		const h = JSON.parse(input || '{}'), sid = h.session_id || null;
		const log = (code, f) => require(path.join(REPO, 'tools', 'agent_log.js')).append(code, sid, f, { repo: REPO });
		switch (h.hook_event_name) {
			case 'SessionStart': log('ss', { src: h.source, hd: git(['rev-parse', '--short', 'HEAD']) }); break;
			case 'UserPromptSubmit': log('pr', { n: String(h.prompt || '').length }); break;
			case 'Stop': {
				const dirty = git(['status', '--porcelain']).split('\n').filter(Boolean).length;
				const flags = fs.readdirSync(REPO).filter(n => n.startsWith(']')).length;
				log('te', { hd: git(['rev-parse', '--short', 'HEAD']), dt: dirty, fl: flags });
				break;
			}
			case 'PreCompact': log('cp', { tg: h.trigger }); break;
			case 'SessionEnd': log('se', { rs: h.reason }); break;
			default: break;
		}
	} catch (_) { /* a logger must never fail the session */ }
	process.exit(0);
});
