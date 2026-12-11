#!/usr/bin/env node
'use strict';
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/vs_tune.js', { okCodes: [1] }); // failed runs -> test.js report
/**
 * tools/vs_tune.js - inspect and tune Verified Sentence templates from the command line (no web UI).
 *
 * Built for an LLM agent loosening semantic tag filters one slot at a time: every edit prints the units it
 * admits or drops, each realized in the template sentence and run through the generator's validator, so
 * the agent judges real sentences instead of tag names. Edits are written into data/verified_sentences.js
 * (slot CustomTags, template Rules) and become the webapp/fc2 defaults. Run `node tools/vs_tune.js help`.
 */

const HELP = `vs_tune.js - inspect and loosen Verified Sentence slot filters without the web UI

READ
  list [--source S] [--grammar G] [--unit U] [--max-slots N]   one line per template: id, slots, sentence
  show <id> [--n N]               slots: unit, grammar, tag filters (default/custom), pool size, N sample units
  slot <id> <i> [--check] [--all] every candidate for slot i; --check realizes each one in the sentence + validates
  slot <id> <i> --check --ok      only the candidates that realize, one short line each (id, sentence)
  slot <id> <i> --open [--by-tag] every unit of the slot's POS, ignoring tags, realized; --by-tag groups the OK ones by tag
                                  (find which tag to keep, or the ids for an allow rule)
  unit <id> [<id>...]             a unit's tags, POS and English
  gen <id> [count] [--slot i] [--seed S]   random sentences (--slot i varies only slot i, like the game does)
  check <id> "<korean>"           does the string conform to the template? (slot-by-slot report)
  rules <id>                      the template's extra semantic rules
  gaps [--summary] [--class C]    documented missing mechanisms (kind "gap"); --summary counts per class
  gap-classes                     the closed list of gap classes (a gap rule must use one)
  coverage [--max-slots N]        grammar units with no template of at most N slots (default 4)
  stats [--deep]                  key=value tuning metrics; --deep (~40 s) also counts sentences that realize
                                  (compare with docs/vs_tuning_baseline.txt)
  evidence <ko> [<ko>...]         Tatoeba sentences (docs/kor_sentences.tsv) containing every given string

WRITE (all accept --dry-run; all print the admitted/dropped units realized in the sentence)
  tags <id> <i> -tag +tag ...     remove (-) / add (+) slot filter tags
  reset <id> [<i>]                slot (or every slot) back to the strict default: the original unit's tags
  rule-add <id> '<json>'          e.g. '{"slot":2,"kind":"noTags","tags":["family"]}'
                                  kinds: anyTags {tags} | noTags {tags} | deny {ids} | allow {ids} | sd {key, values}
                                  only {ids}: the pool is exactly these units + the slot's own word (deny still applies)
                                  staticStudy {ids}: same as only, for study-text locks; never queued by select.js INSERT
                                  (allow: listed units join without the slot's tags; the slot's own word is always in)
                                         gap {class, text, slot?, units?}   (see gap-classes)
  rule-rm <id> <n>                remove rule number n (from \`rules\`)
  ingest <file> --pairs --source S [--dry-run]   book Korean/English pairs (TSV: page lesson part item speaker ko en;
                                  "#" lines are comments): one template per Korean sentence; the Korean and the book's
                                  English go to the private overlay local/verified_originals.js (never the tracked file).
                                  A turn whose Korean and English have equal sentence counts is paired sentence by sentence,
                                  otherwise each sentence keeps the whole turn's English (enScope "turn"). A sentence that
                                  already exists as a template is skipped. S must be a private (course) source, e.g. ylr2u1.
                                  Book names are replaced by project names first (local/name_substitutions.json, the same
                                  map test.js Stage 5 uses); the book's spelling stays in the overlay as koBook.
                                  Make the TSV with local/ocr/bilingual.py, then proofread it against the page.
                                  SUSPECT READS stop a real run (nothing written, exit 3; --dry-run lists them): a verb form
                                  read as a non-verb (바다가 as 바 + -다가), or a verb form another verb also spells (들어:
                                  들다/듣다). Rerun with --accept <key>[,<key>] (the read is right) or --use <key>:<unitId>[,...]
                                  (read that slot as the unit; it must still realize the sentence), or fix the analyzer.
                                  Standing decisions: local/ingest_reads.json {"reads": {"<slot surface>": <unitId>}} settles a
                                  suspect whose slot is exactly that text (accept when the read matches, else use that unit).
  ingest-undo <source> [--from N] [--dry-run]   remove the source's templates (from #N on: the N in [source #N], listed before removal) and their local/ overlay
                                  entries, so a chapter can be re-ingested after an analyzer fix. Their English and reads are
                                  saved to local/ingest_undo/<source>.json; the next ingest of the same Korean restores the
                                  English and prints a NOTE where its read differs (a hand fix to redo). Locks: lock-source.
  once <source> [<source> ...]    units that appear in only one sentence of these sources and in no other template: verify
                                  each (a single-reading misread, 길이 read as "length", is never a suspect). Run per chapter.
  read-check [<source>] [--all]   list suspect reads (as above) in existing templates (all sources by default; report only);
                                  reads settled at ingest and unchanged since (local/ingest_settled.json) are only counted
  ingest <file> [--source S]      add one template per line (default source "minimal"); "# ..." lines are comments;
                                  an optional "| 52,459" suffix lists grammar unit ids the line must cover

BATCHES (ledger: data/vs_review.json)
  batch [--n 25]                  the open batch's remaining templates; opens the next batch if none is open
  batch --critical-path [--save F] open the next batch in Examples Critical Path order: templates in the order they become usable
                                  when unlocking along the path from the newest local/GameSave_*.json (or F; fresh game if none).
                                  Sentence-focused: a template is due until it is reviewed AND has an English frame; the list
                                  says what each needs (tags, english, english-check) and done refuses one without a valid frame
  batch --low-yield               open a batch of every template with a low-yield slot (pool >= 20, under 20% realize),
                                  reviewed or not; the list marks those slots with !
  batch status                    progress of the open batch + stats (deep, ~40 s) changed since the baseline
  done <id> "<note>"              mark a template of the open batch reviewed (note: what changed, or "kept")

ENGLISH FRAMES (column VERIFIED_TEMPLATE_SCHEMA.English: the natural English the game and quiz show)
  en-batch [--n 25] [--save F] [--loosened]  the next N templates with no frame (--loosened: only ones whose tag review is done),
                                  in Examples Critical Path order (from the newest
                                  local/GameSave_*.json, or F): sentence, literal gloss, every slot and whether it varies
  en-set <id> "<frame>" [--dry-run]  validate and write a frame; prints it filled for the original and for variants
  en-set --file F [--dry-run]     many frames at once from an id<TAB>frame file (vs_ prefix optional, # comments);
                                  all or nothing: any rejected line writes nothing. Use this for a whole chapter.
                                  {3} slot 3's plain gloss   {3:past} a form (base past part s ing adj | pl a the)
                                  {3|went to bed} this wording while slot 3 holds its original word, else {3}/{3:form}
                                  Every slot that varies must be a placeholder (fixed words are written out).
  en-check                        every frame valid and covering its varying slots; exit 1 if not (run by the suite)
  en-status                       how many templates have a frame (and how many of those the critical path reaches)

FIXTURES (test/golden_sentences.json; checked by test/golden_sentences_test.js without sampling)
  fixture <id> <i> <unitId> bad|ok "<reason>" [--confidence clear|unsure] [--gap-class C]
                                  "template <id> slot <i> must not (bad) / must (ok) produce this unit".
                                  Status is computed: "open" if the generator violates it today, else "fixed".
  fixtures [--unsure] [--open]    list slot fixtures; --unsure = the native-speaker review list, also written to
                                  local/native_review.txt (numbered, with context, no agent guess; share that file)
  expansions                      words select.js INSERT queued as candidates for only-list slots
                                  (local/TODO_check_sentences_for_expansion_options.json): validates each, drops the ones
                                  the validator rejects, shows the rest in their sentence
  expansions --sheet <file>       the same, written as a TSV review sheet (one realized sentence per row, a verdict column)
  expansions-apply <file> [--dry-run]  apply a filled sheet: ok -> only-add, no -> drop; blank rows stay queued
  expansion_choices               the same candidates numbered: "N sentence | English N" (numbering saved for the next step)
  expansion_choices o1 o2 x3 ...  accept (o, joins the only list) or reject (x) by number; both leave the queue; unnamed
                                  numbers stay queued. List again before the next choices (numbers change)
  only-add <id> <i> <unitId>...   add words to a slot's only list (and clear them from the queue)
  lock-source <source> [--dry-run]  study-text lock: every slot of the source's templates that is not fixed gets a staticStudy
                                  rule (its own word); old one-word only locks become staticStudy. Run after ingest.
  expansion-rm <id> <i> <unitId>  drop a queued candidate (judged unnatural)
  fixture-rm <gid>                delete a slot fixture (a mistaken one; to change it, delete and add again)
  fixtures --sync                 mark open fixtures the generator now satisfies as fixed (the suite fails until you do)
  human <gid> right|wrong ["note"] record the native speaker's verdict on an unsure fixture (wrong flips it)

TAGS: a slot's tags are ANDed (a word needs every tag). The slot's own word is always admitted. anyTags = OR within the
  rule; noTags excludes; allow {ids} admits words regardless of tags; only {ids} replaces the whole filter with a list;
  deny {ids} removes any word, the original included.

LOOSENING LOOP: see "Verified-sentence tuning" in docs/architecture.md. In short, per variable slot:
  show -> tags <id> <i> -X --dry-run -> read every OK sentence -> keep (rerun without --dry-run) or try another tag.
  The game varies ONE slot at a time with the rest fixed, so judge each slot against the fixed original context.
  No tag split works -> a rule; no rule kind can express it -> a gap rule with a class.

--vs-file <copy>: read and write a copy of data/verified_sentences.js instead (round-trip tests: test/data_tools_test.js). The copy
  must sit in data/ (its requires are relative); the generator reads it too, so validation sees the edits. Only the template
  file moves: commands that write data/vs_review.json, test/golden_sentences.json or local/ still write the real ones.

EXAMPLES (a bad sentence from a verified template: find the slot, then tighten it)
  node tools/vs_tune.js gen vs_34 10 --slot 3                # what slot 3 produces when it varies alone (as the game does)
  node tools/vs_tune.js slot vs_34 3 --check --ok           # every word that fits slot 3, realized in the sentence
  node tools/vs_tune.js rule-add vs_34 '{"slot":3,"kind":"only","ids":[1751]}'   # lock the slot (prints pool before -> after)
  node tools/vs_tune.js fixture vs_34 3 2087 bad "속초 is east of Seoul"        # a slot fixture so it never comes back
`;

/** Help for `vs_tune.js <cmd> --help`: that subcommand's lines of HELP (its usage line and the indented lines under it). */
function subcommandHelp(cmd) {
	if (!cmd || cmd.startsWith('-') || cmd.toLowerCase() === 'help') return HELP;
	const lines = HELP.split('\n'), out = [];
	for (let i = 0; i < lines.length; i++) {
		if (!lines[i].startsWith('  ' + cmd + ' ') && lines[i] !== '  ' + cmd) continue;
		out.push(lines[i]);
		while (i + 1 < lines.length && /^ {4,}/.test(lines[i + 1]) && !/^ {2}\S/.test(lines[i + 1])) out.push(lines[++i]);
	}
	return out.length ? out.join('\n') : HELP;
}
if (require.main === module) require('./cli_help.js').exitWithHelp(() => subcommandHelp(process.argv[2]), { noArgs: true });   // before the heavy requires; not when required as a library (tests)

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const REAL_VS_PATH = path.join(ROOT, 'data', 'verified_sentences.js');
const VS_PATH = vsFileOption() || REAL_VS_PATH;
const { K } = require('../data/constants.js');
const { KR_EN_languageUnits: UNITS, DATA_SCHEMA: D } = require('../data/data.js');
const vg = require('../korean/generation/verified_sentence_generator.js');

/** --vs-file <copy> (CLI only): every require of data/verified_sentences.js, the generator's included, resolves to the copy. Runs before
 * the generator is required, so its first load already reads the copy. */
function vsFileOption() {
	if (require.main !== module) return null;
	const at = process.argv.findIndex(a => a === '--vs-file' || a.startsWith('--vs-file='));
	if (at < 0) return null;
	const val = process.argv[at].includes('=') ? process.argv[at].split('=')[1] : process.argv[at + 1];
	if (!val) throw new Error('--vs-file needs a path');
	const copy = path.resolve(val);
	if (!fs.existsSync(copy)) throw new Error(`--vs-file ${copy}: no such file`);
	if (copy !== REAL_VS_PATH) {
		const Module = require('module');
		const resolve = Module._resolveFilename;
		Module._resolveFilename = function (...args) { const f = resolve.apply(this, args); return f === REAL_VS_PATH ? copy : f; };
	}
	return copy;
}


// ---------------------------------------------------------------- gap classes (closed list)
// A gap rule documents a mechanism the generator lacks. The class lets the implementing agent count which
// mechanism blocks the most templates. Add a class here (with a test-visible description) only when none fits:
// "other" is counted and reported, so a growing "other" count is the signal to split it.
const GAP_CLASSES = {
	'tense-time': 'a time word (어제, 내일, 지금, ...) disagrees with the predicate tense, e.g. 내일 ... 잤어요',
	'cross-slot': 'the right set for slot i depends on the word in another slot (verb-object fit, place-verb fit) and the original context cannot fix it',
	'honorific': 'subject honorific or speech-level agreement (-(으)시-, 드리다/주다, 께서) with the person in another slot',
	'counter': 'number system or counter word agreement (한 개 / 일 분, native vs Sino-Korean)',
	'predicate-class': 'grammar valid only for some predicate classes (adjective vs action verb, -고 있다, imperatives, -(으)러)',
	'particle-choice': 'the particle must change with the new word (에 vs 에서, 한테 vs 에게 for animacy) and the template keeps the old one',
	'data-tag': 'not a mechanism: the right words exist but lack (or wrongly carry) a SemanticTag in data.js; list them in "units"',
	'validator-reject': 'an existing validator rejects a natural sentence with the NEW word (errors the original also raises are already waived); name the error code',
	'morphology': 'the validator accepts a malformed conjugation (받가지고, 사으라고, 찾실): the conjugator is wrong for that stem + ending',
	'english': 'the Korean is fine but the generated English is wrong',
	'template-error': 'the template itself was extracted wrongly (wrong unit, grammar or locking)',
	'other': 'none of the above; the text must say what mechanism is missing'
};

function validateRule(rule) {
	if (!rule || typeof rule !== 'object') return 'a rule must be a JSON object';
	if (!RULE_KINDS.includes(rule.kind)) return `unknown kind "${rule.kind}" (known: ${RULE_KINDS.join(', ')})`;
	if (rule.kind === 'gap') {
		if (!GAP_CLASSES[rule.class]) return `a gap rule needs "class", one of: ${Object.keys(GAP_CLASSES).join(', ')} (see \`gap-classes\`)`;
		if (!rule.text || String(rule.text).length < 10) return 'a gap rule needs "text" (one sentence: what goes wrong and with which words)';
		if (rule.slot !== undefined && typeof rule.slot !== 'number') return 'gap "slot" must be a number when given';
		if (rule.units !== undefined && !(Array.isArray(rule.units) && rule.units.every(Number.isInteger))) return 'gap "units" must be an array of unit ids';
		if (rule.class === 'data-tag' && !(rule.units && rule.units.length)) return 'a data-tag gap must list the affected unit ids in "units"';
		return null;
	}
	if (typeof rule.slot !== 'number') return 'slot rules need a numeric "slot"';
	if ((rule.kind === 'anyTags' || rule.kind === 'noTags') && !(Array.isArray(rule.tags) && rule.tags.length)) return `${rule.kind} needs a non-empty "tags" array`;
	if (['deny', 'allow', 'only', 'staticStudy'].includes(rule.kind) && !(Array.isArray(rule.ids) && rule.ids.length && rule.ids.every(Number.isInteger))) return `${rule.kind} needs a non-empty "ids" array of unit ids`;
	if (rule.kind === 'sd' && !(rule.key && Array.isArray(rule.values))) return 'sd needs "key" and a "values" array';
	return null;
}

