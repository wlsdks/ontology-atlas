---
title: "Failure modes: what breaks, what Atlas does, what the person sees"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Failure modes: what breaks, what Atlas does, what the person sees

**In one minute.** This file walks every failure we could name and gives four answers for each: what
the system does, what the person sees, which invariant holds it, and which test proves it. Three
rules produce every answer.

1. **One part fails, the others go on.** A hung Git read, a panicking actor or a dead keeper costs
   its own facts or its own agent and nothing else.
2. **What Atlas cannot know, it says.** A fact becomes *unknown* with a reason. An act becomes
   *unsettled*. Neither is ever drawn as ended, sent or done (I4).
3. **Nothing is repeated by itself.** An act whose result is unknown is never run again by Atlas. A
   person, or a new attempt of a run, decides.

The words a person sees are given here in plain form to fix their meaning; the final copy belongs to
the screens. Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

**What runs today.** Each entry gives the target. Built are the deadline of every Git read (5.1), the door
with its log and what a cut-off act leaves (2.1, 2.2: Needs you tells each line without an ending, and the
person closes it; no owner is asked and no receipt is made again), a list that did not come (5.3), the end of
idle agents at a reload (3.1) and signals by process key (4.2). The engine, the keeper, the leases, the hub and
the runs are not, nor are the fixtures and suites named under *Proved by*, but for the door's own. The State
of a rule in [detail/rulebook.md](detail/rulebook.md) says which check exists.

## 1. Index

| # | Failure | Rule | Held by | Proved in |
|---|---|---|---|---|
| 2.1 | The app process crashes | 2, 3 | I4, I6, I11 | door suite, fleet fixture |
| 2.2 | The person quits | 3 | I6, I10 | door suite |
| 2.3 | An update arrives while agents run | 1 | I12, I11 | keeper suite |
| 3.1 | The page reloads | 1 | I16, I8 | engine suite |
| 3.2 | The page hangs or is slow | 1 | I10, I7 | engine suite |
| 3.3 | Two windows; two app processes | 3 | I3, I5 | door suite, engine suite |
| 4.1 | The computer sleeps and wakes | 2 | I17 | fleet fixture |
| 4.2 | A process id is reused | 2 | I5, I4 | fleet fixture, door suite |
| 4.3 | The disk is full | 2, 3 | I6 | door suite |
| 4.4 | A clock is changed | 2 | I17 | fleet fixture |
| 5.1 | Git hangs | 1 | I10, I4 | fleet fixture |
| 5.2 | A session file is 100 MB | 1, 2 | I10, I16 | fleet fixture |
| 5.3 | A source goes silent | 2 | I4, I16 | fleet fixture |
| 5.4 | The watcher loses notices | 2 | I16 | fleet fixture |
| 5.5 | Forty agents at once | 1 | I1, I9, I10 | fleet fixture |
| 6.1 | An agent stops reading, or never answers | 1, 2 | I10, I4 | engine suite |
| 6.2 | An agent floods its output | 1 | I10 | engine suite, keeper suite |
| 6.3 | A keeper crashes | 1 | I12, I4 | keeper suite |
| 6.4 | The app never comes back | 1 | I12 | keeper suite |
| 6.5 | A task agent never reports; a provider is down | 3 | I15, I4 | scripted run |
| 7.1 | A part of the app panics | 1 | I10, I11 | fleet fixture |
| 7.2 | The act log is full, or its writer is behind | 3 | I6, I10 | door suite |

The suites: the **fleet fixture** scripts sources (processes, lists, files, Git, a watcher) and owns
both clocks. The **door suite** runs acts against counting effect ports and a log port that can fail.
The **engine suite** runs conversations against a scripted agent with no window. The **keeper suite**
runs the same conversation suite through a real keeper process that the test started. The **scripted
run** drives a supervisor with a planner that follows a script and no model.

## 2. The app process stops

### 2.1 The app process crashes

