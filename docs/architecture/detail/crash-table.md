---
title: "The joined crash table: a run's counters, the ledger and the act log"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# The joined crash table: a run's counters, the ledger and the act log

**In one minute.**

- A run's supervisor and the act door each keep a file. They are joined by one thing: the request
  id, which the supervisor derives from (run, task, attempt, step, try).
- Three rules make the join safe at every crash point:
  1. **Reserve, then act.** Before a step, the supervisor raises the run's high-water mark to that
     step's request id. The mark is kept beside the allowance, under its keyed hash, and only rises.
     Each write of the counters first raises a generation number in the keychain and then writes
     the file carrying it, so a file put back from an older copy is refused.
  2. **The door remembers every open id, and every recent one.** At start it makes a receipt for
     each open line, however old, and for each finished pair that Q12 would still hold: `Unsettled`
     for an open one, the recorded outcome for a finished pair. A run's receipt stays until
     the supervisor acknowledges it, after its ledger line is on disk.
  3. **After a restart a supervisor asks; it never sends a reserved id again.** It reads the receipt
     of each reserved id its ledger does not explain. `InFlight` or `Waiting` makes it wait for the
     receipt; only "none" means that id is spent.
- With these, a finished act is never done twice, and removing lines from either file buys nothing.

This file answers attack findings B1 and B2 and shows joint 8 of the review ("the supervisor, the
ledger and the act log") on paper. Words: `glossary.md`. Budgets by id: `quality-and-budgets.md`.

## 1. The four things that hold state

| Thing | Where | Written how | What it is |
|---|---|---|---|
| **Counters** (C) | app data, beside the allowance, under the allowance's keyed hash (core spec 8: `docs/specs/2026-12-01-atlas-core-architecture.md:1918,1924-1931`) | one file per run and one per playbook, each with one writer and its own generation in the keychain. Each write raises that file's generation, then replaces the file whole, full flush | the limit. Numbers that only rise. A run's file, written only by that run's supervisor: per task the high-water mark (attempt, step, try), the attempt last reported, the breaker; the run's spend. A playbook's file, written only by the clock of standing work: the last due time reserved and the runs today |
| **Ledger** (L) | `<vault>/.ontology-atlas/ledger.jsonl` | appended; the "started" line with a full flush, the rest without | the record, and the place a run resumes from: branch, worktree, process key, session id. Every line carries this installation's id |
| **Act log** (A) | app data | appended; "will do" with a full flush, the rest without | what the door did, by request id |
| **The present** (W) | the kernel, Git, the fact owners | | which agents live, which worktrees exist |

Which wins: the present outranks both files for "is it running"; the counters outrank the ledger
for "may it do more"; the ledger alone says where to resume.

**Why one writer and one generation per counters file.** "Raise the generation, then write the
file" is safe only for one writer. With two, one update is lost and a run pauses for nothing: A
raises to 5, B raises to 6 and writes, A writes its file carrying 5 over B's, and the file no longer
matches the keychain. A run has one supervisor (one actor per run, [processes.md](../processes.md)
3) and a playbook's due times have one clock, so each counters file has exactly one writer, and
its generation is its own. The allowance's generation is a third, raised only when the person
allows the playbook. A test refuses a second writer of either file (the write function takes the
file's owner token, which only that actor holds).

**Why the counters are not the ledger's fold.** The core spec decided it: "The ledger in the vault
is the record, not the counter", because any program of the person can write a vault file, "so that
deleting ledger lines buys nothing". A task agent runs a shell in a worktree of the same repository;
Git can roll the file back; a second computer can pull it.

## 2. Starting attempt n of task t, step by step

**R-STATE-1. A run reserves a step in its counters, under the keyed hash, before the step, and a
counter only rises.** *Held by.* The type: the supervisor can build a request id only from a
`Reservation` the counters returned; the suite of invariant I15.

| # | Who | Step | Durable? |
|---|---|---|---|
| 1 | supervisor | the keychain: raise the generation of this run's counters file; then C: raise the mark to (n, start, try 1), carrying that generation. Refused in code if n is past Q20, the breaker is open, or the allowance no longer covers the bot's current bytes and generation (R-BOT-5) | the keychain write returns, then full flush |
| 2 | supervisor | L: "will start", with the request id | written, not flushed |
| 3 | door | admit, offer if any, verify. Verify asks the owners: no hosted agent of this run lives in that worktree, and no program runs in it | |
| 4 | door | A: "will do", with this boot's id | full flush, before the effect |
| 5 | door | the effect: the agent program starts; its process key reaches the door before any wait | |
| 6 | door | A: "carrier", with the process key | written |
| 7 | door | settle: the agents' owner answers the conversation alive, at its revision r | |
| 8 | door | A: outcome `Done` | written |
| 9 | door | the receipt, carrying r, goes to the supervisor | |
| 10 | supervisor | L: "started", with the process key and the session id | full flush, before step 11 |
| 11 | supervisor | acknowledges the id; A: "acknowledged"; the door may now trim the pair | written |

## 3. A crash after each step

The app process ends (a crash, a forced quit, an update). At the next start the door reads A once,
then the supervisor reads C and folds L. "Reads the receipt" is the query; it never starts anything.

**R-STATE-2. At start the door makes a receipt for every request id in its kept log, and a run's
receipt stays until the run acknowledges it.** *Held by.* T21, with a crash after each step.
**R-STATE-3. After a restart a supervisor reads receipts; it never sends a reserved id again.**
*Held by.* The type: a `Reservation` is not rebuilt from a ledger line, and only `counters.reserve`
makes one; the scripted run.

| Crash after | C | L | A | W | The door holds | The supervisor does | Agents started in total |
|---|---|---|---|---|---|---|---|
| 0 | n−1 | nothing for n | nothing | nothing | no receipt | reserves n when the plan next says so | 0, then 1 |
| inside 1 | the keychain's generation raised; the file still n−1 | nothing for n | nothing | nothing | no receipt | the file's generation is behind the keychain's: the file is refused and the run pauses as section 4 says. Nothing was sent | 0 |
| 1 | n | nothing for n | nothing | nothing | no receipt | the newest reservation has no line and no receipt: writes "attempt n: lost before its start". n is spent. Reserves n+1 if the limit allows | 0, then 1 as n+1 |
| 2, 3 | n | will start | nothing | nothing | no receipt | the same: "lost before its start"; n is spent | 0, then 1 as n+1 |
| 4 | n | will start | will do | nothing, or the program was being started | `Unsettled(Restarted)`; then the door asks the agents' owner for that worktree. An agent of this run alive there gives `Done(SeenAfterRestart)`. The machine booted since the "will do" line (the line carries the boot's id) gives `Unsettled(Unnamed)`, closed at once as "ended with the machine; whether it started is not known": no process of an earlier boot lives, but the agent may have run and changed the worktree before the machine stopped, so this is never `did-not-start`. Anything else stays `Unsettled(Unnamed)`: a program may have been started and could not be named. An agent program runs in its own process group and can outlive the app (VERIFIED `acp/session.rs:446-450`), so "no agent seen" alone is never "did not" | reads the receipt. Closed by the reboot: attempt n is spent and counted, and n+1 may start. `Done`: writes "started" from the receipt. `Unsettled(Unnamed)`: pauses the task and asks the person, who sees the worktree and any program in it | at most 1 |
| 5, 6, 7 | n | will start | will do, carrier | the agent runs (under a keeper), or died with the app (before keepers) | the door asks the agents' owner by the carrier's process key: alive gives `Done(SeenAfterRestart)` at the owner's revision; an exit proof gives `Done`, and the conversation is ended or interrupted, which the engine's own rules decide | writes "started" from the receipt; then the attempt is live, or interrupted and resumed by `bot.md` 2.3 | 1 |
| 8, 9 | n | will start | will do, carrier, done | the same | `Done`, as recorded. **This is the case B1 found: the pair is finished, and a receipt is still made** | writes "started" from the receipt; acknowledges | 1 |
| 10 | n | will start, started | all but acknowledged | the same | `Done`, not acknowledged | the ledger explains the id: acknowledges it again | 1 |
| 11 | n | will start, started | all | the same | `Done`, acknowledged; kept until the log is trimmed | nothing | 1 |

The last column is the property test T21 holds: across both programs the effect port is called at
most once for one request id, **and the second program asks about that id** (the assertion B1 adds).

**A power cut** differs only where an unflushed line can be lost:

| Lost | Then | Result |
|---|---|---|
| L "will start" (step 2), with A "will do" on disk | row 1's files, but the door holds a receipt | the supervisor reads the receipt of its newest reservation before calling it lost, and adopts what it says. The boot's id on the "will do" line differs from this boot's, which proves every earlier process is gone, so `settled` says `Done`, or the closed `Unsettled(Unnamed)` of row 4 |
| A outcome or carrier (steps 6, 8) | row 4's files | as row 4, with one difference: an agent may have started at step 5 and died with the machine. The boot's id says nothing of an earlier boot runs, so attempt n is spent as "ended with the machine; whether it started is not known", never `did-not-start`, and n+1 may start |
| L "started" (step 10) | rows 8, 9 | as rows 8, 9 |
| L "started" (step 10) with A "acknowledged" on disk | cannot happen: step 10 is flushed before step 11 | |
| A "acknowledged" (step 11) | row 10 | acknowledged again |
| C (step 1) | cannot be lost after step 2 began: its flush returns first | |

So the last column of section 3 holds for a process crash. After a power cut between steps 5 and 8
it is **at most one agent alive, two started in total**, under two attempt ids, never both alive;
the second counts against the limit (Q20) like any attempt. Making it one would need a flush of the
carrier before the agent can do anything, which the agent's own start does not wait for. The model
of [joints.md](joints.md), J8, enumerates 2,704 scenarios (two crash points, four kinds of stop,
the ledger kept or deleted, the counters kept or put back): none runs an id twice, runs a spent id,
loses a finished act, says "did not start" of an agent that ran, or passes the limit; 104 power cuts
start two agents in total.

### 3.1 The supervisor restarted while the app stays up

The restart guard restarts a supervisor that panicked (processes.md 3.1). The app, the door and its
in-flight table live on, and an act the supervisor sent goes on without it: a waiting act belongs to
its card, and from the log step on the door's own task carries it.

| The supervisor stopped | The query answers | The supervisor does |
|---|---|---|
| after step 1 or 2, before it sent the act | none | "lost before its start"; n is spent, n+1 if the limit allows |
| at step 3, the act waiting on a card | `Waiting(card)` | waits; when the person answers, the receipt says what happened. Under record D5 this is the usual case, not an edge |
| at steps 4 to 8, the act on the door's task | `InFlight`, then the receipt | waits; then as rows 4 to 9 |
| at step 9 or later | the receipt | as rows 8 to 11 |

Without the two middle answers the restarted supervisor spends an id whose card the person can still
press, reserves n+1, and the first card then starts an agent under a spent id beside the second (J8:
56 scenarios, every one a supervisor restart).

## 4. When the files disagree for another reason

**R-STATE-4. Every ledger line carries the installation's id, and a fold uses only its own
installation's lines for state.** *Held by.* The type: the line constructor takes the id.
**R-STATE-5. Where the counters and the ledger disagree beyond the newest reservation, the counters
win and the run pauses with one sentence.** *Held by.* One suite case per row of this table.

| What the supervisor finds | Cause | What it does |
|---|---|---|
| the mark is ahead of the ledger by its newest reservation only, and the door has no receipt | a crash at step 1 to 3, **or** lines removed after the pair was trimmed. The two cannot be told apart | the reservation is spent. Nothing is sent again. Removing lines bought nothing |
| the ledger lacks a line that a receipt still records | lines removed, or the file rolled back, soon after the act | the run pauses: "The ledger of this run changed outside Atlas." The person can end the run and keep its branches, or restore the file and check again |
| the ledger explains fewer attempts than the mark by more than the newest reservation; or a run the counters call ended is in flight in the ledger | lines removed; a checkout, a pull or a reset rolled the file back | the same pause. The counters win: no attempt past Q20, no second report, no second run for a reserved due time |
| a hosted agent of this run is alive and no ledger line explains it | lines removed while it ran | the same pause; the person can end the agent. The door's verify step already refuses a second agent in that worktree, whatever the files say |
| lines with another installation's id | a vault shared by two computers | ignored for state, shown as that computer's record. Nothing is resumed from them |
| the ledger changed while the supervisor ran | Git wrote the file under it | every append names the size and identity the supervisor last saw (`persistence.md` R-PERS-3); a mismatch makes it fold again, and the rows above apply |
| the counters' generation is not the keychain's | an older copy put back (a task agent's shell running `cp`, a backup, a sync), or a crash between the two writes of step 1 | the run pauses: "The counters of this run do not match this computer's record." The file is never read for limits; the person can end the run or allow it again, which writes a new generation |
| the counters fail their keyed hash | another program wrote them | as the core spec says for an allowance: the playbook shows as "new on this computer", and nothing runs unattended until the person allows it again |

## 5. The other steps of a run

Each follows section 2: reservation in C, line in L, act through the door, line in L, acknowledge.

| Step | The reservation in C | What "no receipt" means after a restart | What the present adds |
|---|---|---|---|
| prompt a task agent or the planner | the mark's step part | the prompt never left Atlas. Its content goes out under a new id: a planner's reports stay in the report queue | a prompt whose write was in progress is `Unsettled`; the conversation is interrupted and the engine's rules apply |
| end a task agent | the mark's step part | not ended by Atlas. The owner says whether it lives, and the supervisor reserves a new end step if it does | an exit proof makes any end `Done` |
| resume an interrupted attempt | the resumes of that attempt, bounded by Q42 | the resume is spent, and counts | the four conditions of `bot.md` 2.3, with the old agent's process key taken from the ledger's "started" line of this installation |
| a task agent's report | the attempt last reported, raised when the report is accepted | the report was not accepted; the agent may report once | a second report for an attempt at or below the number is refused, whatever the ledger says |
| a due time | the last due time reserved for that playbook | the run did not start; that due time is spent, as one late run is better than two | |
| the breaker | set when attempts reach Q20; no step clears it | | only the person's act raises the ceiling it counts against |

## 6. What this costs, and what it does not cover

- **Cost.** Two more flushed writes per reserved step, the reservation and the ledger's "started",
  each one flush (M14), and one keychain write (Q54). A step of a run takes seconds to minutes.
- **A spent reservation.** A crash in the window between step 1 and step 4 costs one attempt of Q20
  without running it. The window is one flush and the door's admit and verify. This is the price of
  never sending a reserved id twice, and it is the safe direction.
- **Not covered.** A program that removes lines from the act log and the ledger, **and** ends the
  app between step 5 and step 10, can make one attempt's start unrecorded. It then costs that
  program nothing and gains it nothing: the reservation is spent, and verify refuses a second agent while
  the first lives.
- **Receipts kept.** A supervisor has at most one unacknowledged act per conversation it drives, so
  a run holds at most Q20's width plus one. A run whose vault is never opened again keeps them
  until its folder is unlisted, when its state is deleted with the folder's.

## 7. Numbers

This file's numbers (`ct-1` to `ct-4`) are in [quality-and-budgets.md](../quality-and-budgets.md), section 8, with the package's other numbers.
