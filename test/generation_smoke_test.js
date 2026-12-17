#!/usr/bin/env node
/**
 * test/generation_smoke_test.js - generation crash and morphology smoke test: tools/exhaustive.js, seed 1, on fixed id ranges;
 * with --full on every unit (the slower check "sweep"). 0 morphology or validation errors and no unused units in scope. Not a
 * correctness oracle (the validator shares rules with the generator): correctness lives in test/golden_sentences_test.js.
 * With `node test.js <source>` it also generates that source's units.
 *
 * @stage generation
 * @name Generation smoke (sampled; --full every unit)
 * @order 10
 * @args-full --full
 * @slow sweep
 */
'use strict';
const path = require('path');
const T = require('./harness.js')('generation smoke');
const EXHAUSTIVE = path.resolve(__dirname, '..', 'tools', 'exhaustive.js');
const SMOKE_RANGES = ['0-14', '700-714', '1500-1514'];

function run(label, args) {
	let out;
	try {
		out = require('child_process').execFileSync(process.execPath, [EXHAUSTIVE, '--seed', '1', ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
	} catch (err) {
		T.check(false, `${label}: tools/exhaustive.js exited ${err.status}`, [err.stdout, err.stderr].filter(Boolean).join('\n').split('\n').slice(-40).join('\n'));
	}
	T.check(!out.includes('Validation: FAILED') && !out.includes('Unused Language Units in Scope'), `${label}: 0 validation errors and no unused units in scope`, out);
	const m = out.match(/ALL (\d+) generated sentences PASSED/);
	return m ? parseInt(m[1], 10) : 0;
}

if (T.source) run(`source ${T.source}`, [T.source]);
let total = 0;
for (const range of (T.full ? [null] : SMOKE_RANGES)) total += run(range ? `ids ${range}` : 'every unit', range ? ['--range', range] : []);
T.check(total > 0, 'sentences were generated and validated', '0 sentences reported by tools/exhaustive.js');
T.note(`${total.toLocaleString()} sentences, seed 1${T.full ? ', every unit' : ''}`);
T.done();
