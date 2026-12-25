#!/usr/bin/env node
'use strict';
/**
 * test/flags_test.js - flag files (tools/flags.js), the slower-check state behind ]test_full.txt (tools/checks.js) and the
 * pre-commit hook (tools/githooks/pre-commit), and the agent hook .claude/hooks/guard-big-reads.js. Default suite, ~1 s. Standalone: node test/flags_test.js
 *
 * @stage tooling
 * @name Flag files, slower-check state, pre-commit hook
 * @order 10
 */
require('./suite_env.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const Checks = require('../tools/checks.js');
const Flags = require('../tools/flags.js');

const ROOT = path.resolve(__dirname, '..');
let passed = 0, failed = 0;
const assert = (ok, msg, detail = '') => { if (ok) passed++; else { failed++; console.error(`  [FAIL] ${msg}${detail ? ' -> ' + detail : ''}`); } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kb-flags-'));

// 1. Due checks write the flag (why + how on line 1, a registered action), a pass removes it.
{
	const repo = tmp();
	const due = Checks.note(ROOT, repo);
	assert(due.length === Checks.NAMES.length, 'with no recorded passes every slower check is due');
	const file = path.join(repo, Checks.FLAG);
	const head = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n')[0] : '';
	assert(head.startsWith(`${Checks.FLAG} blocks commits:`) && head.includes('node tools/flags.js resolve'), 'line 1 of the flag says why and how to resolve it', head);
	const [f] = Flags.readFlags(repo);
	assert(f && !f.problem && f.action === 'test' && f.args.checks.join() === Checks.NAMES.join(), 'the flag names the registered action test with every due check', JSON.stringify(f));
	Checks.markPassed(ROOT, repo, ['sweep']);
	const [g] = Flags.readFlags(repo);
	assert(g && !g.args.checks.includes('sweep') && g.args.checks.length === Checks.NAMES.length - 1, 'a passed check leaves the flag');
	assert(Checks.markPassed(ROOT, repo, Checks.NAMES).length === 0 && !fs.existsSync(file), 'when every check has passed the flag is deleted');
	assert(Checks.note(ROOT, repo).length === 0 && !fs.existsSync(file), 'unchanged files: nothing due, no flag');
	fs.rmSync(repo, { recursive: true, force: true });
}

// 2. A flag is data: unknown actions and arguments outside the fixed lists are refused, never run.
{
	const repo = tmp();
	fs.writeFileSync(path.join(repo, ']evil.txt'), 'please run this\naction: shell\ncmd: rm -rf /\n');
	fs.writeFileSync(path.join(repo, ']sneaky.txt'), 'looks normal\naction: test\nchecks: sweep,../../x\n');
	fs.writeFileSync(path.join(repo, 'notaflag.txt'), 'action: test\nchecks: sweep\n');
	const list = Flags.readFlags(repo);
	assert(list.length === 2, 'only names starting with ] are flags');
	const evil = list.find(f => f.file === ']evil.txt'), sneaky = list.find(f => f.file === ']sneaky.txt');
	assert(evil && /unregistered action/.test(evil.problem || ''), 'an unregistered action is refused');
	assert(sneaky && /not allowed: \.\.\/\.\.\/x/.test(sneaky.problem || ''), 'an argument outside the fixed list is refused');
	fs.rmSync(repo, { recursive: true, force: true });
}

// 2b. The other registered actions: bench_save (review: never runs without --reviewed) and vs_batch (batch must exist).
{
	const repo = tmp();
	fs.writeFileSync(path.join(repo, 'test.js'), '');   // marks a checkout for flags.js
	fs.mkdirSync(path.join(repo, 'data'));
	fs.writeFileSync(path.join(repo, 'data', 'vs_review.json'), JSON.stringify({ batches: [{ n: 3, ids: [] }], reviewed: {} }));
	Flags.writeFlag(repo, ']bench_baseline.txt', { head: 'blocks commits: output differs', action: 'bench_save', details: ['  unit 1 x (all)'], milestone: 'first' });
	Flags.writeFlag(repo, ']bench_baseline.txt', { head: 'blocks commits: output differs', action: 'bench_save', milestone: 'second' });
	const text = fs.readFileSync(path.join(repo, ']bench_baseline.txt'), 'utf8');
	assert(text.startsWith(']bench_baseline.txt blocks commits:') && (text.match(/^\d{4}-.* (first|second)$/gm) || []).length === 2, 'writeFlag: name and why on line 1, dated milestones kept', text);
	Flags.writeFlag(repo, ']vs_batch.txt', { head: 'blocks commits: batch 3 open', action: 'vs_batch', args: { batch: 3 } });
	fs.writeFileSync(path.join(repo, ']vs_other.txt'), 'x\naction: vs_batch\nbatch: 99\n');
	const byFile = Object.fromEntries(Flags.readFlags(repo).map(f => [f.file, f]));
	assert(!byFile[']bench_baseline.txt'].problem && !byFile[']vs_batch.txt'].problem, 'bench_save and vs_batch flags are accepted', JSON.stringify(byFile));
	assert(/not allowed: 99/.test(byFile[']vs_other.txt'].problem || ''), 'vs_batch refuses a batch number the ledger does not have');
	fs.unlinkSync(path.join(repo, ']vs_other.txt')); fs.unlinkSync(path.join(repo, ']vs_batch.txt'));
	const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'flags.js'), 'resolve', '--repo', repo], { encoding: 'utf8' });
	assert(r.status === 1 && /NEEDS REVIEW \]bench_baseline\.txt/.test(r.stdout) && fs.existsSync(path.join(repo, ']bench_baseline.txt')), 'a review action does not run without --reviewed', r.stdout + r.stderr);
	fs.rmSync(repo, { recursive: true, force: true });
}

