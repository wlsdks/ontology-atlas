---
title: The catalogue, and how Atlas is extended
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# The catalogue, and how Atlas is extended

**In one minute.** Everything an agent or a screen can ask of Atlas is a *operation*, and each is
declared once, in one file. From that one declaration the build writes the page's types, the agent
tools' schemas and the documentation, so there is no second copy to keep in step. One dispatcher
serves every caller. What an operation may touch is decided by what its code is handed, never by a
label someone types.

When this was written, on 2026-12-21, the same addition was spread wide. One agent program is named in about 29 separate lists, with
six spellings of one product. One model provider is named in 12. One tool's "is it a read or a write"
is stated in five places. An agent that extends Atlas has to find all of them, and nothing tells it
which it missed.

Each addition the owner named, written by hand then. For a fact and an act the target is built
(`pnpm operation:new`); for the others these counts still stand:

| Adding | Written by hand on 2026-12-21 |
|---|---|
| a fact an agent can read | 9 to about 20 files |
| an act an agent may request | about 16 files |
| an agent tool | 11 to 15 files, then up to 7 more to offer it |
| an agent program | about 35 files |
| a model provider | about 22 files |
| a bot playbook | about 9 files of page code |
| a screen | about 20 files |

In the target, adding a fact is at best two files and a line, and usually five; adding an act asks
an author to hold about fifteen ideas, most of which the scaffold writes as stubs. Section 5.8 is
the one table of what each addition costs, and when.

This file decides how an operation is declared, what is generated, how each kind of addition is made,
and what keeps the structure true when agents extend it. It does not decide the act door's steps
([acts.md](acts.md)), the crates ([layers.md](layers.md)) or any number
([quality-and-budgets.md](quality-and-budgets.md)). Words are those of [glossary.md](glossary.md).

---

## 1. What an operation is

An operation is one declared **query**, **fetch**, **cue**, **act**, **topic** or **stream**. Which one
it is follows from the trait its file implements, and the trait decides what its code is handed.

| Kind | Trait | Its code is handed | Runs | Example |
|---|---|---|---|---|
| Query | `Query`, answered by `Answers<Q>` | a fact owner's present: plain data in memory, and nothing else | at once, on the caller's thread; it holds nothing that can wait, and says in `NEVER_WAITS` why | the agents on a worktree |
| Fetch | `Fetch`, answered by `Fetches<F>` | one read port and the budget of its declared `DEADLINE`, and later a ceiling on bytes | on the blocking pool, two at once | Git history, a note's text, the ledger |
| Cue | `Cue`, given by `Gives<C>` | what its feature needs of the app, as a port | at once, on the caller's thread; it says in `NEVER_WAITS` why it may | a notification |
| Act | `Act`, done by `Performs<A>` ([acts.md](acts.md)) | for `offer`, its input and a budget; for `look`, the target to read again; for `perform`, `Cleared`: the proof that the door looked again and wrote the line | inside the act door | stop one dev server |
| Topic (waits with S08) | a line in `topics!` | ids only | never: it is a name for signals | `Machine` |
| Stream | `Stream`, opened by `Opens<S>` | its owner's `StreamOwner`, found in memory: it folds each item into the present and is never slowed by a reader (Q27) | opening at once, on the caller's thread; each reader is then sent to by a task of its own | none yet; a conversation's turn items with S16 |

A command of the app itself that needs the window or the tray is not an operation. It is a **shell
command**: an ordinary Tauri command that only the page can call.

Every operation has the same two halves, in one file: *what it is* (a name, a one-line summary, its
types), and *how its domain answers it*. The first half is all the catalogue, the page and an agent
ever see.

**A failure tells an agent what to do next.** Every failure code will carry (S17a) one plain line for the
caller: what was wrong and what to do instead. One agent runtime sends errors such as bad input or
a missing tool back to the model as an ordinary reply, so the model corrects itself and goes on
(SOURCE systems S25). Today a refused call gives an agent of Atlas a bare code, so it retries blindly
or gives up. One string per code fixes that for every agent that calls Atlas.

### 1.1 A query, whole

This is everything a developer writes to give the page a new fact from the data its domain holds. The
example is one of today's: what an agent program answered to a request about an organization's documents.

```rust
// src-tauri/crates/vault-screens/src/organization/operations/organization_job_answer.rs, without its imports
pub(crate) struct OrganizationJobAnswer;

#[wire(input)]
pub(crate) struct OrganizationJobAnswerInput {
    /// The `run` its request came with.
    run: Text<20_000>,
    /// Every line of the answer so far, in the order they came.
    lines: AnswerLines,
}

/// `run` is not one a request came with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct RunNotKnown;

#[lists_codes]
impl FailureCode for RunNotKnown {
    fn code(&self) -> &'static str {
        "job-run-not-known"
    }

    fn class(&self) -> FailureClass {
        FailureClass::Invalid
    }
}

impl Operation for OrganizationJobAnswer {
    const NAME: &'static str = "organization_job_answer";
    const SUMMARY: &'static str = "What an agent program answered to one request so far: results, questions and refused lines.";
}

impl Query for OrganizationJobAnswer {
    const NEVER_WAITS: &'static str = "it reads only the lines it is handed";
    type Input = OrganizationJobAnswerInput;
    type Output = JobAnswer;
    type Failure = RunNotKnown;
}

impl Answers<OrganizationJobAnswer> for Reads {
    fn answer(&self, input: OrganizationJobAnswerInput) -> Result<JobAnswer, RunNotKnown> {
        let run = JobRun::of_token(input.run.as_str()).ok_or(RunNotKnown)?;
        Ok(judge_answer(
            &run,
            input.lines.as_slice().iter().map(Text::as_str),
        ))
    }
}
```

And one line in the domain's own list:

```rust
// src-tauri/crates/vault-screens/src/organization/operations.rs
act_door::operations! {
    pub(crate) register for Reads;
    fetch organization_job::OrganizationJob;
    query organization_job_answer::OrganizationJobAnswer;   // the line
    …
}
```

The line is the operation's module, its entry in the catalogue and its types for the page, so none
of the three can be there without the others. A line starts with `query`, `fetch`, `cue`, `act` or `stream`. In a
service crate the two files stand under the same names (`crates/<crate>/src/operations/`).

