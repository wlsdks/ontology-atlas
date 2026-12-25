---
title: "State and recovery: one resolver, and unknown as a value"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# State and recovery: one resolver, and unknown as a value

**In one minute.**

- What Atlas says about an agent (its **status**) is decided in one place: the **resolver**, a pure
  Rust function in the rule crate `agent-status`, which `agent-facts` calls. Every source only hands it observations. The page translates
  the result and decides nothing.
- A status answers three questions separately: is it alive, is it working, does it wait for the
  person. Each answer is either a value with the source that said it, or **unknown** with the
  reason. Unknown is a value. It is never drawn as ended, sent or done (I4).
- **Ended needs an exit proof.** There are four kinds. "It is missing from a list" is not one.
- **One table says which source wins** for each question. A source that does not speak (section 5) yields to the next one; when none is left the answer is unknown, and the reason says what will
  end it.
- **Recovery is reading again.** After a restart, a sleep or a reused process id, Atlas has no saved
  status to repair. It reads its sources, and until each has spoken the answer is unknown.

Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

**What runs today.** The page still joins the sources and decides the headline
(`src/shared/lib/work-status/signals/`). In Rust, S09 keeps the last word of each source: a list that did not
come takes no session away, and only a program that ended is told as ended. The resolver, the crate
`agent-status`, `agent-facts` and the precedence table below are not built; they come with S08, if it is
opened again, or with the first run that must read a status with no page (S22).

## 1. What was wrong on 2026-12-21

| Fault | Evidence |
|---|---|
| The rule for "needs you", "quiet" and "finished" is in TypeScript, in three places | `src/shared/lib/work-status/signals/running-board.ts:29-39` (thresholds), `use-for-you-sources.ts`, `work-tracks.ts` (audit finding 4) |
| What Atlas remembers between reads lives in the page, so it is lost on a reload and never exists while Running is hidden | `running-board.ts:246-255` ("in page memory only") |
| An agent is called departed because a read no longer lists it | `running-board.ts:253-254`; since S09 only a list that came says so |
| "Quiet for ten minutes" is counted on the wall clock, which runs while the lid is closed | `running-board.ts:31`; M8 |
| A worktree row can carry one hosted agent only | VERIFIED `work-screen/src/work_status/worktrees.rs:498-507` (`row.acp_pid = Some(*pid)`) |
| A process is signalled by its number alone | until S05b; since then only a process key or an uncollected child is signalled (`src-tauri/crates/machine-calls/src/process_key.rs`) |
| A send that timed out is reported as failed while it may still arrive | VERIFIED `acp/session.rs:216-218` against `:63-70` |
| A conversation's own state is not in Rust at all | audit finding 1 |

What was right and is kept: the session list already names a session by process id **and**
start time, with a two-second slack (VERIFIED `agent_sessions/parse.rs:69-71`,
`agent_sessions.rs:45`); a tail knows when it skipped bytes (`tail.rs:32-34`); the subagent read
already has an unknown value (`session_files.rs:114-117`); a read in flight answers "nothing new"
instead of making the page wait (`agent_sessions.rs:131-133`).

## 2. Who an agent is

An agent is named by an **agent key** that cannot be confused after a restart or a reuse.

| Kind | Agent key | Made by |
|---|---|---|
| Conversation, terminal session | Atlas's own agent id, with the process key of its program | the act that starts it |
| Outside agent | the process key of its program; and, held only in Rust, the agent tool's own session id when its list gives one (`agent_sessions.rs:5-8`, unchanged lines) | `agent-facts`, when a source first names it |

- A **process key** is a process id with its start time, read from the kernel. A process id alone
  names nothing: here they run up to 99,999 and start again, and the highest one alive during this
  work was 99,860 (M13); the core spec's probe got a number back after 99,181
  forks (PRIOR, core spec 7.7).
- A reused number with another start time is another agent: a new row. The old row has its exit
  proof.
- A worktree row lists **every** agent whose folder lies in it, by agent key (audit finding 5).

## 3. Observations and their sources

A source never states a status. It states what it saw.