| | |
|---|---|
| **The system** | Nothing is saved at the moment of a crash, because nothing needs to be: facts are read again, and an act's "will do" and a run's reservation were flushed before their step. At the next start the door reads the act log once and makes a receipt for every request id in it: the recorded outcome for a finished pair, and for a "will do" with no outcome `Unsettled(Restarted)`, which the door then closes by asking the target's owner, as [acts.md](acts.md) 4 says. Owners start empty and read their sources ([state-and-recovery.md](state-and-recovery.md) 7.1). A run's supervisor is rebuilt from its counters, the plan and the ledger, and asks about every reserved id its ledger does not explain; it never sends one again ([detail/crash-table.md](detail/crash-table.md)). A due time already reserved is not reserved again |
| **The person** | One group in "Needs you": "Atlas stopped unexpectedly", with a line for each unsettled act that says what is true now ("…while removing worktree X. It is still there") and a line for each conversation that ended or was interrupted, with Resume where an attempt can resume |
| **Held by** | I6 (the line was on disk before the effect), I4 (`Unsettled` is a value), R-STATE-2 (a receipt for every id in the kept log), R-STATE-3 (a reserved id is asked about, never sent), I11 (app data holds records and consent only: the act log and the counters) |
| **Proved by** | *crash at every step* (test T21): a child test program runs one act and is aborted at an injected point after each of the door's seven steps, and for a run after each of the eleven steps of [detail/crash-table.md](detail/crash-table.md) 2; a second program starts on the same app data. Asserted: the second program asks about the same request id; the effect port was called at most once across both; a "will do" with no outcome opens as `Unsettled(Restarted)` and closes to the answer of its crash point; no step is run again |

Where the crash falls inside one act:

| The app died | The log holds | At the next start | The world |
|---|---|---|---|
| before the log line | nothing | nothing to do | unchanged |
| after the log line, before the effect | "will do" | the target's owner is asked: still there, and nothing can still be doing it. Closed as "not done" | unchanged |
| during an effect that a program carries (a Git removal) | "will do", and a step line with that program's process key | the program outlives the app (it is a child the app started with no deadline and no group of its own, VERIFIED at `abd83933b4` `work-screen/src/work_status/cleanup/act.rs:66-79,213`). While it lives: `Unsettled(TimedOut)` (its settle bound passed with the app), shown as "still being removed"; its exit proof and the owner's next read close it. Once it has an exit proof, the target is read | whatever the read shows; the line says exactly that |
| after a program was started, before its step line | "will do", for an act whose effect port starts a program | the door cannot name the program, so it cannot prove it gone: `Unsettled` unless the target reads "gone as intended" | cannot tell yet |
| after the effect, before the result line | "will do" | the target's owner is asked: gone as intended. Closed as "done, seen after the restart" | changed |
| after a signal, the target still alive | "will do" | `Unsettled(TimedOut)`: "signalled; still running", until an exit proof | cannot tell yet |
| after the result line | both | a receipt with the recorded result, so a supervisor that asks about that request id is answered, and nothing is sent a second time | changed |
| while the door trims the act log | the old file, whole: the trim writes a new file and renames it over the old ([acts.md](acts.md) 7) | as for the old file | unchanged |

The door closes an open line through the act's own `settled`, the one its settle step uses.
It answers *happened*, *did not* or *cannot tell*. "Did not" is allowed only when whatever carried
the effect is proven gone: an effect inside the app died with it; an effect run by a program needs
that program's exit proof. Everything else stays `Unsettled` for an observation or the person.

Who says what carried the effect: the effect port, never the act's author. A port that starts a
program hands the door that program's process key as soon as it is started and before it waits for
it, and the door writes the step line at once. A label typed by an author ("inside the app") could
be wrong and still compile; a value only a port can build cannot.

What happens to agents depends on how far the migration is ([processes.md](processes.md) 5):
before the keeper a hosted agent loses its pipes and ends, and programs it left behind are offered
by the existing cleanup; with the keeper it runs on, and the link reads from the first
unacknowledged line. An outside agent is never touched.

**A power cut.** The "will do" line is flushed with `sync_all` before the effect, which on macOS
forces the disk's own cache (4.1 ms at the median, M14). No other line of the log is flushed: a
lost outcome line is found as unsettled at the next start, which is safe. So an act waits on the
disk once. What is not measured is Windows and Linux, stated in
[assumptions-and-risks.md](assumptions-and-risks.md).

