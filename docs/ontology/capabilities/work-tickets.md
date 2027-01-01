---
uid: a6fa92e5-f76c-4adf-92e4-2ca59055895b
slug: capabilities/work-tickets
kind: capability
title: Work tickets
display_en: Tickets
display_ko: 티켓
domain: domains/human-workbench
elements: []
path: src/views/tickets/ui/TicketsPage.tsx
created_by: "agent:ontology-atlas-scripts"
dependencies: [capabilities/agent-session-monitor]
relation_notes: { capabilities/agent-session-monitor: "The question an open ticket shows, and the answer given there, are those of the task in Work; when that reading fails the ticket has no question." }
---

Shows the tickets agents write for their work in a repository: what each set out to do, beside what it changed, checked and left.

Nobody types a state. The page puts a ticket under what Git and the running agents say of it (`src/views/tickets/model/ticket-groups.ts:L43-L52`), and of the open ones the one whose agent waits longest for the person comes first (`src/views/tickets/model/ticket-groups.ts:L25-L30`).

## Includes
- Writing a ticket in one sentence, for an agent to take or for a branch at work without one, and answering the question of an agent that waits.
- Handing a ticket nobody took to a new task in Work (`src/views/tickets/ui/opened/StubAlone.tsx`), which takes it as it starts.
- One state for each ticket (`src/shared/lib/tickets/ticket-standing.ts:L18-L33`).
- The changed files compared with the scope that was set, by place.
- A concept of the scope under the name it has on the map now, also after a rename or a merge.
- The tickets about one concept alone, finished ones too, reached from its panel on the map (`src-tauri/src/compositions/tickets/about_a_part.rs`), and the way back to it.
- Each condition for being done, marked while the work goes on, with how it was seen and how many files changed since.
- What its agent runs now and did last, and the history of what happened to it and who did it.
- Making a ticket of what was left, or saying it is not needed.
- The tickets an opened one is linked with: whose left lines it took up and what took up its own, both ways, each with its state (`src-tauri/crates/work-tickets/src/links.rs`).
- Branches with commits that no ticket names, and what several tickets keep leaving.
- The tickets in time, those that ran at once side by side, with a line from a later one into an earlier one whose code it replaced (`src/views/tickets/ui/relations/Relations.tsx`).
- Beside that picture, what the tickets left for a person, and the places that merged tickets of one scope often changed outside it, with the tickets behind each and why they widened their scope. The map's lens shows the same lines where they stand, and each leads to the other.
- Making a ticket to settle one of these lines (`src/views/tickets/ui/relations/panel/LineWork.tsx`), and what the tickets begun since did.

## Excludes
- Starting an agent and its terminal: `capabilities/agent-session-monitor`.
- Reading and committing the changes themselves: `capabilities/repository-source-control`.
- Priorities, assignees and estimates.

## Uncertainty
- Only the page and what it is told (`src/shared/contract/tickets.ts`) were read. How a state is worked out from Git, when a later ticket counts as having replaced code, when a place counts as often changed, and the tools agents write with, were not.
