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
 *     Also: new ids never repeat one (tools/template_ids.js), and a rewrite keeps every removed or changed row in the
 *     dropped-rows file, from which restoreDroppedRow / --restore-dropped puts it back.
 *   data/homonyms.js updateHomonyms({ targetFile }) and update --file: builds on the copy, the real schema_summary.json untouched.
 *   ingest.js --draft on copies (--data-file --homonyms-file --vs-file --no-verify), and text_analyzer --text-file.
 *   tools/triage_flags.js add / verdict / promote on a temp inbox (TRIAGE_DIR) and a fixture copy (TRIAGE_FIXTURES).
 * Not covered: ingest.js on a study text (analyzer and text gaps; needs local/studytexts.js).
 * Each check was seen to fail on an injected bug (2026-12-12): writes to the real file, --dry-run ignored, generator not
 * redirected, select.js without --data, alias references not remapped, wrong alias row, no dedupe on re-add.
 *
 * @stage tooling
 * @name Data tools API round trips (vs_tune, merge_units, text_analyzer on temp copies)
 * @order 40
 * @full-only
 * @slow datatools
 */
require('./suite_env.js');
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
	originals: path.join(ROOT, 'local', 'verified_originals.js'),
	dropped: path.join(ROOT, 'local', 'verified_sentences_dropped.jsonl'),
	pending: path.join(ROOT, 'pending_confirmation.txt'),
	expansions: path.join(ROOT, 'local', 'TODO_check_sentences_for_expansion_options.json'),
	testJs: path.join(ROOT, 'test.js')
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
	// Extraction numbers ids from 1 per run (vs_minimal_1), and vs_minimal already has templates: the new one must get the
	// next free number of its prefix (fixed 2026-12-12; tools/template_ids.js).
	const TI = require('../tools/template_ids.js');
	const ids0 = rows0.map(row => row[T.Id]);
	assert(new Set(rows2.map(row => row[T.Id])).size === rows2.length && added[0][T.Id] === TI.nextFreeId(ids0, 'vs_minimal')
		&& res.renamed.length === 1 && res.renamed[0].from === made[0].id,
		`template ids stay unique: the new template is ${added[0][T.Id]}, the next free id of its prefix (extracted as ${made[0].id})`);
	const tidCli = run('tools/template_ids.js', ['--file', TMP.vs, '--prefix', 'vs_minimal', '--json']);
	const tid = JSON.parse(tidCli.out);
	assert(tidCli.code === 0 && tid.duplicates.length === 0 && tid.prefixes[0].max === TI.parseId(added[0][T.Id]).n && tid.next === TI.nextFreeId(rows2.map(r => r[T.Id]), 'vs_minimal'),
		`tools/template_ids.js --file <copy> sees the new id and the next free one (${tid.next})`);
	const dupCli = run('tools/template_ids.js', ['--file', REAL.vs]);
	assert(dupCli.code === 0, 'tools/template_ids.js: the real verified_sentences.js has no duplicate ids');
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
	assert(lost.length === 0, `CustomTags on slots with no unit survive the rewrite${lost.length ? ` (lost in ${lost.join(', ')})` : ''}`);
	const DROPPED = ta.droppedRowsPath(TMP.vs);
	TMP.dropped = DROPPED;
	assert(!fs.existsSync(DROPPED), 'a rewrite that loses nothing keeps no dropped rows');
	const copyHash = hash(TMP.vs);
	const again = ta.addVerifiedSentencesToFile(made, TMP.vs);
	assert(again.added === 0 && hash(TMP.vs) === copyHash, 'adding the same template again adds nothing and does not rewrite the copy');
	// Nothing a rewrite removes or changes is lost: the old row goes to the dropped-rows file, and --restore-dropped puts it back.
	const newId = added[0][T.Id];
	const changed = JSON.parse(JSON.stringify(made));
	changed[0].english = 'I eat an apple. (round-trip test edit)';
	const ow = ta.addVerifiedSentencesToFile(changed, TMP.vs, { overwrite: true });
	const rows3 = load(TMP.vs).VERIFIED_SENTENCES;
	const readDropped = () => fs.readFileSync(DROPPED, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
	assert(ow.updated === 1 && rows3.length === rows2.length && rows3.filter(r => r[T.Id] === newId).length === 1,
		`an overwrite keeps the replaced template's id (${newId}) and adds no row`);
	const d1 = fs.existsSync(DROPPED) ? readDropped() : [];
	assert(d1.length === 1 && d1[0].reason === 'changed' && d1[0].id === newId && ser(d1[0].row) === ser(rows2.find(r => r[T.Id] === newId)),
		'the overwritten row is kept, exactly, in the dropped-rows file');
	ta.writeVerifiedSentencesToFile(rows3.filter(r => r[T.Id] !== 'vs_340'), TMP.vs);
	const d2 = readDropped();
	assert(d2.length === 2 && d2[1].reason === 'removed' && d2[1].id === 'vs_340', 'a row a rewrite removes is kept too');
	const rr = run('tools/text_analyzer.js', ['--restore-dropped', 'vs_no_such_template']);   // real file, unknown id: refused, writes nothing
	assert(rr.code !== 0, '--restore-dropped with an id that was never dropped fails and writes nothing');
	const r1 = ta.restoreDroppedRow('vs_340', TMP.vs);
	const r2 = ta.restoreDroppedRow(newId, TMP.vs);
	const rows4 = load(TMP.vs).VERIFIED_SENTENCES;
	assert(!r1.replaced && r2.replaced && ser(rows4.find(r => r[T.Id] === 'vs_340')) === ser(rows0.find(r => r[T.Id] === 'vs_340'))
		&& ser(rows4.find(r => r[T.Id] === newId)) === ser(rows2.find(r => r[T.Id] === newId)),
		'restoreDroppedRow puts both rows back exactly (the removed one appended, the overwritten one in place)');
	assert(readDropped().filter(e => e.id === newId).length === 2, 'restoring over a row keeps the row it replaced (a restore can be undone)');
	TMP.overlay = TMP.vs + '.originals.js';   // private text of a copy goes beside it, not into local/

	console.log('-- data/homonyms.js updateHomonyms({ targetFile: <copy> }) and update --file');
	fs.copyFileSync(REAL.hom, TMP.hom);
	const H = load(REAL.hom);
	const homKeys = Object.keys(load(TMP.hom).HOMONYMS);
	const homHash = hash(TMP.hom);
	const dry = H.updateHomonyms({ targetFile: TMP.hom, dryRun: true });
	assert(dry.dryRun && hash(TMP.hom) === homHash && dry.totalTokens >= homKeys.length, `--dry-run writes nothing (${dry.totalTokens} tokens)`);
	const full = H.updateHomonyms({ targetFile: TMP.hom });
	const homFull = load(TMP.hom).HOMONYMS;
	// (The real file is not fully in sync with data.js: newer units' tokens are missing. That is stale data, not a tool bug.)
	const DD = load(REAL.data), aliases = DD.KR_EN_languageUnits.filter(u => u[DD.DATA_SCHEMA.PartofSpeech] === 'Alias').map(u => u[DD.DATA_SCHEMA.Id]);
	const fullRefs = JSON.stringify(homFull);
	const aliasHit = aliases.filter(a => new RegExp(`[\\[,]${a}[\\],]`).test(fullRefs));
	assert(aliases.length > 0 && aliasHit.length === 0, `re-ingesting every unit never references a merged alias (${aliases.length} aliases${aliasHit.length ? `; referenced: ${aliasHit.join(', ')}` : ''})`);
	assert(full.totalTokens === Object.keys(homFull).length && homKeys.every(k => homFull[k] !== undefined), 're-ingesting every unit keeps every token the copy had');
	// Take one unit's token out of a fresh copy; updating that unit alone must put it back and touch nothing else.
	fs.copyFileSync(REAL.hom, TMP.hom);
	const homReal = load(REAL.hom).HOMONYMS;
	const unitId = 11, units = load(REAL.data).KR_EN_languageUnits;
	const token = units[unitId][load(REAL.data).DATA_SCHEMA.Korean];
	assert(homReal[token] !== undefined, `the copy lists unit ${unitId}'s token`);
	const src = fs.readFileSync(TMP.hom, 'utf8');
	const line = src.split('\n').find(l => l.startsWith(`\t${JSON.stringify(token)}: `));
	// A second token, of a unit the update does not touch, also goes: it must stay gone (the update builds on the copy, not the real file).
	const other = '가수', otherLine = src.split('\n').find(l => l.startsWith(`\t${JSON.stringify(other)}: `));
	fs.writeFileSync(TMP.hom, src.replace(line + '\n', '').replace(otherLine + '\n', ''));
	assert(load(TMP.hom).HOMONYMS[token] === undefined, `token removed from the copy (${token})`);
	const one = run('data/homonyms.js', ['update', '--ids', `${unitId}..${unitId}`, '--file', TMP.hom]);
	const homOne = load(TMP.hom).HOMONYMS;
	const homExpect = { ...homReal }; delete homExpect[other];
	assert(one.code === 0 && otherLine && homOne[other] === undefined && ser(homOne[token]) === ser(homReal[token]) && ser(homOne) === ser(homExpect),
		'update --ids <one unit> --file <copy> builds on the copy: the token is back, a token removed elsewhere stays removed, the rest unchanged');

	// ------------------------------------------------------------ ingest.js --draft on copies
	console.log('-- ingest.js --draft <units.json> --data-file --homonyms-file --vs-file --no-verify');
	for (const k of ['data', 'vs', 'hom']) fs.copyFileSync(REAL[k], TMP[k]);
	const SRC = '_dt_ingest_test';
	TMP.draft = path.join(DATA, '_data_tools_test_tmp_draft.json');
	TMP.scratchDraft = path.join(ROOT, 'scratch', `new_units_${SRC}.json`);
	TMP.pending = TMP.data + '.pending_confirmation.txt';
	TMP.expansions = TMP.data + '.expansions.json';
	const NEW_KO = '시험구름';
	// Tags shared by an only-list noun slot, so the INSERT queues an expansion candidate: it must go beside the copy, not to local/.
	const oe = require('../tools/only_expansion.js');
	const { KR_EN_languageUnits: uCopy, DATA_SCHEMA: DCopy } = load(TMP.data);
	const nounSlot = oe.onlySlots(uCopy, DCopy, load(TMP.vs).VERIFIED_SENTENCES).find(x => x.pos === 'Noun' && x.shared.some(t => !oe.BROAD_TAGS.has(t)));
	const newTags = nounSlot ? nounSlot.shared : ['object'];
	fs.writeFileSync(TMP.draft, JSON.stringify([{ Korean: NEW_KO, English: 'test cloud', PartofSpeech: 'Noun', SemanticTags: newTags, PriorityScore: 3, SemanticData: { domain: 'object' } }]));
	const ingestCopies = ['--data-file', TMP.data, '--homonyms-file', TMP.hom, '--vs-file', TMP.vs];
	const ingBefore = { data: hash(TMP.data), hom: hash(TMP.hom), vs: hash(TMP.vs) };
	const ingDry = run('ingest.js', ['--draft', TMP.draft, '--source', SRC, '--dry-run', ...ingestCopies]);
	assert(ingDry.code === 0 && hash(TMP.data) === ingBefore.data && hash(TMP.hom) === ingBefore.hom && !fs.existsSync(TMP.scratchDraft),
		'ingest --draft --dry-run exits 0 and writes nothing');
	const unitsBefore = load(TMP.data).KR_EN_languageUnits.length;
	const ing = run('ingest.js', ['--draft', TMP.draft, '--source', SRC, '--auto', '--no-verify', ...ingestCopies]);
	const { KR_EN_languageUnits: unitsAfter, DATA_SCHEMA: DS } = load(TMP.data);
	const added1 = unitsAfter.slice(unitsBefore);
	assert(ing.code === 0 && added1.length === 1 && added1[0][DS.Korean] === NEW_KO && added1[0][DS.Source] === SRC,
		`ingest --draft inserts the unit into the data copy (${NEW_KO}, source ${SRC})${ing.code ? `: ${ing.out.slice(-300)}` : ''}`);
	const homAfter = load(TMP.hom).HOMONYMS;
	assert(ser(homAfter[NEW_KO]) === ser([added1[0][DS.Id]]) && Object.keys(homAfter).length === Object.keys(load(REAL.hom).HOMONYMS).length + 1,
		'and adds its token, and only that one, to the homonyms copy (units read from the data copy)');
	assert(hash(TMP.vs) === ingBefore.vs && /--no-verify/.test(ing.out), 'a draft adds no templates; --no-verify skips node test.js');
	assert(Boolean(nounSlot) && fs.existsSync(TMP.expansions) && JSON.parse(fs.readFileSync(TMP.expansions, 'utf8')).items.some(it => it.unitId === added1[0][DS.Id]),
		`the INSERT into a copy queues its only-list candidate beside the copy (${nounSlot ? nounSlot.templateId + '[' + nounSlot.slot + ']' : 'no only-list noun slot found'}), not in local/`);
	assert(!fs.existsSync(path.join(ROOT, 'pending_confirmation.txt')) || hash(path.join(ROOT, 'pending_confirmation.txt')) === realBefore.pending,
		'an INSERT into a copy never writes the real pending_confirmation.txt');
	const helpOut = run('ingest.js', ['--help']);
	assert(helpOut.code === 0 && /^ingest\.js/.test(helpOut.out) && /--data-file/.test(helpOut.out), 'ingest --help prints its own help (not schema_analysis.js\'s)');

	// text_analyzer --text-file: what ingest.js now passes for --text / --file passages (it passed a name text_analyzer did not know)
	console.log('-- tools/text_analyzer.js --text-file --source --add-verified --vs-file');
	fs.copyFileSync(REAL.vs, TMP.vs);
	TMP.passage = path.join(DATA, '_data_tools_test_tmp_passage.txt');
	TMP.vsOverlay = TMP.vs + '.originals.js';
	fs.writeFileSync(TMP.passage, '저는 사과를 먹어요.');
	const vsRows0 = load(TMP.vs).VERIFIED_SENTENCES;
	const tf = run('tools/text_analyzer.js', ['--text-file', TMP.passage, '--source', 'minimal', '--add-verified', '--vs-file', TMP.vs]);
	const vsRows1 = load(TMP.vs).VERIFIED_SENTENCES;
	const tfNew = vsRows1.slice(vsRows0.length);
	assert(tf.code === 0 && tfNew.length === 1 && tfNew[0][T.Source] === 'minimal' && new Set(vsRows1.map(r => r[T.Id])).size === vsRows1.length,
		`--text-file adds that passage's template under --source, with a fresh id (${tfNew.length ? tfNew[0][T.Id] : 'none'})`);
	const bad = run('tools/text_analyzer.js', ['no_such_passage', '--add-verified', '--vs-file', TMP.vs]);
	assert((bad.code !== 0 || /missing/.test(bad.out)) && load(TMP.vs).VERIFIED_SENTENCES.length === vsRows1.length,
		'an unknown passage name with --add-verified is refused (it used to add studytext12\'s templates)');

	// ------------------------------------------------------------ triage_flags.js on a temp inbox and fixture copy
	console.log('-- tools/triage_flags.js add / verdict / promote (TRIAGE_DIR, TRIAGE_FIXTURES)');
	const inbox = fs.mkdtempSync(path.join(require('os').tmpdir(), 'triage_test_'));
	TMP.golden = path.join(ROOT, 'test', '_data_tools_test_tmp_golden.json');
	// Drop one fixture from the copy: the next id must still be past the highest (fixtures.length + 1 would repeat one).
	const gold = JSON.parse(fs.readFileSync(REAL.golden, 'utf8'));
	const maxG = Math.max(...gold.fixtures.map(fx => Number(fx.id.slice(1))));
	gold.fixtures = gold.fixtures.filter(fx => fx.id !== 'g010');
	gold.extraKey = 'kept';
	fs.writeFileSync(TMP.golden, JSON.stringify(gold, null, 2) + '\n');
	const triage = (...a) => {
		const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'triage_flags.js'), ...a], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, TRIAGE_DIR: inbox, TRIAGE_FIXTURES: TMP.golden, TRIAGE_SEEDS: '2' } });
		return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
	};
	const SENT = '시험 문장은 틀렸어요.';
	const tAdd = triage('add', SENT, '--unit', '11', '--note', 'round-trip test');
	const chat = JSON.parse(fs.readFileSync(path.join(inbox, 'flags-chat.json'), 'utf8'));
	assert(tAdd.code === 0 && chat.items.length === 1 && chat.items[0].ko === SENT && chat.items[0].targetUnitId === 11, 'add puts the sentence into the temp inbox');
	assert(triage('add', SENT, '--unit', '11').code === 0 && JSON.parse(fs.readFileSync(path.join(inbox, 'flags-chat.json'), 'utf8')).items.length === 1, 'adding it again adds nothing');
	const tVer = triage('verdict', '1', 'confirmed', 'round-trip test reason');
	const verd = JSON.parse(fs.readFileSync(path.join(inbox, 'verdicts.json'), 'utf8'));
	assert(tVer.code === 0 && verd[SENT] && verd[SENT].verdict === 'confirmed', 'verdict records into the temp inbox');
	const goldHash = hash(TMP.golden);
	const tProm = triage('promote');
	const gold2 = JSON.parse(fs.readFileSync(TMP.golden, 'utf8'));
	const newFx = gold2.fixtures[gold2.fixtures.length - 1];
	const wantId = 'g' + String(maxG + 1).padStart(3, '0');
	assert(tProm.code === 0 && gold2.fixtures.length === gold.fixtures.length + 1 && newFx.forbiddenKo[0] === SENT && newFx.id === wantId
		&& new Set(gold2.fixtures.map(fx => fx.id)).size === gold2.fixtures.length,
		`promote appends one fixture with a fresh id (${newFx.id}; ${wantId} expected, not g${String(gold.fixtures.length + 1).padStart(3, '0')})`);
	assert(ser(gold2.fixtures.slice(0, -1)) === ser(gold.fixtures) && gold2.extraKey === 'kept', 'every other fixture, and every other key of the file, is unchanged');
	const goldHash2 = hash(TMP.golden);
	assert(goldHash2 !== goldHash && triage('promote').code === 0 && hash(TMP.golden) === goldHash2, 'promoting again adds nothing and does not rewrite the file');
	fs.rmSync(inbox, { recursive: true, force: true });
} catch (e) {
	failed++;
	console.error(`  [FAIL] threw: ${e.stack}`);
} finally {
	for (const f of Object.values(TMP)) fs.rmSync(f, { force: true });
}

for (const [k, f] of Object.entries(REAL)) assert(hash(f) === realBefore[k], `real ${path.relative(ROOT, f)} untouched`);

console.log(`\nRESULTS: ${passed}/${passed + failed}`);
process.exit(failed ? 1 : 0);
