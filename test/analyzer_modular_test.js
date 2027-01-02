#!/usr/bin/env node

// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('../data/constants.js') : (typeof window !== 'undefined' ? window : {});
/**
 * test/analyzer_modular_test.js
 *
 * Automated regression test suite for the modularized Korean Text Analyzer
 * subsystem (korean/analyzer/).
 *
 * Validates:
 *  1. Zero platform dependencies (no fs/path leaks in korean/analyzer/*).
 *  2. Fast indexer and dynamic semantic category extraction from data.js.
 *  3. Syntax frame evaluation and pedagogical ambiguity preservation.
 *  4. Composable verb morphology & irregular stem recovery.
 *  5. Sentence-level multi-word constructions (e.g. -(으)ㄹ 수 있다, -(으)ㄴ 후에).
 *  6. Runtime performance for arbitrary user inputs (homework / K-pop lyrics).
 *
 * @stage engine
 * @name Text Analyzer Modular Subsystem
 * @order 130
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const korean = require('../korean/index.js');
const analyzer = korean.analyzer;

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function check(desc, fn) {
	totalTests++;
	try {
		fn();
		passedTests++;
		console.log(`  [PASS] ${desc}`);
	} catch (err) {
		failedTests++;
		console.error(`  [FAIL] ${desc}`);
		console.error(`         ${err.message}`);
	}
}

console.log("======================================================");
console.log("       KOREAN TEXT ANALYZER MODULAR TEST SUITE        ");
console.log("======================================================\n");

// -----------------------------------------------------------------------------
// 1. Browser Independence & Architecture Integrity
// -----------------------------------------------------------------------------
console.log("[1] Browser Independence & Clean Module Separation");

check("korean/analyzer core modules must NOT require Node 'fs' or 'path'", () => {
	const analyzerDir = path.resolve(__dirname, '..', 'korean', 'analyzer');
	const files = fs.readdirSync(analyzerDir).filter(f => f.endsWith('.js'));
	assert.ok(files.length >= 6, `Expected at least 6 analyzer modules, found ${files.length}`);

	for (const file of files) {
		const content = fs.readFileSync(path.join(analyzerDir, file), 'utf8');
		assert.ok(!content.includes("require('fs')"), `${file} must not require 'fs'`);
		assert.ok(!content.includes('require("fs")'), `${file} must not require "fs"`);
		assert.ok(!content.includes("require('path')"), `${file} must not require 'path'`);
		assert.ok(!content.includes('require("path")'), `${file} must not require "path"`);
	}
});

check("korean.js re-exports analyzer subsystem cleanly", () => {
	assert.ok(korean.analyzer, "korean.analyzer must be defined");
	assert.strictEqual(typeof korean.analyzePassage, 'function', "analyzePassage must be exported");
	assert.strictEqual(typeof korean.analyzeSentence, 'function', "analyzeSentence must be exported");
	assert.strictEqual(typeof korean.analyzeSingleToken, 'function', "analyzeSingleToken must be exported");
});

// -----------------------------------------------------------------------------
// 2. Dynamic Indexing & Semantic Classification
// -----------------------------------------------------------------------------
console.log("\n[2] Dynamic Indexing & Semantic Stems");

check("Fast index caches semantic tags and dynamically classifies verb stems", () => {
	const index = analyzer.getIndex();
	assert.ok(index.unitById instanceof Map, "unitById must be a Map");
	assert.ok(index.vocabByKo instanceof Map, "vocabByKo must be a Map");
	assert.ok(index.motionVerbStems instanceof Set, "motionVerbStems must be a Set");
	assert.ok(index.stativeVerbStems instanceof Set, "stativeVerbStems must be a Set");

	// Motion verbs from data.js
	assert.ok(index.motionVerbStems.has("가"), "가 must be in motionVerbStems");
	assert.ok(index.motionVerbStems.has("오"), "오 must be in motionVerbStems");

	// Stative verbs from data.js
	assert.ok(index.stativeVerbStems.has("있"), "있 must be in stativeVerbStems");
	assert.ok(index.stativeVerbStems.has("많"), "많 must be in stativeVerbStems");

	// Pre-computed semantic tags
	const id132Tags = index.semanticTagsByUnitId.get(132); // 에 (location)
	assert.ok(id132Tags instanceof Set, "Tags for unit 132 must be a Set");
});

check("Pronoun sandhi map is populated dynamically from data.js", () => {
	const index = analyzer.getIndex();
	assert.ok(index.pronounSandhiMap.has("제"), "제 must be in pronounSandhiMap");
	assert.ok(index.pronounSandhiMap.has("내"), "내 must be in pronounSandhiMap");
	assert.ok(index.pronounSandhiMap.has("네"), "네 must be in pronounSandhiMap");
});

// -----------------------------------------------------------------------------
// 3. SyntaxFrame Evaluation & Disambiguation
// -----------------------------------------------------------------------------
console.log("\n[3] SyntaxFrame & Disambiguation");

check("evaluateSyntaxFrame distinguishes directional vs locative 에 based on motion predicate", () => {
	const index = analyzer.getIndex();
	const unit200 = index.unitById.get(200); // 에 (direction)
	const unit132 = index.unitById.get(132); // 에 (location)
	const placeUnit = index.vocabByKo.get("학교")[0];
	const motionPred = index.vocabByKo.get("가다")[0];
	const stativePred = index.vocabByKo.get("있다")[0];

	// School + motion (가다) -> directional should score higher
	const dirEval = analyzer.evaluateSyntaxFrame(unit200, {
		nounStemUnit: placeUnit,
		clausePredicate: motionPred
	}, index);
	assert.strictEqual(dirEval.matches, true);
	assert.strictEqual(dirEval.score, 1.0);

	// School + stative (있다) -> locational should score higher
	const locEval = analyzer.evaluateSyntaxFrame(unit132, {
		nounStemUnit: placeUnit,
		clausePredicate: stativePred
	}, index);
	assert.strictEqual(locEval.matches, true);
	assert.strictEqual(locEval.score, 0.95);
});

// -----------------------------------------------------------------------------
// 4. Verb Morphology & Irregular Deconstruction
// -----------------------------------------------------------------------------
console.log("\n[4] Verb Morphology & Irregular Deconstruction");

check("matchVerbSuffix deconstructs irregular and compound inflected verbs", () => {
	const index = analyzer.getIndex();

	// ㅂ-irregular: 어려웠어요 -> 어렵다
	const v1 = analyzer.matchVerbSuffix("어려웠어요", "", "", index, analyzer.evaluateSyntaxFrame);
	assert.ok(v1, "어려웠어요 must match verb suffix");
	assert.strictEqual(v1.lexical.text, "어렵다");
	assert.strictEqual(v1.lexical.pos, K.DESCRIPTIVE_VERB);

	// Inchoative: 익숙해졌어요 -> 익숙하다 + -어지다 (801)
	const v2 = analyzer.matchVerbSuffix("익숙해졌어요", "", "", index, analyzer.evaluateSyntaxFrame);
	assert.ok(v2, "익숙해졌어요 must match verb suffix");
	assert.strictEqual(v2.lexical.text, "익숙하다");
	assert.ok(v2.grammar.some(g => g.unit && g.unit[0] === 801), "Must include -어지다 (ID 801)");

	// Open stem formal: 배웁니다 -> 배우다 + -ㅂ니다 (50)
	const v3 = analyzer.matchVerbSuffix("배웁니다", "", "", index, analyzer.evaluateSyntaxFrame);
	assert.ok(v3, "배웁니다 must match verb suffix");
	assert.strictEqual(v3.lexical.text, "배우다");

	// Contracted past: 가서 -> 가다 + -아/어서 (459)
	const v4 = analyzer.matchVerbSuffix("가서", "", "", index, analyzer.evaluateSyntaxFrame);
	assert.ok(v4, "가서 must match verb suffix");
	assert.strictEqual(v4.lexical.text, "가다");
});

// -----------------------------------------------------------------------------
// 5. Multi-Word Sentence Constructions (/*js:matcher*/ Engine)
// -----------------------------------------------------------------------------
console.log("\n[5] Multi-Word Sentence Constructions");

