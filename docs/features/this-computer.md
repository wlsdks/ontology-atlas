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

Three views stand in the title bar: **At a glance**, **Last 15 minutes** and **Ports**. The
page opens at a glance the first time and then on the view left last. The
address names the view (`?view=overview`, `chart` or `ports`; `table` is the first one with
the programs listed, `disk`, an address kept from before, opens the first view), and changing it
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

The light end of the disk's bar is the build cache that can go, and the line under
it says how much with **Clear**; at its right stands the rule that clears it by itself.
Once no cache can go, the line offers the merged worktrees instead.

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
what changed in the worktrees only while the last 15 minutes, which mark commits, or
the disk, which offers merged worktrees, has no build cache left to clear: at a glance else never.

## Last 15 minutes

In a row over it stand this computer and every session, each with its cores, its memory and its last
fifteen minutes; the one pressed is charted.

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

A field asks for the one thing a person comes with: a port that is blocked. It has the
keyboard as the tab opens. A typed number is answered beside it, and all but its
holder steps back; Escape empties it. Eight common ports stand under it, always the same
in the same places, and a press on one asks for it.

| Who has the port | What it says | What a press does |
|---|---|---|
| A server of this project | its session, or **No session found that started it** | **Stop**, asked in its row |
| macOS's AirPlay receiver, on 5000 or 7000 | that it is | opens the setting that turns it off |
| Another app, or macOS | its name | nothing |
| Somebody Atlas cannot name | **In use, but Atlas cannot tell by what** | nothing |
| Nobody | **Nothing uses it** | nothing |

That a port is free is found by trying it, since the list of who listens holds the
person's own programs alone. Atlas binds it and lets it go at each reading, never
listening, only while this tab shows.

**Servers** stand one a row, sessions first by number, then the rest by how long they
have run. A bar shows since when on a clock of the last 24 hours. One process is
one row, since a stop ends one process.

**Stop** is offered for a server a session of this page started, and for one that no agent
is behind when it runs from a folder of this project and neither an app nor macOS
started it. Without a session it is offered for Node.js and Python alone, never in another
Git checkout inside the project, and never under an agent Atlas started. Atlas knows
Claude Code and Codex by their programs; a server of another agent in a terminal reads as one
without a session. The question stands in its row, with **Cancel** under the keyboard. A yes looks
again and sends one `SIGTERM`; the row then says that it stopped, that it still runs and where
to end it, that it started again, that another program took the port, or that nothing
was stopped and why. It never sends a second one by itself, and offers none while it says so.
The rule and what is logged are in
[the written exception](../../.claude/rules/surface-exceptions-workshop.md).

**Apps** and macOS stand under them with their ports, and nothing here ends one.

In a window under 1,280 px the common ports take two rows and the clock leaves; since when
stays in words.

## States

| State | What shows |
|---|---|
| No folder of code is known | the choice of one |
| No reading came yet | the totals of the foot of the window, or empty bars that say they are read, and **Reading sessions and programs** |
| The read is off | **Reading is off** with **Turn on**; the chart keeps its tool uses |
| A sample failed, or none came for 15 seconds | the last figures dim, with a word that they were not read; the chart breaks its line |
| No server runs | **No server is running** in the place of the rows |
| The ports were not read | the rows say so; the common ports are still tried |
| Windows, Linux | no tile; the address says that load is not read there |