### 2.2 The person quits

| | |
|---|---|
| **The system** | New acts and reads are refused with `app-closing`. Work in flight gets the drain time to finish (N29, kept). An act still open after that is found `Unsettled` at the next start, as in 2.1. Before the keeper, quitting ends hosted agents after a question that names how many; with the keeper the question is "keep them running or end them" (core spec 7.7, 7.9) |
| **The person** | The question, once. At the next start, the same group as 2.1 if anything was cut |
| **Held by** | I6, I10 |
| **Proved by** | *quit during an act*: admission closes, the act's settle step is still waiting at the drain limit, the next start yields one `Unsettled` receipt |

### 2.3 An update arrives while agents run

| Stage | The system | The person |
|---|---|---|
| Today | installing restarts the app, which ends every hosted agent (VERIFIED `lib.rs:697`) | nothing warns them |
| Engine in the app (S16) | the same, but the install button names what ends: "3 conversations will end" | a choice, with the count |
| Attempts resume (S22) | a run's attempts are cut and resume after the start; a conversation offers Resume through the agent's own session load | "Interrupted by the update. Resume" |
| Keeper (S20, S21) | hosted agents run on. Each keeper keeps the code it was born with and serves until its agent ends; the new app reads every released wire number. No keeper is replaced or handed over | the rows are simply there; a transcript in the middle of a turn carries "Atlas restarted here" |

- A keeper on a wire the new app no longer speaks (only by a recorded break) is listed as "running on
  an older Atlas" and can be ended, not typed to.
- A development build's keepers end with it: its secret is in memory only (PRIOR E8).
- **Held by** I12 (a keeper with no rules has nothing that must be upgraded), I11.
- **Proved by** *every released wire*: the committed frames of each released wire number are played
  against the current app's link, and against the current keeper from an app speaking each number.
  A frame the app cannot read fails the build.
- **Open risk, unchanged:** privacy access after an update (core spec 7.9), settled by a walk on two
  release-signed betas before the keeper ships.

## 3. The page

### 3.1 The page reloads

| | |
|---|---|
| **The system** | The window's page link ends; its streams, fetches and leases are dropped. Conversations, cards and runs are untouched: they live in the app process. An act in flight goes on, because from its log step it runs on a task the door owns, not on its caller's. The new page opens its signal stream, gets the present, asks for fact sheets and for the receipts of its window (Q12) |
| **The person** | The same screen, with the open card still open. An act pressed just before the reload shows its result |
| **Held by** | I16 (the card is a level in the engine), I8 (the judge is not in the page) |
| **Proved by** | *reload under a card*: the page link is dropped while a card is open and an act is settling; a new link sees the same card, answers it, and the scripted agent receives exactly one answer; the act's receipt is returned to the new link |

On 2026-12-21 a reload ended the API runner's turns and left protocol agents running with nobody to answer
them. Since S02 the reload ends the idle and
the waiting ones; the engine's move (S16) makes them survive it.

### 3.2 The page hangs or is slow

| | |
|---|---|
| **The system** | Signals: one frame stays on its way and the slot table fills, one slot per topic; nothing else is kept. A stream stops at Q27 unacknowledged, and Atlas also holds the one larger body its page was reading; its owner goes on folding, so status stays right. When the page takes frames again, each stopped stream resumes from its last acknowledged position, or from a snapshot when the owner no longer holds it |
| **The person** | After the page recovers: the present. Never a replay of what it missed |
| **Held by** | I10, I7 |
| **Proved by** | *page that never acknowledges*: a scripted agent sends 100 MiB of output to a link that takes nothing; the bytes held for that link never pass Q27 and one body larger than it, which the page was reading; the conversation's status still changes |

Today nothing bounds this: a line over 8,192 bytes waits in a map with no limit (VERIFIED
`tauri-2.11.6/src/ipc/channel.rs:37,48,71`; the same at `tauri-2.13.1`).

### 3.3 Two windows