check("index compiles and registers SyntaxFrame /*js:matcher*/ rules", () => {
	const index = analyzer.getIndex();
	assert.ok(Array.isArray(index.mweRules), "index.mweRules must be an array");
	assert.ok(index.mweRules.length >= 17, `Expected at least 17 MWE rules, got ${index.mweRules.length}`);

	// Test compilation of custom matcher
	const customFn = analyzer.compileMweMatcher("/*js:matcher*/ ({ w1 }) => w1 === '테스트' ? { span: 1 } : null");
	assert.strictEqual(typeof customFn, "function", "compileMweMatcher must return a function");
	assert.deepStrictEqual(customFn({ w1: "테스트" }), { span: 1 });
	assert.strictEqual(customFn({ w1: "다른단어" }), null);
});

check("analyzeSentence parses auxiliary and bound noun patterns via SyntaxFrame matchers", () => {
	// -(으)ㄹ 수 있다 (ID 522)
	const s1 = analyzer.analyzeSentence("한국어를 배울 수 있습니다.");
	const aux1 = s1.tokens.find(t => t.category === K.AUXILIARY_CONSTRUCTION);
	assert.ok(aux1, "Must recognize auxiliary construction for -(으)ㄹ 수 있다");
	assert.ok(aux1.surface.includes("배울 수 있습니다"));

	// -(으)ㄴ 후에 (ID 710)
	const s2 = analyzer.analyzeSentence("밥을 먹은 후에 운동을 합니다.");
	const aux2 = s2.tokens.find(t => t.category === K.AUXILIARY_CONSTRUCTION);
	assert.ok(aux2, "Must recognize auxiliary construction for -(으)ㄴ 후에");
	assert.ok(aux2.surface.includes("먹은 후에"));

	// -고 싶다 (ID 417)
	const s3 = analyzer.analyzeSentence("한국에 가고 싶어요.");
	const aux3 = s3.tokens.find(t => t.category === K.AUXILIARY_CONSTRUCTION);
	assert.ok(aux3, "Must recognize auxiliary construction for -고 싶다");
	assert.ok(aux3.surface.includes("가고 싶어요"));

	// -지 않다 (ID 274)
	const s4 = analyzer.analyzeSentence("맵지 않아요.");
	const aux4 = s4.tokens.find(t => t.category === K.AUXILIARY_CONSTRUCTION);
	assert.ok(aux4, "Must recognize auxiliary construction for -지 않다");
	assert.ok(aux4.surface.includes("맵지 않아요"));
});

check("isInformalConnective checks against Set populated during initialization", () => {
	const index = analyzer.getIndex();
	assert.ok(index.informalConnectiveEndings instanceof Set, "informalConnectiveEndings must be a Set");
	assert.ok(index.informalConnectiveEndings.size > 20, "informalConnectiveEndings must be dynamically populated with verb endings");

	// Key informal connective endings derived from verbs or default baseline
	assert.ok(index.informalConnectiveEndings.has("해"), "해 must be in informalConnectiveEndings");
	assert.ok(index.informalConnectiveEndings.has("돼"), "돼 must be in informalConnectiveEndings");
	assert.ok(index.informalConnectiveEndings.has("가"), "가 must be in informalConnectiveEndings");
	assert.ok(index.informalConnectiveEndings.has("와"), "와 must be in informalConnectiveEndings");
	assert.ok(index.informalConnectiveEndings.has("봐"), "봐 must be in informalConnectiveEndings");
	assert.ok(index.informalConnectiveEndings.has("드셔"), "드셔 must be in informalConnectiveEndings");

	// Evaluation with index
	assert.strictEqual(analyzer.isInformalConnective("사", index), true);
	assert.strictEqual(analyzer.isInformalConnective("가", index), true);
	assert.strictEqual(analyzer.isInformalConnective("먹어", index), true);
	assert.strictEqual(analyzer.isInformalConnective("공부해", index), true);
	assert.strictEqual(analyzer.isInformalConnective("책상", index), false);
	assert.strictEqual(analyzer.isInformalConnective("공부", index), false);

	// Evaluation without index (graceful fallback to dynamically inferred DEFAULT_INFORMAL_CONNECTIVES)
	assert.strictEqual(analyzer.isInformalConnective("해"), true);
	assert.strictEqual(analyzer.isInformalConnective("가"), true);
	assert.strictEqual(analyzer.isInformalConnective("책상"), false);

	// Verify buildInformalConnectives dynamically infers 90+ endings from units and morphology
	assert.strictEqual(typeof analyzer.buildInformalConnectives, "function", "buildInformalConnectives must be exported");
	const inferredSet = analyzer.buildInformalConnectives();
	assert.ok(inferredSet.size >= 90, `Expected at least 90 dynamically inferred endings, got ${inferredSet.size}`);
	assert.ok(inferredSet.has("드셔"), "드셔 must be dynamically derived from 드시다");
	assert.ok(inferredSet.has("마셔"), "마셔 must be dynamically derived from 마시다");
});

