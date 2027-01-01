---
title: "Shared files did not show that two tickets belong together"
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

# Shared files did not show that two tickets belong together

## Question

What may a picture draw as a line between two work tickets? Not "they changed the same files": a reader called only
10 of 25 such pairs (40%) a follow-up or a repair, and the bar was 70%. We draw a line where a later ticket replaced
or removed code lines the earlier one had added. That is a fact of line history; that it means related work is not
proved.

## Why it mattered

The Relations tab was about to be redrawn as one picture of tickets in time. A line that joins unrelated work
misleads at a glance.

## Method

Both ways ran on this repository's own tickets: 33 over five days, 31 of them merged.

- **A, shared files.** A script joined each ticket to the one before it that changed the same file, leaving out
  tests, documents and translations. Each later ticket kept its strongest join, rare files weighing more: 25 pairs.
  Mixed in were 12 weaker joins drawn at random and 8 pairs with no join.
- **The reader** was one fresh agent, told neither the rule nor which pairs it had made. From the ticket texts it
  answered *continues*, *repairs*, *same area* or *unrelated*; the first two count as related.
- **The bar** came first: at least 14 of 20 joins drawn at random. We judged the 25 strongest instead and kept
  the 70%.
- **B, rewritten lines.** From Git® line history: how many code lines that one ticket added did another replace or
  remove? A prototype script came first, then the engine in the app. B had no bar.

The environment block was read afterwards, on the same machine.

## Results

**A failed.** That shared files are too weak a sign is **likely**: one reader, one set of tickets.

| Pairs | Related | Same area | Unrelated |
|---|---|---|---|
| Strongest shared-file join, 25 | 10 (40%) | 3 | 12 |
| Weaker join, 12 | 2 | 5 | 5 |
| No join, 8 | 1 | 0 | 7 |

Ten of the 12 unrelated pairs involve T-2, whose commit range holds other tickets' work. Without T-2, 10 of 15 are
related (67%). We made that cut after seeing the result, so it does not count.

**B gives few lines, each a checkable fact**: T-31 changed 84 of the 1,273 lines T-27 added.

| | Prototype | Engine |
|---|---|---|
| Pairs of any size | 46 | 46 |
| Pairs of 10 lines or more | 16 | 15 |
| Also at least 1% of the earlier ticket's lines: drawn | not applied | 11 |

**B is not shown to mean "related" either.** The reader of A had judged six of the prototype's 16 pairs: three
related, one same area, two unrelated. Both unrelated ones start from T-2 and fall under 1%, but we set the 10 lines
and 1% after seeing the prototype's counts, so that is no evidence for the rule. Of the engine's 46 pairs, the reader
had judged ten: seven related, one same area, two unrelated.

**Speed.** The engine's first read of the whole store took 5.8 s in one run and 5.6 s in a later build, in the
background. Once kept, the answer took 2.5 ms, timed beside the 5.8 s run at a load of 10 to 14.

**Two things were wrong first.**

- *Whose commit.* A merge had put T-1's commits in T-2's range, and the prototype gave them to T-2: 178 added lines
  for T-1, 19,992 for T-2. Taking the owner from the first-parent line gave 7,679 and 12,506. The cause is **shown**:
  only that rule changed.
- *Long lines.* When the first build ran, the store held 41 tickets. Lines from three new ones ran down the window as
  parallel tubes, the longest 1,460 px. In the designer's copy, 10 of 21 joins were far: over 400 px, or across
  more than one column.

## What we changed

- Shared files draw no line. A line needs 10 rewritten lines and 1% of what the earlier ticket added; smaller joins
  are told on a press.
- A far join ends in a short arrow with the other ticket's number, at both ends.

Decision `3b6b7ce5-3e49-42ce-9735-63c4ad4aa8a5` records this and what would overturn it: of ten lines the owner looks
at, more than three join work they call unrelated.

## What it does not show

- That either line helps anyone. No person was asked or watched.
- That it holds elsewhere: one repository, five days, and the team that built B chose it.
- How steady the reader is: one reader per pair, one answer, no second judge. It read many tickets with long lines
  cut at 500 characters.
- That B beats A. The judged pairs are few and not drawn at random from B.
- How often far joins occur: of the 21, 10 were copied by hand from the app's screen.
- Speed elsewhere. Each time is one run.

The scripts are not in the repository, so no command repeats this.

## Sources

- Local files: `joins.py`, `joins-key.json`, `score.py` (A; run again for this post, same counts), `rewrote.py`,
  `rewrote.json` (prototype), `real-answer.json` (engine), `today.json` (the 21 joins).
- The lead's transcript: the bar, the reader's brief and 45 answers, both prototype runs, engine timings, far joins.
- The reader's transcript: its model and what it opened.
- The decision above; commits `b88cd38295` and `ece889c0ac` (the spec).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.
