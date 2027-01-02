---
title: In one pilot, four judges kept no app page built on an idea from a distant field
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

# In one pilot, four judges kept no app page built on an idea from a distant field

## In short

Fields that have nothing to do with software, such as refereeing or theatre prompting, gave us no better ideas for an
app page than looking close to the problem. AI agents built ten working pages for one case, five from each kind of
idea, and four judges, also AI agents, each kept three. All 12 picks went to the nearby ideas. A second step, taking
things away from the finished pages, came out level at 10 judgements to 10.

We adopted neither. This was one practice case to try the method, which by our own rule is no result. The race was
also uneven: we spent $5.76 on finding the distant ideas and $15.57 on the nearby ones.

## Why we asked

A person hands work to an AI agent and comes back later. They want to know what changed, which parts lean on each
other and what needs them. The page of our app that they turned to was hard to read. The app is Ontology Atlas, a
desktop program in which people and AI agents keep one map of a codebase.

An earlier try at unusual ideas had only told agents to think strangely, and what they came up with did not beat plain
ideas. This time the agents had to bring in a real mechanism from another field, and we built what they found.

## How we tested

Every step was done by an AI agent in a conversation of its own.

**Distant ideas.** Three agents described the page's problem without a word of software. We drew eight fields by lot
from a list we had written: refereeing, chess and go notation, a sewing pattern workshop, the counting of surgical
instruments, the layout of orchestral scores, theatre prompting, a lost-property office and bird-watching logbooks.
For each field, one agent looked up how people there deal with such a problem and when their way fails. Other agents
carried the principle back to our page and combined pairs of ideas.

**Nearby ideas.** Eight agents each gave the one idea they thought best. Eight more sharpened one each, and four
combined pairs.

On both sides, a last agent picked the five ideas that differed most from each other. All ten became pages whose main
action works. Then a fresh agent removed things from each page until the person's task would have broken with one
more.

The four judges took the person's place. Each saw the ten shortened pages in an order of its own, under letters that
hid where the idea came from, pressed things, and chose three to keep. Separately, each page was compared with its own
version from before the removal, in both orders.

We had fixed the rule for winning first. Over four cases, distant ideas would win only with more than 60% of the
picks, and only if the most chosen page was both distant and new in at least two cases. Under 40% was a loss. Before
those four came one pilot, which was allowed to change the method and would then not count. It did change it: before
any page was judged, we added the removal and made the condition for winning stricter.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Opus 5.6 at effort high through `claude -p`, the
repository as of 11 November 2026. The run took place on 2026-12-22 from 22:48 to 23:45 KST. We did not measure the
load.

## What we found

All four judges kept the same three pages, and all three came from nearby ideas. A pick is one page that one judge
kept, so there are 12. Each judge also named one page as the worst and one as a new way of seeing the work:

| | Nearby ideas | Distant ideas |
|---|---|---|
| Picks, of 12 | 12 | 0 |
| Pages kept by all four judges | 3 | 0 |
| Votes for worst page | 0 | 4, all for one page |
| Votes for a new way of seeing the work | 0 | 4, all for one page |

No pick at all is far under the 40% that our rule calls a loss, though a pilot could not decide that. Because the
judges chose alike, the result is closer to one opinion than to twelve. If the two kinds were equally good, one judge
would pick three nearby pages by chance 1 time in 12.

The page that all four called a new way of seeing was a distant one. It points at two parts that are recorded as
separate but keep changing together, one of which the agent left behind. Nobody kept it. It shows one pair at a time
and says little about the work as a whole.

### Taking things away

Each of the ten pages was compared with its earlier version twice, once in each order. Over all pages the removal came
out level. The nearby pages were liked more after it and the distant pages less:

| | Preferred after removal | Preferred before | The two orders disagreed |
|---|---|---|---|
| Judgements, all pages | 10 | 10 | |
| Judgements, nearby pages | 7 | 3 | |
| Judgements, distant pages | 3 | 7 | |
| Pages, by both orders together | 4 | 4 | 2 |

The pilot cost $68.27: $47.27 to find the ideas and build the pages, $13.77 for the removal, $1.63 for the four judges and $5.60 for
comparing each page with its earlier version. Of the $47.27,
a little under half went on finding the ideas and the rest on building.

## What we changed

Nothing. Neither the distant fields nor the removal became a step in our work or a job for an agent.

We also did not run the four cases that would have counted. After 0 of 12 we saw little chance of passing 60%, and
they would have cost an estimated $250. That was a decision about money, and it settles nothing about the idea.

## What this does not show

- The pilot cannot say that distant fields are useless. It is one case with five pages of each kind.
- The race was not fair. The rule promised both sides the same money. Up to the choice of the five ideas, the nearby
  side spent $15.57 in 21 calls and the distant side $5.76 in 24.
- We do not know how the distant pages would have done untouched. The judges saw the pages after the removal, which
  may have hurt the distant ones. The ten original pages were never judged together.
- No person chose. The judges are the same model as the makers and may like what is familiar to it.
- We did not check whether the distant ideas were new, although our rule asks for it.

## Sources

- The local experiment archive, which is not public: the rule and its changes, the scripts for the distant ideas, the
  removal, the judging and the comparison of pairs, the list of fields, both files of ideas, the judges' letters and
  choices, and the costs. The counts and the costs by step were computed again from these.
- The running notes of the experiment, for the estimate of $250 and the reason for stopping.
- Script output in the session transcript, for the cost of the judging.
- What a fresh reader made us change in the rule:
  [asking what a plan takes for granted](2026-12-22-asking-what-a-plan-takes-for-granted.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
