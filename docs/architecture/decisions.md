---
title: "Decisions: the records this architecture needs"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Decisions: the records this architecture needs

**In one minute.** Nine records are needed. Each is drafted here in the shape of a decision
fragment: what is decided, what it replaces, the dissent, and the falsifier. A record is made with
`pnpm record:new` in the pull request of the slice that first needs it, never before. Three of the
nine change what Atlas may do without a press, so only the owner could make them: D3, D5 and D7. The
owner decided all three on 2026-12-21, and section 2 gives each as decided. This
file also holds the clean-room statement, the names to check, and the outside sources.

The reasons are not repeated here. Each record points at the Why block that argues it.

## 1. The nine records

| # | Record | Replaces or amends | Argued in | Made with slice | The owner's own decision |
|---|---|---|---|---|---|
| **D1** | One dispatcher for every caller; acts pass one door | amends `4ad7e639` (overturns core spec 5.11) | [acts.md](acts.md) 8, [ai-extension.md](ai-extension.md) 2.2 | S04, S10 | no |
| **D2** | Conversations run in Rust and survive a page reload | completes core spec 3.8 | [turn-engine.md](turn-engine.md) 4, [processes.md](processes.md) 8.1 | S15 | no |
| **D3** | A run of an allowed bot may read agent status while no screen shows, for that run's life only | amends `236a2b21`, `a4745bcf`, `37ad7ca2` | [facts.md](facts.md) 2.3 | S22 | **decided 2026-12-21: yes, bounded** |
| **D4** | One keeper per hosted agent, for conversations as well as terminals | amends core spec 7.9 (one keeper per channel, terminals only) and `d3de3e43` | [processes.md](processes.md) 8.2, 8.3 | S21 | no, unless the walk fails |
| **D5** | What a run and an agent may do without a press: today's scope stays | new; keeps `0b5b52b6` and the "never" list of `ed30a160` | [acts.md](acts.md) 5, [bot.md](bot.md) 4 | S52 (people), S22 (runs) | **decided 2026-12-21: today's scope stays**; widening is decided again when the bot slices are built |
| **D6** | One act log in app data | amends the written exception that names `workshop-cleanup.log`; adds a line to what `local-first.md` lets Atlas keep | [acts.md](acts.md) 7, [events.md](events.md) 8 | S10 | no |
| **D7** | A stop may run when the act log cannot be written; nothing else may | amends `ed30a160` ("logged first") | [acts.md](acts.md) 7 | S10 | **decided 2026-12-21: stop only**; extended 2026-12-22 to the narrowing and ending of revocations, never deletion, for the owner to confirm (section 2, D7). Beside it since 2026-12-25: output that is made again, whose line may follow |
| **D8** | The turn socket: a local socket through which an agent in a turn reaches Atlas's operations | new transport; amends core spec 5.8 ("no agent can start a session") | [acts.md](acts.md) 6 | S17a | no |
| **D9** | This package supersedes the core architecture spec | supersedes `b6aa98bb`; keeps `4ad7e639` except as D1 amends it | [README.md](README.md) 6 | the pull request that lands the package | no |

## 2. The records, in full

### D1. One dispatcher for every caller; acts pass one door

**Decided.** Every query, fetch, cue and act is declared once in the catalogue and reached through one
dispatcher by every caller: the page, a run, an agent in a turn. The page keeps calling commands by
their names. An act passes seven steps written once: admit, offer, verify, log, do, settle, record.
A command of the app itself that needs the window or the tray stays an ordinary command and is never
an operation.

What has to be an act was narrowed on 2026-12-24 by record `22feecfa`: a change with no way back.

**Replaces.** Core spec 5.11, "no dispatcher in front of commands until a second caller exists".
The record's own falsifier has come true: a run and an agent in a turn are callers.

**Dissent.** A door for acts only, with queries left as plain commands, is less to build. It lost
because every fact an agent may read would then be written twice.

**Falsifier.** The opening probe of S04 fails and generated wrappers also prove unworkable; or after
three act families the proofs make an act's code longer than the code they replace.

### D2. Conversations run in Rust and survive a page reload

**Narrowed on 2026-12-26** (decision `68d29bca`). The conversation is the person's own program in a terminal, and
the page's client is not matched in Rust: the agent protocol leaves Atlas. What stands is that a conversation is kept
in Rust, survives a reload, and is judged by one judge.

