if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/exhaustive.js'); // failed runs -> test.js report
// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('../data/constants.js') : (typeof window !== 'undefined' ? window : {});

/**
 * exhaustive.js - Comprehensive Sentence Generation Engine & Linguistic Triage Dashboard
 *
 * Exhaustively exercises both Korean generation engines:
 *   1. Engine v2 (Unit-Based AST Generator): Generates dual-translated sentences across
 *      all 9 Parts of Speech with full AST provenance and semantic constraints.
 *   2. Engine v1 (Legacy Template Formulas): Expands all grammar formula permutations.
 *
 * Automatically inspects every sentence using `SentenceValidator` to discover:
 *   - Valency/transitivity mismatches (accusative with intransitive/passive/weather verbs)
 *   - Inanimate agent mismatches (inanimate nouns doing volitional human actions)
 *   - Redundant double objects in multi-word verb phrases
 *   - Classifier domain mismatches (e.g. counting humans with 개 or books with 마리)
 *   - AST provenance desync (mismatches between surface Korean, eojeols, and morpheme segments)
 *   - Unresolved template placeholders, particle alternations, or conjugation tags
 *
 * Produces a structured Triage Dashboard in `exhaustive_output.txt` prioritizing
 * any suspicious sentences in an LLM Agent Triage Queue for rapid review.
 *
 * USAGE:
 *   node tools/exhaustive.js [OPTIONS] [TAGS/SOURCES...]
 */

const fs = require('fs');
const { getPartOfSpeechCached, DATA_SCHEMA, cache, KR_EN_languageUnits, hasTag } = require('../data/data.js');
const {
	applyMorphology,
	getFilteredWords,
	setCurrentUsageFilter,
	generateTemplateTokenOptions,
	getTotalOptionsCut,
	resetTotalOptionsCut,
	markUnitUsed,
	getUsedUnitIds,
	resetUsedUnits,
	generateSemanticSentence,
	reconstructFromLanguageUnitTree,
	encodeLanguageUnitIds,
	findGrammarUnitForTemplate,
	parseSemanticVector,
	getPronunciation,
	generateSentencesForUnit,
	validateSentenceAST,
	validateSentenceString,
	setRandomSeed,
	getRandomSeed
} = require('../korean/index.js');

function printHelp() {
	console.log(`exhaustive.js - Exhaustive Korean sentence generator & linguistic validation dashboard

USAGE:
  node tools/exhaustive.js [OPTIONS] [TAGS/SOURCES...]

OPTIONS:
  --id <id|id1,id2,...>  Filter testing to specific language unit ID(s)
  --range <start>-<end>  Filter testing to a range of IDs (e.g. 0-40 or 0..40)
  --pos <pos>            Filter testing to a specific Part of Speech (e.g. Noun, Adverb)
  --unit, --ast          Run only Unit AST sentence generation (Engine v2)
  --legacy, --templates  Run only Legacy Template formula generation (Engine v1)
  --tokens, --lut        Show encoded Language Unit Tree tokens for generated sentences
  --pronunciation, --pr  Show phonetic pronunciation in brackets
  --seed <number>        Deterministic PRNG seed (default: Date.now() timestamp)
  --sentence <number>    How many sentences to generate for each unit with ASTs (default: 3)
  --eng <mode>           How to display English translations for ASTs (choices: none, enNat, enLit, all) (default: all)
  -o, --output <filename>Output file
  -h, --help             Show this help message

PATTERN SEARCH (bug hunting; a different mode: prints matching sentences only, no dashboard):
  --match <regex>        Sample each in-scope unit (--id/--range/--pos/sources) and print the sentences that match <regex>
                         (JavaScript syntax, Hangul fine), with seed, V (verified template) / G (generator) and the unit
  --seeds <n>            Seeds per unit for --match (default 30; 3 sentences per seed, seedOffset = seed, as the app does)
  --game                 With --match: fc2's own options in a fresh game (unlocked units only, names, slot bias;
                         test/golden_lib.js gameOptions) instead of none. Bad sentences can need the game's smaller pools.
  --match uses shared/sentence_adapter.js (the app's path). The dashboard modes call the engine directly, and with --id they
  also limit the filler words to those ids, so they do not show what the app shows.

TEMPLATE PERMUTATIONS (deterministic; every combination instead of a random sample):
  --permute              Every combination of the verified templates' slot pools (the pools the game and vs_tune.js use).
                         Templates in data order, the last slot changing fastest: combination #k is computed directly, so
                         a range costs only its own size. Each line: #k, template, unit id per slot, ok | INVALID <reason>, Korean.
                         INVALID = the validator rejects it (the game never shows it; a pool may be too broad).
                         ok but wrong Korean = a bug to flag (triage_flags.js add) or a slot to tighten (vs_tune.js).
  --from <k>             First combination to print (default 0)      --count <n>   How many lines to print (default 50)
  --total                Only count: the size of the space and its 10 largest templates (pool sizes per slot)
  --template <id,...>    Only these templates          --id <unit,...>  Only combinations that contain one of these units
  --save <file>          Only units unlocked in that fc2 backup (local/GameSave_*.json); a template is skipped when a slot has none
  --fix <i=U,...>        Hold slot i to unit U          --vary <i,...>   Vary only these slots (the rest keep the original word)
  --invalid              Print only INVALID combinations;  --match <regex> filters the printed Korean too
  Real time: about 10 ms per combination. The whole space is about 290,000 (about 9,000 with one player's unlocked units).

GENERATOR CHOICE POINTS (the fallback generator, "G" sentences; templates: --permute):
  --pools                For each --id unit: every choice the generator made over --seeds seeds (pickRandom call sites,
                         with file:line), the pool size, the units in it and how often each was picked. A wrong word in a
                         pool ("objects of 사다/팔다: 북쪽") shows here before any sentence does.
  --show <n>             Pool members to list per choice point (default 30; 0 = none)
  --game | --save <file> The game's options (a fresh game | that player's game) instead of none
  --walk                 For each --id unit (one to five): walk the generator's choice tree depth-first and print each new
                         sentence with its path (choice indices; 0*42 = 42 zeros). Every pickRandom (and seededRandom, as
                         --rng-buckets values) is scripted, so a path replays exactly. Choices that do not change the sentence
                         (retries, discarded candidates) are found by a probe and not branched (--no-probe: branch on all).
  --width <w>            Options tried per choice point: all when the pool has <= w, else w evenly spaced (default 4)
  --depth <d>            Branching choice points per path; later ones take their first option (default 12)
  --leaves <n>           Generator runs before stopping (default 2000; about 30 ms each, plus a probe per new path shape)
  --count <n>            Sentences to print (stops earlier); --all-leaves prints repeats too; --match <regex> filters
  --after <path>         Resume after that leaf (the "resume with" line); paths belong to one set of options
  --rng-buckets <k>      seededRandom values per call: (i+0.5)/k (default 2; few G paths call it)

EXAMPLES:
  node tools/exhaustive.js                     # Test full curriculum (both engines)
  node tools/exhaustive.js SUOBI01             # Scope to source SUOBI01
  node tools/exhaustive.js --id 361            # Test unit ID 361 (이, teeth)
  node tools/exhaustive.js --pos Adverb        # Test all Adverb units
  node tools/exhaustive.js --range 0-40        # Test units in ID range 0..40
  node tools/exhaustive.js --match "쪽(을|이) (사|샀|팔|많)" --id 2087,2088,2089 --seeds 40   # is a direction bought or counted?
  node tools/exhaustive.js --match "을 (샀|팔)" --pos Noun --seeds 5 --game   # every noun, game options: what gets bought or sold
  node tools/exhaustive.js --match "." --id 1295 --seeds 10              # just list sentences for one unit (app path)
  node tools/exhaustive.js --permute --total                              # how big is the template space?
  node tools/exhaustive.js --permute --save local/GameSave_20261205.json --from 4000 --count 200   # a range of one player's space
  node tools/exhaustive.js --permute --id 2087 --count 100                # every template sentence that contains 북쪽
  node tools/exhaustive.js --permute --template vs_80 --invalid --count 20   # which combinations the validator rejects
  node tools/exhaustive.js --permute --template vs_34 --fix 4=213         # hold a slot, vary the rest
  node tools/exhaustive.js --pools --id 2087 --seeds 20                   # 북쪽's verb, adjective and subject pools
  node tools/exhaustive.js --pools --id 2087 --save local/GameSave_20261205.json   # the same with one player's unlocked units
  node tools/exhaustive.js --walk --id 100 --count 40                     # 어디: the first 40 distinct G sentences, in tree order
  node tools/exhaustive.js --walk --id 100 --width 20 --after 0*42.91.14  # wider verb sample, resuming where a run stopped
  node tools/exhaustive.js --walk --id 2087 --game --match '북쪽[을를]'    # only the sentences that use 북쪽 as an object
`);
}

