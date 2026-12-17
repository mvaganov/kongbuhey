/**
 * tools/unit_semantics.js (library): semantic argument-selection checks of language units, one rule set for three callers.
 *
 *   semanticIssues(unit, schema)    every problem with one unit, as data: [{ kind, severity, message, ... }]
 *   validateLanguageUnitSemanticSelection(unit, allUnits, schema, { strict, strictAmbiguity })
 *                                   per unit, before select.js writes it and in test/data_integrity_test.js: throws the first
 *                                   error (strict) or ambiguity (strictAmbiguity), logs the rest
 *   auditSemanticRules({ dataFile, silent })
 *                                   every verb of data.js, counted (`node select.js AUDIT`, schema_analysis.js)
 *
 * Kinds: filter (collocation_filter does not parse), ambiguity (one row conflates senses with conflicting selection
 * constraints), unregistered (a selection tag missing from ACTION_VERB_SPECS / DESCRIPTIVE_VERB_SPECS), starved (no
 * candidate argument at all), lowDiversity (fewer than 3; a SUPPRESS_SEMANTIC_DIVERSITY_WARNING tag silences it),
 * evalError (the candidate lookup itself threw: logged, never thrown).
 * `schema` is DATA_SCHEMA (name -> index) or a list of { name, index } columns (tools/data_file.js schemaColumns()).
 */
'use strict';

const path = require('path');
const { K } = require('../data/constants.js');
const {
	ACTION_VERB_SPECS,
	DESCRIPTIVE_VERB_SPECS,
	getNounCandidatesForVerb,
	getSubjectCandidatesForDescriptiveVerb,
	parseAndValidateCollocationFilter,
	hasTag
} = require('../korean/index.js');
const { loadData, schemaColumns, DATA_FILE_PATH } = require('./data_file.js');

const SPECS_FILE = 'data/verb_argument_specs.js';
const FILTER_FILE = 'korean/utils/filter_evaluator.js';
const MIN_CANDIDATES = 3;
const SELECTION_PREFIXES = ['transitive_', 'descriptive_', 'intransitive_', 'dative_'];
const ACTION_PREFIXES = ['transitive_', 'intransitive_', 'dative_'];
const isSelectionTag = (t, prefixes = SELECTION_PREFIXES) => prefixes.some(p => t.startsWith(p));
const SUPPRESS_DIVERSITY = new Set(['SUPPRESS_SEMANTIC_DIVERSITY_WARNING', 'SUPRESS_SEMANTIC_DIVERSITY_WARNING']);

/** Index of a column in either schema shape; -1 when absent. */
function columnIndex(schema, name) {
	if (Array.isArray(schema)) {
		const col = schema.find(c => c.name === name);
		return col ? col.index : -1;
	}
	return schema[name] !== undefined ? schema[name] : -1;
}

/** The fields the checks read, from a raw unit row. */
function unitFields(unit, schema = schemaColumns()) {
	const get = (name, fallback) => { const i = columnIndex(schema, name); return i >= 0 ? unit[i] : fallback; };
	const tagsVal = get('SemanticTags', []);
	let sd = get('SemanticData', undefined);
	if (sd === undefined) sd = get('SemanticVector', null);
	if (typeof sd === 'string') { try { sd = JSON.parse(sd); } catch (_) { sd = null; } }
	return {
		id: get('Id', '?'),
		ko: get('Korean', '?'),
		en: get('English', '') || '',
		dis: get('Disambiguation', '') || '',
		pos: get('PartofSpeech', K.NOUN),
		tags: tagsVal instanceof Set ? Array.from(tagsVal) : (Array.isArray(tagsVal) ? tagsVal : []),
		sd: sd || {},
		sdRaw: get('SemanticData', null)
	};
}

