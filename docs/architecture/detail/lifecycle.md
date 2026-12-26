---
title: "Lifecycle: start, shutdown, cleanup and starting programs"
doc_type: architecture
status: current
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

## 1. Before the refactor, measured on 2026-12-21

| What exists | Where |
|---|---|
| Single instance by a plugin | VERIFIED `src-tauri/src/lib.rs:205` |
| Grants are seeded "before any command can run" | VERIFIED `lib.rs:303-316` |
| At quit, acts and blocking work are drained until one deadline | `shut_down` in `lib.rs`, `app_shell/act_door.rs` (N29) |
| A helper program runs in its own process group, with stdin and stderr closed, a deadline and a byte cap; the group is killed at the deadline | VERIFIED at `abd83933b4` `src-tauri/src/child_process/command_output.rs:12-60` (unchanged: stdin and stderr closed); a Git run keeps stdin closed but pipes both streams under a 64 MiB cap: `git/runner.rs:166-248`, `crates/hardened-git/src/runner.rs:179-188,217-293` |
| Git runs with a hardened, rebuilt environment | VERIFIED `crates/hardened-git/src/environment.rs:9-49,85-107` |
| An agent program and the tool server start from a cleared environment | VERIFIED `acp/launch/runtime_environment.rs:127-142`; `vault-agent/src/vault_agent_tools.rs:276-284` |
| A hosted agent is ended by TERM to its group, a wait of 1 s, then KILL, at every caller: the person's stop, quit and a failed start | VERIFIED `agent-setup/src/agent_process.rs`, `end_tree` and `GRACEFUL_EXIT_WAIT`; callers `acp/session.rs:518`, `:849`, `:863-865`. Still so; section 7 keeps the KILL only where no person can act (S17) |
| On Windows a tree was ended with `taskkill /T /F`, with no job object | since S27 with one, `crates/machine-calls/src/job.rs` |

Not held then (MEASURED at `7cfd84fb46`, lower bounds): `Command::new` at 30 sites in the app crate
and 3 in other crates, against 5 `env_clear` and 9 process-group calls; 4 scratch paths built by
hand. No `sh -c` exists in production code. The unbounded `.output()` and `wait_with_output()`
counted then are gone, and `src-tauri/clippy.toml` refuses a new one (lc-5).

## 2. Start order

**R-LIFE-1. The app starts in nine stages, each depending only on earlier ones.** This is the target. Today the
start is the order of the calls in `src-tauri/src/lib.rs`: the panic hook and the log, the single-instance
check, the grants, the door with its log, then the window. The owners, the engine, keepers and standing work
of stages 4 and 6 to 8 join it with their slices.

| # | Stage | If it fails |
|---|---|---|
| 0 | the panic hook, then the log sink | the app still starts; `panic.log` is written by the hook alone |
| 1 | the single-instance check | a second start hands its arguments to the first and exits 0. It has touched no file |
| 2 | app data paths; the act log is opened and locked (Q43) | no lock or no log: the app starts, and every act is refused with `cannot-record` |
| 3 | consent: grants, allowances, switches, each checked | a damaged consent file means nothing is granted, and the person is told |
| 4 | the clock port; `actor-kit`: the restart guard, the blocking pool, the hub | a defect: the app shows one screen with "Copy details" and stops |
| 5 | the door reads the act log once and makes its receipts (`crash-table.md`); the catalogue is registered and checked | a catalogue that fails its checks is a defect, found by tests before release |
| 6 | fact owners start, each fact `Unknown(NotReadYet)`; no lane is paced yet. **The window can paint** | an owner that fails is restarted by the guard (Q11) |
| 7 | the turn engine; keepers are found and proved in parallel, each with a deadline | a keeper that cannot be proved is listed as a leftover, never signalled |
| 8 | standing work: each supervisor reads its counters and folds its ledger | a run the files do not explain pauses (`crash-table.md` 4) |
| 9 | the dispatcher opens admission | |

