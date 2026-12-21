---
title: How famous developer tools and agent runtimes are built inside, and what Atlas can learn
doc_type: research
status: current
area: architecture
date: 2026-12-21
---

# How famous developer tools and agent runtimes are built inside, and what Atlas can learn

**Question.** How are well-known open-source developer tools and agent
runtimes built inside, as their own maintainers describe them, and what does
each teach a Tauri desktop app with a Rust backend, no server and no login,
that reads agents' session files, hosts ACP agents, serves MCP tools, manages
worktrees and processes, and is growing a control tower and a supervising bot?
And what did Orca choose that people call remarkable?

**Answer.** The projects that age well agree on four things: every caller goes
through one typed, self-describing interface that only grows (S12, S23, S16);
extensions declare what they add before any code runs, and the host keeps the
dangerous work such as launching processes (S3, S9, S6); a run's history is an
append-only record that can be replayed (S22, S32, S15); and live processes have
an owner that supervises them with explicit restart and stop rules, apart from
the window (S19, S13, S26). Orca's maintainers do not sell an architecture; they
sell its effects, parallel isolated tasks with any agent, sessions that survive
quit, update and crash, and running anywhere (S27, S29, S30). What is unusual in
Orca is how far it carries the standard ideas, above all live processes that
survive a full quit and an app update, not a new pattern.

We take ideas only, in our words; no code, names or screens.

## Lessons for Atlas, ranked

The ranking follows the goals in their order: extension by AI must be easy and
fast, the app maintainable, then solid.

1. **One registry of acts in Rust, self-describing and additive.** Neovim
   exposes one API three ways (RPC, Lua, Vimscript), and its user interfaces
   are ordinary clients; machine-readable metadata lists every function with
   the version it arrived and was deprecated in, so clients can be generated
   (S12). Codex's app server serves in-process terminal sessions, desktop
   sessions over standard input and output, and remote mobile clients (S23);
   that this amounts to one interface for all its clients is our reading. For
   Atlas: MCP tools, Tauri commands and ACP-driven acts would be thin adapters
   over one Rust registry whose entries declare schema, permission class and
   version, and whose description an agent can read. An agent then extends
   Atlas by adding one declared entry and its test. *Cost:* Neovim keeps
   deprecated functions until a 2.0 (S12); Codex fences new methods behind a
   per-connection experimental opt-in (S23). The registry also risks becoming
   the file every feature touches, as the Orca research file already warned.
2. **Additive compatibility as a written contract.** Neovim allows only new
   functions, new fields and optional parameters; event parameters are never
   removed or reordered; prerelease functions may change (S12). MCP's newest
   revision makes each request carry its own version and capabilities (S7),
   and Jupyter requires both sides to tolerate unknown messages and fields
   (S15). For Atlas: state this contract for the MCP tools and the vault's
   frontmatter, so an agent-written extension cannot silently break an older
   agent or vault.
3. **Declare first, run later; the host does the dangerous part.** VS Code
   extensions add commands, menus and settings as manifest entries, and an
   extension's code is activated when one of its contributions is used, for
   example when a declared command is invoked (S3, S1). A Zed extension asked
   to provide a language server only returns the command, arguments and
   environment, and Zed launches the process itself (S9). The MCP host owns
   consent and lifecycle and servers see only what they need (S6). This matches
   Atlas's rule that extensions are declarative files and that it never runs
   third-party plugin code: Zed's Wasm runtime (S9) is the part not to copy. A
   new agent, check or tool in Atlas would be a declared entry that Atlas's own
   Rust code acts on.
4. **A run is an append-only log with causal links, replayable.** OpenHands
   rebuilt its agent SDK around one mutable conversation state over an
   append-only event log, with immutable agent and tool definitions; resume
   loads a base state and replays events (S22). It measured the cost on its own
   traces: a median of 0.20 ms to persist an event, 4.1 ms to replay a whole
   conversation, 380 KB per conversation, and 61% fewer system-caused failures
   per thousand conversations after the redesign (S22). Codex models work as
   thread, turn and item, each item with start and completion events (S23);
   Jupyter links every output to the request that caused it through a parent
   header and marks a request's end with an idle status (S15). For Atlas: the
   agents' own session files are that log, and Atlas's index derives from them,
   which keeps the rule of no second canonical store. *Cost:* Temporal, which
   keeps an append-only event history (S32), shows the price of replaying code:
   workflow code must be deterministic (S33), and each execution has size
   limits (S18). Replaying data, as OpenHands does, avoids the first.
