---
title: "Two work tickets that changed the same files were related in only 10 of 25 cases"
doc_type: experiment
status: historical
area: product
id: 2027-01-02-what-may-join-two-tickets
date: 2027-01-02
subjects:
  - tickets
  - relations tab
  - ticket joins
method: trial
metrics:
  readers: 1
  tokens_k_judges: 111
  ticket_pairs_judged: 45
  shared_file_pairs_judged: 25
  shared_file_pairs_related: 10
  shared_file_pairs_related_bar_pct: 70
  weak_pairs_judged: 12
  weak_pairs_related: 2
  unshared_pairs_judged: 8
  unshared_pairs_related: 1
  rewritten_line_pairs_any_size: 46
  rewritten_line_pairs_drawn: 11
  rewritten_line_pairs_judged: 6
  rewritten_line_pairs_related: 3
  rewritten_lines_first_read_s: 5.6
  rewritten_lines_kept_read_ms: 2.5
verdict: rejected
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: 5
  worktrees: 13
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "lead: claude-opus-5-6 high; reader: claude-sonnet-5-6 high; product-planner: claude-opus-5-6 high; product-designer: claude-opus-5-6 high; implementer: claude-opus-5-6 medium"
  ci_runner: none
  base_commit: "0b7806d7bc"
links:
  - docs/specs/2027-01-02-tickets-in-time.md
  - docs/records/decisions/2027-01-02-relations-draws-tickets-in-time-3b6b7ce5-3e49-42ce-9735-63c4ad4aa8a5.md
---

# Two work tickets that changed the same files were related in only 10 of 25 cases

## In short

A work ticket says what an agent set out to do. In a picture of tickets over time, when may a line join two? That
both changed the same files is not enough. A reader found only 10 of 25 such pairs (40%) to be a follow-up or a
repair, and we had asked for 70%.

We now draw a line where a later ticket replaced or removed lines of code that the earlier one had added. That is a
fact from Git® history. It is not proved that such tickets are related either, because too few of these pairs were
judged. The reader was a single AI agent, and the tickets came from one repository and five days.

## Why we asked

Agents write a **ticket** for a piece of work, and Ontology Atlas, our desktop app for work with AI agents, keeps
them. We were about to draw its tickets as one picture, with time running down. A line that joins unrelated work
would mislead at a glance.

## How we tested

We tried two rules on our own repository. It had 33 tickets from five days, and 31 of them were merged.

**Shared files.** A script joined each ticket to the one before it that had changed the same file. Tests, documents
and translations did not count. Each later ticket kept its strongest join, where a file that few tickets change
weighs more. That gave 25 pairs. We mixed in 12 weaker joins drawn at random and 8 pairs without a join.

One fresh agent read the texts of the tickets. It knew neither the rule nor which pairs the rule had made. For each
pair it answered that the later ticket continues the earlier one, repairs it, is in the same area or is unrelated.
The first two count as **related**.

We had set the mark first: at least 14 of 20 joins drawn at random must be related. We then judged the 25 strongest
joins instead, and kept the 70%.

**Rewritten lines.** From Git history we counted how many lines of code that one ticket had added were later
replaced or removed by another. A script did this first as a prototype, and then the program in the app. This rule
had no mark to meet.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and Rust 1.101.0. The reader ran
`claude-sonnet-5-6` and the main session `claude-opus-5-6`, both at high effort. These facts were read afterwards,
on the same machine.

## What we found

### Shared files missed the mark

Almost half of the strongest joins led to an unrelated ticket. Each row counts pairs by the reader's answer:

| Pairs | Related | Same area | Unrelated |
|---|---|---|---|
| Strongest join by shared files, 25 | 10 (40%) | 3 | 12 |
| Weaker join, 12 | 2 | 5 | 5 |
| No join, 8 | 1 | 0 | 7 |

Shared files are probably too weak a sign, but this was one reader and one set of tickets. Ten of the 12 unrelated
pairs involve one ticket, T-2, whose range of commits also holds the work of other tickets. Without T-2, 10 of 15
pairs are related (67%). We made that cut after we had seen the result, so it does not count.

