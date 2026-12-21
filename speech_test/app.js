/**
 * speech_test/app.js - read lines aloud and see whether the phone's speech recognition (Web Speech API, ko-KR) understood them.
 * The Korean continuation of the old "speakfriend" demo: one line at a time, words must come in order, a final result that makes
 * no progress counts as stuck and shows (and optionally says) the next words; ★ a line said without help, ✓ said after help.
 *
 * Lines come from listen_practice/ ("🎤 Speak these lines" writes kb.speech.assignment and opens this page) or are typed in
 * "Use my own text". Never put transcript text in this folder: it is published; the lines live only in this browser's storage.
 * localStorage keys: kb.speech.*  assignment = { key, title, sub, lines: [{ ko, en?, speaker? }], back },
 * res.<key> = { <line index>: { best, done, perfect, n } } (best score % over all tries), hintAloud, reps.
 * The way back: assignment.back (same site only), else ../listen_practice/index.html.
 * Recognition: window.SpeechRecognition || webkitSpeechRecognition (test/speech_test_test.js puts a fake one there).
 */
(function () {
	'use strict';
	const $ = id => document.getElementById(id);
	const PREFIX = 'kb.speech.';
	const store = {
		get(k, fallback) { try { const v = localStorage.getItem(PREFIX + k); return v === null ? fallback : JSON.parse(v); } catch (_) { return fallback; } },
		set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; } catch (_) { return false; } }
	};
	const Check = window.SpeechCheck;
	const DEFAULT_BACK = '../listen_practice/index.html';
	const ADVANCE_MS = 900;   // a finished line stays on screen this long before the next one
	const MAX_EMPTY_RESTARTS = 6;   // recognition ending again and again without hearing anything: stop instead of looping

	const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	const spans = parts => parts.map(p => (p.cls ? `<span class="${p.cls}">${escapeHtml(p.ch)}</span>` : escapeHtml(p.ch))).join('');
	const LEGEND = '<div class="legend"><span class="ok">right</span><span class="near">1 jamo off</span><span class="wrong">wrong</span><span class="extra">extra</span></div>';

	// ---------------------------------------------------------------- the assignment
	let assignment = null;
	/** The back address if it stays on this site (an assignment is data: never send the page elsewhere). */
	function safeBack(href) {
		if (!href) return null;
		try {
			const u = new URL(href, location.href);
			return u.protocol === location.protocol && u.origin === location.origin ? u.href : null;
		} catch (_) { return null; }
	}
	function loadAssignment() {
		const a = store.get('assignment', null);
		assignment = a && Array.isArray(a.lines) ? a : { key: 'custom', title: 'Speech test', lines: [] };
		assignment.lines = assignment.lines.filter(l => l && String(l.ko || '').trim());
		$('title').textContent = assignment.title || 'Speech test';
		$('subtitle').textContent = assignment.sub || '';
		document.querySelectorAll('.backlink, .go').forEach(a => { a.href = safeBack(assignment.back) || DEFAULT_BACK; });
		$('text').value = assignment.lines.map(l => l.ko).join('\n');
	}
	$('useText').addEventListener('click', () => {
		const lines = Check.linesFromText($('text').value);
		if (!lines.length) { setStatus('write at least one line'); return; }
		store.set('assignment', { key: 'custom', title: 'My text', lines, back: assignment && assignment.back });
		$('editor').open = false;
		start();
	});

	// ---------------------------------------------------------------- session state
	const results = () => store.get('res.' + assignment.key, {});
	let state = null;   // { at, lines: [{ status: '' | 'done' | 'skipped', helped, score, rep }], finished }
	let heardFinal = '', heardInterim = '', saidAtLastFinal = 0, advanceTimer = null;
	let hintText = '';   // "Next: ..." after getting stuck; stays until a word further on is heard
	let reps = Number(store.get('reps', 1)) || 1;

	function start() {
		stopListening();
		loadAssignment();
		state = { at: 0, finished: false, lines: assignment.lines.map(() => ({ status: '', helped: false, score: 0, rep: 0 })) };
		$('finish').hidden = true;
		resetHeard();
		render();
		if (!assignment.lines.length) $('editor').open = true;
	}
	function resetHeard() {
		heardFinal = ''; heardInterim = ''; saidAtLastFinal = 0;
		if (rec) rec.skipBelow = rec.seen;   // results still coming for the previous line are not this line's
		hintText = '';
	}
	function goTo(i) {
		clearTimeout(advanceTimer);
		state.at = i; state.finished = false;
		$('finish').hidden = true;
		resetHeard();
		render();
	}
	/** The next line not yet done after the current one (wrapping), or -1 when every line is done or skipped. */
	function nextOpen() {
		const n = state.lines.length;
		for (let k = 1; k <= n; k++) { const i = (state.at + k) % n; if (!state.lines[i].status) return i; }
		return -1;
	}
	function advance() {
		const i = nextOpen();
		if (i < 0) finish(); else goTo(i);
	}

	function record(i, p, done) {
		const all = results(), prev = all[i] || {}, pct = Math.round(p.score * 100), L = state.lines[i];
		all[i] = { best: Math.max(prev.best || 0, pct), done: Boolean(prev.done || done), perfect: Boolean(prev.perfect || (done && !L.helped)), n: (prev.n || 0) + 1 };
		store.set('res.' + assignment.key, all);
	}

	function lineDone(p) {
		const L = state.lines[state.at];
		L.score = 1;
		if (L.rep + 1 < reps) { L.rep++; record(state.at, p, true); resetHeard(); render(); setStatus(`again: ${L.rep + 1} of ${reps}`); return; }
		L.status = 'done';
		record(state.at, p, true);
		render(p);
		clearTimeout(advanceTimer);
		advanceTimer = setTimeout(advance, ADVANCE_MS);
	}

	$('skip').addEventListener('click', () => {
		const L = state && state.lines[state.at];
		if (!L || state.finished) return;
		if (!L.status) {
			L.status = 'skipped';
			if (heardFinal.trim()) record(state.at, Check.progress(assignment.lines[state.at].ko, heardFinal), false);
		}
		advance();
	});

	function finish() {
		stopListening();
		setStatus('');
		state.finished = true;
		const n = state.lines.length, done = state.lines.filter(l => l.status === 'done'), stars = done.filter(l => !l.helped).length;
		const all = done.length === n;
		$('finish').innerHTML = `<div class="trophy">${all && stars === n ? '🏆' : all ? '🎉' : '🙂'}</div>
			<div class="sum">${done.length} of ${n} lines understood${done.length ? `, ${stars} without help (★)` : ''}.</div>
			<div class="row"><a class="btn go" href="${escapeHtml(safeBack(assignment.back) || DEFAULT_BACK)}">← Back to listen practice</a>
			<button class="btn again">↻ Say them again</button></div>`;
		$('finish').querySelector('.again').addEventListener('click', start);
		$('finish').hidden = false;
		render();
		$('finish').scrollIntoView && $('finish').scrollIntoView({ block: 'nearest' });
	}

	// ---------------------------------------------------------------- view
	const setStatus = text => { $('status').textContent = text; };
	const MARK = { done: '✓', skipped: '✗', '': '○' };

	function render(p) {
		const lines = assignment.lines, n = lines.length;
		const doneN = state.lines.filter(l => l.status === 'done').length, stars = state.lines.filter(l => l.status === 'done' && !l.helped).length;
		$('count').textContent = n ? (state.finished ? `${n} lines` : `Line ${state.at + 1} / ${n}`) : 'no lines';
		$('tally').textContent = n ? `★ ${stars} · ✓ ${doneN - stars}` : '';
		$('bar').style.width = (n ? state.lines.filter(l => l.status).length / n * 100 : 0) + '%';
		$('hear').disabled = $('skip').disabled = !n || state.finished;
		$('mic').disabled = !SR || !n || state.finished;
		const L = state.lines[state.at];
		$('skip').textContent = L && L.status ? 'Next ›' : 'Skip ›';
		renderStage(p);
		renderList();
		showMic();
	}

	function renderStage(p) {
		const stage = $('stage');
		if (!assignment.lines.length) {
			stage.innerHTML = '<p class="note empty">No lines yet. In Listen practice, open a track and tap <b>🎤 Speak these lines</b> at the bottom, or type your own Korean below.</p>';
			return;
		}
		if (state.finished) { stage.innerHTML = ''; return; }
		const line = assignment.lines[state.at], L = state.lines[state.at];
		p = p || Check.progress(line.ko, heardFinal + ' ' + heardInterim);
		const who = line.speaker ? ` · ${escapeHtml(line.speaker)}` : '';
		const repsLeft = reps > 1 ? ` <span class="reps-left">${L.rep + 1}/${reps}</span>` : '';
		stage.innerHTML = `<div class="line cur${L.status === 'done' ? ' done' : ''}">
			<h3><span>Line ${state.at + 1}${who}${repsLeft}</span><span class="score">${heardFinal || heardInterim || L.status ? Math.round(p.score * 100) + '%' : ''}</span></h3>
			<div class="target">${targetHtml(p, L.status === 'done')}</div>
			${line.en ? `<div class="en">${escapeHtml(line.en)}</div>` : ''}
			<span class="lbl">Heard</span>
			<div class="heard">${heardFinal.trim() ? spans(Check.progress(line.ko, heardFinal).heard) : ''} <i>${escapeHtml(heardInterim)}</i></div>
			<div class="hint">${escapeHtml(hintText)}</div>
			${LEGEND}
		</div>`;
	}
	/** The line by word: heard syllables coloured, the rest dim, the next word to say underlined. */
	function targetHtml(p, done) {
		let html = '', k = 0;
		p.words.forEach((w, wi) => {
			html += escapeHtml(p.expected.slice(k, w.start).map(c => c.ch).join(''));
			html += `<span class="w${!done && wi === p.said ? ' next' : ''}">${spans(p.expected.slice(w.start, w.end))}</span>`;
			k = w.end;
		});
		return html + escapeHtml(p.expected.slice(k).map(c => c.ch).join(''));
	}

	function renderList() {
		const saved = results();
		$('list').innerHTML = '';
		assignment.lines.forEach((line, i) => {
			const L = state.lines[i], s = saved[i];
			const b = document.createElement('button');
			b.className = 'item' + (i === state.at && !state.finished ? ' at' : '');
			const mark = L.status === 'done' && !L.helped ? '★' : MARK[L.status];
			b.innerHTML = `<span class="mk">${mark}</span><span class="ko">${escapeHtml(line.ko)}</span><span class="pct">${s ? `best ${s.best}%` : ''}</span>`;
			b.addEventListener('click', () => { goTo(i); window.scrollTo && window.scrollTo(0, 0); });
			$('list').appendChild(b);
		});
	}

	function showMic() {
		const m = $('mic');
		m.classList.toggle('on', Boolean(want && rec && !paused));
		m.classList.toggle('wait', Boolean(want && (!rec || paused)));
		m.textContent = want ? '■' : '🎤';
		m.setAttribute('aria-label', want ? 'Stop listening' : 'Start listening');
	}

	// ---------------------------------------------------------------- speech out (native Korean voice only)
	function speak(text, done) {
		const ss = window.speechSynthesis;
		if (!ss || typeof window.SpeechSynthesisUtterance !== 'function') { if (done) done(); return false; }
		ss.cancel();
		const u = new window.SpeechSynthesisUtterance(text);
		u.lang = 'ko-KR'; u.rate = 0.9;
		const voices = ss.getVoices ? ss.getVoices() : [];
		const ko = (voices || []).find(v => v.lang === 'ko-KR') || (voices || []).find(v => /^ko/i.test(v.lang));
		if (ko) u.voice = ko;
		let called = false;
		const end = () => { if (!called) { called = true; $('hear').classList.remove('is-speaking'); if (done) done(); } };
		u.onend = end; u.onerror = end;
		$('hear').classList.add('is-speaking');
		ss.speak(u);
		return true;
	}
	/** Speak with the microphone paused (it would hear the phone), then listen again if it was on. */
	function speakPaused(text) {
		if (rec) { paused = true; const r = rec; rec = null; try { r.abort(); } catch (_) { /* already ended */ } }
		else if (want) paused = true;
		showMic();
		speak(text, () => { paused = false; if (want) startRec(); showMic(); });
	}
	$('hear').addEventListener('click', () => {
		const line = assignment.lines[state.at];
		if (!line || state.finished) return;
		state.lines[state.at].helped = true;   // a ★ is a line said without hearing it first
		speakPaused(line.ko);
		renderList();
	});

	// ---------------------------------------------------------------- speech in
	const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
	let rec = null, want = false, paused = false, emptyRestarts = 0;

	function startRec() {
		if (!SR || rec) return;
		const r = new SR();
		r.lang = 'ko-KR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
		r.seen = 0; r.consumed = 0; r.skipBelow = 0; r.heardSomething = false;
		r.onresult = e => { if (r === rec) onResult(r, e); };
		r.onerror = e => { if (r === rec || !rec) onError(e.error); };
		r.onend = () => {
			if (r !== rec) return;   // replaced (paused for speech, stopped): nothing to restart
			rec = null;
			heardInterim = '';
			emptyRestarts = r.heardSomething ? 0 : emptyRestarts + 1;
			// Phones end continuous recognition after every pause: keep listening until the user stops.
			if (want && !paused && emptyRestarts <= MAX_EMPTY_RESTARTS) startRec();
			else if (want && !paused) { want = false; setStatus('stopped (nothing heard): tap 🎤'); }
			showMic();
		};
		rec = r;
		try { r.start(); setStatus('listening…'); } catch (err) { rec = null; want = false; setStatus('cannot listen: ' + err.message); }
		showMic();
	}
	function stopListening() {
		want = false; paused = false;
		if (rec) { const r = rec; rec = null; try { r.stop(); } catch (_) { /* already ended */ } }
		if (window.speechSynthesis && window.speechSynthesis.cancel) window.speechSynthesis.cancel();
		heardInterim = '';
		if ($('mic')) showMic();
	}
	$('mic').addEventListener('click', () => {
		if (want) { stopListening(); setStatus(''); render(); return; }
		want = true; emptyRestarts = 0;
		startRec();
	});

	const ERRORS = {
		'not-allowed': 'microphone permission denied (allow it in the browser\'s site settings)',
		'service-not-allowed': 'speech recognition is turned off in this browser',
		'audio-capture': 'no microphone found',
		'network': 'speech recognition needs the internet (it runs on the browser maker\'s servers)',
		'language-not-supported': 'this browser cannot recognise Korean (ko-KR)'
	};
	function onError(code) {
		if (code === 'no-speech' || code === 'aborted') return;   // onend restarts
		want = false;
		setStatus(ERRORS[code] || 'speech recognition error: ' + code);
		showMic();
	}

	function onResult(r, e) {
		let interim = '', gotFinal = false;
		for (let i = e.resultIndex; i < e.results.length; i++) {
			if (i < r.skipBelow) continue;
			const res = e.results[i], text = res[0] ? res[0].transcript : '';
			if (res.isFinal) { if (i >= r.consumed) { heardFinal += ' ' + text; r.consumed = i + 1; gotFinal = true; } }
			else interim += text;
		}
		r.seen = e.results.length;
		r.heardSomething = true; emptyRestarts = 0;
		heardInterim = interim;
		const L = state.lines[state.at];
		if (!L || state.finished || L.status === 'done') return;
		const line = assignment.lines[state.at];
		const p = Check.progress(line.ko, heardFinal + ' ' + heardInterim);
		L.score = Math.max(L.score, p.score);
		if (p.done) { lineDone(p); return; }
		if (p.said > saidAtLastFinal) hintText = '';   // got past the hinted word
		let next = '';
		// A finished phrase that got no further through the line: stuck. Show (and maybe say) the next words.
		if (gotFinal && p.said <= saidAtLastFinal) {
			next = Check.hint(p, 3);
			L.helped = true;
			hintText = next ? 'Next: ' + next : '';
		}
		if (gotFinal) saidAtLastFinal = p.said;
		renderStage(p);
		if (next) { renderList(); if ($('hintAloud').checked) speakPaused(next); }
	}

	// ---------------------------------------------------------------- options
	$('hintAloud').checked = store.get('hintAloud', true) !== false;
	$('hintAloud').addEventListener('change', () => store.set('hintAloud', $('hintAloud').checked));
	[1, 2, 3].forEach(r => {
		const b = document.createElement('button');
		b.className = 'chip' + (r === reps ? ' on' : ''); b.dataset.reps = String(r); b.textContent = '×' + r;
		b.addEventListener('click', () => {
			reps = r; store.set('reps', r);
			document.querySelectorAll('#reps .chip').forEach(c => c.classList.toggle('on', Number(c.dataset.reps) === r));
			render();
		});
		$('reps').appendChild(b);
	});
	if (!SR) $('support').textContent = 'This browser has no speech recognition. Use Chrome on Android, or Safari on iPhone.';
	else if (location.protocol === 'file:') $('support').textContent = 'Opened from a file: the browser may ask for the microphone every time (the published page remembers it).';

	(function showBuild() {
		const v = window.SpeechTestVersion, pad = n => String(n).padStart(2, '0');
		if (!v) { $('build').textContent = 'build unknown (version.js did not load)'; return; }
		const t = new Date(v.built);
		$('build').textContent = `build ${v.hash} · ${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
	})();
	start();
})();
