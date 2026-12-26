---
title: "Facts: one owner, one lane per source, read under a lease"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Facts: one owner, one lane per source, read under a lease

**In one minute.** A fact about the computer has one *fact owner*, a Rust actor. Each source is read
by one *lane*: one read at a time, with its own deadline. A lane paces itself from the lease table, on the clock port's one grid (a *beat*),
and no part waits for another's read. A source is read only while a *lease* is alive: a visible screen holds
one, and later an allowed run may. Owners keep the present, number it and publish signals; a
consumer asks the owner with a query. The page keeps two timers, both [detail/page-joint.md](detail/page-joint.md) R-PAGE-14's: the lease renewal, and the ticker that redraws ages.
Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

**What runs today.** `machine-facts` owns the process table and load, each on one lane, and a lane reads when
it is asked. Everything here on leases, the hub, topics, revisions and fact sheets waits with S08,
`repository-state` and the Git lane with S07, and both are refused until a number reopens them; `agent-facts`
and its resolver were not needed by S09, which keeps the last word of each source instead (`session-reading/src/agent_sessions/` and
`agent_roll.rs` in the app crate). A rule marked *Withdrawn with* is the plan for
that day, and holds nothing now.

## 1. What was wrong on 2026-12-21

| Fault | Evidence |
|---|---|
| The page drives every read with its own timers | five timers (N6); 114 calls an idle minute, 126 with Sessions open (N17) |
| One source is read several times for one screen | the process listing runs inside three commands with no shared result: VERIFIED `work-screen/src/work_status.rs:84,114,143`, `agent_processes.rs:281-282` |
| Caches are one per process, not one per repository | VERIFIED `agent_sessions.rs:134` (`READER`), `file_pulse.rs:72` (`WATCHER`). Load's went in S05d: its reading names no repository |
| Every read command takes one repository path | VERIFIED at `abd83933b4` `work-screen/src/work_status.rs:72-290`: fourteen commands, seven of them (the reads) take `repository_path: String`, the other seven are switches or `work_status_command_line` |
| A Git read can hang for ever | VERIFIED `agents-at-work/src/git_read.rs:23-28`: `.output()` with no deadline, while a runner with one exists at `git/runner.rs:185-248` |
| One stuck read silences a whole kind of fact | the `READING` flag has no guard: a panic between its swap and its store, or a hung Git read, turns every later activity read into "none" for the life of the app. VERIFIED at `abd83933b4` `worktree-files/src/activity.rs:47,137,170` |
| The page joins the facts and decides the state | audit finding 4 |
| The lease existed, but only by accident | the file watcher stops when the page stops asking: VERIFIED `file_pulse.rs:35` (`ASK_LAPSE_MS`) |

Repaired since: one lane lists the processes for all who ask (S05c), every Git read has a deadline and the
flag is cleared however its read ends (S01), and a worktree nothing changed in is not read (S06). The page's
timers and its joins stand.

What was already right and is kept: bounded reads of session files (N16), tail cursors with file
identity (`tail.rs:13-21`), "an ask that finds a read in flight answers at once"
(`agent_sessions.rs:131-133`), one masking rule in Rust, and reads only on a person's screen.

## 2. The design

```
                    leases: who needs which topic, how fresh
                                   │
   ┌───────────────────────────────▼──────────────────────────────┐
   │ LEASE TABLE + CLOCK PORT   each lane asks what is wanted and   │
   │        wakes on one grid (a beat). No actor paces the lanes.   │
   └───┬───────────────┬────────────────┬───────────────┬──────────┘
       ▼               ▼                ▼               ▼              lanes: one read in
   process lane    Git lane, one    session-file    session-list       flight each, own
   (one listing)   per repository   lane            lane               deadline (Q26)
       │               │                │               │
   process table   git, on file     session files   the agent tool's   ◄── sources (outside)
   + exit notices  notices                          own list program
       │ one full read, to both          │               │
   ┌───▼────────┐  ┌──────────────┐  ┌──▼───────────────▼──┐   observations pushed by the
   │ machine-   │  │ repository-  │  │ agent-facts          │◄─ turn engine and the keepers
   │ facts      │  │ state        │  │ (holds the resolver) │   (no read needed)
   └───┬────────┘  └───┬──────────┘  └──┬──────────────────┘
       └──── topic + revision ───────────┘
                      │ signals ──► page · supervisor · compositions
        queries ──────┘  tower_agents, tower_worktrees, tower_machine …
```

### 2.1 Three owners

