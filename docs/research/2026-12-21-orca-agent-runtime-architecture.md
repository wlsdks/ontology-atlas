---
title: How Orca is built inside, and what an agent desktop app can learn from it
doc_type: research
status: current
area: agents
date: 2026-12-21
---

# How Orca is built inside, and what an agent desktop app can learn from it

**Question.** How is Orca, the open-source desktop app that runs coding agents
in Git worktrees, built inside, and which of its principles are worth learning
for a Tauri app with a Rust backend that reads agents' session files, hosts ACP
agents and serves MCP?

**Answer.** Orca is the `stablyai/orca` repository, MIT-licensed, an Electron
and TypeScript app with small Rust, Swift and C helpers (S1). Three ideas carry
it. First, the live processes (terminals and the agents in them) belong to a
separate long-lived daemon, so the window can quit, crash or update and then
reattach (S2, S4, S7). Second, every caller (window, CLI, phone, plugin, agent)
goes through one runtime with declared methods and permission tiers (S16, S35,
S23). Third, a rule found throughout: a stop, an exit or a delivery counts only
once it can be shown to have happened, and a state the app cannot establish
stays open (S2, S10, S25, S34). We take ideas only; no code, names or screens.

This picture is put together from per-folder contributor notes, the product
documentation kept in the repository, and a few source files read in part.

## 1. Processes and modules

- **Window process and runtime.** The Electron main process hosts the runtime
  service, whose RPC dispatcher serves every caller (S16). A worker thread
  watches the main thread through heartbeats with stall thresholds (S30).
- **Terminal daemon.** A separate daemon owns terminal sessions: session
  identity, terminal emulation, scrollback snapshots and how a shell starts. It
  outlives the window, and clients reach it over a local socket (S2, S7).
- **Native PTY host.** Under the daemon, a thin Rust program holds only the OS
  terminal handles, child input and output, and process-tree inspection. A CI
  check keeps worktree, tab and agent concepts out of it. It talks a framed
  binary protocol, on an owner-only socket with a token or over its standard
  input and output. When the daemon upgrades, it freezes output at a barrier,
  buffers it, hands the terminals to the new daemon, and then drains the buffer
  (S4).
- **Other sidecars.** File watching is a separate Rust program that sends
  coalesced events and reports whether the OS still delivers them (S5). One
  shared package spawns and kills every subprocess, for the desktop, the
  headless server, the CLI and the SSH relay alike (S3).
- **On macOS** the daemon runs from a private signed copy, started by launchd.
  A daemon forked from the app lost its privacy permissions when an update
  replaced the app (S29).
- **Worktrees.** Each task gets its own worktree, branch and terminals.
  Creating and removing one runs in the background, so it never stalls the
  window, and the sidebar can filter out worktrees made by the CLI or by an
  automation (S8).
- **Runtime apart from the window.** The same runtime can run headless on
  another machine. There it owns the projects, worktrees, terminals and agents,
  and the laptop, browser and phone are its clients (S9).

## 2. Where state lives

- Live processes live in the daemon. The layout and scrollback are saved
  separately, so after a reboot the layout comes back without the processes
  (S7).
- Saved state goes through a writer that writes a temporary file and renames
  it, coalesces queued writes, and lets a quit overtake the writes still
  waiting (S18).
- Orchestration state lives in a database the runtime owns. The code we read
  starts lifecycle changes in transactions that the caller owns, so a task's
  state change and its mailbox effects commit together (S17).
- Agent status comes from two producers, hooks that post to a local server and
  a status code the agent writes into its own terminal output. One rule decides
  which producer wins, and one resolver decides what is shown (S15). Orca
  starts agents with their full-autonomy flags and relies on the separate
  worktree to contain them (S6); Atlas does not adopt this, and its own
  permission rules hold.
- Each window subscribes to the smallest part it needs: one key, one record
  entry, or a named list of fields. Writers mark which ids changed, and a CI
  ratchet limits subscriptions to a whole map (S14).

## 3. Acts: one command layer

