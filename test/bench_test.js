#!/usr/bin/env node
/**
 * test/bench_test.js - sentence generation speed, and a check that generation output did not change by accident.
 * Runs in `node test.js --full` (~10 s). Standalone: `node test/bench_test.js [--save] [--no-quiz]`
 * (`node tools/bench_generation.js` is the same; it lived there until 2026-12-18).
 *
 * Measures (node; fc2 quiz build in jsdom): engine module load, first-use init, card generation cold and warm
 * (3 sentences, owned = units 0..699, the fc2 options), the availability sweep's worst slice, and fc2's quiz build.
 * Timings are reported next to the saved baseline's; they never fail the run (machine noise).
 *
 * Work checks (deterministic, so they CAN fail): a second identical pass rebuilds no cache and repeats exactly the first pass's
 * template attempts and AST fallbacks; unlocking units recomputes no slot and checks each new unit at most once per locked slot;
 * a template edit rebuilds the snapshot once; and with unchanged data the seeded pass does no more work than the baseline
 * (template attempts, AST fallbacks, cache fills). More work for an intended reason (a new rule, more templates)? re-save with --save.
 *
 * Output check: generation is seeded, so the same code and data give the same sentences. The baseline
 * (test/bench_baseline.json, hashes only, no sentence text) stores one hash per unit and mode plus a hash of the data files.
 *   - same data, different output  -> FAIL: generator behaviour changed. Intended (a fix, a new rule)? re-save with --save.
 *   - data files changed            -> the check is skipped (and says so); re-save after reviewing the data change.
 * Use it around refactors: run before (or --save), change code, run again; "identical" means no behaviour change.
 * Whenever the output differs from the baseline (changed data or not), it writes the flag ]bench_baseline.txt listing the changed
 * samples; `node tools/flags.js resolve --reviewed "]bench_baseline.txt"` re-saves after review, and an identical run removes it.
 * With changed data, a changed sample is explained when its unit is new, it now uses a new unit, or replaying it without the
 * templates added since the baseline (saved ids, no text) gives the old output; when every change is explained (a chapter
 * ingest) the baseline is re-saved and no flag is written. The flag lists only the unexplained samples.
 * Review text: the tracked baseline holds no sentences (realized book templates are textbook text), so the sample sentences live in
 * gitignored local/bench_samples.json, refreshed whenever the baseline is saved or a run matches it. When output differs, the flag
 * names local/bench_review.txt: every changed sample's sentences before ("was", when that file still matches the baseline) and now.
 * --repo <dir>: the real repo when running from a test copy (the baseline, the flag and the local/ files are read and written there).
 *
 * @stage tooling
 * @name Generation bench (speed + output unchanged)
 * @order 60
 * @full-only
 * @alone
 * @args-full --repo {repo}
 * @slow bench
 * @echo Generation bench (ms; "was" = test/bench_baseline.json):
 */
'use strict';
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('../tools/exit_log.js').watch('test/bench_test.js'); // failed runs -> test.js report
if (process.argv.includes('--help') || process.argv.includes('-h')) require('../tools/cli_help.js').exitWithHeaderHelp(__filename);

const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2), SAVE = args.includes('--save'), QUIZ = !args.includes('--no-quiz');
const REPO = args.includes('--repo') ? path.resolve(args[args.indexOf('--repo') + 1] || '.') : ROOT;
const BASELINE = path.join(REPO, 'test', 'bench_baseline.json');
const FLAG = ']bench_baseline.txt';
const SAMPLES = path.join(REPO, 'local', 'bench_samples.json'), REVIEW = path.join(REPO, 'local', 'bench_review.txt');
const Flags = require('../tools/flags.js');
const OWNED_MAX = 700;   // "owned" = units 0..699: an early-curriculum unlock set
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const now = () => process.hrtime.bigint(), ms = a => Number(process.hrtime.bigint() - a) / 1e6;
const stats = l => { const s = l.slice().sort((a, b) => a - b), n = s.length; return { n, mean: +(s.reduce((a, b) => a + b, 0) / n).toFixed(1), p90: +s[Math.floor(n * 0.9)].toFixed(1), max: +s[n - 1].toFixed(1) }; };