/** The selection tag or mechanism that restricts a verb's arguments (for messages). */
function getVerbSemanticConstraint(unit, schema = schemaColumns()) {
	if (!unit) return 'unknown';
	const { pos, tags, sd } = unitFields(unit, schema);
	const specs = pos === K.DESCRIPTIVE_VERB ? DESCRIPTIVE_VERB_SPECS : (pos === K.ACTION_VERB ? ACTION_VERB_SPECS : []);
	const spec = specs.find(s => tags.includes(s.tag));
	if (spec) return spec.tag;
	const anySelTag = tags.find(t => isSelectionTag(t));
	if (anySelTag) return anySelTag;
	if (sd.collocation_filter) return 'collocation_filter';
	if (sd.req && sd.req !== 'any') return `sv.req (${sd.req})`;
	return 'global fallback (object)';
}

/**
 * Whether a verb row conflates distinct senses whose selection constraints conflict (one row for weather and clothing
 * senses, say). Returns the reasons, or null.
 */
function detectUndifferentiatedHomonym(unit, schema = schemaColumns()) {
	if (!unit) return null;
	const { pos, en, dis, tags, sd } = unitFields(unit, schema);
	if (pos !== K.ACTION_VERB && pos !== K.DESCRIPTIVE_VERB) return null;

	const selTags = tags.filter(t => isSelectionTag(t));
	const issues = [];

	// 1. Cross-domain conflations in tags (declarative incompatibility matrix)
	const DOMAIN_DETECTORS = {
		weather: (t, s, v) => t.includes(K.WEATHER) || v.domain === K.WEATHER,
		wearable: (t, s, v) => t.includes(K.WEARABLE) || t.includes(K.CLOTHING) || t.includes('footwear') || t.includes('handwear') || v.domain === K.CLOTHING,
		food: (t, s, v) => t.includes(K.FOOD) || t.includes(K.DRINK) || t.includes('cooking') || v.domain === K.FOOD,
		transportation: (t, s, v) => t.includes(K.TRANSPORTATION) || t.includes(K.VEHICLE) || v.domain === K.TRANSPORTATION,
		sports: (t, s) => t.includes(K.SPORTS) || s.includes('transitive_sports'),
		instrument: (t, s) => t.includes('instrument') || t.includes('music') || s.includes('transitive_instrument'),
		postal: (t, s, v) => t.includes('postal') || v.domain === 'postal',
		theater: (t) => t.includes('theater') || t.includes('acting'),
		schedule: (t) => t.includes('schedule')
	};
	const INCOMPATIBLE_DOMAIN_PAIRS = [
		[K.WEATHER, K.WEARABLE, "'weather' + 'wearable/clothing'"],
		[K.WEATHER, K.FOOD, "'weather' + 'food/cooking'"],
		[K.WEATHER, K.TRANSPORTATION, "'weather' + 'transportation'"],
		[K.SPORTS, 'instrument', "'sports' + 'musical instrument'"],
		['postal', K.FOOD, "'postal' + 'food/cooking'"],
		['schedule', 'theater', "'schedule' + 'theater/acting'"]
	];
	for (const [domA, domB, label] of INCOMPATIBLE_DOMAIN_PAIRS) {
		if (DOMAIN_DETECTORS[domA](tags, selTags, sd) && DOMAIN_DETECTORS[domB](tags, selTags, sd)) {
			issues.push(`Contradictory domain tags conflated: ${label}`);
		}
	}

	// 2. Domain vs selection tag contradiction
	if (sd.domain === K.WEATHER && selTags.some(t => t.includes('handwear') || t.includes(K.CLOTHING) || t.includes('footwear') || t.includes('neckwear'))) {
		issues.push(`SemanticData domain '${sd.domain}' contradicts wearable selection tag: ${selTags.join(', ')}`);
	}
	if (sd.domain === K.CLOTHING && tags.includes(K.WEATHER)) {
		issues.push(`SemanticData domain '${sd.domain}' contradicts 'weather' tag`);
	}

	// 3. Mutually exclusive specific selection tags
	const specificTrans = selTags.filter(t =>
		t.includes('neckwear') || t.includes('handwear') || t.includes('footwear') ||
		t.includes('headwear') || t.includes('watch') || t.includes(K.SPORTS) ||
		t.includes('instrument')
	);
	if (specificTrans.length > 1) {
		const hasTwoIncompatible = (
			(specificTrans.includes('transitive_sports') && specificTrans.includes('transitive_instrument')) ||
			(specificTrans.some(t => t.includes('wear') || t.includes('watch')) && specificTrans.some(t => t.includes(K.SPORTS) || t.includes('instrument')))
		);
		if (hasTwoIncompatible) {
			issues.push(`Multiple mutually incompatible specific selection tags: ${specificTrans.join(' vs ')}`);
		}
	}

	// 4. Divergent senses in the definition where a specific constraint only applies to one sense
	const enLower = en.toLowerCase();
	const distinctParens = [...new Set(((en + ' ' + dis).match(/\(([^)]+)\)/g) || []).map(p => p.toLowerCase()))];
	if (distinctParens.length >= 2 && (specificTrans.length > 0 || sd.collocation_filter)) {
		const isCrossDomainParen = (
			(distinctParens.some(p => p.includes(K.WEATHER) || p.includes('rain') || p.includes('fog')) &&
				distinctParens.some(p => p.includes('cloth') || p.includes('ring') || p.includes('glove') || p.includes('bag') || p.includes('bedding'))) ||
			(distinctParens.some(p => p.includes('sport') || p.includes('tennis')) &&
				distinctParens.some(p => p.includes('piano') || p.includes('instrument')))
		);
		if (isCrossDomainParen) {
			issues.push(`Divergent domain senses in definition: ${distinctParens.join(' vs ')} with specific constraint`);
		}
	}
	for (const st of specificTrans) {
		if (st === 'transitive_handwear' && (enLower.includes('fog') || enLower.includes('trap'))) {
			issues.push(`Selection tag '${st}' applies only to handwear, but definition includes '${en}'`);
		}
		if (st === 'transitive_watch' && (enLower.includes('kick') || enLower.includes('cold') || enLower.includes('full'))) {
			issues.push(`Selection tag '${st}' applies only to watch, but definition includes '${en}'`);
		}
	}

	return issues.length > 0 ? issues : null;
}