| Owner (service crate) | Topics | Lanes that feed it | Pushed or sampled |
|---|---|---|---|
| `machine-facts` | `Machine` (load, memory, verdict), `Jobs` (long programs, ports) | the process lane; the load lane, which reads the process table from the owner | sampled; exits pushed by the kernel for tracked process keys (M4) |
| `repository-state` | `Worktrees { repository }` (list, branch, status, ahead, merged, conflicts, lock) | one Git lane per repository; file notices | pushed by notices, then a bounded read; one full pass when a lease opens |
| `agent-facts` | `Agents { repository }`, `AgentsElsewhere` (agents in folders not granted) | the process lane, the session-file lane, the session-list lane | sampled; conversations and terminal sessions push their own observations |

The owners never call each other (invariant I13). The process lane hands the same full read to
`machine-facts` and `agent-facts`, so both speak of the same instant. Where one answer needs two
owners, as the Running board does, a composition in the app crate joins two queries' answers.

**As built in S05c.** `machine-facts` owns the process table: the person's processes, the folders of an
agent's command tree and the `login` above each agent, all from one listing. The board, the session list
and the fingerprint ask it (`src-tauri/crates/machine-facts/src/process_table.rs`). Stop, Cleanup and the
Windows job keep a listing of their own: that is verification just before an act (R-FACT-5), not a
second owner. There is no `agent-facts`: S09 landed without it. Nothing in the crate can be printed or serialized, because
a table names folders.

**As built in S05d.** Load is the crate's second lane (`src-tauri/crates/machine-facts/src/load.rs`). A
reading takes the owner's table, so a board ask with load lists once, and names processes only: no
repository, worktree or page. The app crate joins one reading with each ask
(`src-tauri/crates/computer-load/src/load.rs`), so an ask never empties another's. The lane exists only while
load is switched on; off drops it and waits until it is gone (R-FACT-7), four seconds at most, and
no other starts before that. A table that does not come is no miss of load's own, so it adds no rest. The join says of
each port whether its server may be stopped; the offer is made at the press, of a listing of its own.

**R-FACT-1. The process lane makes one full read per round and hands it to both owners that use
it.** One question takes no shared reading: before a terminal ends, `Running::commands_under` asks for one that began since
(`Lane::ask_anew`), which then serves the others too. *Held by.* A suite with a counting process source (Q3).

### 2.2 The lanes and their pace

**There is no beat actor.** Until the review of 2026-12-21 one actor paced every lane; each of its
three jobs already had another owner, so it went ([detail/attack-answers.md](detail/attack-answers.md),
section 3.1). A lane asks the lease table which of its topics are wanted and how fresh (Q7), and
sleeps on the clock port until its source is next due. Due times lie on one grid, so lanes that are
due together wake together: that shared round is a *beat*. Standing work wakes itself for the next
due time of an allowed job, so a job waiting for 09:00 is woken with no screen open. With no lease
and no allowed standing job no lane has a timer (Q2). A due time is the one place besides display
where the wall clock decides (record `0e82da66`); ages stay on the awake clock. The clock port holds
both clocks and so is the one part that can see a jump between them: a jump says "the computer
slept" (invariant I17; [state-and-recovery.md](state-and-recovery.md) owns what follows from it).

**Until S08 a lane reads when it is asked** and shares a reading younger than its source's shared age
(1 s for the process table, 4 s for load), because nothing says who is looking. The leases and
the pace described above are S08's, refused until the number in its entry reopens it
([migration.md](migration.md)).

**As built in S05c** (`src-tauri/crates/actor-kit/src/lane.rs`), a lane also keeps what it read and says how it is known, `Yes`, `AsOf` with the reason, or `Unknown`; a table that is replaced whole needs no owner beside its lane.

**A lane** is one worker for one source. It runs one read at a time, on the blocking pool, with its
own deadline. A due time that finds the lane busy is skipped and counted (Q26): reads never queue
behind a slow one. When a read ends, the lane hands the result to every owner that uses it. A read that passes its deadline, fails or panics is one *miss*: it hands no facts, and the lane rests longer after each (Q40) and never gives up. The owner judges by age when it is asked: within the source's bound the last value is "known as of" with the basis `Behind`; past it the answer is unknown, with the miss as the reason, or `Silent` when the lane has said nothing at all. A sampled source needs no gap for a miss, because its next full read replaces the last one.

**R-FACT-2. A lane runs one read at a time; a due read that finds it busy is skipped and counted,
never queued.** *Held by.* The lane's type and a suite with a slow scripted source (Q26).
**R-FACT-3. A read that is late, fails or panics is one miss: it hands no facts, the lane rests
longer after each, and the age of the last value decides what is said.** *Held by.* A suite with a scripted source that hangs, then fails.

Why lanes and not "one reader reads each source in turn": the deadlines differ a thousandfold. A listing takes
2.4 ms (M1); the session list may take 10 s (`agent_sessions.rs:139`); Git may take its whole
deadline (Q5). A round that ended only when its reads ended would make process facts as stale as the
slowest source.

