#!/usr/bin/env node
if (typeof require === 'function' && typeof module !== 'undefined' && require.main === module) require('./tools/exit_log.js').watch('select.js'); // failed runs -> test.js report

/**
 * select.js - SQL-like query and data manipulation CLI tool for kongbuhey's data.js.
 *
 * Pure JavaScript, no external dependencies.
 *
 * Capabilities:
 *   - SELECT: Extract subsets of KR_EN_languageUnits by columns, with WHERE, ORDER BY, LIMIT, OFFSET.
 *   - UPDATE: Update language units in data.js from an edited file (JSON, JSONL, TSV) or inline SQL.
 *   - INSERT: Add new language units to data.js from a file or inline SQL.
 *   - COUNT, AUDIT (semantic selection rules, tools/unit_semantics.js).
 * There is no DELETE and no ADD column, on purpose: a unit's Id is its row index, so removing a row would shift every later
 * Id and break every reference to it (merge duplicates with tools/merge_units.js, which leaves an alias row). Schema
 * changes are a codemod, agreed with the owner first (CLAUDE.md).
 *
 * Library code: tools/data_file.js (schema, rows, data.js as text, input files), tools/js_literal.js (bracket-aware
 * scanning), tools/unit_semantics.js (validation of each written unit).
 *
 * Output Formats: json (default), jsonl, tsv, table, raw
 */
function printHelp() {
	console.log(`select.js - SQL-like CLI for data.js KR_EN_languageUnits (pure JS, zero dependencies)

USAGE:
  node select.js <COMMAND> [OPTIONS]

COMMANDS:
  SELECT <cols|*> [WHERE <cond>] [ORDER BY <col> [ASC|DESC]] [LIMIT <n>] [OFFSET <n>] [FORMAT <fmt>]
  COUNT [WHERE <cond>]                      Count matching rows (returns single int)
  UPDATE [cols...] FROMFILE <file>          Update matching rows by Id (or Korean)
  UPDATE [KR_EN_languageUnits] SET <col>=<val> [WHERE <cond>]
  INSERT FROMFILE <file> [--source <tag>] [--force]   Insert units (JSON/TSV); each gets the next free Id (a differing Id is reported). A unit whose
                                            Korean nearly matches an existing one (parentheticals, spaces, ~/- ignored) is held
                                            in pending_confirmation.txt (the rest are inserted; exit 1; commits are blocked while
                                            it exists). Remove the real duplicates there, then INSERT FROMFILE that file --force
                                            (skips the check and deletes the file).
  INSERT INTO KR_EN_languageUnits (<cols>) VALUES (<vals>)   One unit, same checks as INSERT FROMFILE
  AUDIT [SEMANTIC]                          Audit verbs for semantic rule coverage and starvation
  (No DELETE or ADD column: Ids are row indices, so deleting shifts every later Id. Merge duplicates with
  tools/merge_units.js; change the schema with a codemod, agreed first.)

OPTIONS:
  --source, -s <tag>   Curriculum source for inserted units (default: \`::YYYYMMDD\`)
  --format <fmt>       tsv, jsonl, json, table, raw
                       (Auto: TSV if complexity <= 8, else JSONL. JSON used only when explicitly requested.)
  --summary [n]        Truncate large results after n rows (default: 5) with a '... [{n} more rows truncated]' suffix
  --strict             Fail fast with error on semantic diversity warnings or unregistered tags
  --dry-run            Preview changes without modifying data.js
  --force              INSERT: skip the near-duplicate check (for a reviewed pending_confirmation.txt)
  --no-samples         After INSERT, skip the 3 generated sample sentences per new unit (tools/new_unit_samples.js)
  -v, --verbose        Include detailed operation messages (quiet by default on mutations)
  --data <path>        Custom data file (default: ./data.js)
  --locate [ids|ko..]  Line-range column (default ON) / lookup shortcut; disable with --locate=false or --locoff

SCHEMA COLUMNS (aliases: id, ko, en, pos, tags, disambig, conj, src, score, formality, honorific, sd, sv):
  0. Id (int, PK)               6. Conjugation (str rule or array of formulas)
  1. Korean (str)               7. Source (curriculum tag, e.g. SUOBI01, class2012)
  2. English (str)              8. PriorityScore (int 1-5, TOPIK learner tier)
  3. PartofSpeech (str)         9. FormalityLevel (str)
  4. SemanticTags (str[])      10. HonorificRules (str)
  5. Disambiguation (str)      11. SemanticData (JSON str, e.g. {"domain":"...","en":{...}})

WHERE OPERATORS:
  =, !=, <, >, <=, >=, AND, OR, LIKE '%pat%', NOT LIKE, CONTAINS 'tag', NOT CONTAINS, IN ('a','b'), NOT IN,
  IS EMPTY, IS NOT EMPTY (also tags = [] / tags != []): an empty tag list, string, array or object (also sd.<key>)

LINE LOCATION (--locate, ON by default):
  Every SELECT result gets a trailing virtual "Line" column: the 1-based line RANGE of that unit in data.js
  (e.g. "578-578", or "578-583" if the entry is split across lines). LLM AGENTS: use it with your normal
  read-file-by-line-number / edit-by-line-range tools instead of the SQL-like UPDATE interface.
  Example to look up line numbers only: \`node select.js --locate 125 먹다 "-(으)ㄹ 수 있다"\` (ids, headwords, or grammar
  as written anywhere: ~/- and spaces ignored, each "/" alternative tried, else headwords containing it, e.g. "수 있다")
  Turn the column off: --locate=false | --locate false | --locoff | --noloc | --no-locate
  Line numbers go stale after any edit that adds/removes lines; re-run select.js before the next edit.
  After hand-editing data.js, run node test.js. UPDATE via select.js collapses a split entry to one line.

Examples:
  Find next ID:  node select.js "SELECT Id ORDER BY Id DESC LIMIT 1"
  Line numbers:  node select.js "SELECT Line WHERE Korean = 먹다"
  Count rows:    node select.js "COUNT WHERE Source = 'class2012'"
  Query to TSV:  node select.js "SELECT Id, Korean, English WHERE Source = 'SUOBI01'"
  Export subset: node select.js "SELECT Id, Korean, SemanticData WHERE Id < 50" > output.txt
  Update back:   node select.js UPDATE Korean, SemanticData FROMFILE output.txt
  Insert batch:  node select.js INSERT FROMFILE new_units.json --source class2012 --dry-run
  Insert one (full column names, then the same with abbreviations; arrays and objects unquoted, PriorityScore required):
                 node select.js "INSERT INTO KR_EN_languageUnits (Korean, English, PartofSpeech, SemanticTags, PriorityScore, SemanticData) VALUES ('삼각형', 'triangle', 'Noun', [\\"shape\\", \\"drawable\\"], 3, {\\"domain\\": \\"shape\\"})" --source class2021 --dry-run
                 node select.js "INSERT INTO KR_EN_languageUnits (ko, en, pos, tags, ps, sd) VALUES ('삼각형', 'triangle', 'Noun', [\\"shape\\", \\"drawable\\"], 3, {\\"domain\\": \\"shape\\"})" --source class2021 --dry-run
  Inspect tag:   node select.js "SELECT Id, Korean WHERE SemanticTags CONTAINS 'food' LIMIT 10"
  Query JSON:    node select.js "SELECT Id, Korean, sd.domain, sd.polarity WHERE sd.domain = 'age'"
  Set tags:      node select.js UPDATE SET 'tags=["direction","place","location"]' WHERE "Id IN (2087,2088,2089)" --dry-run
                 (an array; the output says how many rows matched and how many changed. Copy the tags of a similar unit.)
  Untagged nouns (generic objects to the generator: "북쪽을 샀어요"; test/data_integrity_test.js refuses them):
                 node select.js "SELECT Id, Korean, Source WHERE PartofSpeech = 'Noun' AND tags IS EMPTY"
  Any untagged unit, by part of speech:
                 node select.js "COUNT WHERE tags = [] AND PartofSpeech != 'Alias'"
`);
}

