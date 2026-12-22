---
title: Our reviewer named 2 of 11 escaped defects
doc_type: experiment
status: historical
area: agents
id: 2026-12-23-what-reviews-find-in-changes-that-shipped-a-defect
date: 2026-12-23
subjects:
  - code-reviewer
  - review formation
  - finisher
method: trial
metrics:
  runs_per_arm: 1
  known_defects: 11
  known_defects_named_opus_high: 2
  known_defects_named_opus_high_new_brief: 2
  known_defects_named_sonnet_high: 1
  known_defects_named_sonnet_places: 3
  serious_findings_checked: 50
  serious_findings_true: 44
  serious_findings_false: 1
  serious_findings_undecided: 5
  serious_findings_still_on_main: 23
  random_changes: 8
  random_serious_findings_true: 6
  cost_usd: 131.79
  cost_usd_reviews: 110.12
  cost_usd_judges: 5.97
  cost_usd_checks: 15.70
  cost_usd_per_true_finding_random: 2.38
verdict: rejected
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
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; code-reviewer: opus high; code-reviewer: sonnet high; judge: opus medium; checker: opus medium"
  ci_runner: none
  base_commit: "eabbd7013492c52ec4a1729b9bf17d5814e54dc2"
links:
  - docs/experiments/2026-12-22-replay-of-four-real-fixes.md
  - 51798a50-bc06-4a3b-88ad-0e2199e1649a
---

# Our reviewer named 2 of 11 escaped defects

## Question

Does an agent review see the defects that really reach `main`, and what is it worth paying for? One Claude
Opus 5.6 review of each of ten such changes named 2 of 11 known defects, for $19.45. A checker
confirmed 25 serious defects in its reports. On eight ordinary changes a true serious defect
cost $2.38.

## Why it mattered

[Our replay of four fixes](2026-12-22-replay-of-four-real-fixes.md) counted what a reviewer reported, never
what it missed. Here the key is defects that shipped.

## Method

**Changes.** Of 751 serious mistakes fixed in 60 days, 33 traced to one commit: 1 to 30 days older, 60 to
1,500 added lines, source of at least 60% of the replaced lines. Eleven had only moved the fault. We took
the rest in hash order until we had ten changes (four Rust, six screen) with 11 defects: six lost or wrong
data, three blocked a person, two exposed something. By hand we left out three: a fault from a later
dependency, one visible only on a rendered screen, one harmless until a later caller. We also left out a
30-file refactor whose rule was older. The defects lived 5 to 29 days, median ~17.

**Reviewers.** Each got the tree at that commit, no other history, one prompt and the same tools (read,
search, shell, write; no `curl`, `gh` or `cargo`), and was not told of a defect. All ran at effort `high`, once
per change.

- One reviewer, our brief: Opus, and Claude Sonnet 5.6.
- One Opus reviewer, a new brief: list what the change must contain before opening it.
- Three places, our brief: separate reviewers for the person, for time and machines, and for whoever gains
  when it fails. Sonnet on all ten; Opus on the four with the weightiest defects, chosen before any score,
  plus a finisher that checks and joins the three reports.

**Scoring.** Two blind Opus judges had to agree that a finding named the known defect. An Opus checker then
joined all serious findings, without their authors, and compared them with the old change and `main`.

**Rules.** Each was written before its score; only the first was hashed (23:14 KST, 2026-12-22).

| Rule | Result |
|---|---|
| Opus names 3 or fewer of 11: replay scores are no evidence of quality | 2: met, against our earlier method |
| Sonnet within one of Opus: try it as second reader | 1 against 2: met; no trial recorded yet |
| New brief: two more, or as many for less | 2 each, $0.28 less: met only on paper |
| Sonnet places: two more, at most 1.3 times the cost | 3 against 2, at 1.21 times: not met |
| Four weightiest changes: judge Opus ways by true defects per dollar and share found | Split: new brief $0.57 each, places 17 of 19 |
| Ordinary changes: one true serious defect each, at most $3 per defect | 0.75 at $2.38: not met |

