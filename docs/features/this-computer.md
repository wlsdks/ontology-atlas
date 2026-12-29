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

One bar for the cores and one for the memory, each as wide as the whole of it.
Its parts stand in a fixed order: each session in its colour with its number,
the agents of other folders, a program large enough to stand out, the other
programs, macOS and the rest, and what is left. As a reading comes, each
part slides to its new width; a new one opens from nothing in its own place and
one that ended closes there. With reduced motion they change at once.

A session's part says its cores or gigabytes and, where there is room, what most
of it is, such as **Rust build**. A name without room stands on the line under
the bar, which is always kept, so nothing below moves. A width near the
limit changes nothing until it is clearly past it.

A part's figures are counted another way than the computer's own, so a part is
cut where together they would pass it. The first reading has no cores yet, since a
rate needs two.

Under the bars every session, program and agent of another folder stands as two
columns, CPU and memory, each as high as its share of all the cores or all the
memory of this Mac: on one of 18 cores and 64 GB, 1.8 cores are as high as 6.4 GB. The sessions stand at the left in
their colours, the rest at the right. A figure stands over a column from 1.0 up,
and over a lower one under the pointer or the keyboard.

- **A session** shows what it runs, such as **Rust build**, and under its ground the
  commands it left running in the background, as bars that are full at 15
  minutes. A command of a tool Atlas knows goes by a plain word, such as **Browser
  tests**; any other keeps its own words, and the whole command is its tooltip.
  No load is known of a single command, and none is said.
- **A quiet session** folds after ten minutes in which it did nothing, left nothing
  running and waited for nobody: its number, one pair of columns, how long it is
  quiet and its name. A press opens it until the page is left. Where the right side
  would get too narrow, the lightest of the working ones fold too. A session is
  never cut: in a narrow window **N more sessions** counts those without room, and
  a press shows them in turn.
- **Programs** are the five that hold the largest share of this Mac when the page
  opens. **N more** counts the programs without a column and lists the 40 heaviest in the
  place of the columns, by weight, each with its memory and its CPU, and the others
  as one sum with how many they are; the same press or Escape closes the list. An app shows its
  own icon, any other program its name, in plain words where its own says little:
  **Terminal commands** for `zsh` and `bash`.
- **Agents in other folders** stand under them, by tool and folder; a press on
  **N more** shows those without room in turn.
- **Ports** counts the ports in use and shows the servers' numbers and the apps; a press
  leads to the tab.
- **The disk** says how much is free and, once measured, how much build cache can go,
  the light part of its bar; a press leads to **Clean up**.

**Uses the most now** stands beside whoever holds the largest share of all cores or
of all memory, and moves only after another led three readings. For a session it
leads to it in Work.

Places do not change while the page is open: with each reading only heights
slide. One who left keeps an empty place for a minute, then the heaviest that has
none takes it. The scale moves in steps: up at once, so no column is cut, and down
only after a minute clearly under the lower step.

Cores that were not read, as in the first reading after the window was hidden, are
never a zero: a column shows its memory alone, the list says **Reading**, and
**Uses the most now** waits. While the names are not read either, a bar shows what
no session holds as one part without a name.

What a reading means is worked out in Rust beside the figures (`computer-load`):
who weighs most, whose an open port is and whether it is a server, and the plain
word for a program. The page adds places and holds, so an agent that asks later is
told the same.

An app's icon is asked of macOS while the page shows, for an app of the last
reading and no other, and is kept in memory alone. macOS gives it, like the app's
name, for an app that runs; Atlas opens no file of the app. It stands only to name that app,
beside its name or with the name on hover and for a screen reader, and is never
redrawn. Without one the name stands, in the list with a neutral sign.

## What it reads

The load as [Work](./work-status.md#load) does, and with it Work's list of
worktrees, sessions and their steps. No file is watched for this page. Git is asked
what changed in the worktrees only while the last 15 minutes, which mark commits, are open.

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

## Clean up

One look says what can go from this computer's disk and what stays, and one press takes it.
The page is the plan, so no question comes between. Light goes, grey stays, an outline
went, in the drawing of the disk and in every row, and a GB is as wide in one row as in
the next.

Each worktree of the repository stands once, in the first group that fits:

| Group | Who stands there | What the press takes |
|---|---|---|
| **Merged worktrees and branches** | what [the cleanup](./work-status.md) removes | the folder and the branch; **Put back** makes them again |
| **Build cache** | a worktree whose Cargo output can go by the rule of the clear | that output; folder and code stay, and the next build starts over |
| **Worktrees that stay** | the rest, each with the reason and all it holds | nothing |

A worktree outside the repository is never removed; its folder stands under its name.
Each says in a few words why its folder stays, with the whole reason as its tooltip. Somebody at work there is
not said beside a build cache that goes, since that does not stop it.
Where a server is the one thing that keeps a merged worktree whose build cache can go,
its row has the stop of the Ports view.

The view reads the size of every file of every worktree as it opens and shows no press
before that ended. A window that comes back within five minutes keeps those sizes, unless a
run ended since. Opening fetches nothing: what is merged is judged from `origin` as last
fetched, and while nothing merged stands **Fetch** asks `origin` and shows what that found,
removing nothing. **Clean
up** fetches, removes what is merged and then clears the build cache, one folder after
another; the row in turn says so. **Stop** ends the clear after the folder it is at; a removal has
none. Where the fetch finds merged work that no row showed, that press removes nothing:
the page shows it, says **Newly merged work was found**, and waits for the next press. A removal
that a quit cut off keeps its own question.

The amount at the end is what the disk gained, never the sum of the rows. A folder that
could not be deleted keeps its bar, and **Try N GB again** clears those alone. One that
came into use meanwhile turns grey. The clear is told which worktrees stood there with a cache that
goes, so nothing goes from one that stood grey. A stop is no failure: what is left has its
turn at the next press. The run goes on when the page is left, and
is told on return; once it ended, leaving the view starts it anew, and **Put back** stays in the first line until that cleanup is closed or another one begins.
A worktree put back has no size, since its build output did not come back.

## States

| State | What shows |
|---|---|
| No folder of code is known | the choice of one |
| No reading came yet | the two empty bars and the heading of the programs |
| The read is off | **Reading is off** with **Turn on**; the chart keeps its tool uses |
| A sample failed, or none came for 15 seconds | the last figures dim, with a word that they were not read; the chart breaks its line |
| No server runs | **No server is running** in the place of the rows |
| The worktrees are being measured | every worktree with an empty place for its size, and no press |
| Nothing can go | **Nothing to clean up now** with **Fetch**, and what holds the disk and why it stays; low rows where none holds 1 GB. A short list ends the page, with the rule right after it |
| The fetch failed | **Could not reach origin**, and the page as it was |
| The disk is not told | what is merged and what stays, without figures; no build cache to clear |
| The ports were not read | the rows say so; the common ports are still tried |
| Windows, Linux | no tile; the address says that load is not read there |