let passed = 0, failed = 0;
const check = (ok, msg) => { if (ok) passed++; else failed++; console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${msg}`); };

async function main() {
	const timings = {};
	let a = now();
	const V = require(path.join(ROOT, 'korean/generation/verified_sentence_generator.js'));
	const A = require(path.join(ROOT, 'shared/sentence_adapter.js'));
	const state = require(path.join(ROOT, 'korean/state.js'));
	const units = require(path.join(ROOT, 'data/data.js')).KR_EN_languageUnits;
	timings.loadMs = +ms(a).toFixed(0);
	a = now(); const ids = V.getVerifiedTemplatesShared().map(t => t.id); timings.initMs = +ms(a).toFixed(1);

	// ---- speed: fc2-like cards
	const owned = new Set(Array.from({ length: OWNED_MAX }, (_, i) => i)), sample = [];
	for (let i = 20; i < OWNED_MAX; i += 9) sample.push(i);
	const opts = r => ({ seedOffset: r, onlyFromSet: true, allowedUnitIds: owned, queueOrder: ids, slotBias: { retries: 2, reject: u => u[0] % 2 === 0 } });
	const work = {}, delta = (a, b) => Object.fromEntries(Object.keys(b).map(k => [k, b[k] - a[k]]));
	for (const pass of ['cold', 'warm']) {
		const per = [], w0 = V.getWorkStats();
		state.setRandomSeed(1);
		for (const id of sample) { const t = now(); A.generateSentencesForUnit(id, 3, opts(7)); per.push(ms(t)); }
		timings[pass + 'Card'] = stats(per);
		work[pass] = delta(w0, V.getWorkStats());
	}
	const CACHES = ['snapshotBuilds', 'difficultyComputes', 'slotContextBuilds', 'slotListComputes', 'matchComputes', 'baselineChecks'];
	const rebuilt = CACHES.filter(k => work.warm[k] !== 0);
	check(!rebuilt.length, `a second identical pass rebuilds no cache${rebuilt.length ? ' -> ' + rebuilt.map(k => `${k} +${work.warm[k]}`).join(', ') : ''}`);
	check(work.warm.templateAttempts === work.cold.templateAttempts && work.warm.astFallbackCalls === work.cold.astFallbackCalls,
		`the same seeded pass does the same work twice (template attempts ${work.cold.templateAttempts}/${work.warm.templateAttempts}, AST fallbacks ${work.cold.astFallbackCalls}/${work.warm.astFallbackCalls})`);

	V.syncOwnedUnits([]); V.syncOwnedUnits([...owned]);
	const slices = []; for (;;) { const t = now(), more = V.availabilityStep(6); slices.push(ms(t)); if (!more) break; }
	timings.availSweep = { slices: slices.length, worstSliceMs: +Math.max(...slices).toFixed(1) };
	// Unlock 15 more units: only the new units are checked, and only against slots that were still locked.
	const a0 = V.getAvailabilityStats(), added = Array.from({ length: 15 }, (_, i) => OWNED_MAX + i);
	V.syncOwnedUnits([...owned, ...added]);
	while (V.availabilityStep(1e9));
	const a1 = V.getAvailabilityStats();
	check(a1.slotComputes === a0.slotComputes && a1.unitChecks - a0.unitChecks <= a0.lockedSlots * added.length,
		`an unlock recomputes no slot and checks each new unit at most once per locked slot (${a1.slotComputes - a0.slotComputes} recomputes, ${a1.unitChecks - a0.unitChecks} checks <= ${a0.lockedSlots} x ${added.length})`);

	// ---- output fingerprint (seeded; independent of the speed runs above)
	const lines = {}, vlines = {}, sampleUnits = {}, sampleText = {};
	const runSample = (id, mode, extra = {}) => {
		state.setRandomSeed(id + 1);
		const r = V.generateVerifiedSentencesForUnit(id, 3, { seedOffset: id % 13, ...(mode === 'owned' ? { onlyFromSet: true, allowedUnitIds: owned } : {}), ...extra });
		const line = s => `${s.verifiedTemplateId || 'ast'}|${s.ko}|${s.enLiteral}|${s.enNatural}`;
		return { text: r.sentences.map(x => `[${x.verifiedTemplateId || 'ast'}] ${x.ko} | ${x.enNatural || x.en || ''}`), hash: hash(r.sentences.map(line).join('\n')), vhash: hash(r.sentences.filter(s => s.verifiedTemplateId).map(line).join('\n')),
			units: r.sentences.flatMap(s => (s.eojeols || []).flatMap(e => (e.segments || []).map(g => g.unitId))) };
	};
	for (let id = 0; id < units.length; id += 5) {
		for (const mode of ['all', 'owned']) {
			const r = runSample(id, mode);
			lines[`${id}:${mode}`] = r.hash; vlines[`${id}:${mode}`] = r.vhash; sampleUnits[`${id}:${mode}`] = r.units; sampleText[`${id}:${mode}`] = r.text;
		}
	}
	lines.fits = hash(JSON.stringify(V.listVerifiedFitsForUnit(79, [...owned]).map(r => [r.templateId, r.missing])));
	lines.ranking = hash(JSON.stringify(V.getPrioritizedVerifiedSentences().map(x => [x.id, x.difficultyScore])));

	// ---- a template edit rebuilds the shared snapshot once, not per call
	const editId = ids[0], w2 = V.getWorkStats();
	V.updateVerifiedSentenceTitle(editId, 'bench edit');
	for (const id of sample.slice(0, 5)) A.generateSentencesForUnit(id, 3, opts(3));
	const builds = V.getWorkStats().snapshotBuilds - w2.snapshotBuilds;
	V.resetHardcodedVerifiedSentence(editId);
	check(builds === 1 && V.getVerifiedTemplatesShared().find(t => t.id === editId).title !== 'bench edit', `a template edit rebuilds the snapshot exactly once (${builds}) and the reset restores it`);

	// ---- fc2 quiz build (jsdom)
	if (QUIZ) timings.quizBuild = await quizTimings();

	const dataHash = hash(['data/data.js', 'data/verified_sentences.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')).join('\0'));   // CRLF/LF checkouts hash alike
	const base = fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : null;

	console.log('Generation bench (ms; "was" = saved baseline, often another machine)');
	const fmt = (k, v) => `${k.padEnd(14)} ${JSON.stringify(v)}${base && base.timings && base.timings[k] !== undefined ? '   was ' + JSON.stringify(base.timings[k]) : ''}`;
	for (const [k, v] of Object.entries(timings)) console.log('  ' + fmt(k, v));

	const changed = base ? Object.keys({ ...base.lines, ...lines }).filter(k => base.lines[k] !== lines[k]) : [];
	const dataChanged = Boolean(base) && base.dataHash !== dataHash;
	// With changed data (a chapter ingest), a changed sample is explained when its unit is new, when it now uses a new unit, or when
	// replaying it without the templates added since the baseline gives the baseline's verified-template sentences (and, unless units
	// were added, which reshuffles the AST fallback's random draws, the baseline's whole output). Only the rest needs a human review.
	// The baseline stores template ids, the unit count and a second hash of the verified sentences only (no text).
	const templateIds = V.getAllVerifiedSentences().map(t => t.id).sort();
	const newTemplateIds = new Set(base && base.templates ? templateIds.filter(t => !base.templates.includes(t)) : []);
	const unitsAdded = Boolean(base && base.unitCount && base.unitCount !== units.length);
	const explained = k => {
		const m = /^(\d+):(\w+)$/.exec(k);
		if (!(k in base.lines) || !m) return true;
		if (base.unitCount && (sampleUnits[k] || []).some(u => u >= base.unitCount)) return true;
		if (!base.vlines) return false;
		const r = runSample(Number(m[1]), m[2], { excludeTemplateIds: newTemplateIds });
		return r.vhash === base.vlines[k] && (unitsAdded || r.hash === base.lines[k]);
	};
	const unexplained = dataChanged ? changed.filter(k => !explained(k)) : changed;
	const autoSave = !SAVE && dataChanged && changed.length > 0 && unexplained.length === 0;
	const sampleName = k => { const m = /^(\d+):(\w+)$/.exec(k); return m && units[Number(m[1])] ? `unit ${m[1]} ${units[Number(m[1])][1]} (${m[2]})` : k; };
	if (SAVE || autoSave) {
		fs.writeFileSync(BASELINE, JSON.stringify({ savedAt: new Date().toISOString(), dataHash, timings, work: work.cold, unitCount: units.length, templates: templateIds, lines, vlines }, null, 1) + '\n');
		Flags.removeFlag(REPO, FLAG);
		saveSamples(lines, sampleText);
		if (autoSave) console.log(`  all ${changed.length} changed samples are explained by ${newTemplateIds.size} new templates or new units: baseline re-saved, nothing to review`);
		console.log(`Saved baseline: ${Object.keys(lines).length} output hashes -> ${path.relative(REPO, BASELINE)} (${FLAG} removed)`);
		check(true, 'baseline saved');
	} else if (changed.length) {
		const review = writeReview(changed, unexplained, base, sampleText, sampleName);
		Flags.writeFlag(REPO, FLAG, {
			head: `blocks commits: generation output differs from the saved bench baseline in ${changed.length} of ${Object.keys(lines).length} samples, ${unexplained.length} not explained by new templates or units (data files changed: ${dataChanged ? 'yes' : 'no'}). Review those, then: node tools/flags.js resolve --reviewed "${FLAG}"`,
			action: 'bench_save',
			details: [`Sentences before and after, every changed sample: ${review}`,
				'What to check: the uncommitted change (git diff --stat) should explain every changed sample: a fix, a new rule, tuned',
				'templates or edited units. Samples for units the change cannot touch mean an unintended side effect: find it instead of resolving.',
				`Changed samples not explained by the ${newTemplateIds.size} new templates or new units (unit, mode: all units / owned = units 0..699):`, ...unexplained.slice(0, 40).flatMap(k => ['  ' + sampleName(k), ...(unexplained.length <= 15 ? (sampleText[k] || []).map(t => `      now: ${t}`) : [])]), ...(unexplained.length > 40 ? [`  ... ${unexplained.length - 40} more`] : []),
				`Explained (the unit is new, uses a new unit, or only the new templates changed it): ${changed.length - unexplained.length}`],
			milestone: `${changed.length} samples differ (data changed: ${dataChanged ? 'yes' : 'no'})`,
		});
		console.log(`  output differs in ${changed.length} samples: ${FLAG} written (review, then node tools/flags.js resolve --reviewed "${FLAG}")`);
	} else { Flags.removeFlag(REPO, FLAG); if (base) saveSamples(lines, sampleText); }
	if (SAVE) { /* saved above */ } else if (!base) {
		check(false, `no baseline at ${path.relative(REPO, BASELINE)}: run node test/bench_test.js --save`);
	} else if (dataChanged) {
		console.log(changed.length ? `  (data/data.js or data/verified_sentences.js changed since the baseline: the ${changed.length} output differences are expected; review them in ${FLAG})`
			: '  (data/data.js or data/verified_sentences.js changed since the baseline, but the output is identical: nothing to review)');
		check(true, `bench ran (data changed; ${changed.length} output samples differ)`);
	} else {
		const diff = changed;
		const grew = base.work ? Object.keys(work.cold).filter(k => work.cold[k] > (base.work[k] ?? Infinity)) : [];
		console.log(`  ${'work (cold)'.padEnd(14)} ${JSON.stringify(work.cold)}${base.work ? '   was ' + JSON.stringify(base.work) : ''}`);
		check(grew.length === 0, grew.length ? `the seeded pass does more work than the baseline: ${grew.map(k => `${k} ${base.work[k]} -> ${work.cold[k]}`).join(', ')}. Intended? --save`
			: 'the seeded pass does no more work than the baseline');
		check(diff.length === 0, diff.length ? `generation output changed for ${diff.length} of ${Object.keys(lines).length} unit/mode samples with unchanged data (first: ${diff.slice(0, 6).join(', ')}). Intended? review ${FLAG}`
			: `generation output identical to the baseline (${Object.keys(lines).length} samples)`);
	}
	console.log(`\nTOTAL TESTS: ${passed + failed}\nPASSED:      ${passed}\nFAILED:      ${failed}`);
	process.exit(failed ? 1 : 0);
}

/** local/bench_samples.json: each sample's hash and sentences, so a later changed run can show what it used to say. */
function saveSamples(lines, sampleText) {
	try {
		fs.mkdirSync(path.dirname(SAMPLES), { recursive: true });
		const out = {};
		for (const k of Object.keys(sampleText)) out[k] = { hash: lines[k], text: sampleText[k] };
		fs.writeFileSync(SAMPLES, JSON.stringify({ savedAt: new Date().toISOString(), samples: out }) + '\n');
	} catch (_) { /* review text is a convenience: a read-only checkout still runs the bench */ }
}
/** local/bench_review.txt: every changed sample (unexplained first); "was" from local/bench_samples.json when it matches the baseline. */
function writeReview(changed, unexplained, base, sampleText, sampleName) {
	let old = {};
	try { old = JSON.parse(fs.readFileSync(SAMPLES, 'utf8')).samples || {}; } catch (_) { /* none yet */ }
	const un = new Set(unexplained), order = [...unexplained, ...changed.filter(k => !un.has(k))];
	const out = [`Bench review ${new Date().toISOString()}: ${changed.length} changed samples (${unexplained.length} not explained by new templates or units, listed first).`,
		'Lines: "-" only before, "+" only now, " " unchanged. "was" is missing where local/bench_samples.json does not match the baseline.', ''];
	let withWas = 0;
	for (const k of order) {
		const o = old[k] && base && old[k].hash === base.lines[k] ? old[k].text : null, now = sampleText[k] || [];
		if (o) withWas++;
		out.push(`## ${sampleName(k)}${un.has(k) ? '' : '   (explained)'}`);
		if (o) for (const t of o) out.push(`  ${now.includes(t) ? ' ' : '-'} was: ${t}`);
		for (const t of now) out.push(`  ${o && o.includes(t) ? ' ' : '+'} now: ${t}`);
	}
	try { fs.mkdirSync(path.dirname(REVIEW), { recursive: true }); fs.writeFileSync(REVIEW, out.join('\n') + '\n'); } catch (_) { return `(could not write ${path.relative(REPO, REVIEW)})`; }
	return `${path.relative(REPO, REVIEW)} (${withWas} of ${order.length} with the old sentences)`;
}