// ---------------------------------------------------------------- unit helpers
const U = (id) => UNITS[id];
const unitTags = (u) => {
	const t = u && u[D.SemanticTags];
	return (t instanceof Set ? Array.from(t) : (Array.isArray(t) ? t : [])).filter(Boolean);
};
const fmtUnit = (u) => u ? `${u[D.Korean]}(${u[D.Id]}) ${String(u[D.English] || '').slice(0, 28)}` : '?';
const shortUnit = (u) => u ? `${u[D.Korean]}(${u[D.Id]})` : '?';

// ---------------------------------------------------------------- raw-text editing of verified_sentences.js
// Edits replace one element of one row in place, so diffs stay one line and K.* constants survive.
function readSrc() { return fs.readFileSync(VS_PATH, 'utf8'); }

function matchClose(src, start) {
	let depth = 0;
	let inStr = false;
	for (let i = start; i < src.length; i++) {
		const c = src[i];
		if (inStr) {
			if (c === '\\') i++;
			else if (c === '"') inStr = false;
			continue;
		}
		if (c === '"') inStr = true;
		else if (c === '[' || c === '{') depth++;
		else if (c === ']' || c === '}') { depth--; if (depth === 0) return i; }
	}
	throw new Error('unbalanced brackets at ' + start);
}

// Top-level element spans of the array literal src[start..end] (start '[' and end ']').
function splitTop(src, start, end) {
	const spans = [];
	let depth = 0;
	let inStr = false;
	let elStart = start + 1;
	for (let i = start + 1; i < end; i++) {
		const c = src[i];
		if (inStr) {
			if (c === '\\') i++;
			else if (c === '"') inStr = false;
			continue;
		}
		if (c === '"') inStr = true;
		else if (c === '[' || c === '{') depth++;
		else if (c === ']' || c === '}') depth--;
		else if (c === ',' && depth === 0) { spans.push([elStart, i]); elStart = i + 1; }
	}
	if (src.slice(elStart, end).trim()) spans.push([elStart, end]);
	return spans.map(([s, e]) => {
		while (/\s/.test(src[s])) s++;
		while (e > s && /\s/.test(src[e - 1])) e--;
		return { s, e };
	});
}

function locateRow(src, id) {
	const marker = `\n\t[${JSON.stringify(id)},`;
	const at = src.indexOf(marker);
	if (at < 0) throw new Error(`template ${id} not found in verified_sentences.js`);
	const start = at + 2;
	return { start, end: matchClose(src, start) };
}

function writeSrc(src) {
	fs.writeFileSync(VS_PATH, src, 'utf8');
	delete require.cache[require.resolve('../data/verified_sentences.js')];
	vg.resetHardcodedVerifiedCache();
}

function editSlotTags(src, id, slotIdx, tagsOrNull) {
	const row = locateRow(src, id);
	const els = splitTop(src, row.start, row.end);
	const slotsEl = els[5];
	const slots = splitTop(src, slotsEl.s, slotsEl.e - 1);
	const slot = slots[slotIdx];
	if (!slot) throw new Error(`slot ${slotIdx} out of range`);
	const fields = splitTop(src, slot.s, slot.e - 1);
	const f = fields[7];
	const text = tagsOrNull === null ? 'null' : JSON.stringify(tagsOrNull);
	return src.slice(0, f.s) + text + src.slice(f.e);
}
const rawSetSlotTags = (id, slotIdx, tagsOrNull) => writeSrc(editSlotTags(readSrc(), id, slotIdx, tagsOrNull));

function editRules(src, id, rules) {
	const row = locateRow(src, id);
	const els = splitTop(src, row.start, row.end);
	const text = JSON.stringify(rules);
	if (els[6] && !rules.length && els[7]) return src.slice(0, els[6].s) + 'null' + src.slice(els[6].e);   // keep the English frame at index 7
	if (els[6]) return rules.length ? src.slice(0, els[6].s) + text + src.slice(els[6].e) : src.slice(0, els[5].e) + src.slice(els[6].e);
	return rules.length ? src.slice(0, els[5].e) + ',' + text + src.slice(els[5].e) : src;
}
const rawSetRules = (id, rules) => writeSrc(editRules(readSrc(), id, rules));

// ---------------------------------------------------------------- template helpers
function getTpl(id) {
	const t = vg.getVerifiedSentenceById(id);
	if (!t) throw new Error(`template ${id} not found`);
	return t;
}
const isLocked = (slot) => Boolean(slot.inflection && (slot.inflection.stemForm === K.FIXED_GRAMMAR || slot.inflection.stemForm === 'exact'));
const defaultTags = (slot) => {
	if (typeof slot.originalUnitId === 'number' && U(slot.originalUnitId)) return vg.defaultSlotTags(U(slot.originalUnitId));
	return [];
};
function rawCustomTags(id, slotIdx) {
	const { VERIFIED_SENTENCES } = require('../data/verified_sentences.js');
	const row = VERIFIED_SENTENCES.find(r => r[0] === id);
	const ct = row && row[5][slotIdx] && row[5][slotIdx][7];
	return Array.isArray(ct) ? ct : null;
}
const sentenceOf = (t) => (t.originalKo || t.slots.map(s => s.originalSurface + (s.trailingPunct || '')).join(' ') + (t.punctuation || ''));

function realizeWith(tpl, slotIdx, unitId) {
	const res = vg.generateSentenceFromTemplate(tpl, {
		targetUnitId: unitId, targetSlotIndex: slotIdx, varyMode: 'selected', unlockedSlots: [slotIdx]
	});
	if (res && res.ok) {
		const chosen = res.slotChoices && res.slotChoices[slotIdx];
		const landed = chosen && (chosen.chosenUnitId === unitId || (chosen.chosenUnit && chosen.chosenUnit[D.Id] === unitId));
		return { ok: landed !== false, ko: res.ko, en: res.enNatural || res.en || '', note: landed === false ? 'unit did not land in slot' : '' };
	}
	const err = res && res.validation && res.validation.errors && res.validation.errors[0];
	return { ok: false, ko: '', en: '', note: err ? `${err.code || ''} ${err.message || ''}`.trim() : (res && res.message) || 'failed' };
}

function printRealized(tpl, slotIdx, units, limit) {
	let okN = 0;
	let badN = 0;
	const shown = limit > 0 ? units.slice(0, limit) : units;
	for (const u of shown) {
		const r = realizeWith(tpl, slotIdx, u[D.Id]);
		if (r.ok) { okN++; console.log(`    OK   ${shortUnit(u).padEnd(14)} ${r.ko}   | ${r.en}`); }
		else { badN++; console.log(`    REJ  ${shortUnit(u).padEnd(14)} ${r.note}`); }
	}
	if (shown.length < units.length) console.log(`    ... ${units.length - shown.length} more (--all)`);
	return { okN, badN };
}

function withSlotTags(tpl, slotIdx, tags) {
	const copy = JSON.parse(JSON.stringify(tpl));
	copy.slots[slotIdx].tags = tags;
	return copy;
}
function withRules(tpl, rules) {
	const copy = JSON.parse(JSON.stringify(tpl));
	copy.rules = rules;
	copy.slots.forEach((s, i) => { s.rules = rules.filter(r => r.slot === i); });
	return copy;
}
const poolIds = (slot) => vg.getSlotCandidates(slot).candidates.map(u => u[D.Id]);

function printDelta(beforeTpl, afterTpl, slotIdx, flags) {
	const before = new Set(poolIds(beforeTpl.slots[slotIdx]));
	const afterList = poolIds(afterTpl.slots[slotIdx]);
	const after = new Set(afterList);
	const added = afterList.filter(x => !before.has(x)).map(U);
	const dropped = [...before].filter(x => !after.has(x)).map(U);
	console.log(`  slot ${slotIdx}: pool ${before.size} -> ${after.size}  (+${added.length} admitted, -${dropped.length} dropped)`);
	if (isLocked(afterTpl.slots[slotIdx])) console.log('  NOTE: slot is LOCKED (stemForm exact/fixed): it never varies, so its filters have no effect.');
	if (added.length) {
		console.log('  admitted (realized with the rest of the sentence fixed):');
		const r = printRealized(afterTpl, slotIdx, added, flags.all ? 0 : 40);
		console.log(`  -> ${r.okN} OK, ${r.badN} rejected by the existing validator`);
	}
	if (dropped.length) console.log('  dropped: ' + dropped.slice(0, flags.all ? dropped.length : 30).map(shortUnit).join(' ') + (dropped.length > 30 && !flags.all ? ` ... ${dropped.length - 30} more (--all)` : ''));
}

// ---------------------------------------------------------------- commands
function cmdList(flags) {
	const all = vg.getAllVerifiedSentences();
	let rows = all;
	if (flags.source) rows = rows.filter(t => t.source === flags.source);
	if (flags.grammar) rows = rows.filter(t => t.grammarUnitIds.includes(Number(flags.grammar)));
	if (flags.unit) rows = rows.filter(t => t.slots.some(s => s.originalUnitId === Number(flags.unit)));
	if (flags['max-slots']) rows = rows.filter(t => t.slots.length <= Number(flags['max-slots']));
	for (const t of rows) {
		const nRules = (t.rules || []).length;
		console.log(`${t.id.padEnd(16)} ${String(t.slots.length).padStart(2)} slots${nRules ? ` ${nRules}r` : ''}  ${sentenceOf(t)}`);
	}
	console.log(`(${rows.length} of ${all.length} templates)`);
}

function cmdShow(id, flags) {
	const t = getTpl(id);
	const n = Number(flags.n || 10);
	console.log(`${t.id}  [${t.source}]  ${sentenceOf(t)}`);
	console.log(`grammar units: ${t.grammarUnitIds.map(g => shortUnit(U(g))).join(' ')}`);
	if (t.english) console.log(`english frame: ${t.english}`);
	const priv = require('../korean/generation/verified_originals.js').getVerifiedOriginals()[t.id];
	if (priv && priv.en) console.log(`book english (private, per ${priv.enScope || 'sentence'}): ${priv.en}${priv.ref ? '   [' + priv.ref + ']' : ''}`);
	t.slots.forEach((s, i) => {
		const pool = vg.getSlotCandidates(s);
		const custom = rawCustomTags(id, i);
		const def = defaultTags(s);
		let tagNote = 'default';
		if (custom) {
			const rm = def.filter(x => !custom.includes(x));
			const add = custom.filter(x => !def.includes(x));
			tagNote = `custom${rm.length ? ' -' + rm.join(' -') : ''}${add.length ? ' +' + add.join(' +') : ''}`;
		}
		const g = (s.grammar || []).map(x => `${x.text}(${x.unitId})`).join(' ');
		console.log(`[${i}] ${s.originalSurface}  ${s.pos}  ${fmtUnit(U(s.originalUnitId))}${g ? '  grammar: ' + g : ''}`);
		console.log(`    form ${s.category}/${s.inflection.stemForm}${isLocked(s) ? '  LOCKED' : ''}  tags[${tagNote}]: ${s.tags.join(', ') || '(none)'}`);
		(s.rules || []).forEach(r => console.log(`    rule: ${JSON.stringify(r)}`));
		if (!isLocked(s)) {
			// Pool membership is only the tag filter; the validator rejects some. Show the ones that realize.
			const probe = pool.candidates.slice(0, 60);
			const okUnits = probe.filter(u => realizeWith(t, i, u[D.Id]).ok);
			const sample = okUnits.slice(0, n).map(shortUnit).join(' ');
			const of = probe.length < pool.count ? ` of the first ${probe.length}` : '';
			console.log(`    pool ${pool.count}, ${okUnits.length}${of} realize: ${sample}${okUnits.length > n ? ' ...' : ''}`);
		}
	});
	const tplRules = (t.rules || []).filter(r => typeof r.slot !== 'number');
	tplRules.forEach(r => console.log(`rule: ${JSON.stringify(r)}`));
}

function cmdSlot(id, i, flags) {
	const t = getTpl(id);
	const s = t.slots[i];
	if (!s) throw new Error('no such slot');
	if (flags.open) return cmdSlotOpen(t, i, flags);
	const pool = vg.getSlotCandidates(s).candidates;
	console.log(`${t.id} slot ${i} (${s.originalSurface}, ${s.pos}) tags: ${s.tags.join(', ') || '(none)'}  pool ${pool.length}${isLocked(s) ? '  LOCKED' : ''}`);
	if (flags.check && flags.ok) {
		for (const u of pool) { const r = realizeWith(t, i, u[D.Id]); if (r.ok) console.log(`  ${u[D.Id]} ${r.ko}`); }
		return;
	}
	if (flags.check) printRealized(t, i, pool, flags.all ? 0 : 60);
	else (flags.all ? pool : pool.slice(0, 200)).forEach(u => console.log('  ' + fmtUnit(u)));
}

// Every unit of the slot's POS realized with the slot's tags removed: what the validator alone allows.
function cmdSlotOpen(t, i, flags) {
	const open = withSlotTags(t, i, []);
	open.slots[i].rules = [];
	const pool = vg.getSlotCandidates(open.slots[i]).candidates;
	const ok = pool.filter(u => realizeWith(open, i, u[D.Id]).ok);
	const cur = new Set(poolIds(t.slots[i]));
	console.log(`${t.id} slot ${i}: ${ok.length} of ${pool.length} ${t.slots[i].pos} units realize without tag filters (* = in the current pool)`);
	if (!flags['by-tag']) {
		(flags.all ? ok : ok.slice(0, 80)).forEach(u => console.log(`  ${cur.has(u[D.Id]) ? '*' : ' '} ${fmtUnit(u)}`));
		if (!flags.all && ok.length > 80) console.log(`  ... ${ok.length - 80} more (--all)`);
		return;
	}
	const by = {};
	for (const u of ok) for (const tag of unitTags(u)) (by[tag] = by[tag] || []).push(u);
	Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, flags.all ? 999 : 25)
		.forEach(([tag, us]) => console.log(`  ${tag.padEnd(24)} ${String(us.length).padStart(3)}  ${us.slice(0, 10).map(u => (cur.has(u[D.Id]) ? '*' : '') + u[D.Korean]).join(' ')}`));
}

function cmdUnit(ids) {
	for (const x of ids) {
		const u = U(Number(x));
		console.log(u ? `${fmtUnit(u)}  [${u[D.PartofSpeech]}]  tags: ${unitTags(u).join(', ')}` : `no unit ${x}`);
	}
}