// --- CLI Option Parsing ---
let showTokens = false;
let showPronunciation = false;
let modeOnlyUnit = false;
let modeOnlyLegacy = false;
let targetPosFilter = null;
let requestedTags = undefined;
let cliSeed = null;
let showEnglishTranslations = "all";
let sentenceCount = 3;
let outputFile = undefined;
let matchRe = null, matchSeeds = 30, matchGame = false;
let pools = false, poolShow = 30;
let walk = false, walkWidth = 4, walkDepth = 12, walkBuckets = 2, walkLeaves = 2000, walkAfter = null, walkAll = false, walkProbe = true;
let permute = false, permTemplates = null, permSave = null, permFrom = 0, permCount = 50, permTotal = false, permInvalid = false;
const permFix = new Map();
let permVary = null;

function showEnglishTranslationsTokenParse(val) {
	switch (val.toLowerCase()) {
		case "none": case "": showEnglishTranslations = ""; break;
		case "ennat": showEnglishTranslations = "enNat"; break;
		case "enlit": showEnglishTranslations = "enLit"; break;
		case "all": showEnglishTranslations = "all"; break;
		default: console.log("unknown `eng` value. should be none, enNat, enLit, or all (default)"); break;
	}
}
if (process.argv.length > 2) {
	for (let i = 2; i < process.argv.length; ++i) {
		const arg = process.argv[i];
		if (arg === '-h' || arg === '--help' || arg === 'help') {
			printHelp();
			process.exit(0);
		}
		if (arg === '--seed' || arg === '-seed') {
			const val = parseInt(process.argv[++i], 10);
			if (!isNaN(val)) cliSeed = val;
			continue;
		}
		if (arg.startsWith('--seed=')) {
			const val = parseInt(arg.slice(7), 10);
			if (!isNaN(val)) cliSeed = val;
			continue;
		}
		if (arg === '--sentence' || arg === '-sentence') {
			sentenceCount = parseInt(process.argv[++i], 10);
			continue;
		}
		if (arg.startsWith('--sentence=')) {
			sentenceCount = parseInt(arg.slice(11), 10);
			continue;
		}
		if (arg === '--output' || arg === '-o') {
			outputFile = process.argv[++i];
			continue;
		}
		if (arg.startsWith('--output=')) {
			outputFile = arg.slice(9);
			continue;
		}
		if (arg === '--eng' || arg === '-eng') {
			showEnglishTranslationsTokenParse(process.argv[++i]);
			continue;
		}
		if (arg.startsWith('--eng=')) {
			showEnglishTranslationsTokenParse(arg.slice(6));
			continue;
		}
		if (arg === '--tokens' || arg === '--token' || arg === '--lut' || arg === 'tokens') {
			showTokens = true;
			continue;
		}
		if (arg === '--pronunciation' || arg === '--pronounce' || arg === '--pr' || arg === '--pron' || arg === 'pronunciation') {
			showPronunciation = true;
			continue;
		}
		if (arg === '--unit' || arg === '--ast') {
			modeOnlyUnit = true;
			continue;
		}
		if (arg === '--legacy' || arg === '--templates') {
			modeOnlyLegacy = true;
			continue;
		}
		if (arg === '--match') { matchRe = new RegExp(process.argv[++i]); continue; }
		if (arg === '--permute') { permute = true; continue; }
		if (arg === '--pools') { pools = true; continue; }
		if (arg === '--walk') { walk = true; continue; }
		if (arg === '--width') { walkWidth = Math.max(1, parseInt(process.argv[++i], 10) || 1); continue; }
		if (arg === '--depth') { walkDepth = Math.max(0, parseInt(process.argv[++i], 10) || 0); continue; }
		if (arg === '--rng-buckets') { walkBuckets = Math.max(1, parseInt(process.argv[++i], 10) || 1); continue; }
		if (arg === '--leaves') { walkLeaves = Math.max(1, parseInt(process.argv[++i], 10) || 1); continue; }
		if (arg === '--after') { walkAfter = process.argv[++i]; continue; }
		if (arg === '--all-leaves') { walkAll = true; continue; }
		if (arg === '--no-probe') { walkProbe = false; continue; }
		if (arg === '--show') { poolShow = Math.max(0, parseInt(process.argv[++i], 10) || 0); continue; }
		if (arg === '--template') { permTemplates = new Set(process.argv[++i].split(',').map(x => x.trim())); continue; }
		if (arg === '--save') { permSave = process.argv[++i]; continue; }
		if (arg === '--from') { permFrom = Math.max(0, parseInt(process.argv[++i], 10) || 0); continue; }
		if (arg === '--count') { permCount = Math.max(0, parseInt(process.argv[++i], 10) || 0); continue; }
		if (arg === '--total') { permTotal = true; continue; }
		if (arg === '--invalid') { permInvalid = true; continue; }
		if (arg === '--fix') { for (const kv of process.argv[++i].split(',')) { const [k, v] = kv.split('='); permFix.set(Number(k), Number(v)); } continue; }
		if (arg === '--vary') { permVary = new Set(process.argv[++i].split(',').map(Number)); continue; }
		if (arg === '--seeds') { matchSeeds = parseInt(process.argv[++i], 10) || 30; continue; }
		if (arg === '--game') { matchGame = true; continue; }
		if (arg === '--pos') {
			targetPosFilter = process.argv[++i];
			continue;
		}
		if (arg === '--id' || arg === '-id') {
			const val = process.argv[++i];
			if (val) {
				if (!requestedTags) requestedTags = {};
				if (!requestedTags._ids) requestedTags._ids = new Set();
				val.split(',').forEach(idStr => {
					const num = parseInt(idStr.trim(), 10);
					if (!isNaN(num)) requestedTags._ids.add(num);
				});
			}
			continue;
		}
		if (arg === '--range' || arg === '-range') {
			const val = process.argv[++i];
			if (val) {
				const match = val.match(/^(\d+)(?:\.\.|-)(\d+)$/);
				if (match) {
					if (!requestedTags) requestedTags = {};
					if (!requestedTags._ids) requestedTags._ids = new Set();
					const start = parseInt(match[1], 10);
					const end = parseInt(match[2], 10);
					for (let n = Math.min(start, end); n <= Math.max(start, end); n++) {
						requestedTags._ids.add(n);
					}
				}
			}
			continue;
		}
		const posTags = getPartOfSpeechCached(arg);
		if (posTags.length > 0 || cache[arg]) {
			if (!requestedTags) requestedTags = {};
			console.log(arg + " " + (posTags.length > 0 ? posTags : "Source"));
			requestedTags[arg] = true;
		} else {
			console.log(arg + " [Not found]");
		}
	}
}

