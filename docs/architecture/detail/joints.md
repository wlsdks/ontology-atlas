---
title: "Joints: where two parts meet, and whether the joint is shown"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Joints: where two parts meet, and whether the joint is shown

## 1. In one minute

A joint is a place where two parts of the design must work together. The review of 2026-12-21
found that every blocking fault sat at a joint nobody had walked, so each of the sixteen joints
below has a row: what crosses it, who owns its contract, what shows it works, and what the code
will hold in place of the sketch that showed it.

A joint has one of three statuses.

- **shown**: a running sketch, a measurement or a compile supports the joint itself, not only its
  two sides. J13 and J14 were run in the repository itself, on joints it already has.
- **shown on `<platforms>`**: the same, where the other operating systems rest on the same calls
  not run, or on documentation only. The row says which.
- **accepted risk**, with its id in [assumptions-and-risks.md](../assumptions-and-risks.md): the
  joint is not shown on a platform Atlas ships on, and the package says so and lives with it.

Count by status: eleven are **shown** (J1, J2, J3, J4, J7, J8, J9, J11, J13 for the page's types, J14, J16); four are
**shown on** some platforms (J5, J6, J10, J12); one is an **accepted risk** (J15, A18: its macOS
and Linux halves are shown, its Windows half is not). The sketches are not committed. The post
[the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md) holds each result
with its command and its limits, and the code replaces each sketch with a test of its own slice.

## 2. The joints

| # | The joint | What crosses | Who owns the contract | Status | Shown by | Replaced in the code by |
|---|---|---|---|---|---|---|
| J1 | the page's calls and the dispatcher, in front of the framework's handler list | a name, an input, a request id in a header; back, a read's bare value or its failure, which `call` makes a reply | [acts.md](../acts.md) 2; [page-joint.md](page-joint.md) 4 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J1: on tauri 2.13.1's mock runtime, 9 of 9 fall-through replies equal the old handler's byte for byte, among them a `Channel` argument, a raw-bytes reply and a command that is not `async`; a wrapper that forgets the old list turns the test red. A real webview was not run | S04's probe: three fall-through commands answer byte for byte as before, on all three CI runners |
| J2 | the catalogue and the act door: one list line registers an act whose authority class picks its ports | the operation's types; the two proofs | [acts.md](../acts.md) 3; [ai-extension.md](../ai-extension.md) 1 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J2: the six-crate sketch compiles; six wrong additions fail to compile, each with its own error; one query and two acts of two classes run through one dispatcher. Concurrency and a real act log were not run | compile-fail cases, one per wrong addition (S04), with T1 and T3 for a duplicate name |
| J3 | the act door and the fact owners: verify and settle | a target; the owner's level and its revision | [acts.md](../acts.md) 4; [facts.md](../facts.md) 2.3 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J3: 5 tests pass; the receipt carries exactly the revision the owner raised; an owner that cannot tell gives `Unsettled`, never `Done`; a target changed after the offer is refused with no effect. Two planted faults turn the tests red. The owner's real read inside a blocking class was not run | the three scripted worlds of each act (T21), plus the door suite's refuse-before-effect and unknown-never-done cases (S10) |
| J4 | fact owners, the hub and the page: a signal, then a query, then a redraw | `(topic, revision)`; a fact sheet with the revisions it was built from | [events.md](../events.md) 6; [page-joint.md](page-joint.md) 7 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J4: 1,000 signals leave 1 slot at revision 1,000; a stuck subscriber under 100,000 publishes costs 10 ns each and 3 slots; in a 20,000-step replay with out-of-order replies 1,838 older replies are dropped against 1,824 frames sent, and every topic ends at the owner's revision; with the compare switched off the view ends stale. The page side in TypeScript and the real channel were not run | the page's own test: committed frames replayed through the page's store with out-of-order replies, asserting the last revision read equals the owner's and an older reply is dropped (page-joint.md 7; S08) |
| J5 | the lease, the lanes and the kernel's exit notices | a lease; a notice | [facts.md](../facts.md) 2.3 | **shown on macOS and Linux** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J5: with the lease, one exit notice at 404 ms (macOS) and 409 ms (Linux) with 0 polls; after the lease is dropped 0 notices arrive, 0 lane reads happen and 0 pidfds are held; a lease that forgets its registrations delivers the notice. Windows is documentation only | S06's counting sources and test clock: Q2 as "0 pidfds in `/proc/self/fd`" on Linux, and a count of registrations added and deleted at the port on macOS |
| J6 | the turn engine and the act door: prompts and answers are acts; a stop never queues | an act; a cancel handle | [processes.md](../processes.md) 4; [turn-engine.md](../turn-engine.md) 2.4 | **shown on macOS** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J6: against a child that never reads its input, 20 of 20 stops end it within Q22, median 3.97 ms and worst 5.92 ms including the synced log line; the same stop as an inbox message ends 0 of 20. The post's DC2 measures the end itself (section 4). Not run through a keeper | the engine suite's "agent that never reads", in the order handle, log line, signal (S17); the same through a keeper (S20) |
| J7 | the judge and the authority table | a request and a mandate; allow, refuse or ask the person | [acts.md](../acts.md) 5; [turn-engine.md](../turn-engine.md) 2.3 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J7: 72 runs; all 21 `Never` runs call the judge 0 times and perform 0 times; all 6 `Judge` runs call it exactly once; a source-reading test allows exactly four admit sites, and a planted fifth turns it red | a table test per judge rule, a counting judge, and the source-reading test of the door's admit sites (S10); the fleet gate for the same two cases |
| J8 | the supervisor, the counters, the ledger and the act log | a request id; a receipt; a ledger line | [crash-table.md](crash-table.md); [bot.md](../bot.md) 2.3 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J8: 2,704 scenarios (two crash points; an app crash with and without a keeper, a power cut, and a supervisor restarted inside a living app; the ledger deleted or not; the counters file put back or not), 0 violations: no id runs twice, no spent id runs, no finished act is taken as lost, no agent that ran is called "did not start", the limit holds. Each of six planted faults is caught (642, 180, 469, 56, 169 and 766 violating scenarios); the first model's 864 are kept beside it. The second run is its own post, [the crash table's second model](../../experiments/2026-12-22-architecture-crash-table-second-model.md). The model stands in for real files; the flush itself is DC3 (section 4) | T21 with the crash table's assertion, and the table's enumeration kept as a test beside it (S10, S19) |
| J9 | the supervisor and the hub: it sleeps until a slot fills | a signal | [events.md](../events.md) 6; [bot.md](../bot.md) 2.2 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J9: in 60 minutes with the report queue empty, 100 wakes and 0 planner calls; one report gives exactly 1 call. A supervisor that polls makes 360 calls and one that plans on every wake makes 100. The queue as ledger lines was not run | a scripted run with a counting planner: 0 model calls while the queue is empty (Q20; S19) |
| J10 | the keeper and the turn engine: acknowledged lines and a checkpoint | protocol lines with sequence numbers; a checkpoint | [processes.md](../processes.md) 6 | **shown on macOS** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J10: after 16 planted engine deaths and 20 random kills the folded count is 2,000 of 2,000 lines and the sum is exact. Folding every redelivered line gives 2,004 (2,018 under random kills); acknowledging first gives 1,996 (1,983). The binary format and the keyed proof were not run; the conversation part rests on A6 | a committed frame for every message of every released wire number (PRIOR E7, E8, E19), and a kill of the engine at each death point (S20) |
| J11 | the resolver and its sources | observations; a status | [state-and-recovery.md](../state-and-recovery.md) 5 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J11: 27 of 27 rows pass; dropping any one observation marked as a gap leaves every answer equal or unknown in 14,225 drops over 2,000 scripts; a drop with no gap gives 910 wrong known answers. Real paces and bounds (Q34) were not run | one table test per precedence row, the drop-one property, and the headline over every combination of its four inputs (S09) |
| J12 | the catalogue, the turn socket, the tool server and an agent | a turn tool's name and input; a reply | [acts.md](../acts.md) 6 | **shown on macOS** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J12: the agent's own tool server gets its answer; a call naming another conversation, a request that carries a caller field, and a peer not under the agent are each refused. The peer was read by process id; the pinned handle was not built. Linux and Windows are documentation only | S17's peer test on both runners, with the peer read by `LOCAL_PEERTOKEN` on macOS and `SO_PEERPIDFD` on Linux |
| J13 | Rust types, the page's types and the tools' schemas | generated declarations; examples | [ai-extension.md](../ai-extension.md) 3; [page-joint.md](page-joint.md) 3 | **shown** for the page's types; the tools' schemas are risk A19 | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J13: `cargo test --lib bindings` passes 27 of 27 at `25d3caa183`; 14 families already compare their committed TypeScript with the Rust types, and 10 inputs refuse unknown fields. No test ties the tools' JSON schemas to the Rust types: `crates/mcp-server/surface/` is written by hand | generate-and-compare (T5) for every family, and for the tools' schemas from S04 |
| J14 | the restart guard and a panic that unwinds | a caught panic | [concurrency.md](../concurrency.md) 3 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J14: in a release build that unwinds, the guard catches the panic and restarts the actor three times, then reports it failed at the fourth panic within Q11, and the program exits normally; built to abort, the program dies at the first panic with no restart | a planted panic per edge (R-ERR-8), and a test that asserts the build unwinds (`cfg!(panic = "unwind")`) |
| J15 | the clock port and the async runtime's timers | a deadline; three readings of time | [concurrency.md](../concurrency.md); [state-and-recovery.md](../state-and-recovery.md) 7.2 | **accepted risk** (A18); shown on macOS and Linux | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J15: on macOS `Instant` is `CLOCK_UPTIME_RAW` and tokio's timers are `Instant`, to the nanosecond, and the continuous clock is 120,700 s ahead of it (the sleep since boot). Linux has both clocks; the suspend itself was not observed. Windows was not shown | a clock-port test that owns all three readings (failure-modes.md 4.1), and on a Windows build the falsifier of A18 |
| J16 | service crates that never depend on each other, and facts and acts that need two domains | a port; a composition | [layers.md](../layers.md) 4.2 | **shown** | [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), J16: the real graph passes the boundary test and a copy with one planted edge fails with the named message; of five operations, three need no composition, one needs a port and one a composition. A new operation rebuilds its own crate and the app crate and no other (OE1). A real domain's size was not run | `family_boundary.rs`, which already refuses the edge by name (I13) |

