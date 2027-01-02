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

Four views stand in the title bar: **At a glance**, **Checks**, **Ports** and **Clean up**. The page
opens at a glance the first time and then on the view left last. The address names the
view (`?view=overview`, `checks`, `ports` or `clean-up`), and changing it adds no step to Back.
`table` is the first one with all programs listed; `chart`, a view of its own until
2026-12-30, opens the first one with the same session, unit, span and moment.

The bar at the foot of every screen raises a quick look at the same figures, a
panel over whatever is open; **See everything** there leads here. On this page the panel
does not rise, and a press on the bar shows the page at a glance. Work, the panel
and this page read through one reader, every 5 seconds while one is seen, so
their figures never differ. Nothing is read while the window is hidden, or while
the read is off in [What this screen reads](./work-status.md#what-this-screen-reads).

## At a glance

One list says what this computer does and who does it; the area beside it says what
happened. A press on a row changes the area and moves nothing in the list. In every view the last box ends
on one line with the area.

**The top box** has four bars, each as wide as the whole of what it measures: cores, GPU,
memory and disk. The parts of cores and memory are the sessions, the agents of other
folders, the programs and macOS. A session has its own colour where its part is wide enough
to be seen; the others stand together. The disk's bar says what is free and leads to
[Clean up](#clean-up). Beside the bars a chart shows the cores or the memory of the last 5
or 15 minutes in total: each session's line lies on what is under it and is drawn whole while
readings follow each other. A dashed line leads from the highest moment to the row of the
session that held most of it then; beside now, or where it would cross what another session
ran, it ends at the foot of the chart.

**Sessions** have a row each, by number: what holds first of waits for you, failed, quiet
for how long and working, then cores, memory and a lane. The lane lies under the chart on
the same time axis: a line while the session gave a sign of life, which ends at the last one
once that is a minute old, a block for a command of 20
seconds or more whose kind is known (tests, a build), a ring for a commit, a diamond for a
step that failed, each with its word where there is room, an amber line while it waits. Two or more sessions that did nothing for
ten minutes, left nothing running and wait for nobody share one row, which a press opens.
The count of those that wait is a press too: it opens the one that waited longest, then the next.
A check that waits for its turn says so in its row and its lane, in grey, and never that it runs; how many
wait is a press that leads to [Checks](#checks).

**Agents in other folders** and **Programs** are only read, so their boxes lie lower than the
sheet. Of the agents five have a row. macOS, which is what no row holds, and the
heaviest programs stand by their memory, as many as the window has room for and at least five,
each with the number of ports it has open. The others are one row, always the last, whose
**Show all** lists each that Rust named; it stays in sight while its box scrolls. All memory bars of both boxes share one scale. **The rows add up to the bars**: an
amount is counted another way than the computer's own, so where all together would pass it the
later ones are cut. A program keeps its place until it is clearly out of the heaviest, and no
row moves while the pointer is on the list. An app shows its own icon, any other
program a neutral sign and its name, in plain words where its own says little:
**Terminal commands** for `zsh` and `bash`.

The pointer or the keyboard on a row steps the other parts of the bars back. On the chart it
moves a crosshair through all lanes, with a card of what was in use then and by whom; a
press holds it, and time stands still under it. The chart is one stop for the keyboard:
arrows move the moment, with Shift by a minute, Home and End jump, Escape lets go.

**The area** tells the last 5 or 15 minutes, newest first, under what goes on now: who waits,
what runs, commands that ended or failed, files changed, commits, sessions that went
quiet, servers that started or stopped, and the highest moment. A server that stopped while nobody
looked gives both times. Every feed gives the time a thing ended,
and **now** for what still runs. A command is said to have passed only where
its end proves it. Any other that ended without an error is said to have ended: a test piped into another
command ends so when it fails. A press opens the session at that moment, or [Ports](#ports) with
that server.

With a session opened the area says its tool, branch and age, what it asks, the kinds of program
it runs with their cores and memory and a bar of the one chosen over the chart, the commands it left running in the background, what it did
with its reads, edits and commits,
and the request it works on where [reading a session's words](./work-status.md#what-this-screen-reads)
is on. **Open session** leads to it in Work, where an answer is given. Escape or a second press on the row
closes it.

| State | What stands there |
|---|---|
| First reading | the four words with empty bars, **Reading sessions and programs**; only if it lasts 200 ms |
| CPU not measured yet | **Measuring CPU** beside its bar, a dash in the rows |
| GPU or disk not read | an empty bar and **Not read** |
| The load read is off | **Reading is off** and **Turn on** in the top box; the disk, the lanes and the area stay, the sessions that ended in the last 15 minutes stand under those at work, and a row with the room for it names the last things its session did, three at most; cores, memory, agents and programs are absent |
| A reading failed, or none for 15 seconds | the last figures dimmed, and that it failed over the sessions |
| The screen was closed | nothing drawn for that time, with words where there is room for them |
| Recorded for less than the span | the axis keeps the span, with **Recorded from** where the record begins |
| Back within ten seconds | the last reading dimmed, with how old it is |
| No session | **No session is open** and **Open Work**; under the feed the sessions that ended in the last 15 minutes, each with **Open session** |
| Many sessions | the rows get lower, then the list scrolls |
| A narrow list | what a session does stands under its name; an agent's tool and a program's ports are left out |
| A list under 742 px, where the times of the chart would run into each other | no chart, no lanes and no moment to hold: the bars of the computer take that room, and each session has a bar of its memory on the scale of the programs |
| A session that only its process tells of | **Running**, and never **Working** |
| No folder of code, or no Mac | one box that says so |

The record starts when Work or this page first reads the load, lives in memory only and stays
while the page is left. A failed read, a hide, or more than 12 seconds without a sample leaves
its time empty.

## The first second

What is known is shown at once, and what is missing says that it is being read, never 0:

1. The page draws its tabs and bars before it knows the folder. The bars carry the totals
   the foot of the window already says, over **Reading sessions and programs**.
2. The load is asked as soon as the folder is known, and not after the worktrees are read. Sessions
   and programs land together; where the sessions take longer than 1.5 seconds, the programs stand first.
3. A CPU figure needs two readings. Until the second, its bar says **Measuring CPU**. A reading without one is followed by another a second later, once, and not after the ordinary five.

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
what changed in the worktrees only while At a glance, whose lanes mark commits, or Checks is open: each worktree
once as it opens, one at a time, and then at most six reads a minute for all of them.

## Checks

Where several agents share one turn for their tests, each that waits looks as if it hung. This view says whose
check runs, who waits and since when, and whether the last result of every other session still holds. A check is
a test, a type check, a lint or a build. Each session stands in one group:

| Group | Who stands there | What its row says |
|---|---|---|
| **Checks to look at** | a failure its session went quiet on, or a check that used no CPU for five minutes while nobody waits for it | how long |
| **Checking now** | a check that has its turn or needs none | its cores now and since it began, for how long, and a dashed mark where the same command ended when it last passed |
| **Waiting for their turn** | who waits behind a lock program, the longest first | for how long, as a bar. Whose turn is next nobody knows, so nothing says it |
| **Changed again after the check** | the last result is of older files | passed, failed or ended, when, and the files |
| **Unchanged since the check** | the last result still holds | the same, and what the session does |
| **No check on record** | no check was seen, or not what came after it | what the session does |

Over those that wait stands that they are not stuck, as long as the check in front was seen to use CPU in the
last five minutes. Where it uses none just now the line says that, after five minutes without any it is a
warning, and where nobody knows whose check is in front the page says so. When a check ends, its row keeps its
place with its result until the next one is seen to run, at most ten seconds; then that one moves up into it.
A part of the chart that nobody read is filled and named, and never drawn as a pause. Figures that could not
be read anew stand still and dimmed, and only how old they are goes on. With one session alone its own earlier checks stand there instead of the groups.

A press opens a session in the area: for a check that waits, whose checks ran and ended meanwhile; for one that
runs, its command, start, waiting, memory and last time; for one that ended, its result and what came after.
**Open session** leads to Work. Until one is pressed the area shows the first row, and Escape goes back to that.

Only a check behind `lockf`, the lock program of macOS, is known to wait. One that waits in another way, as
Cargo does for its own lock, stands under **Checking now** with no CPU in use. Steps are known for Claude Code;
a session of Codex stands under **No check on record**. How many tests failed is not read.

What ended and which files changed after it stay in the page's memory for as long as Atlas runs, since a check
may wait for longer than steps are held. Where the page was hidden for longer than that, nothing is claimed of
what it missed, unless Git shows that nothing changed.

## Ports

A list beside one area. The field over the list has the keyboard as the tab opens. A typed
number asks who has that port; letters find a server, an app or a worktree by name. What does
not match steps back in its place, and Escape empties the field. A press on a row or a number
opens it in the area, and the address keeps it (`?view=ports&port=5173`). Until something is opened
the area shows the server started last.

**Servers** stand one a row on one scale of time, the smallest of 3, 6, 12 or 24 hours that holds
the earliest start: port, name, worktree, and a bar from its start to now in the colour of
its session. One process is one row, since a stop ends one process. A server belongs to
the worktree its folder lies in, by the path; one of another project in a folder of a worktree's name is
told with the folder above it (`projects/shop`) and stands under no worktree. Under them stand up to five that
ended since Atlas started, with when; where nobody looked for a while, both times are told, or in a short lane the later one.
**Port for the next server** gives each worktree a free port that no other worktree is given, so that
two servers never ask for the same. It changes once something takes it, lives in memory
alone and is none of the common ports. A worktree says who works in it or its branch, and the address of a server that runs
there, which opens it. Up to five have a row each while the list has the height; more stand in pairs, or in one
column where pairs would leave more of the list bare. In a narrow window a pair keeps only the session's number, and under 660 px each worktree has a row of its own. Twelve stand, those with a session or a server first; **N more** opens the rest. **Common ports** are eight,
always the same: the free ones, then who holds the others. **Apps and macOS** follow with their
ports and their memory, and nothing here ends one. An app names more of its ports where the list has the height.

| Opened | What the area says | What a press does |
|---|---|---|
| A server | its address, program, worktree, memory, since when, who started it, what changes if it stops, and the sessions at work in its worktree | **Open** in the browser, **Copy**, **Stop server**, **Open session** |
| A server that ended | from when to when it ran, its worktree, and who has its port now | **Copy** its number, once it is free |
| A worktree's next port | its branch, the servers and sessions there now | **Copy** |
| macOS's AirPlay receiver, on 5000 or 7000 | the three steps to turn it off, what changes then, and the free ports nearby | opens the setting that turns it off |
| Another app, or macOS | its name, its other ports, its memory and the free ports nearby | **Copy** |
| A port of somebody Atlas cannot name | **In use by a program that is not in this list** | **Copy** a free one nearby |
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
again and sends one `SIGTERM`. A server that stopped stands at once with those that
ended, with its worktree and its bar up to the stop, and the area says so over the facts of an ended server.
Else the row and the area say that it still runs and where to end it, that it started again, or that nothing
was stopped and why. It never sends a second one by itself, and offers none while it says so.
The rule and what is logged are in
[the written exception](../../.claude/rules/surface-exceptions-workshop.md).

In a narrow window **Stop server** stands beside what changes if it stops, the worktree goes under the name, and who holds a common port gets a row of its own.

## Clean up

One look says what can go from this computer's disk and what stays, and one press takes it.
The page is the plan, so no question comes between. The disk stands over the list as one
bar: what is used, what can be cleared, what is free, and the last clear of this repository's build cache that Atlas knows of
since it started. White goes, and a GB is as wide in one row as in the next.

Each worktree of the repository stands once, in the first group that fits:

| Group | Who stands there | What the press takes |
|---|---|---|
| **Worktrees to remove** | what [the cleanup](./work-status.md) removes | the folder and the branch; **Put worktrees back** makes them again until Atlas quits or removes again |
| **Only the build cache goes** | a worktree whose Cargo output can go by the rule of the clear | that output; folder and code stay, and the next build starts over |
| **What stays** | the rest, each with the reason and all it holds | nothing |
| **Other projects opened in Atlas** | the other repositories, by name | their build cache, once measured |

A row's bar has one ink for each part, the same in every group: white for all that goes, so a worktree
that goes whole is white throughout, one tone each for `node_modules` and the rest, and quiet stripes for
build cache that stays, because it is in use, was built within the hour, or could not be judged.

While the sizes are counted every worktree stands in one list, its bar in one tone and longer, at an even pace, with all that is
counted. Once all are counted a GB is as wide in every row, and each amount comes beside its bar as that stands. The names and the card of the automatic clear stand
still meanwhile. The groups, the inks and the press come once both the sizes and the plan are known, and
nothing that is still counted can be cleared. The plan waits for the bars to stand. Where it moves no row only the
words change; else the grouped list takes the counted one's place and brightens from 0.3, as a screen does, so that
no row travels through another. The card of the automatic clear never fades. A later visit draws each bar at the length it had.

A worktree outside the repository goes by the same rule as one inside. One on the base's own line goes
once unused for a day, and says so under its name with a branch that its
folder does not name. A task started in Work always stays, and so does every worktree while one task there
cannot be read.
Each says in a few words why its folder stays, with the whole reason as its tooltip. Somebody at work there is
not said beside a build cache that goes, since that does not stop it.
Where a server is the one thing that keeps a merged worktree whose build cache can go,
its row has the stop of the Ports view.

The area beside the list says the amount and has the one press. It is **Clean up** where the press deletes
worktrees or branches, over a line that counts all it deletes and clears, and **Clear** where only build cache goes. It names under
**What the press does** each worktree, branch and repository it takes something of, with
the size, other projects under a head of their own with their paths. While it works that list is **Progress**, stays in its order and says of each what came of it, with
the one at work kept in view and each line counted; after the end it is **What was done**. Build cache does not come back with a worktree, and the list says so before the press. Under it stand what finds more to clear, what can be cleared later and after what
(1 GB or more, after a build an hour old, a cache that can be judged again, an agent or a terminal that ended, a merge), and the rule that clears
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
run ended since. Where a build cache could not be judged, its row says so and the view reads the sizes
again by itself: after 5 seconds, then at most every 30, five times in all, never while something is
cleared or measured or a question is open, nor after a press. The old sizes stand until the new ones came. Opening fetches nothing: what is merged is judged from `origin` as last
fetched, and while nothing merged stands **Fetch** asks `origin` and shows what that found,
removing nothing. The press
fetches, removes what is merged and then clears the build cache, one folder after
another; the row in turn says so. **Stop**, here or in the panel of the bar, ends the whole run after the folder it is at, a removal too, and every other clear under way. The page says **Stopped** only once the answers name something the stop left; one that came too late ends as any other run. It then says what went and what did not have its turn, with a button that goes on with those alone. A clear by the rule has no stop, since it would begin again: **Off** ends that. Where the fetch finds merged work that no row showed, that press removes nothing:
the page shows it, says **More was found to remove**, and waits for the next press. A removal
that a quit cut off keeps its own question, also after a stop left it. **Put worktrees back** stands
until a later press has removed something: one that was stopped before, or found more, takes nothing from it.

A press takes only what the sizes on the page counted. Where Atlas no longer holds that
measuring, that repository alone keeps its cache and is measured again, beside what came of
the others; its new amount waits for the next press.

The amount at the end is what the disk gained, never the sum of the rows. What a second press
goes on with adds its own gain. Build cache that could not be cleared stays in its group with the reason, and **Try N GB again** takes those alone. One that
came into use meanwhile goes to what stays, and one of which some folders stay says **Cleared in part**. The clear is told which worktrees stood there with a cache that
goes, so nothing goes from one that stood grey. A stop is no failure: what is left has its
turn at the next press. The run goes on when the page is left, and
is told on return; once it ended, leaving the view starts it anew, and **Put worktrees back** stands in a card of its own until that cleanup is closed or another one begins.
A worktree put back has no size, since its build output did not come back.

## States

| State | What shows |
|---|---|
| No folder of code is known | the choice of one |
| No reading came yet | the totals of the foot of the window, or empty bars that say they are read, and **Reading sessions and programs** |
| The read is off | **Reading is off** with **Turn on**; the chart keeps its tool uses |
| A sample failed, or none came for 15 seconds | the last figures dim, with a word that they were not read; the chart breaks its line |
| No server runs | **No server is running** in the place of the rows, and the area opens the first worktree's next port |
| Ten servers or more | the list scrolls under the field |
| A name that nothing has | **Nothing by that name** in the area |
| The worktrees are being measured | every worktree with an empty place for its size, and no press; the disk's bar already stands |
| Nothing can go | **Nothing to clean up now** with **Fetch** and **Measure**, what holds the disk and why it stays, and what can be cleared later |
| Another repository was not measured, could not be read, or lies on another disk | its row says so, and the press does not name it |
| A clear or a removal goes on | the amount so far, the line in turn, and **Stop**, while `origin` is asked and worktrees go too; the rows say what went |
| A run ended | what the disk gained, or only that it was cleared where the disk could not be read; **Put worktrees back**; **Try N GB again**; groups that went whole say **Removed** and **Cleared** |
| A person stopped it | **Stopped**, what went or **Nothing was cleared**, **Not cleared yet** on what is left, and the press that goes on |
| The sizes of one were too old to press | **Size changed** on it while it is measured again, beside what came of the rest; then its new amount and a press for it |
| The fetch failed | **Could not reach origin**, and the page as it was |
| The disk is not told | what is merged and what stays, without figures; no build cache to clear |
| No check runs | **No check is running** over the results of the sessions |
| The steps read is off | Checks says so, with **Turn on** |
| The ports were not read | the box of servers says so, no app is listed, and the common ports are still tried |
| Windows, Linux | no tile; the address says that load is not read there |
