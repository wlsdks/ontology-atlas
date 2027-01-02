---
title: Flagging a note when its cited file changes missed most notes two models wanted checked
doc_type: experiment
status: historical
area: product
id: 2026-12-24-how-often-review-marks-the-right-concept
date: 2026-12-24
subjects:
  - Review
  - exact-file marking rule
method: audit
metrics:
  judges: 2
  merges: 269
  merges_marking_nothing: 191
  merges_judged: 32
  concepts_wanted_judge_1: 27
  concepts_wanted_judge_2: 25
  concepts_picked_rule: 41
  concepts_right_rule_judge_1: 8
  concepts_right_rule_judge_2: 11
  concepts_picked_sonnet: 45
  concepts_right_sonnet_judge_1: 22
  concepts_right_sonnet_judge_2: 20
  documents_judged: 20
  documents_with_fault: 14
verdict: rejected
environment:
  cpu_cores: none
  performance_cores: none
  memory_gb: none
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: none
  os: none
  node: none
  pnpm: none
  rustc: none
  models: "judge: claude-opus-5-6 high; verifier: claude-opus-5-6 high; picker: sonnet unrecorded; picker-two: haiku unrecorded"
  ci_runner: none
  base_commit: "85b4f5d05a7d98491e20f308f3fce7a602f42795"
links:
  - docs/specs/2026-12-24-after-the-feature-review.md
  - docs/experiments/2026-12-24-marking-concepts-on-a-strangers-repository.md
---

# Flagging a note when its cited file changes missed most notes two models wanted checked

## In short

Ontology Atlas is a desktop app in which people and AI agents keep one map of a codebase, as a set of notes. When a
change touches the exact file that a note cites, the app flags that note for a check. We wanted to know whether this
finds the right notes, and mostly it does not. On 32 merges of our own repository, one AI model named 27 notes that
needed a check and a second named 25. The rule flagged 41 notes, and found 8 of the first set and 11 of the second.

The rule is unchanged for now. The right answers came from models, not from people, and each model ran once.

## Why we asked

The app makes a promise: your agent changed these files, so these are the notes to check. In the 14 days we looked at,
269 merges of this repository changed product code, and 191 of them flagged nothing.

## How we tested

**The merges.** There were 190 merges that added a feature or fixed a bug. The rule had flagged nothing on 134 of them
and something on 56. A random draw with a fixed seed took 24 of the 134 and 8 of the 56.

**The right answers.** Two AI models, the judges, each went through all 32 merges. For every merge they named zero to
four notes whose described behaviour had changed, and anything the map had no note for. They read the code changes,
except for the largest merges, where they mostly read our written change records. Neither was told the rule.

**The rule.** A script applied it: flag a note when the merge touches the file it cites. A note can also list notes
about shared parts of the code, and a merge that touches a file cited there flags it too.

**Two models in place of the rule.** Claude Sonnet and Claude Haiku picked notes from the commit messages, up to 70
names of changed files and the list of notes. They did not see the code changes. Both got the same prompt and ran
once.

**The notes themselves.** We also asked whether flagged notes really hold mistakes. Of 84 notes that cite a file, 76
were flagged by a wider test: the cited code had changed since the note was last committed. One more model checked
every claim in 20 notes drawn from the 76.

**Environment.** 24 December 2026, 10:41 to 10:51 Korean time, at commit 85b4f5d05a. The judges and the model that
checked the notes were Claude Opus 5.6 at high effort. The two models that picked notes were called by the names
`sonnet` and `haiku`, and their versions and effort were not recorded. Neither were the machine, the system, the tool
versions or the load.

## What we found

### Two models that saw no code found more than the rule

The table covers all 32 merges. A pick is right when the judge in that column had named the same note for the same
merge. The rule is free, and by either judge's answers it finds the fewest of the notes that were wanted:

| What picked | Notes picked | Right, first judge (27 wanted) | Right, second judge (25 wanted) | Cost |
|---|---|---|---|---|
| The rule | 41 | 8 | 11 | none |
| Claude Sonnet | 45 | 22 | 20 | $1.37 |
| Claude Haiku | 63 | 17 | 17 | $0.08 |

More than half of the notes that Claude Sonnet picked were wrong all the same. Claude Haiku named a note on 28 of the
32 merges, where the judges named one on 15 and 14. One of its picks gave a note's name without the folder, and we
counted that as wrong.

The judges are two readers, and they differ. They share 20 notes, out of 27 and 25, and named exactly the same set on
23 of the 32 merges.

### Where the rule was silent, the map often had no note at all

The judges also looked at 24 merges on which the rule had flagged nothing. On nearly all of them the behaviour of the
code had changed. Each row counts merges:

| Of the 24 silent merges | First judge | Second judge |
|---|---|---|
| Behaviour had changed | 22 | 22 |
| An existing note needed a check | 7 | 7 |
| The map had no note for the change | 11 | 12 |
| Behaviour had changed, but neither of these applied | 6 | 5 |

One merge can count in both middle rows. No way of picking can flag a note that nobody wrote. Over all 32 merges, both
judges saw a missing note on 15. One of them alone saw it on 2 more, and the other alone on 3 more.

### 14 of 20 flagged notes had something to fix

One model checked 20 of the 76 notes that the wider test had flagged, claim by claim:

| What the check found | Notes |
|---|---|
| A claim is false | 5 |
| The meaning holds, but a file reference or a number is out of date | 7 |
| Something is missing | 2 |
| Still right | 6 |

This does not make the wider test a good signal, since it flagged 76 of 84 notes. By our count, a change in the cited
files had caused the mistake in only 4 of the 14 notes. The others held older mistakes, or mistakes that came from
other files. A second count looks similar and means something else. On 12 of all 20 notes, those still right included,
the change in the cited files was enough for the checking model to reach its result. That says what it had to read,
and not what had caused a mistake.

## What we changed

Nothing in the rule yet. Pull request #5051 lists the work, all of it open when this post was written: start the
screen with the newest commit and name changes that the map does not cover, let the person's own agent pick the notes,
write the missing notes, and correct the 14 notes. Whether a model should pick at all is undecided. We plan to repeat
the measurement after that work.

## What this does not show

- The right answers may be wrong. Models gave them, and the judges and the two picking models come from one family, so
  they may share blind spots.
- The 32 merges do not give a rate for all merges, because we drew silent and flagged ones at different rates. The
  rule's 41 flags come from 8 merges, and two very large ones made 27 of them.
- We do not know whether flagged notes hold more mistakes than others. The 8 notes without a flag were not checked.
- Every model ran once, on one repository, and the team that built the rule ran the test.
- A script repeated the rule. We did not compare its output with what the app shows.

The result holds as long as a flag needs an exact file match. To see whether it still does, count again how many
merges flag nothing.

## Sources

- The scripts `replay.py` (191 of 269), `sample.py` (the draws and the 76 of 84), `compare.py` (the rule) and
  `score.py` (the models and judges).
- Their data: `merges32-verdicts.json`, `judge2.json`, `proto-sonnet.json`, `proto-haiku.json` and
  `flagged20-verdicts.md`.
- The transcripts of the judges and of the model that checked the notes, for model, effort and instructions.

The scripts, data and transcripts are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
