---
title: Menu bar
doc_type: feature
status: current
area: desktop
routes: []
---

# Menu bar

On a Mac, Atlas puts a compass in the menu bar while it runs, also once its window is closed. The compass says whether a Claude Code
session waits for you, and its menu says which. Neither needs Work open. It is the first part of
[the menu bar control tower](../specs/2026-12-25-menu-bar-control-tower.md).

## The icon

It has five drawings, black and clear, which macOS tints for the menu bar.

| Drawing | Means |
|---|---|
| Needs you | a session waits for an approval or an answer; from two on, the number stands beside it |
| Trouble | a session list could not be read twice in a row, or a session failed or is in a state Atlas does not know |
| Working | sessions work and none waits |
| Quiet | every list was read and nothing waits, works or failed |
| Nothing known | no list was read yet, session status is off, or you have opened no folder in Atlas yet |

The tooltip and VoiceOver say the same in words, such as "Ontology Atlas, 2 sessions need you".

## The menu

Each project has one line, in the strongest state of its sessions, in this order: those that wait, the
longest wait first; a list that could not be read; those that waited when their list was last read;
those that may wait; those that failed. Below a line come those that work, and one line for all that
finished or are idle: Atlas cannot tell the two apart. Then Open Ontology Atlas and Quit Ontology Atlas.

- **Nobody waits.** When every list was read and nothing needs you, the menu says so first, with what
  was checked, also while sessions work.
- **A press.** For the repository open in the window, a line that waits opens
  [Needs you](for-you.md) and any other opens [Work](work-status.md), without loading the page again.
  Atlas shows no session of another project or of a folder outside Git, so such a line opens a submenu
  instead: it says to answer in the terminal or app the session runs in. For a session that runs in
  the background with no terminal it says to open `claude agents`.
- **Which one.** The submenu lists the project's sessions, each with the name of its worktree once
  one runs outside the main checkout.
- **Times.** "Since 3:12 PM" is written as the Mac writes times, with the weekday for another day. It
  stands only where Atlas saw the change; a session that waited already when Atlas first looked has no
  time.
- **Not known is not calm.** While a list cannot be read, the menu says that Atlas cannot tell and when
  it last could.
- **Length.** Past eight lines, projects that work fold into one. Nothing that needs you folds.
- **Names.** Two projects of one name show the folders above them, as many as tell them apart.
- **An open menu** stays as it was, and so does the icon, until you close it.

## What it reads

It asks for the session lists that Work reads, under the same switch, **Session status** (Settings ›
Work, which the menu opens while it is off): when Atlas starts, a second after a session's file
changed, never oftener than every ten seconds, and every five minutes otherwise. It asks every minute
while one list cannot be read, or after sessions twice changed with no file telling of it, until one
tells again. Only sessions in folders you chose in Atlas count, in those it made for you, and in the
worktrees of their repositories. The state is kept in memory; no session name, id or text is. Switched
off, the menu shows no session at once.
[The storage rule](../../.claude/rules/surface-exceptions-workshop.md) holds the whole account, and
[the decision](../records/decisions/2026-12-25-session-list-read-for-the-menu-bar-96bb23b0-b84f-49ad-8559-737c159a6a5f.md)
the reason.

## With the window closed

Closing the window leaves Atlas in the menu bar and gives back what the page took. The first time, a line
under the icon says so and names Quit and the setting. **Settings › General › When you close the window**
brings the old way back: there closing quits Atlas.

- **No question.** Closing asks nothing, since what runs goes on and unsent words wait. A line under the
  icon then says how many terminals and chats run and that words wait, for six seconds. Quit in the menu
  and Command Q ask first. The Dock's Quit, a log out and a restart do not, because macOS does not let them.
- **Quit when agents finish.** With an agent running in Work or a chat, and no unsent words, that question
  has a third answer. The window closes, and Atlas quits once no agent has worked or waited for you for 30
  seconds. An agent whose state Atlas cannot read counts as working, and so does a Claude Code you started
  yourself in a task's terminal. Another program of yours is not waited for, nor is a command that Claude Code
  left running behind an ended turn. Opening
  the window or the menu's line takes it back. It is not offered while the session lists are switched
  off in **Settings** or cannot be read, since nothing then tells when Claude Code is done.
- **Coming back.** The Dock, the menu's Open Ontology Atlas or a line of the menu opens the window at the
  place you left.
- **What keeps the page.** Unsent words, an agent at work, an open terminal, a running schedule, an update
  being installed, a result of [Teach the AI](teach-ai.md) not copied yet, wiki pages being written by the
  model on this computer or waiting for a yes, and a summary under way in Review. The window is hidden then,
  and its page goes once none of them is left. The idle conversation of the agent that runs on an API key
  or a local model goes with the page.
- **Schedules** of the folder that was open still run, unseen.
- **A long wait.** A session that waits for five minutes is told once, by a notice that names its project.
  None is sent while Atlas is in front, nor with **Settings › Notifications** off for waits or for the
  system.
- **What it costs.** With no agent running and nothing that keeps the page, one process, held by every
  release to 60 MB, 0.1% of a core and one wakeup a second, the icon's 3.4 MB aside
  ([the budget](../specs/2026-12-25-atlas-at-rest.md)).

## When you log in to the Mac

Atlas opens in the menu bar with no window, so a session that waits shows before you open anything.

- **How it goes on.** The first time an agent or a terminal works in Atlas, Atlas enters itself in macOS's
  list of what opens at login, once, and a line under the icon says so. macOS shows a notice of its own. It
  does not where closing the window quits Atlas.
- **How it goes off.** **Settings › General › Open when you log in**, or System Settings › General › Login
  Items. Atlas never turns it on again by itself. Turned off in System Settings, it goes on again only there,
  and the switch in Atlas opens that page.
- **What runs.** The icon, its menu, the notice of a long wait and the schedules of the folder that was open
  last, as with the window closed. One that came due while the Mac was off runs a few minutes after the login.

## Not yet

- A wait's time here and its age on Needs you can differ: that page counts from when it first saw it.
- Chats inside Atlas, Codex and other agents are not counted.
- It answers nothing: approving and typing stay where they are.
- Windows and Linux have no such item, and closing the window quits Atlas there. Quitting has no third answer
  there.
