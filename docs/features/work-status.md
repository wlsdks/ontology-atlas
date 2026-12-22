---
title: Work status
doc_type: feature
status: current
area: git
routes: [/work-status]
---

# Work status

Work status answers "which agent is holding which worktree, and is that work
merged yet?" for one Git repository, in the installed app.
Since 2026-12-21 the page is **Running** on a codebase folder's rail (`g w`); the
route, the code and these documents keep the name Work status. It shows the
agents at work in the repository's worktrees now, and this computer's load;
the waits of every screen gather in [Needs you](./for-you.md), and agent setup
is the [Agents](./agents.md) tile. Review and Git do not show a non-main
worktree's work, so the worktree list stays reachable here, under the list.
This page describes what ships today: the first slice of
[the Running spec](../specs/2026-12-21-running-tab.md), a fifteen-minute clock
beside one list of agents grouped by what needs the person, a waiting row that
asks its question in place, and this computer's load under the list; the reads
come from [the first spec](../specs/2026-11-21-work-status-destination.md) and
[the live round](../specs/2026-11-25-work-status-live.md).

## Which repository

Work status reads the code folder connected to the open folder's project, the one
the map, Harness and Review read (`useBoundCodeFolder`); with none connected it
reads the repository the open folder lives in. When the connected folder is not
on the disk any more, that repository is offered instead of read
([the rule](map/node-datasheet.md)). **Choose another folder** in the
header grants a read of another repository for this launch and records nothing.
Nothing in the repository is written. With no code folder connected and no
repository around the open folder, and when the recorded one is not granted, the
page is the shared preview stage (`PreviewStage`, `specimen="workshop"`): a plate
labelled Sample shows three worktrees, their state and the files each agent is
changing, then the way forward. Without a connection that is the shared
**Connect code folder** offer (`useCodeFolderOffer`), whose answer every screen
reads; for an ungranted folder it names that folder, and choosing it reads again
at once.

## What it reads

Every read goes through the hardened Git runner in `src-tauri/src/git/runner.rs`
(no hooks, no fsmonitor, no lazy fetch, no transport). A read that has not
finished in 10 seconds is ended with the program it started. A fact it was
reading shows as unknown; if it was one of the three reads that find the
repository, the folder shows as not read. A cleanup plan that cannot read the
repository's branches or origin's refs lists nothing to remove. A read that
stalls or panics holds no place against the worktree reads that follow:

- `git worktree list --porcelain -z` gives one row per worktree. A worktree
  outside the chosen folder appears only when its `.git` file and the
  repository's record for it point at each other.
- A row whose head has commits the base branch (`origin/HEAD`, else `main`,
  else `master`) does not have stands at **Working** with its commit count.
  The base is read at the fetched `origin/<base>`, since pull requests merge on
  the remote and the local branch is often left behind; only a local branch
  strictly ahead of the remote stays the base, and one that has gone its own
  way reads the remote only when it tracks it (a branch following a fork's
  upstream keeps its own line). The base branch's own row never counts
  unpushed commits as work beyond the base.
- A head with nothing beyond the base branch has **no commits beyond** it,
  naming the base branch. It is **merged**, and folds into the Merged group,
  only when its branch moved after it was created (the first entry of its
  reflog names another commit) and its head is an ancestor of the base branch
  off its first-parent line; a branch created at a merged commit that never
  moved is not merged. When the first-parent line cannot be read the row says
  it was **not measured**. The main checkout and a worktree on the base branch
  are never merged rows, and a row a live session holds stays under it.
- A lock names its holder. Claude Code writes
  `claude agent agent-<id> (pid <pid> start <time>)`; the time is the session's
  start in UTC. Atlas reads the start time of that one pid (`proc_pidinfo` on
  macOS, `GetProcessTimes` on Windows, `/proc` on Linux) and compares it with
  the reason within one second (two on Linux): a match is a live holder, a
  mismatch or a gone pid is a lock left by an ended session, and a reason it
  cannot read counts as held. The lock time is the `locked` file's modified
  time.