function cmdGen(id, count, flags) {
	const t = getTpl(id);
	const opts = flags.slot !== undefined ? { varyMode: 'selected', unlockedSlots: [Number(flags.slot)] } : { varyMode: 'all' };
	const base = Number(flags.seed || Date.now() % 100000);
	let shown = 0;
	const seen = new Set();
	for (let k = 0; k < count * 6 && shown < count; k++) {
		const r = vg.generateSentenceFromTemplate(t, { ...opts, seedOffset: base + k * 17, variationIndex: k });
		if (r && r.ok && seen.has(r.ko)) continue;
		if (r && r.ok) { shown++; seen.add(r.ko); console.log(`  ${r.ko}   | ${r.enNatural || r.en}`); }
		else if (k === 0) console.log('  FAILED: ' + ((r && r.message) || '?'));
	}
	console.log(`(seed ${base})`);
}

function cmdCheck(id, text) {
	const t = getTpl(id);
	const analyzer = require('../korean/analyzer/index.js');
	const analyzed = analyzer.analyzeSentence(text, 1, analyzer.getIndex());
	const x = vg.extractVerifiedSentenceTemplate(analyzed, 'check', null, 1);
	if (!x) {
		const bad = (analyzed.tokens || []).filter(tk => !tk || tk.category === 'unknown' || (tk.lexical && tk.lexical.missing) || (tk.grammar || []).some(g => g.missing));
		console.log(`DOES NOT CONFORM: the string does not analyze into a valid template${bad.length ? ' (unrecognized: ' + bad.map(b => b.surface || b.text || '?').join(' ') + ')' : ' (validator rejected it)'}`);
		return false;
	}
	const problems = [];
	if (x.slots.length !== t.slots.length) problems.push(`slot count ${x.slots.length} != ${t.slots.length}`);
	const units = UNITS;
	for (let i = 0; i < Math.min(x.slots.length, t.slots.length); i++) {
		const a = t.slots[i];
		const b = x.slots[i];
		const ga = (a.grammar || []).map(g => g.unitId).sort().join(',');
		const gb = (b.grammar || []).map(g => g.unitId).sort().join(',');
		if (ga !== gb) problems.push(`[${i}] grammar ${gb || '-'} != template ${ga || '-'}`);
		const u = units[b.originalUnitId];
		if (isLocked(a)) {
			if (b.originalSurface !== a.originalSurface) problems.push(`[${i}] locked slot needs "${a.originalSurface}", got "${b.originalSurface}"`);
		} else if (b.originalUnitId !== a.originalUnitId) {
			// The analyzer picks one homonym; the string conforms if any same-spelling, same-POS unit fits the slot.
			const ctx = vg.buildSlotMatchContext(a, units);
			const homonyms = units.filter(h => h && h[D.Korean] === (u && u[D.Korean]) && h[D.PartofSpeech] === a.pos);
			const fit = homonyms.find(h => h[D.Id] === a.originalUnitId || vg.isUnitEligibleForSlot(h, a, ctx));
			if (fit) continue;
			problems.push(`[${i}] ${shortUnit(u)} is not in the slot pool (tags ${a.tags.join(',') || '-'})`);
		}
	}
	console.log(problems.length ? 'DOES NOT CONFORM:\n  ' + problems.join('\n  ') : `CONFORMS to ${id}`);
	return problems.length === 0;
}

function cmdTags(id, i, ops, flags) {
	const before = getTpl(id);
	const s = before.slots[i];
	if (!s) throw new Error('no such slot');
	let tags = [...s.tags];
	for (const op of ops) {
		const tag = op.slice(1);
		if (op[0] === '-') { if (!tags.includes(tag)) throw new Error(`slot ${i} has no tag "${tag}" (has: ${tags.join(', ')})`); tags = tags.filter(x => x !== tag); }
		else if (op[0] === '+') { if (!tags.includes(tag)) tags.push(tag); }
		else throw new Error(`tag op must start with - or +: ${op}`);
	}
	const after = withSlotTags(before, i, tags);
	printDelta(before, after, i, flags);
	if (flags['dry-run']) { console.log('  (dry run: nothing written)'); return; }
	const def = defaultTags(s);
	const same = tags.length === def.length && tags.every(x => def.includes(x));
	rawSetSlotTags(id, i, same ? null : tags);
	console.log(`  written: ${id}[${i}] tags = ${same ? 'default' : JSON.stringify(tags)}`);
}

function cmdReset(id, i, flags) {
	const before = getTpl(id);
	const idxs = i === undefined ? before.slots.map((_, k) => k) : [i];
	for (const k of idxs) {
		const after = withSlotTags(before, k, defaultTags(before.slots[k]));
		if (poolIds(after.slots[k]).join() === poolIds(before.slots[k]).join() && !rawCustomTags(id, k)) continue;
		printDelta(before, after, k, flags);
		if (!flags['dry-run']) rawSetSlotTags(id, k, null);
	}
	console.log(flags['dry-run'] ? '  (dry run: nothing written)' : `  ${id}: reset ${i === undefined ? 'all slots' : 'slot ' + i} to default tags`);
}

const RULE_KINDS = ['anyTags', 'noTags', 'deny', 'allow', 'only', 'staticStudy', 'sd', 'gap'];
function cmdRules(id) {
	const t = getTpl(id);
	if (!t.rules.length) { console.log(`${id}: no rules`); return; }
	t.rules.forEach((r, k) => { const e = validateRule(r); console.log(`${k}: ${JSON.stringify(r)}${e ? '   <- INVALID: ' + e : ''}`); });
}

function cmdRuleAdd(id, json, flags) {
	let rule;
	try { rule = JSON.parse(json); } catch (e) { throw new Error('rule must be JSON: ' + e.message); }
	const err = validateRule(rule);
	if (err) throw new Error(err + '. To document a mechanism that does not exist yet: {"kind":"gap","class":"<gap-classes>","slot":i,"text":"..."}');
	const before = getTpl(id);
	if (typeof rule.slot === 'number' && !before.slots[rule.slot]) throw new Error(`slot ${rule.slot} out of range (template has ${before.slots.length})`);
	if (rule.kind !== 'gap' && isLocked(before.slots[rule.slot])) throw new Error(`slot ${rule.slot} is LOCKED (stemForm exact/fixed): it never varies, so a ${rule.kind} rule has no effect`);
	const dup = before.rules.find(r => JSON.stringify(r) === JSON.stringify(rule));
	if (dup) throw new Error('the template already has this exact rule');
	const rules = [...before.rules, rule];
	if (typeof rule.slot === 'number' && rule.kind !== 'gap') {
		const after = withRules(before, rules);
		printDelta(before, after, rule.slot, flags);
		const orig = U(before.slots[rule.slot].originalUnitId);
		if (orig && !vg.slotRulesAllow(orig, after.slots[rule.slot])) console.log(`  WARNING: the rule excludes the template's own unit ${shortUnit(orig)}`);
	}
	if (flags['dry-run']) { console.log('  (dry run: nothing written)'); return; }
	rawSetRules(id, rules);
	console.log(`  written: ${id} rule ${rules.length - 1} = ${JSON.stringify(rule)}`);
}

function cmdRuleRm(id, n, flags) {
	const before = getTpl(id);
	const rule = before.rules[n];
	if (!rule) throw new Error(`no rule ${n}`);
	const rules = before.rules.filter((_, k) => k !== n);
	if (typeof rule.slot === 'number' && rule.kind !== 'gap') printDelta(before, withRules(before, rules), rule.slot, flags);
	if (flags['dry-run']) { console.log('  (dry run: nothing written)'); return; }
	rawSetRules(id, rules);
	console.log(`  removed: ${JSON.stringify(rule)}`);
}

function allGaps() {
	const out = [];
	for (const t of vg.getAllVerifiedSentences()) {
		(t.rules || []).forEach((r, k) => { if (r.kind === 'gap' || !RULE_KINDS.includes(r.kind)) out.push({ t, k, r }); });
	}
	return out;
}

function cmdGaps(flags) {
	const gaps = allGaps();
	if (flags.summary) {
		const by = {};
		for (const { t, r } of gaps) {
			const c = r.kind === 'gap' ? (GAP_CLASSES[r.class] ? r.class : `INVALID(${r.class})`) : `UNKNOWN-KIND(${r.kind})`;
			(by[c] = by[c] || new Set()).add(t.id);
		}
		Object.entries(by).sort((a, b) => b[1].size - a[1].size)
			.forEach(([c, ids]) => console.log(`${String(ids.size).padStart(4)} templates  ${c}`));
		console.log(`(${gaps.length} gap rules)`);
		return;
	}
	let n = 0;
	for (const { t, k, r } of gaps) {
		if (flags.class && r.class !== flags.class) continue;
		n++;
		const head = `${t.id} rule ${k}${typeof r.slot === 'number' ? ' slot ' + r.slot : ''}`;
		console.log(r.kind === 'gap'
			? `${head} [${r.class || 'NO CLASS'}]: ${r.text}${r.units ? '  units ' + r.units.map(x => shortUnit(U(x))).join(' ') : ''}`
			: `${head}: UNKNOWN KIND ${JSON.stringify(r)}`);
		console.log(`    ${sentenceOf(t)}`);
	}
	console.log(`(${n} gaps)`);
}

function cmdGapClasses() {
	for (const [c, d] of Object.entries(GAP_CLASSES)) console.log(`${c.padEnd(16)} ${d}`);
}

function cmdCoverage(flags) {
	const max = Number(flags['max-slots'] || 4);
	const best = new Map();
	for (const t of vg.getAllVerifiedSentences()) for (const g of t.grammarUnitIds) best.set(g, Math.min(best.get(g) || 99, t.slots.length));
	const gram = UNITS.filter(u => u[D.PartofSpeech] === K.POS_GRAMMAR);
	const missing = gram.filter(u => !(best.get(u[D.Id]) <= max));
	missing.forEach(u => console.log(`${String(u[D.Id]).padStart(5)} ${u[D.Korean]}  shortest: ${best.has(u[D.Id]) ? best.get(u[D.Id]) + ' slots' : 'none'}  | ${String(u[D.English]).slice(0, 50)}`));
	console.log(`(${missing.length} of ${gram.length} grammar units lack a template of <= ${max} slots)`);
}

// ---------------------------------------------------------------- batches (review ledger)
const LEDGER_PATH = path.join(ROOT, 'data', 'vs_review.json');
const BASELINE_PATH = path.join(ROOT, 'docs', 'vs_tuning_baseline.txt');
const PER_UNIT_PER_PASS = 6;
const today = () => new Date().toISOString().slice(0, 10);

function readLedger() {
	if (!fs.existsSync(LEDGER_PATH)) return { batches: [], reviewed: {} };
	const j = JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));
	return { batches: j.batches || [], reviewed: j.reviewed || {} };
}
function writeLedger(l) { fs.writeFileSync(LEDGER_PATH, JSON.stringify(l, null, '\t') + '\n'); }

const variableSlots = (t) => t.slots.map((s, i) => i).filter(i => !isLocked(t.slots[i]));
/** Tag review still due: not reviewed and something can vary (a template with every slot locked has nothing to tune). */
const needsTags = (t, l) => !l.reviewed[t.id] && variableSlots(t).length > 0;

/**
 * Review order: templates grouped by their lowest grammar unit id (SUOBI00/01 first). Within a unit the
 * shortest come first, because the game uses a unit's shortest templates first. Each pass takes at most
 * PER_UNIT_PER_PASS templates per unit, so early units do not swallow every batch (은/는 has 126 templates).
 * Templates with no variable slot are skipped: there is nothing to tune.
 */
function reviewOrder() {
	const tpls = vg.getAllVerifiedSentences().filter(t => variableSlots(t).length > 0);
	const groupOf = (t) => (t.grammarUnitIds.length ? Math.min(...t.grammarUnitIds) : 1e9);
	const groups = new Map();
	for (const t of tpls) { const g = groupOf(t); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
	const keyed = [];
	for (const [g, list] of groups) {
		list.sort((a, b) => a.slots.length - b.slots.length || a.id.localeCompare(b.id, 'en', { numeric: true }));
		list.forEach((t, rank) => keyed.push({ t, pass: Math.floor(rank / PER_UNIT_PER_PASS), g }));
	}
	keyed.sort((a, b) => a.pass - b.pass || a.g - b.g || a.t.slots.length - b.t.slots.length || a.t.id.localeCompare(b.t.id, 'en', { numeric: true }));
	return keyed.map(k => k.t);
}

/** Templates in the order they become usable along the Examples Critical Path from a save's unlocks (fresh game without a save). */
function criticalPathOrder(saveFile, everyTemplate = false) {
	const fs = require('fs'), path = require('path'), sim = require('./fc2_sim.js');
	const dir = path.join(__dirname, '..', 'local');
	const file = saveFile || (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^GameSave_.*\.json$/.test(f)).sort().map(f => path.join(dir, f)).pop() : null);
	const s = sim.createSim({ seed: 1 });
	if (file) sim.loadInto(s, fs.readFileSync(file, 'utf8')); else { s.addCustomNames(); s.core.newGame(false); s.core.ensureCoreUnlocked(); }
	const p = vg.examplesCriticalPath(s.core.g.owned, s.core.pullCandidates().map(c => c.id), 5000);
	console.log(`critical path from ${file ? path.basename(file) : 'a fresh game'}: ${p.before} usable now, ${p.after} after ${p.ids.length} unlocks`);
	const byId = new Map(vg.getAllVerifiedSentences().map(t => [t.id, t]));
	const seen = new Set(), out = [];
	for (const c of p.completed) { const t = byId.get(c.id); if (t && !seen.has(t.id)) { seen.add(t.id); out.push(t); } }
	for (const t of reviewOrder()) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }   // never completable: last, in the old order
	return everyTemplate ? out : out.filter(t => variableSlots(t).length > 0);
}

function lowYieldSlots(t) {
	return variableSlots(t).filter(i => {
		const pool = vg.getSlotCandidates(t.slots[i]).candidates;
		if (pool.length < 20) return false;
		return pool.filter(u => realizeWith(t, i, u[D.Id]).ok).length < pool.length * 0.2;
	});
}

function openBatch(l) {
	const b = l.batches[l.batches.length - 1];
	return b && b.ids.some(id => !(l.reviewed[id] && l.reviewed[id].batch === b.n)) ? b : null;
}

function printBatch(b, l) {
	const left = b.ids.filter(id => !(l.reviewed[id] && l.reviewed[id].batch === b.n));
	console.log(`batch ${b.n} (opened ${b.opened}): ${b.ids.length - left.length}/${b.ids.length} reviewed   (pools = variable slot:pool size)`);
	for (const id of left) {
		const t = vg.getVerifiedSentenceById(id);
		if (!t) { console.log(`  ${id}  (MISSING TEMPLATE)`); continue; }
		const g = U(Math.min(...t.grammarUnitIds));
		const ly = b.lowYield ? new Set(lowYieldSlots(t)) : new Set();
		const pools = variableSlots(t).map(i => `${i}:${vg.getSlotCandidates(t.slots[i]).count}${ly.has(i) ? '!' : ''}`).join(' ');
		const needs = b.english ? `  needs ${[needsTags(t, l) ? 'tags' : '', t.english ? 'english-check' : 'english'].filter(Boolean).join('+')}` : '';
		console.log(`  ${id.padEnd(16)} pools ${(pools || '-').padEnd(14)} [${g ? g[D.Korean] : '-'}]  ${sentenceOf(t)}${needs}`);
	}
	if (!left.length) console.log('  complete: run `batch status`, then hand off (see docs/architecture.md, "Verified-sentence tuning")');
}

