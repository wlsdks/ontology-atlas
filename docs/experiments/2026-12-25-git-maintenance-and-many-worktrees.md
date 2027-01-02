---
title: Ten worktrees committing without pause damaged a Git 2.54.0 repository in 8 of 10 runs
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

# Ten worktrees committing without pause damaged a Git 2.54.0 repository in 8 of 10 runs

## In short

We let ten worktrees of one Git® repository commit at the same time, to see whether committed work can get lost. In
our test repositories it could. With Git 2.54.0, which macOS supplies, and its default settings, 8 of 10 runs ended
with missing or invalid objects. With automatic maintenance turned off, none of 3 runs did.

The scripts committed far faster than anyone works, and we inferred the cause without proving it. We changed nothing
on this result alone. [A second trial the same day](2026-12-25-git-commits-at-a-working-pace.md) committed at a
working pace and saw no damage.

## Why we asked

A worktree is a second folder for the same repository, and all worktrees share one store of objects. The users of
Ontology Atlas, our desktop app, run several agents at once, each in a worktree of its own.

An agent first saw objects go missing while it was studying how Atlas should read many worktrees. The main session,
which is the agent that hands out the work, then repeated it.

## How we tested

Ten scripts, one for each worktree, edited a file, added it, committed it and asked for the status without a pause. At
times they fetched, pushed or made a branch. Beside them, one clone pushed, and two more scripts added and removed
worktrees. In the runs of the main session, this made 38 to 78 attempts to commit a second. That is the number of
attempts divided by the run time we had set.

Afterwards `git fsck --connectivity-only` looked for lost objects. We call a run **damaged** when it reported a
missing or invalid object.

We compared the default with settings that turn automatic maintenance off or change how it works, and with a newer
version of Git. The setups took turns in a fixed order, and each run had a new repository.

**Environment.** Git 2.54.0 and 2.98.0 on a Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, on
2026-12-25, shared with other work. The hardware and the system version were read afterwards. In the first agent's
runs the load was 10 to 45. For those of the main session it was not kept.

## What we found

Damage appeared only with Git 2.54.0 and its default settings. The last column counts the pack files left at the end.
A pack is a sign that maintenance had gathered objects into a larger file, which is called a repack. Geometric
repacking, the default strategy, joins the smallest packs and leaves as many of the larger ones alone as it can. The
`gc` strategy runs the command `git gc` instead:

| Git | Setting | Runs damaged | Packs left |
|---|---|---|---|
| 2.54.0 | default | 8 of 10 | 2 to 26, not recorded in three runs |
| 2.54.0 | `maintenance.auto=false` | 0 of 3 | not recorded |
| 2.54.0 | `maintenance.strategy=gc` | 0 of 3 | 0 |
| 2.54.0 | geometric repacking off | 0 of 3 | 0 |
| 2.54.0 | `maintenance.autoDetach=false` | 0 of 3 | 2 to 3 |
| 2.98.0 | default | 0 of 4 | 0 |
| 2.98.0 | made to repack | 0 of 3 | 3 to 5 |

In 7 of the 8 damaged runs, Git could no longer walk the history of at least one worktree, and of up to four.

The agent that first met the loss had runs of its own, which are not in the table. By default 6 of 9 were damaged.
With `maintenance.auto=false` none of 8 was, and with the `gc` strategy none of 3. At a calm pace with default
settings, none of 3 was damaged either.

### The clean runs do not all mean the same

With the `gc` strategy, or with geometric repacking off, no pack was made. No repack took place, so nothing was lost.
This does not show that `gc` is safe while it runs.

With `autoDetach=false`, maintenance did run, but not in the background. Packs were made, and nothing was lost.

Git 2.98.0 made no pack by default, so those four runs prove little. When we made it repack, it lost nothing in three
runs. In one of those runs 7 of 550 commits failed, and we did not look at why. How we made it repack was not recorded
in this post.

