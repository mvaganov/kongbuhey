# Test-suite refactor: notes (done 2026-12-18)

Owner request 2026-12-09: tests should run just by being in `test/`. Steps 1-4 below are done (2026-12-18); see "Outcome" at the
end for the owner's answers and what differs from this plan. The sections before it describe the state before the refactor.
The risk is regressions in the test harness itself, which nothing else checks, so every step below has a before/after comparison.

## How it works today (2026-12-09)
- `test.js` (~720 lines) runs stages 0-8, fail-fast. Stages 0-5 are inline checks (lint, data, taxonomy, homonyms, generation
  smoke, passage gaps). Stages 6-8 run the `test/*_test.js` suites as child processes from three hand-written lists in
  `runSuiteStage()` calls: language engine (14 suites), apps and pages (9), repo tooling (3, plus 2 with `--full`). The stage
  names and what each checks live in `STAGES` and `printHelp()`.
- A suite passes when it exits 0, prints an assertion count `test/suite_summary.js` can read (five accepted formats: `TOTAL TESTS: N`,
  `TOTAL: N`, `RESULTS: x/N`, `N passed`, `[PASS]` lines) and does not print a non-zero `FAILED:` total.
- Some suites take mode arguments from the runner: `browser_load_test.js --static` (default run; jsdom only with `--full`),
  `fc2_sim_test.js --full`, and the generation bench (`tools/bench_generation.js --repo <dir>`, which lives in `tools/`, not `test/`).
- Separately, `tools/checks.js` defines the slower checks (sweep, browser, bench, cli, sim) with the files each watches; a changed
  watched file makes the check due and writes `]test_full.txt`. Three of them (browser, cli, sim) are suites in a different mode,
  so the same test is described in two places.
- `test/` also holds non-suite files: `suite_summary.js`, `golden_lib.js`, `golden_sentences.json`, `fc2_trace_golden.json`,
  `bench_baseline.json`, `hangul_literals_baseline.json`. Discovery must only take `*_test.js`.
- Suites that write files (to a temp dir or fixtures): `fc2_sim_test.js`, `fc2_trace_test.js`, `flags_test.js`,
  `golden_sentences_test.js`, `select_test.js`. Matters for running suites in parallel.

## What goes wrong with hand-written lists
- A new `*_test.js` that nobody registers never runs, silently. (All 27 are registered today; nothing enforces it.)
- Descriptions drift: until 2026-12-09 stage 6 was called "Semantic & Honorific Concord" while running fc2, flags and select.js
  suites, and `--help` claimed a 12-column schema and 2 study texts.

## Proposed design: discovery with a required stage tag
Each suite declares its stage in its header comment, and the runner globs `test/*_test.js`:

    /**
     * @stage engine            (engine | apps | tooling)
     * @order 40                (optional; default 50; ties sort by file name)
     * @args-default --static   (optional; mode arguments, today hard-coded in test.js)
     * @args-full               (optional)
     * @slow browser            (optional; names the tools/checks.js check this suite implements in --full)
     */

- A `*_test.js` without `@stage` fails Stage 0 (error, not a warning: CLAUDE.md "a check that only warns is not enforcement").
  A file that is deliberately manual says `@stage manual`.
- The bench stays in `tools/`; the tooling stage appends it with `--full` as today, or `test/bench_test.js` becomes a two-line wrapper.
- `tools/checks.js` reads `@slow` tags instead of repeating which suite a check runs; its `watch` lists stay there (they are about
  what triggers a check, not what it runs).

Alternatives considered:
- A manifest (`test/suites.json`): explicit and easy to diff, but adding a test still means editing a second file, which is the
  thing the owner wants gone. A Stage 0 check "every `*_test.js` is in the manifest" gets most of the safety for a fraction of the
  work; it is the cheap option if the full refactor keeps waiting.
- Stage from the file name (`fc2_*` -> apps): no tags to write, but names like `golden_sentences_test.js` or `flags_test.js` do not say
  their stage, and renaming files to fit is churn.

## Migration steps (each one keeps the run identical; the oracle is the PASS lines)
1. **Report only.** Add discovery next to the lists and print a diff (discovered vs registered, stage by stage). No behavior change.
2. **Tag every suite** (27 files, one comment block each) until the diff is empty, including order and args.
3. **Switch** the runner to discovery and delete the lists. Check: each stage prints the same suite count and the same assertion
   total as before on the same commit (save both outputs; `node test.js` and `node test.js --full`).
4. **Make the tag mandatory** (Stage 0 error for an untagged `*_test.js`), and point `tools/checks.js` at the `@slow` tags.
5. Optional, later: one shared tiny harness (`t(name, fn)` + a final `N passed` line) for new suites, so `suite_summary.js` can
   eventually accept one format. Existing suites keep their own output; no mass rewrite.