5. **A supervisor with restart limits and a control path that never queues.**
   OTP supervisors restart children by a declared strategy, cap restarts per
   period and then give up upwards, and stop children in reverse order with a
   timeout before killing (S19). Jupyter puts shutdown and interrupt on their
   own channel, ideally their own thread, so a stop is not stuck behind a long
   execution (S15). Chromium watches each child's process handle to see a crash
   and shows the crashed tab instead of failing everything (S13). For Atlas's
   hosted agents and the supervising bot: one supervisor per agent with a
   restart policy, a restart budget and a stop path separate from the output
   stream.
6. **Live processes owned apart from the window, adopted in steps.** tmux has
   long kept sessions in a server that outlives any client (S26). VS Code
   reconnects terminals when a window reloads but relaunches the process after
   a full restart (S4). Orca keeps agents alive through a full quit, an update
   and an app crash (the Orca research file). *Cost:* VS Code's move to separate
   processes touched almost every component, in a move planned from early 2020
   to early 2023 whose completion we did not confirm (S2), and Orca's own notes
   count many ownership defects. For Atlas: first own agent processes in the
   Rust core so that a page reload reattaches; a daemon that outlives the app
   is a later, separate decision.
7. **Permission decided by the host, per caller, defaulting to less.** Tauri
   routes all IPC through the Rust core and grants commands per window through
   capability files, but by default every registered command is callable from
   every window unless the app restricts it at build time (S16, S17). ACP lets
   the agent ask the editor before a tool call (S8). At Codex's checkpoint for
   a person to approve a command, the server asks a client that can answer, and
   rejects the command when no such client is connected (S23). OpenHands rates
   each call's risk and pauses for approval by policy, and says its model-based
   rating can be fooled (S22). For Atlas: restrict commands per window at build
   time, and let a missing approver mean refusal.
8. **Model-facing errors are recovery instructions.** In goose, errors such as
   bad JSON or a missing tool go back to the model as tool responses, so it can
   correct itself and continue (S25). This is cheap and helps every agent that
   uses Atlas's MCP tools.
9. **A Rust workspace split by responsibility, with a pure core.** Helix
   separates a functional editing core from its view shell, front end, LSP and
   DAP clients and event hooks (S20); Codex's Rust tree has many small crates
   such as protocol, server, execution policy and hooks (S23). OpenHands named
   configuration spread over 15 classes and some 140 fields, and a monorepo
   mixing core with apps, as reasons for its rewrite (S22). *Cost:* Helix says
   its view layer drifted from front-end-neutral into terminal-bound (S20); a
   split needs a guard, as Orca keeps product concepts out of its terminal host
   by a CI check.

## The projects

Each entry gives the main choices, why the maintainers made them, the costs,
and one lesson for Atlas.

**VS Code.** Extensions run in an extension host, of local, web-worker or
remote kind (S1); they contribute through manifest entries, and their code is
activated when a contribution is used (S3, S1). The renderer was sandboxed,
terminals and file watching moved to a shared process, and the extension host
moved to its own utility process, with windows talking to hosts directly
through message ports (S2). *Why:* a misbehaving extension must not harm the
user experience, such as startup or UI speed (S1); security, since past flaws
ran Node from the renderer, and a responsive main process (S2). *Costs:* a move
across nearly every component, planned from early 2020 to early 2023,
completion unconfirmed, with regression risk, new build targets and static
checks (S2); a full restart revives terminal content, not the process (S4).
*Lesson:* declare first, load late.

**Zed.** A Rust editor with its own GPU UI framework, built because, while
working on Atom, the team never reached a steady frame rate (S10); collaboration
designed into the text buffer from the start, with immutable insertion ids and
anchors instead of positions (S11); extensions compiled to Wasm against a
versioned interface written once, with bindings for both sides generated from
it (S9). *Why:* steady frames (S10), low-latency collaboration across machines
(S11), extensions in Rust that cannot block the app (S9). *Costs:* the UI
framework draws only its fixed primitives (S10); per-insertion metadata and
deleted text kept (S11); layers of indirection, a registry admitted not to
scale, and an extension API still limited in 2024 because the team had not yet
got to more (S9). These posts date from 2022 to 2024. *Lesson:* generate both
sides of an interface from one definition.

