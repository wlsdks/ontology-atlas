---
title: Work status
doc_type: feature
status: current
area: git
routes: [/work-status]
---

# Work status

**Work** answers, for one Git repository in the installed app: which agent
needs me, what is each one doing and in which files, what keeps this computer
busy, and what is not merged yet. It is also where a person
hands a task to Claude Code.

It has been Work since 2026-12-25 on a codebase folder's rail (`g w`), and was
Monitor, Running, Agents and Workshop before; the route and the code keep the
name Work status, and this document calls its other tabs Monitor. A contract test
(`tests/contract/copy/rail-name-in-docs.contract.test.ts`) holds the name in the
README and the guide in four languages. The waits of every screen gather in
[Needs you](./for-you.md), and agent setup is the [Agents](./agents.md) tile.

The page follows [the Monitor spec](../specs/2026-12-22-work-monitor.md); the
rules for a waiting row come from
[the Running spec](../specs/2026-12-21-running-tab.md), and the reads from
[the first spec](../specs/2026-11-21-work-status-destination.md) and
[the live round](../specs/2026-11-25-work-status-live.md).

## Tasks handed to an agent

The list stands on the left, the chosen task's agent in the middle and its other
terminals on the right, under
[the Start work spec](../specs/2026-12-24-start-work.md), which holds every state.

- **Start.** One sentence and Enter: Atlas makes a branch and a worktree at
  `<repository>-worktrees/<branch>`, opens a terminal there and starts Claude
  Code with the sentence. It copies and installs nothing. Where the person's
  shell finds no `claude`, nothing is made: the box says so with **Set up an agent**,
  the way to Agents, already before the press if the shell was asked before, and each
  press asks it anew. An alias or a function counts, and a shell that says nothing for
  five seconds holds no start back.
- **For this task, or for good.** In the box's options the branch can be typed, and another starting point or
  folder picked, for this task alone. Beside a changed value stands one offer: keep it for the project. A typed
  `fix/cart-total` offers `fix/`. Nothing is kept without that press; after it the same place says so, with Undo
  and the way to [Settings › New task](./cross-cutting/app-settings-menu.md), where the values are changed or put
  back. The automatic branch and the folder beside the repository are in the same lists. The line under the box
  says when a kept branch or folder is gone, or what was kept cannot be read.
- **Several projects open together** (see [All projects](./all-projects.md)).
  The box says in which project a task will start and lets the person choose another. Opened from All projects it has
  none chosen, and Start waits until one is. The list puts each task under its project's name, one that waits before
  all others whichever project it is in. Over a terminal stand its project, the working copy its agent changes, and the
  project's folder. A notice names the project of the agent that waits.
- **Opened from the menu bar.** A press on a session there opens its project first where another one is open, with
  the question All projects asks before a conversation ends, and then Work with that session selected. A map open in
  the same repository, or in a worktree of it, stays. Where the window cannot open the project, which was chosen for
  its code alone or has no map, the open one stays too. Work shows the session's own repository, whatever code the
  open map is connected to. A session that ended meanwhile leaves Work as it opens by itself.
- **Fold.** `⌘B` folds the list and `⌥⌘B` the right panel (`Ctrl+Shift+B` and
  `Ctrl+Shift+Alt+B` on Linux), as do their two
  buttons in the title bar. In a window under 1288 px one of them stands at a
  time, and with large text neither stands by itself where it would leave the middle too narrow to read. Folded, the title bar still names who waits longest and what ended in a
  terminal. A panel never opens by itself.
- **Text size.** `⌘+` and `⌘−` (`Ctrl` on Linux) change the terminal that has the keyboard, and `⌘0` puts it back. The title
  bar then says the size and offers **Use in every terminal**. A press gives it to every open terminal and to those opened
  later, and the same place offers **Undo**: the others go back, and this terminal keeps the size made in it. The offer
  leaves at the next key typed there, or once that terminal is out of sight. Its settings button opens Settings › Terminal.
- **Wait.** A task that asks turns amber and moves first, with the whole command
  it asks about, or its question. Of a command longer than 96 characters the row
  shows the agent's own note and the length, never a part. Where nothing names
  the request it says to answer in the terminal. A press opens its terminal.
  While the hand or the keyboard is in the list no row moves or grows,
  but each says its new state at once.
- **The conversation.** The middle shows what was said to the agent and what it
  said, as Markdown. The steps between two texts fold to one row of each kind
  (files changed, commands, files read, other tools), which names only what was
  not usual, such as `1 failed`, or `1 failed, then passed` where the same command
  went through later. A press opens the steps, a command to its whole text and
  what it gave back, a changed file to its change, as far as those are kept. A
  line leaves out a `cd` into the task's own folder that a command begins with. At the foot stands what the agent does now: the
  command that runs with its age, **Working**, since when nothing was heard after
  90 seconds, or when it finished with this turn's files. How long that took counts from when the person sent the
  message or the agent was started with it, and is left out where nobody knows. A question it asks has
  its card there. **Open the terminal** stands there after a failure or that
  silence. Every task's row says the same state as the foot of its conversation,
  open or not, in the place it had; one never heard says what Claude Code's own
  list tells. **Conversation | Terminal** after the task's name, or `⌘J`
  (`Ctrl+Shift+J` on Linux), turns to the agent's terminal and back; it sends and
  ends nothing, and each terminal keeps its choice until it is closed. Earlier
  parts load on the way up. A part Atlas did not hear is said to be missing, and
  a state it does not know is left out. Until Claude Code's first question about
  the folder is answered, and where its conversation cannot be heard, the
  terminal stands there with one line that says so.
  A program that ended before a word leaves its terminal in front, which alone
  can say why. A message the person writes brings the view back to the end. A
  plan stays as a row that says whether it was agreed to, and opens to its text.
- **Write and stop.** A box at the foot takes the next message: `Enter` sends it,
  `⇧Enter` breaks a line. The message stands pale at the end until Claude Code
  says it back, and says **Queued** while a turn has to end first. Without a word
  back in three seconds it says that it may not have arrived, and is not put back
  into the box. One that Atlas typed and could not enter says why;
  once it left the terminal's input line it may have been sent there by hand, so
  it is not put back either. A refused one returns at once with its reason. With words half-typed in
  the terminal nothing is sent, and a button leads there. A message that begins
  with `/` or `!` opens the terminal, typed and not entered. While a turn runs **Stop**
  stands to the left of Send; `Escape` in the box does the same. While a question
  waits neither acts, and `Enter` says to answer it first. What is written stays with
  its task through other tasks, screens and the terminal, in memory only, so
  quitting asks first.
