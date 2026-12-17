#!/usr/bin/env node
/**
 * test/schema_taxonomy_test.js - the semantic tag taxonomy (schema_analysis.js): refreshes data/schema_summary.json (written only
 * when it changed; with --repo the real repo's copy) and checks it is valid; no ghost tag specs (verb_argument_specs.js tags no
 * unit has), no invalid selection-whitelist entries, no unregistered or mis-cased selection tags, no starved candidate pools.
 *
 * @stage data
 * @name Schema taxonomy and tag hygiene
 * @order 20
 * @args-default --repo {repo}
 * @args-full --repo {repo}
 */
'use strict';
const path = require('path');
const T = require('./harness.js')('schema taxonomy');
const schemaAnalysis = require('../schema_analysis.js');

// Refreshed every run, so tag edits never leave it stale (it once was refreshed only when the unit count changed, 2026-12-12).
const summary = schemaAnalysis.updateSchemaSummary(path.join(T.repo, 'data', 'schema_summary.json'));
T.check(summary && summary.totalUnits && summary.partsOfSpeech.length > 0, 'data/schema_summary.json is valid and non-empty');

const audit = schemaAnalysis.auditSemanticTaxonomy(path.resolve(__dirname, '..', 'data', 'data.js'));
T.check(!audit.ghostSpecs.length, `no ghost specifications (${audit.ghostSpecs.length} target tags no unit has; verb_argument_specs.js must use tags present in data.js)`,
	audit.ghostSpecs.map(g => `  - [${g.source}] tag '${g.tag}' (field: ${g.field}) matches 0 units`).join('\n'));
const wl = audit.invalidWhitelistEntries || [];
T.check(!wl.length, `no invalid selection-whitelist entries (${wl.length}; each needs a written rationale and a deterministic check)`,
	wl.map(e => `  - tag '${e.tag}': ${e.error}`).join('\n'));
T.check(!(audit.unregisteredSelectionTags > 0), `no unregistered selection tags (${audit.unregisteredSelectionTags} verbs; register the frame in verb_argument_specs.js or fix the tags)`,
	(audit.unregisteredList || []).slice(0, 5).map(u => `  - ${u.pos} '${u.korean}' (ID ${u.id}): '${u.tag}' not in ${u.expectedIn}`).join('\n'));
T.check(!(audit.starvedVerbs > 0), `no starved candidate pools (${audit.starvedVerbs} verbs with 0 candidate nouns; add compatible nouns or adjust the tags)`,
	(audit.starvedList || []).slice(0, 5).map(s => `  - ${s.pos} '${s.korean}' (ID ${s.id}) constraint: ${s.constraint}`).join('\n'));
T.check(!audit.casingInconsistencies.length, `no tag casing collisions (${audit.casingInconsistencies.length}; normalize to snake_case)`,
	audit.casingInconsistencies.map(c => `  - '${c.normalized}': ${c.variants.map(v => `'${v.tag}' (${v.count})`).join(' vs ')}`).join('\n'));
T.note(`${summary.partsOfSpeech.length} POS, ${summary.semanticTags.length} tags${summary.written ? '; data/schema_summary.json refreshed' : ''}`);
T.done();