**Decided.** One turn engine in Rust runs every conversation. A page reload no longer ends a turn or
loses a card. Permission is decided by one judge in Rust; the page's permission code is deleted
once the Rust runner has matched the recorded behaviour for two releases.

**Replaces.** Today's behaviour, in which a reload ends the built-in agent's turn and loses an agent
program's conversation.

**Dissent.** Ending a turn on reload is simple and a person can predict it. It lost because a card
that vanishes leaves an agent waiting for an answer nobody can give.

**Falsifier.** An agent program whose recorded behaviour the Rust runner cannot match after the
walk; then that program keeps the page client and the record is narrowed to the rest.

### D3. A run of an allowed bot may read agent status while no screen shows

**Decided by the owner on 2026-12-21: yes, bounded.** A run of a bot that the person started and
allowed may keep reading the status of its own task agents and their worktrees while no screen
shows it, for that run's life only. The reading stops when the run ends, is paused or is stopped.
Nothing else reads while hidden: every other read stays as records `236a2b21`, `a4745bcf` and
`37ad7ca2` say, only while its screen is visible. A switch in Settings turns the run's reading off;
with it off a run sees unknown and waits.

One case the decision's words do not settle: a run that a time trigger of an allowed bot starts
while no screen is open. The person allowed the bot but did not press start for that run. Until the
owner says which it is, such a run holds no lease and sees unknown, which is the narrower reading.

**Why it needed the owner.** It is the first read Atlas makes with nobody looking.

**Dissent.** A run could be made to work with no reads at all, from its agents' reports alone. It
lost because an agent that dies without a word would then never be noticed.

**Falsifier.** The reads of one run with four task agents measured above 1 % of one core over ten
minutes (the falsifier `a4745bcf` already uses).

### D4. One keeper per hosted agent

**Decided.** A hosted agent may be held by a small separate program, its keeper, so it outlives a
quit, a crash and an update. One keeper holds one agent, is started with it and ends with it. It
holds the agent's pipes or terminal, its wait status, lines the engine has not acknowledged, and a
few bytes it cannot read. It holds no rule, reads no file of the person's, opens no network
connection and starts nothing. A development build's keepers end with it.

**Replaces.** Core spec 7.9's single keeper per channel for terminals only, and its hand-over at
upgrade.

**Dissent.** One keeper for all agents is one process instead of forty. It lost to the count of
defects another product recorded on exactly the question of who owns a shared endpoint (SOURCE runtime S2).

**Falsifier.** The walk on two release-signed betas shows an agent losing its privacy access after
an update; or a keeper measured well above the memory budgeted for it.

### D5. What a run and an agent may do without a press: today's scope stays

**Decided by the owner on 2026-12-21: today's scope stays.** A Markdown write in the vault applies
without a press while undo is ready, as it does today (`AGENTS.md`). Every other act that a run or
an agent in a turn asks for waits for the person. Whether to widen this is decided again when the
bot slices are built (S22), not now.

In the authority table of [acts.md](acts.md), section 5, this is the cell `Judge` for the class
Vault, with today's answer rule in the mandate, and `Asks` for every other class a run or an agent
in a turn could reach; the judge is the one function that answers both an agent program's own
permission question and a turn tool's act, so the scope is the same by either road. The eighth
authority class, **Run record** (a run's own ledger lines, a task agent's `report` and its `ask`),
is in force as written: a run cannot exist without its own record, and a ledger line is never a
card. The table has two readings, and acts.md says which is which: the cells in force, which are
this decision, and the wider cells for a run, which are a proposal with no effect until a later
record. What a person may do is not narrowed: a person starts,
prompts and ends agents and stops programs from Running, each after seeing exactly what will be
touched. Nobody but a person changes consent, sends anything off the computer, removes unmerged
work, closes a breaker or raises a ceiling. Atlas never answers an agent started elsewhere and never
chooses a lasting allow. A run's ledger is a vault file and holds the session ids of the run's own
task agents; an outside agent's session id still never leaves Rust
(`session-reading/src/agent_sessions.rs:5-6`).

**Why it needed the owner.** It is the list of what Atlas does without a press.

