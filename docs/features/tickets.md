---
title: Tickets
doc_type: feature
status: current
area: agents
routes: [/tickets]
---

# Tickets

**Tickets** shows, for one Git repository in the installed app, what each agent
set out to do, what it did, and what it left. Agents write the tickets; a person
may write one in a sentence for an agent to take. Nobody types a state: Atlas
works it out from Git and from what runs. The plan, and why it is so, is
[the Tickets spec](../specs/2026-12-28-tickets-agents-write.md).

It is on a codebase folder's rail after Work (`g k`), with a list on the left and
the opened ticket beside it. No chat panel opens beside it.

## The list

What needs the person comes first: **Open tickets**, those whose agent waits
before those at work and those at rest; then **Not taken yet**, then **State not
known** (the branch is gone, or the file cannot be read, with the reason at the
end of its row), then what was merged, by day. An open ticket is a whole slip
with its number, how long it waits or works, and the question or, in this order,
how many changed files lie outside its scope, the open tickets that share its
files or places, and its own places; the others take one line. A ticket its agent
closed and main does not have begins with **Done · not merged** and does not count
as worked on, though the agent's program may still be open. The opened ticket says
the same beside the time.

- **It goes on by itself.** While the page is visible it asks every 1.5 seconds
  whether anything changed and reads again only then. A row that moves is seen to
  move; the ticket that is open stays open wherever it goes.
- **Find** searches every ticket of the repository, old ones too, by its words.
- At its foot stand **Work without a ticket** and **Left again and again**, each
  with its number, and neither where there is nothing.
- `↑` and `↓` walk the rows, `Enter` opens one, `Esc` ends the search.

## An opened ticket

One paper with two halves on the same lines: what was set at the start, and what
was done. While the work is open a seam joins them; once it is merged the halves
stand apart, and a ticket that is open when that happens tears once.

- **Scope.** Each place the agent said it may change, and opposite it the files
  that changed there, a block each, longer the more lines changed. Where the scope
  was widened, the time and the reason stand over the added places. Files outside
  stand below in amber with the place they belong to. Where the scope names
  nothing, or names a concept the map does not have, nothing is called outside:
  the files stand under *Files not compared with the scope* in the ordinary ink.
- **Not to change** is compared with Git where it is a place, and says so where
  it is not. **Done when** has the agent's result for each condition, and tells
  one it looked at from one it only calls done.
- **What waits** stands over the paper: the question of a task started in Atlas,
  answered in place by a press or in words. A question with several parts, or one
  Atlas does not know, is answered in Work.
- **Left** lists what the agent did not do or check, and who can settle it. A
  press makes a ticket of a line or says it is not needed; both show under the
  list and can be undone, also once the ticket that was made is deleted. A line that three tickets or more left
  leads to all of them.
- **Why it was done this way** has what the agent decided and found. Where it also
  wrote what it did, those lines come first and the part is called **What and why**.
- **What T-460 wrote** has the lines of other tickets this one was made of, each with the way to its ticket. The head
  names those tickets where it would name whose words the ticket was asked in.
- A line another agent than the ticket's own wrote names it quietly at its end,
  *by Codex*. The ticket's own agent is not named on a line.
- The one press at the top right opens the task in Work while it waits or works,
  and the changes in Git once it is merged.

A ticket nobody took has the words to say to an agent, with Copy. One whose branch
is gone says so, and shows the command that brings back its last commit. One that cannot be
read shows its text as it is and the way to its file. Deleting a ticket offers
Undo, which opens it again.

## The other pages

- **New ticket**: one sentence, at most 300 characters. What is half written
  stays while the person is on another screen, until Atlas quits.
- **Work without a ticket**: branches with commits that no ticket names, and what
  to say to their agents.
- **Left again and again**: what three tickets or more left in the last 30 days,
  under one name each, and one ticket that settles all of it.
- **The first screen**, while there is no ticket: the rule that asks agents for
  one, word for word, and the press that adds it to `AGENTS.md`, which it makes
  where there is none, and to a `CLAUDE.md` that does not import the other. It names
  each file it goes to, of a link the file it leads to, and one that has it already. Only an agent that is connected to Atlas can write
  a ticket, so a line under the press says so and leads to Agents. It is left out where `.mcp.json` or `.codex/config.toml` of the
  repository connects one; a connection in an agent's own settings cannot be read.
- **A folder in no Git repository** has no place for tickets, and the page says that
  instead of a failed read.

In a window where list and ticket do not both fit (a page under 1208 px) the page
shows one of them, and a button in the title bar brings the list.

## Where it is

`src/views/tickets/` is the page, `src/shared/lib/tickets/` its reads and writes,
`src/shared/ui/paper-ticket/` the paper. Tickets are files in the repository's Git
folder; Rust reads, writes and judges them (`src/shared/contract/tickets.ts` is what
it tells the page), and the page keeps only which ticket was open and the
half-written sentence, in memory.
