---
title: "Migration: the planned order, twenty-four slices, each shippable alone"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Migration: the planned order, twenty-four slices, each shippable alone

**In one minute.** This is a plan, not scheduled work. It gives the order in which the target would
be built, and nothing in it starts until the owner says so; a slice is then started one at a time.
The target is reached in twenty-four slices. Each one ships by itself, keeps
every feature, can be rolled back by reverting its merge, and has an acceptance test that fails on
today's code and passes after. The first three are small fixes of defects the audit found and need
no new structure. The rest build the structure in the order its parts are first needed: the
catalogue, the facts, the door, the engine, resumable runs, the keeper, bots. The control tower's
own product slices ride on them. Words: [glossary.md](glossary.md). Numbers:
[quality-and-budgets.md](quality-and-budgets.md).

## 1. Rules every slice follows

1. **Ships alone.** After the slice merges, `main` is releasable. Nothing waits for a later slice
   to be correct.
2. **Keeps every feature.** A port from TypeScript to Rust reproduces behaviour recorded as goldens
   first. No feature is retired to make a slice smaller.
3. **Old and new side by side, then the old is deleted in the same slice or the next named one.**
   Old command names keep answering until their last caller has moved; then the code is removed, not
   left (no dead code). Where behaviour could differ, a switch chooses, and the slice that removes
   the switch is named.
