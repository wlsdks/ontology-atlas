---
title: "Fixes to the attack review's findings on events, processes, state and recovery"
doc_type: architecture
status: historical
area: architecture
date: 2026-12-21
---

# Fixes to the attack review's findings on events, processes, state and recovery

**A record of the review of 2026-12-21.** Each answer here was written into the file it names, which owns it from then on and wins wherever the two differ. This file is kept as the reasoning of its day and is not updated.

**In one minute.** Each finding below is accepted. Each fix is text to put into a named package
file; the integrator merges it. Two fixes are files of their own: `crash-table.md` (B1, B2) and
`errors.md` section 3 (one reply, one outcome). The findings are summarized in [README.md](../README.md), section 9.

| Finding | Fix in one line | Files that change |
|---|---|---|
| B1 | a receipt for every id in the kept log; a run's receipt stays until acknowledged; after a restart a supervisor asks and never sends again | `acts.md` (receipts), Q12, `bot.md` 2.3, `failure-modes.md` 2.1, T21, S19 |
| B2 | limits count in counters under the allowance's keyed hash; the ledger is the record; every line names its installation | `bot.md` 2.3 and 2.4, I15, Q42 |
| I2 | a ring compares with the last *known* headline | `state-and-recovery.md` 5.6, `failure-modes.md` 5.3 |
| I3 | an item over the cap travels as a marker and is read by fetch; a stopped stream resumes from the last acknowledged position | Q27, `events.md` 3 and 7, `failure-modes.md` 3.2 |
| I4 | measured: Rust's `sync_all` is the full flush here; the log uses it for "will do" only | `acts.md` (log), `failure-modes.md` 2.1, `assumptions-and-risks.md` 2, `quality-and-budgets.md` 1 |
| I5 | three more things outlive a build; the mandate is kept and hashed | `ai-extension.md` 2.9, `processes.md` 6.5, `turn-engine.md` 2.3 |
| I6 | keepers are found from the kernel; the line file is a cache; a resume's process key comes from the ledger | `processes.md` 6.4 and 6.6, `events.md` 8, `bot.md` 2.3, I11 |
| I13 | the citation is corrected to `fix_worktree.rs:335-352` | `acts.md` 1 and 9, `ai-extension.md` 2.3, `migration.md` S12 |
| "cannot tell" | one type with three values and one list of reasons | `state-and-recovery.md` 4, `events.md` 4, `atlas-contract` |
| reply, outcome | one reply of four kinds, one outcome of three values | `errors.md` 3 |

## B1. A finished act never runs again after a crash

The whole walk, step by step and file by file, is `crash-table.md`. Replacement text:

**`acts.md`, receipts** (replacing "In memory, rebuilt at start from the act log's unfinished
lines"):

> A receipt is held by request id. At start the door reads its kept log once and makes a receipt
> for **every** request id in it: the recorded outcome for a finished pair, `Unsettled(Restarted)`
> for an open one, which the act's observe function may then settle.
>
> A receipt whose caller is the person is held for Q12's time and count. A receipt whose caller is
> a run has neither limit: it stays until the run's supervisor acknowledges it, which the
> supervisor does only after its own ledger line is on disk. The acknowledgment is a line in the
> act log; the trim carries over every open pair and every pair not yet acknowledged.
>
> Two calls exist, and they differ. **Sending** an act with an id the door holds returns the held
> receipt and does nothing. **Reading** a receipt is a query: it answers the receipt or "none", and
> never admits anything. A supervisor uses only the query after a restart.

**Q12** (replacing "at start, the act log's unfinished lines become unsettled receipts"): "at start,
every request id in the kept log becomes a receipt; a run's receipts are outside the count and the
time, and are bounded by ct-2".

**`bot.md` 2.3**, the second bullet (replacing "asks the door with the same request id, try
included … Only a receipt that says 'did not' lets the supervisor start it with the next try"):

> A step the counters show as claimed and the ledger does not explain is **asked about, never sent
> again**. The supervisor reads its receipt. `Done`: it writes the missing ledger line from the
> receipt. `Failed`: the step failed, and counts where its limit counts. `Unsettled`: the task
> pauses and the person is asked. None: the claim is spent ("lost before its start"), and the work
> is claimed anew under the next id if the limit allows.

**`failure-modes.md` 2.1**, the row "after the result line": the next start makes "a receipt with
the recorded outcome", not "a normal record".

**T21** gains: after a crash at each injected point, the second program asks about the same id, and
the effect port has been called at most once across both. **S19**'s acceptance test (1) is this
test at the point after the result line.

*Why not the alternatives.* (a) Keep every receipt for ever: the log could not be trimmed. (b) Send
again and let the door answer from a receipt: one missing receipt and the act runs twice, which is
the hole B1 found. (c) Chosen: ask only. A missing receipt can then never start anything; it costs
at most one attempt of the limit.

## B2. A run's limits cannot be reset by removing lines

The package now says what the core spec decided
(`docs/specs/2026-12-01-atlas-core-architecture.md:1918,1924-1931`).

**`bot.md` 2.3**, the table: the ledger's row becomes "the record of what this run did, and the
place it resumes from; **not** the counter". A new row:

> | the counters | app data, beside the allowance, under its keyed hash | the limit: per task the
> high-water mark (attempt, step, try), the attempt last reported, the breaker; per run its spend;
> per playbook the last due time claimed and the runs today. Each only rises |

and the sentence "The supervisor's memory holds nothing that is not a fold of these" becomes:

> The supervisor's memory holds nothing that is not read from the counters or folded from the
> ledger. The counters say what may still be done; the ledger says where to resume. Where the fold
> shows less than the counters beyond the newest claim, the counters win, the run pauses, and the
> person reads "The ledger of this run changed outside Atlas."
>
> Every ledger line carries this installation's id (a random id made once, kept in app data under
> the same keyed hash). A fold uses only its own installation's lines for state.

**`bot.md` 2.4**: "attempts", "the breaker" and "reports" are held by the counters; "spend" counts
awake time, not wall time (finding m9). **Q42**: resumes are "counted in the counters". **I15**'s
test gains the case ct-4.

## I2. A wait that begins while a row is unknown still rings

**`state-and-recovery.md` 5.6** (replacing "A notification is raised only on a change into row 2,
from a value to a value. A change into or out of unknown never notifies"):

> A ring is raised when a row's headline becomes "needs you" and the **last known** headline of
> that row was not "needs you" for the same reason. Unknown is skipped over, not compared with.
> A row whose first known headline after the app starts is "needs you" does not ring: the row
> itself says it. So a wake, a restart and a timed-out read never ring by themselves, and a wait
> that began during one still does.

The owner keeps, per row, the last known headline and its reason; it is part of the row's present.
Tests: the wake test stays; a new case: known "working", unknown, then "needs you" rings once.

## I3. An item larger than the stream's cap reaches the page

**Q27** gains: "An item over the cap is sent as a marker (its id, kind and size); the page reads its
body by a fetch, in parts. After a stop, the stream resumes from the last acknowledged position
while the owner still holds it, and from a snapshot only when it does not."

**`events.md` 3**: a stream item is a body or a marker. **`events.md` 7** and
**`failure-modes.md` 3.2**: "starts again from a snapshot" becomes "resumes from the last
acknowledged position, or from a snapshot when the owner no longer holds it". The owner holds
positions for the items it holds, so no new store exists. A fetch of a body has the deadline and
size rules of every fetch.

## I4. What the act log's flush is, measured

MEASURED on this Mac, 200 appends of one 200-byte line each (scratchpad, Rust 1.95 and Python):

| Call | Median | 95th percentile | Largest |
|---|---|---|---|
| no flush | 0.002 ms | 0.012 ms | 0.2 ms |
| plain `fsync` (Python `os.fsync`) | 0.03 ms | 0.10 ms | 3.5 ms |
| full flush (`F_FULLFSYNC`) | 4.0 ms | 7.1 ms | 11.1 ms |
| Rust `File::sync_all` | 4.1 ms | 7.9 ms | 14.8 ms |
| Rust `File::sync_data` | 4.1 ms | 7.5 ms | 14.6 ms |

So `sync_all` is the full flush here, as the reviewer said, and the package's accepted risk ("the
disk may still hold it in its own cache") does not exist for a line flushed that way.

**`acts.md`, the log**: "The 'will do' line is flushed with `sync_all` before the effect, which on
macOS forces the disk's own cache (4 ms at the median, ct-1). No other line of the log is flushed:
a lost outcome line is found as `Unsettled` at the next start, which is safe. So an act waits on
the disk once." **`assumptions-and-risks.md` 2**: the risk becomes "on Windows and Linux `sync_all`
is `FlushFileBuffers` and `fsync`; whether the disk's cache is forced there is not measured";
ASSUMED until S10 measures it. The table above goes into `quality-and-budgets.md` section 1.
`persistence.md` section 3.2 states which line gets which flush.

## I5. What outlives a build, once keepers ship

**`ai-extension.md` 2.9** gains three rows:

| Wire | Who is on the old side | Rule |
|---|---|---|
| the turn tools of a kept conversation | an agent that holds the old build's tool definitions | the checkpoint keeps the name and input hash of each tool the conversation was offered. A call to a tool the new build changed or removed is answered `tool-changed` (failure class `changed`), whose agent line says to list the tools again. Inputs still refuse unknown fields |
| the turn socket's message | a tool server the old build started | a format number in its first message; a number the app does not speak ends that conversation as interrupted, with the reason shown |
| the checkpoint | the old engine wrote it | a format number; a newer or unreadable one is not guessed at: the conversation is interrupted |

**`processes.md` 6.5**, what the checkpoint holds, gains: "a hash of the mandate the turn began
with; the mandate itself is in the line per live hosted agent. The rebuilt actor judges
redelivered requests under that mandate, never under today's settings. A missing mandate or a hash
that does not match ends the turn as interrupted." **`turn-engine.md` 2.3**: "cannot widen during
it, **across a restart included**".

## I6. Empty app data gives the same facts with a keeper alive

**`processes.md` 6.4**, step 1 (replacing the read of the line file): "The app lists the sockets in
its channel's sessions folder and proves each (steps 2 and 3). The line per live hosted agent is a
cache of what that proving found: it speeds the first paint and is rebuilt when missing." 6.6
keeps "No keeper is ever unseen", now true. **`events.md` 8**: the line file is "a cache; display
only". **`bot.md` 2.3**, the first resume condition: "an exit proof of the old agent, by the
process key in this installation's 'started' line of the ledger; no key, no resume: the person is
asked". **I11**'s test runs twice: with nothing alive, and with a live keeper and empty app data.
The keeper also holds the mandate's hash (I5) and gives it at proving, so an empty app data cannot
widen a kept turn: with the mandate gone, the turn is interrupted.

## I13. The corrected citation

VERIFIED at `7cfd84fb46`: `src-tauri/src/workarounds/fix_worktree.rs:188-189` is the take-back of a
fix whose creation failed. The remover is `delete`, at `:335-352`: it deletes the folders itself,
refuses a worktree holding uncommitted work unless the person chose Discard, and uses `-D` only
then. Text for `acts.md` 1 and 9, `ai-extension.md` 2.3 and `migration.md` S12:

> A fix's worktree has its own remover with its own checks (`workarounds/fix_worktree.rs:335-352`):
> no offer, no act log line, and force only when the person chose Discard.

## One form for "cannot tell"

**`state-and-recovery.md` 4** (the type) becomes:

```rust
pub enum Known<T> {
    Yes(T),                 // read within its source's bound
    AsOf(T, AsOf),          // the last value; `since_at` says when it was read, `basis` why it is not fresh
    Unknown(Why),           // no value Atlas may show
}
pub enum Basis { Behind, Woke }   // the lane is busy or backing off · no word yet since the wake
pub enum Why {                    // one list, in atlas-contract; each names what ends it
    NotReadYet,  // the source's first read
    Overflow,    // an inbox dropped observations: the next level read
    Skipped,     // a tail read began past unread bytes: a record that closes the question
    Restarted,   // an actor or the app restarted: its sources read once
    TimedOut,    // a read or a settle passed its bound: the next good read
    Silent,      // the source is past its bound
    SwitchedOff, // the person turned this read off
    NoSource,    // nothing can answer this for this agent program
    KeyPressed,  // a key may have changed something; no word since
    OwnerFailed, // the fact owner is failed for good
}
```

Wire: `{ kind: "known", value } | { kind: "as-of", value, sinceAt, basis } | { kind: "unknown", why }`.

| The six encodings the review found | Now |
|---|---|
| a gap, of six kinds (five in the other file) | an observation that makes facts `Unknown(why)`, with `why` from the one list. `Woke` is no longer a reason: see the third row. `SwitchedOff` is on the list once (finding m3) |
| a lane that is busy: an age | `AsOf(value, Behind)` |
| after a wake: a mark, or unknown (finding m2) | `AsOf(value, Woke)` for at most one pace of that source, then `Unknown(Silent)` |
| a status: `Known::Unknown(Why)` | the same type |
| an act: `Unsettled` | `Outcome::Unsettled(why)`, the same list |
| a session list: "no list" | `Known<List>`: `Unknown(why)`, never `Yes(empty)` |

**The rule.** A fact is *known*, *known as of a time*, or *unknown with a reason*. A skipped read
and a wake give "known as of". Only a source that cannot vouch gives unknown. `AsOf` lasts at most
its source's bound; then it is `Unknown(Silent)`. The page has three treatments and no more: the
value; the value with "as of 12 s ago"; "Atlas cannot tell", with the sentence of its reason.

*Why not two values.* Without `AsOf`, a busy lane must either show an old value as fresh or blank a
row that was read 12 seconds ago. *Why not an age on every value.* Every row would carry a number
nobody reads, and a page would have to decide what is too old, which is the owner's rule.

## Smaller findings in the same files

| Finding | Fix |
|---|---|
| m2, m3 | resolved by the one form above |
| m5 | `processes.md` 6.4 step 4: "This End is an ordinary Process act: its target is verified by process key as any other" |
| m6 | `state-and-recovery.md` 5.2, 5.3, 7.1: "always, while the engine holds every line"; after a restart with a keeper, `Unknown(Restarted)` until the buffer is read |
| m7 | `state-and-recovery.md` 5.1, row L3: the listing's process state is read; a process that has exited and waits to be collected is an exit proof, not alive |
| m12 | `events.md` 11.2: the clause "what that source keeps in a database" is dropped |
| m15 | `state-and-recovery.md` 7.2 and `concurrency.md` C5: every deadline is made by the clock port; the service lint file refuses the async runtime's timer |