**Environment.** One Apple M5 Pro Mac, macOS 27.2.1, Claude Code 2.1.355, 2026-12-22 23:14 to 2026-12-23
00:57 KST, several reviews at once. `main` moved between checks.

## Results

Of 50 joined serious findings, 44 were true of the old change, 1 was false and 5 stayed undecided. When
checked, 23 were still on `main`: 21 of the 44 and 2 undecided. The checker called 13 of the 23 rare.

**Ten changes**

| Way | Known, of 11 | True, of 44 | Cost | Per true |
|---|---|---|---|---|
| Opus | 2 | 25 | $19.45 | $0.78 |
| Opus, new brief | 2 | 28 | $19.17 | $0.68 |
| Sonnet | 1 | 14 | $7.02 | $0.50 |
| Sonnet, three places | 3 | 25 | $23.52 | $0.94 |
| Both Opus reviews | 2 | 35 | $38.62 | $1.10 |
| Opus and Sonnet | 2 | 28 | $26.46 | $0.95 |

One Opus review cost $0.78 to $3.68, median $2.04. The two Opus reviews shared 18 true findings.

**The four weightiest changes**

| Way | Known, of 4 | True, of 19 | Undecided | Cost |
|---|---|---|---|---|
| Opus | 1 | 8 | 1 | $7.91 |
| Opus, new brief | 1 | 13 | 0 | $7.38 |
| Person | 2 | 13 | 2 | $7.83 |
| Whoever gains | 1 | 10 | 0 | $6.41 |
| Time and machines | 0 | 7 | 1 | $7.20 |
| Person and gains | 2 | 17 | 2 | $14.24 |
| All three | 2 | 17 | 3 | $21.44 |
| Finisher's report | 2 | 16 | 2 | $30.02 with the three |

**Eight ordinary changes**, drawn by hash from 483 commits of 14 to 21 December with at least 100 changed
product lines: 6 true serious defects in five changes, none false, 4 still on `main`, all rare. Reviews cost
$10.94, checks $3.33.

Everything cost about $131.79: reviews $110.12, judges $5.97, checks $15.70. The lead's own cost was not
measured.

## What we changed

- **No review for every slice.** Decision `51798a50`: one is also due when a change makes the app write,
  commit, delete or send something new.
- **Sonnet places are not our review.**
- **Three places stay.** We had proposed "person" and "gains". Another session's exam, on one other change,
  gave that pair 50.1 of 100 and all three 73.6 (post `2026-12-23-which-places-a-review-needs.md`).
- **The finisher adds to the three and replaces nothing.** Here it added no true defect and lost one. In that
  exam it added about 4 points and lost about 7: 70.7 alone, 77.9 with the three. So every due review keeps
  all findings; only a change that is hard to undo also gets a finisher, and the author sees what it left
  out. Count what a step adds and what it loses separately.
- **"High" has a definition** in the reviewer's brief: it loses or misstates a person's data, sends or
  exposes something without consent, or blocks them. Without one, a reviewer called a send before consent
  "medium".
- Repairs of the live findings were on branches, unmerged, at the time of writing.

Two mistakes to avoid. Counting only known defects made reviewers look alike: 2 and 2, but 25 and 28 true.
And a shell passed a list of ten changes as one argument, so an arm failed before any model ran.

## What it does not show

- **How common defects are.** The ten changes were picked because they held one.
- **Variance.** One run per way and change; small gaps may be noise.
- **All defects.** The key holds only what these reviews and we found.
- **A fair test of the pair.** We chose it after seeing the result.
- **An independent verdict.** Reviewers, judges and checker are one model family. The lead read the code of
  the first ten live findings and agreed. Builders then made a failing test for each of them and for the
  four of the sample; the one about Windows was not run on Windows. The 13 found last were still being
  repaired.
- **What a real defect costs**, so not whether $2.38 is cheap.

## Sources

The dated plan, key, reviews, judge and checker answers, transcripts and scripts are in the local run
archive. Counts and costs were recomputed from the raw answers. The exam's figures come from the other
session.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