- **Answer here.** What the agent asks stands over the top of its terminal, or at the foot of its conversation, whole:
  a command one step a line, an edit as changed lines with a line end that alone
  changes said in words, a file's text, a plan (as its source where Markdown
  would leave a letter out), or its questions with their options and a line for
  an own answer. **Allow once**, **Deny** and what it should do instead, or **Send answer**. The same question
  stands in the terminal and one answer counts; any key or click there takes it
  back, and half-written words stay to be copied. Buttons take no press in the
  first half second. `⌘;` goes to it from the terminal, `Esc` back. Folded, or
  over an open changed file, it is one line. What an agent beside the main
  conversation asks is answered in the terminal alone.
- **A conversation in Atlas's own chat** that waits is a row too. A press opens it
  in the middle with its whole command, **Allow once** and **Deny**.
- **What came of it.** Over the changed files stands how and when the agent last came to
  rest, and what it said then: what it left out, what it did not check, what it
  decided, and folded what it did. Said none and not said are different words, and a
  report too long to keep whole shows no count. Without a report its last words stand
  there. Stopped by the person, failed, closed while working and not heard, because Atlas was closed,
  are told apart; nothing is called done. A changed file it names opens as from the
  list below. Until the block has stood for a second in the window in front, the
  task's row is strong and says what is missing in place of its line counts, as does the title
  bar while the panel is folded. The arrow puts the block away to one line and brings
  it back. A next end is unread again. Where the agent worked on without a new report, the
  report stays, and its first line and the row say how that later turn ended.
- **Ask for a report.** Under the box a tick, on at first and kept for the next task, has
  Start put one sentence behind the message, shown there word for word. An empty message
  and a command such as `/review` get none.
  In the conversation the message shows the person's own words; one folded line under them, *Atlas
  asked for a report*, opens to what Atlas put behind them.
- **Changed files.** Above the terminals stand the files the task changed since
  its branch left the main one, under the map concept that cites them or their
  folder. Up to 16 files stand in full; more fold into five places, and every row
  with the rest adds up to the total. A file or place another task also changed says so,
  with that task's name under it.
  Where Git has the task's commits in the main branch, all or some of them, a line says so.
  Order holds while the agent writes and starts from the largest when the task is
  chosen again. The list's finished rows and the title bar use the same answer.
  Atlas asks when something happened, at most every 5 seconds while files change.
  A folder it cannot read, such as during a merge, gets its reason, not a zero.
