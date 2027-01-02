---
title: "In 20 pairs of tasks, one reader saw none where an earlier agent's leftovers would help"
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

# In 20 pairs of tasks, one reader saw none where an earlier agent's leftovers would help

## In short

AI agents in our repository often end a pull request with what they did not try or finish. Would the next agent in
the same source files have worked differently if it had been shown those lines? In 20 past pairs of pull requests,
one reader found no case where it would: 0 yes, 19 no and 1 unclear. We had wanted at least 7.

We did not build it. The reader was a single agent that judged past work from the texts, and no agent was given such
a line and watched. Even if it judged rightly, 20 pairs cannot exclude a rare benefit.

## Why we asked

We were planning a feature called Tickets for Ontology Atlas, our desktop app for work that is handed to AI agents.
In a ticket, an agent writes down what it set out to do and what it left. The first use we had in mind was to hand
those leftovers to the next agent that works in the same place. That use was the reason for the first part of the
plan, so we tested it on past work before we built anything.

## How we tested

A script listed the pull requests that were merged in this repository from 21 to 28 December 2026, and narrowed them
down:

| Step | Pull requests |
|---|---|
| Merged | 546 |
| Changed a file of the app, of its tool server for agents or of the scripts | 464 |
| Text holds a phrase such as "not tried", "not checked", "left out" or "did not run" | 261 |
| A pull request opened after the merge changed at least two of the same source files | 195 |

For 23 of the 195, one of those later pull requests names the earlier one by number.

We paired each of the 195 with the first such later pull request, and drew 20 pairs at random.

One agent judged all 20. It knew neither the plan nor the mark. It could say yes only when it could name a concrete
thing that the later agent could have done within its own task. The mark was at least 7 of 20, and it was set
beforehand. We compared with what really happened, which is work without any such hand-over.

**Environment.** Each pair was read once, on a Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3. Its
versions were read after the run. The repository had 17,380 tracked files. The model and effort of the reader and
the load of the machine were not recorded.

## What we found

With 0 of 20, the idea missed its mark of 7. In 12 pairs, what was left open concerned another part of the shared
files. The table counts the 20 pairs by the reader's verdict and its reason:

| Verdict | Reason | Pairs |
|---|---|---|
| Yes | | 0 |
| No | It was about another part of the shared files | 12 |
| No | The later agent already knew it | 6 |
| No | It could not be settled at a desk, since it needs a signing certificate held in GitHub's secrets | 1 |
| Unclear | | 1 |

The cause probably lies in the way we made the pairs. Two shared files say little about a shared subject, which
accounts for 12 of the 19. We did not try a second way of pairing.

### Two of the pairs

In the first pair, the information had already travelled:

| | |
|---|---|
| Left open in #5145 | Its figures for a new way to share tests among machines were arithmetic, not a real run. The wait could turn out longer |
| What #5158 did | It names #5145, measured that the wait was longer, and changed how the work is shared out to shorten it |
| Would the line have helped? | No. The later agent had it already |

The second pair came nearest to a yes:

| | |
|---|---|
| Left open in #5251 | After a restart of the app, the conversation does not scroll to a request sent from the page |
| What #5260 did | It changed the same page and could have met this bug |
| Would the line have helped? | No. The bug was outside the files that the two share, and #5256 repaired it |

### How sure 0 of 20 is

If the reader judged rightly, the true share among the 195 pairs could still be about 14% (the upper end of a
one-sided 95% bound). With the unclear pair counted as a yes, it could be about 22%. Both are below the 35% (7 of 20)
that our mark asks for.

In 5 pairs the later work had begun before the earlier pull request was merged, so a line handed over at the merge
would have come too late. The other 15 were all no.

The reader used about 252,000 tokens and 3.5 minutes. The time of the main session, which prepared the pairs, was
not recorded.

## What we changed

We built nothing. Giving old leftovers to the next agent is out of the Tickets plan. The next trial of the plan asks
whether a person acts on the records.

## What this does not show

- There was one reader, and a second might judge differently. We also planted no pair with a known yes to see
  whether the reader would find it.
- Nobody gave an agent such a line and watched what it did.
- The reader read the texts of all 40 pull requests. It did not read every change in full and read no conversations,
  so "already knew" is inferred.
- The later pull request is only the next one that shares two files. Pairs matched by subject might give another
  result.
- The test was about the next agent. It does not show that such records are useless to a person.
- It was one repository.
- Matching phrases is a rough way to find what was left open, so those counts are not exact.

The result holds while leftovers are matched by shared files. To test it again, draw 20 new pairs in the same way
for a reader who does not know the mark.

## Details

The list came from `gh pr list --state merged`. The draw used Python with seed 20261228.

The pairs, earlier to later: #5240–#5251, #5224–#5245, #5305–#5326, #5372–#5377, #4958–#4961\*, #5396–#5400,
#5276–#5320\*, #5298–#5317, #5271–#5279\*, #5234–#5264, #5011–#5189, #5004–#5046\*, #5145–#5158, #5440–#5443,
#5419–#5427, #5084–#5140, #5457–#5468\* (unclear), #5251–#5260, #5098–#5379, #4891–#4968. A star marks the 5 in
which the later work began before the merge.

The reader could also have answered that the point was already settled. It never did.

## Sources

- The script and notes of the main session of 28 December 2026: the counts, the draw, the pairs and the mark. The
  script is not kept in the repository.
- The reader's report in that session, as the main session passed it on: verdicts, reasons, tokens and minutes. It
  came without the reason for each pair.
- The 5 early starts: the same report. Commit and merge times on GitHub, read again for the first version of this
  post, give the same 5.
- The two examples: the texts of #5145, #5158, #5251, #5256 and #5260.
- The bounds: an exact binomial calculation made for the first version of this post.

The script, the notes and the reader's report are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-28, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
