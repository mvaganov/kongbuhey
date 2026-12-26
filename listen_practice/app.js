/**
 * listen_practice/app.js - mp3 player with big scrubber, 3-second rewind and speed control, plus per-line dictation checked
 * against the private transcripts.
 *
 * Data: window.LISTEN_INDEX (audio_index.js, committed; tools/listen_build.js index) and the transcripts, either
 * window.LISTEN_TRANSCRIPTS (../local/listen_transcripts.js, only on this computer) or a copy imported on the phone from
 * local/listen_transcripts.json and kept in localStorage. Never put transcript text in this folder: it is published.
 * localStorage keys: kb.listen.*  (track, rate, pos.<url>, ans.<section key>, chk.<section key>, transcripts).
 * chk.<key> = { <line index>: { first, last, done } }: the score (%) of the first and the latest Check, and whether the latest one
 * had every transcript syllable right (all green). The track list marks a track ✅ when every line is done, 📝 when started.
 * "Review language" on a line opens ../fc2/index.html?review=<unit ids>&back=<this page>#t=<track url>&line=<i>: a flashcard
 * review of that line's units (ids from tools/listen_build.js transcripts) that ends with a card leading back here.
 * "🎤 Speak these lines" (below the last line) opens ../speech_test/ with this track's lines (localStorage kb.speech.assignment)
 * and a way back here (#t=<track url>).
 * The user's own recordings (../listen_import/, kept in this browser's IndexedDB by KBSets) come first in the track list: url
 * "my:<id>", key "my|<id>", lines on the track itself instead of in the transcripts.
 */
