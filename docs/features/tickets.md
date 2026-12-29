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
known** (the branch is gone, or the file cannot be read), then what was merged,
by day. An open ticket is a whole slip with its number and state, since when, and
the question or, in this order, how many changed files lie outside its scope, the
open tickets that share its files or places, and its own places; the others take
one line that begins with the mark of their state.

**Every ticket has a state**, one word with its own small ticket as its mark, the
same in the list and at the head of the opened ticket. Nobody sets it.

| State | When |
|---|---|
| Not begun | No agent took it, or the one that did changed nothing yet and is not at work |
| Working | Its agent works |
| Waits for you | Its agent asked something |
| At rest | Not closed, and nobody is seen at work on it |
| To merge | Its agent closed it, and main does not have the work; the program may still be open |
| Merged | Main has it |
| No branch | The branch is gone and nothing says it was merged |
| Not known | Git could not tell, or the file cannot be read |

- **It goes on by itself.** While the page is visible it asks every 1.5 seconds
  whether anything changed and reads again only then. A row that moves is seen to
  move; the ticket that is open stays open wherever it goes.
- **Find** searches every ticket of the repository, old ones too, by its words.
- At its foot stand **Work without a ticket** and **Left again and again**, each
  with its number, and neither where there is nothing.
- `↑` and `↓` walk the rows, `Enter` opens one, `Esc` ends the search.

## An opened ticket

The bar names its number, the agent that took it (Claude Code, Codex, Gemini and
the others by name and mark), its branch and when it began. Under its state stand
the words it was asked in and three tabs; the tab a person chose stays as they go
from ticket to ticket.

**While its agent works it moves by itself.** Its files are read every 3 seconds
instead of 10. Beside the state stands what the agent runs (*Running tests*, the
command, for how long), once a step has taken 3 seconds, so that it does not
flicker through short ones; where nothing has happened for a minute, that is said
with how long ago the last step was. Under the paper stand its last six steps, the
newest first, with how long each took and which failed. A file that changed in the
last 30 seconds is lit and stands in the row of its place, with how long ago.
Steps are read as Work reads them, under Work's two switches (session list,
steps); with either off, or for an agent whose steps Atlas cannot read, the state
alone tells that it works.

- **Plan and result** is one paper. The stub has what was promised: each condition
  for being done with its result and how it was seen, how many were checked (one the agent only called done is not
  counted), and what
  must stay as it is. The agent marks a condition while it works, as soon as it has seen it met; one
  that is met says how many files of the work changed after it was seen. A place there that was taken into the scope later says when,
  and is no broken promise. The body has a row for each place that changed: files,
  lines added and removed, and one file by its name; a press shows its files.
  Places without a change share one line. Files outside the scope stand below in
  amber with the place they belong to. Where the scope names nothing, or names a
  concept the map does not have, nothing is called outside: those files stand under
  *Files not compared with the scope*. While the work is open a seam joins the
  halves; one that merges while it is open tears once.
- **Under the paper**, *Why it was done this way* has what the agent decided and
  found, and first what it did, where it wrote that down (*What and why*). *What
  T-460 wrote* has the lines of other tickets this one was made of.
- **What waits** stands over the tabs: the question of a task started in Atlas,
  answered in place by a press or in words. A question with several parts, or one
  Atlas does not know, is answered in Work.
- **Left** (a tab only where something was) lists what the agent did not do or check, and who can settle it. A
  press makes a ticket of a line or says it is not needed; both show under the
  list and can be undone, also once the ticket that was made is deleted. A line that three tickets or more left
  leads to all of them.
- **History** tells all that happened on one line of time, the newest first: when it was written, who
  began it on which branch, each time its scope grew and why, a branch it moved to,
  what was found, each look at a condition and what it showed, its commits, each of which opens in Git, how it was closed and
  its merge.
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