**Dissent.** Letting a run start and end its own task agents without a press would make runs
useful with nobody at the screen. It was not taken now: no bot of that kind exists to judge it by,
and a scope is easier to widen with evidence than to narrow after harm.

**Falsifier.** When the bot slices are built: a run that cannot finish ordinary work because each
step waits for a press. Then each cell is argued again by itself, with its own record.

### D6. One act log in app data

**Decided.** Every act of the app process writes one line before and one after into one file in
app data. The file holds names, ids and codes, never what anyone said, never a command's output. It
is trimmed to a fixed size. It replaces `workshop-cleanup.log`. It is read by the person, and once
at start to find acts whose result is not known.

**Dissent.** Logs in the vault are visible in Git. It lost because acts on processes and worktrees
are not about one vault, and a vault may not be open.

**Falsifier.** A fact about the world is found to be answered from the log.

### D7. A stop may run when the act log cannot be written; nothing else may

**Decided by the owner on 2026-12-21: stop only.** When the act log cannot be written, for example
on a full disk, four acts may still run: end an agent, cancel a turn, pause a run, refuse a request.
Every other act is refused with `cannot-record`, except one that only removes output which is made
again (below). This exception to "logged before done" has a name: an *unrecorded stop*.

- The person sees it at once: the receipt and the row say "Stopped. Not recorded."
- Atlas keeps a note of each unrecorded stop in memory (Q28). When the log can be written again, it
  writes one **note line** per stop before any other line: which stop ran, on what, for which
  caller, and when, marked as written after the fact.
- If the app exits before the log returns, the notes are lost. The person was told at the press.

**Why it needed the owner.** It amends "logged first" of record `ed30a160`.

**Extended by the lead on 2026-12-22, for the owner to confirm.** The second review found that a
full disk would also refuse the person's revocations: switching on Ask before every write,
switching a read off, unlisting a folder, withdrawing a bot, removing a connector or a key. Each
only takes authority away, as a stop does, and the reason the owner gave for stops ("a full disk is
when a person most needs to stop the agent that is filling it") holds for them word for word. So
the closed list becomes the four stops and the narrowing revocations of
[turn-engine.md](turn-engine.md) 2.3.2, **for narrowing and ending only, never deletion**: the
unrecorded form unlocks only writing a narrowing cell, dropping a lease, ending a process and
refusing a card. A revocation's deletions and file writes (unlisting's undo store and index, a
connector's file and key) wait for the log and run as logged acts. Nothing that grants, starts,
writes or deletes joins it. *Falsifier:* a revocation run unrecorded that widened what any holder may do. If the owner
keeps "stop only", the revocations are refused with `cannot-record` on a full disk and say so, and
nothing else in the package changes.

**Beside it since 2026-12-25: output that is made again.** Clearing build output deletes, and it runs on
a full disk: its line is written after the change and not before ([acts.md](acts.md) 7, "A full disk").
It is no unrecorded stop and not on the list above: the line that never comes hides only what the next
build makes again. One act declares it, `build_output_clear`; any other deletion still waits for the
log. Record: `031362b2`. The same act is the only one a rule of a person may begin without a press
([acts.md](acts.md) 5, "A rule").

**Dissent.** "No line, no act" with no exception is simpler to state. It lost because a full disk is
when a person most needs to stop the agent that is filling it.

**Falsifier.** An unrecorded stop found to have done harm that its log line would have prevented.

### D8. The turn socket

**Decided.** The tool server that an agent in an Atlas conversation starts may connect to a local
socket of the app process and call the operations its mandate names. The app identifies the caller
by the socket's peer process, which must be under that conversation's agent. The socket is a file
with owner-only access; it is not a network port. Outside agents do not get it. A conversation
whose runner is the API runner has no agent process and no tool server: the engine makes the
model's tool calls itself through the in-process turn transport, which is the same module, mint
and mandate as the socket's and so admits exactly what the socket would ([acts.md](acts.md),
section 6).

**Replaces.** Core spec 5.8's "no agent can start a session", narrowed to: only inside a mandate a
person allowed (D5).

**Dissent.** Giving agents no way in keeps the surface smallest. It lost because a bot's planner
must be able to ask for a task agent, and a prompt-only channel cannot be checked.

**Falsifier.** A program that is not under the agent passes the peer check.

### D9. This package supersedes the core architecture spec

