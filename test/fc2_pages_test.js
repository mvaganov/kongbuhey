#!/usr/bin/env node
/**
 * fc2 page wiring (static, well under a second). Catches the "stale/missing script tag" class of bug that jsdom playthroughs miss
 * when the test machine has the right files but the page does not load them:
 *  - every <script src> in fc2/index.html points at a file that exists, with no duplicates;
 *  - every fc2/*.js file is loaded by index.html (a new module that was never added);
 *  - every FC2-prefixed window global that fc2 scripts read is assigned (window.X = ...) by some script index.html loads.
 * Also listen_practice/ and exam/, the other pages tools/stamp.js stamps: consistent ?v= hash, own scripts exist and are all loaded (local/ is private, may be absent),
 * and every top-level folder with an index.html is either stamped (stamp.js PAGES) or exempt with a reason (UNSTAMPED).
 *
 * @stage apps
 * @name fc2 Page Wiring
 * @order 30
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const PAGE_DIR = path.join(ROOT, 'fc2');

let passed = 0, failed = 0;
const assert = (c, m) => { if (c) { passed++; console.log(`  [PASS] ${m}`); } else { failed++; console.error(`  [FAIL] ${m}`); } };

console.log('======================================================');
console.log('         FC2 PAGE WIRING (static script checks)       ');
console.log('======================================================');

const html = fs.readFileSync(path.join(PAGE_DIR, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/<script[^>]*\ssrc="([^"?]+)(?:\?[^"]*)?"/g)].map(m => m[1]);
function text0(f) { return fs.readFileSync(path.join(PAGE_DIR, f), 'utf8'); }
const files = srcs.map(s => path.resolve(PAGE_DIR, s));

// Stamp consistency (tools/stamp.js, which test.js runs last once everything passed): every ?v= equals the hash in version.js.
const stampHash = (text0('version.js').match(/hash: '([0-9a-f]+)'/) || [])[1];
const vers = [...html.matchAll(/(?:src|href)="(?!https?:)[^"]*\?v=([0-9a-f]+)"/g)].map(m => m[1]);
assert(Boolean(stampHash) && vers.length > 0 && vers.every(v => v === stampHash), `every stamped script/stylesheet tag carries the build hash in version.js (${stampHash}, ${vers.length} tags)`);
const missing = srcs.filter((s, i) => !fs.existsSync(files[i]));
assert(srcs.length > 0 && missing.length === 0, `every script tag points at an existing file${missing.length ? ' (missing: ' + missing.join(', ') + ')' : ''}`);
assert(new Set(files).size === files.length, 'no script is loaded twice');

const own = fs.readdirSync(PAGE_DIR).filter(f => f.endsWith('.js'));
const unloaded = own.filter(f => !files.includes(path.join(PAGE_DIR, f)));
assert(unloaded.length === 0, `every fc2/*.js file is loaded by index.html${unloaded.length ? ' (not loaded: ' + unloaded.join(', ') + ')' : ''}`);

const text = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const assigned = new Set();
for (const f of files) for (const m of text(f).matchAll(/window\.([A-Za-z_$][\w$]*)\s*=[^=]/g)) assigned.add(m[1]);
const problems = [];
for (const f of files.filter(f => f.startsWith(PAGE_DIR + path.sep))) {
	const used = new Set([...text(f).matchAll(/window\.((?:FC2|fc2)[\w$]*)/g)].map(m => m[1]));
	for (const name of used) if (!assigned.has(name)) problems.push(`${path.basename(f)} uses window.${name}, which no loaded script assigns`);
}
assert(problems.length === 0, `every FC2-prefixed window global that fc2 scripts use is defined by a loaded script${problems.length ? '\n    ' + problems.join('\n    ') : ''}`);

// The other stamped pages (listen_practice, exam): stamp consistency, existing own scripts (../local/ files are private and optional),
// and every own *.js file loaded.
for (const dir of ['listen_practice', 'exam', 'speech_test', 'listen_import']) {
	const LP = path.join(ROOT, dir);
	const lpHtml = fs.readFileSync(path.join(LP, 'index.html'), 'utf8');
	const lpVersion = path.join(LP, 'version.js');
	const lpHash = ((fs.existsSync(lpVersion) ? fs.readFileSync(lpVersion, 'utf8') : '').match(/hash: '([0-9a-f]+)'/) || [])[1];
	const lpVers = [...lpHtml.matchAll(/(?:src|href)="(?!https?:)[^"]*\?v=([0-9a-f]+)"/g)].map(m => m[1]);
	assert(Boolean(lpHash) && lpVers.length > 0 && lpVers.every(v => v === lpHash), `${dir}: every stamped tag carries the build hash in version.js (${lpHash}, ${lpVers.length} tags)`);
	const lpSrcs = [...lpHtml.matchAll(/<script[^>]*\ssrc="([^"?]+)(?:\?[^"]*)?"/g)].map(m => m[1]);
	const lpMissing = lpSrcs.filter(s => !s.includes('local/') && !fs.existsSync(path.resolve(LP, s)));
	assert(lpMissing.length === 0, `${dir}: every non-private script tag points at an existing file${lpMissing.length ? ' (missing: ' + lpMissing.join(', ') + ')' : ''}`);
	const lpUnloaded = fs.readdirSync(LP).filter(f => f.endsWith('.js') && !lpSrcs.some(s => path.resolve(LP, s) === path.join(LP, f)));
	assert(lpUnloaded.length === 0, `${dir}: every ${dir}/*.js file is loaded by index.html${lpUnloaded.length ? ' (not loaded: ' + lpUnloaded.join(', ') + ')' : ''}`);
}

// Every page folder decides on the stamp: a new phone page without it would let the phone mix stale and fresh files.
const { PAGES, UNSTAMPED } = require('../tools/stamp.js');
const pageDirs = fs.readdirSync(ROOT, { withFileTypes: true })
	.filter(d => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules' && d.name !== 'local' && fs.existsSync(path.join(ROOT, d.name, 'index.html')))
	.map(d => d.name);
const undecided = pageDirs.filter(d => !PAGES.some(p => p.dir === d) && !(d in UNSTAMPED));
assert(undecided.length === 0, `every page folder is stamped or exempt in tools/stamp.js${undecided.length ? ' (add to PAGES, or to UNSTAMPED with a reason: ' + undecided.join(', ') + ')' : ''}`);
const gone = Object.keys(UNSTAMPED).filter(d => !pageDirs.includes(d));
assert(gone.length === 0, `every UNSTAMPED entry is an existing page folder${gone.length ? ' (remove: ' + gone.join(', ') + ')' : ''}`);

console.log(`\nfc2 pages: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
