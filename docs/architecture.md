# Kongbuhey architecture review

How the system is built, why, and the invariants that keep it correct. Read before changing generation, fc2 storage or the test
harness, and the agent briefs for the tuning and simulator QA workflows (section 5). `CLAUDE.md` has the rules and commands,
`handoff.md` the current state and priorities. Where a check enforces something,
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
  generates `fc2/version.js` (same for `listen_practice/`, `exam/` and `speech_test/`, each its own hash; private `local/` files are tagged but not hashed). It runs as the last step of a green `node test.js`. Reason: phones cached a stale `index.html` beside a fresh
  `app.js`; `app.js` still tolerates a missing optional module (`store()` / `NO_STORE`).
- **Goal: linguistic knowledge lives in data, not code.** Facts about particular words (which verbs take which objects, which adverbs
  need a negative predicate, which units are exceptions) belong in `data/data.js` tags and `SemanticData`, so a fix is a data edit with a
  fixture rather than a code change, and the generator and the analyzer agree. Multi-word grammar is declared as `SyntaxFrame` matcher closures.
  **This is the target, not the current state.** Measured 2026-11-22: ~2,600 lines under `korean/` contain Hangul literals (some are
  legitimate grammar mechanics such as ending and jamo tables; many are word lists and special cases), and ~32 comparisons against literal
  unit ids remain in `korean/generation/` and `korean/concord/` (e.g. `isUnitEligibleForSlot`). `test/code_hygiene_test.js` catches only the `unitId: <n>` and
  `unitById.get(<n>)` patterns.
  Treat every such literal as code debt with interest: it hides a rule from the data tools and from the owner, and it drifts from the data.
  Pay it down actively (owner, 2026-12-12: "it should have been done earlier"): standalone sweeps are wanted, one function or table group
  per commit, each with the bench fingerprint unchanged and `node test.js` green, following the migration order below. When a change
  already touches how the code handles a word or rule, also move that knowledge into the data in the same change, pinned by a fixture.
  Never add new literals. `unfinished_work.txt` shows the remaining count.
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
  - **Enforcement:** `--check` runs in `node test.js` (`test/hangul_literals_test.js`) as a per-file ratchet against `test/hangul_literals_baseline.json`: a file
    with more literals than its baseline fails (a new file must have none); a file with fewer also fails until the gain is locked in.
  - **Lowering the baseline (automatic, 2026-12-06).** `--check` (`test/hangul_literals_test.js`) saves lower per-file counts as the new baseline at once,
    unless `--dry-run`; commit `test/hangul_literals_baseline.json` with the change. A rise in any file fails and saves nothing. Trade-off
    (owner's choice): a drop and a new literal in the same file net out unseen; the per-file count still never goes up.
    Never run `--save-baseline` to silence a rise.
  - **Migration order, per function or table group** (each step verified by `node test/bench_test.js` and `node test.js`):
    1. Chains -> a table: rewrite `a === 'x' || a === 'y'` / repeated identical ifs as one array or Set lookup. Do this first whenever the
       code can be refactored to use a table instead of individual constants.
    2. Inline tables inside functions -> hoisted to module level (also stops rebuilding them on every call).
    3. Module-level ("free-floating") tables -> moved into `hangul_constants.js` whole, under one name.
    4. Remaining single comparisons -> named constants, or better, a tag in `data.js` (then delete the code path).
    5. Regexes -> `new RegExp` from named fragments. Most error-prone; give these to a stronger model.
    Model fit: steps 2-3 are mechanical (Haiku can do uniform cases); step 1 is safe for Haiku only when every branch is the same test on
    the same subject with an identical body (what `[chainN]` marks); anything with differing bodies, mixed tests or side effects, and
    steps 4-5, need Sonnet or better. A behaviour change in generation fails the bench's output fingerprint; analyzer code is covered by
    `test/study_text_gaps_test.js` and the analyzer suites, not the bench.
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
  readers resolve them (`resolveAliasUnit`, `FC2Store.foldAliases`). Enforced: `test/data_integrity_test.js` (sequential ids, no references to aliases).
  Merging (`tools/merge_units.js`, 2026-11-20): the canonical keeps its own tags, gains missing SemanticData keys and takes the earliest
  pack Source. Sense splits the analyzer cannot tell apart were merged into the unit it emits (는데 893/894/956/957/1044/1045 -> 620;
  거예요 1019/1020 -> 460). Kept separate as true homonyms: 내다 1216/1281, 찾다 554/1306, 보다 149/976, 겠다 837/838, 는데요 1292/1293.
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
  Generation is deterministic for a given seed, code and data; `test/bench_test.js` relies on that.
- **"Time to use it" queue (fc2).** `fc2/queue.js` keeps one ordered list of template ids (front = longest unused, never-used first),
  stored as `g.vq`. fc2 card generation passes `queueOrder`; the generator walks matching templates in that order (buildable ones first
  when restricted to a set) and fc2 moves every generated template to the back. Without `queueOrder` (webapp, flashcards, fc2 quiz wrong
  answers) the older seeded easiest/challenging pick applies. Quiz wrong answers deliberately skip the queue: they never rotate it, so
  following it reused the same front templates (measured: 25 vs 35 templates seen per card). The Queue view (button beside "New examples")
  lists fitting templates, ready first, and reorders by buttons or drag.
- **Availability.** A template is buildable from the unlocked units when every grammar unit is unlocked and every other word slot has ANY
  unlocked unit that fits (fixed slots need their own unit). Generation relaxes slots whose textbook word is locked but another unlocked
  word fits (`slotsToRelax`).
- **English frames** (2026-11-24). `VERIFIED_TEMPLATE_SCHEMA.English` (index 7, null Rules before it) holds a frame that
  `renderEnglishFrame` fills per generation: `{3}` plain gloss, `{3:past}` a form (`base past part s ing adj pl a the`), `{3|wording}`
  used while slot 3 holds its original word. Before frames, `enNatural` was the slot glosses joined with ` · `, so quiz answers gave
  themselves away. A sentence without a frame has `glossOk: false` (`shared/sentence_adapter.js`): fc2 hides its 🎯 and never offers it
  as a wrong answer. Tools: `vs_tune.js en-set <id> "<frame>"` (validates, shows variants), `en-check` (run by `test/collocation_test.js`),
  `en-status`, `en-batch`. Style: natural English that keeps the Korean structure visible (connectives translated faithfully, relative
  clauses as "the X that...", dropped subjects chosen from context, no words for politeness levels or -(으)시-).
  Frames cannot express yet: counter plurals ("{n} hour(s)"), `{n:is}` agreement, country adjectives ("songs from {0|Korea}"), a
  verb's or time noun's own preposition (`getVerbEnForms` has an unused `prep` field). Two natural words were denied for English
  reasons before the brief forbade it (얼마나 in vs_119 slot 2, 재미없다 in vs_235 slot 1); remove those denies once frames handle them.
- **Two generators, decided 2026-11-20, made permanent 2026-12-12.** Verified templates (high-quality human input) define the core
  experience; the free AST generator (`unit_sentence_generator.js`) fills the gaps with plausible mechanical sentences. They look like
  duplicates but do different jobs, and the split is the low-cost model the owner wants: no plan to make either redundant, so no
  refactor that merges or replaces one with the other. Paying down code debt inside either one (Hangul literals, magic unit ids,
  dead code; see section 1) is wanted, and makes both easier to reason about. Upgrading its AST
  English realizer (`korean/translation/natural_realizer.js`: relative clauses, quotes, 3+ clauses) waits until template tuning settles;
  then decide whether it replaces the frames. Two English generators at once are too much for an agent to keep in view.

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
- **Game loop** (slices 1-3, 2026-11-16/17; numbers are the `T` table in `game.js`). A unit is unlocked (Study tab group, or a Shop pull
  in course order: class packs first, PriorityScore low to high), learned in-session until RecognitionScore 3, then "grows" (earns idle
  coins) and ripens after an interval set by LongTermRecognition (4 h / 20 h / 3 d / 7 d). Harvest = the spaced review; it banks progress
  to the next tier. A ripe unit left for 3 intervals wilts (miss = lose a tier; at most 20 at risk, the rest dormant). Coins never
  depend on the self-score picked. Also: daily quests (3 per local day plus a chest), Ascend (bank 10+ new stars as seals: +2% coins
  each, resets coins and upgrades), the number sound board (Shop unlock, 0-12 native or Sino-Korean; a tapped number is spoken in the
  question's system, native 0 = 공). First launch imports the old `flashcards/` state (`kb.fc.v1.*`).
- **Trials:** the harvest that would promote a unit is an objective question, not a self-score. By tier: Korean -> meaning (4 choices),
  listening -> meaning (6), meaning -> Korean (6). Pass promotes and pays a bonus; fail sends the unit back to learning and the trial
  returns when it is next ripe. Distractors: unlocked units of the same part of speech first. The listening trial is unlocked by play:
  a unit at ★ (meaning trial passed) is harvested once (20 h) and its next ripe review is the listening trial (~2 days after ★); it
  needs the "Listening trials" option and speech synthesis (otherwise a reading trial).
- **Sentence test** (🎯 on an example): forward = Korean + 4 English choices, reverse = English + 4 Korean sentences; distractors are
  other sentences from the same units, sharing the sentence's nouns where possible (a noun card's unit never appears in a wrong answer;
  each wrong answer swaps in a different noun). Right = one "Correct" answer for every unlocked unit in the sentence, the card's
  unit included (units waiting on a trial are skipped), shown by `bonusShow` in `app.js`, plus a Bonus Point for the card's unit; the
  Bonus Point is the incentive (until 2026-12-25 it was 2 answers per unit and 3 for the card's). Wrong = "Missed it" for the card.
  Opening a test marks lastSeen for every unit shown. Examples use unlocked units only by default (Menu).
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
  score/tier ranges, unique owned ids, xp). ~1-2 s per 200 cards (2026-12-10, newest study group unlocked: ~470 units), so use it
  before asking the owner to play-test.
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
  reviews before new ones. The Study tab badge counts study cards waiting; a done unit is never counted, even when it has wilted or
  is being relearned. The interleaved review takes counted (open) units first: until 2026-12-26 done wilted ones, refilled from dormant,
  went first and the badge never moved (the guarantee below replaced that order the same day). The tiny countdown under Play / Study is `FC2Core.nextDue` (sim: `status`). Runtime ingestion of a text (claude/runtime-curriculum-plan.md
  in the claude.ai project) should create study groups here. Simulator: `study [newest|off|<id>[,<id>...]]`. Enforced: `fc2_game_test` (rules,
  merge, migration), `fc2_sim_test` (controller), `fc2_ui_test` (Study tab, scene `study`).
- **Exam readiness** (2026-12-09): the Study tab shows one percentage for the ticked groups (and one per group), what it is made
  of, and the weakest started units as chips (tap = review next). `G.unitReadiness` scores a unit from its progress alone: learning
  0..`T.READY_LEARN_MAX` (by score; recognition worn below established by waiting counts as learning), established `T.READY_BASE`,
  then equal steps per tier up to 1 (each tier is a passed objective trial, so only trials reach 100%). `G.readiness` takes the mean of
  the core units at `T.READY_CORE_SHARE` and of the review units at the rest: a chapter has far more review words (y2u10: 56 core,
  398 review), and a per-unit weight let them drown the chapter's own material. Read-only by design (an exam measures, it does not
  train). `FC2Core.readiness(g)`, simulator `study` (no argument). Enforced: `fc2_game_test` (rules), `fc2_sim_test` (read-only,
  counts), `fc2_ui_test` (Study tab).
