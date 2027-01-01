---
title: "Tickets: agents write down their work before, during and after it"
doc_type: spec
status: draft
area: agents
date: 2026-12-28
decisions: [4c537888]
---

# Tickets: agents write down their work before, during and after it

**In one minute.** A new item in the left navigation, **Tickets**. Before an agent changes anything it writes a ticket: what
was asked, which parts may change, what must not, how to tell that it is done. While it works it adds what it found, and at the
end what it decided, left out and did not check. A person can write one in a sentence too, for an agent to take. Atlas works out
from Git where each one stands.

## Decision

**Build, screen and all.** The owner decided on 2026-12-28, against the advice of the lead and the planner, who wanted a trial of
three days with plain files first. Their reason stands as a risk: that the next agent would begin from what was left at the same
place was tested on past work and failed, 0 of 20 where 7 were needed ("Trial 1"), so that use is not built, and no other is shown yet.

| The owner asked for | Where it went |
|---|---|
| A tool like Jira inside Atlas, for agents only | Tickets, without Jira's boards, priorities, assignees and estimates: those help people share out work, and here nobody shares it out |
| Its own item in the left navigation | Yes, after Work |
| An agent **must** make one before it works, with a scope | Atlas makes the ticket itself for a task started in Atlas. Elsewhere it can only ask, and shows the work that has none ("How far must goes") |
| Records pile up while they build | The agent adds lines as it goes; Git's facts are filled in by Atlas |
| A fixed form, so the records can be used | "The ticket" below; "What the records are for" lists the uses in order |

## Person and moment

A developer who hands changes to several agents a day (decision `1c8b10e1`). Second: someone who builds with agents and does not
read code. Several agents have worked since they last looked, and they want to know what each set out to do and what it left.

- *Request* (the owner, 2026-12-28): agents make a ticket before any work, set its scope and record as they build; people have
  no time to type tickets; the records should be of a fixed form and be used to achieve something. What they should achieve was left open.
- *Episode* (this repository): an approved request was "left for a second pull request" and lay four days until a search
  stumbled on it (decision `37f63e81`).
- *Episode* (this repository, counted 2026-12-28, see "Where the figures come from"): of 464 merged pull requests that changed
  code since 21 December, 261 say that something was not tried, checked or done. For 195 of these a later pull request changed at
  least two of the same source files. 23 of the 195 are named by number in one of those later ones. In trial 1 the
  later agent did not need the line.
- *Episode* (same count): 104 of 546 merged pull requests say in one sentence that the installed app or a real agent was not tried.
- *Episode* (same count): 69 of 388 pull requests that changed code and fewer than 100 files were opened while another open one
  changed at least two of the same source files. Whether that did harm was not looked at.
- *Belief*: that other people's projects look like this. Only this repository was counted, and its pace, 546
  merges in eight days, is unusual.

**The questions the screen must answer:** What is being worked on now, and where may it reach? What do my agents
keep leaving, and which one thing should I settle? What happened with the thing I asked for last week, and why was it done that way?

## Today

- **A store like this one was retired.** Decision `cab0d7e4` (2026-10-10) deleted 86 records of task status, written and read by
  agents alone. The last nine only corrected tasks that had stood "in progress" for weeks after they were merged. This spec reopens
  that decision, and answers its cause: **no agent and no person types a state here.** Atlas works it out from Git and from what runs.
- **Half of the form exists.** Start in Work already asks an agent to end with four headings: did, decided, left out, not
  checked (`src-tauri/crates/started-work/src/report.rs`). Atlas shows them as "What came of it" and keeps the last end in the task's
  one line. Nothing is written *before* the work.
- **The owner's agents mostly start elsewhere.** On 2026-12-28 the installed app on the owner's Mac held no started task, while
  this repository had 33 worktrees. A feature that works only for tasks started in Atlas would meet none of that work.
