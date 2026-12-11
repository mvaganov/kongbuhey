#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./tools/exit_log.js').watch('ingest.js'); // failed runs -> test.js report

// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('./data/constants.js') : (typeof window !== 'undefined' ? window : {});
/**
 * ingest.js - Unified Curriculum Ingestion Pipeline for Kongbuhey
 *
 * Automates the complete study text ingestion workflow:
 *   1. Decomposes passage text using text_analyzer.js.
 *   2. Deduplicates against existing data.js units & identifies morphology hints.
 *   3. Scaffolds ONLY truly unrepresented language units into scratch JSON.
 *   4. Inserts new units into data.js using select.js.
 *   5. Synchronizes homonyms.js and schema_summary.json.
 *   6. Registers passage in test.js INGESTED_STUDY_TEXTS.
 *   7. Executes test.js validation suite to guarantee 0 curriculum gaps.
 *
 * Usage:
 *   node ingest.js studytext72           # Ingest specific passage
 *   node ingest.js                       # Auto-detect next uningested study text
 *   node ingest.js studytext72 --dry-run # Preview gaps and morphology hints without modifying data
 *   node ingest.js studytext72 --auto    # Non-interactive / CI mode
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const child_process = require('child_process');

const TEST_PATH = path.resolve(__dirname, 'test.js');
const STUDYTEXTS_PATH = path.resolve(__dirname, 'local/studytexts.js');
const HOMONYMS_PATH = path.resolve(__dirname, 'data/homonyms.js');
const SCHEMA_ANALYSIS_PATH = path.resolve(__dirname, 'schema_analysis.js');
const TEXT_ANALYZER_PATH = path.resolve(__dirname, 'tools/text_analyzer.js');

const SCAFFOLD_PRIORITY_INSTRUCTION = "TODO: PriorityScore [0.5=ultra-simple, 1=top essential ~200, 2=beginner ~1k, 3=elementary ~2.5k, 4=intermediate ~5k, 5=niche]";

// Gitignored textbook text: absent on a fresh clone, where --draft, --file and --text still work.
let studytexts = {};
try { studytexts = require(STUDYTEXTS_PATH); } catch (_) { /* no local/studytexts.js */ }
const DATA_PATH = path.resolve(__dirname, 'data/data.js');
const VERIFIED_PATH = path.resolve(__dirname, 'data/verified_sentences.js');
const {
	findExistingUnit,
	deduceExistingVerbStem,
	generateVerbSuffixSnippet,
	detectProperNameCandidate,
	scaffoldUnit,
	updateSchemaSummary
} = require(SCHEMA_ANALYSIS_PATH);
const { recognizeCompoundParticle } = require('./korean/analyzer/particles.js');
const textAnalyzer = require(TEXT_ANALYZER_PATH);

