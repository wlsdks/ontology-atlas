---
title: "Concurrency: one pattern"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Concurrency: one pattern

**In one minute.** Long-lived work is an *actor*: one task that owns its state and reads one bounded
inbox. Work that waits on the disk or on a program runs on one bounded blocking pool, with a
deadline. Nobody waits without a deadline, no queue is unbounded, no lock is held across a wait,
and time is read from one clock port. The rules are held by a lint file for new crates and by
a list of names for old code (R8). Words: [glossary.md](glossary.md). Numbers:
[quality-and-budgets.md](quality-and-budgets.md). Which actors exist and who restarts them:
[processes.md](processes.md).

**What runs today.** `actor-kit` holds the lane, the owner side of a stream, the bound on what may run at once (`Slots`) and the word for
what is known. No owner needs an inbox today, so none is built, and no restart guard exists. A fetch and an act run on the blocking pool through the door, and an older command through
`blocking.rs` of `actor-kit`.

## 1. What was wrong on 2026-12-21

(Counted then. What is left of the static locks, thread starts and queues without a bound is `waits` in
`src-tauri/shrinking-lists.toml`, R8, and a new one fails.)

The app crate had several patterns side by side, and nothing chose between them (N10):

| Pattern | Count | The trouble |
|---|---|---|
| blocking in place on a runtime thread | 132 | holds a runtime worker for as long as the disk or a program takes |
| calls into the blocking pool | 81 | fine, but with no shared bound or deadline |
| threads spawned by hand, outside tests | 49 | four per conversation (N9); nothing counts or names them |
| static locks | 78 | process-wide state keyed by nothing; see [facts.md](facts.md), section 1 |
| `try_lock` | 18 | "busy" is answered as "nothing", which a caller can read as a fact |
| unbounded channels, against 11 bounded | 31 | a slow consumer grows memory without limit |
| a flag used as a lock | `worktree-files/src/activity.rs` | no guard: a panic left it set for the life of the app. Since S01 it is cleared however the read ends |

The installed app held 72 threads in one reading (M3).

## 2. The pattern

```
                        ┌───────────────── restart guard ────────────────┐
                        │ starts every actor; restarts one that fails (Q11)
                        ▼
   inbox (bounded, Q10) ──► ACTOR: one async task, owns its state, no lock
        ▲    overflow rule:        │            │              │
        │    coalesce | gap |      │ send       │ publish      │ run_blocking(class, deadline, work)
        │    refuse                ▼            ▼              ▼
   other actors,            another actor's   revision     BLOCKING POOL, one for the app
   lanes, the door          inbox (never      (a watch)    a bound per class: Git, disk, program
                            waits for its                       │
                            answer)                             ▼
                                                           the disk, a program, the kernel
```

### 2.1 The six rules

| # | Rule | Why |
|---|---|---|
| **C1** | **State that lives long has one owner.** An owner whose steps cannot wait is a value behind one short lock ([processes.md](processes.md), section 3); an owner that waits is an actor: one async task, and others send messages. No new static lock | one owner is invariant I1 in code; a lock shared by callers is how facts got keyed by nothing |
| **C2** | **Every inbox, where there is one, is bounded and says what overflow does**: coalesce (only the latest matters), gap (tell the owner something was missed), or refuse (the sender gets `act-busy`) | invariants I10 and I16. No service crate can make a queue without a bound. The first inbox takes its rule in its constructor. Which rule fits which queue is argued in [events.md](events.md), section 11.3 |
| **C3** | **An actor never waits for another actor's answer.** It sends and goes on; the answer comes back as a message | two actors waiting on each other is the only way this pattern can deadlock |
| **C4** | **Anything that can block runs through one function**, `run_blocking(class, deadline, work)`, on the one blocking pool, with a bound per class | one place to bound, time and count; a runtime worker is never held. Not built as one function: a fetch is bounded by `Slots` in `actor-kit` and by its own deadline |
| **C5** | **Every wait on something outside has a deadline, made by the clock port, and expiry is a named outcome**, never silence. For a program, expiry ends its process group | invariant I10. One ask has one deadline: every read under it is given what is left of the same budget, so five reads in a row cannot take five deadlines |
| **C6** | **Cancellation runs down a tree, for reads, turns and attempts.** The app holds a root token; an actor, a turn and an attempt each hold a child. Ending the parent ends the children. **An act hangs from the root alone**, never from its caller | a closed window, a cancelled turn and a quit are then one mechanism; a half-done act is never cut because someone stopped looking |

