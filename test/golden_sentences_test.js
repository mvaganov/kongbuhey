#!/usr/bin/env node
/**
 * Golden sentences: regression fixtures built from sentences the user flagged as bad
 * (webapp "⚐ Bad sentence" button -> flagged/*.json -> tools/triage_flags.js -> test/golden_sentences.json).
 *
 * Unlike test/generation_smoke_test.js, this is NOT circular: the expectations come from a human/LLM judgement,
 * not from the generator's own rules. See test/golden_lib.js for the fixture format.
 *
 * @stage engine
 * @name Golden Sentences (flag + slot fixtures, tuning ledger)
 * @order 150
 */
require('./suite_env.js');
'use strict';

const { loadFixtures, sampleSentences, findViolations } = require('./golden_lib.js');

const SEEDS = parseInt(process.env.GOLDEN_SEEDS || '40', 10);
let passed = 0;
let failed = 0;
function assert(cond, msg) {
	if (cond) { passed++; console.log(`  [PASS] ${msg}`); } else { failed++; console.error(`  [FAIL] ${msg}`); }
}

console.log('======================================================');
console.log('       GOLDEN SENTENCE FIXTURES (flag-review loop)    ');
console.log('======================================================');

// --- Harness self-check: a test that cannot fail is worthless -------------------------------------
const probeUnit = 5;
const probe = sampleSentences(probeUnit, 3);
assert(probe.length > 0, 'sampler produces sentences for the probe unit');
const again = sampleSentences(probeUnit, 3);
assert(JSON.stringify(probe) === JSON.stringify(again), 'sampler is deterministic (same seeds -> same sentences)');
assert(
	findViolations({ forbiddenKo: [probe[0].ko] }, probe).length > 0,
	'checker DETECTS a forbidden sentence that really is generated'
);
assert(
	findViolations({ forbiddenKo: ['이 문장은 생성되지 않는다'] }, probe).length === 0,
	'checker stays quiet for a sentence that is never generated'
);
assert(
	findViolations({ forbiddenSubstrings: [probe[0].ko.slice(0, 2)] }, probe).length > 0,
	'checker DETECTS a forbidden substring pattern'
);

// --- Real fixtures -------------------------------------------------------------------------------
const vsTune = require('../tools/vs_tune.js');
const allFixtures = loadFixtures();
const fixtures = allFixtures.filter(fx => !vsTune.isSlotFixture(fx));
const slotFixtures = allFixtures.filter(fx => vsTune.isSlotFixture(fx));
console.log(`\n--- ${fixtures.length} flag fixture(s), ${SEEDS} seeds each, sampled plain and with fc2's own options ---`);
// Plain (no options: every unit can fill a slot) and game (golden_lib gameOptions: unlocked units only, names, slot bias), because a
// bad sentence the player saw may need the game's smaller pools to appear. A fixture fails if either sample reproduces it.
const cache = new Map();
let openCount = 0;
for (const fx of fixtures) {
	if (!cache.has(fx.targetUnitId)) cache.set(fx.targetUnitId, [...sampleSentences(fx.targetUnitId, SEEDS), ...sampleSentences(fx.targetUnitId, SEEDS, 3, { game: true })]);
	const hits = findViolations(fx, cache.get(fx.targetUnitId));
	const label = `${fx.id} [unit ${fx.targetUnitId}] ${fx.reason || ''}`.trim();
	if (fx.status === 'open') {
		openCount++;
		console.log(`  [KNOWN-BUG] ${label} (${hits.length ? 'still reproduces' : 'no longer reproduces - set status "fixed"'})`);
	} else {
		assert(hits.length === 0, `${label}${hits.length ? ` -> e.g. seed ${hits[0].seed}: ${hits[0].ko}` : ''}`);
	}
}