function getIngestedPassages() {
	const testContent = fs.readFileSync(TEST_PATH, 'utf8');
	const m = testContent.match(/const INGESTED_STUDY_TEXTS = \[([^\]]+)\];/);
	if (!m) return [];
	return m[1].replace(/["'\s\n]/g, '').split(',').filter(Boolean);
}

function findNextUningestedPassage() {
	const ingested = new Set(getIngestedPassages());
	const allPassages = Object.keys(studytexts).filter(k => k.startsWith('studytext'));
	for (const p of allPassages) {
		if (!ingested.has(p) && studytexts[p] && studytexts[p].trim().length > 0) return p;
	}
	return null;
}

function registerPassageInTest(passageName) {
	const testContent = fs.readFileSync(TEST_PATH, 'utf8');
	const m = testContent.match(/const INGESTED_STUDY_TEXTS = \[([^\]]+)\];/);
	if (!m) return false;

	const currentList = m[1].replace(/["'\s\n]/g, '').split(',').filter(Boolean);
	if (currentList.includes(passageName)) return true;

	currentList.push(passageName);
	const replacement = `const INGESTED_STUDY_TEXTS = [${currentList.map(s => `"${s}"`).join(', ')}];`;
	const updatedContent = testContent.replace(/const INGESTED_STUDY_TEXTS = \[([^\]]+)\];/, replacement);
	fs.writeFileSync(TEST_PATH, updatedContent, 'utf8');
	console.log(`[INGEST] Registered "${passageName}" in test.js INGESTED_STUDY_TEXTS.`);
	return true;
}

function printHelp() {
	console.log(`ingest.js - Unified Curriculum Ingestion Pipeline for Kongbuhey

USAGE:
  node ingest.js [passageName] [options]
  node ingest.js --text "<korean text>" [--source <tag>] [options]
  node ingest.js --file <path> [--source <tag>] [options]
  node ingest.js --draft <path> [--source <tag>] [options]

OPTIONS:
  --text "<text>"     Analyze and ingest arbitrary Korean text directly
  --file <path>       Read Korean text or JSON draft units from file (.txt, .json)
  --draft <path>      Insert scaffolded JSON units exported from web app or scratch/
  --source <tag>      Curriculum source tag (default: custom_passage or filename)
  --sync-verified     Synchronize verified_sentences.js across all ingested study texts
  --dry-run           Preview curriculum gaps and morphology hints without modifying data
  --auto, -y, --yes   Non-interactive mode (automatically confirm insertions)
  --data-file <copy>  Insert into a copy of data/data.js (tests; with the two below, no real file is written)
  --homonyms-file <copy>  Update a copy of data/homonyms.js
  --vs-file <copy>    Add templates to a copy of data/verified_sentences.js
  --no-verify         Skip the final node test.js run
  -h, --help          Display this help message and exit
`);
}

async function promptUser(question) {
	const rl = readline.createInterface({
		input: process.stdin,
		output: process.stdout
	});
	return new Promise(resolve => {
		rl.question(question, answer => {
			rl.close();
			resolve(answer.trim().toLowerCase());
		});
	});
}

async function main() {
	const args = process.argv.slice(2);
	if (args.includes('-h') || args.includes('--help')) {
		printHelp();
		process.exit(0);
	}

	if (args.includes('--sync-verified')) {
		const stats = textAnalyzer.syncAllStudyTextsVerifiedSentences();
		console.log(`[INGEST] Synchronized ${stats.totalTemplates} Verified Sentence templates across ${stats.totalPassages} study texts into verified_sentences.js.`);
		process.exit(0);
	}

	const isDryRun = args.includes('--dry-run');
	const isAuto = args.includes('--auto') || args.includes('-y') || args.includes('--yes');

	const getArgVal = (flag) => {
		const idx = args.indexOf(flag);
		return (idx !== -1 && idx + 1 < args.length) ? args[idx + 1] : null;
	};

	const textArg = getArgVal('--text');
	const fileArg = getArgVal('--file');
	const draftArg = getArgVal('--draft');
	const sourceArg = getArgVal('--source');
	// Copies of the data files (tests): every write goes to them; the real files and data/schema_summary.json stay untouched.
	const dataFile = path.resolve(getArgVal('--data-file') || DATA_PATH);
	const homonymsFile = path.resolve(getArgVal('--homonyms-file') || HOMONYMS_PATH);
	const vsFile = path.resolve(getArgVal('--vs-file') || VERIFIED_PATH);
	const realFiles = dataFile === DATA_PATH && homonymsFile === HOMONYMS_PATH && vsFile === VERIFIED_PATH;
	const noVerify = args.includes('--no-verify');   // skip the final node test.js run (tests; the full suite takes ~50 s)

	let passageText = '';
	let passageName = '';
	let directDraftUnits = null;

	if (draftArg) {
		const draftPath = path.resolve(process.cwd(), draftArg);
		if (!fs.existsSync(draftPath)) {
			console.error(`[ERROR] Draft file not found: ${draftPath}`);
			process.exit(1);
		}
		directDraftUnits = JSON.parse(fs.readFileSync(draftPath, 'utf8'));
		passageName = sourceArg || path.basename(draftPath, path.extname(draftPath)).replace(/^new_units_/, '') || 'custom_source';
	} else if (fileArg) {
		const filePath = path.resolve(process.cwd(), fileArg);
		if (!fs.existsSync(filePath)) {
			console.error(`[ERROR] File not found: ${filePath}`);
			process.exit(1);
		}
		if (filePath.endsWith('.json')) {
			directDraftUnits = JSON.parse(fs.readFileSync(filePath, 'utf8'));
			passageName = sourceArg || path.basename(filePath, path.extname(filePath)).replace(/^new_units_/, '') || 'custom_source';
		} else {
			passageText = fs.readFileSync(filePath, 'utf8');
			passageName = sourceArg || path.basename(filePath, path.extname(filePath));
		}
	} else if (textArg) {
		passageText = textArg;
		passageName = sourceArg || K.CUSTOM_PASSAGE;
	} else {
		// Existing studytexts.js flow
		const targetArg = args.find(a => !a.startsWith('-'));
		passageName = targetArg || findNextUningestedPassage();
		if (!passageName) {
			console.log("[INGEST] All known study texts in studytexts.js are already ingested!");
			process.exit(0);
		}
		passageText = studytexts[passageName];
		if (!passageText) {
			console.error(`[ERROR] Passage "${passageName}" not found in studytexts.js.`);
			process.exit(1);
		}
	}

	const insertArgs = draft => [path.resolve(__dirname, 'select.js'), 'INSERT', 'FROMFILE', draft, '--source', passageName, ...(dataFile !== DATA_PATH ? ['--data', dataFile, '--no-samples'] : [])];   // samples read the real data.js
	const homonymArgs = () => [HOMONYMS_PATH, 'update', '--source', passageName, ...(homonymsFile !== HOMONYMS_PATH ? ['--file', homonymsFile] : []), ...(dataFile !== DATA_PATH ? ['--data-file', dataFile] : [])];
	const verify = () => {
		if (noVerify) { console.log('[--no-verify] node test.js skipped.'); return; }
		child_process.execFileSync(process.execPath, [TEST_PATH, passageName], { stdio: 'inherit' });
	};
	const register = () => { if (realFiles && studytexts[passageName]) registerPassageInTest(passageName); };

	console.log(`======================================================`);
	console.log(`       KONGBUHEY STUDY TEXT INGESTION PIPELINE        `);
	console.log(`======================================================`);
	console.log(`Target Source / Passage: ${passageName}`);
	if (passageText) console.log(`Text Length:             ${passageText.length} characters`);
	if (directDraftUnits) console.log(`Direct Draft Units:      ${directDraftUnits.length} units`);
	if (isDryRun) console.log(`Mode:                    DRY RUN (no files will be modified)`);
	console.log(`------------------------------------------------------\n`);

	// --- PATH A: Direct Draft Units Ingestion ---
	if (directDraftUnits) {
		console.log(`[1/4] Loaded ${directDraftUnits.length} scaffolded units for source "${passageName}":`);
		for (const u of directDraftUnits) {
			const ko = u.Korean || '';
			const en = u.English || '';
			const pos = u.PartofSpeech || K.NOUN;
			console.log(`  - ${ko.padEnd(16)} [${pos.padEnd(16)}] ${en}`);
		}

		if (isDryRun) {
			console.log(`\n[DRY RUN COMPLETE] Verified ${directDraftUnits.length} draft units.`);
			process.exit(0);
		}

		if (!isAuto) {
			const ans = await promptUser(`\nProceed to insert ${directDraftUnits.length} units into data.js? [y/N]: `);
			if (ans !== 'y' && ans !== 'yes') {
				console.log("[ABORT] Ingestion cancelled by user.");
				process.exit(0);
			}
		}

		const scratchDir = path.resolve(__dirname, 'scratch');
		if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
		const draftPath = path.resolve(scratchDir, `new_units_${passageName}.json`);
		fs.writeFileSync(draftPath, JSON.stringify(directDraftUnits, null, 2), 'utf8');

		console.log(`\n[2/4] Inserting units into data.js...`);
		child_process.execFileSync(process.execPath, insertArgs(draftPath), { stdio: 'inherit' });

		console.log(`[3/4] Synchronizing homonyms.js and schema summary...`);
		child_process.execFileSync(process.execPath, homonymArgs(), { stdio: 'inherit' });

		if (realFiles) updateSchemaSummary();

		register();

		console.log(`[4/4] Running verification test suite...`);
		verify();

		console.log(`\n======================================================`);
		console.log(`[COMPLETE] ${passageName} successfully ingested!`);
		console.log(`======================================================\n`);
		process.exit(0);
	}

	// --- PATH B: Text Decomposition Pipeline ---
	// Step 1: Run text analyzer
	console.log(`[1/5] Running passage decomposition...`);
	const report = textAnalyzer.analyzePassage(passageText, passageName);
	const index = textAnalyzer.getIndex();

	// Step 2: Filter gaps
	const rawMissing = [...report.missingVocab, ...report.missingGrammar];
	const morphologyHints = [];
	const compoundParticleHints = [];
	const properNameHints = [];
	const trueMissing = [];

	for (const m of rawMissing) {
		let word = m.text.trim();
		const existing = findExistingUnit(word, dataFile);
		if (existing) {
			continue;
		}

		// Check verb morphology hints
		const morph = deduceExistingVerbStem(word, dataFile);
		if (morph) {
			morphologyHints.push(morph);
			continue;
		}

		// Check compound particle recognition
		const comp = recognizeCompoundParticle(word, index.vocabByKo, { allowUnknownStem: true });
		if (comp) {
			compoundParticleHints.push(comp);
			if (comp.hasExistingStem) {
				// Stem already exists in dictionary, so this is purely a compound particle gap
				continue;
			}
			// Stem is unrepresented in dictionary, so isolate the stem for vocabulary scaffolding
			word = comp.stem;
			m.text = comp.stem;
		}

		// Check proper name & diminutive heuristic
		const nameHint = detectProperNameCandidate(word, passageText, index.vocabByKo);
		if (nameHint) {
			properNameHints.push(nameHint);
			m.isName = true;
			m.baseName = nameHint.baseName;
			m.nameReason = nameHint.reason;
			m.text = nameHint.baseName;
		}

		// Deduplicate in trueMissing
		if (!trueMissing.some(item => item.text === m.text)) {
			trueMissing.push(m);
		}
	}

	// Step 3: Report morphology, compound particle, and proper name hints if any
	if (morphologyHints.length > 0) {
		console.log(`\n------------------------------------------------------`);
		console.log(`[MORPHOLOGY HINTS] Found ${morphologyHints.length} inflected forms of existing verbs:`);
		for (const h of morphologyHints) {
			console.log(`  * "${h.surface}" -> matches ${h.verbUnit[1]} (ID ${h.verbUnit[0]}) via ${h.suffix}`);
			const snippet = generateVerbSuffixSnippet(h);
			if (snippet) {
				console.log(`    Suggested VERB_SUFFIX_RULES entry for verb_suffix_rules.js:\n    ${snippet}\n`);
			}
		}
		console.log(`Tip: If any of these should decompose cleanly, update data/verb_suffix_rules.js or sentence_analyzer.js.`);
		console.log(`------------------------------------------------------\n`);
	}

	if (compoundParticleHints.length > 0) {
		console.log(`\n------------------------------------------------------`);
		console.log(`[COMPOUND PARTICLE HINTS] Found ${compoundParticleHints.length} compound particle formations:`);
		for (const cp of compoundParticleHints) {
			console.log(`  * "${cp.word}" -> stem "${cp.stem}" + particle "${cp.compoundText}" (${cp.desc})`);
			if (!cp.isExistingSpec) {
				console.log(`    Suggested PARTICLE_SPECS entry for korean/analyzer/particles.js:\n    ${cp.suggestedSpec}\n`);
			}
		}
		console.log(`Tip: Add new compound particles to korean/analyzer/particles.js.`);
		console.log(`------------------------------------------------------\n`);
	}

	if (properNameHints.length > 0) {
		console.log(`\n------------------------------------------------------`);
		console.log(`[PROPER NAME HINTS] Found ${properNameHints.length} proper name candidates:`);
		for (const pn of properNameHints) {
			console.log(`  * "${pn.baseName}" (from "${pn.surface}") -> ${pn.reason}`);
		}
		console.log(`------------------------------------------------------\n`);
	}

	// Step 4: Handle truly missing vocabulary
	if (trueMissing.length === 0) {
		if (morphologyHints.length > 0 || compoundParticleHints.length > 0) {
			console.log(`[INFO] No new dictionary vocabulary units are needed.`);
			console.log(`The remaining unparsed tokens are inflections of existing verbs or compound particles.`);
			if (isDryRun) process.exit(0);
		} else {
			console.log(`[SUCCESS] 0 curriculum gaps! All words are fully recognized.`);
			const discoveredVerified = report.verifiedSentences || [];
			console.log(`[VERIFIED SENTENCES] Discovered ${discoveredVerified.length} Verified Sentence templates in "${passageName}".`);
			if (isDryRun) {
				console.log(`\n[DRY RUN COMPLETE] 0 gaps detected in passage "${passageName}" (${discoveredVerified.length} Verified Sentence templates ready).`);
				process.exit(0);
			}
			if (discoveredVerified.length > 0) {
				const vsStats = textAnalyzer.addVerifiedSentencesToFile(discoveredVerified, vsFile);
				console.log(`[VERIFIED SENTENCES] Updated verified_sentences.js (+${vsStats.added} added, ${vsStats.total} total).`);
			}
			register();
			console.log(`[2/5] Running verification test suite...`);
			verify();
			console.log(`\n======================================================`);
			console.log(`[COMPLETE] Passage "${passageName}" is 100% verified!`);
			console.log(`======================================================\n`);
			process.exit(0);
		}
	} else {
		console.log(`\n[2/5] Truly Unrepresented Language Units (${trueMissing.length}):`);
		console.log(`------------------------------------------------------`);
		const draftPath = path.resolve(__dirname, 'scratch', `new_units_${passageName}.json`);
		const draftUnits = [];

		for (const tm of trueMissing) {
			const scaffolded = scaffoldUnit(tm.baseName || tm.text, passageName, {
				...tm,
				passageText,
				isName: tm.isName,
				baseName: tm.baseName
			});
			const u = scaffolded || {
				Korean: tm.text,
				English: tm.gloss || `<English definition of "${tm.text}">`,
				PartofSpeech: tm.pos || K.NOUN,
				SemanticTags: [K.GENERAL],
				Disambiguation: "",
				Conjugation: tm.text.endsWith("하다") ? K.HADA : "",
				Source: passageName,
				PriorityScore: SCAFFOLD_PRIORITY_INSTRUCTION,
				FormalityLevel: K.UNIVERSAL,
				HonorificRules: "",
				SemanticData: { domain: K.CONCEPT, type: K.GENERAL },
				SemanticVector: { domain: K.CONCEPT, type: K.GENERAL },
				SyntaxFrame: ""
			};
			draftUnits.push(u);
			console.log(`  - ${u.Korean.padEnd(16)} [${u.PartofSpeech.padEnd(16)}] ${u.English} (Tags: ${u.SemanticTags.join(', ')})`);
		}

		if (isDryRun) {
			const discoveredCount = (report.verifiedSentences || []).length;
			console.log(`\n[DRY RUN COMPLETE] Found ${trueMissing.length} new units, ${morphologyHints.length} morphology hints, ${compoundParticleHints.length} compound particle hints, and ${discoveredCount} Verified Sentence templates.`);
			process.exit(0);
		}

		// Save draft JSON
		const scratchDir = path.resolve(__dirname, 'scratch');
		if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
		fs.writeFileSync(draftPath, JSON.stringify(draftUnits, null, 2), 'utf8');
		console.log(`\nDraft units written to: scratch/new_units_${passageName}.json`);

		// Step 5: Confirm and insert
		if (!isAuto) {
			const ans = await promptUser(`\nProceed to insert ${draftUnits.length} units into data.js? [y/N]: `);
			if (ans !== 'y' && ans !== 'yes') {
				console.log("[ABORT] Ingestion cancelled by user. Draft JSON preserved in scratch/.");
				process.exit(0);
			}
		}

		console.log(`\n[3/5] Inserting units into data.js...`);
		child_process.execFileSync(process.execPath, insertArgs(draftPath), { stdio: 'inherit' });

		console.log(`[4/5] Synchronizing homonyms.js, schema summary, and verified_sentences.js...`);
		child_process.execFileSync(process.execPath, homonymArgs(), { stdio: 'inherit' });

		if (realFiles) updateSchemaSummary();

		// Re-run Verified Sentence extraction in a fresh child process after data.js insertion
		// The passage itself goes to text_analyzer, not just its name: a --text or --file passage is not in studytexts.js, and
		// passing only the name made text_analyzer fall back to studytext12 (fixed 2026-12-12).
		const passageFile = path.resolve(__dirname, 'scratch', `ingest_passage_${passageName}.txt`);
		fs.writeFileSync(passageFile, passageText, 'utf8');
		child_process.execFileSync(process.execPath, [
			TEXT_ANALYZER_PATH,
			'--text-file', passageFile,
			'--source', passageName,
			'--add-verified',
			...(vsFile !== VERIFIED_PATH ? ['--vs-file', vsFile] : [])
		], { stdio: 'inherit' });

		register();

		console.log(`[5/5] Running verification test suite...`);
		verify();

		console.log(`\n======================================================`);
		console.log(`[COMPLETE] ${passageName} successfully ingested!`);
		console.log(`======================================================\n`);
	}
}

if (require.main === module) {
	main().catch(err => {
		console.error("\n[FATAL ERROR]", err);
		process.exit(1);
	});
}

module.exports = {
	getIngestedPassages,
	findNextUningestedPassage,
	registerPassageInTest
};
