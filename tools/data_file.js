/**
 * tools/data_file.js (library): data/data.js as rows and as text, for select.js (the only writer of data.js; ingest.js and
 * tools/merge_units.js go through it).
 *
 *   Schema       SCHEMA_COLUMNS (refreshed by loadData), column aliases (normalizeColumnName), the virtual "Line" column.
 *   Rows         loadData (fresh require, Id = row index), unitToRecord, buildUnitFromRecord (PriorityScore checked),
 *                formatUnitLine / formatColumnValue (the one-row-per-line text form data.js is written in).
 *   Text         getUnitLineRanges (rows split over several lines included), collapseRange, writeDataFile (writes a .tmp,
 *                requires it, then replaces the file; the real data.js also refreshes data/schema_summary.json).
 *   Input files  parseInputFile: JSON array (of objects or of rows), JSONL, TSV (header row optional) or raw JS rows.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { K } = require('../data/constants.js');
const { rowLineRanges } = require('./js_literal.js');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE_PATH = path.join(ROOT, 'data', 'data.js');

// --- Schema Definitions ---
let SCHEMA_COLUMNS = [
	{ name: "Id", index: 0, type: "number" },
	{ name: "Korean", index: 1, type: "string" },
	{ name: "English", index: 2, type: "string" },
	{ name: "PartofSpeech", index: 3, type: "string" },
	{ name: "SemanticTags", index: 4, type: "tags" },
	{ name: "Disambiguation", index: 5, type: "string" },
	{ name: "Conjugation", index: 6, type: "conjugation" },
	{ name: "Source", index: 7, type: "string" },
	{ name: "PriorityScore", index: 8, type: "number" },
	{ name: "FormalityLevel", index: 9, type: "string" },
	{ name: "HonorificRules", index: 10, type: "string" },
	{ name: "SemanticData", index: 11, type: "json" },
	{ name: "SyntaxFrame", index: 12, type: "string" }
];

function getSchemaColumns(DATA_SCHEMA) {
	if (!DATA_SCHEMA) return SCHEMA_COLUMNS;
	const cols = [];
	for (let i = 0; ; i++) {
		if (DATA_SCHEMA[i] !== undefined) {
			const name = DATA_SCHEMA[i];
			let type = "string";
			if (name === "Id" || name === "PriorityScore") type = "number";
			else if (name === "SemanticTags") type = "tags";
			else if (name === "Conjugation") type = "conjugation";
			else if (name === "SemanticData" || name === "SemanticVector") type = "json";
			cols.push({ name, index: i, type });
		} else {
			break;
		}
	}
	return cols.length > 0 ? cols : SCHEMA_COLUMNS;
}

try {
	const initialData = require(DATA_FILE_PATH);
	if (initialData && initialData.DATA_SCHEMA) {
		SCHEMA_COLUMNS = getSchemaColumns(initialData.DATA_SCHEMA);
	}
} catch (_) { }

// constants-disable
const COLUMN_ALIASES = {
	"korean": "Korean", "ko": "Korean",
	"english": "English", "en": "English",
	"partofspeech": "PartofSpeech", "pos": "PartofSpeech", "part_of_speech": "PartofSpeech",
	"semantictags": "SemanticTags", "tags": "SemanticTags", "semantic_tags": "SemanticTags", "tag": "SemanticTags",
	"disambiguation": "Disambiguation", "disambig": "Disambiguation",
	"conjugation": "Conjugation", "formula": "Conjugation", "conjugationrules": "Conjugation", "conjugation_rules": "Conjugation",
	"source": "Source", "src": "Source", "curriculum": "Source",
	"priorityscore": "PriorityScore", "priority": "PriorityScore", "score": "PriorityScore", "ps": "PriorityScore",
	"formalitylevel": "FormalityLevel", "formality": "FormalityLevel", "formality_level": "FormalityLevel",
	"honorificrules": "HonorificRules", "honorific": "HonorificRules", "honorific_rules": "HonorificRules",
	"semanticdata": "SemanticData", "semantic_data": "SemanticData", "sd": "SemanticData",
	"semanticvector": "SemanticData", "vector": "SemanticData", "semantic_vector": "SemanticData", "sv": "SemanticData",
	"id": "Id", "index": "Id", "rowid": "Id", "id_num": "Id",
	"line": "Line", "lines": "Line", "_line": "Line", "loc": "Line"
};
const LINE_COLUMN = "Line"; // virtual column: "start-end" 1-based line range in data.js (not part of DATA_SCHEMA)
// constants-enable

function normalizeColumnName(col) {
	if (!col) return null;
	const clean = col.trim().replace(/^[`'"]+|[`'"]+$/g, '');
	if (clean === '*') return '*';
	const lower = clean.toLowerCase();
	if (COLUMN_ALIASES[lower]) return COLUMN_ALIASES[lower];
	const found = SCHEMA_COLUMNS.find(c => c.name.toLowerCase() === lower);
	return found ? found.name : clean;
}

// --- Default Source Generator (::YYYYMMDD) ---
function getDefaultSource(date = new Date()) {
	const yyyy = date.getFullYear();
	const mm = String(date.getMonth() + 1).padStart(2, '0');
	const dd = String(date.getDate()).padStart(2, '0');
	return `::${yyyy}${mm}${dd}`;
}

// --- Data Loading ---
function loadData(filePath = DATA_FILE_PATH) {
	// Clear node cache to get fresh data
	const resolved = path.resolve(filePath);
	delete require.cache[resolved];
	const dataModule = require(resolved);
	const KR_EN_languageUnits = dataModule.KR_EN_languageUnits;
	const DATA_SCHEMA = dataModule.DATA_SCHEMA;

	if (DATA_SCHEMA) {
		SCHEMA_COLUMNS = getSchemaColumns(DATA_SCHEMA);
	}

	// Ensure Id is assigned to each unit
	KR_EN_languageUnits.forEach((unit, idx) => {
		unit[DATA_SCHEMA.Id] = idx;
	});

	return { KR_EN_languageUnits, DATA_SCHEMA };
}

// --- Record Formatting & Conversion ---
function unitToRecord(unit, selectedCols = null, DATA_SCHEMA) {
	const cols = (selectedCols && selectedCols.length > 0 && selectedCols[0] !== '*')
		? selectedCols
		: SCHEMA_COLUMNS.map(c => c.name);

	const record = {};
	for (const col of cols) {
		if (col.includes('.')) {
			const parts = col.split('.');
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
				record[col] = cur !== undefined ? cur : null;
				continue;
			}
		}

		const canonical = normalizeColumnName(col);
		if (!canonical) continue;
		if (canonical === 'Id') {
			record.Id = typeof unit[DATA_SCHEMA.Id] === 'number' ? unit[DATA_SCHEMA.Id] : -1;
		} else if (canonical === 'SemanticTags') {
			const raw = unit[DATA_SCHEMA.SemanticTags];
			record.SemanticTags = raw instanceof Set ? Array.from(raw) : (Array.isArray(raw) ? raw : []);
		} else {
			const idx = DATA_SCHEMA[canonical];
			const rawVal = idx !== undefined && unit[idx] !== undefined ? unit[idx] : "";
			record[canonical] = typeof rawVal === 'function' ? rawVal.toString() : rawVal;
		}
	}
	return record;
}

function serializeObjectWithFunctions(obj) {
	if (typeof obj === 'function') return obj.toString();
	if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
	if (Array.isArray(obj)) return `[${obj.map(serializeObjectWithFunctions).join(', ')}]`;
	const entries = Object.entries(obj).map(([k, v]) => `${JSON.stringify(k)}: ${serializeObjectWithFunctions(v)}`);
	return `{${entries.join(', ')}}`;
}

function formatColumnValue(colName, val) {
	const canonical = normalizeColumnName(colName);
	if (canonical === 'Id') {
		const num = typeof val === 'number' ? val : (parseInt(val, 10) || 0);
		return String(num);
	}
	if (canonical === 'PriorityScore') {
		const num = typeof val === 'number' ? val : (Number(val) || 99); // clearly erroneous value to force thoughtful priority consideration
		return String(num);
	}
	if (canonical === 'SemanticTags') {
		let tagsArr = [];
		if (val instanceof Set) tagsArr = Array.from(val);
		else if (Array.isArray(val)) tagsArr = val;
		return tagsArr.length === 0 ? "[]" : `[${tagsArr.map(t => JSON.stringify(t)).join(', ')}]`;
	}
	if (canonical === 'Conjugation') {
		if (Array.isArray(val)) {
			return val.length === 0 ? "[]" : `[${val.map(c => JSON.stringify(c)).join(', ')}]`;
		}
		return JSON.stringify(val ?? "");
	}
	if (canonical === 'SemanticData' || canonical === 'SemanticVector') {
		if (val !== undefined && val !== null && val !== "") {
			if (typeof val === 'object') {
				const hasFn = Object.values(val).some(v => typeof v === 'function');
				return hasFn ? serializeObjectWithFunctions(val) : JSON.stringify(val);
			}
			const s = String(val).trim();
			if (s.startsWith('{') && s.endsWith('}')) {
				return s;
			}
			return JSON.stringify(s);
		}
		return '{}';
	}
	if (typeof val === 'function') {
		return val.toString();
	}
	if (typeof val === 'number') {
		return String(val);
	}
	return JSON.stringify(val ?? "");
}

function formatUnitLine(unit, isLast = false, schemaCols = SCHEMA_COLUMNS) {
	const elements = schemaCols.map(col => {
		const val = unit[col.index];
		return formatColumnValue(col.name, val);
	});
	return `\t[${elements.join(', ')}]${isLast ? "" : ","}`;
}

function buildUnitFromRecord(rec, resolvedSource, newId = 0, schemaCols = SCHEMA_COLUMNS) {
	return schemaCols.map(col => {
		if (col.name === 'Id') {
			return (rec.Id !== undefined && rec.Id !== null && rec.Id !== "" && !isNaN(rec.Id))
				? parseInt(rec.Id, 10)
				: newId;
		}
		if (col.name === 'Source') {
			return (rec.Source && rec.Source.trim()) || resolvedSource;
		}
		if (col.name === 'PriorityScore') {
			const score = rec.PriorityScore ?? rec.priorityScore ?? rec.FrequencyRank;
			if (typeof score === 'string' && (score.includes('TODO') || score.includes('PriorityScore') || isNaN(Number(score)))) {
				throw new Error(`Unassigned scaffold PriorityScore for "${rec.Korean || 'unit'}": "${score}". Please evaluate and assign a valid numeric PriorityScore (0.5, 1, 2, 3, 4, or 5).`);
			}
			const num = (score !== undefined && score !== null && score !== "" && !isNaN(score)) ? Number(score) : null;
			const validScores = [0.5, 1, 2, 3, 4, 5];
			if (num === null || !validScores.includes(num)) {
				throw new Error(`Invalid PriorityScore "${score}" for "${rec.Korean || 'unit'}". Must be one of: 0.5, 1, 2, 3, 4, or 5.`);
			}
			return num;
		}
		if (col.name === 'SemanticTags') {
			let tagsArr = [];
			if (rec.SemanticTags instanceof Set) tagsArr = Array.from(rec.SemanticTags);
			else if (Array.isArray(rec.SemanticTags)) tagsArr = rec.SemanticTags;
			else if (typeof rec.SemanticTags === 'string') {
				try {
					const parsed = JSON.parse(rec.SemanticTags);
					if (Array.isArray(parsed)) tagsArr = parsed;
				} catch (_) {
					tagsArr = rec.SemanticTags.split(',').map(t => t.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
				}
			}
			return tagsArr;
		}
		if (col.name === 'PartofSpeech') {
			return rec.PartofSpeech || rec.PartOfSpeech || rec.pos || K.NOUN;
		}
		if (col.name === 'SemanticData') {
			const rawVal = rec.SemanticData !== undefined ? rec.SemanticData : (rec.SemanticVector !== undefined ? rec.SemanticVector : null);
			if (rawVal === null || rawVal === undefined || rawVal === "") return {};
			if (typeof rawVal === 'object') return rawVal;
			if (typeof rawVal === 'string' && rawVal.trim()) {
				try { return JSON.parse(rawVal); } catch (_) { return rawVal; }
			}
			return {};
		}
		return rec[col.name] !== undefined ? rec[col.name] : (col.type === 'number' ? 0 : "");
	});
}

// --- data.js as text ---
function getUnitLineIndices(lines) {
	return getUnitLineRanges(lines).map(r => r.start);
}

/** [{start, end}] (0-based, inclusive line indices) of every unit row in KR_EN_languageUnits, rows split over several lines included. */
function getUnitLineRanges(lines) {
	return rowLineRanges(lines, line => line.trim().startsWith('const KR_EN_languageUnits = ['));
}

