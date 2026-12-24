---
title: On a stranger's code, file marks found 6 of 20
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

# On a stranger's code, file marks found 6 of 20

## Question

Does marking a concept because a commit touched the exact file it cites work on a repository we did not
write? No. Over 24 commits it found 6 of the 20 concepts a model judge wanted, and 11 of its 17 marks were
wrong. A model reading each commit's message and file list found 17 of 20, with 21 picks.

## Why it mattered

[On our own repository](2026-12-24-how-often-review-marks-the-right-concept.md) the rule missed most
concepts. That map and code are ours, so the fault could have been ours alone.

## Method

1. **Map.** In one run, an agent built a map of Documenso, a public repository, as it stood on 2026-07-12.
   The map has 104 concepts: 1 project, 10 domains, 78 capabilities and 15 elements.
2. **Rule.** A script applied the rule to the 123 later feature and fix commits that touch product code, up
   to 2026-12-22. The map was never updated in between.
3. **Judge.** A model read 24 of the 123, drawn with a fixed seed: the diff, then the likely concepts. For
   each it named zero to four concepts whose described behaviour changed, and anything the map lacked. It
   was told to open no other file beside its input, so it did not see the picks.
4. **Reader.** Claude Sonnet got the commit message, up to 70 changed files and the concept list, but no diff. One
   prompt, one run.

Environment: 2026-12-24, 10:46 to 11:02 KST. The map was built with Claude Code 2.1.357 on Claude Opus 5.6,
effort not recorded; the judge was Opus 5.6 at effort high. The reader was called by the alias `sonnet`;
its version and effort were not recorded. Nor were hardware, system, other tool versions or load, so those
fields say `none`. The commit in the frontmatter is Documenso's.

## Results

**All 123 commits.** The rule marked nothing on 79 (64%): 68% of the earlier half and 59% of the later.

**The 24 judged commits**

| | Today's rule | Sonnet |
|---|---|---|
| Concepts picked | 17 | 21 |
| Picked and wanted | 6 | 17 |
| Wanted concepts found, of 20 | 6 | 17 |
| Commits needing a look, where it found at least one, of 16 | 6 | 16 |
| Stayed quiet when no look was needed, of 8 | 7 | 6 |

The rule was quiet on 17 of the 24. Two commits made 11 of its 17 marks.

Behaviour had changed in 22 of the 24. The judge named something the map lacked on 4. Sonnet did on 5, and
3 were the same commits.

**Cost.** The 24 Sonnet answers cost $0.61, about $0.025 each. The map took 12.5 minutes, 91 turns and
$7.32.

**The map itself.** The judge also checked 10 capability documents drawn from the map against the code: 6
right, 4 partly right, none wrong.

**One difference we cannot explain.** With nearly the same prompt on our own repository, 20 to 22 of
Sonnet's 45 picks were right; here 17 of 21 were. We believe smaller commits help, since some of our merges
bundle hundreds of files, but we did not test it.

## What we changed

Nothing in the product yet. Pull request #5051 lists the follow-up, all open: Review should name changes
that are off the map, and the person's own agent could pick the concepts, as an opt-in that says what
leaves the computer. That needs its own decision first. The verdict here is on the rule; the model reader is
undecided.

## What it does not show

- **What the project's own people would say.** Nobody from Documenso judged anything. The wanted answers
  come from one model, and no second judge checked them.
- **That the reader is right.** Judge and reader come from one model family and saw the same commit
  messages and concept list. Part of their agreement may be shared habit.
- **Precision of the figures.** 24 commits and 20 wanted concepts: one or two different judgements would
  move every share.
- **Variance.** One web application, one map, one judge and one reader run. Another map could cite other files, and the rule
  depends wholly on which file each concept cites.
- **A map kept up to date.** This one stood still for five months of commits.
- **The app's own output.** A script repeated the rule; we did not compare it with the screen.

The result holds while marking needs an exact file match. Applying the changed rule to the same 123 commits
would show whether it still does.

## Sources

- `map-run.jsonl`: build cost, time, turns, model and version; the map's files, for the concept count.
- `foreign.py`: the 123 commits and the halves. `f-sample.py` and `f24.json`: the draw.
- `f-judge.json`, `f-proto.json` and `f-score.py`: the table, quiet commits and marks per commit.
- The judge's transcript: its brief, model, effort and the ten document checks.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
