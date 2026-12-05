(function() {
const { HANGUL_CONSTANTS: HC } = (typeof require !== 'undefined') ? require('../../data/hangul_constants.js') : window;
// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('../../data/constants.js') : (typeof window !== 'undefined' ? window : {});

/**
 * Automated Linguistic Validator for Korean Sentence Generation
 *
 * Automates the discovery of grammatical, semantic, and AST provenance
 * inconsistencies across generated Korean sentences:
 *
 * 1. VALENCY_TRANSITIVITY_MISMATCH: Accusative particle -(을/를) with intransitive/passive/weather predicates.
 * 2. REDUNDANT_DOUBLE_OBJECT: Predicates that already incorporate a noun object taking an external accusative noun.
 * 3. INANIMATE_AGENT_MISMATCH: Inanimate/abstract nouns acting as agentive subjects of volitional human verbs.
 * 4. CLASSIFIER_DOMAIN_MISMATCH: Numeral classifiers paired with incompatible noun semantic domains.
 * 5. AST_PROVENANCE_DESYNC: Desync between realized Korean surface text, eojeols, morpheme segments, or unit IDs.
 * 6. UNRESOLVED_MARKERS: Unresolved template placeholders, particle alternations, or irregular conjugation tags.
 *
 * Platform: Node.js & Browser (Vanilla JS, zero external dependencies).
 */

let dataModule;
if (typeof require !== 'undefined') {
	try {
		dataModule = require('../../data/data.js');
	} catch (e) {
		dataModule = typeof window !== 'undefined' ? window : {};
	}
} else {
	dataModule = typeof window !== 'undefined' ? window : {};
}

const state = (typeof require !== 'undefined' ? require('../state.js') : window);
const {
	DATA_SCHEMA,
	hasTag,
	parseSemanticData
} = (typeof require !== 'undefined' ? require('../core/primitives.js') : window);

// Numeral classifier category rules
const CLASSIFIER_DOMAIN_RULES = {
	"명": { allowedTags: [K.PERSON, "human", K.FAMILY, K.PROFESSION, "job", "honorific_person", "kinship_plain"], name: "people" },
	"분": { allowedTags: [K.PERSON, "human", K.FAMILY, K.PROFESSION, "elder", K.ELDER_NOUN, "honorific_person"], name: "honored people" },
	"마리": { allowedTags: ["animal", "pet", "fish", "bird", "insect"], name: "animals" },
	"권": { allowedTags: ["book", "publication", "paper", "document"], name: "books/publications" },
	"잔": { allowedTags: [K.DRINK, "beverage", "liquid"], name: "beverages" },
	"병": { allowedTags: [K.DRINK, "beverage", "liquid", "bottle"], name: "bottles" },
	"송이": { allowedTags: ["flower", "plant", "fruit"], name: "flowers/bunches" },
	"대": { allowedTags: [K.VEHICLE, "electronics", "machine", "appliance", "car"], name: "vehicles/machines" },
	"벌": { allowedTags: [K.CLOTHING, "clothes"], name: "clothing items" },
	"켤레": { allowedTags: ["footwear", "shoes", "socks", "gloves"], name: "footwear pairs" },
	"쪽": { allowedTags: ["book", "paper", "document", "publication"], name: "pages/paper items" }
};

// Patterns representing unresolved generation syntax or morphology bugs
const UNRESOLVED_PATTERNS = HC.VALIDATOR_UNRESOLVED_PATTERNS;

/**
 * Validates a realization against a SentenceAST.
 *
 * @param {Object} ast - SentenceAST (schema: header comment of sentence_ast.js)
 * @param {Object} realized - Object returned by realizeKoreanFromAST(ast)
 * @returns {{ valid: boolean, errors: Array<{code: string, message: string}>, warnings: Array<{code: string, message: string}> }}
 */
function validateSentenceAST(ast, realized) {
	const errors = [];
	const warnings = [];

	if (!realized || typeof realized.ko !== "string") {
		errors.push({ code: "NULL_REALIZATION", message: "Sentence realization is null or missing 'ko' string." });
		return { valid: false, errors, warnings };
	}

	const ko = realized.ko;
	const koClean = ko.replace(/[.?!~]+$/, "").trim();

	// 1. Unresolved markers
	for (const up of UNRESOLVED_PATTERNS) {
		if (up.pattern.test(ko)) {
			errors.push({ code: up.code, message: `${up.message} in: "${ko}"` });
		}
	}

	// 2. AST Provenance Desync (Surface vs Eojeols vs Segments)
	const eojeols = realized.eojeols || [];
	const eojeolJoined = eojeols.map(e => e.surfaceKo).join(" ").trim();

	if (eojeolJoined && koClean && eojeolJoined !== koClean) {
		errors.push({
			code: "AST_PROVENANCE_DESYNC",
			message: `Eojeol surface text mismatch: "${eojeolJoined}" !== "${koClean}"`
		});
	}

	eojeols.forEach((ej, idx) => {
		const segs = ej.segments || [];
		if (segs.length > 0) {
			const segJoined = segs.map(s => s.textKo || s.text || "").join("");
			const cleanEjSurface = (ej.surfaceKo || "").replace(/[,.?!]+$/, "");
			const cleanSegJoined = segJoined.replace(/[,.?!]+$/, "");
			if (cleanSegJoined !== cleanEjSurface) {
				errors.push({
					code: "SEGMENT_RECONSTRUCTION_MISMATCH",
					message: `Eojeol [${idx}] segments "${segJoined}" !== surface "${ej.surfaceKo}"`
				});
			}
		}
	});

	// Check unit provenance
	if (Array.isArray(realized.unitsUsed)) {
		const usedIdSet = new Set(realized.unitsUsed.map(u => u.unitId));
		eojeols.forEach(ej => {
			for (const id of (ej.unitIds || [])) {
				if (typeof id === "number" && !usedIdSet.has(id)) {
					warnings.push({
						code: "MISSING_UNIT_IN_PROVENANCE",
						message: `Unit ID ${id} present in eojeol '${ej.surfaceKo}' but omitted from unitsUsed array.`
					});
				}
			}
		});
	}

	// 3. Clause-level Syntactic & Semantic Checks
	const clauses = (ast && Array.isArray(ast.clauses)) ? ast.clauses : [];
	for (const clause of clauses) {
		const constituents = clause.constituents || [];
		const pred = clause.predicate || {};
		const verbUnit = pred.verbUnit || null;
		const verbKo = verbUnit ? (verbUnit[DATA_SCHEMA.Korean] || "") : "";
		const predType = pred.predType || (verbUnit && verbUnit[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB ? K.DESCRIPTIVE : K.ACTION);

		// Find constituents by role
		let subjCon = null;
		let objCon = null;
		let numCon = null;
		let advCon = null;

		for (const con of constituents) {
			if (con.role === K.SUBJECT || con.role === K.TOPIC) subjCon = con;
			if (con.role === K.OBJECT || con.particleType === K.OBJECT || con.particleType === "accusative") objCon = con;
			if (con.numeralUnit || con.classifierUnit) numCon = con;
			if (con.role === K.ADVERB || con.particleType === K.ADVERB) advCon = con;
		}

		// A. VALENCY_TRANSITIVITY_MISMATCH
		if (objCon) {
			const objUnit = objCon.nounUnit || objCon.unit;
			const objKo = objUnit ? objUnit[DATA_SCHEMA.Korean] : "";

			// Check if the clause has an embedded adnominal modifier verb that governs this direct object
			const hasGoverningAdnominalVerb = constituents.some(c =>
				(c.role === K.ADNOMINAL_MODIFIER || c.category === K.ADNOMINAL_MODIFIER || (c.inflection && c.inflection.stemForm === "adnominal")) &&
				c.unit && (c.unit[DATA_SCHEMA.PartofSpeech] === K.ACTION_VERB || hasTag(c.unit, "transitive", K.TRANSITIVE_GENERAL))
			);

			if (predType === K.DESCRIPTIVE && !hasGoverningAdnominalVerb) {
				errors.push({
					code: "VALENCY_TRANSITIVITY_MISMATCH",
					message: `Descriptive verb '${verbKo}' cannot take accusative direct object '${objKo}' in: "${ko}"`
				});
			} else if (verbKo && !hasGoverningAdnominalVerb) {
				const COGNATE_MOTION_ACTIVITIES = new Set(["여행", "등산", "소풍", "유학", "출장", "산책", "쇼핑", "낚시"]);
				const isCognateAccusative =
					((verbKo === "자다" || verbKo === "주무시다") && objKo === "잠") ||
					(verbKo === "꾸다" && objKo === "꿈") ||
					(verbKo === "추다" && objKo === "춤") ||
					((verbKo === "가다" || verbKo === "오다" || verbKo === "다니다") && (COGNATE_MOTION_ACTIVITIES.has(objKo) || hasTag(objUnit, "motion_activity")));
				const hasTransitiveTag = verbUnit && (
					hasTag(verbUnit, "transitive", K.TRANSITIVE_GENERAL) ||
					verbKo === "보이다" ||
					Array.from(verbUnit[DATA_SCHEMA.SemanticTags] || []).some(t => typeof t === "string" && t.startsWith("transitive"))
				);
				const isIntrans = verbUnit && !hasTransitiveTag && hasTag(
					verbUnit,
					K.INTRANSITIVE,
					K.INTRANSITIVE_GENERAL,
					K.INTRANSITIVE_MOTION,
					K.INTRANSITIVE_PLACE,
					"intransitive_person",
					"intransitive_state",
					"passive",
					K.WEATHER
				);
				if (isIntrans && !isCognateAccusative) {
					errors.push({
						code: "VALENCY_TRANSITIVITY_MISMATCH",
						message: `Intransitive verb '${verbKo}' cannot take accusative direct object '${objKo}' in: "${ko}"`
					});
				}
			}
		}

		// B. REDUNDANT_DOUBLE_OBJECT
		if (objCon && verbKo && verbKo.includes(" ")) {
			// e.g. "문자메시지를 받다", "샤워를 하다", "약속을 지키다", "자전거를 타다"
			if (verbKo.includes("을 ") || verbKo.includes("를 ")) {
				errors.push({
					code: "REDUNDANT_DOUBLE_OBJECT",
					message: `Multi-word verb '${verbKo}' already contains an incorporated object, invalidating external object in: "${ko}"`
				});
			}
		}

		// C. INANIMATE_AGENT_MISMATCH
		if (subjCon && verbKo) {
			const subjUnit = subjCon.nounUnit || subjCon.unit;
			if (subjUnit) {
				const subjKo = subjUnit[DATA_SCHEMA.Korean] || "";
				const isStrictHumanVerb = hasTag(verbUnit, "volitional_human");
				const isAnimate = hasTag(subjUnit, K.PERSON, K.FAMILY, "pronoun_1st", "pronoun_2nd", "pronoun_3rd", "animal");
				const INANIMATE_AGENT_NOUNS = new Set(["신분증", "경제학", "의자", "공항버스", "수업", "회의", "가구"]);
				const isInanimate = !isAnimate && (
					hasTag(subjUnit, "inanimate", K.ABSTRACT, K.ACADEMIC, K.CONCEPT, K.FACILITY)
					|| INANIMATE_AGENT_NOUNS.has(subjKo)
				);

				if (isStrictHumanVerb && isInanimate) {
					warnings.push({
						code: "INANIMATE_AGENT_MISMATCH",
						message: `Inanimate noun '${subjKo}' is improbable agent for volitional verb '${verbKo}' in: "${ko}"`
					});
				}
			}
		}

		// D. DESCRIPTIVE_VERB_HUMAN_SUBJECT_MISMATCH
		if (subjCon && verbUnit && predType === K.DESCRIPTIVE) {
			const subjUnit = subjCon.nounUnit || subjCon.unit;
			if (subjUnit) {
				const subjKo = subjUnit[DATA_SCHEMA.Korean] || "";
				const isPerson = hasTag(subjUnit, K.PERSON, K.FAMILY, "pronoun_1st", "pronoun_2nd", "pronoun_3rd");
				const isWeatherOrTaste = hasTag(verbUnit, K.WEATHER, "taste", "descriptive_weather", "descriptive_taste", "sensory_weather_taste");
				if (isPerson && isWeatherOrTaste) {
					errors.push({
						code: "DESCRIPTIVE_VERB_SUBJECT_COLLOCATION_MISMATCH",
						message: `Weather/taste adjective '${verbKo}' cannot take human subject '${subjKo}' in: "${ko}"`
					});
				}
			}
		}

		// D. CLASSIFIER_DOMAIN_MISMATCH
		if (numCon && numCon.classifierUnit && numCon.nounUnit) {
			const cKo = numCon.classifierUnit[DATA_SCHEMA.Korean];
			const nUnit = numCon.nounUnit;
			const nKo = nUnit[DATA_SCHEMA.Korean];
			const rule = CLASSIFIER_DOMAIN_RULES[cKo];

			if (rule) {
				const hasAllowedTag = rule.allowedTags.some(t => hasTag(nUnit, t));
				if (!hasAllowedTag) {
					warnings.push({
						code: "CLASSIFIER_DOMAIN_MISMATCH",
						message: `Classifier '${cKo}' (${rule.name}) is incompatible with noun '${nKo}' in: "${ko}"`
					});
				}
			}
		}

		// E. DEGREE_ADVERB_ACTION_VERB_MISMATCH
		if (advCon && predType === K.ACTION && verbKo) {
			const advUnit = advCon.unit || advCon.nounUnit;
			const advKo = advUnit ? advUnit[DATA_SCHEMA.Korean] : "";
			const isDegreeAdv = hasTag(advUnit, "degree_pure");
			const hasGoverningAdnominalDV = constituents.some(c =>
				(c.role === K.ADNOMINAL_MODIFIER || c.category === K.ADNOMINAL_MODIFIER || (c.inflection && c.inflection.stemForm === "adnominal")) &&
				c.unit && (c.unit[DATA_SCHEMA.PartofSpeech] === K.DESCRIPTIVE_VERB || hasTag(c.unit, K.GRADABLE))
			);
			const isScalableVerb = Boolean(pred.shownFeeling) || hasTag(verbUnit, "scalable", "scalable_duration", "scalable_emotion", "scalable_quantity") ||   // -아/어하다 keeps the adjective's degree (너무 피곤해해요)
				(verbKo === "되다" && advKo === "얼마나") ||
				verbKo.endsWith("나빠하다") || verbKo.endsWith("좋아하다") || verbKo.endsWith("싫어하다") || verbKo.endsWith("슬퍼하다") || verbKo.endsWith("기뻐하다") || verbKo.endsWith("부러워하다") ||
				hasGoverningAdnominalDV;
			if (isDegreeAdv && !isScalableVerb) {
				errors.push({
					code: "DEGREE_ADVERB_ACTION_VERB_MISMATCH",
					message: `Degree adverb '${advKo}' cannot modify discrete action verb '${verbKo}' in: "${ko}"`
				});
			}
		}

		// F. QUESTION_WORD_DECLARATIVE_MISMATCH
		if (advCon) {
			const advUnit = advCon.unit || advCon.nounUnit;
			const advKo = advUnit ? advUnit[DATA_SCHEMA.Korean] : "";
			const isWhQuestionAdverb = hasTag(advUnit, K.QUESTION_WORD, K.INTERROGATIVE) && !hasTag(advUnit, K.MANNER, K.ADVERB_MANNER);
			if (isWhQuestionAdverb) {
				const isRootDeclarative = (ast.speechAct === K.DECLARATIVE || !ast.speechAct) && clauses.length === 1;
				const endsWithPeriod = /[.]$/.test(ko.trim());
				const isEmbeddedIndirect = /(?:몰라|모르|알아|알다|알려|는지|은지|을지|ㄹ지|으면|면)/.test(ko);
				if ((isRootDeclarative || endsWithPeriod) && !isEmbeddedIndirect) {
					errors.push({
						code: "QUESTION_WORD_DECLARATIVE_MISMATCH",
						message: `Question adverb '${advKo}' in root clause requires interrogative speechAct ('?') but realized as declarative in: "${ko}"`
					});
				}
			}
		}
	}

	return {
		valid: errors.length === 0,
		errors,
		warnings
	};
}

/**
 * Validates a plain Korean sentence string without AST context.
 *
 * @param {string} ko - Realized surface Korean string
 * @param {Object} [context={}] - Contextual hint
 * @returns {{ valid: boolean, errors: Array<{code: string, message: string}>, warnings: Array<{code: string, message: string}> }}
 */
function validateSentenceString(ko, context = {}) {
	const errors = [];
	const warnings = [];
	if (!ko || typeof ko !== "string") {
		return { valid: false, errors: [{ code: "EMPTY_STRING", message: "Input is empty or not a string" }], warnings };
	}

	// 1. Unresolved markers
	for (const up of UNRESOLVED_PATTERNS) {
		if (up.pattern.test(ko)) {
			errors.push({ code: up.code, message: `${up.message} in: "${ko}"` });
		}
	}

	// 1b. Time word vs tense: a future time word with a past main verb (내일 ... 다녔어요) or a past one with a future verb.
	const morph = (typeof require !== 'undefined') ? require('../core/morphology.js') : (typeof window !== 'undefined' ? window : {});
	if (typeof morph.validateTemporalConcord === 'function') {
		const tc = morph.validateTemporalConcord(ko);
		if (tc && !tc.valid) for (const msg of tc.errors) errors.push({ code: "TEMPORAL_CONCORD_MISMATCH", message: msg });
	}

	// 2. Double negation anomaly
	if (/(?:^|\s)안\s+안(?:\s|$|[.,?!])|(?:^|\s)못\s+못(?:\s|$|[.,?!])/.test(ko)) {
		errors.push({ code: "REDUNDANT_DOUBLE_NEGATION", message: `Duplicate negation particles detected in: "${ko}"` });
	}

	// 3. Spurious "니까 오세요" clausal corruption
	if (/니까\s+오세요/.test(ko)) {
		errors.push({ code: "CORRUPTED_CLAUSAL_GREETING", message: `Corrupted greeting '니까 오세요' detected in: "${ko}"` });
	}

	// 4. Question word in declarative root sentence
	if (/(?:^|\s)(?:얼마나|왜|어떻게)\s/.test(ko) && /[.]$/.test(ko.trim())) {
		if (!/(?:는지|은지|ㄴ지|는지도|ㄹ지|을지|몰라|모르|알아|알다|알려)/.test(ko)) {
			errors.push({
				code: "QUESTION_WORD_DECLARATIVE_MISMATCH",
				message: `Question word in sentence ending with declarative period '.' without embedded interrogative connective: "${ko}"`
			});
		}
	}

	return {
		valid: errors.length === 0,
		errors,
		warnings
	};
}

const sentenceValidatorExports = {
	validateSentenceAST,
	validateSentenceString,
	CLASSIFIER_DOMAIN_RULES,
	UNRESOLVED_PATTERNS
};

if (typeof window !== 'undefined') {
	window.SentenceValidator = sentenceValidatorExports;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = sentenceValidatorExports;
}
})();