## 3. The full rows

Each block gives the deadline and bound (Q ids), the failure form (the failure class and codes of
[errors.md](errors.md) 3.1), the unknown form (a reason of the one list in
[state-and-recovery.md](../state-and-recovery.md) 4), the behaviour against an older build, what
differs on Linux and Windows, and the six seam tests of [page-joint.md](page-joint.md) 12. A seam
test **passes** when the owning file writes it and a proof or a read agrees; a **gap** names what is
written but not shown, or still to be built, and the slice that closes it.

### J1. The page's calls and the dispatcher

- **Deadline and bound.** A query answers from an owner's present with no wait (Q44). A fetch has
  its declared deadline; an act has the door's (J3). The page gives up after pj-7.
- **Failure form.** `invalid`: `unknown-operation`; `not-allowed`; then the operation's own codes.
  A command that has not moved rejects with a string; the client turns it into the page-made
  `legacy-failure` (class `outside`, [page-joint.md](page-joint.md) 4), so a screen sees one form
  for the whole migration. No answer in time is the page-made `no-answer` (class `defect`).
- **Unknown form.** None at the dispatcher. The page's own `unconfirmed`, then `no-answer`
  ([page-joint.md](page-joint.md) 7).
- **Against an older build.** Both sides ship in one bundle ([processes.md](../processes.md) 7).
  During migration one build holds two shapes, the moved command and the fall-through one, and the
  client hides the difference.
