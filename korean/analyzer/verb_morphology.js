(function() {
// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('../../data/constants.js') : (typeof window !== 'undefined' ? window : {});

/**
 * korean/analyzer/verb_morphology.js
 *
 * Declarative Verb and Adnominal Suffix Deconstructor Engine.
 * Handles irregular stems (ㅂ, ㄷ, 르, ㅡ), honorifics, tense infixes,
 * inchoatives (-아/어지다), and adnominal participles.
 *
 * Platform: Node.js & Browser (Vanilla JS, zero dependencies).
 */
const { DATA_SCHEMA, decomposeHangul, composeHangul, setFinal, hasBatchim } =
	(typeof require !== 'undefined' ? require('../core/primitives.js') : window);
const { VERB_SUFFIX_RULES } =
	(typeof require !== 'undefined' ? require('../../data/verb_suffix_rules.js') : window);
const { HANGUL_CONSTANTS: HC } = (typeof require !== 'undefined') ? require('../../data/hangul_constants.js') : window;
const { conjugateAoStem } = (typeof require !== 'undefined') ? require('../core/stem_engine.js') : window;

const FINAL_SS = 20;                          // jamo index of the final ㅆ: -았/었- fused onto a 아/어 form (배워 -> 배웠)
const FINAL_N = 4, FINAL_L = 8, FINAL_D = 7, FINAL_H = 27, FINAL_S = 19;   // jamo indexes of the finals ㄴ, ㄹ, ㄷ, ㅎ and ㅅ
const INITIAL_SILENT = 11, MEDIAL_EU = 18, MEDIAL_A = 0, MEDIAL_EO = 4;   // jamo indexes of the initial ㅇ and the vowel ㅡ (the syllable 으)
const INCHOATIVE_LOGIC = 'change_of_state';   // SemanticData.logic of the -아/어지다 grammar unit
const EOHADA_LOGIC = 'emotion_transitive';   // SemanticData.logic of the -아/어하다 grammar unit (재미있어하다: feelings seen from outside)

/**
 * Matches conjugated verb ending patterns and recovers the underlying dictionary stem.
 * 
 * @param {string} word The Korean word/token to match
 * @param {string} prevWord Preceding word for context
 * @param {string} nextWord Succeeding word for context
 * @param {Object} index Fast lookup index
 * @param {Function} evaluateSyntaxFrameFn Evaluator function for SyntaxFrame
 * @returns {Object|null} Analysis object or null if no verb match
 */
function matchVerbSuffix(word, prevWord = "", nextWord = "", index, evaluateSyntaxFrameFn) {
	const r = matchVerbSuffixRules(word, prevWord, nextWord, index, evaluateSyntaxFrameFn);
	if (r && r.lexical && r.lexical.unit) return r;
	return matchByConnectiveStem(word, prevWord, nextWord, index, evaluateSyntaxFrameFn) || r;
}

/**
 * The forms the reverse lookup needs, built once per index from the forward conjugator (so every conjugation class in data.js is
 * covered without per-class rules): ao = 아/어 form -> verb units (배워 -> 배우다, 어때 -> 어떻다), past = that form + ㅆ (배웠, 어땠),
 * the stand-in verb's forms, the -어지다 auxiliary's forms, and the -어지다 grammar unit.
 */
function connectiveStems(index) {
	if (index._connectiveStems) return index._connectiveStems;
	const ao = new Map(), past = new Map(), stem = new Map();
	const add = (m, k, u) => { if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(u)) m.get(k).push(u); };
	const pastOf = a => a.slice(0, -1) + setFinal(a.slice(-1), FINAL_SS);
	const stemOf = v => v.slice(0, -1);
	for (const units of index.vocabByKo.values()) for (const u of units) {
		const pos = u[DATA_SCHEMA.PartofSpeech];
		if (pos !== K.ACTION_VERB && pos !== K.DESCRIPTIVE_VERB) continue;
		const a = conjugateAoStem(u[DATA_SCHEMA.Korean], u[DATA_SCHEMA.Conjugation]);
		if (!a) continue;
		add(ao, a, u);
		add(past, pastOf(a), u);
		add(stem, stemOf(u[DATA_SCHEMA.Korean]), u);
	}
	const hada = HC.ANALYZER_STAND_IN_VERB, jida = HC.ANALYZER_INCHOATIVE_AUXILIARY;
	const hAo = conjugateAoStem(hada, K.HADA), jAo = conjugateAoStem(jida);
	let inchoative = null, honorific = null, eohada = null;
	for (const u of index.unitById.values()) {
		const sd = u[DATA_SCHEMA.SemanticData];
		if (u[DATA_SCHEMA.PartofSpeech] !== K.POS_GRAMMAR || !sd) continue;
		if (!inchoative && sd.logic === INCHOATIVE_LOGIC) inchoative = u;
		if (!eohada && sd.logic === EOHADA_LOGIC) eohada = u;
		if (!honorific && sd.infix && sd.honorific) honorific = u;   // ~(으)시~
	}
	// The honorific infix's syllable, from its unit's spelling (the last Hangul syllable of "~(으)시~")
	const syllables = honorific ? [...String(honorific[DATA_SCHEMA.Korean])].filter(c => decomposeHangul(c)) : [];
	const honorificVerb = syllables.length ? stemOf(hada) + syllables[syllables.length - 1] + hada.slice(-1) : null;   // 하시다
	index._connectiveStems = {
		ao, past, stem, hada, inchoative, eohada, honorific, honorificVerb,
		// [form of the word, the stand-in form that replaces it]: past first (배웠 before 배워), then the 아/어 form, then the plain
		// stem (바쁘 + 시겠어요 -> 하시겠어요)
		stand: { past: pastOf(hAo), ao: hAo, stem: stemOf(hada) },
		// forms of 지다 after a 아/어 form, each with the stand-in form that replaces it: 졌 -> 했, 져 -> 해, 지 -> 하
		jida: [[pastOf(jAo), pastOf(hAo)], [jAo, hAo], [stemOf(jida), stemOf(hada)]]
	};
	return index._connectiveStems;
}

/**
 * The rule analysis of `standIn + rest` when it lands on the stand-in verb (its grammar is the ending's grammar), else null.
 * The rules read an honorific stand-in as its own verb (하시겠어요 -> "하시다" + -겠- + -어요): that counts, with ~(으)시~ added.
 */
function standInEnding(standIn, rest, prevWord, nextWord, index, evalFn, cs) {
	if (!rest) return null;
	const r = matchVerbSuffixRules(standIn + rest, prevWord, nextWord, index, evalFn);
	if (r && r.lexical && r.lexical.text === cs.hada) return r;
	if (r && r.lexical && cs.honorificVerb && r.lexical.text === cs.honorificVerb) {
		const h = cs.honorific;
		return { ...r, grammar: [{ text: h[DATA_SCHEMA.Korean], pos: h[DATA_SCHEMA.PartofSpeech], unit: h, missing: false, gloss: h[DATA_SCHEMA.English] }, ...r.grammar] };
	}
	return null;
}

/** The past grammar item the rules give the stand-in's past form (했어요 -> -았/었-), computed once per index. */
function pastItem(cs, index, evalFn) {
	if (cs.pastItem === undefined) {
		const r = matchVerbSuffixRules(cs.stand.past + HC.ANALYZER_PAST_PROBE_ENDING, '', '', index, evalFn);
		cs.pastItem = r && r.lexical && r.lexical.text === cs.hada && r.grammar.length > 1 ? r.grammar[0] : null;
	}
	return cs.pastItem;
}

/**
 * Reverse lookup for conjugated forms the suffix rules reduce to a verb that does not exist (배워요 -> "뱁다", 다녀요, 어땠어요 ->
 * "어때다", 더워졌어요 -> "더워져다"): find a known verb's 아/어 form or past form at the start of the word (longest first), analyze
 * the rest as an ending of the stand-in verb, and put the real verb back. A 지다 form right after the 아/어 form is -어지다
 * (more grammar, same verb). Runs only after the rules found no known verb, so it never overrides them.
 */
function matchByConnectiveStem(word, prevWord, nextWord, index, evalFn) {
	const cs = connectiveStems(index);
	// A word that is exactly a 아/어 form (도와 before 드려요, 가르쳐 before 드리다) is that verb with the bare -아/어 ending.
	if (cs.ao.has(word)) {
		const r = matchVerbSuffixRules(cs.stand.ao, prevWord, nextWord, index, evalFn);
		if (r && r.lexical && r.lexical.text === cs.hada) {
			const [u] = cs.ao.get(word);
			return { ...r, surface: word, disambiguation: null,
				lexical: { text: u[DATA_SCHEMA.Korean], pos: u[DATA_SCHEMA.PartofSpeech], unit: u, missing: false, gloss: u[DATA_SCHEMA.English] } };
		}
	}
	for (let len = word.length - 1; len >= 1; len--) {
		const head = word.slice(0, len), rest = word.slice(len);
		for (const kind of ['past', 'ao', 'stem']) {
			const units = cs[kind].get(head);
			if (!units) continue;
			let r = null, extra = null;
			if (kind === 'ao' && cs.inchoative) {
				for (const [jForm, hForm] of cs.jida) {
					if (!rest.startsWith(jForm)) continue;
					r = standInEnding(hForm, rest.slice(jForm.length), prevWord, nextWord, index, evalFn, cs);
					if (r) { extra = cs.inchoative; break; }
				}
			}
			if (!r) r = standInEnding(cs.stand[kind], rest, prevWord, nextWord, index, evalFn, cs);
			// 아/어 form + a form of the stand-in verb itself (재미있어 + 합니다, 피곤해 + 해요): -아/어하다, same verb
			if (!r && kind === 'ao' && cs.eohada) {
				const r3 = standInEnding('', rest, prevWord, nextWord, index, evalFn, cs);
				if (r3) { r = r3; extra = cs.eohada; }
			}
			// past form + infix (반가웠 + 겠네요): the rules have no "했겠..." rows; read the rest after the plain stand-in stem, add past
			if (!r && kind === 'past' && pastItem(cs, index, evalFn)) {
				const r2 = standInEnding(cs.stand.stem, rest, prevWord, nextWord, index, evalFn, cs);
				if (r2) r = { ...r2, grammar: [pastItem(cs, index, evalFn), ...r2.grammar] };
			}
			if (!r) continue;
			const [u] = units;   // first verb with this form
			const grammar = extra ? [{ text: extra[DATA_SCHEMA.Korean], pos: extra[DATA_SCHEMA.PartofSpeech], unit: extra, missing: false,
				gloss: extra[DATA_SCHEMA.English] }, ...r.grammar] : r.grammar;
			return { ...r, surface: word, grammar, disambiguation: null,
				lexical: { text: u[DATA_SCHEMA.Korean], pos: u[DATA_SCHEMA.PartofSpeech], unit: u, missing: false, gloss: u[DATA_SCHEMA.English] } };
		}
	}
	return null;
}

/**
 * An auxiliary written attached to the main verb (소개해줬어요 = 소개해 + 줬어요, 도와드려요): [아/어 form, the rest] when the word
 * starts with a known verb's 아/어 form and the rest is itself a known verb form, else null. The sentence analyzer then reads the
 * two parts like the spaced spelling, so the multi-word frames (-아/어 주다, -아/어 드리다, -아/어 보다) apply.
 */
function splitConnective(word, index, evalFn) {
	const cs = connectiveStems(index);
	for (let len = word.length - 1; len >= 2; len--) {
		const head = word.slice(0, len), rest = word.slice(len);
		if (!cs.ao.has(head)) continue;
		const r = matchVerbSuffix(rest, head, '', index, evalFn);
		if (r && r.lexical && r.lexical.unit && (r.lexical.pos === K.ACTION_VERB || r.lexical.pos === K.DESCRIPTIVE_VERB)) return [head, rest];
	}
	return null;
}

/** The suffix-rule analysis (VERB_SUFFIX_RULES); matchVerbSuffix adds the connective-stem fallback. */
function matchVerbSuffixRules(word, prevWord = "", nextWord = "", index, evaluateSyntaxFrameFn) {
	const vocabByKo = index.vocabByKo;
	const unitById = index.unitById;
	for (const rule of VERB_SUFFIX_RULES) {
		if (word.endsWith(rule.suffix)) {
			let baseVerb = null;
			let isAdnominal = rule.isAdnominal || false;

			if (rule.stemType === K.FIXED_BASE) {
				const root = word.slice(0, -rule.suffix.length);
				baseVerb = root ? root + rule.baseVerb : rule.baseVerb;
			} else if (rule.stemType === K.HADA) {
				const root = word.slice(0, -rule.suffix.length);
				baseVerb = root ? root + "하다" : "하다";
			} else if (rule.stemType === K.STEM_DA) {
				if (word.length <= rule.suffix.length) continue;
				const stem = word.slice(0, -rule.suffix.length);
				const lastChar = stem.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 20 && stem !== "있" && !stem.endsWith("있")) continue; // let past tense rules handle it
				let candidateVerb = stem + "다";
				const siVerb = stem + "시다";
				if (rule.suffix === "고" && stem.endsWith("하")) {
					const rootNoun = stem.slice(0, -1);
					if (!vocabByKo.has(candidateVerb) && vocabByKo.has(rootNoun)) {
						continue;
					}
				}
				if ((HC.ANALYZER_L_DROP_SUFFIX_PARTS.some(x => rule.suffix.includes(x)) || HC.ANALYZER_L_DROP_SUFFIXES.includes(rule.suffix) || HC.ANALYZER_L_DROP_HONORIFIC_PREFIXES.some(x => rule.suffix.startsWith(x))) && !rule.suffix.includes("았") && !rule.suffix.includes("었") && d && d.final === 0) {
					// Check ㄹ-irregular drop (e.g. 썰다 -> 써세요, 팔다 -> 파는데/파니까/파나요, 만들다 -> 만드세요, 살다 -> 사세요)
					const lChar = composeHangul(d.initial, d.medial, 8);
					const lVerb = stem.slice(0, -1) + lChar + "다";
					if (!vocabByKo.has(candidateVerb) && vocabByKo.has(lVerb) && !vocabByKo.has(siVerb)) candidateVerb = lVerb;   // 마셨어요 is 마시다, not 말다
				}
				if ((HC.ANALYZER_H_DROP_SUFFIX_PARTS.some(x => rule.suffix.includes(x)) || HC.ANALYZER_L_DROP_SUFFIXES.includes(rule.suffix)) && d && d.final === 0 && !vocabByKo.has(candidateVerb)) {
					// ㅎ-irregular drop before -(으)세요/-(으)니까/-(으)면/-네요 (어떻다 -> 어떠세요, 그렇다 -> 그러네요)
					const hVerb = stem.slice(0, -1) + composeHangul(d.initial, d.medial, FINAL_H) + candidateVerb.slice(-1);
					if ((vocabByKo.get(hVerb) || []).some(u => u[DATA_SCHEMA.Conjugation] === K.H_IRREGULAR)) candidateVerb = hVerb;
				}
				const sd0 = decomposeHangul(rule.suffix[0]);   // an ending that starts with 으 (부으면, 나으니까) also shows a ㅅ-irregular stem
				if ((rule.suffix.includes("았") || rule.suffix.includes("었") || (sd0 && sd0.initial === INITIAL_SILENT && sd0.medial === MEDIAL_EU)) && d && d.final === 0) {
					// Check ㅅ-irregular (e.g. 붓다 -> 부었습니다/부었으니까, 낫다 -> 나았습니다/나았으면)
					const sVerb = stem.slice(0, -1) + composeHangul(d.initial, d.medial, 19) + "다";
					const sIrregular = (vocabByKo.get(sVerb) || []).some(u => (u[DATA_SCHEMA.Conjugation] || '') === K.S_IRREGULAR);
					// before 으 an open stem cannot be regular (나으면 is 낫다, not 나다; 부으세요 is 붓다, not ㄹ-drop 불다)
					if (sd0 && sd0.initial === INITIAL_SILENT && sd0.medial === MEDIAL_EU && sIrregular) candidateVerb = sVerb;
					// a regular open stem in ㅏ/ㅓ must contract (나다 -> 났어요, 나요), so an uncontracted 아/어 after it (나았어요, 나아요) is ㅅ-irregular 낫다
					if (sIrregular && sd0 && sd0.initial === INITIAL_SILENT && sd0.medial === d.medial && (d.medial === MEDIAL_A || d.medial === MEDIAL_EO)) candidateVerb = sVerb;
					if (!vocabByKo.has(candidateVerb) && vocabByKo.has(sVerb)) candidateVerb = sVerb;
				}
				if (sd0 && sd0.initial === INITIAL_SILENT && sd0.medial === MEDIAL_EU && d && d.final === FINAL_L) {
					// a ㄹ stem never takes the linking 으 (물다 -> 무세요), so ㄹ + 으 (물으세요, 물으면) is a ㄷ-irregular stem (묻다)
					const dVerb = stem.slice(0, -1) + setFinal(stem.slice(-1), FINAL_D) + candidateVerb.slice(-1);
					if ((vocabByKo.get(dVerb) || []).some(u => (u[DATA_SCHEMA.Conjugation] || '') === 'd_irregular')) candidateVerb = dVerb;
				}
				if (!vocabByKo.has(candidateVerb) && vocabByKo.has(siVerb)) candidateVerb = siVerb;
				if (!vocabByKo.has(candidateVerb) && stem.length >= 2 && d && d.initial === INITIAL_SILENT && d.medial === MEDIAL_EU && d.final === 0) {
					// a consonant stem takes the linking 으 before ~(으)시~, ~(으)세요, ~(으)면... (앉으셨어요 -> 앉다); ㄷ-irregular stems show ㄹ there (물으셨어요, 물으세요 -> 묻다)
					const base = stem.slice(0, -1), bd = decomposeHangul(base.slice(-1));
					const dVerb = bd && bd.final === FINAL_L ? base.slice(0, -1) + setFinal(base.slice(-1), FINAL_D) + candidateVerb.slice(-1) : null;
					if (dVerb && (vocabByKo.get(dVerb) || []).some(u => (u[DATA_SCHEMA.Conjugation] || '') === 'd_irregular')) candidateVerb = dVerb;
					else if (bd && bd.final !== 0 && vocabByKo.has(base + candidateVerb.slice(-1))) candidateVerb = base + candidateVerb.slice(-1);
				}
				if (stem.endsWith("라") && stem.length >= 2) {
					const prevChar = stem.slice(-2, -1);
					const pd = decomposeHangul(prevChar);
					if (pd && pd.final === 8) {
						const reuVerb = stem.slice(0, -2) + setFinal(prevChar, 0) + "르다";
						if (!vocabByKo.has(candidateVerb) && vocabByKo.has(reuVerb)) candidateVerb = reuVerb;
					}
				}
				if ((rule.suffix.includes("았") || rule.suffix.includes("었")) && d && d.final === 8) {
					// Check 르-irregular drop (e.g. 고르다 -> 골랐습니다, 모르다 -> 몰랐습니다, 다르다 -> 달랐습니다)
					const strippedChar = setFinal(lastChar, 0);
					const reuVerb = stem.slice(0, -1) + strippedChar + "르다";
					if (!vocabByKo.has(candidateVerb) && vocabByKo.has(reuVerb)) candidateVerb = reuVerb;
					// Check ㄷ-irregular (e.g. 묻다 -> 물었다, 듣다 -> 들었다, 걷다 -> 걸었다)
					const dVerb = stem.slice(0, -1) + composeHangul(d.initial, d.medial, 7) + "다";
					if (!vocabByKo.has(candidateVerb) && vocabByKo.has(dVerb)) candidateVerb = dVerb;
				}
				baseVerb = candidateVerb;
			} else if (rule.stemType === 'copula_l_kkayo' || rule.stemType === 'copula_inikka') {
				if (word.length <= rule.suffix.length) continue;
				const stem = word.slice(0, -rule.suffix.length);
				const sUnits = vocabByKo.get(stem) || [];
				const nounUnits = sUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN);
				// a stem that is also a verb's (자네요: 자다, not 자 + 이다) keeps the verb reading
				const stemVerb = stem + HC.ANALYZER_STAND_IN_VERB.slice(-1);
				if (nounUnits.length > 0 && (vocabByKo.get(stemVerb) || []).some(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB)) continue;
				if (nounUnits.length > 0) {
					const nUnit = nounUnits[0];
					return {
						surface: word,
						category: K.NOUN_COPULA,
						lexical: { text: stem, pos: nUnit[DATA_SCHEMA.PartofSpeech], unit: nUnit, missing: false, gloss: nUnit[DATA_SCHEMA.English] },
						grammar: rule.grammar.map(g => ({
							text: g.text,
							pos: g.pos,
							unit: unitById.get(g.id) || null,
							missing: !unitById.has(g.id),
							gloss: g.gloss
						})),
						disambiguation: null
					};
				}
			} else if (rule.stemType === 'stem_open_polite') {
				if (word.length < 2) continue;
				const stem = word.slice(0, -1);
				const lastChar = stem.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 0) {
					const baseCandidate = stem + "다";
					if (vocabByKo.has(baseCandidate)) {
						const vUnits = (vocabByKo.get(baseCandidate) || []).filter(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB);
						if (vUnits.length > 0) {
							baseVerb = baseCandidate;
						}
					}
				}
			} else if (rule.stemType === 'stem_inchoative_past_cond' || rule.stemType === 'stem_inchoative_past_guna' || rule.stemType === 'stem_inchoative_cond') {
				if (word.length <= rule.suffix.length) continue;
				const stemBefore = word.slice(0, -rule.suffix.length); // e.g. '길어', '많아', '바빠', '조용해'
				if (stemBefore.endsWith("아") || stemBefore.endsWith("어")) {
					const candVerb = stemBefore.slice(0, -1) + "다";
					if (vocabByKo.has(candVerb)) baseVerb = candVerb;
				}
				if (!baseVerb && (stemBefore === "해" || stemBefore.endsWith("해"))) {
					const candVerb = stemBefore.slice(0, -1) + "하다";
					if (vocabByKo.has(candVerb)) baseVerb = candVerb;
				}
				if (!baseVerb && stemBefore.length >= 1) {
					const lastChar = stemBefore.slice(-1);
					const d = decomposeHangul(lastChar);
					if (d && (d.medial === 0 || d.medial === 4) && d.final === 0) {
						const candEu = stemBefore.slice(0, -1) + composeHangul(d.initial, 18, 0) + "다";
						if (vocabByKo.has(candEu)) baseVerb = candEu;
					}
					if (!baseVerb && d && (d.medial === 13 || d.medial === 8) && d.final === 0) {
						const candB = stemBefore.slice(0, -1) + composeHangul(d.initial, d.medial, 17) + "다";
						if (vocabByKo.has(candB)) baseVerb = candB;
					}
				}
			} else if (rule.stemType === 'stem_l_kkayo') {
				if (word.length <= rule.suffix.length) continue;
				const stemBefore = word.slice(0, -rule.suffix.length);
				const prevChar = stemBefore.slice(-1);
				const d = decomposeHangul(prevChar);
				if (d && d.final === 8) { // ㄹ batchim (e.g. 볼까요 -> 보다, 갈까요 -> 가다)
					const stripped = setFinal(prevChar, 0);
					const stem = stemBefore.slice(0, -1) + stripped;
					let candidateVerb = stem + "다";
					if (!vocabByKo.has(candidateVerb)) {
						const lVerb = stemBefore + "다";
						// ㅎ-irregular adjectives drop ㅎ before -ㄹ (어떨까요: 어떻다)
						const hVerb = stem.slice(0, -1) + setFinal(stripped, FINAL_H) + candidateVerb.slice(-1);
						if (vocabByKo.has(lVerb)) candidateVerb = lVerb;
						else if (vocabByKo.has(hVerb)) candidateVerb = hVerb;
					}
					baseVerb = candidateVerb;
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_consonant_polite') {
				const stem = word.slice(0, -rule.suffix.length);
				if (stem.length < 1) continue;
				const lastChar = stem.slice(-1);
				if (!hasBatchim(lastChar)) continue;
				const baseCandidate = stem + "다";
				if (vocabByKo.has(baseCandidate)) {
					baseVerb = baseCandidate;
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_gi_da') {
				if (word.length <= rule.suffix.length) continue;
				baseVerb = word.slice(0, -rule.suffix.length) + "기다";
			} else if (rule.stemType === 'hada_informal') {
				const root = word.slice(0, -rule.suffix.length);
				baseVerb = root ? root + "하다" : "하다";
			} else if (rule.stemType === 'honorific_adnominal') {
				if (word.length <= rule.suffix.length) continue;
				const root = word.slice(0, -1);
				baseVerb = root + "다";
				isAdnominal = true;
			} else if (rule.stemType === 'honorific_past_adnominal') {
				if (word.length <= rule.suffix.length) continue;
				const root = word.slice(0, -rule.suffix.length);
				let candVerb = root + "다";
				if (!vocabByKo.has(candVerb) && root.endsWith("으")) {
					candVerb = root.slice(0, -1) + "다";
				}
				if (vocabByKo.has(candVerb)) {
					baseVerb = candVerb;
					isAdnominal = true;
				}
			} else if (rule.stemType === 'trial_past_adnominal') {
				if (word.length <= rule.suffix.length) continue;
				const root = word.slice(0, -1);
				baseVerb = (root === "해" || root.endsWith("해")) ? root.slice(0, -1) + "하다" : root + "다";
				isAdnominal = true;
			} else if (rule.stemType === 'stem_b_irregular') {
				const stemWithoutSuffix = word.slice(0, -rule.suffix.length);
				if (stemWithoutSuffix.length < 1) continue;
				const lastChar = stemWithoutSuffix.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 0) { // open vowel (e.g. 어려, 반가, 고마, 쉬)
					const bChar = composeHangul(d.initial, d.medial, 17); // attach ㅂ coda (종성 17 = ㅂ)
					baseVerb = stemWithoutSuffix.slice(0, -1) + bChar + "다";
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_b_irregular_inchoative') {
				const stemWithoutSuffix = word.slice(0, -rule.suffix.length);
				if (stemWithoutSuffix.length < 1) continue;
				const lastChar = stemWithoutSuffix.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 0) {
					const bChar = composeHangul(d.initial, d.medial, 17);
					baseVerb = stemWithoutSuffix.slice(0, -1) + bChar + "다";
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_b_nida') {
				if (word.length <= rule.suffix.length) continue;
				const stemWithB = word.slice(0, -rule.suffix.length);
				const lastChar = stemWithB.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 17) { // ㅂ batchim
					// Candidate 1: ㄹ-irregular (듭니다 -> 들다, 압니다 -> 알다)
					const lChar = composeHangul(d.initial, d.medial, 8);
					const lVerb = stemWithB.slice(0, -1) + lChar + "다";
					// Candidate 2: Open stem (갑니다 -> 가다, 봅니다 -> 보다)
					const strippedChar = setFinal(lastChar, 0);
					const openVerb = stemWithB.slice(0, -1) + strippedChar + "다";
					if (vocabByKo.has(lVerb)) {
						baseVerb = lVerb;
					} else if (vocabByKo.has(openVerb)) {
						baseVerb = openVerb;
					}
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_n_da') {
				if (word.length <= rule.suffix.length) continue;
				const stemWithN = word.slice(0, -rule.suffix.length);
				const lastChar = stemWithN.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 4) { // ㄴ batchim (온다 -> 오다, 된다 -> 되다, 간다 -> 가다, 산다 -> 살다)
					const openVerb = stemWithN.slice(0, -1) + setFinal(lastChar, 0) + "다";
					const lVerb = stemWithN.slice(0, -1) + composeHangul(d.initial, d.medial, 8) + "다";
					const hVerb = stemWithN.slice(0, -1) + composeHangul(d.initial, d.medial, 27) + openVerb.slice(-1);   // ㅎ-irregular (어떤 -> 어떻다); same dictionary ending as openVerb
					if (vocabByKo.has(openVerb)) baseVerb = openVerb;
					else if (vocabByKo.has(lVerb)) baseVerb = lVerb;
					else if (vocabByKo.has(hVerb)) baseVerb = hVerb;
					else continue;
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_eu_irregular') {
				const lastChar = word.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.medial === 4 && d.final === 0) { // ㅓ vowel (써 -> 쓰다, 꺼 -> 끄다, 커 -> 크다)
					const euChar = composeHangul(d.initial, 18, 0);
					const cand = word.slice(0, -1) + euChar + "다";
					if (vocabByKo.has(cand)) {
						baseVerb = cand;
					}
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_reu_past') {
				const stem = word.slice(0, -rule.suffix.length);
				if (stem.length >= 1) {
					const lastChar = stem.slice(-1);
					const strippedChar = setFinal(lastChar, 0);
					const candReu = stem.slice(0, -1) + strippedChar + "르다";
					if (vocabByKo.has(candReu)) {
						baseVerb = candReu;
					}
				}
			} else if (rule.stemType === 'stem_reu_present') {
				const stem = word.slice(0, -rule.suffix.length);
				if (stem.length >= 1) {
					const lastChar = stem.slice(-1);
					const d = decomposeHangul(lastChar);
					if (d && d.final === 8) { // ㄹ batchim (몰라요 -> 모르다, 골라요 -> 고르다, 불러요 -> 부르다)
						const strippedChar = setFinal(lastChar, 0);
						const candReu = stem.slice(0, -1) + strippedChar + "르다";
						if (vocabByKo.has(candReu)) {
							baseVerb = candReu;
						}
					}
				}
			} else if (rule.stemType === 'stem_past_contracted') {
				const stemWithFinal = word.slice(0, -rule.suffix.length);
				if (stemWithFinal.length < 1) continue;
				const lastChar = stemWithFinal.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 20 && stemWithFinal !== "있" && !stemWithFinal.endsWith("있")) { // ㅆ batchim, excluding root '있'
					if (d.medial === 6) { // ㅕ + ㅆ (contracted from ㅣ + 었, e.g. 생겼으면 -> 생기다, 마셨으면 -> 마시다)
						const iChar = composeHangul(d.initial, 20, 0);
						const candI = stemWithFinal.slice(0, -1) + iChar + "다";
						baseVerb = vocabByKo.has(candI) ? candI : stemWithFinal.slice(0, -1) + setFinal(lastChar, 0) + "다";
					} else if (d.medial === 9) { // ㅘ + ㅆ (contracted from ㅗ + 았, e.g. 왔으면 -> 오다, 봤으면 -> 보다)
						const oChar = composeHangul(d.initial, 8, 0);
						const candO = stemWithFinal.slice(0, -1) + oChar + "다";
						baseVerb = vocabByKo.has(candO) ? candO : stemWithFinal.slice(0, -1) + setFinal(lastChar, 0) + "다";
					} else {
						const candEu = (d.medial === 0 || d.medial === 4) ? stemWithFinal.slice(0, -1) + composeHangul(d.initial, 18, 0) + "다" : null;
						const plain = stemWithFinal.slice(0, -1) + setFinal(lastChar, 0) + "다";   // 쌌 -> 싸다 before 쓰다 (ㅡ-drop only when the plain verb does not exist)
						baseVerb = (candEu && vocabByKo.has(candEu) && !vocabByKo.has(plain)) ? candEu : plain;
					}
				} else {
					continue;
				}
			} else if (rule.stemType === 'stem_consonant_informal') {
				const stem = word.slice(0, -rule.suffix.length);
				if (stem.length < 1 || !hasBatchim(stem.slice(-1))) continue;
				baseVerb = stem + "다";
			} else if (rule.stemType === 'hada_or_particle') {
				const root = word.slice(0, -rule.suffix.length);
				const candidateVerb = root ? root + "하다" : "하다";
				const hasVerb = vocabByKo.has(candidateVerb);
				const hasNoun = root && vocabByKo.has(root);

				const evalContext = { tokenSurface: word, isVerbStem: hasVerb, isNounStem: hasNoun, prevWord, nextWord };
				const connectiveUnit = unitById.get(336);
				const particleUnit = unitById.get(367);
				const evalConnective = evaluateSyntaxFrameFn ? evaluateSyntaxFrameFn(connectiveUnit, evalContext, index) : { score: 1.0 };
				const evalParticle = evaluateSyntaxFrameFn ? evaluateSyntaxFrameFn(particleUnit, evalContext, index) : { score: 0.0 };

				if (evalConnective.score > evalParticle.score && hasVerb) {
					baseVerb = candidateVerb;
				} else {
					continue;
				}
			}

			if (baseVerb) {
				const vUnits = vocabByKo.get(baseVerb) || [];
				// A noun spelled like a verb base (바다 + 가 read as 바 + -다가) is not a verb: leave it to the particle rules.
				const NOMINAL_POS = [K.NOUN, K.PRONOUN, 'Bound Noun', 'Number'];
				if (vUnits.length > 0 && vUnits.every(u => NOMINAL_POS.includes(u[DATA_SCHEMA.PartofSpeech]))) continue;
				const vUnit = vUnits.length > 0 ? vUnits[0] : null;

				if (baseVerb.startsWith("안") && !vUnit) {
					continue;
				}

				if (!vUnit && !baseVerb.endsWith("하다") && (rule.suffix.length < 2 || rule.suffix === "기도" || rule.suffix === "다가" || rule.suffix === "어도" || rule.suffix === "아도" || rule.suffix === "라도" || rule.suffix === "러도" || rule.suffix === "다고" || rule.suffix === "냐고" || rule.suffix === "자고" || rule.suffix === "라고" || rule.suffix === "아라" || rule.suffix === "어라" || rule.suffix === "구나" || rule.suffix === "았어" || rule.suffix === "었어" || rule.suffix === "는다" || word.endsWith("에다가"))) {
					continue;
				}

				if ((rule.suffix.includes("시") || rule.suffix.includes("신")) && !vUnit) {
					continue;
				}

				const pos = vUnit ? vUnit[DATA_SCHEMA.PartofSpeech] : K.ACTION_VERB;
				const grammarList = rule.grammar.map(g => {
					const u = unitById.get(g.id) || null;
					return {
						text: g.text,
						pos: g.pos,
						unit: u,
						missing: !u,
						gloss: g.gloss || (u ? u[DATA_SCHEMA.English] : g.text)
					};
				});

				return {
					surface: word,
					category: isAdnominal ? K.ADNOMINAL_MODIFIER : K.CONJUGATED_VERB,
					lexical: {
						text: baseVerb,
						pos,
						unit: vUnit,
						missing: !vUnit,
						gloss: vUnit ? vUnit[DATA_SCHEMA.English] : ""
					},
					grammar: grammarList,
					disambiguation: rule.stemType === 'hada_or_particle' ? {
						resolved: true,
						target: `${baseVerb} + -고 (ID 336)`,
						rule: "Satisfies verb connective frame over nominal particle"
					} : null
				};
			}
		}
	}

	// Open-stem -ㅂ니다 (e.g. 갑니다, 옵니다, 봅니다, 배웁니다)
	if (word.endsWith("니다") && word.length >= 3) {
		const stemWithFinal = word.slice(0, -2);
		const lastChar = stemWithFinal.slice(-1);
		const d = decomposeHangul(lastChar);
		if (d && d.final === 17) {
			const stripped = setFinal(lastChar, 0);
			const stem = stemWithFinal.slice(0, -1) + stripped;
			const baseVerb = stem + "다";
			const vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
			if (vUnit) {
				return {
					surface: word,
					category: K.CONJUGATED_VERB,
					lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, gloss: vUnit[DATA_SCHEMA.English] },
					grammar: [{ text: "-ㅂ니다", pos: "Verb Ending", unit: unitById.get(50), gloss: "formal declarative (ID 50)" }]
				};
			}
		}
	}

	// Contracted open-stem verbs + -서 (e.g. 가서, 만나서, 와서, 봐서, 배워서, 마셔서)
	if (word.endsWith("서") && word.length >= 2) {
		const stemChar = word.slice(-2, -1);
		let candidateStems = [word.slice(0, -1)];
		const d = decomposeHangul(stemChar);
		if (d) {
			if (d.medial === 9) candidateStems.push(word.slice(0, -2) + composeHangul(d.initial, 8, 0));
			else if (d.medial === 14) candidateStems.push(word.slice(0, -2) + composeHangul(d.initial, 13, 0));
			else if (d.medial === 6) candidateStems.push(word.slice(0, -2) + composeHangul(d.initial, 20, 0));
			else if (d.medial === 4 && d.final === 0) candidateStems.push(word.slice(0, -2) + composeHangul(d.initial, 18, 0)); // ㅡ-irregular (e.g. 써서 -> 쓰다, 떠서 -> 뜨다, 꺼서 -> 끄다)
		}
		for (const s of candidateStems) {
			const baseVerb = s + "다";
			const vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
			if (vUnit) {
				return {
					surface: word,
					category: K.CONJUGATED_VERB,
					lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, gloss: vUnit[DATA_SCHEMA.English] },
					grammar: [{ text: "-아/어서", pos: "Verb Ending", unit: unitById.get(459), gloss: "cause / sequential (ID 459)" }]
				};
			}
		}
	}

	// Contracted open-stem verbs + bare connective/informal -아/어 (e.g. 보여 -> 보이다, 마셔 -> 마시다)
	if (word.length >= 1) {
		const lastChar = word.slice(-1);
		const d = decomposeHangul(lastChar);
		if (d && d.medial === 6 && d.final === 0) { // medial ㅕ without batchim (ㅣ + ㅓ -> ㅕ)
			const iChar = composeHangul(d.initial, 20, 0);
			const baseVerb = word.slice(0, -1) + iChar + "다";
			const vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
			if (vUnit) {
				return {
					surface: word,
					category: K.CONJUGATED_VERB,
					lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, missing: false, gloss: vUnit[DATA_SCHEMA.English] },
					grammar: [{ text: "-아/어", pos: "Verb Ending", unit: unitById.get(459), gloss: "informal / sequential (ID 459)" }]
				};
			}
		} else if (d && d.medial === 1 && d.final === 0) { // medial ㅐ without batchim (보내 -> 보내다)
			const baseVerb = word + "다";
			const vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
			if (vUnit) {
				return {
					surface: word,
					category: K.CONJUGATED_VERB,
					lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, missing: false, gloss: vUnit[DATA_SCHEMA.English] },
					grammar: [{ text: "-아/어", pos: "Verb Ending", unit: unitById.get(459), gloss: "informal / sequential (ID 459)" }]
				};
			}
		}
	}

	// Interrogative open/ㄹ-irregular stem + -ㄴ가요 (e.g. 힘든가요 -> 힘들다, 큰가요 -> 크다)
	if (word.endsWith("가요") && word.length >= 3) {
		const stemWithN = word.slice(0, -2);
		const lastChar = stemWithN.slice(-1);
		const d = decomposeHangul(lastChar);
		if (d && d.final === 4) { // ㄴ batchim
			const stripped = setFinal(lastChar, 0);
			const candOpen = stemWithN.slice(0, -1) + stripped + "다";
			const candL = stemWithN.slice(0, -1) + composeHangul(d.initial, d.medial, 8) + "다"; // attach ㄹ batchim
			let baseVerb = null;
			if (vocabByKo.has(candL)) baseVerb = candL;
			else if (vocabByKo.has(candOpen)) baseVerb = candOpen;

			if (baseVerb) {
				const vUnit = vocabByKo.get(baseVerb)[0];
				return {
					surface: word,
					category: K.CONJUGATED_VERB,
					lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, gloss: vUnit[DATA_SCHEMA.English] },
					grammar: [{ text: "-(으)ㄴ가요", pos: "Verb Ending", unit: unitById.get(932), gloss: "polite interrogative (ID 932)" }]
				};
			}
		}
	}

	return null;
}