// 3. The pre-commit hook blocks commits while a flag exists (needs git and sh; skipped where they are missing).
{
	const hook = path.join(ROOT, 'tools', 'githooks', 'pre-commit');
	assert(fs.existsSync(hook) && !fs.readFileSync(hook, 'utf8').includes('\r'), 'tools/githooks/pre-commit exists with LF line endings');
	const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
	const repo = tmp();
	if (git(repo, 'init', '-q').status === 0 && spawnSync('sh', ['-c', 'true']).status === 0) {
		git(repo, 'config', 'user.email', 't@t'); git(repo, 'config', 'user.name', 't');
		fs.mkdirSync(path.join(repo, 'hooks')); fs.copyFileSync(hook, path.join(repo, 'hooks', 'pre-commit')); fs.chmodSync(path.join(repo, 'hooks', 'pre-commit'), 0o755);
		git(repo, 'config', 'core.hooksPath', 'hooks');
		fs.writeFileSync(path.join(repo, 'a.txt'), 'a'); git(repo, 'add', 'a.txt');
		assert(git(repo, 'commit', '-qm', 'a').status === 0, 'the hook lets a commit through when there is no flag');
		fs.writeFileSync(path.join(repo, ']x.txt'), 'x blocks commits: test\naction: test\nchecks: sweep\n');
		fs.writeFileSync(path.join(repo, 'b.txt'), 'b'); git(repo, 'add', 'b.txt');
		const r = git(repo, 'commit', '-qm', 'b');
		assert(r.status !== 0 && /blocked by flag file \]x\.txt/.test(r.stderr), 'a flag file in the root blocks the commit and the hook names it', r.stderr);
		fs.rmSync(path.join(repo, ']x.txt'));
		fs.writeFileSync(path.join(repo, 'pending_confirmation.txt'), '[]\n');
		const rp = git(repo, 'commit', '-qm', 'b');
		assert(rp.status !== 0 && /blocked by pending_confirmation\.txt/.test(rp.stderr), 'pending_confirmation.txt (select.js INSERT duplicates) in the root blocks the commit', rp.stderr);
		fs.rmSync(path.join(repo, 'pending_confirmation.txt'));
		fs.writeFileSync(path.join(repo, 'unfinished_work.txt'), 'x\n');
		assert(git(repo, 'commit', '-qm', 'b').status === 0, 'an untracked unfinished_work.txt does not block a commit');
		git(repo, 'add', 'unfinished_work.txt');
		const ru = git(repo, 'commit', '-qm', 'c');
		assert(ru.status !== 0 && /unfinished_work\.txt is staged/.test(ru.stderr), 'a staged unfinished_work.txt (tools/expeditor.js) blocks the commit', ru.stderr);
		git(repo, 'rm', '-q', '--cached', 'unfinished_work.txt');
		// Dropping a tracked file needs the owner's approval, bound to the exact list and given per command.
		git(repo, 'mv', 'b.txt', 'moved.txt');
		assert(git(repo, 'commit', '-qm', 'mv').status === 0, 'a move keeps the file tracked: not blocked');
		git(repo, 'rm', '-q', '--cached', 'a.txt');
		const rd = git(repo, 'commit', '-qm', 'd'), id = (/kongbuhey\.untrack=(\w+)/.exec(rd.stderr) || [])[1];
		assert(rd.status !== 0 && /removes these files/.test(rd.stderr) && /^ {2}a\.txt$/m.test(rd.stderr) && id, 'untracking a file blocks the commit and names the file', rd.stderr);
		git(repo, 'config', 'kongbuhey.untrack', id);
		assert(git(repo, 'commit', '-qm', 'd').status !== 0, 'an approval saved in the git config does not count');
		git(repo, 'config', '--unset', 'kongbuhey.untrack');
		git(repo, 'rm', '-q', 'moved.txt');
		assert(git(repo, '-c', `kongbuhey.untrack=${id}`, 'commit', '-qm', 'd').status !== 0, 'an approval does not cover a different list of files');
		git(repo, 'reset', '-q', 'HEAD', 'moved.txt');
		const ry = git(repo, '-c', `kongbuhey.untrack=${id}`, 'commit', '-qm', 'd');
		assert(ry.status === 0, 'the approved deletion commits', ry.stderr);
	} else console.log('  [SKIP] hook run (git or sh missing)');
	fs.rmSync(repo, { recursive: true, force: true });
	// The real checkout must use the hook (skipped in test copies without .git, e.g. /tmp/kb).
	if (fs.existsSync(path.join(ROOT, '.git'))) {
		const v = git(ROOT, 'config', '--get', 'core.hooksPath');
		assert(v.stdout.trim() === 'tools/githooks', 'this clone runs tools/githooks (run: git config core.hooksPath tools/githooks)', v.stdout.trim() || '(unset)');
	}
}