- **Linux and Windows.** The same code. The webview's IPC path differs on Windows (ASSUMED), so S04's
  fall-through probe must run on the Windows runner. A custom command from a non-local origin is
  refused unless a remote capability names it (VERIFIED `tauri-2.13.1/src/webview/mod.rs:2228-2236`);
  the page is served from the local origin, so "app commands are not gated" ([acts.md](../acts.md)
  6) holds for the local origin only.
- **Seam tests.**
  - One shape: pass. `(name, json, request id)` in, `Reply` out.
  - One word: pass. Operation, caller, request id.
  - One way: pass. The page client's `call` reaches `dispatch`; nothing else crosses.
  - One failure form: gap. `legacy-failure` is written and not built (S04).
  - One test style: pass. Replies compared byte for byte (the proof, S04).
  - No visible joint: gap. The probe compares bytes, not call sites; S18's deletion of the page
    client is the test that a moved family changes no call site.

### J2. The catalogue and the act door

- **Deadline and bound.** None at run time: the list is built at start from compiled code.
- **Failure form.** A compile error. A duplicate name is caught by T1 and T3 before release and
  never reaches a reply.
- **Unknown form.** None.
- **Against an older build.** The same build.
- **Linux and Windows.** Nothing OS-specific.
- **What the proof corrected.** `act::<A>` takes two arguments: the domain's acts and the owner of
  the act's target kind. `Performs::settled` has no receiver, so it can read nothing but the value
  the door hands it. `#![forbid(unsafe_code)]` in every service crate is part of what makes the
  proofs unforgeable.
- **Seam tests.**
  - One shape: pass. An operation type and one list line.
  - One word: pass. Operation; query, fetch, act; authority class.
  - One way: pass. `catalogue.query::<Q>()` and `catalogue.act::<A>()` are the only registrations.
  - One failure form: pass. A compile error.
  - One test style: pass. Compile-fail cases, one per wrong addition.
  - No visible joint: pass. An author writes no transport code.

### J3. The act door and the fact owners

- **Deadline and bound.** Verify runs the owner's fresh read inside its class bound
  ([concurrency.md](../concurrency.md) 2.3) with the deadline of the target's source (Q45). Settle
  uses Q22 for ending a program; any other act names its own bound by a Q id (Q46). The door's
  claim on a target: Q32.
- **Failure form.** Before the log line: `changed`: `target-gone` or `target-changed`. A verify read
  past its deadline: `not-now`: `deadline-passed`, with no receipt, so the id stays free. An owner
  failed for good: `defect`: `atlas-defect`. After the log line an act is never `failed` unless
  `settled` proves "did not" ([acts.md](../acts.md) 4).
