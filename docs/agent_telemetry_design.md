# Agent telemetry: how agent sessions spend context, and how they turn out

Status 2026-12-10: stages 1 and 2 built; stages 3 and 4 proposed. Owner's goal: practice for a future "software factory" on a
low-stakes project, by measuring agent work and changing tools, docs and checks where the numbers point. This repo itself does
not need it; keep it small and repo-local, and move it to its own project if it grows beyond that (CLAUDE.md: "Experiment in a
small separate project").

## Principles
1. **Derive, don't duplicate.** Claude Code's transcripts already record every prompt, tool call (with inputs: files read and
   written, commands), tool result, error and the token use of every model call. The new log records only what a transcript
   cannot know: outcomes, task boundaries seen by hooks, test runs, commits, flags, CLI failures, and later the owner's verdict.
2. **Outcome from evidence, not self-report.** An agent's "done" is weak evidence. Signals, cheapest first: tests green at the end
   of the turn, flags left, the commit survives (no revert or follow-up fix within days), the owner's next message is not a
   correction, the owner's rating.
3. **Cost next to outcome, always.** Optimizing tokens alone rewards doing less (Goodhart). Every report pairs steps or context
   with a result; every table shows its sample size.
4. **Silent and safe.** Hooks print nothing (hook output enters the agent's context and is paid for on every later step), never
   fail, and stay fast. Everything lands in gitignored `local/` (transcripts can contain textbook text).

## Data sources and joins
| Source | Where | Key | Content |
|---|---|---|---|
| Transcripts | `~/.claude/projects/<repo path, non-alphanumerics as ->/<session>.jsonl` | session id, timestamp | prompts, tool calls, results, tokens per call, compaction |
| Event log (new) | `local/agent_log/YYYY-MM.tsv`, append-only | time, session id prefix | hook, test, commit, flag, CLI events |
| Derived sessions (new) | `local/agent_log/sessions/<sid8>.tsv`, regenerated | session id prefix | the transcript compressed to one line per prompt, step, tool call |
| Git | the repo | commit hash, time | commits (also logged as events by the post-commit hook) |
| Flag files | repo root, history lines inside | time | also logged as events by `tools/flags.js` |

Joins: by session id where an event knows it (hooks get it on stdin), else by time: an event belongs to the session whose
`ss`..last `te` window contains it. `test.js`, commits, flags and CLI failures run inside an agent's Bash call but cannot see
its session id, so they join by time.

## Format: one line per event, tab-separated
`<ISO time>\t<code>\t<session id, first 8 chars, or ->\t<key>=<value>\t...`
Short codes and keys (defined in `tools/agent_log.js` CODES, the single source; this table mirrors it):

| Code | Event | Written by | Keys |
|---|---|---|---|
| `ss` | session start | SessionStart hook | `src` startup/resume/clear/compact, `hd` git HEAD |
| `pr` | prompt submitted | UserPromptSubmit hook | `n` characters |
| `te` | turn end (agent stopped) | Stop hook | `hd` HEAD, `dt` changed files, `fl` flag files |
| `cp` | context compaction | PreCompact hook | `tg` auto/manual |
| `se` | session end | SessionEnd hook | `rs` reason |
| `tr` | test run | `test.js` | `ok` 1/0, `st` failed stage, `s` seconds, `md` default/full/only |
| `cm` | commit | git post-commit hook | `h` hash, `f` files, `ins`/`del` lines, `ag` 1 if co-authored by Claude, `m` subject |
| `fl` | flag file | `tools/flags.js` | `op` w/r (written/removed), `nm` name |
| `cx` | CLI exited non-zero | `tools/exit_log.js` | `t` tool, `c` code |
| `rt` | owner's verdict (stage 3) | `usage_report.js rate` | `v` good/rework/wrong, `why` |

Values have tabs and newlines replaced and are cut at 200 characters. Logging happens only where `<repo>/local/` exists (so test
fixtures in temp folders and fresh clones log nothing).

Derived session files (`usage_report.js export`) use the same line shape without the session column (the file name is the
session), a `# <session id> <title>` first line, and one-letter codes. Empty values are left out.

| Code | Record | Keys |
|---|---|---|
| `p` | prompt typed by the owner | `n` characters, `t` first 80 characters |
| `s` | model step (one API call; a response split over several transcript records counts once) | `in` uncached input, `rd` cache read, `wr` cache write, `out` output tokens; `md` model (`opus-5.5`), `ef` effort (`medium`), `rq` model asked for when another answered |
| `u` | tool use | `t` tool, `f` file (repo-relative), `c` first 120 characters of a shell command |
| `r` | tool result | `ok` 1/0 (0: error flag or non-zero exit), `ch` characters, `e` error line of a failure |
| `b` | background-task notice | none |
| `k` | compaction summary | none |

## Analyses (`tools/usage_report.js`)
Built (stage 1): weekly and per-session totals; `--turns` (per prompt: steps, context at start and end, tools, failures, files
written); `--files` (files read and edited most, across sessions: a sign that a doc or CLI is missing); `--context` (characters
tool results added to the context, by tool and by command: what bloats every later step); `--retries` (commands run again after
failing, and failing commands that repeat across sessions); `timeline` (event log merged with sessions, for cross-reference);
`export` (writes the derived session files); `--by-model` (totals per model/effort pair; `--sessions` and `--turns` show the pairs).
Proposed (stage 3, 4): `rate` verdicts; correction detection in the owner's next prompt; commit survival (reverted or re-fixed
within N days); before/after comparisons around changes to CLAUDE.md, docs and tools (git dates them); a ranked patterns report.

## Stages
1. **Analysis of what exists** (built): the `usage_report.js` views above, no new logging.
2. **Outcome events** (built): `.claude/hooks/agent_log_hook.js` (SessionStart, UserPromptSubmit, Stop, PreCompact, SessionEnd),
   `tools/githooks/post-commit`, and one line each in `test.js`, `tools/flags.js`, `tools/exit_log.js`.
3. **Verdicts and corrections** (proposed): `rate`, correction detection, commit survival.
4. **Patterns report** (proposed): rank findings (hot files, context hogs, repeated failures, cost by task kind) with sample sizes.

## Pitfalls
- Small samples: a handful of sessions proves nothing; reports print counts.
- Transcripts are Claude Code's internal format and may change; the parser skips what it does not know, and the derived files
  are regenerated from it, never edited.
- Sessions on other machines or in other tools are invisible here.
- Hooks run on every prompt and turn: keep them to a few git calls (Stop runs `git status`, ~50 ms on a local disk).
