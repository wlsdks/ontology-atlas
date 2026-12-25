---
title: "Choosing projects in a picked folder: a window that looks first, then opens what the person keeps"
doc_type: spec
status: draft
area: map
date: 2026-12-25
decisions: [8706b03b-8524-40fc-ae93-1b8d7a5ce1f0]
---

# Choosing projects in a picked folder: a window that looks first, then opens what the person keeps

## Decision

**Build first**, as the owner decided on 2026-12-25. This is slice 1 of [several projects at
once](2026-12-25-several-projects-at-once.md), which holds its pull requests. When a picked folder holds more than one project, a window opens over the current
screen, looks through it, lists what is there and opens only what the person keeps. The folder may hold anything: unrelated projects,
old copies, other people's code, a wrong pick.

| Asked for (owner, 2026-12-25) | Where it went |
|---|---|
| Projects lie mixed in one folder; tell them apart well; they are not always one product's services | *What it says of each*, *What it ticks* |
| A folder may be picked by mistake: a popup looks first, shows the projects and lets the person choose | *Flow* |
| Manage them together | The list, tasks and terminals of all, in the spec above; no group is needed for it |
| Think through every case; nothing may look unfinished or stuck | *Every case*, criteria 2 and 3 |
| It should do things by itself and well; an ADE is not simplistic | *What it does by itself* |

**The strongest case against.** A question on every pick is a cost. So one project opens without it, and a folder picked before opens
as it was left. The window is met once for each folder.

## Person and moment

A developer with years of repositories in one folder, who opens Atlas for the first time, or the wrong folder in a hurry.

- *Request* (owner, 2026-12-25): the words in the table.
- *Belief*: most such folders are mixed. Nobody counted.

## Today

A top folder without Git that holds more source files than notes reads as one code project, and Atlas offers one map for all of it
(`src-tauri/src/picked_folder.rs`). Only home, disks and system folders are refused (`vault/scope.rs`). Granting a picked folder
grants everything below it (`vault/grants.rs`).

## Problem and alternatives

Three windows were drawn and pressed through the same hard cases; the design holds all three.

| Window | Wins at | Lost, or won |
|---|---|---|
| **A list with ticks**, recent work first | knowing a project by folder, language and date; copies; 46 and 300 | Chosen |
| Cards with a small map each | looks | Lost: a project without a map is the same empty ring as the next; 300 never end |
| One press opens one, a second mode for several | opening a single one | Lost: several is the point here. Its best part is kept as "Open only this" |

A reader who had never seen Atlas chose the same: the list for 12 and 300, the cards last ([the
research](../research/2026-12-25-finding-projects-and-links.md)).

**What would sink this:** people untick or tick most rows each time. *Probe:* the first ten folders opened by people outside the
project. *Pass:* in 7 of 10, at most two rows change before Open.

## What it says of each

A row is a name, then one line: the folder above it, language, last worked, and what sets it apart. Copies say what they copy.

| Told apart | By |
|---|---|
| Worked on, and when | the last commit made *here*, in Git's own local log (`.git/logs/HEAD`, and one for each worktree) |
| Only fetched | the log begins with a clone and holds no commit; a pull is not work |
| The same repository again | the same address in `.git/config`, or the same first line in the log; the one worked on last leads |
| Not known: a cleaned log, a copy without one | no date is shown; it stands under "Older" |

**What it ticks.** Projects worked on in the last 30 days, no copies, nothing only fetched. One rule for 3, 12, 46 and 300. When
nothing is recent, nothing is ticked and the button says what to do. Links between projects are not looked for here, because that
means reading code in folders nobody chose. They are drawn after opening.

## What it does by itself

It puts worktrees into their repository, leaves out dependency and build folders, folds what was only fetched, folds "Older" from nine
rows on, finds a project that was moved, and remembers the choice. "How this list was sorted" says each of these in a line, and every
tick can be undone. A small local model could later write one line on what a project is; nothing here waits for it.

**Safe to look.** Before a project is chosen, Atlas runs no program, not even Git, since a repository's own settings can start one. It
reads names and three small files of Git's, regular files only, 64 KB at most, and follows no link. Names are shown as plain text:
marks that turn or hide letters are drawn as a box, long names are cut in the middle.

## Flow

