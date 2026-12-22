---
title: Ideas from distant fields: none kept in a pilot
doc_type: experiment
status: historical
area: formation
id: 2026-12-22-ideas-from-distant-fields
date: 2026-12-22
subjects:
  - idea generation
  - removal step
method: trial
metrics:
  cases: 1
  arms: 2
  pages_built: 10
  judges: 4
  kept_near: 12
  kept_far: 0
  pairs_after_removal_preferred: 4
  pairs_before_removal_preferred: 4
  pairs_split: 2
  judgements_after_removal: 10
  judgements_before_removal: 10
  cost_usd: 68.27
  cost_usd_ideas_near: 15.57
  cost_usd_ideas_far: 5.76
verdict: inconclusive
links:
  - docs/experiments/2026-12-22-asking-what-a-plan-takes-for-granted.md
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
  models: "lead: claude-opus-5-6 high; maker: claude-opus-5-6 high; judge: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "9067278224aed78ce237bc2f1cd1ecb48e1916a5"
---

# Ideas from distant fields: none kept in a pilot

## Question

Do ideas carried over from unrelated fields make better app pages than ideas from close to the
problem? In this pilot, no: four judges who used ten working pages kept three each, 12 near and
0 far. This is one practice case, and by our own rule it does not count as a result; it was there
to try the tool. A second step, taking things away from each finished page, came out level, 10 to 10.

## Why it mattered

An earlier try only told contexts to think strangely, and did not beat plain ideas. This one
brought in real mechanisms and built what it found.

## Method

The case: a page of our app that its user found hard to read. They come back after handing work to
an agent and want to know what changed, which parts lean on each other and what needs them.

**Far.** Three contexts described the problem without a word of software. Eight fields were drawn
by lot from a list we wrote: refereeing, chess and go notation, a sewing pattern workshop, surgical
instrument counting, orchestral score layout, theatre prompting, a lost-property office and bird
watching logbooks. One context a field looked up how it deals with such a problem and when that
fails. Others carried the principle back to the case and combined pairs.

**Near.** Eight contexts gave the one idea they thought best, eight sharpened one each, and four
combined pairs.

In both arms a last context picked the five ideas that differed most, and all were built as pages
whose main action works. A fresh context then took away from each page until the person's task
would break.

Four judges took the person's place. They saw the ten pages after that removal under hidden letters,
each in its own order, pressed things, and chose three to keep. Separately, each page was compared
with itself before the removal, in both orders.

**The rule, frozen first**: over four practice cases, far wins only with more than 60 % of the kept
places and the most chosen page far and new in at least two cases; under 40 % is a loss. The first
case is a pilot that may change the tool and then does not count. It did change it: the removal step
was added, and the win condition tightened, before any page was judged.

Environment: one Mac, `claude -p` on Opus 5.6 at effort high, the repository as of 11 November
2026, run on 2026-12-22, 22:48 to 23:45 KST.

## Results

| | Near | Far |
|---|---|---|
| Places kept, of 12 | 12 | 0 |
| Pages kept by all four judges | 3 | 0 |
| Named worst | 0 | 4, the same page |
| Named a new way of seeing | 0 | 4, the same page |

- **All four judges kept the same three near pages**, so this is closer to one opinion than to twelve.
  If the arms were equal, one judge would keep three near pages 1 time in 12.
- **All four named the same far page as the new way of seeing.** It points at two parts recorded as
  separate that keep changing together, one of which the agent left behind. Nobody kept it: it shows
  one pair at a time and says little about the work as a whole.

**Taking away, each page against itself:**

| | After | Before | Split |
|---|---|---|---|
| Judgements, all | 10 | 10 | |
| Near pages | 7 | 3 | |
| Far pages | 3 | 7 | |
| Pages, both orders agreeing | 4 | 4 | 2 |

Building cost $47.27, the removal $13.77, the judges $1.63 and the pairs $5.60: $68.27.

## What we changed

- **Neither was adopted**, as a step or as a role.
- **The four counted cases were not run.** After 0 of 12 we saw little chance of passing 60 %, at an
  estimated $250. That is a decision about money, not a finding.

## What it does not show

- **One case, five pages an arm.** It cannot say that distant fields are useless.
- **The arms were not equal.** The rule promised the same money. Up to the choice of ideas near cost
  $15.57 in 21 calls and far $5.76 in 24.
- **The removal may have hurt far.** The judges saw the pages after it, and far pages were liked less
  after it than before, 3 to 7. The untouched ten were never judged together.
- **The judges are the same model as the makers** and may like the familiar. No person chose.
- **Whether the ideas were new was not checked** on the pilot, though the rule asks for it.
- Load was not measured.

## Sources

- The local experiment archive: `RULE.md` with its amendments, `far.mjs`, `cut.mjs`, `judge.mjs`,
  `cutpair.mjs`, `fields.json`, both idea files, the four letter maps and choices, `cutpair.json` and
  `costs.jsonl`. Tallies and costs by step were recomputed from these.
- The running record, `results.md`: the estimate of $250 and the reason for stopping. Script output in
  the session transcript: the judging costs.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