const runSeed = cliSeed !== null ? cliSeed : Date.now();
setRandomSeed(runSeed);
console.log(`[PRNG] Deterministic Seed: ${runSeed}${cliSeed !== null ? ' (CLI override)' : ' (Timestamp default)'}`);

setCurrentUsageFilter(requestedTags);
resetUsedUnits();

// --- Scope Determination ---
let inScopeUnits = KR_EN_languageUnits;
if (requestedTags) {
	if (requestedTags._ids && requestedTags._ids.size > 0) {
		inScopeUnits = KR_EN_languageUnits.filter(u => requestedTags._ids.has(u[DATA_SCHEMA.Id]));
	} else {
		inScopeUnits = KR_EN_languageUnits.filter(u => {
			const src = u[DATA_SCHEMA.Source];
			if (requestedTags[src]) return true;
			const tags = u[DATA_SCHEMA.SemanticTags];
			if (tags) {
				for (const t of tags) {
					if (requestedTags[t]) return true;
				}
			}
			return false;
		});
	}
}

if (targetPosFilter) {
	inScopeUnits = inScopeUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === targetPosFilter);
}

// --- Generator tree walk (--walk): the fallback generator's choices explored in a fixed order, with limits ---
if (walk) {
	runWalk();
	process.exit(0);
}

/**
 * Depth-first walk of the fallback generator's choice tree for each --id unit (an "odometer"). Every pickRandom (pool of known size)
 * and every seededRandom (--rng-buckets K values (i+0.5)/K: K branches) is scripted through opt-in oracles
 * (argument_concord.setPickOracle, state.setRandomOracle). A run replays a prefix of choices and takes the first allowed option
 * past it, recording each choice point's size; the next run advances the deepest choice that still has an allowed option. Limits:
 * --width (options per choice: all when the pool is that small, else evenly spaced), --depth (only the first D choices branch; later
 * ones take their first option), --leaves (generator runs), --count (distinct sentences printed). A leaf's path (choice indices,
 * dot-separated) resumes the walk: --after <path>. Options: none (every unit), --game (a fresh game) or --save <backup>.
 * Templates are not walked (useAstOnly; see --permute).
 */