| | |
|---|---|
| **The system** | One app process serves both (VERIFIED `lib.rs:205`). Each window has its own link and leases; a source is read while any window holds a lease. The transport names the window (I3). Two presses on one target: the second waits for the first act's claim at most Q32, then gets `act-busy`, or `target-gone` when the first already removed it. A card answered in one window: the other window's answer returns the first receipt. Typed input from two windows is ordered by the conversation's inbox |
| **The person** | Both windows show the same rows. The second press says "Already answered in another window" or "It is already gone" |
| **Held by** | I3, I5 |
| **Proved by** | *two callers, one target*: two links perform on one offer's target at once; the effect port is called once. *two answers, one card*: the scripted agent receives one answer |

**Two app processes.** A second start hands its arguments to the first and exits (the single-instance
plugin, `lib.rs:205`). Release and development builds are separate installs with separate app data
and separate keeper channels. If two processes ever did share app data, the act log decides: its
writer holds an exclusive lock, and a process that finds it held refuses every act with `another-atlas`
(Q43).

## 4. The computer

### 4.1 Sleep and wake

| | |
|---|---|
| **The system** | Ages, deadlines and back-offs are on the awake clock, so they did not move. The clock port sees the wall clock ahead of the awake clock; every source is due at once and what it feeds is "known as of" until it speaks, for at most one pace ([state-and-recovery.md](state-and-recovery.md) 7.2). Standing work records the starts it missed and catches one up (record `0e82da66`) |
| **The person** | Rows keep their last values, each with "as of" and the time it was read, until its source reads again, within one pace of that source; then the value, or "Atlas cannot tell" with its reason. No "quiet for 8 hours", no burst of timeouts, no notification for something that was already true |
| **Held by** | I17 |
| **Proved by** | *eight hours of wall clock*: the test advances only the wall clock; no age grows, no headline changes, no notification is raised, every lane reads once |

Today "quiet" is counted with the page's wall clock; this Mac's two clocks differ by more than an hour (M8).

### 4.2 A process id is reused

| | |
|---|---|
| **The system** | Facts are keyed by process key, so the newcomer is another agent or no agent; the old key gets its exit proof from a probe. An act names the process key; verify registers the exit notice, reads the start time and compares, and refuses with `target-gone` on a mismatch ([state-and-recovery.md](state-and-recovery.md) 6, 7.3) |
| **The person** | The old row: "ended". On a late press: "It already ended. Nothing was signalled" |
| **Held by** | I5, I4 |
| **Proved by** | *reused id*: the fixture ends process 500 and starts another with id 500 and a new start time between the offer and the perform; the signal port is never called |

A signal takes a process key since S05b (`src-tauri/crates/machine-calls/src/process_key.rs`).

### 4.3 The disk is full

Reads go on: they write nothing. What stops is anything that must be recorded, with two exceptions,
the only cases in which an effect happens before its line is on disk: an *unrecorded stop*, which the
owner decided on 2026-12-21 (record D7), and the clearing of build output, which is what makes room.

| | The system | The person |
|---|---|---|
| **An act that changes something** (remove a worktree, start an agent, allow a card, send a prompt) | refused with `cannot-record`; the effect port is never reached | a banner: "Atlas cannot write its record (the disk is full). It will not change anything until it can. You can still stop things." |
| **Clearing build output**, which the next build makes again (built) | runs, with every other check. Each folder's line is written right after it, as there is room by then ([acts.md](acts.md) 7) | what was cleared, as on any other day |
| **A stop or a revocation** (end an agent, cancel a turn, pause a run, refuse a card; switch on Ask before every write, switch a read off, unlist a folder, withdraw a bot, remove a connector or a key) | runs. The door keeps a note of it in memory, at most Q28 of them; one more is refused | "Stopped. Not recorded.", or what was taken away and "Not recorded."; a revocation that removes stored data adds "its stored data is removed once Atlas can record it" |
| **The log can be written again** | before any other line, one note line per unrecorded stop or revocation: what ran, on what, for which caller and when, marked as written after the fact; then each waiting stored-data step runs as a logged act | the row's mark changes to "Recorded afterwards" |
| **The app exits before the log returns** | the notes are lost | nothing more: the person was told at the press |