- An agent program at work in a worktree holds it too, lock or not. Atlas
  lists the person's own processes and keeps, for each, only its parent, start
  time, executable path and working folder; never arguments or environment.
  A process whose working folder is in a worktree counts for the agent
  program above it (`claude` or Claude Code's `versions/<version>`, `codex`),
  so the Codex app's one background server shows in each worktree a command
  of its runs in. An agent the system launched (parent launchd or init), such
  as that server, is not counted for its own folder, so an idle Codex app
  shows nothing. A worktree stays credited for 90 seconds after its last
  sighting while that agent still runs; sampling is every one to four seconds
  while the screen is visible, so a command shorter than that may be missed.
  Only an agent's own command tree has its working folder read. A command
  under an Atlas agent session counts for that session. A process of the same agent that
  locked worktrees joins that lock's session. Windows reads no processes: the
  snapshot's `agentProcessesRead` is `{ "kind": "unknown", "why": "no-source" }`
  there, never an empty list taken for "no agent";
  Gemini CLI runs as `node` and is not named. The load read below adds memory,
  CPU time and program name for the processes under an agent, on macOS only.
- A worktree that an Atlas agent session (ACP) works in sits under
  **Claude Agent in Atlas**; so does the main checkout while such a session
  works there. Each session is its own agent, so two conversations in one
  worktree show as two (`acpPids` on the worktree's row).

## Waiting for you

A program in a folder says an agent is there, not whether it works, has
finished its reply or has stopped to ask. Claude Code keeps that in its own
session list, and on macOS Work status reads it:

- **The call.** `claude agents --json`, the program found at
  `~/.local/bin/claude`, `/opt/homebrew/bin/claude` or `/usr/local/bin/claude`
  and nowhere else, with no input and an environment of `HOME` and Claude
  Code's switch against nonessential traffic. It runs under macOS's sandbox
  with every network operation denied, so nothing leaves the Mac; it and
  anything it started are killed when it ends, or after five seconds or one
  mebibyte of output. Why:
  [the decision](../records/decisions/2026-11-23-work-status-session-list-no-network-929c2179-7882-4c40-a4bc-83cfbb2612cf.md).
- **When.** Only when a visible page asks: Work status, or For you, which
  shows the sessions waiting for you
  ([the decision](../records/decisions/2026-12-19-for-you-reads-claude-sessions-37ad7ca2-e4bc-4da2-a0af-a31c35a8afaa.md)),
  while the session-list switch is on and a Claude Code process is seen: once
  in ten seconds, or a second after such a process appears or ends, one read
  serving both and never two at once. With neither page visible, nothing runs.
  A state can therefore show up to ten seconds late.
- **What is kept.** For each session: its process id, its folder, its start,
  what it says of itself and, while **Show session names** is on, its name.
  Its ids are dropped as the list is parsed and reach nothing that is kept. A
  name is kept only when it is text: control and direction-override characters
  are removed, and it is cut to one line of at most 60 characters, never inside
  a Hangul syllable. It is held with the last list and dropped with it, never
  written to a file, a log or storage, and never sent to an agent or the
  network. Why:
  [the decision](../records/decisions/2026-11-25-work-status-session-names-3c8614d6-9b02-4b18-9e12-95d935c9434c.md).
  A session
  counts only when its process is one Work status already shows and its folder
  lies in one of the repository's worktrees (the main checkout, a worktree
  under it, or one whose own `.git` file names this repository); the page
  receives the worktree, the process id, one of five states and the name, and
  nothing is written.

| The session says | Its row |
|---|---|
| it waits on a permission prompt or a sandbox request | in **Needs you**: the question, the command, and where to answer |
| it waits for input, a dialog or a worker's request | the same, with its own question when the list gives one |
| it is busy | working, with the step it runs |
| it is idle | **Finished** while not looked at, then **Idle** |
| a background session failed | in **Trouble**: **Failed** |
| anything else, an unknown field, no list | its last line, as before |

**Needs you** comes first. A waiting row leads with its question at the title
step, the agent's name after it; then the command as written; then the answer.
An Atlas conversation's request is answered in the row with **Allow once** and
**Deny**, the two options its own card offers, sent through that card; a request
that needs its card (a change to review) offers **Open there**, and so does a
command or path the row cannot show to its end (cut, or wider than the row), so
Allow never approves words the person cannot see. Focus moves to
Deny only when the row first appears and nothing else holds focus. A plain
`git push` of the worktree's own commits asks **Push 2 commits to origin?**
with what a yes does (**Only the 2 commits go up. 3 uncommitted files stay.**),
for an Atlas conversation and an agent started elsewhere alike. While Running
shows a conversation's request, that request's work card steps aside; a card
for any other request stays. An agent started outside Atlas is never answered
here: its row says where to answer, **Answer in Claude Code in iTerm**, and the
folder, with no button. With no question known, where to answer leads the row.
The time beside a waiting row counts from when the wait began, and its lane
carries an amber bar from then.

### The list

Running is one list beside a fifteen-minute clock (**15 min ago**, **10 min**,
**5 min**, **now**), with a key for its three marks. Rows group by what they
need: **Needs you**, **Trouble**, working, **Finished** and **Idle**. A group has
no heading, only a wider gap and a name for screen readers; each row says its
own state beside its name. A row is one agent: its name (the session name, else
its branch), its state, then the step it runs now as written, a command cut only
between whole arguments, with one time: seconds in an active row's first minute,
then whole minutes, then hours. A new step replaces the words of its line and
holds them two seconds at least. A subagent has a line of its own up to five;
past five the rest fold into one line, **Longest running**, with that subagent's
command, which unfolds in place. A lead whose step only waits on its subagents
says **Waiting for 9 subagents** beside its name and gives its line to them.
Background jobs have lines too. A finished row lists the files it changed and a
**Seen** chip that moves it to Idle.

On the clock each row draws how many of its hands worked (a soft silhouette),
each step a mark on its lane, the step running now as its live run, and a wait
as an amber bar. Pressing a name opens the agent under its row: tool, pid, model,
context, branch and the folders it shares, its last steps, subagents and
background jobs, the files it changed under the map concepts that cite them, and
its commits. The header counts agents, subagents (when there are any) and
worktrees. The **steps** read (`atlas.workStatus.stepsRead`) turns the step
lines on and off; with it off a row says what runs without the command.

### The reads panel

A small sliders button in the header opens **What this screen reads**: one
line saying everything is read on this Mac only and nothing is saved or sent,
then one row each for session status, session names, steps, file changes and
memory, CPU and GPU. Each row is its name, one line on what it shows (or what is
missing while it is off), and an On/Off switch; all are on by default. **How
each one is read**, folded beneath, holds the full account of each read: when
it runs, what it reads and what it never keeps or sends. The choices are kept
in the app's storage beside the session-status choice, and the
app holds each one too.

The header carries words only when rows can no longer say who waits:

| Header | The session-status row says |
|---|---|
| nothing beside the button | that it shows which session waits for your answer; the folded account names the command, every ten seconds and a second after a session starts or ends while Work status is open, no network access, nothing written by Atlas |
| **Session status not read**, in amber | why: Claude Code was not found in the three folders, did not answer within five seconds, ended with an error, or printed a form Atlas does not know. Until a read succeeds no row can say that its session waits |
| **Session status off** | that Atlas does not run Claude Code, so no row can say whether its session waits or has finished replying |

Pressing the words opens the same panel.

Switched off, the page stops asking and tells the app, which holds the choice
too: an ask already on its way starts no `claude`, and the list held in memory
is dropped. Switched on again, the next read comes a second after the last one
at the soonest. Rows go back to the words they had: a
program in a folder still reads as working. The choice is kept in the
app's storage (`atlas.workStatus.sessionListRead`) and is on until
the person turns it off. Where the read never runs (Windows, Linux) the header
says nothing about it.

Session names switched off leave the screen at the next draw and the app drops
the names it held; switched on, they return within one list read. With
session status off, the names row says names come from that list.

Limits: Claude Code only, the default settings folder only, macOS only. A
background session and a subagent's own wait have not been seen through this
read. A running session that is missing from the list is not counted or named.

## File changes

On macOS, while Work status is visible and **Watch file changes** is on, the
app takes macOS's file-change notices for the folder of each worktree, through
the watcher the folder watch already uses: one watcher for every worktree. A notice counts as a file change
when its path is not under `.git`, not under a dependency or build folder
(`node_modules`, `target`, `.next`, `out`, `dist`, `build`, `.gradle`,
`DerivedData`, `Pods`, `.venv`, `__pycache__`, `coverage`) and not ignored by
Git; Git answers that through the hardened runner at most once per worktree in
ten seconds, and never twice for one path until that worktree's `.gitignore`
changes. No file is opened and no file name is kept: per worktree the app holds
the time of the last counted change and counts in ten-second steps for an hour
(99 at most per step). When macOS says it dropped notices it names a folder,
often `/`: each worktree holding that folder or inside it counts one change in
that step, and nothing is rescanned. Why:
[the decision](../records/decisions/2026-11-25-work-status-file-change-notices-1c163935-120b-4f73-9c2e-9cf11f023ee3.md).

The page asks every two seconds while visible, and the app answers from memory.
A counted change sets when the worktree last changed, which the worktree list
shows; the file's name follows from the next Git read, which the change makes
due, still at most once in ten seconds. A change promotes no row and names no
state. Hidden, no watcher runs and the hour has gaps; switched off, no count is
held.

## Load

On macOS, every five seconds while Work status is visible and load is on, the
app reads memory, CPU time and program name of each process under an agent
program, the memory, CPU time and working folder of a `java` process outside
every agent's tree, and for the whole Mac memory in use, macOS's pressure level, CPU
in use and the GPU's busy percentage. It never reads a command line, the
environment or open files, spawns no program and needs no administrator
rights. Where the system has no load source (Windows, Linux) the load answer is
`{ "kind": "unknown", "why": "no-source" }`, which the page takes at once as
unsupported (the This computer panel says `workStatus.tower.noLoadSource`) and does not ask again while the screen stays visible (hiding and showing it asks once more); `null` still means Rust holds load off or
another sample runs, and the page asks again. Why:
[the decision](../records/decisions/2026-11-25-work-status-load-read-43842310-f121-42ab-973d-4b72806a0f94.md).

A process counts once: for the worktree its working folder lies in, else for
its nearest ancestor's. Programs are grouped by name: agent programs, Node.js,
Rust build, Java (a Gradle daemon when its folder gives it away), Xcode build,
Python, Git, and other programs. CPU is said in cores. GPU use is the whole
Mac's, since macOS names no program for it without administrator rights. A
failed sample says so in the panel; a Mac that reports no GPU figure shows none.

The page also sends the pids of the listed sessions, at most 64,
and Rust credits each process it already measured to a session the page sent:
an Atlas agent session when one is among its ancestors, else the nearest agent
program among itself and its ancestors whose pid was sent, so a session started
inside another keeps its own tree. Only a pid the page sent comes back. A session whose figure Rust did not
give, such as one Atlas knows no pid for, shows no load line. Why:
[the decision](../records/decisions/2026-11-25-work-status-session-load-635500f0-5355-46c2-a37f-93d4cac16afc.md).

### This computer

Under the list, always, a panel named **This computer**. On the left its CPU over
the same fifteen minutes, smoothed over three samples, with how long Running has
recorded it; a gap stays a gap, and until two samples exist the baseline says
**Recording from now**. Its title row says the cause when the computer is busy:
**Reading** until the first sample, **Not read** after a failed one. Overloaded
comes from critical memory pressure, Busy from high pressure, 90 % or more of
the cores in use, or the GPU at 90 % or more for six samples; once macOS's
1-minute load average is read, also from 2.5 times as much work as the cores
can run. The first sample, and a cores figure that follows none, set the
judgement at once; after that a change waits for six samples in a row, and
cores step it down only under 80 %. On the right, cores in use of the total and
memory in use of the total in GB, red only when overloaded.

Under it, the programs, five rows before they scroll: the program, the agent
that started it (a name the row above already gave recedes), its cores and its
memory in GB with one decimal, each figure's unit one ink below it, and why it
has no Stop (**In use by its agent**, **The agent itself**, **Not started by an
agent**). **Worktrees 15**, with how many have no agent and how many are merged,
unfolds the worktree list: when each last changed, its branch, its agents or
none, where it stands and its files not committed; **Clean up merged** stands
beside it. The panel draws again only when a sample arrives; with load off it
says so and asks for no sample.

## Live updates

While the screen is visible, it stats Git's worktree records and the base
branch's ref, and asks whether each locked pid still runs
(`work_status_fingerprint`, no process spawned): a second after a change, then
at twice the interval each time nothing changed, up to four seconds. It reads
again only when any of that changed: a worktree added or removed, locked or
unlocked, committed to, merged into the base branch, or its session ended. A
change shows within one interval plus one read, at most about five seconds. A hidden screen asks nothing and reads
once when it shows again; relative ages move once a minute. What each worktree
is doing comes from a second read of one worktree at a time (`work_status_activity`:
`git log -3` beyond the base branch and `git status`, about 150 ms of Git CPU on
this repository): after a stat of that worktree's `HEAD`, `index` or reflog moved,
or on its beat, which shares about four reads a minute across the running
worktrees, and never more than once in ten seconds for one worktree. A subject
is capped at 200 characters with control and direction-override characters
removed.

Running draws again only when a read lands. A row keeps its place within its
group, a new step replaces the words of its line after the last one held two
seconds, and the words fade in once over the base motion; nothing else moves,
and with reduced motion the words change at once. The clock's marks move with
the read clock, not with a timer of their own.

## Merged work

Running shows only work in flight; merged work has its own screen, Changes. The
worktree line under This computer counts the merged worktrees, and **Clean up
merged** removes them.

## Clean up merged

When the repository has a worktree besides the main checkout, the header offers
**Clean up merged** (macOS app; not on Windows, which reads no process's working
folder). One press runs `git fetch --prune origin` (the `git-remote` outbound
row), then Rust lists every worktree and local branch whose head
`origin/<base>` holds by the merged rule above, and keeps any of them that is
the main checkout or the base, never moved, has uncommitted or untracked
changes, a live lock, any of the person's processes working inside (an idle
terminal shell included), a folder outside the repository folder, an
`origin/<branch>` with commits it lacks, a nested `.git`, a secret name, or an
ignored path the main checkout does not also have, ignored, at the same place.
A failed fetch judges from the last fetched `origin/<base>` and says when that
was; a repository without `origin` judges from the local base.

