---
title: No Git damage seen in 18,766 commits from busy worktrees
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

# No Git damage seen in 18,766 commits from busy worktrees

## Question

Does Git® 2.54.0 damage a repository when ten worktrees commit at a working pace, not as fast as they can?
We saw no damage: 18,766 commits in two copies of this repository over about 3.9 hours, with default
settings. The same loop at full speed damaged a small repository. "Not seen" is not "cannot happen".

## Why it mattered

An [earlier trial](2026-12-25-git-maintenance-and-many-worktrees.md) damaged 8 of 10 scratch repositories at a
pace nobody works at. A maintainer set the rule before this run: damage at a working pace, and Atlas offers a
protective setting; no damage, and it builds nothing.

## Method

Each arm had its own bare clone of this repository with ten worktrees. Ten scripted loops stood in for agents:

```python
while time.time() < round_end:                    # checked again after the sleep
    time.sleep(random.uniform(0.4, 1.6) * gap)    # gap: 8 s or 30 s; 0 in the controls
    append_one_line_to_three_small_files()
    git("add", "-A", "--sparse"); git("commit", "-qm", message)
    if n % 3 == 0: git("fetch", "-q", "origin")
```

To repeat it:

1. Clone with `--bare --no-hardlinks`. Add ten worktrees, each on its own branch, checking out one folder
   (`git sparse-checkout`).
2. Set `GIT_CONFIG_GLOBAL=/dev/null`, and `GIT_TRACE2_EVENT` to a folder for the loops.
3. Every 10 minutes stop the loops, wait until no process names the clone, and run
   `git fsck --connectivity-only`. A missing or invalid object is damage if a full
   `git fsck` reports it too.
4. In the traces, count `git maintenance` processes that started a repack. One **overlapped** if another
   began before it ended.

The three arms ran together, once each, until `ordinary` passed 300 overlaps. The controls ran first, 40 seconds
each, on a repository of 200 small files. The plan was written before any run.

Environment: 2026-12-25, 15:01 to 18:54 KST; Git 2.54.0 (Apple Git-157); one Mac shared with other work; 15,662
files and 23,567 commits in the clone. Load was read only at round ends; the start value comes from the last
control.

## Results

| Arm | Setting | Mean wait | Commits | Failed | Repacks | Overlapped | Damage |
|---|---|---|---|---|---|---|---|
| `ordinary` | default | 8 s | 14,956 | 0 | 734 | 315 | 0 |
| `slow` | default | 30 s | 3,810 | 0 | 178 | 54 | 0 |
| `setting` | `maintenance.autoDetach=false` | 8 s | 14,857 | 0 | 428 | 0 | 0 |

- **No damage seen: shown for these runs.** All 62 checks were clean. A full `git fsck` afterwards exited 0 on
  each copy, and each copy's branches hold exactly the commits counted.
- **Pace.** `ordinary` made about 71 commits per minute of loop time, `slow` about 19.
- **The check can see damage: shown.** The default control was damaged in its first repository: 58 bad lines
  in a full `git fsck`, and commits refused with `bad tree object HEAD`.
- **The setting under flood.** Three control repositories, 15,642 commits, 265 repacks, 37 overlapped, none
  damaged. One commit failed because the `git add` before it could not create a temporary file; why is unknown.
- **Some maintenance gave up.** In the last `ordinary` round 5 of 46 repacks stopped because another process
  held a lock file. Earlier rounds' traces were not kept.
- **Why overlaps did no visible harm: unknown.** Git's release notes say 2.54.0 made geometric repacking the
  default, and 2.55.0 corrected background maintenance that did not use its lock file.

**Two standstills, unexplained.** In the round ending about 18:42 all arms stopped for 12 to 14 minutes; one
commit in `setting` took 922 seconds. Around 17:26 the two faster arms made 258 and 276 commits instead of about
740, and `slow` ran 6 minutes over. The system log shows no sleep that day.

## What we changed

By the plan, nothing is built: Atlas will not show a notice about this Git version. Separately, a maintainer
set `maintenance.autoDetach=false` in this repository on this Mac; `git config --unset maintenance.autoDetach`
undoes it.

## What it does not show

- **That damage cannot happen.** Zero in 315 overlaps still allows about 1 in 100 per overlap (95%, rule of
  three), and that treats overlaps as independent.
- **How often real agents commit.** We did not measure it. We believe one commit per agent every 8 seconds is
  faster than real work.
- **Real agent work.** Commits were three added lines, with no agent, hook or push.
- **That the setting helps here.** Nothing was damaged without it.
- **That pace alone explains the control.** Its repository was also far smaller.
- **Anything wider.** One Mac, one Git version, one repository, one afternoon, one run per arm.

The result holds for this version and pace. Ask again if anyone reports a missing object with Git 2.54.x, or if
one repository takes commits faster than about 71 a minute. To recheck, repeat the steps above.

## Sources

- `ordinary.txt`, `slow.txt`, `setting.txt`, `control-setting.txt`: one line per round.
- `protocol.md`, the plan; `trial.py`, the script.
- The kept copies: the default control (its output line was not kept), the full `git fsck` and commit counts,
  and the last round's traces, all read again for this post.
- Git's release notes, in `links`.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