- **Right/wrong tally and Bonus Points** (2026-12-11): `g.tally` (id -> [right, wrong]) and `g.bonus` (id -> n) live in the game
  state, so saves, snapshots and backups carry them; older saves lack them and read as zero (`G.tallyOf`, `G.bonusOf`). `settle`
  counts every answer of the card's own unit: self-score > 0, a passed trial or quiz = right; < 0, a failed trial or quiz = wrong;
  0 ("needs practice") = neither. Units credited by a sentence quiz without being tested are not counted. A passed sentence quiz
  adds one Bonus Point to the card's unit (`answerSentence`); the Map shows the total, nothing spends them yet (they reward the quiz
  the owner tended to skip). The card back shows the tally with Clear (`clearTally`; Bonus Points stay). The Study tab's "weakest"
  chips rank by readiness + `T.TALLY_WEIGHT` x (accuracy - 0.5), accuracy = (right + 1) / (right + wrong + 2), so the percentage is
  unchanged. A new game that keeps unit progress keeps both. Sim: `tally [<id> | clear <id>]`, `bonus`. Enforced: `fc2_game_test`
  (rules, ranking), `fc2_sim_test` (answers, trials, quizzes, Clear, backup, old save), `fc2_ui_test` (scenes `card-tally`, `map-bonus`).