**Neovim.** One API over MessagePack-RPC, Lua and Vimscript; UIs are RPC clients;
requests handled in arrival order; a metadata dump describes every function and
event (S12). *Why:* any language or UI can drive the editor, and a written
compatibility contract lets clients rely on it (S12). *Cost:* the deprecated
surface stays until a major version (S12). *Lesson:* one API, self-describing,
additive.

**Chromium.** A browser process manages many sandboxed renderer processes;
Mojo carries messages through interfaces written in an IDL with generated
bindings (S13, S14). *Why:* one renderer's crash used to take down every tab;
sandboxed renderers limit damage (S13). Mojo passes OS handles between
processes and is reported about a third faster than the old IPC (S14). *Costs:*
a cap on process count, after which tabs share processes; slower tab switching
when hidden tabs' memory is released (S13); each bound endpoint holds a few
kilobytes of heap (about 6 KB), so the maintainers discourage very large
numbers of them and use inside one process (S14). *Lesson:* watch each child's
handle and contain its crash.

**Jupyter.** Five channels: request and reply, a broadcast of outputs to every
client, input requests to the frontend, a control channel, and a heartbeat
(S15). *Why:* stop and interrupt must not wait behind execution; every client
sees activity; outputs link to their request; a changed session id reveals a
restart (S15). *Cost:* output arriving after the idle marker is left undefined
(S15). *Lesson:* separate the control path and link effects to causes.

**LSP and MCP as designs.** LSP moved language smarts into a server any editor
talks to over JSON-RPC, with editor-level data (documents, positions) chosen to
keep the protocol simple, and features announced as capabilities (S5). MCP
gives the host all orchestration and consent, one client per server, servers
that see only their share, and optional features negotiated (S6); its
2026-07-28 revision dropped protocol sessions and the handshake, so each request
carries its own version and capabilities and state lives in explicit handles
(S7). *Costs:* a coarse shared model keeps rich semantics inside each server
(our reading of S5); MCP removed stream resumption, so a broken stream means
resending (S7). *Lesson:* do not tie identity or state to a connection.

**ACP.** The editor starts the agent as a subprocess, speaks JSON-RPC over its
standard streams, hands over its configured MCP servers, and answers the
agent's permission requests; one connection may carry several sessions (S8).
*Why:* reuse MCP's types, put the user experience first, keep the user in
control of tool calls (S8). *Lesson:* Atlas already hosts ACP; its permission
requests are the natural hook for the supervisor's rules.

**Tauri.** A Rust core with sole OS access owns windows, global state and all
IPC; webviews render (S16); capability files scope permissions per window
(S17). *Why:* least privilege, crash containment, one place to inspect messages
(S16, S17). *Costs:* platform differences between system webviews (S16);
commands open to all windows by default; capabilities do not protect against
bad Rust code or broad scopes (S17). *Lesson:* close the default, per window.

**Temporal.** A workflow's progress is an append-only event history (S32); a
worker resumes by replaying the workflow code, and the commands it emits must
match that history, so the code must be deterministic (S33, S18); side effects
go through retryable activities (S18). *Why:* resumability and durability across
crashes (S18, S32). *Costs:* deterministic code (S33), size and throughput
limits per execution, replay after cache loss (S18). *Lesson:* keep the history,
but replay data rather than code.

**Erlang/OTP supervision.** Supervisors with declared restart strategies,
restart budgets that escalate to the parent, child kinds that differ in when
they restart, and ordered stops with timeouts (S19). *Why:* stop a crash loop
and keep the rest running (S19). *Cost:* limits multiply in nested trees, so
each level needs its own values (S19). *Lesson:* write the restart policy down
per agent. We read the design documentation, not a specific product built on it.

**Helix.** Covered in lesson 9 (S20). *Lesson:* a pure core with a thin shell.

**OpenHands.** The 2024 platform ran generated code in sandboxes and coordinated
agents (S21); the SDK paper (first submitted 2025-11-05; v2 2026-04-22, MLSys
2026) made isolation optional, configuration immutable, state one event-sourced
object, and tools a validated input schema, an executor and a structured result,
with MCP tools mapped into the same model (S22). *Why:* the old mandatory
sandbox split each conversation across two processes that diverged or crashed
apart, local mode duplicated tool code, and configuration sprawled (S22).
*Costs:* the risk rater can be fooled; the paper's text and table disagree on
the worst recovery time (S22). *Lesson:* one state object, immutable
definitions, measured persistence cost.