**Decided.** `docs/architecture/` is the authority for Atlas's structure below the page and for the page's side of the joint. The spec of
2026-12-01 is marked superseded; [README.md](README.md), section 6, says where each part went. Its
experiments remain evidence. Record `4ad7e639` (crate kinds, service crates never depend on each
other) stays in force except as D1 amends it.

**Falsifier.** A part of the core spec is found that the mapping lost.

## 3. What the lead must also change when the package lands

| File | Change | Why |
|---|---|---|
| `docs/ARCHITECTURE.md` | done on this branch: it points here for the target and keeps what runs today, the routes, the page's layers, the URL and languages; each slice updates the sections it changes | `git.md`: restructuring changes this file; today and the target each have one owner |
| `AGENTS.md` | the authority table's row for architecture names this package. The always-loaded set has 3 bytes left (M11), so a sentence must be shortened to make room | `git.md` |
| `docs/specs/2026-12-01-atlas-core-architecture.md` | `status: superseded`, one line pointing here, a line in its Revisions log | D9 |
| `.claude/rules/surface-exceptions*.md` | the act log's file name (D6); a section for the turn socket (D8); a slug marker for each exception an operation names | the exceptions are the authority for what Atlas reads and writes outside the vault |
| `.claude/rules/local-first.md` | the act log added to what Atlas keeps beside the user's files (D6) | promise 3 lists them |
| `docs/specs/2026-12-21-running-tab.md` | its Windows row says "worktrees only" until a process source exists, in place of "worktrees and agents" (`:423`); the code shows no agents there, and S26 makes it say why | a spec and the code disagree; the code is the fact |
| `docs/research/` | nothing to file: the three research files of 2026-12-21 are already there (section 5). The `styles` and `systems` files passed their citation check before they merged | `docs/research/README.md` |

## 4. Clean room

One outside product was studied, from its public repository under the MIT licence, by a research
agent that wrote its findings in its own words. A separate check compared each claim with its
source. This package uses only claims that check marked supported, and treats them as evidence that
a problem is real or that an idea has worked somewhere. No code, name, file layout, message format
or screen was taken. Where that product and this package differ on purpose, the text says so: it
applies agents' full-autonomy settings and treats the worktree as the boundary; Atlas keeps its
permission rules (SOURCE runtime S6, not adopted).

**Names to check before any lands in code.** The core spec's section 15 checked its names with a
count-only search of the studied repository, so that no name was copied by accident. These new names
need the same check:

`actor-kit`, `act-door`, `atlas-contract`, `machine-calls`, `machine-facts`, `repository-state`,
`agent-facts`, `agent-status`, `turn-engine`, `turn-judge`, `run-plan`, `standing-work`,
`agent-programs`, `model-providers`, `agent-keeper`, `AgentLink`, and the words dispatcher, act
door, offer, receipt, lane, lease, gap, resolver, restart guard, keeper, checkpoint, mandate,
judge, supervisor, planner, task agent, report queue, breaker, ledger.

"Planner", "task agent" and "report queue" were chosen in place of the words the research note uses
for the studied product's parts.

## 5. Outside sources

Three research files of 2026-12-21 in `docs/research/` hold the links, authors, dates and terms, as
`docs/research/README.md` requires. This package cites by file key and id only: `SOURCE styles S19`.
An id means nothing without its key, because each file numbers its own table.

| Key | File | What it answers |
|---|---|---|
| `runtime` | `2026-12-21-orca-agent-runtime-architecture.md` | how one open-source agent workspace is built inside |
| `styles` | `2026-12-21-architecture-styles.md` | which kinds of architecture exist and which fit this app |
| `systems` | `2026-12-21-open-source-system-architectures.md` | how well-known developer tools and agent runtimes are built inside |

Every sentence below is in our words. No code, name or layout was taken from any source.

### 5.1 `runtime`

Only ids its citation check marked supported are cited.

