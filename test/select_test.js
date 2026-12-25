#!/usr/bin/env node
'use strict';
/**
 * select.js API round trips on a temp copy of data/data.js (kept beside the original so its relative requires resolve).
 * Guards the edit paths agents use instead of hand-editing data.js: UPDATE FROMFILE, inline UPDATE SET, SELECT, --dry-run.
 * Regression: UPDATE of a unit whose SyntaxFrame is a function used to leave the old multi-line entry behind (syntax error).
 *
 * @stage tooling
 * @name select.js API (temp data copy)
 * @order 30
 * @full-only
 * @slow select
 */
require('./suite_env.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const select = require('../select.js');
const { K } = require('../data/constants.js');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
	if (cond) { passed++; console.log(`  [PASS] ${msg}`); } else { failed++; console.error(`  [FAIL] ${msg}`); }
}

console.log('======================================================');
console.log('        SELECT.JS API (temp copy of data.js)          ');
console.log('======================================================');

const REAL = path.join(ROOT, 'data', 'data.js');
const TMP = path.join(ROOT, 'data', '_select_test_tmp_data.js');
const REC = path.join(os.tmpdir(), `select_test_${process.pid}.json`);
const SUMMARY = path.join(ROOT, 'data', 'schema_summary.json');
const ser = u => JSON.stringify(u, (k, v) => (v instanceof Set ? [...v] : (typeof v === 'function' ? String(v) : v)));
const load = () => { delete require.cache[require.resolve(TMP)]; return require(TMP); };