const fs = require('fs');
const path = require('path');
const { findUnitsByText, isOptionArg } = require('./tools/unit_lookup.js');
const { splitTopLevel } = require('./tools/js_literal.js');
const {
	DATA_FILE_PATH, LINE_COLUMN, schemaColumns, normalizeColumnName, getDefaultSource, loadData, unitToRecord,
	formatUnitLine, buildUnitFromRecord, getUnitLineIndices, getUnitLineRanges, formatLineRange, collapseRange,
	parseInputFile, writeDataFile
} = require('./tools/data_file.js');
const { validateLanguageUnitSemanticSelection, auditSemanticRules } = require('./tools/unit_semantics.js');

// --- WHERE Clause Evaluation ---
function matchLike(str, pattern) {
	if (str === null || str === undefined) return false;
	const regexPattern = "^" + String(pattern)
		.replace(/[.+^${}()|[\]\\]/g, '\\$&')
		.replace(/%/g, '.*')
		.replace(/_/g, '.') + "$";
	return new RegExp(regexPattern, 'i').test(String(str));
}

/** A column's raw value for IS EMPTY: a schema column, or sd.<key> (SemanticData). */
function columnValue(unit, colName, DATA_SCHEMA) {
	const name = String(colName).replace(/^[`'"]|[`'"]$/g, '');
	if (name.includes('.')) {
		const [root, ...keys] = name.split('.');
		let v = unit[DATA_SCHEMA[normalizeColumnName(root)]];
		if (typeof v === 'string') { try { v = JSON.parse(v); } catch (_) { v = null; } }
		for (const k of keys) v = v && typeof v === 'object' ? v[k] : undefined;
		return v;
	}
	return unit[DATA_SCHEMA[normalizeColumnName(name)]];
}
/** Empty: missing, '', an empty array or Set, an object with no keys. */
function isEmptyValue(v) {
	if (v === undefined || v === null) return true;
	if (v instanceof Set) return v.size === 0;
	if (Array.isArray(v)) return v.length === 0;
	if (typeof v === 'object') return Object.keys(v).length === 0;
	return String(v).trim() === '';
}

function evaluatePredicate(unit, colName, op, valStr, DATA_SCHEMA) {
	let unitVal;
	let isArrayVal = false;
	const isJsonPath = colName.includes('.');

	if (isJsonPath) {
		const parts = colName.split('.');
		const rootCol = normalizeColumnName(parts[0]);
		if (rootCol === 'SemanticData' || rootCol === 'SemanticVector') {
			const raw = unit[DATA_SCHEMA.SemanticData];
			let parsed = null;
			if (typeof raw === 'object' && raw !== null) parsed = raw;
			else if (typeof raw === 'string' && raw.trim()) {
				try { parsed = JSON.parse(raw); } catch (_) { parsed = null; }
			}
			let cur = parsed;
			for (const p of parts.slice(1)) {
				cur = (cur && typeof cur === 'object') ? cur[p] : undefined;
			}
			unitVal = cur;
			if (Array.isArray(unitVal)) isArrayVal = true;
		} else {
			return false;
		}
	} else {
		const canonical = normalizeColumnName(colName);
		if (!canonical) return false;

		if (canonical === 'Id') {
			unitVal = unit[DATA_SCHEMA.Id];
		} else if (canonical === 'SemanticTags') {
			unitVal = unit[DATA_SCHEMA.SemanticTags];
			isArrayVal = true;
		} else {
			const idx = DATA_SCHEMA[canonical];
			unitVal = idx !== undefined ? unit[idx] : undefined;
		}
	}

	// Clean value
	let val = valStr.trim();
	if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
		val = val.substring(1, val.length - 1);
	}

	const upperOp = op.toUpperCase().replace(/\s+/g, ' ');

	// Array / Tags evaluation
	if (isArrayVal) {
		const arr = unitVal instanceof Set ? Array.from(unitVal) : (Array.isArray(unitVal) ? unitVal : []);
		const cleanArr = arr.map(t => String(t).toLowerCase());
		const lowerVal = val.toLowerCase();
		if (upperOp === 'CONTAINS' || upperOp === '=') {
			return cleanArr.includes(lowerVal);
		}
		if (upperOp === '!=') {
			return !cleanArr.includes(lowerVal);
		}
		if (upperOp === 'LIKE') {
			return cleanArr.some(t => matchLike(t, val));
		}
		if (upperOp === 'NOT LIKE') {
			return !cleanArr.some(t => matchLike(t, val));
		}
		return false;
	}

	// Boolean comparison (e.g. sv.honorific = true)
	if (typeof unitVal === 'boolean') {
		const boolVal = val.toLowerCase() === 'true' || val === '1';
		if (upperOp === '=') return unitVal === boolVal;
		if (upperOp === '!=' || upperOp === '<>') return unitVal !== boolVal;
		return false;
	}

	// Numeric comparison for Id or numeric properties
	if (unitVal !== null && unitVal !== undefined && unitVal !== "" && !isNaN(unitVal) && !isNaN(val)) {
		const numUnit = Number(unitVal);
		const numVal = Number(val);
		switch (upperOp) {
			case '=': return numUnit === numVal;
			case '!=':
			case '<>': return numUnit !== numVal;
			case '>': return numUnit > numVal;
			case '>=': return numUnit >= numVal;
			case '<': return numUnit < numVal;
			case '<=': return numUnit <= numVal;
		}
	}

	// String / General comparison
	const strUnit = String(unitVal ?? "").toLowerCase();
	const strVal = String(val ?? "").toLowerCase();

	switch (upperOp) {
		case '=': return strUnit === strVal;
		case '!=':
		case '<>': return strUnit !== strVal;
		case '>': return strUnit > strVal;
		case '>=': return strUnit >= strVal;
		case '<': return strUnit < strVal;
		case '<=': return strUnit <= strVal;
		case 'LIKE': return matchLike(unitVal, val);
		case 'NOT LIKE': return !matchLike(unitVal, val);
		case 'CONTAINS': return strUnit.includes(strVal);
		case 'IN': {
			const list = val.replace(/[()]/g, '').split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '').toLowerCase());
			return list.includes(strUnit);
		}
		case 'NOT IN': {
			const list = val.replace(/[()]/g, '').split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '').toLowerCase());
			return !list.includes(strUnit);
		}
		default: return false;
	}
}