// --- Bug-hunting CLIs (architecture.md section 5, "Testing and bug-fixing tools") -------------------------------------------
{
	const { spawnSync } = require('child_process'), os = require('os'), fs = require('fs'), path = require('path');
	const run = (args, env = {}) => spawnSync(process.execPath, args, { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', env: { ...process.env, ...env } });
	const m = run(['tools/exhaustive.js', '--match', '.', '--id', String(probeUnit), '--seeds', '2', '--game']);
	assert(m.status === 0 && /\[match\] \/\.\/ over 1 unit\(s\), 2 seeds each, game options/.test(m.stdout) && /^#\d+ .+\tseed \d [VG]\t/m.test(m.stdout),
		'exhaustive.js --match prints matching sentences with unit, seed and V/G (game options)');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'triage_')), env = { TRIAGE_DIR: dir, TRIAGE_SEEDS: '2' };
	const a = run(['tools/triage_flags.js', 'add', '테스트 문장입니다.', '--unit', String(probeUnit), '--note', 'golden test'], env);
	const inbox = JSON.parse(fs.readFileSync(path.join(dir, 'flags-chat.json'), 'utf8'));
	assert(a.status === 0 && inbox.items.length === 1 && inbox.items[0].targetUnitId === probeUnit, 'triage_flags.js add writes a chat report into the inbox (TRIAGE_DIR)');
	const amb = run(['tools/triage_flags.js', 'add', 'x', '--unit', '에'], env);
	assert(amb.status === 1 && /ambiguous/.test(amb.stderr), 'triage_flags.js add --unit 에: ambiguous between the sense-labelled units, asks for the id');
	const rep = run(['tools/triage_flags.js'], env);
	assert(rep.status === 0 && /reproducible: plain (YES|no).* · game (YES|no)/.test(rep.stdout), 'triage report shows reproduction in both samplers');
	fs.rmSync(dir, { recursive: true, force: true });
	// --permute: deterministic combinations; #k is the same whether reached from #0 or by --from k
	const p0 = run(['tools/exhaustive.js', '--permute', '--template', 'vs_34', '--count', '4']);
	const rows = p0.stdout.split('\n').filter(l => /^#\d+\tvs_34\t/.test(l));
	const p2 = run(['tools/exhaustive.js', '--permute', '--template', 'vs_34', '--from', '2', '--count', '1']);
	assert(p0.status === 0 && /\[permute\] 1 template space\(s\), 4 combination\(s\)/.test(p0.stdout) && rows.length === 4 && new Set(rows.map(r => r.split('\t')[4])).size === 4,
		'exhaustive.js --permute: vs_34 has 4 combinations (slot 4 x4, slot 3 locked to 동쪽), each realized differently');
	assert(p2.stdout.split('\n').find(l => l.startsWith('#2\t')) === rows[2] && /resume with --from 3/.test(p2.stdout), '--from 2 --count 1 prints exactly combination #2 and the resume point');
	const pid = run(['tools/exhaustive.js', '--permute', '--id', '2087', '--total']);
	assert(/combination\(s\)/.test(pid.stdout) && !/vs_34/.test(pid.stdout), '--permute --id 2087: 북쪽 is not a combination of vs_34 (slot fixtures g521-g523)');
	// --pools: the generator's choice points for a unit, with pool members (a wrong word in a pool shows here first)
	const pl = run(['tools/exhaustive.js', '--pools', '--id', '1295', '--seeds', '3', '--show', '20']);
	assert(pl.status === 0 && /selectActionVerbForNoun \(argument_concord\.js:\d+\): \d+ pick\(s\), pool \d+/.test(pl.stdout) && !/사다#150|팔다#1015/.test(pl.stdout),
		'exhaustive.js --pools: 공과금 lists its verb pool (choice point with file:line), and 사다/팔다 are not in it');
	// --walk: depth-first over scripted choices; a printed path resumes the walk exactly after itself
	const w0 = run(['tools/exhaustive.js', '--walk', '--id', '1295', '--width', '2', '--count', '4']);
	const wrows = w0.stdout.split('\n').filter(l => /^[\d.*]+\t/.test(l));
	assert(w0.status === 0 && wrows.length === 4 && new Set(wrows.map(r => r.split('\t')[1])).size === 4 && /tree \(within the limits\) is done/.test(w0.stdout),
		'exhaustive.js --walk: 공과금 with --width 2 is 4 distinct sentences (2 verbs x 2 subjects), then done');
	const w1 = run(['tools/exhaustive.js', '--walk', '--id', '1295', '--width', '2', '--after', wrows[1].split('\t')[0]]);
	assert(w1.stdout.split('\n').filter(l => /^[\d.*]+\t/.test(l)).join('\n') === wrows.slice(2).join('\n'), '--walk --after <path of row 1> prints exactly rows 2 and 3');
}

// --- Slot fixtures (tools/vs_tune.js fixture): exact, no sampling ----------------------------------
// "template T, slot i varied alone must not (bad) / must (ok) produce unit U". An open fixture that the
// generator now satisfies FAILS too, so statuses never go stale: `node tools/vs_tune.js fixtures --sync`.
console.log(`\n--- ${slotFixtures.length} slot fixture(s) ---`);
const ids = new Set();
for (const fx of slotFixtures) {
	const label = `${fx.id} ${fx.templateId}[${fx.slot}] unit ${fx.unitId} expect ${fx.expect}: ${fx.reason || ''}`;
	const shapeOk = !ids.has(fx.id) && ['bad', 'ok'].includes(fx.expect) && ['open', 'fixed'].includes(fx.status)
		&& ['clear', 'unsure', 'human'].includes(fx.confidence) && (!fx.gapClass || vsTune.GAP_CLASSES[fx.gapClass]);
	ids.add(fx.id);
	if (!shapeOk) { assert(false, `${label} -> malformed (unique id, expect bad|ok, status open|fixed, confidence clear|unsure|human, known gapClass)`); continue; }
	const st = vsTune.slotFixtureState(fx);
	if (fx.status === 'open') {
		openCount++;
		if (st.satisfied) assert(false, `${label} -> now satisfied: run \`node tools/vs_tune.js fixtures --sync\` to mark it fixed`);
		else console.log(`  [KNOWN-BUG] ${label}`);
	} else {
		assert(st.satisfied, `${label}${st.satisfied ? '' : ` -> violated: ${st.ko || st.note}`}`);
	}
}

// --- Tuning data invariants (rules, gap classes, review ledger) -------------------------------------
const vg = require('../korean/generation/verified_sentence_generator.js');
const templates = vg.getAllVerifiedSentences();
const badRules = [];
for (const t of templates) (t.rules || []).forEach((r, k) => { const e = vsTune.validateRule(r); if (e) badRules.push(`${t.id} rule ${k}: ${e}`); });
assert(badRules.length === 0, `every template rule is valid (gap rules carry a known class)${badRules.length ? ' -> ' + badRules.slice(0, 3).join('; ') : ''}`);
assert(validateCheck(), 'validateRule rejects a gap without class and accepts one with a class');
function validateCheck() {
	return vsTune.validateRule({ kind: 'gap', text: 'tomorrow with past tense' }) !== null
		&& vsTune.validateRule({ kind: 'gap', class: 'tense-time', slot: 0, text: '내일 with past tense 잤어요' }) === null
		&& vsTune.validateRule({ kind: 'gap', class: 'data-tag', text: '오늘 lacks temporalNoun' }) !== null
		&& vsTune.validateRule({ kind: 'noTags', slot: 1, tags: [] }) !== null;
}
// Every template reproduces its own sentence when any one variable slot is varied (the original is attested
// Korean; tag filters keep it, and validator errors it raises itself are waived in the generator).
const notSelf = [];
for (const t of templates) t.slots.forEach((s, i) => {
	if (s.inflection && ['exact', 'fixed_grammar', 'fixed'].includes(String(s.inflection.stemForm).toLowerCase())) return;
	const r = vsTune.slotAdmits(t, i, s.originalUnitId);
	if (!r.admitted && r.note !== 'locked slot') notSelf.push(`${t.id}[${i}] ${r.note}`);
});
assert(notSelf.length === 0, `every template realizes its original word in every variable slot${notSelf.length ? ` -> ${notSelf.length}, e.g. ${notSelf.slice(0, 3).join('; ')}` : ''}`);
// Validator-only tags (object_elidable, ...) describe one word: they must never act as a slot's default filter.
const leaked = [];
for (const t of templates) t.slots.forEach((s, i) => { if ((s.tags || []).some(x => vg.VALIDATOR_ONLY_TAGS.has(x))) leaked.push(`${t.id}[${i}]`); });
assert(vg.VALIDATOR_ONLY_TAGS.size > 0 && leaked.length === 0, `no slot filters by a validator-only tag${leaked.length ? ' -> ' + leaked.slice(0, 5).join(', ') : ''}`);
{	// staticStudy (study-text lock) restricts a slot exactly like only: its pool is just the slot's own word
	const t = vg.getAllVerifiedSentences().find(x => (x.rules || []).some(r => r.kind === 'staticStudy'));
	assert(Boolean(t), 'some template carries a staticStudy lock');
	const r = t.rules.find(x => x.kind === 'staticStudy');
	const c = vg.getSlotCandidates(t.slots[r.slot]);
	assert(c.count === 1, `${t.id}[${r.slot}] staticStudy slot admits only its own word (got ${c.count})`);
}
{	// a review sheet with two accepted words for one only-slot adds both (an earlier version kept only the last)
	const fsx = require('fs');
	const src = fsx.readFileSync(require('path').join(__dirname, '..', 'data', 'verified_sentences.js'), 'utf8');
	const t = vg.getAllVerifiedSentences().find(x => (x.rules || []).some(r => r.kind === 'only'));
	const rule = t.rules.find(r => r.kind === 'only');
	const pos = t.slots[rule.slot].pos;
	const { KR_EN_languageUnits: UU, DATA_SCHEMA: DD } = require('../data/data.js');
	const two = UU.filter(u => u && u[DD.PartofSpeech] === pos && !rule.ids.includes(u[DD.Id]) && u[DD.Id] !== t.slots[rule.slot].originalUnitId).slice(0, 2).map(u => u[DD.Id]);
	const sheet = ['templateId\tslot\tunitId\tword\tsentence\tenglish\tverdict',
		...two.map(id => [t.id, rule.slot, id, '', '', '', 'ok'].join('\t'))].join('\n');
	const parsed = vsTune.parseSheet(sheet);
	const out = vsTune.applySheetAdds(src, parsed.add);
	const row = vsTune.locateRow(out.src, t.id);
	const els = vsTune.splitTop(out.src, row.start, row.end);
	const rules = JSON.parse(out.src.slice(els[6].s, els[6].e));
	const ids = rules.find(r => r.kind === 'only' && r.slot === rule.slot).ids;
	assert(two.length === 2 && out.ok === 2 && two.every(id => ids.includes(id)) && rule.ids.every(id => ids.includes(id)),
		`expansions-apply: two ok rows for ${t.id}[${rule.slot}] both join its only list, and the old words stay`);
}
{	// expansion_choices o1 x2 ...: numbers map to the saved listing; two accepts for one slot group together; bad input throws
	const listed = [{ templateId: 'vs_a', slot: 2, unitId: 10, ko: 'a' }, { templateId: 'vs_a', slot: 2, unitId: 11, ko: 'b' },
		{ templateId: 'vs_b', slot: 0, unitId: 12, ko: 'c' }, { templateId: 'vs_b', slot: 0, unitId: 13, ko: 'd' }];
	const queued = new Set(listed.map(it => `${it.templateId}|${it.slot}|${it.unitId}`));
	const r = vsTune.parseChoices(['o1', 'O2', 'x3'], listed, queued);
	assert(JSON.stringify([...r.add]) === JSON.stringify([['vs_a|2', [10, 11]]]) && r.drop.length === 1 && r.drop[0].unitId === 12 && r.chosen.length === 3,
		'expansion_choices: o1 O2 x3 accepts 1 and 2 into one slot, rejects 3, leaves 4 queued');
	const throws = a => { try { vsTune.parseChoices(a, listed, queued); return false; } catch (_) { return true; } };
	const gone = new Set([...queued].slice(1));
	let goneThrows = false; try { vsTune.parseChoices(['o1'], listed, gone); } catch (_) { goneThrows = true; }
	assert(throws(['o5']) && throws(['o0']) && throws(['o1', 'x1']) && throws(['y1']) && throws(['1']) && goneThrows,
		'expansion_choices: out-of-range, conflicting, malformed and no-longer-queued choices are refused');
}
const oeTags = require('../tools/only_expansion.js').VALIDATOR_ONLY_TAGS;
assert([...vg.VALIDATOR_ONLY_TAGS].sort().join() === [...oeTags].sort().join(), 'tools/only_expansion.js mirrors the generator\'s VALIDATOR_ONLY_TAGS');
const ledger = vsTune.readLedger();
const tplIds = new Set(templates.map(t => t.id));
const batchIds = new Set(ledger.batches.flatMap(b => b.ids));
const strayLedger = [...batchIds, ...Object.keys(ledger.reviewed)].filter(id => !tplIds.has(id));
assert(strayLedger.length === 0, `review ledger names only existing templates${strayLedger.length ? ' -> ' + strayLedger.slice(0, 5).join(', ') : ''}`);
const unbatched = Object.keys(ledger.reviewed).filter(id => !batchIds.has(id));
assert(unbatched.length === 0, `every reviewed template belongs to a batch${unbatched.length ? ' -> ' + unbatched.slice(0, 5).join(', ') : ''}`);
const order = vsTune.reviewOrder();
const minG = (t) => (t.grammarUnitIds.length ? Math.min(...t.grammarUnitIds) : 1e9);
assert(order.length > 0 && minG(order[0]) === Math.min(...order.map(minG)) && order[0].slots.length <= order[1].slots.length,
	'review order starts with the lowest grammar unit id, shortest template first');

{ // Generation reads one shared template snapshot (no per-call deep clone): it must never mutate it, and edits must still reach it.
	const shared = vg.getVerifiedTemplatesShared(), before = JSON.stringify(shared);
	const owned = new Set(); for (let i = 0; i < 700; i++) owned.add(i);
	for (let id = 0; id < 2045; id += 37) {
		vg.generateVerifiedSentencesForUnit(id, 3, { seedOffset: id % 7 });
		vg.generateVerifiedSentencesForUnit(id, 3, { seedOffset: 3, onlyFromSet: true, allowedUnitIds: owned, queueOrder: [] });
	}
	vg.listVerifiedFitsForUnit(79, [...owned]);
	assert(vg.getVerifiedTemplatesShared() === shared && JSON.stringify(shared) === before, 'generation leaves the shared template snapshot unchanged (same array, same content)');
	const copy = vg.getAllVerifiedSentences()[0];
	copy.slots[0].tags.push('zz_mutated');
	assert(!shared[0].slots[0].tags.includes('zz_mutated'), 'getAllVerifiedSentences() returns editable copies that do not touch the shared snapshot');
	const id = shared[0].id, old = shared[0].title;
	vg.updateVerifiedSentenceTitle(id, 'zz cache test');
	assert(vg.getVerifiedTemplatesShared().find(t => t.id === id).title === 'zz cache test' && vg.getVerifiedTemplatesShared() !== shared, 'an edit rebuilds the snapshot');
	vg.resetHardcodedVerifiedSentence(id);
	assert(vg.getVerifiedTemplatesShared().find(t => t.id === id).title === old, 'resetting the edit restores the original');
}

console.log(`\nTOTAL: ${passed + failed}  PASSED: ${passed}  FAILED: ${failed}  KNOWN-BUGS(open): ${openCount}`);
if (failed > 0) process.exit(1);
