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
1. **Exams first.** Keep fc2 and listen_practice stable: small fixes with fixtures, no large engine refactors until exams are over.
2. **Exam feature for fc2** (2026-12-09). Part A, the exam readiness score in the Study tab, is built (`docs/architecture.md`
   section 4). Part B, a mock exam: the owner agreed it must not change game progress but may queue missed units for review. Question
   types wanted: vocabulary and grammar fill-in-the-blank (5-10 sentences, a word box with 3 distractors), reading comprehension,
   writing, listening (short dialogs with multiple choice; hearing the words at normal speed is the hard part). Real exams: 1-5
   questions per chapter, weighted to tricky and hard-to-conjugate grammar, long and stressful. Length decided after seeing quality.
   Design proposal (not built): `docs/exam_design.md`.
3. **Native-speaker review** of the unsure fixtures (`vs_tune.js fixtures --unsure` writes `local/native_review.txt`; answers via
   `human <gid> right|wrong`). Cheap for the owner, and the only way to settle them.
4. **Conjugator refactor** (agreed 2026-11-20, not started; after exams). It builds malformed forms the validator accepts (받가지고,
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
- `korean/concord/index.js:32` logs a TypeError in Chrome on every page (`Object.assign` stops at the read-only `window` key while
  spreading `window` into itself). Harmless console noise that jsdom does not report.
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
- The analyzer reads a sentence-final informal -아/어 (있어?, 알고 있어?) as 459 (-아/어서) at token level; correct templates use 1113.
  Seen 2026-12-10 while fixing three templates that had lost -(으)ㄹ 수 있다; not fixed (it may change other reads: needs fixtures first).
- Proposed, not agreed: a default-suite assertion that every template has an English frame, so new templates can't ship without one.