// -----------------------------------------------------------------------------
// 7. Compound Particle Recognition & Decomposition
// -----------------------------------------------------------------------------
console.log("\n[7] Compound Particle Recognition & Dynamic Decomposition");

check("decomposeCompoundParticle breaks down multi-clitic stacks into constituent morphemes", () => {
	const decomp1 = analyzer.decomposeCompoundParticle("으로는");
	assert.ok(decomp1, "으로는 must decompose into compound particle");
	assert.strictEqual(decomp1.p1.text, "으로");
	assert.strictEqual(decomp1.p2.text, "는");
	assert.ok(decomp1.ids.includes(1240) && decomp1.ids.includes(36));

	const decomp2 = analyzer.decomposeCompoundParticle("와는");
	assert.ok(decomp2, "와는 must decompose");
	assert.strictEqual(decomp2.p1.text, "와");
	assert.strictEqual(decomp2.p2.text, "는");

	const decomp3 = analyzer.decomposeCompoundParticle("과도");
	assert.ok(decomp3, "과도 must decompose");
	assert.strictEqual(decomp3.p1.text, "과");
	assert.strictEqual(decomp3.p2.text, "도");

	// Non-compound single particles must not false-positive
	assert.strictEqual(analyzer.decomposeCompoundParticle("는"), null);
	assert.strictEqual(analyzer.decomposeCompoundParticle(""), null);
});

check("recognizeCompoundParticle scans words and isolates known nominal stems", () => {
	const index = analyzer.getIndex();

	// Existing compound particle on dictionary noun: 선생님께서도
	const r1 = analyzer.recognizeCompoundParticle("선생님께서도", index.vocabByKo);
	assert.ok(r1, "선생님께서도 must match compound particle");
	assert.strictEqual(r1.stem, "선생님");
	assert.strictEqual(r1.compoundText, "께서도");
	assert.strictEqual(r1.isExistingSpec, true);

	// Existing compound particle on dictionary noun: 중국에서는
	const r2 = analyzer.recognizeCompoundParticle("중국에서는", index.vocabByKo);
	assert.ok(r2, "중국에서는 must match compound particle");
	assert.strictEqual(r2.stem, "중국");
	assert.strictEqual(r2.compoundText, "에서는");

	// Candidate unspec'd compound particle on dictionary noun: 책상으로는
	const r3 = analyzer.recognizeCompoundParticle("책상으로는", index.vocabByKo);
	assert.ok(r3, "책상으로는 must recognize unspec'd compound particle");
	assert.strictEqual(r3.stem, "책상");
	assert.strictEqual(r3.compoundText, "으로는");
	assert.strictEqual(r3.isExistingSpec, false);
	assert.ok(r3.suggestedSpec.includes("으로는"));

	// allowUnknownStem allows isolating stem for unrepresented words
	const r4 = analyzer.recognizeCompoundParticle("만리장성에서는", index.vocabByKo, { allowUnknownStem: true });
	assert.ok(r4, "Must isolate stem even if word is unrepresented when allowUnknownStem is true");
	assert.strictEqual(r4.stem, "만리장성");
	assert.strictEqual(r4.compoundText, "에서는");
});

// -----------------------------------------------------------------------------
// 8. Proper Name & Diminutive Scaffolder Heuristic
// -----------------------------------------------------------------------------
console.log("\n[8] Proper Name & Diminutive Scaffolder Heuristic");

const { detectProperNameCandidate, scaffoldUnit } = require('../schema_analysis.js');

check("detectProperNameCandidate identifies vocative and diminutive suffixes", () => {
	// Consonant stem + vocative -아: 미진아 -> 미진
	const n1 = detectProperNameCandidate("미진아");
	assert.ok(n1, "미진아 must be detected as proper name");
	assert.strictEqual(n1.baseName, "미진");

	// Open vowel stem + vocative -야: 영수야 -> 영수
	const n2 = detectProperNameCandidate("영수야");
	assert.ok(n2, "영수야 must be detected as proper name");
	assert.strictEqual(n2.baseName, "영수");

	// Consonant stem + diminutive -이: 미진이 -> 미진
	const n3 = detectProperNameCandidate("미진이");
	assert.ok(n3, "미진이 must be detected as proper name");
	assert.strictEqual(n3.baseName, "미진");

	// Non-Hangul or discourse words must NOT be detected as names
	assert.strictEqual(detectProperNameCandidate("오전9:40"), null);
	assert.strictEqual(detectProperNameCandidate("근데"), null);
	assert.strictEqual(detectProperNameCandidate("그리고"), null);
});

check("detectProperNameCandidate extracts dialogue speakers and event associations", () => {
	const sampleDialogue = `
내일 왕웨이 집들이가 있다고 들었어?
오전9:47
서연
그럼 근데 뭘 사가지고 가지?
다니엘
글쎄...
민준
오전9:40
그거 좋을 것 같아.
	`;

	// Associated celebration: "왕웨이 집들이"
	const d1 = detectProperNameCandidate("왕웨이", sampleDialogue);
	assert.ok(d1, "왕웨이 must be detected via event association");
	assert.strictEqual(d1.baseName, "왕웨이");

	// Dialogue speaker turns: 서연, 다니엘 (one-syllable names such as 린 are below the 2-syllable floor by design), 민준
	const d2 = detectProperNameCandidate("서연", sampleDialogue);
	assert.ok(d2, "서연 must be detected via speaker turn");
	assert.strictEqual(d2.baseName, "서연");

	const d3 = detectProperNameCandidate("다니엘", sampleDialogue);
	assert.ok(d3, "다니엘 must be detected via speaker turn");

	const d4 = detectProperNameCandidate("민준", sampleDialogue);
	assert.ok(d4, "민준 must be detected via speaker turn");

	// Timestamps must not be recognized as names
	assert.strictEqual(detectProperNameCandidate("오전9:47", sampleDialogue), null);
});

check("scaffoldUnit automatically scaffolds proper names with taxonomy tags", () => {
	const unit = scaffoldUnit("수현", "studytext99", {
		passageText: "오늘 수현 집들이가 있는 거 알고 있지?"
	});
	assert.ok(unit, "scaffoldUnit must generate unit");
	assert.strictEqual(unit.Korean, "수현");
	assert.strictEqual(unit.PartofSpeech, K.NOUN);
	assert.deepStrictEqual(unit.SemanticTags, ["name", K.PROPER_NOUN]);
	const vector = typeof unit.SemanticVector === 'string' ? JSON.parse(unit.SemanticVector) : (unit.SemanticVector || unit.SemanticData);
	assert.strictEqual(vector.domain, K.PERSON);
	assert.strictEqual(vector.type, "name");
});

