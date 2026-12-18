(function() {
// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('../../data/constants.js') : (typeof window !== 'undefined' ? window : {});
const SPACED_SUFFIX_KIND = 'suffix';   // SemanticData.en.kind of a name suffix that may stand as its own word (씨)

/**
 * korean/analyzer/token_analyzer.js
 *
 * Single-Token Morphological Analysis Engine.
 * Decomposes individual orthographic Korean tokens into lexical roots,
 * affixes, particles, copulas, and numbers.
 *
 * Platform: Node.js & Browser (Vanilla JS, zero dependencies).
 */

const { DATA_SCHEMA, decomposeHangul, hasBatchim, getStem } =
	(typeof require !== 'undefined' ? require('../core/primitives.js') : window);

const { PARTICLE_SPECS, findExactParticle, checkBatchimRequirement, matchContractedParticle, matchPlainCopula } =
	(typeof require !== 'undefined' ? require('./particles.js') : window);

const { evaluateSyntaxFrame, disambiguateCandidates } =
	(typeof require !== 'undefined' ? require('./syntax_frame.js') : window);

const { matchVerbSuffix, matchAdnominalEnding } =
	(typeof require !== 'undefined' ? require('./verb_morphology.js') : window);

const { getIndex } =
	(typeof require !== 'undefined' ? require('./indexer.js') : window);

/**
 * Analyzes a single Korean word/token within its sentence context.
 * 
 * @param {string} rawWord The surface token
 * @param {string} prevWord Preceding word in sentence
 * @param {string} nextWord Succeeding word in sentence
 * @param {Object} sentenceContext Contextual sentence metadata (clausePredicate, etc.)
 * @param {Object} explicitIndex Optional pre-built index
 * @returns {Object|null} Decomposed token structure or null
 */
/** The name-suffix Grammar unit spelled `text` (씨), or undefined: SemanticData.en.kind === SPACED_SUFFIX_KIND. */
function spacedSuffixUnit(text, index) {
	return (index.grammarByKo && index.grammarByKo.get(text) || []).find(u => {
		const sd = u[DATA_SCHEMA.SemanticData];
		return sd && sd.en && sd.en.kind === SPACED_SUFFIX_KIND;
	});
}

/** nextWord starts with a bound noun (것/거, 때, 적, 데: SemanticTags bound_noun), whole or as its first syllable. */
function boundNounAhead(nextWord, index) {
	const hc = (typeof require !== 'undefined') ? require('../../data/hangul_constants.js').HANGUL_CONSTANTS : window.HANGUL_CONSTANTS;
	if (hc && hc.ANALYZER_UNITLESS_BOUND_NOUNS.includes(nextWord)) return true;
	const tags = index.semanticTagsByUnitId;
	for (const w of [nextWord, nextWord.slice(0, 1)]) {
		const units = index.vocabByKo.get(w) || [];
		if (units.some(u => { const t = tags && tags.get(u[DATA_SCHEMA.Id]); return t && (t.has ? t.has('bound_noun') : t.includes('bound_noun')); })) return true;
	}
	return false;
}

function analyzeSingleToken(rawWord, prevWord = "", nextWord = "", sentenceContext = {}, explicitIndex = null) {
	const word = rawWord.replace(/['"‘’“”()[\]{}]/g, '').replace(/^[^\w가-힣]+|[^\w가-힣]+$/g, '');
	if (!word) return null;
	if (!/[가-힣]/.test(word)) return null; // Ignore pure ASCII metadata (emails, URLs)

	const index = explicitIndex || getIndex();
	const unitById = index.unitById;
	const vocabByKo = index.vocabByKo;

	// 0.0 Contracted bound noun 것 + case/topic particle: 건 (것은), 게 (것이), 걸 (것을)
	if (word === "건" || word === "게" || word === "걸") {
		const particleText = word === "건" ? "은" : word === "게" ? "이" : "을";
		const pSpec = PARTICLE_SPECS.find(p => p.text === particleText);
		const pUnit = pSpec && pSpec.ids[0] ? unitById.get(pSpec.ids[0]) : null;
		const geodUnit = unitById.get(581);
		return {
			surface: word,
			category: "contracted_bound_noun",
			lexical: { text: "것", pos: K.NOUN, unit: geodUnit, gloss: "thing (bound noun ID 581)" },
			grammar: [{ text: particleText, pos: "Particle", unit: pUnit, gloss: pUnit ? pUnit[DATA_SCHEMA.English] : particleText }]
		};
	}

	// 0.01 것 + 이다 + -ㅂ니다 contracted (겁니다, after an -(으)ㄹ adnominal; else ㄹ-drop would read it as 걸다)
	const hcT = (typeof require !== 'undefined') ? require('../../data/hangul_constants.js').HANGUL_CONSTANTS : window.HANGUL_CONSTANTS;
	if (word === hcT.ANALYZER_GEOT_FORMAL_COPULA.text) {
		const [geodUnit, ...gUnits] = hcT.ANALYZER_GEOT_FORMAL_COPULA.ids.map(id => unitById.get(id));
		if (geodUnit) return {
			surface: word,
			category: K.NOUN_COPULA,
			lexical: { text: geodUnit[DATA_SCHEMA.Korean], pos: K.NOUN, unit: geodUnit, gloss: geodUnit[DATA_SCHEMA.English] },
			grammar: gUnits.filter(Boolean).map((u, k) => ({ text: u[DATA_SCHEMA.Korean], pos: hcT.ANALYZER_GEOT_FORMAL_COPULA.pos[k], unit: u, gloss: u[DATA_SCHEMA.English] }))
		};
	}

	// 0.05 Contracted topic/object enclitics on nominals (e.g. 오빤 -> 오빠+는, 땐 -> 때+는, 난 -> 나+는, 넌 -> 너+는, 날 -> 나+를)
	const contracted = matchContractedParticle(word, index, DATA_SCHEMA);
	if (contracted) return contracted;

	// 0.08 Noun + Plain Copula (이)다 (ID 56, e.g. 이때다 -> 이때+다, 시작이다 -> 시작+이다)
	const plainCopula = matchPlainCopula(word, index, DATA_SCHEMA, hasBatchim);
	if (plainCopula) return plainCopula;

	// 0. Standalone particle (e.g. from punctuation or source spacing)
	const exactSpec = (word !== "이" && word !== "하고" && word !== "와") ? findExactParticle(word) : null;
	if (exactSpec) {
		const pUnit = exactSpec.ids.length > 0 ? unitById.get(exactSpec.ids[0]) : null;
		return {
			surface: word,
			category: "standalone_particle",
			lexical: null,
			grammar: [{
				text: exactSpec.text,
				pos: "Particle",
				unit: pUnit,
				missing: !pUnit,
				gloss: pUnit ? pUnit[DATA_SCHEMA.English] : exactSpec.desc
			}]
		};
	}

	// 0.1 Noun + Copula 입니다 (ID 56)
	if (word.endsWith("입니다") && word.length > 3) {
		const stem = word.slice(0, -3);
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN);
		const nUnit = nounUnits.length > 0 ? nounUnits[0] : null;
		const copulaUnit = unitById.get(56);
		return {
			surface: word,
			category: K.NOUN_COPULA,
			lexical: { text: stem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : "candidate noun (" + stem + ")" },
			grammar: [{ text: "입니다", pos: "Verb Ending", unit: copulaUnit, gloss: copulaUnit ? copulaUnit[DATA_SCHEMA.English] : "is/are (copula ID 56)" }]
		};
	}
	// 0.12 Noun + Polite Informal Copula 이에요 / 예요 (ID 37)
	const copulaPoliteMatch = word.match(/^(.+?)(이에요|예요)$/);
	if (copulaPoliteMatch && copulaPoliteMatch[1].length >= 1) {
		const stem = copulaPoliteMatch[1];
		const ending = copulaPoliteMatch[2];
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN);
		const nUnit = nounUnits.length > 0 ? nounUnits[0] : (spacedSuffixUnit(stem, index) || null);   // 미진 씨예요: 씨 + copula
		if (nUnit || vocabByKo.has(stem)) {
			const copulaUnit = unitById.get(37);
			return {
				surface: word,
				category: K.NOUN_COPULA,
				lexical: { text: stem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : "candidate noun (" + stem + ")" },
				grammar: [{ text: ending, pos: "Verb Ending", unit: copulaUnit, gloss: copulaUnit ? copulaUnit[DATA_SCHEMA.English] : "is/are (copula ID 37)" }]
			};
		}
	}
	// 0.13 Noun + Plain Informal Copula 이야 / 야 (ID 1833)
	const copulaPlainMatch = word.match(/^(.+?)(이야|야)$/);
	if (copulaPlainMatch && copulaPlainMatch[1].length >= 1 && copulaPlainMatch[1] !== "내") {
		const stem = copulaPlainMatch[1];
		const ending = copulaPlainMatch[2];
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN || u[DATA_SCHEMA.PartofSpeech] === 'Bound Noun');
		const nUnit = nounUnits.length > 0 ? nounUnits[0] : null;
		if (nUnit || (ending === "이야" && vocabByKo.has(stem))) {
			const copulaUnit = unitById.get(1833);
			return {
				surface: word,
				category: K.NOUN_COPULA,
				lexical: { text: stem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : "candidate noun (" + stem + ")" },
				grammar: [{ text: ending, pos: "Verb Ending", unit: copulaUnit, gloss: copulaUnit ? copulaUnit[DATA_SCHEMA.English] : "is/are (plain copula ID 1833)" }]
			};
		}
	}
	// 0.15 Noun + Copula Past / Conditional (e.g. 룸메이트였으면, 학생이었으면, 친구였어요, 25만원이었는데)
	const copulaPastMatch = word.match(/^(.+?)(이었으면|였으면|이었습니다|였습니다|이었어요|였어요|이었는데|였는데)$/);
	if (copulaPastMatch) {
		const stem = copulaPastMatch[1];
		const ending = copulaPastMatch[2];
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN);
		let nUnit = nounUnits.length > 0 ? nounUnits[0] : null;
		let isNumeric = false;
		if (!nUnit) {
			const numM = stem.match(/^(\d[\d*]*(?:[~-]\d+)?)([가-힣]+)$/);
			if (numM) {
				isNumeric = true;
				const cText = numM[2];
				nUnit = (cText === "만원" || cText === "원") ? unitById.get(526) : (vocabByKo.get(cText) ? vocabByKo.get(cText)[0] : null);
			}
		}

		if (nUnit || vocabByKo.has(stem) || isNumeric) {
			const isCond = ending.endsWith("면");
			const isFormal = ending.endsWith("습니다");
			const isNeunde = ending.endsWith("는데");
			const gList = [
				{ text: "이다", pos: "Copula", unit: unitById.get(56), gloss: "copula 'be' (ID 56)" },
				{ text: "-았/었-", pos: "Tense Infix", unit: unitById.get(335), gloss: "past tense (ID 335)" },
				isCond ? { text: "-(으)면", pos: "Verb Ending", unit: unitById.get(619), gloss: "conditional 'if/when' (ID 619)" } :
					isFormal ? { text: "-습니다", pos: "Verb Ending", unit: unitById.get(50), gloss: "formal declarative (ID 50)" } :
						isNeunde ? { text: "-는데", pos: "Verb Ending", unit: unitById.get(620), gloss: "background/contrastive (ID 620)" } :
							{ text: "-아요/어요", pos: "Verb Ending", unit: unitById.get(49), gloss: "polite informal (ID 49)" }
			];

			return {
				surface: word,
				category: "noun_copula_past",
				lexical: { text: stem, pos: isNumeric ? "Number+Counter" : (nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN), unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : stem },
				grammar: gList
			};
		}
	}
	// 0.17 Noun + Copula Connective 이고 (e.g. 갈색이고, 학생이고)
	if (word.endsWith("이고") && word.length > 2) {
		const stem = word.slice(0, -2);
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN);
		const nUnit = nounUnits.length > 0 ? nounUnits[0] : null;
		if (nUnit || vocabByKo.has(stem)) {
			return {
				surface: word,
				category: "noun_copula_connective",
				lexical: { text: stem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : "candidate noun (" + stem + ")" },
				grammar: [{ text: "이다", pos: "Copula", unit: unitById.get(56), gloss: "copula 'be' (ID 56)" }, { text: "-고", pos: "Verb Ending", unit: unitById.get(336), gloss: "connective 'and' (ID 336)" }]
			};
		}
	}
	// 0.18 Noun + Copula Background/Contrastive 인데 / 인데요 (e.g. 방석인데, 프로그램인데요)
	const indeM = word.match(/^(.+?)(인데요|인데)$/);
	if (indeM && indeM[1].length >= 1) {
		const stem = indeM[1];
		const isYo = indeM[2] === "인데요";
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN);
		const nUnit = nounUnits.length > 0 ? nounUnits[0] : null;
		if (nUnit || vocabByKo.has(stem)) {
			return {
				surface: word,
				category: "noun_copula_connective",
				lexical: { text: stem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : "candidate noun (" + stem + ")" },
				grammar: [{ text: "이다", pos: "Copula", unit: unitById.get(56), gloss: "copula 'be' (ID 56)" }, isYo ? { text: "-는데요", pos: "Verb Ending", unit: unitById.get(1292), gloss: "background / soft statement (ID 1292)" } : { text: "-는데", pos: "Verb Ending", unit: unitById.get(620), gloss: "background/contrastive (ID 620)" }]
			};
		}
	}
	// 0.2 Noun + Copula + -아/어서: 이어서 / 여서 (e.g. 대전이어서, 친구여서)
	const eoseoM = word.match(/^(.+?)(이어서|여서)$/);
	// Only with a known noun: 끓여서/보여서 (끓이다, 보이다 + -어서) have no noun 끓/보 and go to the verb rules. The short form (여서)
	// follows only a vowel, so after a final consonant it is never the copula.
	const eoseoShortAfterCoda = eoseoM && eoseoM[2].length === 2 && hasBatchim(eoseoM[1].slice(-1));
	const eoseoNoun = eoseoM && !eoseoShortAfterCoda ? (vocabByKo.get(eoseoM[1]) || []).find(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN) : null;
	if (eoseoNoun) {
		const stem = eoseoM[1];
		const nUnit = eoseoNoun;
		return {
			surface: word,
			category: "noun_copula_connective",
			lexical: { text: stem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : stem },
			grammar: [{ text: "이다", pos: "Copula", unit: unitById.get(56), gloss: "copula 'be' (ID 56)" }, { text: "-아/어서", pos: "Verb Ending", unit: unitById.get(459), gloss: "cause / sequential (ID 459)" }]
		};
	}
	// 0.22 Noun/Pronoun + Copula Indirect Question (이)냐고 (ID 1346, e.g. 뭐냐고)
	const nyagoM = word.match(/^(.+?)(이냐고|냐고)$/);
	if (nyagoM && nyagoM[1].length >= 1) {
		const stem = nyagoM[1];
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN);
		const nUnit = nounUnits.length > 0 ? nounUnits[0] : null;
		if (nUnit) {   // a verb stem (지내냐고, 듣냐고) goes on to the verb rules
			return {
				surface: word,
				category: "noun_copula_quotation",
				lexical: { text: stem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : stem },
				grammar: [{ text: "(이)냐고", pos: "Verb Ending", unit: unitById.get(1346), gloss: "indirect question quotation (ID 1346)" }]
			};
		}
	}
	// 0.24 Noun/Pronoun + Copula Present Adnominal 인 (ID 56, 644, e.g. 중인, 학생인, 친구인)
	if (word.endsWith("인") && word.length >= 2 && !vocabByKo.has(word)) {
		const stem = word.slice(0, -1);
		const stemUnits = vocabByKo.get(stem) || [];
		const nounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN || u[DATA_SCHEMA.PartofSpeech] === 'Bound Noun');
		const nUnit = nounUnits.length > 0 ? nounUnits[0] : null;
		if (nUnit) {
			return {
				surface: word,
				category: "noun_copula_adnominal",
				lexical: { text: stem, pos: nUnit[DATA_SCHEMA.PartofSpeech], unit: nUnit, missing: false, gloss: nUnit[DATA_SCHEMA.English] },
				grammar: [{ text: "이다", pos: "Copula", unit: unitById.get(56), gloss: "copula 'be' (ID 56)" }, { text: "-(으)ㄴ", pos: "Adnominal Ending", unit: unitById.get(644), gloss: "adnominal modifier (ID 644)" }]
			};
		}
	}

	// 1. Pronominal Irregular Subject Allomorphs (제+가 -> 제가, 내+가 -> 내가, 네+가 -> 네가)
	if (word.endsWith("가") && word.length === 2) {
		const stem = word[0];
		const allo = index.pronounSandhiMap ? index.pronounSandhiMap.get(stem) : null;
		if (allo) {
			const baseUnit = unitById.get(allo.baseId);
			const particleUnit = unitById.get(allo.particleId);
			return {
				surface: word,
				category: "pronoun_phrase",
				lexical: { text: allo.baseWord, pos: baseUnit ? baseUnit[DATA_SCHEMA.PartofSpeech] : K.PRONOUN, unit: baseUnit, gloss: baseUnit ? baseUnit[DATA_SCHEMA.English] : "" },
				grammar: [{ text: allo.particleWord, pos: "Particle", unit: particleUnit, gloss: particleUnit ? particleUnit[DATA_SCHEMA.English] : "" }],
				disambiguation: {
					resolved: true,
					target: `${allo.baseWord} (${baseUnit ? baseUnit[DATA_SCHEMA.PartofSpeech] : K.PRONOUN} ID ${baseUnit ? baseUnit[DATA_SCHEMA.Id] : allo.baseId})`,
					rule: `Pronominal subject allomorph '${stem}' + '${allo.particleWord}' derived from base pronoun '${allo.baseWord}'`
				}
			};
		}
	}
	// 2. Exact match in vocabulary (Nouns, Adverbs, Determiners, Exclamations)
	if (vocabByKo.has(word)) {
		const candidates = vocabByKo.get(word);
		const nonVerbs = candidates.filter(u => u[DATA_SCHEMA.PartofSpeech] !== K.ACTION_VERB && u[DATA_SCHEMA.PartofSpeech] !== K.DESCRIPTIVE_VERB);

		// A noun that is also a verb's adnominal form (간: liver / 가다 + -(으)ㄴ) before a bound noun (간 거예요, 간 적) is the verb.
		if (nonVerbs.length > 0 && nextWord && boundNounAhead(nextWord, index)) {
			const adn = matchAdnominalEnding(word, index);
			if (adn && adn.lexical && adn.lexical.unit) return adn;
		}
		// A noun that is another noun + a subject particle (길이: length, or 길 + 이) before a predicate (길이 막히니까) is the split.
		const hcN = (typeof require !== 'undefined') ? require('../../data/hangul_constants.js').HANGUL_CONSTANTS : window.HANGUL_CONSTANTS;
		const nounStem = word.slice(0, -1);
		if (nonVerbs.length > 0 && !sentenceContext.skipExactNoun && nextWord && nounStem && hcN.ANALYZER_SUBJECT_PARTICLES.includes(word.slice(-1))
			&& nonVerbs.every(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN) && (vocabByKo.get(nounStem) || []).some(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN)) {
			const nx = analyzeSingleToken(nextWord, word, '', {}, explicitIndex);
			// or after a verb's adnominal form (가는 길이 무척 복잡하니까: the road, not the length)
			const pv = !(nx && nx.category === K.CONJUGATED_VERB) && prevWord ? analyzeSingleToken(prevWord, '', word, {}, explicitIndex) : null;
			if ((nx && nx.category === K.CONJUGATED_VERB) || (pv && pv.category === K.ADNOMINAL_MODIFIER)) {
				const split = analyzeSingleToken(rawWord, prevWord, nextWord, { ...sentenceContext, skipExactNoun: true }, explicitIndex);
				if (split && split.lexical && split.lexical.unit && split.lexical.text === nounStem) return split;
			}
		}
		if (nonVerbs.length > 0 && !sentenceContext.skipExactNoun) {
			const nextNounUnit = vocabByKo.has(nextWord) ? vocabByKo.get(nextWord)[0] : null;
			const nextStem = nextWord ? (getStem(nextWord) || nextWord.slice(0, 1)) : "";
			const nextIsVerb = Boolean(nextWord && (
				(vocabByKo.has(nextWord) && vocabByKo.get(nextWord).some(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB)) ||
				(vocabByKo.has(nextStem) && vocabByKo.get(nextStem).some(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB)) ||
				(nextWord.length > 1 && vocabByKo.has(nextWord.slice(0, 1)) && vocabByKo.get(nextWord.slice(0, 1)).some(u => u[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || u[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB))
			));
			const evalContext = { tokenSurface: word, attachedParticle: "", attachedEnding: "", prevWord, nextWord, nextUnit: nextNounUnit, nextIsVerb, clausePredicate: sentenceContext.clausePredicate };
			const disambigRes = disambiguateCandidates(nonVerbs, evalContext, index);
			const chosen = disambigRes ? disambigRes.chosenUnit : nonVerbs[0];

			return {
				surface: word,
				category: K.EXACT_LEXICAL,
				lexical: { text: chosen[DATA_SCHEMA.Korean], pos: chosen[DATA_SCHEMA.PartofSpeech], unit: chosen, gloss: chosen[DATA_SCHEMA.English] },
				grammar: [],
				disambiguation: disambigRes && nonVerbs.length > 1 ? {
					resolved: true,
					target: `${chosen[DATA_SCHEMA.Korean]} (${chosen[DATA_SCHEMA.PartofSpeech]} ID ${chosen[DATA_SCHEMA.Id]})`,
					rule: disambigRes.rule,
					intentional_ambiguity: disambigRes.intentional_ambiguity
				} : null
			};
		}
	}
	// 2.4 A name suffix written as its own word (민준 씨, ...): a Grammar unit whose English is a suffix (SemanticData.en.kind).
	const spacedSuffix = spacedSuffixUnit(word, index);
	if (spacedSuffix) {
		return {
			surface: word,
			category: K.EXACT_LEXICAL,
			lexical: { text: spacedSuffix[DATA_SCHEMA.Korean], pos: spacedSuffix[DATA_SCHEMA.PartofSpeech], unit: spacedSuffix, gloss: spacedSuffix[DATA_SCHEMA.English] },
			grammar: [],
			disambiguation: null
		};
	}
	// 2.5 Noun + Plural suffix -들 (e.g. 친척들, 학생들, 친구들)
	if (word.endsWith("들") && word.length > 1 && !vocabByKo.has(word + "다")) {
		const singularStem = word.slice(0, -1);
		const sUnits = vocabByKo.has(singularStem) ? vocabByKo.get(singularStem).filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN || u[DATA_SCHEMA.PartofSpeech] === K.POS_ADVERB) : [];
		const nUnit = sUnits.length > 0 ? sUnits[0] : null;
		return {
			surface: word,
			category: "noun_plural",
			lexical: { text: singularStem, pos: nUnit ? nUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: nUnit, missing: !nUnit, gloss: nUnit ? nUnit[DATA_SCHEMA.English] : "candidate noun (" + singularStem + ")" },
			grammar: [{ text: "들", pos: "Plural Suffix", unit: unitById.get(550), gloss: "plural suffix (ID 550)" }]
		};
	}
	// 3. Number + Counter + Particle (e.g. 1년쯤, 2년 동안, 3시에, 6~7분, 20**년, 5호선으로, 4개의)
	const numCounterMatch = word.match(/^(\d[\d,*]*(?:[~-]\d+)?)(%|[가-힣]+?)(에게서|에게는|에게도|에게나|에게만|에게|한테서|한테는|한테도|한테나|한테만|한테|에서는|에서도|에서|으로|부터|까지|이나|의|로|쯤|에|은|는|이|가|을|를|도|만|과|와|나)?$/);
	if (numCounterMatch) {
		const numVal = numCounterMatch[1];
		const counterText = numCounterMatch[2];
		const particleText = numCounterMatch[3];
		const counterUnits = vocabByKo.get(counterText) || [];
		let counterUnit = counterUnits.length > 0 ? counterUnits[0] : null;
		if (!counterUnit && (counterText === "만원" || counterText.endsWith("원"))) {
			counterUnit = unitById.get(526);
		}

		const gList = [];
		if (particleText) {
			const spec = PARTICLE_SPECS.find(p => p.text === particleText);
			if (spec && spec.ids && spec.ids.length > 1) {
				for (const id of spec.ids) {
					const u = unitById.get(id);
					if (u) gList.push({ text: u[DATA_SCHEMA.Korean], pos: "Particle", unit: u, missing: false, gloss: u[DATA_SCHEMA.English] });
				}
			} else {
				const pUnit = spec && spec.ids[0] ? unitById.get(spec.ids[0]) : null;
				gList.push({
					text: particleText,
					pos: "Particle",
					unit: pUnit,
					missing: !pUnit,
					gloss: pUnit ? pUnit[DATA_SCHEMA.English] : spec ? spec.desc : particleText
				});
			}
		}

		return {
			surface: word,
			category: K.NUMERIC_PHRASE,
			lexical: {
				text: `${numVal}${counterText}`,
				pos: "Number+Counter",
				number: { value: numVal, sinoUnit: unitById.get(236) },
				counter: {
					text: counterText,
					unit: counterUnit,
					missing: !counterUnit,
					gloss: counterUnit ? counterUnit[DATA_SCHEMA.English] : K.COUNTER
				}
			},
			grammar: gList
		};
	}
	// 4. Centralized Declarative Verb & Suffix Matching
	// A verb reading whose verb is not a known unit (씨하고 -> "씨하다") yields to any later reading that finds a known unit
	// (씨 + 하고); otherwise it stands, as before.
	const verbRes = sentenceContext.skipVerbMatch ? null : matchVerbSuffix(word, prevWord, nextWord, index, evaluateSyntaxFrame);
	// A pronoun + particle beats a verb form spelled the same (나도: 나 + 도, not 나다 + -아도; 나는: 나 + 는) unless a subject comes
	// right before it (열이 나도, 소리가 나는 곳): 나다 takes a subject, the pronoun does not follow one.
	const hcS = (typeof require !== 'undefined') ? require('../../data/hangul_constants.js').HANGUL_CONSTANTS : window.HANGUL_CONSTANTS;
	const prevClean = (prevWord || '').replace(/[.,!?;:'"~]+$/, '');
	const afterSubject = prevClean.length > 1 && hcS.ANALYZER_SUBJECT_PARTICLES.some(x => prevClean.endsWith(x));
	const pronounFirst = () => {
		if (afterSubject) return null;
		const alt = analyzeSingleToken(rawWord, prevWord, nextWord, { ...sentenceContext, skipVerbMatch: true, skipAdnominal: true }, explicitIndex);
		if (alt && (alt.grammar || []).some(g => g.unit && hcS.ANALYZER_PRONOUN_FIRST_SKIP_GRAMMAR.includes(g.unit[DATA_SCHEMA.Id]))) return null;
		return alt && alt.lexical && alt.lexical.unit && alt.lexical.unit[DATA_SCHEMA.PartofSpeech] === K.PRONOUN ? alt : null;
	};
	// After an adnominal (좌회전하는 차는) the word is a noun + particle, not another verb form (차다 + -는): nothing else can follow one.
	const nounAfterAdnominal = () => {
		if (sentenceContext.noAdnominalCheck || !prevClean) return null;
		const p = analyzeSingleToken(prevWord, '', '', { noAdnominalCheck: true }, explicitIndex);   // no next word: lookahead rules would recurse back here
		if (!p || p.category !== K.ADNOMINAL_MODIFIER) return null;
		const alt = analyzeSingleToken(rawWord, prevWord, nextWord, { ...sentenceContext, skipVerbMatch: true, skipAdnominal: true, noAdnominalCheck: true }, explicitIndex);
		return alt && alt.lexical && alt.lexical.unit && alt.lexical.unit[DATA_SCHEMA.PartofSpeech] === K.NOUN ? alt : null;
	};
	if (verbRes && verbRes.lexical && verbRes.lexical.unit) return pronounFirst() || nounAfterAdnominal() || verbRes;
	if (verbRes) {
		const alt = analyzeSingleToken(rawWord, prevWord, nextWord, { ...sentenceContext, skipVerbMatch: true }, explicitIndex);
		return alt && alt.lexical && alt.lexical.unit ? alt : verbRes;
	}
	// 5. Adnominal Participles: ~한, ~은, ~는, ~(으)ㄴ, ~(으)ㄹ
	const adnominalRes = sentenceContext.skipAdnominal ? null : matchAdnominalEnding(word, index);
	// A pronoun + particle beats a verb's adnominal form too (나는 학생이다), unless a subject comes before it (소리가 나는 곳).
	if (adnominalRes && adnominalRes.lexical && adnominalRes.lexical.unit) {
		const alt = pronounFirst() || nounAfterAdnominal();
		if (alt) return alt;
	}
	if (adnominalRes) return adnominalRes;
	// 5.5 Prefix Negative Adverb 안 (e.g. 안사먹었는데 -> 안 + 사먹었는데)
	if (word.startsWith("안") && word.length >= 3 && !vocabByKo.has(word)) {
		const remainder = word.slice(1);
		const innerRes = analyzeSingleToken(remainder, prevWord, nextWord, sentenceContext, explicitIndex);
		if (innerRes && innerRes.category !== "unknown" && innerRes.lexical && (innerRes.lexical.pos === K.ACTION_VERB || innerRes.lexical.pos === K.DESCRIPTIVE_VERB)) {
			const anUnit = unitById.get(251);
			innerRes.surface = word;
			innerRes.grammar = innerRes.grammar || [];
			innerRes.grammar.unshift({
				text: "안",
				pos: "Negative Adverb",
				unit: anUnit,
				missing: !anUnit,
				gloss: anUnit ? anUnit[DATA_SCHEMA.English] : "not (short negation ID 251)"
			});
			return innerRes;
		}
	}

	// 6. Noun + Attached Particle Cliticization
	for (const spec of PARTICLE_SPECS) {
		if (word.endsWith(spec.text) && word.length > spec.text.length) {
			let stem = word.slice(0, -spec.text.length);
			let isPlural = false;

			// Handle plural suffix -들 (e.g. 친척들 + 과 -> 친척들과, 학생들 + 이 -> 학생들이)
			if (stem.endsWith("들") && stem.length > 1) {
				const singularStem = stem.slice(0, -1);
				if (vocabByKo.has(singularStem)) {
					stem = singularStem;
					isPlural = true;
				}
			}

			// Handle familiar name suffix -이 on personal names ending in batchim (e.g. 미진이 + 는 -> 미진이는)
			let isFamiliarName = false;
			let baseNameStem = null;
			if (stem.endsWith("이") && stem.length > 1) {
				const baseName = stem.slice(0, -1);
				const baseUnits = vocabByKo.get(baseName) || [];
				const isName = baseUnits.some(u => {
					const tagSet = index.semanticTagsByUnitId ? index.semanticTagsByUnitId.get(u[DATA_SCHEMA.Id]) : null;
					return tagSet ? (tagSet.has("name") || tagSet.has(K.PROPER_NOUN)) : false;
				});
				if (isName && hasBatchim(baseName.slice(-1))) {
					baseNameStem = baseName;
					isFamiliarName = true;
				}
			}

			const lastChar = (isPlural ? "들" : isFamiliarName ? "이" : stem).slice(-1);
			if (!checkBatchimRequirement(lastChar, spec.batchimReq, hasBatchim, decomposeHangul)) {
				continue;
			}
			if (isFamiliarName) {
				stem = baseNameStem;
			}

			let validNounUnits = [];
			if (stem === "씨") {
				const cUnit = unitById.get(23);
				if (cUnit) validNounUnits = [cUnit];
			} else {
				const stemUnits = vocabByKo.get(stem) || [];
				validNounUnits = stemUnits.filter(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN || u[DATA_SCHEMA.PartofSpeech] === K.NUMBER || u[DATA_SCHEMA.PartofSpeech] === K.POS_ADVERB || u[DATA_SCHEMA.PartofSpeech] === 'Bound Noun');
				// An unknown stem yields to another particle split whose stem is a known noun (귀걸이나: 귀걸이 + 나, not 귀걸 + 이나)
				if (!validNounUnits.length && PARTICLE_SPECS.some(p2 => p2 !== spec && word.endsWith(p2.text) && word.length > p2.text.length
					&& (vocabByKo.get(word.slice(0, -p2.text.length)) || []).some(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.PRONOUN))) continue;
			}

			// Check if unrecognized stem is a compound noun (e.g. 새집 + 에서 -> 새 + 집 + 에서)
			if (validNounUnits.length === 0) {
				for (let len = stem.length - 1; len >= 1; len--) {
					const prefix = stem.slice(0, len);
					const suffix = stem.slice(len);
					if (vocabByKo.has(prefix) && vocabByKo.has(suffix)) {
						const pUnits = vocabByKo.get(prefix) || [];
						const sUnits = vocabByKo.get(suffix) || [];
						const pUnit = pUnits.find(u => (u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.DETERMINER) && u[DATA_SCHEMA.PartofSpeech] !== K.EXCLAMATION);
						const sUnit = sUnits.find(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN);
						if (pUnit && sUnit) {
							const pParticle = spec.ids.length > 0 ? unitById.get(spec.ids[0]) : null;
							return {
								surface: word,
								category: "compound_noun",
								lexical: {
									text: stem,
									pos: "Compound Noun",
									components: [
										{ text: prefix, unit: pUnit, gloss: pUnit[DATA_SCHEMA.English] },
										{ text: suffix, unit: sUnit, missing: !sUnit, gloss: sUnit[DATA_SCHEMA.English] }
									]
								},
								grammar: [{
									text: spec.text,
									pos: "Particle",
									unit: pParticle,
									missing: !pParticle,
									gloss: pParticle ? pParticle[DATA_SCHEMA.English] : spec.desc
								}]
							};
						}
					}
				}
			}

			let stemUnit = validNounUnits.length > 0 ? validNounUnits[0] : null;
			let chosenParticleUnit = null;
			let disambigInfo = null;
			let stemDisambigInfo = null;

			// Disambiguate multi-candidate noun stem (e.g. 저 pronoun vs determiner in 저는)
			if (validNounUnits.length > 1) {
				const cleanPrev = prevWord ? prevWord.replace(/[^\w가-힣]+/g, '') : "";
				const dPrev = cleanPrev ? decomposeHangul(cleanPrev.slice(-1)) : null;
				const prevLooksAdnominal = cleanPrev && (
					cleanPrev.endsWith("는") || cleanPrev.endsWith("은") || cleanPrev.endsWith("한") ||
					(dPrev && (dPrev.final === 4 || dPrev.final === 8))
				);
				const evalStemContext = {
					tokenSurface: stem,
					attachedParticle: spec.text,
					isPrecededByAdnominalVerb: !!prevLooksAdnominal,
					prevWord,
					nextWord
				};
				const stemRes = disambiguateCandidates(validNounUnits, evalStemContext, index);
				if (stemRes) {
					stemUnit = stemRes.chosenUnit;
					stemDisambigInfo = {
						resolved: true,
						target: `${stemUnit[DATA_SCHEMA.Korean]} (${stemUnit[DATA_SCHEMA.PartofSpeech]} ID ${stemUnit[DATA_SCHEMA.Id]})`,
						rule: stemRes.rule
					};
				}
			}

			if (spec.ids.length === 1) {
				chosenParticleUnit = unitById.get(spec.ids[0]);
			} else if (spec.ids.length > 1) {
				const candidateParticleUnits = spec.ids.map(id => unitById.get(id)).filter(Boolean);
				const evalContext = { tokenSurface: word, attachedParticle: spec.text, nounStemUnit: stemUnit, clausePredicate: sentenceContext.clausePredicate, prevWord, nextWord };
				const res = disambiguateCandidates(candidateParticleUnits, evalContext, index);
				if (res) {
					chosenParticleUnit = res.chosenUnit;
					disambigInfo = {
						resolved: true,
						target: `${chosenParticleUnit[DATA_SCHEMA.Korean]} (ID ${chosenParticleUnit[DATA_SCHEMA.Id]})`,
						rule: res.rule,
						intentional_ambiguity: res.intentional_ambiguity
					};
				}
			}

			// No noun before the particle, but a conjugated verb (가서는, 먹고도): the particle marks the verb clause.
			if (!stemUnit) {
				const v = analyzeSingleToken(stem, prevWord, nextWord, sentenceContext, explicitIndex);
				if (v && v.category === K.CONJUGATED_VERB && v.lexical && v.lexical.unit) {
					return { ...v, surface: word, grammar: [...(v.grammar || []), { text: spec.text, pos: "Particle", unit: chosenParticleUnit, missing: !chosenParticleUnit, gloss: chosenParticleUnit ? chosenParticleUnit[DATA_SCHEMA.English] : spec.desc }] };
				}
			}
			const finalDisambig = disambigInfo || stemDisambigInfo;
			const grammarList = [];
			if (isPlural) grammarList.push({ text: "들", pos: "Plural Suffix", unit: unitById.get(550), missing: false, gloss: "plural suffix (ID 550)" });
			grammarList.push({ text: spec.text, pos: "Particle", unit: chosenParticleUnit, missing: !chosenParticleUnit, gloss: chosenParticleUnit ? chosenParticleUnit[DATA_SCHEMA.English] : spec.desc });

			return {
				surface: word,
				category: K.NOUN_PARTICLE,
				lexical: { text: stem, pos: stemUnit ? stemUnit[DATA_SCHEMA.PartofSpeech] : K.NOUN, unit: stemUnit, missing: !stemUnit, gloss: stemUnit ? stemUnit[DATA_SCHEMA.English] : "candidate noun (" + stem + ")" },
				grammar: grammarList,
				disambiguation: finalDisambig
			};
		}
	}

	// 7. Compound Noun Decomposition (e.g. 한국문화 -> 한국 + 문화, 새집 -> 새 + 집)
	for (let len = word.length - 1; len >= 1; len--) {
		const prefix = word.slice(0, len);
		const suffix = word.slice(len);
		if (vocabByKo.has(prefix) && vocabByKo.has(suffix)) {
			const pUnits = vocabByKo.get(prefix) || [];
			const sUnits = vocabByKo.get(suffix) || [];
			const pUnit = pUnits.find(u => (u[DATA_SCHEMA.PartofSpeech] === K.NOUN || u[DATA_SCHEMA.PartofSpeech] === K.DETERMINER) && u[DATA_SCHEMA.PartofSpeech] !== K.EXCLAMATION);
			const sUnit = sUnits.find(u => u[DATA_SCHEMA.PartofSpeech] === K.NOUN);
			if (pUnit && sUnit) {
				return {
					surface: word,
					category: "compound_noun",
					lexical: {
						text: word,
						pos: "Compound Noun",
						components: [
							{ text: prefix, unit: pUnit, gloss: pUnit[DATA_SCHEMA.English] },
							{ text: suffix, unit: sUnit, missing: !sUnit, gloss: sUnit[DATA_SCHEMA.English] }
						]
					},
					grammar: []
				};
			}
		}
	}

	// 7.9 Plain speech (반말): a plain form is its polite form without 요 (준비했네 = 준비했네요, 먹어야겠어 = 먹어야겠어요, 어디지 = 어디지요).
	// Read word + 요 once and swap each polite ending for its plain one where data has it (ANALYZER_PLAIN_FROM_POLITE: unit id -> unit id).
	const hcP = (typeof require !== 'undefined') ? require('../../data/hangul_constants.js').HANGUL_CONSTANTS : window.HANGUL_CONSTANTS;
	if (!sentenceContext.plainProbe && !word.endsWith(hcP.ANALYZER_POLITE_YO)) {
		const a = analyzeSingleToken(word + hcP.ANALYZER_POLITE_YO, prevWord, nextWord, { ...sentenceContext, plainProbe: true }, index);
		if (a && a.lexical && a.lexical.unit && !a.lexical.missing && a.category !== "unknown") {
			const grammar = (a.grammar || []).map(g => {
				const to = g.unit && hcP.ANALYZER_PLAIN_FROM_POLITE[g.unit[DATA_SCHEMA.Id]];
				const u = to !== undefined ? unitById.get(to) : null;
				return u ? { ...g, text: u[DATA_SCHEMA.Korean], unit: u, gloss: u[DATA_SCHEMA.English] } : g;
			});
			return { ...a, surface: word, grammar };
		}
		const imp = hcP.ANALYZER_PLAIN_IMPERATIVE;
		if (word.length > 1 && word.endsWith(imp.ending)) {
			const b = analyzeSingleToken(word.slice(0, -imp.ending.length) + hcP.ANALYZER_POLITE_YO, prevWord, nextWord, { ...sentenceContext, plainProbe: true }, index);
			const gi = b && b.lexical && b.lexical.unit && !b.lexical.missing ? (b.grammar || []).findIndex(g => g.unit && g.unit[DATA_SCHEMA.Id] === imp.from) : -1;
			const u = gi >= 0 ? unitById.get(imp.to) : null;
			if (u) {
				const grammar = b.grammar.slice();
				grammar[gi] = { ...grammar[gi], text: u[DATA_SCHEMA.Korean], unit: u, gloss: u[DATA_SCHEMA.English] };
				return { ...b, surface: word, grammar };
			}
		}
	}

	// 8. Unknown Token
	return {
		surface: word,
		category: "unknown",
		lexical: { text: word, pos: "Unknown", missing: true, gloss: "unrecognized vocabulary" },
		grammar: []
	};
}

if (typeof window !== 'undefined') {
	window.analyzeSingleToken = analyzeSingleToken;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = {
		analyzeSingleToken
	};
}
})();