function runWalk() {
	const ac = require('../korean/concord/argument_concord.js'), st = require('../korean/state.js'), adapter = require('../shared/sentence_adapter.js');
	const korean = require('../korean/index.js');
	const units = inScopeUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] !== 'Alias');
	if (!units.length) { console.log('[walk] no unit in scope: pass --id <unit id or Korean>'); return; }
	if (units.length > 5) { console.log(`[walk] ${units.length} units in scope: walk one to five with --id`); return; }
	// Paths print runs of three or more zeros as 0*N (0*42.45.0.14 = 42 zeros, then 45, 0, 14); --after reads both forms.
	const encodePath = ids => ids.join('.').replace(/(^|\.)0(?:\.0){2,}(?=\.|$)/g, (m, lead) => `${lead}0*${(m.length - lead.length + 1) / 2}`);
	const decodePath = str => str.split('.').flatMap(x => /^0\*\d+$/.test(x) ? Array(parseInt(x.slice(2), 10)).fill(0) : [Number(x)]);
	const allowed = n => n <= walkWidth ? Array.from({ length: n }, (_, i) => i) : [...new Set(Array.from({ length: walkWidth }, (_, i) => Math.floor(i * n / walkWidth)))];
	for (const u of units) {
		const id = u[DATA_SCHEMA.Id], opts = { ...gameOptionsFor(id), useAstOnly: true };
		delete opts.seedOffset;
		const runOnce = prefix => {
			const trace = [];
			const take = (kind, n) => {
				if (n <= 1) return 0;   // no branch: not a choice point, not in the path
				const pos = trace.length;
				let idx = pos < prefix.length ? prefix[pos] : 0;
				if (idx >= n) idx = n - 1;
				trace.push({ kind, n, idx });
				return idx;
			};
			const prevPick = ac.setPickOracle(n => take('p', n));
			const prevRng = st.setRandomOracle(() => (take('r', walkBuckets) + 0.5) / walkBuckets);
			let list = [];
			try {
				if (typeof korean.resetUsedUnits === 'function') korean.resetUsedUnits();
				st.setRandomSeed(1);
				list = Array.from(adapter.generateSentencesForUnit(id, 1, opts));
			} catch (_) { /* no sentence on this path */ } finally { ac.setPickOracle(prevPick); st.setRandomOracle(prevRng); }
			return { trace, ko: list[0] ? String(list[0].ko || '').trim() : '' };
		};
		// Probe: which choice points of a path change the sentence on their own (the rest are retries, discarded candidates or
		// no-ops). Only those branch, and --depth counts them. Probed once per path shape (the sizes of its choice points), since an
		// earlier choice can add or remove later ones. A heuristic: a point that matters only together with another one is missed.
		const probes = new Map();
		const relevantFor = (trace, ko) => {
			if (!walkProbe) return null;
			const key = trace.map(t => t.kind + t.n).join(' ');
			if (probes.has(key)) return probes.get(key);
			const set = new Set();
			trace.forEach((t, j) => {
				const ids = trace.map(x => x.idx);   // only choice j changes; the later ones keep their values
				const al = t.kind === 'r' ? Array.from({ length: t.n }, (_, i) => i) : allowed(t.n);
				if (al.some(v => v !== t.idx && runOnce([...ids.slice(0, j), v, ...ids.slice(j + 1)]).ko !== ko)) set.add(j);
			});
			probes.set(key, set);
			return set;
		};
		const branching = (trace, ko) => {
			const rel = relevantFor(trace, ko), out = [];
			for (let j = 0; j < trace.length && out.length < walkDepth; j++) if (!rel || rel.has(j)) out.push(j);
			return out;
		};
		const next = (trace, ko) => {
			const pts = branching(trace, ko);
			for (let q = pts.length - 1; q >= 0; q--) {
				const j = pts[q];
				const al = trace[j].kind === 'r' ? Array.from({ length: trace[j].n }, (_, i) => i) : allowed(trace[j].n);
				const k = al.indexOf(trace[j].idx);
				if (k >= 0 && k + 1 < al.length) return [...trace.slice(0, j).map(t => t.idx), al[k + 1]];
			}
			return null;
		};
		let prefix = [];
		if (walkAfter) {   // resume: replay the given leaf, then step past it
			const r = runOnce(decodePath(walkAfter));
			prefix = next(r.trace, r.ko);
		}
		const first = runOnce(prefix || []);
		const pts = branching(first.trace, first.ko), rel = relevantFor(first.trace, first.ko);
		const shape = pts.map(j => `${first.trace[j].kind}${first.trace[j].n}@${j}`).join(' ');
		const est = pts.reduce((p, j) => p * (first.trace[j].kind === 'r' ? first.trace[j].n : allowed(first.trace[j].n).length), 1);
		const nRel = rel ? rel.size : first.trace.length;
		console.log(`[walk] #${id} ${u[DATA_SCHEMA.Korean]}: ${first.trace.length} choice point(s) on the first path${rel ? `, ${nRel} change the sentence (probe)` : ''}; walked (kind size @position; p = pick, r = random): ${shape || '-'}${nRel > pts.length ? ` (+${nRel - pts.length} past --depth ${walkDepth})` : ''}`);
		console.log(`[walk] limits: --width ${walkWidth} --depth ${walkDepth} --rng-buckets ${walkBuckets} --leaves ${walkLeaves}; the first path's walked choices span ~${est.toExponential(1)} leaves; ${permSave ? `options of ${permSave}` : matchGame ? 'game options (fresh game)' : 'no options'}`);
		const seen = new Set();
		let leaves = 0, printed = 0, lastPath = '', cur = prefix === null ? null : { prefix: prefix || [], res: first }, empty = 0;
		while (cur && leaves < walkLeaves && printed < permCount) {
			const { res } = cur;
			leaves++;
			lastPath = encodePath(res.trace.map(t => t.idx));
			if (!res.ko) empty++;
			else if ((walkAll || !seen.has(res.ko)) && (!matchRe || matchRe.test(res.ko))) { console.log(`${lastPath || '-'}\t${res.ko}`); printed++; }
			if (res.ko) seen.add(res.ko);
			const p = next(res.trace, res.ko);
			cur = p ? { prefix: p, res: runOnce(p) } : null;
		}
		const why = !cur ? 'the tree (within the limits) is done' : leaves >= walkLeaves ? `--leaves ${walkLeaves} reached` : `--count ${permCount} printed`;
		console.log(`[walk] ${leaves} leaves, ${probes.size} path shape(s) probed, ${seen.size} distinct sentence(s), ${empty} path(s) without a sentence; stopped: ${why}${cur ? `; resume with --after ${lastPath}` : ''}`);
	}
}

// --- Generator choice points (--pools): what the generator could pick at each step for a unit ---
if (pools) {
	runPools();
	process.exit(0);
}

/** Options for a unit as the game passes them: --save <file> (that game), --game (a fresh game), else none (every unit). */
function gameOptionsFor(id) {
	if (permSave) {
		if (!gameOptionsFor.core) {
			const sim = require('./fc2_sim.js'), sm = sim.createSim({ seed: 1 });
			sim.loadInto(sm, require('fs').readFileSync(permSave, 'utf8'));
			gameOptionsFor.core = sm.core;
		}
		const core = gameOptionsFor.core, base = core.g.owned;
		core.g.owned = base.includes(id) ? base : [...base, id];
		try { return core.genOptions(id); } finally { core.g.owned = base; }
	}
	return matchGame ? require('../test/golden_lib.js').gameOptions(id) : {};
}

/**
 * For each in-scope unit (--id), generates its sentences over --seeds seeds as the app does and records every pickRandom (the
 * generator's choice points: argument_concord.setPickRecorder): the calling function, the pool's size range, the units (or values) in
 * it and how often each was picked. A wrong word in a pool ("objects of 사다: ... 북쪽") shows here before any sentence does.
 * Verified-template slots are not listed (see --permute); this is the fallback generator ("G" sentences).
 */
function runPools() {
	const ac = require('../korean/concord/argument_concord.js'), adapter = require('../shared/sentence_adapter.js');
	const units = inScopeUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] !== 'Alias');
	if (units.length > 20) { console.log(`[pools] ${units.length} units in scope: narrow it with --id (pools print per unit)`); return; }
	const label = x => Array.isArray(x) ? `${x[DATA_SCHEMA.Korean]}#${x[DATA_SCHEMA.Id]}` : (x && typeof x === 'object' ? JSON.stringify(x).slice(0, 40) : String(x));
	for (const u of units) {
		const id = u[DATA_SCHEMA.Id], sites = new Map();
		let g = 0, v = 0;
		const examples = [];
		ac.setPickRecorder((pool, chosen) => {
			const frame = (new Error().stack.split('\n')[3] || '').trim().replace(/^at /, '');
			const m = /^(\S+) \((?:.*[\\/])?([^\\/]+):(\d+):\d+\)$/.exec(frame);
			const site = m ? `${m[1]} (${m[2]}:${m[3]})` : frame;
			const e = sites.get(site) || { n: 0, min: Infinity, max: 0, members: new Map(), picked: new Map() };
			e.n++; e.min = Math.min(e.min, pool.length); e.max = Math.max(e.max, pool.length);
			for (const x of pool) e.members.set(label(x), (e.members.get(label(x)) || 0));
			if (chosen !== null && chosen !== undefined) e.picked.set(label(chosen), (e.picked.get(label(chosen)) || 0) + 1);
			sites.set(site, e);
		});
		try {
			for (let sd = 1; sd <= matchSeeds; sd++) {
				setRandomSeed(sd);
				let list = [];
				try { list = Array.from(adapter.generateSentencesForUnit(id, 3, { ...gameOptionsFor(id), seedOffset: sd % 997 })); } catch (_) { /* none */ }
				for (const x of list) { if (x.isVerifiedStructure) v++; else { g++; if (examples.length < 3 && !examples.includes(x.ko)) examples.push(x.ko); } }
			}
		} finally { ac.setPickRecorder(null); }
		console.log(`\n[pools] #${id} ${u[DATA_SCHEMA.Korean]} (${u[DATA_SCHEMA.PartofSpeech]}): ${matchSeeds} seeds, ${g} generator + ${v} template sentences, ${sites.size} choice point(s); ${permSave ? `options of ${permSave}` : matchGame ? 'game options (fresh game)' : 'no options'}`);
		if (examples.length) console.log(`  e.g. ${examples.join(' | ')}`);
		for (const [site, e] of [...sites].sort((a, b) => b[1].n - a[1].n)) {
			const members = [...e.members.keys()], picked = [...e.picked].sort((a, b) => b[1] - a[1]);
			console.log(`  ${site}: ${e.n} pick(s), pool ${e.min === e.max ? e.min : `${e.min}-${e.max}`}${members.length > e.max ? ` (${members.length} distinct over all picks)` : ''}`);
			console.log(`    picked: ${picked.slice(0, 12).map(([k, n]) => `${k} x${n}`).join(', ')}${picked.length > 12 ? ` (+${picked.length - 12})` : ''}`);
			if (poolShow) console.log(`    pool:   ${members.slice(0, poolShow).join(' ')}${members.length > poolShow ? ` ... (+${members.length - poolShow}; --show N)` : ''}`);
		}
	}
}

