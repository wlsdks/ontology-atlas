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
the opened ticket beside it. No chat panel opens beside it. Two tabs stand in the
title bar once there is a ticket: **List**, which is this, and **Relations**, which
has what several tickets share. Each tab gets back what was open on it, and the page
opens on the one that was left.

## The list

What needs the person comes first: **Open tickets**, those whose agent waits
before those at work and those whose agent ended; then **Not taken yet**, then **State not
known** (the branch is gone, or the file cannot be read), then what was merged,
by day. An open ticket is a whole slip with its number and state, since when, and
the question or, in this order, how many changed files lie outside its scope, the
open tickets that share its files or places, and its own places; the others take
one line that begins with the mark of their state.

**Every ticket has a state**, one word with its own small ticket as its mark, the
same in the list and at the head of the opened ticket. Nobody sets it.

| State | When |
|---|---|
| Not begun | No agent took it |
| Working | Its agent works |
| Waiting for you | Its agent asked something |
| Agent ended | Not closed, and nobody is seen at work on it: what Work calls just ended |
| To merge | Its agent closed it, and main does not have the work; the program may still be open |
| Merged | Main has it |
| No branch | The branch is gone and nothing says it was merged |
| Not known | Git could not tell, the file cannot be read, or the agent says nothing of itself, as where the session list is off |

- **It goes on by itself.** While the page is visible it asks every 1.5 seconds
  whether anything changed and reads again only then. A row that moves is seen to
  move; the ticket that is open stays open wherever it goes.
- **Find** searches every ticket of the repository, old ones too, by its words.
- **Older tickets**, those that ended more than three days ago, are counted under the last row. A press there brings
  the 50 newest of them under the day they were merged, and the next 50 after that; those nobody saw merged stand last.
  Opening Find brings the first of them too, so they can be looked through before a word is typed.
- **The tickets about one concept.** A concept's panel on the map leads here
  (`/tickets?place=<slug>`). The list then holds only the tickets about that concept,
  finished ones too, in the usual groups, and the first one is open. A ticket is about a
  concept when its scope, later additions included, names the concept, or names a path
  that is its code, lies in it or holds it. A single folder at the top of the repository,
  such as `src/`, counts only where it is that code or lies in it; a place that must not
  change does not count. A concept is meant as it was where the ticket named it, whatever
  has its name now, and one that is gone has no tickets. The same rule gives the panel its number and the Wiki its *From
  tickets*. Where the search stands, the concept's name now leads back to the map and the
  cross brings the whole list back beside the ticket that is open. **Tickets** in the rail
  always opens the whole list. Where the page has room for the list or a ticket alone, the
  list stands first until one is chosen, and the button that brings it back says **This
  concept's tickets** with their number. A read that fails is said there and tried again.
- At its foot stands **Work without a ticket** with its number, where there is any.
- `↑` and `↓` walk the rows, from one group into the next and on from a row that was
  pressed, `Enter` opens one, `Esc` ends the search.

## An opened ticket

The bar names its number, the agent that took it (Claude Code, Codex, Gemini and
the others by name and mark), its branch and when it began. Under its title stands
what goes on now: what the agent runs and for how long (*Running tests for 14 s*),
once a step has taken 3 seconds, so that it does not flicker through short ones; how
long nothing has happened, once that is a minute; else the state. Then come the words
it was asked in and up to three tabs. The tab a person chose stays as they go from
ticket to ticket, past one that does not have it.

- **Plan and result** is one paper. The stub has what was promised: each condition
  for being done with its result and how it was seen, how many were checked (one the agent only called done is not
  counted), and what
  must stay as it is. The agent marks a condition while it works, as soon as it has seen it met; one
  that is met says how many files of the work changed after it was seen. A place there that was taken into the scope later says when,
  and is no broken promise. The body has a row for each place that changed: how many files,
  and the lines added and removed. Places outside the scope come first, marked *Not in
  the plan*. The pointer or the focus on a row names one of its files, and a press shows all of them.
  Under the files of a concept the map has, **Show on the map** opens it there.
  Places without a change share one line. Where the scope names nothing, or names a
  concept the map does not have, nothing is called outside: those files stand under
  *Files not compared with the scope*. A concept that was renamed, got another kind or was
  merged since stands under the name it has on the map now, here, in the list and in a search, which finds it by either name.
  One that is gone while another concept has its name keeps the written name, marked as not on the map, and links to nothing.
  While the work is open a seam joins the
  halves; one that merges while it is open tears once. Where the page is under 720 px
  wide the stub stands over the places.