**Two branches that each add one** merge with no hand. `.gitattributes` keeps both sides of an
`operations.rs`, and `pnpm conflicts:resolve` writes the page's types again. Keeping both sides can
also bring back a line the other branch took out, or keep one twice: T1 then names the line, and the
compiler refuses it. GitHub merges on its server and may not read that attribute, so the second
branch takes `main` in before it lands. The page's list of features merges the same way, under a T1 of its
own (`feature-list.contract.test.ts`).

**To take one out**: delete its line, `operations/<name>.rs` and `operations/<name>_tests.rs`, then
run `pnpm catalogue:check -- --write`. What still names it fails: a typed call, or a sentence for a
code that nothing answers any more.

Nothing else is written by hand but the sentence of a failure code, in four locales. The page can call the
operation with typed input and output, a browser spec can fake it with a typed reply, and
`pnpm catalogue:find` finds it (section 3). That an agent in a turn is offered it as a tool comes with S17a.

The list is typed, so it is also a check: `query file::Q;` compiles only when the type after
`register for` implements `Answers<Q>`. An operation registered against the wrong domain does not build.

### 1.2 An act, whole

The example is one of today's: stop one dev server Atlas did not start, which a written exception
allows (`surface-exceptions-workshop.md`). The trait and the door's steps are decided in
[acts.md](acts.md); this is the part an author writes. First what the act is, in its file:

```rust
// src-tauri/crates/work-screen/src/work_status/operations/server_stop.rs, without what it answers and its failure
pub(crate) struct ServerStop;

/// The server as its row shows it. The offer refuses one that is no longer so.
#[wire(input)]
pub(crate) struct ServerStopInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) pid: u32,
    /// The second since the epoch in which it started.
    pub(crate) start_second: u32,
    pub(crate) ports: AskedPorts,
    /// The agent session it runs for.
    pub(crate) session_pid: u32,
}

impl Operation for ServerStop {
    const NAME: &'static str = "server_stop";
    const SUMMARY: &'static str = "Asks one development server that an agent session started to end, and says whether it did.";
}

impl Act for ServerStop {
    type Input = ServerStopInput;
    type Shown = ();
    type Did = ServerStopped;
    type Failure = ServerStopFailure;
}
```

Then how its domain does it. The bodies are cut here:

```rust
// src-tauri/crates/work-screen/src/work_status/dev_server_stop.rs
impl Performs<ServerStop> for Running {
    type Target = Server;      // the repository, and the process key
    type Seen = Found;         // the server as it was found, and who listened beside it

    fn offer(&self, row: ServerStopInput, _: &Budget) -> OfferOf<ServerStop, Self> { … }
    fn look(&self, target: &Server) -> Result<Found, ServerStopFailure> { … }
    fn recorded(_: &Server, Found { root, server, .. }: &Found) -> Record { … }
    fn word(did: &ServerStopped) -> &'static str { … }
    fn perform(&self, cleared: Cleared<'_, Server, Found>) -> Became<ServerStopped, ServerStopFailure> {
        let (stops, found) = (&self.stops, cleared.seen());
        if !stops.sender.terminate(found.server.birth.key) {
            return Became::NotDone(ServerStopFailure::Changed);
        }
        …
    }
}
```

Two things an author cannot get wrong, because the types leave no way to:

- **It cannot change a target nobody looked at again.** `perform` takes `Cleared`, which only the door
  makes, after `look` answered what the offer saw (invariant I5).
- **It cannot change anything before the log line.** The door makes `Cleared` only once the line is on the
  disk (I6).

Two things a type does not hold, so a review looks for them: that `perform` touches nothing but the target
it was handed, and that it answers `Became::Unknown` wherever Atlas cannot tell whether the change happened.

**Planned, not built.** An act has no authority class, so nothing says in code which of its ports an act may
use; that and the table of who may ask for which act come with S17a (T7, T9). `settled`, the act's one judge
of whether it happened, and the suite of three scripted worlds that proves it are T21's. The slug of the
written exception an operation stands on is not named in code either (T10, S17a).

---

## 2. Decisions

Each has a Why block as [README.md](README.md) section 5 defines: the problem, the alternatives, the
matrix, the evidence, and what would make us switch.

The problem 2.1 to 2.4 share is that one ability of Atlas is declared in several places that drift
apart (N15: about 22 files for a model provider). Three outside findings stand behind them together. Projects whose interfaces age well put
every caller through one typed, self-describing interface that only grows (SOURCE systems S12).
One editor generates both sides of its extension interface from one definition (SOURCE systems S9).
And extensions declare what they add before any code runs, while the host keeps the dangerous work
such as starting a process (SOURCE systems S3, S9; SOURCE styles S27).

### 2.1 An operation is one Rust type that implements a trait, in one file

**Problem.** A new ability is declared in several places that drift apart, and nothing names the place
that was missed.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: a `#[tauri::command]`, a line in one handler list, types copied by hand into a bridge, and for a tool a hand-written JSON entry | − | 0 | ++ | − | −− |
| **B. The core spec's plan**: a `command!` macro per command and one static table, typed in place, page only | + | 0 | + | + | − |
| **C. A data file per operation** (JSON or TOML) and a build step that writes Rust and TypeScript | + | − | − | 0 | 0 |
| **D. A type that implements `Query`, `Fetch`, `Act` or `Stream`, one per file, listed by its domain** (chosen) | ++ | 0 | + | ++ | ++ |
| **E. An attribute on a plain function, collected at link time** | − | − | + | + | + |

**Evidence.**

- Against A. A renamed Rust field compiles and gives the page an empty row, because 348 types are
  copied by hand into 61 bridge files (N4; audit finding 8). A tool's read-or-write is stated in five
  places (VERIFIED `mcp-server/surface/registry.json:4`; `surface/tools.json`, `readOnlyHint`;
  `mcp-server/src/write_tool.rs:31`; `src/features/acp-session/model/permissions/atlas-tool-policy.ts:2-21`;
  `scripts/lib/dogfood-walk/server-contract/tools-list/inventory.mjs:1,17`). A query's dispatch arm is
  not forced, so a missing one is found at run time (VERIFIED `mcp-server/src/tools.rs:87-102`).
- Against B. It serves one caller. Record `4ad7e639` named "a second caller appears" as what would
  overturn it, and two exist: the API runner already reads the tool server's JSON files with a parser of
  its own (VERIFIED `src-tauri/crates/vault-agent/src/vault_agent_tools.rs:38-39,80-116`), and a run is a third. B also
  keeps the one handler list, which changed in 189 commits in 30 days (N1).
- Against C. It is a second schema language beside Rust types. The core spec rejected that for an RPC
  framework (core spec 5.11, "Rejected"), and two files in two languages per operation is one more
  place to drift.