/**
 * Matches adnominal participle forms (~한, ~은, ~는, ~(으)ㄴ, ~(으)ㄹ).
 * 
 * @param {string} word The Korean word to analyze
 * @param {Object} index Fast lookup index
 * @returns {Object|null} Analysis object or null
 */
function matchAdnominalEnding(word, index) {
	const r = matchAdnominalEndingRules(word, index);
	if (r && r.lexical && r.lexical.unit) return r;
	return matchEohadaAdnominal(r, index) || matchLDropAdnominal(word, index) || r;
}

/** A modifier the rules read as an unknown "...하다" whose head is a known verb's 아/어 form (즐거워할, 힘들어한): that verb + -아/어하다. */
function matchEohadaAdnominal(r, index) {
	const cs = connectiveStems(index);
	const text = r && r.lexical && r.lexical.text;
	if (!text || !cs.eohada || !text.endsWith(cs.hada)) return null;
	const units = cs.ao.get(text.slice(0, -cs.hada.length));
	if (!units) return null;
	const u = units[0], e = cs.eohada;
	return { ...r, lexical: { text: u[DATA_SCHEMA.Korean], pos: u[DATA_SCHEMA.PartofSpeech], unit: u, missing: false, gloss: u[DATA_SCHEMA.English] },
		grammar: [{ text: e[DATA_SCHEMA.Korean], pos: e[DATA_SCHEMA.PartofSpeech], unit: e, missing: false, gloss: e[DATA_SCHEMA.English] }, ...(r.grammar || [])] };
}