The cleanup dialog opens in the centre. Only the first press on this Mac shows
the plan with **Remove N** and Cancel (Cancel holds the focus); the plan lasts
ten minutes. Later presses remove at once, one item at a time, oldest last
commit first, on a thread of their own with each step sent over a channel.
Before each act Rust writes a line (time, action, branch, head sha, result; no
path; the last 1,000 in `<app data>/workshop-cleanup.log`), reads the item
again (a change keeps it as `kept.changed`), unlocks a stale lock, runs
`git worktree remove` without `--force`, and deletes the branch only while it
still points at the checked sha; no branch on origin is deleted. Rows read
Waiting, Removing… and Removed · sha; the removing row wears the run-stage
pulse, still under Reduce Motion, and the count and the time left (from the
items that finished) count up. **Hide** closes the dialog and the header reads
`cleanup.header.running`; pressing it reopens the dialog. At the end the dialog
shows the disk space this disk gained, the kept items grouped by reason, folded,
and **Put back**, which recreates each branch at its sha and each worktree at
its path until **Close**; a name taken meanwhile is skipped and named. Ignored
build folders are not put back. Removing a worktree with a 5.1 GB `target`
took 1.6 s on this Mac. Spec:
[one-press cleanup](../specs/2026-12-20-workshop-one-press-cleanup.md).