/** Every semantic problem with one unit, in the order validation reports them. */
function semanticIssues(unit, schema = schemaColumns()) {
	if (!unit) return [];
	const { id, ko, pos, tags, sdRaw } = unitFields(unit, schema);
	const koIdx = columnIndex(schema, 'Korean');
	const issues = [];

	// 1. collocation_filter in SemanticData parses
	if (sdRaw) {
		try {
			const parsed = typeof sdRaw === 'string' ? JSON.parse(sdRaw) : sdRaw;
			if (parsed && parsed.collocation_filter) parseAndValidateCollocationFilter(parsed.collocation_filter, id);
		} catch (filterErr) {
			issues.push({
				kind: 'filter', severity: 'error',
				message: `[SEMANTIC FILTER ERROR] Unit '${ko}' (Id: ${id}) has invalid collocation_filter: ${filterErr.message}\n` +
					`-> Location: SemanticData column in data.js\n` +
					`-> Expected format: /*js:filter*/ (noun, hasTag) => ...\n` +
					`-> See parseAndValidateCollocationFilter in ${FILTER_FILE}.`
			});
		}
	}

	// 2. One row, several senses with conflicting constraints
	const ambiguity = detectUndifferentiatedHomonym(unit, schema);
	if (ambiguity) {
		issues.push({
			kind: 'ambiguity', severity: 'ambiguity', reasons: ambiguity,
			message: `[SEMANTIC AMBIGUITY WARNING] Verb '${ko}' (Id: ${id}) appears to combine multiple distinct senses with conflicting selection constraints:\n` +
				ambiguity.map(iss => `  * ${iss}`).join('\n') + '\n' +
				`-> RECOMMENDATION: A word with definitions implying distinct uses should have separate entries if any use requires distinct semantic tags (e.g. '이' has Id:237 [number], Id:361 [teeth], Id:1618 [determiner]).\n` +
				`-> Split '${ko}' into distinct entries with differentiated Disambiguations and targeted tags.\n`
		});
	}

	// 3. Verbs: registered selection tags, and enough candidate arguments
	const verb = pos === K.DESCRIPTIVE_VERB
		? { label: 'Descriptive Verb', specsName: 'DESCRIPTIVE_VERB_SPECS', specs: DESCRIPTIVE_VERB_SPECS, prefixes: ['descriptive_'],
			specShape: '{ tag: "<tag>", nounTag: "<targetNounTag>", fallbackTag: "<optionalFallback>" }',
			argument: 'subject', candidates: getSubjectCandidatesForDescriptiveVerb }
		: pos === K.ACTION_VERB
			? { label: 'Action Verb', specsName: 'ACTION_VERB_SPECS', specs: ACTION_VERB_SPECS, prefixes: ACTION_PREFIXES,
				specShape: '{ tag: "<tag>", nounTag: "<targetNounTag>", particle: K.OBJECT | K.LOCATION | K.DATIVE }',
				argument: 'noun', candidates: getNounCandidatesForVerb }
			: null;
	if (!verb) return issues;

	const registered = new Set(verb.specs.map(s => s.tag));
	for (const tag of tags) {
		if (!isSelectionTag(tag, verb.prefixes) || registered.has(tag)) continue;
		issues.push({
			kind: 'unregistered', severity: 'error', tag, expectedIn: verb.specsName,
			message: `[SEMANTIC SELECTION RULE ERROR] ${verb.label} '${ko}' (Id: ${id}) has unrecognized selection tag '${tag}'.\n` +
				`-> This tag is NOT registered in ${verb.specsName} (${SPECS_FILE}).\n` +
				`-> To give '${tag}' argument selection rules, add it there: ${verb.specShape.replace('<tag>', tag)}`
		});
	}

	// Pure intransitives take no object, so they have no candidate pool to check
	if (pos === K.ACTION_VERB && (hasTag(unit, K.INTRANSITIVE_GENERAL) || hasTag(unit, 'intransitive_food'))) return issues;

	let cands;
	try {
		cands = verb.candidates(unit);
	} catch (candErr) {
		issues.push({ kind: 'evalError', severity: 'log', message: `[SEMANTIC EVALUATION ERROR] Failed to resolve ${verb.argument} candidates for '${ko}' (Id: ${id}): ${candErr.message}` });
		return issues;
	}
	const constraint = getVerbSemanticConstraint(unit, schema);
	const where = `${verb.specsName} in ${SPECS_FILE}${pos === K.ACTION_VERB ? ', or the collocation_filter in data.js' : ''}`;
	if (cands.length === 0) {
		issues.push({
			kind: 'starved', severity: 'error', constraint,
			message: `[SEMANTIC STARVATION ERROR] ${verb.label} '${ko}' (Id: ${id}) has ZERO valid candidate ${verb.argument}s under constraint '${constraint}'!\n` +
				`-> Sentence generation with this verb will be impossible or blocked.\n` +
				`-> Check its nounTag in ${where}, or add matching nouns in data.js.`
		});
	} else if (cands.length < MIN_CANDIDATES && !tags.some(t => SUPPRESS_DIVERSITY.has(String(t).toUpperCase()))) {
		const names = cands.map(c => koIdx >= 0 ? c[koIdx] : c[1]);
		issues.push({
			kind: 'lowDiversity', severity: 'warning', constraint, candidates: names,
			message: `[SEMANTIC DIVERSITY WARNING] ${verb.label} '${ko}' (Id: ${id}) has only ${cands.length} valid candidate ${verb.argument}(s) (${names.join(', ')}) under constraint '${constraint}'.\n` +
				`-> Expected at least ${MIN_CANDIDATES} candidates to ensure diverse sentence generation.\n` +
				`-> Check ${where}, or add matching nouns in data.js.`
		});
	}
	return issues;
}