| Source | Reaches `agent-facts` | Level or edge | What it can say | How it fails |
|---|---|---|---|---|
| **Turn engine** | pushed by the conversation's actor | level | a turn is open or closed; which cards are open; the agent's program ended | not at all while the app lives; a failed conversation actor ends the conversation |
| **Keeper** | pushed over its link | level | alive, or the wait status | the link closes: then a probe decides |
| **Hook words** | the terminal session's fold (core spec 3.7, kept) | edge | a reason opened or closed; a turn began or finished; a subagent started or finished | words swap, repeat or never come; no word before the folder is trusted |
| **Session list** | the session-list lane | level | per session: process id, start time, folder, one of five states (`parse.rs:59-65`) | the call fails, times out, is switched off; the list may lag the truth by its pace (Q7) |
| **Session files** | the session-files lane | edge, made a level by "the last record" | steps with their times, a question's text, subagents, the model | a tail skips bytes (M7: one file in a hundred here is over 100 MiB); a line is still being written |
| **Process table** | the process lane, one full read a beat | level | which process keys exist; CPU of a step's programs; children | the listing fails (then nothing is published, never an empty table) |
| **Exit notice** | the process lane, pushed by the kernel (M4) | edge, kept as a level in `life` | this process key ended | the registration fails, or the inbox overflows: then the gap `Overflow`, which the next full read closes |
| **File notices, Git** | the Git lane | edge, made a level by the dirty mark | a file changed in this worktree | the watcher drops a batch: the gap `Overflow`, and every worktree of that repository is marked dirty |

## 4. The status

```rust
pub struct Status {
    pub life: Known<Life>,              // Starting | Alive | Ended(ExitProof)
    pub doing: Known<Doing>,            // Working | Replied
    pub waiting: Known<Waiting>,        // the reasons now open; may be empty
    pub last_sign: Known<AwakeInstant>, // the newest sign of work
    pub said_by: SaidBy,                // for each answer above, the source that gave it
    pub headline: Headline,             // closed; computed here; the page only translates it
}
pub enum Known<T> {
    Yes(T),                             // read within its source's bound
    AsOf(T, AsOf),                      // the last value; when it was read, and why it is not fresh
    Unknown(Why),                       // no value Atlas may show
}
pub enum Basis { Behind, Woke }         // the lane is busy or backing off · no word yet since the wake
pub enum Why {                          // one list, in atlas-contract; each names what ends it
    NotReadYet,                         // the source's first read
    Overflow,                           // an inbox dropped observations: the next level read
    Skipped,                            // bytes Atlas did not read, or read and could not understand: a record that closes the question
    Restarted,                          // an actor or the app restarted: its sources read once
    TimedOut,                           // a read or a settle passed its bound: the next good read
    Silent,                             // the source is past its bound
    SwitchedOff,                        // the person turned this read off
    NoSource,                           // nothing can answer this for this agent program
    KeyPressed,                         // a key may have changed something; no word since
    OwnerFailed,                        // the fact owner is failed for good
    Unnamed,                            // an effect was carried by a program Atlas could not name: the target reads as intended, the machine has booted since, or the person says
}
```

A fact is *known*, *known as of a time*, or *unknown with a reason*. A busy or backing-off lane and a wake
give "known as of" (basis `Behind` or `Woke`); a source that cannot vouch for a stretch, a skipped
read among them, gives unknown with its reason. `AsOf` lasts at most its source's
bound, then it is `Unknown(Silent)`. The same list of reasons is used by an act that cannot say
whether it happened (`Outcome::Unsettled(why)`), and a session list that could not be read is
`Unknown(why)`, never an empty list. **R-STATE-6. A source with no implementation on this
operating system answers `Unknown(NoSource)` for every fact it feeds, never an empty list or
`None`, and a feature not offered on it says so once, where the person would look for it**
([layers.md](layers.md), section 8, lists them). The page has three treatments and no more: the value; the
value with "as of 12 s ago"; "Atlas cannot tell", with the sentence of its reason. On the wire:
`{ kind: "known", value } | { kind: "as-of", value, sinceAt, basis } | { kind: "unknown", why }`.


- `Known` has no default, no conversion from `Option`, and no "or else" method. Code that wants a
  plain value must match every arm.
- `Life::Ended` can be built only from an `ExitProof`, whose constructor is private to the module
  that makes proofs (section 6).
- The resolver crate denies wildcard match arms, so a new `Why` or a new `Life` breaks the build at
  the one place where a headline is chosen.