- A vault write fails by its own rule and leaves the old file whole: a temporary file, a sync, a
  rename (VERIFIED `atomic_write.rs:334,359`).
- A ledger write that fails stops the run before anything is sent; the run shows "paused: cannot
  write the ledger".
- Agents will hit the full disk themselves; Atlas shows what they then report.
- **Held by** I6, whose two exceptions these are. Only an act that declares `REMOVES_REMADE` is handed the form whose line follows, and only acts declared as taking something away (`TAKES_AWAY_ONLY`) accept the unrecorded
  form of the log proof ([acts.md](acts.md), section 7).
- **Proved by** *log that cannot be written*: the log port fails; every act in the catalogue is
  performed; exactly the four stops reach an effect port, every other counting port reads zero, and
  the stop after Q28 is refused. Then the log port works again: one note line per stop is written
  before any other line, each marked as written after the fact.

### 4.4 A clock is changed

A person or the network sets the wall clock forward or back. Ages and deadlines do not move (awake
clock). A jump forward looks like a sleep and costs one early read of every source; a jump back changes the times a person reads, and never starts a standing job twice for one due time: the counters hold the last due time reserved for each playbook ([detail/crash-table.md](detail/crash-table.md), section 5). **Held by** I17. **Proved by** the test of 4.1 with a
negative step.

## 5. Sources

### 5.1 Git hangs

| | |
|---|---|
| **The system** | The read passes Q5; its process group is ended (kept: `git/runner.rs:195-248`, Unix only); the lane counts a miss and rests longer (Q40); that worktree's Git facts are "known as of" within their bound, then unknown with the reason `TimedOut`. Git processes at once are bounded (Q4), so a hung one holds one place for at most Q5 and the other worktrees are read meanwhile. Reads take no lock of the person's index: `GIT_OPTIONAL_LOCKS=0` keeps `git status` from it, and `git diff`, which does not obey that, reads a copy (`crates/hardened-git/src/index_copy.rs`, held by its `tests/index_left_alone.rs`) |
| **The person** | That row: "Git did not answer in 10 s. Atlas will ask again", with "Ask now". Every other row is live |
| **Held by** | I10, I4 |
| **Proved by** | *Git that never returns*: one scripted repository never answers; the other 49 worktrees' facts arrive within their pace; the stuck read is ended at Q5 on the test clock; no later read is blocked |

Today every local Git run has a deadline (`LocalRun` and `local_git_read` in `git/runner.rs`), and
the flag that lets one activity read run at a time is cleared when that read is dropped
(`work-screen/src/work_status/activity.rs`). A part of a fetch that is late is unknown in that row and read again at the
next ask, and the other rows are answered ([concurrency.md](concurrency.md), 2.3). A Git lane, which
would rest after a miss, is not built (S07).

### 5.2 A session file is 100 MB

| | |
|---|---|
| **The system** | One read is at most the cap from the end (Q15; 256 KiB today, N16), whatever the file's size. A first tail therefore begins past unread bytes and raises `Skipped`: a step that began before the tail has an unknown state until a later record closes it. The cursor holds the file's identity, so a replaced file resets the cursor with a gap instead of reading nonsense; a line longer than the cap is skipped to its end. The file is opened without following links and without blocking (kept: VERIFIED `session_files/tail.rs:13,17-25,41-51`) |
| **The person** | "Running; Atlas cannot tell what it is doing" for at most one step. Never "replied" on a guess |
| **Held by** | I10, I16 |
| **Proved by** | *large file*: a 100 MB sparse file with one open step before the tail; bytes read are counted and stay under the cap; `doing` is unknown; a closing record then makes it known |

This is the usual case, not a rare one: M7 counts the session files on this Mac that are over 10 MiB and over 100 MiB.

### 5.3 A source goes silent

