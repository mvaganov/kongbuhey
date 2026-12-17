#!/usr/bin/env node
/**
 * test/homonyms_test.js - data/homonyms.js loads, has more than 2,000 tokens, and every confusable link (`_token`) points at a
 * token that exists.
 *
 * @stage data
 * @name Homonym dictionary
 * @order 30
 */
'use strict';
const T = require('./harness.js')('homonyms');
const { HOMONYMS } = require('../data/homonyms.js');
T.check(HOMONYMS && typeof HOMONYMS === 'object', 'homonyms.js exports a HOMONYMS object');
const n = Object.keys(HOMONYMS).length;
T.check(n > 2000, `homonyms.js has more than 2,000 tokens (has ${n.toLocaleString()})`);
const broken = [];
for (const [token, entries] of Object.entries(HOMONYMS)) for (const e of entries) {
	if (typeof e === 'string' && e.startsWith('_') && !HOMONYMS[e.substring(1)]) broken.push(`token '${token}': target '${e.substring(1)}' does not exist`);
}
T.check(!broken.length, 'every confusable link points at an existing token', broken.slice(0, 10).join('\n'));
T.done();
