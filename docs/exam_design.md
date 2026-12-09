# fc2 mock exam (Part B): design proposal

Status: proposed 2026-12-09, saved for later; not built. Part A (exam readiness score, Study tab) is built: `docs/architecture.md`
section 4. Owner decisions so far: the exam never changes game progress (score, tier, timestamps, coins) but may queue missed units
for review; length is decided after seeing question quality. Real exams: 1-5 questions per chapter, weighted to tricky and
hard-to-conjugate grammar, long and stressful; a casual long practice exam is the point.

## Guardrail
A question's answer key comes only from book sentences (verified templates as ingested, slots locked), which are correct by
construction. Generated Korean appears only as a wrong option, and only where the validator rejects it or it is semantically distant.
Every question has "⚐ This question is wrong", exported like "⚐ Bad sentence" into the triage -> fixture loop (`CLAUDE.md`).

## Question types
**Vocabulary fill-in-the-blank.** 5-10 book sentences from the ticked groups, one content-word slot blanked in each, a word box of
N+3 words.
- Ambiguity is a fit matrix, not a search problem: fit(blank i, word j) = realize template i with slot i forced to unit j
  (`forcedUnits` in `generateSentenceFromTemplate`, as `tools/exhaustive.js --permute` uses) and validate. Valid exam: each blank
  accepts exactly one box word, its own.
- Build greedily: add candidate sentences one at a time, drop any whose word fits an earlier blank or whose blank accepts an earlier
  word. Distractors: same part of speech, fit no blank, ideally the same domain as some blank (near misses).
- The validator also rejects natural sentences (most open golden fixtures are that kind), so "does not fit" also requires no shared
  specific semantic tag with the blank's own word (the BROAD_TAGS test in `tools/only_expansion.js`). Errs toward dropping good
  questions, which only costs variety.
- Cost: ~40 candidates x 13 words = ~500 checks at ~10 ms = up to ~5 s. Time-sliced like the availability sweep, with a progress
  animation ("checking 212 of 500 word pairs"); build the next section while the current one is answered.

**Grammar fill-in-the-blank.** The same matrix with the grammar slot blanked.
- First: the box shows abstract forms (-아서/어서, -(으)니까, -는데), testing meaning.
- After the conjugator refactor (handoff priority 4): conjugated choices (와서, 오니까). Until then the conjugator can produce
  malformed forms (받가지고), so it must not supply answer options.
- Best distractors: forms a specific validator rule rejects in that sentence (e.g. -아서 before an imperative, where such a rule
  exists): these are the exam's traps. Forms that are merely different are dropped (they may be grammatical too).

**Reading comprehension**, using book dialogs (no semantic understanding needed):
- Who said it: the speaker is stored per sentence.
- Which statement is true: the true option is one sentence's English; false ones are the sentence test's close variants
  (`FC2Core.buildSentenceTest`: one noun swapped), only when the swapped noun appears nowhere in the passage.
- Put the lines in order; fill the connective in context.
- Out of reach: inference ("why does she...").
- Constraint: dialog structure (speaker, order) is private book data: the overlay's `ref` (`p<page> <lesson> <part> <item> <speaker>`,
  written by `vs_tune.js ingest --pairs`) in gitignored `local/verified_originals.js`, not on GitHub Pages. The phone needs an import,
  like listen_practice's transcripts (Menu > Import).

**Writing**, graded by existing checks:
- Conjugation drill: "가다 + -(으)면 -> ____" inside a book sentence; typed answer graded against the book surface with
  `listen_practice/compare.js` (syllable by syllable, one-jamo slips "near"). Correct by construction; targets hard-to-conjugate
  grammar. Highest exam value of all types.
- English -> Korean sentence: diff against the book sentence, self-graded (practice, not scored).
- Word-order arrangement: later (Korean order is flexible; a second valid order would be marked wrong).

**Listening** (the hard part is catching words at normal speed):
1. Hear a line once at normal speed; pick the words heard from a box (heard words + same-POS distractors).
2. The indirection question with the text hidden (who said it, which statement is true).
Real book audio beats TTS: this section belongs in `listen_practice/` (its mp3s and transcripts). TTS dialogs in fc2 later.

## Exam frame
- Sections 듣기 / 어휘 / 문법 / 읽기 / 쓰기, 1-5 questions per chapter, optional timer, no feedback until the end.
- Result: score per section and per chapter; misses -> `queueNext` (queueing only); history list `g.exams`.
- Code: pure question builders in a new `fc2/exam.js` (tag in `fc2/index.html`; tested directly), flow in `FC2Core`
  (`startExam`, `examAnswer`, `examResult`), simulator `exam` command (an agent reviews question quality before the owner plays,
  like the simulator sentence QA in `docs/architecture.md` section 5), debug scenes per question type.

## Order
1. Frame + vocabulary blanks (nouns first) + grammar blanks with abstract forms + the ⚐ button.
2. Conjugation drill.
3. Who-said and true-statement reading questions.
4. Listening word capture (listen_practice).
5. Conjugated grammar choices (after the conjugator refactor), arrangement.

## Open questions
- Does every ingested chapter keep usable speaker/order data in `ref` (the grammar book and teacher slides may not be dialogs)?
- Which validator rules encode real exam traps (grammar distractors)? List them before building the grammar section.