**Codex.** An app server, a JSON-RPC protocol over several transports, that
serves in-process terminal sessions, desktop sessions over standard input and
output, and remote mobile clients; thread, turn and item as the units; a
command that needs a person's approval waits on a request to a client able to
answer it; threads kept as local rollout files plus a state database with
indexed metadata; an experimental opt-in per connection (S23). *Lesson:* the
units Atlas's control tower shows can be the same three.

**goose.** An interface, an agent loop and extensions, where extensions are MCP
servers; errors such as bad JSON or a missing tool go back to the model as tool
responses (S25). *Lesson:* lesson 8.

## Orca: what its maintainers say, and what is unusual

**What they say.** The introduction and the comparison with a peer tool present
Orca as many third-party agents running at once, each task in its own real git
worktree with its own terminal and browser, on the user's own subscriptions,
locally or on machines the user controls, with bots and a phone app (S27, S28).
The release notes, near daily, lead with effects: speed with hundreds of chats,
chats and terminals that outlive restarts and updates, account switching at
usage limits, remote hosts and phones, and an orchestrator the maintainers call
more token-efficient and reliable (S29, S30). One release started a new
terminal host for new terminals while those already open stayed on the old one
and stayed attached (S29). Another reports new workspaces up to 22 times faster
with about 95% less disk on some file systems, without naming the mechanism
(S29). The README links no Show HN thread, blog post, talk or architecture
write-up (S31); the architecture lives in per-folder contributor notes, as the
Orca research file found.

**Unusual compared with Part 1.**
- Live agent processes that survive a full quit, an app update and an app crash,
  with a handover between two daemon versions. tmux keeps sessions past a
  client (S26) and VS Code past a window reload (S4), but neither carries live
  processes across the app's own update (S29 and the Orca research file).
- Every caller, phone and paired host included, put in a fixed permission tier
  at pairing, with mixed-version compatibility spelled out per feature in each
  release (S29 and the Orca research file). Host-assigned permission is
  standard (S6, S17); doing it for a fleet of devices is less common.
- A release gate that compares old and new builds on a synthetic fleet with a
  memory budget per added chat (the Orca research file). None of the Part 1
  sources we read describes such a gate.

**Standard.** A worktree per task: the maintainers' own comparison says the peer
tool does the same (S28). One runtime with a JSON-RPC interface for its clients
(S23, S12). Durable, attempt-aware orchestration, which durable-execution
engines have long had (S18). A coordinator that is woken by events rather than
polling, described in the Orca research file, as Jupyter broadcasts status to
its clients (S15). Plugin panels in separate processes with the network blocked
(S29), as VS Code and Chromium isolate untrusted code (S2, S13).

**Where praise might be.** The README links no praise, press or launch thread
beyond star and download badges (S31). Our web searches on 2026-12-21 found no
Show HN thread; they turned up a company listing on a host our list allows only
through an API, a launch page and third-party articles, none of which was
opened. Any public praise on X, Reddit or YouTube was not read, by rule.

## What stays unconfirmed

- Whether people praise Orca's architecture in particular, rather than the
  product, is unproven. A person would have to read the launch threads and
  paste notes.
- Whether Orca's orchestrator saves tokens because coordinators wait for
  events is our reading; the release note says only that it is more efficient
  (S29).
- The VS Code sandbox migration was planned to finish in early 2023; its
  completion was not checked (S2). Zed's extension limits are as of 2024 (S9).
- Mojo's speed figures and OpenHands' measurements are the maintainers' own;
  no independent run was found (S14, S22).
- Claude Code, Aider, Continue and Lapce were not read: time, and for Claude
  Code the site's terms were not checked.
