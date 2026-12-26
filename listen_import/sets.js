/**
 * listen_import/sets.js - the user's own practice sets (an mp3 plus its script), kept only in this browser.
 * Browser global KBSets, or require() in Node (test/listen_import_test.js; tools/listen_build.js uses unitsOf).
 *
 * parseScript, unitsOf: pure. list, save, audio, remove: storage, in IndexedDB "KongbuheyMySets" (an mp3 is too big for
 * localStorage). Two stores, so listing sets does not load their audio:
 *   sets  { id, title, created, size, duration, lines: [{ speaker, ko, en, units }] }
 *   audio { id, type, data: ArrayBuffer }   (bytes, not a Blob: some phone browsers lose stored Blobs)
 * listen_practice/ shows a set as a track with url "my:<id>" and progress key "my|<id>"; nothing here is ever uploaded.
 */
(function (root) {
	'use strict';
	const DB = 'KongbuheyMySets', HANGUL = /\p{Script=Hangul}/u;
	const SPEAKER = /^([^:：]{1,12})[:：]\s+(.+)$/;   // "name: text"; the space keeps a time like 3:00 out
	const SENTENCE_END = /(?<=[.?!…]["'”’)]*)\s+/u;

	/**
	 * Script text -> lines [{ speaker, ko, en }]. One text line each, or one per sentence with split. A text line without Hangul is the
	 * English of the line above; a line with English is never split (the English belongs to all of it). Blank lines are skipped.
	 */
	function parseScript(text, split) {
		const lines = [];
		for (const raw of String(text || '').normalize('NFC').replace(/^\uFEFF/, '').split(/\r?\n/)) {
			const s = raw.trim();
			if (!s) continue;
			if (!HANGUL.test(s)) {
				const last = lines[lines.length - 1];
				if (last) last.en = (last.en ? last.en + ' ' : '') + s;
				continue;
			}
			const m = s.match(SPEAKER);
			lines.push({ speaker: m ? m[1].trim() : null, ko: m ? m[2] : s, en: '' });
		}
		if (!split) return lines;
		return lines.flatMap(l => (l.en ? [l] : l.ko.split(SENTENCE_END).filter(ko => HANGUL.test(ko)).map(ko => ({ ...l, ko }))));
	}

	/** Unit ids (data.js) in one line of Korean, vocabulary then grammar, each once, as korean/analyzer finds them. */
	function unitsOf(ko, analyzer, idColumn) {
		const r = analyzer.analyzePassage(ko, 'line');
		return [...new Set([...r.knownVocab, ...r.knownGrammar].map(x => x.unit[idColumn]))];
	}

	const urlOf = id => 'my:' + id;
	const keyOf = id => 'my|' + id;

	// ---------------------------------------------------------------- storage
	let opening = null;
	const supported = () => { try { return Boolean(root.indexedDB); } catch (_) { return false; } };   // reading it can throw when storage is blocked
	function open() {
		if (!supported()) return Promise.reject(new Error('this browser has no storage for recordings (private window?)'));
		if (!opening) {
			opening = new Promise((resolve, reject) => {
				const r = root.indexedDB.open(DB, 1);
				r.onupgradeneeded = () => { for (const s of ['sets', 'audio']) r.result.createObjectStore(s, { keyPath: 'id' }); };
				r.onsuccess = () => resolve(r.result);
				r.onerror = () => reject(r.error);
			});
			opening.catch(() => { opening = null; });
		}
		return opening;
	}
	/** Runs work(store lookup) in one transaction; resolves with its request's result once the transaction is complete. */
	async function run(mode, work) {
		const db = await open();
		return new Promise((resolve, reject) => {
			const tx = db.transaction(['sets', 'audio'], mode);
			const req = work(name => tx.objectStore(name));
			tx.oncomplete = () => resolve(req && req.result);
			tx.onerror = tx.onabort = () => reject(tx.error || new Error('storage failed (full?)'));
		});
	}

	/** Every set, newest first, without audio. */
	const list = async () => (await run('readonly', s => s('sets').getAll())).sort((a, b) => b.created - a.created);
	const save = (set, data, type) => run('readwrite', s => { s('audio').put({ id: set.id, type, data }); s('sets').put(set); });
	const remove = id => run('readwrite', s => { s('audio').delete(id); s('sets').delete(id); });
	/** The recording as a Blob, or null. */
	async function audio(id) {
		const a = await run('readonly', s => s('audio').get(id));
		return a ? new root.Blob([a.data], { type: a.type }) : null;
	}

	const api = { parseScript, unitsOf, urlOf, keyOf, supported, list, save, remove, audio };
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
	else root.KBSets = api;
})(typeof window !== 'undefined' ? window : this);