function evaluateWhereClause(whereStr, unit, DATA_SCHEMA) {
	if (!whereStr || !whereStr.trim()) return true;

	// Simple parser for conjuncts (AND / OR)
	// Supports: Col Op Val [AND/OR Col Op Val ...]
	const orClauses = whereStr.split(/\bOR\b/i);
	for (const orClause of orClauses) {
		const andClauses = orClause.split(/\bAND\b/i);
		let andMatch = true;

		for (const andClause of andClauses) {
			const trimmed = andClause.trim();
			if (!trimmed) continue;

			// Emptiness: "tags IS EMPTY", "tags IS NOT EMPTY", and "tags = []" / "tags != []" (untagged nouns, empty notes...)
			const emptyM = trimmed.match(/^\s*([`'"]?[\w.-]+[`'"]?)\s+IS\s+(NOT\s+)?EMPTY\s*$/i) || trimmed.match(/^\s*([`'"]?[\w.-]+[`'"]?)\s*(!=|<>|=)\s*(\[\s*\]|\{\s*\})\s*$/);
			if (emptyM) {
				const negate = /NOT/i.test(emptyM[2] || '') || emptyM[2] === '!=' || emptyM[2] === '<>';
				if (isEmptyValue(columnValue(unit, emptyM[1], DATA_SCHEMA)) === negate) { andMatch = false; break; }
				continue;
			}
			const predRegex = /^\s*([`'"]?[\w.-]+[`'"]?)\s*(<=|>=|!=|<>|=|<|>|\bNOT\s+LIKE\b|\bLIKE\b|\bCONTAINS\b|\bNOT\s+IN\b|\bIN\b)\s*(.+)$/i;
			const match = trimmed.match(predRegex);
			if (match) {
				const col = match[1];
				const op = match[2];
				const val = match[3];
				if (!evaluatePredicate(unit, col, op, val, DATA_SCHEMA)) {
					andMatch = false;
					break;
				}
			} else {
				// Fallback tag check e.g. "devtest" or "person"
				const tags = unit[DATA_SCHEMA.SemanticTags];
				const tagList = tags instanceof Set ? Array.from(tags) : (Array.isArray(tags) ? tags : []);
				if (!tagList.includes(trimmed.replace(/^['"]|['"]$/g, ''))) {
					andMatch = false;
					break;
				}
			}
		}

		if (andMatch) return true;
	}

	return false;
}

// --- Query Execution (SELECT) ---
// --- Column Complexity & Default Format Engine ---
const COMPLEXITY_THRESHOLD = 8;

const COLUMN_COMPLEXITY_WEIGHTS = {
	'SemanticTags': 2,
	'Conjugation': 2,
	'SemanticData': 4,
	'SemanticVector': 4
};

function getColumnComplexity(selectedCols, DATA_SCHEMA) {
	if (!selectedCols || selectedCols.length === 0 || selectedCols[0] === '*') {
		return schemaColumns().reduce((sum, col) => sum + (COLUMN_COMPLEXITY_WEIGHTS[col.name] || 1), 0);
	}
	let total = 0;
	for (const col of selectedCols) {
		if (col.includes('.')) {
			total += 1;
			continue;
		}
		const canonical = normalizeColumnName(col);
		if (canonical === '*') {
			return schemaColumns().reduce((sum, c) => sum + (COLUMN_COMPLEXITY_WEIGHTS[c.name] || 1), 0);
		}
		total += COLUMN_COMPLEXITY_WEIGHTS[canonical] || 1;
	}
	return total;
}

// --- SELECT Execution ---
function executeSelect(queryStr, options = {}) {
	const { KR_EN_languageUnits, DATA_SCHEMA } = loadData(options.dataFile || DATA_FILE_PATH);

	// Normalize query string
	let q = queryStr.trim();
	if (q.toUpperCase().startsWith('SELECT')) {
		q = q.substring(6).trim();
	}

	// Extract FORMAT if explicitly provided
	let explicitFormat = null;
	if (options.format) {
		explicitFormat = options.format.toLowerCase();
	}
	const formatMatch = q.match(/\bFORMAT\s+([\w]+)\b/i);
	if (formatMatch) {
		explicitFormat = formatMatch[1].toLowerCase();
		q = q.replace(formatMatch[0], '').trim();
	}

	// Extract LIMIT / OFFSET
	let limit = null;
	let offset = 0;
	const limitMatch = q.match(/\bLIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?\b/i);
	if (limitMatch) {
		limit = parseInt(limitMatch[1], 10);
		if (limitMatch[2]) offset = parseInt(limitMatch[2], 10);
		q = q.replace(limitMatch[0], '').trim();
	}
	const offsetMatch = q.match(/\bOFFSET\s+(\d+)\b/i);
	if (offsetMatch) {
		offset = parseInt(offsetMatch[1], 10);
		q = q.replace(offsetMatch[0], '').trim();
	}

	// Extract ORDER BY
	let orderCol = null;
	let orderDir = 'ASC';
	const orderMatch = q.match(/\bORDER\s+BY\s+([`'"]?[\w.-]+[`'"]?)(?:\s+(ASC|DESC))?\b/i);
	if (orderMatch) {
		orderCol = normalizeColumnName(orderMatch[1]);
		if (orderMatch[2]) orderDir = orderMatch[2].toUpperCase();
		q = q.replace(orderMatch[0], '').trim();
	}

	// Extract WHERE
	let whereClause = "";
	const whereMatch = q.match(/\bWHERE\s+([\s\S]+)$/i);
	if (whereMatch) {
		whereClause = whereMatch[1].trim();
		q = q.substring(0, whereMatch.index).trim();
	}

	// Extract FROM if present (ignore table name)
	const fromMatch = q.match(/\bFROM\s+[\w.-]+/i);
	if (fromMatch) {
		q = q.substring(0, fromMatch.index).trim();
	}

	// Columns
	const rawCols = q.includes(',')
		? q.split(',').map(c => c.trim()).filter(Boolean)
		: q.split(/\s+/).map(c => c.trim()).filter(Boolean);
	const selectedCols = rawCols.length === 0 ? ['*'] : rawCols.map(normalizeColumnName);

	// Determine format: explicit takes priority; otherwise use column complexity
	let format = explicitFormat;
	if (!format) {
		//const complexity = getColumnComplexity(selectedCols.filter(c => c !== LINE_COLUMN), DATA_SCHEMA);
		const complexity = getColumnComplexity(selectedCols, DATA_SCHEMA);
		format = complexity <= COMPLEXITY_THRESHOLD ? 'tsv' : 'jsonl';
	}

	// Filter rows (keeping each unit's 1-based line range in data.js for the virtual Line column)
	const lineRequested = selectedCols.some(c => c === LINE_COLUMN);
	const wantLine = options.locate !== false || lineRequested;
	const dataLines = wantLine ? fs.readFileSync(path.resolve(options.dataFile || DATA_FILE_PATH), 'utf8').split('\n') : null;
	const lineRanges = wantLine ? getUnitLineRanges(dataLines) : [];
	const dataCols = selectedCols.filter(c => c !== LINE_COLUMN);
	const expandedCols = (dataCols.length === 0 || dataCols[0] === '*') ? schemaColumns().map(c => c.name) : dataCols;
	let results = [];
	KR_EN_languageUnits.forEach((unit, idx) => {
		if (!evaluateWhereClause(whereClause, unit, DATA_SCHEMA)) return;
		const base = unitToRecord(unit, dataCols.length === 0 ? ['*'] : dataCols, DATA_SCHEMA);
		const lineVal = formatLineRange(lineRanges[idx]);
		if (!wantLine && !lineRequested) { results.push(base); return; }
		// Preserve requested column order; Line defaults to the last column.
		const ordered = {};
		const order = lineRequested ? selectedCols.map(c => c === '*' ? '*' : c) : [...selectedCols, LINE_COLUMN];
		for (const col of order) {
			if (col === '*') { for (const k of expandedCols) ordered[k] = base[k]; }
			else if (col === LINE_COLUMN) ordered[LINE_COLUMN] = lineVal;
			else ordered[col] = base[col];
		}
		results.push(ordered);
	});

	// Order By
	if (orderCol) {
		results.sort((a, b) => {
			const va = a[orderCol] ?? "";
			const vb = b[orderCol] ?? "";
			if (typeof va === 'number' && typeof vb === 'number') {
				return orderDir === 'ASC' ? va - vb : vb - va;
			}
			const sa = String(va).localeCompare(String(vb));
			return orderDir === 'ASC' ? sa : -sa;
		});
	}

	// Offset & Limit
	if (offset > 0) results = results.slice(offset);
	if (limit !== null && limit >= 0) results = results.slice(0, limit);

	return { results, format, count: results.length };
}

// --- Output Serialization ---
function formatResults(results, format = 'jsonl', summary = null) {
	let rowsToFormat = results;
	let truncationSuffix = "";
	const limitCount = typeof summary === 'number' ? summary : (summary ? 5 : null);
	if (limitCount !== null && results.length > limitCount) {
		rowsToFormat = results.slice(0, limitCount);
		truncationSuffix = `\n... [${results.length - limitCount} more rows truncated]`;
	}

	switch (format.toLowerCase()) {
		case 'jsonl':
			return rowsToFormat.map(r => JSON.stringify(r)).join('\n') + truncationSuffix;

		case 'tsv': {
			if (rowsToFormat.length === 0) return "";
			const headers = Object.keys(rowsToFormat[0]);
			const lines = [headers.join('\t')];
			for (const r of rowsToFormat) {
				const row = headers.map(h => {
					const val = r[h];
					if (val === null || val === undefined) return "";
					if (typeof val === 'object') return JSON.stringify(val);
					return String(val).replace(/\t/g, ' ').replace(/[\r\n]+/g, ' ');
				});
				lines.push(row.join('\t'));
			}
			return lines.join('\n') + truncationSuffix;
		}

		case 'table': {
			if (rowsToFormat.length === 0) return "Empty set (0 rows)";
			const headers = Object.keys(rowsToFormat[0]);
			const colWidths = {};
			headers.forEach(h => colWidths[h] = h.length);

			rowsToFormat.forEach(r => {
				headers.forEach(h => {
					let s = r[h];
					if (typeof s === 'object') s = JSON.stringify(s);
					s = String(s ?? "");
					if (s.length > (colWidths[h] || 0)) {
						colWidths[h] = Math.min(s.length, 50); // cap max column display width
					}
				});
			});

			const pad = (str, len) => {
				const s = String(str ?? "");
				return s.length >= len ? s.substring(0, len) : s + ' '.repeat(len - s.length);
			};

			const divider = '+' + headers.map(h => '-'.repeat(colWidths[h] + 2)).join('+') + '+';
			const headerRow = '| ' + headers.map(h => pad(h, colWidths[h])).join(' | ') + ' |';

			const rows = rowsToFormat.map(r => {
				return '| ' + headers.map(h => {
					let val = r[h];
					if (typeof val === 'object') val = JSON.stringify(val);
					return pad(val, colWidths[h]);
				}).join(' | ') + ' |';
			});

			const countMsg = truncationSuffix ? `(${results.length} rows total, displaying ${rowsToFormat.length})` : `(${results.length} rows)`;
			return [divider, headerRow, divider, ...rows, divider, countMsg].join('\n') + truncationSuffix;
		}

		case 'raw': {
			return rowsToFormat.map(r => {
				const u = buildUnitFromRecord(r, r.Source || getDefaultSource(), r.Id ?? 0, schemaColumns());
				return formatUnitLine(u, false, schemaColumns());
			}).join('\n') + truncationSuffix;
		}

		case 'json':
		default:
			return JSON.stringify(rowsToFormat, null, 2) + truncationSuffix;
	}
}

// --- UPDATE Execution ---
// --- INSERT duplicate guard ---
// A new unit whose Korean matches an existing one (or another row of the same batch) after dropping parentheticals,
// spaces and the ~ / - affix marks (서비스센터 = 서비스 센터, 에 (time) = 에, ~(으)ㄹ게요 = ㄹ게요) is held back for review
// instead of inserted. Held rows go to pending_confirmation.txt in the repo root (JSON, the INSERT FROMFILE format, each with a
// "_possibleDuplicateOf" note that INSERT ignores); delete the real duplicates there, then INSERT FROMFILE it with --force, which
// deletes it (the pre-commit hook blocks commits while it exists).
const PENDING_CONFIRMATION_PATH = path.join(__dirname, 'pending_confirmation.txt');   // repo root: visible, gitignored, blocks commits (pre-commit hook)
function duplicateKey(korean) {
	return String(korean || '').replace(/\([^)]*\)/g, '').replace(/[\s~\-·.]/g, '');
}
function makeDuplicateIndex(units, D) {
	const byKey = new Map();
	const add = (korean, label) => { const k = duplicateKey(korean); if (!k) return; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(label); };
	for (const u of units) add(u[D.Korean], `${u[D.Id]} ${u[D.Korean]} (${u[D.English]})`);
	return { find: korean => byKey.get(duplicateKey(korean)) || [], add };
}
function writePendingConfirmation(pending, options) {
	// An INSERT into a copy of data.js (tests, ingest.js --data-file) keeps its held-back units beside the copy: the real
	// pending_confirmation.txt blocks commits.
	const copy = options.dataFile && path.resolve(options.dataFile) !== path.resolve(DATA_FILE_PATH);
	const file = options.pendingPath || (copy ? path.resolve(options.dataFile) + '.pending_confirmation.txt' : PENDING_CONFIRMATION_PATH);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify(pending, null, 1) + '\n');
	return file;
}

function executeUpdateFromFile(inputFile, explicitCols = null, options = {}) {
	const records = parseInputFile(inputFile, explicitCols);
	if (records.length === 0) {
		return { updated: 0, inserted: 0, message: "No records found in input file" };
	}
	return applyRecords(records, options, inputFile);
}

/**
 * Writes records into data.js: UPDATE matches each by Id (else Korean) and rewrites its row, a record with no match is
 * inserted. options.insertMode (every INSERT, from a file or inline) only inserts: an existing Id is an error, a near-duplicate
 * Korean is held in the pending file, and each row gets the next free Id. inputFile is the file the records came from, if any.
 */
function applyRecords(records, options, inputFile = null) {
	const { KR_EN_languageUnits, DATA_SCHEMA } = loadData(options.dataFile || DATA_FILE_PATH);
	const dataPath = options.dataFile || DATA_FILE_PATH;
	const fileContent = fs.readFileSync(dataPath, 'utf8');
	const lines = fileContent.split('\n');
	const unitIndices = getUnitLineIndices(lines);

	let updatedCount = 0;
	let insertedCount = 0;
	const insertedUnits = [];
	const updatedIds = [];
	// INSERT FROMFILE (options.insertMode) only inserts: an Id that exists is an error, a Korean match is a possible duplicate.
	const dupIndex = options.insertMode && !options.force ? makeDuplicateIndex(KR_EN_languageUnits, DATA_SCHEMA) : null;
	const pending = [];
	const renumbered = [];

	records.forEach(rec => {
		// Find unit: primary key is Id, fallback is Korean (UPDATE only)
		let targetId = -1;
		if (rec.Id !== undefined && rec.Id !== null && rec.Id !== "" && !isNaN(rec.Id)) {
			targetId = parseInt(rec.Id, 10);
			if (options.insertMode && targetId >= 0 && targetId < unitIndices.length) {
				throw new Error(`INSERT: Id ${targetId} already exists (${KR_EN_languageUnits[targetId][DATA_SCHEMA.Korean]}); use UPDATE to change it, or give the next free Id (${unitIndices.length})`);
			}
		} else if (rec.Korean && !options.insertMode) {
			targetId = KR_EN_languageUnits.findIndex(u => u[DATA_SCHEMA.Korean] === rec.Korean);
		}
		if (dupIndex && rec.Korean && !(rec.comment || rec._comment || rec.Comment)) {
			const matches = dupIndex.find(rec.Korean);
			if (matches.length) { const { Id: _heldId, ...held } = rec; pending.push({ ...held, _possibleDuplicateOf: matches }); return; }   // its Id is reassigned on --force
			dupIndex.add(rec.Korean, `${rec.Id !== undefined ? rec.Id : 'new'} ${rec.Korean} (${rec.English || ''}, same batch)`);
		}

		if (targetId >= 0 && targetId < unitIndices.length) {
			// Update existing row
			const existing = KR_EN_languageUnits[targetId];
			for (const key of Object.keys(rec)) {
				const col = normalizeColumnName(key);
				if (!col || col === 'Id') continue;
				const idx = DATA_SCHEMA[col];
				if (idx !== undefined) {
					existing[idx] = rec[key];
				}
			}

			validateLanguageUnitSemanticSelection(existing, KR_EN_languageUnits, DATA_SCHEMA, options);

			const lineIdx = unitIndices[targetId];
			const isLast = (targetId === unitIndices.length - 1);
			// Measure the old entry before overwriting: the new text can itself span lines (function SyntaxFrame).
			const oldRange = getUnitLineRanges(lines)[targetId];
			lines[lineIdx] = formatUnitLine(existing, isLast);
			collapseRange(lines, oldRange);
			updatedCount++;
			updatedIds.push(targetId);
		} else {
			// Check if record is a section comment
			if (rec.comment || rec._comment || rec.Comment) {
				const commentText = rec.comment || rec._comment || rec.Comment;
				const commentLine = commentText.startsWith('//') ? `\t${commentText}` : `\t// ${commentText}`;
				if (!lines.some(l => l.trim() === commentLine.trim())) {
					let closeIdx = lines.findIndex(l => l.trim().startsWith('];'));
					if (closeIdx === -1) closeIdx = lines.length;
					lines.splice(closeIdx, 0, commentLine);
				}
				return;
			}

			// Insert new row
			const defaultSource = options.source || getDefaultSource();
			const resolvedSource = (rec.Source && rec.Source.trim() && !options.source)
				? rec.Source.trim()
				: (options.source || (rec.Source && rec.Source.trim()) || defaultSource);

			// Ids stay sequential: an INSERT gives each row the next free Id, so a held-back duplicate leaves no gap
			const nextId = unitIndices.length + insertedCount;
			if (options.insertMode && rec.Id !== undefined && rec.Id !== null && rec.Id !== "" && Number(rec.Id) !== nextId) renumbered.push(`${rec.Korean} ${rec.Id}->${nextId}`);
			const newUnit = buildUnitFromRecord(options.insertMode ? { ...rec, Id: nextId } : rec, resolvedSource, nextId, schemaColumns());
			validateLanguageUnitSemanticSelection(newUnit, KR_EN_languageUnits, DATA_SCHEMA, options);

			// Find closing `];`
			let closeIdx = lines.findIndex(l => l.trim().startsWith('];'));
			if (closeIdx === -1) closeIdx = lines.length;

			// Make sure previous line ends with comma
			if (unitIndices.length > 0) {
				const lastLineIdx = getUnitLineRanges(lines)[unitIndices.length - 1].end;
				if (!lines[lastLineIdx].trim().endsWith(',')) {
					lines[lastLineIdx] = lines[lastLineIdx].replace(/([^,])\s*$/, '$1,');
				}
			}

			const newLine = formatUnitLine(newUnit, false);
			lines.splice(closeIdx, 0, newLine);
			insertedCount++;
			insertedUnits.push(newUnit);
		}
	});

	// If units were inserted, ensure the last unit in the array has no trailing comma
	if (insertedCount > 0) {
		let closeIdx = lines.findIndex(l => l.trim().startsWith('];'));
		for (let i = closeIdx - 1; i >= 0; i--) {
			if (lines[i].trim().startsWith('[') && !lines[i].trim().startsWith('//')) {
				lines[i] = lines[i].replace(/,\s*$/, '');
				break;
			}
		}
	}

	if (!options.dryRun && (updatedCount > 0 || insertedCount > 0)) {
		writeDataFile(lines, dataPath);
	}
	if (insertedUnits.length) require('./tools/only_expansion.js').afterInsert(insertedUnits, KR_EN_languageUnits, DATA_SCHEMA, options);
	const pendingFile = pending.length && !options.dryRun ? writePendingConfirmation(pending, options) : null;
	// The reviewed pending file, inserted with --force, has done its job: remove it so commits are no longer blocked
	let pendingCleared = false;
	if (inputFile && options.insertMode && options.force && !options.dryRun && path.resolve(inputFile) === path.resolve(options.pendingPath || PENDING_CONFIRMATION_PATH)) {
		try { fs.rmSync(inputFile); pendingCleared = true; } catch (_) { /* reported below: delete it by hand */ }
	}

	return {
		pending,
		pendingFile,
		pendingCleared,
		renumbered,
		...(options.insertMode ? {} : { updated: updatedCount, updatedIds }),   // an INSERT reports as one
		inserted: insertedCount,
		insertedIds: insertedUnits.map(u => u[DATA_SCHEMA.Id]),
		dryRun: !!options.dryRun
	};
}

function executeUpdateInline(setClause, whereClause, options = {}) {
	const { KR_EN_languageUnits, DATA_SCHEMA } = loadData(options.dataFile || DATA_FILE_PATH);

	// Parse SET clauses: Col = Val, Col2 = Val2... (commas inside quotes, [] or {} do not split: tags=["a","b"])
	const assignments = [];
	for (const part of splitTopLevel(setClause)) {
		const m = part.match(/^\s*([`'"]?[\w.-]+[`'"]?)\s*=\s*(.+)$/s);
		if (m) assignments.push({ col: normalizeColumnName(m[1]), val: parseSetValue(m[2].trim()) });
	}
	for (const { col, val } of assignments) {
		// A tag list must be an array: before 2026-12-05 a string here was written as [] and the UPDATE still said "Success".
		if (col === 'SemanticTags' && !Array.isArray(val)) {
			throw new Error(`SemanticTags needs an array, e.g. SET tags=["direction","place"] (got ${JSON.stringify(val)})`);
		}
	}

	if (assignments.length === 0) {
		throw new Error("No valid assignments found in SET clause.");
	}

	const dataPath = options.dataFile || DATA_FILE_PATH;
	const fileContent = fs.readFileSync(dataPath, 'utf8');
	const lines = fileContent.split('\n');
	const unitIndices = getUnitLineIndices(lines);
	const inlineRanges = getUnitLineRanges(lines);

	let updatedCount = 0, changedCount = 0;
	const updatedIds = [];

	KR_EN_languageUnits.forEach((unit, idx) => {
		if (evaluateWhereClause(whereClause, unit, DATA_SCHEMA)) {
			const before = formatUnitLine(unit, idx === unitIndices.length - 1);
			for (const { col, val } of assignments) {
				if (col === 'Id') continue;
				const schemaIdx = DATA_SCHEMA[col];
				if (schemaIdx !== undefined) {
					unit[schemaIdx] = val;
				}
			}

			const lineIdx = unitIndices[idx];
			const isLast = (idx === unitIndices.length - 1);
			lines[lineIdx] = formatUnitLine(unit, isLast);
			if (lines[lineIdx] !== before) changedCount++;
			collapseRange(lines, inlineRanges[idx]);
			updatedCount++;
			updatedIds.push(idx);
		}
	});

	if (!options.dryRun && updatedCount > 0) {
		writeDataFile(lines, dataPath);
	}

	return { updated: updatedCount, changed: changedCount, updatedIds, dryRun: !!options.dryRun };
}

/** A SET value: 'text' / "text" -> string, number, [..] / {..} -> JSON (single-quoted arrays like ['a','b'] accepted). */
function parseSetValue(val) {
	if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) return val.substring(1, val.length - 1);
	if (val !== '' && !isNaN(val)) return Number(val);
	if ((val.startsWith('{') && val.endsWith('}')) || (val.startsWith('[') && val.endsWith(']'))) {
		try { return JSON.parse(val); } catch (_) { /* try single quotes */ }
		try { return JSON.parse(val.replace(/'([^'\\]*)'/g, '"$1"')); } catch (_) { /* leave as text */ }
	}
	return val;
}

// --- INSERT Execution ---
function executeInsert(insertStr, options = {}) {
	let q = insertStr.trim();
	if (q.toUpperCase().startsWith('INSERT')) {
		q = q.substring(6).trim();
	}
	if (q.toUpperCase().startsWith('INTO')) {
		q = q.substring(4).trim();
	}
	// Remove table name if present
	q = q.replace(/^KR_EN_languageUnits\s*/i, '');

	// Check if FROMFILE
	const fromFileMatch = q.match(/\bFROMFILE\s+([^\s]+)/i) || q.match(/\bFROM\s+([^\s]+)/i);
	if (fromFileMatch) {
		const file = fromFileMatch[1];
		let cols = q.substring(0, fromFileMatch.index).trim();
		cols = cols.replace(/[()]/g, '').split(',').map(c => c.trim()).filter(Boolean);
		return executeUpdateFromFile(file, cols, { ...options, insertMode: true });
	}

	// Parse (cols) VALUES (vals)
	const valMatch = q.match(/\(([^)]+)\)\s*VALUES\s*\(([\s\S]+)\)/i);
	if (!valMatch) {
		throw new Error("Invalid INSERT statement. Syntax: INSERT INTO KR_EN_languageUnits (cols...) VALUES (vals...)");
	}

	const cols = valMatch[1].split(',').map(c => normalizeColumnName(c.trim()));
	// Top-level commas only: quoted strings and nested [..] / {..} (e.g. sd {"en":{"lit":"x"}}) stay whole.
	const vals = splitTopLevel(valMatch[2].trim()).map(parseSetValue);
	const record = {};
	cols.forEach((col, idx) => {
		if (idx < vals.length) record[col] = vals[idx];
	});
	return applyRecords([record], { ...options, insertMode: true });
}

// --- Main Command Dispatcher ---
function execute(commandStr, options = {}) {
	const trimmed = commandStr.trim();
	const upper = trimmed.toUpperCase();

	if (upper.startsWith('SELECT')) {
		return executeSelect(trimmed, options);
	} else if (upper.startsWith('UPDATE')) {
		// Check for FROMFILE or FROM
		const fromFileMatch = trimmed.match(/\bFROMFILE\s+([^\s]+)/i) || trimmed.match(/\bFROM\s+([^\s]+)/i);
		if (fromFileMatch) {
			const file = fromFileMatch[1];
			// Extract column list between UPDATE and FROMFILE
			let colsPart = trimmed.substring(6, fromFileMatch.index).trim();
			// Remove table name if present
			colsPart = colsPart.replace(/^KR_EN_languageUnits\s*/i, '');
			const cols = colsPart.includes(',')
				? colsPart.split(',').map(c => c.trim()).filter(Boolean)
				: colsPart.split(/\s+/).map(c => c.trim()).filter(Boolean);
			return executeUpdateFromFile(file, cols, options);
		}

		// Check for SET ... WHERE
		const setMatch = trimmed.match(/\bSET\s+([\s\S]+?)(?:\s+\bWHERE\s+([\s\S]+))?$/i);
		if (setMatch) {
			const setClause = setMatch[1].trim();
			const whereClause = setMatch[2] ? setMatch[2].trim() : "";
			return executeUpdateInline(setClause, whereClause, options);
		}

		// Simple syntax: `UPDATE filename.txt`
		const parts = trimmed.split(/\s+/).slice(1);
		if (parts.length > 0 && fs.existsSync(parts[0])) {
			return executeUpdateFromFile(parts[0], null, options);
		}

		throw new Error("Invalid UPDATE statement. Syntax: UPDATE [cols...] FROMFILE <file> OR UPDATE SET col=val WHERE ... ");
	} else if (upper.startsWith('INSERT')) {
		return executeInsert(trimmed, options);
	} else if (upper.startsWith('COUNT')) {
		const whereClause = trimmed.substring(5).replace(/^\s*WHERE\s*/i, '').trim();
		const res = executeSelect(`SELECT Id WHERE ${whereClause}`, options);
		return { count: res.count, format: 'text' };
	} else if (upper.startsWith('AUDIT')) {
		return auditSemanticRules(options);
	} else if (/^DELETE\b/.test(upper)) {
		throw new Error('DELETE was removed: a unit\'s Id is its row index, so deleting a row shifts every later Id and breaks every reference to it. Merge duplicates with tools/merge_units.js (it leaves an alias row).');
	} else if (/^ADD\b/.test(upper)) {
		throw new Error('ADD (column) was removed: change the schema with a codemod script, agreed with the owner first (CLAUDE.md, "Huge files").');
	} else {
		throw new Error(`Unrecognized command: "${trimmed}". Expected SELECT, UPDATE, INSERT, COUNT, or AUDIT.`);
	}
}

// --- CLI Runner ---

function runCli() {
	const rawArgs = process.argv.slice(2);
	if (rawArgs.length === 0 || rawArgs.includes('--help') || rawArgs.includes('-h') || rawArgs[0].toLowerCase() === 'help') {
		printHelp();
		process.exit(0);
	}

	// Extract options
	let format = null;
	let dryRun = false;
	let force = false;
	let dataFile = DATA_FILE_PATH;
	let source = null;
	let summary = null;
	let verbose = false;
	let samples = true;
	let locate = true;
	const locateTargets = [];
	const SQL_START = /^(SELECT|COUNT|UPDATE|INSERT|AUDIT)\b/i;

	const filteredArgs = [];
	for (let i = 0; i < rawArgs.length; i++) {
		const arg = rawArgs[i];
		if (arg === '--locoff' || arg === '--noloc' || arg === '--no-locate') {
			locate = false;
		} else if (arg.startsWith('--locate=')) {
			locate = !/^(false|off|0|no)$/i.test(arg.substring(9));
		} else if (arg === '--locate') {
			const next = rawArgs[i + 1];
			if (next !== undefined && /^(false|off|0|no)$/i.test(next)) {
				locate = false;
				i++;
			} else if (next !== undefined && /^(true|on|1|yes)$/i.test(next)) {
				locate = true;
				i++;
			} else {
				// Bare --locate keeps the (default-on) column; trailing ids / Korean words form a lookup.
				// grammar text may start with - or ~ ("-(으)ㄹ 수 있다"): only --x / -x options end the list
				while (i + 1 < rawArgs.length && !isOptionArg(rawArgs[i + 1]) && !SQL_START.test(rawArgs[i + 1])) {
					locateTargets.push(rawArgs[++i]);
				}
				locate = true;
			}
		} else if (arg === '--format' && i + 1 < rawArgs.length) {
			format = rawArgs[++i];
		} else if (arg === '--dry-run') {
			dryRun = true;
		} else if (arg === '--force') {
			force = true;
		} else if (arg === '--no-samples') {
			samples = false;
		} else if (arg === '--data' && i + 1 < rawArgs.length) {
			dataFile = rawArgs[++i];
		} else if ((arg === '--source' || arg === '-s') && i + 1 < rawArgs.length) {
			source = rawArgs[++i];
		} else if (arg.startsWith('--source=')) {
			source = arg.substring(9);
		} else if (arg === '--summary') {
			if (i + 1 < rawArgs.length && /^\d+$/.test(rawArgs[i + 1])) {
				summary = parseInt(rawArgs[++i], 10);
			} else {
				summary = 5;
			}
		} else if (arg.startsWith('--summary=')) {
			summary = parseInt(arg.substring(10), 10) || 5;
		} else if (arg === '--strict') {
			// Accepted as a no-op: the semantic checks always run strictly (see test/data_integrity_test.js).
		} else if (arg === '--audit' || arg === '--audit-semantic') {
			filteredArgs.push('AUDIT');
		} else if (arg === '-v' || arg === '--verbose') {
			verbose = true;
		} else {
			filteredArgs.push(arg);
		}
	}

	if (locateTargets.length > 0) {
		// ids, or headword text: exact Korean, or grammar as written anywhere (tools/unit_lookup.js: ~/- and spaces ignored)
		const units = loadData(dataFile || DATA_FILE_PATH).KR_EN_languageUnits, ids = [];
		for (const t of locateTargets) {
			const found = /^\d+$/.test(t) ? [Number(t)] : findUnitsByText(units, t);
			if (!found.length) console.error(`--locate: no unit matches "${t}"`);
			ids.push(...found);
		}
		const conds = ids.length ? [...new Set(ids)].map(id => `Id = ${id}`) : ['Id = -1'];
		filteredArgs.push(`SELECT Id, Korean, English, PartofSpeech WHERE ${conds.join(' OR ')}`);
	}

	const commandStr = filteredArgs.join(' ').trim();
	if (!commandStr) {
		printHelp();
		process.exit(0);
	}

	try {
		const result = execute(commandStr, { format, dryRun, dataFile, source, summary, verbose, locate, force });
		if (result.results !== undefined) {
			// SELECT output
			console.log(formatResults(result.results, result.format, summary));
		} else if (result.updated !== undefined) {
			// UPDATE output
			const changed = result.changed !== undefined ? `, ${result.changed} changed` : '';
			if (verbose || dryRun) {
				console.log(`Success: Updated ${result.updated} unit(s) in ${path.basename(dataFile)}${changed}${result.inserted ? ` (inserted ${result.inserted})` : ''}${result.dryRun ? ' [DRY RUN]' : ''}.`);
			}
			// Always say when nothing changed: a matched row that keeps its text means the SET value had no effect (or was already set).
			if (result.changed === 0 && result.updated > 0) console.error(`Note: ${result.updated} unit(s) matched, 0 changed: the values were already set (nothing written).`);
		} else if (result.inserted !== undefined) {
			// INSERT output
			if (verbose || dryRun) {
				console.log(`Success: Inserted ${result.inserted} unit(s) into ${path.basename(dataFile)}${result.dryRun ? ' [DRY RUN]' : ''}.`);
			}
		}
		// New units: show how the generator uses them (a fresh process, so it loads the data.js just written).
		const newIds = result.insertedIds || [];
		if (samples && !result.dryRun && newIds.length && path.resolve(dataFile) === path.resolve(__dirname, 'data', 'data.js')) {
			require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'tools', 'new_unit_samples.js'), ...newIds.map(String)], { stdio: 'inherit' });
		}
		if (result.pendingCleared) console.log('pending_confirmation.txt inserted and removed.');
		else if (force && result.inserted !== undefined && /pending_confirmation\.txt$/.test(commandStr) && fs.existsSync(PENDING_CONFIRMATION_PATH)) console.error('Note: could not delete pending_confirmation.txt; delete it by hand (it blocks commits).');
		if (result.renumbered && result.renumbered.length) console.error(`Note: Ids renumbered to stay sequential: ${result.renumbered.join(', ')}`);
		if (result.pending && result.pending.length) {
			// Possible duplicates were held back (the rest of the batch was inserted): exit non-zero so it is noticed.
			const where = result.pendingFile ? path.relative(process.cwd(), result.pendingFile) || result.pendingFile : '(dry run: not written)';
			console.error(`Error: ${result.pending.length} potential duplicate(s) were not added; they are in ${where}:`);
			for (const p of result.pending) console.error(`  ${p.Id !== undefined ? '#' + p.Id + ' ' : ''}${p.Korean} (${p.English || ''})  ~  ${p._possibleDuplicateOf.join('; ')}`);
			console.error(`Delete the real duplicates from that file, then: node select.js INSERT FROMFILE ${where} --force (it blocks commits until then)`);
			process.exit(1);
		}
		if (result.count !== undefined) {
			console.log(result.count);
		}
	} catch (err) {
		console.error(`Error: ${err.message}`);
		process.exit(1);
	}
}

if (require.main === module) {
	runCli();
}

module.exports = {
	execute,
	executeSelect,
	executeUpdateFromFile,
	executeUpdateInline,
	executeInsert,
	formatResults
};
