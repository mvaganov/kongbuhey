# Kongbuhey architecture review

How the system is built, why, and the invariants that keep it correct. Read before changing generation, fc2 storage or the test
harness. `CLAUDE.md` has the rules and commands, `handoff.md` the current state and priorities. Where a check enforces something,
it is named: trust the check over this prose. `docs/translation_architecture.md` is an older proposal (dual English output, engine
consolidation), not a description of the current code.

Last reviewed 2026-11-22.

## 1. Runtime model
- **Static pages, no server, no bundler.** `fc2/` (the study game, phone-first), `flashcards/` (earlier study app, kept for comparison)
  and `webapp/` (desktop admin/test tool) load `data/`, `korean/` and `shared/` as classic `<script>` tags. Every module is an IIFE that
  exports to `window` and, under Node, to `module.exports`, so the same file runs in the browser and in the tests/CLIs.
  Enforced: `test/browser_load_test.js` (IIFE wrapping, load order), `test/fc2_pages_test.js` (fc2 script tags, `window.FC2*` globals).
- **Browser-safe directories** (`korean/`, `shared/`, `fc2/`, `flashcards/`, `webapp/`): no `fs`, `process`, console output. ESLint enforces
  this only for `korean/analyzer/` and `korean/core/`.
- **The only build step is the stamp.** `tools/stamp.js` hashes everything `fc2/index.html` loads, writes `?v=<hash>` on each tag and
  generates `fc2/version.js` (same for `listen_practice/`, its own hash; private `local/` files are tagged but not hashed). It runs as the last step of a green `node test.js`. Reason: phones cached a stale `index.html` beside a fresh
  `app.js`; `app.js` still tolerates a missing optional module (`store()` / `NO_STORE`).
- **Goal: linguistic knowledge lives in data, not code.** Facts about particular words (which verbs take which objects, which adverbs
  need a negative predicate, which units are exceptions) belong in `data/data.js` tags and `SemanticData`, so a fix is a data edit with a
  fixture rather than a code change, and the generator and the analyzer agree. Multi-word grammar is declared as `SyntaxFrame` matcher closures.
  **This is the target, not the current state.** Measured 2026-11-22: ~2,600 lines under `korean/` contain Hangul literals (some are
  legitimate grammar mechanics such as ending and jamo tables; many are word lists and special cases), and ~32 comparisons against literal
  unit ids remain in `korean/generation/` and `korean/concord/` (e.g. `isUnitEligibleForSlot`). Stage 0 catches only the `unitId: <n>` and
  `unitById.get(<n>)` patterns.
  Treat every such literal as code debt with interest: it hides a rule from the data tools and from the owner, and it drifts from the data.
  Do not pay it down as a standalone sweep. When a change already touches how the code handles a word or rule, move that knowledge into the
  data in the same change, pinned by a fixture, and never add new literals.