function formatLineRange(range) {
	return range ? `${range.start + 1}-${range.end + 1}` : "";
}

/** Marks continuation lines (start+1..end) of a unit for removal after its first line is rewritten. */
const COLLAPSED_LINE = '//__collapsed__';
function collapseRange(lines, range) {
	for (let i = range.start + 1; i <= range.end; i++) lines[i] = COLLAPSED_LINE;
}


function readTextFile(filePath) {
	const buf = fs.readFileSync(filePath);
	if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
		return buf.toString('utf16le');
	}
	if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) {
		return buf.toString('utf8').substring(1);
	}
	return buf.toString('utf8');
}

function parseInputFile(filePath, explicitCols = null) {
	if (!fs.existsSync(filePath)) {
		throw new Error(`Input file not found: ${filePath}`);
	}
	const content = readTextFile(filePath).trim();
	if (!content) return [];

	// Try parsing as JSON array
	if (content.startsWith('[') || content.startsWith('{')) {
		try {
			const parsed = JSON.parse(content);
			if (Array.isArray(parsed)) {
				if (parsed.length > 0 && Array.isArray(parsed[0])) {
					// Array of arrays
					return parsed.map(row => {
						const rec = {};
						if (explicitCols && explicitCols.length > 0) {
							explicitCols.forEach((col, idx) => {
								if (idx < row.length) rec[normalizeColumnName(col)] = row[idx];
							});
						} else {
							SCHEMA_COLUMNS.forEach(c => {
								if (c.index < row.length) rec[c.name] = row[c.index];
							});
						}
						return rec;
					});
				}
				// Array of objects
				return parsed;
			} else if (typeof parsed === 'object') {
				return [parsed];
			}
		} catch (e) {
			// Might be JSON Lines or JS file
		}
	}

	// Try JSON Lines (JSONL)
	const lines = content.split('\n').map(l => l.trim()).filter(Boolean);
	if (lines.length > 0 && lines[0].startsWith('{') && lines[0].endsWith('}')) {
		try {
			return lines.map(l => JSON.parse(l));
		} catch (e) {
			// Not JSONL
		}
	}

	// Try TSV
	if (content.includes('\t')) {
		const tsvLines = content.split('\n').filter(Boolean);
		let headers = [];
		let startIndex = 0;
		if (tsvLines[0].includes('\t')) {
			const firstRowCols = tsvLines[0].split('\t').map(c => normalizeColumnName(c.trim()));
			if (firstRowCols.some(c => SCHEMA_COLUMNS.some(sc => sc.name === c))) {
				headers = firstRowCols;
				startIndex = 1;
			}
		}
		if (headers.length === 0) {
			headers = explicitCols && explicitCols.length > 0
				? explicitCols.map(normalizeColumnName)
				: SCHEMA_COLUMNS.map(c => c.name);
		}

		const records = [];
		for (let i = startIndex; i < tsvLines.length; i++) {
			const vals = tsvLines[i].split('\t');
			const rec = {};
			headers.forEach((h, idx) => {
				if (idx < vals.length) {
					let v = vals[idx].trim();
					if ((v.startsWith('{') && v.endsWith('}')) || (v.startsWith('[') && v.endsWith(']'))) {
						try { v = JSON.parse(v); } catch (_) { }
					}
					rec[h] = v;
				}
			});
			records.push(rec);
		}
		return records;
	}

	// Try raw JS array rows (e.g. `["씨", "Mr./Ms.", ...],`)
	const rawMatches = [];
	for (const line of lines) {
		const trimmed = line.trim().replace(/,$/, '');
		if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
			try {
				// Use Function to safely evaluate array literal
				const row = new Function(`return ${trimmed}`)();
				if (Array.isArray(row)) {
					const rec = {};
					if (explicitCols && explicitCols.length > 0) {
						explicitCols.forEach((col, idx) => {
							if (idx < row.length) rec[normalizeColumnName(col)] = row[idx];
						});
					} else {
						SCHEMA_COLUMNS.forEach(c => {
							if (c.index < row.length) rec[c.name] = row[c.index];
						});
					}
					rawMatches.push(rec);
				}
			} catch (_) { }
		}
	}
	if (rawMatches.length > 0) return rawMatches;

	throw new Error(`Unable to determine format of ${filePath}. Expected JSON array, JSONL, or TSV.`);
}

