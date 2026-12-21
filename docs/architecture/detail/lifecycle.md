---
title: "Lifecycle: start, shutdown, cleanup and starting programs"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Lifecycle: start, shutdown, cleanup and starting programs

**In one minute.**

- The app starts in a fixed order of nine stages. The window paints after stage 6 and never waits
  for agents, keepers or runs. Before the last stage an ask is answered `starting`.
- Shutdown runs the order backwards with a bound on every stage. What is still in flight when a
  bound passes is found again at the next start.
- **Cleanup happens at start, never only at exit.** A crash runs no exit code, so everything a
  crash can leave is swept, read or offered when the app next starts.
- One instance of the app per channel. The second start hands over its arguments and exits.
- Every program is started through one port: no shell, an absolute path, a stated environment, its
  own process group, a deadline and a cap on every pipe.
- How a program is ended depends on whose it is. Only Atlas's own helper programs are killed.

Words: `glossary.md`. Failure shape: `errors.md`. Files: `persistence.md`. Budgets by id:
`quality-and-budgets.md`; new numbers at the end.

## 1. Today, measured

| What exists | Where |
|---|---|
| Single instance by a plugin | VERIFIED `src-tauri/src/lib.rs:199` |
| Grants are seeded "before any command can run" | VERIFIED `lib.rs:297-309` |
| At quit, blocking work is drained for a bounded time | `lib.rs:718-731` (N29) |
| A helper program runs in its own process group, with stdin and stderr closed, a deadline and a byte cap; the group is killed at the deadline | VERIFIED at `abd83933b4` `src-tauri/src/child_process/command_output.rs:12-60` (unchanged: stdin and stderr closed); a Git run keeps stdin closed but pipes both streams under a 64 MiB cap: `git/runner.rs:166-248`, `crates/hardened-git/src/runner.rs:179-188,217-293` |
| Git runs with a hardened, rebuilt environment | VERIFIED `crates/hardened-git/src/environment.rs:9-49,85-107` |
| An agent program and the tool server start from a cleared environment | VERIFIED `acp/launch/runtime_environment.rs:127-142`; `vault_agent_tools.rs:216-224` |
| A hosted agent is ended by TERM to its group, a wait of 1 s, then KILL, at every caller: the person's stop, quit and a failed start | VERIFIED `acp/session/agent_process.rs:59,114-127`; callers `acp/session.rs:482`, `:819`, `:833-835`. Section 7 keeps the KILL only where no person can act |
| On Windows a tree is ended with `taskkill /T /F`, with no job object | `agent_process.rs:130-141` |

Not held today (MEASURED at `7cfd84fb46`, lower bounds): `Command::new` at 30 sites in the app crate
and 3 in other crates, against 5 `env_clear` and 9 process-group calls; 13 unbounded
`.output()` or `wait_with_output()`; 4 scratch paths built by hand. No `sh -c` exists in
production code.

## 2. Start order

**R-LIFE-1. The app starts in nine stages, each depending only on earlier ones.**

| # | Stage | If it fails |
|---|---|---|
| 0 | the panic hook, then the log sink | the app still starts; `panic.log` is written by the hook alone |
| 1 | the single-instance check | a second start hands its arguments to the first and exits 0. It has touched no file |
| 2 | app data paths; the scratch folder of earlier starts is removed (`persistence.md` R-PERS-9); the act log is opened and locked (Q43) | no lock or no log: the app starts, and every act is refused with `cannot-record` |
| 3 | consent: grants, allowances, switches, each checked | a damaged consent file means nothing is granted, and the person is told |
| 4 | the clock port; `actor-kit`: the restart guard, the blocking pool, the hub | a defect: the app shows one screen with "Copy details" and stops |
| 5 | the door reads the act log once and makes its receipts (`crash-table.md`); the catalogue is registered and checked | a catalogue that fails its checks is a defect, found by tests before release |
| 6 | fact owners start, each fact `Unknown(NotReadYet)`; no lane is paced yet. **The window can paint** | an owner that fails is restarted by the guard (Q11) |
| 7 | the turn engine; keepers are found and proved in parallel, each with a deadline | a keeper that cannot be proved is listed as a leftover, never signalled |
| 8 | standing work: each supervisor reads its counters and folds its ledger | a run the files do not explain pauses (`crash-table.md` 4) |
| 9 | the dispatcher opens admission | |

- Before stage 9 an ask is answered `starting` (failure class `not-now`), which the page's link
  helper repeats. No ask is queued inside Rust.
- Stages 7 and 8 never delay the first paint. A fact they feed is unknown until they finish.

