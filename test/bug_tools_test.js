#!/usr/bin/env node
/**
 * test/bug_tools_test.js - the bug-hunting CLIs (docs/architecture.md section 5): tools/exhaustive.js --match, --permute, --pools and
 * --walk, and tools/triage_flags.js add and report on a temp inbox. They check the tools, not the Korean, so they run when a tool
 * changes (the slower check "bugtools") and with --full, not in the default run.
 *
 * @stage tooling
 * @name Bug-hunting CLIs (exhaustive, triage_flags)
 * @order 45
 * @full-only
 * @slow bugtools
 */
'use strict';
const T = require('./harness.js')('bug tools');
const { spawnSync } = require('child_process'), os = require('os'), fs = require('fs'), path = require('path');
const probeUnit = 5;

const run = (args, env = {}) => spawnSync(process.execPath, args, { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', env: { ...process.env, ...env } });
const m = run(['tools/exhaustive.js', '--match', '.', '--id', String(probeUnit), '--seeds', '2', '--game']);
T.check(m.status === 0 && /\[match\] \/\.\/ over 1 unit\(s\), 2 seeds each, game options/.test(m.stdout) && /^#\d+ .+\tseed \d [VG]\t/m.test(m.stdout),
	'exhaustive.js --match prints matching sentences with unit, seed and V/G (game options)');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triage_')), env = { TRIAGE_DIR: dir, TRIAGE_SEEDS: '2' };
const a = run(['tools/triage_flags.js', 'add', '테스트 문장입니다.', '--unit', String(probeUnit), '--note', 'golden test'], env);
const inbox = JSON.parse(fs.readFileSync(path.join(dir, 'flags-chat.json'), 'utf8'));
T.check(a.status === 0 && inbox.items.length === 1 && inbox.items[0].targetUnitId === probeUnit, 'triage_flags.js add writes a chat report into the inbox (TRIAGE_DIR)');
const amb = run(['tools/triage_flags.js', 'add', 'x', '--unit', '에'], env);
T.check(amb.status === 1 && /ambiguous/.test(amb.stderr), 'triage_flags.js add --unit 에: ambiguous between the sense-labelled units, asks for the id');
const rep = run(['tools/triage_flags.js'], env);
T.check(rep.status === 0 && /reproducible: plain (YES|no).* · game (YES|no)/.test(rep.stdout), 'triage report shows reproduction in both samplers');
fs.rmSync(dir, { recursive: true, force: true });
// --permute: deterministic combinations; #k is the same whether reached from #0 or by --from k
const p0 = run(['tools/exhaustive.js', '--permute', '--template', 'vs_34', '--count', '4']);
const rows = p0.stdout.split('\n').filter(l => /^#\d+\tvs_34\t/.test(l));
const p2 = run(['tools/exhaustive.js', '--permute', '--template', 'vs_34', '--from', '2', '--count', '1']);
T.check(p0.status === 0 && /\[permute\] 1 template space\(s\), 4 combination\(s\)/.test(p0.stdout) && rows.length === 4 && new Set(rows.map(r => r.split('\t')[4])).size === 4,
	'exhaustive.js --permute: vs_34 has 4 combinations (slot 4 x4, slot 3 locked to 동쪽), each realized differently');
T.check(p2.stdout.split('\n').find(l => l.startsWith('#2\t')) === rows[2] && /resume with --from 3/.test(p2.stdout), '--from 2 --count 1 prints exactly combination #2 and the resume point');
const pid = run(['tools/exhaustive.js', '--permute', '--id', '2087', '--total']);
T.check(/combination\(s\)/.test(pid.stdout) && !/vs_34/.test(pid.stdout), '--permute --id 2087: 북쪽 is not a combination of vs_34 (slot fixtures g521-g523)');
// --pools: the generator's choice points for a unit, with pool members (a wrong word in a pool shows here first)
const pl = run(['tools/exhaustive.js', '--pools', '--id', '1295', '--seeds', '3', '--show', '20']);
T.check(pl.status === 0 && /selectActionVerbForNoun \(argument_concord\.js:\d+\): \d+ pick\(s\), pool \d+/.test(pl.stdout) && !/사다#150|팔다#1015/.test(pl.stdout),
	'exhaustive.js --pools: 공과금 lists its verb pool (choice point with file:line), and 사다/팔다 are not in it');
// --walk: depth-first over scripted choices; a printed path resumes the walk exactly after itself
const w0 = run(['tools/exhaustive.js', '--walk', '--id', '1295', '--width', '2', '--count', '4']);
const wrows = w0.stdout.split('\n').filter(l => /^[\d.*]+\t/.test(l));
T.check(w0.status === 0 && wrows.length === 4 && new Set(wrows.map(r => r.split('\t')[1])).size === 4 && /tree \(within the limits\) is done/.test(w0.stdout),
	'exhaustive.js --walk: 공과금 with --width 2 is 4 distinct sentences (2 verbs x 2 subjects), then done');
const w1 = run(['tools/exhaustive.js', '--walk', '--id', '1295', '--width', '2', '--after', wrows[1].split('\t')[0]]);
T.check(w1.stdout.split('\n').filter(l => /^[\d.*]+\t/.test(l)).join('\n') === wrows.slice(2).join('\n'), '--walk --after <path of row 1> prints exactly rows 2 and 3');
T.done();
