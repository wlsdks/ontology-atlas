---
title: This computer
doc_type: feature
status: current
area: git
routes: [/this-computer]
---

# This computer

**This computer** answers what keeps this computer busy: how full its cores and
its memory are, and which session, folder or program holds how much of them. It
is a tile of its own on the rail, among what is set up, and `g x`. It stands in
the installed app on macOS alone, since load is read nowhere else; an
address opened on another system says so.

Four views stand in the title bar: **At a glance**, **Last 15 minutes**, **Ports** and
**Clean up**. The page opens at a glance the first time and then on the view left last. The
address names the view (`?view=overview`, `chart`, `ports` or `clean-up`; `table` is the
first one with the programs listed), and changing it
adds no step to Back.

The bar at the foot of every screen raises a quick look at the same figures, a
panel over whatever is open; **See everything** there leads here. On this page the panel
does not rise, and a press on the bar shows the page at a glance. Work, the panel
and this page read through one reader, every 5 seconds while one is seen, so
their figures never differ. Nothing is read while the window is hidden, or while
the read is off in [What this screen reads](./work-status.md#what-this-screen-reads).

## At a glance

Three bars, each as wide as the whole of what it measures: the cores, the
memory and the disk. The parts of the first two stand in the order of the rows
beneath: each session in its colour with its number, the quiet sessions, the
agents of other folders, the programs, macOS, and at the right end what is left. As a
reading comes, each part slides to its new width; with reduced motion it
changes at once. A width near the limit for its words changes nothing until it is
clearly past it.

The light end of the disk's bar is the build cache that can go. The line under it says how
much and leads to [Clean up](#clean-up), the one view of this page that clears, where the rule
that clears by itself stands too.

Under the bars every holder has a row on one set of columns: who it is, what it
does, its cores with a bar, its memory with a bar. A bar's length is its share of all
the cores or all the memory of this Mac, on one scale for both: on 18 cores and
64 GB, 1.8 cores are as long as 6.4 GB. A figure that reads 0.0 has no bar. **The
rows add up to the bars**: an amount is counted another way than the computer's own, so
where all together would pass it the later ones are cut, and macOS is what is left.
The pointer or the keyboard on a row outlines its part in the bars.

- **Sessions**, by number. A row says that the session waits for the person, the step that runs,
  that it works, or how long it is quiet, and **Open session** leads to it in Work. Under it stand
  the kinds of program it runs, such as **Rust build**, and the commands it left running in the background, with how
  long they run; no load is known of a single command, and none is said. With one or two
  sessions these are open, with more a press on the name opens them.
- **Quiet sessions**: two or more that did nothing for ten minutes, left nothing running and wait
  for nobody share one row, which a press opens.
- **Agents in other folders**, by folder and tool: five, then the others as one row.
- **Programs**: the heaviest have a row (ten with no session, seven with one or two, five with more), and **N other programs** holds
  the rest with its sum; **Show all** lists those Rust named, and the same press or Escape folds them.
  An app shows its own icon, any other program a neutral sign and its name, in plain words where
  its own says little: **Terminal commands** for `zsh` and `bash`.
- **macOS**: what no row holds.

**Uses the most now** stands beside whoever holds the largest share of all cores or
of all memory, and moves only after another led three readings. A program keeps its place
until it is clearly out of the heaviest. The scale moves in steps: up at once, so no bar is
cut, and down only after a minute clearly under the lower step.

## The first second

What is known is shown at once, and what is missing says that it is being read, never 0:

1. The page draws its tabs and bars before it knows the folder. The bars carry the totals
   the foot of the window already says, each as one part, over **Reading sessions and programs**.
2. The load is asked as soon as the folder is known, and not after the worktrees are read. Sessions
   and programs land together; where the sessions take longer than 1.5 seconds, the programs stand first.
3. A CPU figure needs two readings. Until the second, the column says **Measuring CPU** and nobody
   uses the most. A reading without one is followed by another a second later, once, and not after the ordinary five.

Someone who comes back within ten seconds sees the last reading, dimmed, with how old it is, until a new
one lands. After ten seconds it is gone, like every name a hidden page holds.

## The quick panel

The same three bars, one line each, with the clear of the disk; under them two lists of one
height, so nothing moves between them. **Sessions and programs** holds who uses the
cores and the memory, by the same figures as the page; sessions with next to nothing share
one row of tiles. **Ports** groups what listens by session, then outside sessions, then apps
and macOS: what it is, its ports, how long it runs, and **Stop** for a server of a session, which asks first.
Two ports are named and the others counted; the pointer or the keyboard on the count names all.

What a reading means is worked out in Rust beside the figures (`computer-load`):
who weighs most, whose an open port is and whether it is a server, and the plain
word for a program. The page adds places and holds, so an agent that asks later is
told the same.

An app's icon is asked of macOS while the page shows, for an app of the last
reading and no other, and is kept in memory alone. macOS gives it, like the app's
name, for an app that runs; Atlas opens no file of the app. It stands only to name that app,
beside its name or with the name on hover and for a screen reader, and is never
redrawn. Without one a neutral sign stands there.

## What it reads

The load as [Work](./work-status.md#load) does, and with it Work's list of
worktrees, sessions and their steps. No file is watched for this page. Git is asked
what changed in the worktrees only while the last 15 minutes, which mark commits, are open.

## Last 15 minutes

In a row over it stand this computer and every session, each with its cores, its memory and its last
fifteen minutes; the one pressed is charted. A task that was continued has one card, its newest run.

Cores or memory over 5 or 15 minutes, for the whole computer split by session, or
for the one chosen. Until a span is chosen the time begins at the first reading and
grows to fifteen minutes, never shorter than one; a chosen span is shown whole, with **Recorded from** and
no line before the record. The record starts when Work or this page first reads the load, lives in
memory only and stays while the page is left; a failed read, a hide, or a stretch
of more than 12 seconds without a sample breaks the line, and the time the screen
was closed says so. Under the line: commands of 30 seconds or more, commits, waits
and tool uses for each 20 seconds; one session adds its failed steps and its
steps at the side. A peak names every session that held a quarter or more of it,
then the command that ran; it never says one caused it, and it skips commands
that only wait (`sleep`, `tail -f`, a waiting loop). A press on it holds the
crosshair there, and a session in it opens that session's chart at the same moment
and span. The plot is one stop for the keyboard: arrows move the moment, Home and
End jump, Escape lets go.

## Ports

A list beside one area. The field over the list has the keyboard as the tab opens. A typed
number asks who has that port; letters find a server, an app or a worktree by name. What does
not match steps back in its place, and Escape empties the field. A press on a row or a number
opens it in the area, and the address keeps it (`?view=ports&port=5173`). Until something is opened
the area shows the server started last.

**Servers** stand one a row on one scale of time, the smallest of 3, 6, 12 or 24 hours that holds
the earliest start: port, name, worktree, and a bar from its start to now in the colour of
its session. One process is one row, since a stop ends one process. **Common ports** are eight,
always the same: the free ones, then who holds the others. **Apps and macOS** follow with their
ports and their memory, and nothing here ends one.

| Opened | What the area says | What a press does |
|---|---|---|
| A server | its address, program, worktree, memory, since when, who started it, what changes if it stops, and the sessions at work in its worktree | **Open** in the browser, **Copy**, **Stop server**, **Open session** |
| macOS's AirPlay receiver, on 5000 or 7000 | the three steps to turn it off, what changes then, and the next free number | opens the setting that turns it off |
| Another app, or macOS | its name, its other ports, its memory and the next free number | **Copy** |
| A port of somebody Atlas cannot name | **In use, but Atlas cannot tell by what** | **Copy** the next free number |
| A free port | **Nothing uses it**, and the nearest free ones | **Copy** |

Who started a server is said only where a session or an agent is known to have; a session that
works in the same worktree is listed as that and no more.

That a port is free is found by trying it, since the list of who listens holds the
person's own programs alone. Atlas binds it and lets it go at each reading, never
listening, only while this tab shows.

**Stop** is offered for a server a session of this page started, and for one that no agent
is behind when it runs from a folder of this project and neither an app nor macOS
started it. Without a session it is offered for Node.js and Python alone, never in another
Git checkout inside the project, and never under an agent Atlas started. Atlas knows
Claude Code and Codex by their programs; a server of another agent in a terminal reads as one
without a session. The question stands in the area in the place of the address, with **Cancel** under the keyboard;
another row opened takes it back. A yes looks
again and sends one `SIGTERM`; the row and the area then say that it stopped, that it still runs and where
to end it, that it started again, that another program took the port, or that nothing
was stopped and why. It never sends a second one by itself, and offers none while it says so.
The rule and what is logged are in
[the written exception](../../.claude/rules/surface-exceptions-workshop.md).

In a narrow window the worktree goes under the name, and who holds a common port gets a row of its own.

## Clean up

One look says what can go from this computer's disk and what stays, and one press takes it.
The page is the plan, so no question comes between. The disk stands over the list as one
bar: what is used, what can be cleared, what is free, and the last clear Atlas knows of
since it started. Light goes, grey stays, and a GB is as wide in one row as in the next.

Each worktree of the repository stands once, in the first group that fits:

| Group | Who stands there | What the press takes |
|---|---|---|
| **Worktrees to remove** | what [the cleanup](./work-status.md) removes | the folder and the branch; **Put back** makes them again |
| **Only the build cache goes** | a worktree whose Cargo output can go by the rule of the clear | that output; folder and code stay, and the next build starts over |
| **What stays** | the rest, each with the reason and all it holds | nothing |
| **Other projects opened in Atlas** | the other repositories, by name | their build cache, once measured |

A row's bar parts what the worktree holds into build cache, `node_modules` and the rest.
Build cache that stays, because it is in use or was built within the hour, is grey.

A worktree outside the repository goes by the same rule as one inside. One on the base's own line goes
once unused for a day, and says so under its name with a branch that its
folder does not name. A task started in Work always stays, and so does every worktree while one task there
cannot be read.
Each says in a few words why its folder stays, with the whole reason as its tooltip. Somebody at work there is
not said beside a build cache that goes, since that does not stop it.
Where a server is the one thing that keeps a merged worktree whose build cache can go,
its row has the stop of the Ports view.

The area beside the list says the amount, has the one **Clear** press, and names under
**What the press does** each worktree, branch and repository it takes something of, with
the size. Under it stand what finds more to clear, what can be cleared later and after what
(a build an hour old, an agent or a terminal that ended, a merge), and the rule that clears
by itself: **Off** or the free space it keeps. The rule holds for this repository alone
and acts as soon as it is set, so an arrow key only moves along the amounts and Enter or
Space picks one.

The other repositories opened in Atlas are only named as the view opens. **Measure** reads
the build cache of each, one after another, once the reading of the repository on the page
ended. The press then takes theirs too, after its own; it never removes a worktree or a
branch there, and takes nothing of one that was not measured on this visit. What one
refuses holds no other back. One on another disk is named and never cleared from here.

The view reads the size of every file of every worktree as it opens and shows no press
before that ended. A window that comes back within five minutes keeps those sizes, unless a
run ended since. Opening fetches nothing: what is merged is judged from `origin` as last
fetched, and while nothing merged stands **Fetch** asks `origin` and shows what that found,
removing nothing. **Clear**
fetches, removes what is merged and then clears the build cache, one folder after
another; the row in turn says so. **Stop** ends the whole run after the folder it is at; a removal has
none, and nor does a clear by the rule, which would begin again: **Off** ends that. Where the fetch finds merged work that no row showed, that press removes nothing:
the page shows it, says **More was found to remove**, and waits for the next press. A removal
that a quit cut off keeps its own question.

The amount at the end is what the disk gained, never the sum of the rows. A folder that
could not be deleted says so, and **Try N GB again** clears those alone. One that
came into use meanwhile turns grey. The clear is told which worktrees stood there with a cache that
goes, so nothing goes from one that stood grey. A stop is no failure: what is left has its
turn at the next press. The run goes on when the page is left, and
is told on return; once it ended, leaving the view starts it anew, and **Put back** stays over the list's area until that cleanup is closed or another one begins.
A worktree put back has no size, since its build output did not come back.

## States

| State | What shows |
|---|---|
| No folder of code is known | the choice of one |
| No reading came yet | the totals of the foot of the window, or empty bars that say they are read, and **Reading sessions and programs** |
| The read is off | **Reading is off** with **Turn on**; the chart keeps its tool uses |
| A sample failed, or none came for 15 seconds | the last figures dim, with a word that they were not read; the chart breaks its line |
| No server runs | **No server is running** in the place of the rows and in the area, with the common ports that are free |
| Ten servers or more | the list scrolls under the field |
| A name that nothing has | **Nothing by that name** in the area |
| The worktrees are being measured | every worktree with an empty place for its size, and no press; the disk's bar already stands |
| Nothing can go | **Nothing to clean up now** with **Fetch** and **Measure**, what holds the disk and why it stays, and what can be cleared later |
| Another repository was not measured, could not be read, or lies on another disk | its row says so, and the press does not name it |
| A clear or a removal goes on | the amount so far, the folder in turn, and **Stop** where there is one; the rows say what went |
| A run ended | what the disk gained, **Put back**, and **Try N GB again** or the rest that a stop left |
| The fetch failed | **Could not reach origin**, and the page as it was |
| The disk is not told | what is merged and what stays, without figures; no build cache to clear |
| The ports were not read | the box of servers says so, no app is listed, and the common ports are still tried |
| Windows, Linux | no tile; the address says that load is not read there |