- **Player telemetry** (2026-12-11, `fc2/telemetry.js`): the agent event log's line shape (`<ISO time>\t<code>\t<session>\t<k>=<v>...`,
  `tools/agent_log.js`), session = one page load (the clock in base 36, no random draw). `FC2Core.logEvent` writes the records
  (`core.tel`): `ss` session start (build, device, level, unlocked, study ids), `an` self-score (unit, mode l/h/p, score, ms on the card,
  score and stars after), `tt` trial (type, ok, ms, chosen unit), `sq` sentence quiz (ok, reverse, ms in the quiz, verified template
  id, units credited, Bonus Points), `tc` tally cleared, `rs` score raised for coins, `rc` progress restored, `mt` "Mature all", `ro` round end, `pu` pull, `tb` tab shown; `FC2Telemetry.CODES` is the single
  source. Ids and codes only, never sentence text (textbook). The app keeps them in localStorage (`<ns>tel`, newest 10000 (~700 KB), written with
  the game save) and Menu > Data > Submit telemetry POSTs them to the owner's Firebase Realtime Database by REST (no SDK; `fc2/` from a
  real page, `fc2_dbg/` from a ?debug page), then drops them; on failure it offers a .tsv download (header line + records). The database's
  access rules (the owner's, since 2026-12-11; checked live 2026-12-29, no expiry; a refused write answers 401):
  anyone may add a new entry under `fc2/` or `fc2_dbg/` (shape and size validated), nobody may read or change one. `tools/fc2_telemetry.js` reads them back with owner credentials that bypass the rules (a service account key, signed
  with node:crypto, or a legacy database secret, both in `local/`) into `local/fc2_telemetry/records.tsv` (+ `dv=<device>`),
  incrementally by push key, skipping duplicates; `import` takes a saved file, `summary` reports per device. Submissions add up in the
  database; a phone cannot delete there, so a pull that brought new telemetry runs `prune`: at most 500 KB per phone, oldest submissions first,
  only ones already in `records.tsv` (which keeps everything and is then the only copy).
  Enforced: `fc2_game_test` (format, submit with a fake fetch), `fc2_sim_test` (records per answer, no Hangul), scene `telemetry`,
  `fc2_telemetry_test` (the tool against a fake database).
- **Cloud save** (2026-12-11, `fc2/cloudsave.js`): Menu > Data > Cloud save PUTs the Backup / restore text to `saves/<id>` in the
  same database (`saves_dbg/` from a ?debug page), with an optional player name, level and units unlocked. One slot per phone,
  replaced by each upload. The id (clock in base 36 + 2 random characters) and a random 24-character owner key are made on the first
  upload and kept in localStorage `<ns>cloud`, outside the backup (a restored backup on another phone gets its own slot). Ownership
  is enforced by the database rules, not the app: a write is accepted only when the slot is new or carries the slot's key, and
  nobody can read, so the key stays secret. Losing localStorage loses the key: the old slot stays, the phone gets a new one.
  `tools/fc2_telemetry.js saves` lists slots (never keys), `save <id|name>` writes one to `local/fc2_saves/<id>_<upload time>.json`.
  Enforced: `fc2_game_test` (id, key, payload, PUT with a fake fetch), scene `cloud-save`, `fc2_telemetry_test` (saves, save).
- **No nursery cap** (2026-12-01): pulls are limited by coins only; units in learning are not capped (the class sets the pace).
  So reviews cannot starve: `nextCard` interleaves a due review (units outside the study groups first; wilted, ripe, dormant) every `T.REVIEW_EVERY` (4)
  cards, ahead of waiting learning cards (sim, 600 cards: 0 -> 58 harvests, 74 -> 0 dormant). Study tab option `opts.studyOnly`
  ("Study cards only", default off) limits Play to the study group (`FC2Core.playSet`), blocking other units even when ripe.
  Sim: `study-only on|off`.
- **Study guarantee** (2026-12-26): at least `opts.studyShare` (1-3, default `T.STUDY_SHARE` = 2; Study tab) of any `T.STUDY_WINDOW` (4)
  cards in a row are study units while one is ready (`G.studyPick`, before spotlight and the usual order; only cards the player queued
  go ahead of it). Ready = due, new, or learning with its `LEARN_GAP` over. Learning and due/new units take turns, and units not done
  (`studyDone`) go before done ones, so no pile starves another. `session.mix` / `studyKind` remember the last answers
  (`G.noteStudyMix`, called by `settle`). The other cards stay for overdue and relearned units; with share 3 reviews take every second
  of them. Play shows it: the strip (`FC2Core.studyProgress`: solid = established and not faded, today's net gain in `g.studyDay`,
  waiting counts, a gold notice when no study card is ready), a Study / Other tag on each card, and coloured round pips. Sim:
  `study-share [1|2|3]`, `study`. Enforced: `fc2_game_test` (any 4 in a row, every share), `fc2_sim_test` (progress, and a synthetic
  big backlog: every share holds, the badge comes down), scenes `study-progress`, `study-away`.
- **Units that are never cards** (`FC2Core.hiddenIds`): people's names, and since 2026-12-29 the grammar placeholders whose Korean contains
  표현 (`G.isPlaceholderRow`: 7 rows such as "시간 표현"). Not pulled, not on the Map, not in trials, study groups or counts; old saves that
  own some keep them, unshown. No verified template needs one. Enforced: `fc2_game_test`, `fc2_sim_test`.
- **User Reports** (2026-12-29, `fc2/report.js`): the speech bubble with a "!" on the card back (below Notes), Map, Shop, Slots and Menu.
  A report holds the text, what it is about (the card, one example, the app), the place (`play/back`, `shop/themes`), the card's state and
  the app version. It is stored on the phone (`<ns>reports`) before it is sent and dropped after, so one written offline goes out later.
  It travels as an entry of the telemetry inbox (`fc2/`, `fc2_dbg/` from a ?debug page; `kind: 'report'`, empty `tsv`), whose access rules
  already allow new entries and no reading. Verified (textbook) examples are sent as template and unit ids, only generated ones as text.
  `tools/fc2_telemetry.js pull` hands reports to `tools/user_reports.js` (`local/user_reports.json`: list, show, resolve); open ones are
  counted in `unfinished_work.txt`. Enforced: `fc2_game_test` (format, send), `fc2_ui_test` (buttons, form, offline queue, scene
  `report`), `fc2_telemetry_test` (pull, resolve).
- **Signed reports and the watcher** (2026-12-29, stage 1 of acting on reports; notify only). Anyone can add to the inbox and read the app's
  code, so a keyword would prove nothing. The owner's phone makes an ECDSA P-256 key (`fc2/report_key.js`; Menu > report form > Developer's
  phone; localStorage `<ns>reportkey`, not in backups) and then sends every report as signed text (`body`, `pub`, `sig`), with an
  optional "Do this now" (`now`). `tools/user_reports.js` checks the signature when a report arrives and stores the signing key's code; whether
  that code is trusted (`trust <code>`, 80 bits of the public key's hash, read off the phone) is looked up at each use. The watcher
  (`tools/report_watch.js`, every 60 s) pulls, claims each trusted, open, urgent report once (`notified`) and shows a Windows notification.
  Pulls ask only for keys after the last one and before tomorrow, and ignore keys the database did not make: a hand-made far-future key
  would otherwise hide every later entry. The store is changed under a lock (`change`), as watcher and commands can overlap.
  Enforced: `fc2_telemetry_test` (forged, changed, untrusted, repeated and failed cases), `fc2_ui_test` (key, signed send), scene
  `report-key`. Not built: starting an agent, pushing.
- **Raising a negative score** (2026-12-28): tapping the pill of an unanswered card with a score below 0 pays `T.RAISE_COST` (100) coins
  for +1, up to 0 (`FC2Core.raiseScore`). It is not an answer: tally, XP, streak, quests, combo, timestamps and card order stay as they
  are. A dialog (`fc2/raise_view.js`) asks first; "Do not show this again" clears `opts.raiseAsk` (Menu > Options turns it back on). Telemetry `rs`; sim
  `raise`. Enforced: `fc2_sim_test`, `fc2_ui_test` (scene `raise-score`).
- **Themes and particles** (2026-12-26): `fc2/themes.js` is one table (30 themes, 28 particle styles). It writes one CSS rule per theme,
  `[data-theme="key"]`, that sets every variable `fc2.css` reads (colours, corners, borders, shadows, font, textures), so the same rule
  themes the app (`<body>`) or one element inside another theme (a card, a shop preview). A new hard-coded colour in `fc2.css` breaks the
  light themes: use a variable. Textures are CSS gradients and small inline SVG tiles, particles are canvas paths or glyphs: no image
  files. Fonts are system fonts, so they vary by phone. Theme and particle keys share `g.cos.owned`: never reuse a key.
  Shop sections, preview and picker: `fc2/theme_view.js`.
- **Card and chapter themes** (2026-12-26): `g.marks` (unit id -> theme) and `g.groupThemes` (study group id -> theme), owned themes only.
  `FC2Core.cardTheme(id)`: the card's own mark, else the theme of the EARLIEST study group (chapter order) that holds the unit, core or
  review. If that chapter has no theme the card has none, even when a later chapter has one: the theme says where the card is from.
  The Map and Study rows show it as a corner mark. `opts.cardThemes` hides all of it. Sim: `theme`, `particle`. Enforced:
  `fc2_game_test` (keys, prices, text contrast in every theme), `fc2_sim_test` (rules, backup), `fc2_ui_test`, scenes `shop-themes`,
  `shop-particles`, `theme-preview`, `theme-pick`, `card-theme`.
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
- **Line review** (2026-12-16): listen_practice/ "📚 Review language" on a transcript line opens
  `fc2/index.html?review=<ids>&back=<url>&title=<text>`. The ids come from `tools/listen_build.js transcripts` (korean/analyzer per
  line, `units` in the private transcripts). `FC2Core.startReview` unlocks them; while `core.review` is on, `pickCard` picks only its
  units that have had no positive answer yet (self-score > 0, a passed trial, a sentence-quiz credit: `reviewMark`), scoring as usual.
  None left = no card, and the view shows a big "Back to the listening test" card. `back` must be a page of the same site. The app keeps
  the review in localStorage `<ns>review` and removes the parameters from the address, so a reload continues it. The listening page
  keeps per-line Check results in `kb.listen.chk.<key>` (first and latest %, done = all green); the track list shows ✅ / 📝 / ✎.
  Sim: `review [<ids> | off]`. Enforced: `fc2_sim_test` (line review), `fc2_ui_test` (scenes `line-review`, `line-review-done`).
- **Speech test** (2026-12-22): listen_practice/ "🎤 Speak these lines" (below the last line) writes the track's lines (transcript, or
  the typed notes) and a way back (`#t=<track>`) to localStorage `kb.speech.assignment` and opens `speech_test/`: the phone's Web Speech
  recognition (ko-KR, continuous, restarted after every pause) checks each line, graded with `listen_practice/compare.js` through
  `speech_test/check.js` (everything heard for a line graded together, words in order, done = every syllable right). A final result
  that gets no further is "stuck": the next words are shown and, by default, spoken with the mic paused. ★ = no help (no hint, no 🔊 Hear).
  Per-line best % in `kb.speech.res.<key>`. Transcript text never enters the address or the published folder. Enforced:
  `speech_test_test` (jsdom, fake recognizer), `listen_practice_test` (the button).