// -----------------------------------------------------------------------------
// 9. Merged duplicates (alias rows, tools/merge_units.js) are never parse results
// -----------------------------------------------------------------------------
console.log("\n[9] Merged Duplicate Units Never Parsed");

check("analyzing a merged lexical duplicate's spelling yields a live unit, never the alias row", () => {
	const { KR_EN_languageUnits: units, DATA_SCHEMA: D } = require('../data/data.js');
	const aliases = units.filter(u => u[D.PartofSpeech] === K.ALIAS && /^[가-힣]+$/.test(u[D.Korean]));
	assert.ok(aliases.length > 0, 'expected at least one lexical alias to check');
	const idx = analyzer.getIndex();
	for (const a of aliases) {
		const tok = analyzer.analyzeSentence(`${a[D.Korean]} 있어요.`, 1, idx).tokens[0];
		const id = tok && tok.lexical && tok.lexical.unit ? tok.lexical.unit[D.Id] : null;
		assert.notStrictEqual(id, a[D.Id], `${a[D.Korean]} parsed as alias #${a[D.Id]}`);
		assert.ok(id === null || units[id][D.PartofSpeech] !== K.ALIAS, `${a[D.Korean]} parsed as an alias row`);
	}
});

// Connective-stem reverse lookup (verb_morphology matchByConnectiveStem): forms the suffix rules reduced to a non-existent verb.
check("Connective-stem fallback: contracted 아/어 forms, ㅎ-irregular past and -어지다 after any stem", () => {
	const idx = analyzer.getIndex();
	const tok = w => analyzer.analyzeSentence(w + '.', 1, idx).tokens[0];
	const cases = [
		['배워요', '배우다', []], ['다녀요', '다니다', []], ['가르쳐요', '가르치다', []], ['마셔요', '마시다', []],
		['어땠어요', '어떻다', []], ['더워졌어요', '덥다', ['-어지다']], ['많아졌어요', '많다', ['-어지다']],
		['좋아졌어요', '좋다', ['-어지다']], ['바빠졌어요', '바쁘다', ['-어지다']], ['조용해지지', '조용하다', ['-어지다']],
		['먹어요', '먹다', []], ['갔어요', '가다', []]
	];
	for (const [w, lemma, must] of cases) {
		const t = tok(w);
		assert.ok(t && t.lexical && t.lexical.unit, `${w}: no known verb`);
		assert.strictEqual(t.lexical.text, lemma, `${w} -> ${t.lexical.text}, expected ${lemma}`);
		const g = (t.grammar || []).map(x => x.text);
		for (const m of must) assert.ok(g.includes(m), `${w}: grammar ${JSON.stringify(g)} lacks ${m}`);
	}
});

check("Spaced nouns: a noun written across words joins into one token (spaced or unspaced in data.js)", () => {
	const idx = analyzer.getIndex();
	const toks = s => analyzer.analyzeSentence(s, 1, idx).tokens.map(t => `${t.surface}=${t.lexical && t.lexical.text}`);
	assert.ok(toks('무역 회사에서 일해요.').includes('무역 회사에서=무역 회사'), 'spaced unit 무역 회사');
	assert.ok(toks('신문 방송학을 전공해요.').includes('신문 방송학을=신문방송학'), 'unspaced unit written with a space');
	assert.ok(toks('한국 음식을 먹어요.').includes('음식을=음식'), 'two ordinary nouns stay separate');
	assert.ok(toks('민준 씨, 요즘 어떻게 지내세요?').includes('씨=씨'), 'name suffix 씨 as its own word');
});