- **Hangul constants scheme (agreed 2026-11-22, migration in progress).** Every Hangul literal that engine code depends on lives in
  `data/hangul_constants.js` (`HANGUL_CONSTANTS`, loaded right after `data/constants.js`). Each entry's comment states the rule and either
  `Data fix: <tag or SemanticData field>` or `Mechanics` (grammar machinery that legitimately lives in code). Regexes are built from these
  constants with `new RegExp(...)` at module load; no Hangul inside regex literals.
  - **Naming:** a table moves whole, under ONE name for what the code does with it (not one name per word). A lone literal gets a
    use-specific name `<AREA>_<RULE>_<ROLE>`; two rules that test the same spelling get two names, because their reasons, and so their
    future fixes, differ. `AREA` is the owning function or module.
  - **Scope:** engine code (`korean/`, `shared/`). Exempt by decision: tools (`tools/`, `test/`, root CLIs), user interface (`fc2/`,
    `flashcards/`, `webapp/`), data files, and error/log message text. Magic unit ids (`g.id === 645`, `units[66]`,
    `[322, 1383].includes(g.unitId)`) count as the same kind of debt.
  - **Tool: `tools/hangul_literals.js`.** Default lists every literal (`file:line function kind text`); `--summary` (the scale),
    `--by-file`, `--by-function` (with the lines each function spans, comment header included), `--compare` (single-value comparisons
    and unit ids, with chains marked), `--tables` (every table: size, name, free-floating or inside which function). Kinds: `compare`
    (a word tested against one value: the most valuable to move into `data.js` tags), `table`, `regex`, `unit-id`, `other`. `[chainN]`
    marks a run of single-value tests on the same subject (`a === 'x' || a === 'y'`, or consecutive ifs with identical bodies): a
    ready-made table.
  - **Enforcement:** `--check` runs in `node test.js` Stage 0 as a per-file ratchet against `test/hangul_literals_baseline.json`: a file
    with more literals than its baseline fails (a new file must have none); a file with fewer also fails until the gain is locked in.
  - **Lowering the baseline (automatic, 2026-12-06).** `--check` (test.js Stage 0) saves lower per-file counts as the new baseline at once,
    unless `--dry-run`; commit `test/hangul_literals_baseline.json` with the change. A rise in any file fails and saves nothing. Trade-off
    (owner's choice): a drop and a new literal in the same file net out unseen; the per-file count still never goes up.
    Never run `--save-baseline` to silence a rise.
  - **Migration order, per function or table group** (each step verified by `node tools/bench_generation.js` and `node test.js`):
    1. Chains -> a table: rewrite `a === 'x' || a === 'y'` / repeated identical ifs as one array or Set lookup. Do this first whenever the
       code can be refactored to use a table instead of individual constants.
    2. Inline tables inside functions -> hoisted to module level (also stops rebuilding them on every call).
    3. Module-level ("free-floating") tables -> moved into `hangul_constants.js` whole, under one name.
    4. Remaining single comparisons -> named constants, or better, a tag in `data.js` (then delete the code path).
    5. Regexes -> `new RegExp` from named fragments. Most error-prone; give these to a stronger model.
    Model fit: steps 2-3 are mechanical (Haiku can do uniform cases); step 1 is safe for Haiku only when every branch is the same test on
    the same subject with an identical body (what `[chainN]` marks); anything with differing bodies, mixed tests or side effects, and
    steps 4-5, need Sonnet or better. A behaviour change in generation fails the bench's output fingerprint; analyzer code is covered by
    Stage 5 and the analyzer suites, not the bench.
  - **This file and the tool are the place to look for quick code-quality wins:** read the entry names, pick one marked `Data fix`,
    add the tag to the units, replace the spelling test with a tag test, delete the entry, lower the baseline.
  - **Scale on 2026-11-22** (after the pilot, moving rule tables to `data/`, moving 84 module-level tables whole into
    `hangul_constants.js`, and hoisting 221 inline tables plus 92 chains out of `unit_sentence_generator.js`, `verified_sentence_generator.js`
    and `morphology.js`; current numbers: `node tools/hangul_literals.js --summary`): 2,461 literals in 28 files (47 more are exempt error
    text), down from 7,030. What remains is mostly `compare` (about 980: one word tested against one value, in `if` chains with
    different bodies) and `other` (793: return values, arguments, replacements), then regex 260 and unit-id 130. The tables are done
    except 2 that reference `K`.
  - **AUTONAMED entries are a backlog for a cheaper agent.** Hoisted entries named `<FILE>_<FUNCTION>_<SUBJECT>_ONE_OF` (and `_LIST_<METHOD>`)
    carry an `AUTONAMED` comment: the name is mechanical (file, function, the variable tested), not the rule. Renaming one means reading
    its words and use, choosing `<AREA>_<RULE>_<ROLE>`, and replacing the `Unclassified` note with `Data fix` or `Mechanics`.
    `grep -c AUTONAMED data/hangul_constants.js` is the count left. Entries that came from a named constant keep that name.
  - **Chains.** `a === 'x' || a === 'y'` and `s.endsWith('x') || s.endsWith('y')` (also the `!`/`&&` forms) became
    `HC.NAME.includes(a)` / `HC.NAME.some(w => s.endsWith(w))`. Not converted: consecutive `if`s with identical bodies, chains with an
    inline comment, and one chain in `unit_sentence_generator.js`.

## 2. Data model
- `data/data.js`: one array of unit rows, columns named by `DATA_SCHEMA`. **A unit id is its array position**, and progress everywhere is
  keyed by id, so units are never deleted or reordered. Duplicates become alias rows (`PartofSpeech` `Alias`, `SemanticData.aliasOf`);
  readers resolve them (`resolveAliasUnit`, `FC2Store.foldAliases`). Enforced: Stage 1 (sequential ids, no references to aliases).
- Tags are stored as `Set`s (`hasTag`). **Unit rows are not mutated at runtime** by any page; the generation caches below rely on that and
  key on the units array's identity, so a full data reload is safe but an in-place row edit would need a cache reset.
- Rule tables that are data, not logic, live in `data/` beside the units, loaded by the pages as classic scripts and kept browser-safe
  by ESLint: `verb_suffix_rules.js` (the analyzer's verb ending table), `pronunciation_rules.js`, `verb_argument_specs.js`
  (moved from `korean/` 2026-11-22). A `korean/` file that is mostly a table belongs here too.
- `data/verified_sentences.js`: ~1,300 templates (2026-12-05; compact rows, hydrated on first use). Data and helpers only; its command line
  (`--locate`, `--find`, `--list`, `--status`, `<unitId> <seed>`) is `verify_sentences_cli.js` (moved 2026-12-05). Textbook text (`OriginalKo`, titles) lives in
  gitignored `local/verified_originals.js` and is overlaid when present; public builds show labels only. Enforced:
  `test/verified_originals_test.js`.

- **Book ingestion** (2026-12-01; grammar book and chapters 2026-12-02): `vs_tune ingest <pairs.tsv> --pairs --source <id>` makes
  one template per Korean sentence of a proofread pairs file (page lesson part item speaker ko en). The pairs come from the
  e-book's printed PDFs through the private tools in `local/ocr/`: `book_pages.py extract` saves each page image (pNNN.png, a
  flat unloaded page keeps its number) with an OCR draft; `heads` maps pages to chapters; an agent proofreads only pages with
  dialogue or example sentences into pNNN.proof.txt (lines coded D/S/EN/X; workflow in `book_pages.py --help`); `pairs` builds
  the TSV. Sources are per book unit: listening `ylr2uN`, grammar `ygr2uN`; one chapter = both, re-ingested as pages arrive
  (sentences already present are skipped).
  Book names are swapped for project names first (`local/name_substitutions.json`): the particle or copula attached to a name
  is fitted to the stand-in (왕샤오링이에요 -> 클로이예요, 노라는 -> 수진은; ㄹ takes 로), and a stand-in that is also another
  word is refused (마리: a name and the animal counter). The Korean, the book's English (`en`, `enScope`, `ref`) and the book
  spelling (`koBook`) go only to `local/verified_originals.js`. New book templates are locked (`vs_tune.js lock-source`: a `staticStudy` rule per
  slot = their own word; like `only`, but select.js INSERT never queues expansion candidates for it): the book sentence is the product until a tuning batch loosens slots. Each chapter's study group
  (`data/study_groups.js`) lists both books' sources. A real ingest STOPS (exit 3, nothing written) on a suspect read: a verb
  form read as a non-verb, or a verb form another verb also spells (data/homonyms.js: 들어 = 들다/듣다); rerun with
  `--accept <key>` or `--use <key>:<unitId>` (must still realize the sentence). `ingest-undo <source> [--from N]` removes
  templates and overlay entries for a re-ingest (their English and reads are saved to `local/ingest_undo/<source>.json`; the next ingest of the same Korean restores the English and notes reads that changed); `read-check` audits existing templates. Standing decisions live in
  `local/ingest_reads.json` (slot surface -> unit). The grammar teacher's slides (local/teacher_ppt, private) are a third source
  per chapter (`ytp2uN`, extracted to TSV by local/ocr/teacher_ppt.py) in the same study group; the slides' "you" is mapped to
  a stand-in name like the books' names. The suspect check only knows homographs data/homonyms.js lists: 쓰다 (write/use/wear),
  사다/살다 and 찾다 (find/withdraw) reads in non-flagged forms still need a look at each chapter's verb list. Enforced: `test/verified_originals_test.js`.
- **Only-list expansions** (`tools/only_expansion.js`, 2026-12-04). select.js INSERT queues a new word for an `only` slot only when
  it shares every tag of the slot's words, at least one shared tag is not broad (BROAD_TAGS: valency and very wide classes such
  as transitive_general, object, place), and its SemanticData.domain matches the slot word's. Review in batches:
  `vs_tune.js expansions --sheet <file>` (validator-rejected and rule-stale entries are dropped), fill ok/no, `expansions-apply`.
