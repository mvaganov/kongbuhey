#!/usr/bin/env node
'use strict';
/**
 * test/data_tools_test.js - API round trips for the data-writing tools (handoff.md priority 7), on the model of select_test.js:
 * copy the data file(s) beside the originals (their requires are relative), edit the copy through the tool, then assert the copy
 * still loads, only the target changed, --dry-run writes nothing, and the real files are byte-identical afterwards.
 *   tools/vs_tune.js (CLI, --vs-file): rule-add / rule-rm, tags / reset, en-set on a copy of data/verified_sentences.js.
 *     The generator reads the copy too (a second command sees the first one's edit), and undoing an edit restores the bytes.
 *   tools/merge_units.js (CLI, --data-file --vs-file --homonyms-file): one alias=canonical merge across all three files.
 *   tools/text_analyzer.js addVerifiedSentencesToFile(templates, <copy>) (what --add-verified calls; it takes a file path).
 * Known bugs are pinned with knownBug(): they pass while the bug is there and fail once it is fixed (turn them into assert()).
 * Not covered yet: data/homonyms.js updateHomonyms({ targetFile }) (writing a copy also regenerates the real
 * data/schema_summary.json, so its "real files untouched" check would fail today), ingest.js, tools/triage_flags.js.
 * Each check was seen to fail on an injected bug (2026-12-12): writes to the real file, --dry-run ignored, generator not
 * redirected, select.js without --data, alias references not remapped, wrong alias row, no dedupe on re-add.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const REAL = {
	data: path.join(DATA, 'data.js'),
	vs: path.join(DATA, 'verified_sentences.js'),
	hom: path.join(DATA, 'homonyms.js'),
	summary: path.join(DATA, 'schema_summary.json'),
	review: path.join(DATA, 'vs_review.json'),
	golden: path.join(ROOT, 'test', 'golden_sentences.json'),
	originals: path.join(ROOT, 'local', 'verified_originals.js')
};
const TMP = {
	data: path.join(DATA, '_data_tools_test_tmp_data.js'),
	vs: path.join(DATA, '_data_tools_test_tmp_vs.js'),
	hom: path.join(DATA, '_data_tools_test_tmp_homonyms.js')
};

let passed = 0;
let failed = 0;
function assert(cond, msg) {
	if (cond) { passed++; console.log(`  [PASS] ${msg}`); } else { failed++; console.error(`  [FAIL] ${msg}`); }
}
/** A known bug, pinned: passes while `ok` is false (prints it), FAILS once it holds, so whoever fixes it turns this into assert(). */
function knownBug(ok, msg, bug) {
	if (ok) { failed++; console.error(`  [FAIL] known bug now fixed (${bug}): change knownBug() to assert() for "${msg}"`); } else { passed++; console.log(`  [PASS] [KNOWN BUG] not yet: ${msg} (${bug})`); }
}
const hash = f => fs.existsSync(f) ? crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex') : null;
const load = f => { delete require.cache[require.resolve(f)]; return require(f); };
const ser = v => JSON.stringify(v, (k, x) => (x instanceof Set ? [...x] : (typeof x === 'function' ? String(x) : x)));
function run(script, args) {
	const r = cp.spawnSync(process.execPath, [path.join(ROOT, script), ...args], { cwd: ROOT, encoding: 'utf8' });
	return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

console.log('======================================================');
console.log('   DATA TOOLS API ROUND TRIPS (temp copies of data/)   ');
console.log('======================================================');

const realBefore = Object.fromEntries(Object.entries(REAL).map(([k, f]) => [k, hash(f)]));

try {
	// ------------------------------------------------------------ vs_tune.js --vs-file
	console.log('-- tools/vs_tune.js --vs-file');
	fs.copyFileSync(REAL.vs, TMP.vs);
	const vsOrig = fs.readFileSync(TMP.vs, 'utf8');
	const vt = (...a) => run('tools/vs_tune.js', [...a, '--vs-file', TMP.vs]);
	const { VERIFIED_SENTENCES: rows0, VERIFIED_TEMPLATE_SCHEMA: T, VERIFIED_SLOT_SCHEMA: S } = load(TMP.vs);
	const rowsById = rows => new Map(rows.map(r => [r[T.Id], ser(r)]));
	const before = rowsById(rows0);
	// target: a template with an English frame and a slot that varies (not exact/fixed) and carries default tags
	const VARIES = s => !['exact', 'fixed_grammar'].includes(s[S.StemForm]) && s[S.CustomTags] === null;
	const tpl = rows0.find(r => r[T.English] && r[T.Slots].some(VARIES));
	const id = tpl[T.Id];
	const si = tpl[T.Slots].findIndex(VARIES);
	const onlyTargetChanged = () => {
		const now = rowsById(load(TMP.vs).VERIFIED_SENTENCES);
		return now.size === before.size && [...before].every(([k, v]) => k === id || now.get(k) === v);
	};
	const tplNow = () => load(TMP.vs).VERIFIED_SENTENCES.find(r => r[T.Id] === id);

	const gap = { kind: 'gap', class: 'other', slot: si, text: 'data_tools_test round-trip rule (temp copy only)' };
	let r = vt('rule-add', id, JSON.stringify(gap), '--dry-run');
	assert(r.code === 0 && fs.readFileSync(TMP.vs, 'utf8') === vsOrig, `rule-add ${id} --dry-run exits 0 and writes nothing`);
	r = vt('rule-add', id, JSON.stringify(gap));
	const rules = tplNow()[T.Rules] || [];
	assert(r.code === 0 && ser(rules[rules.length - 1]) === ser(gap) && rules.length === (tpl[T.Rules] || []).length + 1, `rule-add ${id} appends exactly that rule to the copy, which still loads`);
	assert(onlyTargetChanged(), 'rule-add: no other template changes');
	r = vt('rules', id);
	assert(r.out.includes(gap.text), 'a second command reads the edit back through the generator (it loads the copy, not the real file)');
	r = vt('rule-rm', id, String(rules.length - 1));
	assert(r.code === 0 && fs.readFileSync(TMP.vs, 'utf8') === vsOrig, 'rule-rm of that rule restores the copy byte for byte');

	const tag = 'data_tools_test_tag';
	r = vt('tags', id, String(si), `+${tag}`, '--dry-run');
	assert(r.code === 0 && fs.readFileSync(TMP.vs, 'utf8') === vsOrig, `tags ${id} ${si} +${tag} --dry-run writes nothing`);
	r = vt('tags', id, String(si), `+${tag}`);
	const custom = tplNow()[T.Slots][si][S.CustomTags];
	assert(r.code === 0 && Array.isArray(custom) && custom.includes(tag), `tags writes slot ${si}'s CustomTags with the new tag`);
	assert(tplNow()[T.Slots].every((s, k) => k === si || ser(s) === ser(tpl[T.Slots][k])) && onlyTargetChanged(), 'tags: no other slot or template changes');
	r = vt('reset', id, String(si));
	assert(r.code === 0 && fs.readFileSync(TMP.vs, 'utf8') === vsOrig, 'reset restores default tags and the copy byte for byte');

	const frame = tpl[T.English];
	r = vt('en-set', id, frame + ' (test)', '--dry-run');
	assert(r.code === 0 && fs.readFileSync(TMP.vs, 'utf8') === vsOrig, 'en-set --dry-run writes nothing');
	r = vt('en-set', id, frame + ' (test)');
	assert(r.code === 0 && tplNow()[T.English] === frame + ' (test)' && onlyTargetChanged(), 'en-set writes the frame of that template only');
	r = vt('en-set', id, frame);
	assert(r.code === 0 && fs.readFileSync(TMP.vs, 'utf8') === vsOrig, 'en-set of the old frame restores the copy byte for byte');

	// ------------------------------------------------------------ merge_units.js on copies of all three files
	console.log('-- tools/merge_units.js --data-file --vs-file --homonyms-file');
	fs.copyFileSync(REAL.data, TMP.data);
	fs.copyFileSync(REAL.vs, TMP.vs);
	fs.copyFileSync(REAL.hom, TMP.hom);
	const { KR_EN_languageUnits: units0, DATA_SCHEMA: D } = load(TMP.data);
	const { K } = require('../data/constants.js');
	const { HOMONYMS: hom0 } = load(TMP.hom);
	const homIds = new Set(JSON.stringify(hom0).match(/\d+/g).map(Number));
	const vsRefs = (rows, uid) => rows.reduce((n, row) => n + row[T.Slots].reduce((m, s) => m + (s[S.UnitId] === uid) + (s[S.Grammar] || []).filter(g => g[0] === uid).length, 0), 0);
	// alias: a noun used in a template slot and listed in homonyms; canonical: another noun
	const isNoun = u => u && u[D.PartofSpeech] === K.NOUN;
	const alias = rows0.flatMap(row => row[T.Slots].map(s => s[S.UnitId])).find(uid => isNoun(units0[uid]) && homIds.has(uid));
	const canon = units0.find(u => isNoun(u) && u[D.Id] !== alias)[D.Id];
	const refsA = vsRefs(rows0, alias), refsC = vsRefs(rows0, canon);
	const copies = () => [TMP.data, TMP.vs, TMP.hom].map(hash).join();
	const copiesBefore = copies();
	const mu = (...a) => run('tools/merge_units.js', [`${alias}=${canon}`, ...a, '--data-file', TMP.data, '--vs-file', TMP.vs, '--homonyms-file', TMP.hom]);

	r = mu('--dry-run');
	assert(r.code === 0 && copies() === copiesBefore, `merge ${alias}=${canon} --dry-run exits 0 and writes none of the three copies`);
	r = mu();
	if (r.code !== 0) console.error(r.out);
	const units1 = load(TMP.data).KR_EN_languageUnits;
	const sdOf = u => (typeof u[D.SemanticData] === 'string' ? JSON.parse(u[D.SemanticData] || '{}') : (u[D.SemanticData] || {}));
	assert(r.code === 0 && units1.length === units0.length, 'merge exits 0; the data copy loads with the same unit count');
	assert(units1[alias][D.PartofSpeech] === K.ALIAS && sdOf(units1[alias]).aliasOf === canon, `#${alias} becomes an alias of #${canon}`);
	assert(units1.every((u, i) => i === alias || i === canon || ser(u) === ser(units0[i])), 'no other unit changes');
	const CHANGEABLE = [D.SemanticData, D.Source, D.Conjugation];
	assert(units1[canon].every((v, c) => CHANGEABLE.includes(c) || ser(v) === ser(units0[canon][c])), `#${canon} changes only in SemanticData, Source or Conjugation`);
	const rows1 = load(TMP.vs).VERIFIED_SENTENCES;
	assert(vsRefs(rows1, alias) === 0 && vsRefs(rows1, canon) === refsA + refsC && refsA > 0, `templates: ${refsA} reference(s) to #${alias} now point at #${canon}`);
	const touched = new Set(rows0.filter(row => vsRefs([row], alias) > 0).map(row => row[T.Id]));
	assert(rows1.length === rows0.length && rows1.every((row, k) => touched.has(row[T.Id]) || ser(row) === ser(rows0[k])), 'templates without the alias are unchanged');
	const homNow = JSON.stringify(load(TMP.hom).HOMONYMS);
	assert(!new RegExp(`(?<![0-9])${alias}(?![0-9])`).test(homNow) && Object.keys(load(TMP.hom).HOMONYMS).length === Object.keys(hom0).length, `homonyms: #${alias} is gone, every token kept`);

	// ------------------------------------------------------------ text_analyzer.js addVerifiedSentencesToFile (what --add-verified calls)
	console.log('-- tools/text_analyzer.js addVerifiedSentencesToFile(templates, <copy>)');
	fs.copyFileSync(REAL.vs, TMP.vs);
	const ta = require('../tools/text_analyzer.js');
	const vg = require('../korean/generation/verified_sentence_generator.js');
	// An open-licensed source keeps its text in the file: private text goes to an overlay that hydration reads only from local/,
	// so with a textbook source the copy could not find its own templates again (a test artifact, not a tool bug).
	const made = vg.extractVerifiedSentencesFromPassage('저는 사과를 먹어요.', 'minimal', { isHardcoded: true });
	const res = ta.addVerifiedSentencesToFile(made, TMP.vs);
	const rows2 = load(TMP.vs).VERIFIED_SENTENCES;
	const added = rows2.slice(rows0.length);   // new templates are appended
	assert(made.length === 1 && res.added === 1 && added.length === 1 && added[0][T.OriginalKo] === made[0].originalKo,
		'one template extracted and appended; the copy loads with one more row');
	// KNOWN BUG (2026-12-12): a new template's id is numbered from 1 within its extraction (vs_<source>_<n>), so a source that
	// already has templates gets a duplicate id (vs_minimal_1 twice). Pinned until text_analyzer.js numbers past the existing ids.
	knownBug(new Set(rows2.map(row => row[T.Id])).size === rows2.length, `template ids stay unique (added ${added[0][T.Id]})`,
		'addVerifiedSentencesToFile reuses an existing id');
	// The rewrite re-serializes every row: slot CustomTags equal to the unit's default tags are stored as null (the same filter;
	// vs_tune.js tags writes null in that case too), so compare with that normalization.
	const canonRow = (row, ignoreUnitless) => ser([...row.slice(0, T.Slots), row[T.Slots].map(s => {
		const u = units0[s[S.UnitId]], c = s[S.CustomTags], d = u ? vg.defaultSlotTags(u) : null;
		const isDefault = Array.isArray(c) && d && c.length === d.length && c.every(x => d.includes(x));
		return isDefault || (ignoreUnitless && s[S.UnitId] === null) ? [...s.slice(0, S.CustomTags), null, ...s.slice(S.CustomTags + 1)] : s;
	}), ...row.slice(T.Slots + 1)]);
	assert(rows0.every((row, k) => canonRow(row, true) === canonRow(rows2[k], true)), 'every existing template is unchanged (CustomTags equal to the defaults count as null)');
	// KNOWN BUG (2026-12-12): CustomTags of a slot with no unit (vs_340 "찬" ["modifier"]) are dropped by the rewrite. Such slots
	// are locked today, so generation does not change, but the edit is lossy.
	const lost = rows0.filter((row, k) => canonRow(row) !== canonRow(rows2[k])).map(row => row[T.Id]);
	knownBug(lost.length === 0, `CustomTags on slots with no unit survive the rewrite (lost in ${lost.join(', ')})`, 'serialization drops them');
	const copyHash = hash(TMP.vs);
	const again = ta.addVerifiedSentencesToFile(made, TMP.vs);
	assert(again.added === 0 && hash(TMP.vs) === copyHash, 'adding the same template again adds nothing and does not rewrite the copy');
	TMP.overlay = TMP.vs + '.originals.js';   // private text of a copy goes beside it, not into local/
} catch (e) {
	failed++;
	console.error(`  [FAIL] threw: ${e.stack}`);
} finally {
	for (const f of Object.values(TMP)) fs.rmSync(f, { force: true });
}

for (const [k, f] of Object.entries(REAL)) assert(hash(f) === realBefore[k], `real ${path.relative(ROOT, f)} untouched`);

console.log(`\nRESULTS: ${passed}/${passed + failed}`);
process.exit(failed ? 1 : 0);