// ]vs_batch.txt (tools/flags.js): an open batch blocks commits; `done` writes progress milestones; the last `done` removes it.
const BATCH_FLAG = ']vs_batch.txt';
function batchFlag(b, l, milestone = null) {
	const Flags = require('./flags.js');
	const done = b.ids.filter(id => l.reviewed[id] && l.reviewed[id].batch === b.n).length;
	if (done >= b.ids.length) { Flags.removeFlag(ROOT, BATCH_FLAG); return; }
	Flags.writeFlag(ROOT, BATCH_FLAG, {
		head: `blocks commits: verified-sentence batch ${b.n} is open (${done}/${b.ids.length} reviewed). Continue: node tools/vs_tune.js batch (docs/architecture.md, "Verified-sentence tuning"); \`done\` on the last template removes this file.`,
		action: 'vs_batch', args: { batch: b.n },
		details: [`opened ${b.opened}${b.order ? `, order: ${b.order}` : ''}${b.lowYield ? ', low-yield slots' : ''}`,
			`left: ${b.ids.filter(id => !(l.reviewed[id] && l.reviewed[id].batch === b.n)).join(' ')}`],
		milestone,
	});
}

function cmdBatch(sub, flags) {
	const l = readLedger();
	if (sub === 'status') return cmdBatchStatus(l);
	const open = openBatch(l);
	if (open) {
		if (!flags['dry-run'] && !require('./flags.js').readFlags(ROOT).some(f => f.file === BATCH_FLAG)) batchFlag(open, l, `batch ${open.n} resumed (flag was missing)`);
		printBatch(open, l);
		return;
	}
	const n = Number(flags.n || 25);
	const inBatch = new Set(l.batches.flatMap(b => b.ids));
	const ids = flags['low-yield']
		? vg.getAllVerifiedSentences().filter(t => lowYieldSlots(t).length > 0).map(t => t.id)
		: flags['critical-path']
			// Sentence-focused: a template is due until it is both reviewed (tags) and has an English frame, so either part can come first.
			? criticalPathOrder(flags.save, true).filter(t => needsTags(t, l) || !t.english).slice(0, n).map(t => t.id)
			: reviewOrder().filter(t => !l.reviewed[t.id] && !inBatch.has(t.id)).slice(0, n).map(t => t.id);
	if (!ids.length) { console.log(flags['critical-path'] ? 'every template is reviewed and has an English frame' : 'every template with a variable slot has been reviewed'); return; }
	const b = { n: l.batches.length + 1, opened: today(), ids };
	if (flags['low-yield']) b.lowYield = true;
	if (flags['critical-path']) { b.order = 'critical-path'; b.english = true; }   // done also requires a valid English frame
	if (flags['dry-run']) { console.log('(dry run: batch not opened)'); printBatch(b, l); return; }
	l.batches.push(b);
	writeLedger(l);
	batchFlag(b, l, `batch ${b.n} opened: ${b.ids.length} templates${b.order ? ` (${b.order})` : ''}`);
	printBatch(b, l);
}

/** Why template t can't be marked done in batch b: sentence-focused batches (b.english) finish tags and English together. */
function doneProblems(b, t) {
	if (!b.english) return [];
	return t.english ? frameProblems(t, t.english) : ['no English frame: write one with en-set first'];
}

function cmdDone(id, note, flags) {
	const l = readLedger();
	const b = [...l.batches].reverse().find(x => x.ids.includes(id));
	if (!b) throw new Error(`${id} is not in any batch (run \`batch\` to see the open batch)`);
	if (!note || note.length < 4) throw new Error('done needs a note: what changed ("-food slot 1; gap tense-time") or "kept: already right"');
	const probs = doneProblems(b, getTpl(id));
	if (probs.length) throw new Error(`${id} is not done: ${probs.join('; ')}`);
	if (flags['dry-run']) { console.log('(dry run)'); return; }
	l.reviewed[id] = { batch: b.n, note };
	writeLedger(l);
	const left = b.ids.filter(x => !(l.reviewed[x] && l.reviewed[x].batch === b.n)).length;
	batchFlag(b, l, `${id} done (${b.ids.length - left}/${b.ids.length}): ${note.slice(0, 120)}`);
	console.log(`${id} reviewed (batch ${b.n}: ${left} left)${left ? '' : `: batch complete, ${BATCH_FLAG} removed. Next: node test.js, then batch status / gaps --summary`}`);
}

function cmdBatchStatus(l) {
	const b = l.batches[l.batches.length - 1];
	if (b) printBatch(b, l);
	if (!fs.existsSync(BASELINE_PATH)) { console.log('no baseline file (docs/vs_tuning_baseline.txt)'); return; }
	const parse = (txt) => Object.fromEntries(txt.split(/\r?\n/).filter(x => /^[\w.-]+=/.test(x)).map(x => x.split('=')));
	const base = parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
	const now = parse(statsLines(true).join('\n'));
	console.log('changed since baseline:');
	let any = false;
	for (const k of new Set([...Object.keys(base), ...Object.keys(now)])) {
		if (base[k] !== now[k]) { any = true; console.log(`  ${k}: ${base[k] === undefined ? '-' : base[k]} -> ${now[k] === undefined ? '-' : now[k]}`); }
	}
	if (!any) console.log('  (nothing)');
}

// ---------------------------------------------------------------- slot fixtures
// A slot fixture states "template T, slot i, varied alone, must not (expect bad) / must (expect ok) produce
// unit U". Checking it is exact and fast (pool membership + one realization), unlike the sampled flag fixtures.
const goldenPath = () => path.join(ROOT, 'test', 'golden_sentences.json');
function readGolden() { return fs.existsSync(goldenPath()) ? JSON.parse(fs.readFileSync(goldenPath(), 'utf8')) : { fixtures: [] }; }
function writeGolden(j) { fs.writeFileSync(goldenPath(), JSON.stringify(j, null, 2) + '\n'); }
const isSlotFixture = (fx) => typeof fx.templateId === 'string' && typeof fx.slot === 'number' && Number.isInteger(fx.unitId);

/** Does the game produce unit `unitId` in slot `slotIdx` of template `tpl` (the slot varied alone)? */
function slotAdmits(tpl, slotIdx, unitId) {
	const slot = tpl.slots[slotIdx];
	if (!slot) return { admitted: false, ko: '', note: 'no such slot' };
	if (isLocked(slot)) return { admitted: slot.originalUnitId === unitId, ko: sentenceOf(tpl), note: 'locked slot' };
	if (!poolIds(slot).includes(unitId)) {
		const r = realizeWith(tpl, slotIdx, unitId);
		return { admitted: false, ko: r.ok ? r.ko : '', note: 'not in slot pool' };
	}
	const r = realizeWith(tpl, slotIdx, unitId);
	return { admitted: r.ok, ko: r.ko, note: r.ok ? '' : r.note };
}

/** {admitted, satisfied, ko} for a slot fixture against the current data and generator. */
function slotFixtureState(fx) {
	const t = vg.getVerifiedSentenceById(fx.templateId);
	if (!t) return { admitted: false, satisfied: false, ko: '', note: `template ${fx.templateId} missing` };
	const a = slotAdmits(t, fx.slot, fx.unitId);
	return { ...a, satisfied: fx.expect === 'ok' ? a.admitted : !a.admitted };
}

/** The sentence a fixture is about, even when the slot no longer admits the unit: realized with the slot's
 * tags and rules lifted, so a native speaker reads a real sentence, not a placeholder. */
function exampleKo(t, i, unitId) {
	const open = withSlotTags(t, i, []);
	open.slots[i].rules = [];
	const r = realizeWith(open, i, unitId);
	if (r.ok) return r.ko;
	const res = vg.generateSentenceFromTemplate(open, { targetUnitId: unitId, targetSlotIndex: i, varyMode: 'selected', unlockedSlots: [i] });
	const m = res && res.message && res.message.match(/in: "([^"]+)"/);
	return m ? m[1] : `(${U(unitId)[D.Korean]} in: ${sentenceOf(t)})`;
}

function cmdFixture(id, i, unitId, expect, reason, flags) {
	const t = getTpl(id);
	if (!t.slots[i]) throw new Error(`slot ${i} out of range`);
	if (!U(unitId)) throw new Error(`no unit ${unitId}`);
	if (expect !== 'bad' && expect !== 'ok') throw new Error('expect must be "bad" or "ok"');
	if (!reason || reason.length < 8) throw new Error(`the reason must be at least 8 characters (got ${reason ? reason.length : 0}): say why the sentence is wrong / right`);
	const confidence = flags.confidence || 'clear';
	if (!['clear', 'unsure'].includes(confidence)) throw new Error('--confidence must be clear or unsure');
	if (flags['gap-class'] && !GAP_CLASSES[flags['gap-class']]) throw new Error(`unknown gap class (see gap-classes)`);
	const j = readGolden();
	if (j.fixtures.some(fx => isSlotFixture(fx) && fx.templateId === id && fx.slot === i && fx.unitId === unitId)) throw new Error('a fixture for this template/slot/unit exists already');
	const fx = { id: '', templateId: id, slot: i, unitId, expect, ko: '', reason, confidence, status: '' };
	if (flags['gap-class']) fx.gapClass = flags['gap-class'];
	const st = slotFixtureState(fx);
	fx.ko = st.ko || exampleKo(t, i, unitId);
	fx.status = st.satisfied ? 'fixed' : 'open';
	const maxN = j.fixtures.reduce((m, f) => Math.max(m, Number(String(f.id).replace(/\D/g, '')) || 0), 0);
	fx.id = 'g' + String(maxN + 1).padStart(3, '0');
	fx.addedAt = today();
	console.log(`${fx.id} ${expect} ${fx.status}  ${fx.ko}   (${st.admitted ? 'generated today' : 'not generated today'}${st.note ? ': ' + st.note : ''})`);
	if (fx.status === 'open' && !fx.gapClass) {
		console.log(expect === 'ok'
			? '  NOTE: open = the game cannot produce this sentence today. Admit the word first (tags/allow), then add the fixture, or pass --gap-class if nothing can.'
			: '  NOTE: open = the game produces this sentence today. Exclude it (tags/deny), or pass --gap-class if no rule can.');
	}
	if (flags['dry-run']) { console.log('(dry run: nothing written)'); return; }
	j.fixtures.push(fx);
	writeGolden(j);
}

function cmdFixtures(flags) {
	if (flags.sync) {
		// open -> fixed only; a fixed fixture that is violated again is a regression and must fail the suite.
		const j = readGolden();
		const flipped = j.fixtures.filter(fx => isSlotFixture(fx) && fx.status === 'open' && slotFixtureState(fx).satisfied);
		flipped.forEach(fx => { fx.status = 'fixed'; fx.fixedAt = today(); console.log(`${fx.id} open -> fixed  ${fx.ko}`); });
		if (flipped.length && !flags['dry-run']) writeGolden(j);
		console.log(`(${flipped.length} fixtures flipped to fixed)`);
		return;
	}
	let list = readGolden().fixtures.filter(isSlotFixture);
	if (flags.unsure) list = list.filter(fx => fx.confidence === 'unsure');
	if (flags.open) list = list.filter(fx => fx.status === 'open');
	if (flags.unsure) return writeReviewList(list);
	for (const fx of list) {
		const u = U(fx.unitId);
		console.log(`${fx.id} ${fx.expect.padEnd(3)} ${fx.status.padEnd(5)} ${fx.confidence.padEnd(6)} ${fx.templateId}[${fx.slot}] ${shortUnit(u)}${fx.gapClass ? ' gap:' + fx.gapClass : ''}  ${fx.ko}  | ${fx.reason}`);
	}
	console.log(`(${list.length} slot fixtures)`);
}

/**
 * The native-speaker review list: numbered sentences with the original template sentence as context, no agent
 * guess (it biases the reviewer), ids in a key at the end. Written as UTF-8 to local/native_review.txt (gitignored:
 * originals are textbook text; a PowerShell pipe would garble Hangul). Record answers: human <gid> right|wrong "note"
 * ("right" = the fixture's expect was correct).
 */
function writeReviewList(list) {
	const lines = [
		`Korean sentence review (${today()}). For each numbered sentence: natural / a bit odd / wrong, and how you would say it.`,
		'Each one swaps one word of a correct textbook sentence (shown in parentheses). Judge the new sentence on its own.',
		'',
	];
	list.forEach((fx, n) => lines.push(`${n + 1}. ${fx.ko}`, `   (original: ${sentenceOf(getTpl(fx.templateId))})`, ''));
	lines.push('key (for recording answers, not for the reviewer): ' + list.map((fx, n) => `${n + 1}=${fx.id}`).join(' '));
	const text = lines.join('\n') + '\n';
	const out = path.resolve(__dirname, '..', 'local', 'native_review.txt');
	fs.mkdirSync(path.dirname(out), { recursive: true });
	fs.writeFileSync(out, text);
	console.log(text + `(${list.length} unsure fixtures -> ${path.relative(process.cwd(), out)})`);
}

// ---------------------------------------------------------------- only-list expansions
const oe = require('./only_expansion.js');
/** The queued candidates that still apply, each realized in its sentence; prunes the rest from the queue (not on a dry run). */
function validExpansions(flags = {}) {
	const j = oe.readTodo();
	const keep = [], rows = [];
	let dropped = 0, ruled = 0;
	const slots = new Map(oe.onlySlots(UNITS, D, require('../data/verified_sentences.js').VERIFIED_SENTENCES).map(s => [`${s.templateId}|${s.slot}`, s]));
	for (const it of j.items) {
		const t = vg.getVerifiedSentenceById(it.templateId);
		if (!t || !U(it.unitId)) { dropped++; continue; }
		const s = slots.get(`${it.templateId}|${it.slot}`);
		if (!s || !oe.fits(U(it.unitId), s, D)) { ruled++; continue; }   // queued under the older, looser rule
		const r = realizeWith(withOnlyAdded(t, it.slot, [it.unitId]), it.slot, it.unitId);
		if (!r.ok) { dropped++; continue; }
		keep.push(it);
		rows.push({ it, ko: r.ko, en: r.en });
	}
	if ((dropped || ruled) && !flags['dry-run']) { j.items = keep; oe.writeTodo(j); }
	return { rows, dropped, ruled };
}
function cmdExpansions(flags) {
	const { rows: valid, dropped, ruled } = validExpansions(flags);
	const keep = valid.map(v => v.it);
	const rows = valid.map(({ it, ko, en }) => [it.templateId, it.slot, it.unitId, U(it.unitId)[D.Korean], ko, en, '']);
	if (!flags.sheet) for (const { it, ko, en } of valid) console.log(`${it.templateId}[${it.slot}] +${it.unitId}  ${ko}   | ${en}`);
	console.log(`(${keep.length} candidates; ${dropped} dropped: the validator rejects them or the template/unit is gone; ${ruled} dropped: shared only broad tags or another domain)`);
	if (flags.sheet && flags.sheet !== true) {
		const head = ['# expansion review sheet: write ok or no in the verdict column, then: node tools/vs_tune.js expansions-apply <this file>',
			'# ok = the sentence is natural Korean with the new word (it joins the slot\'s only list); no = drop the candidate',
			['templateId', 'slot', 'unitId', 'word', 'sentence', 'english', 'verdict'].join('\t')];
		fs.writeFileSync(path.resolve(flags.sheet), [...head, ...rows.map(r => r.join('\t'))].join('\n') + '\n');
		console.log(`sheet: ${rows.length} row(s) -> ${flags.sheet}`);
	} else if (keep.length) console.log('accept: only-add <id> <i> <unitId>   reject: expansion-rm <id> <i> <unitId>   batch: --sheet <file>, then expansions-apply <file>');
}
/** Parse a filled review sheet: { add: Map("id|slot" -> [unitId]), drop: [[id, slot, unitId]], left } */
function parseSheet(text) {
	const add = new Map(), drop = [];
	let left = 0;
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim() || line.startsWith('#') || line.startsWith('templateId\t')) continue;
		const c = line.split('\t');
		const [id, slot, unitId, verdict] = [c[0], Number(c[1]), Number(c[2]), String(c[6] || '').trim().toLowerCase()];
		if (verdict === 'ok') { const k = `${id}|${slot}`; if (!add.has(k)) add.set(k, []); add.get(k).push(unitId); }
		else if (verdict === 'no') drop.push([id, slot, unitId]);
		else left++;
	}
	return { add, drop, left };
}
/** The source with every accepted word added: one edit per slot, so several words for one slot all land. */
function applySheetAdds(src, add, log = () => {}) {
	let ok = 0;
	for (const [k, ids] of add) {
		const [id, slotS] = k.split('|'), slot = Number(slotS);
		const t = getTpl(id);
		if (!t.rules.some(r => r.kind === 'only' && r.slot === slot)) { log(`  skip ${id}[${slot}]: no only rule any more`); continue; }
		src = editRules(src, id, withOnlyAdded(t, slot, ids).rules);
		ok += ids.length;
	}
	return { src, ok };
}
/** Apply a filled review sheet: ok -> only-add, no -> drop from the queue; blank verdicts are left queued. */
function cmdExpansionsApply(file, flags) {
	if (!file) throw new Error('expansions-apply needs the sheet file');
	const { add, drop, left } = parseSheet(fs.readFileSync(path.resolve(file), 'utf8'));
	let ok = [...add.values()].reduce((n, x) => n + x.length, 0);
	if (!flags['dry-run']) {
		const r = applySheetAdds(readSrc(), add, console.log);
		ok = r.ok;
		writeSrc(r.src);
		for (const [k, ids] of add) { const [id, slotS] = k.split('|'); dropQueued(id, Number(slotS), ids); }
		for (const [id, slot, unitId] of drop) dropQueued(id, slot, [unitId]);
	}
	console.log(`${ok} added to only lists, ${drop.length} dropped, ${left} left queued (no verdict)${flags['dry-run'] ? ' (dry run: nothing written)' : ''}`);
}
/**
 * expansion_choices: the queued candidates numbered 1..N ("N ko | en N"); `expansion_choices o1 x2 ...` accepts (only list) or
 * rejects them by number and clears them from the queue. The numbering is saved to local/expansion_choices.json when listed,
 * so a number always means the sentence that was shown; list again after applying (numbers change).
 */