// 3a. The agent permission rules that make git history changes prompt the owner, for both shells (.claude/settings.json).
{
	const { ask, allow } = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude', 'settings.json'), 'utf8')).permissions;
	const need = ['git push:*', 'git reset:*', 'git rm:*', 'git rebase:*', 'git commit *--amend*', 'git commit *--no-verify*', 'git branch -D:*', 'git stash drop:*', 'git reflog expire:*', 'git -c:*', 'git -C:*'];
	const missing = need.flatMap(n => [`Bash(${n})`, `PowerShell(${n})`]).filter(r => !ask.includes(r));
	assert(!missing.length, 'settings.json asks before every git command that can drop or rewrite history', missing.join(', '));
	const lone = ask.filter(r => /^Bash\((git|gh) /.test(r) && !ask.includes(r.replace('Bash', 'PowerShell')));
	assert(!lone.length && !allow.some(r => /^\w+\(git(:\*| \*)?\)$/.test(r)), 'each git ask rule exists for Bash and PowerShell, and no rule allows all of git', lone.join(', '));
}

// 3b. The soft tier (tools/expeditor.js): unfinished_work.txt lists the sources with work, as size buckets, and is rewritten
// only when its text changes (so it does not churn); an empty repo has nothing unfinished.
{
	const E = require('../tools/expeditor.js');
	const repo = tmp();
	fs.mkdirSync(path.join(repo, 'test'));
	fs.writeFileSync(path.join(repo, 'test', 'golden_sentences.json'), JSON.stringify({ fixtures: [{ status: 'open' }, { status: 'open', confidence: 'unsure' }, { status: 'fixed' }] }));
	const a = E.run({ repo, lintWarnings: 150, today: '2026-01-01' });
	const text = fs.readFileSync(path.join(repo, E.FILE_NAME), 'utf8');
	assert(a.changed && /\[2-5\] golden fixtures with status "open"/.test(text) && /\[1\] slot fixtures marked "unsure"/.test(text) && /\[over 100\] ESLint/.test(text) && /since 2026-01-01/.test(text),
		'expeditor lists each source with work as a size bucket and its first-seen date', text);
	const b = E.run({ repo, lintWarnings: 160, today: '2026-02-01' });
	assert(!b.changed && fs.readFileSync(path.join(repo, E.FILE_NAME), 'utf8') === text, 'a count change inside the same bucket leaves unfinished_work.txt untouched (first-seen date kept)');
	fs.writeFileSync(path.join(repo, 'test', 'hangul_literals_baseline.json'), JSON.stringify({ files: { 'a.js': 1200, 'b.js': 34 } }));
	const h = E.run({ repo, lintWarnings: 160, today: '2026-03-01' });
	assert(h.changed && /- \[1234\] Hangul literals .* \(since 2026-11-22\)/.test(h.text),
		'the Hangul literal debt shows its exact count and the migration start date', h.text);
	const empty = tmp();
	assert(/Nothing unfinished/.test(E.run({ repo: empty, lintWarnings: 0 }).text), 'with no work, unfinished_work.txt says nothing is unfinished');
	for (const d of [repo, empty]) fs.rmSync(d, { recursive: true, force: true });
}

// 4. Only tools/flags.js builds flag files. A write call or a path built from a flag name (a `]x` literal, FLAG, BATCH_FLAG,
// Checks.FLAG) outside it is a second writer that can drift from the format (this suite once found checks.js doing exactly that).
// Reads go through Flags.readFlags; test/ is exempt because its fixtures write deliberately malformed flags.
{
	const WRITE_OR_PATH = /\b(writeFileSync|appendFileSync|renameSync|copyFileSync|createWriteStream|openSync|path\.(join|resolve))\(.*((?<!['"`])\b[A-Z_]*FLAG\b|['"`]\]\w)/;
	const handBuilt = text => text.split('\n').map((line, i) => [i + 1, line]).filter(([, l]) => !/^\s*(\/\/|\*|\/\*)/.test(l) && WRITE_OR_PATH.test(l));
	assert(handBuilt("fs.writeFileSync(path.join(repo, FLAG), body);").length === 1 && handBuilt("const f = path.join(repo, ']x.txt');").length === 1
		&& handBuilt("fs.writeFileSync(file, Checks.FLAG);").length === 1, 'detector: finds a write or a path built from a flag name');
	assert(handBuilt("Flags.writeFlag(REPO, FLAG, {});").length === 0 && handBuilt("fs.writeFileSync(BASELINE, text);").length === 0
		&& handBuilt(" * path.join(repo, FLAG) in a comment").length === 0, 'detector: ignores Flags.writeFlag, ordinary writes and comments');
	const files = [];
	const walk = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		if (['node_modules', 'local', 'test', 'data', 'flagged', '.git'].includes(e.name)) continue;
		const p = path.join(dir, e.name);
		if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) files.push(p);
	} };
	walk(ROOT);
	const flagsJs = path.join(ROOT, 'tools', 'flags.js');
	const bad = files.filter(f => f !== flagsJs).flatMap(f => handBuilt(fs.readFileSync(f, 'utf8')).map(([n, l]) => `${path.relative(ROOT, f)}:${n}: ${l.trim()}`));
	assert(!bad.length, 'flag files are written only through Flags.writeFlag in tools/flags.js (use it, or add a registered option to it)', '\n    ' + bad.join('\n    '));
}

{	// test.js: a suite that reports no assertions fails (one that exits before its tests must not pass silently)
	const { suiteAssertionCount: n } = require('./suite_summary.js');
	assert(n('TOTAL TESTS: 820') === 820 && n('TOTAL: 540  PASSED: 540') === 540 && n('RESULTS: 18/18 tests passed') === 18
		&& n('fc2 trace: 4 passed, 0 failed') === 4 && n('  [PASS] a\n  [PASS] b') === 2, 'test.js reads every suite summary format');
	assert(n('vs_tune.js - inspect and loosen ...\nREAD\n  list ...') === 0 && n('') === 0, 'output with no summary counts 0 assertions (test.js fails it)');
}

{	// test.js finds suites by header tags (test/suite_discovery.js); a bad header is an error, never a silent skip
	const D = require('./suite_discovery.js');
	const errs = text => D.parseHeader(text).errors;
	assert(!errs('#!/usr/bin/env node\n/**\n * x - y\n *\n * @stage engine\n * @name X\n * @order 5\n * @full-only\n */\n').length, 'a well-formed header parses');
	assert(errs('// no header\nconst a = 1;\n').length === 1 && errs('/**\n * @name X\n */').some(e => /@stage/.test(e)), 'no header or no @stage: error');
	assert(errs('/**\n * @stage engin\n * @name X\n */').length === 1 && errs('/**\n * @stage apps\n * @name X\n * @slow\n */').length === 1, 'unknown stage or an empty @slow: error');
	assert(errs('/**\n * @stage apps\n * @name X\n * @args-defualt --static\n */').length === 1, 'a misspelled tag is an error, not ignored');
	assert(errs('/**\n * @stage apps\n * @name X\n * @order 1\n * @order 2\n */').length === 1 && errs('/**\n * @stage apps\n * @name X\n * @order ten\n */').length === 1, 'a repeated or non-integer tag: error');
	assert(errs('\n'.repeat(20) + '/**\n * @stage apps\n * @name X\n */').length === 1, 'a JSDoc far down the file is not a header');
	const all = D.discover(ROOT, Checks.NAMES);
	assert(!all.errors.length, 'every test/*_test.js has a valid header', all.errors.join('; '));
	assert(fs.readdirSync(path.join(ROOT, 'test')).filter(f => f.endsWith('_test.js')).length === all.suites.length, 'every test/*_test.js is discovered');
	const suiteChecks = Checks.NAMES;
	assert(suiteChecks.every(c => all.suites.filter(s => s.slow === c).length === 1), 'each slower check is exactly one suite tagged @slow', suiteChecks.join(','));
	const bench = all.suites.find(s => s.slow === 'bench');
	assert(bench && D.argsFor(bench, true, 'R').join(' ') === '--repo R' && D.forStage(ROOT, 'tooling').every(s => s.slow !== 'bench'), 'the bench gets --repo <repo> and runs only with --full');
}

{	// The failed-CLI report (tools/exit_log.js): errors a suite run on its own provoked are expected once it passed, real when it did not
	const X = require('../tools/exit_log.js');
	const err = (tool, suite) => ({ tool, code: 1, suite }), end = (suite, code) => ({ tool: `test/${X.suiteName(suite)}`, suite, code, end: true });
	const names = l => l.map(e => `${e.tool}@${e.suite || '-'}`).join(' ');
	let r = X.split([err('a'), err('b', 'x_test.js#1'), end('x_test.js#1', 0), err('c')]);
	assert(names(r.real) === 'a@- c@-' && names(r.expected) === 'b@x_test.js#1', 'a passed suite explains its own tool errors and no others', JSON.stringify(r));
	r = X.split([end('x_test.js#1', 0), err('b', 'x_test.js#2'), end('x_test.js#2', 1), err('d', 'y_test.js#3')]);
	assert(names(r.real) === 'b@x_test.js#2 test/x_test.js@x_test.js#2 d@y_test.js#3' && !r.expected.length, 'a failed suite and its tool errors are real, also after an earlier pass; so are those of a run that never ended', JSON.stringify(r));
	r = X.split([err('b', 'x_test.js#1'), end('x_test.js#1', 1), end('x_test.js#2', 0)]);
	assert(!r.real.length && r.expected.length === 2, 'a failed suite that passed later is settled');
	// End to end: a suite started on its own runs a CLI that fails.
	const dir = tmp(), q = f => JSON.stringify(path.join(ROOT, f)), env = { ...process.env, TEMP: dir, TMP: dir, TMPDIR: dir };
	delete env.KONGBUHEY_TEST_RUN; delete env.KONGBUHEY_TEST_SUITE;
	fs.writeFileSync(path.join(dir, 'cli.js'), `require(${q('tools/exit_log.js')}).watch('cli.js'); console.error('boom'); process.exit(3);`);
	fs.writeFileSync(path.join(dir, 'z_test.js'), `require(${q('test/suite_env.js')}); require('child_process').spawnSync(process.execPath, [${JSON.stringify(path.join(dir, 'cli.js'))}]);`);
	spawnSync(process.execPath, [path.join(dir, 'z_test.js')], { env });
	spawnSync(process.execPath, [path.join(dir, 'cli.js')], { env });
	const log = fs.readFileSync(path.join(dir, path.basename(X.LOG)), 'utf8').trim().split('\n').map(l => JSON.parse(l)), s = X.split(log);
	assert(s.expected.length === 1 && s.expected[0].suite.startsWith('z_test.js#') && s.real.length === 1 && s.real[0].error === 'boom' && !s.real[0].suite, 'the mark reaches the CLIs a suite starts; the same CLI run by hand stays a real failure', JSON.stringify(log));
	fs.rmSync(dir, { recursive: true, force: true });
	const unmarked = fs.readdirSync(path.join(ROOT, 'test')).filter(f => f.endsWith('_test.js')).filter(f => { const t = fs.readFileSync(path.join(ROOT, 'test', f), 'utf8'); return /child_process/.test(t) && !/require\('\.\/(suite_env|harness)\.js'\)/.test(t); });
	assert(!unmarked.length, "every suite that starts processes requires ./suite_env.js (or ./harness.js)", unmarked.join(', '));
}

// ---- agent telemetry: event log format, no logging without local/, transcript parsing (docs/agent_telemetry_design.md)
{
	const AgentLog = require('../tools/agent_log.js'), Usage = require('../tools/usage_report.js');
	const bare = tmp(), withLocal = tmp();
	fs.mkdirSync(path.join(withLocal, 'local'));
	const at = new Date('2026-12-10T01:02:03Z');
	assert(AgentLog.append('te', 'abcdef1234', { hd: 'f00', m: 'a\tb\nc' }, { repo: withLocal, at }) && !AgentLog.append('te', 'x', {}, { repo: bare }),
		'agent log writes only where local/ exists');
	const line = fs.readFileSync(path.join(withLocal, 'local', 'agent_log', '2026-12.tsv'), 'utf8');
	const ev = AgentLog.read({ repo: withLocal })[0];
	assert(line === '2026-12-10T01:02:03.000Z\tte\tabcdef12\thd=f00\tm=a b c\n' && ev.sid === 'abcdef12' && ev.f.m === 'a b c',
		`agent log line: time, code, 8-char session, key=value, tabs and newlines flattened (${JSON.stringify(line)})`);
	Flags.writeFlag(bare, ']x.txt', { head: 'h', action: 'test' });
	assert(!fs.existsSync(path.join(bare, 'local')), 'a flag write in a repo without local/ logs nothing');
	assert(Object.keys(AgentLog.CODES).every(c => /^[a-z]{2}$/.test(c)), 'event codes are two lower-case letters');
	const recs = [
		{ type: 'user', timestamp: 't1', message: { content: 'fix the bug' }, promptId: 'p1' },
		{ type: 'assistant', timestamp: 't2', message: { id: 'm1', usage: { input_tokens: 1, cache_read_input_tokens: 100, cache_creation_input_tokens: 10, output_tokens: 5 },
			content: [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'set -o pipefail; node tools/vs_tune.js x | tail' } }] } },
		{ type: 'assistant', timestamp: 't2', message: { id: 'm1', usage: { input_tokens: 1, cache_read_input_tokens: 100, cache_creation_input_tokens: 10, output_tokens: 5 }, content: [] } },
		{ type: 'user', timestamp: 't3', message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'Exit code 1\nok line\nError: boom' }] } },
		{ type: 'user', timestamp: 't4', message: { content: '<task-notification>done</task-notification>' } },
	];
	const d = Usage.derive(recs), t = Usage.totals(d.recs), r = d.recs.find(x => x.c === 'r');
	assert(t.prompts === 1 && t.steps === 1 && t.read === 100 && t.failures === 1 && r.key === 'node tools/vs_tune.js' && r.err === 'Error: boom' && d.recs.some(x => x.c === 'b'),
		'transcript parsing: one prompt, a split response counted once, the failed command, its error line, a background notice');
	assert(Usage.modelShort('claude-opus-5-5') === 'opus-5.5' && Usage.modelShort('claude-haiku-5-5-20261001') === 'haiku-5.5' && Usage.modelShort('claude-sonnet-5') === 'sonnet-5'
		&& Usage.modelShort('<synthetic>') === '<synthetic>' && Usage.modelShort(undefined) === '', 'model ids shorten to family-version');
	const step = (id, at, model, effort, extra = {}) => ({ type: 'assistant', timestamp: at, effort, ...extra, message: { id, model, usage: { output_tokens: 1 }, content: [] } });
	const mixed = Usage.derive([
		{ type: 'user', timestamp: 'a1', message: { content: 'go' } },
		step('s1', 'a2', 'claude-opus-5-5', 'high'),
		step('s2', 'a3', 'claude-haiku-5-5', 'low', { requestedModel: 'claude-sonnet-5-5' }),
		{ type: 'user', timestamp: 'a4', message: { content: [{ type: 'tool_result', tool_use_id: 'z', content: 'Exit code 2' }] } },
	]).recs;
	const pairs = Usage.byModel([{ recs: mixed }]), hi = pairs.get('opus-5.5/high'), lo = pairs.get('haiku-5.5/low');
	assert(mixed.find(r => r.id === undefined && r.c === 's' && r.md === 'haiku-5.5').rq === 'sonnet-5.5' && hi.prompts === 1 && hi.steps === 1 && lo.prompts === 0 && lo.failures === 1,
		'steps carry model and effort (and the requested model when a fallback answered); --by-model attributes prompts and failures');
	assert(Usage.commandKey('cd /x && T=\'a b\' git diff --stat') === 'git diff' && Usage.commandKey('time npx eslint .') === 'eslint', 'command keys skip cd, env and wrappers');
}