| Source | The system | The person |
|---|---|---|
| Session list fails, times out or is switched off | "no list", never "an empty list"; `waiting` and `doing` of outside agents fall to the next source or to unknown | "Atlas cannot tell whether it waits: the session list did not answer" |
| Process listing fails | no full read; `life` is unknown for outside agents | "Atlas cannot tell whether it is running" |
| Hook words never come | the terminal session's `waiting` stays `Unknown(NotReadYet)` | "Look at its terminal" |
| A lane is busy when its read is due | the read is skipped and counted (Q26) | the row's age grows and is shown: "as of 12 s ago" |
| Any source past twice its pace | it no longer speaks; the next source decides | the reason names the source |

- A change into or out of unknown never raises a notification.
- Settings lists each source with its last good read and its count of skipped reads.
- **Held by** I4, I16. **Proved by** *remove each source*: every script is run with each source
  silenced in turn; no status becomes ended and no notification is raised.

### 5.4 The watcher loses notices

The watcher reports that it dropped a batch, or a batch passes the limit and arrives as a reset
(kept: `surfaces.md`, "Folder watch"). The Git lane raises `Overflow`, marks every worktree of that
repository dirty and reads each once, within Q4. The person sees nothing but one refresh.
**Held by** I16. **Proved by** *dropped batch*: the scripted watcher drops a batch that held a real
change; the change is on the fact sheet after one full read.

### 5.5 Forty agents at once

| Cost | Grows with | Bound |
|---|---|---|
| process listing | processes on the machine, not agents | one a beat for every owner (Q3; its cost is M1) |
| session files | sessions whose file changed | one tail of at most the cap each (Q15); an unchanged file costs one size check |
| Git | worktrees with a file notice | Q4; a full board reads each once |
| signals | topics, not changes | one slot per topic per subscriber |
| the fact sheet | agents | Q9 |
| hosted agents | | a start past Q16 is refused with a named code; a task agent is refused while the computer is overloaded (Q21) |

When a lane cannot keep its pace it skips, counts and shows the age (5.3). The screen gets slower
facts with their age, never a frozen page. **Held by** I1, I9, I10. **Proved by** *fleet of forty*:
the fixture runs forty scripted agents; process listings per beat equal one; Git processes at once
never pass Q4; reads with no lease equal zero. The real cost (Q23) is evidence from a walk, not a
gate.

## 6. Agents and keepers

### 6.1 An agent stops reading, or never answers

| | |
|---|---|
| **The system** | Its input queue fills; a further prompt is refused with `act-busy`. A line already being written when its deadline passes is `Unsettled`, not "failed" ([state-and-recovery.md](state-and-recovery.md) 8). The status says a turn is open and shows the age of the last sign of work. Nothing ends the agent by itself |
| **The person** | "Says it is working; no sign for 12 minutes", with Cancel and End. An unsettled prompt reads "Atlas cannot tell whether this reached the agent" |
| **Held by** | I10, I4 |
| **Proved by** | *agent that never reads*: the scripted agent stops reading; the line after the input queue's bound (N28) is refused; the line in flight is `Unsettled`; End still works |

**A stop never waits in a queue.** Each conversation and each run has a cancel handle beside its
inbox, and neither Cancel nor End passes through the inbox. End signals by process key at once. Cancel
asks the agent first and signals after Q47 if the turn is still open ([processes.md](processes.md),
R-PROC-4), so a stuck agent, a full pipe or a busy actor can delay it by Q47 and never hold it. The log
line still comes first, except for an unrecorded stop (4.3).

### 6.2 An agent floods its output

The conversation's actor reads only as fast as it folds; the stream to the page stops at Q27 (3.2);
with a keeper and the app away, the keeper stops reading at Q18 and the agent waits. A single line
may be as large as N21 and is always taken whole. **Held by** I10. **Proved by** the test of 3.2,
and *keeper at the cap*: the keeper's held bytes stay at the cap while a scripted agent writes
without end, and every line arrives in order after the engine acknowledges.

### 6.3 A keeper crashes

| | |
|---|---|
| **The system** | The agent's pipes close. The app's link sees the socket close and probes the agent's process key: gone is an exit proof; still there means it runs with nobody holding it, and it is offered for End. The attempt is interrupted and can resume. No other agent is affected, and nothing restarts the keeper |
| **The person** | "Interrupted: the helper that kept this agent stopped. Resume" |
| **Held by** | I12, I4 |
| **Proved by** | *keeper killed*: the test ends a keeper it started; the status passes through unknown to ended by a probe, never to "replied"; the other conversation in the test is untouched |