const CHOICES_PATH = path.join(ROOT, 'local', 'expansion_choices.json');
function cmdExpansionChoices(args, flags) {
	if (!args.length) {
		const { rows, dropped, ruled } = validExpansions(flags);
		rows.forEach(({ ko, en }, k) => console.log(`${k + 1} ${ko}   | ${en} ${k + 1}`));
		if (!flags['dry-run']) {
			fs.mkdirSync(path.dirname(CHOICES_PATH), { recursive: true });
			fs.writeFileSync(CHOICES_PATH, JSON.stringify({ listed: new Date().toISOString(), items: rows.map(({ it, ko }) => ({ templateId: it.templateId, slot: it.slot, unitId: it.unitId, ko })) }, null, 1) + '\n');
		}
		console.log(`(${rows.length} candidates${dropped + ruled ? `; ${dropped + ruled} no longer apply and were dropped` : ''})`);
		if (rows.length) console.log('accept / reject by number: node tools/vs_tune.js expansion_choices o1 o2 x3 ...   (unnamed numbers stay queued)');
		return;
	}
	if (!fs.existsSync(CHOICES_PATH)) throw new Error('expansion_choices: list the candidates first (node tools/vs_tune.js expansion_choices), then choose by number');
	const listed = JSON.parse(fs.readFileSync(CHOICES_PATH, 'utf8')).items;
	const queued = new Set(oe.readTodo().items.map(it => `${it.templateId}|${it.slot}|${it.unitId}`));
	const { add, drop, chosen } = parseChoices(args, listed, queued);
	for (const [n, v] of chosen) console.log(`${v === 'o' ? 'accept' : 'reject'} ${n} ${listed[n - 1].ko}`);
	if (flags['dry-run']) { console.log('(dry run: nothing written)'); return; }
	const r = applySheetAdds(readSrc(), add, console.log);
	writeSrc(r.src);
	for (const [k, ids] of add) { const [id, slotS] = k.split('|'); dropQueued(id, Number(slotS), ids); }
	for (const it of drop) dropQueued(it.templateId, it.slot, [it.unitId]);
	fs.rmSync(CHOICES_PATH, { force: true });   // numbers shift once the queue changes: the next choices need a fresh listing
	console.log(`${r.ok} added to only lists, ${drop.length} rejected, ${listed.length - chosen.length} left queued; list again for new numbers`);
}
/** o<N> / x<N> choices against the saved listing -> { add: Map("id|slot" -> [unitId]), drop: [item], chosen: [[n, 'o'|'x']] }.
 * Throws on a malformed choice, a number outside the listing, a number both accepted and rejected, or one no longer queued. */
function parseChoices(args, listed, queued) {
	const bad = args.filter(a => !/^[ox]\d+$/i.test(a));
	if (bad.length) throw new Error(`expansion_choices: expected o<N> (accept) or x<N> (reject), got: ${bad.join(' ')}`);
	const verdict = new Map();
	for (const a of args) {
		const n = Number(a.slice(1)), v = a[0].toLowerCase();
		if (n < 1 || n > listed.length) throw new Error(`expansion_choices: ${a}: the last listing has 1..${listed.length}`);
		if (verdict.has(n) && verdict.get(n) !== v) throw new Error(`expansion_choices: ${n} is both accepted and rejected`);
		const it = listed[n - 1];
		if (!queued.has(`${it.templateId}|${it.slot}|${it.unitId}`)) throw new Error(`expansion_choices: ${n} (${it.ko}) is no longer queued; list again for current numbers`);
		verdict.set(n, v);
	}
	const add = new Map(), drop = [];
	const chosen = [...verdict].sort((x, y) => x[0] - y[0]);
	for (const [n, v] of chosen) {
		const it = listed[n - 1];
		if (v === 'o') { const k = `${it.templateId}|${it.slot}`; if (!add.has(k)) add.set(k, []); add.get(k).push(it.unitId); }
		else drop.push(it);
	}
	return { add, drop, chosen };
}
function withOnlyAdded(t, i, ids) {
	const rules = t.rules.map(r => (r.kind === 'only' && r.slot === i) ? { ...r, ids: [...new Set([...r.ids, ...ids])] } : r);
	return withRules(t, rules);
}
function dropQueued(id, i, ids) {
	const j = oe.readTodo();
	const before = j.items.length;
	j.items = j.items.filter(it => !(it.templateId === id && it.slot === i && ids.includes(it.unitId)));
	if (j.items.length !== before) oe.writeTodo(j);
	return before - j.items.length;
}
function cmdOnlyAdd(id, i, ids, flags) {
	const t = getTpl(id);
	const k = t.rules.findIndex(r => r.kind === 'only' && r.slot === i);
	if (k < 0) throw new Error(`${id} slot ${i} has no only rule (use allow, or tags)`);
	for (const x of ids) if (!U(x)) throw new Error(`no unit ${x}`);
	const after = withOnlyAdded(t, i, ids);
	printDelta(t, after, i, flags);
	if (flags['dry-run']) { console.log('  (dry run: nothing written)'); return; }
	rawSetRules(id, after.rules);
	console.log(`  written: ${id}[${i}] only += ${ids.join(',')}; ${dropQueued(id, i, ids)} queued candidate(s) cleared`);
}
/** Study-text lock: book sentences are the product, so every slot that could vary keeps its own word (staticStudy, which,
 * unlike only, select.js INSERT never queues expansion candidates for). Old one-word only locks are converted. */
function cmdLockSource(source, flags) {
	if (!source) throw new Error('lock-source needs a source');
	let src = readSrc(), nT = 0, nNew = 0, nConv = 0;
	for (const t of vg.getAllVerifiedSentences().filter(x => x.source === source)) {
		let changed = false;
		const rules = (t.rules || []).map(r => {
			if (r.kind === 'only' && Array.isArray(r.ids) && r.ids.length === 1 && t.slots[r.slot] && r.ids[0] === t.slots[r.slot].originalUnitId) {
				changed = true; nConv++; return { ...r, kind: 'staticStudy' };
			}
			return r;
		});
		const locked = new Set(rules.filter(r => r.kind === 'only' || r.kind === 'staticStudy').map(r => r.slot));
		// every slot that is not fixed: a slot whose pool is only its own word today varies once a new unit joins the pool
		// (다시 began varying when 잠깐만 and 조용히 were added), and a pool can lose its own word (별로, an npi adverb)
		const toLock = t.slots.map((sl, i) => i).filter(i => !isLocked(t.slots[i]));
		for (const i of toLock) {
			if (locked.has(i)) continue;
			rules.push({ kind: 'staticStudy', slot: i, ids: [t.slots[i].originalUnitId] }); changed = true; nNew++;
		}
		if (changed) { nT++; src = editRules(src, t.id, rules); }
	}
	if (!flags['dry-run'] && nT) writeSrc(src);
	console.log(`${source}: ${nT} template(s): ${nNew} slot(s) locked, ${nConv} only lock(s) converted${flags['dry-run'] ? ' (dry run: nothing written)' : ''}`);
}
function cmdExpansionRm(id, i, ids) {
	console.log(`${dropQueued(id, i, ids)} queued candidate(s) removed`);
}

function cmdFixtureRm(gid, flags) {
	const j = readGolden();
	const k = j.fixtures.findIndex(f => f.id === gid && isSlotFixture(f));
	if (k < 0) throw new Error(`no slot fixture ${gid}`);
	console.log(`removing ${gid}: ${j.fixtures[k].ko}`);
	if (flags['dry-run']) { console.log('(dry run: nothing written)'); return; }
	j.fixtures.splice(k, 1);
	writeGolden(j);
}

function cmdHuman(gid, verdict, note, flags) {
	if (verdict !== 'right' && verdict !== 'wrong') throw new Error('verdict must be "right" (the agent guessed correctly) or "wrong"');
	const j = readGolden();
	const fx = j.fixtures.find(f => f.id === gid && isSlotFixture(f));
	if (!fx) throw new Error(`no slot fixture ${gid}`);
	if (verdict === 'wrong') fx.expect = fx.expect === 'bad' ? 'ok' : 'bad';
	fx.confidence = 'human';
	fx.human = { verdict, note: note || '', at: today() };
	fx.status = slotFixtureState(fx).satisfied ? 'fixed' : 'open';
	console.log(`${gid}: ${verdict}; now expects ${fx.expect}, status ${fx.status}`);
	if (verdict === 'wrong' && fx.status === 'open') console.log(`  the slot must change so ${fx.templateId}[${fx.slot}] ${fx.expect === 'ok' ? 'admits' : 'excludes'} unit ${fx.unitId}`);
	if (flags['dry-run']) { console.log('(dry run: nothing written)'); return; }
	writeGolden(j);
}

// ---------------------------------------------------------------- stats and evidence
/** Sentences the game can make by varying one slot: every pool unit realized (slow, ~40 s). */
function realizableStats() {
	const earlySources = new Set(['SUOBI00', 'SUOBI01']);
	// slots.lowYield: pool >= 20 but under 20% realize. The game draws from the pool and validates at most 10
	// times, so such a slot mostly fails to vary: give it tags (or an allow list) that match what realizes.
	const out = { 'sentences.oneSlot': 0, 'sentences.oneSlot.early': 0, 'slots.noSentence': 0, 'slots.lowYield': 0 };
	for (const t of vg.getAllVerifiedSentences()) {
		const g = t.grammarUnitIds.length ? U(Math.min(...t.grammarUnitIds)) : null;
		const early = g && earlySources.has(g[D.Source]);
		t.slots.forEach((s, i) => {
			if (isLocked(s)) return;
			const pool = vg.getSlotCandidates(s).candidates;
			const n = pool.filter(u => realizeWith(t, i, u[D.Id]).ok).length;
			if (pool.length >= 20 && n < pool.length * 0.2) out['slots.lowYield']++;
			out['sentences.oneSlot'] += n;
			if (early) out['sentences.oneSlot.early'] += n;
			if (n === 0) out['slots.noSentence']++;
		});
	}
	return out;
}

function statsLines(deep) {
	const tpls = vg.getAllVerifiedSentences();
	const out = {};
	const inc = (k, n = 1) => { out[k] = (out[k] || 0) + n; };
	const pools = [];
	const earlySources = new Set(['SUOBI00', 'SUOBI01']);
	out.templates = tpls.length;
	for (const t of tpls) {
		const g = t.grammarUnitIds.length ? U(Math.min(...t.grammarUnitIds)) : null;
		const early = g && earlySources.has(g[D.Source]);
		if (t.source === 'minimal') inc('templates.minimal');
		t.slots.forEach((s, i) => {
			inc('slots');
			if (rawCustomTags(t.id, i)) inc('slots.customTags');
			if (isLocked(s)) { inc('slots.locked'); return; }
			const n = vg.getSlotCandidates(s).count;
			pools.push(n);
			inc('slots.variable');
			inc(n <= 1 ? 'slots.pool.le1' : n <= 5 ? 'slots.pool.2to5' : n <= 30 ? 'slots.pool.6to30' : 'slots.pool.gt30');
			inc('variants.oneSlot', n);
			if (early) inc('variants.oneSlot.early', n);
		});
		for (const r of t.rules || []) inc(r.kind === 'gap' ? `gaps.${r.class || 'NO_CLASS'}` : `rules.${r.kind}`);
	}
	pools.sort((a, b) => a - b);
	out['slots.pool.median'] = pools.length ? pools[Math.floor(pools.length / 2)] : 0;
	const best = new Map();
	for (const t of tpls) for (const g of t.grammarUnitIds) best.set(g, Math.min(best.get(g) || 99, t.slots.length));
	const gram = UNITS.filter(u => u && u[D.PartofSpeech] === K.POS_GRAMMAR);
	out.grammarUnits = gram.length;
	out['grammarUnits.noTemplate'] = gram.filter(u => !best.has(u[D.Id])).length;
	out['grammarUnits.noTemplateLe3Slots'] = gram.filter(u => !(best.get(u[D.Id]) <= 3)).length;
	const l = readLedger();
	out['review.batches'] = l.batches.length;
	out['review.templates'] = Object.keys(l.reviewed).length;
	const sf = readGolden().fixtures.filter(isSlotFixture);
	out['fixtures.slot'] = sf.length;
	for (const fx of sf) { inc(`fixtures.slot.${fx.status}`); if (fx.confidence === 'unsure') inc('fixtures.slot.unsure'); }
	if (deep) Object.assign(out, realizableStats());
	return Object.keys(out).sort().map(k => `${k}=${out[k]}`);
}

function cmdStats(flags) {
	console.log('# vs_tune.js stats  (variants.oneSlot = sum of variable slot pools; sentences.oneSlot (--deep) = the pool units that realize)');
	statsLines(Boolean(flags.deep)).forEach(x => console.log(x));
}

