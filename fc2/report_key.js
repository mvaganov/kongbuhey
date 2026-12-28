/**
 * fc2/report_key.js - the signing key of the developer's phone, so tools/user_reports.js can tell its User Reports from anyone else's
 * (browser global FC2ReportKey, or CommonJS for tools and tests). The app's code is public and anyone may add to the report inbox, so a
 * keyword or a device label proves nothing; a signature does.
 *
 * ECDSA P-256. The key pair is made on the phone and kept in its localStorage (<ns>reportkey), never in a backup, a cloud save or a
 * report. A signed report carries the public key and the signature over the exact text that was signed (body), because the database
 * reorders object keys. The laptop trusts a key by its code: 16 characters (80 bits) of the public key's SHA-256, read off the phone's
 * screen by its owner (tools/user_reports.js trust <code>). A key nobody trusted signs too, but its reports count as ordinary ones.
 */
(function() {
'use strict';

const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', hash: 'SHA-256' };
const PREFIX = 'fc2-report-v1\n';   // signed along with the body: a signature made for this can mean nothing else
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford: no I, L, O, U
const bytes = text => new TextEncoder().encode(text);
const toB64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** What the code is the hash of. */
const publicText = pub => `${pub.x}.${pub.y}`;
/** The first 80 bits of a SHA-256 (array-like of bytes) -> "XXXX-XXXX-XXXX-XXXX". */
function codeOf(hash) {
	let out = '', bits = 0, n = 0;
	for (const b of Array.from(hash).slice(0, 10)) { bits = (bits << 8) | b; n += 8; while (n >= 5) { n -= 5; out += B32[(bits >> n) & 31]; bits &= (1 << n) - 1; } }
	return out.match(/.{4}/g).join('-');
}
/** A code as someone typed it (any case, spaces, O for 0, I or L for 1) -> its standard form, or null. */
function readCode(s) {
	const t = String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
	return t.length === 16 && Array.from(t).every(c => B32.includes(c)) ? t.match(/.{4}/g).join('-') : null;
}
/** A new key: { jwk (private), pub: { x, y }, code }. subtle: window.crypto.subtle (https or localhost only). */
async function create(subtle) {
	const pair = await subtle.generateKey(ALG, true, ['sign', 'verify']), jwk = await subtle.exportKey('jwk', pair.privateKey), pub = { x: jwk.x, y: jwk.y };
	return { jwk, pub, code: codeOf(new Uint8Array(await subtle.digest('SHA-256', bytes(publicText(pub))))) };
}
/** The signed form of a report: { body, pub, sig }. */
async function sign(subtle, key, report) {
	const body = JSON.stringify(report), k = await subtle.importKey('jwk', key.jwk, ALG, false, ['sign']);
	return { body, pub: key.pub, sig: toB64u(await subtle.sign(SIGN, k, bytes(PREFIX + body))) };
}

const api = { PREFIX, publicText, codeOf, readCode, create, sign };
if (typeof window !== 'undefined') window.FC2ReportKey = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