The dispatcher takes a list of declared methods, some loaded lazily in groups,
and admits each request before running it (S16). Every method falls into one
of a fixed set of permission tiers, from workspace work, which equals running
commands as the user, to host administration. A paired device is given only
the desktop-control tier when it pairs, and never pairing administration (S35). The
request context carries the caller's identity as the host assigned it, and the
capabilities negotiated on the socket rather than those a request claims. It
can also record a receipt for a change (S16). The CLI is a thin client of this
runtime: it attaches a stable request id and can print a recovery command
(S19). Plugins reach the same operations through a host API whose reference
page is generated from the schemas. Each method names its capability, unknown
fields are refused, and every change is logged under the plugin's identity
(S23). For agents, a skill is a short stub. The full guide comes from the
installed CLI, so the commands it describes match that version (S22).

## 4. Orchestration and the bot

- **Model.** A run holds tasks with dependencies. Each attempt to run a task in
  a terminal is recorded separately, and a completion report must name both the
  task and the attempt, so a stale retry cannot finish the wrong one (S10).
- **Supervision is driven by events.** The coordinator starts its workers and
  ends its turn, and the runtime wakes it when a worker reports, asks a question
  or stops (S10, S24).
- **Guardrails.** A worker reports once, even when it fails. Questions go
  through the coordinator. Only a person approves a permission prompt unless a
  setting allows the coordinator to. The first answer to a decision gate wins.
  Workers may start helpers to a limited depth (four by default). After three
  failed attempts a circuit breaker stops retries, and the coordinator must not
  get around it. A worker that is quiet or out of reach is not treated as gone
  (S10, S25, S26).