function writeDataFile(modifiedLines, filePath = DATA_FILE_PATH) {
	modifiedLines = modifiedLines.filter(l => l !== COLLAPSED_LINE);
	const tmpPath = filePath + '.tmp';
	fs.writeFileSync(tmpPath, modifiedLines.join('\n'), 'utf8');

	// Syntax validation
	try {
		delete require.cache[path.resolve(tmpPath)];
		const testLoad = require(path.resolve(tmpPath));
		if (!testLoad.KR_EN_languageUnits || !Array.isArray(testLoad.KR_EN_languageUnits)) {
			throw new Error("KR_EN_languageUnits is missing or not an array");
		}
	} catch (err) {
		if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
		throw new Error(`Syntax validation failed for updated data.js: ${err.message}`);
	}

	// Safely copy tmp over target file
	fs.copyFileSync(tmpPath, filePath);
	fs.unlinkSync(tmpPath);

	// Automatically update schema analysis if schema_analysis.js is present (only for the real data file: a temp copy must not touch it)
	try {
		const schemaAnalysisPath = path.join(ROOT, 'schema_analysis.js');
		if (path.resolve(filePath) === path.resolve(DATA_FILE_PATH) && fs.existsSync(schemaAnalysisPath)) {
			delete require.cache[schemaAnalysisPath];
			const schemaAnalysis = require(schemaAnalysisPath);
			if (typeof schemaAnalysis.updateSchemaSummary === 'function') {
				schemaAnalysis.updateSchemaSummary();
			}
		}
	} catch (_) { }
}

/** The current schema columns (loadData refreshes them from the loaded file's DATA_SCHEMA). */
function schemaColumns() {
	return SCHEMA_COLUMNS;
}

module.exports = {
	DATA_FILE_PATH,
	LINE_COLUMN,
	schemaColumns,
	normalizeColumnName,
	getDefaultSource,
	loadData,
	unitToRecord,
	formatUnitLine,
	buildUnitFromRecord,
	getUnitLineIndices,
	getUnitLineRanges,
	formatLineRange,
	collapseRange,
	parseInputFile,
	writeDataFile
};