- **R-LIFE-7. Before admission opens an ask is answered `starting`, and after it closes
  `app-closing`; no ask is queued inside Rust.** `starting` has the failure class `not-now`, which
  the page's link helper repeats. *Held by.* The dispatcher's suite.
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
*Held by.* Review: a type for each stage was not built, and nothing has started in a wrong order.

## 3. Shutdown order

**R-LIFE-2. Shutdown is the start order backwards, with a bound on every stage.** Built are the closing of the
door, the end of agents, and the drain of acts and saves until one moment; the rest comes with S16.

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
| an act after its log step | runs on; the door's task is not cancelled | found `Unsettled(Restarted)` at start, then settled by its `settled` |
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
code having run.** The rows for keepers and runs come with them; an open act is told in Needs you.

| Left by a crash | Handled at stage | How |
|---|---|---|
| scratch files | when their owner runs again | their owner removes them |
| temporaries beside a vault file | when the vault opens | the sweep by exact name shapes (`persistence.md` R-PERS-5) |
| an open act | 5 | a receipt `Unsettled(Restarted)`, then its `settled` |
| a socket file with no listener | 7 | a connect is refused, then the file is removed |
| a hosted agent or a keeper still alive | 7 | found from the kernel and proved; offered to the person, never signalled without an act |
| a helper program of Atlas still alive | 6 | none should be: they die with their group. One found by process key and start time is ended as Atlas's own |
| a worktree or branch of a run or a fix | 8, and the leftovers list | offered; removed only by an act |
| a lock | | held by the kernel for the process, so it is already released |

*Why.* (a) Cleanup in `Drop` and exit handlers: none runs on a crash, a forced quit or a power cut,
and 73 release tags in 30 days (M9) make restarts routine. (b) A watchdog process that cleans up:
one more program to keep alive and to trust. (c) Chosen: the start does it, where it always runs.
*Held by.* Review: each owner tests its own leftover, and no suite runs over all of them.

## 5. Single instance

**R-LIFE-4. One app process per channel; one keeper per hosted agent; any number of tool servers.**

| Program | Rule | Held by |
|---|---|---|
| the app | one per channel (release, development and the verify harness are separate channels with separate app data) | the plugin, and the act log's lock as the second guard (Q43) |
| a keeper | one per hosted agent | its lock file, held for its life, never deleted (`persistence.md` R-PERS-6) |
| a tool server | many; they share nothing in memory | each vault write names the version it read (`persistence.md` R-PERS-3) |
| a second start of the app | hands over its arguments and exits before stage 2 | a test: the second start changes no file |

## 6. Starting a program

**R-LIFE-5. Every program is started through the process port, which takes a whole description.** Every crate but
the app is held to it; the app crate still starts programs of its own, by the runners of `child_process/` and
`git/`, and the `Start` below is the target.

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
programs through the process port: see lifecycle.md R-LIFE-5"). The family lint file holds it for every crate but
the app, where a new start of a program is held by review.

## 7. Ending a program

**R-LIFE-6. How a program is ended depends on whose it is.** Built is that a signal names a process key. A hosted
agent is ended in one of three ways (`End`, `acp/session/held_program.rs`). `agent_end` asks, and answers unknown for
one that runs on after Q22; pressed a second time with `at-once` it ends the group, and that is refused unless the
first was in vain. Where nobody can press End any more, KILL follows TERM after one second: a closed window, a
conversation that failed or did not open, a turn whose Stop went unanswered, and quit, where every agent is asked
first and all share that second. Where a person pressed, the page presses the second offer by itself when the first
answers unknown: who pressed End, or sent a request to an agent that is ending, wants it ended. An End that waited
for a start answers `target-changed`, and is offered once more, for the agent that start gave. An end that nobody
pressed (an idle chat, a screen that went, an agent an earlier page left) is asked once and never forced from the page.
From the first request on the conversation is marked as ending. It is held until its
program is gone, so the person's settings still reach it, but it takes no new turn, no allow without a person and no
page that was loaded again; when its page goes, it ends for good. A conversation says that it has no program from the
moment one is to end, so a start waits until that one is seen gone, and is refused with `agent-still-runs` where
nobody can tell. A child that an agent leaves behind as it exits on
the first request is not ended by force either, until the second or until nobody can press End. The conversations the
page itself holds keep the one second.