// --- Template permutations (--permute): every combination of verified-template slot pools, in a fixed order ---
if (permute) {
	runPermute();
	process.exit(0);
}

/**
 * Enumerates verified-template sentences deterministically. The space is, per template, the product of its slot pools
 * (vg.getSlotCandidates, the same pools the game and tools/vs_tune.js use); templates follow data order and, inside one, the last
 * slot changes fastest (mixed radix), so combination #k is computed directly and --from K costs nothing. Constraints shrink the
 * pools before counting: --save (unlocked units only; a slot with none makes the template unusable, as in the game), --template,
 * --id (only combinations that contain one of these units: that unit is fixed in each slot that can take it), --fix i=U, --vary.
 */
function runPermute() {
	const vg = require('../korean/generation/verified_sentence_generator.js');
	const owned = permSave ? new Set((JSON.parse(require('fs').readFileSync(permSave, 'utf8')).game || {}).owned || []) : null;
	const ids = requestedTags && requestedTags._ids && requestedTags._ids.size ? [...requestedTags._ids] : null;
	const spaces = [];   // { t, pools: [[unitId...]...], size, note }
	let unusable = 0;
	for (const t of vg.getVerifiedTemplatesShared()) {
		if (permTemplates && !permTemplates.has(t.id)) continue;
		const base = t.slots.map((slot, i) => {
			const orig = typeof slot.originalUnitId === 'number' ? [slot.originalUnitId] : [];
			if (permVary && !permVary.has(i)) return orig;
			if (permFix.has(i)) return [permFix.get(i)];
			let pool = vg.getSlotCandidates(slot).candidates.map(u => u[DATA_SCHEMA.Id]).sort((a, b) => a - b);
			if (!pool.length) pool = orig;
			if (owned) pool = pool.filter(u => owned.has(u));
			return pool;
		});
		if (base.some(p => !p.length)) { unusable++; continue; }
		const subspaces = ids ? base.flatMap((p, i) => ids.filter(u => p.includes(u)).map(u => ({ pools: base.map((q, j) => (j === i ? [u] : q)), note: `#${u} in slot ${i}` }))) : [{ pools: base, note: '' }];
		for (const sp of subspaces) spaces.push({ t, pools: sp.pools, note: sp.note, size: sp.pools.reduce((n, p) => n * p.length, 1) });
	}
	const total = spaces.reduce((n, sp) => n + sp.size, 0);
	console.log(`[permute] ${spaces.length} template space(s), ${total} combination(s)${owned ? `, unlocked units of ${permSave} only` : ''}; ${unusable} template(s) skipped (a slot with no candidate)`);
	if (permTotal) {
		for (const sp of spaces.slice().sort((a, b) => b.size - a.size).slice(0, 10)) console.log(`  ${sp.t.id}${sp.note ? ` (${sp.note})` : ''}: ${sp.size} = ${sp.pools.map(p => p.length).join(' x ')}`);
		return;
	}
	let k = 0, printed = 0, scanned = 0, bad = 0;
	for (const sp of spaces) {
		if (k + sp.size <= permFrom) { k += sp.size; continue; }
		for (let local = Math.max(0, permFrom - k); local < sp.size; local++) {
			if (printed >= permCount) break;
			const choice = [];
			let r = local;
			for (let i = sp.pools.length - 1; i >= 0; i--) { const n = sp.pools[i].length; choice[i] = sp.pools[i][r % n]; r = Math.floor(r / n); }
			const forcedUnits = {};
			choice.forEach((u, i) => { if (typeof u === 'number') forcedUnits[i] = u; });
			const res = vg.generateSentenceFromTemplate(sp.t, { varyMode: 'all', forcedUnits });
			scanned++;
			const errs = res && res.validation && res.validation.errors ? res.validation.errors : [];
			const ok = Boolean(res && res.ok), msg = errs[0] ? String(errs[0].message || '') : String((res && res.message) || '');
			// an invalid result has no ko; the validator quotes the sentence it rejected
			const ko = (res && res.ko) || ((/"([^"]+)"/.exec(msg) || [])[1] || '');
			if (!ok) bad++;
			const why = ok ? 'ok' : `INVALID ${errs[0] && errs[0].code ? errs[0].code + ': ' : ''}${msg.replace(/\s*in: ".*$/, '').slice(0, 90)}`;
			if ((!permInvalid || !ok) && (!matchRe || matchRe.test(ko))) {
				console.log(`#${k + local}\t${sp.t.id}\t${choice.join(',')}\t${why}\t${ko}`);
				printed++;
			}
		}
		k += sp.size;
		if (printed >= permCount) break;
	}
	console.log(`[permute] printed ${printed}, realized ${scanned} from #${permFrom} (${bad} invalid); resume with --from ${permFrom + scanned}`);
}

