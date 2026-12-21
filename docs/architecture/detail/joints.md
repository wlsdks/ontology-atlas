---
title: "Joints: where two parts meet, and whether the joint is shown"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Joints: where two parts meet, and whether the joint is shown

**In one minute.** A joint is a place where two parts of the design must work together. The
review of 2026-12-21 found that every blocking fault sat at a joint nobody had walked. This file
lists the sixteen joints, what crosses each, who owns its contract, and its status: **shown** (a
code read, a measurement, a compile or a cited source supports the joint itself), **partly shown**,
or **assumed** (only the two parts are supported, each alone). Four are shown, four are partly
shown and eight are assumed.

**This file is thin.** The owner asked for a full row per joint: the deadline and bound, the
failure and unknown form, the behaviour when one side is an older build, and the six seam tests.
Only the page's joint has that depth, in [page-joint.md](page-joint.md). The full rows, and the
architecture test that fails on a joint with no row, are on the open list of
[README.md](../README.md), section 8.

## 1. The joints

| # | The joint | What crosses, in one shape | Who owns the contract | Status | What shows it, or would |
|---|---|---|---|---|---|
| J1 | the page's calls and the dispatcher, in front of the framework's handler list | a name, an input, a request id in a header; a reply | [acts.md](../acts.md) 2; [page-joint.md](page-joint.md) | **assumed** (A2) | the first acceptance test of slice S04: a command of each kind that falls through answers as today |
| J2 | the catalogue and the act door: one list line registers an act whose authority class picks its ports | the operation's types; the two proofs | [acts.md](../acts.md) 3; [ai-extension.md](../ai-extension.md) 1 | **shown, compile only** | a standalone sketch kept outside the repository ([attack-answers.md](attack-answers.md), section 4): `cargo check` passes, and four wrong additions fail to compile as intended. It shows the types fit; it runs nothing |
| J3 | the act door and the fact owners: verify and settle | a target; the owner's level and its revision | [acts.md](../acts.md) 4; [facts.md](../facts.md) 2.3 | **assumed, and it overlaps** | the fix is decided and not yet written: verify and settle ask the owner (open list, I7) |
| J4 | fact owners, the hub and the page: a signal, then a query, then a redraw | `(topic, revision)`; a fact sheet with the revisions it was built from | [events.md](../events.md) 6; [page-joint.md](page-joint.md) 7 | **partly shown** | the signal's size and rate were measured (PRIOR E21, E4); the acknowledged frame is not tested. Committed frames replayed on the page would show it |
| J5 | the lease, the lanes and the kernel's exit notices | a lease; a notice | [facts.md](../facts.md) 2.3 | **partly shown** | the kernel mechanism was measured (M4); dropping notices with the lease is slice S06's test |
| J6 | the turn engine and the act door: prompts and answers are acts; a stop never queues | an act; a cancel handle | [processes.md](../processes.md) 4; [turn-engine.md](../turn-engine.md) | **assumed** | the engine suite's "agent that never reads", with the order of a stop written out: handle, line, signal |
| J7 | the judge and the authority table | a request and a mandate; allow, refuse or ask the person | [acts.md](../acts.md) 5; [turn-engine.md](../turn-engine.md) 2.3 | **assumed, and it overlaps** | the fix is decided and not yet written: the door's admit step asks the judge (open list, I1) |
| J8 | the supervisor, the counters, the ledger and the act log | a request id; a receipt; a ledger line | [crash-table.md](crash-table.md); [bot.md](../bot.md) 2.3 | **shown on paper** | the joined crash table walks every crash point and what each file holds. No code runs it; T21's added assertion is its test |
| J9 | the supervisor and the hub: it sleeps until a slot fills | a signal | [events.md](../events.md) 6; [bot.md](../bot.md) | **assumed** | the scripted run: zero model calls while the report queue is empty (Q20). A cited source reports the same idea working (SOURCE runtime S10, S24) |
| J10 | the keeper and the turn engine: acknowledged lines and a checkpoint | protocol lines with sequence numbers; a checkpoint | [processes.md](../processes.md) 6 | **partly shown** | the wire was measured for terminals (PRIOR E7, E8, E19); the conversation part is assumption A6 |
| J11 | the resolver and its sources | observations; a status | [state-and-recovery.md](../state-and-recovery.md) 5 | **partly shown** | the fold from hook words is tested for order (PRIOR E18, E25); the precedence table is new and needs one table test per row |
| J12 | the catalogue, the turn socket, the tool server and an agent | a turn tool's name and input; a reply | [acts.md](../acts.md) 6 | **assumed** | slice S17's peer test, for both runners; no suite yet runs a turn tool end to end through a real tool server |
| J13 | Rust types and the page's types and the tools' schemas | generated declarations; examples | [ai-extension.md](../ai-extension.md) 3; [page-joint.md](page-joint.md) 3 | **shown** | the repository does it today for one family (VERIFIED `src-tauri/src/open_vault/bindings_tests.rs:34-35`, `:60`) |
| J14 | the restart guard and a panic that unwinds | a caught panic | [concurrency.md](../concurrency.md) 3 | **shown** | VERIFIED `src-tauri/Cargo.toml:335-337`: the release build keeps unwinding panics |
| J15 | the clock port and the async runtime's timers | a deadline | [concurrency.md](../concurrency.md); [state-and-recovery.md](../state-and-recovery.md) 7.2 | **assumed** | read which system clock the runtime's timer uses on each shipped platform |
| J16 | service crates that never depend on each other, and facts and acts that need two domains | a port; a composition | [layers.md](../layers.md) | **assumed**; walked on paper | place the first three real operations and count the ports and compositions each needs (done on paper in [attack-answers.md](attack-answers.md), section 5) |

## 2. Where two parts decided the same question

| The question | Decided by | State |
|---|---|---|
| Did this act already run? | the door's receipts and the run's ledger | settled: [crash-table.md](crash-table.md); a supervisor asks about a reserved id and never sends it again |
| May this run do more? | the ledger's fold and the counters | settled: the counters, beside the allowance; the ledger is the record ([bot.md](../bot.md) 2.3) |
| Does this agent need the person for this write? | the judge, and the authority table with its scopes | decided, not written: one decider, the judge (open list, I1) |
| Did the effect happen? | the door's settle step, and the fact owner | decided, not written: the owner (open list, I7) |

## 3. Rules

| Id | Rule | Why | Mechanism | Failure message | State |
|---|---|---|---|---|---|
| R-JOINT-1 | Every joint between two parts has a row in this file with its status. | joints.md 1 | review, because the list of parts is prose today; an architecture test is on the open list | "a new joint has no row: add it to detail/joints.md with its status" | planned: with the full rows |
| R-JOINT-2 | A joint is called shown only when something supports the joint itself, not its two sides. | joints.md, "In one minute" | review | "the evidence is for one side only: mark the joint assumed" | planned |
| R-JOINT-3 | One question has one decider; a second part that needs the answer asks the first. | joints.md 2 | review; the door suite and the fleet gate for the two named cases | "two parts decide `<question>`: name the owner and make the other ask" | planned: S10 |
