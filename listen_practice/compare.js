/**
 * listen_practice/compare.js - grade a dictation attempt against the transcript, syllable by syllable.
 * Browser global ListenCompare, or require() in Node (test/listen_compare_test.js).
 *
 * Spaces and punctuation are ignored for grading (Korean spacing is a separate skill; the transcript's commas are not heard).
 * The alignment is a weighted edit distance over Hangul syllables (and any letters/digits): a substitution by a syllable
 * that differs in one jamo (됐/됬, 같/갔) costs less and is shown as "near" instead of wrong.
 */
(function (root) {
	'use strict';

	const SYL_FIRST = 0xAC00, SYL_LAST = 0xD7A3;
	const isSyllable = c => { const n = c.codePointAt(0); return n >= SYL_FIRST && n <= SYL_LAST; };
	// Graded characters: Hangul syllables and jamo, letters, digits. Everything else (spaces, punctuation, quotes) is skipped.
	const GRADED = /[\p{L}\p{N}]/u;

	/** [initial, vowel, final] indices of a Hangul syllable, or null. */
	function jamo(c) {
		if (!isSyllable(c)) return null;
		const n = c.codePointAt(0) - SYL_FIRST;
		return [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28];
	}

	/** Number of jamo slots (initial, vowel, final) in which two syllables differ; 3 for anything that is not two syllables. */
	function jamoDistance(a, b) {
		if (a === b) return 0;
		const ja = jamo(a), jb = jamo(b);
		if (!ja || !jb) return 3;
		return (ja[0] !== jb[0]) + (ja[1] !== jb[1]) + (ja[2] !== jb[2]);
	}

	/** The graded characters of s, each with its index in s. */
	function graded(s) {
		const out = [];
		const chars = Array.from(String(s || '').normalize('NFC'));
		chars.forEach((c, i) => { if (GRADED.test(c)) out.push({ c: c.toLowerCase(), i }); });
		return { chars, list: out };
	}

	const COST_INS = 1, COST_DEL = 1, COST_NEAR = 0.5, COST_SUB = 1.5;   // SUB < INS+DEL keeps a wrong syllable aligned to its slot
	const subCost = (a, b) => (a === b ? 0 : jamoDistance(a, b) === 1 ? COST_NEAR : COST_SUB);

	/**
	 * compare(expected, typed) -> {
	 *   expected: [{ ch, cls }]   every character of the transcript; cls 'ok' | 'near' | 'miss' | 'wrong' | '' (not graded)
	 *   typed:    [{ ch, cls }]   every character typed; cls 'ok' | 'near' | 'extra' | 'wrong' | ''
	 *   score:    0..1            share of transcript syllables heard right (near counts half), minus extras
	 *   counts:   { ok, near, wrong, miss, extra, total }
	 * }
	 */
	function compare(expected, typed) {
		const E = graded(expected), T = graded(typed);
		const a = E.list, b = T.list, n = a.length, m = b.length;
		// dp[i][j]: cost of aligning a[0..i) with b[0..j)
		const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
		for (let i = 1; i <= n; i++) dp[i][0] = i * COST_DEL;
		for (let j = 1; j <= m; j++) dp[0][j] = j * COST_INS;
		for (let i = 1; i <= n; i++) {
			for (let j = 1; j <= m; j++) {
				dp[i][j] = Math.min(dp[i - 1][j - 1] + subCost(a[i - 1].c, b[j - 1].c), dp[i - 1][j] + COST_DEL, dp[i][j - 1] + COST_INS);
			}
		}
		const eCls = new Array(E.chars.length).fill(''), tCls = new Array(T.chars.length).fill('');
		const counts = { ok: 0, near: 0, wrong: 0, miss: 0, extra: 0, total: n };
		let i = n, j = m;
		while (i > 0 || j > 0) {
			if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + subCost(a[i - 1].c, b[j - 1].c)) {
				const sc = subCost(a[i - 1].c, b[j - 1].c);
				const cls = sc === 0 ? 'ok' : sc === COST_NEAR ? 'near' : 'wrong';
				eCls[a[i - 1].i] = cls; tCls[b[j - 1].i] = cls; counts[cls]++;
				i--; j--;
			} else if (i > 0 && dp[i][j] === dp[i - 1][j] + COST_DEL) {
				eCls[a[i - 1].i] = 'miss'; counts.miss++; i--;
			} else {
				tCls[b[j - 1].i] = 'extra'; counts.extra++; j--;
			}
		}
		const score = n === 0 ? 0 : Math.max(0, (counts.ok + counts.near / 2 - counts.extra / 2) / n);
		return {
			expected: E.chars.map((ch, k) => ({ ch, cls: eCls[k] })),
			typed: T.chars.map((ch, k) => ({ ch, cls: tCls[k] })),
			score, counts
		};
	}

	const api = { compare, jamo, jamoDistance };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.ListenCompare = api;
})(typeof window !== 'undefined' ? window : this);