### 6.4 The app never comes back

A keeper holds: it ends nothing, starts nothing and answers nobody. At the cap the agent waits. When
its agent has ended, the keeper waits at most Q31 for an app to collect the result, then exits. A
keeper of a living agent stays until logout, and the next start of Atlas lists it. "End all agents"
works with no channel: each keeper is named by the kernel as the holder of its lock file, never by a
process id read from a file (core spec 7.9). **Held by** I12. **Proved by** *no app*: a keeper with
no app connected holds for a test hour, sends nothing and writes nothing but its counts.

### 6.5 A task agent never reports; a model provider is down

| | |
|---|---|
| **The system** | A second attempt of a task starts only after an exit proof of the first, so two attempts of one task are never alive together. An attempt past its time on the awake clock is shown, not replaced: the allowance or the person ends it (a stop act), and then a new attempt may start. A report is appended to the run's files before the task agent is told it was received, so a crash cannot lose it. A provider that fails ends the turn as failed with its code; the breaker trips at its count of failed attempts and the run pauses (Q20) |
| **The person** | "Task 3 has not reported for 20 minutes. End it and try again?" or "Paused: 3 attempts failed (the provider refused the key)" |
| **Held by** | I15, I4 |
| **Proved by** | *silent task agent*: a scripted agent never reports; the supervisor makes no second attempt until the fixture ends the first. *breaker*: a scripted runner fails Q20's count of times; the next start is refused, with no model in the test |

## 7. Inside the app

### 7.1 A part of the app panics

| | |
|---|---|
| **The system** | The restart guard (in `actor-kit`) starts the actor again; its facts are `Unknown(Restarted)` until its sources are read. A fact owner is a value and has no guard: a panic while folding leaves it empty, and a panic in a lane's read is one miss. Past the restart bound (Q11) it is failed for good: its topics stay unknown. A conversation's actor is not restarted: the conversation ends as failed and its agent is ended by process key. A panic inside one act is caught at the edge of the door's own task, recorded as `Unsettled`, and releases its claim; a caller that is restarted in the middle of an act does not stop it. No lock is shared between actors, so nothing is poisoned |
| **The person** | Briefly "reading again". For an actor failed for good, Settings names it with its last error code and a "Start again" press. For a conversation: "Atlas's conversation code failed. The agent was ended" |
| **Held by** | I10, I11 |
| **Proved by** | *planted panic*: each actor in turn panics in the middle of a script; its topics pass through unknown and return to the same status; the panic past Q11's bound leaves it failed; queries answer throughout |

Today one panic under the conversation registry's lock makes every later call fail (VERIFIED
`acp/session.rs:105,122,136`).

### 7.2 The act log is full, or its writer is behind

| | |
|---|---|
| **The system** | The file is trimmed to its newest part (Q13) by writing a new file and renaming it, so a crash during the trim leaves the old file or the new one. A "will do" line with no result is carried over however old it is. When the writer's inbox is full (Q10), the door refuses the act with `act-busy`; it never queues an act |
| **The person** | Nothing for a trim. For `act-busy`: "Atlas is still recording the last actions. Try again" |
| **Held by** | I6, I10 |
| **Proved by** | *trim keeps the open line*: the log is filled past its size with one open "will do" as its oldest line; after the trim and a start, one `Unsettled` receipt exists. *writer behind*: a slow log port; the act after the writer's bound (Q10) is refused and no effect port is called for it |

## 8. What Atlas does not survive, stated once

| Loss | Why it is accepted |
|---|---|
| A logout or a restart of the Mac ends every hosted agent | a keeper is a program of the person's session, by choice: nothing of Atlas runs at login. A run still resumes from its files |
| Hook words that passed while the app was down | they cannot be read again; the status says unknown until the next word or a level source |
| Text of a turn in flight that was already acknowledged before a restart | history is the agent's; it is loaded when the turn ends ([processes.md](processes.md) 6.5) |
| A prompt written at the moment of a crash | `Unsettled`; never sent again by itself |
| The last log lines at a power cut | 2.1 |
| A reuse of a process id between the last check and a signal, for a process that is not Atlas's child | the platform gives no handle that pins a process ([state-and-recovery.md](state-and-recovery.md) 7.3) |
| How long an agent had been quiet, across a restart | counted from the first read after the start |