(function () {
	'use strict';
	const $ = id => document.getElementById(id);
	const PREFIX = 'kb.listen.';
	const store = {
		get(k, fallback) { try { const v = localStorage.getItem(PREFIX + k); return v === null ? fallback : JSON.parse(v); } catch (_) { return fallback; } },
		set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; } catch (_) { return false; } },
		del(k) { try { localStorage.removeItem(PREFIX + k); } catch (_) { /* storage unavailable */ } }
	};

	const RATES = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2];
	const MIN_RATE = 0.3, MAX_RATE = 2;
	const audio = $('audio');
	const index = Array.isArray(window.LISTEN_INDEX) ? window.LISTEN_INDEX : [];
	const tracks = [];   // flat: { page, track, key, lines? } (lines: the user's own recordings only)
	const Sets = window.KBSets;

	// ---------------------------------------------------------------- transcripts
	let transcripts = null, transcriptSource = '';
	function loadTranscripts() {
		if (window.LISTEN_TRANSCRIPTS && window.LISTEN_TRANSCRIPTS.sections) {
			transcripts = window.LISTEN_TRANSCRIPTS.sections; transcriptSource = 'local file (this computer)';
		} else {
			const saved = store.get('transcripts', null);
			transcripts = saved && saved.sections ? saved.sections : null;
			transcriptSource = transcripts ? `imported ${String(saved.built || '').slice(0, 10)}` : '';
		}
		const n = transcripts ? Object.keys(transcripts).length : 0;
		$('tstatus').textContent = transcripts ? `Transcripts: ${n} sections, ${transcriptSource}.` :
			'No transcripts loaded. On the computer run "node tools/listen_build.js transcripts", copy local/listen_transcripts.json to the phone and import it here.';
		$('forget').hidden = !store.get('transcripts', null);
	}
	function parseTranscriptFile(text) {
		const json = text.trim().replace(/^[\s\S]*?window\.LISTEN_TRANSCRIPTS\s*=\s*/, '').replace(/;\s*$/, '');
		const data = JSON.parse(json);
		if (!data || typeof data.sections !== 'object') throw new Error('not a transcripts file (no "sections")');
		return data;
	}
	$('import').addEventListener('change', e => {
		const file = e.target.files && e.target.files[0];
		if (!file) return;
		file.text().then(text => {
			const data = parseTranscriptFile(text);
			if (!store.set('transcripts', data)) throw new Error('the browser refused to store it (storage full or disabled)');
			loadTranscripts(); labelOptions(); renderLines();
		}).catch(err => { $('tstatus').textContent = 'Import failed: ' + err.message; });
		e.target.value = '';
	});
	$('forget').addEventListener('click', () => {
		if (!confirm('Remove the imported transcripts from this browser? Your typed answers stay.')) return;
		store.del('transcripts'); loadTranscripts(); labelOptions(); renderLines();
	});

	/** A track's transcript lines, or null. */
	const linesOf = t => t.lines || (transcripts && transcripts[t.key]) || null;

	// ---------------------------------------------------------------- track list
	function buildSelect(mySets) {
		const sel = $('track');
		sel.innerHTML = '';
		const mine = { title: 'My recordings', tracks: mySets.map(s => ({ label: s.title, url: Sets.urlOf(s.id), set: s })) };
		(mySets.length ? [mine, ...index] : index).forEach(page => {
			const group = document.createElement('optgroup');
			group.label = page.title;
			page.tracks.forEach(track => {
				const key = track.set ? Sets.keyOf(track.set.id) : `${page.lesson}|${track.section}`;
				const opt = document.createElement('option');
				opt.value = String(tracks.length);
				group.appendChild(opt);
				tracks.push({ page, track, key, lines: track.set && track.set.lines });
			});
			sel.appendChild(group);
		});
		labelOptions();
		if (!tracks.length) { $('lines').innerHTML = '<p class="note">audio_index.js is missing or empty: run node tools/listen_build.js index.</p>'; return; }
		// Back from a line review in fc2/: #t=<track url>&line=<i> picks the track (and scrolls to the line in selectTrack).
		const hash = new URLSearchParams(location.hash.slice(1));
		if (hash.get('t')) store.set('track', hash.get('t'));
		scrollToLine = hash.has('line') ? Number(hash.get('line')) : null;
		if (location.hash) try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { /* file:// in some browsers */ }
		const last = tracks.findIndex(t => t.track.url === store.get('track', ''));
		sel.value = String(last >= 0 ? last : 0);
		sel.addEventListener('change', () => selectTrack(true));
		selectTrack(false);
	}
	/** 'done' (every line's latest Check all green), 'started' (something written or checked), 'open' (a transcript, untouched), '' (none). */
	function trackState(t) {
		const lines = linesOf(t);
		if (!lines) return '';
		const chk = store.get('chk.' + t.key, {}), ans = store.get('ans.' + t.key, {});
		if (lines.length && lines.every((_, i) => chk[i] && chk[i].done)) return 'done';
		return Object.keys(chk).length || Object.values(ans).some(a => String(a || '').trim()) ? 'started' : 'open';
	}
	const STATE_MARK = { done: '  ✅', started: '  📝', open: '  ✎', '': '' };
	/** Option text with the track's progress: ✅ complete, 📝 started, ✎ a transcript to write against. */
	function labelOptions() {
		Array.from($('track').options).forEach(opt => {
			const t = tracks[Number(opt.value)];
			if (t) opt.textContent = `${t.page.title} · ${t.track.label}` + STATE_MARK[trackState(t)];
		});
	}
	const current = () => tracks[Number($('track').value)] || null;
	let scrollToLine = null;

	/** Point the player at the track: its web address, or the user's own recording read from storage. */
	let blobUrl = '';
	function setSource(t) {
		if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = ''; }
		if (!t.track.set) { audio.src = t.track.url; return; }
		audio.removeAttribute('src');   // the previous track must not play on while this one is read
		audio.load();
		Sets.audio(t.track.set.id).then(blob => {
			if (current() !== t) return;
			if (!blob) throw new Error('it is gone');
			blobUrl = URL.createObjectURL(blob);
			audio.src = blobUrl;
			audio.playbackRate = rate;
		}).catch(err => { if (current() === t) setStatus('cannot open this recording: ' + err.message); });
	}

	function selectTrack(autoplay) {
		const t = current();
		if (!t) return;
		store.set('track', t.track.url);
		setSource(t);
		audio.playbackRate = rate;
		const resumeAt = store.get('pos.' + t.track.url, 0);
		audio.addEventListener('loadedmetadata', () => {
			if (current() !== t) return;   // another track was picked before this one loaded
			if (resumeAt > 0 && resumeAt < audio.duration - 1) audio.currentTime = resumeAt;
			audio.playbackRate = rate;   // some browsers reset the rate on a new source
			if (autoplay) play();
		}, { once: true });
		setStatus('loading…');
		if ('mediaSession' in navigator) {
			navigator.mediaSession.metadata = new window.MediaMetadata({ title: t.track.label, artist: t.page.title, album: 'Listen practice' });
		}
		renderLines();
	}

	// ---------------------------------------------------------------- player
	const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
	const setStatus = text => { $('status').textContent = text; };
	let dragging = false;

	function play() { audio.play().catch(err => setStatus(err.name === 'NotAllowedError' ? 'tap ▶ to start' : 'cannot play: ' + err.message)); }
	function seekBy(sec) { if (isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + sec)); }
	function showPosition() {
		const d = audio.duration, c = audio.currentTime;
		$('cur').textContent = fmt(c);
		$('dur').textContent = isFinite(d) ? fmt(d) : '0:00';
		if (!dragging && isFinite(d) && d > 0) $('scrub').value = String(Math.round(c / d * 1000));
		$('scrub').style.setProperty('--p', ($('scrub').value / 10) + '%');
	}

	$('play').addEventListener('click', () => (audio.paused ? play() : audio.pause()));
	$('back3').addEventListener('click', () => { seekBy(-3); play(); });   // "again from 3 seconds ago": always resumes
	$('back10').addEventListener('click', () => seekBy(-10));
	$('fwd3').addEventListener('click', () => seekBy(3));

	const scrub = $('scrub');
	const scrubTo = () => { if (isFinite(audio.duration)) audio.currentTime = scrub.value / 1000 * audio.duration; showPosition(); };
	scrub.addEventListener('pointerdown', () => { dragging = true; });
	scrub.addEventListener('input', () => { dragging = true; scrubTo(); });
	scrub.addEventListener('change', () => { dragging = false; scrubTo(); });
	scrub.addEventListener('pointerup', () => { dragging = false; });

	let lastSaved = 0;
	audio.addEventListener('timeupdate', () => {
		showPosition();
		const t = current();
		if (t && Math.abs(audio.currentTime - lastSaved) > 2) { lastSaved = audio.currentTime; store.set('pos.' + t.track.url, Math.floor(audio.currentTime)); }
	});
	audio.addEventListener('loadedmetadata', () => { setStatus(''); showPosition(); });
	audio.addEventListener('play', () => { $('play').textContent = '❚❚'; $('play').setAttribute('aria-label', 'Pause'); });
	audio.addEventListener('pause', () => { $('play').textContent = '▶'; $('play').setAttribute('aria-label', 'Play'); });
	audio.addEventListener('ended', () => { const t = current(); if (t) store.set('pos.' + t.track.url, 0); });
	audio.addEventListener('waiting', () => setStatus('loading…'));
	audio.addEventListener('playing', () => setStatus(''));
	audio.addEventListener('error', () => setStatus('could not load this mp3 (offline, or the publisher moved it)'));

	if ('mediaSession' in navigator) {   // lock-screen and headset controls
		const ms = navigator.mediaSession;
		const on = (action, fn) => { try { ms.setActionHandler(action, fn); } catch (_) { /* action unsupported */ } };
		on('play', play);
		on('pause', () => audio.pause());
		on('seekbackward', () => { seekBy(-3); play(); });
		on('seekforward', () => seekBy(3));
		on('seekto', d => { audio.currentTime = d.seekTime; });
	}

	// ---------------------------------------------------------------- speed
	let rate = Number(store.get('rate', 1)) || 1;
	function setRate(r) {
		rate = Math.round(Math.min(MAX_RATE, Math.max(MIN_RATE, r)) * 100) / 100;
		audio.playbackRate = rate;
		audio.preservesPitch = true;
		store.set('rate', rate);
		$('rate').textContent = rate.toFixed(2) + '×';
		document.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', Number(c.dataset.rate) === rate));
	}
	RATES.forEach(r => {
		const b = document.createElement('button');
		b.className = 'chip'; b.dataset.rate = String(r); b.textContent = String(r);
		b.addEventListener('click', () => setRate(r));
		$('chips').appendChild(b);
	});
	$('slower').addEventListener('click', () => setRate(rate - 0.05));
	$('faster').addEventListener('click', () => setRate(rate + 0.05));

	// ---------------------------------------------------------------- dictation
	const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	const spans = parts => parts.map(p => (p.cls ? `<span class="${p.cls}">${escapeHtml(p.ch)}</span>` : escapeHtml(p.ch))).join('');
	const LEGEND = '<div class="legend"><span class="ok">right</span><span class="near">1 jamo off</span><span class="wrong">wrong</span><span class="miss">missed</span><span class="extra">extra</span></div>';

	/** Line-card buttons: "↺ 3s" while paused (play from 3 s back), "❚❚" while playing (pause). */
	function showReplayState(btn) {
		btn.textContent = audio.paused ? '↺ 3s' : '❚❚';
		btn.setAttribute('aria-label', audio.paused ? 'Play from 3 seconds ago' : 'Pause');
	}
	const showAllReplayStates = () => document.querySelectorAll('.line .replay').forEach(showReplayState);
	['play', 'pause', 'ended', 'emptied'].forEach(ev => audio.addEventListener(ev, showAllReplayStates));

	function renderLines() {
		const box = $('lines');
		const t = current();
		box.innerHTML = '';
		if (!t) return;
		const lines = linesOf(t);
		if (!lines) {
			const why = !transcripts ? 'No transcripts loaded (see the bottom of the page).' :
				t.track.section === 'repeat' ? 'Repeat-after-me track: no transcript.' : 'No transcript for this track yet.';
			box.innerHTML = `<p class="note">${why} You can still listen, and write freely below.</p>`;
			box.appendChild(lineCard(t.key, 0, null));
			box.appendChild(speakButton(t, null));
			return;
		}
		box.insertAdjacentHTML('beforeend', `<p class="note">${lines.length} lines. Write what you hear for each, then Check.</p>`);
		lines.forEach((line, i) => box.appendChild(lineCard(t.key, i, line)));
		box.appendChild(speakButton(t, lines));
		if (scrollToLine !== null) {
			const card = box.querySelectorAll('.line')[scrollToLine];
			scrollToLine = null;
			// Just below the sticky player (it would cover a line scrolled to the top).
			if (card) setTimeout(() => window.scrollBy(0, card.getBoundingClientRect().top - $('player').getBoundingClientRect().bottom - 8), 50);
		}
	}

	/** Remember a Check of line i: the first score stays, the latest replaces the last; done = every transcript syllable right. */
	function recordCheck(key, i, r) {
		const all = store.get('chk.' + key, {}), pct = Math.round(r.score * 100), prev = all[i];
		all[i] = { first: prev ? prev.first : pct, last: pct, n: (prev ? prev.n || 1 : 0) + 1, done: r.counts.total > 0 && r.counts.ok === r.counts.total };
		store.set('chk.' + key, all);
		return all[i];
	}
	/** At most two pills: the first Check (the first attempt) and, after more Checks, the latest one (where you stopped). */
	function pillsHtml(c) {
		if (!c) return '';
		const pill = (label, pct, cls) => `<span class="pill ${cls}">${label} ${pct}%</span>`;
		return `<div class="pills">${pill('1st', c.first, 'first')}${(c.n || 1) > 1 ? pill('last', c.last, c.done ? 'last done' : 'last') : ''}</div>`;
	}

	/** Leave for a flashcard review of this line's units (fc2/); the answers are already saved, the audio position is saved now. */
	function reviewLanguage(t, i, line) {
		if (!line.units) { alert('These transcripts have no unit lists yet. On the computer run "node tools/listen_build.js transcripts", then import local/listen_transcripts.json again.'); return; }
		if (!line.units.length) { alert('No flashcards match the words in this line.'); return; }
		audio.pause();
		store.set('pos.' + t.track.url, Math.floor(audio.currentTime || 0));
		const back = location.href.split('#')[0] + '#' + new URLSearchParams({ t: t.track.url, line: String(i) });
		const q = new URLSearchParams({ review: line.units.join(','), back, title: `${t.track.set ? t.page.title : t.page.title + ' · ' + t.track.label} · Line ${i + 1}` });   // the name of an own recording is private: not in an address
		window.ListenPractice.go('../fc2/index.html?' + q);
	}

	/**
	 * "🎤 Speak these lines": hands this track's lines (the transcript, or the typed notes when there is none) to ../speech_test/
	 * through localStorage kb.speech.assignment (same site, so the text never goes into an address), with the way back here.
	 */
	function speakButton(t, lines) {
		const b = document.createElement('button');
		b.className = 'btn speak';
		b.textContent = '🎤 Speak these lines';
		b.title = 'Read the lines aloud and see if the phone\'s speech recognition understands you';
		b.addEventListener('click', () => {
			const notes = String(store.get('ans.' + t.key, {})[0] || '');
			const list = lines ? lines.map(l => ({ ko: l.ko, en: l.en || '', speaker: l.speaker || null }))
				: notes.split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(ko => ({ ko }));
			if (!list.length) { alert('Nothing to say yet: write the lines in the notes box first.'); return; }
			audio.pause();
			store.set('pos.' + t.track.url, Math.floor(audio.currentTime || 0));
			const back = location.href.split('#')[0] + '#' + new URLSearchParams({ t: t.track.url });
			const assignment = { key: t.key, title: `${t.page.title} · ${t.track.label}`, sub: lines ? 'transcript' : 'your notes', lines: list, back };
			try { localStorage.setItem('kb.speech.assignment', JSON.stringify(assignment)); } catch (_) { alert('The browser refused to store the lines (storage full or disabled).'); return; }
			window.ListenPractice.go('../speech_test/index.html');
		});
		return b;
	}

	function lineCard(key, i, line) {
		const answers = store.get('ans.' + key, {});
		const card = document.createElement('div');
		card.className = 'line';
		const who = line && line.speaker ? ` · ${escapeHtml(line.speaker)}` : '';
		card.innerHTML = `<h3><span class="lh">${line ? `Line ${i + 1}${who}<button class="btn tiny review" title="Flashcards for this line's words and grammar">📚 Review language</button>` : 'Notes'}</span><span class="score"></span></h3>
			<textarea lang="ko" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="${line ? '들은 대로 써 보세요' : ''}"></textarea>
			<div class="row"><button class="btn small replay"></button>${line ? '<button class="btn small check">Check</button><button class="btn small show">Show answer</button>' : ''}</div>
			<div class="result"></div>`;
		const ta = card.querySelector('textarea');
		const replay = card.querySelector('.replay');
		showReplayState(replay);
		// The player scrolls away under the phone keyboard: this button repeats ↺ 3s / pause next to the text box.
		// preventDefault on press keeps focus in the text box, so the keyboard stays open.
		replay.addEventListener('pointerdown', e => e.preventDefault());
		replay.addEventListener('mousedown', e => e.preventDefault());
		replay.addEventListener('click', () => { if (audio.paused) { seekBy(-3); play(); } else audio.pause(); });
		ta.value = answers[i] || '';
		let started = Boolean(ta.value.trim());
		ta.addEventListener('input', () => {
			const a = store.get('ans.' + key, {}); a[i] = ta.value; store.set('ans.' + key, a);
			if (!started && ta.value.trim()) { started = true; labelOptions(); }   // the track is now 📝 started
		});
		if (!line) return card;
		const result = card.querySelector('.result'), score = card.querySelector('.score');
		card.querySelector('.review').addEventListener('click', () => reviewLanguage(current(), i, line));
		const showCheck = (r, c) => {
			score.textContent = c.last + '%';
			result.innerHTML = `<span class="lbl">Transcript</span>${spans(r.expected)}
				<span class="lbl">You wrote</span>${spans(r.typed)}${LEGEND}
				${line.en ? `<div class="en">${escapeHtml(line.en)}</div>` : ''}${pillsHtml(c)}`;
		};
		card.querySelector('.check').addEventListener('click', () => {
			if (!ta.value.trim()) { result.innerHTML = '<span class="note">Write something first (or use Show answer).</span>'; return; }
			const r = window.ListenCompare.compare(line.ko, ta.value);
			showCheck(r, recordCheck(key, i, r));
			labelOptions();
		});
		const saved = store.get('chk.' + key, {})[i];   // checked before (e.g. back from a line review): show where it stood
		if (saved && ta.value.trim()) showCheck(window.ListenCompare.compare(line.ko, ta.value), saved);
		card.querySelector('.show').addEventListener('click', () => {
			result.innerHTML = `<span class="lbl">Transcript</span>${escapeHtml(line.ko)}${line.en ? `<div class="en">${escapeHtml(line.en)}</div>` : ''}`;
		});
		return card;
	}

	// ---------------------------------------------------------------- start
	/** "build 15c20d95 · 2026-11-19 19:51" from version.js (written by tools/stamp.js), local time: tells a stale phone cache apart. */
	(function showBuild() {
		const v = window.ListenVersion, p = n => String(n).padStart(2, '0');
		if (!v) { $('build').textContent = 'build unknown (version.js did not load)'; return; }
		const t = new Date(v.built);
		$('build').textContent = `build ${v.hash} · ${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
	})();
	// go: leaving the page (test/listen_practice_test.js replaces it to see where the page would go; jsdom cannot navigate).
	window.ListenPractice = { go: url => { location.href = url; } };
	loadTranscripts();
	setRate(rate);
	if (Sets && Sets.supported()) {
		Sets.list().catch(err => { $('tstatus').textContent += ' Your own recordings could not be read: ' + err.message; return []; }).then(buildSelect);
	} else buildSelect([]);
})();
