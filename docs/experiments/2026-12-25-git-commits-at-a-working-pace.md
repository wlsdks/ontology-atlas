---
title: 18,766 Git commits from parallel worktrees at a working pace left no damage we could see
doc_type: experiment
status: historical
area: harness
id: 2026-12-25-git-commits-at-a-working-pace
date: 2026-12-25
subjects:
  - Git automatic maintenance
  - parallel worktrees
method: trial
metrics:
  runs_default: 3
  runs_damaged_default: 1
  runs_not_detached: 4
  runs_damaged_not_detached: 0
  commits_ordinary: 14956
  commits_slow: 3810
  commits_setting: 14857
  repacks_ordinary: 734
  repacks_slow: 178
  repacks_setting: 428
  repacks_overlapped_ordinary: 315
  repacks_overlapped_slow: 54
  repacks_overlapped_setting: 0
verdict: rejected
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 15
  load_avg_1m_max: 27
  concurrent_agent_sessions: none
  worktrees: 30
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: none
  pnpm: none
  rustc: none
  models: none
  ci_runner: none
  base_commit: "2cabae46c8c1f88ef4a70e8fb9e8ac72427958a2"
links:
  - https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.54.0.adoc
  - https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.55.0.adoc
---

# 18,766 Git commits from parallel worktrees at a working pace left no damage we could see

## In short

Worktrees let several people or agents work in one Git® repository at once. An earlier trial of ours had damaged
repositories that way with Git 2.54.0, at a pace nobody works at. This time ten worktrees committed at a working pace,
to see whether it happens then too. We saw no damage in 18,766 commits with default settings, made in two copies of
our repository over about 3.9 hours. The same script without pauses damaged a small repository.

So we build no protection into our app. Not having seen damage does not mean that it cannot happen: each setup ran
once, on one Mac.

## Why we asked

People who use our desktop app, Ontology Atlas, run several coding agents at once, each in a worktree of its own. All
worktrees of a repository share one store of objects.

In the [earlier trial](2026-12-25-git-maintenance-and-many-worktrees.md), ten worktrees committed as fast as they
could, and 8 of 10 test repositories were damaged. A likely cause was the automatic maintenance of Git, which
**repacks** the store now and then: it gathers objects into larger files.

A maintainer set the rule before this run. If we saw damage at a working pace, Atlas would offer a setting that
protects the repository. If not, we would build nothing.

## How we tested

We made three copies of this repository, each with ten worktrees. In each worktree a script stood in for an agent. It
waited, added a line to three small files, committed, and fetched after every third commit. The three copies ran at
the same time, once each:

- default settings, with a mean wait of 8 seconds
- default settings, with a mean wait of 30 seconds
- `maintenance.autoDetach=false`, with a mean wait of 8 seconds. This setting keeps the maintenance out of the
  background

Every 10 minutes we stopped the scripts, waited until no process used the copy, and ran
`git fsck --connectivity-only`. A missing or invalid object counted as damage if a full `git fsck` reported it too.

We also counted repacks. One **overlapped** if another began before it had ended, since that is when we expected harm.
The run went on until the first copy had passed 300 overlaps.

Before that, we ran the same script without any wait for 40 seconds at a time on a small repository of 200 files, to
see whether the check notices damage. We had written the plan before any run.

**Environment.** Git 2.54.0 (Apple Git-157) on a Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, which
was shared with other work. The run lasted from 15:01 to 18:54 KST on 2026-12-25. Each copy held 15,662 files and
23,567 commits. We read the load only when the scripts stood still: 15 before the run and 27 at most.

## What we found

None of the three copies showed damage, although repacks overlapped in two of them. Each row is one copy, and the last
column counts the damage that the checks found:

| Setting | Mean wait | Commits | Failed commits | Repacks | Overlapped | Damage |
|---|---|---|---|---|---|---|
| Default | 8 s | 14,956 | 0 | 734 | 315 | 0 |
| Default | 30 s | 3,810 | 0 | 178 | 54 | 0 |
| `maintenance.autoDetach=false` | 8 s | 14,857 | 0 | 428 | 0 | 0 |