### We know a probable cause, without proof

We read the release notes of Git, not its source code. Those for 2.54.0 make geometric repacking the default. Those
for 2.55.0 say that maintenance had gone to the background without using the lock file that keeps two from running at
once, and that this is corrected. Those for 2.56.0 say that the threshold for geometric repacking was raised, because
it repacked too eagerly while others were writing.

So two repacks may have run at once. It fits that the loss ended with `autoDetach=false`. But we never caught two
repacks overlapping.

## What we changed

Nothing at the time. Whether Atlas should set any of this for agents was left as a separate decision. The
[second trial](2026-12-25-git-commits-at-a-working-pace.md) was made for it, and after that we built nothing.

## What this does not show

- The runs do not show a risk in ordinary work, since nobody commits at this pace. Our real repository was whole when
  we checked it with `git fsck`.
- Pace may not be all that matters. The calm script also used six worktrees and not ten.
- The rates are not firm. Each setup has three or four runs, and the default has ten.
- The two versions were not a fair match. The newer one made 3 to 5 packs, and the older one 2 to 26 by default.
- Background work may not have ended before we checked. The details are below.
- We do not know how much was lost. The logs count lines of `git fsck` output, not commits.
- This was one Mac.

The result holds for Git 2.54.0. To check it again, run the loops with the defaults of your version, confirm that packs
were made, and run `git fsck`. No damage in ten such runs would mean that it no longer holds.

## Details

The runs of the main session, one row for each batch:

| Git | Setting | Seconds | Damaged | Packs | Log |
|---|---|---|---|---|---|
| 2.54.0 | default | 14 | 2 of 3 | not recorded | `out.txt` |
| 2.54.0 | default | 12 | 3 of 3 | 2, 18, 26 | `tasks.txt` |
| 2.54.0 | default | 12 | 3 of 4 | 25, 9, 23, 18 | `versions.txt` |
| 2.54.0 | `maintenance.auto=false` | 14 | 0 of 3 | not recorded | `out.txt` |
| 2.54.0 | `maintenance.strategy=gc` | 12 | 0 of 3 | 0, 0, 0 | `tasks.txt` |
| 2.54.0 | geometric repacking off | 12 | 0 of 3 | 0, 0, 0 | `tasks.txt` |
| 2.54.0 | `maintenance.autoDetach=false` | 12 | 0 of 3 | 2, 2, 3 | `tasks.txt` |
| 2.98.0 | default | 12 | 0 of 4 | 0, 0, 0, 0 | `versions.txt` |
| 2.98.0 | made to repack | 10 | 0 of 3 | 3, 5, 3 | `new-packing.txt` |

Before the check, `tasks.py` and `versions.py` waited for the lock file of the maintenance and then 4 seconds. But the
release notes say that this version did not hold that lock in the background. In `out.txt`, the script waited for the
repository to be quiet and reached its limit of 25 seconds in all six runs. We did not look at why. Those six runs were
checked twice, and the two checks agreed.

## Sources

None of the files is public.

- `out.txt`, `tasks.txt`, `versions.txt` and `new-packing.txt`: the runs of the main session, made by `proof.py`,
  `tasks.py`, `versions.py` and `new.py`.
- `collide2.py`, `collide_env.py` and `calm.py`: the scripts that commit.
- `note.md`: the counts of the agent that first met the loss, its load, and the check of our real repository.
- The release notes of Git for [2.54.0](https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.54.0.adoc),
  [2.55.0](https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.55.0.adoc) and
  [2.56.0](https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.56.0.adoc). The manual of Git 2.54.0, for the
  two strategies.
- The [second trial](2026-12-25-git-commits-at-a-working-pace.md): its result and what followed.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Follow-up (2027-01-02): at a working pace a second trial saw no damage, and nothing was built. [newer post](2026-12-25-git-commits-at-a-working-pace.md).

Reworded (2027-01-02): the first version is in the repository's history.
