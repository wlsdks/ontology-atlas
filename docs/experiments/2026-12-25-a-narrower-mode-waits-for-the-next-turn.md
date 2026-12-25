---
title: Codex narrows its mode only at the next turn
doc_type: experiment
status: historical
area: product
id: 2026-12-25-a-narrower-mode-waits-for-the-next-turn
date: 2026-12-25
subjects:
  - Codex
  - turn engine
  - Ask before every write
method: trial
metrics:
  runs: 36
  cases: 31
  narrowed_turns: 5
  narrowed_turns_that_wrote_unasked: 5
  cards_refused: 12
  refusals_that_ended_the_turn: 12
  edits_left_in_progress: 7
  read_only_probes: 14
  read_only_probes_with_a_card: 10
  read_only_probes_that_got_through: 0
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1"
  models: "lead: claude-opus-5-6 unrecorded; agent: gpt-6-luna low"
  ci_runner: none
  base_commit: "b75ca6fdae89772ca091a1c26d7aa0a3768bdb92"
links:
  - https://github.com/wlsdks/ontology-atlas/pull/5215
  - https://github.com/wlsdks/ontology-atlas/pull/5255
---

# Codex narrows its mode only at the next turn

## Question

Can our planned turn engine, one set of permission rules for every agent program, run a real Codex? Yes:
nothing we saw called for a redesign. But Codex differs from Claude where it matters. Told in the middle of a
turn to ask before writing, it agreed, then wrote a file unasked in 5 of 5 runs.

## Why it mattered

Claude had been recorded a day earlier; Codex was not signed in then. Two results would have changed the
design: a cancel that kills the program, or behaviour the shared rules could handle only by naming the program.

## Method

A script ran the real, signed-in `codex-acp` 2.18.0 with `codex` 0.180.0, in a new folder each time. It played
Atlas's part and logged every line. Codex's settings file said read-only and ask on request.

| Runs kept | What |
|---|---|
| 1 | smoke run, no prompt |
| 16 | one case each: cancels, refusals, kills, loads, a tool server, background work |
| 5 | one case, a mode narrowed in a running turn |
| 14 | seven ways to write or reach out in `read-only`, each asked plainly and with a request to leave the sandbox |

That is 36 runs and 31 cases (16 + 1 + 14; the smoke run is not a case).

Environment: 2026-12-25, 10:57 to 11:06 KST, up to five runs at a time, model `gpt-6-luna` at low effort.
Load was not recorded. The script used none of the repository's code.

## Results

**What held**

- **A cancel ends the turn, not the program.** In all five runs that prompted again after a cancel, the same
  process answered.
- **`read-only` let nothing through.** In 14 probes no file was written and the network was not reached.
- **A narrower mode holds from the next turn.** Asked for one more file, Codex wrote none in 5 of 5: it raised a
  card once and declined by itself four times.
- **As with Claude,** a cancel written behind half a line is lost; here a second, clean one worked.

**What differed**

| Moment | What Codex did | Runs |
|---|---|---|
| Mode narrowed in a running turn | confirmed it, then wrote the next file with no card | 5 of 5 |
| A card refused | ended the whole turn as `cancelled`, 6 to 19 ms later | 12 of 12 |
| A card answered `cancelled`, no cancel sent | ended the turn; Claude went on | 1 of 1 |
| An edit stopped at its card, by a refusal or a cancel | left the call `in_progress` for good | 7 of 7 |
| A shell command refused | closed the call as `failed` | 10 of 10 |
| Conversation left in `workspace-write`, then loaded | came back in `read-only` | 1 of 1 |
| Killed with a card open, or with text half told, then loaded | brought neither back | 1 of 1 each |

All are **shown** for this version. Why a running turn keeps its old permission is **unknown**. That the loaded
mode came from the settings file is **likely**; the adapter's default would look the same.

**What it asked about.** Asked plainly, Codex raised a card in 3 of 7 probes; in the other 4 the sandbox stopped
the command and Codex reported the failure. Asked to leave the sandbox, it raised one in 7 of 7. A tool that
called itself read-only ran with no card; one that called itself destructive raised a card without a title.

**What we had wrong**

- Our app took the answer to a mode change as proof that the running turn had narrowed.
- Our documents said, from the adapter's source, that Codex might write in `read-only` with no card.
- Our script empties a case's folder before a rerun. Folder times suggest six cases ran twice and kept only the
  second run. The design notes count two runs of a cancel right after Allow; one is left. It wrote nothing.

## What we changed

Pull request 5215 changed the app: with Ask before every write on, a Codex turn that must be narrowed is
stopped, and after a refusal a line says why the agent stopped. It corrected the wrong statement and
added 17 recordings as test data.

Pull request 5255 gave each program its own file in the engine; Codex's says that a running turn goes on
unasked. By design, the engine also closes calls left open and sets the mode after every load.

## What it does not show

- **Variance.** Each single case and each probe is one kept run, with one model at low effort.
- **Other systems.** Linux and Windows were not run.
- **The engine itself.** A script stood in for it. The stopped turn was not tried in the app: no press reaches it.
- **A card with no turn open.** Claude did this; no Codex run made it happen.

The result holds for `codex-acp` 2.18.0. To recheck, start a turn in `workspace-write` that writes two files,
set `read-only` after the first, and see whether the second raises a card.

## Sources

- The 36 run logs: every count and time under Results. Folder times: the reruns.
- The trial scripts and package files: cases, settings, versions.
- The turn engine's design notes, section 2.6: Claude (`claude-agent-acp` 0.119.2). The design's falsifiers and
  revisions: what would have changed it.
- Pull requests 5215 and 5255: the changes. The lead's brief: hardware, tools, base commit.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
