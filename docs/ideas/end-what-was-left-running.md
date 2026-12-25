---
title: End What Was Left Running
doc_type: idea
status: draft
area: agents
date: 2026-12-25
description: "Atlas shows programs that agents and tests left running, with the CPU they use, and ends the clear cases on a press."
---

# End What Was Left Running

**In short.** Some programs that agents and tests start go on after the work is over. Atlas would list them and end the
clear cases on a press. Nothing is built until the owner says so.

**Recommended.** First repair what leaves them. Then the list without End, if the one-day watch finds enough. Then End on a
press. A switch that ends them by itself is *not* recommended now: no condition protects a script that waits.

**Words.** A *group* is a program with everything running under it. Its *head* is the topmost one. *launchd* is the
part of macOS that takes over a program when whatever started it has ended.

## Person and moment

A developer who hands work to Claude Code or Codex. The Mac is busy and no window says why.

**Episode, 2026-12-25, the owner's Mac.** Seven programs left by dead tests used about one of 18 cores, the oldest
for twelve hours.

**Against the idea.** An hour later the 42 groups left used no CPU and 361 MB. Our tests are being repaired. One
person was observed.

## Problem

Monitor adds programs up by name, so a forgotten shell and one in use share a row. The person leaves
everything, or restarts.

## Idea

One row, **Left running**, inside the Programs list of Monitor › Resources, so its CPU and memory stand beside every other
program's. It has **End all** for the clear cases. Opened, it also shows programs to check first. macOS only.

### When a program may be ended

All seven conditions must hold for the whole group. Atlas reads them again just before each request. **A fact that
cannot be read counts as "no": the group is not ended.** The one exception stands under 6.

| | Condition | What it prevents | The fact, and when it cannot be read |
|---|---|---|---|
| 1 | Every program belongs to this account. None is Atlas, runs above Atlas, or is held by Atlas | Ending another person's program, or Atlas's terminals | Account and parent, from the list macOS gives. No list: nothing is shown |
| 2 | Whatever started the head has ended, and it was not macOS | Ending work under a live agent, or a helper macOS runs on purpose | The head's parent is launchd, and the version number of its original parent is not launchd's. Unread: no |
| 3 | Every program works in a deleted folder of the Mac's temporary area | Ending a long job whose worktree was removed | The path is in `/private/tmp` or `/private/var/folders` and "does not exist". Any other answer, or none: no |
| 4 | Every program is on a written list: shells, `sleep`, Git, Node.js, Python and the like | Ending an agent, an app, or tmux with all its terminals | The program file, and whether it holds a terminal's other end. File unknown or not listed: no |
| 5 | If it has a terminal, that terminal is closed | Ending a shell in an open window | No program of this account holds the other end. One holder: no |
| 6 | Nothing shows that it is in use: no socket that listens, a port or a file; no connection to another computer; no pipe to a program outside; no ordinary file open for writing, even a deleted one; no request to keep the Mac awake | Ending a server, a download, a job with a log, `caffeinate` | What each program has open, and the Mac's list of such requests. One unread: no. **Exception:** links through macOS's own messaging cannot be read at all |
| 7 | It lasted: the head is 10 minutes old, and 1 to 6 held for a minute | Ending something between two steps | The head's start time, and Atlas's own looks. A gap restarts the count |

**Checked on this Mac, without special rights:**

- *2.* The original parent's *unique number* is not safe: it turns into launchd's when the program is replaced after its
  starter ended. Its *version number* stayed right. **Risk:** the call that gives it is not in Apple's public SDK, so a
  macOS update may change it.
- *3.* `git worktree remove` gave no warning while a job ran there. The job met every earlier condition,
  and ending it lost its result. All 44 groups were in the temporary area. The price: leftovers of removed worktrees are
  never in End all.
- *4.* A place cannot decide it: `zsh` is part of macOS, and Git can run from inside Xcode. An agent that runs as Node.js
  still looks like Node.js.
- *5.* All 31 leftover shells had a closed terminal; all 11 terminals in use had a holder. But programs of other accounts,
  358 here, could hold one and cannot be read. After its terminal closes, a program may read as having none. Atlas
  must never *open* a terminal to test it: ours hung.
- *6.* Counting deleted files saves a job whose log went with its folder. The exception can cost a small helper that
  waits for a hotkey: it looks unused.
- *7.* It follows the head, because a waiting loop starts new programs all the time: 18 in two seconds in our copy.

That leaves 38 of the 44: four listen on a port, and two, both Git, held a file open for writing. Ports has no Stop for a
server outside a session, so those four stay.

**How it ends.** Atlas asks the head first, waits up to five seconds, and only then asks what ran below it. If the head
stays, Atlas asks nothing below. The other order is dangerous: when we ended the lower program first, four of five
scripts went on to their *next line*, which could delete or send something.

