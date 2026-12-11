# Kongbuhey (공부해): Handoff

Updated 2026-12-09. Current state and priorities only. Rules and commands: `CLAUDE.md`. How things work, design decisions and the
agent briefs (verified-sentence tuning, simulator sentence QA): `docs/architecture.md`. Work queues the tools can count (open
fixtures, unsure fixtures, expansions, lint): `unfinished_work.txt`.

## State
The owner studies daily on the phone with `fc2/` and `listen_practice/` (GitHub Pages: `https://mvaganov.github.io/kongbuhey/<dir>/`),
working toward this semester's exams. Both are in use: changes to them need the usual tests plus a care for saved progress.
- **fc2/** (the study game): game loop, trials, sentence tests, study groups, storage: `docs/architecture.md` section 4.
  The Study tab can tick several chapters at once (exam review). Not built: a free-play sound board, undo, a Units picker.
- **listen_practice/** (2026-12-09): mp3 player for the listening book with a per-line dictation check. Data from
  `tools/listen_build.js` (`--help`); the transcripts are textbook text and stay in `local/` (imported on the phone).
- **flashcards/**: the first prototype, kept for comparison. **webapp/**: desktop admin and test tool (its Practice tab is legacy).
- **Content:** chapters 5-10 ingested (study groups y2u5-y2u10; chapter 10 is the last with book data). 2,682 verified templates,
  all with English frames; 547 tuned in batches 1-21 (2026-11-20/24). Book templates are locked (`staticStudy`) until a tuning batch
  loosens them; the next `batch --critical-path` starts with `vs_ylr2u1_*`.
- **Quality loop:** few flags in a week of daily study, all triaged. Open golden fixtures are mostly natural sentences the validator
  rejects (lost variety, not wrong Korean).

## Priorities (in order)
1. **Exams first.** Midterm around 2026-12-26. Keep fc2 and listen_practice stable: every change behaviour-preserving or pinned by
   fixtures, bench fingerprint checked. Code-debt work (Hangul literals, magic unit ids, dead code) is wanted now; see
   `docs/architecture.md` section 1. The two-generator split (verified templates + AST fallback) is permanent, not a pending refactor.
2. **Exam feature for fc2** (2026-12-09). Part A, the exam readiness score in the Study tab, is built (`docs/architecture.md`
   section 4). Part B, a mock exam: the owner agreed it must not change game progress but may queue missed units for review. Question
   types wanted: vocabulary and grammar fill-in-the-blank (5-10 sentences, a word box with 3 distractors), reading comprehension,
   writing, listening (short dialogs with multiple choice; hearing the words at normal speed is the hard part). Real exams: 1-5
   questions per chapter, weighted to tricky and hard-to-conjugate grammar, long and stressful. Length decided after seeing quality.
   Design proposal (not built): `docs/exam_design.md`.
3. **Native-speaker review** of the unsure fixtures (`vs_tune.js fixtures --unsure` writes `local/native_review.txt`; answers via
   `human <gid> right|wrong`). Cheap for the owner, and the only way to settle them.
4. **Conjugator refactor** (agreed 2026-11-20; pinning tests started 2026-12-12). It builds malformed forms the validator accepts (받가지고,
   들어주가지고, 사으라고/고르으라고, 찾실/넣실: -가지고, -(으)라고, -(으)시- with some stems). Only-lists keep them unreachable today, but
   loosening could re-admit them. Pin current correct output with tests first, then refactor. Gap class `morphology` collects cases.
5. **Opus implementer pass** over the recorded gaps (`gaps --summary`: 41 rules, mostly validator-reject), then tuning batches for the
   book templates (`docs/architecture.md` section 5). After tuning settles: decide on the AST English realizer (section 3).
6. New study modes on `shared/`: reverse sound board (hear Korean, pick from a button matrix), multiple-choice comprehension.
7. API round-trip tests for the data tools (owner request 2026-11-20), like `test/select_test.js`: temp copy of the data file, edit
   through the tool's API, assert it still loads, only the target changed, `--dry-run` writes nothing, real files untouched. Covers
   `tools/vs_tune.js` writers (needs a data-file option first), `tools/text_analyzer.js --add-verified`, `tools/merge_units.js` (needs a
   data-file option), `data/homonyms.js update`, `ingest.js`, `tools/triage_flags.js`. Make each fail on a known bug before trusting it.
8. Test-suite refactor (owner request 2026-12-09): suites run by being in `test/`. Plan: `docs/test_suite_refactor.md`.
9. Android packaging.
10. Goal: paste K-pop lyrics or a script and get a curriculum from the units it recognizes. Needs ingest/homonym resolution
    (`data/homonyms.js`, `tools/text_analyzer.js`) in the browser; runtime ingestion should create study groups.
11. Paused 2026-11-15: Tatoeba sentences (structures differ too much from the class). `docs/tatoeba_selection_plan.md`.

## Known gaps
- Browser vs Node differ on unit 400 (너무) in ~2 of 39 sampled batches: the browser emits "너무 + action verb", Node does not. Cause
  unknown. Check InSet/tier state, then diff generator inputs.
- String-level validators (`validateAdverbConcord` etc.) accept "너무 주문할 수 있습니다"; only unit-level checks catch it.
- Fresh clones lack gitignored `local/studytexts.js`, so Stage 5 and the leak scan skip.
- Copyright: slot `Surface` strings still encode some textbook sentences eojeol by eojeol, and one textbook phrase sits in a literal in
  `verified_sentence_generator.js` (both capped by `KNOWN_LEAKS` in `test/verified_originals_test.js`). History was rewritten with
  `git filter-repo`; old commits may survive in GitHub caches and forks.
- Minimal-sentence ingestion (one short sentence per grammar unit) was blocked on the analyzer (-자, -(으)ㄹ게요, -니, 줘요, 고파서;
  `local/minimal_pilot.txt`). The chapter 8-9 analyzer work may have changed this; recheck before planning it.
- Seen during tuning (2026-11-24), not rechecked since: the AST builds 개다 (weather) with person subjects (vs_415); some verbs lack an
  intransitive tag (open pools offer 뭘 넘어질); two slots of one template can draw the same word (불고기나 불고기); glosses 확인하다
  "confirm" (check), 동창회 "alumni association" (reunion), 아침 "morning" where it is the meal, 현재 "present", 이번 "this time";
  보다 976 and 149 render identically.
- `data/homonyms.js` is behind `data.js` (2026-12-12): re-ingesting every unit adds 445 tokens (newer units, confusable
  markers such as 겁 `_컵`). Not applied, because fc2 reads homonyms (`fc2/game.js`, `fc2/controller.js`). Run
  `node data/homonyms.js update --file <copy>` to see the change before deciding.
- Proposed, not agreed: a default-suite assertion that every template has an English frame, so new templates can't ship without one.

## Dead-code deletion (2026-12-12)
ESLint `no-unused-vars` (170) and `no-useless-escape` (7) cleared in `413a117`; concord TypeError fix in `7adbce7`. Bench output
identical (928 samples) and `node test.js` plus the slower checks passed after both. For a regression, check the **risky** lines
first (engine files the phone loads; the `require` removals change Node load order). Line counts are deleted lines, roughly.
- **risky** `korean/concord/index.js` (7adbce7): browser fallback of the six engine imports `window` -> `{}` (engines publish themselves).
- **risky** `korean/state.js` (-23): unused primitives imports; local `particlePairsRegex` + its build in `initMorphologyData`
  (`stateExports.particlePairsRegex` reset and stem_engine's lazy build stay); `verbLookupMap`, `nounLookupMap`;
  `morphologyEngine` + `registerMorphologyEngine` (also dropped from the exports).
- **risky** `korean/core/morphology.js` (-21): unused imports (parseSemanticData, composeHangul, setFinal, getVowelHarmony,
  conjugateAoStem); the whole `pronunciation_rules.js` import; the `state.registerMorphologyEngine(...)` call.
- **risky** never-read `dataModule` blocks (a `require` of the data file, ~11 lines each): `concord/adverbial_concord.js`,
  `concord/clausal_generator.js`, `concord/mood_concord.js`, `concord/spatial_concord.js`, `generation/sentence_validator.js`
  (also its unused `state` require and parseSemanticData), `translation/literal_realizer.js`.
- **risky** `korean/generation/unit_sentence_generator.js` (-14): 9 unused imports (filterWordsByTense, isDeicticTimeWord,
  getMatchingClassifier, getGrammarRegistry, resolveParticleUnit, resolveEndingUnit, makeSegment, split*Segments); locals
  `constituents`, `mainPredicate`, `gKo`.
- **risky** `korean/generation/verified_sentence_generator.js` (-2): generateSentencesForUnit import, `validateHonorificConcord` local.
- `korean/concord/mood_concord.js`, `spatial_concord.js`: loops over `.entries()` with an unused key now use `.keys()`/`.values()`.
- `korean/index.js`: `argumentConcord`, `concordIndex` became bare `require(...)` (still loaded).
- Small engine imports/locals: `analyzer/indexer.js` (decomposeHangul, composeHangul), `analyzer/sentence_analyzer.js` (prev, next),
  `analyzer/syntax_frame.js` (tokenSurface), `concord/clausal_validation.js` (getStem), `core/stem_engine.js` (hasRieulBatchim),
  `generation/sentence_ast.js` (parseSemanticData, `role` default), `phonetics/pronunciation.js` (2 rule tables).
- Regex escapes only: `analyzer/indexer.js`, `analyzer/token_analyzer.js`, `phonetics/english_phonemes.js` (pinned by its test),
  `utils/filter_evaluator.js`, `tools/tatoeba_prefilter.js`.
- `data/constants.js` (-10): POS shorthand aliases N, AV, DV, G, ADV, NUM, PRON, DET, EXCL (local to its IIFE, never exported).
- `fc2/app.js`: unused `g` in `nbPick`. `webapp/decks_view.js`: unused `K` import.
- CLIs: `select.js` (-18: `parseWhereTokens`, locals id/ko/koIdx/idIdx, one import), `ingest.js` (DATA_PATH, 2 imports),
  `schema_analysis.js`, `tools/exhaustive.js` (3 imports, `unusedPct`), `verify_sentences_cli.js` (K import), `test.js` (2 locals).
- Tests (imports and never-read locals only): `collocation_test.js` (-27: 19 unused verb units), `grammar_mood_test.js`,
  `adverb_test.js`, `spatial_concord_test.js`, `honorific_concord_test.js`, `particle_concord_test.js`, `counter_concord_test.js`,
  `clausal_connective_test.js`, `temporal_concord_test.js`, `spreadsheet_ui_test.js`, `flashcard_deck_test.js`, `verified_originals_test.js`.