| Id | What this package took from it | Used in |
|---|---|---|
| runtime S2 | a state that cannot be established is kept open; a count of defects found on who owns a shared endpoint | events.md, failure-modes.md, processes.md, state-and-recovery.md |
| runtime S4, runtime S7 | a separate holder of agent processes lets a window quit, crash or update and attach again; reads stop under pressure; an exit is never dropped | processes.md, events.md |
| runtime S9 | a runtime that runs with no window, with screens as its clients | turn-engine.md, processes.md |
| runtime S10, runtime S24, runtime S25, runtime S26 | guardrails for many agents: a depth limit, one report per task agent, a coordinator that ends its turn and is woken, a breaker after failed starts; outcome, attempt and liveness kept apart | bot.md, events.md, processes.md, acts.md, failure-modes.md, state-and-recovery.md |
| runtime S12 | what the app enforces is told apart from what a model is only told | bot.md, ai-extension.md |
| runtime S13 | a sleeping session resumes through the agent program's own resume | processes.md |
| runtime S14 | a window subscribes to the smallest part it needs; writers mark what changed; a ratchet holds it | facts.md, events.md |
| runtime S15 | two producers of one status disagree unless one place decides | state-and-recovery.md |
| runtime S22 | a short stub of instructions, with the full guide coming from the installed version | ai-extension.md |
| runtime S23 | an interface whose methods each name an operation, refuse unknown fields and log changes; its reference generated from schemas | acts.md, ai-extension.md |
| runtime S28 | a fleet-scale gate in which an incomplete run is not a pass | quality-and-budgets.md, failure-modes.md |
| runtime S34 | a send that cannot be confirmed is not repeated | acts.md, events.md, failure-modes.md, state-and-recovery.md |

Supported and named only to say it is not adopted: S6 (section 4). Supported but not used: S3. Not cited, because the check marked them partly supported or
unsupported, or did not cover them: every other id of that file.

### 5.2 `styles`

| Id | What this package took from it | Used in |
|---|---|---|
| styles S2, styles S26, styles S28 | "event-driven" is four patterns; notification hides the flow; a broadcast queue drops the oldest for a slow receiver and says so; the framework's events are one-way | events.md |
| styles S4, styles S30 | what a log that state is rebuilt from costs: fenced side effects, snapshots, schema upgrades | events.md, README.md |
| styles S6, styles S19, styles S29 | an actor is a task with a bounded handle; two hazards of actors; a restart guard caps restarts and gives up upward; panics set to abort bypass a restart guard | concurrency.md, README.md, glossary.md |
| styles S11, styles S23, styles S24 | one program with enforced module boundaries; what a boundary checker did and did not achieve | layers.md, assumptions-and-risks.md |
| styles S16, styles S36 | a central part that keeps the state of a multi-step job and chooses the next step | bot.md |
| styles S17, styles S18, styles S31, styles S34 | what replaying workflow code demands; an embedded step log repeats a step unless effects carry a key; one young Rust library of that kind, not adopted | bot.md |
| styles S25 | a command goes to one handler, with shared rules in middleware | acts.md |
| styles S3, styles S7, styles S12 | when two models for reading and writing, merge-by-CRDT sync and separate services do not pay | README.md |
| styles S27 | a host that keeps consent and starts the servers | ai-extension.md |

### 5.3 `systems`

| Id | What this package took from it | Used in |
|---|---|---|
| systems S2, systems S4, systems S26 | moving work into separate processes was a long move for one editor; terminals reattach after a reload but not after a restart; a server that outlives its clients | processes.md |
| systems S3, systems S9 | extensions declare before they run; the host starts the process; both sides of an interface generated from one definition | ai-extension.md |
| systems S7, systems S12, systems S15 | an interface that only grows, with machine-readable metadata; tolerance of unknown fields; a version on each request; stop and interrupt on a channel of their own | ai-extension.md, acts.md, processes.md |
| systems S8 | the host starts the agent and answers its permission requests | turn-engine.md |
| systems S13, systems S19 | a certain signal per child process; declared restart rules with a cap | state-and-recovery.md, concurrency.md |
| systems S17 | app commands are open to every window unless restricted at build time | acts.md |
| systems S20 | a neutral layer that drifted without a guard | layers.md |
| systems S22 | one conversation state over an append-only log, measured; two processes for one conversation diverged | events.md, bot.md, turn-engine.md |
| systems S23 | an approval waits for a client that can answer and is refused when none is connected | acts.md |
| systems S25 | a failure goes back to the model as a reply it can act on | ai-extension.md |

The figures quoted from these files are their authors' own, and several pages were read through a
summary ([assumptions-and-risks.md](assumptions-and-risks.md), A15).