/**
 * Validates one unit: with options.strict the first error throws, with options.strictAmbiguity an ambiguity throws;
 * everything else is logged. `allUnits` is unused (kept for the callers' signature).
 */
function validateLanguageUnitSemanticSelection(unit, allUnits, schema = schemaColumns(), options = {}) {
	for (const issue of semanticIssues(unit, schema)) {
		if (issue.severity === 'error' && options.strict) throw new Error(issue.message);
		if (issue.severity === 'ambiguity' && options.strictAmbiguity) throw new Error(issue.message);
		if (issue.severity === 'warning' || issue.severity === 'ambiguity') console.warn(`\n${issue.message}`);
		else console.error(`\n${issue.message}\n`);
	}
}

/** Every verb of data.js (or options.dataFile) checked and counted. */
function auditSemanticRules(options = {}) {
	const silent = !!options.silent;
	const dataPath = options.dataFile || DATA_FILE_PATH;
	const { KR_EN_languageUnits, DATA_SCHEMA } = loadData(dataPath);
	if (!silent) {
		console.log(`\n======================================================`);
		console.log(` AUDITING SEMANTIC SELECTION RULES & CANDIDATE POOLS  `);
		console.log(` Dataset: ${path.basename(dataPath)} (${KR_EN_languageUnits.length} units)`);
		console.log(`======================================================\n`);
	}

	let verbCount = 0, starvedCount = 0, lowDiversityCount = 0, ambiguousCount = 0;
	const unregisteredList = [];
	const starvedList = [];
	const say = (fn, text) => { if (!silent) console[fn](text); };

	for (const unit of KR_EN_languageUnits) {
		if (!unit) continue;
		const pos = unit[DATA_SCHEMA.PartofSpeech];
		if (pos !== K.DESCRIPTIVE_VERB && pos !== K.ACTION_VERB) continue;
		verbCount++;
		const id = unit[DATA_SCHEMA.Id], ko = unit[DATA_SCHEMA.Korean];
		const label = `${pos === K.DESCRIPTIVE_VERB ? 'Descriptive' : 'Action'} Verb '${ko}' (Id: ${id})`;
		for (const issue of semanticIssues(unit, DATA_SCHEMA)) {
			if (issue.kind === 'ambiguity') {
				ambiguousCount++;
				say('warn', `[AMBIGUOUS HOMONYM] ${pos} '${ko}' (Id: ${id}): ${issue.reasons.join('; ')}`);
			} else if (issue.kind === 'unregistered') {
				unregisteredList.push({ pos, korean: ko, id, tag: issue.tag, expectedIn: issue.expectedIn });
				say('warn', `[UNREGISTERED TAG] ${label}: tag '${issue.tag}' not in ${issue.expectedIn} (${SPECS_FILE})`);
			} else if (issue.kind === 'starved') {
				starvedCount++;
				starvedList.push({ pos, korean: ko, id, constraint: issue.constraint });
				say('error', `[STARVATION] ${label} has 0 candidates under constraint '${issue.constraint}'!`);
			} else if (issue.kind === 'lowDiversity') {
				lowDiversityCount++;
				say('warn', `[LOW DIVERSITY] ${label} has only ${issue.candidates.length} candidate(s): ${issue.candidates.join(', ')} under constraint '${issue.constraint}'`);
			} else {
				say('error', issue.message);
			}
		}
	}

	if (!silent) {
		console.log(`\n------------------------------------------------------`);
		console.log(`Audited ${verbCount} verbs in ${path.basename(dataPath)}:`);
		console.log(`  Unregistered selection tags : ${unregisteredList.length}`);
		console.log(`  Starved verbs (0 candidates): ${starvedCount}`);
		console.log(`  Low diversity (<${MIN_CANDIDATES} candidates): ${lowDiversityCount}`);
		console.log(`  Ambiguous homonym conflations: ${ambiguousCount}`);
		console.log(`======================================================\n`);
	}

	return {
		totalVerbs: verbCount,
		unregisteredTags: unregisteredList.length,
		unregisteredList,
		starvedVerbs: starvedCount,
		starvedList,
		lowDiversityVerbs: lowDiversityCount,
		ambiguousHomonyms: ambiguousCount,
		format: 'text'
	};
}

module.exports = {
	semanticIssues,
	validateLanguageUnitSemanticSelection,
	auditSemanticRules,
	detectUndifferentiatedHomonym,
	getVerbSemanticConstraint
};
