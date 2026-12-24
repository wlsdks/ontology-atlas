---
title: What open projects already solved for the unbuilt parts of the agent plan
doc_type: research
status: current
area: agents
date: 2026-12-24
---

# What open projects already solved for the unbuilt parts of the agent plan

**Question.** For the turn engine (plan steps 16 and 17), work on a schedule (19), agents that outlive the app (20, 21)
and a bot with several agents (22): what can Atlas take, and what did it cost its owners?

**Answer.** No library fits, and no code is worth copying now. What is worth taking are rules, mostly from Orca. The finding that changes the plan most is in the adapter Atlas pins: a
conversation loaded after a restart can come back in a mode that never asks, so step 16 must set the mode again first.

"Step 16" is a step of the plan; `S16` is a source below. Code was read at the commits in the table and none was run. A
fault is its reporter's account unless it says otherwise.

| Part | Best source | Take it as | What it saves us | Its worst known fault |
|---|---|---|---|---|
| 1. Turn: writing, cancel, cards | Orca's ACP transport (S2) | idea | rules for a half-written line, a withdrawn card, an over-long line | new questions may still be let in while a stop runs (S3, disputed by its maintainer) |
| 1. Turn: ending the group | Codex `process_group.rs` (S4) | nothing | its case did not occur in our measurement, see below | none found for this file |
| 1. Turn: whole client | ACP `rust-sdk` (S1) | nothing | it needs the schema crate Atlas refused | killing only the launcher left one agent per session (S1) |
| 2. Schedule and restart | Orca's automations (S11) | idea | restart catch-up, the wake rule | a due time stayed in the past: no run, no alert (S12) |
| 2. Resume an interrupted turn | Codex `daemon_continuation.rs` (S14) | idea | a check list before a resume | none looked for |
| 3. Attach and hand over | OpenCode `ownership.rs` (S17) | code with its notice, at step 20 | a tested owner and handover state machine | sessions "running" for ever after a restart (S18) |
| 3. Name a program across a reboot | Codex `pid_identity.rs` (S5) | idea | boot id and the kernel's own unique id | a shifted start time deleted a record (S6) |
| 3. Privacy access on macOS | Orca's note on its daemon (S15) | idea | an answer to assumption A1 | children lose the local network when the responsible process ends (S15) |
| 4. Several agents | Orca's orchestration (S20) | idea | which report counts, what uses up an attempt | an abandoned agent wrote on, and nothing could stop it (S21) |

## 1. The program that runs a turn

**How they do it.** Orca writes one line at a time. A waiting line can be taken back; a line already handed to the pipe
cannot, and giving it up ends the connection (S2, `provider-stdio-write-queue.ts`). `$/cancel_request` closes that one
card, and the card's code still sends the one answer (S2). The protocol asks for that answer, and for `cancelled` on
every open card when the client cancels a turn (S10). An over-long line is sorted by its first bytes: a request is
refused by its id, an answer fails only its own call, a notification is dropped, and only an answer whose id cannot be
read closes the connection (S2, `acp-oversized-lines.ts`).

| Our measured case | Orca (S2) | rust-sdk (S1) | Atlas |
|---|---|---|---|
| 1b card withdrawn; 1d `cancelled` alone does not stop | both handled | withdrawal handled; the cancel is the caller's | as planned |
| 2a, 2b full pipe, half line | ends the connection | no deadline while the agent lives | as planned; Orca confirms it |
| 2c we stop reading; 4b allowed, cancelled, yet written | not seen | not seen | keep our own rules |
| 4c a mode that never asks | a mode counts only once read back | the caller's | add, see below |
| 5a, 5c load after a kill | matched by the agent's ids, never text; at most 20,000 frames or 16 MiB | the caller's | add the bound and the id rule |
| 5b only the adapter killed | ends the group, then asks for proof | ends the group, does not wait for it | as planned |

**The mode after a load.** The Claude adapter records the mode only with a prompt. A person who leaves bypass after the
last prompt gets it back when a new process loads the conversation, and the next turn writes with no card (S7). The
maintainers saw 0.119.2, the version Atlas pins, bring bypass back; 0.120.0 no longer does, but a later change to Manual
or Plan is still forgotten, so the issue stays open (S7, S8). Atlas's page forces a mode after a load only for Codex
(`runtime-gate.ts`); for the others it only reports that the gate is off (`open-session.ts`).

**Ending the group.** macOS can refuse a signal to a whole group. Codex then lists the members, checks each one's group
again and signals them one by one, the leader last (S4). Atlas falls back to the leader alone and reports a failure
(`signal_group_or_leader`), and `outwait_group` takes any error, this one too, as "nobody is left" and sends no `KILL`.
By reading, a member could
live on. We tried it on 2026-12-24 (macOS 27.2, seven groups: a leader alive or exited; a member that is plain, ignores
`TERM`, is sandboxed, may not signal, or is set-user-id): the refusal came only when no living member was left, so
Atlas's reading of it held each time. We did not try a caller that is itself in a sandbox. On Linux 6.9 and later Codex signals
the group through a process handle, which stays right after the leader is collected (S4).