## 9. Why

### 9.1 An act whose result is not known

**Problem.** A timeout, a crash or a closed pipe leaves an act that may or may not have happened,
and the next step must not make it worse.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: a timeout is reported as a failure | − the person or a run sends again, and the agent gets the prompt twice (`acp/session.rs:216-218` against `:63-70`) | ++ | ++ | − the case is not visible to a test | 0 |
| **B. Try again until it works** | −− a removal, a prompt or a merge may run twice | + | + | 0 | + |
| **C. Undo it automatically** | − the undo is itself an act that can fail, and undoing something that did not happen can damage | − every act needs an exact reverse | − | − | −− an author must write two acts for one |
| **D. A third result, `Unsettled`, closed by an observation or a person; never repeated by Atlas** (chosen) | ++ nothing runs twice; the unknown is visible and bounded | + one enum arm and one log scan at start | 0 with the door | ++ the crash-at-every-step test | + the door does it; an act's author declares only how its effect is observed |

**Evidence.**
- The fault exists today: `send_line` answers `write-timeout` while the writer may be inside
  `write_all` for that line (VERIFIED `acp/session.rs:63-70,216-218`).
- Cleanup already keeps what ran so that it can be put back, and offers Put back as a separate press
  rather than an automatic undo (VERIFIED `work-screen/src/work_status/cleanup.rs:115-116`). D keeps that: undo is
  another act the first one names.
- SOURCE runtime S2, S25, S34: a stop or a delivery counts only once it can be shown, and a send
  that is not settled is not sent again.
- A run can afford D because an attempt is the unit that is repeated, with a new request id, by a
  decision of the supervisor inside its limits (I15), never an act by itself.

**What would make us switch.** An act that is safe to repeat by its nature and costly to leave open
(none is known; a pure read is a fetch, not an act). It would declare that and still log both lines.

### 9.2 How failures are tested

**Problem.** These failures are rare, timed and need several processes, so they are exactly what
ordinary tests never reach and what a coding agent adding a feature cannot check by hand.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: unit tests per module; the rest by walking the app | − sleep, reuse, a crash between two steps are never exercised | + | ++ | − | − a walk per change |
| **B. Tests against real programs only**: real Git, real agents, real sleeps | + real | −− minutes a run; flaky by timing | 0 | − a failure cannot be placed at a chosen instant | −− |
| **C. Scripted sources, two clocks the test owns, counting effect ports, and injection points at each door step** (chosen) | ++ every row of this file is a test that fails for one reason | + milliseconds a test; no window, no model | 0 arrives with the owners and the door | ++ | ++ a new source, act or agent kind runs the same properties with no new test code |
| **D. Random fault injection in the running app** | + finds what nobody named | − | − | − hard to repeat | − |

**Evidence.**
- Core spec 9.4 already requires that timed behaviour is tested with a clock the test owns, and the
  fold from hook words is already tested by swapping adjacent words (PRIOR E18, E25).
- SOURCE runtime S28: a fleet gate with scripted agents, where an incomplete run is not a pass.
  Atlas's tests today never reach a sleep, a reused process id or a crash between two steps, so a
  run that exercised none of them must not read as a pass.
- The repository's own rule: a slow check runs once and a flaky test never blocks; C produces
  neither, B produces both.
- For the owner's first goal: a coding agent that adds a source gets the drop-one, duplicate and
  swap properties ([state-and-recovery.md](state-and-recovery.md) 9) for free, and a missing
  overflow rule or deadline does not compile. The failure behaviour is inherited, not written again.

**What would make us switch.** A class of defect found in the field that C could not have expressed
(for example one that needs the real kernel). That class gets a small set of B tests, run apart from
the gate, as the keeper suite already does with a real keeper process.