- When `life` is `Ended`, `doing` and `waiting` are not asked.

`doing` is what the agent says of itself. `last_sign` is what Atlas can see of it. They are kept
apart on purpose: an agent that says "working" and has shown no sign for ten minutes is the case a
person most needs to see (record `236a2b21`: "a hung agent shows a mark of work" is that record's
falsifier).

## 5. Which source wins

One table, one block per question. Rows are tried in order; the first whose source **speaks**
decides. A source speaks when its last good read is younger than twice its pace on the awake
clock (Q7, Q34) and no gap it raised is still open: a gap is open from the observation until what its reason names has happened (section 4). Each row is one test.

### 5.1 Life

| # | Agent kind | If | Then `life` is |
|---|---|---|---|
| L1 | any | an exit proof exists for the agent's process key | `Ended(proof)`. Final: no later observation changes it |
| L2 | conversation, terminal session | the engine, the holder or the keeper holds the program and has seen no exit | `Alive` |
| L3 | any | the process lane speaks and its listing holds the process key in a running state. A process that has exited and waits to be collected by its parent is an exit proof, not alive | `Alive` |
| L4 | any | the process lane speaks and its full read does not hold the key | probe that key once. No such process, or another start time: that is an exit proof, so `Ended`. The probe itself fails: `Unknown(Silent)` |
| L5 | any | the process lane does not speak | `Unknown`, with the lane's reason |
| L6 | any | nothing was read yet | `Unknown(NotReadYet)` |

The session list alone never makes an agent alive or ended: a list is the agent tool's memory, not
the kernel's.

### 5.2 Waiting

| # | Agent kind | If | Then `waiting` is |
|---|---|---|---|
| W1 | conversation | always, while the engine holds every line; after a restart with a keeper, `Unknown(Restarted)` until the buffer is read | the conversation's open cards |
| W2 | terminal session | a word has arrived and no key was pressed since | the fold's open reasons (core spec 3.7), those raised only by a notice marked so |
| W3 | terminal session | no word yet | `Unknown(NotReadYet)`: "Look at its terminal" |
| W4 | terminal session | a key was pressed and no word came since | `Unknown(KeyPressed)` |
| W5 | outside agent whose program has a session list | the list speaks | from its state: waiting for approval, waiting for an answer, or nothing open |
| W6 | the same | the list does not speak | `Unknown`, with the list's reason. Session files never open or close a wait by themselves; they may add the question's text to a wait the list states (record `a4745bcf`) |
| W7 | outside agent whose program has no list | always | `Unknown(NoSource)`: "Atlas cannot see whether it waits" |

### 5.3 Doing

