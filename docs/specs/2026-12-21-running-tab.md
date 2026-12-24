---
title: "Running: see what every agent is doing, and manage it, its worktrees and this computer"
doc_type: spec
status: draft
area: agents
date: 2026-12-21
decisions: []
---

# Running: see what every agent is doing, and manage it, its worktrees and this computer

**In one minute.** Running (`/work-status`) answers first: does an agent need me, and what is each one
doing this minute, in its own words (`cargo test -p confined-files`, 2 min). A count line in the title bar
(agents, subagents, worktrees), one list grouped by what needs the person, every row on one shared clock of
the last 15 minutes, and a This computer panel under it with every job and the worktree list. An agent Atlas
started that asks permission is answered on its row, **Allow once** or **Deny**; an agent started elsewhere is
shown with where to answer it. Atlas is an AI development environment (the owner; an internal word, never
shown, `4ec978df`).

Evidence marks: **owner** (their words), **Mac** (counted here), **S1 to S49** (the research of
2026-12-21, "What people need while several coding agents run", which the lead files under
`docs/research/`; its links are not yet citation-checked), **ours** (judgement), **picture C/D** (the
designer's pictures of 2026-12-21 from this Mac's data, attached to the pull request, not committed).

## Problem definition

A developer has several Claude Code or Codex agents at work on one Mac and is doing something else.
What the screen must answer depends on how long they look:

| Look | Questions, in order |
|---|---|
| **Glance**, a second, no reading | 1. Does anything need me? (S1, S3, S24) 2. Is anything failed or stuck? (S2, S9, S26) 3. Is work going on, and in how many places? (owner) 4. Is the computer short of anything? Only when it is. (owner) |
| **Read**, a few seconds | 5. What exactly is asked, and what does my yes do? 6. What is each agent doing now, and for how long? (owner; S19, S20) 7. What finished that I have not looked at, and what did it change? (S2, S5) 8. Which ports are held, how many worktrees, what is the long job? (owner) |
| **Lean in**, one agent | 9. Is it going the right way? 10. Which files did it change, and where is that on the map? 11. What is each subagent doing? 12. What does it use? |
| **Manage** | 13. What does every worktree hold, and what can go? (owner; Mac: about 158 GB of build folders) 14. What uses this computer, and what can I give back? (owner) |

It should make Atlas remembered for one thing: you need no terminal to know what an agent is doing.

## Person and moment

- **The first screenshot** (owner, 2026-12-21, 3444 x 2150 px): one session drawn as two cards, cards
  almost empty, "Room to spare" beside 17.8 of 18 cores in use, a blank hour trace, half the window empty.
- **The owner since, the same day**: manage CPU, memory and ports here and see them; see and manage every
  agent and every worktree; show long builds and tests by language; do not abstract facts away; the first
  sketch is dizzying and nothing in it is told apart; let me perceive that work is going on. On answering,
  the owner told the lead to use judgement; the lead ruled: answer Atlas's own agents in place, never an
  outside one.
- **Counted on this Mac**, times and counts only. Since 2026-12-07 the owner typed into one session in the
  median hour, never more than two. When a subagent starts, 5 are at work at the median, 14 at the 90th
  percentile, 18 at most. From an agent's last record to the owner's next message: 1.5 minutes at the
  median. One of three Claude Code sessions running was in another repository and was not shown.
- **Elsewhere**: eight of 14 people interviewed usually ran three agents (S1); one lead with workers is
  also described (S9). The design must hold both.

## Today

- Rooms per worktree with a By folder / By session switch (`src/views/work-status/ui/WorkStatusPage.tsx`);
  worktrees without an agent fold into one line.
- **Read and drawn nowhere**: each session's model, its subagents, tool uses per 20 seconds
  (`src/shared/lib/work-status/tauri-work-status.ts:89-98`).
- Per worktree: up to 60 uncommitted file names, 20 commits, ahead, merged, lock (the same file); not
  "behind", not the names of files already committed on the branch.
- Which concepts cite a path is answered in Rust
  (`src-tauri/crates/folder-answers/src/evidence/file_concepts.rs`).
- Load every 5 s while the page shows: cores and memory per session and worktree by program kind, and the
  Mac's totals (`src-tauri/src/work_status/load/attribute.rs`). Agents in other repositories are found and
  dropped (`src-tauri/src/work_status/agent_sessions.rs`).
- Harness > Conflicts reads which branches conflict; Clean up merged and Put back are built.
- **Decided, not built**: a session's newest step (`80f8a6cb`, the live line); ports, stopping one dev
  server and stopping leftovers (`80f8a6cb`, `ed30a160`; rules in
  [the controls spec](2026-11-27-workshop-control-tower-controls.md) and the ninth exception); an hour of
  load figures in page memory (`80f8a6cb`); Claude Code in a terminal Atlas holds
  (`.claude/rules/surface-exceptions-workshop.md:99`, `d3de3e43`).