6. Optional, later: run suites of a stage in parallel (child processes already), reporting results in list order so fail-fast output
   stays deterministic. Stage 7 would gain most (fc2 sim ~22 s, fc2 UI ~13 s run back to back today). First audit the five suites
   that write files for shared paths.

## What must not change
- Fail-fast and the stage order (cheap static checks first; the suites last).
- The assertion-count contract (a suite that exits 0 without testing fails), and the `FAILED:` scan.
- `--repo`, `--only`, `--full` semantics, the `]test_full.txt` flag, the stamp running only after every stage passed, and the
  per-suite timing lines.

## Open questions for the owner (answered 2026-12-18)
- Tags in the file header (proposed) or a manifest with a completeness check (cheaper, less magic)?
  **Header tags.** Less overhead, more encapsulation: a suite describes itself.
- Is parallel execution wanted, given the logs then interleave unless buffered?
  **No.** Suites stay sequential and deterministic: parallel runs would raise the token cost of his workflows and risk build-time
  race conditions. Step 6 is dropped; do not add a parallel option.
- Should the bench move into `test/` as a wrapper so every suite is discoverable from one folder?
  **Yes, move it.** It is now `test/bench_test.js` (tagged `@slow bench`, `@full-only`); `tools/bench_generation.js` is a thin
  wrapper so `node tools/bench_generation.js --save` and older notes keep working.

## Outcome (2026-12-18)
- `test/suite_discovery.js` (library) finds every `test/*_test.js` and reads its header tags; its header lists them. `test.js` runs
  stages 6-8 from it and Stage 0 fails on any header error (and on a `tools/checks.js` check that no suite claims).
  `tools/checks.js` runs browser, bench, cli and sim as the suite tagged `@slow <check>`, with its `@args-full`.
- Tags beyond the proposal, needed to keep the run identical: `@name` (required; the name on failure and timing lines, as in the old
  lists), `@full-only` (cli_help and the bench ran only with `--full`), `@echo <heading>` (the bench's timing table is reprinted
  under the stage line) and the `{repo}` placeholder in args (the bench gets `--repo <real repo>`). `@args-full` does not inherit
  `@args-default`: each mode lists its own arguments.
- The header is the first `/** ... */` block and must start in the first 15 lines: `fc2_game_test.js` had no header, and its first
  block comment was a JSDoc on line 403.
- Same suites, order, args and counts on the same commit: default run stage 6/7/8 = 15 suites / 8,948, 12 / 584, 4 / 194; `--full`
  = 15 / 8,948, 12 / 621, 6 / 416. After the refactor stage 8 has 10 more assertions (the discovery rules, in `test/flags_test.js`).
- Step 5 done in the follow-up below: `test/harness.js`.

## Follow-up: stages 0-5 as suites (2026-12-18)
Owner: the whole suite should work the same way; the output may change if it gets clearer and cheaper in tokens.
- The inline checks of `runTests` became suites: `lint_test.js`, `code_hygiene_test.js` (particle/suffix foreign keys, magic ids in
  the analyzer, whitespace), `hangul_literals_test.js` (stage static); `data_integrity_test.js`, `schema_taxonomy_test.js`,
  `homonyms_test.js` (stage data); `generation_smoke_test.js` (`@slow sweep`, `--full` = every unit), `study_text_gaps_test.js`
  (stage generation). Same checks and messages; each now reports assertions (one per rule, not per row): 7 + 21 + 60 in the default run.
- `test.js` is a runner only (~240 lines, was ~730): discovery, stage order, fail-fast, stamp, due checks, flags, unfinished work.
  Stages are named, not numbered (`STAGES` in `test/suite_discovery.js`): static, data, generation, engine, apps, tooling.
- Gating needed no new tag: the run already stops at the first failing suite and stages run in order, so a static failure stops
  before the data stage. A header error stops the run before any suite.
- `test/harness.js`: `check(ok, msg, detail)` exits 1 at the first failure (printed to stdout, in order), `done()` prints
  `<name>: N passed, 0 failed`, `skip(reason)` prints `SKIPPED: <reason>` (accepted with 0 assertions; replaced the old `[ SKIP ]`
  stage line), `T.repo` and `T.source` (`node test.js <source>` reaches suites as `KONGBUHEY_TEST_SOURCE`).
- `tools/checks.js` lists no commands any more: every check (sweep included) is the suite tagged `@slow`. The lint warning count
  reaches unfinished_work.txt through `tools/expeditor.js recordLintWarnings` (called by lint_test.js), not through test.js.
- Output: one line per stage, a `PASS:` verdict, the failing suite's output only on failure. Nothing parsed the old text
  (expeditor, agent_log, exit_log, checks and flags take data, not output); the agent_log `tr` event's `st` now names the suite.
- Counts on the same tree: default engine / apps / tooling = 15 / 8,948, 12 / 584, 4 / 204 (as before); `--full` = 15 / 8,948,
  12 / 621, 6 / 426 (as before). Breaking lint stops the run in under a second with the error, the rerun command and the stages not run.