```rust
// composition: the order is the code's order, and each stage takes what the earlier ones made
let files   = stage2_files(&paths)?;            // returns Degraded(cannot-record) rather than failing
let consent = stage3_consent(&files);
let kit     = stage4_kit(clock);
let door    = stage5_door(&kit, &files.act_log, catalogue());
let owners  = stage6_owners(&kit, &consent);
```

*Why.* (a) Start everything at once and let each part wait for what it needs: the order then
depends on timing, and a part can read consent before it is checked. (b) A dependency container
that resolves the order at run time: the order is no longer readable in one place. (c) Chosen: one
function whose lines are the order (systems S19: a restart guard starts its children in a stated order
and stops them in reverse).
*Held by.* The type: each stage's constructor takes the earlier stages' values, so a wrong order
does not compile. A test starts the app with each stage made to fail and compares the result with
the table.

## 3. Shutdown order

**R-LIFE-2. Shutdown is the start order backwards, with a bound on every stage.**

| # | Stage | Bound | What is left for the next start |
|---|---|---|---|
| 1 | admission closes; an ask is answered `app-closing`; the page is told once | | |
| 2 | supervisors stop starting steps and write their ledger lines | N29's time | a reserved step with no line: `crash-table.md` |
| 3 | turns. Before keepers: agents are ended after the person is asked. With keepers: checkpoints are written and links detach | Q22 per agent | an agent still alive is a leftover, offered at start |
| 4 | acts in flight are drained | N29 (3 s) | an act still open is `Unsettled(Restarted)` |
| 5 | lanes are cancelled by the root token; Atlas's own helper programs are ended by group | lc-2 | none: helpers are killed |
| 6 | the act log's writer writes what it holds, flushes once and releases the lock | | |
| 7 | sockets close; the turn sockets' files are removed | | a socket file left by a crash is removed at start, after a connect to it is refused |

**What happens to work in flight.**

| In flight | At stage 1 | When its bound passes |
|---|---|---|
| a query, a fetch | answered if it returns before stage 5; else `app-closing` | cancelled; it changed nothing |
| an act before its log step | refused `app-closing`; nothing happened; no receipt | |
| an act after its log step | runs on; the door's task is not cancelled | found `Unsettled(Restarted)` at start, then settled by its observe function |
| a turn | stage 3 | interrupted; resumed or shown by the engine's rules |
| a run | stage 2 | resumed from the counters and the ledger |
| a lane's read | finishes or is cancelled | its helper program is killed with its group |
| a blocking job | drained | abandoned; it holds no lock another part needs (`errors.md` R-ERR-8) |
| a stream | ends with the page | the page attaches again at the next start |

*Why bounds.* A quit that waits for ever on one stuck program is a quit the person forces, which
runs no stage at all (systems S19: children are stopped with a timeout; systems S15: a stop must
not queue behind the work it stops).

## 4. Cleanup happens at start

**R-LIFE-3. Everything a crash can leave is handled by the next start. No correctness rests on exit
code having run.**

| Left by a crash | Handled at stage | How |
|---|---|---|
| scratch files | 2 | the folders of earlier starts are removed |
| temporaries beside a vault file | when the vault opens | the sweep by exact name shapes (`persistence.md` R-PERS-5) |
| an open act | 5 | a receipt `Unsettled(Restarted)`, then the observe function |
| a socket file with no listener | 7 | a connect is refused, then the file is removed |
| a hosted agent or a keeper still alive | 7 | found from the kernel and proved; offered to the person, never signalled without an act |
| a helper program of Atlas still alive | 6 | none should be: they die with their group. One found by process key and start time is ended as Atlas's own |
| a worktree or branch of a run or a fix | 8, and the leftovers list | offered; removed only by an act |
| a lock | | held by the kernel for the process, so it is already released |

*Why.* (a) Cleanup in `Drop` and exit handlers: none runs on a crash, a forced quit or a power cut,
and 73 release tags in 30 days (M9) make restarts routine. (b) A watchdog process that cleans up:
one more program to keep alive and to trust. (c) Chosen: the start does it, where it always runs.
*Held by.* One suite: for each row, a test plants the leftover, starts the app, and checks the
result. A new kind of file on `app-files.toml` with no row in this suite fails.

## 5. Single instance

**R-LIFE-4. One app process per channel; one keeper per hosted agent; any number of tool servers.**