- **My recordings** (2026-12-27): `listen_import/` makes a private practice set from an mp3 and a script, on the phone. The set (audio
  bytes, lines, units per line from `korean/analyzer` run in the browser) lives in IndexedDB `KongbuheyMySets` (`listen_import/sets.js`,
  `KBSets`), only in that browser: nothing is uploaded or published, and there is no sync between devices. listen_practice/ lists sets
  first (track url `my:<id>`, progress key `my|<id>`); 📚 Review language and 🎤 Speak work as for book tracks, except that the set's
  name stays out of the review address. Deleting a set also deletes its answers and scores. Enforced: `listen_import_test`.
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
     The mirror and the database are written together, so "newer wins" only matters when one of them failed.
  3. Rolling snapshots (6, richest pinned, with game state) and the session (combo, round, learning queue; restored if < 3 h old).
  **Invariant: the newest answer of a unit wins, never the higher score** (`FC2Store.newestOf`; `mergeGame` for the game: more answers = later,
  level and unlocks never drop). Honest answers lower scores, so "higher" is not "better saved". Until 2026-12-29 restores kept the higher
  star and score, and the Map prompt counted units above 0: overdue units falling below 0 brought it up in ordinary play, and accepting it put old
  scores and dates back over new answers (one player: 62 units, 250 unlocks). The prompt now needs 5 units with answers this page lacks.
  Everything that brings back progress goes through `FC2Core.recoverProgress`, which logs `rc`; "Mature all" ages the snapshots and logs `mt`.
  Suspected loss: `tools/fc2_save_audit.js check` (save against telemetry), `repair` makes a short text for Menu > Backup / restore.
  Enforced: `fc2_game_test` (newestOf, mergeGame), `fc2_ui_test` (prompt, + game, repair text), `fc2_telemetry_test` (audit, repair).
  Menu > Data has Recover progress (every source with counts), Force save (write + read back + report) and backup/restore.
