/**
 * listen_import/app.js - make a private practice set from an mp3 and its script, on the phone: it then shows up in
 * listen_practice/ (dictation, "Review language") and speech_test/ (read aloud), in this browser only.
 *
 * Storage and script format: sets.js. The words and grammar of each line are found here with korean/analyzer (the scripts
 * index.html loads), as tools/listen_build.js does for the book. Never put script text in this folder: it is published.
 */
(function () {
	'use strict';
	const $ = id => document.getElementById(id);
	const Sets = window.KBSets;
	const LISTEN = '../listen_practice/index.html';
	const escapeHtml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	const setStatus = text => { $('status').textContent = text; };
	const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
	const baseName = f => f.name.replace(/\.[^.]*$/, '');

	const readBytes = file => new Promise((resolve, reject) => {
		const r = new FileReader();
		r.onload = () => resolve(r.result);
		r.onerror = () => reject(new Error('could not read ' + file.name));
		r.readAsArrayBuffer(file);
	});
	/** UTF-8, or the old Korean Windows encoding when the bytes are not valid UTF-8. */
	function decode(bytes) {
		try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (_) { return new TextDecoder('euc-kr').decode(bytes); }
	}
	/** Length in seconds; rejects when this browser cannot play the file (better now than on the listening page). */
	function audioLength(blob) {
		return new Promise((resolve, reject) => {
			const a = document.createElement('audio'), url = URL.createObjectURL(blob);
			const end = (f, v) => { clearTimeout(timer); URL.revokeObjectURL(url); f(v); };
			const timer = setTimeout(() => end(reject, new Error('the recording did not load')), 15000);
			a.preload = 'metadata';
			a.onloadedmetadata = () => end(resolve, isFinite(a.duration) ? a.duration : 0);
			a.onerror = () => end(reject, new Error('this browser cannot play that audio file'));
			a.src = url;
		});
	}

	// ---------------------------------------------------------------- the form
	const parsed = () => Sets.parseScript($('text').value, $('split').checked);
	function preview() {
		const lines = parsed();
		$('count').textContent = lines.length ? `${lines.length} lines to practise:` : '';
		$('preview').innerHTML = lines.map(l => `<li>${l.speaker ? `<b>${escapeHtml(l.speaker)}</b> ` : ''}${escapeHtml(l.ko)}${l.en ? `<div class="en">${escapeHtml(l.en)}</div>` : ''}</li>`).join('');
	}
	$('text').addEventListener('input', preview);
	$('split').addEventListener('change', preview);
	$('script').addEventListener('change', async () => {
		const file = $('script').files[0];
		if (!file) return;
		try {
			$('text').value = decode(await readBytes(file));
			if (!$('title').value.trim()) $('title').value = baseName(file);
			preview();
		} catch (err) { setStatus(err.message); }
	});

	$('make').addEventListener('click', async () => {
		const file = $('mp3').files[0], lines = parsed();
		if (!file) { setStatus('Choose the recording (mp3) first.'); return; }
		if (!lines.length) { setStatus('Add the Korean script first.'); return; }
		$('make').disabled = true;
		setStatus('Working…');
		try {
			const data = await readBytes(file), type = file.type || 'audio/mpeg';
			const duration = await audioLength(new Blob([data], { type }));
			for (const l of lines) l.units = Sets.unitsOf(l.ko, window.koreanAnalyzer, window.DATA_SCHEMA.Id);
			const created = Date.now(), id = created.toString(36) + Math.random().toString(36).slice(2, 6);
			await Sets.save({ id, title: $('title').value.trim() || baseName(file), created, size: file.size, duration, lines }, data, type);
			// Ask the browser not to clear this site's storage when the phone runs low on space.
			if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
			for (const f of ['mp3', 'script', 'title', 'text']) $(f).value = '';
			preview();
			await showSets();
			setStatus('Ready: see "My practice sets".');
			if ($('sets').scrollIntoView) $('sets').scrollIntoView({ block: 'center' });
		} catch (err) { setStatus('Not saved: ' + err.message); }
		$('make').disabled = false;
	});

	// ---------------------------------------------------------------- the sets
	const listenHref = set => LISTEN + '#' + new URLSearchParams({ t: Sets.urlOf(set.id) });
	function speak(set) {
		const lines = set.lines.map(({ ko, en, speaker }) => ({ ko, en, speaker }));
		const assignment = { key: Sets.keyOf(set.id), title: set.title, sub: 'my script', lines, back: new URL(listenHref(set), location.href).href };
		try { localStorage.setItem('kb.speech.assignment', JSON.stringify(assignment)); } catch (_) { setStatus('The browser refused to store the lines (storage full or disabled).'); return; }
		window.ListenImport.go('../speech_test/index.html');
	}
	async function remove(set) {
		if (!confirm(`Delete "${set.title}" from this browser, with its recording, answers and scores? This cannot be undone.`)) return;
		try {
			await Sets.remove(set.id);
			const key = Sets.keyOf(set.id);
			for (const k of ['kb.listen.ans.' + key, 'kb.listen.chk.' + key, 'kb.listen.pos.' + Sets.urlOf(set.id), 'kb.speech.res.' + key]) localStorage.removeItem(k);
			const a = JSON.parse(localStorage.getItem('kb.speech.assignment') || 'null');
			if (a && a.key === key) localStorage.removeItem('kb.speech.assignment');   // it holds the script text
			await showSets();
		} catch (err) { setStatus('Not deleted: ' + err.message); }
	}
	async function showSets() {
		const sets = await Sets.list();
		$('sets').innerHTML = sets.length ? '' : '<p class="note">None yet.</p>';
		for (const set of sets) {
			const card = document.createElement('div');
			card.className = 'line';
			card.innerHTML = `<h3><span class="name">${escapeHtml(set.title)}</span><span>${set.lines.length} lines · ${mmss(set.duration)} · ${(set.size / 1048576).toFixed(1)} MB</span></h3>
				<div class="row"><a class="btn small go" href="${escapeHtml(listenHref(set))}">🎧 Listen</a><button class="btn small speak-set">🎤 Speak</button><button class="btn small del" aria-label="Delete">🗑</button></div>`;
			card.querySelector('.speak-set').addEventListener('click', () => speak(set));
			card.querySelector('.del').addEventListener('click', () => remove(set));
			$('sets').appendChild(card);
		}
	}

	(function showBuild() {
		const v = window.ListenImportVersion;
		$('build').textContent = v ? `build ${v.hash} · ${v.built.slice(0, 16).replace('T', ' ')} UTC` : 'build unknown (version.js did not load)';
	})();
	// go: leaving the page (the test replaces it; jsdom cannot navigate). ready: the first list is on screen.
	window.ListenImport = {
		go: url => { location.href = url; },
		ready: showSets().catch(err => { $('make').disabled = true; setStatus('Cannot store recordings here: ' + err.message); })
	};
	preview();   // a reload may keep the typed text
})();