*A page that crashes.* What a page was ending is ended for good when that page starts to load again (`on_page_load`,
`page_gone`), when its window closes or when Atlas quits. The crash itself is heard on macOS only: there Tauri's
runtime loads the page again by itself, which comes to the same place. A handler of our own
(`on_web_content_process_terminate`) would take that reload away. On Windows and Linux neither Tauri 2.13.1 nor wry
0.58.2 tells of it, so an agent that ignores TERM is held there, with no new request, until one of the three. This is
read in their source and was not tried with a crashed page.

| Whose | At its deadline or when asked | Never |
|---|---|---|
| **Atlas's own read-only helper** (a Git read, a probe, a list call) | KILL to its group, at once. It holds nothing worth saving | |
| **Atlas's own program with an effect** (a Git write) | TERM to its group, wait lc-3 (2 s), then KILL. The act is `Unsettled` until its `settled` has read the result | a silent retry |
| **A hosted agent Atlas started** | TERM to its group, wait Q22. Then, for the person's End (`agent_end`): the receipt is `Unsettled(TimedOut)` with how many programs ended and how many still run, and `agent_end` is offered again: its second offer, made because the first settled `Unsettled(TimedOut)`, ends the group at once, names the programs still running and says unsaved work in them is lost. It is one act with two offers. At quit with no keeper, or after a start that failed before anyone saw the conversation: KILL to the group, logged as a step line first, and at the next start one card says which agent was ended at once. With a keeper (S21) quit ends nothing | a KILL the person did not press while a person can still press one |
| **A program Atlas did not start** | TERM to that one process, by process key, after the act's verify step | a signal to a group; a KILL; a bare process id |

**R-LIFE-8. A hosted agent is never force-ended while a person can still act.** At each of the
moments of the table above, KILL follows TERM only where no person can still press End.
*Held by.* The engine suite's TERM-ignoring child, at each of those moments.


- A signal is sent only to a process key (process id and start time), checked immediately before
  the signal, so a reused process id is never signalled.
- A process that has exited and not yet been collected counts as ended.
- A program is always waited for after it is ended, so none is left uncollected.

*Why not one rule.* KILL for everything loses an agent's unsaved work and a Git write's lock file.
TERM for everything lets one hung probe hold a lane for ever. The relationship decides what is at
stake.
*Held by.* The type: `End` is a closed enum chosen in `Start`, and the function that signals takes
a `ProcessKey`, never an integer, or the uncollected `Child`, whose number is its own until it is
waited for. Clippy `disallowed-methods` for `libc::kill` and `killpg` and `rustix`'s own outside
`machine-calls`, and `source-rules/tests/structure_rules.rs` for the code of every system. `Child::kill`
stays allowed: the standard library sends nothing once the child is collected. The test of each row, with a scripted program that ignores TERM, comes with S17.

## 8. Across the joints

| Joint | How these rules cross it |
|---|---|
| the page | sees stages only as `starting` and `app-closing`, the codes of a call that may be made again soon (`not-now`) and of one that only a new start of Atlas helps (`outside`); it holds no start logic |
| a run, an agent | the same two codes, with the same retry rule |
| the door | an act that starts a program gets its process key from the port before it waits |
| a fact owner | a lane's read is one `Start` with `End::KillGroup`; a timed-out read is a gap `TimedOut`, not a failure the page sees |
| a keeper | started through the same port with `Env::AgentProgram`; it is the only program that outlives the app on purpose |
| tests | the port has one scripted double: programs that exit, hang, ignore TERM, or write past a cap |

## 9. Numbers

This file's numbers (`lc-1` to `lc-6`) are in [quality-and-budgets.md](../quality-and-budgets.md), section 8, with the package's other numbers.
