---
title: "Start work: a screen where a task starts, runs and waits for you"
doc_type: spec
status: draft
area: agents
date: 2026-12-24
decisions: [1468b60b-74c6-43c7-b494-3a928e8dfae5]
---

# Start work: a screen where a task starts, runs and waits for you

## Decision

Build. One screen, **Work**, takes Monitor's place in the rail. Left: the tasks and who waits. Middle: the chosen task's
Claude Code and terminals. Right: the parts of the product it touches. **New task** opens a box that asks only what to do;
Start makes a folder and a branch and hands that sentence to the agent.

This replaces the first version of [Workshop terminals](2026-12-01-workshop-terminals.md) (D1 to W3, F1 to F3). Of it,
criteria 1, 2, 7, 9 and 10 and the rule for ending programs still hold.

**Why the screen changed names five times in two months** (Workshop, Agents, Running, Monitor, Work): every version watched
agents started somewhere else, so the next act was always somewhere else.

## Person and moment

A developer who hands changes to Claude Code, about to give it the next one.

- *Request* (owner, 2026-12-24): a screen of its own, one press, at the highest level of design.
- *Episode* (the owner's own sessions on this project, December 2026): several sessions a day, with frequent switches between
  them. About half of the first messages only went on with or closed earlier work.
- *Episode* (a scripted walk, not a person): it left Atlas to read a failing test and to run a server.

## Decisions, each from the person's side

| Question | Answer | Why |
|---|---|---|
| Seat | Own rail tile in Monitor's place, `g w`. The address stays `/work-status`: no new route, no redirect | One list of agents; a new address gives the person nothing, and Git's door to Worktrees keeps working |
| Monitor's Sessions | Its rows join the task list. Agents started elsewhere stand under `elsewhere`, always in sight, and open to what they do now, their last steps and what they changed. The field of files goes with the tab | The right pane answers its question for one task |
| Load, ports, clean-up | Two rows at the list's foot, Worktrees and `computer` with CPU and memory. Each opens beside the list, which stays, and gives way at a second press (`?view=` as now) | They are about the computer, not a task; the way back is the row pressed before |
| What Start asks | Only what to do. Agent, branch and starting point are filled in and can be changed, and one line says that the current folder stays as it is (`keeps`) | Nothing else is needed to begin |
| Name | What the person typed; else Claude Code's own session name while its list gives one; else the branch's words | Claude's names are good but may not be written to a file, so a stopped task shows the branch's words |
| Colour | Monitor's five hues, then neutral; the mint one becomes `#c83ab5` (dark theme; light is not chosen) | Teal, amber, red and green already mean something |
| End | The button itself says that the folder and branch stay (`end`) | Two of three simulated readers could not tell from "End session" |
| The map behind the box | It shows where other running or waiting tasks are changing files now, in their colours with the concept's name; tasks whose files belong to no concept are counted under it (`offMap`). When no running task changes a concept, or there is no map, there is only the box on plain ground | Before starting, the person sees that another task is already there, and a map with one task on it never passes for all of them. With none on it, it would be scenery. With the task's name once under each part of the map, three of three simulated readers said, unasked, whose work a coloured place is. Words lit while typing are out: by the exact rule almost none of the owner's real messages, and no first message, light anything, and it would need a list of Korean particles |

**The first message** goes to Claude Code as one argument. It is never part of a command line and never typed in as keys,
because Claude's "trust this folder?" question would take the keys. The person's shell runs one of two fixed lines, and they
are in their own shell when Claude ends. An empty box, or a message no longer held, leaves out `-- "$first"`.

```sh
# Start
first=$ATLAS_FIRST; unset ATLAS_FIRST; claude --session-id <id> -- "$first"; left=$?
# Continue
first=$ATLAS_FIRST; unset ATLAS_FIRST; claude --resume <id>; left=$?
case $left in 0|145|146) ;; *) claude --session-id <id> -- "$first"; left=$?;; esac
```

145 and 146 are the two pauses. After Ctrl+Z the terminal says how to go back to Claude. The whole line is in
`src-tauri/crates/terminal-host/src/claude_line.rs` (slice 1). Run in zsh and bash with a stand-in: quotes, `$()`, newlines,
a leading `/` or `-`, Korean and 4,950 characters arrive unchanged. A leading `/` is a command, as when typed. Enter starts,
Shift+Enter is a new line, and Enter that finishes a syllable does neither. The limit is 100,000 characters.

**A message is neither lost nor sent twice.** Proven in the host slice with the real Claude Code 2.1.358 and a scripted
model: on Yes the message is sent once; on No, which is selected at first, Claude ends, nothing is sent and no conversation
exists. So Atlas holds the message in memory until the task leaves the list or Atlas quits, and **Continue** lets Claude
decide: `--resume` carries no message and exits with an error when there is no conversation; only then does the second half
send it, once. When the conversation exists, Claude refuses the second half ("already in use"). A plain `||` in place of the
`case` starts a second Claude after Ctrl+Z, because the shell counts a pause as a failure. Atlas never has to know which it
was, so it says what is true in both cases (`agentEnded`). Looking for the conversation's file lost: it is one more read
outside the folder, and it looks in the wrong place when the person's shell sets another Claude home. After a restart of
Atlas an unsent message is gone, because the owner approved one line, not the message.

**Who can read it.** While the agent runs, any program and any account on this Mac can read the message in the list of
running programs, as with `claude "..."` typed by hand. `reads` says so. No safer way that pastes no keys was found: a
session-start hook can supply a first message, but its documentation (code.claude.com, hooks, read 2026-12-24) limits that
to `-p`, SDK, editor and cloud sessions; a file would write the message to disk. The private way is an empty box, then
typing in Claude Code.

**The branch name.** Pictures, greetings and a leading `/` or `-` are dropped. The first sentence is used whole up to 24
characters; a longer one gives its first noun phrase, else as many whole words as fit, never ending on a one-syllable
word. Hangul stays (NFC), spaces become `-`, characters Git refuses go, nothing left gives `work-1`, a taken name gets `-2`.
Of the owner's real first messages that began something new, most read whole and none is cut inside a word.

## The right pane

It puts what the person asked beside what changed: where the task went, which file changed just now, and how much.

- **Asked.** The first message, plain, two lines at most. After a restart, the kept line (rule 2). When it says the same as
  the name in the head, it is left out, so nothing stands twice.
- **Few files** (up to 5 places and 16 files): every place and every file shows, and the newest carries `pane.now`.
- **Many files.** The newest file has a line of its own right under the total. Then the table, then the files of one place.
  Five places, largest first, then `pane.rest` with its counts in each column. The largest place is chosen at first and only
  a press chooses another. Pressing a place in the unfolded list folds it and keeps
  that place among the five. Five files show, then `pane.more`, or `pane.moreDeleted` when a deleted file is among the hidden.
- **Nothing reshuffles while it is read.** The order of places and files is taken when the task is chosen or the pane is
  opened, and stays until the next time. Counts change where they stand; a new place or file joins at the end, or in the
  counted rest when there is no room.
- **The table.** Rows are parts of the product or folders in one list, columns are code, tests and docs, a dot holds the
  number of files. File names drop a leading date and a generated id.
- **Which place.** A file belongs to the concept that cites it. In a module folder where exactly one concept has a file, it
  is under `pane.folderOf`, without the map's colour. Otherwise under the folder's name. Never "near" or "related".
- No concept is the normal case, not a warning. Of the last 273 merges here 25 change docs only; of the other 248, 108 touch
  a cited file.
- Changes count from the commit the branch began at. An agent started elsewhere shows names without line counts.
- Tests: folders `test`, `tests`, `__tests__`, `spec`; `*.test.*`, `*.spec.*`, `*_test.*`, `*_tests.*`, `test_*.py`,
  `*Test.java`, `*Tests.java`, `*Test.kt`, `*_spec.rb`. Docs: `.md`, `.mdx`, `.rst`, `.adoc`, `.txt`. The rest is code.

**Pressing a file (slice 4b: the owner was asked on 2026-12-24 and has not answered).** Until they say yes a file row is
plain text without a hover, and the pane is whole without it. Then a press opens its changed lines as a tab in the middle; a
deleted file shows what was removed. Closing the tab, or Back, returns to the terminal with the cursor where it was. The Git
screen's reader (`git_file_lines`) serves the open folder and one commit, so it must also take a started task's worktree and
the commit the branch began at. The Git screen's `src/shared/ui/changed-lines/changed-lines.tsx` draws them unchanged. A
file whose name may hold a secret is not read (`pane.noText`).

**In a narrow window the pane folds, not the list**, because who waits comes first. At 1040 px the list keeps 248 px and the
terminal has 90 columns, measured. One button in the head (`pane.open`) opens and closes the pane over the terminal.

**What simulated readers showed** (three personas, not people). With 13 files all read it rightly. **With 66 files and tired
the check failed:** all read the total, one of three the newest file and the branch too. A round earlier, with the newest
file at the foot, all three had read it, so the move did not help them; it stays because nothing then swaps while the agent
writes. No further drawing round: the owner judges it on a real task. Nobody could tell "on the map" from "folders", so
those headings are gone, and all three now ask why one name is teal. **GAP, after the build:** that teal, the look of "not
read yet", and the file patterns in a repository not ours.

## Flow

1. With no task, Work opens on the box. With tasks, it opens on the one that waits longest, else the last one open, and
   **New task** heads the list.
2. When the person presses **Start** or Enter, Atlas makes the branch and the folder, says how long it takes, then shows
   Claude Code with the message sent.
3. When an agent asks, its row turns amber, moves first and becomes Monitor's own waiting card
   (`src/views/work-status/ui/ask/WaitCard.tsx`): the question it already asks (a push with its commit count, a command, or
   the agent's own words), the command, and the button that shows the commits. For a task started here, one thing changes:
   where the card names the terminal to answer in, it has **Answer in its terminal**, which opens that terminal and sends
   nothing. A wait never takes the typing focus. Simulated readers who saw the command without the question were unsure
   whether they were to allow it or run it.
4. When the person presses **+**, a plain terminal opens in the same folder. Leaving the screen or opening another task ends
   nothing.
5. When they press **End**, the programs end. It asks first only while something runs. The row stays with **Continue** and
   `takeOff`, which removes the row and no file and can be put back.
6. When Claude Code ends by itself, the shell goes on and `agentEnded` stands over it with **Continue**, which opens Claude in
   a new tab, so nothing in that shell is touched. When Atlas was quit, updated or crashed, the row says when the work
   began (`begun`), and **Continue** opens the same conversation. Plain terminals start fresh.

## The folder

It starts from the branch Monitor compares with, as last fetched, and shows its age. No fetch, and no upstream, so a push
cannot land on `main`. It stands at `<repository>-worktrees/<branch>`, `/` as `-`, like most other worktrees here.
Atlas copies and installs nothing, and the box says what is missing; the repository's own `post-checkout` hook runs, as with
Git in a terminal (8 seconds here).

Success is whether Git lists the folder, not Git's exit code. In a scratch repository a failing hook answered 3 though the
folder was good, and an unwritable place left the new branch behind.

## The terminal

xterm.js draws; Rust holds the terminal through `rustix`, which the app already links. The drawing part is a widget that
knows nothing of tasks.

**Carried over** from `chore/typing-window` (`6dc7c81b62`): Korean shown at the cursor, sent once, finished before a cursor
key; Control letters with the Korean source on; Command and Option editing keys, with their own form in full-screen
programs; Shift+Enter; copy without blank rows; find, with Escape kept out of the shell; Command-click for `http` and
`https`; dropped files as quoted paths; the focusing click not sent; the Korean coding face, no gaps, contrast 4.5; text
drawing when the graphics part is lost; loading in the frozen window; 300,000 lines in about 0.6 s while the page answers.

**Missing for a day's use:**

1. Twelve terminals, each with its own size, flow and end. A hidden one is still read; only the shown one holds the
   graphics.
2. 5,000 lines of history, not 1,000: Claude Code's own output goes there. About 6 MB each by calculation; measure it.
3. Command-V with a picture and no text sends Control-V, so Claude Code reads the clipboard and Atlas writes no file. Some
   of the owner's first messages held a picture.
4. tmux, vim and less: keys, mouse, resize, copy.
5. Japanese and Chinese: candidates at the cursor; Enter, Space and digits that choose one never reach the shell.
6. VoiceOver: the library's reader mode behind a switch, tab names and endings spoken, one Command key that leaves.
7. The account record's shell, login and interactive. Claude is its child, since `exec` follows no alias, so Monitor's join
   by process looks below the shell. A shell other than zsh or bash runs the Claude line in `/bin/zsh`.

Text is never stored. No clipboard read is answered, and nothing the output says starts, answers or approves.

**Claude Code keeps the person's own theme**, and nothing is added to its start line. On Auto, version 2.1.358 asks the
terminal for its ground and picks its dark look, which reads well on all five grounds below (the designer's recording). The
terminal must go on answering that one question.

**Its look (slice 3b).** *Request* (owner, 2026-12-24): clean, customisable as today's terminals are, and not dizzying. The
exact values are in the designer's value sheet, which the builder is handed; they enter `docs/DESIGN-SYSTEM.md` with this slice.

- **Clean before anything is chosen.** Slice 1 lands with the default: Graphite, JetBrains Mono, 13 px. Nothing Atlas draws
  moves or blinks at rest; the scrollbar shows only while the person is scrolled back or points at it.
- **Three choices.** Five dark colour themes, three fonts (JetBrains Mono, Menlo, D2Coding) and the text size, 9 to 28. A
  theme also colours the rest of Work, and the rail and title bar while Work is open.
- **Where.** Right-click in the terminal, last item, or a row in Settings that opens Work with the chooser. It takes the task
  list's place, so nothing covers the terminal and its size stays. Who waits still counts on Needs you in the rail.
- **How.** An arrow key or a click changes every open terminal at once. **Use this** or Enter keeps it; `restore`, Escape, or
  leaving the screen puts back what was there. While the chooser has the focus no key reaches the agent; a click in the
  terminal gives the keys back to it. Command + and − still change one terminal only.
- **Kept** as a preference on this computer, one look for all terminals.

| Out | Why |
|---|---|
| A light theme | Every other screen is dark, so changing screens would flash. It waits until every screen can be light. Then the terminal must also tell a program that asked for it when light and dark change; without that signal Claude Code keeps its old colours |
| Cursor | Claude Code hides the terminal's cursor and draws its own |
| Line spacing | Every font gets the same row height, which removes most of the need |
| See-through windows, background pictures | They lower the contrast of the text |
| Any other font, another terminal's settings, a look per task | More to choose, against the request for calm |
| A mark on a failed command, a band behind typed ones | Both need a hook in the person's shell, which the owner was not asked |

**GAP:** all simulated readers found the Korean widely spaced in the default font. D2Coding is the other choice; the owner
judges both in the built screen.

## States

Website: none. Linux: as macOS, without what the session list tells. Windows: `notHere`, with what Atlas reads there.

| State | What the person sees | What they can do |
|---|---|---|
| Too long; a pasted picture | `tooLong`; `picture`. The text stays | drop a file |
| Making the folder | `making` | wait; 2 minutes at most, then the setup row |
| First start in a new folder | `trust` over the terminal, before anything is answered. A fixed line, since Atlas reads no terminal text; it goes at the first Enter there or when Claude's list names the session | answer there; the message waits |
| Claude Code ended by itself | `agentEnded` over the shell | `continue`, or type in the shell |
| Working, waiting, quiet | Monitor's state, up to 10 s late | open it |
| No file changed | `pane.none` | nothing to do |
| Ended; of an earlier run | `ended`; `begun` in the row, `resting` in the middle | `continue`, `takeOff` |
| Its folder is not where it was | `placeWord` in the row, `place` in the middle, one entry each | the one step the words name |
| A second conversation | `otherConversation`, once the work rests | copy the command that opens it |
| Kept lines that cannot be read | `lost`, under the list | clear the damaged ones |
| No commit; Git refused | `fail.noCommit`; `fail.folder`, or `fail.leftover` naming what is left. The text stays | try again |
| Setup hook failed | `fail.setup`; the agent starts all the same | read the lines |
| Claude Code missing at the press | `taskAccount.noProgram` in the box; nothing is made | `taskAccount.setUp` |
| Claude Code gone since, or shell missing | `fail.agent`, `fail.shell`; the folder stays | `again` |
| Twelve terminals open | `fail.limit` | end one |
| Quit with terminals open | `leaveQuestion.{terminals,chats,staysOnDisk}`; Return keeps working (`leaveQuestion.keepWorking`) | stay or quit |

## Copy

The keys of `workStatus.startWork`, with their exact words, are in `messages/{en,ko}/workStatus.json`; Japanese and Chinese
are drafts. In `look`, the line on what a choice reaches names this screen and the tasks' terminals, because the list also
shows "Other terminals", which it does not change. With slice 3, `screen` and `hint` replace the words of
`navRail.workStatus`, its hint and `workStatus.title`, and the README and guide follow
(`rail-name-in-docs.contract.test.ts`).

## Slices

Each lands alone. The last column has the checks, all `new`, with a stand-in for Claude Code.

**The rail does not change until slice 3 lands.** Until then it says Monitor, with its four tabs, and Work opens only in the
test build. Before Continue works, an update of Atlas would end a conversation with no way back, and a half-built screen is
judged as the whole. Slice 3 swaps the name, the list and the tile in one change; the owner's real tasks start then. The look
follows at once (3b), since a person judges a look on their own work, not in a test window.

| Slice | True when it lands | Checks |
|---|---|---|
| 1 Terminal | "The terminal" holds in the test window | While a hidden terminal prints 300,000 lines, the shown one echoes each key within 100 ms and the hidden one is whole when shown. Recorded Korean, Japanese and Chinese typing arrives byte for byte. In vim and tmux an arrow, a resize and a copy work. Ending one leaves no program of its own and touches no other |
| 2a Folder and message | A sentence becomes a folder with an agent that received it | Criteria 1 and 2. With the real Claude Code and a scripted model, from the box: No, then Continue, offers the words and sends nothing; Continue after a real turn, after Ctrl+Z, and after Claude was killed in its first turn, sends it no second time and starts no second Claude |
| 2b Work screen | One list; a task's terminals in the middle | Criterion 3. Half a typed line is the same after Map and back. Each door to Sessions opens the list, and `?view=worktrees` opens Worktrees. A planted `git push` wait and a planted command wait each show the question Monitor shows today, with the command and Answer, all whole at 1040 × 720 |
| 2c Box, End, Quit | A task starts and ends without leaving Atlas | Enter that finishes a syllable does not start. The branch shown is the branch made. End while a program runs asks, and leaves folder and branch. Quit names the right count; afterwards no listed program runs |
| 3 Coming back, and the rail | After a restart one press goes on | Criterion 4. From a planted two-sentence message with a token in it, the kept line holds only the first sentence, 80 characters at most, the token masked, and no session name |
| 3b The terminal's look | The person changes how their terminal looks while it runs; each theme brings its own `--color-frame` value | While a program prints, each choice shows in every open terminal within 100 ms, the program goes on, and a half-typed line is the same. Arrows, Enter and Escape in the chooser send the program no byte. Escape, and leaving the screen, put back theme, font and size; Use this keeps them after a restart. Outside Work the rail and title bar have today's colours. The widget's colour test passes on all five; Claude Code's own colours are not tested. With a wait arriving while the list is covered, Needs you counts it. In 10 seconds at rest nothing is redrawn |
| 4a What it touches | The person sees what they asked beside where it went | Planted files in a cited, a one-concept, a two-concept and an unknown folder each stand in their own kind of row. With 0, 1, 16, 17, 66 and 300 files, rows shown plus `pane.rest` add up to the total in every column, and the newest file is in view. While a planted agent changes files until a small place is the largest, no row changes its place; after the task is chosen again the largest is first. A hidden deleted file is counted. A request equal to the name shows once. |
| 4b Changed lines | The person reads a change without leaving the task | A changed, a new, a deleted and a committed file each show the lines Git shows from the commit the branch began at. A half-typed line and its cursor are the same after the tab closes, and after Back. A planted secret-named file is not read |
| 4c The map behind the box | Before starting, the person sees who is already there | A running task's concepts carry its colour, an ended one's do not; one whose files have no concept is counted; with no running task on a concept, or no map, no map is drawn. The running task's name stands once in each part of the map it changes |
| 5 Codex | The same with Codex (`--no-daemon`); rows coloured by the terminal's own report | After Quit no Codex program is left. A forged report colours a row and answers nothing |

## Rules that must change

The owner approved 1 to 3 on 2026-12-24, asked in one question as: a folder and a branch beside the project, running the
repository's own Git setup and leaving the original folder's files alone; their terminal and Claude in that folder; one line
on what the work was, to go on after a restart. The lead writes them with the slice named. Nothing wider is approved.

1. **Approved, slice 2a.** `local-first.md`, promise 3, new line: "a started work's worktree, beside its repository, and its
   branch, until the person removes them;"
2. **Approved, slice 3.** Same promise; the line on hosted sessions becomes: "a line per started work (repository, worktree,
   branch, what the work was in at most 80 characters, the name if the person typed one, tool, conversation id, start time)
   until the person takes it off the list or Git no longer lists its worktree;"
3. **Approved, slice 2a.** Thirteenth exception, `hosted-agent-terminal`, these rows:
   - Run: "`git worktree add --no-track -b`, with the repository's `post-checkout` hook and content filters, 2 minutes at
     most; then the person's shell from the account record, login and interactive, in that worktree: plain, running what the
     person types, or with one fixed line that runs `claude --session-id <id>` or `claude --resume <id>`, the id made by
     Atlas, and leaves the shell to the person when Claude ends"
   - When: "on the person's press in Work", in place of the switch; the rest of the row stands
   - Where: "a new folder in `<repository>-worktrees/` beside a granted repository, its path made in Rust from the branch
     name; later the same worktree while Git lists it"
   - Write: "that branch and folder; when a start fails, that branch and folder are cleared if Git finds nothing in them. No
     file of the original folder"
   - Passed to the agent: "the first message the person typed, as one argument; `TERM`, `COLORTERM`, `TERM_PROGRAM` and
     answers to terminal queries; nothing of the environment Atlas was started with but the account's basics"
   - Kept: "the line promise 3 names. What the work was is the first sentence of the message, without greetings and with secrets
     masked by the fifth exception's list; never the whole message, never Claude Code's own session name"
4. Same exception. Read from the agent: "nothing by this exception; Work reads the session as any other, under the third and
   fifth." Its rows on the notice socket, hook entries, tokens, the switch and Stop go.
5. Fourteenth exception, `hosted-worktree-facts`, narrowed to what the right pane shows: `git diff --numstat` in a started
   task's worktree and the changed paths with line counts, while Work shows. Its ignored folders, hashes, build folder sizes
   and Trash go. **Asked, not answered, slice 4b:** its "Never file text" becomes "file text only of the one changed file the
   person pressed, through the Git screen's reader, held while its tab is open, never a secret-named file".
6. `surfaces.md`, Hosted agent sessions: "starts the person's agent, or their shell, in a terminal in a new worktree beside
   the repository, on a press, and draws it; macOS only (thirteenth exception)".
7. `docs/DESIGN-SYSTEM.md`, the held Don't on a terminal dock: "the one terminal surface allowed is Work, for tasks started
   there".

## Out of scope

Each needs its own yes: removing a folder or branch on a press; writing a pasted picture to disk; keeping Claude's session
name or the whole first message; notifications. Merging is Finish.

## Acceptance criteria

1. Given `origin/main` at A and a changed file in the main folder, when a message with a quote, `$(id)`, a newline and
   Korean is started, then the agent gets it once, byte for byte, a worktree stands beside the repository at A with no
   upstream, and `git status` of the main folder is unchanged. The same holds for a leading `-` and for 5,000 characters.
2. Given in turn an unwritable parent, a hook that exits 3, no `claude`, and a taken name, then each shows its own message
   and keeps the text; after the first, branches and disk are as before; no existing branch moved.
3. Given two tasks here and one agent outside, when one asks, it stands first within 11 seconds and takes no typing focus.
4. Given a running task, when Atlas quits and opens again, then the row says stopped, and one press passes the same id.
5. The owner, on their next three real tasks after slice 3, stays in this terminal for two. If they have not used it within
   five days, the lead counts from the session list and asks why.

## Risks

- **A second-rate terminal.** So slice 1 ends with its list proven in the test window, before any screen.
- **The approved picture shows a map that is no longer there.** It had lit words over a full map on the very first start. So the
  lead tells the owner why before they see the plain box: their own messages would light nothing.
- **A task is hard to recognise the next morning**, when the branch's words replace Claude's name. So the kept line says what
  it was, and Rename is in slice 3.
- **Folders pile up.** Monitor's clean-up skips folders outside the repository, so Finish must clean up merged work.

## Forecast

55% that criterion 5 holds. The lead reads it from Claude Code's session list five days after slice 3.

## Later

1. **Finish** (the kept plan; a spec of its own, next): any unfinished branch, wherever its agent ran, opens with its
   changed lines, the output of the project's own checks and one line on the map's rule it touches or "not on the map". Then
   *Finish* (the person's agent merges it the repository's way, Atlas confirms in Git and cleans up with Put back), *Send
   back* (a note to an agent there) or *Tomorrow* (it waits on top with its reason). Test first: for three days agents end
   with a note of what merged, what was cleaned and what is left. If the owner's orders to finish work fall by half,
   build only the note.
2. The everyday words of a concept, recorded on the map, so that more sentences light it.
3. A question about a changed file, put in the agent's input unsent; a file path opened by Command-click; the ignored files
   a project lists in `.worktreeinclude`.

## Guesses

Not proven: that a turn killed halfway leaves its id in use, a check of slice 2a. That Control-V reaches Claude Code with a
picture. fish. The width at 1040 px.

## Owner question

Asked on 2026-12-24, not answered: may Atlas show the changed lines of a file you press in a task's folder? It reads that one
file on this computer and keeps nothing. Only slice 4b waits for the answer.

## What came of a task

Shown in the result panel, in the task's row and, while that panel is folded, in the title bar. Start asks for a report while the
box shows the sentence.

- **Heard, not asked for again.** A task's agent tells its last message through the hook Atlas already hands it, beside the
  person's own hooks. Atlas changes no setting of theirs.
- **One sentence asks for a report.** Rust writes it (`REPORT_REQUEST`), the preview gives it as `reportRequest`, and only a Start
  that says `asksReport` puts it behind the message. So what the box shows is what the agent gets. The branch, the title, the
  kept words and a message that was not sent are the person's text alone. An empty message and one that begins with `/` get none.
- **Read by form, never by a model.** The last run of at least two of the four headings `Did:`, `Decided:`, `Left out:` and
  `Not checked:`, each once, outside a code block. They stay English in every language, and what stands under them is in the
  person's. `None` says that there is nothing; a heading that is missing is told as not said. A name in backticks that looks
  like a path is a file, and `[[slug]]` a concept. **Anything else is told as what the agent said**, never put under a heading.
- **What a line names is offered only as a name of the repository.** A path with a hidden or an empty part, `..` or `$` is no
  file, and what is no slug is no concept. An example set in by four spaces, as Markdown sets code, is no report.
- **Only the task's own conversations count**, the ones Continue opens. What is said in another that the person opened in the
  task's terminal, by `/resume` or `/clear`, is not kept; the turn that ran until then ends without a word of how.
- **How it ended is a fact of the hooks**, not of the words: at rest, with or without something it left running, or before its
  end: stopped by the person, failed, left, or not heard because Atlas was closed. An agent may rest because it asks something.
- **A report stands until the next report.** Plain words after it do not push it out; it then says that the agent went on, and
  how the newest turn ended (`lastEnded`). A report the person put away stands for nobody: the next end takes its place as a
  new one, whatever it says.
- **The checks are what ran, not what was said** (`checksSeen`). A command of the agent or a helper is known by its words
  (`session_reading::for_tasks`), its end by the hook. It counts as passed by the command's end only where each check had to end
  well for that, else by the test program's own sum where it is the
  only check and nothing but `tail` stands behind it; a sent-off one is never known. A failure it printed counts against both. The page holds each run against when the
  changed files were written: an edit, or a listed file that went or moved, after a run began makes it outdated. A trial
  file that came and went is no edit. Replayed on 400 open runs of another agent, no failed test was called passed.
- **Turns are counted on the line**, not ordered by their times, since a clock may be set back.
- **An end has an id**, also after a restart. Read and put away belong to that id, so what came since is new.
- **What Git shows beside it** is `started_work_changes`: the files, and now `landed`, whether the commits made in the task are in
  the main branch, never by a branch that only began at one of them. A squash or a rebase makes other commits, so it reads as not seen. Landed says nothing about done.
- **Kept on the task's line**, at most 2,000 characters, masked before it is cut. The mask reads the whole text from one
  heading to the next, with what nobody sees taken out. A private key, a login, a token's shape and a word that reads as drawn
  by chance go by themselves. A word for a secret, in four languages, opens a window of a few words, over a bracket, a
  particle and a line's end: what stands behind a `:`, a `=` or an arrow goes, and else what has a digit or a symbol, and near
  the name what is quoted or has a capital inside. Files, versions, counts, dates and options stay. It is a list and cannot
  know every secret: "the password is sunflower" is kept.
- **A line that was taken off stays off**, also where another Atlas took it off while the agent worked here. A build that does not know the fields keeps them, and an end in
  a form of a later build is left as it stands.

## Revisions

- 2026-12-24: first draft.
- 2026-12-24: the owner chose a screen of its own over Monitor › Sessions and approved three rule changes. The first message
  and plain terminals came in, and slice 2 was split in three. **Remove folder and branch** went out: it was not part of
  what they were asked.
- 2026-12-24: the fourteenth exception is narrowed, not deleted, since the pane needs its line counts. After the readers'
  answers and the lead's review: the request stands over the pane, a file opens its changed lines, the pane folds before the
  list, five rows show, and the map shows running tasks instead of typed words.
- 2026-12-24: with many files the newest one stands first and the table no longer follows it; the "on the map" and "folders"
  headings went; Answer says where it leads, and the box says that the current folder stays as it is.
- 2026-12-24: a waiting task reuses Monitor's waiting card and its questions; the 66-file reader check is recorded as failed
  and goes to the owner's real use; Claude Code's colours are left as the person set them.
- 2026-12-24: the host slice proved with the real Claude Code that Continue sends an unsent message once; its line now leaves a
  pause out, since a plain `||` started a second Claude after Ctrl+Z. The owner asked for a clean terminal they can change, so
  slice 3b was added. Counts from the owner's own sessions are now in words, because this repository is public.
- 2026-12-24: slice 3b got its content from the designer's value sheet. Nothing is added to Claude Code's start line, since on
  Auto it follows the terminal's ground, so no question about its colours goes to the owner.
- 2026-12-25: slice 2c is built. Quitting asks once for terminals, running chats and unsent words together, so its copy lives
  in `leaveQuestion`. The Dock's Quit, logging out, a restart of the Mac and a forced quit reach no question. A row says
  `starting` until Claude Code lists the conversation, and to look at the terminal after 12 seconds, since a folder's trust
  question is not work. Closing a plain terminal asks unless only its shell runs. A row taken off the list can be put back for
  ten seconds.
- 2026-12-25: the owner could not tell the screen's parts apart. The list, the task's head and the strips now stand on
  `--color-frame`, lighter than the terminal. The value fits Graphite only, so in slice 3b each theme needs its own.
- 2026-12-25: No, then Continue, offers the words and sends nothing. Claude Code leaves with status 1 after a No and also at a
  broken settings file while its conversation exists, so that status proves nothing. Only where no agent was started does
  Continue still send the message by itself.
- 2026-12-25: the first half of slice 3 is built: the kept line, Continue after a restart and Rename. The rail waits for the
  second half. `stopped` no longer says when: the owner allowed a start time in the line and no stop time, and after a crash
  nothing on the disk knows it. A line without a conversation id is of a start that Atlas died in, and the next run names
  what it left. The commit a branch began at is read from Git's own history of the branch, so it is not in the line.
- 2026-12-25: slice 3, the Rust side. A work may have two conversations, and its line holds both. Git leaves a worktree out of
  its list without a word when it cannot read the entry, so a line goes by itself only when that list is whole, has no such
  worktree, and nothing stands at the folder.
- 2026-12-25: masking keeps fewer words when in doubt. After a word like password or token and a `:` or `=` the next word
  goes. After a space or "is" only one with a digit, a symbol or mixed case goes, so "fix the token refresh bug" stays whole,
  and a secret that is an ordinary word is not known there. After a mask no word stays that may be the end of the secret. A
  name the person types is masked the same way.
- 2026-12-25: slice 3, the screen. A row says when the work began, since nobody saw when it stopped. A moved folder gets the
  command that moves it back, because Claude Code finds the conversation only in the first place. "Cannot tell" is never
  worded as gone. What was taken off the list is forgotten as the screen is left, or it would be back after a restart.
- 2026-12-25: Work is in every build and has the rail's name; the build variable is out. After a restart nothing on this
  computer tells whether a conversation began, so the row says what Continue does either way. Git lists a folder moved by hand
  as it lists a deleted one, so its words hold for both. The first screen counts the tasks when no folder is open.
- 2026-12-25: slice 3 was built twice at the same time, and one build remains: a file per work in `started-work/`, not the one
  `started-work.json` of the first build, which no release wrote. From the first build stay a line without a conversation,
  the commit read from Git's history, a name the disk refuses, and no Continue while Claude Code runs in the folder elsewhere.
- 2026-12-25: the read behind the right pane is built, without a screen (`src-tauri/crates/task-changes`). A branch that took in
  more of the main branch counts from the newest commit of main it has, so main's changes are never the task's. A task in
  the middle of a rebase, a merge or a bisect answers so in place of counts. Two tasks overlap on a concept that cites the files
  of both or on one path; `pane.folderOf` and a folder's name are no overlap. A file under a Git filter, such as Git LFS, is
  named without line counts, because counting them would start the filter.
- 2026-12-25: the owner chose one of three drawn directions: list, agent and result, with both side panels foldable. These
  drawing rules are replaced. The terminal stands on the app's darkest ground and the panels one step above it, not the
  reverse. The dot table by code, tests and docs becomes lines added and removed with a bar. The "Asked" lines leave, as the
  task's name says them. A part wears no colour of the map, and a task none of its own. `pane.open` over the terminal in a
  narrow window becomes one panel in the other's place. A waiting row shows its whole command and is itself the button, so
  **Answer in its terminal** and **See commits** leave it. Plain terminals moved from tabs over the agent to the result panel.
  Counting, the order held while a folder is read, largest first, and files as plain text until slice 4b stand.
- 2026-12-25: the changed files are on the screen. Work asks when it opens, a task is chosen, an agent's state changes, the
  window returns, and a file of a task's folder changes, then at most 5 seconds after the last answer. "Just now" is the newest
  file for one minute, not always. A pane that grew past 16 files stays folded until its task is chosen again.
- 2026-12-25: a review of that read on real worktrees changed it. It writes nothing, Git's index neither. A file under a filter
  is left out unless Git's own records show it changed, and the total then says at least. A worktree someone locked is
  read. What counts as main's now also comes from the task's merges and from its branch's reflog, so another task that lands
  by a fast-forward leaves no files with this one. Without that reflog the read shows too little rather than another's work,
  and a task that main fast-forwarded to shows nothing. Counting a new file's lines means that Atlas opens it. The former
  row of the fourteenth exception already allowed changed paths with line counts and hashes, so this widens nothing; the
  owner was not asked about it in these words.
- 2026-12-25: that read and the list ask one function where a work's folder stands. The changes of a folder Git lists elsewhere
  are read there, and one of which nothing can be told is unreadable to the read, never gone.
- 2026-12-25: what main added to Work stands in the three regions. A row of an earlier run says Stopped, as drawn, not when it
  began; its stage keeps the sentence, branch and folder it had, quietly under Continue. A terminal Claude Code left, in which a
  program may still run, stands first among the right panel's. End moved into the menu at the name, which stays beside the field.
- 2026-12-25: that read counts from the newest commits main has that were not made in the task's worktree, as the log of its
  `HEAD` tells. This replaces the three ways above. A task keeps its files when main is fast-forwarded to it, and an amend, a
  reset, a rebase of its own commits and a renamed branch hide none. Main's commits that a rebase copied stay main's. Where Git does not tell the task's landed work from the
  work of others, the total says at least.
- 2026-12-25: a walk in the installed app and a fresh designer's review. A long command's row shows the agent's own note; an
  overlap says the fact, then the other task's name alone; `Opened again` became Idle with a mark of its own; a task has one
  name before and after a restart. `finished` follows the last answer, not the last command. A row says when a running
  agent's folder is gone. New pressed right after Enter wins over the start on its way, whose words come back if it is refused.
  Still open: a count on Needs you while the person is on another screen needs the session list read there, which `37ad7ca2`
  and `f251fdf5` leave out, so it becomes a slice with a record of its own.
- 2026-12-25: an agent that stands in another folder and only runs commands in a task's is a visitor: the task's row, stage
  and Continue stay as they were, and the list does not show it at the task's branch.
- 2026-12-25: slice 4b is answered by `d1512910`: Work may show one changed file, view only, and its read `started_work_file` is
  built. It has a reader of its own (`src-tauri/crates/changed-file/`) with the Git screen's rule for secret text, since that
  screen compares with the last commit and a task counts from where it began.
- 2026-12-25: Work and its terminals run on Linux too. A row there says only that the agent runs, since Claude Code's list is
  read inside macOS's sandbox alone.
- 2026-12-26: what came of a task is read, kept and told below the page ("What came of a task"). The line per started work holds
  one thing more than was approved on 2026-12-24, the end; the owner allowed it on 2026-12-26, masked, at most 2,000 characters, on this computer alone.
- 2026-12-26: an independent security review of what came of a task was mended. The mask is a window behind a secret's name in place
  of one shape after another. Of 169 written forms of a secret 111 were kept readable before and none after, while one form more, a name with a space after each letter, still shows; of 269 sentences
  of this repository none was changed before and two are now. The forms were written by whoever wrote the mask: of those
  written before it was run on them, 8 in 104 still showed at the first try, so the next unknown form may show too.
- 2026-12-26: what came of a task is on the screen, from the designer's value sheet. The page asks for the ends as Work opens, as
  the tasks on the list change, and as the stream of the tasks' agents tells another state, with no clock of its own. An end is read
  once its block stood for a second in the window in front, not when its row is chosen, because the panel may be folded. A file named by
  its last name alone can be pressed where one changed path ends in it.
- 2026-12-27: an end leaves no shell behind. A startup file with `trap '' HUP` had the fixed line live through the close of
  its terminal: once an agent left that took longer than the two seconds of an end, the line started the person's shell, which
  waited for the closed terminal for good. The line now takes such a `trap` back, for itself and the agent, and ends where
  the terminal is closed already; the person's own shell reads their file again. A process that was signalled between its fork
  and its `exec` is signalled again as the program it became.
- 2026-12-27: the fixed place and starting point are now only the default. A person can keep another starting point, a branch
  prefix and a folder for each project: `docs/specs/2026-12-27-settings-that-follow-the-person.md`,
  slice 1. "Copies and installs nothing" stands.
- 2026-12-27: the chooser of slice 3b is Settings › Terminal, not a panel beside the terminal:
  `docs/specs/2026-12-27-settings-that-follow-the-person.md`, slice 2. The panels around a terminal keep one grey in every
  theme.
- 2026-12-28: a start with no `claude` in the person's shell makes nothing. It made the folder and the branch, and the
  terminal then said "command not found". The shell is asked before anything is made, and only where this run of Atlas
  does not know the program already.
- 2026-12-28: the owner used Work in 2.18.0 and found the way about it wrong: a press on the computer's line left the list,
  and only the grey page name led back. The list now never leaves. Worktrees and this computer are rows at its foot and open
  beside it; the toolbar with its tabs, figures and waiting pill is gone, since the list says who waits. The folded sessions
  of other terminals are always in sight, because on the owner's computer they are all there is: no task had been
  started in Atlas and four or more sessions ran beside it. The box for a new task shows what those sessions left not
  committed, and choosing another folder moved there from the title bar.
- 2026-12-28: the owner asked for a worktree in one easy step, called a worktree and not a new task. A start may now go on with a
  branch that is there, here or on origin alone, and in the worktree it already has where no task works; and it may open a
  terminal alone, with no agent. A branch open in the project's own checkout or in the open folder is refused, and one a task has
  leads to that task. A new branch is still the default, and a pull request, an issue or several at once still wait.
- 2026-12-29: the owner opened Work and could not tell that it is a terminal, and chose direction B (`664982e2`), of which
  this is the first slice. With no task chosen Work is a shell in the project's own folder, in place of the form. The title bar
  has a row of tabs with `+`, for the folder and for a task alike, so a task's plain terminals left the result
  panel, which is always the narrow one. The form's list of worktrees that are there went, as the window's own list has the same
  branches. An agent started in the project's folder is a program in a terminal and no task. Not in this slice: the new
  list, two panes side by side, sessions of other apps as tabs, source code and the browser.
- 2026-12-29: the owner asked for settings of each worktree and chose the card beside its row (`61d34f31`). A press now
  clears one task's folder away and another brings it back, which ends "a folder removed on a press" among what Work never does.
  What is uncommitted is held in Git under a ref of Atlas's own. Not in this slice: clearing away by itself, a switch for it,
  "keep this one", opening the folder in an editor, and worktrees that belong to no task.
- 2027-01-02: the owner means to move from another tool and listed what stands in the way. After a restart one press now goes
  on with every task whose agent was open as Atlas closed; before, each was one press and one wait. Rust keeps on the
  task's line that its agent is open, and tells work cut off from rest by whether the newest turn has an end. **Continue here** now
  also takes a worktree on no branch, which gets one, and the project's own folder, which gets a terminal
  and no task. Not in this slice: going on without a press, and Codex.
- 2027-01-02: agents go on while Atlas is closed (`fbaf429f`), which ends "Quit ends every agent". A quit with agents at work
  asks whether they keep working or stop, an update never asks, and a program of Atlas's own holds their terminals until the
  next start. A page then tells what each did, whoever waits for the person first. Criterion 4 holds for an agent that was
  stopped or cut off by a crash. Not in this slice: Windows, a crash or a forced quit of Atlas, panels' conversations, and a
  notice while Atlas is closed.