1. The person picks a folder. The window opens at once over the current screen; names come first, then the details fill in.
2. They look, tick or untick, and press "Open 4". Or "Open only this" on a row, or "Another folder".
3. Atlas opens those, grants only those, and shows [all of them](2026-12-25-several-projects-at-once.md#all-projects).
4. Next time the folder opens as it was left, without the window. "Choose projects" in the title bar brings it back.

Escape or the close button leaves everything as it was: the open project, its terminals, its agents.

## Every case

| Case | What happens |
|---|---|
| One project | no window; it opens as today |
| None | says how many folders were looked at; another folder, add one by hand, or open as documents |
| Picked too deep, inside a project | names the project it belongs to and offers that one |
| Home, a disk, a system folder | refused with the reason, as today, and a way to pick again |
| Same repository twice, a fork, a backup | "copy of shop-api" with its folder and date, under the head its date belongs to; only the one worked on last is ticked |
| Worktrees | inside their repository's row, wherever they stand |
| One repository with several packages beside loose ones | one row; its packages are its map's matter |
| Two projects with one name | the folder above stands in the line, as Monitor does |
| No Git | listed as a guess, "no Git"; it gets a map and no tasks |
| 46 from one folder | one row for the folder, "4 of 46 chosen", which unfolds; its tick takes all |
| 300 | recent ones open, the rest folded with their count; search by name, folder or language |
| macOS refuses the folder | says which switch to turn on, opens that page, and goes on when the person comes back |
| Some folders inside are refused | the rest is listed; one line counts the refused and says how to allow them |
| Not downloaded (iCloud) | named, not downloaded, and not opened until it is |
| Slow or network disk | what is found can be chosen at once; "Stop here" keeps it. No folder may hold the look for more than 2 seconds |
| More than 20,000 folders, or more than four levels down | stops, says so, and offers to add by hand |
| A project it missed | "Add one by hand", remembered for that folder |
| A new project later | one line, "invoice is new", with Open and No thanks; never opened by itself |
| A project moved | found again by its log within the picked folder, tasks and all, and told in one line |
| A project gone, its disk unplugged | the others go on; find it, or take it off the list. Its records stay |
| Atlas closed or stopped halfway | the same projects open again; a stopped task has Continue, as Work has today |
| Hidden or odd names, pipes, endless files, links in circles | shown as text or passed over; nothing hangs, nothing runs |
| Recent folders | a top folder is one row there, with its count of open projects |
| Dropping a folder on the window | stays what it is today, adding documents. **Not in this slice** |
| Opening from a terminal | no such way exists today. **Not in this slice** |
| Keyboard and screen reader | a dialog with its focus kept in; Space ticks, Enter opens, `/` searches, Escape leaves. During a search Enter goes to the first match and opens nothing; rows are checkboxes, a folder can be "mixed" |
| A small window | the list scrolls between a fixed head and a fixed row of buttons |

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| Empty | "No projects found", and how many folders were looked at | another folder, add by hand, open as documents |
| Loading | names and folders, with bars where details will be, and a count that runs | tick and open already; no row moves under the pointer, and nothing more is ticked once the person ticked |
| Error: refused | which switch in System Settings | open it, or another folder |
| Partial: slow disk | "5 found so far", still looking | choose now, or stop here |
| Largest real case: 300 | 8 rows, two folded counts, search | open the ticked ones |

## Copy

The Korean words stand in the design. A reader new to Atlas read them, and eight were changed for it. No content-designer has judged them.

| Key, under `projects.choose` | Where it appears | English |
|---|---|---|
| `title`, `lead` | head | {count} projects in {folder} · Pick what to open. The {recent} you worked on lately are ticked. |
| `untouched` | below the list | Your files stay as they are. What you leave out is not touched, and you can add it later. |
| `only`, `open`, `none` | row; button | Open only this · Open {count} · Pick something to open |

## Mistakes and edge cases

- Opened too much: "Choose projects" takes it off again; its files, tasks and records stay. Opened too little: the same way.
- The built-in agent's turn ends when another folder opens (`docs/features/map/agent-panel.md`): the window says so before Open.

## Out of scope

Links between projects, groups, and tasks across two projects: later slices of the spec above.

## Acceptance criteria

1. **Told apart.** Given the planted mixed folder and the planted hostile one of the research, when each is picked, then rows, ticks and
   copies equal the answer key, and nothing in either ran or changed. *Rust test, new.*
2. **No dead end.** Given every case in the table, when a test presses every control in it, then each leads somewhere, no screen is empty
   and none waits without a way out. *Browser test, new; the design passed the same walk.*
3. **Nothing lost.** Given an open project with a running terminal, when the window is closed, fails, or finds nothing, then the project,
   its terminal and its agent are as before. *Browser test, new.*
4. **As it was left.** Given a chosen folder, when it is opened again after one project moved and one was added, then the moved one is
   found, the new one is offered, and no window asks. *Rust and browser test, new.*
5. **Quick.** Given 1,000 projects, when the folder is picked, then names show within 0.2 seconds and details within 2. *Rust test, new.*

## Risks

1. **The date misleads**: Git clears old lines of its log. So a missing date is said to be missing, and never read as "not yours".
2. **Half a mode ships.** So nothing in this slice shows a control of a later one.

## Forecast

70% that the owner opens a folder of several projects through this window and keeps it that way for two weeks; read in the app's list.

## Later

A folder dropped on the first screen opens this window. A way to open a folder from the terminal. One line on each project, written
by the local model.

## Owner question

None. The four choices behind it are decided (*What the owner decided*, in the spec above).

## Revisions

- 2026-12-25: first draft, after the owner's words on mixed folders.
- 2026-12-25: the owner decided that this comes first.
- 2026-12-25: building started; the probe before it, its new measure and its figures stand in the spec above.
- 2026-12-25: the built window was refused by a designer who had not drawn it, and changed: Enter during a search opened projects out of
  sight; ticks and rows changed under the person while the folder was read; a still window looked stuck; "above" and "last month" were
  not always true. A date stands in its own column, and what adds a project stands beside the buttons.
- 2026-12-26: two things settled while building. A folder that was opened as one before keeps its own permission for as long as a row of
  its own is on the list; choosing projects in it later takes nothing back. And a choice none of whose projects has a map yet leaves no
  row in the recent folders, as nothing of it was ever in front; picking the folder again opens it as it was left.
