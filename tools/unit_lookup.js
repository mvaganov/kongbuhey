/**
 * tools/unit_lookup.js (library): find language units by headword text, so `--locate` in select.js and verify_sentences_cli.js
 * accepts grammar as written anywhere ("-(으)ㄹ 수 있다", "~아/어서", "-아요") and not only exact Korean headwords.
 *
 * Matching ignores the ~ / - markers, spaces and a trailing parenthesized note ("-아/어 (informal intimate)"), and tries
 * each "/"-separated alternative of a headword ("~아요 / ~어요 / ~해요" matches "-어요"). Exact matches win; with none,
 * headwords containing the query are returned (so "수 있다" finds ~(으)ㄹ 수 있다 and its relatives).
 */
'use strict';

/** Headword or query text reduced to its letters: markers, spaces and a trailing "(note)" dropped. */
function normalizeHeadword(t) {
	return String(t || '').replace(/\s*\([^)]*[a-zA-Z][^)]*\)\s*$/, '').replace(/[~\-\s]/g, '');
}

/** Ids of units whose Korean headword matches `query` (see the header). `korean` reads a unit's headword. */
function findUnitsByText(units, query, korean = u => u[1]) {
	const q = normalizeHeadword(query);
	if (!q) return [];
	const exact = [], partial = [];
	for (const u of units) {
		if (!u) continue;
		const ko = String(korean(u) || '');
		const whole = normalizeHeadword(ko), parts = ko.split('/').map(normalizeHeadword);
		if (whole === q || parts.includes(q)) exact.push(u[0]);
		else if (whole.includes(q)) partial.push(u[0]);
	}
	return exact.length ? exact : partial;
}

/** A --locate argument that is an option (--find, -v), not grammar text such as "-(으)ㄹ 수 있다" or "-아요". */
const isOptionArg = a => /^--?[A-Za-z]/.test(String(a));

module.exports = { normalizeHeadword, findUnitsByText, isOptionArg };
