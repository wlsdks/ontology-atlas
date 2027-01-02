---
title: On a public repository, flagging by cited file found 6 of 20 notes a model wanted checked
doc_type: experiment
status: historical
area: product
id: 2026-12-24-marking-concepts-on-a-strangers-repository
date: 2026-12-24
subjects:
  - Review
  - exact-file marking rule
  - first map build
method: audit
metrics:
  judges: 1
  commits: 123
  commits_marking_nothing: 79
  commits_judged: 24
  concepts_wanted: 20
  concepts_picked_rule: 17
  concepts_right_rule: 6
  concepts_picked_sonnet: 21
  concepts_right_sonnet: 17
  cost_usd_sonnet: 0.61
  cost_usd_map_build: 7.32
  wall_min_map_build: 12.5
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
  models: "map-builder: claude-opus-5-6 unrecorded; judge: claude-opus-5-6 high; picker: sonnet unrecorded"
  ci_runner: none
  base_commit: "21cff7a727e2a4bca1e08772c8290b4f8543d2b9"
links:
  - docs/specs/2026-12-24-after-the-feature-review.md
  - docs/experiments/2026-12-24-how-often-review-marks-the-right-concept.md
---

# On a public repository, flagging by cited file found 6 of 20 notes a model wanted checked

## In short

Our app keeps notes about a codebase, and it flags a note for a check when a commit touches the exact file that the
note cites. In our own code this missed most of the right notes. We tried it on a public repository we did not write,
and it missed most of them there too. Over 24 commits it found 6 of the 20 notes that an AI model wanted checked, and
11 of its 17 flags were wrong.

Another model, which read only commit messages and file names, found 17 with 21 picks. Nothing has changed yet. The
right answers come from one model, unchecked by a second.

## Why we asked

[On our own repository](2026-12-24-how-often-review-marks-the-right-concept.md) this way of flagging, which we call
the rule, missed most of the notes that needed a check. The app is Ontology Atlas, in which people and AI agents keep
one map of a codebase. Both the map and the code there are ours, so the fault could have been ours alone.

## How we tested

**The map.** In one run, an agent built a map of a public repository that is not ours, a web application, as it stood
on 12 July 2026. It is named under "Sources". The agent wrote 104 notes: 1 for the project, 10 for its areas, 78 for
things the code can do and 15 for shared parts of the code.

**The rule.** A script applied the rule to the 123 later commits, up to 22 December 2026, that added a feature or
fixed a bug and touched product code. Nobody updated the map in between.

**The right answers.** An AI model, the judge, read 24 of the 123 commits, drawn at random with a fixed seed. It read
the code change first and then the notes that seemed likely. For each commit it named zero to four notes whose
described behaviour had changed, and anything the map had no note for. It was told to open no file beside its input,
so it did not see what the rule or the other model had picked.

**A model in place of the rule.** Claude Sonnet got the commit message, up to 70 names of changed files and the list
of notes, but not the code change. It had one prompt and ran once.

**Environment.** 24 December 2026, 10:46 to 11:02 Korean time. The map was built with Claude Code 2.1.357 on Claude
Opus 5.6, at an effort that was not recorded. The judge was Claude Opus 5.6 at high effort. The model that read only
names and messages was called as `sonnet`, and its version and effort were not recorded. Neither were the machine, the
system, the other tool versions or the load.

## What we found

On 79 of the 123 commits (64%) the rule flagged nothing. It was 68% in the earlier half and 59% in the later.

On the 24 judged commits, the model that read the message and the file names found 17 of the wanted notes where the
rule found 6, and it was silent a little less often when no check was needed. The first two rows count notes, the last
two commits:

| | The rule | Claude Sonnet |
|---|---|---|
| Notes picked | 17 | 21 |
| Picked and wanted, of 20 wanted | 6 | 17 |
| Commits that needed a check, where it found at least one right note, of 16 | 6 | 16 |
| Commits that needed no check, where it stayed silent, of 8 | 7 | 6 |

The rule was silent on 17 of the 24 commits, and two commits made 11 of its 17 flags. Silence did not mean that
nothing had happened. Behaviour had changed in 22 of the 24 commits, though the judge wanted a note checked on only 16
of them.

On 4 commits the judge named something the map had no note for. Claude Sonnet did so on 5, and 3 of them were the same
commits.

One difference we cannot explain. With nearly the same prompt on our own repository, 20 to 22 of the 45 notes that
Claude Sonnet picked were right, and here 17 of 21 were. We believe that smaller commits help, since some merges in
our repository bundle hundreds of files, but we did not test it.

## What we changed

Nothing in the product yet. Pull request #5051 lists the follow-up, all of it open when this post was written. The app
should name changes that the map does not cover. The person's own agent could pick the notes to check, if the person
turns that on and the app says what leaves the computer. That needs a decision of its own first. This result is about
the rule alone. Whether a model should replace it is undecided.

## What this does not show

- We do not know what the project's own people would say. The wanted notes come from one model, and no second judge
  checked them.
- Claude Sonnet may look better than it is. It comes from the same model family as the judge, and both saw the same
  commit messages and the same list of notes, so part of their agreement may be shared habit.
- The sample is small. With 24 commits and 20 wanted notes, one or two different judgements would move every share.
- This is one web application, one map, one run of the judge and one of Claude Sonnet. Another map could cite other
  files, and the rule depends wholly on which file each note cites.
- The map stood still for five months of commits. A map that is kept up to date may fare differently.
- A script repeated the rule. We did not compare its output with what the app shows.

The result holds as long as a flag needs an exact file match. To see whether it still does, apply the current rule to
the same 123 commits.

## Details

The judge also checked 10 notes drawn from the map against the code. It found 6 right, 4 partly right and none wrong.

The 24 answers of Claude Sonnet cost $0.61, about $0.025 each. Building the map took 12.5 minutes, 91 replies of the
model and $7.32.

## Sources

- The repository is github.com/documenso/documenso, at commit 21cff7a727. Its `LICENSE` file at that commit names the
  GNU Affero General Public License, and one folder has a commercial license of its own. This post copies none of its
  code or text, and it does not judge its quality. Nobody from that project took part.
- `map-run.jsonl`, for the cost, time, replies, model and version of the map's build, and the map's files, for the
  number of notes.
- `foreign.py` (the 123 commits and the two halves), `f-sample.py` and `f24.json` (the draw).
- `f-judge.json`, `f-proto.json` and `f-score.py`, for the table, the silent commits and the flags of each commit.
- The judge's transcript, for its instructions, model and effort and for the check of the ten notes.

The scripts, data and transcript are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
