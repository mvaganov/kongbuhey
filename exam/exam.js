/**
 * exam/exam.js - mock exam core: data checks, grading and scoring (no DOM). Browser global ExamCore; require() in Node
 * (test/exam_test.js). The view is exam/app.js; the design is docs/exam_design.md.
 *
 * Data (private, gitignored: local/exam_sets.js, or the same file imported on the phone):
 *   window.EXAM_SETS = { built, source, answerStatus, sets: [ paper ] }
 *   paper   = { id, title, note?, sections: [ section ] }        one paper of the exam (쓰기, 읽기, ...)
 *   section = { id, title, hint?, box?: [string], dialog?: [[speaker, line]], passage?: { kind, header?, text?, messages? },
 *               items: [ item ] }
 *   item    = { n, kind, q?, text?, dialog?, passage?, options?, answer?, accept?, half?, example?, why?, grammar?, note? }
 * In any text, [x] is the underlined part and (  ) the blank. Item kinds and their grading:
 *   choice  options [4], answer = 1-based index of the right option             exact
 *   ox      text = statement, answer 'O' | 'X'                                   exact
 *   fill    a word typed into the blank; answer = the surface form, accept = other right forms, half = forms worth half
 *           (the dictionary form: right word, not conjugated)                    exact (spaces and punctuation ignored)
 *   write   a typed sentence; answer + accept                                    exact, else 'check': the diff is shown and
 *                                                                                the student decides (other valid answers exist)
 *   open    a free answer; example only                                          'check' (self-graded)
 * Every item is worth 1 point.
 */