// The agent PreToolUse hook (.claude/hooks/guard-big-reads.js): dumping a big data file is blocked (exit 2), writing a script that
// only mentions one (cat > f <<EOF ... data.js ...) is not.
{
	const hook = path.join(ROOT, '.claude', 'hooks', 'guard-big-reads.js');
	const run = (tool_name, tool_input) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8' }).status;
	const bash = command => run('Bash', { command });
	assert(bash('cat data/data.js') === 2 && bash('cd x; cat data/homonyms.js') === 2 && bash('Get-Content data/data.js') === 2, 'dumping a big data file is blocked');
	assert(bash('cat data/data.js > /tmp/copy.js') === 2, 'a dump redirected to a file still starts with the big file: blocked');
	assert(bash('cat data/data.js | head -5') === 0 && bash('grep -n x data/data.js') === 0, 'piped or searched reads are allowed');
	assert(bash("cd x; cat > s.js <<'EOF'\nrequire('../data/data.js');\nEOF\nnode s.js") === 0, 'a heredoc script that mentions data.js is allowed (2026-12-16 false positive)');
	assert(bash("cat >> s.js <<EOF\ndata.js\nEOF") === 0 && bash("cat <<EOF > s.js\ndata.js\nEOF") === 0, 'cat >> and cat << write, they do not dump');
	assert(run('Read', { file_path: 'D:/r/data/data.js' }) === 2 && run('Read', { file_path: 'D:/r/data/data.js', offset: 1, limit: 100 }) === 0, 'whole Read blocked, ranged Read allowed');
}

console.log(`flags: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
