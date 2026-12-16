/**
 * tools/js_literal.js (library): bracket-aware scanning of JS / JSON literal text, shared by every tool that edits
 * data/data.js or data/verified_sentences.js as text (select.js, tools/data_file.js, tools/vs_tune.js) and by
 * getTemplateLineRanges in data/verified_sentences.js.
 *
 * One scanner: quotes (" ' `, with backslash escapes) and comments (// and block comments) are skipped, and [ { ( count
 * as depth. A plain string never spans lines; a template literal may.
 */
'use strict';

const OPEN = '[{(', CLOSE = ']})', QUOTES = '"\'`';

/**
 * Scans src[from..to) and calls onChar(i, depth) for every character outside strings and comments, after the depth is
 * updated for an opener (so an opener reports its inner depth, a closer its outer one). onChar returning true stops the scan.
 * Returns the state at the end: { depth, quote } (quote is the open quote character, or null).
 */
function scan(src, from = 0, to = src.length, onChar = null, state = { depth: 0, quote: null }) {
	let { depth, quote } = state;
	for (let i = from; i < to; i++) {
		const ch = src[i];
		if (quote) {
			if (ch === '\\') i++;
			else if (ch === quote) quote = null;
			continue;
		}
		if (QUOTES.includes(ch)) { quote = ch; continue; }
		if (ch === '/' && src[i + 1] === '/') { const nl = src.indexOf('\n', i); if (nl === -1 || nl >= to) break; i = nl - 1; continue; }
		if (ch === '/' && src[i + 1] === '*') { const close = src.indexOf('*/', i + 2); if (close === -1 || close >= to) break; i = close + 1; continue; }
		if (OPEN.includes(ch)) depth++;
		else if (CLOSE.includes(ch)) depth--;
		if (onChar && onChar(i, depth)) return { depth, quote, stoppedAt: i };
	}
	return { depth, quote };
}

/** Index of the bracket that closes the one at src[start]. Throws when it never closes. */
function closeIndex(src, start) {
	const r = scan(src, start, src.length, (i, depth) => depth === 0 && CLOSE.includes(src[i]));
	if (r.stoppedAt === undefined) throw new Error('unbalanced brackets at ' + start);
	return r.stoppedAt;
}

/** Top-level comma-separated element spans of src[from..to), whitespace-trimmed: [{ s, e }] (e exclusive). */
function topLevelSpans(src, from = 0, to = src.length) {
	const spans = [];
	let elStart = from;
	scan(src, from, to, (i, depth) => {
		if (src[i] === ',' && depth === 0) { spans.push([elStart, i]); elStart = i + 1; }
	});
	if (src.slice(elStart, to).trim()) spans.push([elStart, to]);
	return spans.map(([s, e]) => {
		while (s < e && /\s/.test(src[s])) s++;
		while (e > s && /\s/.test(src[e - 1])) e--;
		return { s, e };
	});
}

/** Elements of the array literal whose brackets are src[open] and src[close]. */
function arrayElementSpans(src, open, close) {
	return topLevelSpans(src, open + 1, close);
}

/** Splits "a=1, b='x,y', tags=["p","q"], sd={"k":1}" at the commas outside quotes and brackets (trimmed parts). */
function splitTopLevel(text) {
	return topLevelSpans(text).map(({ s, e }) => text.slice(s, e));
}

/**
 * Line ranges of the rows of a top-level array literal written one row per line (or split over several lines):
 * [{ start, end }] as 0-based inclusive line indices. arrayStart(line) says where the array opens; a row is a line whose
 * trimmed text starts with '[' (other lines between rows, such as comments, are skipped); a line starting with '];' ends it.
 */
function rowLineRanges(lines, arrayStart) {
	const ranges = [];
	let inArray = false, start = -1, state = { depth: 0, quote: null };
	for (let i = 0; i < lines.length; i++) {
		const trimmed = lines[i].trim();
		if (!inArray) {
			if (arrayStart(lines[i])) inArray = true;
			continue;
		}
		if (start === -1) {
			if (trimmed.startsWith('];')) break;
			if (!trimmed.startsWith('[')) continue;
			start = i;
			state = { depth: 0, quote: null };
		}
		state = scan(lines[i], 0, lines[i].length, null, state);
		if (state.quote === '"' || state.quote === "'") state.quote = null; // unterminated plain string: reset per line
		if (state.depth <= 0 && !state.quote) {
			ranges.push({ start, end: i });
			start = -1;
		}
	}
	return ranges;
}

module.exports = { scan, closeIndex, topLevelSpans, arrayElementSpans, splitTopLevel, rowLineRanges };