- **`?debug` pages never save** (`EPHEMERAL`): scenes replace the whole game, and a debug page that saved wiped real progress once.
  Tests use `?debug&persist`. Enforced: fc2 UI test "debug pages never save".
- **In-app test tools:** Map > tap a unit > 🛠 Edit values sets score, star, harvests to next star and the timestamps. Map cheat mode:
  tap = +1 score, "Mature all" moves every timestamp back N minutes. The Map offers "Found saved progress" when another copy has far
  more units.
- **Errors** from storage, the database and global handlers open a copyable panel (`reportError`, `#errbox`); corrupt saves are kept aside.
- **Responsiveness:** quizzes are pre-built in idle gaps (`prefetchSoon`), taps are ignored briefly after a quiz opens (`STEST_GUARD_MS`),
  the effects canvas clears on every screen change, and the availability sweep is time-sliced.

## 5. Quality loop and tests
- Correctness of Korean comes from fixtures, not self-checks: "⚐ Bad sentence" flags -> `tools/triage_flags.js` -> `test/golden_sentences.json`
  (open = known bug), plus slot fixtures and gap classes from `tools/vs_tune.js`. A bug is fixed only with a fixture.
- `node test.js` (~15 s on the owner's laptop, ~55 s with `--serial`) is only a runner: every check is a `test/*_test.js` suite. `test/suite_discovery.js` reads the
  tags in each suite's header (`@stage`, `@name`, `@order`, `@args-default`, `@args-full`, `@full-only`, `@alone`, `@slow <check>`, `@echo`;
  the list and the stages are in that file's header) and the run stops before anything runs on a missing or malformed tag. Stages,
  in order: static (lint, code hygiene, Hangul ratchet), data (data.js rows, tag taxonomy, homonyms), generation (smoke generation,
  study-text gaps), language engine, apps and pages, repo tooling. The static stage must pass, then
  the data stage, then all other suites run together; the run stops at a failure, so the cheap stages gate the slow ones. Then the stamp.
  **Parallel runs** (`test/suite_runner.js`, owner decision 2026-12-26, replacing "no parallel runs" of 2026-12-18): suites run side by
  side, by default half the logical processors, at most 6. No threads, no locks: each suite is its own process with its own result
  files in a temp folder made for the run. The parent reads them back in stage order once all have ended, and is the only writer of
  shared state (`local/check_state.json`, flags, stamps, `local/suite_times.json`, which puts the longest suites first). Suites that
  measure time or fail when another process writes in the repo are tagged `@alone` (cli, bench). After a failure running suites finish
  (killing one could leave temp copies in `data/`), and the failed suite is run once more alone, only to say whether interference is
  likely: the run fails either way. `--serial` (or `KONGBUHEY_TEST_JOBS=1`, which also reaches `flags.js resolve`) runs one suite at a
  time in order. Rule for a new suite: temp files get unique names, nothing shared is written, else `@alone`.
  Enforced: `test/suite_runner_test.js` (no overlap when serial or `@alone`, same report both ways, failures stay failures).
  **File manifest** (`test/file_manifest.js`, owner decision 2026-12-26): every file the test workflow writes in the project folder, with
  its writers, whether it stays, and what it is for. `--full` (only that: experiments must not set it off) watches the folder while the
  suites run (`test/file_watch.js`) and fails on an unlisted file created, edited or deleted, a listed file written by another suite, or
  a temporary file left behind. The system does not say who wrote a file, so a parallel run names every suite running then;
  `--full --serial` names the one. A change event counts only if the file's time or size changed: Windows also sends one when a file is
  read. Not seen: the OS temp folder. Enforced: `test/file_manifest_test.js` (also: no two suites that can overlap write one file). Adding a suite needs no edit to `test.js` or `tools/checks.js`: each
  slower check is the suite tagged `@slow <check>`, run with its `@args-full`. New suites use `test/harness.js` (fail-fast checks,
  the "N passed" line, `skip(reason)`).
  Output (for agents, token-cheap): one line per stage (suites, assertions, suite times added up, suites over 5 s), a `PASS:` verdict line with the
  build stamp, then due checks, flags written and unfinished work. A failure prints `FAIL <stage>: <suite>`, the suite's output
  (failure lines and the tail when long), the command to rerun it alone, and the stages not run. `-v`: one line per suite.
  `node test.js --full` adds the every-unit sweep, the browser load test, the full simulator, the CLI `--help` check, the tool
  suites and the bench. The tool suites (`select_test`, `data_tools_test`, `bug_tools_test`) are the slower checks select, datatools and
  bugtools: due when a file in `tools/`, a root CLI or the suite itself changes, not on data or engine changes (owner decision
  2026-12-25, ~20 s off every default run). Trade-off: a data or engine change that breaks a tool shows only at the next `--full`.
- **Failed-CLI report** (`tools/exit_log.js`, printed by `test.js`): every CLI logs a non-zero exit. A suite run on its own marks the
  CLIs it starts (`test/suite_env.js`, env `KONGBUHEY_TEST_SUITE`) and logs its own result. If it passed, its tool errors were provoked
  on purpose: they are counted in one line and kept in a second temp file. If it failed or never finished they are listed with the
  suite's name, until a later run of that suite passes. Enforced: `test/flags_test.js`.
- **Generation bench** (`test/bench_test.js`, ~10 s; `node tools/bench_generation.js` is a wrapper under the old name). Timings (module load, first use, cold/warm card, availability slices, fc2 quiz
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
    Reset: `node test/bench_test.js --save` (after review).
  - `local/bench_samples.json` (private: realized book templates are textbook text, so no sentence goes in the tracked baseline): each
    sample's hash and sentences, refreshed when the baseline is saved or a run matches it. A changed run writes `local/bench_review.txt`
    (every changed sample, unexplained first, "was" and "now" with -/+ marks) and the flag points to it (2026-12-10). Reset: delete it;
    the next matching run rewrites it (until then the review shows "now" only).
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
- **Untracking check:** the pre-commit hook also refuses a commit that drops files from tracking, until the owner approves that exact list
  (`git -c kongbuhey.untrack=<id> commit`, id printed by the hook). Policy and the other layers: `CLAUDE.md` "Approvals and source control".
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
   read `local/bench_review.txt` (old and new sentences of every changed sample), confirm each is explained by the change, then
   `node tools/flags.js resolve --reviewed "]bench_baseline.txt"`.
Checks that stop known bug classes at the source: `test/data_integrity_test.js` refuses a noun with no SemanticTags (the generator would treat it as
a generic object: "북쪽을 샀어요", 2026-12-05; list them with `node select.js "SELECT Id, Korean WHERE PartofSpeech = 'Noun' AND tags
IS EMPTY"`); `select.js` refuses a SemanticTags value that is not an array.
Validator checks to know before calling something a gap: temporal concord (section E of `generateSentenceFromTemplate`,
`TEMPORAL_CONCORD_MISMATCH`) and verb-object collocation (`VERB_OBJECT_COLLOCATION_MISMATCH`: 이름을 읽었어요 is rejected). Known hole:
모레 숙제를 다 하고 잤어요? passes (`tags vs_367 0 -temporal_past -past --dry-run`), so the temporal check misses some time words;
extend it rather than adding a second one.

### Verified-sentence tuning (agreed 2026-11-20)
Goal: varied, short, not-wrong sentences in fc2. The game varies ONE slot at a time with the rest of the template fixed, so each slot is
judged against its original sentence. Generator guarantees (tested): a slot's own word is always in its pool (only `deny` removes it),
and a validator error the original also raises is waived, so only what a variation changes can reject it. State lives in code:
`vs_tune.js batch` (open batch, `data/vs_review.json`), `batch status`, `gaps --summary`, `fixtures --unsure`, `stats` (baseline
`docs/vs_tuning_baseline.txt`). `test/golden_sentences_test.js` enforces slot fixtures, gap classes and ledger ids.
Since 2026-11-24 a `--critical-path` batch is sentence-focused: each template gets its tags reviewed (when something varies) and then
an English frame, so neither has to be redone; `done` refuses a template without a valid frame. 25 per batch.
One agent at a time (vs_tune writes files in place; no locks): sentence agent (Sonnet) -> implementer (Opus) -> owner (review, the
native-speaker list from `fixtures --unsure`, answers via `human <gid> right|wrong`, commit). The orchestrating session starts each agent
with the brief below, does not do the batch itself, and may run 2 or 3 batches back to back (fresh agent each) before one review.
Lessons: look for a mechanical cause before a batch (batch 1's loosener spent ~195k tokens for +348 sentences; one generator fix it
pointed at gave +832); if several gaps share an error code, measure it across all templates first. A batch costs ~6-11 min and
110-160k Sonnet tokens; per-template gains shrink on long, mostly locked templates. History: `git log -- data/vs_review.json`.
Adding one sentence by hand: one per line in a text file (optional `| <grammar ids>` the line must cover), `vs_tune.js ingest <file>
--dry-run`, then without `--dry-run`. Project-authored sentences use source `minimal` (inline, open-licensed); textbook text goes
through `tools/text_analyzer.js --add-verified` so it lands in `local/`. Rejections are analyzer gaps.

**Sentence batch brief (Sonnet). Paste as the agent prompt:**
> Kongbuhey repo (read CLAUDE.md first: test from a local copy, never commit). Run `node tools/vs_tune.js batch --critical-path`
> (opens or resumes the batch; new batches follow the Examples Critical Path from the owner's save, so each batch makes soon-usable
> templates better) and `node tools/vs_tune.js gap-classes`. An open batch keeps `]vs_batch.txt` in the repo root (progress and
> milestones; it blocks commits); `done` on the last template removes it. Never edit or delete it. Run `show` for the whole batch into
> one file and read it in slices. For each listed template: `show <id>`; for each variable slot (the `pools` column,
> slot:pool size), decide which words fit the sentence with every other slot fixed. `show` prints how many pool words realize;
> `slot <id> <i> --open --by-tag` lists what the validator alone allows, grouped by tag (`unit <id>` shows one word's tags). Then:
> 1. Loosen: `tags <id> <i> -tag --dry-run`; read every `OK` line (`REJ` = an existing validator already rejects it). Write it (same
>    command without `--dry-run`) only if every OK sentence is natural. Prefer a tag that matches the good set; for a few extra words
>    use `{"kind":"allow","ids":[...]}`. Never leave a slot with no tags: a big pool where few realize (`show`: "pool 1022, 5 realize")
>    makes the game fail on that slot. Pool already big (>30) and natural: leave it. Strict defaults also admit nonsense:
>    tightening (`rule-add` noTags/anyTags/deny) is part of the job.
> 2. At most 3 attempts per slot. No tag/rule split works: `rule-add <id> '{"kind":"gap","class":...,"slot":i,"text":...}'`.
>    A word that lacks a tag is class `data-tag` with `units`: do not edit data.js tags (other templates share them).
> 3. Fixtures (`fixture <id> <i> <unitId> bad|ok "<reason>"`): one `bad` per distinct kind of wrong sentence you saw (excluded ones
>    become fixed, gap ones open with `--gap-class`), one `ok` for the newly admitted word you are surest of. `--confidence unsure`
>    whenever you would not bet on it; `evidence <ko> ...` shows Tatoeba support. Unsure fixtures go to a native speaker.
> 4. Locked slots never vary: skip them. A template with nothing variable needs only step 6.
> 5. A validator rejecting a natural sentence with the new word is gap class `validator-reject` (name the error code); do not work
>    around a failing test with a deny rule: report it.
> 6. English (every template; after its tags are done). If `show` prints a frame, rerun it: `en-set <id> "<frame>" --dry-run`; otherwise
>    write one. `en-set <id> "<frame>"` validates and prints the frame filled for the original and 4 variants. Natural English that keeps
>    the Korean structure visible ("because I was tired, I slept"; connectives translated faithfully; relative clauses as "the X that...");
>    dropped subjects chosen from context (questions: "you"); no words for politeness levels or -(으)시-. Fixed slots are written out;
>    every slot that varies is a placeholder: `{3}` plain gloss, `{3:form}` (`base past part s ing adj` | `pl a the`; write "a/the"
>    only through `{3:a}`/`{3:the}`), `{3|wording}` used while slot 3 holds its original word. Read every variant; restructure until
>    they are grammatical. Gloss or pool problems a frame can't fix (degree adverbs, prepositions of time/motion verbs): list them.
>    Never deny a word whose Korean is natural only because its English reads badly (the Korean is the product): list it instead.
>    Read 10 frames from earlier batches first (`show` on a few `done` templates) to match their style.
> 7. `done <id> "<tags: what changed | kept>; en: <new|kept|reworked>"` (refused until the frame is valid).
>    After the last `done`, never run `batch` again (with no batch open it opens the next one, whose flag then blocks the commit);
>    `batch status` is safe.
> Finish: `node test.js` (local copy) passes, then report `batch status`, `gaps --summary`, the count from `fixtures --unsure`, `en-status`,
> a table of the frames (id | Korean | frame), and the gloss/pool problems from step 6. Stop.

**Implementer (Opus), after the loosener:** `gaps --summary`, take the top class (or two), implement it in the generator/concord/data
(CLAUDE.md rules: no Hangul literals or unit ids in logic), remove the gap rules it now handles (`rule-rm`), `fixtures --sync`,
`node test.js`, spot-check `gen <id> 5 --slot i` on ~10 changed slots. Report what was implemented and what is left.
Run `fixtures --sync` and the suite right after EACH engine edit, not only at the end: an interrupted run (the laptop slept mid-pass
on 2026-11-24) must leave a passing tree.

### Simulator sentence QA (agreed 2026-11-23)
Goal: find and fix wrong example sentences without the owner play-testing. `tools/fc2_sim.js` plays the real game (same controller and
generators as the phone) and lists every example it showed: V = from a verified template (📖 in the app), G = built by the fallback
generator (⚙). Most wrong sentences are G; V ones go through the tuning workflow above.

**Brief for an agent (paste as the prompt):**
> Kongbuhey repo (read CLAUDE.md: test from a local copy, ask before committing). Sentence quality pass with the simulator.
> 1. Collect: `node tools/fc2_sim.js run --load "$(ls local/GameSave_*.json | tail -1)" --cards 300 --days 3 --seed <N> --sentences /tmp/sent.tsv`
>    (no save in local/: drop `--load`; also try `--pull-from examples`, which unlocks different units). Use 2-3 seeds.
> 2. Read `/tmp/sent.tsv` (count, V/G, template, card units, Korean, English; G first, most repeated first). Read at least the top 150 G
>    rows and 50 V rows. Note each distinct KIND of error with 2 examples: wrong particle or role, verb that does not fit its subject or
>    object, adverb that does not fit the verb, tense clash, incomplete sentence, a fixed phrase broken by a slot.
>    Skip what is grammatical but bland (`가방이 좋아요`) and anything you are not sure is wrong (list those for the owner instead).
> 3. Reproduce each kind with the smallest unlocked set: `generateSentenceForUnit(id, { onlyFromSet: true, allowedUnitIds, seedOffset })`
>    from `korean/generation/unit_sentence_generator.js`; `unitsUsed[].role` shows which builder branch made it.
> 4. Fix the rule, preferring data: tags, SemanticData (`collocation_filter`, `adverb_concord.denyVerbs`, `needsAdv`, `req`), or
>    `tools/vs_tune.js` rules for a verified slot. Code only when a builder ignores the data (then make it obey the data everywhere).
>    No Hangul literals or unit ids in engine code.
> 5. Guard each fix: a test case in the matching existing suite (adverb_test, collocation_test, spatial_concord_test,
>    temporal_concord_test, ...) built on the small set from step 3, or a slot fixture (`vs_tune.js fixture`) for a verified slot.
>    Check the test FAILS without the fix.
> 6. Re-run step 1 with the same seeds: the kind is gone and `checks: all passed`. Then `node test.js`, and `node tools/flags.js resolve`
>    if a `]` flag file exists. Report: kinds fixed (one example each), kinds left for the owner, the unsure list.
Seen and left by the owner as fine or unsure: `맞은편에 서점이 있습니다` without a reference noun (fine), `프랑스에서 졸업했어요`, `제가 죄송해요`.

## 6. Performance record
2026-11-22, Node on the dev laptop, owned = units 0..699, 3 sentences per card (current numbers: `node test/bench_test.js`).
| | Before | After |
|---|---|---|
| Card generation, warm / cold | 21.7 / 24 ms | ~3.3 / ~7.5 ms |
| First use (startup) | 244 ms | ~7 ms |
| fc2 quiz build (jsdom) | ~990 ms | ~40 ms (~53 ms after quiz wrong answers left the queue, for variety) |
| `node test.js` | ~50 s | ~23 s |
Done: the caches in section 3, POS decks and difficulty ranking built on demand (only the webapp Decks view reads them), the mood/adverb
literal pre-checks, fc2 computing generation options once per quiz.

**2026-12-10: quiz build regression, fixed.** As templates grew (547 -> 2,682) and the Study tab began unlocking a whole chapter
(~470 units), fc2 quiz builds reached mean 569 ms, p90 1.9 s, max 2.4 s (bench, jsdom). Cause: without `queueOrder` (quiz wrong answers),
Pass 1 of `generateVerifiedSentencesForUnit` retried one fixed easiest/challenging template per sentence through the whole match list
(~아요: 1,232 matches, ~1,240 attempts per call). Fix: `FIXED_PICK_TRIES` (2), then rotate. After: quiz build mean 50 ms, p90 73 ms;
template attempts per quiz generate call 217 -> 7; 200-card simulator run 9.5 -> 1.9 s; `fc2_sim_test --full` 54 -> 9 s; fc2 UI test
17.5 -> 11 s. It also replaced fallback-generator sentences with verified ones (in the 114 changed bench samples: 80 -> 23).
It went unnoticed because the bench compares work and output with its baseline, and the baseline had been re-saved after the slowdown.
Guard: `fc2_sim_test` "a sentence quiz build stays cheap" (at most 60 template attempts per generate call, owned = a whole chapter).

**Measured and deliberately not done** (owner decision 2026-11-22: features are still in flux, so no intricate optimizations yet).
Warm sweep of 1,400 cards = 2.75 s:
1. 94 template+unit pairs that never pass validation cost ~30% (each card retries them). Idea: remember failures per session; better, fix
   their slot tags (they are also content bugs, e.g. 둘/셋/넷 in a 쓰다 template).
2. AST fallback ~46% (0.57 ms per call, 1.6 calls per card). Idea: reuse recent fallback sentences in quiz wrong-answer generation.
3. `PRONOUN_REPLACEMENTS` (35 data-driven regexes) on every morphology call. Idea: a literal pre-check derived from each rule.
4. Engine load ~60 ms (likely several times that on a phone), ~40% building ~2,900 forbidden forms in `state.initSemanticSets`. Idea: build
   lazily or precompute at stamp time.
None of these numbers come from a phone; profile there (Chrome remote debugging) before acting on 3 or 4.