## Branches that collide

While the repository Running shows is the one Harness reads and at least one
pair of its branches collides, the worktrees line under This computer says
**1 conflict**, a link that opens Harness › Conflicts. It shares that tab's read and starts no watch of its own:
the comparison runs again when this screen's fingerprint changes. At zero it
says nothing.

Work status draws no Moru.

## States

| State | What shows |
|---|---|
| No repository, or the open folder is in none and no code folder is connected | the preview stage with the Connect code folder offer |
| Not a repository | the shared failure stage (`ReadFailedStage`): `workStatus.notRepository` naming the folder, `workStatus.notRepositoryBody`, and Choose another folder; only for a folder a person picked or connected |
| Git refuses the repository (damaged, or owned by another user) | the shared failure stage: `workStatus.gitRefused` naming the repository, `workStatus.gitRefusedBody`, which names `git status`, and Read again |
| Git missing | `atlasGit.install.*` |
| Unreadable or not granted | the shared failure stage: `workStatus.unreadable` naming the repository, `workStatus.unreadableBody`, and Choose another folder; no native error text |
| No coding agent on this computer (Claude Code's record is absent and no chat agent is found) | `workStatus.noAgentHere.title` in the list's place, a quiet line, and Set up an agent, which opens Agents; never a failed read |
| No agent at work | `workStatus.start.none.title` and `workStatus.empty.body`, the panel under it |
| No agent listed, on a system that reads no running programs (Windows) | `workStatus.noProcessSource` in place of `workStatus.start.none.title`, once, with no body |
| Reading | the page title; the list follows |
| First load samples not in yet | `computer.recording` on the CPU baseline |
| A load sample failed | `workStatus.tower.failed` in the This computer title row; no header warning |
| No GPU figure | no GPU figure counts toward the cause |
| Names, steps, file changes or load switched off | that part leaves every row; the reads panel says `workStatus.names.off`, `.live.off`, `.pulse.off` or `.load.off` |
| Windows or Linux app | no names or file changes, and nothing says so; no load, which `workStatus.tower.noLoadSource` says in the This computer panel; on Windows, no outside agent either, which `workStatus.noProcessSource` says when the list is empty |

## Not yet

Hooks and disk (slice 2), fixes (slice 3), findings (slice 4) and anything from
GitHub (slices 5 and 6) are not built. Thinking apart from running a command,
pre-push, CI and a slow command have no row state yet, and file changes and
load name none either; nor does a waiting Codex session, which has no list to
read. A process's command line is not read, so Node.js is not told into Vitest
or Playwright. File changes and load are not read while Work status is hidden,
or on Linux and Windows.
