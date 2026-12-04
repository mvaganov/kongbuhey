if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./exit_log.js').watch('tools/new_unit_samples.js'); // failed runs -> test.js report
/**
 * tools/new_unit_samples.js: print a few generated sentences for newly added language units, so a new word's
 * real use is seen right away (a bad pool or a same-spelled counter shows up here before it reaches a fixture).
 *
 * Usage:
 *   node tools/new_unit_samples.js 2153 2154        # samples for these unit ids
 *   node tools/new_unit_samples.js --new            # units in data/data.js that are not in the last commit (git HEAD)
 *   node tools/new_unit_samples.js --new --repo <dir>   # testing a copy: read HEAD from the real repo <dir>
 *   --n <k>   sentences per unit (default 3)
 *
 * Called by select.js after INSERT (disable: select.js --no-samples) and by test.js after a green run
 * (disable: test.js --no-samples). Report only: always exits 0 unless the arguments are wrong.
 * Library: newUnitIds(repoDir, dataDir), sampleLines(ids, n), run(ids, n).
 */
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./cli_help.js').exitWithHeaderHelp(__filename);

const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ID_ROW = /^\s*\[(\d+),/gm;

/** Ids in dataDir/data/data.js that the last commit of repoDir does not have (uncommitted new units). */
function newUnitIds(repoDir = ROOT, dataDir = ROOT) {
	let head;
	try { head = execFileSync('git', ['-C', repoDir, 'show', 'HEAD:data/data.js'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (_) { return []; }
	const old = new Set([...head.matchAll(ID_ROW)].map(m => +m[1]));
	const cur = require('fs').readFileSync(path.join(dataDir, 'data', 'data.js'), 'utf8');
	return [...cur.matchAll(ID_ROW)].map(m => +m[1]).filter(id => !old.has(id));
}

/** One header line per unit, then up to n distinct sentences ("ko  |  en"). Seeded, so reruns match. */
function sampleLines(ids, n = 3) {
	const { KR_EN_languageUnits: U, DATA_SCHEMA: D } = require('../data/data.js');
	const V = require('../korean/generation/verified_sentence_generator.js');
	const st = require('../korean/state.js');
	const out = [];
	for (const id of ids) {
		const u = U.find(x => x[D.Id] === id);
		if (!u) { out.push(`  #${id}: no such unit`); continue; }
		out.push(`  #${id} ${u[D.Korean]} (${u[D.English]}, ${u[D.PartofSpeech]})`);
		let sentences = [];
		try {
			st.setRandomSeed(1);
			const r = V.generateVerifiedSentencesForUnit(id, n * 2, {});
			const seen = new Set();
			sentences = (r.sentences || []).filter(s => s && s.ko && !seen.has(s.ko) && seen.add(s.ko)).slice(0, n);
			if (!sentences.length) out.push(`      (no sentence: ${r.message || 'generator returned none'})`);
		} catch (err) { out.push(`      (generation error: ${err.message})`); }
		for (const s of sentences) out.push(`      ${s.verifiedTemplateId != null ? 'V' : 'G'} ${s.ko}  |  ${s.enNatural || s.en || ''}`);
	}
	return out;
}

function run(ids, n = 3) {
	if (!ids.length) return;
	console.log(`Sample sentences for ${ids.length} new unit(s) (V verified template, G generator):`);
	for (const l of sampleLines(ids, n)) console.log(l);
}

if (require.main === module) {
	const args = process.argv.slice(2);
	let n = 3, repo = ROOT, useNew = false;
	const ids = [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--new') useNew = true;
		else if (a === '--repo') repo = path.resolve(args[++i] || '.');
		else if (a === '--n') n = Math.max(1, parseInt(args[++i], 10) || 3);
		else if (/^\d+$/.test(a)) ids.push(+a);
		else { console.error(`unknown argument: ${a} (see --help)`); process.exit(2); }
	}
	run(useNew ? newUnitIds(repo, ROOT) : ids, n);
}

module.exports = { newUnitIds, sampleLines, run };