- Several pages were read through a fetching tool's summary (`part`); a second
  reading before any figure is published is needed.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [VS Code: Extension Host](https://code.visualstudio.com/api/advanced-topics/extension-host) | VS Code team, 2026-12-15 | 2026-12-21, part | CC BY 3.0 US docs, MIT samples (vscode-docs LICENSE.md) | Host kinds; lazy activation; misbehaving extensions must not harm the experience | ours | asserted |
| S2 | [VS Code blog: Migrating VS Code to process sandboxing](https://code.visualstudio.com/blogs/2022/11/28/vscode-sandbox) | Benjamin Pasero, 2022-11-28 | 2026-12-21, part | CC BY 3.0 US docs, MIT samples | Process moves, reasons, a move planned from early 2020 to early 2023 | ours | asserted |
| S3 | [VS Code: Contribution Points](https://code.visualstudio.com/api/references/contribution-points) | VS Code team, undated | 2026-12-21, part | CC BY 3.0 US docs, MIT samples | Declarative manifest entries; activation when a contribution is used | ours | rule |
| S4 | [VS Code: Terminal Advanced](https://code.visualstudio.com/docs/terminal/advanced) | VS Code team, 2026-12-15 | 2026-12-21, part | CC BY 3.0 US docs, MIT samples | Reconnect on reload; relaunch after full restart | ours | rule |
| S5 | [LSP overview](https://microsoft.github.io/language-server-protocol/overviews/lsp/overview/) | Microsoft, undated | 2026-12-21, part | CC-BY-4.0 (repository) | Separate server, JSON-RPC, editor-level data, capabilities | ours | rule |
| S6 | [MCP 2026-07-28: Architecture](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/architecture/index.mdx) | MCP maintainers, 2026-07-28 | 2026-12-21, part | Apache-2.0 spec, CC-BY-4.0 docs (LICENSE read) | Host, client, server roles and principles | ours | rule |
| S7 | [MCP 2026-07-28: Changelog](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/changelog.mdx) | MCP maintainers, 2026-07-28 | 2026-12-21, part | Apache-2.0 spec, CC-BY-4.0 docs (LICENSE read) | No sessions or handshake; per-request version; no resumption | ours | rule |
| S8 | [ACP: Architecture](https://agentclientprotocol.com/overview/architecture) | ACP maintainers, undated | 2026-12-21, part | Apache-2.0 (repository LICENSE file, per GitHub API 2026-12-21); no site terms seen | Subprocess, JSON-RPC, MCP hand-over, permission requests | ours | rule |
| S9 | [Zed blog: Life of a Zed Extension](https://zed.dev/blog/zed-decoded-extensions) | Thorsten Ball, Max Brunsfeld, Marshall Bowers, 2024-10-21 | 2026-12-21, part | No licence seen for the blog (zed.dev/terms covers the product); ideas only | Wasm, one interface definition, host launches servers, API not yet extended | ours | asserted |
| S10 | [Zed blog: Rust and the GPU at 120 FPS](https://zed.dev/blog/videogame) | Antonio Scandurra, 2023-03-07 | 2026-12-21, part | No licence seen for the blog; ideas only | Frame rate never steady while working on Atom; the framework's limits | ours | asserted |
| S11 | [Zed blog: CRDTs in Zed](https://zed.dev/blog/crdts) | Nathan Sobo, 2022-12-01 | 2026-12-21, part | No licence seen for the blog; ideas only | Immutable ids and anchors; costs | ours | asserted |
| S12 | [Neovim help: api.txt](https://github.com/neovim/neovim/blob/master/runtime/doc/api.txt) | Neovim maintainers, undated | 2026-12-21, part | Apache-2.0, Vim licence for Vim-contributed parts (LICENSE.txt read 2026-12-21) | One API, metadata, additive contract | ours | rule |
| S13 | [Chromium: Multi-process Architecture](https://www.chromium.org/developers/design-documents/multi-process-architecture/) | Chromium project, undated | 2026-12-21, part | CC BY 2.5 content, BSD examples (page footer) | Browser and renderer roles, crash isolation, costs | ours | asserted |
| S14 | [Chromium: Mojo README](https://chromium.googlesource.com/chromium/src/+/HEAD/mojo/README.md) | Chromium project, undated | 2026-12-21, part | Chromium source tree BSD-3-Clause; no content licence shown; ideas only | IDL with generated bindings; speed claim; endpoint cost | ours | asserted |
| S15 | [Jupyter: Messaging](https://jupyter-client.readthedocs.io/en/latest/messaging.html) | Jupyter project, undated | 2026-12-21, part | BSD-3-Clause (jupyter_client LICENSE file, per GitHub API 2026-12-21) | Five channels, separate control, parent header, busy/idle | ours | rule |
| S16 | [Tauri v2: Process Model](https://v2.tauri.app/concept/process-model/) | Tauri maintainers, 2025-02-22 | 2026-12-21, part | MIT (tauri-docs repository) | Rust core owns OS access, state, IPC | ours | rule |
| S17 | [Tauri v2: Capabilities](https://v2.tauri.app/security/capabilities/) | Tauri maintainers, undated | 2026-12-21, part | MIT (tauri-docs repository) | Per-window permissions; commands open by default; limits | ours | rule |
| S18 | [Temporal: Workflow Execution](https://docs.temporal.io/workflow-execution) | Temporal Technologies, undated | 2026-12-21, part | MIT (documentation repository LICENSE.md, read 2026-12-21) | Replay to resume, activities, per-execution limits | ours | rule |
| S19 | [Erlang/OTP: Supervisor Behaviour](https://www.erlang.org/doc/system/sup_princ.html) | Erlang/OTP team, undated | 2026-12-21, part | Apache-2.0 (OTP LICENSE.txt, per GitHub API 2026-12-21) | Strategies, restart budget, child kinds, stop order | ours | rule |
| S20 | [Helix: architecture.md](https://github.com/helix-editor/helix/blob/master/docs/architecture.md) | Helix maintainers, undated | 2026-12-21, part | MPL-2.0 (LICENSE file, per GitHub API 2026-12-21); ideas only | Crates by responsibility, functional core, stated drift | ours | asserted |
| S21 | [OpenHands (arXiv 2407.16741)](https://arxiv.org/abs/2407.16741) | Xingyao Wang and others, 2025-04-18 | 2026-12-21, part | CC BY 4.0 | Platform scope, sandboxed execution | ours | asserted |
| S22 | [The OpenHands Software Agent SDK (arXiv 2511.03690)](https://arxiv.org/abs/2511.03690) | Xingyao Wang and others (first submitted 2025-11-05; MLSys 2026), 2026-04-22 | 2026-12-21, part | CC BY 4.0 | Event-sourced state, tool model, V0 problems, measured costs | ours | measured |
| S23 | [Codex: app-server README](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) | Codex maintainers, undated | 2026-12-21, part | Apache-2.0 | Clients served; thread, turn, item; command-approval checkpoint; storage | ours | rule |
| S25 | [goose: architecture and error handling](https://github.com/aaif-goose/goose/blob/main/documentation/docs/goose-architecture/goose-architecture.md) | goose maintainers, undated | 2026-12-21, part | Apache-2.0 | Extensions are MCP servers; bad JSON or a missing tool goes back to the model | ours | asserted |
| S26 | [tmux manual page](https://github.com/tmux/tmux/blob/master/tmux.1) | tmux maintainers, undated | 2026-12-21, part | ISC | Server owns sessions; clients attach and detach | ours | rule |
| S27 | [Orca docs: introduction](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/index.mdx) | Orca maintainers, undated | 2026-12-21, part | MIT | How the maintainers describe Orca | ours | asserted |
| S28 | [Orca docs: migrate from Conductor](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/migrate-from-conductor.mdx) | Orca maintainers, undated | 2026-12-21, part | MIT | Worktree per task shared with the peer; named differences | ours | asserted |
| S29 | [Orca releases (v1.4.245, v1.4.246, v1.4.314)](https://github.com/stablyai/orca/releases) | Orca maintainers, 2026-12-18 | 2026-12-21, part, api | GitHub repository, MIT (not rechecked); facts only | Effects the maintainers lead with; terminal host handover; figures | ours | asserted |
| S30 | [orca.dev changelog](https://orca.dev/changelog) | Orca maintainers, 2026-12-16 | 2026-12-21, part | Footer says all rights reserved (Stably AI), per the citation check; orca.dev/terms (updated 2026-11-07) has no clause on site content or automated access; ideas only | Recent entries stress running across machines | ours | asserted |
| S31 | [Orca repository and README](https://github.com/stablyai/orca/blob/main/README.md) | Orca maintainers, undated | 2026-12-21, part | MIT | No Show HN thread, maintainer architecture post, praise or press linked | ours | asserted |
| S32 | [Temporal: Events and Event History](https://docs.temporal.io/workflow-execution/event) | Temporal Technologies, 2026-12-16 | 2026-12-21, part | MIT (documentation repository LICENSE.md, read 2026-12-21) | Event history is an append-only log that lets an execution recover | ours | rule |
| S33 | [Temporal: Workflow Definition, deterministic constraints](https://docs.temporal.io/workflow-definition) | Temporal Technologies, 2026-11-24 | 2026-12-21, part | MIT (documentation repository LICENSE.md, read 2026-12-21) | Workflow code must be deterministic so replayed commands match history | ours | rule |
