---
title: Does Git's automatic maintenance lose commits when many worktrees write at once?
doc_type: experiment
status: historical
area: harness
id: 2026-12-25-git-maintenance-and-many-worktrees
date: 2026-12-25
subjects:
  - Git automatic maintenance
  - parallel worktrees
method: trial
metrics:
  runs_default: 10
  runs_damaged_default: 8
  runs_maintenance_off: 3
  runs_damaged_maintenance_off: 0
  runs_strategy_gc: 3
  runs_damaged_strategy_gc: 0
  runs_geometric_off: 3
  runs_damaged_geometric_off: 0
  runs_not_detached: 3
  runs_damaged_not_detached: 0
  runs_newer_git_default: 4
  runs_damaged_newer_git_default: 0
  runs_newer_git_made_to_pack: 3
  runs_damaged_newer_git_made_to_pack: 0
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: 10
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: none
  pnpm: none
  rustc: none
  models: "lead: claude-opus-5-6 unrecorded; designer: unrecorded unrecorded"
  ci_runner: none
  base_commit: none
links:
  - https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.54.0.adoc
  - https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.55.0.adoc
  - https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.56.0.adoc
---

# Does Git's automatic maintenance lose commits when many worktrees write at once?

## Question

Can Git® lose committed work when ten worktrees of one repository commit at the same time? In our scratch
repository, with the Git 2.54.0 that macOS supplies and its default settings, yes: 8 of the lead's 10 runs
ended with missing or invalid objects. With maintenance off, 0 of 3 did. The pace was far harsher than real
work, and the cause is inferred, not proved.

## Why it mattered

Atlas users run several agents at once, each in its own worktree. Worktrees share one object store. An agent,
called the designer here, met the loss while studying how to read worktrees; the lead repeated it.

## Method

Ten loops, one per worktree, each edit a file, add, commit and ask for status without pausing, and at times
fetch, push or make a branch. Beside them, one clone pushes and two loops add and remove worktrees
(`collide2.py`). In the lead's runs that made 38 to 78 commit attempts a second: attempts divided by the set
run time.

Afterwards `git fsck --connectivity-only` looks for lost objects, twice in `out.txt` and once elsewhere. A run
is **damaged** when it reports a missing or invalid object.

The lead's arms took turns in a fixed order, each run in a new repository.

Environment: 2026-12-25, one Mac shared with other work. The designer's load was 10 to 45 (`note.md`); the
lead's was not kept. Hardware and system versions were read afterwards.

## Results

**The lead's runs.** "Packs" is the number of pack files left, a sign that a repack ran.

| Git | Setting | Seconds | Damaged | Packs | Log |
|---|---|---|---|---|---|
| 2.54.0 | default | 14 | 2 of 3 | not recorded | `out.txt` |
| 2.54.0 | default | 12 | 3 of 3 | 2, 18, 26 | `tasks.txt` |
| 2.54.0 | default | 12 | 3 of 4 | 25, 9, 23, 18 | `versions.txt` |
| 2.54.0 | `maintenance.auto=false` | 14 | 0 of 3 | not recorded | `out.txt` |
| 2.54.0 | `maintenance.strategy=gc` | 12 | 0 of 3 | 0, 0, 0 | `tasks.txt` |
| 2.54.0 | geometric repack off | 12 | 0 of 3 | 0, 0, 0 | `tasks.txt` |
| 2.54.0 | `maintenance.autoDetach=false` | 12 | 0 of 3 | 2, 2, 3 | `tasks.txt` |
| 2.98.0 | default | 12 | 0 of 4 | 0, 0, 0, 0 | `versions.txt` |
| 2.98.0 | made to pack | 10 | 0 of 3 | 3, 5, 3 | `new-packing.txt` |

In 7 of the 8 damaged runs, Git could no longer walk the history of at least one worktree, and of up to four.

**The designer's runs**, not added to ours: 6 of 9 damaged by default, 0 of 8 with
`maintenance.auto=false`, 0 of 3 with the `gc` strategy, and 0 of 3 by default at a calm pace (`note.md`).

**What the clean runs mean.**

- With `gc`, or with geometric repack off, no pack was made. No repack happened, so nothing was lost. This
  does not show that `gc` is safe while it runs.
- With `autoDetach=false`, maintenance ran, but not in the background. Packs were made and nothing was lost.
- Git 2.98.0 made no pack by default, so those four runs prove little. Made to pack, it lost nothing in three
  runs. In one of them 7 of 550 commits failed; why was not looked at.

**Cause: likely, not shown.** We read Git's published release notes, not its source. Those for 2.54.0 make
geometric repacking the default. Those for 2.55.0 say that maintenance going to the background had not used
the lock file that keeps two from running at once, and that this is corrected. Those for 2.56.0 say that the
threshold for geometric repacking was raised, because it repacked too eagerly during concurrent writes. That
`autoDetach=false` ended the loss fits this. We did not catch two repacks overlapping.

## What we changed

Nothing yet; whether Atlas should set any of this for agents is a separate decision.

## What it does not show

- **Risk in ordinary work.** Nobody commits at this pace. The real repository was whole when checked with
  `git fsck` (`note.md`).
- **That pace alone matters.** The calm script also used six worktrees, not ten.
- **Firm rates.** Each arm has three or four runs, ten for the default.
- **A fair match of versions.** The newer Git made 3 to 5 packs, the older 2 to 26 by default.
- **That the background work had ended.** `tasks.py` and `versions.py` waited for the lock file, then 4
  seconds, yet the notes say this version did not hold that lock in the background. In `out.txt` the wait for
  quiet reached its 25 second limit in all six runs, for a reason not looked at; there two checks agreed.
- **How much was lost.** The logs count lines of `git fsck` output, not commits.
- **Other systems.** One Mac.

The result holds for Git 2.54.0. To recheck, run the loops with your version's defaults, confirm that packs were
made, then run `git fsck`: no damage in ten such runs would mean it no longer holds.

## Sources

- `out.txt`, `tasks.txt`, `versions.txt`, `new-packing.txt`: the lead's runs, made by `proof.py`, `tasks.py`,
  `versions.py` and `new.py`.
- `collide2.py`, `collide_env.py`, `calm.py`: the loops.
- `note.md`: the designer's counts, the load and the check of the real repository.
- Git's release notes for 2.54.0, 2.55.0 and 2.56.0, in `links`.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