Two rules that belong to other invariants live in the same lint file: no lock held across a wait,
and time read only from the clock port (invariant I17).

### 2.2 Which thread runs what

The kind of thing decides, never its author:

| Thing | Runs on |
|---|---|
| an actor | an async task on the runtime Tauri already starts |
| a query | the caller's async task; it reads an owner's present and returns |
| a fetch | the blocking pool, in one of the two slots its operation has for that subject (`Slots` in `actor-kit`) |
| a lane's read | the blocking pool; the lane moves its source into the read, so it has one at a time |
| an act, from its log step on | a task the door owns, a child of the root token only. The caller waits for the result and may go away ([acts.md](acts.md), section 4). A `perform` that touches the disk or a program still goes through `run_blocking` from there |
| parsing one line or one tail larger than Q41 | the blocking pool, through `run_blocking`. An agent's line may be as large as N21, and parsing it on an async task would hold a runtime worker that long. Parsing a session-file tail belongs to the lane's read, not to the owner's fold |
| a wait the kernel offers only as a blocking call (the exit notices of M4, a terminal's read in a keeper) | a dedicated thread, on a named list with its reason |

A fresh OS thread is therefore an exception with a name, not a habit. The list is to start with
one entry in the app process, the kernel's exit-notice queue; today the thread starts of the app crate stand in
`waits`.

### 2.3 Classes of blocking work

| Class | Bound at once | Deadline |
|---|---|---|
| a fetch: each operation is a class of its own | 2 for each subject (`Fetch::subject`: for Running, the repository), 8 in all | the operation's `DEADLINE`, counted from the ask, so waiting for a slot spends it |
| Git | Q4 | Q5 |
| a session-file or vault read | Q50 | per read, by size cap (N16) |
| starting a program and waiting for it | per caller | each call names one; there is no default |

A bound per class means a burst of one kind cannot starve another: fifty dirty worktrees do not
delay a vault read.

**When a class is full.** Work past the bound waits in that class's own short queue. A fetch waits
there no longer than its own deadline and is then told `deadline-passed`, so its queue is bounded by
time and needs no `act-busy`. A lane's read is skipped, counted and shown as an age ([events.md](events.md), section 7; [failure-modes.md](failure-modes.md)
5.3). An act is never queued behind a full class: it is refused with `act-busy` before its log line.

**A slot is free when the work returns, not when its deadline passes.** A program can be ended at
its deadline, so its slot comes back. A file read cannot: a vault in a network or cloud folder can
hold a thread as long as it likes, and opening without blocking (`session_files/tail.rs:41-51`) does
not bound a read of a regular file. So the caller gets `deadline-passed` (class `not-now`) at the deadline, and the slot
stays taken until the work returns. If slots were handed back at the deadline the bound would be
untrue and threads would pile up. With both slots of a subject held, each later ask about it is told
at its deadline, and the operation goes on answering about every other subject. A dead mount then
costs one repository its answers and two threads: with 600 asks of a reader that never returns, two
threads are held; without slots, all 512 of the pool were. Once four names hang, the eight are held
and that operation answers nobody; the other operations go on. A subject is the text as asked, so one
repository can be three names: the chosen folder, Git's root and the open folder.

**The second slot helps only a reader with no lock of its own.** Activity and the session list
read one at a time across the app and answer `null` while one of theirs hangs, whatever its
repository. The field and the file pulse wait for their lock and look at no budget there, so a second
ask holds the second slot too. Load had such a lock until S05d gave it a lane.

**A late part is unknown, and the rest leaves in time.** A reader gives each part a share of its
budget (`Budget::share`), less than what is left, so its answer is out before the door's deadline.
What was answered is kept and the next ask reads only the rest. An answer says whether it is `whole`:
`false` while a part is late. The board without its late part stands for a minute like any other, so
every reader of it asks Git once. The whole read is late only when nothing useful was read:

| Fetch | Late as a whole without | Unknown on its own |
|---|---|---|
| `work_status_read` | the list of worktrees | the base, a head's last commit, its commits beyond the base, the base's own line |
| `work_status_activity` | any answer at all | the uncommitted files, the subjects, behind, unpushed, the committed files |
| `work_status_field` and its lights | the names of at least one worktree | the names of any other, which is left out by name |
| `work_status_file_pulse` | nothing: the counts are in memory | a change Git gave no verdict on, which waits; the longest wait goes first |
| `work_status_agent_sessions` | nothing: it keeps the rows of its last list | the list, which has ten seconds of its own |