/**
 * ㄹ-final verbs drop their ㄹ before the -(으)ㄴ modifier (길다 -> 긴, 살다 -> 산): when the rules find no known verb, put the ㄹ back
 * (긴 -> 길다) and take the -(으)ㄴ grammar the rules give the stand-in verb's modifier (한). Only verbs that exist count.
 */
function matchLDropAdnominal(word, index) {
	const last = word.slice(-1), d = decomposeHangul(last);
	if (!d || d.final !== FINAL_N) return null;
	const hada = HC.ANALYZER_STAND_IN_VERB;
	let verb = word.slice(0, -1) + setFinal(last, FINAL_L) + hada.slice(-1);
	let vUnit = (index.vocabByKo.get(verb) || []).find(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB);
	if (!vUnit) {   // ㅎ-irregular: 빨간 -> 빨갛다, 하얀 -> 하얗다
		verb = word.slice(0, -1) + setFinal(last, FINAL_H) + hada.slice(-1);
		vUnit = (index.vocabByKo.get(verb) || []).find(u => u[DATA_SCHEMA.Conjugation] === K.H_IRREGULAR);
	}
	if (!vUnit) return null;
	const standIn = hada.slice(0, -2) + setFinal(hada.slice(-2, -1), FINAL_N);   // 하 -> 한
	const g = matchAdnominalEndingRules(standIn, index);
	if (!g || !g.grammar || !g.grammar.length) return null;
	return { surface: word, category: K.ADNOMINAL_MODIFIER, grammar: g.grammar,
		lexical: { text: verb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, missing: false, gloss: vUnit[DATA_SCHEMA.English] } };
}