| # | Agent kind | If | Then `doing` is |
|---|---|---|---|
| G1 | conversation | always, while the engine holds every line; after a restart with a keeper, `Unknown(Restarted)` until the buffer is read | `Working` while a turn is open, else `Replied` |
| G2 | terminal session | a word has arrived and no key is unheard | the fold's answer |
| G3 | outside agent with a list | the list speaks | `Working` when it says working; `Replied` for its other four states |
| G4 | the same | the list has never spoken or is silent past its bound (rule 3 of 5.5), the session files speak, and no `Skipped` gap is open | `Working` when the last record opens a step that no later record closes, and no record of a kind Atlas does not know follows it (one does: `Unknown(Skipped)`, so a newer program's closing record never leaves a step open); `Replied` when the last record ends a reply |
| G5 | the same | a `Skipped` gap is open | `Unknown(Skipped)` until a record closes the question |
| G6 | any other case | | `Unknown`, with the reason of the best source that failed |

The process table never says working or replied. It feeds `last_sign` only.

### 5.4 Sign of work

`last_sign` is the newest of: a step record's own start or end; the CPU of a step's programs at or
above the threshold in two full reads in a row; a file notice in the agent's worktree. Never the
agent program's own CPU (record `236a2b21`). Its age is counted on the awake clock (section 7.2).

**The limits are the Running spec's, not this file's.** When a sign counts as recent, when a row
reads "no new sign", when it moves to "Failed or quiet" and how long a step's programs may be gone
are decided in `docs/specs/2026-12-21-running-tab.md` ("Working right now": Q39, each with its reason there). The resolver takes them as one committed table of constants
that cites that spec; changing one is a change to the spec first. Where this file says a sign is
"young" or "old" it means those limits.

### 5.5 Four rules across the tables

1. **A level corrects an edge.** A number kept from edges (subagents started and finished, core
   spec 3.7) is replaced whenever a level source states it (the session files list the subagents).
   An edge that never came then costs at most one pace, and no rule has to guess.
2. **Two sources of the same rank that disagree in one beat give the more careful answer**: waiting
   over not waiting, unknown over a value. A row that wrongly says "needs you" costs a glance; one
   that wrongly says "working" costs an hour.
3. **A gap is not silence.** A source in an open gap answers `Unknown` with the gap's reason, and
   that answer stands. A weaker row decides only when the stronger source has never spoken or is
   silent past its bound. Letting the session files decide while the list was in an open
   `Overflow` gap flipped `doing` in 75 of 2,000 scripted runs ([detail/joints.md](detail/joints.md),
   J11).
4. **One source, one whole level.** The turn engine hands `agent-facts` one value of a conversation
   (turn open, open cards, last sign) at a time, never one field after another; field by field, a
   fold between two pushes saw a turn closed with its card still open in 71 runs.

### 5.6 The headline

The resolver computes a closed headline; the page translates it. First match wins.

| # | When | Headline, in words |
|---|---|---|
| 1 | `life` is `Ended` | ended, with how it is known |
| 2 | `waiting` holds a reason | needs you, and why |
| 3 | `life` is `Unknown` | "Atlas cannot tell whether it is running", and the reason |
| 4 | `waiting` is `Unknown` and `doing` is not `Working` | "Atlas cannot tell whether it waits", and the reason |
| 5 | `doing` is `Working`, `last_sign` is `Unknown` | "says it is working; Atlas cannot see signs of work", and the reason |
| 6 | `doing` is `Working`, `last_sign` is young | working |
| 7 | `doing` is `Working`, `last_sign` is old | says it is working; no sign for N minutes |
| 8 | `doing` is `Replied` | replied |
| 9 | `doing` is `Unknown` | running; Atlas cannot tell what it is doing |

A ring is raised when a row's headline becomes "needs you" and the **last known** headline of that
row was not "needs you" for the same reason. Unknown is skipped over, not compared with. A row whose
first known headline after the app starts is "needs you" does not ring: the row itself says it. So a
wake, a restart and a timed-out read never ring by themselves, and a wait that began during one
still does. The owner keeps, per row, the last known headline and its reason, as part of the row's
present. Tests: the wake test; and known "working", unknown, then "needs you" rings once.

## 6. The four exit proofs

`Life::Ended` is built from exactly one of these, and each names how the end was learned.

| Proof | From | Certain because |
|---|---|---|
| **Wait status** | the engine or the holder collected its own child | the kernel gives a parent its child's exit, once |
| **Exit notice** | the kernel's notice for a process key Atlas registered for (M4: one notice at the exit, no polling) | the registration is attached to the process, not to its number |
| **Probe** | asking the kernel for that process id and finding none, or one with another start time | a process key names one process for ever |
| **Keeper's line** | the keeper's `exited`, over a proven link | the keeper is the agent's parent |

What is **not** a proof, and what it gives instead:

| Seen | Gives |
|---|---|
| the agent is missing from the session list | nothing for `life`; `waiting` and `doing` by 5.2 and 5.3 |
| a read timed out, or a gap is open | `Unknown` |
| no sign of work for a long time | headline 6, never "ended" |
| a signal call returned without error | nothing; the door's settle step waits for a proof ([events.md](events.md) 10) |
| the socket to a keeper closed | a probe of the agent's process key, which then proves one way or the other |

**Registering in the right order.** To watch or to act on a process that is not Atlas's child:
register the exit notice for its id; then read its start time; then compare with the process key.
If the number was reused before the registration, the start time differs and nothing is done. If it
is reused after, the notice has already fired for the old process. So no step can touch a stranger,
except in the one window the platform leaves open: between the comparison and a signal (macOS has no
handle that pins a process; record `ed30a160` says so). For Atlas's own children that window is
closed by not collecting the child until it has been signalled (core spec 7.7, kept).

## 7. Recovery

### 7.1 After the app restarts

Nothing is loaded from a saved status, because none is saved ([events.md](events.md) 8).

| Step | What happens | What the person sees |
|---|---|---|
| 1 | the door reads the act log once; an act with no result becomes a receipt `Unsettled`, and its target is read once | a line in "Needs you": "Atlas stopped while removing worktree X. It is still there", or "…it is gone" |
| 2 | every owner starts empty; its topics are `Unknown(NotReadYet)` | rows appear as their sources answer; none is drawn as "replied" or "ended" before a source says so |
| 3 | the first full read of the process table (2.4 ms, M1) gives `life` for every outside agent | "running" within the first beat |
| 4 | the session list and one tail of each session file give `waiting` and `doing`; a first tail of a large file starts with a `Skipped` gap | "working" or "replied"; for a step that began before the tail: "Atlas cannot tell what it is doing" until a record closes it |
| 5 | hosted agents without a keeper: each line of a hosted agent that was alive is probed | "Ended while Atlas was closed", or "Interrupted. Resume" |
| 5a | hosted agents with a keeper: the link connects and proves ([processes.md](processes.md) 6.4, 6.5). `life` is `Alive` at once, from the keeper. `doing` and `waiting` are `Unknown(Restarted)` until the engine has taken every line the keeper held | "Running. Atlas is reading what it did while Atlas was closed" |
| 6 | an agent that ended while Atlas was closed and that Atlas had never seen is not listed. Atlas does not search for sessions it was not watching | nothing |

**An agent that sat blocked while the app was away.** With a keeper, an agent that wrote more than
Q18 while nobody read was stopped by its full pipe. That is not a wait for the person, and Running
must not say "needs you" for it: nobody could have answered, and nothing is asked. It is row 5a: the
agent is alive, and what it is doing is unknown for the seconds the engine needs to read the held
lines. Reading them unblocks the agent by itself. If one of those lines is a request, the judge
answers it or raises a card, and only then does the row say "needs you", for that card. The age of
its last sign starts at the first line read after the start, so a long absence is not shown as a
long quiet. No headline "waiting for Atlas" exists: while the app runs, the engine reads as fast as
it folds, so the state would be visible for moments only, and a word for it would be one more thing
to explain.

What a restart loses, and the bound on it: hook words that passed while the app was down (the fold
says unknown until the next word); how long an agent had been quiet (counted from the first read);
which agents ended while nobody watched (step 6).

### 7.2 After the computer sleeps

Three readings come through the `Clock` port (I17):

- the **awake clock** stops while the computer sleeps. Every age, pace, deadline and back-off uses
  it.
- the **wall clock** is what a person reads. It is used to show a time, and to decide whether a
  standing job's due time has come (record `0e82da66`: a schedule is a time of day, not an age).
  Nowhere else.
- the **continuous clock** runs through sleep and is never set: `CLOCK_MONOTONIC` on macOS,
  `CLOCK_BOOTTIME` on Linux, `QueryInterruptTime` on Windows. It is used for one thing: noticing a
  sleep.

They differ on this Mac by 1.21 hours after 37.85 hours up (M8). Counting "quiet for ten minutes" on
the wall clock, as the page does today, turns every closed lid into a quiet agent and, with
notifications, into a ring at the moment the lid opens.

The clock port compares the continuous and awake clocks each round. When the continuous clock has
run ahead of the awake clock since the last round by more than Q33, the computer slept, and the port tells every lane and
owner: what each source feeds becomes "known as of", with the basis `Woke`. The wall clock is not
used for this, because a person or the network setting it forward would read as a sleep. On macOS
the awake clock is Rust's `Instant` and the runtime's, equal to `CLOCK_UPTIME_RAW` to the
nanosecond, and on Linux `Instant` is `CLOCK_MONOTONIC`, which stops in suspend
([detail/joints.md](detail/joints.md), J15). On Windows `Instant` is the performance counter, whose behaviour
across sleep is not specified, so the Windows awake reading is `QueryUnbiasedInterruptTime`, and
whether the runtime's own timers stop in sleep there is risk A18.

| | What the system does | What the person sees |
|---|---|---|
| Ages | they did not grow during the sleep, because the awake clock did not | an agent that worked three seconds before the lid closed shows "working, as of 21:04" until its source reads again, never "quiet for 8 h" |
| Deadlines in flight | a Git read or an act's settle step gets the rest of its awake time | no burst of timeouts at wake |
| Each source | is due at once; until it has spoken once after the wake, what it feeds is `AsOf(value, Woke)`, for at most one pace of that source, then `Unknown(Silent)` | the row keeps its last value with "as of" and its time, for at most one pace |
| Connections | an agent whose model connection broke will say so itself, in its list state or its files | whatever the agent then reports; Atlas claims nothing first |
| Notifications | none for a state that was already true before the sleep, and none for a change into or out of unknown | no ring at wake |
| Standing work | a sleep is recorded in the run's history as the starts it missed; a missed start catches up once (record `0e82da66`, kept) | one line in the run's history |
| Leases | a lease is counted on the awake clock, so it is as old as it was | Running is live again at the first renewal |

The design does not rest on what a library's clock happens to do: the port reads both clocks from
the system by name, every deadline is made by the clock port, the service lint file refuses the
async runtime's own timer, and resolver tests own both clocks.

### 7.3 When a process id is reused

| | What the system does | What the person sees |
|---|---|---|
| Observing | the full read is keyed by process key. The old key is absent, so row L4 probes it: another start time is an exit proof. The new process is a new key | the old row says "ended"; if the newcomer is an agent it gets its own row |
| Acting | the offer names the process key. Verify registers the exit notice, reads the start time and compares (section 6). A mismatch refuses the act with `target-gone` | "It already ended. Nothing was signalled" |
| A reuse between verify and the signal | not preventable on macOS for a process that is not Atlas's child. The window is the few instructions between two system calls, and a reuse needs the number space to wrap inside it | accepted and written in [assumptions-and-risks.md](assumptions-and-risks.md); the settle step still reports truthfully: no exit notice for the key means `Unsettled` |
| A hosted agent | the engine, holder or keeper does not collect the program until it has been signalled, so its number cannot be reused | nothing |

## 8. A send has four states

The same rule as `life`, for input to an agent.

| State | Proven by |
|---|---|
| **Queued** | it is in the conversation actor's inbox |
| **Written** | the write to the agent's pipe returned (through a keeper: its `written` line) |
| **Answered** | the agent answered the request, or said something for that prompt |
| **Unsettled** | the deadline passed while the write was in progress, or the app restarted with the prompt named in the checkpoint and no answer |

"Failed (not sent)" is said only when the line never left the queue. An unsettled send is never
sent again by Atlas: the person, or the supervisor through a new attempt, decides.

## 9. Tests the tables give

All run on the fleet fixture with scripted sources and both clocks owned by the test.

| Test | Holds |
|---|---|
| each row of 5.1 to 5.3, with the source above it silenced | the table itself |
| remove each source in turn: no status becomes `Ended` | I4 |
| remove each single observation from each script: the status is equal or unknown, never another value | I16 |
| deliver each observation twice: the status is equal | [events.md](events.md) 4 |
| swap each adjacent pair: the status is equal, except the committed list of pairs | core spec 3.7 |
| advance the wall clock alone by eight hours: no age grows, no headline changes, no notification | I17 |
| reuse a process id with a new start time: a new row; the old row ended; an act on the old key is refused | I5 |
| the list names a session and the process lane is silent: `life` is unknown | row L5 |
| a first tail of a 100 MB file: one read of at most N16's cap; `doing` unknown for a step opened before the tail | Q15, row G5 |
| restart every owner in the middle of a script: every topic passes through unknown and returns to the same status | Q11 |

## 10. Why

### 10.1 Where a status is decided

**Problem.** Three places in the page decide what a row says, from different joins, so a second
consumer (a run) would be a fourth.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: the page joins and decides | − no status while hidden; lost on reload; the wall clock | 0 | ++ | − needs a page and a real clock | −− a new source is wired into three files |
| **B. Each source reports a status; the newest wins** | −− a stale list overwrites a fresh exit; two sources flap | + | + | − order-dependent | + |
| **C. Only the agent's own word** (hooks, the list): no process or file evidence | − a hung agent says "working" for ever | ++ | + | + | + |
| **D. One resolver over observations, with a precedence table** (chosen) | ++ one answer for the page and a run; unknown when the best source fails | + pure and cheap (PRIOR E21: 16 ns a word) | 0 with the owners | ++ every row of section 5 is a test with no window | ++ a new source is new rows in one table |

**Evidence.** `AGENTS.md`: a rule the app and agents share goes in Rust. Audit finding 4. SOURCE runtime S15: two status producers, one precedence rule and one resolver decide what is shown.
PRIOR core spec 3.7 and E18, E25: the fold from hook words is already written as order-safe rules
with a list of allowed differences; it becomes one source here, unchanged.

**What would make us switch.** A source whose observations cannot be ranked against the others for
some question. It would get its own field in the status, as `last_sign` did, not a second resolver.

### 10.2 How "cannot tell" is written

**Problem.** When a source fails, the code must not be able to fall back to a pleasant default.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: a missing value is `None`, an empty list or "departed" | −− absent is read as ended (`running-board.ts:253-254`) | ++ | ++ | − | + |
| **B. An error** returned by the query | − one failing source hides every other fact of the row | + | + | 0 | − every caller handles errors per field |
| **C. A default**: "quiet" when nothing is known | −− wrong and confident | ++ | + | − | + |
| **D. `Known<T>` with a closed reason** (chosen) | ++ cannot be read as a value without a match; the reason says what ends it | + one enum | 0 | ++ exhaustive by the compiler; the drop-one test | + the page gets a generated union and must handle both arms |

**Evidence.** Core spec principle 9 ("unknown is a state, and it is bounded"). The repository
already has the shape where it mattered: `SubagentsStatus::Unknown` (`session_files.rs:114-117`), the
tail's `skipped`. SOURCE runtime S2, S25, S34: silence or a timeout is no proof of an exit, and
a send that cannot be confirmed stays open.

**What would make us switch.** Nothing known. If screens fill with "cannot tell", the fix is a
better source for that row, never a default.

### 10.3 How an end is known

**Problem.** Atlas must say "ended" promptly and must never say it of a process that still runs or
of a stranger that got its number.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: absent from a read means departed; a bare process id | − a failed read ends every agent on screen; a reused number resurrects one | + | ++ | − | + |
| **B. A timeout**: no sign for N minutes means ended | −− a long build is "ended" | ++ | + | − a clock in every test | + |
| **C. Ask every beat whether each id still exists** | + with the start time | 0 | + | + | 0 |
| **D. A process key, the kernel's exit notice, and a probe when a key goes missing** (chosen) | ++ four proofs, each certain; no poll | ++ the notice costs nothing until it fires (M4) | 0 S03 for signals, S05c for the lane | ++ a scripted source ends, hangs and reuses an id (the fleet fixture) | + one proof type |

**Evidence.** M4. A browser's process model watches each child's process handle to learn of a crash
and contains it to one tab (SOURCE systems S13): the same idea, a certain signal per process. The
highest process id alive here was 99,860, close to where numbers start again (M13).
PRIOR core spec 7.7: a number came back after 99,181 forks and passed a check by group and start
time taken after the listing. Record `ed30a160` already requires start time, owner and parent before
a signal; the session list already carries the start time (`parse.rs:69-71`).

**What would make us switch.** A platform where the notice is not available (Windows: a process
handle gives the same certainty by another call; that is the lane's second implementation).

### 10.4 Which clock

**Problem.** A laptop sleeps, and every age and deadline must mean "time the computer was running".

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: the wall clock in the page (`Date.now()`) | − a closed lid is quiet time; a clock set back makes ages negative | ++ | ++ | − | + |
| **B. One clock that runs through sleep, everywhere** | − the same fault | ++ | + | + | + |
| **C. Ask the system for sleep and wake notices** | + exact | 0 a platform call per system | − new platform code on each system | − hard to script | 0 |
| **D. Both clocks through one port; ages on the awake clock; a jump between them makes facts "known as of"** (chosen) | ++ no notice needed; a missed wake cannot happen because it is computed | ++ two clock reads a beat | + the lint came with S05c; the continuous clock comes with the first slice that shows `Woke` | ++ tests own both clocks | + nobody calls a clock directly |

**Evidence.** M8: 1.21 h of difference on this Mac. Core spec 9.4 already requires that timed
behaviour is tested with a clock the test owns. Record `0e82da66` already records a sleep's missed starts for standing work.

**What would make us switch.** A system where the two clocks cannot both be read; then C for that
system only, behind the same port.