- Against E. Neither collecting library is in the lock file (MEASURED: 0 hits), so it is a new
  dependency. A list that exists only after linking cannot be read in a diff or found with a search,
  which is how an agent checks its own work. Whether link-time collection drops entries on some
  targets was not tried (ASSUMED; it is not what decides this).
- For D. The repository already generates TypeScript from Rust types by a test that fails on any
  difference (VERIFIED `src-tauri/crates/vault-agent/src/llm/agent_turn/bindings_tests.rs:66-80`), and already keeps the
  generator out of a normal build (VERIFIED `crates/open-folder/Cargo.toml:17-20`). D needs no macro of
  our own that an agent must learn: a trait's missing item is a compiler error that names the item.

**Would make us switch.** The first three operations need a shape the traits cannot express without
an escape hatch. Then the declaration becomes B's entry plus a hand-written dispatch function.

### 2.2 One dispatcher serves every caller

This is decided in [acts.md](acts.md): section 2 describes the dispatcher and section 8 argues it
against its alternatives, among them a dispatcher for acts only and one generic command for the
page. It is listed here because extension depends on it in three ways:

- **An operation is written once, not once per caller.** The page, a run and an agent in a turn
  reach the same code. "Facts an agent can read" is on the owner's list; with queries outside the
  dispatcher, every such fact would need a second wrapper for agents, which is today's shape again
  for half the catalogue.
- **Nothing changes for the page when a family moves.** Command names and their JSON stay, so no
  call site and no browser fake is touched (VERIFIED at `abd83933b4`, `tests/e2e/work-status-bridge.ts:287-298,321`).
- **The author never picks a thread, a deadline or a cancel handle.** The kind of operation does.
  Today each author picks: N10 counts the styles, and the three acts that exist use three (VERIFIED
  `acp/session.rs:813`; `workarounds.rs:80-91`; `work-screen/src/work_status/cleanup.rs`).

A stream can be an operation too: a channel can be rebuilt from its id outside the framework's
command macro (VERIFIED `tauri-2.11.6/src/ipc/channel.rs:163-178`).

### 2.3 Authority is what the code is handed

**Problem.** An operation that says it only reads, and then changes something, must not compile.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: no statement at all; each act writes its own checks | −− | 0 | ++ | − | − |
| **B. A label on every operation** ("reads", "signals a process") | − | 0 | + | 0 | + |
| **C. A caller list on every operation** | 0 | 0 | 0 | + | − |
| **D. The trait decides what the code is handed, and an act's authority class decides its ports; one table of authority class by caller kind** (chosen) | ++ | 0 | + | ++ | ++ |

**Evidence.**

- Against A. Of the three acts today, one has an offer, a log line and an undo, one removes a
  worktree with force and has no log, and one checks only a session id (audit finding 2; VERIFIED
  `work-screen/src/work_status/cleanup.rs:51,53`; `workarounds/fix_worktree.rs:5-6`; `acp/session.rs:813-819`). The
  shared signal helper checked a bare process id until S05b.
- Against B. The core spec tried it and found that "a handler that declares 'reads Atlas state' and
  starts a program compiles", and that labels typed by hand go stale (core spec 5.9 and 12).
- Against C. 293 lists to keep, and a new caller kind means editing every one.
- For D. The repository already holds this kind of rule with tests that can fail: a family crate may
  not name `std::fs` or `std::process::Command` (VERIFIED `family_boundary.rs:578-731`), and a tool
  server write that goes around its permit is refused (VERIFIED `family_boundary.rs:835-911`).
  The class an act names is the ports it gets (section 1.2), so the catalogue cannot disagree with the code.

**Would make us switch.** An authority class whose effect cannot be put behind a port.

### 2.4 One declaration per operation; two forms, one per program

**Problem.** The tool server is a public contract with its own release pace, and the app is not.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: hand-written JSON for tools, hand-written TypeScript for the page | − | 0 | ++ | − | −− |
| **B. Everything declared in Rust, the tool server's JSON generated** | + | 0 | −− | + | + |
| **C. Everything declared in JSON, Rust generated** | 0 | − | −− | 0 | 0 |
| **D. An app operation is declared in Rust. A tool-server tool is declared by its line in `surface/tools.json`. Never both for one operation** (chosen) | + | 0 | + | + | + |

**Evidence.**

- The tool server's descriptions were tuned by field trials and are a public contract whose change
  needs a decision record. An outside agent can keep an old tool server alive across an update (core
  spec 5.11, part 3), so its tools must come from its own binary, never from the app. D keeps both.
- B risks changing 24 public schemas at once for no gain a user can see, and it would tie the tool
  server's text to the app's build, which D exists to keep apart. B is rejected; no slice generates
  that file.
- What D removes around the JSON file: its four restatements (the sets in `registry.json`, the
  `WriteTool` list, the page's policy table, the walk's inventory) are generated from the tool's line
  or deleted, and the query dispatch becomes a match over a generated closed list, so a missing arm no
  longer compiles.
- `schemars` 1.2.1 is a new dependency: the lock file holds only 0.8.22, pulled in by another crate
  (`src-tauri/Cargo.lock:5241-5242`), and the pull request that adds 1.2.1 explains it. It is used
  only by the generator test, behind the optional feature that already hides `ts-rs`. The shipped app links neither: it
  embeds the committed JSON.

**Would make us switch.** A tool that must be both a vault tool for outside agents and an app
operation with different rules. Then the vault tool is the declaration and the app operation wraps it.

### 2.5 An agent program is one adapter file with optional parts

**Problem.** Atlas knows each agent program in many unconnected places, so supporting one more means
finding them all.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: string comparisons and small lists beside each use | − | 0 | ++ | − | −− |
| **B. One shared enum of agent programs** | + | 0 | + | + | 0 |
| **C. One adapter per program in a rule crate, `agent-programs`; every list becomes a question asked of the adapter** (chosen) | ++ | 0 | 0 | ++ | ++ |
| **D. Adapters as data files a person can add** | 0 | 0 | − | 0 | + |

**Evidence.**

- Against A. No enum is shared. One product is spelled `claude-acp`, `claude-code`, `claudeCode`,
  `claude-mcp-client` and `claude-user`. About 15 lists in Rust and 14 in TypeScript name agents; eight
  pairs restate one list on both sides; six lists have no test that catches drift (trace, VERIFIED
  sample: `acp/registry.rs:74`; `acp/isolation.rs:33-48`; `acp/doctor.rs:81,86`;
  `work-screen/src/work_status/agent_processes.rs:31-34`; `agent-harness/src/harness_scopes/paths.rs:35-38`).
