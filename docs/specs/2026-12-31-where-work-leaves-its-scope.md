---
title: "Where work leaves its scope: a relations tab in Tickets"
doc_type: spec
status: draft
area: agents
date: 2026-12-31
decisions: [e24e4d77]
---

# Where work leaves its scope: a relations tab in Tickets

**In one minute.** Tickets gets a second tab, **Relations**. It draws the parts of the product, not the tickets: a line runs from the part a
ticket was meant for to a part it changed as well, once that happened often. At most five lines are named. A press on one opens the reasons agents
wrote and the tickets behind it; one more press writes a ticket that settles it, and later the line says what came of that. What agents leave again
and again moves here too. With a handful of tickets the tab shows the tickets themselves and no figure.

## Decision

**Build, all five slices, in one integration branch.** The owner chose all of it on 2026-12-31, over the planner's and the lead's advice to build slice 1
alone. This spec holds slices 1, 2 and 4; [the second](2026-12-31-what-a-ticket-came-from.md) holds 3 (one ticket's line of work) and 5 (the lines on the map).

| The owner asked for (2026-12-31, translated) | Where it goes |
|---|---|
| Tens of thousands of tickets, finished ones included | An index read once, then only what moved; parts are drawn, never 30,000 marks |
| Analyse the relation map of those tickets | Relations between parts, with tickets as the evidence; what one ticket came from and led to stands on that ticket |
| Turn it into some kind of indicators | One: *often outside its scope*. The others are dropped with their reason below |
| An inner tab | A tab of the Tickets page, no new rail item |
| Nothing slower, nothing less accurate | The list, its stamp and its reads stay as they are; the index has budgets of its own |

**Where this departs from the request.** Tickets hardly relate to each other: the only link Atlas writes between two is a left line that another
took up. A picture of 30,000 tickets would be a hairball of guesses, so the drawn relations are between parts.

## Person and moment

A developer who hands several changes a day to agents (decision `1c8b10e1`). They wonder why work in one part always takes longer than they
thought, or are about to hand over the next change there.

- *Request*: the owner's words above. *Belief*: the same surprise keeps coming in the same places, and nobody sees it one ticket at a time.
- **No episode found.** Nobody was observed needing this.
- *Limit today*: tickets are few. Of 50 pull requests merged on 29 and 30 December two had one; since 31 December a task started in Atlas always has one.

## What a ticket can prove

| Relation | Source | Standing |
|---|---|---|
| Meant for A, changed B too | the first `may_change`; the files between `base` and `commit` | certain, where every file can be placed |
| The scope was widened into B, and why | `## Widened`, with time and the agent's words | certain that it was, the reason is the agent's word |
| Took up what another left | `from` and `## Settled` | certain, written by Atlas |
| Left the same kind of thing | the label of a left line | the agents' own naming |
| Was written to settle a line | `mends`, new (*What came of it*) | certain, written by Atlas on the person's press |
| Blocks, depends on, duplicates, was caused by | nowhere | **not known, and not guessed** |

**Rests on** `integration/concepts-tickets-and-work-files-2026-12-31`, not on main yet: a ticket keeps the uid of each concept it names. Without it a renamed concept breaks in two here.

## The indicator

**Often outside its scope, A to B.** Over the tickets merged in the last 90 days:

- *n*: those whose first scope names A, and whose changed files can all be placed.
- *k*: those of *n* that changed B, where B lies outside that first scope, widened later or not.
- Told as "188 of 377", never as a percentage, a grade or a rank of people or agents (`889161ed`, `b9dba267`).
- A place is a concept of the map, else the code folder the file is in. The map is asked when the tab is drawn, so a new concept counts at once.
- **Tests, documents and translations never count.** 93% of 1,241 code changes in this repository touch one of them.

It is **not shown** where n < 8, k < 5, k/n < 1/3, B is not at least twice as common there as in all counted tickets, or more than a fifth of all
tickets change B. Lines stand by share, then by count. Five are named and drawn; the weaker ones that pass are listed behind one press and drawn only when pressed. Tickets without a scope, or with the whole repository as theirs,
are counted aloud and compared with nothing; where they are more than a third, the tab says so instead of a figure.

**It tells the past.** The same rule over this repository's history foretold the next month in 27% to 41% of the works, where the mark set
beforehand was half ([research](../research/2026-12-31-what-ticket-relations-can-tell.md)). So the words never say it will happen again, and no agent is told of it, but for the one that takes a ticket a person made from the line: it is told the two places, as the past (`f14174c5`).

**Dropped**: all files outside the scope (fires on 93%); parts that change together (138 pairs, 2 not chance); hubs and critical paths (no ticket says what
blocks what); durations, counts a week, agents compared (a score of the worker); similar tickets and causes (a guess that reads as a fact); everything left, by part (the inbox the Tickets spec rejected).

## What came of it (slice 2)

- The ticket that the act writes carries one new front-matter key, `mends: [A, B]`, with each place in the form the ticket's scope uses, and `seen_in`, the
  newest 20 tickets behind the line. Both places are read through today's map, so a folder that has since become a concept is still that place. A page of `v1` keeps keys it does not know, so an older Atlas reads and writes such a ticket unharmed.
- Until it is merged the line names it with its state as the list has it ("T-812 · Not begun"), as a press, and offers no second act. If it is deleted or its branch is gone, the acts come back. The ticket itself shows the line it settles.
- Once T-812 is on main the line says **"Since T-812, 1 of 9"**: the same count over tickets for A *begun* after it landed. Raw numbers from the first
  one on, also "0 of 2", and before the first "No ticket for A since".
- For 90 days after it landed the line stays, whatever the limits say of it: clean tickets lower the share, and it must not vanish on its best day.
- With 8 or more since, and fewer than a third of them, the line leaves the five for **Calmer now**, below. With 8 or more and still a third, it stays, and the acts come back.
- It says since, never because.

## Left again and again (slice 4)

- The groups that stand at the foot of the list today (`keeps_left.rs`: the last 30 days, three tickets or more, five groups) stand in this tab under the lines,
  with today's name, words and one ticket that settles all of it. The rule and the read stay: they come with the list, so they show in every state of the tab: while the index is being read, with no merged ticket, with few, and where no line can be told.
- The entry at the foot of the list goes. *See all* on an opened ticket's line leads here. `?view=left-again&about=` goes on working and lands here.
- They are not drawn on the picture: a label is the agents' word, not a place.

## Flow

1. When the person opens **Relations**, Atlas draws the parts with the most tickets and up to five numbered lines, with the same lines as a list beside it, then *Calmer now* and *Left again and again* where there are any.
2. When they press a line, Atlas dims the rest and says: "188 of 377 tickets for Orders also changed `api/webhooks/`", how many widened their scope with a
   reason, the reasons in the agents' words, and the tickets, 50 at a time.
3. When they press a ticket, it opens in the list's tab. This adds a step to the history, which opening a row of the list does not, so Back leads to the same line.
4. When they press **Put on the map** (B is no concept), **Link on the map** (it is one) or **Take the code apart**, Atlas shows the ticket it
   would write, word for word. **Write the ticket** writes it as *New ticket* does, and the person stays on the line, which now names it. Nothing else changes.
5. When they press a part, Atlas shows the lines from it and to it, or says that work there seldom leaves its scope, or that it has too few tickets to compare. **All parts** lists every part with its number of tickets, by words too, so those not drawn are reached.
6. **Show on the map** opens the same line on the map (slice 5).

## States

Website: none, as for the page today.

| State | What the person sees | Next |
|---|---|---|
| No ticket | the Tickets page's first screen, no tabs | add the rule, start a task |
| Tickets, none merged yet | "Relations begin with the first merged ticket", and how many are open | the list |
| None merged in the last 90 days, some before | that, and when the last one was | the list |
| Every part under 8 | the newest 20 merged tickets, each with where it was meant for and where it went; which part is nearest to 8 | go on working |
| Enough tickets, no line | "No work often leaves its scope", and the parts | nothing |
| No group left again | that heading is absent, never "none" | nothing |
| Reading for the first time | how many of how many were read; lines appear only when all are read; the groups stand already | wait or leave; it goes on |
| Some changes cannot be read | their number, and why: Git no longer has the commits | nothing; the rest stands |
| No map, or the map is unread | folders in place of concepts, and a line that says so | open the map |
| More than a third without a usable scope | that number, and no line | the rule for agents |
| The index cannot be written | the same tab, read anew each time | nothing |
| Largest | 30,000 tickets: at most 14 parts drawn, first those with a line, then those with the most tickets | All parts |

## Copy

| Key | Where | English |
|---|---|---|
| `tickets.tabs.list` / `.relations` | page tabs | List / Relations |
| `tickets.relations.title` | head | Where tickets often leave their scope |
| `tickets.relations.basis` | under it | From {n} tickets merged in the last 90 days |
| `tickets.relations.line` / `.said` | list, opened | {k} of {n} / {k} of the {n} tickets with {a} as their scope also changed {b} |
| `tickets.relations.none` / `.noneMerged` / `.noneLately` | calm, new, old | No work often leaves its scope / Relations begin with the first merged ticket / No ticket was merged in the last 90 days |
| `tickets.relations.few` / `.nearest` | few | Only {n} merged tickets so far, so here they are one by one / {a} has the most, {k} |
| `tickets.relations.onIt` / `.since` / `.sinceNone` | slice 2 | {ticket} · {state} / Since {ticket}, {k} of {n} / No ticket for {a} since {ticket} |
| `tickets.relations.calmer` | slice 2 | Calmer now |
| `tickets.relations.allParts` / `.tooFew` | parts | All {n} parts / {n} tickets so far, too few to compare |
| `tickets.relations.putOnMap` / `.link` / `.takeApart` | acts | Put on the map / Link on the map / Take the code apart |
| `tickets.leftAgain`, `tickets.again.*` | slice 4 | as today |

The Korean drafts go straight into `messages/ko`. The planner preferred *Insights*, the word GitHub and Linear use; *Relations* is the owner's own.

## How it is read, and what it costs

- **An index of its own** in the app's cache folder, one file for each repository: number and file stamp, first scope, widened places, `mends`, times,
  and the changed files by id. It is rebuilt from the tickets and Git at any time and is never canonical.
- **Built when the tab or its map lens is first opened**, off the page's thread, and brought up to date as it opens again: list the folder, read what moved.
  Nothing runs on a clock and nothing at rest. The list's stamp, asked every 1.5 seconds, does not touch it.
- **Git is asked once for all**: `diff-tree --stdin` over every new pair of `base` and `commit`. The landing commit is no substitute: an integration merge
  holds the work of several tickets. Where Git cleared a squashed branch away before the first read, that ticket stays uncounted, aloud.
- Measured with made-up tickets on Linux, four cores, **not on a Mac**: 30,000 take 2.2 s and Git 4.2 s the first time, 0.05 to 0.17 s after, about 6.5 MB on disk; 50,000 take 4.0 s (Git not measured), then 0.08 to 0.33 s.

## Out of scope

Boards, priorities, links typed by hand, other trackers; offering an agent a line unasked; a figure per agent or person; other repositories.

## Acceptance criteria

1. **The figure is right.** Given planted tickets with known scopes and changes, tests and translations among them, then n and k are the planted ones, and a line under any limit is absent. *Rust test, new.*
2. **The list is no slower.** Given 1,000 and 30,000 tickets, the list, its stamp, search and an opened ticket take what they took before, within the spread of 21 runs. *`tickets::measure_tests`, extended.*
3. **It opens at once.** Given 30,000 tickets and a built index, the tab has its answer within 0.5 s on the owner's Mac; the first build shows its progress and may be left. *Measure, new.*
4. **A rename or a new concept loses nothing.** Given a concept renamed between two tickets, both count for it; given `mends` that names a folder which then became a concept, its line keeps its *since*. *Rust test, new.*
5. **Since is right.** Given T merged between tickets for A, only those begun after it landed count, from a worktree that stood at a commit no older than that; one begun before and merged after does not; and a line that falls under a third by them is still there for 90 days. *Rust test, new.*
6. **An older Atlas keeps `mends`.** Given a ticket with it, a line added by a build that does not know the key leaves it as it was. *Rust test, new.*
7. **Nothing left behind.** Given groups that were left again, each is reached from the tab, from an opened ticket and from the old address, and settling them works as before. *`tests/e2e/tickets/`, extended.*
8. **Every state has its words.** Each row of *States* is drawn from a fixture and looked at in English and Korean. *`pnpm ui:look`.*

**Not a gate, a tuning.** Once 50 merged tickets have a usable scope, the owner reads up to ten lines and marks each *new to me* or *knew it*. That sets the
words, the limits and the order; it does not decide whether the tab stays.

## Risks

- **It says what everybody knows.** Many lines in this repository join a screen and its own engine. So: five lines, and the act is named by what is
  missing. Of 28 lines there, 21 lead to a part where no concept has its file: the likely finding is "the map has no name here", which Atlas can mend.
- **Agents write wide scopes to be safe**, and nothing is ever outside. The share without a usable scope is on the screen.
- **Left again and again is seen less**, one tab further. It has no number on the tab: a number there would read as unread work.
- **It reads as blame.** No agent, no person, no colour of alarm, no percentage.

## Forecast

35% that the owner opens Relations unasked in the second week after 50 usable tickets have landed. Read from the owner's word, by the lead.

## Guesses

90 days, 8, 5, a third, twice, a fifth, five lines and 14 parts were chosen on this repository's commit titles, not on tickets.

## Revisions

- 2026-12-31: first draft, with the product-planner's first plan (the act on the map, what came of it, the rule against parts that go with everything).
- 2026-12-31: the owner chose all five slices at once. Slices 2 and 4 filled in, 3 and 5 in a second spec; reading ten lines no longer decides whether it is built.
- 2026-12-31: the product-planner read all of it: a settled line no longer vanishes, a new concept keeps its line, the ticket's own state is named, Back is defined, the groups stand in every state, all parts can be reached.
- 2026-12-31: an old change is placed on the map of today, and a module that moved with its concept made a false line of ten in ten. Two rules
  end that. A changed file that is there no more, and that no concept cites, is never outside. A ticket for a concept that changed nothing the
  concept has today has nothing outside, since the concept may have had other files then. Each concept of a scope is judged by
  itself, so a change in another place of the scope hides no miss. Both still count in *n*. **The price**: a ticket that
  truly went wholly elsewhere is not seen, so a figure can be too low. What is left: a concept that gave up some of its files to a place in
  another folder, while the ticket also changed what it kept, still reads as outside. A ticket with more than 40 places, or one that cannot be
  read, has no scope. At most a hundred weaker lines are told, with the number of the rest.
- 2026-12-31: the second of those two rules hid nearly every line of a concept. On 900 commits of this repository, with the concepts that cite a
  commit's folder as its scope, 11 lines became none, and 11 became 2; the lost ones were true. A concept is now judged by what it cites today
  and by what it gave up since the ticket began, read once from the lines that went from the map's notes in Git: its path, the files its text
  names, and what it contained. A ticket that touched none of that went elsewhere, and is counted so. Where Git does not tell (the map is in no
  repository, a note is not followed or was made after the ticket began under a name that leads to no earlier one, the history is cut
  short), the rule above stays for that concept, and the page says so. The time that counts is the earliest of when the ticket began, when
  the commit was made that its worktree stood at then (`start`), and when the one was that its changes are counted from (`base`), which moves on as
  the worktree takes main in; where Git cannot tell one of them the rule above stays. A file right in the folder of one a concept cites or gave
  up is the concept's too, while no concept cites it: only by its own `path` and list, not by files its text names nor by what it contains. **What is left**: a commit whose clock is wrong by days can end the reading of the history early.
- 2027-01-01: the agent that takes a ticket a person made from a line is told its two places, since the press promises that the ticket names both. They
  come as the past and as no permission to change more; no line is offered to an agent unasked (`f14174c5`).
- 2027-01-02: the picture of parts and the table of few tickets left the tab, refused by the owner. Its lines and what comes
  of them stand as a list behind a press ([Relations as one picture](2027-01-02-tickets-in-time.md), `3b6b7ce5`).