(function (root) {
	'use strict';

	const Compare = typeof module !== 'undefined' && module.exports ? require('../listen_practice/compare.js') : root.ListenCompare;
	const KINDS = ['choice', 'ox', 'fill', 'write', 'open'];

	/** What grading compares: NFC, letters and digits only (spaces and punctuation are not graded), lower case. */
	function normalize(s) {
		return Array.from(String(s == null ? '' : s).normalize('NFC')).filter(c => /[\p{L}\p{N}]/u.test(c)).join('').toLowerCase();
	}

	/** Stable key of an item within its paper (answers and self-grades are stored under it). */
	const itemKey = (section, item) => `${section.id}#${item.n}`;

	/** Problems in an EXAM_SETS object, as strings; [] when it is usable. */
	function validate(data) {
		const out = [];
		if (!data || !Array.isArray(data.sets) || !data.sets.length) return ['no "sets" list'];
		const paperIds = new Set();
		for (const paper of data.sets) {
			const where = `paper ${paper && paper.id}`;
			if (!paper || !paper.id || !Array.isArray(paper.sections)) { out.push(`${where}: needs id and sections`); continue; }
			if (paperIds.has(paper.id)) out.push(`${where}: duplicate id`);
			paperIds.add(paper.id);
			const keys = new Set();
			for (const section of paper.sections) {
				if (!Array.isArray(section.items) || !section.items.length) { out.push(`${where} section ${section.id}: no items`); continue; }
				for (const item of section.items) {
					const at = `${where} ${itemKey(section, item)}`;
					const key = itemKey(section, item);
					if (keys.has(key)) out.push(`${at}: duplicate item number`);
					keys.add(key);
					if (!KINDS.includes(item.kind)) { out.push(`${at}: unknown kind ${item.kind}`); continue; }
					if (item.kind === 'choice' && !(Array.isArray(item.options) && Number.isInteger(item.answer) && item.answer >= 1 && item.answer <= item.options.length)) out.push(`${at}: choice needs options and a 1-based answer`);
					if (item.kind === 'ox' && item.answer !== 'O' && item.answer !== 'X') out.push(`${at}: ox answer must be O or X`);
					if ((item.kind === 'fill' || item.kind === 'write') && !normalize(item.answer)) out.push(`${at}: ${item.kind} needs an answer`);
					if (item.kind === 'open' && !item.example) out.push(`${at}: open needs an example`);
				}
			}
		}
		return out;
	}

	/** Parses an imported file: the local/exam_sets.js text (window.EXAM_SETS = {...};) or plain JSON. Throws on bad data. */
	function parse(text) {
		const json = String(text).trim().replace(/^[\s\S]*?window\.EXAM_SETS\s*=\s*/, '').replace(/;\s*$/, '');
		const data = JSON.parse(json);
		const problems = validate(data);
		if (problems.length) throw new Error(problems.slice(0, 3).join('; '));
		return data;
	}

	/** The key (answer + accept) closest to what was typed, with the syllable diff. */
	function closest(item, typed) {
		let best = null;
		for (const key of [item.answer].concat(item.accept || [])) {
			const r = Compare.compare(key, typed);
			if (!best || r.score > best.score) best = Object.assign({ key }, r);
		}
		return best;
	}

	/**
	 * Grade of one item. response = the stored answer (number for choice, 'O'/'X', string otherwise); self = the student's own
	 * verdict for a 'check' item (true / false / undefined).
	 * Returns { status: 'right' | 'half' | 'wrong' | 'blank' | 'check', points, diff? } (points of a 'check' item follow self).
	 */
	function grade(item, response, self) {
		const blank = response == null || response === '' || (typeof response === 'string' && !normalize(response));
		if (blank) return { status: 'blank', points: 0 };
		switch (item.kind) {
			case 'choice': return Number(response) === item.answer ? { status: 'right', points: 1 } : { status: 'wrong', points: 0 };
			case 'ox': return response === item.answer ? { status: 'right', points: 1 } : { status: 'wrong', points: 0 };
			case 'fill': {
				const t = normalize(response);
				if ([item.answer].concat(item.accept || []).some(k => normalize(k) === t)) return { status: 'right', points: 1 };
				if ((item.half || []).some(k => normalize(k) === t)) return { status: 'half', points: 0.5, diff: closest(item, response) };
				return { status: 'wrong', points: 0, diff: closest(item, response) };
			}
			case 'write': {
				const t = normalize(response);
				if ([item.answer].concat(item.accept || []).some(k => normalize(k) === t)) return { status: 'right', points: 1 };
				return { status: 'check', points: self === true ? 1 : 0, self, diff: closest(item, response) };
			}
			case 'open': return { status: 'check', points: self === true ? 1 : 0, self };
			default: return { status: 'wrong', points: 0 };
		}
	}

	/**
	 * Scores a paper. answers: { [itemKey]: response }, selfGrades: { [itemKey]: true|false }.
	 * Returns { points, max, unchecked, sections: [{ id, title, points, max }], grades: { [itemKey]: grade } }.
	 * unchecked counts 'check' items the student has not judged yet.
	 */
	function score(paper, answers, selfGrades) {
		answers = answers || {}; selfGrades = selfGrades || {};
		const out = { points: 0, max: 0, unchecked: 0, sections: [], grades: {} };
		for (const section of paper.sections) {
			const s = { id: section.id, title: section.title, points: 0, max: 0 };
			for (const item of section.items) {
				const key = itemKey(section, item);
				const g = grade(item, answers[key], selfGrades[key]);
				out.grades[key] = g;
				s.points += g.points; s.max += 1;
				if (g.status === 'check' && typeof g.self !== 'boolean') out.unchecked++;
			}
			out.points += s.points; out.max += s.max;
			out.sections.push(s);
		}
		return out;
	}

	/** Splits display text into runs: { t: text, u: underlined? , blank? } ([x] underlined, (  ) a blank). */
	function runs(text) {
		const out = [];
		const re = /\[([^\]]+)\]|\(\s{1,}\)/g;
		let last = 0, m;
		const s = String(text == null ? '' : text);
		while ((m = re.exec(s))) {
			if (m.index > last) out.push({ t: s.slice(last, m.index) });
			out.push(m[1] != null ? { t: m[1], u: true } : { t: '', blank: true });
			last = re.lastIndex;
		}
		if (last < s.length) out.push({ t: s.slice(last) });
		return out;
	}

	const api = { KINDS, normalize, itemKey, validate, parse, grade, score, runs };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.ExamCore = api;
})(typeof window !== 'undefined' ? window : this);