**Git** is the costly source: one status is 50 to 94 ms (M2). So it is never read on a short timer.
A file notice marks one worktree dirty. The repository's lane reads its dirty worktrees as one
batch, with a bound on Git processes at once across the app, and at most once per worktree in a
short window (Q4, Q7). Each Git process has its own deadline, so a hung worktree costs one slot for
that long and nothing else. One repository's lane never waits on another's.

**R-FACT-4. Withdrawn with S07: Git is never read on a timer: a file notice marks a worktree dirty, the repository's
lane reads its dirty worktrees as one batch, and one repository's lane never waits on another's.**
*Would be held by.* A suite on the 50-worktree fixture (Q4).

### 2.3 Leases

A lease names its holder, the topics it wants and how fresh.

| Holder | When it holds | Freshness | Record |
|---|---|---|---|
| a screen | while its route is mounted and the page is visible; renewed on a timer, dropped at once when the page hides (Q6) | live (Q7) | none new: this is "only while visible" (`236a2b21`, `a4745bcf`, `37ad7ca2`), stated as a mechanism |
| a run | for the life of a run the person started and allowed: from its start until it ends, is paused or is stopped. Only the status of its own task agents and their worktrees | slow | **record D3**, decided by the owner on 2026-12-21: it reads while no screen shows |

**A fresh read is not a lease.** The act door needs the world as it is now, twice: to verify a
target just before the effect, and to settle it after ([acts.md](acts.md), section 4). It asks the
target's owner for a *fresh read*: the owner's own read function for that one target, called
directly with the act's deadline, inside the class bound of `run_blocking`. It is not a "read now"
message, because a lane skips a read while it is busy (Q26) and verify may not be skipped. It holds
no lease and leaves nothing behind that reads again. The owner folds what the fresh read found into
its present, exactly as a lane's read is folded, and raises the topic's revision if anything
changed; the door gets that revision back. So the door, the page and an agent never hold two
answers to one fact: the fresh read is one more reading by the one owner (invariant I1), and the
receipt names the revision every consumer will see.

**R-FACT-5. Withdrawn with S08: A fresh read is not a lease: verify and settle call the owner's own read function for
one target, the owner folds the result into its present, and the door gets the revision back.**
*Would be held by.* The door suite with counting sources.

**How this fits "read only while visible".** While only screens hold leases, the behaviour those
three records promise is kept exactly, and it gains the test it lacked: counting sources see no read
once the lease is gone (invariant I9, budget Q2). What those records do not cover is a bot that
supervises while Running is hidden. That is another reader under another consent, the bot's
allowance, so it has its own record (D3) and its own switch. The lease is bound to the run: when the
run ends, is paused or is stopped, the lease is dropped at once and the reading stops. Nothing else
reads while hidden. A run that a time trigger started with no press holds no lease until the owner
says it may ([decisions.md](decisions.md), D3).
Today's Settings switches still win: with the session-list switch off, no lease of any holder reads
it, and a run sees unknown.

**R-FACT-6. A run's lease ends at once when the run ends, is paused or is stopped.** *Held by.*
A suite with counting sources.
**R-FACT-7. A Settings switch that turns a source off wins over every lease.** *Held by.* A suite:
with the switch off, no holder's lease reads the source.