**What we should do.** Write the client ourselves, as planned, and keep Atlas's own way to end a group. Two more adapter faults, a prompt never answered
and an autonomous task open for 29 hours (S9), ask for a "silent for too long" state that the person sees.

## 2. Work on a schedule that resumes after a restart

**How they do it.** Orca saves a run as `pending` before the start and `dispatching` once it may have reached the agent.
After a restart only the newest `pending` run of each schedule may start, once, inside its grace time (one that was to run once skips that check); a `dispatching`
one never runs again (S11). That is step 19's "reserve, act, never send again", reached from the other side. After a wake
Orca waits a settle time, since a Mac also wakes for seconds in the dark and would freeze the agent again (S11). Codex
continues an interrupted turn only if it is still the last and open one and the permissions and environment are equal; its
fixed prompt asks the model to check the state first (S14).

**What it cost.** The scheduler failed in silence: a next time left in the past, and a database read that blocked it for
almost six hours. After a sleep the missed runs of all schedules started
at once, by one user's report (S12). In Goose several processes ran the same
occurrence, for want of a claim, and scheduled runs were always in Auto mode though made in Approve mode (S13).

**What we should do.** Keep step 19 and add four rules: a settle time after a wake; missed runs of different schedules
start one after another; a check outside the scheduler that reports a due time that has passed; and "the saved
permissions equal today's" as a condition to resume. Take nothing from Goose.

## 3. Agents that go on when the app closes

**How they do it.** No project here ships a keeper Atlas can use. OpenCode comes closest, with a Rust program that holds
child processes. It has one owner connection; if that is lost it ends itself and them, unless the owner first asked for
a handover ticket, good once and for 120 seconds, and a new owner locks out the old one by a generation number. A
protocol version marks breaking changes and a list of features the rest. Its sweep removes a folder only if it holds
just the daemon's own files and the lock is free or the program is gone. It cannot host an ACP agent: its pipe children
get no input, output is not acknowledged, and it needs Zig and Ghostty to build (S17). Orca holds its acknowledgement
below the start of each open message or call, so a replay rewrites whole rows; Atlas's frame that acknowledges and
checkpoints needs the same floor (S2, `acp-relay-ack-floor.ts`).

**Assumption A1.** Orca found it false for a program forked from the app: macOS charges its access to the app's path,
refuses it during an update, and the refusal stays. Orca now starts a signed copy outside the updater's reach as a launchd
job with the same bundle identifier (S15). OpenCode still has the local network part open (S18).

**What it cost.** Orca: four daemon generations with 370 processes; agents resumed while the originals still ran, so two
wrote one conversation; chats that could not start again after a reboot, as "cannot tell" had no way out (S16). Codex:
an update ended active turns after 60 s (S6). OpenCode: 156 uncollected processes in 107 minutes (S18).

**What we should do.** Keep steps 20 and 21 behind their trigger; one keeper per agent avoids most of these faults. If the
trigger fires, plan the signed copy and the launchd job from the start, not as the fallback; keep the boot id beside
every process key on disk (the plan has it on the "will do" line only); check the socket path's length (S6, S17); and
adapt `ownership.rs` (ship its MIT text, © 2026 James Long). A keeper must outlive a lost owner, the opposite of its
rule, so expect to reuse its shape and tests more than its lines.

## 4. A bot that hands tasks to several agents

**How they do it.** Orca checks that the base is fresh before it makes an attempt, so a stale base uses none up. A prompt
whose start was not seen is not sent again. A report counts only for the task's current attempt, and the first result
stands. Three failures stop a task, our number too (S20).

**What it cost.** Abandoning a task left its agent writing in the worktree; a second writer could start beside a parked
one; nothing enforced how many ran at once (S21). Vibe Kanban force-removes a worktree that looks wrongly set up and
deletes its folder, which can take uncommitted work with it; edits also leaked into the main checkout (S22).

**What we should do.** Keep step 22; the faults confirm R-BOT-7 and R-BOT-10. Add a stop that still works on an abandoned
attempt, one atomic reservation for the limit of four, and the base check before an attempt is counted. Take nothing
from Vibe Kanban; its ACP client pastes the history into a new session instead of loading it (S22).

## What this changes in the plan, and what stays open

1. Missing, step 16: after every `session/load`, set the allowed mode, read it back, then prompt; else refuse (S7, S8).
2. Missing, step 17: let no new question in once a stop began (S3). Not needed: signalling a group's members one by one (S4),
   by the measurement in part 1.
