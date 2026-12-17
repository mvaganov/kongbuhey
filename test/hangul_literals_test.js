#!/usr/bin/env node
/**
 * test/hangul_literals_test.js - the Hangul-literal ratchet: no engine file gains a Hangul literal or magic unit id
 * (`node tools/hangul_literals.js --check`, baseline test/hangul_literals_baseline.json, lowered by itself when a count drops;
 * docs/architecture.md section 1, "Hangul constants scheme"). New Hangul goes in data/hangul_constants.js.
 *
 * @stage static
 * @name Hangul literal ratchet (engine code)
 * @order 30
 * @args-default --repo {repo}
 * @args-full --repo {repo}
 */
'use strict';
const path = require('path');
const T = require('./harness.js')('hangul literals');
const r = require('child_process').spawnSync(process.execPath, [path.resolve(__dirname, '..', 'tools', 'hangul_literals.js'), '--check', '--repo', T.repo], { encoding: 'utf8' });
T.check(r.status === 0, 'no engine file gained a Hangul literal or magic unit id (tools/hangul_literals.js --check)', (r.stdout || '') + (r.stderr || ''));
T.done();