- **Answering a permission request.** Running knows of an Atlas conversation only by its process id in a
  worktree (`src/shared/lib/work-status/tauri-work-status.ts:41`, `src/shared/lib/work-status/work-tracks.ts:89`);
  its requests are answered on the conversation's own card. The card offers the request's `allow_once`,
  `reject_once` and `allow_always` options (`src/widgets/acp-chat-panel/ui/AcpPermissionCard.tsx:96-98`),
  puts focus on Deny unless the card belongs to a task (`:115`), and can disable Allow while a review is
  open (`:118`). The answer sent is the chosen option only when it is one of that request's options, else
  its `reject_once`, else cancelled (`src/features/acp-session/model/permissions/permission-answer.ts:80-87`);
  Atlas never picks `allow_always` itself (`:45-73`). Which requests reach a person: `620eb550` (an in-vault
  Markdown edit applies without a card while undo is ready; shell, outside the vault, dot paths, instruction
  files and Ask before every write still ask) and `4b41d75f` (a fix's command asks unless proven). Permission
  verdicts look the folder up by session ID, never by a root the screen sends (`docs/DECISIONS.md:2498`).
  Needs input lists Atlas agent asks and decides nothing itself (`5439c250`).
- An outside session waiting today reads "Answer it in the terminal or app where that session runs"
  (`messages/en/workStatus.json:237`).

**What agents here really do** (Mac; 50,980 recorded steps since 2026-12-14): 89 % are shell commands. 53 %
of commands begin with `cd`; in 52 % the real command starts after more than 60 characters. 10 % of finished
commands took 30 seconds or more, and 49 % of those can be named test, build or lint from their text. Of
9,543 test commands 115 were marked failed, since a pipe hides the exit code.

## Patterns that already worked

| Pattern | Mechanism, why it worked | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| [Agent view in Claude Code](https://code.claude.com/docs/en/agent-view) (read 2026-12-21) | Rows grouped by state, those needing input high | One tool; subagents get no row (S17) | Groups by need | Subagents, Codex, worktrees and the machine on one screen |
| Two agent tools that hid file names and commands behind counts (S19, S20) | Calm output | 186 and 83 reactions; both gave the facts back | The lesson: the real words | The same line in a list of many |
| A status board tried with 16 developers (S1) | Noticing rose from 3.63 to 6.19 of 7 | 9 of 16 found results no easier to verify | State and question on one board | The command and what a yes does, beside the buttons |
| [Activity Monitor](https://support.apple.com/guide/activity-monitor/quit-a-process-actmntr1002/mac) (read 2026-12-21) | Asks a program to quit when it is safe | A flat list of processes, none tied to work | Ask, never force | Each job names the agent that holds it |

**To beat**: turning from window to window (S1), which is free. Atlas wins only if the row says enough.

## Problem and alternatives

The cause is the unit: a worktree is a place, while the person thinks of an agent and what it is doing.

| Option | Verdict |
|---|---|
| Rooms, renamed | lost: answers none of 1 to 7 |
| The 2026-12-09 tower: every agent on an hour axis, three spaces | lost: too much at once. Kept: its subjects, figures against capacity, two stops, live line, a shared time axis |
| A board of four state columns | lost: at 1040 px a real command does not fit a quarter of the width |
| One row per session led by the concept (this spec's first draft) | lost: hid the command (owner; S19, S20) and the subagents (Mac) |
| A head of three cells, a list, one opened subject beside it (the previous draft) | lost in pictures C and D: the cells repeated the list, and the side subject left the list too narrow for commands |
| **Counts in the title bar, one list on a shared 15-minute clock, a This computer panel** | chosen (picture D) |

For answering, three ways were compared: **leave Running for the conversation** (the status quo: two presses
and a screen change for a yes the row can already show); **answer every agent from Running** (an outside
terminal is not Atlas's to type into, and a keystroke into it could land in the wrong prompt); **answer only
Atlas's own conversations, through their own `allow_once`/`reject_once` path** (chosen: no new authority,
one press, the row shows all the card would).

**Departures, each with the check that would prove it wrong**

- **Subagents above five are not all in the list** (from the owner's "every agent"). Up to five each have a
  line; above five they fold into one line naming the longest step, and pressing it opens them all in place.
  With a median of 5 and up to 18 at once they outnumber agents and were the main noise in the rejected sketch,
  and the research folds them (S17). One that waits, failed or went quiet always has its own line. *Wrong if*
  over 14 days the owner opens most folds: the limit rises.
- **The 15-minute clock replaces the hour strip the owner took.** Pictures C and D showed one shared clock lets
  rows be compared at a glance, and an hour at 1440 px leaves under a pixel per 4 seconds. *Wrong if* the owner
  asks what an agent did before the left edge more than once a week: the opened agent's clock widens to an hour.
- **The computer keeps a constant panel** (against the research, which found no wish for a constant CPU figure
  or a list of worktrees, S10, S29); the owner asked for both. *Wrong if* in 14 days the panel's worktree list is
  opened on fewer than one visit in ten: the panel shrinks to its figures.
- **A worktree without an agent shows a count of files, not names**, though people disliked counts (S19). That was
  about what an agent reads; here the question is only whether anything is unfinished.
- **Quiet ranks above working**, though picture D drew it below. Quiet is trouble the person must see, and the
  glance reads top down.
- **The concept leads the files of the opened agent.** Our unproven idea: 42 of 141 code merges here touch a
  cited file. **Probe**, 14 days: how often Show on the map is pressed there; unused, the headings go.

## The name

**Running**, approved by the owner. All 36 English and Korean model readers opened it to see which sessions
still work; 1 of 12 did for the owner's first word, observation
([experiment](../experiments/2026-12-21-running-tile-name-test.md)). Limits: none of round 1's labels met that
round's overlap line, though Tasks did in round 3 (2 of 6); all 48 Running readers named Agents as the same
place. One of 6 English Running readers did expect to start work here. Sessions was read as current and past
sessions together. English readers looked here for CPU use only 6 of 12 times, so the tile's hint names the
computer.

## Structure

1. **The count line**, in the title bar's live-fact place: agents, subagents, worktrees, each a word and a
   number. Nothing else; the computer's level is in its panel.
2. **The shared clock.** One axis for the whole list: the last 15 minutes, linear, now at the right. A lane per
   agent and per subagent line, on the same row as its words. Work older than 15 minutes enters at the left edge
   as a lane already running; nothing is squeezed into a band. The clock advances with each read, with no motion
   in between.
3. **The list**, an empty group not drawn: **Needs you**, questions before permission prompts (93 % of prompts are
   accepted, S16); **Failed or quiet**; **Working**; **Finished, not looked at**; **Idle**. State is said once: by a
   group heading or by the word beside the name, never both.
4. **An agent's row**: its name with its state word; then **the step now as written**, with one time in the column
   before it. A command stays at least two seconds before the next replaces it. A command still running in the
   background has its own line. The name is the session's; without one, its branch.
5. **Its subagents**: up to five, one line each, its step and time. Above five, one line: the longest of N with
   that step. Longest, not newest: most steps end within seconds, so the newest would flip all day, while the
   longest stands still and is the one that may be stuck. An agent that only waits for its subagents says so in
   place of its step. A subagent that waits, failed or is quiet has its own line and lifts its lead into that group.
6. **Fixed heights.** A row has as many lines as it has things to name (name, step, subagents up to five or one
   fold, background job); a new command replaces the words of its line and never adds a line. A row changes height
   only when a subagent or background job starts or ends, and never while the pointer or focus is in the list.
7. **A waiting row** shows the question, the command, and under them the answer: **Allow once** and **Deny** with
   what a yes does beside them, for Atlas's own conversation; for an outside agent, one line saying where to answer
   it (below).
8. **Opened**: pressing an agent's name opens its detail under its row, one at a time: last 8 steps, all subagents
   with task, step and time, files under the concept that cites them, commits, background jobs, ports.
9. **This computer**, a panel under the list, always: cores and memory used of the total, red only when overloaded;
   a CPU history on the same clock, starting where Running's record starts; one row per job: program, holder
   (agent, subagent, no agent, or not known), time, cores, memory, port, and **Stop** or why it cannot be stopped.
   Heaviest first. Its last line opens the worktree list in place: branch, agent, ahead, files, last change,
   conflicts, with Clean up merged at its head (`1607f967`).

```
15 min ago        10       5      now
 ----.....==########            4 min   Release notes  Waiting for permission
                                        Push 2 commits to origin?
                                        git push -u origin fix/notes
                                        [Allow once] [Deny]  3 files not committed are not pushed
 --..-.--.-...---.--.           19 s    Move map layout to Rust  Subagents 5
   \--.--.-.--.-..--.                   cat > mod.rs
```

**Told apart by structure, not by more ink** (the picture is the designer's): group, agent, subagent and job each
have their own level; one time per line, in one column, with one meaning: how long this has been so (a finished
step shows how long it took); amber means a person is needed, red only something that failed, or a computer that is
overloaded. Quiet is a sign and words without red, since it is often wrong (Risk 2).

### When the command says nothing

Of 46,148 commands here, 79 % say what they do once the lead-in is gone; 11 % are inline scripts, 6 % loops or
blocks, 3 % write a file from a heredoc. About 60 % of those carry the agent's own short description.

1. Drop what leads in: `cd`, `export`, settings, `nice`, comments. Show the first command left. A leading `sleep`
   stays: it explains a silence.
2. A file written from a heredoc shows the program and the file: `cat > pr.md`.
3. A script, loop or block shows its program, then the agent's description in plain type: `python3` Count
   session lengths. That text needs question 1. Without it: `python3` script, 42 lines.
4. A line is cut only between whole arguments. The whole command is always in the opened agent.

## Answering a permission request

**Which agents.** Only an Atlas conversation (an ACP session Atlas hosts) is answered on Running. Claude Code or
Codex started anywhere else, and Claude Code in a terminal Atlas holds once that is built, are never answered:
Running sends no keystroke and no text to any terminal or session, and types free text into none, Atlas's own
included.

**Which requests.** Running answers in place only when its row shows everything the conversation's card would:
a command (the command is the whole request) or an access outside the folder (the path). A file write, an
ontology change, or a card whose Allow a review holds back shows the question and **Open there**, which opens the
conversation on that card. A request without an `allow_once` option is never answered here.

**The same path, another surface.** **Allow once** sends that request's own `allow_once` option and **Deny** its
`reject_once`, through the conversation's existing answer (`permission-answer.ts:80-87`), addressed by session and
request; the folder check stays the session's (`docs/DECISIONS.md:2498`). So a request answered in its
conversation first, ended, or replaced makes Running's press send nothing: the row says it was already answered.
Running never offers `allow_always`, a mode change, or one press for several requests. Focus lands on Deny, as on
the card (`AcpPermissionCard.tsx:115`). The conversation's transcript shows the same answered line it shows today.

**What a yes does**, beside the buttons, only from facts Atlas has read about that worktree; never guessed. Slice
1 knows one command: `git push` asks "Push N commits to origin?" (commits not on any remote: a new small read) and
says how many files not committed are not pushed (read today), when any. Every other command uses the card's own
title, "It wants to run a command", and no consequence line.

**An outside agent waiting** shows the same question and command when its step is known (`80f8a6cb`), and one line:
answer in Claude Code in that terminal program, with the folder. The terminal program is the session's parent, a
fact `ed30a160` already reads for programs left behind. Slice 1 offers **Open there** only for places inside Atlas;
an outside terminal is not brought forward, since Atlas cannot land on its tab (Later).

**What this changes, one way**: a person can now approve an agent's command from a second screen. What may be
approved there is narrower than on the card (one request, `allow_once` only, commands and outside accesses only),
and from nowhere else: not Needs input (`5439c250` stands), not a shortcut from another screen, not an outside agent.

## Working right now

**Each lane on the clock marks only facts.** So a person sees both that work goes on and when the last sign was. A
mark is drawn where, at that moment:

- a step began or ended, by the agent or one of its subagents;
- a program its running step started used at least 0.1 core (assumed; slice 1 measures the line);
- a file changed in a folder this agent alone holds.

A wait for a person is an amber bar from when it began.

| State | The fact that makes it so | Shown |
|---|---|---|
| **Active** | a mark in the last 60 s | marks at the right end; the time counts seconds |
| **No new sign** | none for 60 s to 10 min | an empty right end; whole minutes; `row.noStep`, or `row.noCpu` beside a running step |
| **Quiet** | none for 10 min, or a running step's programs all gone for 2 min | moves to Failed or quiet, in words, no alarm |

- **A long build is seen by its CPU.** It writes no record while it runs.
- **A hung agent cannot pass.** The agent program's own CPU never counts, since a spinner can turn while it hangs;
  nor does a program from before the step, such as a dev server. Seconds count only while active.
- **What the lane gets wrong, and what answers it.** A wait (`sleep 200`, waiting for CI) is empty though healthy:
  the command and "no CPU for 3 min" say why, and no word says stuck. A retry loop is marked though it goes nowhere:
  the lane shows activity, not progress, so a failed step is marked on the row. One hung subagent among thirteen
  busy ones leaves the lead marked: it gets its own line. A person editing in the same folder marks it: accepted.
- **A subagent in its lead's folder** has no process of its own. Its step is matched to the programs that started
  within 2 seconds of it; slice 1 has to prove that. Unmatched, only its records count, and an open step whose
  lead's programs are busy reads "no new sign", never quiet.
- **A background job** keeps its agent in Working while its programs live.
- **Why 60 seconds**: of 45,284 thinking spells here, 0.8 % were longer. **Why 10 minutes**: Risk 2.

| Source | Read | The screen lags at most | Cost |
|---|---|---|---|
| Records: a step and the time of its result | every 5 s with the load sample; today every 10 s, with the session list | 6 s | the last 256 KiB of 20 files read in 0.6 ms here, from cache; later reads take only what was added |
| CPU of a step's programs | every 5 s, as today | 6 s; the first figure needs two samples | the whole sample stays under 1 % of one core (`635500f0`) |
| Session list: waiting, busy, idle | every 10 s, and 1 s after a session starts or ends | 11 s | starts one Claude Code run each time; not measured, slice 1 measures it |
| An Atlas conversation's request | when it arrives; already in the app | none | none |
| File changes | the system's notices, as today | 1 s | only in a folder one agent holds |

Hidden, nothing is read, counted or moved. On return everything shown is dim with its age until the first read
ends; record times fill the lanes at once, and stretches whose CPU nobody read are drawn as unknown, not empty. The
CPU history has a gap there.

## The information audit

A **Row** fact must answer a question of Glance or Read, named here; the rest wait in the opened agent.
**Row**: seen without a press. **Opened**: seen when its agent is opened. **Panel**: in This computer. **Out**: not
shown. **Now**: on the page or in Rust today. **Approved**: decided, not built. **Yes?**: needs the owner.

| Fact | Where | The question it answers, or why not | Source |
|---|---|---|---|
| **Each agent and subagent** | | | |
| Session name; its branch when it has none | Row | *which one?* | Now; the name has its own switch |
| Tool and number | Opened; Row when two tools run | reference | Now |
| State | Row, said once: by its group's heading or the word beside the name | *does it need me?* | Now for Claude Code; Codex only seen running |
| What it asks: the command | Row | *what would my yes do?* | Approved, `80f8a6cb`; an Atlas conversation's request Now |
| What it asks, as a question | Row | *what must I decide?* (S1, S16) | from the command for `git push`, else the card's title; a question tool's text **Yes?** |
| What a yes does | Row, beside the buttons, Atlas conversations only | *what would my yes do?* | files not committed Now; commits not on a remote, new read, small |
| Where to answer an outside agent: terminal program and folder | Row | *where do I go?* | the parent program, as `ed30a160` reads for leftovers; extended to a live session |
| Its lane on the clock | Row | *is work going on?* (owner) | Now, from tool-use times, CPU and file changes; a step's end **Yes?** |
| **The step now: command, or tool and file** | Row | *what is it doing?* (owner; S19, S20) | Approved for a session; subagent **Yes?** |
| How long this has been so | Row, the only time | *is it stuck?* | Now for waiting and quiet; a step's end **Yes?** |
| Its newest step failed | Row | *is it going nowhere?* | **Yes?** the mark only, no text |
| Subagents: up to five each, else the number and the longest step | Row | *in how many places?* | the number Now; the step **Yes?** |
| Files it changed, by name | Row when finished: two names, then "+9"; all when Opened | *what did it change?* | Now |
| Each subagent's task | Opened | *what is each one doing?* 45 % share one type | **Yes?** `67a26c36` forbids `description` |
| The last 8 steps, with length and failed mark | Opened | *is it going the right way?* | **Yes?** the approval is one line |
| Branches; files already committed on the branch; commits; lines added and removed | Opened | the rest of the change | Now; committed names a new read, small; lines Approved for hosted sessions only |
| Concepts whose files it changes | Opened, as headings over the files | *where is this on the map?* unproven | Now, joined in Rust |
| Model; a subagent's type; process id; context in tokens | Opened | reference; context is missed when it goes (S32) | Now; context **Yes?** |
| Usage limits, cost; printed output, test counts, message text | Out | no source for an outside session; output may hold anything | never read |
| **Each job**, 30 s or more, in the background, or holding a port | | | |
| Command as written; kind (test, build, compiling, lint) when certain | Row: the step's line; Panel | *a build or a test?* (owner) | from the command or the program names, closed list |
| Holder, cores, memory, port | Panel | *which job is heavy, whose is it?* | per session Now; per job **Yes?** (measured in Rust, returned summed) |
| Stop, or why not | Panel | *what can I give back?* | dev server and leftovers Approved (`80f8a6cb`, `ed30a160`) |
| How long it usually takes | Out | needs a history on disk | not read |
| **Each worktree**, in the panel's list | | | |
| Branch; ahead, merged or no commits; files not committed, a count; last change | Panel | *what is left, is it finished, is it forgotten?* | Now |
| Conflicts; folder gone, stale lock | Panel, only if any | *will merging hurt, why can it not go?* | Now |
| Disk held by build folders | Panel, from 1 GB | *what takes room?* | **Yes?** |
| Behind; last commit; folder path | Panel, opened | reference | Now; behind is a new read, small |
| Pull request and check state | Out | another program or a sign-in reads it | not read |
| **This computer** | | | |
| Cores and memory used, of all; CPU history on the clock | Panel, always | *is it short?* (owner) | Now; the history in page memory (`80f8a6cb`) |
| Ports your agents' programs hold | Panel, from slice 3 | *is the port free?* (owner) | Approved |
| Programs no agent started: name, cores, memory, ports | Panel | an IDE's Gradle, who has 5000 | **Yes?** |
| Pressure, load averages, GPU | Panel, opened | the cause behind the level | Now |
| Fans, heat, battery, network | Out | nothing here acts on them | not read |

## Long-running work, by language

| | The session's record says | Program names say (read today) |
|---|---|---|
| Rust | `cargo test …` | `cargo`, `rustc`: compiling; `cargo-clippy` falls under other today |
| Gradle, Java | `./gradlew test` | `java`; the Gradle daemon by its folder, the build's own while it builds (`src-tauri/src/work_status/load/attribute.rs:45-46`) |
| Xcode, Swift | `xcodebuild test …` | `xcodebuild`, `clang`, `swift-frontend`, `ld`: compiling |
| Python, Node | `pytest …`, `pnpm test` | `python3`, `node` for everything |

- **An agent's work is told by its record** in every language, with no new process read. Program names add
  only which phase it is in, such as compiling, beside the command and never in its place.
- **Work no agent started** (an IDE's Gradle) has names only: "java · Gradle daemon · 14 min". It waits for
  question 7.
- **Reading command lines** would tell them apart, but the macOS call that returns a program's arguments also
  returned its environment, where tokens live (tried on one process of our own). Decided: no.
- **Unproven**: Gradle, Xcode and Codex, since none ran here while this was written.

## Flow

1. When the developer opens Running (`g w`), Atlas shows the count line, the list on the clock and the panel, and
   opens what they had open if it is still there.
2. When an Atlas conversation asks to run a command or reach outside its folder, its row moves to Needs you with the
   question, the command, what a yes does, **Allow once** and **Deny**, focus on Deny.
3. When they press **Allow once** or **Deny**, Atlas sends that request's own option, the row says
   `acpChat.permission.answered.allow` or `.reject`, and the agent leaves Needs you on the next read. When the send
   fails, the row says `acpChat.permission.answered.failed` and keeps both buttons.
4. When the request was already answered in its conversation, or ended, a press sends nothing and the row says
   `ask.answeredThere`.
5. When an Atlas conversation asks for a write or a change to review, the row shows the question and **Open there**,
   which opens the conversation on that card.
6. When an agent started outside Atlas stops for them, its row moves to Needs you with the question and command when
   known, and `ask.answerIn` naming the terminal program and folder; no button answers it, and nothing is sent to it.
7. When an agent fails, ends by itself with files not committed, or gives no sign for 10 minutes, it moves to
   Failed or quiet and says how long and what it did last. A step whose programs use CPU stays in Working, however
   long.
8. When an agent finishes, its row says which files it changed and stays under Finished, not looked at, until they
   open it or press **Seen**; then it is Idle. When a session ends, its worktree stays in the panel's list.
9. When they press a fold of subagents, all open in place; when they press an agent's name, its detail opens under
   it. When they press the panel's worktree line, every worktree opens in place.
10. When a command leads in with `cd`, or says nothing by itself, the rules above decide its line. The value of a
    setting named like a key, token, secret or password shows as dots.
11. **When evidence is missing or wrong**: no record → the row names the programs that run and no step; a step's
    end is not recorded → its time stops at the last sign; two agents share a folder → files show once, credited
    to neither; the terminal of an outside agent is not known → `ask.answerWhere` with the folder only. Atlas says
    "failed" only when marked, and never "passed".
12. A row does not change group or height while the pointer or keyboard focus is in the list; a waiting row that is
    answered keeps its place until the pointer leaves.

**Slice 3, managing the computer.** Rules, checks and log are the ninth exception's; none is new.

13. When they press **Stop** beside a dev server, or **Clean up** beside programs left behind, the question opens
    in that row with name, port and memory, and says the agent keeps running. Atlas checks it is still the same
    program, logs the act, and asks it to quit.
14. The next read says what happened: stopped, and what that program held; still running; or started again on the
    same port.

**What leaves**: the rooms, the arrange switch and its stored choice; the head of three cells; the base branch's own
commits on a session, which do not say who made them; Merged today, which Review counts; the hour of computer load,
which the CPU history on the 15-minute clock replaces.

## States

The website draws the shared app-only page for this address, so every Web cell is `Out of scope — the website
opens no repository`.

| State | Web | macOS app |
|---|---|---|
| No folder, ungranted, not a repository, Git refused or missing | Out of scope — the website opens no repository | today's stages and actions, unchanged |
| Reading | Out of scope — same | count line, empty clock and panel frame, `computer.verdict.first`; no invented figures |
| No agent running | Out of scope — same | `start.none.title`, `empty.body`; the panel with its worktree list opened |
| Nobody needs you | Out of scope — same | no empty group; the list starts with Working |
| Atlas conversation asks: a command or outside access | Out of scope — same | `ask.push` or `acpChat.permission.commandTitle` / `.title`, the command, `ask.notPushed` when known, `acpChat.permission.allowOnce`, `.reject` |
| Atlas conversation asks: a write or change to review | Out of scope — same | the card's title, `ask.reviewThere`, `ask.openThere` |
| Answering; answered; send failed; answered elsewhere first | Out of scope — same | buttons held; `acpChat.permission.answered.allow` or `.reject`; `.failed` with both buttons; `ask.answeredThere` |
| Outside agent waits: terminal known; not known; step not known | Out of scope — same | `ask.answerIn` with folder; `ask.answerWhere` with folder; `room.waitingAnswer` or `room.waitingApproval` |
| Active; no new sign; a long step without CPU | Out of scope — same | marks at the lane's right end and seconds; `row.noStep`; `row.noCpu` |
| Failed; quiet; ended with work left | Out of scope — same | `room.sessionFailed`; `row.quiet`; `row.endedWithWork` |
| Up to five subagents; six or more; one opened fold | Out of scope — same | a line each; `row.subagents` with the longest step; all lines, `row.foldClose` |
| An agent waiting only for its subagents | Out of scope — same | `row.waitsForSubagents` in place of its step |
| Step switch off, Codex, or no record | Out of scope — same | `row.programs`; files and load as usual; the lane from CPU and files alone |
| Command that says nothing and has no description | Out of scope — same | `row.script` |
| 18 subagents, 12 sessions, 40 worktrees | Out of scope — same | one fold line; the list scrolls under the count line and clock labels; the panel keeps its place |
| Back after the tab was hidden | Out of scope — same | the last facts, dim, with `age.ago`, until the first read ends; unread stretches unknown |
| Reduced motion | Out of scope — same | the same clock; no mark animates |
| No map; map of another repository; concepts not read | Out of scope — same | `onMap.noMap`, `onMap.otherRepository` or `onMap.unread` in the opened agent; files as usual |
| Computer calm; overloaded | Out of scope — same | `computer.cores`, `computer.memory`; the same in red with `computer.cause.*` |
| Panel rows per agent (slice 1); per job (after question 3) | Out of scope — same | holder `computer.holder.*`, cores, memory; `computer.keep.*` in place of Stop |
| Load off, or a failed sample | Out of scope — same | the panel says so, with no old figure; the lanes rest on records and files |
| Slice 3: asked, stopping, stopped, still running, back again, changed | Out of scope — same | `act.*` in the row, Cancel focused; `act.devServer.again`; `act.changed` with the new list |
| Linux | Out of scope — same | worktrees and agents without steps, names or load |
| Windows | Out of scope — same | worktrees only, since no process source reads agents there; the list says `noProcessSource` once and the panel says `tower.noLoadSource` |

## Copy

Namespace `workStatus` unless named. Korean is in the lead's copy file, since this document holds no Hangul; the
two buttons reuse the card's own words in both languages. Commands, file names, branches, folders and tool names
show as written and are never translated.

| Key | Where it appears | English |
|---|---|---|
| `navRail.hints.workStatus` | tile hover | Agents at work now and what each is doing, your worktrees, and this computer's load |
| `head.agents` / `.subagents` / `.worktrees` | count line | Agents {count} / Subagents {count} / Worktrees {count} |
| `clock.start` / `.mark` / `.now` | clock labels | 15 min ago / {minutes} min / now |
| `group.needsYou` / `.trouble` / `.working` / `.finished` / `.idle` | heading, or the word beside a name | Needs you / Failed or quiet / Working / Finished, not looked at / Idle |
| `ask.push` | Needs you, question | Push {count, plural, one {# commit} other {# commits}} to {remote}? |
| `ask.notPushed` | beside the buttons | {count, plural, one {# file not committed is not pushed} other {# files not committed are not pushed}} |
| `acpChat.permission.allowOnce` / `.reject` | the two buttons, reused | Allow once / Deny |
| `acpChat.permission.answered.*` | after a press, reused | as today |
| `ask.answeredThere` | a press after the conversation answered | Already answered in its conversation. Nothing was sent. |
| `ask.reviewThere` | a write or change to review | Its change shows in the conversation. Answer it there. |
| `ask.openThere` | button | Open there |
| `ask.answerIn` | outside agent | Answer in {tool} in {terminal}. Folder: {folder} |
| `ask.answerWhere` | outside agent, terminal not known | Answer where {tool} runs. Folder: {folder} |
| `row.trail` | the lane, for a screen reader | Last sign of work {age} ago |
| `row.noStep` / `row.noCpu` | in place of / after a step | No step running for {age} / no CPU for {age} |
| `row.quiet` / `row.endedWithWork` | Failed or quiet | No sign for {age}. Last: {step} / Ended {age} ago. Not committed: {files} |
| `row.changed` / `row.moreFiles` | Finished | Changed {files} / +{count} |
| `row.script` / `row.programs` / `row.stepFailed` | a step's line | script, {count, plural, one {# line} other {# lines}} / Running {programs} / failed |
| `row.subagents` | the fold line | Longest of {count} subagents |
| `row.foldClose` | an opened fold | Fold {count} subagents |
| `row.waitsForSubagents` | in place of the step | Waiting for its subagents |
| `row.subagentWaits` | a lead lifted by its subagent | Its subagent is waiting: {name} |
| `row.shares` / `row.seen` | opened / Finished | Shares its folder with {who} / Seen |
| `kind.test` / `.build` / `.compiling` / `.typecheck` / `.lint` / `.install` | end of a step's line | test / build / compiling / type check / lint / install |
| `side.steps` / `.files` / `.jobs` / `.context` | opened agent | Last steps / Files / In the background / {tokens} tokens in context |
| `onMap.open` / `.none` / `.noMap` / `.otherRepository` / `.unread` | opened agent | as in the previous draft, unchanged |
| `computer.title` / `.cores` / `.memory` / `.recorded` | panel | This computer / {used} / {total} cores / {used} / {total} GB / {age} recorded |
| `computer.holder.subagent` / `.none` / `.unknown` | panel, holder | subagent {number} / No agent / Not known who started it |
| `computer.keep.inUse` / `.agent` | panel, in place of Stop | In use by its agent / The agent itself |
| `computer.worktrees` | panel, last line | Worktrees {count} · {free} without an agent, {merged} merged |
| `worktree.conflict` / `row.notCommitted` | worktree list | Conflicts with {branch}: {files} / {count} not committed |
| `ports.title` / `.none` / `.shared` | slice 3 | Ports / No program your agents started holds a port / Port {port} is held by {first} and {second} |
| `act.devServer.again` | slice 3 | {kind} is on port {port} again. It was started again in {agent}'s session. |
| `empty.body` | no agent | Start Claude Code or Codex in a folder of {repo}. What it is doing shows here. |

Kept: `room.waiting*`, `.sessionFailed`, `age.*`, `computer.*` not listed, `cleanup.*`, `panel.commitsTitle`,
`.copyPath`, `reads.*`, `live.status`, `act.*`, `start.none.title`, `noProcessSource`, `tower.noLoadSource`. Gone: `head.agentsCount`,
`head.worktreesCount`, `head.conflict`, `computer.heaviest`, `computer.usedBy`, `group.free`, `side.hour`, `answer`,
and strings only the rooms read.

## Edge cases

- **First run**: names, states and steps take up to 11 seconds; rows show the branch first.
- **Two answers at once**: the conversation's card and Running's row answer the same request; the first sent wins,
  the other sends nothing and says so.
- **The conversation closes or the app quits while a request waits**: the row leaves on the next read.
- **Several requests from one conversation**: one at a time, the oldest; the next shows once it is answered.
- **Several joined commands** (three at the median here): the first that says something shows; all when opened.
- **Hangul** in a command, branch, folder or name: never cut inside a syllable.
- **A background command whose end is not recorded** leaves when its programs are gone.
- **Reload**: what was seen is held in memory only, so finished agents may show again once; the CPU history starts
  again.
- **A worktree removed or moved while open**: its row leaves and the next opens.
- **The Mac slept**: the time asleep does not count towards quiet, and the clock shows a gap.
- **Zero, one**: one agent fills one row and is open. **Offline**: only Clean up merged uses a network.

## Out of scope

- Answering an agent started outside Atlas, or typing into any session: Atlas does not own its terminal, and a
  keystroke could land in the wrong prompt.
- Bringing an outside terminal forward: Atlas cannot land on the right tab (Later).
- `allow_always`, mode changes, answering several requests with one press: Running narrows, never widens, the card.
- Answering from Needs input: `5439c250` keeps it a list that opens the place of decision.
- Printed output, test counts, "passed", progress percentages: no trustworthy source.
- Sound or a notification when one waits: a real wish (S24, S25), decided with Needs input, not here.
- Any read while the tab is hidden, and load history before Running opened: "hidden means no read" stands, and
  macOS keeps a 5-minute load average.
- Slowing or capping a build: background priority made test runs 3.9 to 15 times slower under load
  ([experiment](../experiments/2026-12-20-local-cpu-fan-load.md)).
- Phone widths.

## Acceptance criteria (slice 1)

New checks go in `src-tauri/src/work_status/agent_sessions/session_files/`, the unit test
`src/shared/lib/work-status/signals/running-board.test.ts`, the answer's unit test
`src/features/acp-session/model/permissions/running-answer.test.ts`, and a new `tests/e2e/running-list.spec.ts`,
"the list spec".

1. **The step is on the row.** Given steps `cd /long && cargo test -p x`, `cat > $S/pr.md <<'E'` and a 42-line
   script, the rows read `cargo test -p x`, `cat > pr.md`, and the program with its description or line count.
   Fails on a folder, on softer words alone, or on a cut inside an argument. Checked: Rust tests, the list spec.
2. **It can be read at a glance.** A capture at 1440 px of picture D's data (5 agents, one waiting, 14 subagents,
   15 worktrees) goes to 6 fresh readers for one look: at least 5 say **5 agents**, 5 name the one that needs them
   and what a yes does, 5 say what the first working agent runs and for how long, and 5 say whose a named subagent
   command is. The rejected sketch takes the same test first and must fail. Three people follow. Checked: an
   experiment post.
3. **Rows stay put and apart.** At 1040, 1440 and 2400 px: a new command changes no row's height; a row grows only
   when a subagent or background job starts; five subagents give five lines and the sixth folds them into one; a mark
   at time t sits at the same x in every lane, and the clock's 15 minutes are linear; the gap between groups is larger
   than any gap inside one; nothing is under 11.5 px or 7:1; without colour, 5 of 6 readers say where one agent ends.
   Checked: the list spec, the readers of criterion 2.
4. **The lane tells hung from long.** A stand-in agent that spins at full CPU, writes no record and has a busy dev
   server from before its step gets no mark after its last record, a time that changes at most once a minute from
   66 s, and Failed or quiet at 10 min. A 25-minute step with no record whose child uses 0.2 core stays marked and in
   Working; the child asleep reads "no CPU"; killed, it is quiet within 2 min 6 s. Checked: a counted fake clock and
   source in Rust; the list spec.
5. **A yes from Running is the card's yes, no wider.** Given an Atlas conversation asking to run
   `git push -u origin x` with `allow_once`, `reject_once` and `allow_always`, two commits not on a remote and three
   files not committed, the row reads the push question, the command, the three files, Allow once and Deny, focus on
   Deny, and no third button. Allow once sends that request's `allow_once` id with its session once; a second press,
   or a press after the card answered, sends nothing and says so. A write request shows Open there and no Allow. An
   outside Claude Code waiting shows the terminal and folder and no answer button, and no byte is written to any
   process. Checked: the answer's unit test, the list spec with a stand-in conversation and a stand-in terminal.
6. **Nothing hidden, nothing borrowed.** Given one session with 18 subagents, one waiting and one quiet, both have
   their own line without a press and their lead is in Needs you; 40 worktrees each appear once in the panel's list;
   two agents in one folder get no file as their own; no string says a test passed; groups keep the order above, and
   no row moves while the pointer is in the list. Checked: the unit test, the list spec.
7. **No secret, no trace, nothing while hidden.** Given markers in a tool result, message text, a Write's content
   and `API_TOKEN=marker`, none reaches a payload, log, storage or the screen; with the switch off no step is read.
   Hidden for 60 s, the counted sources see no read and the page draws no frame. Checked: Rust tests,
   `tests/e2e/work-status-load.spec.ts`, `outbound-inventory.contract.test.ts`.
8. **The owner's moment, with recovery.** In the installed app with real agents, the owner says who is working
   right now, what each is doing and which needs them, without a terminal and without calling it hard to read;
   answers one real Atlas conversation's command from Running and sees the conversation carry on; Clean up merged,
   then Put back, restores a worktree. The walk records what all reads cost over 10 minutes; over 1 % of one core
   fails. Checked: a walk recorded in the pull request.

Slice 3 passes on the tower spec's TW-12 to TW-14 and its criterion 7 unchanged, plus: a planted server that
ignores the request reads still running, and one that restarts reads again.

## Risks

1. **A yes given at a glance approves more than the person read.** The row is quicker than the card, so the push the
   person allows may carry what they did not see. In slice 1: only commands and outside accesses, whose row shows the
   whole request; what a yes does beside the buttons; focus on Deny; `allow_once` only; writes go to the card.
   Probe, 14 days: answers from Running later undone or followed by a revert within 10 minutes; any, and the
   consequence list grows before more requests are answered here.
2. **Failed or quiet cries wolf.** No measured limit for "stuck" exists; 10 minutes is `80f8a6cb`'s, and the
   research infers 7 from turn length (S7). Here, in one week, 183 silences of 10 minutes or more with no step
   running still ended in more work, 231 of 7 minutes or more; some were agents between tasks. In slice 1: CPU
   and background jobs count as signs, an ended turn is not quiet, and quiet is words on a row, not a notification.
   Probe: the share of quiet rows that worked on alone; over half, the limit doubles.
3. **The row says too little, or too much.** Too little and the owner still opens the terminal; too much and it is
   dizzying again. In slice 1: the command as written with one time, the rules for one that says nothing, fixed
   heights, subagents folded above five, empty groups not drawn, and criteria 2 and 3 before the build is called
   done. Probe: each time a terminal is opened to learn what an agent does, and what is opened first while an agent
   waits; if it is not that agent, the order is wrong.

## Build order

0. **Done on this branch**: the name, the tile, the verdict that counts cores.
1. **What each agent is doing, and answering Atlas's own**: count line, clock, groups, a session's step (approved),
   the lanes, subagents up to five and the fold, the panel with per-agent rows and the worktree list, the opened agent
   with files under concepts, answering an Atlas conversation's command in place, where to answer an outside one. New
   small reads: names of files the branch changed beyond its base; commits behind; commits not on any remote; an
   outside session's terminal program. Removes the rooms, the switch and the head of three. **With question 1**:
   subagents' steps, the last 8, failed marks, question and task text, descriptions, the 5-second read.
2. **Every agent on this Mac** (question 2): a waiting agent elsewhere is otherwise unseen.
3. **Jobs and the computer**: per-job rows (question 3), then ports, Stop and Clean up (decided).
4. **Worktrees managed**: disk, Trash and removal (question 4).
5. **Manage agents**: end one that rests (question 5), start one here (question 6), a door to an Atlas conversation.
6. **Review one unmerged branch** from its row. The burden is real (S2, S5); no list has eased it yet.
7. **Programs no agent started** (question 7), then Codex's own records (question 8).

## Later

- **What a yes does, for more commands** (`git reset`, `rm`, `git worktree remove --force`): next once the probe of
  Risk 1 counts which commands are asked most here.
- **Open there for an outside terminal**: next once a probe brings the right window and tab forward for Terminal,
  Ghostty, iTerm and VS Code; one wrong landing and it stays out.
- **Claude Code in a terminal Atlas holds**: Open there opens that terminal once `hosted-agent-terminal` is built;
  still never answered from Running.
- **Answer from Needs input too**: next if the owner opens Running to answer more often than Needs input.
- **An hour for the opened agent**: next if the departure above proves wrong.

## Decision record text

For the lead to file with slice 1, as two records.

**One. Running shows the step each agent is on, grouped by who needs the person, on a shared 15-minute clock, with
a This computer panel.**

- **Why**: owner, 2026-12-21: see and manage every agent, worktree, CPU, memory and port here; do not abstract
  facts away; let a person perceive that work is going on. Research: waiting, quiet and the exact step are the
  best-supported needs. Here 89 % of steps are shell commands.
- **Prior**: builds `80f8a6cb`'s live line; amends its hour axis to 15 minutes shared by every row, and its three
  spaces to a list and a panel; keeps its quiet limit, ports read and two acts, `ed30a160`'s rules, `1607f967`,
  `5b83163d`'s name.
- **Decision**: groups by need; the step as written after its lead-in, secret-named values hidden; a sign of work
  only from a step's record, the CPU of its programs or a file change, never the agent program's own CPU; up to
  five subagents a line each, then one line; fixed row heights; every worktree in the panel's list; the activity read
  also returns names of files changed beyond the base, commits behind and commits not on any remote. Nothing written
  or sent; nothing read or moved while hidden.
- **Dissent**: the research finds no wish for a constant CPU figure, a worktree list or the concept; the owner may
  want every subagent in the list, or the hour back.
- **Falsifier**: the checks above; a hung agent with a mark; a marker of criterion 7 in a payload.

**Two. Running answers an Atlas conversation's permission request through its own `allow_once`/`reject_once`, and
never answers an agent started elsewhere.**

- **Why**: owner, 2026-12-21, through the lead: answer in place what Atlas started; show where to answer the rest.
- **Prior**: keeps `620eb550` and `4b41d75f` (which requests reach a person), `docs/DECISIONS.md:2498` (the folder
  is the session's), `5e2f4838` (rounds), `5439c250` (Needs input decides nothing). Narrows `80f8a6cb`'s Running to
  "never types into a session": it never types, and answers only Atlas's own. Extends `ed30a160`'s read of a
  leftover's terminal program to a live session's.
- **Decision**: an Atlas conversation's request that is a command or an outside access may be answered on its row
  with that request's `allow_once` or `reject_once`, one request per press, focus on Deny; a write, a change to
  review, or a request without `allow_once` opens the conversation; never `allow_always` or a mode change; an outside
  agent gets the question, command, terminal program and folder, and nothing is sent to it.
- **Dissent**: a yes is now one glance from a screen built for watching; the card shows more.
- **Falsifier**: an answer from Running to an outside agent, an `allow_always` sent from Running, a write answered
  without its card, an answer reaching a request other than the one shown, or an undone push allowed from Running.

**Owner** of both: Ontology Atlas owner. Each yes below needs its own record: 1 (`67a26c36`, `80f8a6cb`), 2 (the
third and fifth exceptions), 3 (the third), 4 (`80f8a6cb`, `01b5d13d`), 5 (`ed30a160`, `80f8a6cb`), 6, 7
(`43842310`), 8.

## Owner questions, by which blocks first

1. **Slice 1. May Atlas read, for subagents too, each step, when it began and ended and whether it was marked
   failed, the last 8 steps, a question's text, a subagent's short task, a command's short description and the
   context size, every 5 seconds instead of 10?** Recommended: yes; in memory only, one switch. Cost: commands and
   tasks are visible on a shared screen.
2. **Slice 2. May the list show agents in other repositories**, by tool, name, state, folder name, step and load?
   Recommended: yes. A folder's name would reach the page for the first time.
3. **Slice 3. May each job show its own cores and memory?** Recommended: yes; Rust measures them already.
4. **Slice 4. May Atlas read the size of build folders, move them to the Trash, and remove one worktree while its
   branch stays?** Recommended: yes. Space returns when the Trash is emptied.
5. **Slice 5. May Atlas end an agent in an outside terminal?** `ed30a160` and `80f8a6cb` forbid it. Recommended:
   only one Claude Code lists as finished or waiting, after a question that names what is lost, once resuming is
   proven; never one at work.
6. **Slice 5. Should an agent started here open as an Atlas conversation in a new worktree?** Recommended: yes.
7. **Slice 7. May Atlas show programs no agent started, with ports, read only?** Recommended: yes. Seven of the ten
   programs listening on a port here were outside any agent.
8. **Slice 7. May Atlas read Codex's own session records?** Recommended: yes, once measured on a real one.

Decided here, reversible by a new record: no command-line reading, no slowing a build, no reading while hidden, no
answer to an outside agent.

## Revisions

- 2026-12-21: first draft: the name, one row per session led by the concept. No repo-inspector policy brief was
  read; records were found with `pnpm decisions:find`. The full naming tables are in this file at `02905518a5`.
- 2026-12-21: the owner widened it to managing the computer, every agent and every worktree, then asked that nothing
  be abstracted away. A skeleton, counts from this Mac and the information audit followed.
- 2026-12-21: settled on the research. Session order became groups by need, with one for finished work not looked at;
  context moved in, limits stayed out; every agent on this Mac moved up to second.
- 2026-12-21: the owner took the list with an hour strip for the opened agent, called the sketch dizzying, and asked
  that live work be perceptible. Argued with the designer: three lengths of look decide what a row holds; rows went to
  two lines and one time; subagents fold to one line with the longest step; a trail of facts replaced a moving mark,
  and "no new sign" starts at 60 seconds, not 30. Added rules for a command that says nothing and criteria for
  readability and life that can fail. Three sentences on the name test were corrected after a recount.
- 2026-12-21: after the designer's thumbnails (each agent on its own surface, the one that needs a person larger):
  state is said once, on the row or by a heading; tool and branch left the row; a background command may have a
  line; quiet lost its red; the reader test got a harder question, since every sketch passed the first.
- 2026-12-21: the owner's ruling on answering, through the lead: an Atlas conversation's permission request is
  answered on its row with Allow once or Deny, through the card's own `allow_once`/`reject_once` path; an outside
  agent is never answered, and its row says where to answer it; no free text into any session. Records read with
  `pnpm decisions:find allow_once` and `permission`: `620eb550`, `4b41d75f` (which replaced `5f378ace`),
  `docs/DECISIONS.md:2498`, `5e2f4838`, `5439c250`, `d3de3e43`. Pictures C and D settled the rest: the head of three
  cells became a count line in the title bar; one shared linear 15-minute clock replaced the trail of twelve cells
  and the opened agent's hour strip; a This computer panel holds every job, the CPU history and the worktree list;
  up to five subagents a line each, then one fold; fixed row heights. Picture D drew quiet below working; this spec
  keeps Failed or quiet second, because quiet is trouble the person must see at a glance. Open there for an outside
  terminal moved to Later. Criteria 4 and 5 merged; a criterion for answering was added; Risk 1 is now the glance
  yes, and the old Risks 1 and 3 merged into Risk 3. No owner question was answered by this change.
- 2026-12-21: built as slice 1. The board model is `running-board.ts`, not `session-board.ts`, since it holds
  programs and worktrees as well as sessions, and the answer's test is `running-answer.test.ts`. A readability
  round put the question first at title size, not display size, and dropped the state word on a waiting row: the
  question and its buttons say it (`docs/research/2026-12-21-readability-beyond-type-size.md`). Seconds show only
  within an active first minute.
- 2026-12-22: a program no agent started says so once, in the who column: `computer.keep.notAgents` left. Under
  1200 px the program's name keeps 9rem and who gives way first.
- 2026-12-22: Windows shows worktrees only. The code reads no agents there (`src-tauri/src/work_status/agent_processes.rs`), and slice S26 of `docs/architecture/migration.md` makes the screen say why.
- 2026-12-22: the name, the list on a clock, the count line, the This computer panel and the build order from slice 2 on
  are replaced by [Monitor](2026-12-22-work-monitor.md), on the owner's approval of 2026-12-22, which also answers
  question 7 yes, read only. What that spec cites from here still holds: when the command says nothing, answering a
  permission request, working right now, Flow 2 to 7 and 11, and criteria 4, 5 and 7.
- 2026-12-22: S26 draws both sentences. `noProcessSource` replaces "No agent is running" on Windows, and `tower.noLoadSource` (not named for Windows, since Linux has no load source either) shows in the computer panel where the figures would be; `tower.windows`, which no page drew, is deleted.
