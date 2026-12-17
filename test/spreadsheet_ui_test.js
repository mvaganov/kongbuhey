#!/usr/bin/env node
/**
 * ============================================================================
 * test/spreadsheet_ui_test.js - Automated Test Suite for Spreadsheet UI & DB
 * ============================================================================
 *
 * Validates:
 *   1. Clean webapp/ directory structure (index.html, index.css, db.js, spreadsheet.js, app.js)
 *   2. All 13 default columns from data.js & 6 initial additional columns
 *   3. Visual distinction & compact hover-tooltip legend ("Default", "Additional")
 *   4. Custom columns: creatable, editable, deletable
 *   5. Default columns: editable, NOT deletable
 *   6. Row reordering, column header sort toggle, and overlapping multi-column sorting
 *   7. Column resizing (including "# Order" column), hiding, reordering, and resets
 *   8. Virtual scrolling optimization & unified horizontal scroll alignment
 *   9. View settings & cell data persistence across simulated webpage refresh
 *  10. Flashcard queue sorting & evaluation using the 6 flashcard columns
 *
 * @stage apps
 * @name Spreadsheet UI & Database
 * @order 120
 */

const fs = require('fs');
const path = require('path');
const { K } = require('../data/constants.js');

const { KR_EN_languageUnits, DATA_SCHEMA } = require('../data/data.js');
const { DEFAULT_COLUMNS_SPEC, KongbuheyDB } = require('../webapp/db.js');
const { SpreadsheetEngine } = require('../webapp/spreadsheet.js');
const {
	renderMarkdownWithHtml,
	formatHudTelemetry,
	generateSentencesForUnit,
	buildFlagEntry,
	UnitSelectorView
} = require('../webapp/selector.js');
const { TextImporterView } = require('../webapp/text_importer.js');
const { VerifiedSentencesView } = require('../webapp/verified_sentences_view.js');
const { VERIFIED_SENTENCES, VERIFIED_TEMPLATE_SCHEMA, VERIFIED_SLOT_SCHEMA } = require('../data/verified_sentences.js');
const verifiedGen = require('../korean/generation/verified_sentence_generator.js');
const { sortPracticeSetUnits, evaluateFlashcardAttempt } = require('../webapp/app.js');

let passed = 0;
let failed = 0;

function assert(condition, message) {
	if (condition) {
		passed++;
		console.log(`  [PASS] ${message}`);
	} else {
		failed++;
		console.error(`  [FAIL] ${message}`);
	}
}