3. Missing, step 16: an over-long notification, or an answer with a readable id, need not end the turn (S2).
4. Missing: the four rules of part 2, the signed copy of part 3, the three rules of part 4.
5. Needless: an ACP library (S1); `process-wrap`, as Atlas has its groups and jobs (S19); one shared daemon (S6, S16, S18).
6. Not found: a keeper library; a project that handles case 4b; how often a restart cuts work, which step 20 needs.
7. Not examined: schedule crates, and OpenCode's Rust ACP and service code. Not opened: claude-squad, Zed and Paseo.
8. Unproven: we did not try the mode fault, and no Codex turn is measured.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [rust-sdk, `acp_agent.rs`](https://github.com/agentclientprotocol/rust-sdk/blob/3fdf020cfd6cf82ed308e9a7e5d0a4b21cef8963/src/agent-client-protocol/src/acp_agent.rs) | ACP maintainers, 2026-12-24 | 2026-12-24, part, api | Apache-2.0, no NOTICE | stop order, no write deadline, schema crate; orphans in [#249](https://github.com/agentclientprotocol/rust-sdk/issues/249) | ours | asserted |
| S2 | [Orca, ACP transport](https://github.com/stablyai/orca/tree/8cd635663d746d6aac689452dc122136b31d7b19/src/main/acp/transport) | Orca maintainers, 2026-12-24 | 2026-12-24, part, api | MIT, © 2026 Lovecast Inc. | cards, long lines, stop, load; [write queue](https://github.com/stablyai/orca/blob/8cd635663d746d6aac689452dc122136b31d7b19/src/main/provider-process/provider-stdio-write-queue.ts), [ack floor](https://github.com/stablyai/orca/blob/8cd635663d746d6aac689452dc122136b31d7b19/src/main/acp/process/acp-relay-ack-floor.ts) | ours | asserted |
| S3 | [Orca #77507](https://github.com/stablyai/orca/issues/77507) | Orca issue, 2026-12-22 | 2026-12-24, full, api | GitHub terms | new questions let in during a stop; a maintainer disputes it, open | ours | asserted |
| S4 | [Codex, `process_group.rs`](https://github.com/openai/codex/blob/95318026c5530d58db114495d3f0ea81bc01c248/codex-rs/utils/pty/src/process_group.rs) | OpenAI, 2026-12-24 | 2026-12-24, full, api | Apache-2.0, [NOTICE](https://github.com/openai/codex/blob/95318026c5530d58db114495d3f0ea81bc01c248/NOTICE) © 2025 OpenAI | member fallback; [Linux handle](https://github.com/openai/codex/blob/95318026c5530d58db114495d3f0ea81bc01c248/codex-rs/utils/pty/src/linux_process_group.rs) | ours | asserted |
| S5 | [Codex, `pid_identity.rs`](https://github.com/openai/codex/blob/95318026c5530d58db114495d3f0ea81bc01c248/codex-rs/app-server-daemon/src/backend/pid_identity.rs) | OpenAI, 2026-12-24 | 2026-12-24, full, api | Apache-2.0, NOTICE as S4 | boot id and unique id | ours | asserted |
| S6 | [Codex #40969](https://github.com/openai/codex/issues/40969) | Codex issue, 2026-08-26 | 2026-12-24, part, api | GitHub terms | update; also [start time](https://github.com/openai/codex/issues/44037), [path length](https://github.com/openai/codex/issues/27765) | ours | asserted |
| S7 | [Claude adapter #1842](https://github.com/agentclientprotocol/claude-agent-acp/issues/1842) | adapter issue, 2026-12-14 | 2026-12-24, part, api | GitHub terms | bypass returns after a load, seen on 0.116.0 | ours | measured |
| S8 | [Claude adapter PR #1922](https://github.com/agentclientprotocol/claude-agent-acp/pull/1922) | adapter maintainers, 2026-12-23 | 2026-12-24, full, api | Apache-2.0 | 0.119.2 does it; what stays forgotten | ours | measured |
| S9 | [Claude adapter #1284](https://github.com/agentclientprotocol/claude-agent-acp/issues/1284) | adapter issue, 2026-10-09 | 2026-12-24, part, api | GitHub terms | prompt never answered; [open for 29 h](https://github.com/agentclientprotocol/claude-agent-acp/issues/1856) | ours | asserted |
| S10 | [ACP v1, cancellation](https://github.com/agentclientprotocol/agent-client-protocol/blob/4d2733921c2959dc5d22c777af67ee37f394c706/docs/protocol/v1/cancellation.mdx) | ACP maintainers, 2026-12-24 | 2026-12-24, full, api | Apache-2.0 | who answers after a cancel | ours | rule |
| S11 | [Orca, restart catch-up](https://github.com/stablyai/orca/blob/8cd635663d746d6aac689452dc122136b31d7b19/src/main/automations/dispatch/automation-restart-catch-up.ts) | Orca maintainers, 2026-12-24 | 2026-12-24, full, api | MIT, as S2 | which run may start again; [wake settle](https://github.com/stablyai/orca/blob/8cd635663d746d6aac689452dc122136b31d7b19/src/main/automations/dispatch/automation-wake-settle.ts) | ours | asserted |
| S12 | [Orca #80566](https://github.com/stablyai/orca/issues/80566) | Orca issue, 2026-12-24 | 2026-12-24, part, api | GitHub terms | silent; also [blocked](https://github.com/stablyai/orca/issues/79303), [all at once](https://github.com/stablyai/orca/issues/27545) | ours | asserted |
| S13 | [Goose, scheduler](https://github.com/aaif-goose/goose/blob/bdaead165409117679e8b6b9e127a6b66ea3b8ea/crates/goose/src/scheduler/full.rs) | Goose maintainers, 2026-12-24 | 2026-12-24, part, api | Apache-2.0 | [run twice](https://github.com/aaif-goose/goose/issues/11695), [wrong mode](https://github.com/aaif-goose/goose/issues/14455) | ours | asserted |
| S14 | [Codex, `daemon_continuation.rs`](https://github.com/openai/codex/blob/95318026c5530d58db114495d3f0ea81bc01c248/codex-rs/app-server/src/request_processors/daemon_continuation.rs) | OpenAI, 2026-12-24 | 2026-12-24, full, api | Apache-2.0, NOTICE as S4 | conditions to continue | ours | asserted |
| S15 | [Orca, daemon and macOS privacy](https://github.com/stablyai/orca/blob/8cd635663d746d6aac689452dc122136b31d7b19/docs/agents-md-refs/macos-daemon-tcc-attribution.md) | Orca maintainers, 2026-12-24 | 2026-12-24, full, api | MIT, as S2 | the refusal and the signed copy | ours | asserted |
| S16 | [Orca #9138](https://github.com/stablyai/orca/issues/9138) | Orca issue, 2026-07-17 | 2026-12-24, part, api | GitHub terms | old daemons; also [two writers](https://github.com/stablyai/orca/issues/37909), [dead chats](https://github.com/stablyai/orca/issues/57697) | ours | asserted |
| S17 | [OpenCode, `ownership.rs`](https://github.com/anomalyco/opencode/blob/da459356658cc5b30365c74962bfa09eeb7ced4a/packages/process-daemon/src/ownership.rs) | OpenCode maintainers, 2026-12-24 | 2026-12-24, part, api | MIT, © 2026 James Long | owner, ticket; features and sweep in its [specification](https://github.com/anomalyco/opencode/blob/da459356658cc5b30365c74962bfa09eeb7ced4a/packages/process-daemon/SPEC.md) | ours | asserted |
| S18 | [OpenCode #66289](https://github.com/anomalyco/opencode/issues/66289) | OpenCode issue, 2026-11-25 | 2026-12-24, part, api | GitHub terms | stuck; also [zombies](https://github.com/anomalyco/opencode/issues/63817), [local network](https://github.com/anomalyco/opencode/issues/58080) | ours | asserted |
| S19 | [process-wrap](https://github.com/watchexec/process-wrap/tree/a74b27f4b3abde0a2c02734064cf7e4102872873) | watchexec maintainers, 2026-12-15 | 2026-12-24, part, api | Apache-2.0 or MIT | groups and jobs | ours | asserted |
| S20 | [Orca, task dispatch](https://github.com/stablyai/orca/blob/8cd635663d746d6aac689452dc122136b31d7b19/src/main/runtime/orchestration/coordinator/dispatch/coordinator-task-dispatch.ts) | Orca maintainers, 2026-12-24 | 2026-12-24, full, api | MIT, as S2 | attempts; [reports](https://github.com/stablyai/orca/blob/8cd635663d746d6aac689452dc122136b31d7b19/src/main/runtime/orchestration/db/dispatch-context/attempt-task-settlement.ts) | ours | asserted |
| S21 | [Orca #21441](https://github.com/stablyai/orca/issues/21441) | Orca issue, 2026-09-18 | 2026-12-24, part, api | GitHub terms | nobody can stop it; [second writer](https://github.com/stablyai/orca/issues/62301), [no limit](https://github.com/stablyai/orca/issues/52192) | ours | asserted |
| S22 | [Vibe Kanban, worktrees](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/worktree-manager/src/worktree_manager.rs) | Vibe Kanban maintainers, 2026-12-05 | 2026-12-24, part, api | Apache-2.0 | forced removal; [ACP client](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/executors/src/executors/acp/harness.rs), [leaked edits](https://github.com/BloopAI/vibe-kanban/issues/2401) | ours | asserted |