**What the person loses while hidden, and gets back.** An outside agent that ends while nothing is
leased is not seen at that moment. On return the first read of its session file carries the
records' own times, so the row says when it finished, and the stretch with no reading is drawn as
unknown (the Running spec's own rule). Atlas's own conversations need no read at all: the turn
engine pushes their observations, hidden or not.

**Exit notices end with the lease.** A registered exit notice for an outside agent is a standing
subscription in the kernel. Kept while Running is hidden, it would tell Atlas of an outside agent's
end while hidden, which record `236a2b21` rules out. **R-FACT-8. Withdrawn with S08: Exit notices for outside agents are dropped with the lease.** *Would be held by.* A suite:
after the last lease ends, zero watchers (Q6). On
return the full read and one probe per tracked process key settle each
([state-and-recovery.md](state-and-recovery.md), section 5.1).

### 2.4 Reaching a consumer

- An owner publishes `(topic, revision)`. [events.md](events.md) owns the delivery rule.
- A consumer asks a query, for example `tower_agents { repository }`. The reply is a fact sheet and
  carries the revisions it was built from. A reply older than what the consumer has seen is dropped.
- A fact sheet has a ceiling in bytes, tested on the fleet fixture (Q9). Anything that grows without
  a ceiling is a stream or a fetch (core spec 5.6, kept).
- The same query serves the page, a run and, where the authority table allows, an agent in a turn.
  No caller has its own copy ([acts.md](acts.md), section 2).

**R-FACT-9. Withdrawn with S08: A reply older than what the consumer has seen is dropped.** *Would be held by.* The client's
suite.
**R-FACT-10. Withdrawn with S08: A fact sheet has a ceiling in bytes; what grows without one is a stream or a fetch.**
*Would be held by.* A count on the fleet fixture (Q9).

### 2.5 Keys

Every tower topic is keyed by `RepositoryId`, which Consent mints when a checkout is granted (core
spec 3.6). That id does not exist, since S07 was to add it and is refused; owners key by the canonical granted root, which Rust
already proves on every call (`work-screen/src/work_status.rs:62`). The key is never "the current repository":
Rust has no such thing. **R-FACT-11. Withdrawn with S07: A tower topic is keyed by `RepositoryId`, the canonical
granted root until S07, never by "the current repository".** *Would be held by.* The type.

## 3. Why

**Problem.** Facts are pulled by whichever screen is visible, read more than once, cached per
process and joined in the page, so a second repository, a second consumer or a bot breaks them.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: commands read on the page's timers | − a hung Git read hangs a command and can silence a kind of fact for good; the wrong repository's sample can be answered | − 102 calls an idle minute; three listings an ask | ++ nothing changes | − needs a page to drive it | −− a new read touches 9 to about 20 files (N15) |
| **B. One store in the page**: a TypeScript cache with one timer | − still no owner in Rust; a bot cannot use it | 0 fewer calls, the same reads | + page only | − page tests only | − the rule stays in TypeScript, against `AGENTS.md` |
| **C. Owners in Rust, lanes that pace themselves on one grid, leases** (chosen) | ++ one reader per source; a deadline each; a gap and unknown on failure | ++ one listing a round (2.4 ms, M1); zero with no lease | 0 five slices, each ships alone (S05 to S09; S07 and S08 are refused since) | ++ counting sources and a test clock, no window | ++ a new read is a fold and one operation file |
| **D. An always-on sampler**: read in the background, no leases | + simple | −− reads while nobody looks, which three records forbid | + | + | + |
| **E. One loop that reads every source in turn** | − process facts wait behind a 10 s read | + | 0 | + | + |

**Evidence.** The faults of section 1, each VERIFIED. M1: a full listing is 2.4 ms of CPU, so one a
round costs 0.05 % of a core at Q7's pace, and sharing it removes two of three. M2: Git cannot be
polled. M4: the kernel pushes exits, so "did it end" needs no poll. SOURCE runtime S14: a window that
subscribes to the smallest part it needs, with writers marking what changed, held at scale by a
ratchet; topics keyed by repository are that idea in our own shape. Our own watcher already answers
a burst it cannot follow with a reset instead of silence (`surfaces.md`, "Folder watch"), which is
the gap rule in one place; lanes make it the rule everywhere.

**Why C wins.** It is the only one that gives a bot and the page the same facts, and the only one
where "nothing is read while hidden" is a test instead of a habit of the page. E was this package's
first draft; it lost in discussion to the difference in deadlines.

**What would make us switch.** A source that must be read with no lease alive: then D for that one
source, by a record. Or wake-ups with three leased lanes measured at more than twice those of one timer at the shortest
period: then a shared tick returns, as a function of the clock port, still not an actor.

## 4. Language and cost

Rust, because the three owners are exactly what `AGENTS.md` assigns to it: work that grows with the
number of agents and worktrees, rules the app and agents share, and file access. What Rust buys
here, measured: a whole process listing in 2.4 ms with no child process (M1), exits pushed by the
kernel (M4), and bounded tail reads of files that are often 100 MB (M7). The page keeps drawing and
one renewal timer.

## 5. What moves

| On 2026-12-21 | Becomes | Slice |
|---|---|---|
| `agents-at-work/src/agent_processes.rs`, `load.rs`; the system calls, in `machine-calls` since S05b | `machine-calls` (foundation: the only crate that lists or signals a process), the process and load lanes and `machine-facts` | S05b, S05c, S05d |
| the page's timers as the thing that keeps a watcher alive | leases | S08, refused for now |
| `work-screen/src/work_status/worktrees.rs`, `activity.rs`, `git_read.rs`, `file_pulse.rs` | the Git lanes and `repository-state` | S07, refused for now |
| fourteen `work_status_*` commands (and four cleanup commands) | operations in the catalogue: fetches and three acts today, queries with S08 | S04, S05, S10; S08, refused for now |
| the page's five timers and its joins (`running-board.ts`, `work-tracks.ts`, `use-for-you-sources.ts`) | the lease renewal, the page's store of fact sheets, and the resolver in Rust | S08, refused for now |
| `session-reading/src/agent_sessions/` | the last word of each source is held and told as of when (built); the two session lanes and `agent-facts` | S09; the rest with S08 |

Every feature Running has today is kept through each slice: the same fields reach the page, first
from the same commands answered out of the owners, then from the queries.