- **Checked since the last edit**, under the paper while the agent works, holds each kind of
  check (tests, types, lint) against the file of the ticket that changed last on the disk, by whatever
  changed it. A check that began before that needs a new run. *Passed* is said only
  where nothing can hide a failure: the check ended without an error, in the foreground, and its whole
  command, as the agent wrote it, has no pipe, `;`, `||`, `&`, `!` or second line. Any other that
  ended reads *Ended, outcome not known*; so does one whose whole command Atlas did not see, for a session
  tells those of its last eight steps alone. A test that passed does not hide another
  that failed since. A file that was deleted has no time on the disk, so a deletion after a check is not noticed.
- **Activity** has the last 15 minutes and never more: one sentence of what they come to, the
  steps on a line of time by reading, edits, checks and commands, and each step
  under it with its command and how long it took. A block names its step under the pointer or with the focus and lights
  its line; `←` and `→` walk the blocks. The line of time moves when a step comes, or every 10 seconds.
  The tab is there while the agent works and Atlas can read its steps.
- **Under these**, *Left to do* lists what the agent did not do or check, and who can settle it. A
  press makes a ticket of a line or says it is not needed; both show under the
  list and can be undone, also once the ticket that was made is deleted. A line that three tickets or more left
  leads to all of them in Relations, and Back to the ticket. *Why it was done this way* has what the agent decided and
  found, and first what it did, where it wrote that down (*What and why*).
- **Linked tickets** stands last, only where the ticket has a link: a line it left that another
  ticket took up, or a line of another it was made of. Words such as "see T-460" and shared files link nothing. It lists by number what
  the ticket was made of and what that was made of, this ticket, and what took up its lines and what took up theirs, each with
  its state and with what it left or took up. Three stand on each side and a press shows the rest. A press on one opens it
  with focus on its name, and Back returns to the row that was pressed, in view.
  A line that was taken back links nothing, from either ticket. A deleted ticket keeps its number. Atlas follows the
  links through at most 40 tickets or for 200 ms, and says when there may be more; one it did not come to says that it
  cannot be read.
- **A task started in Atlas has its ticket from the press**, with the person's own words as what was asked. It
  says where it may change and when it is done once its agent calls `start_ticket`. Settings › New task turns this off.
- **What waits** stands over the tabs: the question of a task started in Atlas,
  answered in place by a press or in words. A question with several parts, or one
  Atlas does not know, is answered in Work.
- **Record** tells all that happened on one line of time, the newest first: when it was written, who
  began it on which branch, each time its scope grew and why, a branch it moved to,
  what was found, each look at a condition and what it showed, its commits, how it was closed and
  its merge. A commit opens in Git, which shows the repository around the open folder; where the
  connected code folder is of another repository, or that cannot be told, it is words alone.
- **While its agent works it moves by itself.** Its files are read every 3 seconds
  instead of 10, and a place whose file changed in the last 30 seconds is lit. Steps are read as Work
  reads them, under Work's two switches (session list, steps); with either off, or for an agent whose
  steps Atlas cannot read, the state alone tells that it works.
- A line another agent than the ticket's own wrote names it quietly at its end,
  *by Codex*. The ticket's own agent is not named on a line.
- The one press at the top right opens the task in Work while it waits or works,
  and the changes in Git once it is merged, where Git shows its repository.

A ticket nobody took has **Start in Work**: it opens a new task with the ticket's
title and number in its sentence, and a press on Start there gives the ticket to that
task instead of writing a second one, as long as the task is of the ticket's own
repository. A half-written sentence it replaces can be put back, with its project. Below stand the words to say to an agent that works already, with Copy. One whose branch
is gone says so, and shows the command that brings back its last commit. One that cannot be
read shows its text as it is and the way to its file. Deleting a ticket asks
nothing and offers Undo for 30 seconds, which opens it again.

