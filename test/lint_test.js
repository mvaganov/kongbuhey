#!/usr/bin/env node
/**
 * test/lint_test.js - ESLint over the repo (config: eslint.config.js). Errors fail; warnings are only counted, and the count is
 * recorded for unfinished_work.txt (tools/expeditor.js). Without node_modules (no `npm install`) it is skipped, saying so.
 *
 * @stage static
 * @name ESLint
 * @order 10
 * @args-default --repo {repo}
 * @args-full --repo {repo}
 */
'use strict';
const fs = require('fs'), path = require('path');
const T = require('./harness.js')('eslint');
const ROOT = path.resolve(__dirname, '..');

const bin = path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js');
if (!fs.existsSync(bin)) T.skip("ESLint not installed: run 'npm install'");
const res = require('child_process').spawnSync(process.execPath, [bin, '.', '--format', 'json', '--cache', '--cache-location', path.join(ROOT, 'node_modules', '.cache', 'eslint', '.eslintcache')],
	{ cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
let report = null;
try { report = JSON.parse(res.stdout); } catch (_) { /* reported below */ }
T.check(Array.isArray(report), 'ESLint produced a report', res.stderr || res.stdout || '(no output)');

const errors = [];
let warnings = 0;
for (const f of report) for (const m of f.messages) {
	if (m.severity === 2) errors.push(`  ${path.relative(ROOT, f.filePath)}:${m.line}  ${m.ruleId}  ${m.message}`);
	else warnings++;
}
T.check(!errors.length, `${errors.length} ESLint error(s)`, `${errors.slice(0, 15).join('\n')}${errors.length > 15 ? `\n  ... ${errors.length - 15} more` : ''}\nFull list: npm run lint`);
try { require('../tools/expeditor.js').recordLintWarnings(T.repo, warnings); } catch (_) { /* the soft tier never fails a run */ }
T.note(`${warnings} warning(s)`);
T.done();