- Against B. An enum removes the spellings and keeps the lists: every `match` on it is still a place
  to edit.
- Against D. An adapter decides how a program is started and which of its files are read. A data file
  anyone can drop in would be a way to run a program of someone's choosing, which the written
  exceptions exist to prevent (`surface-exceptions-workshop.md`, thirteenth: "Another program,
  argument, variable … needs a record").
- For C. The core spec already designed the terminal part this way: "a third agent tool changes an
  adapter's table and nothing else" (core spec 7.6). C applies the same idea to the four other things
  Atlas does with a program.

**The parts.** An adapter gives one id and one name, and fills the parts its program supports:

| Part | It says | Replaces today |
|---|---|---|
| conversation | (built in `agent-programs`: the modes, and what it tells of its work and limits) the protocol registry id, how to launch, what to isolate, how sign-in is probed, which session mode is gated | `CHAT_ELIGIBLE`, `ISOLATION`, `SESSION_MODE_GATE`, `LOGIN_PROBE`, `SANITIZED_ENV_RUNTIMES` and their page copies |
| requests | (built in `agent-programs`, but for sign-in; the page still reads its own) how this program's tool calls and questions are read into the one `Request` the judge sees: where the tool's name and arguments are, which argument holds a path, how a question from a tool server arrives; and how its sign-in is repaired | the per-program branches in the page's `tool-calls/`, `permissions/` and `trouble/` (21 files outside tests under `src/features/acp-session/model/` name a program: 5 in `permissions/`, 3 in `tool-calls/`, 3 in `trouble/`) |
| terminal session | the start plan and the word table | (specified, not built) |
| outside agent | the kernel names that mark its process, and which fields of its session files may be read | `AgentTool` in `work_status`, the session-file readers |
| setup | which config file takes the tool server's entry, and in which format | the config writers on both sides |
| harness | its instruction and settings files | `Tool` in `harness_scopes`, the read scope and its page copy |

The three agent kinds the owner named map onto this: a protocol agent fills *conversation*; a
command-line agent fills *terminal session* and usually *outside agent*; an API agent is not a program
at all, it is the API runner with a model provider (section 2.6).

**Would make us switch.** A part that two programs cannot fill through the same trait.

### 2.6 A model provider is one variant that returns its row; a dialect is code

**Problem.** A provider's name, host and request shape are stated wherever they are used.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's** | − | 0 | ++ | 0 | −− |
| **B. One trait implementation per provider** | + | 0 | 0 | + | 0 |
| **C. A dialect is a module with goldens; a provider is data that names its dialect; the lists are generated from it** (chosen; its shape below) | ++ | 0 | + | ++ | ++ |

**Evidence.** Twelve lists name providers (trace, VERIFIED sample: `secrets.rs:23`;
`vault-agent/src/llm/agent_turn/protocol.rs:15-20`; `src/shared/lib/llm-connection/tauri-secrets.ts:16,23`). Nothing
ties the keychain's allow-list to the provider enum; a mismatch would show only at run time. There are
three request shapes today, and a provider that speaks an existing one differs only in data: host, key
slot, default model, how a rejected key looks. B would repeat the same body builder for each.

**The shape of C: one enum whose one match returns the row.** Three shapes were built with three
providers and one dialect each, and a fourth added ([detail/joints.md](detail/joints.md), DC1).

| Shape | Edits to add a provider | What the compiler refuses | What it lets through |
|---|---|---|---|
| a table of rows keyed by a string id | 1 | a missing field | a misspelled id compiles and is absent at run time; two rows with one id need a test |
| an enum with one `match` per field | 9 | a missing arm | a new variant left out of the list of all providers compiles, and every generated list lacks it |
| **an enum whose one `match` returns the whole row** (chosen) | 3 | a missing field or a missing arm | nothing found: the list of all providers is that same match, so a provider cannot be left out |

So a provider is one variant of `Provider` and its row, in one file; the keychain allow-list, the
page's lists and the icons are generated from `Provider::row`. It is also the shape of today's enum
(`vault-agent/src/llm/agent_turn/protocol.rs:15-20`), so the migration adds rows to what exists.

A provider is cheap to add. It is not thereby decided: `secrets.rs:21-22` records that a
fourth named vendor needs evidence of demand, and that stays a decision.

**Would make us switch.** A provider whose request cannot be described as a dialect plus data.

### 2.7 A playbook is a Markdown file; Atlas adds no workflow language

**Problem.** A new kind of standing work is page code today.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: kinds as TypeScript, run by a page timer | −− | − | ++ | − | −− |
| **B. A workflow language** (steps, branches, waits) | 0 | − | − | 0 | 0 |
| **C. A playbook is a Markdown file: a brief, the operations it may use, its ceilings. The supervisor's limits are Rust** (chosen) | + | 0 | 0 | + | ++ |

**Evidence.** A round kind is switched on in five page files and runs on a 60-second page timer, so it
stops when the page reloads (trace, VERIFIED `use-rounds-runner.ts:624-771,907-908`). `forbidden.md`
allows only declarative extensions, and a workflow language grows toward code. The studied project
separates what its app enforces from what a model is only told (SOURCE runtime S12); C keeps every
limit on the enforced side ([bot.md](bot.md), I15).

Two checks belong to the catalogue:

- An operation name in a playbook that the catalogue does not hold is named and skipped when the playbook is
  loaded. It is never guessed and never matched loosely.
- A planner is given the catalogue of the running build, never a hand-kept copy (SOURCE runtime S22,
  supported: a short stub, with the full guide coming from the installed version). A hand-kept list
  drifts from the build, and a planner would then propose operations that no longer exist.

**Would make us switch.** Three playbooks that need the same branching the brief cannot express.

### 2.8 Agents find the truth by asking the build, not by reading prose

**Problem.** An agent that extends Atlas cannot hold the whole system, and the always-loaded
instructions have no room to describe it.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: prose in `AGENTS.md`, the rules and `docs/ARCHITECTURE.md` | − | − | ++ | − | − |
| **B. A long hand-written extension guide** | − | 0 | + | − | 0 |
| **C. Scaffolds that write the files, a generated catalogue to search, and tests whose message names the fix** (chosen) | ++ | 0 | + | ++ | ++ |

**Evidence.**

- The always-loaded set is 19,997 of its 20,000 bytes (M11). The architecture can add
  no sentence to it.
- No scaffold existed for a command, a route or a feature (N19), although three did for documents
  and were used daily (`doc:new`, `record:new`, `brief:new`).
- The repository already treats "generate, then compare" as the right shape for a fact about code
  (`documentation.md`, "What CI may check about prose"), and its best architecture test already tells
  the reader what to do (VERIFIED `family_boundary.rs:1016-1062`).
- Local checks answer fast: a passing push takes 14 s at the median (M6). So a wrong addition can be
  told quickly, if the check knows what is wrong.

Section 4 gives the scaffolds, section 6 the tests.

**Would make us switch.** Agents routinely pass the tests and still add an operation in the wrong
place. Then a rule is missing a test, and it is added.

---

### 2.9 What outlives a build only grows

**Problem.** An agent that adds or changes an operation must not break a caller or a file that was
made by an older build, and it cannot know by reading which ones outlive a build.

Most callers do not: the page ships in the same bundle as the app, and an agent in a turn is handed
its tool definitions by the running build. For those, an operation may change freely and the
compiler finds every user (2.1). Seven things do outlive a build, the last three once keepers ship, and each has one rule:

| What outlives a build | Rule | Held by |
|---|---|---|
| the tool server's tools, which outside agents call | only grows: a new tool, a new optional field. Removing or narrowing is a one-way change with a decision record | the committed `tools.json`; a removed tool, a removed field or a new required field fails the surface test until the record is named |
| vault files Atlas reads back: a bot's definition, a playbook, a plan, a ledger | a format number from the first day; a newer build reads every older number; an unknown field is kept, never dropped | one golden file per released number, read by the current build |
| the keeper's wire | a wire number; the app reads every released number ([processes.md](processes.md), section 7) | the committed frames of each released number |
| the turn tools of a kept conversation, held by an agent that has the old build's tool definitions | the checkpoint keeps the name and input hash of each tool the conversation was offered. A call to a tool the new build changed or removed is answered `tool-changed` (failure class `changed`), whose agent line says to list the tools again | a test with a checkpoint of an older tool list |
| the turn socket's message, from a tool server the old build started | a format number in its first message; a number the app does not speak ends that conversation as interrupted, with the reason shown | the committed first messages of each released number |
| the checkpoint the old engine wrote | a format number; a newer or unreadable one is not guessed at: the conversation is interrupted | a test with a checkpoint of an unknown number |
| act log lines | a line kind is never reused and an unknown kind is never guessed. An unknown outcome line is skipped. An unknown "will do" line with no outcome is shown as unsettled with its raw kind, and never run (invariant I4): after a downgrade, skipping it would hide an act whose result is not known | a golden log with a "will do" and an outcome of a kind from the future |

This does not loosen test T6. An operation's input refuses unknown fields, because its caller is
always from the same build and an unknown field is a mistake. A file that outlives a build keeps
unknown fields, because a newer build may have written them. Two surfaces, two rules.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: no stated rule; the tool server's contract is guarded by a decision record alone | − a changed vault format or wire is found by a person | ++ | ++ | − | 0 |
| **B. A version on every operation** | + | − ceremony on every addition | − | + | −− three of four caller kinds never meet two versions |
| **C. A growth rule only for what outlives a build** (chosen) | ++ each of the four has a golden that fails | + four goldens | + arrives with each thing | ++ | ++ nothing to do for an ordinary operation |

**Why C wins.** Interfaces that aged well wrote this rule down: one editor allows only new
functions, new fields and optional parameters, and keeps what it deprecates until a major version
(SOURCE systems S12); one messaging protocol requires both sides to tolerate unknown messages and
fields (SOURCE systems S15); and the tool protocol's newest revision makes each request carry its
own version (SOURCE systems S7). B would be ceremony for a case that cannot occur for the page, a
turn or a run. **What would make us switch:** a caller that outlives a build and calls app
operations, such as a paired device. That is a new transport, a decision record, and then a version on
the catalogue itself.

## 3. What is generated, and what is written by hand

| Written by hand | Generated from it, and committed | By |
|---|---|---|
| an operation's file | the page's types and typed names for its domain: `src/shared/contract/<domain>.ts` | a test in the domain's crate, `operations/generated_types_tests.rs`; the command at the file's head rewrites it, and `pnpm catalogue:check -- --write` rewrites them all |
| | no second file: each operation's summary stands in the page's types, which `pnpm catalogue:find` reads; with no argument it prints the table a page would have shown ([detail/attack-answers.md](detail/attack-answers.md), section 3.2) | nothing to build |
| | the definition of a turn tool | its input schema, from the same Rust type; how is settled by the first slice that hands an agent an operation (S16) |
| an act's `type Authority` | its row in the authority table | the test prints the row; a person or an agent commits it (I14) |
| an adapter's file | the page's list of agent programs | a test in `agent-programs` |
| a provider's variant and row | the keychain allow-list and the page's provider list; the outbound line stays by hand (section 5.8) | a test in `model-providers` |
| a tool's line in `surface/tools.json` | the sets, the closed list of tool names, the page's policy table | a test in `mcp-server` |
| a topic's line in `topics!` | the page's topic names | the contract crate's test |

Rules that keep the generated files honest:

1. **One file per domain, never one for the whole app.** Two agents working in two domains never edit
   the same generated file, and a domain's test rebuilds only its own crate. The repository made 7,694
   commits in the last 30 days (M12); a single generated file would be a queue.
2. **A normal build links no generator** (core spec 9.2, kept).
3. **An input refuses fields it does not know**, at every depth (SOURCE runtime S23). A test reads
   each type an operation's input is made of, because serde does not pass the attribute to a nested
   type, and a tagged enum's unit variant takes any field even with it. An input that silently drops a misspelled field makes the
   caller believe a setting took effect when it did not.
4. **A name is typed in one place.** Section 6, test T2.

### 3.1 Typed fakes

A test answers an operation from its generated row, so an answer Rust cannot give does not compile
(built in S34).

- `tests/helpers/fake-operations.ts` holds the one type, `OperationFakes`: by operation name, a
  function from the operation's input to its output, or to `{ refused }` with one of its codes. A
  Vitest file turns it into an `invoke` with `invokeOf`.
- A browser spec calls `fakeOperations(page, { listening_ports: () => … })` over the stand-in it
  installs. The functions run in the test's own file, so a new operation with a page test edits no
  shared stand-in. The large stand-ins hold a table of the same type for what many specs share.
- A test that replaces the page's wrappers types each read with `ReadOf`, and `asReplies` takes no
  other.
- T2 refuses the ways that stay untyped: a command compared with an operation's name, a table of
  answers no fake type takes, and the page's `call` replaced.

A command still on the old handler list is answered by hand until it moves.

---

## 4. Scaffolds

One exists, `pnpm operation:new`; the four others are planned with the slice named beside them, and no
`pnpm` command answers to their names yet. Each is a small Node script in the shape of
`scripts/docs/new-doc.mjs`: it creates files exclusively
from a template, edits the one list line, prints what it wrote, what is left to fill in and the check
to run. Each has a test.

| Command | Writes | Then says |
|---|---|---|
| `pnpm operation:new -- --domain=<d> --kind=query\|fetch\|cue\|act\|stream --name=<n> --summary='<one sentence>'`, and for an act `--changes=no-way-back\|repository\|file` | the operation's file and its test file, whose two stubs fail until written; its line in the domain's `operations.rs`; the page's types. For a domain that has no operation, its list and first reader too, and for a new one (`--belongs-to=<domain of the crate register>`) a crate the app links; with `--composition`, a composition of the app crate; with `--feature`, the Rust side of a small feature ([small-features.md](small-features.md)). A run that fails puts every file back and says so. Of an act, `no-way-back` writes one that passes the door, `repository` a command that takes the repository's turn, and `file` says how a file is written | the fields, the answer, the deadline and the body; for a fetch, its `subject` and the share of a part that may be late; the two tests; for a moved command, what to take off the old handler list and the page; then `pnpm catalogue:check -- --write` and `pnpm rust:test -p <crate> <n>` |
| planned, S17: `agent-program:new -- --id=<id>` | the adapter file with every part set to "not supported"; its test file; one list line | fill in the parts it supports; the adapter suite names the first one that is wrong |
| planned, S23: `provider:new -- --id=<id> --dialect=<d>` | one variant with its row; two golden files (a request, an answer) | paste a real answer into the golden; run the provider suite |
| planned, S23: `playbook:new -- --name=<n>` | one Markdown file from the template | `playbook:check <file>`, planned with it, names any operation the catalogue does not hold |
| planned, with no slice yet: `screen:new -- --route=<r>` | the route file, the view folder, the destination row, four locale entries, the feature document | fill in the copy; a route needs a decision record (`pnpm record:new`) |

Two more commands read, and write nothing:

| Command | Answers |
|---|---|
| `pnpm catalogue:find -- <words>` | the operations whose name, summary, input or output fields hold every word, with kind, domain and file; and the commands of the old handler list whose name does |
| `pnpm catalogue:check` | whether every operation is listed, named, closed to unknown fields and typed for the page, and the command that makes a generated file current; `-- --write` runs that command first |

**The scaffold's own test is the guard against a stale template.** It runs the scaffold with
`--dry-run`, which lists the files it would write and the line it would add, and checks that the list
equals the count in budget Q24. The operation templates are real Rust, compiled and registered by a
test of `act-door` (`tests/operation_templates.rs`), so one that falls behind the traits fails before
anyone uses it. Those of a new crate are compiled only when they are used.

---

## 5. The "add one" paths

"Today" is from traces of the code at `7cfd84fb46`, before any slice; the file lists are in the rows below.
A fact and an act are now added as the target says, but for the rows that name signals, agents or the authority
table. "By hand" counts files a person or an agent
writes or edits. "Policy" is what the repository's own rules require for a one-way change; the
architecture does not remove it and should not.

### 5.1 A fact an agent can read

| | Today (a Running read, traced on `work_status_load`) | Target |
|---|---|---|
| Rust | the reader (`work-screen/src/work_status/load.rs` and two helpers); a `mod` line and two commands (`work-screen/src/work_status.rs:19,257-290`); two names in the handler list (`lib.rs:672-673`) | `operations/<name>.rs`; its test file; its line in `operations.rs`, by scaffold |
| Page types | copied by hand (`tauri-work-status.ts:352-453`) | generated |
| How it is fetched | a hook with its own 5-second timer (`use-worktree-load.ts:9,71`) | the fact-sheet store refetches on the topic's signal; no timer |
| Join | in the page (`WorkStatusPage.tsx:126-165`, where the board's input joins the separate reads) | in Rust, by its fact owner |
| Fake | by hand, required (`work-status-bridge.ts:287-298`) | in the test's own file; the compiler checks the reply |
| For agents | not available | available: any playbook may name it |
| Policy | exception text, feature document, record | the same, only when it reads a new source |
| **By hand** | **9 files at least; about 20 with its own switch** | section 5.8 |
| **Ideas to learn** | about 10 | section 5.8 |

When the fact needs a source nobody reads yet, the target adds one reader in the fact owner and its
test ([facts.md](facts.md)), and the policy row applies.

### 5.2 An act an agent may request

| | Today (traced on one-press cleanup) | Target |
|---|---|---|
| Rust | commands, a plan store with its own mutex and expiry, a private log writer, undo, Windows stubs (`work-screen/src/work_status/cleanup.rs:51,53,103-113,177-348`, and three files beside it); four names in the handler list | `operations/<name>.rs` with what the act is, and `offer`, `look`, `recorded` and `perform` in its domain; its test file; one line in `operations.rs` |
| Offer, verify, log, receipt | written again in each act; two of three acts lack them | the door's, once |
| Authority | not stated | one row in the authority table, printed by the failing test (S17a) |
| Page | bridge, run model, dialog (`tauri-cleanup.ts:60-87`; `cleanup-run.ts`; `CleanupDialog.tsx`) | generated types; one shared offer dialog draws any act's targets |
| For agents | not available | an agent's request becomes an offer in Needs you; nothing runs until a person presses, or an allowance covers it |
| Policy | exception text, spec, record | the same: an act is a one-way change |
| **By hand** | **about 16 files** | section 5.8 |
| **Ideas to learn** | about 8, none shared | section 5.8; the scaffold writes most as stubs |

A new kind of target (say, a container) adds its own `look`.

### 5.3 An agent tool

In the target a tool is not a separate thing. An operation is a turn tool as soon as a playbook or a
mandate names it.

| | Today (a tool on the tool server) | Target |
|---|---|---|
| Declare it | a hand-written JSON line; up to three set entries; an enum variant and its name; counts in at least four places | 5.1 or 5.2 |
| Dispatch it | a `mod` line and a match arm, not forced for a query (`mcp-server/src/tools.rs:18-54,87-102`) | the dispatcher |
| Offer it to the API runner | an allow-list entry, a pinned count, one line of the write rule (`vault-agent/src/vault_agent_tools.rs`; `turn-judge/src/tool_table.rs`) | one name in the playbook or tool set |
| Offer it to protocol agents | a policy table, one page file and the same line of the write rule (`atlas-tool-policy.ts:2-21`; `permission-request.ts:64`; `turn-judge/src/tool_table.rs`) | the same one name; the judge is in Rust (I8) |
| **By hand** | **11 files for a query, 15 for an act, then up to 7 more** | section 5.8 |
| **Ideas to learn** | about 14 | section 5.8 |

A new **vault tool for outside agents** stays its own, shorter path: its line in `surface/tools.json`,
its handler and test, its mention in `mcp/README.md`, and a decision record, because it changes a
public contract.

### 5.4 An agent program

| | Today | Target |
|---|---|---|
| Rust | about 17 files: the lists and `match` arms in `acp/` (registry, isolation, doctor, install, detection, launch, runtime), `work-screen/src/work_status/agent_processes.rs:31`, `agent_sessions`, `connectors.rs:65-124`, `agent-harness/src/harness_scopes/paths.rs:35`, the read scope | `programs/<id>.rs` in `agent-programs`; its test file with a hook-entry golden; one list line |
| Page | about 18 files: copies of those lists, display names, config writers | generated list; no hand edit |
| Wording | labels in four locales | none: a program's name is a proper noun the adapter carries |
| Proof it works | six lists have no drift test | one suite run against every adapter with the stand-in agent |
| Policy | exception text for any new program run or file read; a record | the same |
| **By hand** | **about 35 files and four locale sets** | section 5.8 |
| **Ideas to learn** | about 8 | section 5.8 |

### 5.5 A model provider

| | Today | Target |
|---|---|---|
| Rust | the keychain list, the verify call, the chat route, the enum, the body builder and parser, the audit word, goldens, a host fixture (about 13 files) | one variant and its row, in one file; two golden files. A new request shape adds one dialect module |
| Page | five lists and an icon map (about 9 files) | generated |
| What leaves the computer | a host added by hand to `outbound-paths.ts:46` | the same line, by hand, on purpose (section 5.8); the inventory test fails when a provider's host has none |
| Policy | a named fourth vendor needs evidence of demand (`secrets.rs:21-22`) | the same |
| **By hand** | **about 22 files and four locale sets** | section 5.8 |
| **Ideas to learn** | about 6 | section 5.8 |

### 5.6 A bot playbook

| | Today (a kind of round) | Target |
|---|---|---|
| Definition | a TypeScript kind, a brief module, a branch in the scope rules, branches in four more files | one Markdown file: a brief, the operations it may use, its ceilings |
| Where it runs | the page, on a 60-second timer | the supervisor, in Rust ([bot.md](bot.md)) |
| **By hand** | **about 9 files** | section 5.8 |
| **Ideas to learn** | the runner, the scope rules, the judge | section 5.8 |

### 5.7 A screen

A screen is page work and its rules stay in `docs/ARCHITECTURE.md`. It is listed because the owner
asked, and because one scaffold removes most of it.

| | Today | Target |
|---|---|---|
| Route and view | a route file, a view folder | the same |
| Navigation | six lists in `destinations.ts` (`:13-45,57,77,104,125,164`), an icon map, two more files | one row per destination |
| Facts | a bridge, a hook with a timer, a model that joins | fact-sheet hooks over generated names |
| Wording | four locale files for the label and the description | the same |
| Documents | the route list by hand (`docs/ARCHITECTURE.md:1339`), a feature file, a record | the route list generated with the register that already is (`docs/ARCHITECTURE.md:301-382`); the feature file and the record stay |
| Tests | a row in the audited routes; contrast sweep; a spec | the same |
| **By hand** | **about 20 files** | section 5.8 |

### 5.8 The three measures, together

This is the one table of what each addition costs in the target; the tables above say what it
replaces. "By hand" counts files written or edited; generated files are rebuilt by one command
(`pnpm catalogue:check -- --write`) and committed. "Ideas" counts what a newcomer must hold to write a correct
addition from the scaffold and the failing tests alone. Budget Q24 is stated against this table.

| Adding | At best, by hand | True when | Otherwise, by hand | Ideas | Generated | First green check |
|---|---|---|---|---|---|---|
| a query, a fetch, a cue or a stream | 2 new files and 1 line, all written by `pnpm operation:new` | the data is in one owner's present and it has no failure code of its own | a failure code of its own: its variant with a word and a class in the operation's file, plus 4 locale files; the page's type and the check that asks for the sentences follow from the word. Data no owner holds yet: plus the owner's present, its fold and their test, 5 files. A new source: plus a port line, its real implementation and scripted fake in a foundation crate, a wiring line in the root, a `topics!` line, and for a read outside the vault the exception text, the feature document and a record: 10 to 12. Two domains: a composition and its test in the app crate, a port, a wiring line: 4 more | 8; 10 when no owner holds the data; 14 with a new source | 1 file | the crate's own tests |
| an act | 2 new files, 2 lines, by `pnpm operation:new -- --kind=act` | its domain already reads and changes that kind of thing | a new effect: a function in the foundation crate that owns the outside, and its scripted source. A new target kind: how to find it and look at it again. Undo: a second act. An exception: its text and a record. Always: 4 locale files, and a control on a screen that asks for it | 15, of which 3 only when they apply | 1 file; the authority table with S17a | the tests of its domain |
| an agent tool | 1 name in a playbook or a tool set | always | none | 1 | the tool definition | `playbook:check` (S23) |
| a vault tool for outside agents | 4 | always: it changes a public contract | none | 4 | none | `pnpm docs:surface:check` |
| an agent program | 2 new files, 1 line | it speaks the protocol with no quirk and keeps no session files | session files: a parser. Goldens recorded from the real program. Until ratchet R12 is zero, the old lists as well. Typically 4 to 6 files | 9 | 1 file | the adapter suite |
| a model provider | 1 variant with its row, 2 golden files, 1 outbound line | it speaks an existing dialect with its sign-in | a new dialect: its module, request and stream forms, sign-in and suite: 3 to 5 files. The next provider is of this kind (`secrets.rs:21-22`) | 3 for a row; 7 for a dialect | the provider lists | the provider suite |
| a playbook | 1 Markdown file | always | none | 1 | none | `playbook:check` (S23) |
| a screen | about 11 files, by a scaffold that is not built | always | none | 4 | none | `pnpm typecheck`, then its spec |

The outbound line of a provider is written by hand on purpose. What leaves the computer is a row of
`outbound-paths.ts` that a person reads in Settings (`.claude/rules/local-first.md`); generating it
from the provider row would make a new transfer a side effect of another change. The inventory test
fails when a provider's host has no outbound line.

**What these counts are not.** They count files and ideas, not time. Slice S04 timed a query, once by hand
and once with `pnpm operation:new` ([quality-and-budgets.md](quality-and-budgets.md), section 1.1); no other
addition has been timed. Four judgements stay with the author and the reviewer, and no test covers them:
which topics make an answer stale, once there are topics; that a query's output reaches agents as well as the
page; that an offer names the right targets and no more; that what an act says became of its target is right
in the real world.

## 6. Tests that keep it true

Every one fails with a message of the form "*what is wrong*: *what to do instead*". Which of them exist is
their State in [detail/rulebook.md](detail/rulebook.md), section 7.

| # | Test | Fails when | Its message says |
|---|---|---|---|
| **T1** | every operation file is listed | a file under a `operations/` folder is not in that domain's `operations.rs`, or a line there has no file or stands twice | "`listening_ports.rs` is not registered: add `query listening_ports::ListeningPorts;` to `operations.rs`" |
| **T2** | a name is typed in one place | an operation's name appears as a string in hand-written Rust outside its own file, or in the page outside the generated names, or a test answers one outside the typed fakes | "`\"listening_ports\"` is typed by hand in `x.rs`: use `ListeningPorts::NAME`" |
| **T3** | one operation per file | a file under `operations/` implements two operation traits, or none | "split it: one operation, one file" |
| **T4** | names are well formed | a name is not unique, is not lower snake case, or its summary is over 160 bytes | the two files that share the name, or the length |
| **T5** | generated files are current | a declaration and its generated files differ | the command that rewrites them |
| **T6** | an input refuses unknown fields | an input takes a field it does not know | "add `deny_unknown_fields` to `ListeningPortsInput`" |
| **T7** | the authority table is complete | an act has no row, or a row names no act, or a generated row is wider than its class cell for any caller kind | the row to add, ready to paste |
| **T8** | a query, a cue or the opening of a stream cannot wait | its file names the file system, the network, a program, a thread or what runs them. What its reader does is not seen, so `NEVER_WAITS` says it, and the template's own words there are refused. Of a feature the whole folder is read: only a fetch and the modules below it name these, and it names no function that changes a file | "`listening_ports` names `net`, which can wait: make it a `Fetch`, which has a deadline" |
| **T9** | a one-call act names its targets | an act marked `OneCall` whose `offer` returns a target its input did not name | "make it two calls: the caller must see the offer" |
| **T10** | every exception slug exists | an operation names a slug with no marker in the exception files, or a marker is named by nothing | the slug and the file to add it to |
| **T11** | every adapter passes one suite | an agent program's adapter fails any case of the shared suite | the part and the case |
| **T12** | every provider passes one suite | a provider's row and its goldens disagree | the row and the golden |
| **T13** | no agent program or provider is named outside its crate | a program's id, a provider's id or a field only one program sends (`claudeCode`) appears in another crate, the judge and the turn engine included | "ask the adapter: `program.conversation()`"; a ratchet until it reaches zero |
| **T14** | a playbook names real operations | a shipped playbook names an operation the catalogue does not hold | the name and the nearest three real names |
| **T15** | scaffolds match the budget | a scaffold's dry run lists more files than Q24 allows | the extra file |
| **T16** | a new command is an operation | a command joins `generate_handler!`, or one joins `app_shell/`, whose commands need the window or the tray, without a line on its list | "declare it as an operation: `pnpm operation:new`" |
| **T21** | every act can say whether it happened | an act's test file does not give the door suite its three scripted worlds, or `settled` answers wrongly in one of them, or a crash after one of the door's steps leaves a receipt that is not true, or, after that crash, the second program does not ask about the same request id, or the effect port has been called more than once across both | "fill in `after()` in `dev_server_end_tests.rs`: the world once the act has happened" |

**Removing an operation.** Delete its file and its line. Then:

- the generated files for that domain change, and T5 says which command rewrites them;
- every user fails to compile, by name: Rust users through `ListeningPorts::NAME`, page users through the
  generated map;
- with S23, T14 names any shipped playbook that still lists it;
- with S17a, T7 names its row in the authority table, if it was an act.

T2 is what makes that list complete: nothing can name an operation in a way the compilers and those
two tests do not see. A person's own playbook file that names a removed operation loads with that name
skipped and named (section 2.7).

---

## 7. How instructions stay short

- **Nothing is added to the always-loaded set.** It has 3 bytes left (M11).
- `src-tauri/AGENTS.md`, which already exists and loads only for its paths, is to gain one pointer (it has none yet): to add a
  operation, an agent program or a provider, run its scaffold and do what it prints.
- One skill, a stub, is planned: it names the scaffolds that exist and `pnpm catalogue:find`. The steps themselves are
  what each scaffold prints, so the steps an agent reads are those of the checkout it works in
  (SOURCE runtime S22).
- The catalogue is the operation files and the types generated from them in `src/shared/contract/`,
  never edited by hand and never read whole:
  `pnpm catalogue:find` answers the question an agent actually has ("is there already an operation
  for ports?").
- For Atlas's own agents at run time the rule is the same. A turn's tools are the mandate's choice
  from the running build's catalogue, at most 24 (Q25), each with the one-line summary its author
  wrote.

---

## 8. What only a slice can show

Each of these is settled by code, so each is an assumption in
[assumptions-and-risks.md](assumptions-and-risks.md) with the check that can fail: the composed
invoke handler (A2), the list line (A7), that the traits carry the first three real operations
without an escape hatch (A17), and the time to a first green check (A8).

Two questions a reader may still ask are decided here:

- **A stream's cap is part of its declaration.** A `Stream` names its cap on bytes not yet
  acknowledged as a constant, whose value is a row of quality-and-budgets.md (Q27); [events.md](events.md)
  owns what happens at the cap.
- **A program's name is never translated.** It is a proper noun the adapter carries, as a product's
  name is in every locale file today; a program whose name reads differently in a language carries a
  display name in its adapter, which is data, not a locale entry.
