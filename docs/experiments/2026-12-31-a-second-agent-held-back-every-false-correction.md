---
title: "All 4 false corrections held back, with 6 right ones"
doc_type: experiment
status: historical
area: agents
id: 2026-12-31-a-second-agent-held-back-every-false-correction
date: 2026-12-31
subjects:
  - Review
  - recheck brief
  - second agent that doubts corrections
method: trial
metrics:
  trials: 2
  trial_1_questions: 40
  trial_1_corrections_opus: 45
  trial_1_corrections_opus_false: 3
  trial_1_corrections_opus_right: 41
  trial_1_corrections_sonnet: 42
  trial_1_corrections_sonnet_false: 9
  trial_1_corrections_sonnet_right: 32
  trial_1_accurate_opus: 12
  trial_1_accurate_opus_outdated: 5
  trial_2_questions: 38
  trial_2_corrections: 37
  trial_2_corrections_false: 4
  trial_2_corrections_right: 33
  trial_2_passed: 27
  trial_2_passed_false: 0
  trial_2_doubted: 10
  trial_2_doubted_false: 4
  trial_2_doubted_right: 6
  trial_2_right_withheld_by_document: 11
  trial_2_questions_outdated: 31
  trial_2_accurate: 10
  trial_2_accurate_outdated: 3
  cost_usd: 58.14
  cost_usd_judges: 30.39
  cost_usd_sonnet: 3.94
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "first-agent: claude-opus-5-6 default; first-agent-trial-1: claude-sonnet-5-6 default; second-agent: claude-opus-5-6 default; judge: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "34fe81fd50af3d20886f1b98fb0fbae72fae1cdb"
links:
  - docs/specs/2026-12-31-review-read-by-an-agent-first.md
  - docs/records/decisions/2026-12-31-review-read-by-an-agent-first-aa8a4f06-c5df-4c00-94cc-246f6c71a12d.md
---

# All 4 false corrections held back, with 6 right ones

## Question

When an agent proposes a correction to a description whose code moved, how often is
the correction false, and does a second agent that tries to disprove each one
stop the false ones without holding back too many right ones? With Opus, a blind
judge found a false statement in 3 of 45 corrections in one trial and 4 of 37 in
the next. The second agent, tried only in the second trial, doubted all 4 false
ones and 6 of the 33 right ones; the 27 it passed were all right, too few to call
the false rate under 5 %.

## Why it mattered

Review asks a person about each description whose cited code changed. An agent that
reads them first leaves only what is wrong, with words to accept, and a false
sentence could be accepted that way.

## Method

Both trials used this repository's own concept documents and code. The first
agent got each document and the diff of its cited file, could read code but not
write, and answered accurate, outdated or cannot tell, with up to three
replacements. The pass marks were written down before each trial.

- **Trial 1**: 40 questions on 39 concepts, for Opus and Sonnet: 20 past commits
  that changed a document and its code together, picked by hand from 34 drawn, and
  20 open questions drawn at random.
- **Trial 2**: the 38 other open questions with a diff under 30 kB, read by Opus
  with a brief that now warned against "always" and "every". A second Opus run
  got only the old and new words and the file names, and tried to break each claim.

A third Opus run judged every document and correction against the code, not told
which model wrote a correction or which were doubted. Each arm ran once. The
machine in `environment` was read after the trials; the load, which the times
depend on, and the Claude Code version were not logged. Trial 2 read commit `3fcd88f386`.

## Results

| Corrections | Proposed | False | Right as written |
|---|---|---|---|
| Trial 1, Opus | 45 | 3 (7 %) | 41 (91 %) |
| Trial 1, Sonnet | 42 | 9 (21 %) | 32 (76 %) |
| Trial 2, Opus, all | 37 | 4 (11 %) | 33 (89 %) |
| Trial 2, passed by the second agent | 27 | 0 | 27 |
| Trial 2, doubted by it | 10 | 4 | 6 |

The marks were at most 5 % false and at least 80 % right. No arm met the first
without a second agent.

**The doubts found the false ones (shown).** Had 10 of 37 been doubted at random,
all 4 false ones would be among them about 0.3 % of the time. In 3 of the 4 both
named the same fault; in the fourth the second agent doubted a sentence the judge
called correct.

**The new wording did not visibly lower the false rate (unknown why).** It was
3 of 45 before and 4 of 37 after, on different questions. In 3 of the 4, the false
claim already stood in the old sentence.

**Withholding by document costs more.** Counted by correction, 6 of 33 right ones
were withheld (18 %; the mark was at most 25 %). The shipped rule withholds all of
a document's corrections once one is doubted. On the same answers it offers 22,
all right, and withholds 11 of 33 right ones (33 %), missing that mark.

**"Accurate" is the weaker answer.** The judge found 5 of the 12 documents Opus
called accurate in trial 1 outdated, and 3 of 10 in trial 2, where it called 31 of
38 outdated.

Trial 1 cost $32.13: Opus $10.13, Sonnet $3.94, judge $18.06. Trial 2 cost $13.69
for both agents (first $7.11, second $6.58) and $12.33 for the judge. There, a
batch of 8 or 10 took 94 to 123 s to read and 55 to 114 s to doubt.

## What we changed

Decision `aa8a4f06-c5df-4c00-94cc-246f6c71a12d` adopts both agents. A person
accepts each correction; a doubted one shows the reason in place of the button.
"Accurate" is shown as "Nothing wrong after this change", with an Undo.

## What it does not show

- The judge is a model of the same family as both agents, not a person, and may
  share their mistakes. Nobody settled the 6 doubts it did not share.
- 27 is few: a true false rate of about 10 % would still show none about one
  time in twenty.
- One repository, one run per arm. The feature's authors ran the trials.
- Seven of trial 2's 38 concepts had appeared in trial 1 as older versions.
  Without them, 24 passed, all right, and 9 were doubted, 3 of them false.
- No second agent was tried on Sonnet's corrections, nor a do-nothing check.
- The agents used plain file tools, not the app's own, and saw one file's diff
  per document.

The result holds while both briefs read as in commit `2e54efd1e5`;
`git diff 2e54efd1e5 HEAD -- '*recheck-brief.ts' '*recheck-second-reader.ts'`
shows whether they do.

## Sources

- Both trials' marks, questions, agent replies, judge files and logs, recounted for
  this post and kept outside the repository. Withholding by document is computed
  from them.
- Decision `aa8a4f06-c5df-4c00-94cc-246f6c71a12d` and its spec.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