4. **Rollback is a revert.** No slice changes the format of a file a person owns. New files (the act
   log, the ledger's new line kinds) are additive and carry a format number from their first day.
5. **A test that fails today.** Each acceptance test is written first and seen to fail, as
   `/gate-probe` requires for a new gate.
6. **A crate is created by its first user.** No slice creates an empty crate.
7. **One-way changes carry their record** ([decisions.md](decisions.md)) in the same pull request.

Sizes are estimates, not measured (assumption A9): S is days, M is one to two weeks, L is longer
and is already split as far as it can ship.

## 2. The order

```
 first ─► S01 S02 S03          small fixes, independent of everything
          │
          ▼
         S04                  the catalogue and the dispatcher: everything after stands on it
          │
     ┌────┴───────────────┬───────────────────────┐
     ▼                    ▼                       ▼
 S05 S06 S07 S08 S09   S10 S11 S12 S13        S14 S15 S16 S17 S18
 facts                 the door and acts      the turn engine
     │                    │ (S11 needs S05)       │ (S16 needs S10)
     └────────────┬───────┴───────────────────────┘
                  ▼
                 S19                  runs in Rust; attempts resume from files
                  │
          ┌───────┴────────┐
          ▼                ▼
       S20 S21          S22 S23 S24
       the keeper       bots for people; the fleet gate
```

The three middle tracks can run in parallel after S04, by different people or agents, with the two
cross-edges shown. The keeper is not on the path to bots: a run is correct from S19, and S20 and S21
make the common case cheap.

## 3. The slices

### Small fixes

| | **S01. A Git read cannot hang, and one stuck read cannot silence the rest** |
|---|---|
| Does | `work_status/git_read.rs` uses the runner with a deadline (Q5); the `READING` flag gets a guard that clears it on every exit path |
| Owns | `src-tauri/src/work_status/git_read.rs`, `activity.rs` |
| Keeps | every Running fact; a read past its deadline answers unknown, where today it never answers |
| Fails today | a test with a stand-in `git` that never exits: `git_read` must return within the deadline, and the next activity read must still answer. Today the first call does not return (`git_read.rs:23-28`) |
| Rollback | revert |
| Size | S |

| | **S02. A page reload ends that window's conversations** |
|---|---|
| Does | the page-load hook that already ends the API runner's turns also ends that window's agent programs, by process key |
| Owns | `src-tauri/src/lib.rs` (the page-load hook), `acp/session.rs` (a window label per session) |
| Keeps | everything; today the page loses the conversation on reload and its agent runs on, unanswered, until quit |
| Fails today | a test that starts a scripted agent for a window and reloads: no agent of that window is left. Today one is (`lib.rs:276-297`) |
| Rollback | revert |
| Later | S16 replaces "ends" with "survives" for the protocol runner |
| Size | S |

| | **S03. No process is signalled by its number alone; a worktree can hold more than one agent** |
|---|---|
| Does | `signal_process` takes a process key and verifies the start time before the signal; the session registry holds a process key per session instead of one process id per worktree |
| Owns | `src-tauri/src/child_process/signal.rs` and its callers; `work_status/worktrees.rs` (`attach_acp_sessions`) |
| Keeps | every stop and every row |
| Fails today | a test that asks to signal a key whose start time differs from the live process: refused. Today the function takes a bare `u32` (`signal.rs:20-22`) and signals. A fixture with two conversations in one worktree shows two; today the second overwrites the first (`worktrees.rs:497-506`) |
| Rollback | revert |
| Size | S |

### The catalogue

| | **S04. The catalogue, the dispatcher in front of the handler list, and the first typed queries** |
|---|---|
| Does | creates `atlas-contract` and `act-door` (the dispatcher half only). The invoke handler asks the catalogue first and the old handler list second. Declares Running's eleven reads as queries; their page types are generated. Adds the `topics!` list with its compile-fail test. Adds `pnpm operation:new`, `catalogue:find`, `catalogue:check`. Adds the legacy list of app-crate module edges (R11) and tests T1 to T6 and T16 |
| Owns | two new crates; `src-tauri/src/transports/page.rs`; `src/shared/contract/`; `src/shared/lib/work-status/tauri-work-status.ts` (its 29 hand types deleted) |
| Keeps | every command name and its JSON, so no page call site and no browser fake changes |
| Fails today | (1) the probe: three fall-through commands, one with a `Channel` argument, one with a raw-bytes reply, one that is not `async`, answer byte for byte as before through the composed handler; (2) the generator test compares the committed TypeScript with the Rust types, and a renamed Rust field fails it; today a renamed field compiles and the page gets an empty row; (3) `pnpm operation:new --dry-run` lists what Q24 allows |
| If the probe fails | plan B of [acts.md](acts.md), section 2: generated `#[tauri::command]` wrappers; the rest of the slice is unchanged |
| Measures | the time to a first green check for a query, in a small crate and in the app crate |
| Rollback | revert; the old handler list still holds every name during this slice |
| Size | M |

### Facts

| | **S05. One process listing per round: `actor-kit`, `machine-calls`, the process lane, `machine-facts`** |
|---|---|
| Does | creates `actor-kit` (actor start, restart guard, inbox constructor, clock port, `run_blocking`, lane, lease table) and `machine-calls`; moves the process listing and load sampling behind one lane; `machine-facts` owns load, long programs and the snapshot. The old commands answer from the owner |
| Owns | three new crates; `work_status/agent_processes.rs`, `load.rs`, `system_calls/macos/processes.rs` move |
| Keeps | every figure Running shows; the read caps (N16) |
| Fails today | a counting process source: one board ask causes exactly one listing (Q3). Today it causes up to three (`work_status/mod.rs:80,110,137`). A planted panic in a read: the next read still answers, and the restart is counted (Q11) |
| Rollback | revert; the commands' names and answers are unchanged |
| Size | M |

| | **S06. Leases** |
|---|---|
| Does | the lease table in `actor-kit`; the page renews one lease per visible screen; lanes read only under a lease: a lane asks the lease table, and an architecture test holds that only a lane calls a source |
| Owns | `actor-kit`; `src/views/work-status/model/` (one renewal in place of "keep asking") |
| Keeps | "nothing is read while hidden", now with a test |
| Fails today | with counting sources and a test clock and no page at all: after the lease ends, zero reads and zero watchers (Q2, Q6). Today nothing but a page can end the reads, so the test cannot pass |
| Rollback | revert |
| Size | S |

| | **S07. `repository-state`: Git by notice, keyed by repository** |
|---|---|
| Does | one Git lane per repository; file notices mark worktrees dirty; `RepositoryId` minted by Consent; the per-process statics of `file_pulse.rs` and `activity.rs` are deleted |
| Owns | new crate `repository-state`; `work_status/worktrees.rs`, `activity.rs`, `git_read.rs`, `file_pulse.rs`, `merged_count.rs` move |
| Keeps | every worktree fact; Trash and Cleanup still work on the same rows |
| Fails today | a fixture of two repositories: an ask for B never returns A's value. Today the load sampler can (`load.rs:298`). A fixture of 50 worktrees: one file notice causes at most two Git processes, and a full board at most 51 (Q4) |
| Rollback | revert |
| Size | M |

| | **S08. Signals and fact sheets reach the page; the page's timers go** |
|---|---|
| Does | the hub in `actor-kit`; the page opens one signal stream and refetches a query on its topic's signal; Running's five timers and the bridge's polling hooks are deleted. Moves the page-architecture section of the core spec into `docs/ARCHITECTURE.md` |
| Owns | `actor-kit` (hub); `src/shared/lib/facts/` (the page's store of fact sheets); `src/views/work-status/model/use-*.ts` |
| Keeps | every row and its freshness (Q7) |
| Fails today | an idle minute with Running visible: at most 6 page calls, all renewals (Q1). Today 102 (N17). Every signal of the fleet fixture is within Q8 |
| Walk | Q23 on real use, as evidence |
| Rides on it | Running's slice 2 (every agent on this Mac) |
| Rollback | revert; the timers come back with it |
| Size | M |

| | **S09. One resolver: `agent-status` and `agent-facts`** |
|---|---|
| Does | the rule crate `agent-status` (the resolver) and the owner `agent-facts`; the session-file and session-list lanes; the three places in the page that decide a status are deleted |
| Owns | two new crates; `work_status/agent_sessions/` moves; `src/views/work-status/model/running-board.ts`, `work-tracks.ts` and `use-for-you-sources.ts` lose their rules |
| Keeps | every state Running shows; thresholds stay those of the Running spec, now in one place |
| Fails today | the property test of I4: every script of the fleet fixture is run with each single source removed, and no status becomes "ended". Today an agent missing from one read is drawn as departed (audit finding 4). Ratchet R7 reads 1 |
| Rides on it | Running's slice 7 (programs no agent started; a second agent program's records), as an adapter |
| Rollback | revert |
| Size | M |

### The door and acts

| | **S10. The act door and the act log; Cleanup moves onto it** |
|---|---|
| Does | the door half of `act-door`: the seven steps, the proofs, the claim table, receipts, the log writer with its exclusive file lock (Q43), a task of the door's own for every act from its log step on, request ids entered at admit (a second call joins the first), the start-up read of unfinished lines, the authority table and tests T7, T9, T10, T21. Cleanup becomes its first act family; `workshop-cleanup.log` is replaced |
| Owns | `act-door`; `work_status/cleanup/` |
| Keeps | Cleanup exactly: the same dialog, the same Put back, the same ten-minute offer (Q14) |
| Fails today | (1) calling `perform` without the two proofs does not compile; (2) a test stops the process between the log line and the effect, starts again, and finds an unsettled receipt and no second effect; today nothing reads the log back; (3) a planted effect outside the door is refused by lint; (4) the caller's task is dropped after the log line, and the act still reaches its record step; (5) two calls with one request id while the first runs reach the effect port once; (6) the log is trimmed with one open "will do" as its oldest line, and the next start still finds it; (7) test T21 over Cleanup's acts: a crash after each step leaves a receipt that is true, and "did not" is never answered while the program that carries the effect is alive |
| Record | D1, D6 |
| Rollback | revert; the old log file is left in place and is on the app-data inventory until the slice after |
| Size | M |

| | **S11. Process acts** |
|---|---|
| Does | stop leftovers and stop a dev server as acts with a process target; the exit notice is registered before the signal; settle waits for an exit proof (Q22) |
| Owns | `machine-facts/src/operations/`; `machine-calls` (signal takes `Verified<ProcessKey>` and `Logged`) |
| Needs | S05, S10 |
| Fails today | the reuse fixture: the offer names key K, the process is replaced by another with the same number, the act is refused and nothing is signalled. A process that ignores the signal gives `Unsettled`, not "stopped". Ratchet R5 falls |
| Rides on it | Running's slice 3 (jobs and the computer: ports, Stop) |
| Rollback | revert |
| Size | S |

| | **S12. Worktree acts** |
|---|---|
| Does | add, remove and move-to-Trash of a worktree as acts with a worktree target; the fix worktree's own remover (`fix_worktree.rs:335-352`: no offer, no act log line, force only when the person chose Discard) goes through the door |
| Owns | `repository-state/src/operations/`; `workarounds/fix_worktree.rs` |
| Needs | S07, S10 |
| Fails today | a worktree with unmerged work: the offer says so, and a caller of kind "run" is refused. Today the fix worktree is removed with `--force` and no log line |
| Rides on it | Running's slice 4 (worktrees managed) and slice 6 (review one unmerged branch, as a fetch) |
| Rollback | revert |
| Size | S |

| | **S13. Consent acts** |
|---|---|
| Does | the switches the page sets today (`work_status_set_*`) and grants become acts of class Consent |
| Owns | the consent module's `operations/` |
| Fails today | the authority table's test: every caller kind but a person is refused every Consent act. Today no command knows its caller |
| Rollback | revert |
| Size | S |

### The turn engine

| | **S14. Goldens of the protocol client, and the wire types** |
|---|---|
| Does | records traces of the page's protocol client against the stand-in agent and two real agent programs, as goldens. First task: read the protocol's published Rust library (code, licence, releases) and decide adopt or hand-write (assumption A5). Then the wire types in Rust |
| Owns | `turn-engine/tests/goldens/`; `turn-engine/src/protocol/wire.rs` |
| Keeps | nothing changes for a person |
| Fails today | every line of every golden parses into the Rust types and writes back byte-equal. Today no such types exist |
| Rollback | revert |
| Size | M |

| | **S15. `turn-engine` with the API runner; streams bounded by acknowledgement** |
|---|---|
| Does | creates `turn-engine` and `turn-judge`; the conversation actor; the API runner's loop moves in behind its four traits; the conversation stream starts with a snapshot and holds at most Q27 unacknowledged |
| Owns | two new crates; `src-tauri/src/llm/agent_turn/` moves |
| Keeps | every feature of the built-in agent; its existing goldens must pass unchanged |
| Fails today | (1) reload the page during an API-runner turn: the turn goes on and the page attaches to it again. Today the reload ends it (`lib.rs:276-297`); (2) a page that stops acknowledging: the app's memory for that stream stays under Q27 and the stream restarts from a snapshot. Today the transport holds everything (N20) |
| Record | D2 |
| Rollback | revert |
| Size | L |

| | **S16. The protocol runner behind a switch; one judge** |
|---|---|
| Does | the protocol runner in Rust over `AgentLink`, filled by the holder in the app process (async pipes, no dedicated thread); the judge answers every request; `request_answer` goes through the door. A switch chooses the page client or the engine per agent program |
| Owns | `turn-engine/src/protocol/`; `turn-judge`; `acp/session.rs` becomes the holder |
| Needs | S10, S14, S15 |
| Keeps | every feature: the goldens of S14 must pass on the Rust runner |
| Fails today | the engine's suite, with no page running: a request outside the mandate is refused; a card stays open across a page reload and is answered once from either screen. Thread count per conversation is 0 (Q17) |
| Walk | each supported agent program, switch on, a full conversation with a permission card |
| Rollback | the switch, per agent program |
| Size | L |

| | **S17. Agent acts and turn tools** |
|---|---|
| Does | `agent_start`, `agent_prompt`, `turn_cancel`, `agent_end` as acts; the turn socket with its peer check; turn tools offered from the catalogue by the mandate (Q25); `acp_send(line)` is deleted; `agent-programs` gets its first adapters and the page's lists of agent programs become generated |
| Owns | `turn-engine/src/operations/`; `src-tauri/src/transports/turn_socket.rs`; new crate `agent-programs` |
| Fails today | (1) a peer that is not under the conversation's agent is refused, with the right token or without; (2) the 41st hosted agent is refused by name (Q16); (3) ending an agent whose program ignores the signal answers `Unsettled` after Q22; (4) a send whose write passed its deadline mid-line is `Unsettled`, where today it is reported "not sent" (`acp/session.rs:196-204`) |
| Record | D5 (the part about a person starting and ending agents from Running), D8 |
| Rides on it | Running's slice 5 (end one; start one here) |
| Rollback | revert; S16's switch still chooses the client |
| Size | M |

| | **S18. The page client is deleted** |
|---|---|
| Does | removes S16's switch, the page's protocol client and its permission rules; the hook shrinks to "open the stream, send acts" |
| Owns | `src/features/acp-session/model/` (`permissions/`, `tool-calls/`, `session-updates/`, `turns/`, `runtime-wiring/`, `connection/`, `acp-client.ts`) |
| Needs | two releases with S16's switch on by default and no fallback used |
| Fails today | ratchet R6 reads 0; no page file names the protocol's method names |
| Rollback | revert, within the release |
| Size | M |

### Runs, the keeper, bots

| | **S19. Standing work in Rust; attempts resume from files** |
|---|---|
| Does | creates `standing-work` and `run-plan`; built-in rounds leave the page timer and run from the supervisor's clock while the app is open; the ledger's fold is the run's state, the report queue included (`report` is an act whose effect is a ledger line); request ids carry a try; a resume is checked against its four conditions (Q42); a scripted planner and scripted agents drive the supervisor in tests |
| Owns | two new crates; `src/views/library/lib/rounds/use-rounds-runner.ts` loses its runner |
| Keeps | every built-in round and its ceilings; record `0e82da66` (only while the app is open) |
| Fails today | (1) a scripted run of one task, aborted after each of the eleven steps of [detail/crash-table.md](detail/crash-table.md) 2 in turn, then a second app program on the same app data and vault: for every crash point the scripted agent-program port starts at most one agent for attempt n across both programs; after a crash at steps 4 to 9 the second program calls the receipt query for that id and never sends it; after a crash at steps 8 or 9 the ledger gains "started" from the receipt. Today a pass records nothing before it ends: its claim lives in memory only (VERIFIED `src/features/work-run/model/work-run-store.ts:153`; `src/views/library/lib/rounds/use-rounds-runner.ts:474-483`), the due time moves on only after the pass (`:799`) and its ledger line is written last (`:800`), so after a stop mid-pass the round is due again and its pass runs a second time; (2) stop it mid-attempt: the attempt is interrupted and resumed on the same branch, and is not counted as failed; (3) a scripted planner that asks for one attempt beyond Q20 is refused (I15); (4) stop the app after a task agent's report was answered "received": after restart the report is in the queue; (5) an attempt is not resumed while its old agent has no exit proof, and one resume past Q42 counts the attempt as failed; (6) a power cut simulated by dropping every unflushed line after step 11: the run does not pause with "changed outside Atlas". Today a reload stops the round |
| Rollback | revert; the page runner returns with it |
| Size | L |

| | **S20. The keeper program and its wire** (not started until the trigger: the number of attempts cut by an app restart per week in a beta after S19, and what each costs to resume; the owner sets the threshold. Record D4 stays as the decision of what a keeper is) |
|---|---|
| Does | the program `agent-keeper`: one per hosted agent; the wire of [processes.md](processes.md), section 6.3, with a committed frame for every message; its dependency check (I12). `AgentLink` gets a second implementation; the engine's suite runs on both |
| Owns | new crate `agent-keeper`; `turn-engine/src/link/` |
| Fails today | with a scripted agent: the app side is stopped; the keeper holds unacknowledged lines up to Q18 and then stops reading; after reconnect every line arrives once, in order. Whether a session load during a live turn is safe is tested here (assumption A6) |
| Rollback | not wired into the app yet; revert |
| Size | M |

| | **S21. Hosted agents outlive the app** (not started until the trigger: the number of attempts cut by an app restart per week in a beta after S19, and what each costs to resume; the owner sets the threshold. Record D4 stays as the decision of what a keeper is) |
|---|---|
| Does | the door starts a keeper inside `agent_start`; at start the app finds keepers again; the quit question becomes "keep or end" |
| Needs | S17, S20 |
| Fails today | stop the app process during a turn with a scripted agent; a new app process attaches and the turn completes. Today every agent ends with the app (`lib.rs:681-698`) |
| Walk | two release-signed betas: update Atlas while an agent runs; the agent keeps its privacy access and its turn completes (assumption A1) |
| Record | D4 |
| Rollback | a switch chooses the holder in the app process; if the walk fails, the switch stays off and S22 still ships |
| Size | M |

| | **S22. Bots hand tasks to agents** |
|---|---|
| Does | the bot's definition file and allowance (core spec 8); the supervisor starts task agents through the door, with admission (Q21) and every guardrail of [bot.md](bot.md), section 2.4; a run holds a lease |
| Needs | S12, S17, S19 |
| Fails today | on the fleet fixture with a scripted planner: Q20 holds; the breaker opens after the third failed attempt and no operation closes it; with an empty report queue no model is called |
| Record | D3 (decided). D5 as decided keeps today's scope, so in this slice every act a run asks for but a vault Markdown write is a card. Widening a cell needs a record of its own, decided when this slice is built |
| Rollback | bots are off unless a person allows one; revert |
| Size | L |

| | **S23. Playbooks and the planner's tools** |
|---|---|
| Does | a playbook is a Markdown file; `pnpm playbook:new`, `playbook:check`; the planner is given the catalogue of the running build; `model-providers` gets its rows and the page's provider lists become generated |
| Owns | new crate `model-providers`; `standing-work/src/playbooks/` |
| Fails today | a playbook that names an operation the catalogue does not hold is loaded with that name skipped and named (T14). Adding a provider that speaks an existing dialect touches one row and two golden files (Q24) |
| Rollback | revert |
| Size | M |

| | **S24. The fleet gate** |
|---|---|
| Does | the fleet fixture of [quality-and-budgets.md](quality-and-budgets.md), section 5, as a required check on changes to the service crates: counts compared with the last release; an incomplete run fails |
| Fails today | no such check exists. Its own probe: a planted second process listing per round fails it; a planted run that skips its workload fails it as incomplete |
| Rollback | revert |
| Size | S |

### What a slice that moves a family must show

Every slice that moves a family of commands behind the dispatcher adds these lines to its
acceptance, beside its own "Fails today" test.

| It must show | By |
|---|---|
| names on the old handler list fall by exactly the family's count | ratchet R1 |
| hand-written bridge types fall by the family's count; its bridge file is deleted, not emptied | ratchet R2 |
| no new edge inside the app crate; the family's own edges leave the list | ratchet R11 |
| every fake of the family goes through the typed helper | ratchet R15 |
| generated files are current, and only the family's domain changed | test T5, budget Q37 |
| its first new operation was written from the scaffold, and the scaffold's dry run equals the budget | budget Q24, test T15 |
| the time from scaffold to a green check, written once into the slice's walk | evidence, never a gate |

## 4. Where the control tower's product slices land

The Running spec's build order is unchanged. Each of its slices now names what it stands on.

| Running slice | Stands on |
|---|---|
| 1. What each agent is doing; answer Atlas's own | being built now on today's commands; it moves under the owners in S08 and S09 with no change a person sees |
| 2. Every agent on this Mac | S08 |
| 3. Jobs and the computer: ports, Stop | S11 |
| 4. Worktrees managed | S12 |
| 5. Manage agents: end one, start one here | S17 |
| 6. Review one unmerged branch | S12 (a fetch) |
| 7. Programs no agent started; a second agent program's records | S09 (an adapter) |

Workshop terminals (the core spec's steps 1 to 3, [the Workshop terminals spec](../specs/2026-12-01-workshop-terminals.md))
remain their own track. They plug into the same parts: a terminal session is a hosted agent with a
keeper of the terminal kind (S20), its hook words are one source of the resolver (S09), and its acts
pass the door (S10).

## 5. What each invariant waits for

| Invariant | First held from |
|---|---|
| I13 | today (`family_boundary.rs`) |
| I5 for processes | S03 |
| I3, I7 | S04 |
| I1, I10, I16, I17 | S05 |
| I9 | S06 |
| I4 | S09 |
| I2, I5, I6, I11, I14 | S10 |
| I8 | S16, complete at S18 |
| I15 | S19 |
| I12 | S20 |