### Rewritten lines give few joins, each of which can be checked

Here is one of them:

| | |
|---|---|
| Earlier ticket, T-27 | Undo what an agent wrote after a person had answered its question with a key in the terminal (#5590). It added 1,273 lines of code |
| Later ticket, T-31 | In the same undo, keep a person's words through the moves that an agent made (#5593) |
| What history shows | T-31 changed 84 of the 1,273 lines |

The prototype and the program in the app nearly agree on how many pairs there are:

| | Prototype | Program in the app |
|---|---|---|
| Pairs with any rewritten line | 46 | 46 |
| Pairs with 10 lines or more | 16 | 15 |
| Of these, also at least 1% of the earlier ticket's lines: drawn | not applied | 11 |

This does not show that the pairs are related. The reader had judged six of the prototype's 16 pairs for the first
rule: three were related, one was in the same area and two were unrelated. Of the program's 46 pairs, it had judged
ten: seven related, one in the same area and two unrelated.

Both unrelated pairs among the six start from T-2, and both fall under the 1%. That is no evidence for the limits,
since we chose the 10 lines and the 1% after we had seen the counts of the prototype.

## What we changed

- Shared files draw no line. A line needs 10 rewritten lines and 1% of what the earlier ticket added. Smaller joins
  are told when a person presses a ticket.
- Where two joined tickets stand far apart, a short arrow at both ends names the other ticket instead of a long
  line.

Decision `3b6b7ce5-3e49-42ce-9735-63c4ad4aa8a5` records this and says what would overturn it. Of ten lines that the
maintainer looks at, more than three would have to join work that they call unrelated.

## What this does not show

- It does not show that either line helps anyone. No person was asked or watched.
- One reader gave one answer for each pair, and nobody judged them again. It read many tickets with long lines cut
  at 500 characters.
- It does not show that rewritten lines are better than shared files. The judged pairs are few, and they were not
  drawn at random from that rule.
- It was one repository and five days, and the team that built the second rule also chose it.
- We do not know how often joined tickets stand far apart. We looked at 21 joins in the designer's copy of the page,
  and 10 of them were copied by hand from the app's screen. This is another count than the 11 in the table above. There were 41
  tickets when the app first drew the picture, and which of them the copy held was not recorded.

The scripts are not in the repository, so no command repeats this.

## Details

**Whose commit it is.** The prototype was wrong at first. A merge had put the commits of T-1 into the range of T-2,
and the prototype gave them to T-2. So T-1 had 178 added lines and T-2 had 19,992. We then took the owner of a
commit from the first-parent line, which is a branch's own line of commits. That gave 7,679 and 12,506. Our data
show the cause, since only that rule changed.

**Long lines.** When the program first ran, the repository had 41 tickets. Lines from three new ones ran down the
window side by side like tubes, the longest of them 1,460 px. In the designer's copy, 10 of 21 joins were far, which
means over 400 px or across more than one column.

**Speed.** Each time is one run. The first reading of all tickets took 5.8 s, and 5.6 s in a later build. It runs in
the background. Once it was kept, an answer took 2.5 ms. That was timed beside the 5.8 s run, at a load of 10 to 14.
We do not know the speed elsewhere.

## Sources

- Files of the trial, which are not public: `joins.py`, `joins-key.json` and `score.py` for shared files (run again
  for the first version of this post, with the same counts), `rewrote.py` and `rewrote.json` for the prototype,
  `real-answer.json` for the program in the app, and `today.json` for the 21 joins.
- The transcript of the main session: the mark, the reader's instructions and 45 answers, both runs of the
  prototype, the times and the far joins.
- The reader's transcript: its model and what it opened. Neither transcript is public.
- #5590 (T-27) and #5593 (T-31), for what the two tickets were about.
- The decision above, and commits `b88cd38295` and `ece889c0ac` (the plan).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2027-01-02, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