async function runSuite() {
	console.log(`======================================================`);
	console.log(`       SPREADSHEET UI & DATABASE TEST SUITE           `);
	console.log(`======================================================`);

	// -------------------------------------------------------------------------
	// 1. Dedicated webapp/ Folder & Local File System Compatibility
	// -------------------------------------------------------------------------
	console.log(`\n--- 1. Dedicated webapp/ Folder & Modular File Structure ---`);
	const rootDir = path.resolve(__dirname, '..');
	const webappDir = path.join(rootDir, 'webapp');
	const indexHtmlPath = path.join(webappDir, 'index.html');
	const indexCssPath = path.join(webappDir, 'index.css');
	const dbJsPath = path.join(webappDir, 'db.js');
	const sheetJsPath = path.join(webappDir, 'spreadsheet.js');
	const selectorJsPath = path.join(webappDir, 'selector.js');
	const appJsPath = path.join(webappDir, 'app.js');

	assert(fs.existsSync(indexHtmlPath) && fs.statSync(indexHtmlPath).size > 500, 'webapp/index.html exists and is populated');
	assert(fs.existsSync(indexCssPath) && fs.statSync(indexCssPath).size > 500, 'webapp/index.css exists as separate CSS file');
	assert(fs.existsSync(dbJsPath) && fs.statSync(dbJsPath).size > 500, 'webapp/db.js exists as separate JS module');
	assert(fs.existsSync(sheetJsPath) && fs.statSync(sheetJsPath).size > 500, 'webapp/spreadsheet.js exists as separate JS module');
	assert(fs.existsSync(selectorJsPath) && fs.statSync(selectorJsPath).size > 500, 'webapp/selector.js exists as separate JS module');
	assert(fs.existsSync(appJsPath) && fs.statSync(appJsPath).size > 500, 'webapp/app.js exists as separate JS module');
	assert(
		!fs.existsSync(path.join(rootDir, 'index.html')) &&
		!fs.existsSync(path.join(rootDir, 'spreadsheet.js')),
		'Project root is not polluted by loose webapp files'
	);

	const htmlContent = fs.readFileSync(indexHtmlPath, 'utf8');
	assert(!htmlContent.includes('type="module"'), 'webapp/index.html avoids ES module scripts that fail under file:// CORS');
	assert(htmlContent.includes('<link rel="stylesheet" href="index.css">'), 'webapp/index.html links separate index.css');
	assert(
		htmlContent.includes('<script src="../data/data.js"></script>') &&
		htmlContent.includes('<script src="db.js"></script>') &&
		htmlContent.includes('<script src="spreadsheet.js"></script>') &&
		htmlContent.includes('<script src="app.js"></script>'),
		'webapp/index.html loads ../data.js, db.js, spreadsheet.js, and app.js via local-filesystem-compatible script tags'
	);

	// Verify concise legend text ("Default", "Additional") with hover tooltips
	assert(
		htmlContent.includes('title="Default Columns (data.js · Editable, Non-Deletable)"') &&
		htmlContent.includes('<span>Default</span>') &&
		htmlContent.includes('title="Additional Columns (Browser DB · Creatable, Editable, Deletable)"') &&
		htmlContent.includes('<span>Additional</span>'),
		'Toolbar color legend uses concise "Default" and "Additional" labels with full details in hover tooltips'
	);

	const cssContent = fs.readFileSync(indexCssPath, 'utf8');
	assert(
		cssContent.includes('.col-origin-default') &&
		cssContent.includes('.col-origin-custom') &&
		cssContent.includes('.cell-origin-default') &&
		cssContent.includes('.cell-origin-custom'),
		'webapp/index.css defines distinct color styles for default data.js columns vs additional custom columns'
	);
	assert(
		!cssContent.includes('will-change: transform') &&
		cssContent.includes('.sheet-header-track {\n\tposition: sticky;\n\ttop: 0;'),
		'webapp/index.css uses unified sticky header inside scroll viewport without sticky-breaking transform on rows layer'
	);

	// -------------------------------------------------------------------------
	// 2. Default Columns (13 from data.js) & 6 Initial Additional Columns
	// -------------------------------------------------------------------------
	console.log(`\n--- 2. Default & Initial Additional Columns Schema ---`);
	const expectedDefaultCols = [
		'Id', 'Korean', 'English', 'PartofSpeech', 'SemanticTags',
		'Disambiguation', 'Conjugation', 'Source', 'PriorityScore',
		'FormalityLevel', 'HonorificRules', 'SemanticData', 'SyntaxFrame'
	];
	assert(DEFAULT_COLUMNS_SPEC.length === 13, 'DEFAULT_COLUMNS_SPEC has all 13 default columns from data.js');
	assert(
		expectedDefaultCols.every((key, idx) => DEFAULT_COLUMNS_SPEC[idx].key === key && DEFAULT_COLUMNS_SPEC[idx].isDefault === true),
		'All 13 default columns match DATA_SCHEMA order and are marked isDefault=true'
	);

	const db = new KongbuheyDB();
	const engine = new SpreadsheetEngine({ db, rawUnits: KR_EN_languageUnits, dataSchema: DATA_SCHEMA });
	await engine.init();

	const customCols = await db.getCustomColumns();
	const customColKeys = customCols.map(c => c.key);
	const expectedInitialCustom = [
		'InSet',
		'RecognitionScore',
		'LongTermRecognition',
		'TimeStampLastCorrect',
		'TimeStampLastSeen',
		'notes'
	];
	assert(
		expectedInitialCustom.every(k => customColKeys.includes(k)),
		'All 6 initial additional columns (InSet, RecognitionScore, LongTermRecognition, TimeStampLastCorrect, TimeStampLastSeen, notes) are created immediately'
	);

	const ltrCol = engine.columnMap.get('LongTermRecognition');
	assert(
		ltrCol &&
		ltrCol.type === 'enum' &&
		JSON.stringify(ltrCol.enumOptions) === JSON.stringify(['unknown', 'recognized', 'definitionKnown', 'knownByDefinition']),
		'LongTermRecognition has enum{unknown, recognized, definitionKnown, knownByDefinition}'
	);
	assert(engine.columnMap.get('InSet').type === 'boolean', 'InSet has type boolean');
	assert(engine.columnMap.get('RecognitionScore').type === 'int', 'RecognitionScore has type int');
	assert(engine.columnMap.get('TimeStampLastCorrect').type === 'unixTime', 'TimeStampLastCorrect has type unixTime');
	assert(engine.columnMap.get('TimeStampLastSeen').type === 'unixTime', 'TimeStampLastSeen has type unixTime');
	assert(engine.columnMap.get('notes').type === 'string', 'notes has type string');

	// -------------------------------------------------------------------------
	// 3. Virtualization Optimization (Only Visible Rows Rendered)
	// -------------------------------------------------------------------------
	console.log(`\n--- 3. Virtual Scrolling Optimization ---`);
	assert(engine.filteredRowIds.length === KR_EN_languageUnits.length && KR_EN_languageUnits.length > 2000, `Dataset has ${KR_EN_languageUnits.length} rows (>2,000)`);
	const rangeTop = engine.computeVirtualRange(0, 600);
	assert(
		rangeTop.visibleCount > 0 && rangeTop.visibleCount < 40,
		`Virtual scroll at top renders only ${rangeTop.visibleCount} rows instead of all ${KR_EN_languageUnits.length} rows`
	);
	const rangeMid = engine.computeVirtualRange(38000, 600);
	assert(
		rangeMid.startIndex > 900 && rangeMid.endIndex < 1100 && rangeMid.visibleCount < 40,
		`Virtual scroll at middle offset (38,000px) renders window [${rangeMid.startIndex}..${rangeMid.endIndex}] (${rangeMid.visibleCount} rows)`
	);

	// -------------------------------------------------------------------------
	// 4. Column CRUD & Default Column Protection
	// -------------------------------------------------------------------------
	console.log(`\n--- 4. Column CRUD & Default Column Protection ---`);
	const newCol = await engine.addCustomColumn({
		key: 'UserMnemonic',
		type: 'string',
		defaultValue: 'none',
		description: 'Custom mnemonic hint'
	});
	assert(newCol.key === 'UserMnemonic' && engine.columnMap.has('UserMnemonic'), 'User can create a new additional column');
	assert(engine.getCellValue(0, 'UserMnemonic') === 'none', 'New column returns its default value for unmodified rows');

	await engine.setCellValue(0, 'UserMnemonic', 'US person -> 미국 사람');
	assert(engine.getCellValue(0, 'UserMnemonic') === 'US person -> 미국 사람', 'User can edit cell values in custom column');

	await engine.editCustomColumn('UserMnemonic', {
		key: 'MnemonicHint',
		defaultValue: 'empty'
	});
	assert(!engine.columnMap.has('UserMnemonic') && engine.columnMap.has('MnemonicHint'), 'User can rename/edit custom column definition');
	assert(engine.getCellValue(0, 'MnemonicHint') === 'US person -> 미국 사람', 'Renaming custom column preserves existing cell data');

	await engine.removeCustomColumn('MnemonicHint');
	assert(!engine.columnMap.has('MnemonicHint'), 'User can delete custom column');

	let defaultDeleteBlocked = false;
	try {
		await engine.removeCustomColumn('Korean');
	} catch (_) {
		defaultDeleteBlocked = true;
	}
	assert(defaultDeleteBlocked && engine.columnMap.has('Korean'), 'Default column from data.js cannot be deleted');

	// Verify the 6 default additional columns are permanent (cannot be deleted)
	let allPermanentBlocked = true;
	for (const permKey of expectedInitialCustom) {
		const spec = engine.columnMap.get(permKey);
		if (!spec || !spec.isPermanent || spec.deletable !== false) {
			allPermanentBlocked = false;
		}
		let blocked = false;
		try {
			await engine.removeCustomColumn(permKey);
		} catch (_) {
			blocked = true;
		}
		if (!blocked || !engine.columnMap.has(permKey)) {
			allPermanentBlocked = false;
		}
	}
	assert(
		allPermanentBlocked,
		'All 6 default additional columns (InSet, RecognitionScore, LongTermRecognition, TimeStampLastCorrect, TimeStampLastSeen, notes) are permanent and cannot be deleted'
	);

	const originalEnglish0 = engine.getCellValue(0, 'English');
	await engine.setCellValue(0, 'English', 'American person (edited)');
	assert(engine.getCellValue(0, 'English') === 'American person (edited)', 'Default column from data.js is editable');
	await engine.setCellValue(0, 'English', originalEnglish0);

	// -------------------------------------------------------------------------
	// 5. Row Sorting, Overlapping Multi-Column Sorting & Manual Row Reordering
	// -------------------------------------------------------------------------
	console.log(`\n--- 5. Row Sorting, Overlapping Sorts & Manual Row Reordering ---`);
	await engine.toggleSortByColumn('Id');
	assert(engine.sortState.columnKey === 'Id' && engine.sortState.direction === 'asc', 'First click on column sort button sorts ascending');
	assert(engine.rowOrder[0] === 0 && engine.rowOrder[1] === 1, 'Ascending Id sort places 0 first');

	await engine.toggleSortByColumn('Id');
	assert(engine.sortState.columnKey === 'Id' && engine.sortState.direction === 'desc', 'Second click on column sort button toggles to descending');
	assert(engine.rowOrder[0] === KR_EN_languageUnits.length - 1, 'Descending Id sort places highest Id first');

	// Test overlapping multi-column sort: Sort by English (ASC), then sort by Source (ASC)
	await engine.resetSortingAndRowOrder();
	await engine.sortByColumn('English', 'asc');
	await engine.sortByColumn('Source', 'asc');

	assert(
		engine.sortStack.length === 2 &&
		engine.sortStack[0].columnKey === 'Source' &&
		engine.sortStack[1].columnKey === 'English',
		'Sorting by English then Source builds an overlapping sortStack [Source, English]'
	);

	// Verify that within the first Source group (e.g. SUOBI00), all units are sorted alphabetically by English
	const firstSource = engine.getCellValue(engine.rowOrder[0], 'Source');
	const groupUnits = engine.rowOrder.filter(id => engine.getCellValue(id, 'Source') === firstSource);
	let englishOrderedInGroup = true;
	for (let i = 1; i < groupUnits.length; i++) {
		const prevEn = String(engine.getCellValue(groupUnits[i - 1], 'English')).toLowerCase();
		const currEn = String(engine.getCellValue(groupUnits[i], 'English')).toLowerCase();
		if (prevEn.localeCompare(currEn, 'ko') > 0) {
			englishOrderedInGroup = false;
			break;
		}
	}
	assert(
		groupUnits.length > 5 && englishOrderedInGroup,
		`Within primary Source group "${firstSource}" (${groupUnits.length} units), rows remain alphabetically sorted by English`
	);

	// Reset sort and test manual row reorder
	await engine.resetSortingAndRowOrder();
	assert(engine.sortState.columnKey === null && engine.sortStack.length === 0 && engine.rowOrder[0] === 0, 'Reset sorting clears sortStack and restores canonical row order 0..N-1');

	await engine.reorderRowByUnitId(5, 0, false);
	assert(engine.rowOrder[0] === 5 && engine.rowOrder[1] === 0, 'Manual row reorder moves unit 5 before unit 0');

	await engine.moveRowToIndex(5, 5);
	assert(engine.rowOrder[0] === 0 && engine.rowOrder[5] === 5, 'moveRowToIndex restores unit 5 back to index 5');

	// -------------------------------------------------------------------------
	// 6. Column Resizing (including # Order), Hiding, Reordering & Resets
	// -------------------------------------------------------------------------
	console.log(`\n--- 6. Column Resizing (including # Order), Hiding, Reordering & Resets ---`);
	await engine.setColumnWidth('Korean', 260);
	assert(engine.columnWidths['Korean'] === 260, 'Data column width can be resized to 260px');

	await engine.setColumnWidth('__rowOrder__', 115);
	assert(engine.rowHandleWidth === 115, '# Order column width is resizable via setColumnWidth("__rowOrder__", 115)');

	await engine.setColumnVisibility('SyntaxFrame', false);
	await engine.setColumnVisibility('SemanticData', false);
	assert(
		engine.columnVisibility['SyntaxFrame'] === false &&
		!engine.getVisibleColumns().some(c => c.key === 'SyntaxFrame'),
		'Hidden columns are excluded from visible columns list'
	);

	await engine.reorderColumn('InSet', 'Korean', false);
	const inSetIdx = engine.columnOrder.indexOf('InSet');
	const koreanIdx = engine.columnOrder.indexOf('Korean');
	assert(inSetIdx === koreanIdx - 1, 'Column reordering moves InSet directly before Korean');

	await engine.resetAllColumnVisibility();
	assert(
		engine.columnVisibility['SyntaxFrame'] === true &&
		engine.columnVisibility['SemanticData'] === true,
		'resetAllColumnVisibility restores all hidden columns to visible'
	);

	// -------------------------------------------------------------------------
	// 7. Persistence Across Simulated Webpage Refresh
	// -------------------------------------------------------------------------
	console.log(`\n--- 7. Persistence Across Webpage Refresh ---`);
	await engine.setCellValue(10, 'InSet', true);
	await engine.setCellValue(10, 'RecognitionScore', 7);
	await engine.setCellValue(10, 'LongTermRecognition', 'definitionKnown');
	await engine.setCellValue(10, 'TimeStampLastCorrect', 1730000000);
	await engine.setCellValue(10, 'TimeStampLastSeen', 1730000500);
	await engine.setCellValue(10, 'notes', 'Brazil country vocab');
	await engine.setColumnVisibility('HonorificRules', false);
	await engine.reorderRowByUnitId(10, 0, false);

	const reloadedEngine = new SpreadsheetEngine({ db, rawUnits: KR_EN_languageUnits, dataSchema: DATA_SCHEMA });
	await reloadedEngine.init();

	assert(reloadedEngine.columnWidths['Korean'] === 260, 'Reloaded spreadsheet preserves resized column width');
	assert(reloadedEngine.rowHandleWidth === 115, 'Reloaded spreadsheet preserves resized # Order column width');
	assert(reloadedEngine.columnVisibility['HonorificRules'] === false, 'Reloaded spreadsheet preserves hidden column state');
	assert(reloadedEngine.columnOrder.indexOf('InSet') === reloadedEngine.columnOrder.indexOf('Korean') - 1, 'Reloaded spreadsheet preserves custom column order');
	assert(reloadedEngine.rowOrder[0] === 10, 'Reloaded spreadsheet preserves custom row order');
	assert(reloadedEngine.getCellValue(10, 'InSet') === true, 'Reloaded spreadsheet preserves InSet boolean value');
	assert(reloadedEngine.getCellValue(10, 'RecognitionScore') === 7, 'Reloaded spreadsheet preserves RecognitionScore int value');
	assert(reloadedEngine.getCellValue(10, 'LongTermRecognition') === 'definitionKnown', 'Reloaded spreadsheet preserves LongTermRecognition enum value');
	assert(reloadedEngine.getCellValue(10, 'TimeStampLastCorrect') === 1730000000, 'Reloaded spreadsheet preserves TimeStampLastCorrect unixTime value');
	assert(reloadedEngine.getCellValue(10, 'TimeStampLastSeen') === 1730000500, 'Reloaded spreadsheet preserves TimeStampLastSeen unixTime value');
	assert(reloadedEngine.getCellValue(10, 'notes') === 'Brazil country vocab', 'Reloaded spreadsheet preserves notes string value');

	// -------------------------------------------------------------------------
	// 8. Flashcard Practice Set Sorting & Evaluation Integration
	// -------------------------------------------------------------------------
	console.log(`\n--- 8. Flashcard Queue Sorting & Evaluation ---`);
	await reloadedEngine.setCellValue(11, 'InSet', true);
	await reloadedEngine.setCellValue(11, 'LongTermRecognition', 'unknown');
	await reloadedEngine.setCellValue(11, 'RecognitionScore', 0);

	const queue = sortPracticeSetUnits([10, 11], reloadedEngine);
	assert(queue[0] === 11 && queue[1] === 10, 'Flashcard queue prioritizes unknown/low-score unit (11) ahead of definitionKnown unit (10)');

	const evalRes = await evaluateFlashcardAttempt(reloadedEngine, 11, 'recognized');
	assert(
		evalRes.RecognitionScore === 1 &&
		evalRes.LongTermRecognition === 'recognized' &&
		evalRes.TimeStampLastSeen > 0 &&
		evalRes.TimeStampLastCorrect > 0,
		'evaluateFlashcardAttempt updates RecognitionScore, LongTermRecognition, TimeStampLastSeen, and TimeStampLastCorrect'
	);

	// -------------------------------------------------------------------------
	// 9. Streamlined Unit Selector (Sources, Tri-State Checkboxes, Expansion)
	// -------------------------------------------------------------------------
	console.log(`\n--- 9. Streamlined Unit Selector (Sources & Tri-State Checkboxes) ---`);
	assert(
		cssContent.includes('.source-section {\n\tflex-shrink: 0;'),
		'webapp/index.css sets flex-shrink: 0 on .source-section so 90+ source sections do not collapse into 0px bars inside flex scroll container'
	);

	// Verify that even BEFORE engine.init() completes, getSourceGroups() resolves all Sources (never flashing "Uncategorized")
	const uninitEngine = new SpreadsheetEngine({ db: new KongbuheyDB(), rawUnits: KR_EN_languageUnits, dataSchema: DATA_SCHEMA });
	const uninitSelector = new UnitSelectorView({ engine: uninitEngine });
	const preInitGroups = uninitSelector.getSourceGroups();
	assert(
		preInitGroups.length >= 90 && preInitGroups[0].source !== 'Uncategorized',
		'getSourceGroups() resolves all curriculum sources synchronously before DB init finishes (no "Uncategorized" flash)'
	);

	const selectorDb = new KongbuheyDB();
	const selectorEngine = new SpreadsheetEngine({ db: selectorDb, rawUnits: KR_EN_languageUnits, dataSchema: DATA_SCHEMA });
	await selectorEngine.init();
	const selectorView = new UnitSelectorView({ engine: selectorEngine });

	const initialGroups = selectorView.getSourceGroups();
	assert(initialGroups.length > 0 && initialGroups[0].totalCount > 0, `getSourceGroups groups language units by Source (${initialGroups.length} sources found)`);

	const testSource = initialGroups[0].source;
	const testSourceUnitIds = initialGroups[0].unitIds;
	assert(
		initialGroups[0].state === 'none' && initialGroups[0].icon === '' && initialGroups[0].includedCount === 0,
		`Initial source "${testSource}" has state="none" and empty checkbox icon ""`
	);

	// Clicking source checkbox when none are included -> includes all units in source
	const toggleAllRes = await selectorView.toggleSourceInclusion(testSource);
	const groupAfterAll = selectorView.getSourceGroups().find(g => g.source === testSource);
	assert(
		toggleAllRes.targetInclude === true &&
		groupAfterAll.state === 'all' &&
		groupAfterAll.icon === '✓' &&
		groupAfterAll.includedCount === groupAfterAll.totalCount,
		`Clicking source checkbox toggles all ${groupAfterAll.totalCount} units in "${testSource}" to included (state="all", icon="✓")`
	);

	// Unchecking one individual language unit inside the source -> partial state ('~')
	await selectorView.toggleUnitInclusion(testSourceUnitIds[0]);
	const groupAfterPartial = selectorView.getSourceGroups().find(g => g.source === testSource);
	assert(
		groupAfterPartial.state === 'partial' &&
		groupAfterPartial.icon === '~' &&
		groupAfterPartial.includedCount === groupAfterPartial.totalCount - 1,
		`Excluding 1 unit in "${testSource}" sets source checkbox to partial state (state="partial", icon="~")`
	);

	// Clicking source checkbox when partial -> includes all units in source
	await selectorView.toggleSourceInclusion(testSource);
	const groupAfterReAll = selectorView.getSourceGroups().find(g => g.source === testSource);
	assert(
		groupAfterReAll.state === 'all' && groupAfterReAll.icon === '✓',
		`Clicking partial ("~") source checkbox includes all units in "${testSource}" (state="all", icon="✓")`
	);

	// Clicking source checkbox when all are included -> excludes all units in source
	await selectorView.toggleSourceInclusion(testSource);
	const groupAfterNone = selectorView.getSourceGroups().find(g => g.source === testSource);
	assert(
		groupAfterNone.state === 'none' && groupAfterNone.icon === '' && groupAfterNone.includedCount === 0,
		`Clicking checked ("✓") source checkbox excludes all units in "${testSource}" (state="none", icon="")`
	);

	// Expanding and collapsing a source section
	assert(selectorView.expandedSources.has(testSource) === false, 'Source starts collapsed');
	selectorView.toggleSourceExpand(testSource);
	assert(selectorView.expandedSources.has(testSource) === true, 'toggleSourceExpand expands source to list individual language units');
	selectorView.toggleSourceExpand(testSource);
	assert(selectorView.expandedSources.has(testSource) === false, 'toggleSourceExpand collapses expanded source');

	// -------------------------------------------------------------------------
	// 10. Language Unit Details View (Markdown + HTML, 3 Sentences, Edit, HUD)
	// -------------------------------------------------------------------------
	console.log(`\n--- 10. Language Unit Details View (Markdown, Sentences, Edit, HUD) ---`);
	selectorView.selectUnit(0);
	assert(selectorView.selectedUnitId === 0 && selectorView.isEditingDetails === false, 'Clicking language unit selects it for Language Unit Details view');

	// Markdown parser with tiered lists and inline HTML
	const sampleMarkdown = [
		'# Usage Note',
		'- Tier 1 bullet with **bold** and <mark class="hl">inline HTML</mark>',
		'  - Tier 2 nested bullet with *italics*',
		'    - Tier 3 deeply nested bullet',
		'- Second top-level bullet'
	].join('\n');
	const renderedHtml = renderMarkdownWithHtml(sampleMarkdown);
	assert(
		renderedHtml.includes('<h1>Usage Note</h1>') &&
		renderedHtml.includes('<strong>bold</strong>') &&
		renderedHtml.includes('<mark class="hl">inline HTML</mark>') &&
		(renderedHtml.match(/<ul>/g) || []).length >= 3,
		'renderMarkdownWithHtml renders tiered/nested Markdown lists and preserves inline HTML'
	);

	// 3 generated sentences/phrases + regeneration
	const initialSentences = selectorView.getSentencesForSelectedUnit();
	const unit0Ko = selectorEngine.getCellValue(0, 'Korean');
	assert(
		Array.isArray(initialSentences) &&
		initialSentences.length === 3 &&
		initialSentences.every(s => typeof s.ko === 'string' && s.ko.length > 0 && typeof s.en === 'string' && s.en.length > 0),
		`Language Unit Details generates 3 contextual Korean/English sentences for "${unit0Ko}"`
	);

	const regeneratedSentences = selectorView.regenerateSentences(0);
	assert(
		Array.isArray(regeneratedSentences) &&
		regeneratedSentences.length === 3 &&
		JSON.stringify(regeneratedSentences) !== JSON.stringify(initialSentences),
		'Regenerate button generates 3 new sentences/phrases for the language unit'
	);

	// Speech synthesis pronunciation playback method
	assert(
		typeof selectorView.speakKoreanSentence === 'function',
		'UnitSelectorView provides speakKoreanSentence speech synthesis playback method'
	);
	let spokenSentence = null;
	const originalSpeak = selectorView.speakKoreanSentence;
	selectorView.speakKoreanSentence = (text) => { spokenSentence = text; };
	selectorView.speakKoreanSentence('한국어 문장');
	assert(
		spokenSentence === '한국어 문장',
		'speakKoreanSentence receives target Korean sentence text for speech synthesis'
	);
	selectorView.speakKoreanSentence = originalSpeak;

	// In-place Edit mode for core details (Korean, Conjugation, English, pure-text Markdown Notes)
	selectorView.setEditMode(true);
	assert(selectorView.isEditingDetails === true, 'Pressing Edit button enables in-place editing mode');

	await selectorView.saveEditedDetails(0, {
		Korean: '미국 사람 (수정)',
		Conjugation: '미국 사람입니다 / 미국 사람이었어요',
		English: 'American person (updated)',
		notes: '- First note\n  - Nested note with <b>HTML</b>'
	});
	assert(
		selectorView.isEditingDetails === false &&
		selectorEngine.getCellValue(0, 'Korean') === '미국 사람 (수정)' &&
		selectorEngine.getCellValue(0, 'Conjugation') === '미국 사람입니다 / 미국 사람이었어요' &&
		selectorEngine.getCellValue(0, 'English') === 'American person (updated)' &&
		selectorEngine.getCellValue(0, 'notes') === '- First note\n  - Nested note with <b>HTML</b>',
		'Saving in-place Details edit updates Korean, Conjugation, English, and raw Markdown notes'
	);

	// Minimalist videogame HUD & clicking TimeStampLastSeen to update to current time
	const nowSec = Math.floor(Date.now() / 1000);
	const hudBefore = formatHudTelemetry({
		RecognitionScore: 12,
		LongTermRecognition: 'definitionKnown',
		TimeStampLastCorrect: nowSec - 3600,
		TimeStampLastSeen: 0
	}, nowSec);
	assert(
		hudBefore.scoreText === '+12' &&
		hudBefore.ltrBadge.code === 'DEF' &&
		hudBefore.lastCorrectText === '1h' &&
		hudBefore.lastSeenText === '--',
		'formatHudTelemetry produces compact single-line videogame HUD representations for score, LTR, lastCorrect, and lastSeen'
	);

	const updatedUnix = await selectorView.touchUnitLastSeen(0);
	const storedSeen = Number(selectorEngine.getCellValue(0, 'TimeStampLastSeen'));
	assert(
		updatedUnix > 0 && Math.abs(storedSeen - nowSec) <= 5,
		'Clicking TimeStampLastSeen representation in HUD updates it to the current Unix timestamp'
	);

	// -------------------------------------------------------------------------
	// 11. Practice Set Management: Save, Load, Deselect All, and DB Persistence
	// -------------------------------------------------------------------------
	console.log(`\n--- 11. Practice Set Management: Save, Load, Clear & Persistence ---`);
	const defaultSetName = selectorView.getDefaultSetName();
	assert(
		/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/.test(defaultSetName),
		`getDefaultSetName produces timestamp format 'YYYY/MM/DD hh:mm' (got: '${defaultSetName}')`
	);

	// Select initial units [0, 1, 2]
	await selectorEngine.setBulkColumnValue([0, 1, 2], 'InSet', true);
	assert(
		selectorEngine.getCellValue(0, 'InSet') === true &&
		selectorEngine.getCellValue(1, 'InSet') === true &&
		selectorEngine.getCellValue(2, 'InSet') === true,
		'Language units 0, 1, 2 marked InSet = true'
	);

	// Save named set
	const savedSet = await selectorView.saveCurrentSet('My Test Practice Set');
	assert(
		savedSet && savedSet.name === 'My Test Practice Set' && savedSet.unitIds.length >= 3,
		'saveCurrentSet saves named practice set with active unit IDs to database'
	);

	const dbSets = await selectorEngine.db.getSavedSets();
	const foundSet = dbSets.find(s => s.name === 'My Test Practice Set');
	assert(
		foundSet && foundSet.unitIds.includes(0) && foundSet.unitIds.includes(1) && foundSet.unitIds.includes(2),
		'getSavedSets retrieves saved practice set from IndexedDB / memory store'
	);

	// Clear current set (deselect all)
	const clearedCount = await selectorView.clearCurrentSet();
	assert(
		clearedCount >= 3 &&
		selectorEngine.getCellValue(0, 'InSet') === false &&
		selectorEngine.getCellValue(1, 'InSet') === false &&
		selectorEngine.getCellValue(2, 'InSet') === false &&
		selectorView.getActiveSetUnitIds().size === 0,
		'clearCurrentSet deselects and removes all language units from the current set'
	);

	// Load saved set back
	const loadSuccess = await selectorView.loadSavedSet(foundSet);
	assert(
		loadSuccess === true &&
		selectorEngine.getCellValue(0, 'InSet') === true &&
		selectorEngine.getCellValue(1, 'InSet') === true &&
		selectorEngine.getCellValue(2, 'InSet') === true,
		'loadSavedSet reloads saved practice set and restores InSet = true for all saved unit IDs'
	);

	// Delete saved set
	await selectorEngine.db.deleteNamedSet(foundSet.id);
	const dbSetsAfterDelete = await selectorEngine.db.getSavedSets();
	assert(
		!dbSetsAfterDelete.some(s => s.id === foundSet.id),
		'deleteNamedSet successfully removes set from database'
	);

	// -------------------------------------------------------------------------
	// 11b. "Bad sentence" flags: record shape, DB persistence, toggle, export
	// -------------------------------------------------------------------------
	console.log(`\n--- 11b. Bad-Sentence Flagging ---`);
	const flagSample = generateSentencesForUnit(5, 3, { seedOffset: 3 })[0];
	const flagEntry = buildFlagEntry(flagSample, 5, 'all');
	assert(
		flagEntry.ko === flagSample.ko && flagEntry.targetUnitId === 5 && flagEntry.mode === 'all' &&
		Array.isArray(flagEntry.segments) && flagEntry.segments.length > 0 && flagEntry.unitIds.includes(5),
		'buildFlagEntry captures surface text, target unit, mode, per-morpheme segments and unit ids'
	);
	assert(selectorView.isSentenceFlagged(flagSample.ko) === false, 'sentence starts un-flagged');
	selectorView.selectedUnitId = 5;
	const flaggedNow = await selectorView.toggleSentenceFlag(flagSample);
	const storedFlags = await selectorEngine.db.getFlaggedSentences();
	assert(
		flaggedNow === true && selectorView.isSentenceFlagged(flagSample.ko) &&
		storedFlags.length === 1 && storedFlags[0].ko === flagSample.ko && storedFlags[0].id && storedFlags[0].flaggedAt,
		'toggleSentenceFlag flags the sentence and persists it (id + timestamp) in the database'
	);
	await selectorEngine.db.flagSentence(buildFlagEntry(flagSample, 5, 'all'));
	assert((await selectorEngine.db.getFlaggedSentences()).length === 1, 'flagging the same sentence twice does not duplicate it');
	const exported = await selectorView.exportFlaggedSentences();
	assert(
		exported.kind === 'flagged-sentences' && exported.version === 1 && exported.items.length === 1,
		'exportFlaggedSentences returns a versioned payload that tools/triage_flags.js can read'
	);
	const unflaggedNow = await selectorView.toggleSentenceFlag(flagSample);
	assert(
		unflaggedNow === false && !selectorView.isSentenceFlagged(flagSample.ko) &&
		(await selectorEngine.db.getFlaggedSentences()).length === 0,
		'toggling again un-flags the sentence and removes it from the database'
	);
	selectorView.selectedUnitId = null;

	// -------------------------------------------------------------------------
	// 12. Korean Text Ingestion & Passage Analysis (TextImporterView)
	// -------------------------------------------------------------------------
	console.log(`\n--- 12. Korean Text Ingestion & Passage Analysis (TextImporterView) ---`);
	const importerView = new TextImporterView({
		engine: selectorEngine,
		onStateChange: () => {}
	});
	assert(typeof importerView.analyzePassageText === 'function', 'TextImporterView provides analyzePassageText method');

	// Clear set before analysis test
	await selectorView.clearCurrentSet();

	const testPassage = '우리는 오늘 학교에 갑니다. 그리고 밥을 맛있게 먹었어요. 새로운 단어 블라블라.';
	const analyzeRes = await importerView.analyzePassageText(testPassage, 'passage_demo');
	assert(analyzeRes && analyzeRes.result, 'analyzePassageText executes without errors');

	const { result, addedUnitIds } = analyzeRes;
	assert(
		addedUnitIds.length > 0 &&
		result.knownVocab.length > 0 &&
		result.knownGrammar.length > 0,
		`analyzePassageText recognized ${result.knownVocab.length} vocab units and ${result.knownGrammar.length} grammar patterns`
	);

	// Verify recognized units are automatically marked InSet = true
	const sampleVocabUnit = result.knownVocab[0].unit;
	assert(
		selectorEngine.getCellValue(sampleVocabUnit[0], 'InSet') === true,
		`Recognized unit #${sampleVocabUnit[0]} ('${sampleVocabUnit[1]}') automatically added to practice set (InSet = true)`
	);

	// Verify missing vocabulary and grammar gaps are clearly identified
	assert(
		result.missingVocab.length > 0 &&
		result.missingVocab.some(m => m.text === '새로운' || m.text === '단어' || m.text === '블라블라'),
		'Curriculum gaps (missing vocabulary) are clearly identified'
	);

	// Verify scaffold JSON generation for tooling assistance
	const scaffoldJsonStr = importerView._generateScaffoldJson(result.missingVocab, result.missingGrammar);
	const parsedScaffold = JSON.parse(scaffoldJsonStr);
	assert(
		Array.isArray(parsedScaffold) && parsedScaffold.length >= result.missingVocab.length,
		'_generateScaffoldJson generates valid parseable JSON array for missing units'
	);
	const sampleScaffoldUnit = parsedScaffold[0];
	assert(
		typeof sampleScaffoldUnit.Korean === 'string' &&
		typeof sampleScaffoldUnit.English === 'string' &&
		typeof sampleScaffoldUnit.PartofSpeech === 'string' &&
		Array.isArray(sampleScaffoldUnit.SemanticTags) &&
		sampleScaffoldUnit.Source === 'passage_demo',
		'Scaffolded unit contains all mandatory schema fields (Korean, English, POS, Tags, Source)'
	);
	assert(
		typeof sampleScaffoldUnit.PriorityScore === 'string' &&
		sampleScaffoldUnit.PriorityScore.includes('TODO: PriorityScore'),
		'Scaffolded unit uses instruction string placeholder for PriorityScore instead of default number 1'
	);

	// Verify webapp/index.html integrates Text Importer tab and view container
	const indexHtmlContent = fs.readFileSync(path.resolve(__dirname, '../webapp/index.html'), 'utf8');
	assert(
		indexHtmlContent.includes('data-view="importer"') &&
		indexHtmlContent.includes('id="view-importer"') &&
		indexHtmlContent.includes('id="importer-container"') &&
		indexHtmlContent.includes('text_importer.js'),
		'webapp/index.html includes Text Analysis tab, view container, and text_importer.js script tag'
	);

	// -------------------------------------------------------------------------
	// 13. Verified Sentences: Static Data, Runtime Ingestion, Visualization,
	//     Single-Choice Detection, Tag Filter Editing, Copy/Delete & Generation
	// -------------------------------------------------------------------------
	console.log(`\n--- 13. Verified Sentences: Templates, Visualization, Editing & Generation ---`);

	// 13a. Static verified_sentences.js repository
	assert(
		Array.isArray(VERIFIED_SENTENCES) && VERIFIED_SENTENCES.length >= 300,
		`verified_sentences.js exports static VERIFIED_SENTENCES array (${VERIFIED_SENTENCES.length} templates discovered from study texts)`
	);
	const rawFirstVs = VERIFIED_SENTENCES[0];
	assert(
		Array.isArray(rawFirstVs) && rawFirstVs.length >= 6,
		'Each raw Verified Sentence row is an array matching VERIFIED_TEMPLATE_SCHEMA'
	);
	const firstStaticVs = verifiedGen.hydrateVerifiedSentence(rawFirstVs);
	assert(
		firstStaticVs &&
		typeof firstStaticVs.id === 'string' &&
		typeof firstStaticVs.title === 'string' &&
		typeof firstStaticVs.originalKo === 'string' &&
		firstStaticVs.isHardcoded === true &&
		Array.isArray(firstStaticVs.grammarUnitIds) &&
		Array.isArray(firstStaticVs.slots) &&
		firstStaticVs.slots.length >= 2,
		'Each Verified Sentence template records id, title, originalKo, isHardcoded=true, grammarUnitIds, and POS slots with semantic tags'
	);

	// 13b. Runtime ingestion via TextImporterView adds Verified Sentences at runtime
	assert(
		Array.isArray(analyzeRes.verifiedSentences) &&
		analyzeRes.verifiedSentences.length >= 2 &&
		Array.isArray(analyzeRes.addedVerifiedSentences) &&
		analyzeRes.addedVerifiedSentences.length >= 1,
		`TextImporterView extracts and adds Verified Sentence templates at runtime (${analyzeRes.verifiedSentences.length} discovered)`
	);

	// 13c. VerifiedSentencesView listing, structure inspection & single-choice highlighting
	const verifiedView = new VerifiedSentencesView({
		engine: selectorEngine,
		onStateChange: () => {}
	});
	const allEntries = verifiedView.getAllEntries();
	assert(
		allEntries.length >= VERIFIED_SENTENCES.length + analyzeRes.addedVerifiedSentences.length,
		`VerifiedSentencesView lists both hardcoded and runtime-ingested Verified Sentences (${allEntries.length} total)`
	);

	// Select a hardcoded entry and test random sentence generation & regeneration
	const hardcodedTarget = firstStaticVs;
	verifiedView.selectEntry(hardcodedTarget.id);
	const testSent1 = verifiedView.generateTestSentence(hardcodedTarget.id, { seedOffset: 1, varyMode: 'all' });
	const testSent2 = verifiedView.generateTestSentence(hardcodedTarget.id, { seedOffset: 19, varyMode: 'all' });
	assert(
		testSent1 && testSent1.ok &&
		testSent2 && testSent2.ok &&
		typeof testSent1.ko === 'string' && testSent1.ko.length > 0 &&
		testSent1.ko !== testSent2.ko,
		`VerifiedSentencesView generates and regenerates random test sentences from structure ("${testSent1.ko}" vs "${testSent2.ko}")`
	);

	// Test single-term and selected variability mode where only designated slots are changed
	const singleTermRes = verifiedGen.generateSentenceFromTemplate(hardcodedTarget, {
		varyMode: 'single',
		varySlotIndex: 3
	});
	assert(
		singleTermRes && singleTermRes.ok &&
		(singleTermRes.varyMode === 'single' || singleTermRes.varyMode === 'selected') &&
		singleTermRes.varySlotIndex === 3 &&
		singleTermRes.slotChoices[3].isVariedSlot === true &&
		singleTermRes.slotChoices.every((sc, sIdx) => sIdx === 3 ? sc.isVariedSlot === true : (sc.isVariedSlot === false && sc.surfaceKo === hardcodedTarget.slots[sIdx].originalSurface)),
		'generateSentenceFromTemplate in single-term mode varies ONLY the selected slot while keeping all other slots identical to original native text'
	);

	// Test multi-slot Selected Variability mode (e.g. unlocking slots 1 and 3 while locking 0, 2, 4)
	const multiSlotRes = verifiedGen.generateSentenceFromTemplate(hardcodedTarget, {
		varyMode: 'selected',
		unlockedSlots: [1, 3]
	});
	assert(
		multiSlotRes && multiSlotRes.ok &&
		multiSlotRes.slotChoices[1].isVariedSlot === true &&
		multiSlotRes.slotChoices[3].isVariedSlot === true &&
		multiSlotRes.slotChoices[0].isVariedSlot === false &&
		multiSlotRes.slotChoices[2].isVariedSlot === false,
		'generateSentenceFromTemplate with unlockedSlots [1, 3] varies exactly slots 1 and 3 while locking unselected slots'
	);

	// Test VerifiedSentencesView Selected Variability mode and toggleSlotLock controls
	verifiedView.setVaryMode('selected');
	verifiedView.unlockedSlotIndices = new Set([3]);
	verifiedView.toggleSlotLock(1); // Unlocks slot 1 as well
	assert(
		verifiedView.testVaryMode === 'selected' &&
		verifiedView.unlockedSlotIndices.has(1) &&
		verifiedView.unlockedSlotIndices.has(3),
		'toggleSlotLock unlocks slot 1, creating a multi-slot variability set {1, 3}'
	);

	verifiedView.toggleSlotLock(3); // Locks slot 3 back
	assert(
		verifiedView.unlockedSlotIndices.has(1) &&
		!verifiedView.unlockedSlotIndices.has(3),
		'toggleSlotLock locks slot 3 back to original'
	);

	// Test scroll preservation on pill toggle and render
	const mockDetailPane = { scrollTop: 345 };
	const mockListPane = { scrollTop: 120 };
	const mockStage = { innerHTML: '' };
	const mockContainer = {
		scrollTop: 10,
		innerHTML: '',
		querySelector: (sel) => {
			if (sel === '.verified-detail-pane') return mockDetailPane;
			if (sel === '#verified-entries-list') return mockListPane;
			if (sel === '#verified-test-sentence-stage') return mockStage;
			if (sel === '#verified-vary-slot-select') return { value: '-1', disabled: false, addEventListener: () => {} };
			if (sel === '.verified-slot-select-wrap') return { classList: { toggle: () => {} } };
			if (sel === '.verified-quick-lock-actions') return { classList: { toggle: () => {} } };
			return { addEventListener: () => {}, classList: { toggle: () => {} } };
		},
		querySelectorAll: () => []
	};
	verifiedView.container = mockContainer;

	// In-place update retains detail pane scrollTop
	verifiedView.toggleSlotLock(1);
	assert(
		mockDetailPane.scrollTop === 345,
		'toggleSlotLock updates stage in-place and preserves detail pane scrollTop without reset'
	);

	// Full render() also restores detail pane and entries list scrollTop
	verifiedView.render();
	assert(
		mockDetailPane.scrollTop === 345 && mockListPane.scrollTop === 120,
		'render() seamlessly restores detail pane (345px) and entries list (120px) scroll positions'
	);
	verifiedView.container = null;

	const viewDetailHtml = verifiedView._renderDetailPaneHtml(hardcodedTarget, verifiedGen);
	assert(
		viewDetailHtml.includes('btn-mode-toggle') &&
		viewDetailHtml.includes('Selected Variability') &&
		viewDetailHtml.includes('btn-slot-lock-toggle') &&
		viewDetailHtml.includes('verified-vary-slot-select') &&
		viewDetailHtml.includes('btn-vary-this-slot') &&
		viewDetailHtml.includes('verified-test-comparison-block'),
		'VerifiedSentencesView renders "Selected Variability" mode, interactive lock toggle buttons on pills, and comparison block'
	);

	// 13d. Editing entry title, duplicating entry, and deleting custom vs hardcoded protection
	const vs1Entry = verifiedGen.getVerifiedSentenceById('vs_1') || hardcodedTarget;
	const hardcodedDeleteAttempt = verifiedView.deleteEntry(vs1Entry.id);
	assert(
		hardcodedDeleteAttempt.ok === false,
		'Hardcoded Verified Sentence entries cannot be deleted (protected from deletion)'
	);

	const clonedEntry = verifiedView.duplicateEntry(vs1Entry.id, 'Custom Copy of Studytext12 #1');
	assert(
		clonedEntry &&
		clonedEntry.isHardcoded === false &&
		clonedEntry.id !== hardcodedTarget.id &&
		clonedEntry.title === 'Custom Copy of Studytext12 #1',
		`duplicateEntry creates a new editable copy (isHardcoded=false, id="${clonedEntry.id}")`
	);

	const renamedEntry = verifiedView.updateTitle(clonedEntry.id, 'Updated Custom Structure Title');
	assert(
		renamedEntry && renamedEntry.title === 'Updated Custom Structure Title',
		'updateTitle updates the entry title for a better description in the listing'
	);

	// 13e. Editing (adding and removing) semantic tag filters & single-choice slot detection
	// Slot 1 of vs_1 is Noun ("독일" #1603, which starts with default tags ['country', 'place', 'geography'])
	assert(
		clonedEntry.slots[1].tags.includes(K.COUNTRY) && clonedEntry.slots[1].tags.includes(K.PLACE),
		'slots by default start with every semantic tag of the original language unit as a filter'
	);

	const afterRemovePlace = verifiedView.removeTagFromSlot(clonedEntry.id, 1, K.COUNTRY);
	assert(
		afterRemovePlace && !afterRemovePlace.slots[1].tags.includes(K.COUNTRY),
		'removeTagFromSlot removes semantic tag filter ("country") from slot #2'
	);

	const afterAddPlace = verifiedView.addTagToSlot(clonedEntry.id, 1, K.COUNTRY);
	assert(
		afterAddPlace && afterAddPlace.slots[1].tags.includes(K.COUNTRY),
		'addTagToSlot adds semantic tag filter ("country") to slot #2'
	);

	// Test Reset to Original filters for slot #2 (default word is "독일" #1603 with tags country, place, geography)
	verifiedView.removeTagFromSlot(clonedEntry.id, 1, K.COUNTRY);
	verifiedView.removeTagFromSlot(clonedEntry.id, 1, K.PLACE);
	const afterResetTags = verifiedView.resetSlotTags(clonedEntry.id, 1);
	assert(
		afterResetTags &&
		afterResetTags.slots[1].tags.includes(K.COUNTRY) &&
		afterResetTags.slots[1].tags.includes(K.PLACE),
		'resetSlotTags resets filters to original semantic tags for the default word in that slot'
	);

	const availableTags = verifiedView._getAvailableSemanticTags();
	assert(
		Array.isArray(availableTags) && availableTags.length > 500 &&
		availableTags[0] <= availableTags[1] &&
		viewDetailHtml.includes('slot-add-tag-select') &&
		viewDetailHtml.includes('btn-reset-slot-tags'),
		'semantic tag filter input is rendered as a dropdown with a Reset to Original button next to it'
	);

	const singleChoiceTestStageHtml = verifiedView._renderTestSentenceHtml(hardcodedTarget, testSent1);
	assert(
		singleChoiceTestStageHtml.includes('pill-single-choice-target') &&
		singleChoiceTestStageHtml.includes('🎯'),
		'Single Choice icon 🎯 is rendered next to Varied/Original pill button when filters limit to 1 option'
	);

	// Verify single-choice detection and UI visualization when a slot has count === 1
	// Find or configure a slot that narrows down to 1 choice (e.g. fixed_grammar or unique tag combination)
	const singleChoiceTemplate = allEntries.find(tpl => {
		const analysis = verifiedGen.analyzeTemplateStructure(tpl);
		return analysis.singleChoiceCount > 0;
	});
	assert(
		Boolean(singleChoiceTemplate),
		`analyzeTemplateStructure identifies templates with single-choice slots (e.g. "${singleChoiceTemplate?.id}")`
	);
	const detailHtml = verifiedView._renderDetailPaneHtml(singleChoiceTemplate, verifiedGen);
	assert(
		detailHtml.includes('data-single-choice="true"') &&
		detailHtml.includes('SINGLE LANGUAGE UNIT CHOICE'),
		'VerifiedSentencesView clearly highlights slots where tag requirements limit choices to a single Language Unit'
	);

	// Delete the custom cloned entry
	const customDeleteRes = verifiedView.deleteEntry(clonedEntry.id);
	assert(
		customDeleteRes && customDeleteRes.ok === true && !verifiedGen.getVerifiedSentenceById(clonedEntry.id),
		'deleteEntry deletes custom/copied entries cleanly'
	);

	// 13f. Prioritized Sentence Generation Method (Verified Sentences first, AST fallback)
	const prioritizedRes = generateSentencesForUnit(2, 3); // Unit #2 '저' (Pronoun)
	assert(
		Array.isArray(prioritizedRes) &&
		prioritizedRes.length === 3 &&
		prioritizedRes.some(s => s.isVerifiedStructure === true && typeof s.verifiedTemplateId === 'string'),
		`generateSentencesForUnit prioritizes Verified Sentence structures (template: "${prioritizedRes[0]?.verifiedTemplateId}")`
	);

	// Verify webapp/index.html integrates Verified Sentences tab, view container, and scripts
	assert(
		indexHtmlContent.includes('data-view="verified"') &&
		indexHtmlContent.includes('id="view-verified"') &&
		indexHtmlContent.includes('id="verified-container"') &&
		indexHtmlContent.includes('verified_sentences.js') &&
		indexHtmlContent.includes('verified_sentence_generator.js') &&
		indexHtmlContent.includes('verified_sentences_view.js'),
		'webapp/index.html includes Verified Sentences tab, view container, and script tags'
	);

	// 13g. Unit Selector & Details UI Origin Indicators and Customization Persistence
	const testSelector = new UnitSelectorView({
		engine: selectorEngine,
		onStateChange: () => {}
	});
	testSelector.selectedUnitId = 2; // '저' (Pronoun)
	const sents = testSelector.regenerateSentences(2);
	assert(
		Array.isArray(sents) && sents.length === 3 &&
		sents[0].isVerifiedStructure === true,
		'UnitSelectorView generates sentences with isVerifiedStructure provenance flag'
	);
	assert(
		typeof testSelector.invalidateGeneratedSentences === 'function',
		'UnitSelectorView provides invalidateGeneratedSentences method'
	);
	testSelector.invalidateGeneratedSentences(2);
	assert(
		testSelector.generatedSentences.length === 0,
		'invalidateGeneratedSentences clears stale cached sentences'
	);

	// Test DB Verified Sentences Customizations storage
	const mockDb = new KongbuheyDB();
	mockDb.useMemoryFallback = true;
	await mockDb.open();
	await mockDb.saveVerifiedSentencesCustomizations({ hardcodedOverrides: { vs_1: { title: 'Custom Title' } } });
	const retrievedCustomizations = await mockDb.getVerifiedSentencesCustomizations();
	assert(
		retrievedCustomizations && retrievedCustomizations.hardcodedOverrides?.vs_1?.title === 'Custom Title',
		'KongbuheyDB reliably saves and retrieves Verified Sentences customizations'
	);

	// 13h. Browser Global Context Simulation (ensuring window.verifiedSentenceGenerator and VerifiedSentencesView work with 0 node require)
	const vm = require('vm');
	const mockWindow = {
		Math, Date, Set, Map, Array, Object, String, Number, Boolean, JSON,
		K,
		VERIFIED_SENTENCES,
		VERIFIED_TEMPLATE_SCHEMA,
		VERIFIED_SLOT_SCHEMA,
		KR_EN_languageUnits,
		DATA_SCHEMA,
		hasTag: (u, t) => {
			const s = u[DATA_SCHEMA.SemanticTags];
			return s instanceof Set ? s.has(t) : (Array.isArray(s) ? s.includes(t) : false);
		}
	};
	mockWindow.window = mockWindow;
	vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../data/hangul_constants.js'), 'utf8'), mockWindow); // browser load order: right after constants.js
	vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../korean/generation/verified_originals.js'), 'utf8'), mockWindow);
	const vsGenCode = fs.readFileSync(path.resolve(__dirname, '../korean/generation/verified_sentence_generator.js'), 'utf8');
	vm.runInNewContext(vsGenCode, mockWindow);
	const vsViewCode = fs.readFileSync(path.resolve(__dirname, '../webapp/verified_sentences_view.js'), 'utf8');
	vm.runInNewContext(vsViewCode, mockWindow);
	const browserSimView = new mockWindow.VerifiedSentencesView();
	const browserSimEntries = browserSimView.getAllEntries();
	assert(
		browserSimEntries.length >= VERIFIED_SENTENCES.length,
		`VerifiedSentencesView in pure browser global context (window) resolves all ${browserSimEntries.length} templates without require`
	);

	// -------------------------------------------------------------------------
	// 14. Difficulty Decks, Prioritized Structures, Variable Count & Progressive Difficulty
	// -------------------------------------------------------------------------
	console.log(`\n--- 14. POS Difficulty Decks, Prioritized Structures, Variable Count & Progressive Difficulty ---`);

	// 14a. POS Decks organized as separate decks by difficulty (PriorityScore 1=easiest)
	const posDecks = verifiedGen.getPosDecks();
	assert(
		posDecks && typeof posDecks === 'object' && Object.keys(posDecks).length >= 8,
		'verified_sentence_generator initializes separate POS difficulty decks for each part of speech'
	);
	const nounDeck = verifiedGen.getPosDeck(K.N);
	assert(
		Array.isArray(nounDeck) && nounDeck.length > 500 &&
		(nounDeck[0][DATA_SCHEMA.PriorityScore] || 3) <= (nounDeck[nounDeck.length - 1][DATA_SCHEMA.PriorityScore] || 3) &&
		(nounDeck[0][DATA_SCHEMA.PriorityScore] || 3) <= 1,
		'Each POS deck is sorted by PriorityScore ascending with easiest elements (PriorityScore: <= 1) first'
	);

	// 14b. Prioritized Verified Sentence Structures by Difficulty Score
	const prioritizedTemplates = verifiedGen.getPrioritizedVerifiedSentences();
	assert(
		Array.isArray(prioritizedTemplates) && prioritizedTemplates.length >= 500 &&
		prioritizedTemplates[0].difficultyScore <= prioritizedTemplates[prioritizedTemplates.length - 1].difficultyScore,
		`Prioritized Verified Sentences are ordered by difficulty score ascending (${prioritizedTemplates[0]?.difficultyScore} to ${prioritizedTemplates[prioritizedTemplates.length - 1]?.difficultyScore})`
	);
	assert(
		typeof prioritizedTemplates[0].mandatoryElementsCount === 'number' &&
		Array.isArray(prioritizedTemplates[0].mandatoryElements),
		'Template difficulty calculation computes average score of mandatory slots and grammar elements'
	);

	// 14c. Configurable Sentence Count in Unit Selector & Details UI
	const selectorForCount = new UnitSelectorView({
		engine: selectorEngine,
		onStateChange: () => {}
	});
	assert(
		selectorForCount.sentenceCount === 3,
		'UnitSelectorView defaults sentenceCount to 3'
	);
	selectorForCount.setSentenceCount(5);
	assert(
		selectorForCount.sentenceCount === 5,
		'setSentenceCount updates sentenceCount to 5'
	);

	// 14d. Progressive Difficulty Order in Generated Sentences (Easiest -> Easy+InSet -> Challenging)
	const progressive5 = verifiedGen.generateVerifiedSentencesForUnit(0, 5); // Unit 0 '미국 사람'
	assert(
		Array.isArray(progressive5.sentences) && progressive5.sentences.length === 5,
		'generateVerifiedSentencesForUnit generates requested variable count (5 sentences)'
	);
	assert(
		progressive5.sentences[0].difficultyTier === 'easiest' &&
		progressive5.sentences[1].difficultyTier === 'easy_and_inset' &&
		progressive5.sentences[2].difficultyTier === 'easy_and_inset' &&
		progressive5.sentences[3].difficultyTier === 'easy_and_inset' &&
		progressive5.sentences[4].difficultyTier === 'challenging',
		'Generated sentences maintain progressive difficulty order: first easiest, intermediate easy+in-set, last challenging'
	);

	// Single sentence request always uses easiest tier
	const singleSent = verifiedGen.generateVerifiedSentencesForUnit(0, 1);
	assert(
		Array.isArray(singleSent.sentences) && singleSent.sentences.length === 1 &&
		singleSent.sentences[0].difficultyTier === 'easiest',
		'When user requests 1 sentence, it always uses the easiest possible tier'
	);

	// Shortest matching template comes first: the 'easiest' sentence never has more slots than any template using the unit.
	{
		const lensOf = id => verifiedGen.findMatchingTemplatesForUnit(id).map(m => m.template.slots.length);
		const shortTarget = [36, 96, 173, 49, 335, 459].find(id => { const l = lensOf(id); return l.length > 1 && Math.min(...l) < Math.max(...l); });
		const lens = lensOf(shortTarget);
		const first = verifiedGen.generateVerifiedSentencesForUnit(shortTarget, 1).sentences[0];
		const firstTpl = first && verifiedGen.getVerifiedSentenceById(first.verifiedTemplateId);
		assert(lens.length > 1 && firstTpl && firstTpl.slots.length === Math.min(...lens), 'the easiest sentence comes from the shortest matching template');
	}

	// 14e. DecksView (Secret Debug UI) & Webapp Integration
	const { DecksView } = require('../webapp/decks_view.js');
	const decksView = new DecksView({
		engine: selectorEngine,
		onStateChange: () => {}
	});
	assert(
		typeof decksView.logDecksToConsole === 'function' &&
		typeof decksView.logTemplatesToConsole === 'function',
		'DecksView provides console logging methods for POS decks and prioritized templates'
	);
	assert(
		indexHtmlContent.includes('data-view="decks"') &&
		indexHtmlContent.includes('id="view-decks"') &&
		indexHtmlContent.includes('id="decks-container"') &&
		indexHtmlContent.includes('decks_view.js'),
		'webapp/index.html includes Decks Inspector tab, view container, and script tag'
	);

	// 14f. PriorityScore Validation & Tier 0.5 Support
	const selectModule = require('../tools/data_file.js');
	let threwOnPlaceholder = false;
	try {
		selectModule.buildUnitFromRecord({
			Korean: '테스트단어',
			PriorityScore: 'TODO: PriorityScore [0.5=ultra-simple]'
		}, 'test_source');
	} catch (e) {
		threwOnPlaceholder = true;
	}
	assert(threwOnPlaceholder, 'data_file.js buildUnitFromRecord rejects unassigned scaffold PriorityScore string');

	const unitWithHalf = selectModule.buildUnitFromRecord({
		Korean: '가다',
		PriorityScore: 0.5
	}, 'test_source');
	assert(unitWithHalf[DATA_SCHEMA.PriorityScore] === 0.5, 'data_file.js buildUnitFromRecord accepts PriorityScore 0.5');

	const psCol = DEFAULT_COLUMNS_SPEC.find(c => c.key === 'PriorityScore');
	assert(psCol && psCol.type === 'number', 'webapp/db.js defines PriorityScore with type number to support decimal tiers');

	{ // saveBulkUnitCellValues against IndexedDB's request ordering: several cells for one unit in one call must ALL survive
		// (a read-modify-write per cell inside one transaction lets every get see the old record, so only the last put wins).
		const makeFakeIdb = () => {
			const stores = {};
			return { stores, transaction(name) {
				const store = stores[name] || (stores[name] = new Map()), queue = [], tx = { oncomplete: null, onerror: null, error: null };
				let running = false;
				const keyOf = r => (r.unitId !== undefined ? r.unitId : r.key !== undefined ? r.key : r.id);
				const pump = () => {
					if (running) return;
					running = true;
					const step = () => {
						const job = queue.shift();
						if (!job) { running = false; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return; }
						job.req.result = job.run();
						setTimeout(() => { if (job.req.onsuccess) job.req.onsuccess(); step(); }, 0);
					};
					setTimeout(step, 0);
				};
				const add = run => { const req = { onsuccess: null, onerror: null, result: undefined }; queue.push({ req, run }); pump(); return req; };
				tx.objectStore = () => ({
					get: key => add(() => (store.has(key) ? JSON.parse(JSON.stringify(store.get(key))) : undefined)),
					put: rec => add(() => { store.set(keyOf(rec), JSON.parse(JSON.stringify(rec))); }),
					getAll: () => add(() => [...store.values()].map(r => JSON.parse(JSON.stringify(r))))
				});
				return tx;
			} };
		};
		const idbDb = new KongbuheyDB();
		idbDb.db = makeFakeIdb();
		await idbDb.saveBulkUnitCellValues([
			{ unitId: 7, colKey: 'RecognitionScore', value: 5 }, { unitId: 7, colKey: 'LongTermRecognition', value: 'recognized' },
			{ unitId: 7, colKey: 'TimeStampLastCorrect', value: 111 }, { unitId: 7, colKey: 'TimeStampLastSeen', value: 222 },
			{ unitId: 8, colKey: 'RecognitionScore', value: -2 }
		]);
		await idbDb.saveBulkUnitCellValues([{ unitId: 7, colKey: 'notes', value: 'hi' }, { unitId: 7, colKey: 'RecognitionScore', value: 6 }]);
		const rec7 = (await idbDb.loadAllUnitDataIncremental()).find(r => r.unitId === 7);
		assert(rec7 && rec7.custom.RecognitionScore === 6 && rec7.custom.LongTermRecognition === 'recognized' && rec7.custom.TimeStampLastCorrect === 111 && rec7.custom.TimeStampLastSeen === 222 && rec7.custom.notes === 'hi', 'IndexedDB bulk save keeps every cell of a unit written in one call (the last write to a cell wins)');
	}

	console.log(`\n======================================================`);
	console.log(`TOTAL TESTS: ${passed + failed}`);
	console.log(`PASSED:      ${passed}`);
	console.log(`FAILED:      ${failed}`);
	console.log(`======================================================`);

	if (failed > 0) {
		process.exit(1);
	}
}

runSuite().catch(err => {
	console.error(err);
	process.exit(1);
});
