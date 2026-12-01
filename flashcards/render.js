/**
 * flashcards/render.js - pure string helpers for the flashcard UI (no DOM access, unit-testable in Node).
 * Browser global (window.FlashcardRender) or CommonJS.
 */
(function() {
'use strict';

const escapeHtml = s => String(s == null ? '' : s)
	.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Eojeols of a generated sentence as arrays of { text, en, id } morpheme segments. */
function segmentsOf(item) {
	const ejs = (item && Array.isArray(item.eojeols)) ? item.eojeols : [];
	return ejs.map(ej => (ej.segments || []).map(seg => ({
		text: seg.textKo || '', en: seg.textEn || '', id: typeof seg.unitId === 'number' ? seg.unitId : null,
		also: Array.isArray(seg.alsoUnitIds) ? seg.alsoUnitIds : []   // grammar units fused into this segment (보냈+어요: -았/었-)
	})));
}

/** Every language unit id a sentence uses. */
function unitIdsOf(item) {
	const ids = new Set([...((item && item.unitIds) || []), ...((item && item.unitsUsed) || [])].filter(n => typeof n === 'number'));
	for (const ej of segmentsOf(item)) for (const s of ej) { if (s.id !== null) ids.add(s.id); s.also.forEach(a => ids.add(a)); }
	return Array.from(ids);
}

/**
 * The sentence as display tokens: { text, hl } for a run of `unitId` morphemes (the highlight), { text, id } for another
 * known unit, { text } for anything else (spaces and punctuation come from `item.ko` itself). A run continues over a space
 * when the next word starts with the same unit (a multi-word lemma: "[무역 회사]에서"). null when the segments cannot be
 * found in order in `item.ko` (callers then show plain text). sentenceHtml and sentenceMarked both use this, so the
 * simulator's [brackets] show exactly what the app highlights.
 */
function sentenceTokens(item, unitId) {
	const plain = String((item && item.ko) || '');
	const segs = [].concat(...segmentsOf(item)).filter(s => s.text);
	if (!segs.length) return null;
	const out = [], push = t => {
		const prev = out[out.length - 1], gap = out[out.length - 2];
		if (t.hl && prev && prev.hl) { prev.text += t.text; return; }
		if (t.hl && prev && prev.text === ' ' && gap && gap.hl) { out.pop(); gap.text += ' ' + t.text; return; }
		out.push(t);
	};
	let at = 0;
	for (const seg of segs) {
		const j = plain.indexOf(seg.text, at);
		if (j < 0 || /[\uAC00-\uD7A3A-Za-z0-9]/.test(plain.slice(at, j))) return null;   // only spaces/punctuation may sit between
		if (j > at) push({ text: plain.slice(at, j) });
		const hit = seg.id === unitId || seg.also.includes(unitId);
		push(hit ? { text: seg.text, hl: true } : seg.id !== null ? { text: seg.text, id: seg.id } : { text: seg.text });
		at = j + seg.text.length;
	}
	if (/[\uAC00-\uD7A3A-Za-z0-9]/.test(plain.slice(at))) return null;
	if (at < plain.length) push({ text: plain.slice(at) });
	return out;
}

/**
 * HTML for a generated sentence: the morphemes of `unitId` in <mark class="hl">, every other known unit as an
 * underlined link (<a data-unit>). Falls back to plain text when the segments do not rebuild `item.ko`.
 */
function sentenceHtml(item, unitId) {
	const toks = sentenceTokens(item, unitId);
	if (!toks) return escapeHtml(String((item && item.ko) || ''));
	let k = 0;
	return toks.map(t => t.hl ? `<mark class="hl">${escapeHtml(t.text)}</mark>`
		: t.id !== undefined ? `<a href="#" class="ul ul${k++ % 2}" data-unit="${t.id}">${escapeHtml(t.text)}</a>`
			: escapeHtml(t.text)).join('');
}

/** Plain text with the highlighted run in [square brackets] (what sentenceHtml marks); "{plain}" when nothing can be marked. */
function sentenceMarked(item, unitId) {
	const toks = sentenceTokens(item, unitId);
	if (!toks) return `{${String((item && item.ko) || '')}}`;
	return toks.map(t => t.hl ? `[${t.text}]` : t.text).join('');
}

/** Morpheme-by-morpheme breakdown: one chip per segment with its Korean and literal English. */
function breakdownHtml(item, unitId) {
	return segmentsOf(item).map(p => '<span class="ej">' + p.filter(s => s.text).map(s => {
		const inner = `<b>${escapeHtml(s.text)}</b>${s.en ? `<small>${escapeHtml(s.en)}</small>` : ''}`;
		if (s.id === unitId || s.also.includes(unitId)) return `<span class="part hl">${inner}</span>`;
		return s.id !== null ? `<a href="#" class="part" data-unit="${s.id}">${inner}</a>` : `<span class="part">${inner}</span>`;
	}).join('') + '</span>').join('');
}

/** "never", "now", "5m", "3h", "2d" since a unix-seconds timestamp. */
function ago(ts, now = Math.floor(Date.now() / 1000)) {
	if (!ts) return 'never';
	const d = Math.max(0, now - ts);
	if (d < 60) return 'now';
	if (d < 3600) return `${Math.floor(d / 60)}m`;
	if (d < 86400) return `${Math.floor(d / 3600)}h`;
	return `${Math.floor(d / 86400)}d`;
}

const api = { escapeHtml, segmentsOf, unitIdsOf, sentenceTokens, sentenceHtml, sentenceMarked, breakdownHtml, ago };
if (typeof window !== 'undefined') window.FlashcardRender = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
