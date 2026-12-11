/**
 * exam/app.js - mock exam page: one paper at a time, scrolling like the printed sheet; answers are saved as they are typed,
 * "Hand in" grades the paper (exam/exam.js), typed sentences and open answers are then judged by the student.
 *
 * Data: window.EXAM_SETS (../local/exam_sets.js, only on this computer) or a copy imported on the phone and kept in localStorage.
 * Never put exam text in this folder: it is published. Design: docs/exam_design.md.
 * localStorage keys: kb.exam.*  (data, paper, state.<paperId> = { answers, self, started, handedIn }, history, flags).
 */
(function () {
	'use strict';
	const $ = id => document.getElementById(id);
	const Core = window.ExamCore;
	const PREFIX = 'kb.exam.';
	const store = {
		get(k, fallback) { try { const v = localStorage.getItem(PREFIX + k); return v === null ? fallback : JSON.parse(v); } catch (_) { return fallback; } },
		set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; } catch (_) { return false; } },
		del(k) { try { localStorage.removeItem(PREFIX + k); } catch (_) { /* storage unavailable */ } }
	};
	const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥'];

	// ---------------------------------------------------------------- data
	let data = null, dataSource = '';
	function loadData() {
		data = null;
		const local = window.EXAM_SETS;
		if (local && Core.validate(local).length === 0) { data = local; dataSource = 'local file (this computer)'; }
		else {
			const saved = store.get('data', null);
			if (saved && Core.validate(saved).length === 0) { data = saved; dataSource = `imported ${String(saved.built || '').slice(0, 10)}`; }
		}
		const problems = local ? Core.validate(local) : [];
		$('dstatus').textContent = data ? `Exam data: ${data.sets.length} papers, ${dataSource}.` + (data.answerStatus === 'proposed' ? ' Answer key proposed by Claude, not confirmed by the teacher: use ⚐ when one looks wrong.' : '') :
			(problems.length ? `local/exam_sets.js has problems: ${problems.slice(0, 3).join('; ')}` :
				'No exam data loaded. Copy local/exam_sets.js from the computer to the phone and import it here.');
		$('forget').hidden = !store.get('data', null);
	}
	$('import').addEventListener('change', e => {
		const file = e.target.files && e.target.files[0];
		if (!file) return;
		file.text().then(text => {
			const parsed = Core.parse(text);
			if (!store.set('data', parsed)) throw new Error('the browser refused to store it (storage full or disabled)');
			loadData(); buildSelect();
		}).catch(err => { $('dstatus').textContent = 'Import failed: ' + err.message; });
		e.target.value = '';
	});
	$('forget').addEventListener('click', () => {
		if (!confirm('Remove the imported exam data from this browser? Your answers stay.')) return;
		store.del('data'); loadData(); buildSelect();
	});

	// ---------------------------------------------------------------- paper and state
	const paper = () => (data ? data.sets.find(p => p.id === $('paper').value) || data.sets[0] : null);
	const blankState = () => ({ answers: {}, self: {}, started: 0, handedIn: 0 });
	let state = blankState();
	const save = () => { const p = paper(); if (p) store.set('state.' + p.id, state); };

	function buildSelect() {
		const sel = $('paper');
		sel.innerHTML = '';
		if (!data) { renderSheet(); return; }
		for (const p of data.sets) {
			const opt = document.createElement('option');
			opt.value = p.id; opt.textContent = p.title;
			sel.appendChild(opt);
		}
		const last = store.get('paper', '');
		if (data.sets.some(p => p.id === last)) sel.value = last;
		selectPaper();
	}
	$('paper').addEventListener('change', () => selectPaper());
	function selectPaper() {
		const p = paper();
		if (!p) return;
		store.set('paper', p.id);
		state = Object.assign(blankState(), store.get('state.' + p.id, null) || {});
		renderSheet();
	}

	// ---------------------------------------------------------------- rendering
	const rich = text => Core.runs(text).map(r => (r.blank ? '<span class="blank"></span>' : r.u ? `<u>${esc(r.t)}</u>` : esc(r.t))).join('');
	const paragraphs = text => String(text || '').split('\n').filter(Boolean).map(l => `<p>${rich(l)}</p>`).join('');
	const dialogHtml = d => (d || []).map(([sp, line]) => `<div class="dialog"><span class="sp">${esc(sp)}:</span>${rich(line)}</div>`).join('');
	function passageHtml(ps) {
		if (!ps) return '';
		const hdr = ps.header ? Object.entries(ps.header).map(([k, v]) => `<p class="hdr">${esc(k)}: ${esc(v)}</p>`).join('') : '';
		const msgs = (ps.messages || []).map(m => `<div class="msg">${paragraphs(m.text)}<p class="from">- ${esc(m.from)} -</p></div>`).join('');
		return `<div class="passage">${hdr}${paragraphs(ps.text)}${msgs}</div>`;
	}
	const diffHtml = parts => parts.map(p => (p.cls ? `<span class="${p.cls}">${esc(p.ch)}</span>` : esc(p.ch))).join('');
	const MARK = { right: '✓', half: '½', wrong: '✗', blank: '✗ (blank)', check: '?' };

	function itemHtml(section, item, graded) {
		const key = Core.itemKey(section, item);
		const ans = state.answers[key];
		const g = graded ? graded.grades[key] : null;
		const flagged = store.get('flags', []).some(f => f.paper === paper().id && f.key === key);
		let body = '';
		if (item.q) body += `<div class="q">${rich(item.q)}</div>`;
		if (item.passage) body += `<div class="passage">${rich(item.passage)}</div>`;
		if (item.dialog) body += `<div class="passage">${dialogHtml(item.dialog)}</div>`;
		if (item.text) body += `<div class="q">${rich(item.text)}</div>`;
		const dis = graded ? ' disabled' : '';
		if (item.kind === 'choice') {
			body += '<div class="opts">' + item.options.map((o, i) => {
				const n = i + 1, on = Number(ans) === n;
				const cls = ['opt', on ? 'on' : '', graded && n === item.answer ? 'key' : '', graded && on && n !== item.answer ? 'bad' : ''].join(' ');
				return `<button class="${cls}" data-key="${esc(key)}" data-val="${n}"${dis}>${CIRCLED[i]} ${rich(o)}</button>`;
			}).join('') + '</div>';
		} else if (item.kind === 'ox') {
			body += '<div class="ox">' + ['O', 'X'].map(v => {
				const on = ans === v;
				const cls = ['opt', on ? 'on' : '', graded && v === item.answer ? 'key' : '', graded && on && v !== item.answer ? 'bad' : ''].join(' ');
				return `<button class="${cls}" data-key="${esc(key)}" data-val="${v}"${dis}>${v}</button>`;
			}).join('') + '</div>';
		} else if (item.kind === 'fill') {
			body += `<input type="text" lang="ko" autocomplete="off" autocapitalize="off" spellcheck="false" data-key="${esc(key)}" value="${esc(ans || '')}"${dis}>`;
		} else {
			body += `<textarea lang="ko" spellcheck="false" data-key="${esc(key)}"${dis}>${esc(ans || '')}</textarea>`;
		}
		if (g) body += feedbackHtml(item, key, g);
		const mark = g ? `<span class="mark ${g.status}">${MARK[g.status]}</span>` : '';
		return `<div class="item" id="i-${esc(key)}"><div class="head"><div><span class="num">${esc(item.n)}</span>${mark}</div>` +
			`<button class="flag${flagged ? ' on' : ''}" data-flag="${esc(key)}" title="This question is wrong">⚐</button></div>${body}</div>`;
	}

	function feedbackHtml(item, key, g) {
		let h = '<div class="feedback">';
		if (item.kind === 'fill' || item.kind === 'write') {
			if (g.diff) {   // closest key with what was missed (purple) or wrong, then the typed answer marked the same way
				h += `<span class="lbl">Answer (closest to yours)</span>${diffHtml(g.diff.expected)}` +
					`<span class="lbl">Yours</span>${diffHtml(g.diff.typed)}`;
				const others = [item.answer].concat(item.accept || []).filter(k => k !== g.diff.key);
				if (others.length) h += `<span class="lbl">also right: ${esc(others.join(' · '))}</span>`;
			} else if (g.status !== 'right') h += `<span class="lbl">Answer</span>${esc(item.answer)}` + (item.accept ? ` <span class="lbl">also right: ${esc(item.accept.join(' · '))}</span>` : '');
			if (g.status === 'half') h += '<div class="why">Right word, but write it conjugated for the ending after the blank.</div>';
		}
		if (item.kind === 'open') h += `<span class="lbl">Example answer</span>${esc(item.example)}`;
		if (item.kind === 'choice' && g.status !== 'right') h += `<span class="lbl">Answer</span>${CIRCLED[item.answer - 1]}`;
		if (item.kind === 'ox' && g.status !== 'right') h += `<span class="lbl">Answer</span>${item.answer}`;
		const why = [item.why, item.note, item.grammar ? 'grammar: ' + item.grammar : ''].filter(Boolean).join(' · ');
		if (why) h += `<div class="why">${esc(why)}</div>`;
		if (g.status === 'check') {
			h += '<div class="selfgrade">' +
				`<button class="btn small${g.self === true ? ' on' : ''}" data-self="${esc(key)}" data-val="1">Count as right</button>` +
				`<button class="btn small${g.self === false ? ' on' : ''}" data-self="${esc(key)}" data-val="0">Wrong</button></div>`;
		}
		return h + '</div>';
	}

	function renderSheet() {
		const p = paper();
		const sheet = $('sheet');
		if (!p) { sheet.innerHTML = '<p class="note">Nothing to show yet.</p>'; $('summary').hidden = true; $('actions').hidden = true; return; }
		$('actions').hidden = false;
		const graded = state.handedIn ? Core.score(p, state.answers, state.self) : null;
		let h = p.note ? `<p class="note">${esc(p.note)}</p>` : '';
		for (const s of p.sections) {
			h += `<section class="section"><h2><span class="sid">${esc(s.id)}</span>${rich(s.title)}</h2>`;
			if (s.hint) h += `<p class="hint">${esc(s.hint)}</p>`;
			if (s.box) h += '<div class="box"><span class="lbl">&lt;보기&gt;</span>' + s.box.map(w => `<span>${esc(w)}</span>`).join('') + '</div>';
			if (s.dialog) h += `<div class="passage">${dialogHtml(s.dialog)}</div>`;
			h += passageHtml(s.passage);
			h += s.items.map(it => itemHtml(s, it, graded)).join('');
			h += '</section>';
		}
		sheet.innerHTML = h;
		renderSummary(graded);
		$('handin').hidden = Boolean(state.handedIn);
		$('again').hidden = !state.handedIn;
		renderProgress();
		renderFooter();
	}

	function renderSummary(graded) {
		const box = $('summary');
		if (!graded) { box.hidden = true; return; }
		const pct = graded.max ? Math.round(graded.points / graded.max * 100) : 0;
		box.hidden = false;
		box.innerHTML = `<div class="total">${fmtPts(graded.points)} / ${graded.max} (${pct}%)</div>` +
			(graded.unchecked ? `<div class="hint">${graded.unchecked} written answers still to judge (marked ?): they count as wrong until you do.</div>` : '') +
			'<table>' + graded.sections.map(s => `<tr><td>${esc(s.id)}</td><td class="n">${fmtPts(s.points)} / ${s.max}</td></tr>`).join('') + '</table>';
	}
	const fmtPts = n => (Number.isInteger(n) ? String(n) : n.toFixed(1));

	function renderProgress() {
		const p = paper();
		if (!p) return;
		let n = 0, done = 0;
		for (const s of p.sections) for (const it of s.items) { n++; if (Core.normalize(state.answers[Core.itemKey(s, it)])) done++; }
		$('progress').textContent = state.handedIn ? 'handed in' : `${done} / ${n} answered`;
	}

	// ---------------------------------------------------------------- clock
	const fmtTime = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
	function tick() { $('clock').textContent = state.started ? fmtTime((state.handedIn || Date.now()) - state.started) : '0:00'; }
	setInterval(tick, 1000);

	// ---------------------------------------------------------------- input
	function answer(key, val) {
		if (state.handedIn) return;
		if (!state.started) state.started = Date.now();
		state.answers[key] = val;
		save(); renderProgress();
	}
	$('sheet').addEventListener('click', e => {
		const flag = e.target.closest('[data-flag]');
		if (flag) { toggleFlag(flag.dataset.flag); return; }
		const self = e.target.closest('[data-self]');
		if (self) {
			state.self[self.dataset.self] = self.dataset.val === '1';
			save(); rerenderGraded(self.dataset.self);
			return;
		}
		const opt = e.target.closest('button.opt');
		if (!opt || state.handedIn) return;
		const key = opt.dataset.key;
		answer(key, /^\d+$/.test(opt.dataset.val) ? Number(opt.dataset.val) : opt.dataset.val);
		opt.parentElement.querySelectorAll('.opt').forEach(b => b.classList.toggle('on', b === opt));
	});
	$('sheet').addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.key; if (k) answer(k, e.target.value); });

	/** After a self-grade: redraw that item and the summary only (keeps the scroll position). */
	function rerenderGraded(key) {
		const p = paper(), graded = Core.score(p, state.answers, state.self);
		for (const s of p.sections) for (const it of s.items) {
			if (Core.itemKey(s, it) !== key) continue;
			const el = document.getElementById('i-' + key);
			if (el) el.outerHTML = itemHtml(s, it, graded);
		}
		renderSummary(graded);
		recordHistory(graded);
	}

	$('handin').addEventListener('click', () => {
		const p = paper();
		if (!p || state.handedIn) return;
		if (!confirm('Hand in this paper? Answers can no longer be changed.')) return;
		if (!state.started) state.started = Date.now();
		state.handedIn = Date.now();
		save(); renderSheet();
		recordHistory(Core.score(p, state.answers, state.self));
		window.scrollTo(0, 0);
	});
	$('again').addEventListener('click', () => {
		if (!confirm('Clear your answers and start this paper again? Your score stays in the history.')) return;
		state = blankState(); save(); renderSheet(); tick();
		window.scrollTo(0, 0);
	});

	// ---------------------------------------------------------------- history and flags
	/** One history entry per hand-in (keyed by its time), updated while the student judges the written answers. */
	function recordHistory(graded) {
		const p = paper(), list = store.get('history', []);
		const entry = { paper: p.id, at: state.handedIn, points: graded.points, max: graded.max, unchecked: graded.unchecked, minutes: Math.round((state.handedIn - state.started) / 60000) };
		const i = list.findIndex(h => h.paper === p.id && h.at === state.handedIn);
		if (i >= 0) list[i] = entry; else list.push(entry);
		store.set('history', list.slice(-50));
		renderFooter();
	}
	function toggleFlag(key) {
		const p = paper(), flags = store.get('flags', []);
		const i = flags.findIndex(f => f.paper === p.id && f.key === key);
		if (i >= 0) flags.splice(i, 1);
		else {
			const note = prompt('What is wrong with this question? (optional)', '');
			if (note === null) return;
			flags.push({ paper: p.id, key, note, answer: state.answers[key] == null ? null : state.answers[key], at: new Date().toISOString(), build: (window.ExamVersion || {}).hash || '' });
		}
		store.set('flags', flags);
		document.querySelectorAll('[data-flag]').forEach(b => { if (b.dataset.flag === key) b.classList.toggle('on', i < 0); });
		renderFooter();
	}
	$('exportFlags').addEventListener('click', () => {
		const blob = new Blob([JSON.stringify({ kind: 'exam-flags', exported: new Date().toISOString(), flags: store.get('flags', []) }, null, 2)], { type: 'application/json' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `exam_flags_${new Date().toISOString().slice(0, 10)}.json`;
		document.body.appendChild(a); a.click(); a.remove();
	});
	function renderFooter() {
		const p = paper();
		const hist = p ? store.get('history', []).filter(h => h.paper === p.id).slice(-5).reverse() : [];
		$('history').textContent = hist.length ? 'Past scores: ' + hist.map(h => `${String(new Date(h.at).toISOString()).slice(5, 10)} ${fmtPts(h.points)}/${h.max} (${h.minutes} min)`).join(' · ') : '';
		const flags = store.get('flags', []);
		$('flags').textContent = flags.length ? `${flags.length} question(s) flagged ⚐.` : '';
		$('exportFlags').hidden = !flags.length;
	}

	const v = window.ExamVersion;
	if (v) $('build').textContent = `build ${v.hash} · ${String(v.built).slice(0, 16).replace('T', ' ')}`;
	loadData();
	buildSelect();
	tick();
	window.examApp = { get state() { return state; }, paper, score: () => Core.score(paper(), state.answers, state.self) };
})();
