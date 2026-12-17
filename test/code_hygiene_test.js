#!/usr/bin/env node
/**
 * test/code_hygiene_test.js - cheap static checks of engine code against the data: PARTICLE_SPECS and VERB_SUFFIX_RULES point at
 * existing Grammar units, no magic unit ids in korean/analyzer/ (`unitId: <n>`, `unitById.get(<n>)`), no leading or trailing
 * whitespace in data.js Korean and English. (Hangul literals: test/hangul_literals_test.js.)
 *
 * @stage static
 * @name Code hygiene (foreign keys, magic ids, whitespace)
 * @order 20
 */
'use strict';
const fs = require('fs'), path = require('path');
const T = require('./harness.js')('code hygiene');
const ROOT = path.resolve(__dirname, '..');
const { K } = require('../data/constants.js');
const { KR_EN_languageUnits: units, DATA_SCHEMA: S } = require('../data/data.js');

// Foreign keys from engine tables into data.js
const { PARTICLE_SPECS } = require('../korean/analyzer/particles.js');
const particleBad = [];
for (const spec of PARTICLE_SPECS) for (const id of spec.ids) {
	const u = units[id];
	if (!u) particleBad.push(`ID ${id} for particle '${spec.text}' does not exist in data.js`);
	else if (u[S.PartofSpeech] !== K.POS_GRAMMAR) particleBad.push(`ID ${id} ('${u[S.Korean]}') for particle '${spec.text}' is '${u[S.PartofSpeech]}', not Grammar`);
}
T.check(!particleBad.length, 'PARTICLE_SPECS ids are Grammar units', particleBad.join('\n'));

const { VERB_SUFFIX_RULES } = require('../data/verb_suffix_rules.js');
const suffixBad = [];
for (const rule of VERB_SUFFIX_RULES) for (const g of rule.grammar) if (!units[g.id]) suffixBad.push(`ID ${g.id} for suffix '${rule.suffix}' does not exist in data.js`);
T.check(!suffixBad.length, 'VERB_SUFFIX_RULES ids exist', suffixBad.join('\n'));

// Magic unit ids in the analyzer: look units up through the index, or express the rule in data.js
const analyzerDir = path.join(ROOT, 'korean', 'analyzer');
const MAGIC_GET_ALLOWLIST = new Set([
	'particles.js',        // declarative particle spec table
	'token_analyzer.js',   // pending morphology refactor
	'verb_morphology.js',  // pending morphology refactor
]);
const magic = [];
for (const f of fs.readdirSync(analyzerDir).filter(x => x.endsWith('.js'))) {
	if (f === 'particles.js') continue;   // defines the canonical declarative spec table
	const content = fs.readFileSync(path.join(analyzerDir, f), 'utf8');
	const m = content.match(/unitId\s*:\s*\d+/);
	if (m) magic.push(`korean/analyzer/${f}: '${m[0]}'`);
	const g = !MAGIC_GET_ALLOWLIST.has(f) && content.match(/unitById\.get\(\s*\d+\s*\)/);
	if (g) magic.push(`korean/analyzer/${f}: '${g[0]}'`);
}
T.check(!magic.length, 'no hard-coded unit ids in korean/analyzer/ (look the unit up through the index or express it in data.js)', magic.join('\n'));

// Whitespace around Korean and English
const ws = [];
for (let i = 0; i < units.length; i++) for (const col of ['Korean', 'English']) {
	const v = units[i][S[col]];
	if (typeof v === 'string' && v !== v.trim()) ws.push(`ID ${i} ${col}: '${v}'`);
}
T.check(!ws.length, 'no leading or trailing whitespace in data.js Korean and English', ws.slice(0, 10).join('\n'));
T.done();
