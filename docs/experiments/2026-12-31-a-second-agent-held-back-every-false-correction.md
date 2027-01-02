---
title: "A second AI agent doubted all 4 false corrections, and 6 of the 33 right ones"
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

# A second AI agent doubted all 4 false corrections, and 6 of the 33 right ones

## In short

An AI agent can correct text that a code change made wrong, but may itself be wrong. We tested how often, and
whether a second agent that tries to refute it helps. In one trial 3 of 45 corrections by Claude Opus and 9 of 42 by
Claude Sonnet were false, in the next 4 of 37 by Opus. There the second agent doubted all 4, and 6 of the 33 right
ones.

We ship both, and a person accepts each correction. The app is stricter and would hold back 11 of the 33,
over our limit of 25%. The 27 that passed were all right, too few to say under 5% are false. The judge was another
AI agent.

## Why we asked

Ontology Atlas, our desktop app, keeps a map of a codebase as documents that describe the code. When code that a
document cites has changed, a page called Review asks a person whether the document still holds.

An agent that reads these documents first could leave the person only what is wrong, with new words to accept. That
way the person might also accept a false sentence.

## How we tested

Both trials used the documents and the code of our own repository. The first agent got each document and the change
in the file it cites. It could read code and write nothing. It answered accurate, outdated or cannot tell, and could
propose up to three new sentences.

- **First trial:** 40 questions on 39 documents, answered once by Claude Opus and once by Claude Sonnet. Twenty came
  from past commits that had changed a document and its code together, picked by hand from 34 drawn. The other 20
  were open questions drawn at random.
- **Second trial:** the 38 other open questions whose change was under 30 kB, answered by Opus. The false
  corrections of the first trial had mostly claimed more than the code does, with words such as "always" and
  "every". The instructions now warned against those words. A second Opus agent then tried to break each correction.
  It saw only the old and new words and the file names.

A third Opus agent judged every document and every correction against the code. Nobody told it which model had
written a correction or which ones had been doubted.

We wrote the marks down before each trial. At most 5% of the corrections may be false, and at least 80% must be
right as written. The second agent may hold back at most 25% of the right ones.

**Environment.** `claude-opus-5-6` and `claude-sonnet-5-6` at their default effort, and the judge at high effort, on
one Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3. The machine was read after the trials. The load, on
which the times depend, and the version of Claude Code were not logged. The second trial read commit `3fcd88f386`.

## What we found

Without a second agent, neither model met the mark of 5% false corrections. Of those that the second agent let pass,
none was false. A correction could also be neither false nor right as written, so the figures of the first trial do
not add up to all:

| Corrections | Proposed | False | Right as written |
|---|---|---|---|
| First trial, Opus | 45 | 3 (7%) | 41 (91%) |
| First trial, Sonnet | 42 | 9 (21%) | 32 (76%) |
| Second trial, Opus, all | 37 | 4 (11%) | 33 (89%) |
| Second trial, passed by the second agent | 27 | 0 | 27 |
| Second trial, doubted by the second agent | 10 | 4 | 6 |

Our data show that the doubts found the false ones. If 10 of the 37 had been doubted at random, all 4 false ones
would be among them about 0.3% of the time. In 3 of the 4, the second agent and the judge named the same fault. In
the fourth, the second agent doubted a sentence that the judge called correct.

The new warning did not visibly lower the share of false corrections: 3 of 45 before it and 4 of 37 after, on
different questions. We do not know why. In 3 of the 4, the false claim already stood in the old sentence.

### How many right corrections it held back

Counted one by one, it held back 6 of 33 right corrections (18%), which is within the mark of 25%. The app is
stricter. Once one correction is doubted, it holds back all corrections of that document. With that rule the same
answers give 22 corrections to accept, all of them right, and hold back 11 of the 33 right ones (33%). That misses
the mark.

### "Accurate" is the weaker answer

The second agent reads corrections only. Where the first agent calls a document accurate, no second agent looks. In
the first trial Opus said so of 12 documents, and the judge found 5 of them outdated. In the second trial it was 3
of 10. Together with the 28 that the first agent itself had called outdated, 31 of the 38 documents of that trial
were called outdated by one or the other.

## What we changed

Decision `aa8a4f06-c5df-4c00-94cc-246f6c71a12d` adopts both agents. A person accepts each correction. Where one is
doubted, the reason stands in the place of the button. "Accurate" is shown as "Nothing wrong after this change",
with an Undo.

## What this does not show

- The judge is not a person but a model of the same family as both agents, and it may share their mistakes. It
  disagreed with 6 of the doubts, and nobody settled those.
- 27 corrections are few. If about 10% were false in truth, we would still see none about one time in twenty.
- It was one repository with one run for each setup, and the authors of the feature ran the trials.
- Seven of the 38 documents in the second trial had been in the first, as older versions ("Details").
- We tried no second agent on the corrections by Sonnet, and did not compare the second agent with a check that does
  nothing.
- The agents used plain file tools and not those of the app. They saw the change of one file per document.

The result holds while the instructions of both agents read as in commit `2e54efd1e5`.
`git diff 2e54efd1e5 HEAD -- '*recheck-brief.ts' '*recheck-second-reader.ts'` shows whether they do.

## Details

What the trials cost:

| | First agent | Second agent | Judge | Together |
|---|---|---|---|---|
| First trial | Opus $10.13, Sonnet $3.94 | none | $18.06 | $32.13 |
| Second trial | $7.11 | $6.58 | $12.33 | $13.69 without the judge |

In the second trial, a batch of 8 or 10 took 94 to 123 s to read and 55 to 114 s to doubt.

Without the seven documents that had been in the first trial, 24 corrections passed in the second, all right. Nine
were doubted, 3 of them false.

## Sources

- The marks, questions, replies, judge files and logs of both trials, counted again for the first version of this
  post and kept outside the repository, not public. What is held back by document is computed from them.
- Decision `aa8a4f06-c5df-4c00-94cc-246f6c71a12d` and its plan, "Review read by an agent first".

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-31, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that the first agent called 31 of the 38 documents of the second trial outdated. It called 28 outdated and 10 accurate, as the plan's table says. That the 31 is the judge's count is inferred: the 28 and the 3 of 10 that the judge found outdated make 31. The judge's files are not public and were not read again.