## Relations

**One picture of the tickets in time.** Time runs down, the newest at the top; each ticket
stands where it began and ended, and those that ran at once stand side by side. A line runs
from a later ticket into an earlier one whose code it replaced, also where it built on it.
It is drawn from 10 lines on that are at least a hundredth of what the earlier one added;
what is less stands in the panel. Tickets with a line lie lighter than those without. Quiet
hours take little height, and a ticket that ran longer than its words need goes on as its
stub. A stub says how long an ended ticket took, rounded to one unit; the panel tells it to
the minute. Where two lines cross, the longer one breaks. Two tickets too far apart to be
seen at once get no line: a short arrow under the later one and another over the earlier one
name each other's numbers. An amber marker hangs under a ticket for each thing
it left for a person. Tickets nobody took stand over the line of now.

With many at once, those with a state keep their titles first, then those with a line, those
with a marker and those that ended last; the rest are slim bars that say their name under
the pointer; the row of now says how many of them are in view, where that fits. A slim
ticket is named by its number at the other end. Up to 300 tickets are shown, and older ones
join below as the person scrolls. Where there are more, a strip at the right has a bar a day
for the last 90 days; a press on a day shows the picture up to that day's end, and **Show
the newest** leads back.

A number says its ticket's title and how many lines under the pointer. A press opens that
ticket and brings it into view, also one that is not loaded yet, and Escape leads back to
where the number was pressed.

A press on a ticket lights it and those it has a line with, which then say how many lines, and
opens its panel: when it ran, which later tickets changed its code and how much of it, whose
code it changed, what it left by who can settle it, and where its changes lie. The picture
slides aside where the panel would cover what is lit, and no ticket changes its place. Arrow
keys walk the tickets, Enter opens one, and the same press again, Escape or the empty ground
closes it. **Open in List** leads there, and Back to the same ticket. The address names
what is open, and the place scrolled to comes back after another page.

States and minutes go on while the tab is shown, but nothing moves: a ticket that is new comes
at the next visit, or at once into an empty picture. While Git is still asked which code was
replaced, the tickets stand and the line above says so; the lines come once all are known.
If Git cannot be asked, the line says that, and it is tried again after ten seconds or at a
press. A ticket whose commit also holds other work has no line, and its panel says why. On
an older page only the next 300 tickets are looked through for changes, which the line says.
Nothing is asked while List or another page is shown, or while the window is hidden.

The press at the right of the head, **Left for a person** with their number, opens a panel
with three lists: what agents left for a person in the last 30 days; what is left again and again;
and the scopes tickets often went beyond. A list with nothing in it is not there, and the
press is named after the first that is.

**Left again and again** lists what three tickets or more left in the last 30 days, under one
name each, with the number of tickets. A press opens the one ticket that would settle all of
it, in words that can be changed, and every line it ends. **None needed** settles them without
a ticket and can be undone.

**Scopes tickets often went beyond** compares the tickets merged in the last 90 days with the
scope each had when it began. A row says that of the tickets with one part as their scope, many
also changed another: *7 of 8*. At most five stand first; those that hold less often wait behind
one press, a hundred at most with the number of all. Folders that a row would cut to the same
words are told by the folder that differs, as `…/card/…/server/`. Under the rows one press says
how many tickets this rests on, and how many could not be compared and why. Without an open map
the parts are folders.

A press on a row opens, in the same panel, the sentence in full, the reasons its tickets gave
when they widened their scope to include that place, and the tickets, 50 at a time. A ticket
opens in List, and Back leads to the same line. **Show on the map**, where the scope is a
concept, opens the map's [lens](map/README.md#scopes-tickets-often-went-beyond) on that line,
and Back leads here. Escape or *Back* returns to the lists. The address names a line by its two
places, not by its number, which can change; one that is no line any more opens the lists.

A changed file that is there no more and that no concept has may have moved with its module,
and is never called outside. A concept has the files it cites today and those it gave up since
the ticket began, as the map's own history in Git tells, and what lies right beside one of
those while no concept cites it: so one that moved still holds what was
changed where it was, and a ticket that touched none of its files went elsewhere. Where Git does
not tell what a concept had (the map is in no repository, or its history is cut short), a ticket
that changed nothing the concept has today has nothing outside, and the page says so. A figure
can be too low for that. A ticket
with more than 40 places, or with one Atlas cannot read, counts as one without a scope.