- **What changed in a file.** A press on a file shows its changed lines over the
  top of the agent's terminal, which keeps its size, or over its conversation and not over its foot. `←` and `→` go to the file
  before and after, `Esc` closes. Typing beside it works while the agent has
  finished; Enter closes it. While the agent works, asks or its state is not
  known, turning to the terminal closes it; the file's head says so, as a button.
  Beside the typing it closes as soon as the terminal's rows under it change though nobody typed,
  or Atlas reads that the agent could ask. 22 rows of the terminal stay free for a question,
  fewer in a terminal of under 26 rows. A character that
  shows nothing or reorders letters is drawn as its number, such as `U+202E`. Its foot counts the changed
  lines below what is in sight. The text stays as it was read until **Show the change** is pressed. It
  shows up to 3,000 changed lines, and a file that may hold a secret by its name or its history gets a
  sentence instead. A secret written out in any other file is drawn as `••••`
  ([which ones](./git.md#secrets-in-shown-code)). The text is held in memory only and dropped when it closes.
- **More terminals.** `+` on the right opens a plain one in the same folder; at
  most twelve are open across all tasks. Leaving the screen ends none.
- **End, and quit.** The menu at the task's name holds its branch, Rename and
  End. End stops the task's programs and asks while one runs; the
  folder and the branch stay. Quitting with terminals open asks first.
- **Come back.** After Atlas was closed the row says **Stopped**. The stage shows
  what was said in the task, to read, at its end; under it stand that the task is
  not running, **Continue**, which opens Claude Code again in its folder, and the
  folder and branch. Where nothing was said or its file is gone, the stage says so
  beside Continue. A folder that is not at its place
  may have been moved or deleted, which Git cannot tell apart: the path is shown
  to put it back at, and the branch that holds the commits. A task Atlas could not
  keep says on its stage that the next start will not list it, and a note it cannot
  read is named at the list's foot. With no folder open, the
  [first screen](./first-run.md) counts the tasks and leads here.
- **Rename, take off.** A name typed over the task's is kept. Taking a row off
  the list removes no file. Its line is gone at the press, so it stays off if Atlas
  quits at once, and **Put back** writes it again.
- **Idle.** An agent that Continue opened says **Idle**, not Finished, until it is
  given something to do, and keeps its changed lines.
- **Finished** counts from the agent's last answer, also one that ran no command.
  Claude Code may ask something of its own after that answer, such as about a
  default mode. Its conversation does not tell of it, so once its list has said for
  20 seconds after the answer that it waits, the row says where to answer.
- **Look at its terminal.** An agent that Claude Code's list does not name 12
  seconds after it was opened asks something there, so the row says that and no
  longer that it starts or runs. The note about the trust question stands at a
  first start; after Continue only where the agent is as slow as that.
- **A folder that went while its agent runs** is named in the row and under the
  terminal.
- **What opens first** is who waits longest, else the task last in front, also
  after a restart.
- **A task's name** is the first sentence of its message, without its period and
  at most 80 characters, the same after a restart.
- **A disk that runs short** is told at the list's foot, and in the title bar
  while the list is folded; a press opens Resources.

Between runs Atlas keeps one file per task in `started-work/` in its own data
folder ([what the line holds](../../.claude/rules/surface-exceptions-workshop.md)).
That file also holds what came of the task when its agent last came to rest: how it
ended, and its report, or else what it said last.
[How a task's end is read](../specs/2026-12-24-start-work.md#what-came-of-a-task) says by what rule.
Sessions started elsewhere are folded at the list's foot as **Other terminals**, to look at,
and one that waits stands among the tasks and says where to answer. The chat panel's agent is
none of them: it is in the list only while it asks, once, and by the chat's own row where that
one can answer. A Claude Code that stands
in a task's folder is that task's; one that stands elsewhere and only ran a
command there changes neither the task's row nor its Continue. The line at the
list's foot opens Resources, with Timeline and Worktrees beside it.

On Linux the terminals are the same, with the keys of a Linux terminal: Control
with a letter goes to the program, and Atlas's own keys have Shift beside it
(`Ctrl+Shift+C` copies, `Ctrl+Shift+V` pastes, `Ctrl+Shift+F` finds,
`Ctrl+Shift+;` leaves). Claude Code's list of sessions is not read there, so a
task's row says that its agent runs, never that it works or waits; the question
is on its terminal. A first message holds 128 KiB, about 43,000 Korean letters.

On Windows the terminals are the same too, with a Linux terminal's keys. The
shell is PowerShell 7 where it is installed, else the PowerShell of Windows.
Atlas starts the agent itself with the message as one argument, since every
shell of Windows reads quotes and `%` its own way, and opens the person's shell
in the same terminal once the agent has left. That shell has a console of its
own below the agent's last screen, so nothing typed for the agent runs there. Of
the files npm writes for a command it takes the one form npm writes; for any
other it says that it cannot start the agent from that file, and how to install
it. The agent's hooks reach Atlas by the program that lies
beside the app (`ontology-atlas-mcp.exe --agent-hook`), over a named pipe that
only this Windows account can open. A first message holds 24 KiB, about 8,000
Korean letters. Not there yet: Claude Code's list of sessions, more than one
Claude account, plan use, and a run that needs a sandbox, which Claude Code has
not on Windows.

## Four tabs, one computer

| Tab | Its question |
|---|---|
| **Sessions** (the tasks above) | who needs me, what is each agent doing, and in which files |
| **Timeline** | when did this computer get busy, and what ran then |
| **Resources** | what holds the cores, the memory, the disk and the ports now, and **Clear** for build cache |
| **Worktrees** | what is unfinished, and what is merged and can go |

The sessions are on [Work](#tasks-handed-to-an-agent), under **Other
terminals** with their count, so the row holds the other three tabs, headed
**Work / This computer**: a press on **Work** goes back.

CPU, memory and the ports sessions hold stand at the right of the tabs on every
tab. A figure that was not read, or whose read is off, is a word, never a zero;
after a hide the last figures stay dim with their age until the next read. A
press on CPU or memory opens Resources, and one on a port opens its row there and rings it until the person moves on.
Red means the computer is overloaded, by the rule under Load. On the other three
tabs an amber button names the session that has waited longest and opens it.

One session can be chosen, and all four tabs mark it: its row opened and its
files alone on the field, its own chart, its programs and ports, its worktrees.
A press on it again, or Escape, lets it go. Changing tab adds a step to Back;
choosing a session, a unit or a span does not. The address holds the view, a
key such as `k3` that the page counts itself, and on Timeline the unit, span and
moment: never a process id, a name or an id of Claude Code's. A key from before a
restart opens the tab plain. The menu opens the tab the folder was left on, and
pressed on Work itself keeps the one on show; a
door that means the waiting sessions, as on Needs you, opens Sessions.

Each session has a number. A session takes the lowest free one and keeps it; one
to five have a colour, from six on the tile is neutral, and a number is free
again 15 minutes after its session ended. Numbers survive leaving the page and
start over for another repository.

## Which repository

Work reads the code folder connected to the open folder's project, the one
the map, Harness and Review read (`useBoundCodeFolder`); with none connected it
reads the repository the open folder lives in. When the connected folder is not
on the disk any more, that repository is offered instead of read
([the rule](map/node-datasheet.md)). **Choose another code folder** in the
header (**Choose the code folder** while none is chosen) grants a read of
another repository for this launch and records nothing. Each open folder keeps its
own choice, so the folder opened next is read by its own code. With no ontology folder
open, **Open an ontology folder** stands before the page name on every screen
and leads to the start screen.
Nothing in the repository is written. With no code folder connected and no
repository around the open folder, and when the recorded one is not granted, the
page is the shared preview stage (`PreviewStage`, `specimen="workshop"`): a plate
labelled Sample shows three worktrees, their state and the files each agent is
changing, then the way forward. Without a connection that is the shared
**Connect code folder** offer (`useCodeFolderOffer`), whose answer every screen
reads, and which names or asks for the project as [Harness](harness.md) does; for an ungranted folder it names that folder, and choosing it reads again
at once.

## What it reads

Every read goes through the hardened Git runner in `src-tauri/crates/git-calls/src/runner.rs`
(no hooks, no fsmonitor, no lazy fetch, no transport). Each part of a read has
a share of its deadline and is ended there with the program it started. A fact
it was reading shows as unknown, and the page asks for the rest within about a
minute, while what Git refuses for good is not asked for again. What Git did
answer about a head is kept, and one it was late for has more time at the next
ask, so a slow repository gets further each time; naming the base and the base's
own line start again each time. New commits show though the uncommitted files are
late, beside the files read before; a wholly late read hides the push count.
Only when Git does not list the worktrees within 30 seconds is the repository not
read: a board already shown stays with **read 5 min ago** beside its name, and a
first read says it was late. A folder that answers again is read at once. A cleanup plan that cannot read the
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
  Only an agent's own command tree has its working folder read. A process of the same agent that
  locked worktrees joins that lock's session. Windows reads no processes: the
  snapshot's `agentProcessesRead` is `{ "kind": "unknown", "why": "no-source" }`
  there, never an empty list taken for "no agent". Where macOS or Linux has a list
  but does not give it, or gives one without Atlas itself in it, `why` is `refused`,
  `late` when it takes over two seconds and `failed` when Atlas's own read breaks
  off: a board read before that names an agent stays with its age, judged at the
  time it was read, so nobody on it turns quiet by the clock. With none the page
  says "Atlas could not read which agents work", that it tries again within about
  a minute, as each miss in a row doubles the wait from two seconds up to sixty,
  and draws only the conversations Atlas runs itself. `stopped` says that nothing
  reads them until Atlas is opened again, and so does the page, under the toolbar
  where a board is still shown. The board, the
  session list and the watch for changes share one listing a second.
  Gemini CLI runs as `node` and is not named. The load read below adds memory,
  CPU time and program name for the processes under an agent, on macOS only.
- An agent of a panel or of a task runs in one of Atlas's own terminals, so it
  is found as any agent program is, and Atlas knows it for its own by the app's own
  process above it. The built-in agent has no program: its turn,
  and any request that waits, stands as **Agent in Atlas** on the worktree of
  its folder.

## Waiting for you

A program in a folder says an agent is there, not whether it works, has
finished its reply or has stopped to ask. Claude Code keeps that in its own
session list, and on macOS Work reads it:

- **The call.** `claude agents --json`, the program found at
  `~/.local/bin/claude`, `/opt/homebrew/bin/claude` or `/usr/local/bin/claude`
  and nowhere else, with no input and an environment of `HOME` and Claude
  Code's switch against nonessential traffic. It runs under macOS's sandbox
  with every network operation denied, so nothing leaves the Mac; it and
  anything it started are killed when it ends, or after five seconds or one
  mebibyte of output. Why:
  [the decision](../records/decisions/2026-11-23-work-status-session-list-no-network-929c2179-7882-4c40-a4bc-83cfbb2612cf.md).
- **When.** Only when a visible page asks: Work, or Needs you, which
  shows the sessions waiting for you
  ([the decision](../records/decisions/2026-12-19-for-you-reads-claude-sessions-37ad7ca2-e4bc-4da2-a0af-a31c35a8afaa.md)),
  while the session-list switch is on and a Claude Code process is seen: once
  in ten seconds, or a second after such a process appears or ends, one read
  serving both and never two at once. With neither page visible, no page asks;
  [the menu bar](menu-bar.md) asks for itself.
  A state can therefore show up to ten seconds late.
  While the processes are not read just now nothing is asked: the answer is
  `refused`, the sessions shown stay, and the reads menu and Needs you say that
  Atlas could not read which programs run. A switch that did not reach the app is
  sent again before each ask, and until then the read counts as failed. Where the list is never
  read, on Windows and Linux, the answer stays `unsupported`.
- **Whose.** Sessions in the repository's worktrees. In a build with Work, also
  those in the folder of a task Atlas started whose terminal is open here,
  whichever project is shown: Work alone draws them, on the task's own row.
  Rust takes the folders from its own list; the page sends none
  ([the decision](../records/decisions/2026-12-25-work-reads-its-own-tasks-in-any-project-96a5599f-9c14-49cf-92c5-775b32cf7c8e.md)).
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
  counts only when its process is one Work already shows and its folder
  lies in one of the repository's worktrees (the main checkout, a worktree
  under it, or one whose own `.git` file names this repository); the page
  receives the worktree, the process id, one of five states and the name, and
  nothing is written.

| The session says | Its row |
|---|---|
| it waits on a permission prompt or a sandbox request | first in the list: the question, the command, and where to answer |
| it waits for input, a dialog or a worker's request | the same, with its own question when the list gives one |
| it is busy | working, with the step it runs |
| it is idle | **finished** while not looked at, then **idle** |
| a background session failed | **failed**, under the waits |
| anything else, an unknown field, no list | its last line, as before |

The session that has waited longest heads the list as a card: its question, the
command as written, and the answer. Other waits are amber rows with their
question. An Atlas conversation's request is answered there with **Allow once**
and **Deny**, the two options its own card offers, sent through that card; a
request that needs its card (a change to review) offers **Open there**, and so
does a command or path the card cannot show to its end, so Allow never approves
words the person cannot see. **Open there** opens the conversation that asks, a
workarounds fix's own included. A request from another folder than the open one
has no such button, since that screen would show the open folder's conversation:
its card says to open that folder in Atlas, and names it. Focus moves to Deny only when the card first
appears and nothing else holds focus. An answer button ignores presses, and a
held key, for 500 ms after it appeared, moved or changed its request. A plain
`git push` of the worktree's own commits asks **Push 2 commits to origin?**
with what a yes does (**Only the 2 commits go up. 3 uncommitted files stay.**),
for an Atlas conversation and an agent started elsewhere alike; **See 2 commits**
opens the row at them and answers nothing. While Work shows a conversation's
request, that request's work card steps aside. An agent started outside Atlas is
never answered here: its card says where to answer, **Answer in Claude Code in
iTerm**, and the folder, with no button.

## Sessions

The list stands in the order needs you, failed, quiet, working, finished and not
looked at, idle, with no headings: each row says its own state, and a screen
reader hears the group. A row is one agent: number, name (the session's, else its
branch), the command it runs now as written, its branch, its files not committed,
and its running subagents, three at most (five over 1800 px) and the rest as a
count. Past five sessions a row is two lines with a count.

- **failed**: the session ended failed, or the newest step of it and its subagents
  failed and nothing followed for 60 seconds.
- **quiet**: no sign for ten minutes (a step, its programs' CPU, or a file change
  when it is alone in its worktree), or the running command's programs gone for
  two minutes. An agent whose steps are not read is not called quiet for its age.
  One that has not worked in the worktree for 90 seconds, whose program runs on and
  which left files not committed, is quiet since it was last seen there.
- **ended**: a whole list of this computer's programs no longer names it and it left
  files not committed. The row says when it was last seen at work, also when it ended
  while another page was open, and goes once it is opened or nothing is left to
  commit. A list that was late or refused ends nobody. Atlas remembers who left in
  memory, the last 64, since it started.
- **finished**: it lists the files it left; opening the row makes it idle.

No row moves, enters or grows while the pointer or focus is in the list, and for
one second after; a new wait then shows as a button on the list's first line.
While the list is scrolled, new steps wait behind **2 new steps**. An opened row
holds the newest steps, opening to the last 15 minutes, the files not committed,
its commits, its subagents and background jobs, and the map concepts that cite
its files by path.

**With no session on the page** the list and the field give way to what the last
agents left behind; a finished session still listed counts as one. **No agent is
working in this folder now** stands over the command that starts one there
(`cd ~/dev/shop && claude`, else `codex`), with **Copy command**, and the last commit
of the main checkout. Then two lists: the main checkout's uncommitted files, each
changed, deleted or new, with the other worktrees' counts in a line under them; and
the servers a script, or a Node.js, Python or Java program with a folder of its own, still
holds open, never macOS or an app. Eight rows each, and the rest is a count. **See in Git** stands only
while the open folder lies in the main checkout, since that is what Git opens.
Files, commit and servers come from the reads every tab shares; the one look of its
own is which coding agents are installed. The headline claims only what is read: with
an agent here that Atlas does not read in a terminal it names Claude Code and Codex,
and with the session list off or unreadable it says that instead, with the press that
turns it on or reads it again.

**The field**, at the right, is one dot for each file of the repository, all of
one size, grouped by folder; in a large repository a dot is 2, 4 or 8 files, and the heading says
so. The dot of a file not committed is lit as a square in the colour of the session
that works in its worktree, with a glow for the first minute, and
a ring when it is not committed in two worktrees, with **See 7 files** to list
them. The words name worktrees, never who edited: Git does not say who. A
worktree with no session, or shared by two, has grey squares.

Pointing at a row leaves its session's lights alone. A lit dot names its file
and where it is not committed; a press opens the session with that
file marked. A grey dot's name is asked for only under the pointer. A worktree too
large to draw is counted in the heading. Nothing is painted
while nothing changes.

## Timeline

Cores or memory over 5 or 15 minutes, for the whole computer split by session, or
for the one chosen. Until a span is chosen the time begins at the first reading and
grows to fifteen minutes; a chosen span is shown whole, with **Recorded from** and
no line before the record. The record starts when Work first reads the load, lives in
memory only and stays while the page is left; a failed read, a hide, or a stretch
of more than 12 seconds without a sample breaks the line, and the time the screen
was closed says so. Under the line: commands of 30 seconds or more, commits, waits
and tool uses for each 20 seconds; one session adds its failed steps and its
steps at the side. A peak names every session that held a quarter or more of it,
then the command that ran; it never says one caused it, and it skips commands
that only wait (`sleep`, `tail -f`, a waiting loop). A press on it holds the
crosshair there, and a session in it opens that session's chart at the same moment
and span. The plot is one stop for the keyboard: arrows move the moment, Home and
End jump, Escape lets go. **Show as table** gives the same values a minute a row.

## Resources

Two bars, cores and memory, each session's part by number and what is free; each
adds up to the computer's own figure. When the computer is busy or overloaded the
bar it concerns says why (**16.6 of 18 cores in use**, **Memory is running low**). The work waiting
for the cores is named as the last minute's average, since cores can be free now beside it.

Then the disk: its size, what is free, a bar of what is used, and how much of it is
**build cache**, what Cargo leaves behind and makes again, for all worktrees of the repository. The free figure is
amber under a tenth of the disk, when **Clear** is the filled button, and red under 5 GB.
**Clear** works before the amount is known. It first takes what the next build misses least
(it is slower, once); when that gives nothing more and 1 GB or more is left in whole
folders, the button names that amount (**Clear 45 GB more**) and the note says that the
next build starts over. A finished program that loads a library from the build folder, which is
rare, does not start after that until the next build, so the note then promises only the code. **Stop** ends a clear after the folder that goes now, and stays,
busy, until it is gone; pressed while Atlas still looks for what may go, it is kept and ends
the clear at its first folder. A clear goes on while another tab is open; the line then says when it
ended and how much free space grew, once to a screen reader. A second press while one goes on, or within half a
second, does nothing. With nothing left to clear the button is **Clean up merged**, below,
when Git knows of a merged worktree. The amount is rounded down, to 5 GB above 20. Sizes of the disk count
1 GB as 1,000,000,000 bytes, as macOS does. The free
figure is read each second while an amount is measured or a clear goes on, else each minute;
nothing is read while the page is hidden, and the amount is measured again each time the tab comes into view. Spec:
[build output](../specs/2026-12-25-build-output.md).

**Auto-clear build cache when space is low**, the row under the note, is off until the person picks an
amount from its list (below 100, 200 or 300 GB free; 25, 50 or 100 on a disk under 500 GB), which says
first that it does not ask. It holds for this repository, whichever of its worktrees is open, and does nothing while its folder is off Atlas's list. Atlas then looks at the disk each minute
while it is open, on any screen. Under the amount it clears what a press would, one folder at a time, what the
next build needs least first, and ends once the amount is free. There is no **Clear** then; the line says
**Auto-clear on**, with when it last cleared and how much that freed, or how long the disk could not be
checked, or that a clear failed or freed nothing. Another amount, or **Off**, ends a clear of its own before the next folder.
Whole folders go only in a look that finds nothing left for the first step, so at the earliest a minute after it
cleared something, when the disk has had time to show the space.
When Atlas can clear no more and less than half the amount is free, the free figure is amber, **Disk 61 GB
left** stands in the toolbar on every tab in place of the ports, and one system notice goes out; the next only after
the amount was free again. The notice follows **Show in Notification Center** in Settings. The app says the same in a
message with **Show**, once the person looks at the window, since macOS shows no banner over the app in front.
Switching the rule on where none was on sends a notice too (**Build cache auto-clear is on**): macOS keeps back the first
notice an app ever sends and asks whether to allow them, and that question must not cost the one about the disk.
A clear of its own is told in a message on whatever screen is open (**Build cache auto-cleared: 4 GB more free**, with
**Show**), once the person looks at the window and at most every 10 minutes for all of them; not on Resources, whose line says it. Without the rule that
toolbar figure stands under a tenth of the disk.

Then the ports: listening TCP only, of this account only. Servers come first, in one block, each a bar: a
grey plate with every port it listens on, then what it is, how long it has run and for whom. A
server is every port a session or an agent holds, and outside them a program that runs a
script, or Node.js, Python or Java in a folder of its own or without an app's name. The bar
leads with where: the last name of the folder it runs in, after its worktree's
(`main-5/web`), and after a folder above it when two rows would read alike (`shop/web`,
`blog/web`); the home folder, `/`, a temporary folder itself and a name that looks like a
secret show nothing. Under it stands what: for a Node.js or Python program the file name of
the script it runs (`vite.js`), and **Node.js** or **Python** when there is none to tell
(`python -m`, `node -e`, an option Atlas does not know, a program that renamed itself, as
Next.js does); else the program's or app's name, an app's also for a Node.js or Python it
brought along. Without a folder to name, what leads. Whose: a session by its numbered tile, the
only colour here, and its name; **Agent outside this repository** when the agent's own folder
lies in no worktree of this one; **An agent** for any other this page does not list; or
**Outside sessions**. The time is how long the program has run, from a day on in whole days.
Sessions' servers stand first, then those of agents outside, then the others. Past eight
ports a bar counts the rest. A program's child that listens on the same port has no row of
its own. Programs outside sessions that run a script of one name in one folder for one
holder, started within a minute, share a bar that gives the older time.

**Apps and macOS** follow in a second block of small cells, by lowest port: one for each app name, with
the ports of all its processes, **macOS** beside a system program, the oldest time, and
a folder when one has a name to show. More than three ports take a cell of two columns, and past seven it names
six and counts the rest. No cell has a Stop. Why:
[the decision](../records/decisions/2026-12-25-monitor-draws-servers-as-bars-and-apps-as-cells-ab6dd8ed-614a-423f-af00-19f6d17f5a0d.md).

Then the programs of each session. **Agents in other folders** follow, one row for
each agent and folder: the folder's name, its cores and memory with everything it
runs, Claude Code or Codex, and the kinds of program. They cannot be pressed or
stopped, and the largest come first. Last come the largest programs outside sessions by name,
with what no name covers as **macOS and everything else**. That row comes first of them
once it holds more cores or more memory than all the named ones together. At most 20 rows; what
is past them, and an agent this page does not list whose folder lies in a worktree Git
lists, counts in that last row. An agent whose worktree was removed under it has a row. Why: the decisions on [where and whose](../records/decisions/2026-12-22-port-rows-say-where-and-whose-05d8f261-26c0-49ca-923d-1d5a82cedc63.md)
on [agents in other folders](../records/decisions/2026-12-25-monitor-names-agents-of-other-folders-c7fa3bb3-9136-44a6-b195-3661d60adb1d.md)
and on [the script's name](../records/decisions/2026-12-22-monitor-names-a-servers-script-f3b4bb8a-7185-4d25-bdf8-9e7413c0339d.md).

**Stop server** stands on a port only when a session's agent started the server
through a shell, and it is Node.js, Python or Java; never under an agent outside
this repository. An agent of Atlas's own panel is a session like any other here. The bar then asks, under a
first line that stays where it was, **Stop the server on :4400, :24678?**, naming every port, and says what
stops, that the session goes on and may start it again, its running step and the
memory when read, with the focus on Cancel; a press in its first half second does
nothing. Yes is sent once, for the server the question was drawn from: Atlas
looks again, sends one `SIGTERM` when nothing about it changed, one port more or
fewer included, and else says that nothing was stopped and why. A server that shares a
port with another of its session has no Stop. After 5 seconds the row says one of these in place of its line, for
60 seconds, and names only the ports still held: stopped; still running; still running with its
port closed, as a server that waits for its last visitor, with its memory; stopped while another
program uses the port; or started again, by one that did not listen there before. Memory below
0.1 GB is left out. When the server ended and the system
then refused its list of processes, the row says that it ended and that Atlas
could not check whether something it started still uses the port. When the system refused
every such list after the signal, the row says that Atlas asked the server to stop and could
not check whether it did, until a sample that began later lists the server or 60 seconds
pass. When only the later ones were refused, the last one answered counts. Hiding the page
closes the question. Each stop is a line in `<app data>/acts.log`, written before the signal:
time, program, up to eight ports, the repository's mark and the result, no path. The `server-stop.log` of an older
Atlas stays on disk unread. Why:
[the decision](../records/decisions/2026-12-22-ports-and-programs-outside-sessions-e161d909-8221-4ae8-8873-0b795a8863bf.md).

## Worktrees

Unfinished (files not committed, or commits not merged), No changes, and Merged.
A line gives the branch, its sessions, the files not committed as a count and a
square each with the newest brightest, or its commits, then how far it is behind
and its last commit, and how old the read is.
**Clean up merged** stands at Merged with no count, since the press asks origin first and
can find more, a branch without a worktree among them; the question counts what goes. The Git screen's Ontology tab leads here when a
worktree is merged. A pair of branches that collides shows as **1 conflict**, a
link that opens Harness › Conflicts, while the repository is the one Harness reads.
Until it is opened, a dot on the Worktrees tab says so from every other tab.
Work itself has no tabs and says nothing of it, so branches are not compared there.

## What this screen reads

The sliders button at the end of the toolbar opens **What this screen reads**: one
row each for session status, session names, what each agent is doing, file
changes, and memory, CPU, GPU and ports, each with a switch, all on by default,
and one for the file names, which has none since it is a Git read like the
worktree list. **How each one is read**, folded beneath, holds the full account.
The choices are kept in the app's storage, the app holds each one too and reads
nothing a switch covers until the page has sent it, and
Settings › Work has the same switches.

| Switched off | What stays |
|---|---|
| Session status | agents by worktree, with no wait, name, step or tool use; the list says **Session status off** with **Turn on**. The app starts no `claude` and drops the last list |
| Session names | each agent's branch in place of its name |
| What each agent is doing | rows name running programs; the field shows only files not committed and says so; Timeline keeps its line and tool uses |
| File changes | when a worktree last changed comes from Git alone |
| Memory, CPU, GPU, ports | the toolbar says **CPU off**; Resources says so with **Turn on**; Timeline keeps its tool uses |

A session list that could not be read says why there: Claude Code was not found
in the three folders, did not answer within five seconds, ended with an error, or
printed a form Atlas does not know. Until a list is read again, each session keeps
the last thing it said of itself, so one that waits for you still waits: for ten
minutes at most, and no longer than until it uses a tool. Limits: Claude Code only and macOS only; a
session missing from the list is not counted or named.

## Steps and file names

While Work is visible and steps are on, the app reads every five seconds the
last 15 minutes of each session's and running subagent's steps from Claude Code's
own files, at most 200 for one and 5,000 in all. A session is read back at 2 MiB a
read and 8 MiB in all until 15 minutes are covered, and again after a hide longer
than 10 seconds. One that ended keeps its steps in its opened row until they are 15
minutes old. The steps are in memory only, in the app and the page, and leave
both when the switch goes off, the repository changes or the page has been hidden
for 10 seconds.

A command is shown as written, its home folder as `~`, with passwords and tokens
in the forms Atlas knows as dots. That list is not a proof: a secret in another
form stays readable, and
[the exception](../../.claude/rules/surface-exceptions-workshop.md) names the ones
known to.

For the field Git lists the tracked names of the main checkout and of each
worktree with a session (`git ls-files`), again only when something Git records
moved and at most every 10 seconds, or a minute after a failure. A worktree with
over 100,000 names or 5,000 files not committed, and any past the 64th, is left
out and counted. A file keeps its place while its folder stands; a new file gets a
dot when the next Git read names it. The page receives the names of folders, of
lit files and of the dot under the pointer. No file is opened, and the names leave
memory 10 seconds after the last ask. Windows reads none.

## Load

On macOS, every five seconds while Work is visible and load is on, and under the same switch while the panel of
[the menu bar](menu-bar.md#this-mac) is open, the app
reads memory, CPU time, name and listening TCP ports of each of the person's own
processes; the working folder of one that listens on a port and of the agent it runs
for, once while samples follow one another, and again before a stop is sent; the program path of one outside every agent or listening, of which only a
name is kept; and for the whole Mac memory in use, macOS's pressure level, CPU in use,
its 1-minute load average and the GPU's busy percentage. The time of a
program that started and ended between two samples counts for the program that ran it.
For a Node.js or Python
program that listens, macOS hands over its whole command line and environment, as
often: Atlas keeps the script's file name and erases the rest at once. It asks for
no other program's, a runtime an app brought included, opens no file, starts no program and needs no administrator rights.
Samples, the folders, script names and the offers of a stop leave memory 10 seconds
after the last ask; ports with their folders, and names of programs outside sessions,
also leave the page 10 seconds after it hides, while the totals stay.
Where the system has no load source (Windows, Linux) the load answer is
`{ "kind": "unknown", "why": "no-source" }`, which the page takes at once as
unsupported and does not ask again while the screen stays visible (hiding and showing it asks once more);
`null` still means Rust holds load off, and the page asks again. Every repository
is answered from one sample, so two asks at once both get figures, and another
repository's first figure has its CPU use. A sample that takes longer than four seconds is
late, and the page keeps the last one. The snapshot's `loadRead` says whether there is a source without an ask, so
the page knows Linux while load is switched off. Why:
[the decision](../records/decisions/2026-11-25-work-status-load-read-43842310-f121-42ab-973d-4b72806a0f94.md).

Programs are grouped by name: agent programs, Node.js, Rust build, Java, Xcode
build, Python, Git, and other programs. CPU is said in cores. GPU use is the whole
Mac's, since macOS names no program for it without administrator rights. A
failed sample says so in the panel; a Mac that reports no GPU figure shows none.

The page also sends the pids of the listed sessions, at most 64,
and Rust credits each process it already measured to a session the page sent:
an Atlas agent session when one is among its ancestors, else the nearest agent
program among itself and its ancestors whose pid was sent, so a session started
inside another keeps its own tree. Only a pid the page sent comes back. A session whose figure Rust did not
give, such as one Atlas knows no pid for, shows no load line. Why:
[the decision](../records/decisions/2026-11-25-work-status-session-load-635500f0-5355-46c2-a37f-93d4cac16afc.md).

Busy and overloaded are judged from the load: overloaded from critical memory
pressure or 2.5 times as much work as the cores can run (macOS's 1-minute load
average), busy from as much work as cores, high pressure, 90 % or more of the
cores in use, or the GPU at 90 % or more for six samples. The first sample, and a
cores figure that follows none, set the judgement at once; after that a change
waits for six samples in a row, and it steps down only under 2 or 0.8 times and
80 % of the cores.

## File changes

On macOS, while Work is visible and **Watch file changes** is on, the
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
held. While Git is in front the same watcher sees the open folder's worktree alone, and the counts
of the others wait: [the decision](../records/decisions/2026-12-24-git-watches-the-open-folders-worktree-10c3e187-8fdc-4e17-aa31-255b398df9af.md).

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
this repository): after its stamp moved or a file change was counted, and never more than once in
ten seconds for one worktree. The stamp is stats of the worktree's `HEAD`, `index` and reflog, of
the base branch's refs, of the packed refs and of each remote's ref of its branch, so a push from a
terminal takes back "Push 3 commits" at the next stamp. A worktree an agent works in is also read
once a minute when nothing was told, because macOS can drop a notice; where nobody watches it,
the watcher reported an error, or a read in the last ten minutes found a changed file no notice
told of, on a beat that shares six reads a minute across those worktrees. The
base's reference is asked of Git once for all of them, until one of its refs moves. A subject
is capped at 200 characters with control and direction-override characters
removed.

A new command stays at least two seconds, a light appears once, and nothing on the
page pulses; figures, bars and times change without motion, and with reduced
motion everything appears in place. A wait, the result of the person's own act,
and a load read that fails or returns are each spoken once; no step, time or
figure is.

## Clean up merged

When the repository has a worktree besides the main checkout, the Worktrees tab offers
**Clean up merged**, at Merged (macOS app; not on Windows, which reads no process's working
folder). One press runs `git fetch --prune origin` (the `git-remote` outbound
row), then Rust lists every worktree and local branch whose head
`origin/<base>` holds by the merged rule above, and keeps any of them that is
the main checkout or the base, has no commit of its own (never moved, or on the
base's own line), has uncommitted or untracked
changes, a live lock, any of the person's processes working inside (an idle
terminal shell included), a folder outside the repository folder, an
`origin/<branch>` with commits it lacks, a nested `.git`, a secret name, or an
ignored path the main checkout does not also have, ignored, at the same place. It keeps one
that holds another worktree or a `.git` at any depth, one with a secret name at any depth of an ignored folder (`node_modules` and a build cache
marked with `CACHEDIR.TAG` aside), one with more ignored files than it
looks through (a million entries) or a folder it cannot read, one with a submodule, which Git refuses to remove, and a
worktree and its branch while a rebase, merge, pick, revert, `git am` or bisect is unfinished.
A failed fetch judges from the last fetched `origin/<base>` and says when that
was; a repository without `origin` judges from the local base. Every worktree has
an answer: what is not removed is named with why, the main checkout and one whose
folder is gone included; a branch without a worktree that never moved is left out. A
branch Put back made is left alone, with its worktree, until it moves, and its row says
so; Git keeps no such mark for a detached worktree, which reads as having no commit of
its own.

The cleanup dialog opens in the centre. Only the first press on this Mac shows
the plan with **Remove N** and Cancel (Cancel holds the focus), and each press after a
cleanup of this repository that Atlas closed on (or of a branch of that name in a folder that may have been moved), until its Remove or the row's Dismiss
in Needs you; the plan lasts ten minutes. Other presses remove at once, one item at a time, oldest last
commit first, and each step reaches the page as it happens. Cleaning up and Put back
are acts of the door ([acts](../architecture/acts.md)): before each item Rust writes a line
(time, branch or the last name of a detached worktree's folder, head sha, number of
worktrees, the repository's mark; no path) in `<app data>/acts.log` and its
result after, and an item whose line cannot be written is not touched. It reads the item
again (a change keeps it as `kept.changed`), once more right before Git deletes it, unlocks a stale lock, runs
`git worktree remove` without `--force`, and deletes the branch only while it
still points at the checked sha; no branch on origin is deleted. Rows read
Waiting, Removing… and Removed · sha; the removing row wears the run-stage
pulse, still under Reduce Motion, and the count and the time left (from the
items that finished) count up. **Hide** closes the dialog and the button reads
`cleanup.header.running`, then `cleanup.header.done`; pressing it reopens the dialog
with the run or its result, never a second removal. When Atlas cannot tell whether an item
was removed, or the answer of the press was lost, its row says so and names the folder to
look at; the next removal starts from a new plan. An item that was not removed says why.
At the end the dialog shows the disk space this disk gained, every kept item by name under
its reason, and **Put back**, which recreates each branch at its sha and each worktree at
its path, with the branch's own settings. An item comes back whole, or in part (its folder's
place is taken, or Git stopped at the folder or the settings), and Put back is offered again until every item is
whole or the dialog is closed with **Close**. Once anything came back, the title and
the line under it say how much is back, and the disk space is no longer claimed. Ignored
build folders are not put back. Removing a worktree with a 5.1 GB `target`
took 1.6 s on this Mac. Spec:
[one-press cleanup](../specs/2026-12-20-workshop-one-press-cleanup.md).

## States

| State | What shows |
|---|---|
| No repository, or the open folder is in none and no code folder is connected | the preview stage with the Connect code folder offer; no toolbar |
| Not a repository | the shared failure stage (`ReadFailedStage`): `workStatus.notRepository` naming the folder, `workStatus.notRepositoryBody`, and Choose another folder; only for a folder a person picked or connected |
| Git refuses the repository (damaged, or owned by another user) | the shared failure stage: `workStatus.gitRefused` naming the repository, `workStatus.gitRefusedBody`, which names `git status`, and Read again |
| A first read that Git did not finish in 30 seconds | the shared failure stage: `workStatus.unreadable` naming the repository, `workStatus.lateBody`, and Read again; Atlas asks again a minute after each late read |
| Git missing | `atlasGit.install.*` |
| Unreadable or not granted | the shared failure stage: `workStatus.unreadable` naming the repository, `workStatus.unreadableBody`, and Choose another folder; no native error text |
| Reading | the tabs and labels without a figure, rows without words, and **Listing file names** on the field |
| No coding agent on this computer (no chat agent is found and Claude Code answered no list) | `workStatus.noAgentHere.title` across the tab and Set up an agent, which opens Agents; never a failed read |
| No agent at work | `workStatus.idle.title`, how to start one and what is left behind, across the whole tab; this computer alone on Timeline and Resources |
| No agent at work, session list off or unreadable | `workStatus.idle.offTitle` or `workStatus.idle.unreadTitle` with its press; the same lists |
| One session | its row stands open |
| A load sample failed, or none came for 15 seconds | **CPU not read** in the toolbar, or the age of the last figure when none came; Resources keeps the last figures dim, with no Stop on an old port; Timeline breaks its line; the return is spoken |
| Git listed no file names | `workStatus.field.failed`; the list stays |
| Build output: no amount yet · clearing · nothing left · none at all | **Measuring build cache** · **Clearing build cache** · **No build cache to clear** · **No Cargo build cache**, without a note |
| A clear failed, or free space did not grow | `workStatus.disk.failed`, `workStatus.disk.partly` (something in a folder could not be deleted) or `workStatus.disk.noGain`, with **Clear**; when free space did not grow and only whole folders are left, their amount on the button and the note that the next build starts over |
| Auto-clear is on: nothing to do yet or cleared · could not look for 10 minutes · the last try did not help · the choice was not kept | `workStatus.disk.rule.checked` or `workStatus.disk.rule.result` · `workStatus.disk.rule.missed` with how long · `workStatus.disk.failed` or `workStatus.disk.noGain` · `workStatus.disk.rule.refused` in the row, and what stood before stands |
| The disk was not read, or clearing is not offered there | no disk block |
| No port | **Ports 0**, and **No port to show** |
| Only the main checkout | **Only the main checkout is here** |
| Windows | the tasks and their terminals, and Worktrees; Timeline and Resources say `workStatus.platform.windows` |
| Linux | the tasks and their terminals, and agents by worktree; Timeline and Resources say `workStatus.platform.linux` |

`tests/e2e/monitor-states.spec.ts` walks them.

Work status draws no Moru.

## Not yet

Ending an agent, stopping a program outside sessions, the sessions of agents in
other folders, a file's diff, leftover processes, hooks, clearing build output while Atlas is closed, pre-push and CI
are not here. A waiting Codex session has no list to read. A process's command
line is not read, so Node.js is not told into Vitest or Vite, and a server its
session detached stands outside sessions. Nothing is read while Work is
hidden.

Of agents on Windows three things are open:

- Codex's hook line names `C:\Windows` outright, so Codex is not heard where
  Windows lies elsewhere. With cmd as Codex's shell, a user folder with `&` in
  its name splits the path of the program that carries the hook.
- No test on Windows shows how long a hook waits for an Atlas that hangs.
- The folder of a run is closed to other accounts by its permissions. A `TEMP`
  on a drive that keeps none, as FAT, protects nothing in it.