- **The reasons are read, the reports are not.** Other files of this repository cite 489 of its 642 decision records and 7 of its
  1,240 change notes, release lists aside (the planner's count).

## Patterns that already worked

| Pattern | Why it works, and its price | What Atlas takes |
|---|---|---|
| [Beads](https://github.com/steveyegge/beads), a tracker that agents write, moved to Trial by [Thoughtworks in November 2026](https://www.thoughtworks.com/radar/tools/beads) | Tasks survive the end of a session and an agent claims one without meeting another. Its price: a database of its own, and programs of different versions cannot share a store | The agent writes. One store that every worktree sees at once |
| [Backlog.md](https://github.com/MrLesk/Backlog.md), one Markdown file for each task, in the repository | A person can read and review it. Its price: a task lives on a branch, so by default it also searches the other branches and worktrees | Markdown that a person can open. Not on a branch |
| Closing a task with unchecked criteria needs an extra word in Backlog.md | "Done" cannot slip through | Merged never reads as done (`37f63e81`) |
| [Hooks of Claude Code](https://code.claude.com/docs/en/hooks): a program may refuse a tool call and give the reason to the agent | "Must" becomes more than a request | Slice 4, if it is needed |

Read on 2026-12-28; ideas only, no text or code. New here would be two things together: a state that nobody types, and the agent's
words beside what Git shows, by part of the product.

## Problem and alternatives

Each agent tells what it did in its own place: a pull request, a terminal, a conversation. The person cannot look over all of it at
once, and nothing says beforehand how far an agent means to go.

| Way | First week | After two months | Verdict |
|---|---|---|---|
| Nothing: pull requests, decisions, "What came of it" | Works for whoever searches | The same; trial 1 found no case where a later agent would have worked differently | **The one to beat** |
| Install Beads or Backlog.md beside Atlas | Agents have a list tomorrow | A second program; it knows neither the map nor what Git merged | Loses, but it is what a person can do today |
| A Jira-like board | Looks complete | Cards stand in the wrong column; about 30 new leftovers a day here that nobody can sort | Rejected, as in [Many agents at once](../ideas/many-agents-at-once.md) |
| An inbox of leftovers for the person | Useful on the first day | Skimmed on the second, closed by the tenth | Rejected; the planner's own first plan |
| Tickets that give the next agent what was left at the same place | Looked best on paper | 0 of 20 past cases would have gone differently | Rejected by trial 1 |
| **Tickets that agents write and the person looks over** | One list of what each agent set out to do and left | What keeps being left stands out and is settled once | **Chosen by the owner** |

### Trial 1, on past work: failed

**The belief:** an agent could have acted on what an earlier one left at the same place. Twenty of the 195 pairs were drawn at
random (seed 20261228) and read by an agent that knew neither this plan nor the mark. The planner had fixed the mark beforehand: in
at least 7 the later agent could have done something else within its own task.

**Result: 0 yes, 19 no, 1 unclear.** In 12 the open line was about another part of the shared files, in 6 the later agent already knew
it, and in 1 it could not be settled at a desk. In 5 pairs the later work had begun before the earlier one was merged.

*Limits:* the later change was simply the next one that shared two source files; the reader did not read every change in full;
"already knew" rests on texts and code, not on the agents' conversations. It says nothing of a line chosen by a person or by meaning.

The whole trial is in [its post](../experiments/2026-12-28-old-open-lines-would-not-have-helped.md).

*What followed:* handing old lines to the next agent left the design. It had been its first use and the reason for its first slice.

## The ticket

One Markdown file for each. Who fills a field is part of the form, because it decides how far the field can be trusted.

| Field | Filled by | Rule |
|---|---|---|
| `id`, `written`, `began`, `branch`, `agent` | Atlas | Never typed. `began` stands once an agent works on it. The branch follows a new one made in the same folder. The number is short, such as T-214 |
| `asked` | the person's own words, the agent's summary where Atlas did not hear them | At most 300 characters, secrets masked, and it says whose words they are |
| `from` | Atlas | The left lines of other tickets this one was made of, such as `T-460 L1`; at most 200. They are written here before they are settled there, so a line a killed program left open is settled by the next write. The agent that takes the ticket is given their words |
| `mends`, `seen_in` | Atlas, on the person's press in Relations | The line the ticket is to settle: two places, as in `may_change`, the scope other tickets had and what they changed as well; and the newest of those tickets, at most 20. No tool of an agent writes either. `mends` never gets a third item: every build reads any other count as no line, so what more a line is to say takes a key of its own. Written by hand they count only where `mends` is exactly two places, each at most 200 letters and without a hidden character; of `seen_in` the first 20 lines are read. A folder with such a name gets no ticket |
| `may_change` | agent, before | Concepts of the map, or folders and files where the map has none; a sentence is refused. It can be widened, with one line that says why; the first scope stays readable |
| `must_not_change` | agent, before | Places, as in `may_change`: Git can tell whether they were touched |
| `concept_uids` | Atlas | One line for each mention of a concept, where its note has a `uid` no other note has: `<slug as written> <uid>` for the two lists above, `<slug as written> <uid> <time>` for a widening, with that widening's own time, `<slug as written> <uid> mends` for `mends`. It says which concept was meant, so the ticket follows it through a rename, another kind and a merge; the slug stays as it was written |
| `must_not` | agent, before | At most five in words, which only a reader can check; may be empty |
| `done_when` | agent, before; whether each is met and how that was checked, as soon as it was seen and again at the end | One to five of an agent; a ticket holds up to 20, as a person's or a numbered task's. Each something that can be looked at |
| whose word a line is | Atlas | A line of another agent than the ticket's begins `(by codex)`; a text that itself begins so is written with a `\` before it, so none signs for another. An agent goes by its own name, not by the one its program connects with |
| the language of the words | agent | The one the person asked in |
| `found` | agent, during | Dated lines, added and never rewritten: a cause, a dead end, a surprise. Not a diary |
| `decided`, `left_out`, `not_checked` | agent, at the end | The report's headings, as they are today. Each `not_checked` line says who can settle it: an agent, a person, or another computer |
| changed files, commits, merged, collisions | Atlas, from Git | Shown beside the agent's words. Where the two disagree, both are said |
| settled | the person's press, or a later ticket that names the line | The line leaves *Keeps being left* |

**The state is worked out, never written:** *Not begun* (no change yet), *Working*, *Waits for you*, *At rest* (ended, not merged),
*Merged*, and *Gone* (its branch no longer exists and its work was not seen in main; a commit made after the last look and
merged as its branch went reads so too). Merged with something left out says both.

**A small job stays small.** `asked`, one `may_change` and one `done_when` are enough. A question, a review or a look through the
code needs no ticket: only work that changes files does.

### Where it is kept

**One folder for each repository, `ontology-atlas/tickets/` in the Git folder that all its worktrees share, as ordinary Markdown.**
A folder without Git has no tickets, since nothing would ever settle where one stands.

| Place | For | Against |
|---|---|---|
| In the ontology folder, committed | Travels with Git, the team sees it | An agent in another worktree sees it only after a merge, which is too late to warn it. About 70 files a day here, in every pull request |
| In the ontology folder, ignored by Git | Atlas's agents already read there | Each worktree has a copy of its own, and a worktree's removal deletes it |
| In Atlas's data | It outlives the repository | A server of another agent is not told where it is, and one Mac can hold the data of several builds of Atlas |
| **In the shared Git folder** | Every worktree, the app and any server find it by asking Git; every agent sees it at once; no merge can collide; it outlives the branch | A clone does not carry it and it goes with the repository, so it needs an export; `local-first.md` promise 3 names it |

A ticket is a record of work and never the ontology. A decision that should last is written on its concept by the person's press
([Start a task from the map](2026-12-25-start-a-task-from-the-map.md), `## Decisions`), where Git keeps it. **Export** writes chosen
tickets as Markdown files where the person says. A team's shared tickets are Later 3.

### How an agent reaches it

Two tools on Atlas's own MCP server, so any agent that is connected can use them, wherever it was started:

- `start_ticket` takes `asked`, `may_change`, `must_not_change`, `must_not` and `done_when`. It answers with the number and with open tickets that may change the same files. With `take` alone it reads the ticket a person wrote, so the agent knows the words before it says where they will reach.
- `update_ticket` adds a found line, widens the scope, marks a `done_when` point as soon as it was seen met, or closes with the four headings. A line that stands there already is not added again.

Text from another agent's ticket is quoted as data, never as an instruction.

## How far "must" goes

| Where the agent runs | What Atlas can do | Honest word |
|---|---|---|
| Started in Atlas | Atlas makes the ticket at **Start**, with the person's sentence as `asked`, and tells the agent to fill in the scope. So there is always one | Always made; the scope is asked |
| The same, if scopes stay empty (slice 4) | The run's own hook refuses the first file edit until the ticket has a scope, and tells the agent why. Today that hook answers nothing for a task. Codex: only where the person trusted Atlas's hooks | Held to it, for its file tools. A shell command can still write; Git shows that afterwards |
| Started elsewhere, connected to Atlas | One rule in the project's `AGENTS.md`, and in its `CLAUDE.md` where that does not import the first, added by the person's press, which shows the text and names the files first | Asked, not forced |
| Started elsewhere, not connected | Nothing before. Git shows a branch with commits and no ticket | One line: "3 pieces of work have no ticket", with **Ask its agent to write one** |

**Refusing is the last slice, and only if it is needed.** It would reach none of the owner's work today, since Atlas holds no
task started in it, and a gate gets forms filled in, not used: a change note is required here for every feature, and 7 of 1,240 are cited
again. If it is built and a ticket cannot be saved, the edit goes through and the row says so: a record never stops the work it is about.

## What the records are for

None of these is shown yet. What nobody uses in the first two weeks leaves the screen.

1. **What was meant stands beside what changed.** Files outside the scope stand first.
2. **Two agents learn of each other before they work, not at the merge.** Atlas's Conflicts screen sees committed work only.
3. **What keeps being left is settled once.** 104 sentences about the installed app or a real agent look like one missing habit, not
   104 tickets. **Settle this once** hands an agent the lines and asks for one rule or check, which the person merges.
4. **A leftover becomes the next ticket:** **Start** opens Work's box with it; **Not needed** ends it.
5. **Reports nobody has to write** (Later 1): what was done this week, by part of the product, from tickets and Git.

**Dropped by trial 1:** giving the next agent what earlier ones left at the same place.

## The screen

**Tickets**, `/tickets`, `g k`, in the rail's work group after Work, on a code folder. **Work** says what runs now and takes the
next message; **Tickets** says what each piece of work was for and what came of it, over all of time. A ticket whose agent runs
opens it in Work; Work shows a ticket's scope over its changed files. Neither lists the other's rows twice.

```text
Tickets        3 open · 2 things keep being left                 [ Search tickets ]
──────────────────────────────────────┬──────────────────────────────────────────────
 KEEPS BEING LEFT                     │ T-214  Show Mac heat in the menu bar
 Not tried in the installed app   14× │ Merged · 2 left out
   Settle this once                   │
 Windows names with spaces         4× │ Asked     "show what this Mac spends"
                                      │ Scope     Menu bar panel · Computer load
 OPEN                                 │ Changed   12 files · 1 outside the scope
 T-231 Keep the list beside…  Working │           src/shared/ui/meter.tsx
 T-230 Commands in the chat   For you │ Done when ✓ heat shown   ? on a Mac with no fan
                                      │ Decided   No warning sound
 FINISHED                 Today 21  › │ Left out  Fan speed        Start   Not needed
 by part of the product            ›  │ Not checked  a Mac with no fan
──────────────────────────────────────┴──────────────────────────────────────────────
```

This shows the questions and their order, not the drawing; the figures in it are made up. The drawing is made from real
merged work of this repository (`/ui-build` §0-P), at 1728 × 1085 and 1920 × 1050 first.

- For someone who does not read code, title, state, what was left and the two buttons are enough. Files and branch stand under
  **Changed**, for the developer.
- Finished tickets are folded and found by search or by part of the product. On the map, a concept's panel gets one line: "6 tickets
  here", which opens them.
- At most five things stand under *Keeps being left*, each from three tickets or more. Below that the group is not there.

## States

Website: none. The address shows the app-only page.

| State | What the person sees | What they can do next |
|---|---|---|
| No ticket yet | `empty`, with the rule's text | add the rule; start a task |
| No agent is connected | `notConnected` | open Agents |
| Reading | the page's reading mark, no zero | wait |
| The folder of tickets cannot be read | `unread`, naming the reason | try again; the files are untouched |
| A ticket is damaged or of a newer form | its row says so; the others stand | open its file |
| No Git, or Git failed | the agent's words stay; Atlas's facts say "not known" | as today in Work |
| An agent never closed it | *At rest* and "no report", never done | ask its agent; close it |
| Largest real case | 70 new a day, 25,000 a year: open ones and three days of finished ones are drawn, the rest on search | search |

## Copy

English here; the other languages go into `messages/` with the build. In Korean the rail already uses the word for "work" for Work,
so this one needs the loanword for *ticket*. The content designer tests the name with readers.

| Key | Where | English |
|---|---|---|
| `navRail.tickets` | rail | Tickets |
| `navRail.hints.tickets` | rail hint | What each agent set out to do, and what it left |
| `tickets.empty` | page | No tickets yet. Agents write one before they change files. |
| `tickets.notConnected` | page | No agent is connected to Atlas, so none can write a ticket. |
| `tickets.unread` | page | The tickets could not be read: {reason} |
| `tickets.withoutTicket` | page | {n} pieces of work have no ticket |
| `tickets.outside` | ticket | {n} files outside the scope |
| `tickets.settleOnce` | group | Settle this once |
| `tickets.notNeeded` | leftover | Not needed |

## Mistakes and edge cases

- **Two agents take the same place.** Both are told and neither is stopped: the scope is a plan, not a lock.
- **One session leads many worktrees.** A ticket belongs to a piece of work, one branch, not to a session. A subagent with its own
  branch writes its own; the others add lines to the leader's.
- **The scope is wrong at first.** Normal. Widening takes one line. A scope of "everything" is said on the ticket.
- **The person's words hold a secret.** Masked as a started task's words are today; a mask is a list and not a proof.
- **An old leftover is no longer true.** It carries its date and whether its code changed since. After 30 days untouched it can only be
  searched.
- **A text in a ticket tries to give orders.** It is quoted as data, inside the boundary used for map text.
- **The person deletes a ticket.** Its file goes, after an Undo. No branch, commit or folder is touched.

## Out of scope

Boards and columns, priorities, assignees, estimates, sprints, due dates; syncing with Jira, Linear or GitHub; agents that pick up a
ticket unasked; merging or pushing from here; tickets in organization folders.

## Slices

| Slice | True when it lands |
|---|---|
| 1 | The store and the two tools: any connected agent can start, note and close a ticket |
| 2 | The screen, on that store: list, opened ticket, a person's own ticket, leftovers |
| 3 | A task started in Atlas has its ticket from the press; the rule for `AGENTS.md` and `CLAUDE.md` is added by a press |
| 4 | Only if scopes stay empty: an agent started in Atlas is held to a scope before its first file edit |

Slices 1 and 2 land together, so that no screen stands empty and no record stands unseen.

Slice 3 stands on the new start box (`feat/new-task-anywhere`), where a start may go on in a branch that is there, and may open a
terminal with no agent:

| Start | Ticket |
|---|---|
| A sentence, a new worktree, an agent | A new one, with the sentence as what was asked |
| On a branch that has an open ticket | That ticket goes on; none is made |
| On a branch whose ticket is merged or that has none | A new one |
| A sentence, a terminal only | A new one, not begun; an agent begun there by hand is given it when it asks for a ticket on that branch |
| No sentence, or a greeting alone | None; it shows as work without a ticket once files change |

Built on 2026-12-31. The ticket is written once the worktree is made and before the agent opens, with no scope and no conditions. The
first agent that calls `start_ticket` there gives it both, its title and its name; `already_open` is then `false`. The person's first
words stay, and where the agent was asked for something else since, those words come behind them. A
branch the agent made in that folder first takes the ticket along. A switch in Settings › New task, on at first, turns it off for all
projects: Atlas then writes none, and an agent still may. A ticket that cannot be written stops nothing.

A ticket a person wrote starts from its own page: **Start in Work** puts its title and number into a new task, and that task takes the
ticket, whatever the switch says, as long as the sentence names it. On a branch with work and no ticket a person writes one with a
press. Both wait for the plan of the agent there, and keep the person's title and words.

Slice 1 changes the public MCP contract, slice 2 adds a route and slice 4 changes what an agent may do. Each is a one-way change with its
own decision record and review by places. The first record also answers `cab0d7e4`, and settles with `37f63e81` that **a task's
numbered points are the ticket's `done_when`**, so that Moru and Tickets read one store.

## Acceptance criteria

1. **Two agents learn of each other.** Given an open ticket that may change a file, when an agent in another worktree starts a ticket with
   the same file, then the answer names the first ticket and its branch, before anything is committed. *Rust test, new.*
2. **No typed state.** Given a merged branch whose ticket was never closed, then the ticket reads Merged and "no report", and no tool
   accepts a state. *Rust test, new.*
3. **Always one.** Given a task started in Atlas, then its ticket holds the person's sentence before the agent's first step, also when the agent
   never calls a tool. *Real Claude Code, new.*
4. **A record never stops work.** Given a folder of tickets that cannot be written, when an agent starts one, then it is told so and its work goes
   on, and no ticket is claimed to exist. *Rust test, new.*
5. **The person finds it.** Two people, one of whom does not read code, say from the screen alone what keeps being left and what one
   finished ticket did not check. *Walk, new.*

## Risks

- **Tickets written to please the rule.** A vague scope passes every check. Only whether somebody acts on it shows the difference.
- **Cost.** A ticket is some hundred words of the agent's output for each piece of work. Not measured; the first week counts it.
- **The agent's word.** Git disproves only part of a report. Atlas says whose word each line is.
- **A third list.** Work, Needs you and Tickets may read as one thing. If readers cannot say which to open, Tickets becomes a tab of Work.

## Forecast

45% that the owner opens Tickets on five of the ten working days after it lands without being asked: they asked for it twice, and the
only use tested so far failed. Read by the lead from the owner's word, and written here.

## Later

1. The week in one page, by part of the product. Next when the owner writes such a report by hand twice.
2. Old pull requests read into tickets once, so that a new user does not begin with nothing. Next if a new user's list stays empty in the first week.
3. A team's tickets, shared through Git by choice. Next when a second person asks.
4. Bringing a Jira or Linear issue in as `asked`, through the person's own connector. Next when somebody who uses one asks.

## Guesses

Five things in the group, three tickets each, 30 days, three days of finished tickets.

## Owner question

None open.

## Where the figures come from

`gh pr list --state merged` for 21 to 28 December 2026, 546 pull requests. *Changed code* means a file under `src/`, `src-tauri/`,
`mcp/` or `scripts/`. *Says something was not done* is a match on phrases such as "not tried", "not checked", "left out" and "did not
run", so it counts some harmless sentences and misses others. *Later* means opened after the earlier one was merged. Sharing
two files does not prove sharing a subject, which is why trial 1 had a reader. The figures of 489 and 7 citations are the planner's and were not
counted again.

The plan was made with the product-planner led through its places (`docs/engineering/agent-team.md`). Its first plan was an inbox of
leftovers, its second gave them to the next agent. After trial 1 it advised against the tab; the owner decided to build it.

## Revisions

- 2026-12-28: first draft. Trial 1 ran before it was handed in and failed, so what it carried was taken out.
- 2026-12-28: trial 2, three days of tickets written with a script, was agreed, prepared and dropped the same day: the owner wants the
  screen built now, beginning with its design.
- 2026-12-28: the store's place became the Git common folder, after six app folders were found on one Mac and the server knew none of
  them. Each done-when line may say how it was checked, and a must-not item may name a place that Git can check: the first drawing
  showed three bare "done" lines that gave a reader nothing to believe.
- 2026-12-28: the store is built. The place is the shared Git folder and not the app's data; *Gone* says that nothing was seen in
  main; places that must not change stand apart from words; each `done_when` keeps how it was checked. Neither tool asks first
  (`4c537888`).
- 2026-12-28: a review before the format shipped. The ticket follows its branch; a line names the agent that wrote it where that is
  another; `written` stands beside `began`; a turn that only reads writes no ticket; a pattern is a place only where it means all of a
  folder.
- 2026-12-28: seven runs with real agents, six of Claude Code and one of Codex, each on a small shop. All that should write a ticket did.
  Codex named a sentence as its place and closed twice; Claude opened a person's ticket by hand, since none could be read before it was
  taken; both wrote English labels for a Korean request. So: a sentence is refused, a line stands once, `take` alone reads, and the
  words are in the person's language.
- 2026-12-28: after a first use with real tickets. The time in a row is the last work of its agent (a line, a commit, its session), for a
  person's press had made an old ticket look new. The rule also goes into a `CLAUDE.md` that does not import `AGENTS.md`: where a
  project has that file, Claude Code reads `AGENTS.md` only through an import. Where only `CLAUDE.md` is there, `AGENTS.md` is made for
  Codex and Cursor, which read no other.
- 2026-12-29: after using the installed app. This repository had no ticket and seven branches without one: the sentence that asks for a
  ticket stood last in the server's instructions. It stands first now (`docs/experiments/`, 2026-12-29); Codex still needs the rule in
  `AGENTS.md`. The owner asked for a ticket that moves while its agent works, tabs, a state on every ticket, and a history of which
  agent did what on which branch; and refused the halves tied line for line, whose blocks nobody could read. So the opened ticket has
  a state, what the agent runs, three tabs and a row for each place. A place that was taken into the scope later is no longer told as
  a broken promise. Kept anew: the branch the work went on to, with its time. A designer who had not drawn it refused the first build: the
  ticket at work was nearly empty, an arc turned beside a silent agent, and a condition the agent only called done was counted. So the
  last steps stand under the paper, silence is said with its length, and only what was checked is counted.
- 2026-12-29: a condition is marked while the work goes on, by `checked` of `update_ticket`. The owner had to ask how far a ticket was:
  it showed 0 of 3 while all three had been seen, because results came only with the close. Each mark needs the words of how it was
  seen, may be taken back, and says how many files changed on the disk since; the close still says it of every condition.
- 2026-12-30: the opened ticket is laid out anew, for whoever comes back asks whether it moves and whether the last edit was tested. The
  steps left the first tab for one of their own, *Activity*; under the paper stands what was checked since the last edit. *Left* is no
  tab any more. A trail tells only the first command of a line, so `pnpm test | tail` reads there as `pnpm test`: *passed* is said only
  of a check whose whole command was seen in the row of its session, and which nothing hides behind.
- 2026-12-31: slice 3's first half is built: a task started in Atlas has its ticket. Of 50 pull requests merged on the two days before, two
  had one, so the rule alone does not bring them. A greeting makes none, and the owner asked for the switch. A review found
  that a later request in the same terminal would have stood under the first one's title; the ticket now takes the agent's title.
- 2026-12-31: a ticket follows a concept that gets another name. It named one only by its slug, so a rename, another kind or a merge
  left every ticket before it with a concept the map did not know. The slug stays as the agent wrote it, and `concept_uids` says
  beside it which concept that was. Wherever the ticket is read with a map, the concept that has the uid now stands in its place. Where that is not
  certain (no uid, one two notes share, two widenings of one second) the slug counts, as before. Where no note has the uid and the
  slug leads to a note with another one, the concept is gone: its written name is shown, and it links, matches and measures nothing.
  Each mention has its own uid, as one slug can mean another concept later. `start_ticket` and `update_ticket` write those of what
  the call names. A mention from before this gets one only at the rename or the merge: it is then taken to mean whoever has the slug
  at that rename. One whose concept was renamed earlier is not repaired.
  A rename looks at the 1,000 newest tickets alone and its answer waits at most 250 ms for them: with 30,000 of them, 1,000 on the
  same concept, the app's rename once waited 8 s. An older one without a uid keeps the old name. Between two tickets the lock stays
  free for 20 ms, so another agent's line waits no longer than alone; 1,000 tickets then take about 35 s behind the answer. The app's
  rename shows nothing where this fails, or where the app quits first: the tickets not reached keep the slug as written.
- 2026-12-31: a concept leads to its tickets. The map's panel, the filtered list and the Wiki each had, or would have had, their own
  answer to "is this ticket about it", so one rule in Rust now gives all three theirs (`about_a_part.rs`). The Wiki's own rule looked
  only at the tickets the list holds, and so missed those merged more than a week before. A top folder such as `src/` names half the
  repository and counts for nothing inside it. The places of each ticket that was read are kept in memory, at most 32 MB: with
  30,000 finished tickets the first question takes 1.5 s, as a word search does each time, and the next ones 0.06 s. What is kept is
  what the ticket says, slug and uid, so a concept that is renamed, merged or gone is asked of the map each time.
- 2026-12-31: a ticket can say which line of Relations it is to settle (`mends`, `seen_in`), so that the line can tell what came of it.
  They are written on the person's press alone, and a build that does not know them leaves them as they are.
  A place whose name would be read back as another gets no ticket, for the line would never know it. `landed_at` is Git's time of the
  commit that brought the work; where main was moved up to the work itself, that commit is older than its landing, so the log of main
  says when it moved, and without a log the time it was seen. A ticket whose landing commit main took back, by `This reverts commit`,
  settles nothing until that is taken back too. Reverts are looked for from 30 days before the first of these landings. A revert that
  names no commit, such as `Reverts #12`, is not seen. Of several commits that main was moved up to, the newest is the landing:
  a revert of that one alone takes the whole ticket back, and one of an earlier commit takes back nothing. Work merged into another
  branch of this computer that main was then moved up to by `git merge` is dated by that move as well; a merge made elsewhere and
  fetched is as old as Git says. `start_ticket` does not tell the agent the two places nor `seen_in`: its answer
  has no field for them.
- 2027-01-01: `start_ticket` answers the two places of a ticket made from a line of Relations as `settles`, and still not `seen_in`
  (`f14174c5`). A revert that names only the pull request, as `Reverts #12` or `Revert "… (#12)"`, takes a landing back where the
  subject of the landing commit ends with that number.