**Late, refused and unknown are three things.** Late says nothing about the repository, and is asked for
again. A config read that did not end is late, whatever limit ended it. Refused is Git's answer: the
part is unknown and `whole` stays `true`. A branch with no history in common with the base is one.

**On the page** a late read says nothing, so what was shown stays, and the read is asked for again after
the pause its failure names, counted from its end (`late-read.ts`), or at once when a folder that did not answer is back. It
never becomes an empty answer or a folder that was not allowed. What stays says that it is old: the board
its age, Resources dimmed figures and no Stop, For you the sentence that sessions were not read. A push
question shows no count from before a late read.

## 3. Why

**Problem.** Several concurrency patterns coexist with no rule, so each new feature picks one, and
the cost shows up as hung commands, unbounded memory and state nobody owns.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's mix** | − a hang or a panic can silence a fact for good; memory can grow without bound | − threads per conversation; 72 threads in one reading | ++ | − timing-dependent | − each author chooses again |
| **B. Shared state behind locks, async everywhere** | − a lock across a wait deadlocks or stalls; ownership stays unclear | + | 0 | − hard to test orderings | 0 |
| **C. Actors on the existing runtime, one blocking pool, deadlines** (chosen) | ++ bounded everywhere; expiry is an outcome; a failed actor is restarted or its topics say unknown | ++ no thread per conversation or agent; the runtime is the one Tauri already runs | + new crates start under the lint; old code falls by ratchet (R8) | ++ an actor is driven by messages and a test clock | ++ one pattern to learn |
| **D. An actor framework from a library** (one that restarts failed actors exists, SOURCE styles S29) | + | − a new dependency in every service crate, for what a task, a bounded channel and a watch on the existing runtime already give | 0 | + | 0 its own ideas to learn |
| **E. One OS thread per component** | + simple to reason about | −− threads grow with agents | + | 0 | 0 |

**Evidence.** N10's counts. The flag at `activity.rs:47`. The runtime and its parts are already
dependencies: `tokio` with `rt-multi-thread`, `sync`, `time`, `process` (VERIFIED
`src-tauri/Cargo.toml`), so C adds no dependency; an actor is a task, a bounded channel and a
watch. The repository already holds a rule by lint in exactly this way: `src-tauri/clippy.toml`
refuses named types and methods outside their one allowed place, and `vault-agent/src/llm/agent_turn.rs` denies
them for its whole module.

Outside evidence for the pattern and for its two sharpest rules:

- SOURCE styles S19: in Rust an actor is a task that owns its state, plus a handle that holds a
  bounded sender. The same source names the two hazards rules C3 and C6 exist for: two actors each
  waiting to send into the other's full queue block for ever, and actors that keep each other's
  senders alive never end.
- SOURCE styles S6, systems S19: a restart guard (the source calls it a supervisor) restarts a child by a declared rule, caps restarts in a window, and then gives up upward instead of looping. Q11 is that cap.
- SOURCE styles S29: with panics set to abort, a panic ends the program before any restart guard sees it. The release profile keeps unwinding on purpose (VERIFIED `src-tauri/Cargo.toml:386-388`: "a
  panic inside one command fails that command and leaves the window standing"). The restart guard
  depends on that line; a test that plants a panic in an actor fails if the profile ever changes.

**Why C wins over D.** A framework would add a dependency and a vocabulary for something that is
three primitives we already link. The owner's rule is that every dependency carries its evidence;
none was found that this pattern lacks.

**What would make us switch.** A measured stall of the runtime's workers by actors that compute for
long: then that actor gets its own thread, by name, on section 2.2's list. That is a change of one
row, not of the pattern.

## 4. How it is held

| Mechanism | What it refuses | Where |
|---|---|---|
| a lint file shared by every service crate | an unbounded channel; `std::thread::spawn`; blocking in place; waiting on a program with no deadline; a static lock; reading the time outside the clock port | `cargo clippy`; the technique of `src-tauri/clippy.toml` |
| the inbox constructor, with the first inbox | an inbox with no overflow rule | the type |
| R8 | a new static lock, thread start or queue without a bound in the app crate that is not on its list | `source-rules/tests/structure_rules/waits.rs` |
| a test of the restart guard, with the first actor that restarts | an actor that fails more often than Q11 and is still restarted | unit test with a failing actor |
| the fleet gate | a thread count that grows with agents (Q17) | [quality-and-budgets.md](quality-and-budgets.md), section 5 |

Old code is not rewritten for this file's sake. A family moves to the pattern when it moves into
its service crate, for its own reasons; until then the list only stops new ones.