/** The adnominal rules; matchAdnominalEnding adds the ㄹ-drop fallback. */
function matchAdnominalEndingRules(word, index) {
	const vocabByKo = index.vocabByKo;
	const unitById = index.unitById;

	if (word.endsWith("한")) {
		const baseVerb = word.slice(0, -1) + "하다";
		const vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
		return {
			surface: word,
			category: K.ADNOMINAL_MODIFIER,
			lexical: { text: baseVerb, pos: K.ACTION_VERB, unit: vUnit, missing: !vUnit, gloss: vUnit ? vUnit[DATA_SCHEMA.English] : "" },
			grammar: [{ text: "-(으)ㄴ", pos: "Adnominal Ending", unit: unitById.get(644), gloss: "past adnominal (ID 644)" }]
		};
	}
	if (word.endsWith("할")) {
		const baseVerb = word.slice(0, -1) + "하다";
		const vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
		return {
			surface: word,
			category: K.ADNOMINAL_MODIFIER,
			lexical: { text: baseVerb, pos: vUnit ? vUnit[DATA_SCHEMA.PartofSpeech] : K.DESCRIPTIVE_VERB, unit: vUnit, missing: !vUnit, gloss: vUnit ? vUnit[DATA_SCHEMA.English] : "" },
			grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", unit: unitById.get(646), gloss: "prospective adnominal (ID 646)" }]
		};
	}
	if (word.endsWith("은")) {
		const stem = word.slice(0, -1);
		const plainVerb = stem + "다";
		let baseVerb = plainVerb;
		// An ㄹ-final stem never takes 은 (들다 -> 든): stem-final ㄹ before 은 is a ㄷ-irregular verb (들은 -> 듣다, 걸은 -> 걷다).
		const sd = decomposeHangul(stem.slice(-1));
		if (sd && sd.final === 0) {
			// an open syllable before 은 is a ㅅ-irregular stem (부은 -> 붓다, 나은 -> 낫다)
			const sVerb = stem.slice(0, -1) + setFinal(stem.slice(-1), FINAL_S) + plainVerb.slice(-1);
			if ((vocabByKo.get(sVerb) || []).some(u => (u[DATA_SCHEMA.Conjugation] || '') === K.S_IRREGULAR)) baseVerb = sVerb;
		}
		if (sd && sd.final === FINAL_L) {
			const dVerb = stem.slice(0, -1) + setFinal(stem.slice(-1), FINAL_D) + baseVerb.slice(-1);
			const dUnit = (vocabByKo.get(dVerb) || []).find(u => (u[DATA_SCHEMA.Conjugation] || '') === 'd_irregular');
			baseVerb = dUnit ? dVerb : '';
		}
		const vUnit = baseVerb && vocabByKo.get(baseVerb) ? (baseVerb === plainVerb ? vocabByKo.get(baseVerb)[0] : vocabByKo.get(baseVerb).find(u => ['d_irregular', K.S_IRREGULAR].includes(u[DATA_SCHEMA.Conjugation] || ''))) : null;
		if (vUnit && (vUnit[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB || vUnit[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB)) {
			return {
				surface: word,
				category: K.ADNOMINAL_MODIFIER,
				lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, missing: false, gloss: vUnit[DATA_SCHEMA.English] },
				grammar: [{ text: "-(으)ㄴ", pos: "Adnominal Ending", unit: unitById.get(644), gloss: "adnominal modifier (ID 644)" }]
			};
		}
	}
	if (word.endsWith("는")) {
		const stem = word.slice(0, -1);
		let baseVerb = stem + "다";
		if (stem === "모르") baseVerb = "모르다";
		let vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
		if (!vUnit && stem.length >= 1) {
			const lastChar = stem.slice(-1);
			const d = decomposeHangul(lastChar);
			if (d && d.final === 0) {
				const lChar = composeHangul(d.initial, d.medial, 8);
				const lVerb = stem.slice(0, -1) + lChar + "다";
				if (vocabByKo.has(lVerb)) {
					baseVerb = lVerb;
					vUnit = vocabByKo.get(lVerb)[0];
				}
			}
		}
		if (vUnit && (vUnit[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || vUnit[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB)) {
			return {
				surface: word,
				category: K.ADNOMINAL_MODIFIER,
				lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, missing: false, gloss: vUnit[DATA_SCHEMA.English] },
				grammar: [{ text: "-는", pos: "Adnominal Ending", unit: unitById.get(645), gloss: "present adnominal (ID 645)" }]
			};
		}
	}
	if (word.length >= 1 && hasBatchim(word.slice(-1))) {
		const d = decomposeHangul(word.slice(-1));
		if (d && d.final === 4) { // ㄴ batchim (past adnominal -(으)ㄴ, e.g. 온, 간, 본, 산, 된)
			const strippedChar = setFinal(word.slice(-1), 0);
			const stem = word.slice(0, -1) + strippedChar;
			let baseVerb = stem + "다";
			const vUnits = vocabByKo.get(baseVerb) || [];
			let vUnit = vUnits.length > 0 ? vUnits[0] : null;
			if (stem === "부지") {
				baseVerb = "부치다";
				const cookingUnit = (vocabByKo.get("부치다") || []).find(u => u[DATA_SCHEMA.Id] === 1658);
				vUnit = cookingUnit || vUnit;
			}
			if (vUnit && (vUnit[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || vUnit[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB)) {
				return {
					surface: word,
					category: K.ADNOMINAL_MODIFIER,
					lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, missing: false, gloss: vUnit[DATA_SCHEMA.English] },
					grammar: [{ text: "-(으)ㄴ", pos: "Adnominal Ending", unit: unitById.get(644), gloss: "adnominal modifier (ID 644)" }]
				};
			}
		}
		if (d && d.final === 8) { // ㄹ batchim (prospective/future adnominal -(으)ㄹ, e.g. 할, 갈, 놀, 쓸, 지루할)
			// Candidate 1: Base stem already ends in ㄹ (놀다, 살다, 알다, 만들다)
			const lBaseVerb = word + "다";
			const lUnits = vocabByKo.get(lBaseVerb) || [];
			const lUnit = lUnits.find(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB) || null;

			// Candidate 2: Open stem + ㄹ (할 -> 하다, 갈 -> 가다, 쓸 -> 쓰다, 볼 -> 보다)
			const strippedChar = setFinal(word.slice(-1), 0);
			const stem = word.slice(0, -1) + strippedChar;
			const openBaseVerb = stem + "다";
			const openUnits = vocabByKo.get(openBaseVerb) || [];
			const openUnit = openUnits.find(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB) || null;

			let chosenVerb = null;
			let chosenUnit = null;
			if (lUnit && openUnit) {
				const lScore = lUnit[DATA_SCHEMA.PriorityScore] ?? 99;
				const openScore = openUnit[DATA_SCHEMA.PriorityScore] ?? 99;
				if (openScore < lScore) {
					chosenVerb = openBaseVerb;
					chosenUnit = openUnit;
				} else {
					chosenVerb = lBaseVerb;
					chosenUnit = lUnit;
				}
			} else if (lUnit) {
				chosenVerb = lBaseVerb;
				chosenUnit = lUnit;
			} else if (openUnit) {
				chosenVerb = openBaseVerb;
				chosenUnit = openUnit;
			}

			if (chosenUnit) {
				return {
					surface: word,
					category: K.ADNOMINAL_MODIFIER,
					lexical: { text: chosenVerb, pos: chosenUnit[DATA_SCHEMA.PartofSpeech], unit: chosenUnit, missing: false, gloss: chosenUnit[DATA_SCHEMA.English] },
					grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", unit: unitById.get(646), gloss: "prospective adnominal (ID 646)" }]
				};
			}
		}

		// Case C: Consonant stem + 을 (e.g. 있을, 없을, 먹을, 들을, 작을, 많을)
		if (word.endsWith("을") && word.length >= 2) {
			const rawStem = word.slice(0, -1);
			let baseVerb = rawStem + "다";
			if (rawStem === "들") baseVerb = "듣다"; // ㄷ-irregular
			else if (rawStem === "걸") baseVerb = "걷다";

			// Check past tense infix -았/었- before prospective adnominal -(으)ㄹ (e.g. 샀을, 먹었을, 갔을, 봤을, 했을)
			let pastInfixUnit = null;
			if (!vocabByKo.has(baseVerb) && rawStem !== "있" && !rawStem.endsWith("있")) {
				const lastChar = rawStem.slice(-1);
				const d = decomposeHangul(lastChar);
				if (d && d.final === 20) { // ㅆ batchim
					const strippedChar = setFinal(lastChar, 0);
					if (strippedChar === "아" || strippedChar === "어") {
						const candRoot = rawStem.slice(0, -1) + "다";
						if (vocabByKo.has(candRoot)) {
							baseVerb = candRoot;
							pastInfixUnit = unitById.get(335);
						}
					} else if (d.medial === 0) { // ㅏ + ㅆ (contracted from ㅏ + 았, e.g. 샀을 -> 사다, 갔을 -> 가다)
						const openChar = composeHangul(d.initial, 0, 0);
						const candOpen = rawStem.slice(0, -1) + openChar + "다";
						if (vocabByKo.has(candOpen)) {
							baseVerb = candOpen;
							pastInfixUnit = unitById.get(335);
						}
					} else if (d.medial === 8) { // ㅗ + ㅆ (e.g. 봤을 -> 보다, 왔을 -> 오다)
						const openChar = composeHangul(d.initial, 8, 0);
						const candOpen = rawStem.slice(0, -1) + openChar + "다";
						if (vocabByKo.has(candOpen)) {
							baseVerb = candOpen;
							pastInfixUnit = unitById.get(335);
						}
					} else if (rawStem.endsWith("했")) { // 했을 -> 하다
						const candHada = rawStem.slice(0, -1) + "하다";
						if (vocabByKo.has(candHada)) {
							baseVerb = candHada;
							pastInfixUnit = unitById.get(335);
						}
					}
				}
			}
			const vUnit = vocabByKo.get(baseVerb) ? vocabByKo.get(baseVerb)[0] : null;
			if (vUnit && (vUnit[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || vUnit[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB)) {
				const gList = [];
				if (pastInfixUnit) {
					gList.push({ text: "-았/었-", pos: "Tense Infix", unit: pastInfixUnit, gloss: pastInfixUnit[DATA_SCHEMA.English] });
				}
				gList.push({ text: "-(으)ㄹ", pos: "Adnominal Ending", unit: unitById.get(646), gloss: "prospective adnominal (ID 646)" });
				return {
					surface: word,
					category: K.ADNOMINAL_MODIFIER,
					lexical: { text: baseVerb, pos: vUnit[DATA_SCHEMA.PartofSpeech], unit: vUnit, missing: false, gloss: vUnit[DATA_SCHEMA.English] },
					grammar: gList
				};
			}
		}
	}

	return null;
}
if (typeof window !== 'undefined') {
	window.VERB_SUFFIX_RULES = VERB_SUFFIX_RULES;
	window.matchVerbSuffix = matchVerbSuffix;
	window.splitConnective = splitConnective;
	window.matchAdnominalEnding = matchAdnominalEnding;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = {
		VERB_SUFFIX_RULES,
		matchVerbSuffix,
		splitConnective,
		matchAdnominalEnding
	};
}
})();