/** Load fc2/index.html in jsdom (as the UI test does) and time buildSentenceTest on a spread of cards. */
async function quizTimings() {
	const { JSDOM, VirtualConsole } = require('jsdom');
	const page = path.join(ROOT, 'fc2', 'index.html');
	const dom = await JSDOM.fromFile(page, {
		url: require('url').pathToFileURL(page).href + '?debug',   // plain ?debug never saves anything
		runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
		beforeParse(w) {
			const mem = new Map();
			Object.defineProperty(w, 'localStorage', { value: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) } });
			w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
			w.SpeechSynthesisUtterance = function() {};
			Object.defineProperty(w, 'speechSynthesis', { value: { speak() {}, cancel() {}, getVoices: () => [] } });
		}
	});
	const w = dom.window;
	await new Promise(r => w.addEventListener('load', r));
	await w.fc2App.ready;
	const app = w.fc2App;
	app.closeModal(); app.prefetchSoon = () => {};
	app.g.owned = Array.from({ length: OWNED_MAX }, (_, i) => i); app.opts.onlyOwned = true;
	const per = [];
	for (let id = 20; id < OWNED_MAX; id += 23) {
		const { sentences } = app.generateFor(id);
		for (const s of sentences.slice(0, 2)) { const t = w.performance.now(); app.buildSentenceTest(s, false, id); per.push(w.performance.now() - t); }
	}
	w.close();
	return stats(per);
}

main().catch(e => { console.error(e); console.log(`\nTOTAL TESTS: ${passed + failed + 1}\nPASSED:      ${passed}\nFAILED:      ${failed + 1}`); process.exit(1); });
