---
title: "Settings: a choice is kept where it is made, obeyed everywhere, and found in one place"
doc_type: spec
status: draft
area: desktop
date: 2026-12-27
decisions: []
---

# Settings: a choice is kept where it is made, obeyed everywhere, and found in one place

## Decision

**Build, in six slices and one early removal.** Settings goes from 43 changeable values to 71. The number is not the point: today Atlas forgets what a person corrects. Three rules hold for every value:

1. **Kept where it is met.** The person corrects a thing in the terminal or in the New task box, and one press there keeps it for next time.
2. **Obeyed with no page open.** Rust keeps the value in a file and reads it as it acts.
3. **Found in Settings.** Every kept value stands there, marked when changed, and can be changed or put back. When Atlas acts alone, what it says it did names the setting that allowed it, and pressing that name opens the setting.

| Asked for | Where it went |
|---|---|
| Far richer settings; the owner pointed at [Orca's settings guide](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/settings.mdx), public, read 2026-12-27; nothing is copied from it | 25 new values, and 9 that lie on other screens |
| Remove what became useless | 6 rows fewer, a slice of its own |
| Terminal and New task first | slices 1 and 2, drawn first |

**Where this departs from what the owner approved.** They approved 27 new values, 10 gathered ones and 6 removals, 73 in all.

- **Minimum contrast is out.** It is a floor that keeps text readable (4.5 today), and a setting could only lower it or change every program's colors.
- **Five of the ten terminal values wait under More** until the first four are judged: line spacing, cursor shape, blinking, scrollback, shell.
- **The commands come last in slice 1,** off until a person types one, in a pull request of their own with a security review.
- **The counts moved.** 43 values today, not 42. Chat width is gathered, not new, because dragging the panel already keeps it. Harness Improve's switch and how long it keeps are in Settings already. So 25 are new and 9 gathered: 43 − 6 + 25 + 9 = **71**.

## Person and moment

A developer who hands changes to Claude Code or Codex, starting their tenth task this week. Atlas should be remembered for this: *I told it once.*

- *Episode* (2026-12-08, record `82532d7f`): the owner said Settings holds too much that nobody needs, while comparable apps offer a rich panel. Today's request is the same complaint 19 days later. That round moved rows between panes and took none out; this one takes out and adds.
- *Episode* (counted 2026-12-27 in the owner's own sessions, totals only): in 182 worktrees with ten or more commands, 124 needed an install, a link or a copy, 70 of them within the first 20 commands. Almost all are of this repository, and agents typed the commands, not the person.
- *Belief*: that a person retypes a branch prefix and a text size. The code forgets both; nobody was seen doing it. *Against it*: the installed app holds no kept value for expanding, the walked path, icons, map speed or text size, and its list of tasks is empty.

No policy brief was read; `pnpm decisions:find` stands in for it.

## Today

Read at `30c9f8db61`.

- New task fixes the place, `<repository>-worktrees` (`src-tauri/crates/started-work/src/project.rs:189`), and the starting point (`:258`). The branch can be typed, for one task. The box says what the new folder lacks: `.env`, `node_modules` (`workStatus.startWork.missingWhat`).
- ⌘+ and ⌘− change one terminal; the next opens at 14 again (`src/features/terminal/model/open-terminal.ts:195`, `screen/look.ts`). One theme ships.
- Preferences are in the page's localStorage. With the window closed Rust knows only what the page last told it (`src/app/router/tauri-quit.ts`), or a copy in a file (`session-reading/src/agent_sessions/list_choice.rs`). Text written there may also miss the disk when Atlas quits (`docs/ARCHITECTURE.md:903`).
- A rule kept by Rust per repository exists already: `build-output-clearing/src/build_output/rule.rs`. Its shape is the model for slice 1.

## The settings: 71

"This computer" is one value for all projects. "Project" is one value per repository, known by the real path of what its worktrees share. Read by: **P** the page, **R** Rust, also with no page open.

**Kept from today: 37.** Panes named as in the drawing; a value not named moves nowhere.

| Pane | Values, with the default | Scope | Read by |
|---|---|---|---|
| General, 6 | language (the system's), folder at launch (several), closing the window (stays), open at login (off), view mode (developer), text size (default) | This computer | P; closing and login R |
| Map, 6 | view (flat), Hex relief (off), background (dots), pan and zoom speed (1×), concept list (open) | This computer | P |
| Map, 1 | the path you walked: on or off (on), in place of two rows | This computer | P |
| Notifications, 8 | work in progress, the bell and its kinds; waiting, finished, failed, system notice, Dock (all on) | This computer | P; from slice 3 R |
| Chat and agents, 4 | ask before every write (off), wiki pages (saved without asking), tool and model of a new chat (automatic) | This computer | P |
| Chat and agents, 1 | which model writes the wiki (the agent); **the Wiki pane goes** | This computer | P |
| Privacy, 5 | what Work reads: session status, names, steps, file activity, load (all on); **today's Work pane goes** | This computer | P; session status R |
| Keeping and clearing, 3 | search index (on), Harness Improve (on or off), how long it keeps; from Privacy in slice 5 | This computer | P; Improve R |
| Ontology folder, 1 | pause of search by meaning | Open folder | P |
| About, 1; Advanced, 1 | check for updates (on); frame meter (off) | This computer | P |

**New: 25.**

| Slice, pane | Values, with the default | Scope | Read by |
|---|---|---|---|
| 1 New task, 4 | starting point (automatic), branch prefix (none), worktree location (beside the repository), set-up commands (none) | Project | R |
| 2 Terminal, 4 | theme (Graphite; four more), font (D2Coding; JetBrains Mono, Menlo), text size (14; 9 to 28), copy on select (off) | This computer | P |
| 2 Terminal, More, 5 | line spacing (normal), cursor shape (block), blinking (off), scrollback (5,000 lines), shell (the account's) | This computer | P; shell R |
| 3 Notifications, 3 | only work longer than N minutes (off), sound (the system's), quiet hours (off) | This computer | R |
| 4 Changes, 4 | side by side or inline (inline), wrap (on), hide whitespace (off), program that opens a file (the system's) | This computer | P; program R |
| 4 Chat and agents, 2 | chat text size (as the app), key that sends (Return) | This computer | P |
| 5 Keeping and clearing, 2 | how long undo is kept (14 days), room for its copies (1 GB) | This computer | R |
| 5 General, 1 | motion: as the system, or reduced (as the system). Today's row only reports it | This computer | P |

**Gathered: 9.** Each keeps its own store; Settings shows and changes the same value by the operation its screen uses.

| Slice, pane | Values, with the default | Scope | Read by |
|---|---|---|---|
| 1 New task, 1 | ask for a report at the end (on) | This computer | P |
| 5 New task, 2 | account; Git name and email, which stay in Git's own settings | Project | R |
| 5 General, 3 | Moru: size (medium), shown (on), moves at rest (on) | This computer | P |
| 5 Keeping and clearing, 2 | how often Improve checks (6 hours); clear build output below an amount of free space (off) | This computer; project | R |
| 5 Chat and agents, 1 | chat width (as dragged) | This computer | P |

**Out: 6 rows.** Expanding on the map: control, shape and counts (3); the path you walked, two rows into one switch (1); concept icon style (1); opening the folder guide by itself (1). The default stays in each. A pane shows only when it has a row that works, so Changes and Shortcuts arrive with their slices.

### The five under More

| Value | For | Against | Goes when |
|---|---|---|---|
| Line spacing | the owner's wish for a terminal of one's own | every font already gets the same row height | nobody changes it in 14 days |
| Cursor shape, blinking | seen in every plain shell | Claude Code hides the terminal's cursor. *Observed* on its first screen (2.1.358, empty home, 12 s: hidden at once, never shown again). *Assumed* for its input line | it also hides it at the input line, and plain shells are under a tenth of terminals opened |
| Scrollback | long builds and logs | 5,000 lines cost about 6 MB each by calculation, not measured, with up to twelve terminals | 50,000 lines in twelve terminals take more than 1 GB |
| Shell | a shell for work other than the account's | the account names it; Claude's own line runs in zsh or bash only | nobody asks for it by the end of slice 4 |

## Problem and alternatives

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| As it is | nothing new to learn | the same correction every time | loses |
| All 71 rows at once in Settings | the look of richness | rows met by nobody, and a move of 43 stored values before anything is visible | loses |
| **Keep it where it is met, list it in Settings** | the correction holds the second time | a file in Rust, and one more line where a thing was changed | **chosen** |

**The belief that would sink it:** that the owner starts tasks in Atlas at all. *Probe:* the installed app's list of tasks holds **0** (2026-12-27). It opened in every build two days ago, so this warns and does not yet refute. **What would prove the whole wrong** is under Forecast.

### The check before the commands

The owner allowed it on 2026-12-27. The same small task goes to two new worktrees of this repository at one commit, one with `pnpm install` run beforehand, one without. *Costs:* two Claude Code sessions on the owner's plan, 20 minutes at most each. *The commands pass* if the prepared one reaches its first passing check a minute sooner or more, or the other stops to ask. One pair cannot tell a small gain from chance, so a near result is read beside the count above (124 of 182 worktrees), and the lead decides and says why. *Against them:* `pnpm install` in this very worktree took 3.4 seconds.

## Flow

**New task (slice 1)**

1. When the person opens the options in the box, they see the starting point, branch, folder and set-up commands this task will get.
2. When they type a branch with a `/`, such as `fix/cart-total`, `keep.prefix` offers `fix/` for every task here. When they pick another starting point or folder, or type commands, `workStatus.taskAccount.keep` offers the same. Nothing is kept without that press.
3. When they press it, `keep.done` says so, with **Undo** and **Open in Settings**. A task already made changes nothing.
4. When commands are kept, the box shows **every line of them** before Start, with **Run them for this task** ticked. Unticked, this task starts without them.
5. When they press Start, Rust makes the folder, then runs those lines in a terminal of the task, in the person's own shell, one after another, and stops at the first that fails. If the kept lines are no longer the ones shown, nothing starts and `setUp.changed` says why.
6. While they run, `setUp.running` names the command, its number and the seconds. **Start without waiting** starts Claude Code now; the commands go on.
7. When one fails, Claude Code starts all the same, as after the repository's own hook today, and `setUp.failed` stays over it with **Show output** and **Run again**.

**The terminal (slice 2)**

8. When the person presses ⌘+ or ⌘−, that terminal changes, and `sizeHere` with **Use in every terminal** stands at its edge. It takes no focus and no key, and leaves at the next key typed. Pressed, every open terminal changes and `sizeDone` offers **Undo**.
9. When they change anything in Settings › Terminal, the preview beside it and every open terminal change at once. *Put back* on the row undoes it.
10. This takes the place of the chooser in slice 3b of [Start work](2026-12-24-start-work.md): the same three choices, one place fewer. Right-click opens this pane.

## The files

Rust owns two files in the app's data folder, 0600, read each time they are used, so what the file says is what holds.

- `settings.json`: This computer. It may be copied to another computer. It never holds a command, a path, an account, a secret or a granted permission.
- `project-settings.json`: by repository. It never leaves this computer and no screen offers to copy it.

A name a newer Atlas added is written back as found. Old preferences move only when Rust has to read them: closing, session status and notifications with slice 3. The others stay in localStorage, and `Changed` counts both. The page can ask Rust to keep commands but never to run given ones: Start names a project, and Rust runs what is kept for it. Atlas cannot tell a press from a page script here, as at Start today; the content policy is the guard.

## States

Website: none. Windows: no New task pane while tasks cannot start there.

| State | What the person sees | What they can do next |
|---|---|---|
| No project open | `newTask.noProject` | open one in Work |
| Nothing kept | the defaults, no mark | change one |
| Commands running | `setUp.running`, `setUp.next` | `setUp.startNow`, watch the output, End |
| A command failed | `setUp.failed` | `setUp.output`, `setUp.again`, go on with Claude Code |
| Atlas quit while they ran | `setUp.unfinished` | `setUp.again`, Continue |
| Kept branch gone; kept folder gone | `keep.baseGone`, before Start; `keep.placeGone`, and the text stays | start from the one named, or pick another |
| File damaged; not saved; font missing | `kept.unreadable`, and no command runs; `kept.notSaved`; `terminal.fontMissing` | `kept.showFile`, or *Put back* to begin it anew; try again; pick another |
| Largest case | 20 set-up lines: ten show, the rest scroll inside the field; the count stands beside it | read all before Start |

## Copy

Exact words are in `messages/{en,ko}/workStatus.json` and `settingsGathered.json`; Japanese and Chinese are drafts. The pictures follow them. Names already there are used again: `workStatus.startWork.look` (theme, font, size) and `taskAccount.keep`. The pane is called what the button is called, New task (`startWork.new`). `look` keys that slice 2 does not read are removed with it.

| Moment | Keys | English |
|---|---|---|
| ⌘+ in a terminal | `terminal.sizeHere`, `sizeEverywhere`, `sizeDone` | {size} px in this terminal only · Use in every terminal · Every terminal is {size} px now. |
| Box, before Start | `setUp.name`, `placeholder`, `where`, `runNow` | Set-up commands · For example: pnpm install · In the new folder, one after another, before Claude Code starts · Run them for this task |
| Box, keeping | `keep.prefix`, `done`, `undo`, `open` | Keep {prefix} for {project} · New tasks in {project} will keep using {what}. · Undo · Open in Settings |
| Running | `setUp.running`, `next`, `startNow` | Running {command} ({at} of {total})… {seconds}s · Claude Code starts when they are done. · Start without waiting |
| Failed | `setUp.failed`, `output`, `again` | Set-up stopped at {command}. Claude Code started anyway. · Show output · Run again |
| Refused | `setUp.changed`, `keep.baseGone`, `keep.placeGone` | in the catalogue |
| Settings, both panes | `settingsGathered.newTask.*`, `settingsGathered.terminal.*` | Starting point · Branch prefix · Worktree location · Copy on select · Line spacing · Cursor shape · Cursor blinking · Scrollback · Shell, with their values and notes |

## Mistakes and edge cases

- **A wrong command kept:** it runs in the new folder, never in the original one, and only after it was shown. Undo or *Put back* takes it away.
- **A repository that suggests commands:** Atlas reads none, from no file, and an agent's request to keep one is no press. A pasted text counts as typed.
- **`.env`:** Atlas does not copy or open it. A person's own `cp "$ATLAS_PROJECT/.env" .` does, as in their terminal.
- **Two projects with the same location:** the second folder gets `-2`, as a taken name does today. A location inside another repository is refused as today.
- **Moved repository:** it starts from the defaults; what was kept stays under the old path. **Two edits at once:** the last press holds, and a file is replaced whole. **Offline:** nothing changes.

## Slices and their criteria

All checks are `new`. Each slice lands alone.

| Slice | Given, when, then |
|---|---|
| **R** Removals | (1) Given stored values other than the defaults for all six, when Atlas opens, then the map draws as with an empty store and the old keys are gone. (2) When "expand" or "icon style" is searched in Settings, then no row and no empty heading shows. (3) A domain with 60 children, opened press by press, has no two marks of its children overlapping; if it has, `disc` stays in the code for that size and this row does not land |
| **1** Files and New task | (1) Given prefix `fix/`, base `develop` and another folder kept for project A, when a task starts in A and one in B, then only A's stands on `fix/…`, at `develop`, there. (2) After Atlas is killed right after `keep.done`, the next run has the value. (3) Given a damaged `project-settings.json`, Start uses the defaults, runs no command, and the file is byte for byte the same |
| **1, commands** (last, on their own) | (4) Given three lines of which the second exits 1, then the third never ran, the output shows both, and Claude Code got the first message once. (5) Given commands in every likely file of a repository (`package.json`, `.atlas`, a hook's text), Start runs none of them; given lines changed in Settings after the box showed them, nothing starts; and none stands in `settings.json` |
| **2** Terminal | (1) When ⌘+ is pressed twice and the offer is taken, then every open terminal and the next one stand at 16, also after a restart; not taken, the next opens at 14. (2) With a half-typed Korean syllable and a program printing, a change of theme, font or size loses no byte and sends none. (3) With copy on select off, selecting leaves the clipboard as it was. (4) Each of the five themes passes `terminal-colours.contract.test.ts` |
| **3** Notifications | (1) With the window closed and "longer than 5 minutes", work of 4 minutes gives no notice and one of 6 gives one. (2) A wait for an answer is told at once, whatever its length. (3) The notice's setting opens at its own row. Sound and quiet hours are built only if the person cannot get them from the system's notification settings and Focus, which hold both today |
| **4** Changes and chat | (1) The same file shows the same added and removed lines side by side and inline. (2) With whitespace hidden, a file with only such changes says so and is still counted. (3) Return that finishes a syllable never sends, with either key |
| **5** Gathering | (1) Each of the 9 changed in Settings shows on its own screen, and the other way round. (2) After build output was cleared alone, the note names its rule and one press opens that row. (3) A shorter undo time says how many turns will go before it takes any |
| **6** Shortcuts | its own spec: what a clash does, and what the terminal keeps |

## Rules and records to change

None is written yet. A record is written with the slice that needs it.

| What | Change | Slice |
|---|---|---|
| `docs/DECISIONS.md`, 2026-08-01 (expanding) and 2026-08-02 (`disc` stays as the way back) | overturned: bar, fan and today's counts are the only form. The danger was 40 children in a domain; the largest here has 34 | R |
| `docs/DECISIONS.md`, 2026-07-29 (footprint customisation) | overturned in part: on or off | R |
| `82532d7f` (the list of panes; folder guidance in Advanced) | overturned: the list above. Its grouping by where a value lives stays | R, then each slice |
| `.claude/rules/local-first.md`, `.claude/rules/surfaces.md` and `docs/ARCHITECTURE.md`: preferences are in localStorage | "Rust's two settings files hold what it obeys; other preferences are in localStorage". Promise 3 adds, per repository, the set-up commands the person typed | 1 |
| Exception `hosted-agent-terminal`, with a record | *Run*: the kept lines. *Where*: a location the person picked. *Passed to the shell*: `ATLAS_PROJECT`. *Kept*: the four values | 1 |
| [Start work](2026-12-24-start-work.md), slice 3b, "Copies and installs nothing" and the fixed place | a line in its Revisions, pointing here | 1, 2 |
| `634c89c3` (terminal settings are in Settings, no gear on the screen) | cited, holds again | 2 |
| `7367e8e8` (the build output rule is picked in Resources) | narrowed: also in Settings | 5 |

## Out of scope

- **SSH, remote, browser, voice, plugins:** Atlas has no such feature. **Keeping the Mac awake:** dropped in [Away and back](2026-12-27-away-and-back.md).
- **Commands from a file in the repository:** opening someone's project would run their code.
- **Any other font, a light theme:** reasons in Start work. **Watching the file for edits by hand:** it is read at use; nobody asked for more.
- **Moving every old preference at once:** the person would see nothing for it.

## Risks

- **A longer list nobody opens.** So a value starts where it is needed, and the count under Forecast is put before the owner.
- **The terminal turns into a page of switches,** which the owner warned of on 2026-12-24. So four stand first and five are folded.
- **Set-up makes every start slower.** So Start without waiting is always there, and no command runs until a person has typed one.

## Forecast

45% that this holds: 14 days after a release with slices 1 and 2, on the owner's Mac, at least three values are kept, and one of them was kept outside Settings. The lead reads the two files on that day, with the owner's yes. **At none or one kept value the whole is wrong:** a rich Settings was a wish for how Atlas looks, not for what it does. The owner, who asked for the rich one, then decides whether slices 3 to 6 go on; nothing waits for the count unless they say so.

## Later

A prefix or location for every project, once the same value is kept in a third one. Then `settings.json` copied out and in, once somebody has Atlas on two computers.

## Guesses

- The lines run in the shell plain terminals use, so what `.zshrc` sets is there. *Assumption*: a login shell alone would lack it for many.
- A task goes on with the values it started with. The prefix goes before a name Atlas makes, never before one the person typed.
- "Longer than N minutes" counts from the last message sent to the agent.

## Revisions

- 2026-12-27: first draft.
- 2026-12-27: the owner left the open choices to the lead. The trial before the commands runs, with the owner's yes. Four of the five themes keep their lighter grounds (Graphite stays as today), and the words follow the pictures.
