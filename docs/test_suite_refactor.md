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
  **Reversed by the owner 2026-12-26:** parallel is implemented, with `--serial` kept (docs/architecture.md section 5).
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

## Proposal: skip suites whose inputs have not changed (2026-12-25, not built)
Status: on hold (owner, 2026-12-25) until the slow suites are faster and the gain is measured again. Nothing below exists in code.
Since then `data_tools` and `select` left the default run (slower checks datatools and select), so the figures below are too high.

**The rule.** A suite may be skipped only when we can show that this exact suite already passed with byte-identical inputs. Any
doubt means it runs. A wrong skip hides a bug; a needless run costs seconds.

### What it is worth
Serial default run on the owner's laptop: 92 s. Replayed on the last 60 commits, with the nine suites below allowed to skip: average
58 s, median 53 s; 15 commits need 30 s or less, and 25 (mostly chapter ingests) need 80 s or more. Nearly every suite reads
`data/data.js`, so data work gains almost nothing. (A first estimate of 46 s let every suite skip, including ones that cannot do so
safely.) Commits stand in for runs here; repeated runs during one task were not measured. Speeding up or moving the slow suites
first shrinks this gain, so measure again before building.

### Which suites may skip
Opt-in, by a new header tag `@skip-unchanged` (`test/suite_discovery.js`). No tag: the suite always runs.
- **Tagged (67 s of the 92):** fc2_ui, fc2_sim, golden_sentences, data_tools, generation_smoke, speech_test, spreadsheet_ui,
  study_text_gaps, collocation.
- **Always run (the other 31 suites, 25 s):** cheap ones, and those whose inputs or side effects a file list does not capture:
  - lint: ESLint's own cache hides what it depends on. The trace saw 8 files read, though it lints the whole repo.
  - hangul_literals and schema_taxonomy: they also refresh tracked files; skipping them would leave those stale.
  - select (6 s): it compares `data/data.js` with git HEAD (`newUnitIds`), so its result can change when no file does. Moving that one
    check to its own suite would let the rest skip.
  - flags, code_hygiene, fc2_pages, browser_load, verified_originals: they check which files exist, or what git tracks.

### How a suite's inputs are known
Recorded while it runs, not listed by hand: a hand-written list goes stale silently. A small preload script (`node --require`,
inherited by child Node processes) records every repo file read, every folder listed and every path probed. A prototype of the read
and folder parts found every script and stylesheet of the fc2 and speech_test pages, including those jsdom loads.

The saved record ("pass record") holds:
- a hash of each file read, private `local/` files included (hashes only, never text);
- the names in each folder listed, so an added file counts as a change;
- each path that was looked for and missing, so creating it counts as a change;
- the suite file, its arguments, Node version, OS, `package-lock.json`, the installed-package list (`node_modules/.package-lock.json`),
  and the runner, discovery and recorder files;
- the environment variables that steer suites: `KONGBUHEY_TEST_SOURCE`, `GOLDEN_SEEDS`, `TRIAGE_*`.

Records live in `local/test_passes.json` (private, untracked). With `--repo` they go to the real repo, like `local/check_state.json`.
Windows and Linux runs keep separate records.

### When a pass is recorded
Only when all of these hold; otherwise the suite just runs again next time:
1. The suite exited 0 and reported assertions, by today's rules. `SKIPPED:` is not a pass.
2. No input changed while it ran (hash on first read, compared at the end). This covers edits made during a run.
3. It started no program except Node. Git, a shell or a network call is an input we cannot hash.
   This is what rules out `select` today.
4. The recorder worked in every child process. A missing trace means no record.

The old record is deleted before the suite starts, so a crash or Ctrl+C never leaves a stale pass. Files the suite creates and
removes itself (`data/_data_tools_test_tmp_*`) are not inputs.

### The build stamp
A green run rewrites the `?v=` values in each page's `index.html`, and `version.js`, after the suites finish. Compared as raw bytes,
fc2_ui and speech_test would look changed after every stamp and run once more for nothing. So for these files only, compare with
the stamp values blanked. The stamp itself stays covered by fc2_pages, which always runs.
The stamp still needs every suite green: each one either passed now or has a valid pass record.

### What still gets past it, and the backstops
Tracing cannot see the clock, random numbers or timing-dependent failures. A flaky suite that passed once would stay skipped.
- `node test.js --all`: the default run with no skipping. `--full` never skips either.
- A record expires after 7 days.
- `node test/<name>_test.js` always runs that suite.
- Deleting `local/test_passes.json` resets everything.
- An unreadable or old-format record file means run everything.

### What a run shows
Skips are never silent, and skipped assertions are not counted as run:

    apps and pages   11 suites    415 assertions  10.0s  (2 unchanged: fc2_ui, fc2_sim)
    PASS: 38 run, 2 unchanged since they passed (oldest 2 days ago) | builds ...

`-v` names the file that made each tagged suite run. Order, fail-fast and one suite at a time stay as they are.

### Rollout: prove it before trusting it
1. **Shadow.** Run every suite as today, but log what would have been skipped. If a suite fails when it would have been skipped, the
   design missed an input: fix that and restart the count.
2. **Test the skipper** in `test/flags_test.js` style, on a temp repo. Each of these must cause a run: a changed file, a new file in
   a listed folder, a probed file appearing, a changed argument or Node version, a failed or interrupted run, an edit during the
   run, a git call, an expired or damaged record.
3. **Switch on** after two weeks and at least 50 shadow runs with no misses. If any miss is found later, go back to shadow.

### Questions for the owner
1. **May a commit rely on skipped suites?** Suggested: yes after the shadow phase, since the inputs are identical. The stricter
   choice is `--all` before every commit, which limits the gain to runs between commits.
2. **Is a 7-day expiry right?** Shorter catches flaky suites sooner; longer saves more.
3. **Is it still worth building** once the slow suites are faster? Suggested: decide after those changes, from a fresh measurement.