function cmdEvidence(words) {
	if (!words.length) throw new Error('give one or more Korean strings');
	const file = path.join(ROOT, 'docs', 'kor_sentences.tsv');
	const hits = fs.readFileSync(file, 'utf8').split(/\r?\n/).map(x => x.split('\t')[2]).filter(x => x && words.every(w => x.includes(w)));
	hits.slice(0, 6).forEach(x => console.log('  ' + x));
	console.log(`(${hits.length} Tatoeba sentences contain ${words.map(w => JSON.stringify(w)).join(' + ')}; CC BY, tatoeba.org)`);
}

function kNameMap(src) {
	const map = {};
	for (const m of src.matchAll(/K\.([A-Z0-9_]+)/g)) if (typeof K[m[1]] === 'string' && !map[K[m[1]]]) map[K[m[1]]] = m[1];
	return map;
}
function rowText(row, kmap) {
	const slotText = (s) => '[' + s.map((v, j) => ((j === 2 || j === 3) && kmap[v]) ? 'K.' + kmap[v] : JSON.stringify(v)).join(',') + ']';
	const head = row.slice(0, 5).map(v => JSON.stringify(v)).join(',');
	const rest = row.slice(6).map(v => ',' + JSON.stringify(v)).join('');   // rules, then the English frame
	return `[${head},[${row[5].map(slotText).join(',')}]${rest}]`;
}

/** Why an analyzed sentence made no template: its unrecognized tokens, or the validator/no-predicate case. */
function rejectReason(analyzed) {
	const bad = (analyzed.tokens || []).filter(tk => !tk || tk.category === 'unknown' || (tk.lexical && tk.lexical.missing) || (tk.grammar || []).some(g => g.missing));
	return bad.length ? 'unrecognized: ' + bad.map(b => b.surface || b.text || '?').join(' ') : 'validator rejected / no predicate';
}

/** Sentences of one turn, Korean or English: split after . ? ! or … (the mark stays with its sentence). */
function splitSentences(text) {
	return String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.?!…]["”’)]?)\s+/).map(x => x.trim()).filter(Boolean);
}

/** Rows of a pairs TSV (page lesson part item speaker ko en); "#" lines and rows without Korean are skipped. */
function parsePairsTsv(content) {
	return String(content).split(/\r?\n/).map((line, i) => ({ line, n: i + 1 })).filter(x => x.line.trim() && !x.line.startsWith('#')).map(({ line, n }) => {
		const [page, lesson, part, item, speaker, ko, en] = line.split('\t').map(c => (c || '').trim());
		return { page, lesson, part, item, speaker, ko, en, n };
	}).filter(r => r.ko);
}

/**
 * Book pairs -> compact template rows with blank private text, plus the overlay entries that hold it. No file writes.
 * existing: hydrated templates (their originalKo includes overlay text), for duplicate detection.
 */
/**
 * Replace book names with project names (map from local/name_substitutions.json), longest name first. When the book name and its
 * stand-in differ in ending with a consonant (왕샤오링 -> 클로이), the particle or copula attached to it follows the stand-in
 * (왕샤오링이에요 -> 클로이예요, 노라는 -> 수진은). ㄹ-final names take 로 like vowel-final ones.
 */
const NAME_ALLOMORPHS = [['이에요', '예요'], ['이었', '였'], ['은', '는'], ['을', '를'], ['이', '가'], ['과', '와'], ['이랑', '랑'], ['으로', '로'], ['아', '야']];
function finalJamo(word) {
	const c = String(word).slice(-1).charCodeAt(0) - 0xAC00;
	return c >= 0 && c < 11172 ? c % 28 : -1;   // 0 = no final consonant, 8 = ㄹ
}
function substituteNames(text, names) {
	let out = String(text || '');
	for (const k of Object.keys(names || {}).sort((a, b) => b.length - a.length)) {
		const v = names[k];
		// "vowel-like" for a particle pair: no final consonant, or (for 으로/로 only) a final ㄹ
		const vowelLike = (w, c) => finalJamo(w) === 0 || (c === '으로' && finalJamo(w) === 8);
		out = out.split(k).map((part, i) => {
			if (i === 0) return part;
			for (const [c, vw] of NAME_ALLOMORPHS) {   // c: after a consonant, vw: after a vowel; only a particle that ends the word
				const kv = vowelLike(k, c), vv = vowelLike(v, c);
				if (kv === vv) continue;
				const from = kv ? vw : c, to = vv ? vw : c;
				if (part.startsWith(from) && !/^[\uAC00-\uD7A3]/.test(part.slice(from.length))) return to + part.slice(from.length);
			}
			return part;
		}).join(v);
	}
	return out;
}

// ---------------------------------------------------------------- suspect reads (ingest stop)
const VERB_POS = new Set([K.ACTION_VERB, K.DESCRIPTIVE_VERB, 'Auxiliary Verb']);
const VERB_FORM_CATEGORIES = new Set([K.CONJUGATED_VERB, K.AUXILIARY_CONSTRUCTION, K.ADNOMINAL_MODIFIER]);
let _homonyms = null;
/** Root unit ids data/homonyms.js lists for a surface token (direct ids and the children of conjugation trees). */
function homonymRoots(token) {
	if (!_homonyms) _homonyms = require('../data/homonyms.js').HOMONYMS;
	const out = new Set();
	for (const x of _homonyms[token] || []) {
		if (typeof x === 'number') out.add(x);
		else if (Array.isArray(x) && Array.isArray(x[1])) x[1].forEach(c => { if (typeof c === 'number') out.add(c); });
	}
	return out;
}
/** Reads of a template's slots that are likely wrong: [{ slot, why }]. Two kinds, both seen in the book chapters:
 *  a verb form whose unit is not a verb (바다가 read as -다가 on 바다; 간 지 as the noun 간), unless the copula carries it
 *  (생일이기 때문에); and a verb form another verb also spells (들어: 들다/듣다, 살: 사다/살다), which only context decides. */
function suspectReads(tpl, text) {
	const out = [];
	const norm = x => String(x || '').replace(/[.,?!…]/g, '').replace(/\s+/g, ' ').trim();
	const sentence = text || tpl.originalKo;
	tpl.slots.forEach((sl, i) => {
		const u = UNITS[sl.originalUnitId];
		if (!u) return;
		const pos = u[D.PartofSpeech];
		const copula = (sl.grammar || []).some(g => g.pos === 'Copula' || g.unitId === 56 || g.unitId === 37);
		if (VERB_FORM_CATEGORIES.has(sl.category) && !VERB_POS.has(pos) && !copula) {
			out.push({ slot: i, why: `verb form read as ${pos} ${u[D.Korean]}` });
			return;
		}
		if (!VERB_POS.has(pos)) return;
		// other verbs this form could belong to: same dictionary form (쓰다: write/use/wear), and the units data/homonyms.js
		// lists for the word's leading syllables (사 -> 사다/살다, 들 -> 들다/듣다, 걸 -> 걸다/걷다)
		const word = String(sl.originalSurface || '').split(' ')[0].replace(/[^\uAC00-\uD7A3]/g, '');
		const cand = new Set(UNITS.filter(x => x && x !== u && x[D.Korean] === u[D.Korean] && VERB_POS.has(x[D.PartofSpeech])).map(x => x[D.Id]));
		const declared = new Set();   // alternates an entry lists together with the chosen unit: the data declares the ambiguity
		for (let n = 1; n <= word.length; n++) {
			const roots = homonymRoots(word.slice(0, n));
			for (const r of roots) { cand.add(r); if (roots.has(sl.originalUnitId)) declared.add(r); }
		}
		cand.delete(sl.originalUnitId);
		// a duplicate unit with the same meaning (보다 "to see" twice) is not a different reading: compare English content words
		const sense = x => new Set(String(x[D.English] || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !['the', 'and', 'for', 'one', 'with'].includes(w)));
		const mine = sense(u);
		let alt = [...cand].filter(r => UNITS[r] && VERB_POS.has(UNITS[r][D.PartofSpeech]) && ![...sense(UNITS[r])].some(w => mine.has(w)));
		// keep only the ones that really spell this sentence (the generator realizes the same Korean with them)
		// a different sentence means the form is not ambiguous; a refusal (the validator may reject the right reading, as with
		// 살다 before 지) still counts, marked unconfirmed
		const unconfirmed = new Set();
		// realize with this slot's study lock lifted (a locked slot would just echo its own word)
		const lock = r => r && r.slot === i && (r.kind === 'staticStudy' || r.kind === 'only');
		const free = { ...tpl, originalKo: sentence, rules: (tpl.rules || []).filter(r => !lock(r)),
			slots: tpl.slots.map((x, k) => k === i ? { ...x, rules: (x.rules || []).filter(r => !lock({ ...r, slot: i })) } : x) };
		// strict: the unit must be the one chosen for the slot (a generator that falls back to the original word proves nothing)
		const strict = (t, r) => {
			const res = vg.generateSentenceFromTemplate(t, { targetUnitId: r, targetSlotIndex: i, varyMode: 'selected', unlockedSlots: [i] });
			const c = res && res.ok && res.slotChoices && res.slotChoices[i];
			const id = c && (c.chosenUnitId !== undefined ? c.chosenUnitId : c.chosenUnit && c.chosenUnit[D.Id]);
			return id === r ? { ok: true, ko: res.ko } : { ok: false };
		};
		if (sentence) alt = alt.filter(r => {
			let g = strict(free, r);
			if (!g.ok) { const open = withSlotTags(free, i, []); open.slots[i].rules = []; g = strict(open, r); }
			if (!g.ok) { if (!declared.has(r)) return false; unconfirmed.add(r); return true; }
			return norm(g.ko) === norm(sentence);
		});
		if (alt.length) out.push({ slot: i, why: `${word} also spells ${alt.map(r => `${r} ${UNITS[r][D.Korean]} (${String(UNITS[r][D.English]).slice(0, 24)})${unconfirmed.has(r) ? ' [unconfirmed]' : ''}`).join(', ')}` });
	});
	return out;
}

/** The verb an ㄹ-drop form also spells: 살다 <-> 사다 (삽니까, 사는), 팔다 <-> 파다. Same dictionary ending, ㄹ final added or removed. */
function lDropPartner(verb) {
	const { decomposeHangul, setFinal } = require('../korean/core/primitives.js');
	const last = verb.slice(-2, -1), d = decomposeHangul(last);
	if (!d) return null;
	const FINAL_L = 8;
	if (d.final === FINAL_L) return verb.slice(0, -2) + setFinal(last, 0) + verb.slice(-1);
	if (d.final === 0) return verb.slice(0, -2) + setFinal(last, FINAL_L) + verb.slice(-1);
	return null;
}
function extractWithHomographs(analyzed, source, seq) {
	const tpl = vg.extractVerifiedSentenceTemplate(analyzed, source, null, seq);
	if (tpl) return { tpl, swap: null };
	for (const tok of analyzed.tokens || []) {
		const u = tok.lexical && tok.lexical.unit;
		if (!u || !VERB_POS.has(u[D.PartofSpeech])) continue;
		const alts = UNITS.filter(x => x && x !== u && (x[D.Korean] === u[D.Korean] || x[D.Korean] === lDropPartner(u[D.Korean])) && VERB_POS.has(x[D.PartofSpeech]));
		for (const alt of alts) {
			const keep = tok.lexical;
			tok.lexical = { ...keep, unit: alt, pos: alt[D.PartofSpeech], gloss: alt[D.English] };
			const t2 = vg.extractVerifiedSentenceTemplate(analyzed, source, null, seq);
			if (t2) {
				const slot = t2.slots.findIndex(sl => sl.originalUnitId === alt[D.Id]);
				return { tpl: t2, swap: { slot: Math.max(slot, 0), from: u[D.Id], to: alt[D.Id] } };
			}
			tok.lexical = keep;
		}
	}
	return { tpl: null, swap: null };
}
/** local/ingest_reads.json: { "reads": { "<slot surface>": <unitId> } }, decisions that settle suspect reads in every ingest. */
function readStandingReads() {
	const f = path.resolve(__dirname, '..', 'local', 'ingest_reads.json');
	return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')).reads || {}) : {};
}
function parseResolve(flags) {
	const list = v => (v && v !== true ? String(v).split(',').map(x => x.trim()).filter(Boolean) : []);
	const use = {};
	for (const x of list(flags.use)) {
		const [k, v] = x.split(':');
		if (!k || !Number.isInteger(Number(v))) throw new Error(`--use takes <key>:<unitId> (got "${x}")`);
		use[k] = Number(v);
	}
	return { accept: new Set(list(flags.accept)), use };
}
/** Apply --use overrides to tpl (in place) and return the suspects --accept/--use do not settle. An override must keep the
 *  sentence: the template generated without varying must give back `text`. */
function resolveSuspects(tpl, key, text, resolve) {
	const norm = x => String(x || '').replace(/[.,?!…]/g, '').replace(/\s+/g, ' ').trim();
	// standing reads (local/ingest_reads.json, slot surface -> unit id): settle a suspect the owner already decided once
	const reads = resolve.reads || {};
	const auto = { accept: new Set(), use: {} };
	for (const x of suspectReads(tpl, text)) {
		// keyed by the slot's whole surface (써 주세요), not one token: 써 alone is also 쓰다 "wear" (안경을 써요)
		const want = reads[String(tpl.slots[x.slot].originalSurface || '').trim()];
		if (!want) continue;
		if (want === tpl.slots[x.slot].originalUnitId) auto.accept.add(`${key}.${x.slot}`); else auto.use[`${key}.${x.slot}`] = want;
	}
	resolve = { ...resolve, accept: new Set([...(resolve.accept || []), ...auto.accept]), use: { ...auto.use, ...(resolve.use || {}) } };
	const used = Object.keys(resolve.use || {}).filter(k => k.startsWith(key + '.'));
	for (const k of used) {
		const i = Number(k.slice(key.length + 1)), uid = resolve.use[k];
		if (!tpl.slots[i]) return { error: `--use ${k}: no slot ${i}` };
		if (!UNITS[uid]) return { error: `--use ${k}: no unit ${uid}` };
		let r = realizeWith({ ...tpl, originalKo: text }, i, uid);
		if (!r.ok) {   // the unit is outside the slot's (original word's) tag pool: realize it with the slot's tags lifted
			const open = withSlotTags({ ...tpl, originalKo: text }, i, []);
			open.slots[i].rules = [];
			r = realizeWith(open, i, uid);
		}
		if (!r.ok || norm(r.ko) !== norm(text)) return { error: `--use ${k}: unit ${uid} does not realize this sentence (${r.ok ? `gives "${r.ko}"` : r.note || 'rejected'})` };
	}
	for (const k of used) tpl.slots[Number(k.slice(key.length + 1))].originalUnitId = resolve.use[k];
	const settled = k => (resolve.accept && resolve.accept.has(k)) || (resolve.use && k in resolve.use);
	return { open: suspectReads(tpl, text).map(x => ({ key: `${key}.${x.slot}`, surface: tpl.slots[x.slot].originalSurface,
		unit: `${tpl.slots[x.slot].originalUnitId} ${UNITS[tpl.slots[x.slot].originalUnitId][D.Korean]}`, why: x.why })).filter(x => !settled(x.key)) };
}
function printSuspects(list, dryRun) {
	console.log(`\n${dryRun ? 'SUSPECT READS (a real run stops here)' : 'STOPPED: suspect reads, nothing written'}: ${list.length}`);
	for (const x of list) console.log(`  ${x.key.padEnd(14)} ${x.surface} = ${x.unit}   | ${x.why}\n  ${' '.repeat(14)} in: ${x.text}`);
	console.log('Rerun the same command with --accept <key>[,<key>] (the read is right) and/or --use <key>:<unitId>[,...]'
		+ ' (read the slot as that unit), or fix the analyzer and rerun. Keys stay the same while the input and earlier lines do.');
}