**An opened line leads to one ticket.** Under its sentence stands what can be done: *Put on the map*, where
the place that changed too has no concept, or *Link on the map*, where it has one, and *Take the code apart*;
without a readable map the last one alone. A press shows the ticket that would be written, in
words that can be changed, and says what it will name besides: both places and the newest tickets that changed
them, 20 at most. Nothing is written until **Make a ticket**, and two quick presses write one. The person stays
on the line. If it could not be written, if the line is gone, if a ticket was made elsewhere meanwhile, or if a
ticket cannot hold a name there, that is said and the words stay. A line whose name no ticket can hold offers no act and says so.
Without a readable map no line offers an act while an unmerged ticket names a concept as one of its two places: it may be the same line.

**The line then tells what came of it.** It names its ticket with the ticket's state, and offers nothing more. If the ticket
is deleted or its branch is gone, the acts come back. Once main has the ticket, the line says *Since T-812, 1 of 9*: the
same count over the tickets begun after that. A ticket whose files moved or went since is in neither figure, and the line says how many those are. It stays for 90 days whatever the limits say of it. From 8 tickets
on, fewer than a third moves it to a list of its own, **Calmer now**; a third or more brings the acts back.
A ticket that nobody merged keeps its line for 90 days from the day it was written.
Until then it says that another ticket can come after 8, and it stands in sight, not among the lines behind *more, less often*.
If main took the ticket's change back, the acts return. A revert is known by the commit it names, or by the number of the
pull request as GitHub writes it: `Reverts #12`, or `Revert "… (#12)"` as its title.
The ticket says under *What this ticket is to settle* which two places it is about and which tickets had changed both, and leads back to the line.
An agent that takes it is told the two places as well.

## The other pages

- **New ticket**: one sentence, at most 300 characters. What is half written
  stays while the person is on another screen, until Atlas quits.
- **Work without a ticket**: branches open in a worktree, with commits that main does not have and that no ticket
  names, and what to say to their agents. A branch that no worktree has open is not listed: nobody works on it, and
  it may be years old. **Write a ticket** on one takes a sentence of the person and
  ties the ticket to that branch, which counts from where it left main, so the
  commits made before are in it; its agent adds the rest as it calls `start_ticket`.
- **The first screen**, while there is no ticket: the rule that asks agents for
  one, word for word, and the press that adds it to `AGENTS.md`, which it makes
  where there is none, and to a `CLAUDE.md` that does not import the other. It names
  each file it goes to, of a link the file it leads to, and one that has it already. Only an agent that is connected to Atlas can write
  a ticket, so a line under the press says so and leads to Agents. It is left out where `.mcp.json` or `.codex/config.toml` of the
  repository connects one; a connection in an agent's own settings cannot be read. Where the files have the rule already, the
  screen shows its lines as they stand there, twelve at most, and its main button starts a task, or connects Atlas
  where the folder has no such connection. What the press added can be taken back, on the notice, with Command-Z or by a
  button on that first screen, which is there until the first ticket is, and no longer than Atlas is open: the files
  are then as they were, and one the press made is gone. Words written in them since stay, and a rule that was
  reworded is left alone and named.
- **A folder in no Git repository** has no place for tickets, and the page says that
  instead of a failed read.

In a window where list and ticket do not both fit (a page under 1208 px) List
shows one of them, and a button in the title bar brings the list. Relations shows both
down to 840 px, and under that sets one below the other; the tabs then take a row under
the title bar.

## Where it is

`src/views/tickets/` is the page, `src/shared/lib/tickets/` its reads and writes,
`src/shared/ui/paper-ticket/` the paper. What the lens on the map says of a line too, its words, number and
places, is in `src/shared/lib/tickets/relations/` and `src/shared/ui/marks/`. Tickets are files in the repository's Git
folder; Rust reads, writes and judges them (`src/shared/contract/tickets.ts` is what
it tells the page), and the page keeps only what was open on each tab, the
last answer of Relations and the half-written sentence, in memory.
