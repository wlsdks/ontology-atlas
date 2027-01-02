---
title: An AI review of ten changes named 2 of the 11 defects that had got past us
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

# An AI review of ten changes named 2 of the 11 defects that had got past us

## In short

We wanted to know whether a code review by an AI agent sees the defects that really reach our main branch, and what it
is worth. We took ten old changes that had let 11 serious defects through, and Claude Opus 5.6 reviewed each one once.
It named 2 of the 11, for $19.45. But another agent confirmed 25 serious defects in its reports. On eight ordinary
changes, finding one real serious defect cost $2.38, checks included.

We still do not review every change. A review is now also required when a change makes the app write, commit, delete or
send something new. Each way of reviewing ran once per change, so small gaps between them may be noise.

## Why we asked

Our desktop app, Ontology Atlas, is written by AI agents, and agents review its changes too. In [an earlier
test](2026-12-22-replay-of-four-real-fixes.md) we had counted what a reviewer reported, and never what it missed. To
count that, one has to know the defects beforehand. We knew some: those that had got past us and were repaired later.

## How we tested

**The changes.** In 60 days we had repaired 751 serious mistakes, and 33 of them could be traced to one earlier commit
by fixed rules (under "Details"). In eleven of the 33, that commit had only moved the fault. We put the rest in the
order of a hash of each, so that the order was not our choice, and took changes until we had ten, with 11 defects. We
left out four by hand, for reasons given under "Details". Six of the defects lost data or made it wrong, three blocked
a person, and two exposed something. They had lived 5 to 29 days, about 17 in the median.

**The reviewers.** Each got the code as it stood at that commit, without other history, and was not told that there was a
defect. All had the same task and tools and ran at effort `high`. We compared these ways:

- one reviewer with our usual instructions, on Claude Opus 5.6 and on Claude Sonnet 5.6;
- one Opus reviewer with new instructions, which ask it to list what the change must contain before it opens the change;
- three reviewers, each with its own viewpoint: the person, time and machines, and whoever gains when the change fails.
  Sonnet did this on all ten changes. Opus did it on the four with the weightiest defects, which we chose before we saw
  any score. There a fourth Opus reviewer also checked and joined the three reports.

**The scoring.** Two Opus judges, who did not know which report was whose, had to agree that a finding named the known
defect. Then an Opus agent took all serious findings, without the names of their authors, joined the same ones, and
checked each against the old change and against `main`.

We wrote a rule for each comparison before we saw its score. Only for the first did we also store a hash of the text,
so that a later change would show. That one said: if Opus names 3 or fewer of the 11, the scores of our earlier test
are no evidence of quality.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355, from 2026-12-22 23:14 to 2026-12-23
00:57 KST, with several reviews at once. `main` changed between the checks.

## What we found

Opus named 2 of the 11, so our first rule spoke against our own earlier method. No way of reviewing named more than 3.
The table also counts the true serious findings. Those are the ones that the checking agent confirmed in the old
change, 44 in all after the same ones were joined. The cost is for all ten changes:

| Way, on ten changes | Known defects named, of 11 | True serious findings, of 44 | Cost | Cost of a true one |
|---|---|---|---|---|
| Opus | 2 | 25 | $19.45 | $0.78 |
| Opus, new instructions | 2 | 28 | $19.17 | $0.68 |
| Sonnet | 1 | 14 | $7.02 | $0.50 |
| Sonnet, three viewpoints | 3 | 25 | $23.52 | $0.94 |
| Both Opus reviews together | 2 | 35 | $38.62 | $1.10 |
| Opus and Sonnet together | 2 | 28 | $26.46 | $0.95 |

The reviews did find real defects that we had not known. After joining, all ways together had reported 50 serious
findings. Of these, 44 were true of the old change, 1 was false and 5 stayed undecided. When we checked, 23 of the 50
were still on `main`: 21 of the true ones and 2 of the undecided. The checking agent called 13 of the 23 rare.

Counting only the known defects would have made the two Opus reviewers look alike, with 2 each. They had 25 and 28 true
findings, and shared only 18 of them.

### Three viewpoints on the four weightiest changes

Here the reviewer that looked from the side of the person, and the one that looked for whoever gains, together had
every true finding that all three had. On these four changes there were 4 known defects and 19 true findings:

| Way, on four changes | Known defects named, of 4 | True, of 19 | Undecided | Cost |
|---|---|---|---|---|
| Opus | 1 | 8 | 1 | $7.91 |
| Opus, new instructions | 1 | 13 | 0 | $7.38 |
| Person | 2 | 13 | 2 | $7.83 |
| Whoever gains | 1 | 10 | 0 | $6.41 |
| Time and machines | 0 | 7 | 1 | $7.20 |
| Person and whoever gains | 2 | 17 | 2 | $14.24 |
| All three | 2 | 17 | 3 | $21.44 |
| Report of the fourth reviewer | 2 | 16 | 2 | $30.02 with the three |

The fourth reviewer added no true defect here and lost one.

### Eight ordinary changes

We also drew eight changes by hash from 483 commits of 14 to 21 December with at least 100 changed lines of product code.
In five of them the review found 6 true serious defects, and none of its serious findings was false. Four of the defects
were still on `main`, all rare. The reviews cost $10.94 and the checks $3.33, which is $2.38 for each true defect.

Our mark was one true serious defect for each change, at no more than $3. The price was met and the number was not: it
came to 0.75 a change.

## What we changed

- We do not review every part of our work. Decision `51798a50` makes a review due in one more case: when a change makes
  the app write, commit, delete or send something new.
- We do not use Sonnet with three viewpoints as our review.
- We keep three viewpoints. We had proposed to keep two, the person and whoever gains. But [a test of another change by a
  parallel session](2026-12-23-which-places-a-review-needs.md) gave that pair 50.1 of 100 and all three 73.6.
- The fourth reviewer adds to the three reports and replaces none of them. In that other test it added about 4 points
  and lost about 7: its report alone had 70.7, and together with the three 77.9. So every required review keeps all
  findings. Only a change that is hard to undo also gets a fourth reviewer, and the author sees what it left out.
- The reviewer's instructions now say what "high" means: the fault loses or misstates a person's data, sends or exposes
  something without consent, or blocks the person. Without that, one reviewer had called it "medium" when something was
  sent before consent.
- Repairs of the defects that were still live stood on branches, not merged, when we wrote this.

## What this does not show

- How common defects are. We picked the ten changes because each held one.
- How much the results vary. Each way ran once per change.
- All defects. We know only those that these reviews and we ourselves found.
- A fair test of the two viewpoints, because we chose the pair after we had seen the result.
- An independent verdict. Reviewers, judges and the checking agent are one model family. The main session, which ran
  the test, read the code of the first ten live findings and agreed. Coding agents then wrote a failing test for each
  of these and for the four from the ordinary changes. The one about Windows was not run on Windows. The other 13 of
  the 23 that were still on `main` were being repaired when we wrote this.
- What a real defect costs, and so whether $2.38 is cheap.

## Details

**How a mistake was traced to a commit.** The commit had to be 1 to 30 days older than the repair, have 60 to 1,500 added
lines, and be the source of at least 60% of the lines that the repair replaced. Of the ten changes, four were in Rust and
six in the screens. By hand we left out a fault from a later dependency, one that shows only on a drawn screen, one that
did no harm until a later caller came, and a rewrite of 30 files whose rule was older.

**Tools.** The reviewers could read, search, run a shell and write, without `curl`, `gh` or `cargo`.

**All rules and how they came out.** Each was written before its score. Only the first was also fixed by a hash, at 23:14
KST on 2026-12-22.

| Rule | Result |
|---|---|
| If Opus names 3 or fewer of 11, scores of the earlier test are no evidence of quality | It named 2. Met, against our earlier method |
| If Sonnet comes within one of Opus, try it as a second reader | 1 against 2. Met, and no trial is recorded yet |
| The new instructions have to name two more, or as many for less money | 2 each, for $0.28 less. Met only on paper |
| Sonnet with three viewpoints has to name two more, at no more than 1.3 times the cost | 3 against 2, at 1.21 times. Not met |
| On the four weightiest changes, judge the ways with Opus by true defects for the money and by the share they found | Split. The new instructions paid $0.57 for each, and three viewpoints found 17 of 19 |
| On ordinary changes, one true serious defect each, at no more than $3 | 0.75 each, at $2.38. Not met |

**Cost.** Everything cost about $131.79: $110.12 for the reviews, $5.97 for the judges and $15.70 for the checks. The cost
of the main session was not measured. One Opus review cost $0.78 to $3.68, with a median of $2.04.

**A failed start.** A shell passed our list of ten changes as one argument, so one of the ways failed before any model
ran.

## Sources

- The dated plan, the list of known defects, the reviews, the answers of the judges and of the checking agent, the
  transcripts and the scripts. They are in our local archive of runs, which is not public. We computed counts and costs
  again from the raw answers.
- The figures of the other test come from the session that ran it.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-23, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