- **Unknown form.** After the log line only: `Unsettled(TimedOut)` when settle passes its bound,
  `Unsettled(OwnerFailed)`, `Unsettled(Restarted)` when found at start, and the owner's own reason
  when it cannot tell (Silent in the proof). A `Done` receipt carries the owner's revision.
- **Against an older build.** The same build.
- **Linux and Windows.** A process target is checked through a `pidfd` on Linux and a handle on
  Windows. On Windows a file target is checked by path, not by a held folder handle (S13).
- **What the proof corrected.** `Revision` is not sealed against the door itself, because owners
  live in several service crates. What holds "a `Done` carries the owner's revision" is the receipt
  test and its planted fault, not a type.
- **Seam tests.**
  - One shape: pass. A target; the owner's `Known<Level>` with its revision.
  - One word: pass. Verify, settle, receipt, revision.
  - One way: pass. One owner read function, called by verify and by settle (the fresh read of
    [facts.md](../facts.md) 2.3, folded into the owner's present).
  - One failure form: pass. `failed` before the log line; `unsettled` with a reason after it.
  - One test style: pass. The three scripted worlds of each act (T21).
  - No visible joint: gap. The control staying "doing" until its row reaches the receipt's
    revision (R-PAGE-18) is a page test, not shown by the sketch (S10).

### J4. Fact owners, the hub and the page

- **Deadline and bound.** Q8 caps a signal; one frame unacknowledged at a time; pj-10 naming bound;
  pj-7 give-up.
- **Failure form.** The stream closes: the page opens a new one and starts from the present
  (revisions restart with the app process, [events.md](../events.md) 6).
- **Unknown form.** The page's `unconfirmed`, then `no-answer` ([page-joint.md](page-joint.md) 7).
- **Against an older build.** One bundle. A new app process means a new stream id.
- **Linux and Windows.** Nothing OS-specific.
- **What the proof corrected.** Dropping a reply older than the revision already seen is
  load-bearing: in the replay more replies were dropped than frames sent. It has its own page test,
  not only a sentence in [facts.md](../facts.md) 2.4.
- **Seam tests.** See [page-joint.md](page-joint.md) 12, row "a signal".

### J5. The lease, the lanes and the kernel's exit notices

- **Deadline and bound.** Q6 (a lease's life), Q2 (zero reads after expiry), Q7 (freshness under a
  lease).
- **Failure form.** None reaches a caller: a lane answers only its owners.
- **Unknown form.** A failed registration or a full inbox sends the gap `Overflow`, which the next
  full read closes. When the lease returns: known as of (`Behind`) until the first full read, and
  one probe per tracked key ([facts.md](../facts.md) 2.3).
- **Against an older build.** The same build.
- **Linux and Windows.** A `pidfd` per tracked process on Linux, closed with the lease (run). On
  Windows a process handle opened for waiting, released with the lease (documentation only, not
  run); with no process source there nothing is tracked (S05b).
- **Seam tests.**
  - One shape: pass. A lease: holder, topics, freshness.
  - One word: pass. Lease, lane, exit notice.
  - One way: pass. The lease table in `actor-kit`; only a lane calls a source.
  - One failure form: pass. A gap with its reason.
  - One test style: gap. Counting is shown on macOS and Linux, and differs there: a descriptor count
    on Linux, a count of registrations at the port on macOS. Windows has none, because it has
    no process source. The lease's expiry (Q6) and renewal were not run (S06).
  - No visible joint: gap. One renewal per visible screen (R-PAGE-14) is a page test (S06).

### J6. The turn engine and the act door (a stop never queues)

- **Deadline and bound.** Q22 for `agent_end`; Q47 for `turn_cancel`.
- **Failure form.** `changed`: `target-gone` when the agent had already ended; `not-now`:
  `app-closing`.
- **Unknown form.** `Unsettled(TimedOut)`: the program still runs after Q22. It is shown as "still
  running" with End offered again.
- **Against an older build.** The agent program is someone else's, of any version. A protocol cancel
  it does not understand counts as no answer, so the order is handle, log line, signal
  ([processes.md](../processes.md) 4); the signal works whatever the agent's version.
- **Linux and Windows.** Linux ends the group as macOS does (same calls, not run). Windows has no
  graceful step: the stop is the hard end, the receipt is `Done` when the handle reports exit and
  `Unsettled` past Q22, and the button says so before the press ([layers.md](../layers.md) 8).
- **What the proof corrected.** The cancel handle only marks the turn; the signal by process key ends
  it, because the actor stays inside its write until the child dies. A design in which the actor
  must notice the handle first fails exactly like the inbox path.
- **Seam tests.**
  - One shape: pass. An act with a cancel handle.
  - One word: pass. Stop, cancel handle, process key.
  - One way: pass. Handle, log line, signal.
  - One failure form: pass. The receipt; `unsettled` past Q22.
  - One test style: pass. "An agent that never reads".
  - No visible joint: gap. Stop in the conversation and End in Running being one act is a screen
    property, and the stop across a keeper's socket was not run (S11, S20).

### J7. The judge and the authority table

- **Deadline and bound.** None: the judge is pure. The facts it needs are read beforehand, each
  within its source's deadline.
- **Failure form.** `Refuse(code)`: `not-allowed`, sent to the agent as the protocol's rejection.
  `AskPerson` is reply kind `waiting`, which is not a failure.
- **Unknown form.** A `JudgeFacts` field that is `Unknown(_)` never yields `Allow`: `AskPerson` where
  the person can be asked, `Refuse` otherwise ([turn-engine.md](../turn-engine.md) 2.3).
- **Against an older build.** The same build.
- **Linux and Windows.** Nothing OS-specific.
- **Seam tests.**
  - One shape: pass. `(Mandate, Request, JudgeFacts) -> Verdict`.
  - One word: pass. Mandate, judge, verdict, card.
  - One way: pass at the door. The door's admit step asks the judge; a test refuses a second way to
    admit. The other road, the program's own permission question, is a gap until S16's suite asks
    `get_concepts` on both roads (the protocol runner's permission question and the API runner's
    turn tool) and sees one verdict, sees the judge's Allow leave one
    `request_answer` line with no second judge call, and sees a turn-socket `request_answer`
    refused. A vault write has only the first road.
  - One failure form: pass. `Refuse(code)` of class `not-allowed`.
  - One test style: pass. A table test per rule and a counting judge.
  - No visible joint: gap. One card, answerable once from either screen, is a page test (S10).

### J8. The supervisor, the counters, the ledger and the act log

- **Deadline and bound.** Q12 (a run's receipts kept until acknowledged), Q42 (resumes), Q13 (the
  log's trim), Q43 (one writer), Q52 (flushed writes per reserved step).
- **Failure form.** `outside`: `cannot-record` when the act log cannot be written; that is before the
  log line, so nothing ran. Past Q13 the log refuses new acts with it and never drops an
  unacknowledged line.
- **Unknown form.** A reserved id with no receipt after a restart: `Unsettled(Restarted)`; a
  program that may have started and could not be named: `Unsettled(Unnamed)`
  ([crash-table.md](crash-table.md)).
- **Against an older build.** The same build for the app. The ledger and the act log are files that
  outlive a build, with a format number from the first day ([processes.md](../processes.md) 7;
  [persistence.md](persistence.md); T22).
- **Linux and Windows.** The flush differs: `F_FULLFSYNC` on macOS (M14); `fsync` on Linux, measured
  in a virtual machine to reach the device (M15), where a drive that ignores flush requests can still
  lose the line; `FlushFileBuffers` on Windows, from documentation only, with no folder flush. A
  power cut may lose a "will do" line there, and the world is read as it is
  ([layers.md](../layers.md) 8).
- **What the proof corrected.** After a power cut between steps 5 and 8 the supervisor starts at most
  two agents in total, under two attempt ids, and one is alive: the new boot proves the first gone,
  so its attempt is spent and the next begins. "At most one" holds for a process crash only. The
  review that followed found three cases outside the first model, and the second model holds each
  only with its fix: a supervisor restarted inside a living app must be answered `InFlight` or
  `Waiting`, not "none" (crash-table 3.1); a reboot gives the closed `Unsettled(Unnamed)`, never
  `did-not-start` (crash-table 3, row 4); and a counters file put back is refused by the keychain's
  generation (crash-table 4).
- **Seam tests.**
  - One shape: pass. A request id; a receipt; a ledger line.
  - One word: pass. Receipt, ledger, and "reserve" for a run's step (the door's claim is the other
    use of the word, and is not this one).
  - One way: pass. The supervisor reads receipts by query and never sends a reserved id again.
  - One failure form: pass. `unsettled` with `Restarted`.
  - One test style: pass. T21 with the crash table's assertion.
  - No visible joint: gap. A resumed run showing one history with no step twice is a run test, not
    shown by the model (S19).

### J9. The supervisor and the hub

- **Deadline and bound.** None: the supervisor sleeps on a slot. Q20 (0 model calls while the report
  queue is empty).
- **Failure form.** None reaches a caller. The restart guard restarts the supervisor (Q11).
- **Unknown form.** `Unknown(Restarted)` for what it had read, until it reads its queries again.
- **Against an older build.** The same process.
- **Linux and Windows.** Nothing OS-specific.
- **Seam tests.**
  - One shape: pass. `(topic, revision)` in a slot.
  - One word: pass. Topic, revision, signal.
  - One way: pass. An in-process subscription to the hub.
  - One failure form: pass. None.
  - One test style: pass. A scripted run with a counting planner.
  - No visible joint: gap. The supervisor reading the same queries as the page is shown for the
    hub's side only; the report queue as ledger lines was not run (S19).

### J10. The keeper and the turn engine

- **Deadline and bound.** Q18 (unacknowledged lines), Q29 (checkpoint), Q30 (memory), Q31 (wait for the
  app), Q48 (proof and greeting).
- **Failure form.** A keeper that fails the proof is never a caller and gets no reply. Its agent is
  read by process key. An unknown request is answered with a code.
- **Unknown form.** `life` comes from a probe of the agent's process key. `doing` and `waiting` are
  `Unknown(Restarted)` until the held lines are taken
  ([state-and-recovery.md](../state-and-recovery.md) 7.1, row 5a). Past Q48 with no greeting:
  `Unknown(Silent)`, with End offered by process key.
- **Against an older build.** The app reads every released wire number. A newer keeper after a
  downgrade sends a greeting whose number the app does not know: the app answers nothing, reads
  `life` by probe, and shows "this agent was started by a newer Atlas" with End. Test: build n reads
  a committed greeting of number n+1.
- **Linux and Windows.** A Unix socket on Linux (the AppImage's keeper is copied to app data first); a
  named pipe on Windows, whose client process id is read as in J12. The frames are the same and the
  resume logic does not depend on the transport. The keeper is not offered on Windows until S17's
  Windows peer check exists.
- **What the proof corrected.** The checkpoint names `upto`, the last line it folds, and is the only
  acknowledgement; the engine skips redelivered lines at or below it. Two frames fail at the moment
  between them.
- **Seam tests.**
  - One shape: pass. Framed messages with sequence numbers; a checkpoint with `upto`.
  - One word: pass. Keeper, line, checkpoint.
  - One way: pass. The wire of [processes.md](../processes.md) 6.3.
  - One failure form: pass. An unknown request is answered with a code; a failed proof with nothing.
  - One test style: gap. The kill rounds are shown; the committed frame for every message of every
    released number is S20's work.
  - No visible joint: gap. A conversation reading the same with or without a keeper is shown for the
    fold only, and the conversation part rests on A6 (S20).

### J11. The resolver and its sources

- **Deadline and bound.** Q7 (paces), Q34 (speaking), Q33 (a wake), Q39 (sign-of-work windows).
- **Failure form.** None: the resolver is a fold.
- **Unknown form.** Every reason of the one list; known as of (`Woke`) after a wake; `NoSource` where
  a port has no implementation on this operating system.
- **Against an older build.** The same build. Its sources are other people's files: a newer agent
  program's session file can hold a record kind Atlas does not know, which makes `doing`
  `Unknown(Skipped)` ([state-and-recovery.md](../state-and-recovery.md) 5.3).
- **Linux and Windows.** More precedence rows answer `NoSource`.
- **What the proof corrected.** W2 reads "a word has arrived and no key was pressed since"; a gap is
  not silence, so a source in an open gap does not hand the question to a weaker row (75 violations
  otherwise); the engine pushes one whole level per conversation, never a field at a time (71
  otherwise); and the headline has a row for "working, no sign seen" (2 of 81 combinations had none).
  All four are written in [state-and-recovery.md](../state-and-recovery.md) 5.
- **Seam tests.**
  - One shape: pass. Observations in, `Status` out.
  - One word: pass. Observation, gap, the one list of reasons.
  - One way: pass. The precedence table.
  - One failure form: pass. None; unknown with a reason.
  - One test style: pass. One table test per row and the drop-one property.
  - No visible joint: gap. The page drawing three treatments and no more is a page test (S09).

### J12. The catalogue, the turn socket, the tool server and an agent

- **Deadline and bound.** Q25 (tools offered), Q36 (definitions), Q49 (peer check and greeting). A call
  has its operation's own deadline.
- **Failure form.** A peer not under the agent: `not-allowed`; then the operation's own codes. Every
  failure reaches the agent as a readable result, never a protocol error (R-ERR-13). A socket that
  cannot be reached is `app-unreachable` (class `not-now`), made by the tool server from its closed
  list ([errors.md](errors.md) 10).
- **Unknown form.** When an act's reply is lost on the socket, the tool server reads the receipt by
  request id once (a query, not a retry), then answers `unsettled` with the reason the receipt gives.
- **Against an older build.** Today the same bundle. From S21 a hosted agent and the tool server it
  started outlive an update, so the turn socket's greeting carries the bundle's version and a tool
  server of another version is answered `tool-changed` (class `changed`) for every call
  ([processes.md](../processes.md) 7). Test: build n+1 refuses a committed greeting of build n.
- **Linux and Windows.** The peer is read as a pinned handle: `LOCAL_PEERTOKEN` on macOS,
  `SO_PEERPIDFD` on Linux 6.5 and later (else `SO_PEERCRED` and the start time), and on Windows the
  named pipe's client process id opened as a handle and checked for membership of the agent's job
  object. A process id read and then walked to its parent can be reused in between; the pinned handle
  closes that. Until the Windows check exists the turn socket is not offered there, and the
  conversation says so ([layers.md](../layers.md) 8).
- **Seam tests.**
  - One shape: pass. `(name, json)` over the socket, `Reply` back, no caller field.
  - One word: pass. Turn tool, peer, mandate.
  - One way: pass. The turn socket to `dispatch`.
  - One failure form: pass. `Reply`, carried to the agent as a readable result.
  - One test style: gap. The proof ran on macOS by process id; S17's peer test on both runners, by
    the pinned handle, is that slice's work.
  - No visible joint: gap. A tool answering the same in a turn of either runner needs the API runner's
    in-process call, which needs no socket, beside the protocol runner's (S17).

### J13. Rust types, the page's types and the tools' schemas

- **Deadline and bound.** Not a run-time joint.
- **Failure form.** Generate-and-compare fails the build (T5).
- **Unknown form.** None.
- **Against an older build.** See [page-joint.md](page-joint.md) 12, row "a type". The public contract
  for outside agents (`surface/`) is versioned on its own; until S04 generates it from the Rust
  types it is written by hand, and nothing fails when the two drift (A19).
- **Linux and Windows.** Nothing OS-specific: the same build on all three CI runners.
- **Seam tests.** See [page-joint.md](page-joint.md) 12, row "a type".

### J14. The restart guard and a panic that unwinds

- **Deadline and bound.** Q11.
- **Failure form.** An actor failed for good: its topics read `Unknown(OwnerFailed)`. A panic inside an
  act is `Unsettled` ([acts.md](../acts.md) 4). A conversation's actor is never restarted: it ends as
  failed, and the guard's failure path sends that conversation's `agent_end` by process key
  ([lifecycle.md](lifecycle.md) 7), so its agent program is not left running unowned.
- **Unknown form.** `Unknown(Restarted)` between the restart and the first read.
- **Against an older build.** The same build. It holds only while the release profile keeps unwinding
  panics: the release profile's comment says unwinding "leaves the window standing" (`src-tauri/Cargo.toml`), and the test above asserts it.
- **Linux and Windows.** Nothing OS-specific.
- **Seam tests.**
  - One shape: pass. A caught panic.
  - One word: pass. Restart guard, failed.
  - One way: pass. The guard is the only `catch_unwind` in a service crate (R-ERR-8).
  - One failure form: pass. `Unknown(OwnerFailed)`; `atlas-defect` to whoever asks.
  - One test style: pass for the guard (J14's run); a planted panic per edge is the slice's test.
  - No visible joint: gap. A restarted owner showing only as unknown, then known, is shown nowhere yet.

### J15. The clock port and the async runtime's timers

- **Deadline and bound.** Q33 (a sleep is noticed), Q40 (back-off), Q51 (a due-time sleep).
- **Failure form.** None.
- **Unknown form.** None; a sleep gives known as of (`Woke`) for one pace.
- **Against an older build.** The same build.
- **Linux and Windows.** The port holds three readings: awake (deadlines and ages), continuous (a
  sleep is continuous minus awake, never the wall clock, which a time change moves) and wall (display
  and due times only). macOS: awake is `CLOCK_UPTIME_RAW`, which is `Instant` and tokio's timers;
  continuous is `CLOCK_MONOTONIC`. Linux: awake is `CLOCK_MONOTONIC`, continuous is `CLOCK_BOOTTIME`
  (from the docs and both clocks read; a suspend was not observed). **Windows is accepted risk A18**:
  `Instant` is the performance counter, whether it counts sleep is not specified, and if it does a
  deadline that passed asleep fires at wake. The port would then take `QueryUnbiasedInterruptTime`
  as awake and `QueryInterruptTime` as continuous, with its own timer. The falsifier is in
  [assumptions-and-risks.md](../assumptions-and-risks.md): on a Windows build, sleep with a shorter
  tokio sleep pending; if it fires at wake, the counter counts sleep.
- **Seam tests.**
  - One shape: pass. Instants from one port.
  - One word: pass. Awake clock, continuous clock, wall clock.
  - One way: pass. The clock port; the lint refuses any other clock read (I17).
  - One failure form: pass. None.
  - One test style: gap. A test that owns all three readings is written as a rule and not yet as a
    test (S09).
  - No visible joint: gap on Windows. An age after a sleep being the age it had before holds on macOS
    and Linux and is the thing A18 puts at risk.

### J16. Service crates and compositions

- **Deadline and bound.** Not a run-time joint.
- **Failure form.** A forbidden edge fails the boundary test, by name.
- **Unknown form.** None.
- **Against an older build.** The same build.
- **Linux and Windows.** Nothing OS-specific.
- **Seam tests.**
  - One shape: pass. A port; a composition.
  - One word: pass. Port, composition, service crate.
  - One way: pass. The root composes; service crates depend on ports only.
  - One failure form: pass. A build failure.
  - One test style: pass. The boundary test.
  - No visible joint: gap. An operation that needs two domains being one file in the composition is
    shown for one composition; a real domain's size was not run.

## 4. Design checks

Four checks were run beside the joints, each on a decision the package had made and the review had
questioned. They are in [the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md)
under their own ids.

| Id | The question | Result | File it changed |
|---|---|---|---|
| DC1 | `model-providers` as rows or as one enum | One enum whose single `match` returns its row: adding a fourth provider edits 3 places against 9 for an enum with a `match` per field, and a provider left out of the list cannot compile, where rows allow a misspelled id that is `None` only at run time ([the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), DC1). | [ai-extension.md](../ai-extension.md) 2.6 (and Q24's "1 row" becomes "1 variant with its row") |
| DC2 | how a hosted agent program is ended | Today's 1 s then kill cuts an agent that needs 1.5 s to save its state; the design's Q22 wait lets it finish, but an agent that ignores the signal stays (2 still running at 2 s and at 10 s), so the person is told and offered a second act, and only a quit with no keeper ends with a kill ([the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), DC2). Windows has no graceful step, so there End is the hard end. | [processes.md](../processes.md) 4, the stop order |
| DC3 | whether one flushed act-log line reaches the disk on Linux and Windows | On a Linux virtual machine `fsync` and `fdatasync` cost 500 to 2,500 times an unflushed write, so the request reaches the device; whether a drive honours it is the hardware's; Windows stays documentation only ([the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), DC3). | [assumptions-and-risks.md](../assumptions-and-risks.md) 2, and measurement M15 in [quality-and-budgets.md](../quality-and-budgets.md) 1 |
| OE1 | whether ratchet R16 folds into R11 and Q38 can be dropped | Both: of R16's 51 modules 4 have no edge, so the merged R11 lists modules as well as edges; a new operation rebuilds its own crate and the app crate only, which the boundary test already fixes, and a new word in the contract crate rebuilds every crate and is reviewed as a contract change ([the joint proofs](../../experiments/2026-12-22-architecture-joint-proofs.md), OE1-R16-Q38). | [quality-and-budgets.md](../quality-and-budgets.md) 4 (and Q38's withdrawal in 3) |

## 5. Where two parts decided the same question

Every row is settled: one part decides, and a second that needs the answer asks it.

| The question | Decided by | Where it is written |
|---|---|---|
| Did this act already run? | the door's receipts; the run's ledger is only the record | [crash-table.md](crash-table.md) 3 and 4: a supervisor asks about a reserved id and never sends it again; [acts.md](../acts.md) 4, Admit |
| May this run do more? | the counters, beside the allowance | [bot.md](../bot.md) 2.3; Q42 counts resumes by the counter, never by the ledger's fold |
| Does this agent need the person for this write? | the judge, from the mandate; the authority table's `Judge` cell asks it, and no scope reads a mandate | [acts.md](../acts.md) 5, "One decider for 'does this agent need the person'"; [turn-engine.md](../turn-engine.md) 2.3 |
| Did the effect happen? | the fact owner, by a fresh read the owner folds into its present; the door asks it in verify and in settle | [acts.md](../acts.md) 4, Settle; [facts.md](../facts.md) 2.3, "A fresh read is not a lease" |
| Which source decides when two disagree, or one is in a gap? | the stronger source, and while its gap is open the answer is unknown, not the weaker row's | [state-and-recovery.md](../state-and-recovery.md) 5.5 |
| Who ends an agent whose conversation's actor failed? | the restart guard's failure path, by process key | Q11 in [quality-and-budgets.md](../quality-and-budgets.md); [lifecycle.md](lifecycle.md) 7 |

## 6. Rules

**R-JOINT-1. Every joint between two parts has a row in section 2 and a full row in section 3,
with its status.**
*Why.* The review of 2026-12-21 found every blocking fault at a joint nobody had walked (section 1).
*Held by.* The package check (`pnpm architecture:check`, added by S04) fails when a joint of the table in section 2 has no full row in
section 3. An architecture test lands with S04 for a joint named in code: a joint named in code that
has no row fails with "a new joint has no row: add it to detail/joints.md with its status and its
full row".

**R-JOINT-2. A joint is called shown only when something supports the joint itself, not its two
sides.**
*Why.* Each part of this design was supported alone, and the faults were between them (section 1).
*Held by.* Review of the status column, which names what supports the joint; the failure message is
"the evidence is for one side only: mark the joint accepted risk or write what shows the joint".

**R-JOINT-3. One question has one decider; a second part that needs the answer asks the first.**
*Why.* Two parts that each decide one question disagree sooner or later (section 5).
*Held by.* The door suite and the fleet gate for the judge and for settle (J7, J3); review for any
other. The failure message is "two parts decide `<question>`: name the owner and make the other ask".