All 62 checks were clean. Afterwards a full `git fsck` found nothing wrong in any copy, and the branches of each held
exactly the commits we had counted. The first copy took about 71 commits a minute while its scripts ran, and the
second about 19.

### Without pauses, the check did find damage

The small repository with default settings was damaged at the first try. A full `git fsck` printed 58 bad lines, and
Git refused new commits with `bad tree object HEAD`. So our check can see damage.

With `maintenance.autoDetach=false`, we ran three such repositories without pauses. They took 15,642 commits and 265
repacks, of which 37 overlapped, and none was damaged. One commit failed, because the `git add` before it could not
create a temporary file. We do not know why.

### What we cannot explain

We do not know why the overlaps did no visible harm. The release notes of Git say that 2.54.0 made geometric repacking
the default, and that 2.55.0 corrected background maintenance that did not use its lock file. Some maintenance did
give up in our run: in the last 10 minutes of the first copy, 5 of 46 repacks stopped because another process held a
lock file. We had not kept the earlier traces.

The scripts also stood still twice. In the stretch that ended about 18:42, all three copies stopped for 12 to 14
minutes. One commit in the third took 922 seconds, which is longer than the stop. When it began was not recorded.
Around 17:26, the two faster copies made 258 and 276 commits instead of about 740, and the slow one ran 6 minutes
over. The system log shows no sleep that day.

## What we changed

Following the rule, we built nothing. Atlas will not show a notice about this version of Git.

Separately, a maintainer set `maintenance.autoDetach=false` in this repository on this Mac.
`git config --unset maintenance.autoDetach` undoes it.

## What this does not show

- Damage may still be possible. With no damage in 315 overlaps, the true rate could still be as high as about 1 in 100
  for each overlap (upper limit at 95% confidence, by the rule of three). That treats the overlaps as independent.
- This was one Mac, one version of Git, one repository and one afternoon, with one run for each setup.
- We did not measure how often real agents commit. We believe that one commit every 8 seconds from each agent is
  faster than real work.
- The commits were three added lines, without an agent, a hook or a push.
- Nothing was damaged without the protective setting, so the run does not show that it helps here.
- Pace alone may not explain the damaged small repository. It was also far smaller.

The result holds for this version and this pace. Ask again if anyone reports a missing object with Git 2.54.x, or if
one repository takes commits faster than about 71 a minute.

## Details

To repeat the run:

1. Clone with `--bare --no-hardlinks`. Add ten worktrees, each on its own branch, and check out one folder in each
   (`git sparse-checkout`).
2. Set `GIT_CONFIG_GLOBAL=/dev/null`, and set `GIT_TRACE2_EVENT` to a folder for the scripts.
3. Run this loop in each worktree:

   ```python
   while time.time() < round_end:                    # checked again after the sleep
       time.sleep(random.uniform(0.4, 1.6) * gap)    # gap: 8 s or 30 s; 0 without pauses
       append_one_line_to_three_small_files()
       git("add", "-A", "--sparse"); git("commit", "-qm", message)
       if n % 3 == 0: git("fetch", "-q", "origin")
   ```

4. Every 10 minutes stop the loops, wait until no process names the clone, and check it as above.
5. In the traces, count the `git maintenance` processes that started a repack, and those that overlapped.

## Sources

None of the files is public.

- `ordinary.txt` (default, 8 s), `slow.txt` (default, 30 s), `setting.txt` and `control-setting.txt` (the setting,
  with and without pauses): one line for each stretch of 10 minutes or 40 seconds.
- `protocol.md`, the plan, and `trial.py`, the script.
- The copies we kept, all read again for the first version of this post: the damaged small repository, whose line of
  output was not kept, the full `git fsck` and the counts of commits, and the traces of the last 10 minutes.
- The release notes of Git for [2.54.0](https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.54.0.adoc) and
  [2.55.0](https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.55.0.adoc).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