- **The bot** lives in a folder on one computer and keeps its memory in a
  Markdown file. It takes jobs from chat, Slack, Linear, GitHub or a schedule,
  and gives code work to workers in new worktrees (S11). The security page
  separates what the app enforces (who may ask, read-only scheduled runs,
  memory upkeep without tools, a person's press to create a bot) from rules the
  model is only told to follow (S12).

## 5. Extension

Plugins are ranked by risk: data-only kinds, commands, sandboxed panels, and
code workers with full access (S20). Panels run in an isolated guest with the
network blocked in the browser session itself, not by content policy alone. A
guest whose setup fails stays closed, and Orca does not open it in a less
isolated frame instead (S21).

## 6. Keeping one stuck part from blocking the rest

Each terminal session has its own bounded write queue and writer thread.
Writes do not block, so a paused or stopped program cannot wedge the PTY host.
Reads stop under pressure, and an exit event is never dropped (S4). The file
watcher caps its queues and collapses a burst into one overflow signal (S5).
Each idle agent pane is put to sleep on its own, only when every condition
holds, and it resumes through the agent's own resume command (S13).

## 7. Scale and cost

A performance gate compares the old build with the new one on a synthetic fleet
of about 1,900 workspaces, with 1,800 chat tabs and 200 terminals. The main
process may grow by at most 0.75 MB for each added idle chat; it measures 0.25
to 0.40 MB today (S28). A run whose workload did not happen is reported as
incomplete, never as passed (S28). The last terminal benchmark missed its
typing budget at 50 agent terminals (104 ms against 75 ms), and that benchmark
has since been retired (S27).

## Principles for Atlas, ranked

1. **Give live agents an owner that outlives the window.** Hosted ACP agents
   and terminals would survive a restart, a crash or an update, and the window
   would reattach (S4, S7). *Cost:* Orca's own notes record 23 defects over
   seven review rounds about who owns the daemon's socket (S2). An open issue
   reports daemon, terminal host and agent processes left running after a full
   quit on Linux, and a maintainer answers that this is the present design,
   since live chat agents stop only when idle, still under discussion (S31).
2. **Put one command registry in Rust for every caller.** Each command would
   declare its schema and its permission class, and the caller's identity would
   come from the transport. MCP tools, Tauri commands and ACP-driven acts would
   then share one rule for what an agent may write (S16, S35, S23). *Risk:* a
   registry that is too broad becomes the place that every feature changes.
3. **Count only what can be proven.** A process the app cannot reach keeps an
   open state instead of being written off. Outcome, attempt and liveness are
   kept apart. When the app cannot tell whether a message arrived, it marks the
   send unsettled and does not send it again (S2, S25, S34). This suits Atlas,
   which learns about agents from their session files after the fact.
4. **Make every change safe to repeat.** Carry a stable request id, keep a
   receipt, and commit a state change together with its effects (S16, S17,
   S19). *Open for Atlas:* Orca keeps this in its own database, and our rule
   allows no second canonical store, so where it would live needs a decision.
5. **Let one rule decide between status producers.** For Atlas the producers
   are hooks, session files and the ACP stream. One rule picks the winner and
   one resolver decides what is shown (S15).
6. **Bound everything.** Queues, a non-blocking writer for each session,
   coalesced watching with a health check, and a stall watchdog (S4, S5, S30).
7. **Supervise through events and enforce the guardrails.** Use a typed
   mailbox, gates where the first answer wins, a depth limit and a circuit
   breaker. State separately what is enforced and what the model is only told
   (S10, S12, S26).
8. **Gate releases at fleet scale.** Compare old and new builds, set a budget
   per added item, and never pass a run that is incomplete (S28, S14).

What does not transfer: Orca's code-running plugin workers. Atlas never
executes third-party plugin code. Its skill stubs, which load the guide that
matches the installed version, do fit (S20, S22).

## What stays unconfirmed

- How runtime events reach the window: we read only the window's store rules
  (S14), not the runtime's push path.
- Whether the runtime itself deduplicates a repeated request: the client side
  attaches an id (S19), but the host's handling was not read.
- Which transports exist: the file names in the runtime's transports folder
  suggest a Unix socket, WebSocket and a relay, but we did not read those files.
- How the bot's own session host runs: we read only its documentation
  (S11, S12).
- No orchestration cost figures, and no maintainer post on the architecture,
  were found. A web search on 2026-12-21 turned up only third-party guides and
  machine-made code indexes, which this question's rules exclude, so none was
  opened.
- The published site at orca.dev was not opened. We read its source pages in
  the repository, which may differ from the deployed site.
- S16, S17, S18 and S30 rest on the opening lines of one file each; the rest of
  those folders was seen only by name.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Orca repository and README](https://github.com/stablyai/orca) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Identity, licence, scope, languages | ours | rule |
| S2 | [Terminal daemon notes](https://github.com/stablyai/orca/blob/main/src/main/daemon/AGENTS.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Endpoint ownership; 23 defects in seven rounds; rename gap figure | ours | measured |
| S3 | [Process host package](https://github.com/stablyai/orca/blob/main/src/packages/process-host/README.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | One spawning package for every program | ours | asserted |
| S4 | [Rust PTY host](https://github.com/stablyai/orca/blob/main/native/orca-terminal-host/README.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Thin host, handover, bounded queues | ours | asserted |
| S5 | [Rust file watcher](https://github.com/stablyai/orca/blob/main/native/orca-sidecar/README.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Coalescing, overflow, health canary | ours | asserted |
| S6 | [Agents and sessions](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/agents-sessions.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Status sources; autonomy flags by default | ours | asserted |
| S7 | [Session restore](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/session-restore.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Daemon owns processes; warm reattach | ours | asserted |
| S8 | [Worktrees](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/worktrees.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Background creation; CLI- and automation-made filters | ours | asserted |
| S9 | [Ways to run](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/ways-to-run.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Runtime separate from its clients | ours | asserted |
| S10 | [Orchestration](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/cli/orchestration.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Run, task, attempt, mail, gates, guardrails | ours | asserted |
| S11 | [Bots quickstart](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/bots/index.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Bot in a folder; memory file; workers in worktrees | ours | asserted |
| S12 | [Bot security](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/bots/security.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Enforced versus told | ours | rule |
| S13 | [Agent hibernation](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/hibernation.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Sleep only when every condition holds | ours | asserted |
| S14 | [Window store notes](https://github.com/stablyai/orca/blob/main/src/renderer/src/store/AGENTS.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Smallest subscription; changed ids | ours | asserted |
| S15 | [Agent status integrations](https://github.com/stablyai/orca/blob/main/src/main/agent-hooks/README.md) | Orca maintainers, 2026-11-17 | 2026-12-21, full | MIT (repo-wide) | Two producers, one precedence rule | ours | asserted |
| S16 | [Runtime RPC core types](https://github.com/stablyai/orca/blob/main/src/main/runtime/rpc/core.ts) and [dispatcher](https://github.com/stablyai/orca/blob/main/src/main/runtime/rpc/dispatcher.ts) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Caller identity from the host; negotiated capabilities; a receipt hook (its logic not shown); the dispatcher admits declared methods, some loaded lazily | ours | asserted |
| S17 | [Orchestration lifecycle transactions](https://github.com/stablyai/orca/blob/main/src/main/runtime/orchestration/db/lifecycle-transition.ts) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | State change and mailbox effects commit together | ours | asserted |
| S18 | [Atomic snapshot writer](https://github.com/stablyai/orca/blob/main/src/main/persistence/atomic-snapshot-writer.ts) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Temporary file and rename; coalesced; quit overtakes | ours | asserted |
| S19 | [CLI runtime client](https://github.com/stablyai/orca/blob/main/src/cli/runtime/client.ts) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | CLI as a client; stable request id and recovery command | ours | asserted |
| S20 | [Plugins overview](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/plugins/overview.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Plugin kinds by risk | ours | asserted |
| S21 | [Isolated plugin frames](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-isolated-frames.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Network blocked in the session; failed setup stays closed | ours | asserted |
| S22 | [Skills registry](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/cli/skills.mdx) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Stub plus version-matched guide | ours | asserted |
| S23 | [Plugin host API](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Capabilities; strict params; audit log | ours | rule |
| S24 | [Coordinator loop guide](https://github.com/stablyai/orca/blob/main/src/cli/skills/guides/orchestration/references/coordinator-loop.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Start ready tasks on each wake | ours | asserted |
| S25 | [Worker teardown guide](https://github.com/stablyai/orca/blob/main/src/cli/skills/guides/orchestration/references/worker-teardown.md) | Orca maintainers, undated | 2026-12-21, full | MIT (repo-wide) | Outcome, attempt and liveness kept apart | ours | asserted |
| S26 | [Recovery guide](https://github.com/stablyai/orca/blob/main/src/cli/skills/guides/orchestration/references/recovery-and-cleanup.md) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Act only on proof; respect the breaker | ours | asserted |
| S27 | [Terminal perf reports](https://github.com/stablyai/orca/blob/main/docs/readme/terminal-perf.md) | Orca maintainers, 2026-10-28 | 2026-12-21, full | MIT (repo-wide) | 104 ms against 75 ms at 50 terminals | ours | measured |
| S28 | [Fleet perf gate](https://github.com/stablyai/orca/blob/main/docs/readme/fleet-perf-gate.md) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Fleet scale, per-chat budget, incomplete is not pass | ours | measured |
| S29 | [macOS daemon permissions](https://github.com/stablyai/orca/blob/main/docs/agents-md-refs/macos-daemon-tcc-attribution.md) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Daemon from a stable signed copy | ours | asserted |
| S30 | [Main-thread hang watchdog](https://github.com/stablyai/orca/blob/main/src/main/hang-watchdog/main-thread-hang-watchdog.ts) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Worker thread with heartbeat and stall thresholds | ours | asserted |
| S31 | [Issue 67043, full quit leaves processes](https://github.com/stablyai/orca/issues/67043) | Orca users and maintainers, undated | 2026-12-21, full | GitHub terms; facts only | Processes left running after a full quit, by present design | ours | asserted |
| S34 | [Chat UI](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/agents/native-chat.mdx) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Unsettled sends are not sent again | ours | asserted |
| S35 | [RPC method permissions](https://github.com/stablyai/orca/blob/main/src/main/runtime/rpc/callers/rpc-method-permission.ts) | Orca maintainers, undated | 2026-12-21, part | MIT (repo-wide) | Fixed permission tiers; pairing-time grants | ours | rule |
