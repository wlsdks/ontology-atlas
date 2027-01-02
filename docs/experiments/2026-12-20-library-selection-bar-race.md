---
title: A closing toolbar could remove the next one; 24 reruns under load never showed it again
doc_type: experiment
status: historical
area: product
id: 2026-12-20-library-selection-bar-race
date: 2026-12-20
subjects:
  - wiki selection bar
  - integration:pr
method: incident
metrics:
  failures_seen: 1
  repro_attempts_loaded: 24
  repro_failures: 0
  fix_lines_added: 3
  fix_lines_removed: 2
verdict: fixed
links:
  - commit 741e0d2110
  - docs/experiments/2026-12-20-verification-contention-on-one-mac.md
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
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded"
  ci_runner: none
  base_commit: "06010a369e2c4a7b825d2ed7577725fc0be5aa88"
---

# A closing toolbar could remove the next one; 24 reruns under load never showed it again

## In short

When somebody selects text in our app, a small toolbar should appear. In one test run it did not, and the page
stayed dimmed without it. We repeated the scenario 24 times on a busy machine and never saw this again, so we looked
for the cause in the code. A toolbar that finished closing could erase the position of the one that had just
replaced it.

We removed the line that did this. The explanation fits the failure, but it comes from reading. No test has shown
the fault or proves that it is gone.

## Why we asked

When somebody selects text in the wiki of our desktop app, Ontology Atlas, the page dims and a toolbar offers to ask
a question about the selection. If the toolbar is missing, the page stays dimmed and the person sees no way to go
on.

The failure came up in a run of all our checks, on a machine that other sessions were using at the same time. It was
the only failed step of 36.

## How we tested

We repeated the failing scenario 24 times while the machine was under load. None of these runs failed. We then read
the code for the order in which one toolbar closes and the next one opens.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1, at commit 06010a369e. The main session
ran on Opus. The load of the machine was not recorded.

## What we found

The likely cause is a race between two toolbars. This is the order of events that leads to the empty page:

| Order | What happens |
|---|---|
| First | A toolbar stands beside some selected text and closes. Its last step is still waiting to run |
| Then | The person selects other text, and the new toolbar gets its position |
| Last | The last step of the old toolbar runs and erases the position. Both toolbars share one place to keep it |
| What comes out | The page is dimmed, and there is no toolbar |
| What should come out | The page is dimmed, and the new toolbar stands beside the text |

The old toolbar had no need to erase anything. Each selection measured its own position anyway.

We believe that the load of the machine made this order of events possible. We did not measure that.

## What we changed

We took out the line with which a closing toolbar erased the position (741e0d2110). The change touches one file,
with 2 lines removed and a comment of 3 lines added that says why.

We did not add a test that would fail without the fix.

## What this does not show

The cause comes from reading the code. Since 24 runs did not bring the fault back, they do not prove the fix either:
the old code might have passed them as well.

We saw the fault once, on one machine, and do not know how busy the machine was then.

## Details

The run that failed was the seventh run of all checks while we joined several branches. It took 11 min 12 s, and 35
of 36 steps passed. The fix was committed on 20 December 2026 at 16:48:39 (+09:00).

## Sources

- Commit 741e0d2110: the fix, and the cause as its message gives it.
- The log of the failed run, and the main session's notes on the 24 reruns. They are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