/** A sentence's letters only (spaces and punctuation dropped), to check that a template's slots spell its sentence. */
const spellingKey = t => String(t || '').replace(/[\s.,!?~"'“”‘’…·:;()-]/g, '');

function pairsToTemplates(rows, { source, existing, analyzer, index, names, resolve = {}, restore = null }) {
	const knownKo = new Map(existing.filter(t => t.originalKo).map(t => [t.originalKo, t.id]));
	const usedIds = new Set(existing.map(t => t.id));
	let seq = existing.filter(t => t.source === source).length;
	const out = { rows: [], overlay: {}, log: [], accepted: 0, rejected: 0, dup: 0, suspects: [], fatal: [], restored: 0, settled: {} };
	for (const r of rows) {
		const ko = splitSentences(substituteNames(r.ko, names)), book = splitSentences(r.ko), en = splitSentences(r.en);
		const perSentence = ko.length === en.length;
		const ref = [`p${r.page}`, r.lesson, r.part, r.item, r.speaker].filter(Boolean).join(' ');
		ko.forEach((text, k) => {
			if (knownKo.has(text)) { out.dup++; out.log.push(`SKIP dup   ${text}   (= ${knownKo.get(text)})`); return; }
			let id;
			do { seq++; id = `vs_${source}_${seq}`; } while (usedIds.has(id));
			const analyzed = analyzer.analyzeSentence(text, seq, index);
			const ex = extractWithHomographs(analyzed, source, seq);
			const tpl = ex.tpl;
			if (!tpl) { seq--; out.rejected++; out.log.push(`REJECT     ${text}   ${rejectReason(analyzed)}   [${ref}]`); return; }
			// The slots must spell the whole sentence: the analyzer once dropped words and the template still realized ("TV", "30%",
			// 빌려 줄 수 있어요 -> 빌려 줄; 2026-12-10). test/verified_originals_test.js checks the same over every template.
			const spelled = tpl.slots.map(s => s.originalSurface).join(' ');
			if (spellingKey(spelled) !== spellingKey(text)) { seq--; out.rejected++; out.log.push(`REJECT     ${text}   slots spell only "${spelled}" (words lost in analysis)   [${ref}]`); return; }
			const key = `${id.replace(/^vs_/, '')}`;
			const sus = resolveSuspects(tpl, key, text, resolve);
			// a bad --accept/--use stops the run (numbering must not shift under the other keys)
			if (sus.error) { out.fatal.push(`${key}: ${sus.error}   in: ${text}`); usedIds.add(id); return; }
			// a homograph the validator chose (싸다: cheap -> pack) is a suspect read too, until accepted
			const swapped = ex.swap ? [{ key: `${key}.${ex.swap.slot}`, surface: tpl.slots[ex.swap.slot].originalSurface,
				unit: `${ex.swap.to} ${UNITS[ex.swap.to][D.Korean]}`, why: `the analyzer's ${ex.swap.from} (${UNITS[ex.swap.from][D.English]}) fails the validator; read as ${ex.swap.to} (${UNITS[ex.swap.to][D.English]})` }]
				.filter(x => !(resolve.accept && resolve.accept.has(x.key)) && !sus.open.some(o => o.key === x.key)) : [];
			out.suspects.push(...[...sus.open, ...swapped].map(x => ({ ...x, text, ref })));
			const label = `[${source} #${seq}]`;
			tpl.id = id; tpl.title = label; tpl.originalKo = '';
			out.overlay[id] = { ko: text, title: `${label} ${text}`, en: perSentence ? en[k] : r.en, enScope: perSentence ? 'sentence' : 'turn', ref };
			if (book.length === ko.length && book[k] !== text) out.overlay[id].koBook = book[k];   // the book's names, kept privately
			knownKo.set(text, id); usedIds.add(id);
			const saved = restore && restore.get(text);
			if (saved) {
				if (saved.english) { tpl.english = saved.english; out.restored++; }
				const now = tpl.slots.map(x => x.originalUnitId).join(','), was = (saved.slots || []).join(',');
				if (was && was !== now) out.log.push(`NOTE ${id}: the undone template read [${was}], this ingest reads [${now}] (check hand fixes)`);
			}
			out.rows.push(vg.serializeCompactTemplate(tpl));
			for (const x of suspectReads(tpl, text)) out.settled[`${tpl.id}.${x.slot}`] = tpl.slots[x.slot].originalUnitId;   // decided in this run (read-check hides it while the read stays)
			out.accepted++;
			out.log.push(`OK ${id.padEnd(18)} ${tpl.slots.length} slots  ${text}`);
		});
	}
	return out;
}

/** Append compact rows to the VERIFIED_SENTENCES block of data/verified_sentences.js. */
function appendTemplateRows(newRows) {
	const src = readSrc();
	const kmap = kNameMap(src);
	const blockStart = src.indexOf('const VERIFIED_SENTENCES = [');
	const at = src.indexOf('\n];', blockStart);
	const head = src.slice(0, at).replace(/,\s*$/, '');   // a trailing comma (left by ingest-undo or a hand edit) is not doubled
	writeSrc(head + ',\n' + newRows.map(r => '\t' + rowText(r, kmap)).join(',\n') + src.slice(at));
}

function cmdIngestPairs(file, flags) {
	const { isOpenLicensedSource } = require('../korean/generation/verified_originals.js');
	if (!flags.source || flags.source === true || isOpenLicensedSource(flags.source)) {
		throw new Error('--pairs needs --source <private course source, e.g. ylr2u1>: book text must stay in local/verified_originals.js');
	}
	const analyzer = require('../korean/analyzer/index.js');
	const namesFile = path.resolve(__dirname, '..', 'local', 'name_substitutions.json');
	const names = fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile, 'utf8')).map : {};
	// A stand-in name that is also another word (마리: Marie and the animal counter) is read as that word: refuse it.
	// Place and brand stand-ins (잠실역) are ordinary words; only a name unit sharing its spelling with a non-name unit clashes.
	const nameTag = u => [...(u[D.SemanticTags] || [])].includes('name');
	const live = v => UNITS.filter(u => u && u[D.Korean] === v && u[D.PartofSpeech] !== 'Alias');
	const clash = [...new Set(Object.values(names).map(v => v.replace(/\s*씨$/, '').trim()))]
		.filter(v => live(v).some(nameTag) && live(v).some(u => !nameTag(u)));
	if (clash.length) throw new Error(`stand-in names that are also other words (pick another name in local/name_substitutions.json): ${clash.join(', ')}`);
	const res = pairsToTemplates(parsePairsTsv(fs.readFileSync(path.resolve(file), 'utf8')),
		{ source: flags.source, existing: vg.getAllVerifiedSentences(), analyzer, index: analyzer.getIndex(), names, resolve: { ...parseResolve(flags), reads: readStandingReads() }, restore: readUndoSave(flags.source) });
	res.log.forEach(l => console.log(l));
	console.log(`${res.accepted} accepted, ${res.rejected} rejected, ${res.dup} already templates${res.restored ? `; English restored from local/ingest_undo/${flags.source}.json for ${res.restored}` : ''}`);
	if (res.fatal.length) {
		console.log(`\nSTOPPED: --use could not be applied, nothing written:\n${res.fatal.map(x => '  ' + x).join('\n')}`
			+ '\nA --use unit must realize the sentence in that slot (same kind of word); fix the analyzer instead, or --accept.');
		process.exitCode = 3; return;
	}
	if (res.suspects.length) {
		printSuspects(res.suspects, flags['dry-run']);
		if (!flags['dry-run']) { process.exitCode = 3; return; }
	}
	if (!res.rows.length || flags['dry-run']) { if (flags['dry-run']) console.log('(dry run: nothing written)'); return; }
	const ta = require('./text_analyzer.js');
	ta.writeLocalOriginals(res.overlay, ta.LOCAL_ORIGINALS_PATH);   // private text first: a template row never lands without it
	appendTemplateRows(res.rows);
	console.log(`appended ${res.rows.length} templates to data/verified_sentences.js; Korean and book English -> local/verified_originals.js`);
	writeSettledReads(res.settled);
	console.log(`chapter check, after all its sources: node tools/vs_tune.js once ${flags.source} <other sources>`);
	const queued = oe.readTodo().items.length;
	if (queued) console.log(`expansion queue: ${queued} candidate(s) waiting (node tools/vs_tune.js expansions --sheet <file>)`);
}

/** Remove a source's templates (#from and later) and their private overlay entries. */
function cmdIngestUndo(source, flags) {
	if (!source || source === true) throw new Error('ingest-undo needs a source');
	const from = flags.from ? Number(flags.from) : 1;
	if (!Number.isInteger(from) || from < 1) throw new Error('--from must be a template number >= 1');
	const ids = vg.getAllVerifiedSentences().filter(t => t.source === source && Number(t.id.split('_').pop()) >= from).map(t => t.id);
	if (!ids.length) { console.log(`${source}: no templates from #${from}`); return; }
	const fx = path.resolve(__dirname, '..', 'test', 'golden_sentences.json');
	const refs = fs.existsSync(fx) ? ids.filter(id => fs.readFileSync(fx, 'utf8').includes(`"${id}"`)) : [];
	if (refs.length) throw new Error(`fixtures in test/golden_sentences.json name ${refs.join(', ')}: remove them first (fixture-rm)`);
	let src = readSrc();
	for (const id of ids) {
		const row = locateRow(src, id);
		const lineStart = src.lastIndexOf('\n', row.start) + 1;
		let end = row.end + 1;   // locateRow's end is the closing bracket
		while (end < src.length && /[\s,]/.test(src[end]) && src[end] !== '\n') end++;
		if (src[end] === '\n') end++;
		src = src.slice(0, lineStart) + src.slice(end);
	}
	const blockStart = src.indexOf('const VERIFIED_SENTENCES = [');
	const at = src.indexOf('\n];', blockStart);
	src = src.slice(0, at).replace(/,\s*$/, '') + src.slice(at);   // the new last row has no trailing comma
	const ta = require('./text_analyzer.js');
	let overlay = {};
	try { delete require.cache[require.resolve(ta.LOCAL_ORIGINALS_PATH)]; overlay = { ...require(ta.LOCAL_ORIGINALS_PATH) }; } catch (_) {}
	const gone = ids.filter(id => id in overlay);
	console.log(`${source}: ${ids.length} template(s) ${ids[0]} .. ${ids[ids.length - 1]}; ${gone.length} overlay entr${gone.length === 1 ? 'y' : 'ies'}`);
	// list what goes, so a wrong --from shows before anything is written (#N is the template id's number, as in [source #N])
	const koOf = new Map(vg.getAllVerifiedSentences().map(t => [t.id, t.originalKo]));
	for (const id of ids) console.log(`  #${id.split('_').pop()}  ${(overlay[id] && overlay[id].ko) || koOf.get(id) || ''}`);
	if (flags['dry-run']) { console.log('(dry run: nothing written)'); return; }
	// keep what took work (English frames, the reads) so a re-ingest of the same text restores it: local/ingest_undo/<source>.json
	const byId = new Map(vg.getAllVerifiedSentences().map(t => [t.id, t]));
	const save = { source, undoneAt: new Date().toISOString(), from, entries: ids.map(id => {
		const t = byId.get(id), o = overlay[id] || {};
		return { id, ko: o.ko || (t && t.originalKo) || '', english: (t && t.english) || '', slots: t ? t.slots.map(x => x.originalUnitId) : [] };
	}).filter(e => e.ko) };
	const undoDir = path.resolve(__dirname, '..', 'local', 'ingest_undo');
	fs.mkdirSync(undoDir, { recursive: true });
	const undoFile = path.join(undoDir, `${source}.json`);
	let prev = [];
	try { prev = JSON.parse(fs.readFileSync(undoFile, 'utf8')).entries || []; } catch (_) {}
	const keepPrev = prev.filter(e => !save.entries.some(x => x.ko === e.ko));   // newer undo wins per sentence
	fs.writeFileSync(undoFile, JSON.stringify({ ...save, entries: [...keepPrev, ...save.entries] }, null, 1) + '\n');
	console.log(`saved English and reads of ${save.entries.length} template(s) to local/ingest_undo/${source}.json (the next ingest of the same text restores the English)`);
	gone.forEach(id => delete overlay[id]);
	ta.writeLocalOriginals(overlay, ta.LOCAL_ORIGINALS_PATH, { replace: true });
	writeSrc(src);
	console.log('removed; re-ingest, then lock-source and en-set again');
}
/** Map Korean -> saved entry from local/ingest_undo/<source>.json, or null. */
function readUndoSave(source) {
	if (!source || source === true) return null;
	const f = path.resolve(__dirname, '..', 'local', 'ingest_undo', `${source}.json`);
	if (!fs.existsSync(f)) return null;
	return new Map((JSON.parse(fs.readFileSync(f, 'utf8')).entries || []).map(e => [e.ko, e]));
}
/** Units that appear in exactly one sentence of these sources and in no other template: a misread (길이 read as "length") hides
 * here, since a single-reading slot is never a suspect. Prints each with its sentence and a prompt to verify it. */
function onceUnits(sources) {
	const src = new Set(sources);
	const inSrc = new Map(), elsewhere = new Set();
	for (const t of vg.getAllVerifiedSentences()) {
		t.slots.forEach((sl, i) => {
			if (typeof sl.originalUnitId !== 'number') return;
			if (!src.has(t.source)) { elsewhere.add(sl.originalUnitId); return; }
			const list = inSrc.get(sl.originalUnitId) || [];
			if (!list.some(x => x.t === t)) list.push({ t, i });
			inSrc.set(sl.originalUnitId, list);
		});
	}
	return [...inSrc].filter(([id, list]) => list.length === 1 && !elsewhere.has(id)).map(([id, [x]]) => ({ id, t: x.t, slot: x.i }));
}
function cmdOnce(sources) {
	if (!sources.length) throw new Error('once needs one or more sources (e.g. ylr2u8 ygr2u8 ytp2u8)');
	const list = onceUnits(sources);
	if (!list.length) { console.log(`no unit appears only once in ${sources.join(', ')}`); return; }
	console.log(`These ${list.length} units appear in only one sentence (and no other template): verify that they belong in the chapter data`);
	console.log('(a misread hides here; fix with ingest-undo + --use or an analyzer fix):');
	for (const x of list) console.log(`  ${x.t.id.replace(/^vs_/, '')}.${x.slot}  ${x.t.slots[x.slot].originalSurface} = ${x.id} ${UNITS[x.id][D.Korean]} (${UNITS[x.id][D.English]})   in: ${x.t.originalKo}`);
}

/** Suspect reads settled by an ingest run (--accept/--use, standing reads): template slot -> unit id, in local/ingest_settled.json. */
const SETTLED_FILE = path.resolve(__dirname, '..', 'local', 'ingest_settled.json');
function readSettledReads() { return fs.existsSync(SETTLED_FILE) ? (JSON.parse(fs.readFileSync(SETTLED_FILE, 'utf8')).settled || {}) : {}; }
function writeSettledReads(add) {
	if (!Object.keys(add).length) return;
	fs.mkdirSync(path.dirname(SETTLED_FILE), { recursive: true });
	fs.writeFileSync(SETTLED_FILE, JSON.stringify({ note: 'vs_tune.js ingest: suspect reads decided at ingest (template.slot -> unit id); read-check hides them while the read stays. Private.', settled: { ...readSettledReads(), ...add } }, null, 1) + '\n');
}