// --- Pattern search (--match): the app's generation path, matching sentences only, then exit ---
if (matchRe) {
	const adapter = require('../shared/sentence_adapter.js');
	const golden = matchGame ? require('../test/golden_lib.js') : null;
	const units = inScopeUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] !== 'Alias');
	let total = 0, hits = 0;
	console.log(`[match] /${matchRe.source}/ over ${units.length} unit(s), ${matchSeeds} seeds each, ${matchGame ? 'game options (fresh game)' : 'no options'}`);
	for (const u of units) {
		const id = u[DATA_SCHEMA.Id], seen = new Map();
		for (let s = 1; s <= matchSeeds; s++) {
			setRandomSeed(s);
			let list = [];
			try { list = Array.from(adapter.generateSentencesForUnit(id, 3, { ...(golden ? golden.gameOptions(id) : {}), seedOffset: s % 997 })); } catch (_) { /* no sentences */ }
			for (const x of list) {
				total++;
				const ko = String(x.ko || '').trim();
				if (matchRe.test(ko) && !seen.has(ko)) seen.set(ko, `seed ${s} ${x.isVerifiedStructure ? 'V' : 'G'}`);
			}
		}
		for (const [ko, where] of seen) { hits++; console.log(`#${id} ${u[DATA_SCHEMA.Korean]}\t${where}\t${ko}`); }
	}
	console.log(`[match] ${hits} distinct matching sentence(s) in ${total} generated`);
	process.exit(0);
}

// --- Tracking State ---
let validatedSentencesCount = 0;
let validationErrors = 0;
let validationWarnings = 0;
const triageQueue = [];

function registerTriageIssue(item) {
	triageQueue.push(item);
}

// --- Semantic Vector Integrity Check ---
function validateSemanticVectors() {
	const allPos = [K.NOUN, K.ACTION_VERB, K.DESCRIPTIVE_VERB, K.POS_ADVERB, K.POS_GRAMMAR];
	let totalCount = 0;
	let taggedCount = 0;
	let invalidCount = 0;

	allPos.forEach(pos => {
		getFilteredWords(pos).forEach(unit => {
			totalCount++;
			const raw = unit[DATA_SCHEMA.SemanticData];
			if (raw && raw !== "") {
				taggedCount++;
				try {
					if (typeof raw === 'string') JSON.parse(raw);
				} catch (e) {
					invalidCount++;
					console.error(`Invalid SemanticData JSON for ${unit[DATA_SCHEMA.Korean]}:`, raw);
				}
			}
		});
	});

	console.log(`Semantic Vector Status: ${taggedCount}/${totalCount} units have semantic vectors (${invalidCount} JSON errors).`);
}

validateSemanticVectors();

// =========================================================================
// Engine v2: AST Unit-Based Exhaustive Sentence Generation
// =========================================================================
let astOutputStr = "";
let astGeneratedCount = 0;

if (!modeOnlyLegacy) {
	const totalUnitsToTest = inScopeUnits.length;
	console.log(`\n[Engine v2: AST Sentence Generation] Processing ${totalUnitsToTest} in-scope units...`);

	inScopeUnits.forEach((unit, idx) => {
		if ((idx + 1) % 200 === 0 || idx + 1 === totalUnitsToTest) {
			process.stdout.write(`\rGenerating AST sentences: ${idx + 1}/${totalUnitsToTest} units processed...`);
		}

		markUnitUsed(unit);
		const genRes = generateSentencesForUnit(unit, sentenceCount, { allowedUnitIds: requestedTags?._ids });
		if (!genRes || !Array.isArray(genRes.sentences)) return;

		const unitId = unit[DATA_SCHEMA.Id];
		const unitKo = unit[DATA_SCHEMA.Korean];
		const unitPos = unit[DATA_SCHEMA.PartofSpeech];
		const unitEn = unit[DATA_SCHEMA.English];

		genRes.sentences.forEach((s, sIdx) => {
			astGeneratedCount++;
			validatedSentencesCount++;

			// Mark all units utilized by this sentence
			if (Array.isArray(s.unitsUsed)) {
				for (const uInfo of s.unitsUsed) {
					if (typeof uInfo.unitId === 'number' && KR_EN_languageUnits[uInfo.unitId]) {
						markUnitUsed(KR_EN_languageUnits[uInfo.unitId]);
					}
				}
			}

			// Automated Linguistic & Provenance Validation
			const valRes = validateSentenceAST(s.ast, s);
			const strRes = validateSentenceString(s.ko, unitKo);
			const allErrors = [...valRes.errors, ...strRes.errors];
			const allWarnings = [...valRes.warnings, ...strRes.warnings];

			if (allErrors.length > 0) validationErrors += allErrors.length;
			if (allWarnings.length > 0) validationWarnings += allWarnings.length;

			if (allErrors.length > 0 || allWarnings.length > 0) {
				registerTriageIssue({
					unitId,
					unitKo,
					unitPos,
					unitEn,
					variationIndex: sIdx,
					ko: s.ko,
					enLiteral: s.enLiteral,
					enNatural: s.enNatural,
					errors: allErrors,
					warnings: allWarnings
				});
			}

			// Format detailed sentence entry
			let line = `  [#${unitId} ${unitKo} (${unitPos}) var.${sIdx + 1}] ${s.ko}`;
			if (showPronunciation && s.pronunciation) {
				line += ` "${s.pronunciation}"`;
			}
			if (showTokens && Array.isArray(s.unitIds)) {
				line += ` [${encodeLanguageUnitIds(s.unitIds)}]`;
			}
			line += "\n";
			switch (showEnglishTranslations) {
				case "enLit": line += `        enLit: "${s.enLiteral}"\n`; break;
				case "enNat": line += `        enNat: "${s.enNatural}"\n`; break;
				case "all": line += `        enLit: "${s.enLiteral}"\n        enNat: "${s.enNatural}"\n`; break;
			}
			astOutputStr += line;
		});
	});
	process.stdout.write("\n");
}

// =========================================================================
// Engine v1: Legacy Template Formula Permutation Generation
// =========================================================================
let legacyOutputStr = "";
let legacyGeneratedCount = 0;