**Force Quit** is a second press, only for a program that was asked and stayed. It too starts at the head. Our copy
of a stuck shell needed it.

### Today's cases against the conditions

All met 1 and 4. For none were the original parent (2) or what they had open (6) recorded.

| Program | 2: starter ended | 3: temporary folder deleted | 5: terminal closed | 7: age | Result |
|---|---|---|---|---|---|
| Shell, 97 CPU minutes | Yes | Yes | Has one; state not recorded | 106 min | Probably in End all. Ends only by Force Quit |
| Two filters that Git ran | Yes, for the Git above | Yes; Git's own folder not recorded | None | 12 h | Open: Git may have held a file for writing, as two others did |
| Three stand-ins for an agent, under shells | Yes, for the shell above | Yes; the shell's folder not recorded | Has one; state not recorded | 3 h | Probably in End all. The shell may need Force Quit |
| One more stand-in | Yes | **Not recorded** | Not recorded | 39 min | Unknown |
| 22 stand-ins for a sign-in | Yes | **No, the folders existed** | Not recorded | 3 min to 11 h | **Not in End all.** *Check first* only if Atlas saw the agent |

A stand-in is a small test script; even named claude it shows as a shell.

***Check first*** is for programs whose folder exists or was a removed worktree. Atlas lists one only if it saw it
run under an agent that has since closed. One press ends a set of alike programs, after a question. Atlas follows the
agent program, not the session, which a new program can continue. When Atlas restarts, the link is lost.

### What a wrong end could cost

**No condition solves this one.** A script in a temporary folder that waits between two pieces of work looks exactly like a
leftover: a tunnel that tries again, an hourly backup, "sleep eight hours, then back up". Thirteen looks in 11 minutes never
caught one at work. If its folder was deleted, End all ends it, and nobody is told that the backup never ran.

A press has a person who can notice the name; a switch has nobody. So the list may join only programs of the same name
from folders named alike, and an odd one stands in its own row. A long calculation that writes only at the end can be
lost the same way.

### What changes in the decision of 27 November

[ed30a160](../records/decisions/2026-11-27-workshop-control-tower-actions-ed30a160-8c82-4942-a3ca-40c0e59f1c53.md) allows
ending leftovers on a press. Its rule finds none of the seven.

- **Stays:** the log line comes first; everything is read again; one program at a time; never an agent, an open
  terminal or another account; macOS only.
- **Changes:** closed terminals and programs below are allowed; the list of names now holds shells and small tools; every
  folder in the group must be a deleted temporary one; Force Quit comes on a second press.

This needs a new record before any code that ends something. Atlas looks only while Monitor is open.

### Words on screen

| State | Words |
|---|---|
| Name of the row | Left running |
| First minute | Looking… |
| None | None |
| Some | What started them ended; folder deleted · **End all** |
| Under it | {youngest} to {oldest} · zsh ×{count}, Git ×{count} |
| Opened, first part | {count} for End all |
| Its note | {count} with an open port are left out. They are in Ports. |
| One row | {folder}, deleted · {program} ×{count} · {age} |
| Opened, second part | {count} to check first |
| Its note | The agent that started them has closed. They may still be working. · **End** or **End {count}** |
| Its question | End {count} {program}? They run in {folder}. If they are still working, that work stops. · **End** · **Cancel** |
| Working | Ending… |
| Done | {count} ended |
| Some stayed | {ended} ended, {count} {program} did not · **Force Quit** |
| Beside it | Their windows are closed. Unsaved work is lost |
| Forced and still there | {program} is still running. Restarting the computer ends it. |
| Changed | {count} left alone: something changed |
| Not readable | Atlas could not read the running programs. It will try again. |

### Slices

0. **Leave less behind.** 30 of the first 42 groups were shells begun with the line Atlas's own Work terminals use, from
   test folders. Repair that whatever happens here.
1. **The list, without End**, if the watch passes. The owner uses it for days and says whether anything on it was
   wanted.
2. **End all, then Force Quit.**
3. **Check first**, if Atlas sees enough of who started what.

**Not planned: the switch.** It would need proof that waiting scripts are safe, and its own decision.

## What is new

[Jenkins](https://wiki.jenkins.io/display/JENKINS/ProcessTreeKiller) marks what a build starts and ends it when the build
stops. [systemd](https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html) asks everything a service
started, then forces it. They know what they started; Atlas must infer it. Read 2026-12-25.

## What would prove it wrong

1. **The one-day watch, running now; its result is not known.** It notes what stays, its CPU and its
   folder. *Pass:* the leftovers use at least one core-hour that day, and the owner wants none whose folder was deleted.
   If they use less, build only slice 0. If one was wanted, find the condition that saves it, or keep the list without
   End.
2. **The repair.** If the list stays empty for a week after slice 0, stop there.
3. **One wanted program ended** by End all: take End all away and keep the list.