| Program | Rule | Held by |
|---|---|---|
| the app | one per channel (release, development and the verify harness are separate channels with separate app data) | the plugin, and the act log's lock as the second guard (Q43) |
| a keeper | one per hosted agent | its lock file, held for its life, never deleted (`persistence.md` R-PERS-6) |
| a tool server | many; they share nothing in memory | each vault write names the version it read (`persistence.md` R-PERS-3) |
| a second start of the app | hands over its arguments and exits before stage 2 | a test: the second start changes no file |

## 6. Starting a program

**R-LIFE-5. Every program is started through the process port, which takes a whole description.**

```rust
let run = process.run(Start {
    program: Program::Git,                    // a closed list; the port resolves it to an absolute path
    args: &["status", "--porcelain=v2"],      // a list, never one string
    dir: Dir::Repository(repo),               // stated; never inherited
    env: Env::HardenedGit,                    // a closed list of policies; never the parent's
    stdin: Stdin::Closed,
    stdout: Capture::UpTo(Bytes::kib(256)),   // every pipe has a cap
    stderr: Capture::OneLine,                 // becomes outside text, at most 512 bytes
    deadline: within(GIT_READ),               // no default
    end: End::KillGroup,                      // what happens at the deadline
}).await?;
```

| Rule | Detail | Why |
|---|---|---|
| **No shell** | the program is executed directly; arguments are a list. A value from the person or from a file is one argument, never part of a command line | a shell turns a branch name into code |
| **An absolute path** | the port resolves a name on a stated search path, never the inherited `PATH` and never the current folder; it checks the file is a regular executable and remembers the answer until the file changes. A bare name reaching `Command::new` is refused | a program named `git` in a repository's folder must not run |
| **A stated environment** | `Env` is closed: `HardenedGit` (today's removed and forced variables), `AgentProgram` (cleared, then the sanitized list, then `PATH` last), `ToolServer` (cleared, then its own list), `Probe` (cleared, locale `C`). There is no "inherit" | a secret in the app's environment must not reach a program; a variable must not redirect Git |
| **A stated folder** | a repository, a worktree, a grant, or the scratch folder; never the app's own folder | today's `run_from_temp_dir` made general |
| **Its own process group** | every program started is the leader of a new group (a job object on Windows, lc-4) | ending it ends what it started, and a signal to Atlas does not reach it by accident |
| **A cap on every pipe** | stdout is captured up to a declared number of bytes; past it the read stops and the program is ended as at its deadline. stderr is one line or closed. A pipe nobody reads is closed, not left open | an unread pipe blocks the program for ever; an unbounded read is unbounded memory |
| **A deadline** | declared per call; a call without one does not compile | Q5 |
| **The process key first** | the port hands the started program's process key to its caller before any wait | an act that starts a program can name its carrier at a crash (`crash-table.md` step 6) |

*Why one port.* (a) A helper function people may or may not use: 30 `Command::new` sites exist
because that is what a helper allows. (b) A wrapper type around `Command` with setters: a forgotten
setter is a silent default. (c) Chosen: one struct with no defaults for the fields that matter, so
forgetting is a compile error.
*Held by.* Clippy `disallowed-types` for `std::process::Command` and `tokio::process::Command`
outside the port's crate, the mechanism `clippy.toml` already uses for the agent turn ("start
programs through the process port: see lifecycle.md R-LIFE-5"). A ratchet counts today's sites.

## 7. Ending a program

**R-LIFE-6. How a program is ended depends on whose it is.**

| Whose | At its deadline or when asked | Never |
|---|---|---|
| **Atlas's own read-only helper** (a Git read, a probe, a list call) | KILL to its group, at once. It holds nothing worth saving | |
| **Atlas's own program with an effect** (a Git write) | TERM to its group, wait lc-3 (2 s), then KILL. The act is `Unsettled` until its observe function has read the result | a silent retry |
| **A hosted agent Atlas started** | TERM to its group, wait Q22. Then, for the person's End (`agent_end`) or a failed conversation actor: the receipt is `Unsettled(TimedOut)` with how many programs ended and how many still run, and a second act, `agent_kill` (class Process), is offered, whose offer names them and says unsaved work in them is lost. At quit with no keeper, or after a start that failed before anyone saw the conversation: KILL to the group, logged as a step line first, and at the next start one card says which agent was ended at once. With a keeper (S21) quit ends nothing | a KILL the person did not press while a person can still press one |
| **A program Atlas did not start** | TERM to that one process, by process key, after the act's verify step | a signal to a group; a KILL; a bare process id |

- A signal is sent only to a process key (process id and start time), checked immediately before
  the signal, so a reused process id is never signalled.
- A process that has exited and not yet been collected counts as ended.
- A program is always waited for after it is ended, so none is left uncollected.

*Why not one rule.* KILL for everything loses an agent's unsaved work and a Git write's lock file.
TERM for everything lets one hung probe hold a lane for ever. The relationship decides what is at
stake.
*Held by.* The type: `End` is a closed enum chosen in `Start`, and the function that signals takes
a `ProcessKey`, never an integer. Clippy `disallowed-methods` for `libc::kill`, `killpg` and
`Child::kill` outside the port. The test of each row uses a scripted program that ignores TERM.

## 8. Across the joints

| Joint | How these rules cross it |
|---|---|
| the page | sees stages only as `starting` and `app-closing`, two codes of the failure class `not-now`; it holds no start logic |
| a run, an agent | the same two codes, with the same retry rule |
| the door | an act that starts a program gets its process key from the port before it waits |
| a fact owner | a lane's read is one `Start` with `End::KillGroup`; a timed-out read is a gap `TimedOut`, not a failure the page sees |
| a keeper | started through the same port with `Env::AgentProgram`; it is the only program that outlives the app on purpose |
| tests | the port has one scripted double: programs that exit, hang, ignore TERM, or write past a cap |

## 9. Rules

| Id | Rule | Why | Mechanism | Failure message | State |
|---|---|---|---|---|---|
| R-LIFE-1 | The app starts in nine stages; each takes what earlier stages made | lifecycle.md 2 | type (stage constructors), suite (a failed stage gives the table's result) | "stage N needs stage M's value: pass it, do not look it up" | planned: S05 |
| R-LIFE-2 | Shutdown is the start order backwards, each stage bounded | lifecycle.md 3 | suite (a stuck part at each stage; quit still ends within the sum of bounds) | "this stage has no bound: give it one from quality-and-budgets.md" | enforced for the blocking drain (`lib.rs:718-731`); planned for the rest: S05 |
| R-LIFE-3 | Everything a crash can leave is handled at the next start | lifecycle.md 4 | suite (one planted leftover per row), generated-and-compared against `app-files.toml` | "this file kind has no row in the start-cleanup suite: add one" | planned: S04, S10 |
| R-LIFE-4 | One app per channel, one keeper per hosted agent; a second start changes no file | lifecycle.md 5 | suite | "a second start wrote a file: do the check before stage 2" | enforced for the app (`lib.rs:199`); planned for keepers: S20 |
| R-LIFE-5 | Every program starts through the process port: no shell, an absolute path, a stated environment and folder, its own group, a cap on every pipe, a deadline | lifecycle.md 6 | lint (`disallowed-types`), type (`Start` has no defaults) | "start programs through the process port: see lifecycle.md R-LIFE-5" | ratcheted: lc-1 |
| R-LIFE-6 | A program is ended by whose it is; a signal goes only to a process key | lifecycle.md 7 | type (`End`, `ProcessKey`), lint (`disallowed-methods`), suite (a program that ignores TERM) | "signal a ProcessKey through the port: a bare process id may be another program" | planned: S03, S05 |
| R-LIFE-7 | Before admission opens an ask is `starting`; after it closes, `app-closing`; nothing is queued in Rust | lifecycle.md 2, 3 | suite (the dispatcher's suite) | "answer starting or app-closing: do not hold the ask" | planned: S04 |
| R-LIFE-8 | A hosted agent is never force-ended while a person can still act | lifecycle.md 7 | the engine suite's TERM-ignoring child at each of the five moments of section 7 | "[R-LIFE-8] `agent_end` sent KILL after Q22 with a person present: answer `Unsettled` and offer `agent_kill`" | planned: S16 |

## 10. Numbers this file needs

| Provisional id | What | Value today or proposed | Kind |
|---|---|---|---|
| lc-1 | `Command::new` outside the process port: app crate, other crates | 30, 3 (lower bounds; N11 counts 50 with tests) | ratchet, to 0 |
| lc-2 | time for Atlas's helper programs to be gone at shutdown | 1 s (*proposed*) | budget |
| lc-3 | wait between TERM and KILL for Atlas's own program with an effect | 2 s (*proposed*, equal to Q22) | budget |
| lc-4 | Windows: a job object per started program in place of `taskkill /T /F` | not built | planned |
| lc-5 | unbounded `.output()` and `wait_with_output()` in the app crate | 13 (lower bound) | ratchet, to 0 |
| lc-6 | the hosted agent's end: code waits 1 s then kills; the core spec and Q22 say 2 s and no automatic KILL | the code changes to the spec | planned: S03 |