- **Analyzer fallbacks** (`korean/analyzer`, 2026-12-01/02). Each runs only when the rules find no known unit, so it never
  overrides them:
  - `matchByConnectiveStem` (verb_morphology): a word the suffix rules reduce to a verb that does not exist (배워요 -> "뱁다",
    어땠어요, 더워졌어요) is matched against known verbs' 아/어 forms, past forms and plain stems (built from the forward conjugator
    `conjugateAoStem`, so every conjugation class is covered); the rest is analyzed as an ending of the stand-in verb 하다 and the
    real verb is put back. A 지다 form after the 아/어 form adds -어지다; an honorific stand-in (하시다) adds ~(으)시~ (unit found
    by SemanticData.infix/honorific: 바쁘시겠어요); a past form + infix (반가웠 + 겠네요) is read after the plain stand-in stem
    with the past item the rules give 했어요; a word that is exactly a 아/어 form (도와) is that verb with -아/어.
  - `splitConnective` + sentence_analyzer: an auxiliary written attached (소개해줬어요) is read like the spaced spelling, so the
    multi-word frames (-아/어 주다/드리다/보다) apply.
  - `matchLDropAdnominal`: ㄹ-final verbs before -(으)ㄴ (긴 -> 길다).
  - token_analyzer: a verb reading whose verb is not a known unit (씨하고 -> "씨하다") yields to a later reading that finds one
    (씨 + 하고); 씨 written as its own word, and 씨 + copula, are the name-suffix unit (SemanticData.en.kind "suffix").
  - `tryMatchSpacedNoun`: a noun written across 2-3 words, spaced or not in data.js (무역 회사에서; 신문 방송학 -> 신문방송학;
    연세 대학교 -> 연세대학교, so 연세 is not read as the honorific "age").
  - Chapter 3 fixes (2026-12-02): a noun spelled like a verb base is never read as a verb (바다가 is not 바 + -다가); a noun
    homograph before a bound noun (SemanticTags bound_noun: 간 거예요) is the adnominal verb; a Number before a counter
    (SemanticData.counter: 일 년) wins disambiguation; the -아/어 보다 frame reads w1 as an infinitive (가 봤어요, not the particle
    가) and skips an -아서 word (가서 보고 싶어요); the -는 중이다 matcher needs 중 + copula (not 중국). A frame's stem that is
    not a verb is read by probing it as one word: + 어요 for a contracted past (끝났기 때문에), + 고 for an infix (좋아하시지
    않아요); a particle after a conjugated connective (가서는) keeps the verb. Left to the ingester: 들어 (들다/듣다), 사는데
    (사다/살다) by context.
  - Chapter 4 (2026-12-03): a word that is exactly a noun is never an informal verb form for a frame (이사 준비가 is not
    -아/어 주다); -어야겠다 (#911) rows for -어요/-네요 and contracted stems; past + 으면 좋겠- is #912 (matcher on the unit).
    Ingest retries a validator rejection with a same-spelled verb of the other kind (싸다 cheap/pack) and reports it as a
    suspect read to accept.
    4-2: -(으)ㄴ가요 (ㄴ merged; ㅎ-irregular 어떤가요; 운가요; noun + 인가요) and 셨나요 rows; 지 (of -(으)ㄴ 지) counts as a
    bound noun (HC.ANALYZER_UNITLESS_BOUND_NOUNS). lock-source locks every slot that is not fixed (a pool of one grows when a
    unit is added). --use falls back to the slot's tags lifted, and a --use that cannot apply stops the run.
  - Data, not code: copula rows in `data/verb_suffix_rules.js` (이네요, 이십니다, 지요: 제주도지요), -기 + 가/는/를, spelling variants as
    SemanticData.aliases (이야기: 얘기). Enforced: `test/analyzer_modular_test.js`.

## 3. Sentence generation
Entry point: `shared/sentence_adapter.js generateSentencesForUnit(unitId, count, options)`, which prefers
`korean/generation/verified_sentence_generator.js` (templates) and falls back to `unit_sentence_generator.js` (free AST generator).
- **Templates** are textbook sentences split into slots. Generation varies selected slots (the card's unit goes into its slot; other slots
  keep the textbook word unless relaxed) and validates the result; an error the original sentence also raises is waived (baseline waiver).
  Locked slots (fixed grammar forms) never vary.
- **Options** that matter: `onlyFromSet` + `allowedUnitIds` (only unlocked units), `seedOffset` (deterministic picks), `preferUnitIds`,
  `slotBias {retries, reject}` (redraw slot fillers the player already knows well; honored by both generators), `queueOrder` (below).
  Generation is deterministic for a given seed, code and data; `tools/bench_generation.js` relies on that.
- **"Time to use it" queue (fc2).** `fc2/queue.js` keeps one ordered list of template ids (front = longest unused, never-used first),
  stored as `g.vq`. fc2 card generation passes `queueOrder`; the generator walks matching templates in that order (buildable ones first
  when restricted to a set) and fc2 moves every generated template to the back. Without `queueOrder` (webapp, flashcards, fc2 quiz wrong
  answers) the older seeded easiest/challenging pick applies. Quiz wrong answers deliberately skip the queue: they never rotate it, so
  following it reused the same front templates (measured: 25 vs 35 templates seen per card). The Queue view (button beside "New examples")
  lists fitting templates, ready first, and reorders by buttons or drag.
- **Availability.** A template is buildable from the unlocked units when every grammar unit is unlocked and every other word slot has ANY
  unlocked unit that fits (fixed slots need their own unit). Generation relaxes slots whose textbook word is locked but another unlocked
  word fits (`slotsToRelax`).

### Generation caches and their invariants
All in `verified_sentence_generator.js`. Every one is exact (same output as uncached; checked by the bench's output fingerprint).
| Cache | Key / invalidation | Why |
|---|---|---|
| Template snapshot `getVerifiedTemplatesShared()` | rebuilt when `templateEdits` changes or the hardcoded data reloads | was a deep clone of all templates per call (41% of time) |
| Difficulty memo | WeakMap on the template object (+ units array) | was recomputed for every match on every card (24%) |
| Slot memo: match context + eligible units | WeakMap on the slot object (+ units array, + `isNegativeClause`) | slot candidate scans over all 2045 units (36%) |
| POS index | WeakMap on the units array | cold eligibility scans only visit the slot's part of speech |
| Template matches per unit | snapshot identity + units array | the matcher walked every template per call (~7% of quiz build) |
| Availability per template | template id; drops on `templateEdits`; new unlocks caught up incrementally | queue view and buildable-first ordering |
Rules that keep them exact:
- **Never mutate what `getVerifiedTemplatesShared()` or `findMatchingTemplatesForUnit()` returns.** Editors use `getAllVerifiedSentences()`
  / `getVerifiedSentenceById()`, which return copies. Enforced: `test/golden_sentences_test.js` (snapshot unchanged after a generation sweep,
  copies independent, an edit rebuilds the snapshot).
- **Every template mutation must bump `templateEdits`.** Today all of them end in `_saveStateToLocalStorage()`, `resetHardcodedVerifiedCache()`
  or `importVerifiedSentencesState()`, which bump it. A new mutator that bypasses these leaves every cache stale.
- Availability: `syncOwnedUnits(ids)` logs new unlocks (a removed unit resets the cache); any read catches its entry up by testing only the
  new units against the still-locked slots; `availabilityStep(budgetMs)` does the same for all templates in time slices (fc2 runs 6 ms
  slices 40 ms apart after each save: `syncAvail` / `availPump`). Enforced: fc2 UI test (no slot recomputed on unlock, incremental equals cold).
- Mood and adverb concord skip a forbidden form unless the text contains it literally; exact only while those word lists are plain text.
  Enforced: plain-text checks in `test/grammar_mood_test.js` and `test/adverb_test.js`.

## 4. fc2 (the game)
- **Layering:** `game.js` (pure rules, tuning table `T`), `store.js` (pure persistence helpers), `queue.js` (pure queue), `controller.js`
  (game flow, no DOM), `fx.js` (effects canvas, sound, haptics), `debug.js` (scenes), `app.js` (the view). Pure modules are tested directly
  in `test/fc2_game_test.js`.
- **Controller and view.** `FC2Core` (`controller.js`) owns the state (`g`, `prog`, `session`, `card`, `opts`, `notes`, `recent`) and every
  game-flow step: picking cards, self-scores (`answerSelf`: -2 "much more practice", -1 wrong, 0 "one more practice", +1 right, +2 "boring,
  move on"), trials, sentence tests, rounds, idle coins, pulls, upgrades, quests, ascension, the number board, backup/restore. Its
  environment is injected: units, clock (`sec`/`ms`/`day`), `random`, `generate`, `templateIds`, `canSpeak`, `persist` hooks,
  `onSentences`. Core methods return what happened (coins, level-ups, events); `app.js` only renders and plays effects
  (`settleEffects`). Reason: one copy of the game rules for the phone and for headless QA. Enforced: `test/fc2_trace_test.js` replays a
  scripted game in jsdom with a fixed clock and seed and compares every state change and effect call to `test/fc2_trace_golden.json`
  (`--record` rewrites it after an intended change).
- **Headless simulator** (`tools/fc2_sim.js`): the same `FC2Core` with a simulated clock, seeded random, the Node sentence generator and no
  persistence. `run` plays a batch with a policy (`correct`, `wrong`, `mixed` = a seeded learner who improves with practice) and prints a
  summary (level/coins/stars over time, pulls in order, trials, quizzes, repeated sentences, endings, final words, failed checks), one JSON
  line per card to `--log`; `step`/`script` drive it by commands; `--save` writes a backup the phone restores (Menu > Backup / restore);
  `--state` carries a game between calls. Every sentence goes through `validateSentenceString` and every state through invariants (coins,
  score/tier ranges, unique owned ids, xp). ~1 s per 200 cards, so use it before asking the owner to play-test.
  Enforced: `test/fc2_sim_test.js` (default: determinism, scripted session, backup round trip, policies, checks; `--full`: 200-card runs
  for every policy with zero check failures).
- **Study groups / Study tab** (2026-12-01): a study group is a named list of units to study together, independent of the units'
  Source column (Source is where a unit entered data.js, often not the chapter that teaches it; chapter ylr2u1 uses 30+ Sources).
  `data/study_groups.js` holds hand-made groups `{ id, title, templates, core, review }`; `G.studyGroups` merges them with the book
  sources found in the verified templates (`G.bookSources`: `vs_<source>_<n>`, not open-licensed): a group's units = `core` + `review` +
  every unit its templates use; a book source without a hand-made group is all core. `opts.study` selects groups: '' = newest,
  'off', one id, or an array of ids (2026-12-05: several chapters at once, e.g. before an exam; older saves' `opts.focus` is read by
  `G.migrateOpts`). `G.studySource` merges the selected groups (`{ id, title, core, units, groups }`; a unit new in any of them is
  core). The 📖 Study tab has one checkbox per group with its own progress (`toggleStudy`, `studyGroupProgress`) and lists the merged
  new (core) and review units (`studyStatus`); tapping one reviews it next. Every unit of the group is unlocked without a pull
  (`ensureStudyUnlocked`, run with `ensureCoreUnlocked` on load, save and new game; people's names excepted). In `nextCard`, core
  units come first until `G.studyDone` (★★ or score `T.STUDY_DONE_SCORE` = 5), then review units until established or ★, each due
  reviews before new ones. The Study tab badge counts study cards waiting. Runtime ingestion of a text (claude/runtime-curriculum-plan.md
  in the claude.ai project) should create study groups here. Simulator: `study [newest|off|<id>[,<id>...]]`. Enforced: `fc2_game_test` (rules,
  merge, migration), `fc2_sim_test` (controller), `fc2_ui_test` (Study tab, scene `study`).
- **No nursery cap** (2026-12-01): pulls are limited by coins only; units in learning are not capped (the class sets the pace).
  So reviews cannot starve: `nextCard` interleaves a due review (wilted, then ripe; study units first) every `T.REVIEW_EVERY` (4)
  cards, ahead of waiting learning cards (sim, 600 cards: 0 -> 58 harvests, 74 -> 0 dormant). Study tab option `opts.studyOnly`
  ("Study cards only", default off) limits Play to the study group (`FC2Core.playSet`), blocking other units even when ripe.
  Sim: `study-only on|off`.
- **People's names** (2026-12-01): `G.isNameRow` units (course and custom names) are never pulled or practised (`playableUnits`,
  `classify` via `nameIds`); old saves that own some keep them owned but unshown. They still appear in example sentences (Menu > Names).
- **Sense labels** (2026-12-05): homonym units carry an English label in the Korean column (`에 (location)`, `-겠다 (intention)`;
  23 units plus 12 aliases). Code and tests find units by that text, so the data keeps it; fc2 shows and speaks `G.shownKo(ko)`
  (English parentheticals removed, Korean ones like `(으)` kept). Trial choices never repeat a Korean or an English text by
  `G.textKey` (every parenthetical dropped, spaces collapsed, lower case): no homonym sibling, no "who" next to "who (subject)", no two
  "relative clause" grammar units. Enforced: `fc2_game_test`, `fc2_sim_test` (every owned unit, every trial tier), `fc2_ui_test`.
- **Reversed cards:** `card.rev` is set at pick time (`reversedFor`): English on the front with `opts.reverse`, or with `opts.reverseKnown`
  (default on) once the unit's score is `T.ESTABLISHED`+. The view reads `cardRev()`, never `opts.reverse` directly.
- **Examples Critical Path** (`examplesCriticalPath` in `verified_sentence_generator.js`, Shop "From" option `G.EXAMPLES_PACK`, simulator
  `--pull-from examples` / `critical-path`): a verified template is usable when its grammar units are unlocked and each word slot has an
  unlocked unit that fits. The path greedily unlocks the unit with the most progress, where filling one of a template's n missing
  requirements is worth 4^(1-n). From the core grammar: 23 usable templates after 40 unlocks and 204 after 300 (course order: 1 and 1).
  Enforced: `test/fc2_sim_test.js` (monotone, beats course order, pulls through the controller), fc2 UI test (Shop option, reveal).
- **Inventory slots** (2026-11-26): one slot per level above 1 (`G.slotsOf` grows `g.slots` on read, so old saves need no migration; slots
  never shrink). An empty slot is specialized once (`T.SLOT_KINDS`: retired shelf, spotlight (was "focus" before 2026-12-01; `slotsOf` renames old saves), audio, sparkle, name, victory, freeze); the Shop's
  Unspecialize resets one for rising coins. Rules in `game.js` (`specialize`, `retire`, `touchStreak` freezes, spotlight in `nextCard`,
  `addressable`/`addressSentence`), actions in `FC2Core` (`retire` removes the unit from `classify()`, so it never comes up as a card and is not
  credited by sentence tests; `addressOne` turns one addressable example into "Name 씨, ..." and `buildSentenceTest` addresses the wrong
  answers the same way; `pickCard` sets `card.listen` / `card.victory`). Sim: `slot`, `retire`, `unretire` commands. Tests: `fc2_game_test`
  (rules), `fc2_sim_test` (controller), `fc2_ui_test` (Slots tab, 🎒 on a card, sparkle, victory HTML, Unspecialize).
- **Parity rule:** a new gameplay feature goes into `FC2Core` (not `app.js`), gets a simulator command or batch behaviour, and a
  `test/fc2_sim_test.js` case. Exempt from full parity: speech, sound, haptics, animation, layout. Stub them instead (e.g. `canSpeak`
  decides whether listening trials exist; the simulator answers them like reading trials).
- **Persistence (three layers, because one was not enough):**
  1. Unit progress goes to the webapp unit database (IndexedDB `KongbuheyAppDB` via `webapp/db.js`) so the spreadsheet shows it.
     `saveBulkUnitCellValues` does ONE read-modify-write per unit: the old per-cell get+put inside one transaction kept only the last
     cell, which silently lost scores (2026-11-20). Enforced: ordered fake IndexedDB test in `test/spreadsheet_ui_test.js`.
  2. A localStorage mirror (`kb.fc2.v1.prog`) of the same progress, merged on load (`FC2Store.mergeProg`: newer timestamp wins; database
     records missing progress columns are healed from the mirror). Never written when `store.js` is missing or the progress is empty.
     Writes are debounced; `flush()` runs on pagehide/visibilitychange.
  3. Rolling snapshots (6, richest pinned, with game state) and the session (combo, round, learning queue; restored if < 3 h old).
  Menu > Data has Recover progress (every source with counts), Force save (write + read back + report) and backup/restore.
- **`?debug` pages never save** (`EPHEMERAL`): scenes replace the whole game, and a debug page that saved wiped real progress once.
  Tests use `?debug&persist`. Enforced: fc2 UI test "debug pages never save".
- **Errors** from storage, the database and global handlers open a copyable panel (`reportError`, `#errbox`); corrupt saves are kept aside.
- **Responsiveness:** quizzes are pre-built in idle gaps (`prefetchSoon`), taps are ignored briefly after a quiz opens (`STEST_GUARD_MS`),
  the effects canvas clears on every screen change, and the availability sweep is time-sliced.

## 5. Quality loop and tests
- Correctness of Korean comes from fixtures, not self-checks: "⚐ Bad sentence" flags -> `tools/triage_flags.js` -> `test/golden_sentences.json`
  (open = known bug), plus slot fixtures and gap classes from `tools/vs_tune.js`. A bug is fixed only with a fixture.
- `node test.js` (~30-70 s by disk): stages 0-5 check lint, data, taxonomy, homonyms, sampled generation and passage gaps; stages 6-8
  run the `test/` suites (language engine, apps and pages, repo tooling); then the stamp. `node test.js --help` describes each stage.
  Suites are registered by hand in `test.js`; a refactor to discover them is planned in `docs/test_suite_refactor.md`.
  `node test.js --full` adds the every-unit sweep, the browser load test, the CLI `--help` check and the generation bench.
- **Generation bench** (`tools/bench_generation.js`, ~10 s). Timings (module load, first use, cold/warm card, availability slices, fc2 quiz
  build in jsdom) are printed next to the baseline's and never fail: they vary by machine. What can fail is deterministic:
  - work counters (`getWorkStats()` in the generator): a second identical pass rebuilds no cache and repeats exactly the first pass's
    template attempts and AST fallbacks; an unlock recomputes no slot; a template edit rebuilds the snapshot once; and with unchanged data
    the seeded pass does no more work (attempts, fallbacks, cache fills) than the baseline. This catches a broken cache or a retry loop
    that grew, on any machine, where a timing threshold would be flaky.
  - a seeded output fingerprint (820 samples, hashes only). Same data + different output = generator behaviour changed.
  Both compare against `test/bench_baseline.json`; if a change is intended, re-save with `--save`. Changed data files skip the baseline
  comparisons with a message. Run it before and after any refactor of generation.
- **Memory between runs** (state a run leaves for the next, so a later run can skip work or accept a change by itself). When a run looks
  wrong, reset the state named here first:
  - `test/bench_baseline.json` (tracked) also stores the template ids, the unit count and a verified-sentences-only hash per sample. With
    changed data, a changed sample whose unit is new, that now uses a new unit, or that replaying without the templates added since the
    baseline reproduces, counts as explained; when all are, the bench re-saves the baseline and writes no flag (a chapter ingest).
    Reset: `node tools/bench_generation.js --save` (after review).
  - `test/hangul_literals_baseline.json` (tracked): `--check` lowers it by itself when a file's count drops (never on a rise). Reset:
    `node tools/hangul_literals.js --save-baseline` (never to silence a rise).
  - `local/ingest_settled.json` (private): suspect reads an ingest settled (`template.slot -> unit id`); `vs_tune.js read-check` hides
    them while the read is unchanged (`--all` lists them). Reset: delete the file. Also private: `local/ingest_reads.json` (standing
    reads, surface -> unit), `local/ingest_undo/` (English restored on re-ingest), `local/TODO_check_sentences_for_expansion_options.json`
    (the expansion queue).
  - `]test_full.txt` and the check state in `tools/checks.js` (which slower checks are due from what changed): resolve with
    `node tools/flags.js resolve`.
- **Flag files** (`]name` in the repo root) say "something must happen before the next commit"; the pre-commit hook refuses commits
  while one exists and `node test.js` names any flag it wrote. `grep 'writeFlag' tools/*.js` to see what writes them (`tools/flags.js`
  owns the format and the registered actions that resolve them: `node tools/flags.js list`, `node tools/flags.js resolve`).
- UI tests that generate a lot run inside `quiet()` (stubs `prefetchSoon`, restores options), or background quiz building starves later
  steps' timers. Steps that wait on the app's animation timers run inside `fast()` (timers 10x shorter: same order of events, less waiting). Agents on a mounted folder run tests from a local copy (see `CLAUDE.md`).

### Testing and bug-fixing tools (for agents)
All sentence generation goes through one function, `generateSentencesForUnit` in `shared/sentence_adapter.js` (`webapp/selector.js`
re-exports it). The tools differ in the options they pass, and options change the result: with none, every unit can fill a slot; fc2
passes its own (`FC2Core.genOptions`: unlocked units only, names, slot bias, the "time to use it" queue), so its pools are smaller and
some bad sentences appear only there. `test/golden_lib.js` has both samplers: `sampleSentences(id, seeds)` (plain) and
`sampleSentences(id, seeds, 3, { game: true })` (fc2's options in a fresh game: core grammar + newest study group + the unit).
Pick the tool by the question:
- *Does this exact sentence come back, and what did the player see?* `node tools/triage_flags.js` reports every pending flag with its
  reproduction in both samplers. A chat report goes into the inbox first: `node tools/triage_flags.js add "<ko>" --unit <id|korean>`.
- *Which sentences match a pattern?* `node tools/exhaustive.js --match "<regex>" --id <ids> [--seeds N] [--game]` (or `--pos Noun`,
  a Source name). Use it to find the pattern behind a report: a random subject or object makes the exact sentence rare. The dashboard
  modes of `exhaustive.js` (no `--match`) call the engine directly and, with `--id`, also limit fillers to those ids: not the app's view.
- *Everything a template can say, not a sample?* `node tools/exhaustive.js --permute [--save <backup>] [--id <unit>] [--template <vs>]
  --from <k> --count <n>`: every combination of the slot pools in a fixed order; #k is computed directly, so any range is cheap
  (`--total` sizes the space: ~290,000 in all, ~9,000 for one player's unlocked units, ~10 ms each). Random seeds miss combinations
  because a seed moves every slot together (`pool[(seedOffset + slot*13) % n]`); this does not. The generator option behind it,
  `forcedUnits` in `generateSentenceFromTemplate`, is opt-in and unused by the app.
- *What could the fallback generator choose for this unit?* `node tools/exhaustive.js --pools --id <unit> [--save <backup> | --game]`:
  every choice point (the `pickRandom` call site, file:line), its pool and its picks (`argument_concord.setPickRecorder`, opt-in).
  A wrong pool member ("objects of 사다/팔다: 북쪽") shows here before any sentence does.
- *Every sentence the fallback generator can make for this unit, in order?* `node tools/exhaustive.js --walk --id <unit> [--width w]
  [--depth d] [--count n] [--after <path>]`: a depth-first walk of its choice tree. Opt-in oracles script every choice
  (`argument_concord.setPickOracle`, `state.setRandomOracle`); a path (choice indices) replays one sentence exactly and resumes a
  walk. A probe per path shape skips choices that do not change the sentence (most of a path: retries and discarded candidates).
  Wide pools are sampled (--width), so this is exhaustive only when every pool on the walked path is <= --width.
- *What does this player's game generate?* `node tools/save_inspect.js gen --unit <id> --show 20` replays a save (`local/GameSave_*.json`).
- *What does a template slot produce?* `node tools/vs_tune.js gen <vs_id> 10 --slot <i>` and `slot <vs_id> <i> --check --ok`.
- *What does play produce at scale?* `node tools/fc2_sim.js run --cards 300 --sentences <file.tsv>` (generator sentences first).
- *Is it natural Korean?* `node tools/ko_check.js "<ko>"` (an LLM's second opinion; never a substitute for a fixture).
A reported bad sentence, start to finish:
1. `triage_flags.js add` (or the app's flag export in `flagged/`), then `triage_flags.js` to reproduce it.
2. Find the cause and the pattern (`exhaustive.js --match`, `select.js --locate <ko>` for the unit's tags, `vs_tune.js` for a template).
3. `triage_flags.js verdict <#> confirmed "<reason>"`, `triage_flags.js promote`, then give the fixture `forbiddenSubstrings` for the
   pattern; a slot problem gets `vs_tune.js fixture <vs_id> <i> <unit> bad "<reason>"` instead.
4. Fix data (`select.js UPDATE SET ...`; it reports rows matched and changed) or the rule, set the fixture `fixed`, run `node test.js`.
   `test/golden_sentences_test.js` checks every flag fixture in both samplers. Changed generation output raises `]bench_baseline.txt`:
   read its changed units, confirm each is explained by the change, then `node tools/flags.js resolve --reviewed "]bench_baseline.txt"`.
Checks that stop known bug classes at the source: `test.js` Stage 1 refuses a noun with no SemanticTags (the generator would treat it as
a generic object: "북쪽을 샀어요", 2026-12-05; list them with `node select.js "SELECT Id, Korean WHERE PartofSpeech = 'Noun' AND tags
IS EMPTY"`); `select.js` refuses a SemanticTags value that is not an array.

## 6. Performance record
2026-11-22, Node on the dev laptop, owned = units 0..699, 3 sentences per card (current numbers: `node tools/bench_generation.js`).
| | Before | After |
|---|---|---|
| Card generation, warm / cold | 21.7 / 24 ms | ~3.3 / ~7.5 ms |
| First use (startup) | 244 ms | ~7 ms |
| fc2 quiz build (jsdom) | ~990 ms | ~40 ms (~53 ms after quiz wrong answers left the queue, for variety) |
| `node test.js` | ~50 s | ~23 s |
Done: the caches in section 3, POS decks and difficulty ranking built on demand (only the webapp Decks view reads them), the mood/adverb
literal pre-checks, fc2 computing generation options once per quiz.

**Measured and deliberately not done** (owner decision 2026-11-22: features are still in flux, so no intricate optimizations yet).
Warm sweep of 1,400 cards = 2.75 s:
1. 94 template+unit pairs that never pass validation cost ~30% (each card retries them). Idea: remember failures per session; better, fix
   their slot tags (they are also content bugs, e.g. 둘/셋/넷 in a 쓰다 template).
2. AST fallback ~46% (0.57 ms per call, 1.6 calls per card). Idea: reuse recent fallback sentences in quiz wrong-answer generation.
3. `PRONOUN_REPLACEMENTS` (35 data-driven regexes) on every morphology call. Idea: a literal pre-check derived from each rule.
4. Engine load ~60 ms (likely several times that on a phone), ~40% building ~2,900 forbidden forms in `state.initSemanticSets`. Idea: build
   lazily or precompute at stamp time.
None of these numbers come from a phone; profile there (Chrome remote debugging) before acting on 3 or 4.