try {
	const realBefore = fs.readFileSync(REAL, 'utf8');
	const summaryBefore = fs.existsSync(SUMMARY) ? fs.readFileSync(SUMMARY, 'utf8') : null;
	fs.copyFileSync(REAL, TMP);
	const { KR_EN_languageUnits: before, DATA_SCHEMA: D } = load();
	const fnId = before.findIndex(u => typeof u[D.SyntaxFrame] === 'function');
	const lineId = before.findIndex(u => u[D.PartofSpeech] === K.NOUN && typeof u[D.SyntaxFrame] !== 'function');
	assert(fnId >= 0 && lineId >= 0, `fixtures: unit #${fnId} has a function SyntaxFrame, unit #${lineId} is a plain noun`);

	// UPDATE FROMFILE: one multi-line entry (function frame) and one single-line entry
	fs.writeFileSync(REC, JSON.stringify([{ Id: fnId, Source: 'selecttest_a' }, { Id: lineId, English: 'select test' }]));
	const r1 = select.executeUpdateFromFile(REC, null, { dataFile: TMP });
	const a1 = load().KR_EN_languageUnits;
	assert(r1.updated === 2 && a1.length === before.length, 'UPDATE FROMFILE updates both rows and the file still loads with the same unit count');
	assert(a1[fnId][D.Source] === 'selecttest_a' && typeof a1[fnId][D.SyntaxFrame] === 'function' && String(a1[fnId][D.SyntaxFrame]) === String(before[fnId][D.SyntaxFrame]),
		'a unit with a function SyntaxFrame keeps its frame intact (old multi-line entry fully replaced)');
	assert(a1[lineId][D.English] === 'select test', 'a single-line unit takes the new value');
	assert(a1.every((u, i) => i === fnId || i === lineId || ser(u) === ser(before[i])), 'no other unit changes');

	// Inline UPDATE SET ... WHERE, and a second edit of the now single-line function-frame entry
	select.execute(`UPDATE SET Source = 'selecttest_b' WHERE Id = ${fnId}`, { dataFile: TMP });
	const a2 = load().KR_EN_languageUnits;
	assert(a2[fnId][D.Source] === 'selecttest_b' && String(a2[fnId][D.SyntaxFrame]) === String(before[fnId][D.SyntaxFrame]) && a2.length === before.length,
		'inline UPDATE SET edits the same unit again without damaging it');

	// Inline UPDATE of a tag list (2026-12-05: tags=['x'] and tags=["x","y"] used to write [] and still report success)
	const tagSet = (set, where) => select.execute(`UPDATE SET ${set} WHERE ${where}`, { dataFile: TMP });
	const tagsOf = id => [...load().KR_EN_languageUnits[id][D.SemanticTags]];
	let r3 = tagSet(`tags=['selecttest_a']`, `Id IN (${lineId}, ${fnId})`);
	assert(r3.updated === 2 && r3.changed === 2 && tagsOf(lineId).join() === 'selecttest_a' && tagsOf(fnId).join() === 'selecttest_a', "SET tags=['a'] (single quotes) writes the tag to every matched row");
	r3 = tagSet(`tags=["selecttest_a","selecttest_b"], Disambiguation='x, y'`, `Id = ${lineId}`);
	assert(r3.changed === 1 && tagsOf(lineId).join() === 'selecttest_a,selecttest_b' && load().KR_EN_languageUnits[lineId][D.Disambiguation] === 'x, y', 'SET tags=["a","b"], col=\'x, y\': commas inside brackets and quotes do not split the clause');
	r3 = tagSet(`tags=["selecttest_a","selecttest_b"]`, `Id = ${lineId}`);
	assert(r3.updated === 1 && r3.changed === 0, 'setting the same value again matches 1 and changes 0 (the CLI says so)');
	let threw = '';
	try { tagSet(`tags='selecttest_a'`, `Id = ${lineId}`); } catch (e) { threw = e.message; }
	assert(/SemanticTags needs an array/.test(threw) && tagsOf(lineId).join() === 'selecttest_a,selecttest_b', 'a tag value that is not an array is refused, not written as []');

	// Emptiness in WHERE: "tags IS EMPTY" (and tags = []) finds untagged units, e.g. nouns the generator would treat as generic objects
	const cnt = w => select.execute(`COUNT WHERE ${w}`, { dataFile: TMP }).count;
	const all = load().KR_EN_languageUnits.length, empty0 = cnt('tags IS EMPTY');
	tagSet('tags=[]', `Id = ${lineId}`);
	assert(cnt('tags IS EMPTY') === empty0 + 1 && cnt('tags = []') === empty0 + 1 && cnt(`Id = ${lineId} AND tags IS EMPTY`) === 1,
		'WHERE tags IS EMPTY / tags = [] finds a unit whose tag list was emptied');
	assert(cnt('tags IS NOT EMPTY') + cnt('tags IS EMPTY') === all && cnt('tags != []') === cnt('tags IS NOT EMPTY'), 'IS NOT EMPTY / != [] is the complement');
	assert(cnt('sd.domain IS NOT EMPTY') > 0 && cnt('Disambiguation IS EMPTY') >= 0, 'IS EMPTY works on sd.<key> and text columns');

	// INSERT queues the new unit for only-list slots it could join (tools/only_expansion.js)
	{
		const TODO = path.join(os.tmpdir(), `select_test_todo_${process.pid}.json`);
		const oe = require('../tools/only_expansion.js');
		const rows = require('../data/verified_sentences.js').VERIFIED_SENTENCES;
		const target = oe.onlySlots(load().KR_EN_languageUnits, D, rows).find(x => x.shared.some(t => !oe.BROAD_TAGS.has(t)) && x.pos === 'Action Verb');
		assert(Boolean(target), 'there is an only-list verb slot with shared tags to test against');
		const locked = rows.filter(r => (r[6] || []).some(x => x && x.kind === 'staticStudy'));
		assert(locked.length > 0 && oe.onlySlots(load().KR_EN_languageUnits, D, locked).every(x => (locked.find(r => r[0] === x.templateId)[6] || []).some(y => y.kind === 'only' && y.slot === x.slot)),
			'staticStudy (study-text lock) slots are never offered for only-list expansion');
		const newId = load().KR_EN_languageUnits.length;
		fs.writeFileSync(REC, JSON.stringify([{ Id: newId, Korean: '시험삼다', English: 'test verb', PartofSpeech: 'Action Verb', PriorityScore: 3, SemanticTags: target.shared }]));
		select.executeUpdateFromFile(REC, null, { dataFile: TMP, dryRun: true, expansionTodoPath: TODO });
		assert(!fs.existsSync(TODO), 'a dry-run INSERT queues nothing');
		select.executeUpdateFromFile(REC, null, { dataFile: TMP, expansionTodoPath: TODO });
		const items = fs.existsSync(TODO) ? JSON.parse(fs.readFileSync(TODO, 'utf8')).items : [];
		assert(items.some(it => it.unitId === newId && it.templateId === target.templateId && it.slot === target.slot),
			`INSERT of a word with the shared tags queues it for ${target.templateId}[${target.slot}]`);
		fs.rmSync(TODO, { force: true });
		const broadOnly = oe.onlySlots(load().KR_EN_languageUnits, D, rows).find(x => x.shared.length && x.shared.every(t => oe.BROAD_TAGS.has(t)));
		assert(!broadOnly || !oe.fits([newId + 1, '시험동사', 'x', broadOnly.pos, broadOnly.shared], broadOnly, { Id: 0, Korean: 1, English: 2, PartofSpeech: 3, SemanticTags: 4, SemanticData: 5 }),
			'a slot whose words share only broad tags (transitive_general) is never offered a new word');
	}

	// Single-row INSERT, abbreviated columns: bare [..] / {..} values after ", " and nested sd parse whole; a quoted comma stays in its string
	{
		const INS_TODO = path.join(os.tmpdir(), `select_test_ins_todo_${process.pid}.json`);
		const r = select.execute(`INSERT INTO KR_EN_languageUnits (ko, en, pos, tags, ps, sd) VALUES ('시험도형', 'test shape, box', 'Noun', ["shape", "drawable"], 3, {"domain": "shape", "en": {"lit": "test shape"}})`,
			{ dataFile: TMP, source: 'selecttest', expansionTodoPath: INS_TODO });
		const u = load().KR_EN_languageUnits.find(x => x[D.Id] === r.insertedIds[0]);
		assert(u && u[D.English] === 'test shape, box' && JSON.stringify([...u[D.SemanticTags]]) === '["shape","drawable"]' && u[D.PriorityScore] === 3
			&& u[D.SemanticData] && u[D.SemanticData].en && u[D.SemanticData].en.lit === 'test shape', `single-row INSERT parses arrays, nested objects and quoted commas (${ser(u)})`);
		fs.rmSync(INS_TODO, { force: true });
	}

	// INSERT duplicate guard: a near-duplicate Korean (spacing, parentheticals) is held in the pending file, the rest of the
	// batch is inserted with sequential Ids, and --force inserts the reviewed pending file
	{
		const PEND = path.join(os.tmpdir(), `select_test_pending_${process.pid}.txt`);
		const DUP_TODO = path.join(os.tmpdir(), `select_test_dup_todo_${process.pid}.json`);
		const base = load().KR_EN_languageUnits;
		const taken = base.find(u => /\s/.test(u[D.Korean]) && u[D.PartofSpeech] === 'Noun');
		const row = (ko, id) => ({ Id: id, Korean: ko, English: 'dup test', PartofSpeech: 'Noun', SemanticTags: ['object'], PriorityScore: 3, SemanticData: { domain: 'object' } });
		fs.writeFileSync(REC, JSON.stringify([row(taken[D.Korean].replace(/\s+/g, ''), base.length), row('중복검사새말', base.length + 1), row('중복검사새말 (x)', base.length + 2)]));
		const opts = { dataFile: TMP, pendingPath: PEND, expansionTodoPath: DUP_TODO };
		const r = select.execute(`INSERT FROMFILE ${REC}`, opts);
		const after = load().KR_EN_languageUnits;
		const pend = JSON.parse(fs.readFileSync(PEND, 'utf8'));
		assert(r.inserted === 1 && after.length === base.length + 1 && after[base.length][D.Korean] === '중복검사새말',
			`INSERT inserts the non-duplicate with the next sequential Id (${r.inserted} inserted, ${after.length - base.length} rows added)`);
		assert(pend.length === 2 && pend.every(p => p.Id === undefined && p._possibleDuplicateOf.length > 0),
			`near duplicates (spacing; a parenthetical, same batch) go to the pending file without an Id (${pend.map(p => p.Korean).join(', ')})`);
		const rf = select.execute(`INSERT FROMFILE ${PEND}`, { ...opts, force: true });
		assert(rf.inserted === 2 && load().KR_EN_languageUnits.length === base.length + 3 && rf.pendingCleared && !fs.existsSync(PEND), 'INSERT --force inserts the reviewed pending rows and removes the pending file');
		let threw = false;
		try { select.execute(`INSERT FROMFILE ${REC}`, opts); } catch (e) { threw = /already exists/.test(e.message); }
		assert(threw, 'INSERT with an Id that already exists is an error (never a silent UPDATE)');
		for (const f of [PEND, DUP_TODO]) fs.rmSync(f, { force: true });
	}

	// Single-row INSERT takes the INSERT FROMFILE path: an existing Id is an error, a near duplicate is held, the last row keeps no trailing comma
	{
		const PEND = path.join(os.tmpdir(), `select_test_pending1_${process.pid}.txt`);
		const ONE_TODO = path.join(os.tmpdir(), `select_test_one_todo_${process.pid}.json`);
		const opts = { dataFile: TMP, source: 'selecttest', pendingPath: PEND, expansionTodoPath: ONE_TODO };
		let threw = false;
		try { select.execute(`INSERT INTO KR_EN_languageUnits (Id, ko, en, pos, tags, ps, sd) VALUES (${lineId}, '시험한줄', 'x', 'Noun', ["shape"], 3, {"domain": "shape"})`, opts); } catch (e) { threw = /already exists/.test(e.message); }
		assert(threw, 'single-row INSERT with an existing Id is an error (it used to append a row with that Id)');
		const n = load().KR_EN_languageUnits.length;
		const dup = load().KR_EN_languageUnits[lineId][D.Korean];
		const r = select.execute(`INSERT INTO KR_EN_languageUnits (ko, en, pos, tags, ps, sd) VALUES ('${dup} (x)', 'x', 'Noun', ["shape"], 3, {"domain": "shape"})`, opts);
		assert(r.inserted === 0 && r.pending.length === 1 && fs.existsSync(PEND) && load().KR_EN_languageUnits.length === n, 'single-row INSERT of a near duplicate is held in the pending file');
		const text = fs.readFileSync(TMP, 'utf8');
		const close = text.lastIndexOf('\n];');
		assert(!/,\s*$/.test(text.slice(text.lastIndexOf('\n', close - 1), close)), 'after INSERTs the last unit row has no trailing comma');
		for (const f of [PEND, ONE_TODO]) fs.rmSync(f, { force: true });
	}

	// DELETE and ADD column were removed (Ids are row indices): they fail with the reason, and change nothing
	{
		const snap = fs.readFileSync(TMP, 'utf8');
		for (const cmd of [`DELETE FROM KR_EN_languageUnits WHERE Id = ${lineId}`, 'ADD Extra "" LAST']) {
			let msg = '';
			try { select.execute(cmd, { dataFile: TMP }); } catch (e) { msg = e.message; }
			assert(/ was removed: /.test(msg) &&fs.readFileSync(TMP, 'utf8') === snap, `${cmd.split(' ')[0]} is refused with the reason (${msg.slice(0, 40)})`);
		}
	}

	// Semantic checks (tools/unit_semantics.js): each kind is found, strict throws it, and messages name the real spec files
	{
		const US = require('../tools/unit_semantics.js');
		const units = load().KR_EN_languageUnits;
		const verb = units.find(u => u[D.PartofSpeech] === K.ACTION_VERB && [...u[D.SemanticTags]].some(t => t.startsWith('transitive_')) && !/[(]/.test(u[D.English]));
		const withTags = (u, tags, sd) => { const c = [...u]; c[D.SemanticTags] = tags; if (sd) c[D.SemanticData] = sd; return c; };
		const kinds = u => US.semanticIssues(u, D).map(i => i.kind);
		assert(kinds(verb).length === 0, `a valid action verb has no issues (${verb[D.Korean]})`);
		const unreg = withTags(verb, [...verb[D.SemanticTags], 'transitive_no_such_selection']);
		assert(kinds(unreg).includes('unregistered'), 'an unregistered selection tag is found');
		let msg = '';
		try { US.validateLanguageUnitSemanticSelection(unreg, null, D, { strict: true }); } catch (e) { msg = e.message; }
		assert(/ACTION_VERB_SPECS \(data\/verb_argument_specs\.js\)/.test(msg) && !/korean\.js/.test(msg), 'strict validation throws it, naming data/verb_argument_specs.js (not korean.js)');
		const conflated = withTags(verb, ['weather', 'clothing', 'transitive_clothing']);
		assert(kinds(conflated).includes('ambiguity'), 'weather + clothing senses in one row are an ambiguity');
		const badFilter = withTags(verb, [...verb[D.SemanticTags]], { domain: 'x', collocation_filter: 'not a filter' });
		assert(kinds(badFilter).includes('filter'), 'an unparseable collocation_filter is found');
	}

	// --dry-run writes nothing
	const snapshot = fs.readFileSync(TMP, 'utf8');
	fs.writeFileSync(REC, JSON.stringify([{ Id: lineId, English: 'dry run' }]));
	select.executeUpdateFromFile(REC, null, { dataFile: TMP, dryRun: true });
	assert(fs.readFileSync(TMP, 'utf8') === snapshot, '--dry-run leaves the file unchanged');

	// SELECT reads the edited copy
	const sel = select.executeSelect(`SELECT Id, English WHERE Id = ${lineId}`, { dataFile: TMP });
	const rows = Array.isArray(sel) ? sel : (sel && (sel.rows || sel.results)) || [];
	assert(JSON.stringify(rows).includes('select test'), 'SELECT returns the edited value from the chosen data file');

	assert(fs.readFileSync(REAL, 'utf8') === realBefore, 'the real data/data.js is never touched');
	assert(!fs.existsSync(SUMMARY) || fs.readFileSync(SUMMARY, 'utf8') === summaryBefore, 'editing a temp data file does not regenerate schema_summary.json');
} catch (e) {
	failed++;
	console.error('  [FAIL] ' + (e.stack || e.message));
} finally {
	for (const f of [TMP, TMP + '.tmp', REC]) fs.rmSync(f, { force: true });
	// select.js loads the real data module for SCHEMA_COLUMNS; restore it for anything run after this in the same process
	delete require.cache[require.resolve(TMP)];
}

// New-unit samples (printed after INSERT and by test.js): one header line, then up to 3 sentences, each tagged V or G.
{
	const NUS = require('../tools/new_unit_samples.js');
	const lines = NUS.sampleLines([1], 3);
	assert(/^ {2}#1 /.test(lines[0]) && lines.length >= 2 && lines.length <= 4, `sampleLines: header + 1..3 sentences (${lines.length - 1})`);
	assert(lines.slice(1).every(l => /^ {6}(?:[VG] |\()/.test(l)), 'sampleLines: each sentence line is tagged V/G (or explains why none)');
	assert(Array.isArray(NUS.newUnitIds(path.resolve(__dirname, '..'), path.resolve(__dirname, '..'))), 'newUnitIds returns a list (empty outside git)');
}

// --help examples run as printed: every `node select.js ...` line in --help (not the <COMMAND> usage line) is run against a
// temp copy of data.js in a temp folder, in order, so "Export subset ... > output.txt" feeds "Update back". Tokenized like a
// POSIX shell ("..." with \" escapes, '...', one "> file" redirect) and spawned directly, so it also runs on Windows.
{
	const { spawnSync } = require('child_process');
	const SELECT = path.join(ROOT, 'select.js');
	const EX_TMP = path.join(ROOT, 'data', '_select_examples_tmp_data.js');
	// Input files that examples read but no earlier example writes. A new example that needs a file gets a fixture here.
	const FIXTURES = {
		'new_units.json': JSON.stringify([{ Korean: '예시도형', English: 'example shape', PartofSpeech: 'Noun', SemanticTags: ['shape'], PriorityScore: 3, SemanticData: { domain: 'shape' } }])
	};
	const shellWords = line => {
		const words = []; let cur = null, i = 0;
		while (i < line.length) {
			const c = line[i];
			if (c === ' ' || c === '\t') { if (cur !== null) { words.push(cur); cur = null; } i++; continue; }
			cur = cur || '';
			if (c === '"') { i++; while (i < line.length && line[i] !== '"') { if (line[i] === '\\' && (line[i + 1] === '"' || line[i + 1] === '\\')) i++; cur += line[i++]; } i++; }
			else if (c === "'") { i++; while (i < line.length && line[i] !== "'") cur += line[i++]; i++; }
			else cur += line[i++];
		}
		if (cur !== null) words.push(cur);
		return words;
	};
	const help = spawnSync(process.execPath, [SELECT, '--help'], { encoding: 'utf8' }).stdout || '';
	const examples = help.split('\n').map(l => { const m = l.match(/node select\.js ([^`]*)/); return m && !/<\w+>/.test(m[1]) ? m[1].trim() : null; }).filter(Boolean);
	assert(examples.length >= 10, `--help has runnable examples (${examples.length})`);
	const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'select_examples_'));
	const realBefore = fs.readFileSync(REAL, 'utf8');
	try {
		fs.copyFileSync(REAL, EX_TMP);
		for (const [name, text] of Object.entries(FIXTURES)) fs.writeFileSync(path.join(cwd, name), text);
		for (const ex of examples) {
			const words = shellWords(ex);
			const gt = words.indexOf('>');
			const outFile = gt >= 0 ? words[gt + 1] : null;
			const args = gt >= 0 ? words.slice(0, gt) : words;
			const missing = args.filter((w, k) => k > 0 && /^FROM(FILE)?$/i.test(args[k - 1]) && !fs.existsSync(path.join(cwd, w)));
			if (missing.length) { assert(false, `--help example reads ${missing.join(', ')}: add a fixture to FIXTURES in test/select_test.js (${ex})`); continue; }
			const r = spawnSync(process.execPath, [SELECT, '--data', EX_TMP, ...args], { cwd, encoding: 'utf8' });
			if (outFile) fs.writeFileSync(path.join(cwd, outFile), r.stdout || '');
			const errLine = String(r.stderr || '').split('\n').find(l => /^Error:/.test(l));
			assert(r.status === 0 && !errLine, `--help example runs: node select.js ${ex.length > 70 ? ex.slice(0, 70) + '...' : ex}${r.status !== 0 || errLine ? ` -> exit ${r.status}: ${errLine || String(r.stderr).trim().split('\n').pop()}` : ''}`);
		}
		assert(fs.readFileSync(REAL, 'utf8') === realBefore, '--help examples never touch the real data/data.js');
	} finally {
		fs.rmSync(EX_TMP, { force: true }); fs.rmSync(EX_TMP + '.tmp', { force: true });
		fs.rmSync(cwd, { recursive: true, force: true });
	}
}

console.log(`\nTOTAL: ${passed + failed}  PASSED: ${passed}  FAILED: ${failed}`);
if (failed > 0) process.exit(1);
