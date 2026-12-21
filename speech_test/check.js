/**
 * speech_test/check.js - how far a spoken attempt (speech recognition text) got through the expected line.
 * Browser global SpeechCheck, or require() in Node (test/speech_test_test.js).
 *
 * Grading reuses listen_practice/compare.js (syllables, spaces and punctuation ignored, one-jamo-off = "near"), so speech is
 * judged like dictation. Speech differs in two ways:
 * - Everything heard for a line is graded together: saying it in pieces, or starting over, still finishes the line (the
 *   restarted part shows as "extra" in the heard text but does not count against the line).
 * - Words (space-separated chunks of the line) are said in order: `said` is how many words from the start are all right.
 *   The next word after them is the one to hint.
 * A line is done when every syllable of it was heard right ("near" is not enough: it is usually a different word).
 */
(function (root) {
	'use strict';
	const Compare = typeof module !== 'undefined' && module.exports ? require('../listen_practice/compare.js') : root.ListenCompare;

	/**
	 * progress(expected, heard) -> {
	 *   expected: [{ ch, cls }]   every character of the line; cls 'ok' | 'near' | 'wrong' | 'miss' | '' (not graded)
	 *   heard:    [{ ch, cls }]   every character heard; cls 'ok' | 'near' | 'wrong' | 'extra' | ''
	 *   words:    [{ text, start, end }]   the line's words, character ranges in `expected`
	 *   said:     number of words from the start that were heard right
	 *   done:     every syllable heard right
	 *   score:    0..1, share of syllables heard right (near counts half); extras are not counted
	 * }
	 */
	function progress(expected, heard) {
		const r = Compare.compare(expected, heard || '');
		const chars = r.expected, words = [];
		let cur = null;
		chars.forEach((p, k) => {
			if (/\s/.test(p.ch)) { cur = null; return; }
			if (!cur) { cur = { start: k, end: k + 1 }; words.push(cur); } else cur.end = k + 1;
		});
		words.forEach(w => { w.text = chars.slice(w.start, w.end).map(p => p.ch).join(''); });
		const wordOk = w => chars.slice(w.start, w.end).every(p => !p.cls || p.cls === 'ok');
		let said = 0;
		while (said < words.length && wordOk(words[said])) said++;
		const { ok, near, total } = r.counts;
		return { expected: chars, heard: r.typed, words, said, done: total > 0 && ok === total, score: total ? (ok + near / 2) / total : 0, counts: r.counts };
	}

	/** The next n words to say after the ones already right ('' when the line is done). */
	function hint(p, n) { return p.words.slice(p.said, p.said + (n || 3)).map(w => w.text).join(' '); }

	/** Assignment lines from typed text: one line per non-empty text line. */
	function linesFromText(text) {
		return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(ko => ({ ko }));
	}

	const api = { progress, hint, linesFromText };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.SpeechCheck = api;
})(typeof window !== 'undefined' ? window : this);