function cmdReadCheck(source, flags = {}) {
	let n = 0, hidden = 0;
	const settled = flags.all ? {} : readSettledReads();
	for (const t of vg.getAllVerifiedSentences().filter(x => !source || x.source === source)) {
		for (const x of suspectReads(t)) {
			if (settled[`${t.id}.${x.slot}`] === t.slots[x.slot].originalUnitId) { hidden++; continue; }
			n++;
			const sl = t.slots[x.slot];
			console.log(`${t.id.replace(/^vs_/, '')}.${x.slot}  ${sl.originalSurface} = ${sl.originalUnitId} ${UNITS[sl.originalUnitId][D.Korean]}   | ${x.why}`);
		}
	}
	console.log(`${n} suspect read(s)${hidden ? `; ${hidden} more settled at ingest and unchanged (--all lists them)` : ''}`);
}

function cmdIngest(file, flags) {
	if (flags.pairs) return cmdIngestPairs(file, flags);
	const source = flags.source || 'minimal';
	const lines = fs.readFileSync(path.resolve(file), 'utf8').split(/\r?\n/);
	const existing = vg.getAllVerifiedSentences();
	const seenKo = new Set(existing.filter(t => t.source === source).map(t => t.originalKo));
	let seq = existing.filter(t => t.source === source).length;
	const usedIds = new Set(existing.map(t => t.id));
	const analyzer = require('../korean/analyzer/index.js');
	const index = analyzer.getIndex();
	const newRows = [];
	let rejected = 0;
	for (const line of lines) {
		const raw = line.trim();
		if (!raw || raw.startsWith('#')) continue;
		const [text, want] = raw.split('|').map(x => x.trim());
		const wantIds = want ? want.split(',').map(Number).filter(Number.isFinite) : [];
		if (seenKo.has(text)) { console.log(`SKIP dup   ${text}`); continue; }
		let id;
		do { seq++; id = `vs_${source}_${seq}`; } while (usedIds.has(id));
		const analyzed = analyzer.analyzeSentence(text, seq, index);
		const tpl = vg.extractVerifiedSentenceTemplate(analyzed, source, null, seq);
		if (!tpl) {
			seq--;
			rejected++;
			console.log(`REJECT     ${text}   ${rejectReason(analyzed)}`);
			continue;
		}
		const spelled = tpl.slots.map(s => s.originalSurface).join(' ');
		if (spellingKey(spelled) !== spellingKey(text)) {   // words lost in analysis (see pairsToTemplates)
			seq--;
			rejected++;
			console.log(`REJECT     ${text}   slots spell only "${spelled}" (words lost in analysis)`);
			continue;
		}
		tpl.id = id;
		tpl.title = `[${source} #${seq}]`;
		const miss = wantIds.filter(g => !tpl.grammarUnitIds.includes(g));
		const gtxt = tpl.grammarUnitIds.join(',');
		if (miss.length) {
			seq--;
			rejected++;
			console.log(`MISS       ${text}   analyzer found grammar [${gtxt}], expected ${miss.join(',')}`);
			continue;
		}
		seenKo.add(text);
		usedIds.add(id);
		newRows.push(vg.serializeCompactTemplate(tpl));
		console.log(`OK ${id.padEnd(16)} ${tpl.slots.length} slots  grammar [${gtxt}]  ${text}`);
	}
	console.log(`${newRows.length} accepted, ${rejected} rejected`);
	if (!newRows.length || flags['dry-run']) { if (flags['dry-run']) console.log('(dry run: nothing written)'); return; }
	appendTemplateRows(newRows);
	console.log(`appended ${newRows.length} templates to data/verified_sentences.js`);
}

// ---------------------------------------------------------------- English frames
const EN_IDX = (require('../data/verified_sentences.js').VERIFIED_TEMPLATE_SCHEMA || {}).English || 7;

/** Slot indexes whose word can change (not locked, pool > 1): a frame must give each one a placeholder. */
function varyingSlots(t) {
	return t.slots.map((s, i) => i).filter(i => !isLocked(t.slots[i]) && vg.getSlotCandidates(t.slots[i]).count > 1);
}

/** Problems with frame for template t: [] when usable. */
function frameProblems(t, frame) {
	const errs = vg.validateEnglishFrame(frame, t.slots.length);
	if (errs.length) return errs;
	const named = vg.englishFrameSlots(frame);
	const missing = varyingSlots(t).filter(i => !named.has(i));
	if (missing.length) errs.push(`slots that vary need a placeholder: ${missing.map(i => `{${i}} ${t.slots[i].originalSurface}`).join(', ')}`);
	const orig = vg.generateSentenceFromTemplate({ ...t, english: frame }, { varyMode: 'selected', unlockedSlots: [] });
	if (orig && orig.ok && !orig.enNaturalFramed) errs.push('the frame does not fill for the original sentence (a placeholder found no English)');
	return errs;
}

function editEnglish(src, id, frame) {
	const row = locateRow(src, id);
	const els = splitTop(src, row.start, row.end);
	const text = JSON.stringify(frame);
	if (els[EN_IDX]) return src.slice(0, els[EN_IDX].s) + text + src.slice(els[EN_IDX].e);
	if (els[6]) return src.slice(0, els[6].e) + ',' + text + src.slice(els[6].e);
	return src.slice(0, els[5].e) + ',null,' + text + src.slice(els[5].e);
}

function printFramed(t, count = 4) {
	const orig = vg.generateSentenceFromTemplate(t, { varyMode: 'selected', unlockedSlots: [] });
	if (orig && orig.ok) console.log(`  original  ${orig.ko}   | ${orig.enNatural}`);
	const seen = new Set([orig && orig.ko]);
	for (let k = 0, shown = 0; k < count * 6 && shown < count; k++) {
		const r = vg.generateSentenceFromTemplate(t, { varyMode: 'all', seedOffset: 101 + k * 17, variationIndex: k });
		if (!r || !r.ok || seen.has(r.ko)) continue;
		seen.add(r.ko); shown++;
		console.log(`  variant   ${r.ko}   | ${r.enNatural}`);
	}
}

function cmdEnBatch(flags) {
	const n = Number(flags.n || 25);
	const l = flags.loosened ? readLedger() : null;   // --loosened: only templates whose tag review is done (or has nothing to tune)
	const todo = criticalPathOrder(flags.save, true).filter(t => !t.english && (!l || !needsTags(t, l))).slice(0, n);
	console.log(`${todo.length} templates without an English frame (critical path order):\n`);
	for (const t of todo) {
		const orig = vg.generateSentenceFromTemplate(t, { varyMode: 'selected', unlockedSlots: [] });
		const vary = new Set(varyingSlots(t));
		console.log(`== ${t.id}  ${orig && orig.ok ? orig.ko : sentenceOf(t)}`);
		if (orig && orig.ok) console.log(`   literal: ${orig.enLiteral}`);
		t.slots.forEach((s, i) => {
			const u = U(s.originalUnitId);
			const g = (s.grammar || []).map(x => `${x.text}=${String(x.en || '').slice(0, 30)}`).join('; ');
			let alt = '';
			if (vary.has(i)) {
				const all = vg.getSlotCandidates(s).candidates.filter(x => x[D.Id] !== s.originalUnitId);
				const c = all.slice(0, 40).filter(x => realizeWith(t, i, x[D.Id]).ok).slice(0, all.length <= 15 ? 15 : 6);   // small pools (adverbs, places) in full
				alt = `  VARIES${all.length <= 15 ? ' (all)' : ', e.g.'} ${c.map(x => `${x[D.Korean]}=${String(x[D.English] || '').slice(0, 18)}`).join(', ')}`;
			}
			console.log(`   [${i}] ${s.originalSurface}  ${s.pos}  ${u ? u[D.Korean] + '=' + String(u[D.English] || '').slice(0, 30) : '?'}${g ? '  +' + g : ''}${alt || '  fixed'}`);
		});
		console.log('');
	}
}

function cmdEnSet(id, frame, flags) {
	const t = getTpl(id);
	const errs = frameProblems(t, frame);
	if (errs.length) { errs.forEach(e => console.log('REJECTED: ' + e)); process.exitCode = 1; return; }
	console.log(`== ${id}: ${flags['dry-run'] ? 'dry run, nothing written' : 'frame written'}`);
	if (!flags['dry-run']) writeSrc(editEnglish(readSrc(), id, frame));
	printFramed({ ...t, english: frame });
}

// en-set --file F: many frames in one run (one load, one write). All or nothing: any rejected line writes nothing.
function enSetFileProblems(text) {
	const rows = [];
	const errs = [];
	text.split(/\r?\n/).forEach((line, i) => {
		if (!line.trim() || line.startsWith('#')) return;
		const tab = line.indexOf('\t');
		if (tab < 0) { errs.push(`line ${i + 1}: expected id<TAB>frame`); return; }
		const raw = line.slice(0, tab).trim();
		const id = raw.startsWith('vs_') ? raw : 'vs_' + raw;
		const frame = line.slice(tab + 1).trim();
		const t = vg.getAllVerifiedSentences().find(x => x.id === id);
		if (!t) { errs.push(`line ${i + 1}: no template ${id}`); return; }
		for (const e of frameProblems(t, frame)) errs.push(`line ${i + 1} ${id}: ${e}`);
		rows.push([id, frame]);
	});
	return { rows, errs };
}

function cmdEnSetFile(file, flags) {
	const { rows, errs } = enSetFileProblems(fs.readFileSync(file, 'utf8'));
	if (errs.length) { errs.forEach(e => console.log('REJECTED: ' + e)); console.log(`${errs.length} problem(s); nothing written`); process.exitCode = 1; return; }
	if (!flags['dry-run']) {
		let src = readSrc();
		for (const [id, frame] of rows) src = editEnglish(src, id, frame);
		writeSrc(src);
	}
	console.log(`${rows.length} frame(s) ${flags['dry-run'] ? 'valid (dry run, nothing written)' : 'written'}`);
}

function enCheckProblems() {
	const out = [];
	for (const t of vg.getAllVerifiedSentences()) if (t.english) for (const e of frameProblems(t, t.english)) out.push(`${t.id}: ${e}`);
	return out;
}

function cmdEnCheck() {
	const p = enCheckProblems();
	p.forEach(x => console.log(x));
	const framed = vg.getAllVerifiedSentences().filter(t => t.english).length;
	console.log(p.length ? `${p.length} problems` : `ok: ${framed} frames valid`);
	if (p.length) process.exitCode = 1;
}

function cmdEnStatus(flags) {
	const all = vg.getAllVerifiedSentences();
	const framed = all.filter(t => t.english).length;
	const path = criticalPathOrder(flags.save, true);
	const firstGap = path.findIndex(t => !t.english);
	console.log(`english frames: ${framed} / ${all.length}; the first ${firstGap < 0 ? path.length : firstGap} templates on the critical path all have one`);
}

// ---------------------------------------------------------------- arg parsing
function parseArgs(argv) {
	const pos = [];
	const flags = {};
	const BOOL = new Set(['all', 'check', 'dry-run', 'summary', 'unsure', 'open', 'sync', 'deep', 'by-tag', 'low-yield', 'ok', 'critical-path', 'loosened', 'pairs']);
	for (let k = 0; k < argv.length; k++) {
		const a = argv[k];
		if (a.startsWith('--')) {
			const [key, val] = a.slice(2).split('=');
			if (val !== undefined) flags[key] = val;
			else if (BOOL.has(key)) flags[key] = true;
			else flags[key] = argv[++k];
		} else pos.push(a);
	}
	return { pos, flags };
}

function main() {
	const { pos, flags } = parseArgs(process.argv.slice(2));
	const [cmd, a, b, ...rest] = pos;
	const num = (x, name) => { const n = Number(x); if (!Number.isInteger(n)) throw new Error(`${name} must be an integer`); return n; };
	switch (cmd) {
	case 'list': return cmdList(flags);
	case 'show': return cmdShow(a, flags);
	case 'slot': return cmdSlot(a, num(b, 'slot'), flags);
	case 'gen': return cmdGen(a, b ? num(b, 'count') : 5, flags);
	case 'check': return process.exit(cmdCheck(a, [b, ...rest].join(' ')) ? 0 : 1);
	case 'tags': return cmdTags(a, num(b, 'slot'), rest, flags);
	case 'reset': return cmdReset(a, b === undefined ? undefined : num(b, 'slot'), flags);
	case 'rules': return cmdRules(a);
	case 'rule-add': return cmdRuleAdd(a, [b, ...rest].join(' '), flags);
	case 'rule-rm': return cmdRuleRm(a, num(b, 'rule number'), flags);
	case 'gaps': return cmdGaps(flags);
	case 'gap-classes': return cmdGapClasses();
	case 'coverage': return cmdCoverage(flags);
	case 'stats': return cmdStats(flags);
	case 'unit': return cmdUnit([a, b, ...rest].filter(x => x !== undefined));
	case 'fixture-rm': return cmdFixtureRm(a, flags);
	case 'expansions': return cmdExpansions(flags);
	case 'lock-source': return cmdLockSource(a, flags);
	case 'expansions-apply': return cmdExpansionsApply(a, flags);
	case 'expansion_choices': case 'expansion-choices': return cmdExpansionChoices([a, b, ...rest].filter(x => x !== undefined), flags);
	case 'only-add': return cmdOnlyAdd(a, num(b, 'slot'), rest.map(x => num(x, 'unitId')), flags);
	case 'expansion-rm': return cmdExpansionRm(a, num(b, 'slot'), rest.map(x => num(x, 'unitId')));
	case 'evidence': return cmdEvidence([a, b, ...rest].filter(x => x !== undefined));
	case 'ingest': return cmdIngest(a, flags);
	case 'ingest-undo': return cmdIngestUndo(a, flags);
	case 'read-check': return cmdReadCheck(a, flags);
	case 'once': return cmdOnce([a, b, ...rest].filter(x => x !== undefined));
	case 'batch': return cmdBatch(a, flags);
	case 'en-batch': return cmdEnBatch(flags);
	case 'en-set': return flags.file ? cmdEnSetFile(flags.file, flags) : cmdEnSet(a, [b, ...rest].join(' '), flags);
	case 'en-check': return cmdEnCheck();
	case 'en-status': return cmdEnStatus(flags);
	case 'done': return cmdDone(a, [b, ...rest].join(' ').trim(), flags);
	case 'fixture': return cmdFixture(a, num(b, 'slot'), num(rest[0], 'unitId'), rest[1], rest.slice(2).join(' ').trim(), flags);
	case 'fixtures': return cmdFixtures(flags);
	case 'human': return cmdHuman(a, b, rest.join(' ').trim(), flags);
	default: console.log(HELP);
	}
}

if (require.main === module) {
	try { main(); } catch (e) { console.error('error: ' + e.message); process.exit(2); }
}

module.exports = {
	enSetFileProblems,
	parseChoices,
	splitTop, locateRow, editSlotTags, editRules, rowText, kNameMap,
	GAP_CLASSES, RULE_KINDS, validateRule, exampleKo, reviewOrder, readLedger, isSlotFixture, slotAdmits, slotFixtureState, statsLines,
	varyingSlots, frameProblems, editEnglish, enCheckProblems, doneProblems, needsTags,
	onceUnits, splitSentences, parsePairsTsv, pairsToTemplates, substituteNames, suspectReads, parseSheet, applySheetAdds
};
