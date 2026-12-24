---
title: Exact-file marks miss most concepts to check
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

# Exact-file marks miss most concepts to check

## Question

Review marks a concept when a commit touches the exact file it cites. Does that find the concepts whose
documents need checking? Mostly not. On 32 judged merges the rule found 8 of the 27 concepts one judge
wanted, and 11 of the other's 25. It marked 41.

## Why it mattered

The app promises: your agent changed files, these are the concepts to check. Over the 14 days measured,
191 of this repository's 269 merges with product code marked nothing.

## Method

- **Merges.** From 190 feature and fix merges, a seeded draw took 24 of the 134 that marked nothing and 8
  of the 56 that marked something. Two model judges each named, for all 32, zero to four concepts whose
  described behaviour changed, and any concept the map lacked. They read the diffs, but mostly the change
  records for the largest merges. Neither was told the rule.
- **Rule.** A concept is marked when the merge touches the file it cites, or one cited by an element it
  lists. A script applied this.
- **Readers.** Claude Sonnet and Claude Haiku got the commit messages, up to 70 changed files and the
  concept list, but no diff. One prompt, one run each.
- **Documents.** Of 84 concepts citing a file, 76 were flagged: cited code had changed since the document's
  last commit. A third model checked every claim in 20 drawn from the 76.

Environment: 2026-12-24, 10:41 to 10:51 KST, at the commit in the frontmatter. Judges and verifier ran on
Claude Opus 5.6 at effort high. The readers were called by the aliases `sonnet` and `haiku`; versions and
effort were not recorded. Nor were hardware, system, tool versions or load, so those fields say `none`.

## Results

**Who picks the right concepts, all 32 merges**

| Picker | Picked | Right, judge 1 (27 wanted) | Right, judge 2 (25 wanted) | Cost |
|---|---|---|---|---|
| Today's rule | 41 | 8 | 11 | none |
| Sonnet | 45 | 22 | 20 | $1.37 |
| Haiku | 63 | 17 | 17 | $0.08 |

Sonnet found more, but over half its picks were wrong too. Haiku named a concept on 28 of 32 merges, where
the judges did on 15 and 14. One Haiku pick, a name without its folder, counts as wrong.

**The 24 merges that marked nothing**

| | Judge 1 | Judge 2 |
|---|---|---|
| Behaviour had changed | 22 | 22 |
| A concept needed another look | 7 | 7 |
| The map lacked a concept | 11 | 12 |
| Behaviour changed, neither applied | 6 | 5 |

A merge can be in both middle rows. No way of picking can mark a concept that does not exist.

**Do the judges agree?** They share 20 concepts, of 27 and 25, and gave the same set on 23 of 32 merges.
Both saw a gap on 15; one alone did on 2, the other alone on 3.

**The 20 flagged documents**

| Grade | Documents |
|---|---|
| A claim is false | 5 |
| Meaning holds, a pointer or number is stale | 7 |
| Something is missing | 2 |
| Still right | 6 |

So 14 of 20 had something to fix. That does not make the flag a good signal: it was up on 76 of 84. By our
count of the verifier's table, a change in the cited files caused a fault in only 4 of the 14. The others
were older errors or came from other files. The cited files' diff was enough to reach the grade in 12 of 20.

## What we changed

Nothing in the rule yet. Pull request #5051 lists the work, all open: lead Review with the newest commit and
name changes that are off the map, let the person's own agent pick concepts, add the missing concepts, and
correct the 14 documents. Whether a model should pick is undecided. The measurement is to be repeated
afterwards.

## What it does not show

- **Whether the wanted answers are right.** Models gave them, not people. Judges and readers come from one
  model family and may share blind spots.
- **Rates for all merges.** The draw took quiet and marked merges at different rates, and the rule's 41
  marks come from 8 merges; two very large ones made 27.
- **That the flag finds faults.** The 8 unflagged documents were not judged, so there is no baseline.
- **The app's own output.** A script repeated the rule; we did not compare it with the screen.
- **Variance.** Every judge and reader ran once, on one repository, by the team that built the rule.

The result holds while marking needs an exact file match. Counting again how many merges mark nothing would
show a change.

## Sources

- `replay.py` (191 of 269), `sample.py` (draws, 76 of 84), `compare.py` (rule), `score.py` (readers, judges).
- `merges32-verdicts.json`, `judge2.json`, `proto-sonnet.json`, `proto-haiku.json`, `flagged20-verdicts.md`.
- The judges' and verifier's transcripts, for model, effort and brief.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
