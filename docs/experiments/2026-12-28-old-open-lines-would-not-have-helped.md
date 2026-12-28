---
title: "Old open lines would have changed 0 of 20 later tasks"
doc_type: experiment
status: historical
area: agents
id: 2026-12-28-old-open-lines-would-not-have-helped
date: 2026-12-28
subjects:
  - open lines in pull requests
  - agent work records
method: audit
metrics:
  prs_merged: 546
  prs_changing_source: 464
  prs_with_open_line: 261
  prs_with_open_line_and_later_overlap: 195
  prs_with_open_line_named_later: 23
  trial_pairs: 20
  pairs_helped: 0
  pairs_helped_pass_mark: 7
  pairs_not_helped: 19
  pairs_unclear: 1
  pairs_other_part_of_files: 12
  pairs_already_known: 6
  pairs_not_settled_at_desk: 1
  pairs_begun_before_merge: 5
  readers: 1
  tokens_k: 252
  wall_min: 3.5
verdict: rejected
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
  models: "reader: unrecorded unrecorded; lead: unrecorded unrecorded; tech-writer: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "ed90c160107e59e12e172f04aac58c708241a64a"
links:
  - docs/specs/2026-12-28-tickets-agents-write.md
---

# Old open lines would have changed 0 of 20 later tasks

## Question

Would an agent have worked differently if it had been shown what an earlier
pull request left open in the same source files? In 20 past pairs of pull
requests from this repository, one reader found no case where it would: 0 yes,
19 no and 1 unclear. The mark for going on was 7.

## Why it mattered

Agents here often end a pull request with what they did not try or finish. The
Tickets plan of 2026-12-28 proposed giving such lines to the next agent that
works in the same place. That was the reason for its first slice, so it was
tested on past work before anything was built.

## Method

A script listed the pull requests merged from 21 to 28 December 2026 with
`gh pr list --state merged` and narrowed them:

| Step | Pull requests |
|---|---|
| Merged | 546 |
| Changed a file of the app, the MCP server or the scripts | 464 |
| Body matches a phrase such as "not tried", "not checked", "left out" or "did not run" | 261 |
| One opened after the merge changed at least two of the same source files | 195 |
| Named by number in one of those later bodies | 23 |

Each of the 195 was paired with the first such later pull request. Twenty
pairs were drawn at random (Python, seed 20261228).

One agent, which knew neither the plan nor the mark, judged all 20. It could
answer yes only when it could name a concrete thing the later agent could have
done within its own task. The planner had fixed the mark, at least 7 of 20,
beforehand. The baseline is what really happened, without a hand-over.

**Environment.** One reading of each pair, on the computer in the frontmatter,
whose versions were read after the run. 17,380 tracked files. The model and
effort of the reader and the machine's load were not recorded.

## Results

| Verdict | Reason | Pairs |
|---|---|---|
| Yes | | 0 |
| No | The open line was about another part of the shared files | 12 |
| No | The later agent already knew it | 6 |
| No | Cannot be settled at a desk: it needs a signing certificate held in GitHub's secrets | 1 |
| No | Already settled | 0 |
| Unclear | | 1 |

**Why so low.** Likely: sharing two files says little about sharing a subject,
which accounts for 12 of the 19. No second way of pairing was run beside this
one.

**A clear no.** #5158 exists because of what #5145 left open, names it and
measured it: the information had already travelled.

**The nearest miss.** #5251 left a scroll fault open that #5260 could have
met. The fault lay outside the files the two share, and #5256 repaired it.

**Chance.** If the reader judged rightly, 0 of 20 still allows a true share of
about 14% among the 195 (one-sided 95% bound), or about 22% with the unclear
pair as a yes. Both are below the mark's 35%; a rare benefit is not excluded.

**Timing.** In 5 pairs the later work had begun before the earlier one was
merged, so a line handed over at the merge would have come late. The other 15
were all no.

**Cost.** The reader used about 252,000 tokens and 3.5 minutes. The lead's
time was not recorded.

The pairs, earlier to later: #5240–#5251, #5224–#5245, #5305–#5326,
#5372–#5377, #4958–#4961\*, #5396–#5400, #5276–#5320\*, #5298–#5317,
#5271–#5279\*, #5234–#5264, #5011–#5189, #5004–#5046\*, #5145–#5158,
#5440–#5443, #5419–#5427, #5084–#5140, #5457–#5468\* (unclear), #5251–#5260,
#5098–#5379, #4891–#4968. A star marks the 5 that began before the merge.

## What we changed

Nothing was built. Giving old open lines to the next agent was taken out of
the Tickets plan. Its next trial asks whether a person acts on the records
instead.

## What it does not show

- What a second reader would say. There was one, and no pair with a known yes
  was planted to see whether it would find it.
- Anything about other repositories.
- That records are useless to a person. Only the next agent was considered.
- What a match by subject would give. The later pull request is only the next
  one sharing two files.
- What the agents knew. The reader read all 40 bodies, not every diff in full
  and no conversations, so "already knew" is inferred.
- What agents would do: none was given a line and watched.
- The exact number of open lines: matching phrases is rough.

The result holds while lines are matched by shared files. To test it again,
draw 20 new pairs from the command above for a reader who does not know the
mark.

## Sources

- Counts, draw, pairs and mark: the lead's script and notes in the session of
  2026-12-28. The script is not kept in the repository.
- Verdicts, reasons, tokens and minutes: the reader's report in that session,
  as the lead passed it on, without the reason for each pair.
- The 5 early starts: the same report; commit and merge times on GitHub, read
  again for this post, give the same 5.
- The two examples: the bodies of #5145, #5158, #5251 and #5256.
- The bounds: exact binomial, calculated for this post.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