check("Fallback infixes, copula + -네요, attached auxiliaries, -기 + particle, a weak verb guess yields to a known noun", () => {
	const idx = analyzer.getIndex();
	const toks = s => analyzer.analyzeSentence(s, 1, idx).tokens;
	const one = (w, lemma, must = []) => {
		const t = toks(w + '.')[0];
		assert.ok(t && t.lexical && t.lexical.unit, `${w}: no known unit`);
		assert.strictEqual(t.lexical.text, lemma, `${w} -> ${t.lexical.text}, expected ${lemma}`);
		const g = (t.grammar || []).map(x => x.text);
		for (const m of must) assert.ok(g.some(x => x.includes(m)), `${w}: grammar ${JSON.stringify(g)} lacks ${m}`);
	};
	one('바쁘시겠어요', '바쁘다', ['시', '-겠-']);          // plain stem + honorific + 겠
	one('가시겠어요', '가다', ['시', '-겠-']);
	one('반가웠겠네요', '반갑다', ['-았/었-', '-겠-', '-네요']);   // past + 겠 + 네요
	one('생일이네요', '생일', ['-네요']);                   // noun + copula + 네요
	one('공부하기가', '공부하다', ['-기']);                 // nominalizer + particle
	one('먹기를', '먹다', ['-기']);
	one('얘기를', '얘기', []);                              // 이야기 via SemanticData.aliases, not a verb "얘다"
	const show = s => toks(s).map(t => `${t.surface}=${t.lexical && t.lexical.text}`);
	assert.ok(show('왕웨이 씨하고 오세요.').includes('씨하고=씨'), 'a non-existent verb guess (씨하다) yields to 씨 + 하고');
	assert.ok(show('미진 씨예요.').includes('씨예요=씨'), '씨 + copula');
	assert.ok(show('소개해줬어요.').includes('소개해 줬어요.=소개하다'), 'an attached auxiliary (소개해줬어요) is read like the spaced spelling');
	assert.ok(show('항상 엄마 일을 많이 도와 드려요.').includes('도와 드려요.=돕다'), '-아/어 드리다 with 드려요');
	assert.ok(show('머리가 긴 아이는 누구예요?').includes('긴=길다'), 'ㄹ-drop modifier (긴 -> 길다)');
	one('선생님이십니다', '선생님', ['-(으)시-', '-습니다']);   // noun + honorific copula
	const yon = toks('연세 대학교 학생인데 친절해요.')[0], age = toks('할머니 연세가 어떻게 되세요?')[1];
	assert.ok(yon.lexical.text === '연세대학교' && age.lexical.unit && /age/.test(age.lexical.unit[2]),
		'연세 대학교 joins to the school; 연세 alone stays the honorific "age"');
	// chapter 3 (2026-12-02): misreads found while ingesting the book
	const s3 = s => show(s).join(' ');
	assert.ok(s3('푸른 바다가 아름다워요.').includes('바다가=바다'), 'a noun ending in 다 + 가 is noun + particle, not -다가');
	assert.ok(!toks('제 고향은 중국 베이징이에요.').some(t => (t.grammar || []).some(g => /중이다/.test(g.text))), '중국 is not -는 중이다');
	assert.ok(s3('제주도에 가 봤어요?').includes('가 봤어요?=가다'), '가 봤어요: 가다 + -아/어 보다, not the particle 가');
	assert.ok(s3('고향에는 얼마 만에 간 거예요?').includes('간=가다'), 'a noun homograph before a bound noun (간 거예요) is the adnominal verb');
	assert.ok(toks('저는 일 년 만에 갔어요.')[1].lexical.unit[3] === 'Number', 'a number word before a counter is the number (일 년)');
	assert.ok(s3('미진 씨 고향이 제주도지요?').includes('제주도지요=제주도'), 'noun + copula -지요 (제주도지요)');
	assert.ok(s3('형은 키가 큰데 동생은 작아요.').includes('큰데=크다'), 'ㄴ merged into a vowel stem + 데 (큰데, 비싼데)');
	assert.ok(s3('시험이 끝났기 때문에 한가해요.').includes('끝났기 때문에=끝나다'), 'contracted past + -기 때문에');
	assert.ok(s3('그리울 때도 있어요.').includes('그리울 때도=그립다'), 'ㅂ-irregular -(으)ㄹ (그리울)');
	assert.ok(s3('여행을 가서는 사진을 찍어요.').includes('가서는=가다'), 'a connective + particle (가서는) is the verb');
	// chapter 5 (2026-12-05)
	assert.ok(s3('날씨가 더우니까 집에 있어요.').includes('더우니까=덥다') && s3('싱거우면 간장을 넣으세요.').includes('싱거우면=싱겁다'), 'ㅂ-irregular -(으)니까 / -(으)면 (더우니까, 싱거우면)');
	assert.ok(s3('한국말을 배우면 재미있어요.').includes('배우면=배우다'), 'a vowel stem + 면 is not ㅂ-irregular (배우면)');
	assert.ok(s3('음료도 무료니까 꼭 가 보세요.').includes('무료니까=무료'), 'noun + copula -니까 after a vowel (무료니까)');
	assert.ok(s3('그 이야기를 들은 적이 있어요?').includes('들은=듣다') && s3('공원을 걸은 후에 쉬었어요.').includes('걸은 후에=걷다'), 'stem-final ㄹ + 은 is ㄷ-irregular (들은, 걸은)');
	assert.ok(s3('물을 끓여서 마셔요.').includes('끓여서=끓이다') && s3('친구여서 좋아요.').includes('친구여서=친구'), '-이다 verb + 어서 (끓여서) is not noun + copula; 친구여서 still is');
	assert.ok(s3('나는 학생이다.').includes('나는=나') && s3('소리가 나는 곳').includes('나는=나다'), 'sentence-initial 나는 is 나 + 는; after a subject it is 나다');
	assert.ok(s3('아버지는 김치를 좋아하시지 않아요.').includes('좋아하시지 않아요.=좋아하다'), 'honorific stem + -지 않다');
	const gids = s => toks(s).flatMap(t => (t.grammar || []).map(g => g.unit && g.unit[0]));
	assert.ok(['그럼 빨리 짐을 싸야겠네요.', '제가 도와줘야겠어요.', '저는 공부를 해야겠어요.', '택시를 타야겠습니다.'].every(x => gids(x).includes(911)), '-어야겠다 (#911) in polite, -네요, contracted and formal forms');
	assert.ok(['새로 이사한 집은 어떤가요?', '김치찌개가 매운가요?', '친구는 어느 나라 사람인가요?'].every(x => gids(x).includes(932)) && gids('어느 나라에서 오셨나요?').includes(930),
		'-은가요/ㄴ가요 (#932: 어떤가요 ㅎ-irregular, 매운가요, 사람인가요) and honorific past -나요 (#930)');
	assert.ok(s3('이 동네에서 산 지 1년쯤 됐어요.').includes('산 지=사다') || s3('이 동네에서 산 지 1년쯤 됐어요.').includes('산 지=살다'), '산 before 지 is a verb (사다/살다 for the ingester to choose), not the noun 산');
	const unit0 = (sent, i) => toks(sent)[i].lexical.unit[0];
	assert.ok(unit0('종이에 원을 그려요.', 1) !== unit0('이 가방은 오만 원이에요.', 3) && unit0('천 원만 주세요.', 1) === unit0('이 가방은 오만 원이에요.', 3),
		'a counter (원 = won) needs a number before it; otherwise the same-spelled noun (원 = circle) wins');
	assert.ok(gids('방이 컸으면 좋겠어요.').includes(912) && !gids('비가 오면 좋겠어요.').includes(912), 'past + 으면 좋겠다 is -었으면 좋겠다 (#912); the present form is not');
	assert.ok(s3('이사 준비가 힘들지요?').includes('이사=이사') || !gids('이사 준비가 힘들지요?').includes(322), 'a noun before 준비 is not an -아/어 주다 infinitive');
	assert.ok(!toks('빨리 가서 보고 싶어요.').some(t => (t.grammar || []).some(g => /보다/.test(g.text))), '가서 보고 싶어요 is -아서 + 보다, not -아/어 보다');
	// chapter 6 (2026-12-06)
	assert.ok(s3('토마토는 어디에서 파나요?').includes('파나요=팔다') && s3('김치볶음밥은 어떻게 만드나요?').includes('만드나요=만들다'), 'ㄹ-drop + -나요 (파나요, 만드나요)');
	assert.ok(s3('백화점에서 팔겠지요?').includes('팔겠지요=팔다') && gids('백화점에서 팔겠지요?').includes(837), '-겠지요 is -겠- + -지요');
	assert.ok(s3('떡볶이가 많이 매울까요?').includes('매울까요=맵다'), 'ㅂ-irregular -(으)ㄹ까요 (매울까요)');
	assert.ok(/삽니까=(사다|살다)/.test(s3('어디에서 물건을 삽니까?')) && s3('학생입니까?').includes('학생입니까=학생'), '-ㅂ니까 after a vowel stem / ㄹ-drop (삽니까), noun + 입니까');
	assert.ok(s3('귀걸이나 목걸이를 샀어요.').includes('귀걸이나=귀걸이'), 'noun ending in 이 + 나 (귀걸이나) is the known noun, not 귀걸 + 이나');
	assert.ok(['다니엘 씨는 요즘 너무 피곤해해서 쉬어요.', '가족들이 즐거워할 거예요.'].every(x => gids(x).includes(1046)), '-어하다 (#1046) attached and before -(으)ㄹ 거예요');
	assert.ok(s3('친구가 옷을 사고 싶어 하는데 어디가 좋아요?').includes('사고 싶어 하는데=사다') || s3('친구가 옷을 사고 싶어 하는데 어디가 좋아요?').includes('사고 싶어 하는데=살다'), '-고 싶어 하다 spaced, after 사고');
	// chapter 7 (2026-12-06)
	assert.ok(s3('이 빨간 가방').includes('빨간=빨갛다') && s3('하얀 운동화').includes('하얀=하얗다'), 'ㅎ-irregular adnominal (빨간, 하얀)');
	assert.ok(s3('이 양복은 어떠세요?').includes('어떠세요=어떻다') && s3('그러네요.').includes('그러네요=그렇다'), 'ㅎ-irregular drop before -(으)세요 / -네요');
	assert.ok(['하늘이 얼마나 아름다운지 몰라요.', '얼마나 힘들었는지 몰라요.', '그 사람이 얼마나 부자인지 몰라요.'].every(x => gids(x).includes(1092)) && s3('얼마나 힘들었는지 몰라요.').includes('=힘들다') && s3('얼마나 아름다운지 몰라요.').includes('=아름답다'), '얼마나 -는지 모르다 (#1092) after ㅂ-irregular, past and noun + 이다');
	assert.ok(s3('유행할 겁니다.').includes('=유행하다') && s3('어렵지 않을 겁니다.').includes('겁니다=것'), '겁니다 is 것 + 이다 + -ㅂ니다, never 걸다');
	assert.ok(s3('운동을 한 후에 쉬어요.').includes('한 후에=하다') && s3('선물을 사 드려요.').includes('드려요.=사다'), 'a number homograph opening a verb construction (한 후에, 사 드려요) is the verb');
	assert.ok(s3('어머니께서 주신 거예요.').includes('어머니께서=어머니'), '께서 is a particle, not an -아/어서 form before 주다');
	assert.ok(s3('예쁜데요.').includes('예쁜데요=예쁘다') && s3('목걸이네요.').includes('목걸이네요=목걸이') && s3('디자인이군요.').includes('디자인이군요=디자인') && s3('자네요.').includes('자네요=자다'), '-(으)ㄴ데요 after a vowel stem; noun + (이)네요 / 이군요 (a verb stem keeps the verb)');
	assert.ok(s3('이걸 볼 때마다').includes('이걸=이거') && gids('별로 가고 싶지 않아요.').includes(274) && s3('시원하니까요.').includes('=시원하다'), '이걸 = 이거 + 를; -고 싶지 않다; -(으)니까요');
	assert.ok(s3('값이 쌌어요.').includes('쌌어요=싸다') && s3('편지를 썼어요.').includes('썼어요=쓰다'), 'past 쌌 is 싸다 (the ㅡ-drop reading only when the plain verb does not exist)');
	// chapter 8 (2026-12-06)
	assert.ok(s3('밥을 많이 준비했네.').includes('준비했네=준비하다') && s3('정말 맛있었어.').includes('맛있었어=맛있다') && s3('모임 장소가 어디지?').includes('어디지=어디'), 'plain speech (반말) read as the polite form without 요');
	assert.ok(s3('밥 좀 먼저 먹어야겠어.').includes('먹어야겠어=먹다') && gids('밥 좀 먼저 먹어야겠어.').includes(911), '-어야겠어 (#911, plain)');
	assert.ok(s3('모임에 한 번 와 봐.').includes('=오다') && s3('선물은 안 가지고 와도 돼.').includes('=오다') && s3('와, 정말 멋있네요.').includes('와=와'), '와 opening a verb construction is 오다; alone it is the exclamation');
	assert.ok(s3('나도 여행을 좋아해.').includes('나도=나') && s3('이번 주말에 나는 집에서 쉴까 해.').includes('나는=나') && s3('소리가 나는 곳').includes('나는=나다') && s3('열이 나도 가요.').includes('나도=나다'), '나 + particle unless a subject comes right before (then 나다)');
	assert.ok(s3('길이 막히니까 가지 마.').includes('길이=길') && s3('길이가 길어요.').includes('길이가=길이'), 'noun + subject particle before a predicate (길이 막히니까) splits; 길이가 keeps the noun');
	// chapter 9 (2026-12-08)
	assert.ok(gids('내일 일찍 갈게요.').includes(484) && gids('제가 할게요.').includes(484) && gids('문을 닫을게.').includes(484) && s3('문을 닫을게.').includes('닫을게=닫다'), '-(으)ㄹ게(요) (#484)');
	assert.ok(gids('벌써 가니?').includes(1157) && gids('숙제는 다 했니?').includes(1157) && s3('이 사람이 네 친구니?').includes('친구니=친구') && !s3('어머니가 와요.').includes('어머니=어머'), '-니? (#1157) after verbs, past and nouns');
	assert.ok(gids('우리 사진을 찍자.').includes(51) && gids('많이 먹어라.').includes(1182) && gids('숙제는 날마다 해라.').includes(1182) && s3('나라가 커요.').includes('나라가=나라'), '-자 (#51), -어라 (#1182)');
	assert.ok(gids('한국에 가게 됐어요.').includes(1181) && s3('한국에 가게 됐어요.').includes('=가다') && !gids('맛있게 먹었어요.').includes(1181), '-게 되다 (#1181) spans 2 words');
	assert.ok(gids('날씨 참 좋겠다.').includes(1156) && gids('할아버지는 연세가 많으십니다.').includes(678), '-겠다 and -(으)십니다');
	assert.ok(s3('가는 길이 무척 복잡해요.').includes('길이=길'), '길이 after an adnominal is 길 + 이');
	// chapter 10 (2026-12-08)
	assert.ok(gids('뭘 먹을래요?').includes(1199) && gids('같이 갈래?').includes(1199) && gids('주말에 등산을 할래요?').includes(1199) && s3('무슨 차를 마실래요?').includes('마실래요=마시다'), '-(으)ㄹ래(요) (#1199)');
	assert.ok(gids('왜 사람이 많은지 알아요?').includes(1211) && gids('뭐가 필요한지 알아요?').includes(1211) && s3('저 사람이 누구인지 알아요.').includes('누구인지=누구') && gids('언제 오시는지 아세요?').includes(678), '-는지/은지/ㄴ지/인지 (#1211)');
	assert.ok(gids('음악을 좋아합니다만 자주 못 갑니다.').includes(1212) && s3('저는 학생입니다만 잘 못합니다.').includes('학생입니다만=학생'), '-습니다만 is its own unit (#1212)');
	assert.ok(gids('이미 퇴근하셨습니다.').includes(678) && gids('필요한 서류는 준비하셨습니까?').includes(1855) && gids('회의가 있어서 나가셨는데').includes(620), 'honorific past forms -셨습니다/-셨습니까/-셨는데');
	assert.ok(s3('서비스 센터에 갔다가 왔어요.').includes('서비스 센터에=서비스 센터') && gids('서비스 센터에 갔다가 왔어요.').includes(1198), 'spaced noun whose last part is no unit; -었다가 (#1198)');
	assert.ok(s3('언제든지 말씀하세요.').includes('언제든지=언제든지') && gids('먹지 마세요.').includes(1737), '-지 마세요 frame does not take 말씀');
	assert.ok(s3('회사일 때문에 시간이 없어요.').includes('때문에=때문') && gids('갈 때 전화해.').includes(855), 'noun ending in ㄹ before 때문에 is no -(으)ㄹ 때');
	assert.ok(gids('토요일에 약속하지 마라.').includes(1141), '-지 마라 is the informal prohibitive (#1141)');
	// chapter 11 (2026-12-18)
	assert.ok(gids('병원으로 해서 학교에 와요.').includes(1260) && gids('도서관 뒤로 해서 가요.').includes(1260) && !gids('그렇게 해서 왔어요.').includes(1260), '(으)로 해서 (#1260) after a noun + 로');
	assert.ok(s3('교통이 어떨까요?').includes('어떨까요=어떻다'), 'ㅎ-irregular before -(으)ㄹ까요: 어떨까요 is 어떻다');
	assert.ok(s3('종로 아니에요?').includes('아니에요=아니다') && s3('학생이 아닙니다.').includes('아닙니다=아니다') && s3('부탁이 아니면 들어줄게.').includes('아니면=아니다'), 'negative copula 아니다 and its irregular forms');
	assert.ok(s3('좌회전하는 차는 왼쪽에 서요.').includes('차는=차') && s3('소리가 나는 곳').includes('나는=나다'), 'after an adnominal a noun + particle beats another verb form (차는: 차, not 차다)');
	assert.ok(s3('경복궁으로 가 주세요.').includes('가 주세요.=가다') && s3('빵을 사 주세요.').includes('=사다'), 'a one-syllable informal stem before 주다 is the verb (가 주세요: 가다, not the particle 가)');
	// chapter 12 (2026-12-19)
	assert.ok(s3('등록금은 은행에 내야 합니다.').includes('=내다') && s3('나도 여행을 좋아해.').includes('나도=나'), '내야 is 내다 + -어야, not the pronoun 내 + vocative 야');
	assert.ok(gids('회사에 대해 잘 알고 싶어요.').includes(2357) && gids('한국 문화에 대한 책을 읽어요.').includes(2357), '에 대해서 / 에 대한 (#2357)');
	// chapter 13 (2026-12-19)
	assert.ok(s3('통장부터 만드셔야 합니다.').includes('=만들다') && s3('언제 아셨어요?').includes('=알다') && s3('커피를 마셨어요.').includes('=마시다'), 'ㄹ-drop before the honorific ~(으)시~ (만드셔야: 만들다), but 마셨어요 stays 마시다');
	// chapter 14 (2026-12-19)
	assert.ok(s3('앉으셨어요.').includes('=앉다') && s3('길을 물으셨어요.').includes('=묻다') && s3('들으셨어요?').includes('=듣다'), 'consonant stem + 으 before ~(으)시~ (앉으셨어요: 앉다), ㄷ-irregular 물으셨어요: 묻다');
	assert.ok(gids('잘 지내냐고 물었어요.').includes(1346) && s3('잘 지내냐고 물었어요.').includes('=지내다') && s3('어떻게 만드냐고 물었어요.').includes('=만들다') && s3('뭐냐고 했어요.').includes('=뭐'), '-냐고 (#1346) after a verb stem is the verb (지내다, ㄹ-drop 만들다); after a noun the copula');
	assert.ok(s3('저녁을 사겠다고 했어요.').includes('=사다') && gids('저녁을 사겠다고 했어요.').includes(1347), '-겠다고 (#1347)');
	// chapter 15 (2026-12-19)
	assert.ok(s3('선물을 준다고 해요.').includes('=주다') && s3('친구가 간다고 했어요.').includes('=가다') && gids('친구가 간다고 했어요.').includes(1347), '-ㄴ다고 after a vowel stem (#1347): 준다고 is 주다, 간다고 is 가다');
	assert.ok(s3('학교에서만 공부해요.').includes('학교에서만=학교') && s3('신용카드로만 결제해요.').includes('=신용카드') && s3('휴대전화로도 결제해요.').includes('=휴대전화'), 'stacked particles 에서만, (으)로만, (으)로도');
	assert.ok(s3('와, 존 네 휴대전화로 왔네.').includes('존=존'), 'the name 존 (John) is not 졸다');
	// chapter 16 (2026-12-19)
	assert.ok(s3('목이 부으면 쉬어요.').includes('=붓다') && s3('손이 부은 것 같아요.').includes('=붓다') && s3('감기가 나으면 좋겠어요.').includes('=낫다') && s3('물을 부으세요.').includes('=붓다'), 'ㅅ-irregular before 으 and in the adnominal 은 (부으면, 부은, 나으면: not 부다, 나다 or ㄹ-drop 불다)');
	assert.ok(s3('편의점에라도 가 보세요.').includes('=편의점'), 'stacked particle 에라도');
	// chapter 17 (2026-12-19)
	assert.ok(s3('할머니께서 키우시던 강아지예요.').includes('=키우다') && gids('할머니께서 키우시던 강아지예요.').includes(1490), 'honorific + -던 (키우시던: 키우다, #678 + #1490)');
	// chapter 18 (2026-12-19)
	assert.ok(gids('존 씨가 책을 읽던데요.').includes(1506) && s3('회의가 벌써 끝났던데요.').includes('=끝나다') && s3('식당에 있던데.').includes('=있다'), '-던데요 / -던데 (#1506), past 끝났던데요');
	assert.ok(s3('무슨 음식이든지 잘 먹어요.').includes('음식이든지=음식') && s3('어디든지 갈 수 있어요.').includes('어디든지=어디'), '(이)든지 (#1507) after a noun');
	assert.ok(s3('생각보다 힘드네요.').includes('=힘들다') && s3('잘 만드네요.').includes('=만들다'), 'ㄹ-drop before -네요');
	// chapter 19 (2026-12-19)
	assert.ok(s3('방 두 개 예약하셨네요.').includes('=예약하다') && gids('방 두 개 예약하셨네요.').includes(839), 'honorific past + -네요 (예약하셨네요)');
	{
		const vg = require('../korean/generation/verified_sentence_generator.js');
		const tpl = s => vg.extractVerifiedSentenceTemplate(analyzer.analyzeSentence(s, 1, analyzer.getIndex()), 'zz', null, 1);
		assert.ok(tpl('저는 공부한 뒤에 잤어요.') && tpl('인터넷에서 검색한 뒤에 예약했어요.'), 'a transitive verb before 뒤 in -은 뒤에 (after doing) is a valid template (뒤 is after_clause)');
		assert.ok(tpl('저는 2박 3일 있었어요.'), 'the counter 박 (nights of a stay) is a unit');
	}
	// chapter 20 (2026-12-19)
	assert.ok(gids('제가 청소를 할 테니까 쉬세요.').includes(1601) && s3('사람이 많을 테니까 평일에 가세요.').includes('=많다') && gids('지금은 자고 있을 테니까 내일 전화하세요.').includes(1601), '-을 테니까 (#1601) after an adnominal -을');
	assert.ok(s3('감기가 나았어요.').includes('=낫다') && s3('감기가 다 나아요.').includes('=낫다') && s3('문제가 났어요.').includes('=나다') && s3('집을 지었어요.').includes('=짓다'), 'uncontracted 아/어 after an open ㅏ/ㅓ stem is ㅅ-irregular (나았어요: 낫다; 났어요 stays 나다)');
	assert.ok(s3('길을 물으세요.').includes('=묻다') && s3('길을 물으면 돼요.').includes('=묻다') && s3('물건을 만드세요.').includes('=만들다'), 'ㄹ + linking 으 is ㄷ-irregular (물으세요: 묻다); a real ㄹ stem drops ㄹ (만드세요)');
	assert.ok(s3('오늘은 실내에만 있어야겠어요.').includes('실내에만=실내') && s3('저녁부터는 비가 내리겠습니다.').includes('저녁부터는=저녁'), 'stacked particles 에만, 부터는');
});

