# Mock exam (Part B): design

Status: revised 2026-12-12 after the class's 2급 midterm practice handout (writing + reading, transcribed in gitignored
`local/exam_sets.js`); phase 1 is being built. Part A (exam readiness score, fc2 Study tab) is built: `docs/architecture.md` section 4.
Owner decisions: the exam is its own phone page `exam/` (decided 2026-12-12; it was planned inside fc2), so it can never touch the
fc2 save; it may later hand missed units to fc2 for review. Real exams: 1-5 questions per chapter, weighted to tricky and
hard-to-conjugate grammar, long and stressful; a casual long practice exam is the point. Listening is one of the hardest parts of
the midterm (second hardest of the final), but its practice audio is not available.

## What the paper exam tests (from the practice handout)
The midterm is a set of papers: 쓰기 (writing and grammar), 읽기 (reading), 듣기 (listening). Mostly production, not recognition:
- 쓰기 I, word box: 12 words, 10 blanks, each word once; the student writes the word conjugated for the printed ending
  (마음에 들다 -> 마음에 드는데).
- 쓰기 II, dialog choice: a 가/나 exchange with one blank, 4 grammar forms of the same verb.
- 쓰기 III/IV, error spotting: pick the correct (or the wrong) underlined form. Traps: irregular conjugations applied regularly
  (하얜, 듣어, 맵은데), -(으)ㄴ 지 / -(으)ㄴ 적 written with -는, -아지다 on a verb, and the wrong verb from a lesson's word set
  (cooking verbs).
- 쓰기 V, combining: join two clauses with a grammar box (each pattern once, 2 extra).
- 쓰기 VI, 반말: rewrite underlined lines of a polite dialog in casual speech (씨 -> 아/야, 네 -> 응, 제가 -> 내가, -지 마십시오 -> -지 마).
- 쓰기 VII, dialog completion: answer a question with a printed pattern frame (____어서 ____게 되었어요); any fitting answer counts.
- 읽기: an email, first-person essays, casual text messages; questions: purpose of the text, pick the true one, pick the false one,
  O/X statements, short answers (언제/왜/무엇).
- 듣기 (27 questions; options only, in `local/practice_midterm/listening.json`): hear a question and pick the fitting reply
  (1-7: tests -(으)ㄴ 지 얼마나 됐어요 -> ~ 됐어요, -아 봤어요?, 어떤 사람이에요 -> personality, 반말 offers like 내가 들어 줄게);
  where the dialog happens (8-10: shops and places); what it is about (11-14); pick the true / the false statement about a dialog
  (15-19); longer dialogs and announcements with topic, purpose, true statement and short written answers (20-27).
No "who said it" or "put the lines in order" questions, and no plain multiple-choice vocabulary.

## Guardrail
A question's answer key comes only from authored sources: the class handouts (answers proposed by an agent are marked `proposed`
until the owner confirms them with the teacher), or book sentences (verified templates as ingested, slots locked), which are correct
by construction. Generated Korean appears only as a wrong option, and only where it is wrong by construction: a form the validator
rejects, a semantically distant one, or an irregular stem conjugated by the regular rule (굽다 -> 굽어서, 듣다 -> 듣어, 하얗다 -> 하얜).
Every question has "⚐ This question is wrong"; the flags are exported for the triage -> fixture loop (`CLAUDE.md`).
Handout and book text are private: exam data lives in gitignored `local/` and reaches the phone by import, like listen_practice.

## Grading
- Exact: choices, O/X, word box (whole conjugated word; the dictionary form scores half: right word, not conjugated).
- Typed sentences (combining, 반말, short answers): compared syllable by syllable with `listen_practice/compare.js` against the
  key and its `accept` alternatives; an exact match is right, anything else shows the diff and the student may count it as right
  (Korean has other valid answers the key does not list).
- Open answers (dialog completion): self-graded against an example answer. Later: the analyzer checks the required pattern is used.
- No feedback until the paper is handed in; then score per section and per grammar point.