if (!modeOnlyUnit) {
	const grammarUnits = getFilteredWords(K.POS_GRAMMAR);
	let activeGrammarUnits = grammarUnits;
	if (requestedTags && requestedTags._ids && requestedTags._ids.size > 0) {
		const requestedGrammars = grammarUnits.filter(g => requestedTags._ids.has(g[DATA_SCHEMA.Id]));
		if (requestedGrammars.length > 0) {
			activeGrammarUnits = requestedGrammars;
		}
	}

	const templates = [];
	activeGrammarUnits.forEach(entry => {
		const conj = entry[DATA_SCHEMA.Conjugation];
		if (Array.isArray(conj)) {
			conj.forEach(formula => {
				templates.push({ formula, grammarUnit: entry });
			});
		}
	});

	console.log(`\n[Engine v1: Template Expansion] Processing ${templates.length} grammar formulas...`);

	templates.forEach(({ formula, grammarUnit }, index) => {
		resetTotalOptionsCut();
		if ((index + 1) % 50 === 0 || index + 1 === templates.length) {
			process.stdout.write(`\rGenerating templates: ${index + 1}/${templates.length} formulas processed...`);
		}

		legacyOutputStr += `\n--- Template: ${formula} ---\n`;
		const unresolvedCombinations = generateTemplateTokenOptions(formula, 1);
		if (unresolvedCombinations.length > 0) {
			markUnitUsed(grammarUnit);
		}

		unresolvedCombinations.forEach(c => {
			if (c && c.units) c.units.forEach(u => markUnitUsed(u));
			const rawKo = applyMorphology(c.text);
			legacyGeneratedCount++;
			validatedSentencesCount++;

			const strVal = validateSentenceString(rawKo, formula);
			if (strVal.errors.length > 0) {
				validationErrors += strVal.errors.length;
				registerTriageIssue({
					unitId: grammarUnit[DATA_SCHEMA.Id],
					unitKo: grammarUnit[DATA_SCHEMA.Korean],
					unitPos: K.POS_GRAMMAR,
					unitEn: grammarUnit[DATA_SCHEMA.English],
					variationIndex: 0,
					ko: rawKo,
					enLiteral: "",
					enNatural: "",
					errors: strVal.errors,
					warnings: strVal.warnings
				});
			}

			let formatted = rawKo;
			if (showPronunciation) formatted += ` "${getPronunciation(rawKo)}"`;
			if (showTokens && grammarUnit) {
				const unitIds = [grammarUnit[DATA_SCHEMA.Id], ...(c.units || []).map(u => u[DATA_SCHEMA.Id])];
				formatted += ` [${encodeLanguageUnitIds(unitIds)}]`;
			}
			legacyOutputStr += formatted + "\n";
		});
	});
	const cutCount = getTotalOptionsCut();
	if (cutCount > 0) {
		process.stdout.write(`(${cutCount} options cut to prevent combinatorial explosion) `);
	}
	process.stdout.write("\n");
}

// =========================================================================
// Semantic Vector Context Tests
// =========================================================================
function runSemanticTests() {
	let resultLog = "\n--- Semantic Vector Context Tests ---\n";
	const semanticTests = [
		{ name: "Because A, B", template: "{VP_AVst}으/니까 {Clause}", context: { logic: "cause_effect", polarity_match: true } },
		{ name: "But A, B", template: "{VP_AVst}는데 {Clause}", context: { logic: "contrast", polarity_match: false } },
		{ name: "If A, B", template: "{VP_AVst}으/면 {Clause}", context: { logic: "condition" } },
		{ name: "While doing A, B", template: "{AVst}으/면서 {Clause}", context: { logic: "parallel" } }
	];

	semanticTests.forEach(t => {
		const match = findGrammarUnitForTemplate(t.template);
		const targetUnit = (match && match.grammarUnit) ? match.grammarUnit : t.template;
		resultLog += `\n--- [Test] ${t.name} (${t.template}) ---\n`;

		for (let i = 0; i < 3; i++) {
			const res = generateSemanticSentence(targetUnit, 0, t.context);
			const resolved = applyMorphology(res.ko);
			validatedSentencesCount++;

			const strVal = validateSentenceString(resolved, t.name);
			if (strVal.errors.length > 0) {
				validationErrors += strVal.errors.length;
				registerTriageIssue({
					unitId: null,
					unitKo: t.template,
					unitPos: K.POS_GRAMMAR,
					unitEn: t.name,
					variationIndex: i,
					ko: resolved,
					enLiteral: "",
					enNatural: "",
					errors: strVal.errors,
					warnings: strVal.warnings
				});
			}

			// Verify Language Unit Tree reconstruction
			const reconstructed = reconstructFromLanguageUnitTree(res.tree);
			if (reconstructed !== res.ko) {
				console.error(`  [LUT Reconstruction Error] "${reconstructed}" !== "${res.ko}"`);
			}

			let line = `  Sample ${i + 1}: ${resolved}`;
			if (showPronunciation) line += ` [${getPronunciation(resolved)}]`;
			if (showTokens && res.tree) line += ` [${encodeLanguageUnitIds(res.tree)}]`;
			resultLog += line + "\n";
		}
	});

	return resultLog;
}

const semanticResults = (!modeOnlyUnit) ? runSemanticTests() : "";

// =========================================================================
// Coverage Reporting
// =========================================================================
function generateCoverageReport(filter) {
	const usedIds = getUsedUnitIds();
	let scopeUnits = [];
	let scopeName = "";

	if (filter) {
		if (filter._ids && filter._ids.size > 0) {
			const sortedIds = Array.from(filter._ids).sort((a, b) => a - b);
			scopeName = sortedIds.length <= 10
				? `IDs: ${sortedIds.join(', ')}`
				: `IDs: ${sortedIds[0]}..${sortedIds[sortedIds.length - 1]} (${sortedIds.length} units)`;
			scopeUnits = KR_EN_languageUnits.filter(u => filter._ids.has(u[DATA_SCHEMA.Id]));
		} else {
			scopeName = Object.keys(filter).filter(k => !k.startsWith('_')).join(", ");
			scopeUnits = KR_EN_languageUnits.filter(u => {
				const src = u[DATA_SCHEMA.Source];
				if (filter[src]) return true;
				const tags = u[DATA_SCHEMA.SemanticTags];
				if (tags) {
					for (const t of tags) {
						if (filter[t]) return true;
					}
				}
				return false;
			});
		}
	} else {
		scopeName = "All Units (Entire Curriculum)";
		scopeUnits = KR_EN_languageUnits;
	}

	if (targetPosFilter) {
		scopeName += ` [POS: ${targetPosFilter}]`;
		scopeUnits = scopeUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === targetPosFilter);
	}

	const usedInScope = scopeUnits.filter(u => usedIds.has(u[DATA_SCHEMA.Id]));
	const unusedInScope = scopeUnits.filter(u => !usedIds.has(u[DATA_SCHEMA.Id]));

	const totalInScope = scopeUnits.length;
	const usedCount = usedInScope.length;
	const unusedCount = unusedInScope.length;
	const usedPct = totalInScope > 0 ? ((usedCount / totalInScope) * 100).toFixed(1) : "0.0";
	const unusedPct = totalInScope > 0 ? ((unusedCount / totalInScope) * 100).toFixed(1) : "0.0";

	const reportLines = [];
	reportLines.push("==================================================");
	reportLines.push("           LANGUAGE UNIT COVERAGE REPORT          ");
	reportLines.push("==================================================");
	reportLines.push(`Scope: ${scopeName}`);
	reportLines.push(`In-Scope Units:  ${totalInScope}`);
	reportLines.push(`Used Units:      ${usedCount} (${usedPct}%)`);
	//reportLines.push(`Unused Units:    ${unusedCount} (${unusedPct}%)`);
	reportLines.push(`Total Used Across All Curriculum Units: ${usedIds.size}/${KR_EN_languageUnits.length}`);
	reportLines.push("--------------------------------------------------");

	if (unusedInScope.length !== 0) {
		reportLines.push(`Unused Language Units in Scope (${unusedInScope.length}):`);
		unusedInScope.forEach(unit => {
			const id = String(unit[DATA_SCHEMA.Id]).padStart(4, ' ');
			const ko = unit[DATA_SCHEMA.Korean];
			const en = unit[DATA_SCHEMA.English];
			const pos = unit[DATA_SCHEMA.PartofSpeech];
			const src = unit[DATA_SCHEMA.Source];
			const tags = Array.from(unit[DATA_SCHEMA.SemanticTags] || []).join(", ");
			const tagStr = tags ? ` [tags: ${tags}]` : "";
			reportLines.push(`  [ID ${id}] ${ko} (${pos}, ${src}) - "${en}"${tagStr}`);
		});
	}

	return { reportLines, usedCount, unusedCount, totalInScope, scopeName };
}