check("Sentence-final bare -아/어 is the informal ending (#1113); a connective -아/어 or -아/어서 stays #459", () => {
	const idx = analyzer.getIndex();
	const toks = s => analyzer.analyzeSentence(s, 1, idx).tokens;
	// a word's last ending: the one a template slot teaches
	const ending = (s, word) => {
		const t = toks(s).find(x => String(x.surface).replace(/[.?!]+$/, '') === word);
		const g = (t && t.grammar) || [];
		return g.length ? g[g.length - 1].unit && g[g.length - 1].unit[0] : null;
	};
	const ids = s => toks(s).flatMap(t => (t.grammar || []).map(g => g.unit && g.unit[0]));
	assert.strictEqual(ending('시간 있어?', '있어'), 1113, '시간 있어?');
	assert.strictEqual(ending('그거 알고 있어.', '있어'), 1113, '알고 있어.');
	assert.strictEqual(ending('물 좀 마셔.', '마셔'), 1113, '마셔 (contracted stem)');
	assert.strictEqual(ending('나 지금 바빠', '바빠'), 1113, 'no final punctuation: the last word still ends the sentence');
	assert.strictEqual(ending('어제 영화를 봤어.', '봤어'), 1113, 'past informal 봤어');
	assert.strictEqual(ending('밥 먹었어? 응, 먹었어.', '먹었어'), 1113, 'each sentence of a multi-sentence line');
	assert.ok(ids('시간 있으면 설명 좀 해 줄 수 있어?').includes(1113) && !ids('시간 있으면 설명 좀 해 줄 수 있어?').includes(459), '해 줄 수 있어?: the auxiliary chain ends in #1113');
	assert.strictEqual(ending('의자에 앉아 있어요.', '앉아'), 459, 'mid-sentence connective 앉아 (before 있어요) stays #459');
	assert.strictEqual(ending('배가 아파서 못 가.', '아파서'), 459, '-아/어서 stays #459');
	assert.strictEqual(ending('왜 안 왔어? 배가 아파서.', '아파서'), 459, 'sentence-final -아/어서 (elliptical) stays #459');
	assert.ok(ids('책 읽어 줄래?').includes(1199) && !ids('책 읽어 줄래?').includes(1113), '읽어 줄래?: only the last ending is final');
	assert.ok(ids('저는 학생이에요.').every(id => id !== 1113), 'polite endings never read as #1113');
	// templates follow the same rule (90 slots were repaired 2026-12-10): a slot ending a sentence with the bare -아/어 teaches #1113
	const { VERIFIED_SENTENCES } = require('../data/verified_sentences.js');
	const bare = t => String(t || '').replace(/[~\-\s]/g, '');
	const wrong = VERIFIED_SENTENCES.flatMap(v => (v[5] || []).filter((s, i, sl) => {
		const g = s[6] || [], l = g[g.length - 1];
		return (i === sl.length - 1 || /[.?!]/.test(s[8] || '')) && l && l[0] === 459 && bare(l[1]) === bare('-아/어');
	}).map(s => `${v[0]} ${s[1]}`));
	assert.deepStrictEqual(wrong, [], 'template slots ending a sentence with -아/어 tagged #459');
});

check("인터넷 사기 (scam) is the noun, any other 사기 stays 사다 + -기; 생활비 and 주로 are whole words", () => {
	const words = s => require('../korean/analyzer/index.js').analyzePassage(s, 't').knownVocab.map(x => x.unit[1]);
	assert.ok(words('인터넷 사기가 많아요.').includes('인터넷 사기'));
	const buy = words('모자를 사기 전에 써 봐요.');
	assert.ok(buy.includes('사다') && !buy.some(w => /사기/.test(w)), buy.join());
	assert.ok(words('이번 달 생활비가 부족해요.').includes('생활비'));
	assert.ok(words('저는 주로 버스를 타요.').includes('주로'));
	assert.ok(!words('다음 주로 바꿨어요.').includes('주로'), 'next week + -(으)로');
});

console.log("\n======================================================");
console.log(`RESULTS: ${passedTests}/${totalTests} tests passed, ${failedTests} failed.`);
console.log("======================================================");

if (failedTests > 0) {
	process.exit(1);
}