## Question builders (phase 2: new questions from book sentences of the ticked chapters)
**Word box.** 5-10 book sentences, one content-word slot blanked in each, a box of N+2 words; answered by typing the conjugated
surface. Ambiguity is a fit matrix: fit(blank i, word j) = realize template i with slot i forced to unit j (`forcedUnits` in
`generateSentenceFromTemplate`, as `tools/exhaustive.js --permute` uses) and validate; a valid set has each blank accepting exactly
one box word. Build greedily, dropping candidates whose word fits an earlier blank or whose blank accepts an earlier word.
"Does not fit" also requires no shared specific semantic tag (the BROAD_TAGS test in `tools/only_expansion.js`), because the
validator also rejects natural sentences. Cost ~500 checks at ~10 ms: time-slice with a progress line.

**Dialog choice.** A book dialog pair, the grammar slot blanked, 4 forms of the same verb with other taught grammar; distractors
only where a validator rule rejects them in that sentence (the traps), or forms that change the answer's meaning. Conjugated
options need the conjugator refactor (handoff priority 4); until then it must not supply them (it can produce 받가지고).

**Error spotting.** The correct sentence is a book sentence; the wrong ones are book sentences with one form replaced by a
regular-rule conjugation of an irregular stem (wrong by construction), or -는 for -(으)ㄴ in -(으)ㄴ 지/적. Needs a list of the
irregular classes per unit (ㅂ, ㄷ, ㅎ, 르, ㅅ, ㄹ-drop) in the data, not in code.

**Combining.** A book sentence whose connective is a taught grammar unit, split back into two clauses (dictionary form of the
first predicate); the box is that unit plus others.

**반말.** From book dialogs with a casual counterpart, or the handout's; the generator has no speech levels yet (`architecture.md`
section 3), so it does not build these.

**Reading.** Book reading passages; "which is true / false" uses one sentence's paraphrase against the sentence test's close
variants (`FC2Core.buildSentenceTest`: one noun swapped) when the swapped noun appears nowhere in the passage. O/X the same way.
Purpose and why-questions are out of reach (inference).

**Listening** (the hard part is catching words at normal speed): book audio from `listen_practice/` with its private transcripts;
hear a line once, then answer from the transcript-derived questions above with the text hidden. Highest-value first: "pick the
reply" from book question/answer pairs (the question spoken, the book's answer against the answers to other questions with the same
verb or time phrase); then true/false over a whole dialog; place and topic need a place/topic tag per dialog (data, not inference).

## Page and code
- `exam/index.html`, stamped by `tools/stamp.js` (PAGES). `exam/exam.js`: pure grading, scoring and data checks (browser global
  `ExamCore`, `require()` in Node, tested by `test/exam_test.js`); `exam/app.js`: the view. Reuses `listen_practice/compare.js`.
- Data: `local/exam_sets.js` (`window.EXAM_SETS = { sets: [...] }`, present only on this computer), or the same file imported on
  the phone (Import button, kept in localStorage `kb.exam.*`). Format: header comment of `exam/exam.js`.
- One paper at a time, scrolling like the sheet; answers saved as typed; "Hand in" grades; results per section; "Again" clears.
- Phase 2 builders run in the browser with the generator (`korean/` scripts), so the page will then load the engine like `webapp/`.

## Order
1. Replay of the handout papers (all 쓰기 and 읽기 types), grading, ⚐ flags export.
2. Listening (after the owner's scan), on listen_practice audio.
3. Word box and dialog choice built from book sentences; error spotting from irregular classes.
4. Combining, reading O/X from book passages; missed units handed to fc2 for review.

## Open questions
- Which validator rules encode real exam traps (dialog-choice distractors)? List them before building that builder.
- Does every ingested chapter keep usable speaker/order data in `ref` (the grammar book and teacher slides may not be dialogs)?