const coverage = generateCoverageReport(requestedTags);

function reproduceThisRunInTerminal() {
	let command = "node tools/exhaustive.js";
	let explicitSeedSet = false;
	for (let i = 2; i < process.argv.length; ++i) {
		let arg = process.argv[i];
		if (arg == "-seed" || arg.startsWith("--seed")) {
			explicitSeedSet = true;
		}
		command += ` ${arg}`;
	}
	if (!explicitSeedSet) {
		command += ` --seed ${runSeed}`;
	}
	return command;
}

// =========================================================================
// Assemble Triage Dashboard & Output Files
// =========================================================================
let dashboardHeader = "";
dashboardHeader += "======================================================================\n";
dashboardHeader += "               EXHAUSTIVE TEST & LINGUISTIC TRIAGE DASHBOARD          \n";
dashboardHeader += "======================================================================\n";
dashboardHeader += `Scope:                    ${coverage.scopeName}\n`;
dashboardHeader += `Seed:                     ${runSeed} (Reproduce with: ${reproduceThisRunInTerminal()})\n`;
dashboardHeader += `Total Sentences Checked:  ${validatedSentencesCount.toLocaleString()} (AST: ${astGeneratedCount}, Templates: ${legacyGeneratedCount})\n`;
dashboardHeader += `Validation Errors:        ${validationErrors}\n`;
dashboardHeader += `Validation Warnings:      ${validationWarnings}\n`;
dashboardHeader += `Unit Curriculum Coverage: ${coverage.usedCount}/${coverage.totalInScope} in-scope units (${((coverage.usedCount / (coverage.totalInScope || 1)) * 100).toFixed(1)}%)\n`;
dashboardHeader += "======================================================================\n\n";

dashboardHeader += "----------------------------------------------------------------------\n";
dashboardHeader += `>>> LLM AGENT TRIAGE QUEUE <<<\n`;
if (triageQueue.length > 0) {
	dashboardHeader += `>>> Run Seed: ${runSeed} (To reproduce: ${reproduceThisRunInTerminal()}) <<<\n`;
}
dashboardHeader += "----------------------------------------------------------------------\n";

if (triageQueue.length === 0) {
	dashboardHeader += "No items in automated triage queue.\n";
} else {
	triageQueue.forEach((item, qIdx) => {
		const flag = item.errors.length > 0 ? "[FAIL]" : "[WARN]";
		dashboardHeader += `\n#${qIdx + 1} ${flag} Unit: [ID ${item.unitId}] ${item.unitKo} (${item.unitPos}) - "${item.unitEn}"\n`;
		dashboardHeader += `    Hangul:   ${item.ko}\n`;
		if (item.enLiteral) dashboardHeader += `    Literal:  ${item.enLiteral}\n`;
		if (item.enNatural) dashboardHeader += `    Natural:  ${item.enNatural}\n`;
		dashboardHeader += `    Diagnoses:\n`;
		item.errors.forEach(e => {
			dashboardHeader += `      - [ERROR ${e.code}] ${e.message}\n`;
		});
		item.warnings.forEach(w => {
			dashboardHeader += `      - [WARN ${w.code}] ${w.message}\n`;
		});
	});
}

let fullFileContent = dashboardHeader;

if (astOutputStr) {
	fullFileContent += "\n======================================================================\n";
	fullFileContent += "                 ENGINE v2: AST UNIT SENTENCES GENERATED               \n";
	fullFileContent += "======================================================================\n";
	fullFileContent += astOutputStr;
}

if (legacyOutputStr) {
	fullFileContent += "\n======================================================================\n";
	fullFileContent += "               ENGINE v1: TEMPLATE PERMUTATIONS GENERATED              \n";
	fullFileContent += "======================================================================\n";
	fullFileContent += legacyOutputStr;
}

if (semanticResults) {
	fullFileContent += "\n======================================================================\n";
	fullFileContent += "                     SEMANTIC VECTOR CONTEXT TESTS                     \n";
	fullFileContent += "======================================================================\n";
	fullFileContent += semanticResults;
}

// Append coverage report to file with '--- ' prefix on every line so sentence parsers skip it
fullFileContent += "\n" + coverage.reportLines.map(line => `--- ${line}`).join("\n") + "\n";

// Write files
let tagLabel = "";
if (requestedTags) {
	if (requestedTags._ids) {
		const sorted = Array.from(requestedTags._ids).sort((a, b) => a - b);
		tagLabel = `ids_${sorted[0]}_${sorted[sorted.length - 1]}`;
	} else {
		tagLabel = Object.keys(requestedTags).filter(k => !k.startsWith('_')).join('_');
	}
}
if (targetPosFilter) {
	tagLabel += (tagLabel ? '_' : '') + targetPosFilter;
}

const outputFilename = outputFile ? outputFile :
	tagLabel ? `exhaustive_output_${tagLabel}.txt` : 'exhaustive_output.txt';
fs.writeFileSync('exhaustive_output.txt', fullFileContent, 'utf8');
if (outputFilename !== 'exhaustive_output.txt') {
	fs.writeFileSync(outputFilename, fullFileContent, 'utf8');
}

// Print Coverage Report to Console
console.log("\n" + coverage.reportLines.join("\n"));

console.log(`\nWrote output directly to exhaustive_output.txt${outputFilename !== 'exhaustive_output.txt' ? ' and ' + outputFilename : ''} in UTF-8 format.`);

// Triage summary for LLM agent
if (triageQueue.length > 0) {
	console.log(`Triage Queue: ${validationErrors} errors, ${validationWarnings} warnings flagged in exhaustive_output.txt for inspection.`);
	console.log(`Run Seed: ${runSeed} - Re-run with '--seed ${runSeed}' to reproduce.`);
} else {
	console.log(`Triage Queue: 0 errors, 0 warnings (100% clean linguistic audit).`);
}

// Exit reporting (Exact string required by test.js Stage 4)
if (validationErrors === 0) {
	console.log(`Validation: ALL ${validatedSentencesCount} generated sentences PASSED morphology and grammar checks (0 errors).`);
	process.exit(0);
} else {
	console.error(`Validation: FAILED - ${validationErrors} syntax/morphology errors detected across ${validatedSentencesCount} sentences.`);
	console.error(`Run Seed: ${runSeed} - Re-run with: node tools/exhaustive.js --seed ${runSeed}`);
	process.exit(1);
}
