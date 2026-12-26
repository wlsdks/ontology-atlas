---
title: "Migration: the planned order, slice by slice, each shippable alone"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Migration: the planned order, slice by slice, each shippable alone

**In one minute.** This is the plan the refactor follows, slice by slice. Each slice ships by itself, keeps every feature, can be rolled back by reverting
its merge, names the paths it owns and what it deletes, says what happens on Linux and Windows, and
has an acceptance test that fails on today's code and passes after. Six are small fixes of defects
found in today's code and need no new structure (S01 to S03, S25 to S27). The rest build the structure in the order its parts are first needed: the
catalogue, the facts, the door, the engine, resumable runs, the keeper, bots. The control tower's
own product slices ride on them. Words: [glossary.md](glossary.md). Numbers:
[quality-and-budgets.md](quality-and-budgets.md).

## 0. Where this starts

The paths and line numbers of this file, and of every file in this package, were read at `main`
`06a843d95d` on 2026-12-22, before the first slice, unless one names another commit; the code has moved since.
There the branch `integration/deps-and-idioms-2026-12-21` landed (#4879), with
`chore/rust-latest-idioms` and `chore/dead-code` in it, and with it the fix #4883 (`7b27888588`). #4879's
last commits also changed `src/views/change-briefing/model/use-period-narrative.ts` and the
`source-rules` boundary test (`src-tauri/crates/source-rules/tests/family_boundary.rs`); no
slice's claim depends on either. What the base brings for this plan:

| It brings | So this plan |
|---|---|
| Rust 1.100.1 and edition 2024 in every crate; Clippy `pedantic` with `use_self`, `redundant_clone` and `or_fun_call` in the workspace lints | the service lint file of S05c adds only what the workspace lints lack ([concurrency.md](concurrency.md), section 4); no slice re-enables a pedantic lint |
| 560 `expect` attributes with reasons (393 on items, 167 on modules) and 93 `allow` (29 on items, 64 on modules) | R-LINT-2's count starts from 93; an `#[expect]` is the visible opt-out, and S05e teaches `weakened-checks.mjs` to see it (R-CHECK-4) |
| about 120 signatures that borrow what they only read | the moved families keep them; no slice turns a borrow back into an owned value |
| the rule "write no comment by default" in `.claude/rules/architecture.md` | R-DOC-1 is withdrawn; R-DOC-2 binds only fields an agent reads |
| dead page code removed (folder reads no folder reached, unused summaries) | no slice owns a path that branch deleted |
| #4883: an API runner turn takes Ask before every write at its next write (`src/widgets/vault-agent-panel/model/use-vault-agent.ts`) | S16 keeps that behaviour in the engine and its test keeps it fixed |

Every owned path below existed at that commit, except the ones a slice creates, which are marked new. A slice reads its owned paths again before it starts,
and its pull request names any that moved since.

## 1. Rules every slice follows

1. **Ships alone.** After the slice merges, `main` is releasable. Nothing waits for a later slice
   to be correct.
2. **Keeps every feature.** A port from TypeScript to Rust reproduces behaviour recorded as goldens
   first. No feature is retired to make a slice smaller.
3. **Old and new side by side, then the old is deleted in the same slice or the next named one.**
   Old command names keep answering until their last caller has moved; then the code is removed, not
   left (no dead code). A command the catalogue answers is already unreachable, so the command, its
   wrapper and its line on the handler list go in the commit that adds its operation. Where behaviour could differ, a switch chooses, and the slice that removes
   the switch is named.
4. **Rollback is a revert.** No slice changes the format of a file a person owns. New files (the act
   log, the ledger's new line kinds) are additive and carry a format number from their first day.
5. **A test that fails today.** Each acceptance test is written first and seen to fail, as
   `/gate-probe` requires for a new gate.
6. **A crate is created by its first user.** No slice creates an empty crate.
7. **One-way changes carry their record** ([decisions.md](decisions.md)) in the same pull request.
8. **Every operating system.** A slice's "Fails today" test runs on the macOS, Linux and Windows CI
   runners, or the slice's "On Linux, Windows" row names the system where it does not apply and the
   sentence the person sees there ([layers.md](layers.md), section 8; R-STATE-6).
9. **It deletes what it replaces.** Each slice's "Deletes" row names the code that leaves in the
   same pull request; "nothing" is written when nothing does.
10. **Today's description moves with the code.** A slice updates the sections of
    `docs/ARCHITECTURE.md` that describe what it changed, in the same pull request, so that file
    keeps saying what runs today.
11. **It lands within a day of being ready.** Other work changes the same files every day. A slice
    that takes longer lands in parts. Slices that stand on each other and are ready the same day share
    one pull request, at most four.
12. **A family is finished before the next begins.** Its old commands and its edges reach zero, so
    two ways to do one thing never stand side by side for longer than one family.
13. **A new check follows a real fault.** A lint or the compiler is asked first. A rule that only
    reads source is added when a fault has got past them.

Sizes are estimates, not measured (assumption A9): S is days, M is one to two weeks, L is longer
and is already split as far as it can ship.

## 2. The order

```
 first ─► S01 S03 S25 S26, then S02 S27   small fixes; S02 and S27 need S03
          │
          ▼
         S04 S28 S29          the catalogue and the dispatcher: everything after stands on it
          │
     ┌────┴───────────────┬───────────────────────┐
     ▼                    ▼                       ▼
 S05 S31 S06 to S09    S10 S11 S12            S14 S15 S16 S17 S18
 facts, in this order  the door and acts      the turn engine
     │                    │ (S11 needs S05)       │ (S16 and S17
     │                    │                       │  need S10)
     └────────────┬───────┴───────────────────────┘
                  ▼
                 S19                  a round is paid for once (built)
                  │
          ┌───────┴────────┐
          ▼                ▼
       S20 S21          S22 S23
       the keeper       attempts resume from files; bots for people
```

S31 and S33 to S35 come before S06, and S36 and S37 after S10 (section 3, "The app crate, and small
features"). S06 stands alone; S07 and S08 are refused until a number reopens them (their entries), and
S09 does not wait for them. S22 and S23 wait for a person who would use
a bot, named with what they do today; the structure is complete without them.
S49 to S51 come first of what is left of the engine: one fold for every kind of agent, used by the chat of a task and
then by the protocol's chats. S42 to S48 then bring the conversations of every other screen to that fold: S42 first,
S43 beside S44, S45 beside S48, then S46 and S47. S52 moves the map's chat onto the person's own program, and S18 waits
for all of them.
S38 to S41 cut the app crate into its own crates and run beside every other track; each needs the one before it.

The three middle tracks can run in parallel after S04, by different people or agents, with the
cross-edges shown; every slice's own Needs row is the full list. Inside the facts track the order is fixed: S05 makes the first owner and its
lanes (its five parts are in section 3), S31 unties the app crate's modules, S06 stops the reads of a worktree nothing changed in, and S09 keeps what a failed read would lose. S07 and S08 wait for a number.
A fact is declared a query only once it has an owner and a signal, for the facts track in S08;
before that it is a fetch, so no query ever answers from an owner that does not exist yet (T8), and
no page asks one again on a timer to learn whether it has read anything. The keeper is not on the path to bots: a run is correct from S22, and S20 and S21
make the common case cheap.

### 2.1 How each slice stands

The one place that says so, and what `pnpm architecture:check` reads: a rule of
[detail/rulebook.md](detail/rulebook.md) that is planned for a slice called built, refused or dropped here
fails the check, unless the slice is built in part and the rule stands under what it still owes.
`pnpm architecture:check -- --list S16` prints the rules that wait for a slice. The pull request that lands
a slice moves it here.

| State | Slices | Rules still owed |
|---|---|---|
| built | S01, S02, S03, S04, S05 (S05a, S05b, S05c, S05d, S05e), S06, S09, S10, S11, S12, S14, S15, S16, S19, S25, S26, S27, S28 (S28a, S28b, S28c, S28d, S28e, S28f, S28g), S29, S30, S31, S33, S34, S35, S36, S37, S38, S39, S40, S41 | |
| built in part | S17, S49 (S49a built, S49b not) | S17: R-EVT-9, R-TURN-14, R-TURN-15, I6 |
| not started | S50, S51, S42, S43, S44, S45, S46, S47, S48, S52, S18 | |
| held | S17a, S20, S21, S22, S23 | S17a: R-SIZE-4, R-DOC-2, R-VAL-1, R-ERR-12, R-ERR-13, R-LIFE-2, R-PAGE-17, I14, T7, T9, T10 |
| refused | S07, S08 | |
| dropped | S13, S24, S32 | |

S15 is called built as it was cut: the parts of its entry that were not built, `turn-judge`, the actor of a
conversation and the bound on events, go with S16. *Held* waits for a number or a person that the slice's
entry names; *refused* and *dropped* say there what would bring them back.

## 3. The slices

### Small fixes

| | **S01. A Git read cannot hang, and one stuck read cannot silence the rest** |
|---|---|
| Does | `agents-at-work/src/git_read.rs` uses the runner with a deadline (Q5); the `READING` flag gets a guard that clears it on every exit path |
| Owns | `src-tauri/crates/agents-at-work/src/git_read.rs`, `activity.rs` |
| Keeps | every Running fact; a read past its deadline answers unknown, where today it never answers |
| Fails today | a test with a stand-in `git` that never exits: `git_read` must return within the deadline, and the next activity read must still answer. Today the first call does not return (`git_read.rs:23-28`) |
| Rollback | revert |
| Deletes | nothing: the reader keeps its file |
| On Linux, Windows | the same test on all three. On Windows the deadline already ends Git itself (`hardened-git/src/runner.rs:272-277`); a program Git started lives on until S27's job object, and the worktree reads "Atlas cannot tell the state of this worktree" meanwhile |
| Size | S |

| | **S02. An agent no screen can answer is ended, not left waiting** |
|---|---|
| Does | the page-load hook that already ends the API runner's turns also ends, by process key, that window's agent programs that wait on a request: at the reload when one is open, and later when such an agent asks and no window holds its conversation. An agent still working runs on, as today |
| Owns | `src-tauri/src/lib.rs` (the page-load hook), `acp/session.rs` (a window label per session), after S03 |
| Needs | S03, whose process key it ends by |
| Keeps | everything, an agent's work in progress included; today the page loses the conversation on reload and an agent that asks runs on, unanswered, until quit |
| Fails today | a test that starts two scripted agents for a window, one waiting on a request and one working, and reloads: the waiting one is ended, the working one runs on and is ended when it next asks. Today both are left (`lib.rs:282-303`) |
| Rollback | revert |
| Later | S16 makes the conversation survive the reload for the protocol runner, so its card can be answered again |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S03. No process is signalled by its number alone; a worktree can hold more than one agent** |
|---|---|
| Does | `signal_process` takes a process key and verifies the start time before the signal; the session registry holds a process key per session instead of one process id per worktree |
| Owns | `src-tauri/src/child_process/signal.rs` and its callers, which include `work-screen/src/work_status.rs`, two test files and three page files (the process id reaches `src/views/work-status/model/running-board.ts`); `work-screen/src/work_status/worktrees.rs` (`attach_acp_sessions`); `src-tauri/src/acp/session.rs`, then S02 |
| Keeps | every stop and every row |
| Fails today | a test that asks to signal a key whose start time differs from the live process: refused. Today the function takes a bare `u32` (`signal.rs:20-22`) and signals. A fixture with two conversations in one worktree shows two; today the second overwrites the first (`worktrees.rs:498-507`) |
| Rollback | revert |
| Deletes | the bare-number `signal_process` (`child_process/signal.rs:20-22`) and the one-process-id-per-worktree map |
| On Linux, Windows | Linux: the key's start time uses the tick rate from `sysconf(_SC_CLK_TCK)`, not 100; signalling goes through a `pidfd`. Windows: the key from `GetProcessTimes` and the end through the same handle. The failing test runs on all three |
| Size | S |

| | **S25. A newer file is never overwritten or deleted, and two builds keep their own derived files** |
|---|---|
| Does | each file of [detail/persistence.md](detail/persistence.md) 2.1's "Today" table gets its kind's behaviour: a record of a larger format number is read as "written by a newer Atlas" and left as it is; a derived file lives under a folder named by its format number, pruned after Q53; a log line of a larger number is kept and counted by its Rust reader, and the page shows the count; the two vault logs the page still parses itself get this in S28, which moves their readers behind Rust, so no TypeScript is added here. The harness settings' default for the feature becomes off (R-CFG-3). Adds the older-build suite T22 |
| Owns | `src-tauri/crates/agent-harness/src/harness_improve/runtime/store.rs`; `src-tauri/crates/document-recheck/src/recheck.rs`; `src-tauri/crates/agent-undo/src/undo_store.rs`; `src-tauri/crates/granted-vault/src/last_place.rs`; `src-tauri/crates/project-meaning/src/meaning_receipt.rs`; `src-tauri/crates/project-source/src/source_bindings.rs`; `src-tauri/crates/vault-index/src/lifecycle.rs`, `location.rs`. T22 names its files itself until S04's `app-files.toml` exists; S04 then keys it on that list |
| Keeps | every file's current format; a file this build wrote reads as before |
| Fails today | T22 over the committed files of format +1: (1) the harness settings file is rewritten with a new salt (`agent-harness/src/harness_improve/runtime/store.rs:186-203`); (2) a recheck journal that does not parse is deleted (`document-recheck/src/recheck.rs:802-807`); (3) a newer undo record's copies are swept (`agent-undo/src/undo_store.rs:926-941,996-1004`); (4) a newer `last-places.json` is replaced from an empty read (`granted-vault/src/last_place.rs:183-206`); (5) `repair` of a newer `project-sources.json` drops every binding (`source_bindings.rs:253-258`); (6) a second build's index discards the first's (`vault-index/src/lifecycle.rs:412-414`). Each fails today and passes after; and, as the harness settings file is the first settings file this plan touches, a default that sends or starts is off, a newer build's keys are kept on rewrite, and a higher format number reads defaults and writes nothing (R-CFG-3, R-CFG-6, R-CFG-7) |
| Rollback | revert; no file changes format |
| Deletes | the code paths that delete or overwrite a file they could not read |
| On Linux, Windows | the same on all three; the suite runs on each runner |
| Size | M |

| | **S26. Running says what it cannot see on Windows** |
|---|---|
| Does | defines the reason `Unknown(NoSource)` in `work_status` (S04 later moves the type into `atlas-contract` unchanged); the agent-process reader returns it on a system it has no source for, in place of an empty list, and Running says once "Atlas does not read running programs on Windows" (R-STATE-6) |
| Owns | `src-tauri/crates/agents-at-work/src/agent_processes.rs`, `load.rs`, `mod.rs`, `fingerprint.rs`; the Running page files that draw an unknown reason, and its sentence |
| Keeps | every row on macOS and Linux |
| Fails today | on the Windows runner, the read answers an empty list (`agents-at-work/src/agent_processes.rs:541-545`), which the page draws as "no agents". After: the reply is unknown with its reason |
| Rollback | revert |
| Deletes | the empty-list fallback |
| On Linux, Windows | this slice is the Windows row; on Linux the same rule applies to load (`computer-load/src/load.rs:401-404`), which answers `None` today and `Unknown(NoSource)` after |
| Size | S |

| | **S27. On Windows a timeout ends what it started, and a vault write is checked on its handle** |
|---|---|
| Does | a start on Windows puts every started program in its own job object, closed to end it, built in `src-tauri/src/child_process/job.rs` (new; S05b moves it into `machine-calls`); the Git runner and the agent start both use it. The confined vault write on Windows opens the file with reparse points refused, checks the open handle's final path inside the granted folder, and writes through that handle ([layers.md](layers.md), section 8) |
| Owns | `src-tauri/crates/git-calls/src/runner.rs`; `src-tauri/crates/hardened-git`; `src-tauri/src/acp/session.rs` (the spawn, `session.rs:448-455`) and `acp/session/agent_process.rs`; `src-tauri/src/child_process/`; `src-tauri/crates/granted-vault/src/write.rs` |
| Needs | S03, which owns `child_process/signal.rs` and `agent_process.rs` first |
| Keeps | every start, stop and write on macOS and Linux unchanged |
| Fails today | on the Windows runner: (1) a stand-in `git` that starts a grandchild and never exits, past Q5: Git itself is killed (`hardened-git/src/runner.rs:272-277`), but the grandchild is still alive, because off Unix there is no group to end (`git/runner.rs:198-205`); after, it is gone; (2) an agent that starts a grandchild and exits: after End the grandchild is gone; (3) a junction planted inside the vault that points outside it, swapped in between the check and the open: today the path is checked before the open (`granted-vault/src/write.rs:464-465`, `windows_checks::check_writable` at `:171`) and the write follows it; after, it is refused with `outside` |
| Rollback | revert |
| Deletes | `taskkill /T` for agents (`acp/session/agent_process.rs:129-141`) and the separate path check before the open on Windows |
| On Linux, Windows | Windows only; macOS and Linux already end the group and open no-follow |
| Size | S |

### The catalogue

| | **S04. The catalogue, the dispatcher in front of the handler list, and the first typed queries** |
|---|---|
| Does | creates `atlas-contract` and `act-door` (the dispatcher half only). The invoke handler asks the catalogue first and the old handler list second. Declares Running's reads (eight commands at the base; the slice counts them again at its start) as fetches over today's readers (each becomes a query in the slice that makes its owner); their page types are generated. Adds `pnpm operation:new`, `catalogue:find`, `catalogue:check`, and with them `SUMMARY` on `Operation`, which they print, before S28 declares more operations. Adds `pnpm architecture:check` (the package check of [detail/rulebook.md](detail/rulebook.md), section 5) to `docs/DEVELOPMENT-CHECKS.md`. Writes `app-files.toml` from today's write calls (R-PERS-1) and the app crate's module graph (R11). Adds tests T1 to T6, T15 to T18 and T20 |
| Owns | two new crates; `src-tauri/src/transports/page.rs` (new); `src/shared/contract/` (new); `src-tauri/src/lib.rs`, its invoke handler (`lib.rs:388`); `src/shared/lib/work-status/tauri-work-status.ts`: it exports 35 types at the base, and the slice names which are hand-written bridge types before deleting them |
| Keeps | every command name and its JSON, so no page call site and no browser fake changes |
| Fails today | (0) the inventory test of R-PERS-1 fails on day one for each file [detail/persistence.md](detail/persistence.md) 2.1 lists and the walk finds, until its line is written; (1) the probe: three fall-through commands, one with a `Channel` argument, one with a raw-bytes reply, one that is not `async`, answer byte for byte as before through the composed handler; (2) the generator test compares the committed TypeScript with the Rust types, and a renamed Rust field fails it; today a renamed field compiles and the page gets an empty row; (3) `pnpm operation:new --dry-run` lists what Q24 allows; (4) a compile-fail case builds a `Caller` without a mint, and a schema test refuses an input with a `caller` field (I3); (5) the rulebook's test fails on a planted `enforced` row with no check that prints its id (R-CHECK-1, R-TEST-14), and `pnpm architecture:check` fails on a planted rule with no row (R-JOINT-1). The other rules the dispatcher will hold land with the first slice that needs them ([detail/rulebook.md](detail/rulebook.md), section 3) |
| If the probe fails | plan B of [acts.md](acts.md), section 2: generated `#[tauri::command]` wrappers; the rest of the slice is unchanged |
| Measures | the time to a first green check for a query, in a small crate and in the app crate |
| Rollback | revert the merge. The catalogue is asked first, so a command kept on the old list behind it could never answer |
| Deletes | Running's hand-written bridge types (`tauri-work-status.ts`), and the twelve commands of its reads with their lines on the old handler list, each in the commit that adds its operation (R1) |
| On Linux, Windows | the same build; the fall-through probe also runs on the Windows runner, whose webview reaches the handler by another path |
| Size | M |

**S28 is built in seven parts**, each shippable alone, in this order. The design, its measurements and what
each part starts red: [the page's own vault files](../specs/2026-12-24-s28-the-pages-own-vault-files.md).
It moves the reads and the two logs. `connectors.json` waits for S30, and `rounds.json` and
`map-check-schedule.json` for S19: each is read, changed and written through one parse, so moving the
read alone would leave two copies of its rule.

| | **S28a. One wire spelling** |
|---|---|
| Does | the macro crate `wire-shape`: an author writes `#[wire(input)]` or `#[wire(output)]` and no serde or `ts` word, and a wrong shape does not compile. `WireInput`, `WireOutput`, `Count`, `ByteSize`, `Millis`, `Moment` and an opaque `Subject` in `atlas-contract`. Running's fetch types, which predate the rules, stand on one list that only shrinks |
| Owns | `src-tauri/crates/wire-shape/` (new); `src-tauri/crates/atlas-contract/`; `src-tauri/crates/act-door/tests/`; `subject` in `src-tauri/crates/work-screen/src/work_status/operations/` |
| Needs | S05a |
| Keeps | every wire name; `src/shared/contract/work-status.ts` regenerates without a difference |
| Fails today | fourteen wrong shapes compile: a skipped `Option`, an untagged enum, a raw `u64`, a text id, a quantity without its unit, an input text with no limit, and eight more (R-SER-1 to R-SER-10, R-NAME-9, R-NAME-12, R-VAL-2). After, none does, and the control beside them does |
| Rollback | revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S28b. The failure object of a read** |
|---|---|
| Does | a read rejects with `{ code, class, retry }`; `call` alone turns a value or a rejection into a `Reply`; the page's late-read helper acts on `retry`, not on a code |
| Owns | `act-door/src/failure.rs`; `src-tauri/src/transports/page.rs`; the page's `atlas-client` and `src/shared/lib/work-status/` |
| Needs | S05a |
| Keeps | every sentence and every pause |
| Fails today | a late read whose code the page does not know is not asked again |
| Rollback | revert |
| Deletes | `DEADLINE_PASSED` on the page |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S28c. A named vault, and the activity log** |
|---|---|
| Does | the page names a vault, never a file: `AskedVault` becomes a `GrantedVault` only through the grants, which answer `starting` until they are read. New crate `vault-records`, one type and one pure parser per file. `vault_activity_log` answers one pass over the log and counts the lines of a newer format |
| Owns | `src-tauri/crates/granted-vault/src/` (`asked_vault.rs`, `operations*`, `grants.rs`, `read.rs`); `src-tauri/crates/vault-records/` (new); `confined-files/src/vault_sidecar.rs`; `src/shared/lib/agent-activity/agent-activity-log.ts` |
| Needs | S28a, S28b |
| Keeps | the log's bytes; the screens that show it |
| Fails today | a `v:2` line of `activity.jsonl` disappears with no count (T22); an ask before the grants are read is told "not granted" (R-VAL-5, R-VAL-6, R-LIFE-7) |
| Rollback | revert |
| Deletes | `read_vault_text_tail`; the page's parser of the log |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S28d. The sent log** |
|---|---|
| Does | `vault_sent_log`: one bounded answer from one pass over `llm-audit.jsonl`, with the lines of a newer format counted and said on the screen |
| Owns | `src-tauri/src/audit_read.rs`; `src/shared/lib/llm-connection/llm-audit-log.ts`; the page's audit section |
| Needs | S28c |
| Keeps | the log's bytes; every row |
| Fails today | a `v:2` line of `llm-audit.jsonl` disappears from the page with no count (T22) |
| Rollback | revert |
| Deletes | the five commands of the chunked read, `audit_read_prepare`, `_begin`, `_pull`, `_finish` and `_cancel`; the page's parser of the log |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S28e. The closing line** |
|---|---|
| Does | a request's end is appended to `llm-audit.jsonl` as a line that names its start, instead of rewriting the last line |
| Owns | `src-tauri/src/llm_audit.rs` and its folder; the shared fixture |
| Needs | S28d: today's page would show each request twice |
| Keeps | `v` 1; older lines read as before |
| Fails today | of two requests in flight one meets `audit-log-busy` |
| Record | the file is one people keep in Git |
| Rollback | revert; an older reader skips the new line and shows the request as "unknown" |
| Deletes | `finalize`, the rewrite in place |
| On Linux, Windows | the file locks run on the Windows runner |
| Size | S |

| | **S28f. The rounds ledger, the check result and the heartbeat** |
|---|---|
| Does | `rounds-ledger.jsonl`, `map-check-result.json` and `agent-activity.json` are read by three fetches; a write over a newer `map-check-result.json` is refused. Adds the test "the page parses no vault file", whose exceptions were the files of S30, gone since, and the two round files, which now wait for S16; S28g takes the three others it found |
| Owns | `src-tauri/crates/vault-records/`; `src-tauri/crates/granted-vault/src/{write,newer_sidecars,save_over}.rs`; `src/entities/library-round/model/`; `src/entities/vault-session/model/agent-activity-status.ts` |
| Needs | S28c |
| Keeps | each file's bytes and format; the page's writes of them, until S19 and S10 |
| Fails today | a finished check overwrites a newer `map-check-result.json` (T22) |
| Rollback | revert |
| Deletes | three page parsers |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S28g. The last page reads** |
|---|---|
| Does | says once what every read of a vault file shares: `VaultRecord` in Rust, `toldRecord` on the page, one failure code and its sentence. `analyses/`, `library-collections.json` and `acp-work.jsonl` are read by three fetches on it, and the page's parsers of them go. The exceptions of the test "the page parses no vault file" are the files of S30 and S19 |
| Owns | `src-tauri/crates/{vault-records,analysis-archive-format}/`; `src-tauri/crates/granted-vault/src/record_reads.rs`; `src/shared/lib/vault-folder/told-record.ts`; `src/shared/lib/agent-activity/agent-work.ts` |
| Needs | S28f |
| Keeps | each file's bytes and format; the page's writes of them, until S19 and S10; what the MCP server answers |
| Fails today | the test "the page parses no vault file", with its three exceptions taken off |
| Rollback | revert |
| Deletes | the page's three parsers, `read_library_collections`, `read_analysis_record_text`, `name-page.mts` and the test that compared two parsers |
| On Linux, Windows | the same |
| Size | M |

| | **S29. A newer file is kept: the owners S25 left** |
|---|---|
| Does | S25 gave the files of [detail/persistence.md](detail/persistence.md) 2.1's "Today" table their kind's behaviour. S04's list found 29 more lines of `app-files.toml` with no case of T22. This slice gives each the behaviour of its kind and its `a_newer_<file>_is_kept_as_it_is` test, in the order of the table below: the consent files and the undo store first, because they lose something a person cannot get back |
| Owns | `src-tauri/crates/granted-vault/src/grants.rs`; `src-tauri/crates/agent-undo/src/`; `src-tauri/crates/document-recheck/src/recheck.rs`; `src-tauri/src/acp/isolation/sign_in.rs`; `src-tauri/crates/agent-harness/src/harness_improve/`; `src-tauri/crates/git-history/src/briefing/prs/cache/confined.rs`; `src-tauri/src/llm/embed/builtin.rs`, `builtin/download.rs`; `src-tauri/src/agent_setup/stable_copy.rs`; `src-tauri/crates/map-analysis-record/`; `src-tauri/crates/mcp-server/src/audit/map_analysis_fold.rs`; `src-tauri/src/analysis_archive.rs`; `src-tauri/src/meaning_transition_archive/`; `src/shared/lib/meaning-transition/acp-work-receipt.ts`; `src/entities/library-collection/model/`; the S29 list of `NO_CASE_YET` |
| Needs | S04 (`app-files.toml` and its inventory test), S25 (T22), S28 (it changes `llm_audit.rs`, and its pattern moves the page's readers of the last group) |
| Keeps | every file this build wrote reads as before, one with no format field as format 1; every grant, every undo |
| Fails today | T22 over a committed file of format +1 of each line: (1) a newer `granted-vault-roots.json` reads as empty, and the next grant writes a list without the person's folders; (2) an `index.txt` line of a shape this build does not know is dropped, and the next sweep that drops a copy deletes every older pack, the copies those lines named with them (`agent-undo/src/content_store.rs:67-77,303-316`); (3) a newer `open-turn.json` reads as no mark and is overwritten (`cut_short_turn.rs:46-48`); (4) a map analysis line of `v: 2` is skipped with no count (`map-analysis-record/src/line.rs:81`). Each passes after |
| Rollback | revert. A `format` field this slice adds is an unknown key to the older build, which must read past it: a file whose older reader refuses that (the two grant lists, bare arrays today) keeps its bytes and a newer one is told by its `format`, which only an object can state |
| Deletes | the paths that overwrite, drop or delete what this build could not read, and the S29 list of `NO_CASE_YET` |
| On Linux, Windows | the same on all three; the suite runs on each runner |
| Size | M |

| In order | What an older build does with a newer file today | What must hold |
|---|---|---|
| `granted-vault-roots.json`, `granted-source-roots.json` (consent) | one that is not a list of paths is set aside and read as empty; one past 1 MiB is read as empty in place, and the next grant overwrites it (`granted-vault/src/grants.rs:193-220`) | the file keeps its name and bytes, nothing is granted from it, no grant is written over it, and the person reads "written by a newer Atlas" |
| `agent-undo/…/content/index.txt`, `<number>.pack` | a line of another shape is dropped with no word; a sweep then rewrites the index without it and deletes the packs (`content_store.rs:67-77,303-316`) | an index whose first line is `format N` with a larger N, the rule for every later format of it, is not swept: no line and no pack goes; nor is one that could not be read. A line a crash cut short is passed over |
| `agent-undo/…/open-turn.json`, `vault-root`, `vault-scan.json` | read as no mark, or not read; then overwritten (`cut_short_turn.rs:46-48`, `undo_store.rs:347-356,457`) | the two records are kept and this build begins no turn over them; the scan is derived, and a later format lives under its number |
| `.ontology-atlas/undone/<run>`, `undone/<round>`, `removed/<time>` | kept: only new files are made | the same, with a test |
| `harness-improve/…/ledger.json`, `dismissed.json`, `findings.json`, `state.json`, `versions/…` | a newer one reads as absent and is kept, since a write over it is refused (`agent-harness/src/harness_improve/runtime/store.rs:604-634`); versions go by the age in their name | the screen says "written by a newer Atlas" in place of an empty list; a version whose name this build does not know stays |
| `public-pr-copies/copies.json`, `lock` | reads as unavailable and is kept; Clear writes over it (`prs/cache/confined.rs:129-131,174-181`) | derived: a later format's pair lives under its number |
| `models/bge-m3/manifest.json`, `download/open-run.json` | another manifest reads as a mismatch and the next prepare replaces the model (`llm/embed/builtin.rs:288-293`); a run marker that does not parse is deleted, and its transfer line is never closed (`builtin/download.rs:246-257`) | the model's folder is named by its format, so two builds keep two; an unread marker stays, and its transfer reads as not closed |
| `bin/<program>`, `<program>.version` | a newer copy is kept; one whose version does not parse is replaced (`agent_setup/stable_copy.rs:28-39`) | a version this build cannot read is kept too |
| `.atlas-signed-in-here`, `.atlas-copies-no-sign-in`; the source briefing's `llm-audit.jsonl` | kept: only their presence is read; only appended to | the same, with a test; the log as S28 leaves the vault's |
| `map-analysis.jsonl`, `acp-work.jsonl` | a line of another `v` is skipped with no count, and goes once it is past the newest 200 (`map_analysis_fold.rs:14`, `acp-work-receipt.ts:128,222`) | log: such a line is kept and counted, "N lines from a newer Atlas" |
| `library-collections.json`, `analyses/`, `meaning-transitions/`, `artifacts/` | kept: a save over another schema is refused, and a record is made once and never replaced (`library-collection.ts:116`, `analysis_archive.rs:247-280`) | the same, with a test |

### Facts

**S05 is built in five parts**, each shippable alone, S05a to S05d in order and S05e at any time.
The design and its measurements: [one owner for this computer](../specs/2026-12-24-s05-one-owner-for-this-computer.md).
No read becomes a query in S05: a query needs someone known to be looking (S06), worktrees in memory
(S07) and a signal that says when to ask again (S08).

| | **S05a. A fetch ends on time** |
|---|---|
| Does | `Fetch` declares its `DEADLINE`, its reader takes a `Budget`, and the door runs each fetch in two slots for its subject (the repository) and eight in all (`Slots`, the first part of `actor-kit`). The budget reaches every Git read of the twelve fetches, so one deadline covers all of them, and each part of a read has a share of it: a late part is unknown, the rest leaves in time and is kept, and the answer says whether it is `whole`. On the page a late read keeps what was shown and says it is old (`late-read.ts`). A failure names its class. `Operation` gains `SUMMARY`. The app log holds one line for a read that fails at every poll, and in a development build how long each fetch took |
| Owns | `atlas-contract`; `act-door`; the new crate `actor-kit`; `transports/page.rs`; `work_status/operations/`; `git_read.rs` and its callers; `git/runner.rs`; `FieldPane.tsx` |
| Needs | S04 |
| Keeps | every answer that comes in time; the ten seconds of a Git read outside the twelve fetches |
| Fails today | (1) a reader that never returns: every asker hears `deadline-passed`, at most two threads are held for its subject, and another subject and another operation still answer; (2) a stand-in Git that hangs in each of activity's five reads costs one deadline, not five (I10, C4, C5); (3) one commit Git cannot open costs its own row, not the board; a failure with no class, or reached by `?` alone, does not build (R-ERR-2, R-ERR-6) |
| Rollback | revert |
| Deletes | the fixed deadline of a local Git read, for these callers |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S05b. `machine-calls`** |
|---|---|
| Does | the only crate that lists or signals a process: the system calls, the process key, the signals and the Windows job object move there, and a listing the system refuses is an error, never an empty list |
| Owns | the new crate `machine-calls`; `system_calls/macos/{processes,host,accelerator,program_arguments}.rs`, `child_process/{process_key,signal,job}.rs`, the listings in `agent_processes.rs` and `acp/install/node/older.rs` move |
| Needs | S05a |
| Keeps | every figure Running shows; the read caps (N16) |
| Fails today | a test that only `machine-calls` lists or signals a process: two modules of the app list one today, through four implementations. A crate named `-utils` and a crate with a lint table of its own are refused (R-NAME-1, R-LINT-1); a source with no implementation answers unknown (R-STATE-6) |
| Rollback | revert |
| Deletes | two of the four listings |
| On Linux, Windows | Linux: no new source; the `/proc` reading it had moves into the crate and answers what it did. Windows: no process source, so every outside agent is `Unknown(NoSource)`, said once on Running, as since S26 |
| Size | M |

| | **S05c. The process table has one owner** |
|---|---|
| Does | the rest of `actor-kit` that a sampled source needs (a lane, an owner as a value, what it publishes) and `machine-facts`; one listing is shared by the asks of one second; the service lint file and T19. The owner starts with the person's five privacy switches unread, and reads nothing a switch covers before the page has sent the choice |
| Owns | `actor-kit`; the new crate `machine-facts`; `agent_processes.rs`; the read, sessions and fingerprint operations; `use-monitor.ts` |
| Needs | S05b |
| Keeps | the same rows; an ask after a process started shows it |
| Fails today | (1) a counting source: one board ask causes one listing (Q3), three today; (2) a source the system refuses reads as unknown, and today as "no agent at work"; (3) a planted panic in a read: the next ask after the rest answers. And what the first service crate is the first to need, each with a planted offender: the lint file, `#![forbid(unsafe_code)]`, a limit that cites its budget, one scripted source per port, a test that reads no clock (R-LINT-5, R-LINT-6, R-NAME-18, R-TEST-1, R-TEST-4, R-TEST-6) |
| Rollback | revert; the commands' names and answers are unchanged |
| Deletes | the listings in three operations, and the static `HOPS` |
| On Linux, Windows | as S05b |
| Size | M |

| | **S05d. Load has one owner** |
|---|---|
| Does | load is a second lane of `machine-facts`, which reads the process table from its owner. `work_status_load` stays a fetch: the app crate joins the owner's present with the granted worktrees |
| Owns | `computer-load/src/load.rs`, `computer-load/src/load/`; the load operation |
| Needs | S05c |
| Keeps | every figure Running shows |
| Fails today | (1) two asks at once are both answered; the second gets nothing today; (2) after an ask for another repository the first figure still has a rate; (3) a graphics read that hangs leaves the process rows fresh; (4) one board ask with load lists once |
| Rollback | revert |
| Deletes | the statics `SAMPLER` and load's `LEASE`; the load reader's own timer |
| On Linux, Windows | load is not read and is `Unknown(NoSource)` |
| Size | M |

| | **S05e. The tree-wide name and lint checks** |
|---|---|
| Does | one architecture test for the rules on names, lints, features and environment variables that no crate's arrival waits for |
| Owns | one contract test |
| Needs | nothing |
| Keeps | all shipped code: it changes tests only |
| Fails today | one planted offender for each: a file `types.rs`, a new `mod.rs`, a topic outside the hub, a `Manager` type, a test named `test_x`, an `operations.rs` with a function body, an `#[allow]`, a product Cargo feature, an unlisted environment variable, a test not beside its module, and a golden written by another switch (R-NAME-2, R-NAME-3, R-NAME-8, R-NAME-11, R-NAME-14, R-NAME-17, R-LINT-2, R-FLAG-1, R-FLAG-2, R-TEST-10, R-TEST-11) |
| Rollback | revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S31. The app crate's modules stand in one order** |
|---|---|
| Does | moves what a module borrowed from one above it to where its meaning is, and passes the rest in from the root, until no module reaches itself; adds T23, which refuses a cycle by its shortest path |
| Owns | `src-tauri/src/lib.rs`, the modules at each cut edge, `source-rules/tests/structure_rules/module_cycles.rs` |
| Needs | nothing; it goes before S06, so that a family can leave the app crate without the others |
| Keeps | every command, wire answer and the words of every log line; the lines of a moved file carry its new module as their target |
| Fails today | T23 on the tree: 19 modules stand in one cycle, the shortest `acp -> connectors -> acp` |
| Rollback | revert |
| Deletes | 23 of 219 module edges, and nothing a person can see. Its measure is the edges between domains, 103 before and 79 now; an edge to a leaf helper makes no cycle, so R11 counts it and no slice cites it |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S06. A worktree is read when something in it changed, and the page has one loop** |
|---|---|
| Does | reads a worktree again on a file-change notice or a moved stamp and else once a minute, on Monitor and on the Git screen, by one rule (`readDue`); the stamp covers what a push, a moved base and packed refs write; Rust says since when a worktree is watched, so a read from before that, and a watcher that reported an error or missed a change (`watch-trust.ts`), keep ten seconds; asks Git for the base once for all worktrees; gives the page `useLiveFact(fact, read)`, one loop for the window in which each fact has its own pace, back-off and "from before". Leases, topics and signals are not built: see S07 and S08 |
| Owns | `src/shared/lib/work-status/read-when-changed.ts`, `src/shared/lib/live-fact/`; `worktree-files/src/activity/stamps.rs`, `file_pulse.rs`, `operations/work_status_open_worktree.rs` |
| Needs | S05 |
| Keeps | "nothing is read while hidden"; the retry of a failed read; ten seconds where nobody watches |
| Fails today | ten idle minutes of a watched worktree with an agent: 60 reads, 10 after. A push made in a terminal moves the stamp; a watcher error returns the pace to ten seconds; one fact that hangs stops no other; hidden, changed and shown is one read at once; an answer of one repository is never drawn for another |
| Rollback | revert |
| Deletes | the loops of `TauriVaultHistoryBridge.tsx` and `use-harness-conflicts.ts`. These keep a loop of their own and move onto `useLiveFact` when their file changes for another reason: `use-work-status.ts`, `use-worktree-activity.ts`, `use-file-pulse.ts`, `use-worktree-load.ts`, `use-step-trail.ts`, `use-field.ts`, `use-agent-sessions.ts`, `use-agents-here.ts`, `use-repository-changes.ts` |
| On Linux, Windows | the stamp alone tells: nobody watches there, so an edit shows within ten seconds as before |
| Size | S |

| | **S07. `repository-state`: Git by notice, keyed by repository** |
|---|---|
| Does | refused for now (Revisions, 2026-12-24). As designed: one Git lane per repository in place of the per-process statics of `file_pulse.rs` and `activity.rs`, and `RepositoryId` minted by Consent. S06 took what it saved, the reads of a worktree nothing changed in |
| Needs | the number of S08, or a screen that asks for two repositories at once and is told of one by the other's static |
| Fails today | a fixture of two repositories: an ask for B never returns A's value |
| Rollback | revert |
| Deletes | the per-process statics of `file_pulse.rs` and `activity.rs` |
| On Linux, Windows | Linux: inotify; the watch limit is the gap `Overflow` and a full read each pace. Windows: `ReadDirectoryChangesW`; a lost batch is the same gap |
| Size | M |

| | **S08. Signals and fact sheets reach the page** |
|---|---|
| Does | refused for now (Revisions, 2026-12-24). As designed: a lease per visible screen, `topics!`, a hub that signals, and one question of the page in place of its timers. First, if it comes back: the reads of `useLiveFact` that are due together go in one call, behind the same signature |
| Needs | the page's calls measured above 0.3 % of one core in a release build with Monitor visible and nothing changing. Measured on 2026-12-24: 0.37 %, and decided not to reopen it (Revisions) |
| Fails today | what a shared question adds and each loop of today cannot do: it can stop silently for every fact at once. So it must say when each source was last looked at, never use a serial twice, and answer B after a switch from A with nothing of A |
| Rollback | revert; the page's own loops come back with it |
| Deletes | the loops S06 left |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S09. A read that failed ends no agent and loses no wait** |
|---|---|
| Does | keeps two facts Rust threw away. What a session last said of itself stands over a list that was not read, until the session uses a tool or ten minutes pass; and Atlas tells who left a worktree, when it was last seen there and whether its program runs on or ended. The page decides nothing from an absence. No new crate and no resolver in Rust (Revisions, 2026-12-24) |
| Owns | `session-reading/src/agent_sessions/held_list.rs`, `agents-at-work/src/agent_roll.rs`; `leftAgents` of a worktree's row; the departed rule of `src/shared/lib/work-status/signals/running-board.ts` |
| Keeps | with every read good the same board as before, except that an end is the last time the agent was seen at work; the thresholds of the Running spec |
| Fails today | the property test of I4: random scripts with single reads removed, no agent that runs drawn as ended and no wait lost, in Rust for the list and the roll and on the page for the board. Only a listing of programs from now moves the roll |
| Rides on it | Running's slice 7 (programs no agent started; a second agent program's records), as an adapter |
| Rollback | revert |
| Deletes | the page's record of departed agents, and its guess that an agent missing from one read has ended |
| On Linux, Windows | the roll works wherever the programs and their folders are read; there is no session list, so no word to keep |
| Size | S |

### The door and acts

| | **S10. The act door and the act log; Cleanup moves onto it** |
|---|---|
| Does | five slices, of which A, B and C reach `main` together. **A, the door and the log** (built): the `act` kind, offer and press, the proof `Cleared`, claims, the act log with its lock and its cut, the door's codes and sentences; no shipped act. **B, crossing to the page** (built): the transport answers an act with its steps, the app holds one door, and a quit closes the door and the note writers first, then waits for both against one deadline. **C, Cleanup moves**: removal and Put back become acts, and Cleanup's own log, commands and hand-written types go. **D, a small feature may write**: a scaffold for an act, and the rule that a feature's change is one. **E, what was cut off**: the lines without an ending are read at start and said in Needs you |
| Moved | the authority table with the cue's row and T7, T9 and T10, to the first second caller (S16, S17 or S19); a stop without a line (Q28), to the first stop that is an act (S16, S17); waiting for proof of exit, to S11; answers kept across a restart and step lines, to S19; `settled` and revisions, to S08 and S19; values inside a failure's sentence, to S12. None changes an act that is written already |
| Cut | authority classes with their ports, `OneCall`, the input hash, a task and an inbox for the log's writer, a cut of the log while acts run, and reading `workshop-cleanup.log` into the act log: nothing ever read it |
| Owns | `act-door`; `worktree-cleanup/src/cleanup/` |
| Keeps | Cleanup exactly: the same dialog, the same Put back, the same ten-minute offer (Q14) |
| Fails today | (1) calling `perform` without the two proofs does not compile; (2) a test stops the process between the log line and the effect, starts again, and finds an unsettled receipt and no second effect; today nothing reads the log back; (3) a planted effect outside the door is refused by lint; (4) the caller's task is dropped after the log line, and the act still reaches its record step (C6); (5) two calls with one request id while the first runs reach the effect port once; (6) the log is trimmed with one open "will do" as its oldest line, and the next start still finds it; (7) test T21 over Cleanup's acts: a crash after each step leaves a receipt that is true, and "did not" is never answered while the program that carries the effect is alive; and what the first act is the first to need: one request id on every log line of an act (R-ERR-4, R-OBS-4), the act log and its folder readable by the person only (R-PERS-8) and held to Q13 (R-PERS-10), and on the page Cleanup's failures drawn by code and class through one table and one function, an answer that is one tagged value, a repeat only as `retry` says, and no `undefined` on the wire (R-ERR-12, R-PAGE-4, R-PAGE-6 to R-PAGE-8, R-PAGE-10) |
| Record | D1, D6 |
| Rollback | revert; the old log file is left in place and is on the app-data inventory until the slice after |
| Deletes | Cleanup's own log writer (`worktree-cleanup/src/cleanup/act_log.rs`). The old log file stays on disk, untouched and unread, so a rollback of this slice still finds it |
| On Linux, Windows | Linux: `fsync`, whose reach into the disk cache is [detail/joints.md](detail/joints.md), DC3. Windows: `FlushFileBuffers`, no folder flush. The crash test runs on all three; Cleanup is not built on Windows (`worktree-cleanup/src/cleanup.rs:16-20`), so there it runs with the door suite's probe act, a test-only act whose effect is inside the app |
| Size | M |

| | **S30. Connected sources are read and changed in Rust** |
|---|---|
| Does | `connectors.json` is read by a fetch and changed by one command, through one parse in `vault-records` |
| Owns | `src/shared/lib/connectors/`; its parser in `src-tauri/crates/vault-records/` |
| Needs | S28f |
| Keeps | the file's bytes and format; a secret typed into it by hand never reaches the page's messages |
| Built | `vault_connectors` tells the file with a hash of its bytes; `vault_connectors_change` makes one change (save, remove, switch) on that version and refuses any other; the page's parser and writer are gone |
| Fails today | the page parses the file with its own version rule (`src/shared/lib/connectors/connector-store.ts:2-5`), one of the last three exceptions of "the page parses no vault file" |
| Rollback | revert |
| Deletes | the page's parser and writer of the file |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S11. Process acts** |
|---|---|
| Does | one act, `server_stop`: a dev server is ended by its process key and start time. One `SIGTERM`, then the two looks of today, and `unknown` when the system refuses every look (Q22). Its own table of who is stopping, its offers and its log go. Stopping leftovers is dropped: decided once, never built, and nobody asks for it |
| Owns | `computer-load/src/dev_server_stop*`; the ports of `src/views/work-status/ui/resources/` |
| Built | `server_stop`. The page names the row (pid, second of its start, ports, session) and the offer refuses a server that is no longer so; the look after the act's line compares the whole target again. `load/offers*`, the command, its own table of who is stopping and `server-stop.log` are gone |
| Needs | S05, S10, turns |
| Fails today | the reuse fixture: the offer names key K, the process is replaced by another with the same number, the act is refused and nothing is signalled. A process that ignores the signal gives `still-running`, not "stopped"; `unknown` only when every look is refused. Ratchet R5 falls |
| Rides on it | Running's slice 3 (jobs and the computer: ports, Stop) |
| Rollback | revert |
| Deletes | the stop paths that signal without an offer |
| On Linux, Windows | Linux: `pidfd`, no window. Windows: the end goes through the job object of S27 and has no graceful step, so End says "Ends it at once" before the press |
| Size | S |

| | **S12. One act for a fix's worktree** |
|---|---|
| Does | `fix_worktree_delete` replaces Discard and Remove. The offer names the commits that are only there, each uncommitted path with its stamp, and what the fix left out. The press ends the fix's conversations, looks once more, and deletes the folder, its record and then the branch, so a folder half deleted still has its branch. The fix's three other commands that write take turns |
| Owns | `src-tauri/src/workarounds/`; `src/features/workarounds-fix/`; `src/widgets/workarounds-lens/`; `src/shared/lib/workarounds/` |
| Needs | S10, turns. Not S07: `Claim::repository` names the Git folder that all worktrees share, so Cleanup, a commit and this act already wait for each other |
| Fails today | one more line in a file that is already changed, written after the question opened: the delete is refused. A start that failed and left a file keeps its worktree, where today the page discards it by itself |
| Rides on it | Running's slice 4 (worktrees managed) and slice 6 (review one unmerged branch, as a fetch) |
| Rollback | revert |
| Deletes | the two commands and the fix worktree's own remover |
| On Linux, Windows | Windows: a removal can fail on a file another program holds open; a folder partly deleted has a code of its own |
| Size | S |

| | **S13. Consent acts: dropped** |
|---|---|
| Why | nothing that narrows has to pass the door. A key's removal reads the keychain back, `vault_index_forget` tells first and takes the grant away, and the switches of Running hold only memory. Wrong if a permission must be withdrawn while the act log cannot be written, and the withdrawal is itself an act |
| Moved | removing a connector ends the conversations that hold its values: to S17, which has `agent_end`. The unrecorded stop (record D7 stands), to the first stop that is an act (S16, S17). The settings rules (R-CFG-1, R-CFG-4, R-CFG-5, R-CFG-8), to the first slice that moves a setting into Rust |

### The turn engine

| | **S14. Goldens of the protocol client, and the wire types** |
|---|---|
| Does | built. Fifteen goldens hold what the page's protocol client says, hears and makes of it, each Allow it gives without a card included, against the stand-in agent and scripts. The published Rust library was measured and not adopted (assumption A5); the wire types are written by hand. **Not done:** no line comes from a running agent program, as the slice was built without anyone's login. The trial runner below records them, and `src-tauri/crates/turn-engine/tests/goldens/README.md` keeps their place |
| Owns | new crate `turn-engine`: `tests/goldens/`, `src/protocol/wire.rs` (since S16 the crate `agent-protocol`); `tests/contract/agent-chat/agent-protocol-goldens.contract.test.ts` records the goldens |
| Keeps | nothing changes for a person |
| Fails today | every line of every golden parses into the Rust types and means the same when it is written back and read again. Before, no such types existed. Byte equality is not asked: the published library leaves out a value that is the default, so a line it reads right would fail. The engine keeps the raw line beside what it read, and an update of a kind it does not know is kept and shown as unknown, never refused |
| First | before S15, a trial runner in Rust with no page, thrown away afterwards, against the real Claude and Codex adapters: cancel with a card open, cancel on a full pipe, a flood with a card open, a mandate narrowed between verify and write, and a kill followed by loading the session. It writes what those programs send as goldens. If an adapter must be named in the judge, or a cancel cannot keep the process alive, the design changes before S15 |
| Rollback | revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S15. `turn-engine` with the API runner; streams bounded by acknowledgement** |
|---|---|
| Does | built in two slices: the built-in agent's conversation lives in a store beside the pages, and whether an agent's write waits for a card is one rule, today in `turn-judge` (Revisions, 2026-12-24 and 2026-12-25). Not built, and needed by S16: the conversation actor; the API runner's loop behind its four traits |
| Owns | `turn-engine`; the new crate `turn-judge`; `src-tauri/src/llm/agent_turn/` moves |
| Keeps | every feature of the built-in agent; its existing goldens must pass unchanged |
| Fails today | a page that stops acknowledging: the app's memory for that stream stays under Q27 and the stream restarts from a snapshot. Today the transport holds everything (N20); clearing the key or switching the connection off cancels a request on its way out and ends an API runner turn on it as interrupted (turn-engine.md 2.3.2) |
| Dropped | the third slice, a turn that outlives a reload: no round uses the built-in agent, and only two buttons reload the page. It comes back when a scheduled job runs on that agent, or people report turns lost to a reload |
| Record | D2 |
| Rollback | revert |
| Deletes | the API runner's loop under `llm/agent_turn/` once moved |
| On Linux, Windows | the same on all three |
| Size | L |

| | **S16. The protocol runner behind a switch; one judge** |
|---|---|
| Does | the protocol runner in Rust over `AgentLink`, filled by the holder in the app process (async pipes, no dedicated thread); the judge answers every request; `request_answer` goes through the door. A switch chooses the page client or the engine per agent program |
| Owns | `turn-engine/src/protocol/`; `turn-judge`; the new crates `agent-protocol` and `agent-programs`, brought forward from S17; `acp/session.rs` becomes the holder |
| Needs | S10, S14, S15 |
| Keeps | every feature: the goldens of S14 must pass on the Rust runner |
| What cannot be read | asks, and is never allowed: a tool call that is stated and unreadable (`AskedCall::Unreadable`), and an input or any `_meta` whose read fails, as `Json::parse` does 128 levels deep or on `1e400`. An agent's `_meta` is a `Meta`, read one member at a time and without a `parse`, so nothing beside the member that decides can hide it. The runner's suite compares `allowed` against `ask` in the goldens, which S14's types leave out, and trims each word as the page's `textValue` does. For a line over 16 MiB the line reader gives its first 4 KiB to `AgentLine::too_long`: when they show a request, the runner answers that id with a refusal; when they do not, nobody can tell what waits, so the turn ends with a sentence that says the agent sent a line too long to read |
| Fails today | the engine's suite, with no page running: a request outside the mandate is refused; a card stays open across a page reload and is answered once from either screen; the judge's automatic Allow leaves one `request_answer` line in the act log, carrying its `JudgedAllow` and with no second judge call; `get_concepts` asked on both roads (the tool server's tool behind the protocol runner's permission question, and the API runner's turn tool) gets one verdict, one judge call each; the person switches to Ask before every write in the middle of a turn, and the turn's next write gets a card, while a `JudgedAllow` made before the switch is refused at verify and its request becomes a card (today the page obeys the switch at once, `ask-permission.ts:120`, `:224`, `:234`); a narrowing between verify and do: the answer line is not written, the act settles "did not", and one card follows; a card made under the wider mandate gets no automatic answer after the narrowing; a turn after a restart starts under today's settings; Ask before every write switched on during an API runner turn narrows it at once (fixed on main by #4883, `7b27888588`, which makes each gate take a switch to on, `use-vault-agent.ts:209`; the test keeps it fixed in the engine); a conversation busy on a long write when the person narrows is narrowed at its next write and not ended; a revocation while another act holds the conversation's claim is not answered `act-busy`; a revocation with the act log unwritable runs, unrecorded, and its note line follows; each revocation of turn-engine.md 2.3.2 reaches every live turn before it returns (Q56); a vault write of the tool server reaches the judge on the first road only; a `request_answer` from the turn socket is refused even when the mandate names it. Thread count per conversation is 0 (Q17) |
| Per program | an adapter answers three questions the recordings of both programs settle differently: does a change of mode hold for the turn that runs, does a refusal end the turn, and does the program tell when it rests (turn-engine.md 2.6). An adapter with no recording gets the careful answer |
| Walk | each supported agent program, switch on, a full conversation with a permission card |
| Rollback | the switch, per agent program |
| Deletes | nothing until S18; `acp/session.rs` keeps only the holder |
| On Linux, Windows | the same pipes on all three |
| Size | L |

| | **S17. Agent acts** |
|---|---|
| Does | `agent_start`, `agent_prompt`, `turn_cancel`, `agent_end` as acts; the page's lists of agent programs become generated from `agent-programs`, whose first adapters came with S16. Adds T11, and T13 for the other crates |
| Owns | `src-tauri/src/acp/conversations/`; `agent-programs` |
| Needs | S10, S16 |
| Fails today | (2) the 41st hosted agent is refused by name (Q16); (3) ending an agent whose program ignores the signal answers `Unsettled` after Q22; (4) a send whose write passed its deadline mid-line is `Unsettled`, where today it is reported "not sent" (`acp/session.rs:211-219`); (6) unlist the folder during a turn: the next write there is refused, a waiting card for it is refused, and no undo store, index or hosted line for it is written again; End and dismiss of a live hosted session end its tool server and leave no line (turn-engine.md 2.3.2). Points (1) and (5) are S17a's |
| Record | D5 (the part about a person starting and ending agents from Running) |
| Rides on it | Running's slice 5 (end one; start one here) |
| Rollback | revert; S16's switch still chooses the client |
| Deletes | the page's lists of agent programs |
| On Linux, Windows | the same on all three; Windows ends an agent at once, since it has no request a program without a window hears |
| Size | S, for what is left |

| | **S17a. The turn socket and the turn tools** |
|---|---|
| State | held until the first named reader: a bot's planner (S22), or a named set of facts for an agent in a conversation. No operation says today that an agent may read it, and a socket that offers nothing is a door with no use |
| Does | the turn socket with its peer check; turn tools offered from the catalogue by the mandate (Q25); the agent's line of each failure code; the authority table by caller kind |
| Owns | `src-tauri/src/transports/turn_socket.rs` |
| Needs | S10, S16 |
| Fails today | (1) a peer that is not under the conversation's agent is refused, with the right token or without; (5) the tool server mints the request id of each forwarded call, and a reply lost on the socket is answered from the receipt by that id; every field of a turn tool's input and output has its `///` line, and each definition stays under its byte budget (R-DOC-2, R-SIZE-4) |
| Record | D8 |
| Rollback | revert |
| Deletes | nothing |
| On Linux, Windows | Linux: `SO_PEERPIDFD` on 6.5 and later, else `SO_PEERCRED` with the start time. Windows: not offered until the pipe's peer check and job membership exist; the conversation's header says "This agent cannot use Atlas's tools on Windows yet" |
| Size | M |

| | **S49. One fold for every kind of agent, first in Work** |
|---|---|
| Does | the foundation crate `agent-talk`, the fold `Talk` in `turn-engine` and the terminal runner in `terminal-host` (turn-engine.md 2.2). **S49a:** a task's conversation is read and its questions are answered in the panel. **S49b:** the panel sends, stops and switches to the terminal. These are slice 2 of [the task as a conversation](../specs/2026-12-25-the-task-as-a-conversation.md) |
| Needs | slice 1 of that spec (built) |
| Fails today | a program that Atlas only watches has no conversation: given to the engine as it is, its second message is refused and an unanswered Stop ends the person's own program |
| Also | hooks have a way in of their own: `ask_door.rs` heard 16 at once and took a thread for each, against Q17; one thread hears all of them since S49a. A lost hook, removed one at a time from every script, gives no false claim |
| Walk | a task: read, answer, refuse with a reason, answer in the terminal first, send, send while it works, Stop, switch and back; leave and come back; with the stand-in, never a signed-in program |
| Rollback | Terminal is the only view of a task, by a switch |
| Deletes | the way `started-work` keeps a waiting question beside the fold |
| On Linux, Windows | Linux the same; Windows has no terminal of a task |
| Size | L |

| | **S50. A task's conversation comes back** |
|---|---|
| Does | on Continue the runner reads the program's own conversation file and says `Before`, which replaces what was heard; pictures |
| Needs | S49 |
| Fails today | a continued task begins with no earlier talk |
| Walk | end a task and continue it; a file cut short, one in a form that is not known |
| Rollback | the panel begins with the line `earlier` |
| Deletes | nothing |
| On Linux, Windows | as S49 |
| Size | M |

| | **S51. The protocol's chats go through the fold** |
|---|---|
| Does | today's `Conversation` becomes the protocol runner; the turn, the cards and the judge move above the seam |
| Needs | S49 |
| Fails today | files of `turn-engine` that name `agent_protocol`: 29 of 38, target 0 outside the runners |
| Also | all 53 recordings give the same rows, cards and standing when attached at each of 2,054 places |
| Walk | the list of S16 |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | the second fold |
| On Linux, Windows | the same on all three |
| Size | L |

| | **S42. A conversation comes back to its own seat** |
|---|---|
| Does | the fold holds its seat: a start names it, which is the panel's `keepKey`, and a page that loaded again takes back only a conversation of that seat. The panels of For you, Unknowns, Project and Teach's job talk, which have no rule of their own, move to the engine |
| Needs | S16 switched on, S51 |
| Fails today | two conversations of one program and one vault: the second seat that starts gets the first's (`held/conversation-calls.ts`) |
| Walk | the map's chat at work, a reload on Unknowns, back to the map; a job talk left and opened again |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | the test for the key `map:` in `AcpChatPanel.tsx` |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S43. A screen's rule is data the judge reads** |
|---|---|
| Does | `turn-judge` holds `ScreenRule`, one case for each screen that has a rule and one file for each case, which answers: leaves it to the rest, asks, refuses, or allows. The page names a case for a turn and never composes one; a fix's case is set by the app and refused from a page. The rule reads `Wanted` of `agent-talk`, so it holds for every runner. It is asked after Atlas's own check of documents and before every general rule, reads included. First cases: the organization, the deliverables, a fix |
| Needs | S42 |
| Fails today | a deliverables turn that writes `deliverables/notes.md` or `wiki/x.md` is refused with no page running |
| Walk | read the sources, find a measure, draft a deliverable and rewrite one; leave for Organization in the middle of a draft |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | `Within` and `is_on_the_organization` |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S44. Fixes run in the engine** |
|---|---|
| Does | a start carries the fix, its worktree and the vault; a fix's turn takes no undo copy of the vault; Atlas ending a fix tells its conversation first |
| Needs | S42 |
| Fails today | `end_fix` leaves the conversation called broken; a fix's turn opens an undo turn on the vault |
| Walk | fix, check, send back, Stop, Discard; twice |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S45. The library's page check is a fact of the judge** |
|---|---|
| Does | the case `Library`: a wiki page goes without a card only if the person's mode says so, the page's check came and holds, and it is no saved answer. The mode is held in Rust, and taking it away narrows an open turn at once. A check that is late or could not be made asks |
| Needs | S43, S44 |
| Fails today | a page that cites a source which is not on disk goes with no page running; the mode is set to ask in the middle of a turn, and the next page goes |
| Walk | compile, ask, check, save an answer; change the mode, then the folder, in the middle of a compile |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S46. A conversation nobody answers for** |
|---|---|
| Does | a start says who answers. When nobody does, it is held in the asking mode whatever the program says, takes no undo copy, accepts only a rule that never asks, and ends with its page. Teach's quiet turn moves |
| Needs | S45, S48 |
| Fails today | with nobody to answer, a read inside the vault still goes; a reload leaves the program running |
| Walk | Teach with pasted text, stopped once |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S47. Rounds run in the engine** |
|---|---|
| Does | the case `Round`: vault reads, drafts, and for a service round its named tools and `sources/`. Rust holds what a pass read and was allowed and reads each page back when its call ends. The clock, the brief, the ledger, and settling and undoing pages stay where they are (S22) |
| Needs | S45, S46 |
| Fails today | a round that reads the connected code folder, runs a command or calls a service it was not given is refused with no page running; two edits of one page are each judged on the other's text |
| Walk | one round of each kind; one stopped, one through a reload, one with *Ask before every write* on |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | nothing until S18 |
| On Linux, Windows | the same on all three |
| Size | L |

| | **S48. What the engine's page side borrows moves out** |
|---|---|
| Does | files move and nothing else changes: the words of the cards, the types of a conversation, which become those of `agent-talk`, and the notice of an adapter leave the folders S18 deletes |
| Needs | S43 |
| Fails today | a contract test: `held/` and `index.ts` of `src/features/acp-session` import nothing S18 deletes |
| Walk | none |
| Rollback | the switch `conversations-in-app`, or a revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S52. The map's chat runs the person's own program** |
|---|---|
| Does | the panel beside the map opens the person's Claude Code in a terminal of Atlas, with Atlas's tool server, and draws the fold. A write to the map is reviewed, asked and undone as today. Then Claude's adapter for the protocol leaves |
| Needs | S50, S43, S46; slice 4 of the spec, which has its own spec first |
| Fails today | the chat runs on an adapter built on Anthropic's Agent SDK (record `3ba5f983`) |
| Walk | the list of S16, with the stand-in |
| Rollback | the adapter stays until the walk has passed |
| Deletes | Claude's adapter and its download |
| On Linux, Windows | Windows keeps the adapter until it has a terminal |
| Size | L |

| | **S18. The page client is deleted** |
|---|---|
| Does | removes S16's switch, the page's protocol client and its permission rules; the hook shrinks to "open the stream, send acts" |
| Owns | in `src/features/acp-session/model/`: `acp-client.ts`, `use-acp-session.ts`, `session-updates/`, `connection/open-session.ts` and what S48 left in `permissions/` and `turns/`; the page's copies of the rules of S43 to S47, with `autoDecide`; the commands `acp_start`, `acp_send`, `acp_stop`, `acp_fix_agent_start` and `agent_request_verdict` |
| Needs | S42 to S52, and two releases with S16's switch on by default and no fallback used, counted from the one that carries S47 |
| Fails today | ratchet R6 reads 0; no page file names the protocol's method names |
| Rollback | revert, within the release |
| Deletes | in `src/features/acp-session/model/`: `acp-client.ts`, `use-acp-session.ts`, `session-updates/`, `connection/open-session.ts` and what S48 left in `permissions/` and `turns/`; the page's copies of the rules of S43 to S47, with `autoDecide`; the commands `acp_start`, `acp_send`, `acp_stop`, `acp_fix_agent_start` and `agent_request_verdict` |
| On Linux, Windows | the same on all three |
| Size | M |

### Runs, the keeper, bots

| | **S19. A round is paid for once** (was: standing work in Rust; attempts resume from files) |
|---|---|
| Does | built. The run's id and the next due time go to `rounds.json` in one write before a round's agent is asked; the end writes the ledger line, then takes the mark off; a mark found as the folder opens becomes one "cut short" line. With it: a round waits for the sign-in check, and a schedule of an unknown kind stops no other |
| Owns | `src/views/library/lib/rounds/run-claim.ts`; `started` in `rounds.json`; `cut-short` in `rounds-ledger.jsonl` |
| Keeps | every built-in round and its ceilings; record `0e82da66` (only while the app is open); the runner, its clock and the round files' parsers in the page |
| Moved | attempts, `standing-work`, `run-plan`, counters, the keychain generation, receipts for runs, Q20, Q42, Q51, Q52, Q54 and I15 go to the first slice of S22: a round holds no branch, attempt or session to resume. Where another file names S19 for one of these, read S22 |
| Dropped | a clock in Rust, and the round files' parsers and writes in `vault-records`: a round's agent needs the page until S16. They come back when S16 is built, or when Atlas may run with its window closed |
| Rollback | revert; an older build reads the file and drops the mark |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S20. The keeper program and its wire** (not started until the trigger: the number of attempts cut by an app restart per week in a beta after S22, and what each costs to resume; the owner sets the threshold. Record D4 stays as the decision of what a keeper is) |
|---|---|
| Does | the program `agent-keeper`: one per hosted agent; the wire of [processes.md](processes.md), section 6.3, with a committed frame for every message; its dependency check (I12). `AgentLink` gets a second implementation; the engine's suite runs on both |
| Owns | new crate `agent-keeper`; `turn-engine/src/link/` |
| Fails today | with a scripted agent: the app side is stopped; the keeper holds unacknowledged lines up to Q18 and then stops reading; after reconnect every line arrives once, in order; narrow the mandate, kill the app, reattach, and the next write gets a card (R-PROC-9, R-TURN-11, R-TURN-12). Whether a session load during a live turn is safe is tested here (assumption A6) |
| Rollback | not wired into the app yet; revert |
| Deletes | nothing |
| On Linux, Windows | Linux: a Unix socket; the AppImage copies the keeper to app data before it starts. Windows: not offered; conversations end when Atlas closes, and say so |
| Size | M |

| | **S21. Hosted agents outlive the app** (not started until the trigger: the number of attempts cut by an app restart per week in a beta after S22, and what each costs to resume; the owner sets the threshold. Record D4 stays as the decision of what a keeper is) |
|---|---|
| Does | the door starts a keeper inside `agent_start`; at start the app finds keepers again; the quit question becomes "keep or end" |
| Needs | S17, S20 |
| Fails today | stop the app process during a turn with a scripted agent; a new app process attaches and the turn completes; the same after a narrowing, and the next write gets a card (turn-engine.md 2.3.1); remove a connector while the new app process reattaches, and the agent given its values, not yet proved, is ended before it is given back (R-TURN-14, turn-engine.md 2.3.2). Today every agent ends with the app (`lib.rs:691-708`) |
| Walk | two release-signed betas: update Atlas while an agent runs; the agent keeps its privacy access and its turn completes (assumption A1) |
| Record | D4 |
| Rollback | a switch chooses the holder in the app process; if the walk fails, the switch stays off and S22 still ships |
| Deletes | the quit path that ends every agent |
| On Linux, Windows | Linux after S20. Windows: not offered: "Conversations end when Atlas closes on this computer" |
| Size | M |

| | **S22. Bots hand tasks to agents** |
|---|---|
| Does | its first slice creates `standing-work` and `run-plan`, moved from S19, and any smaller feature that starts attempts brings it: the ledger's fold is the run's state, the report queue included (`report` is an act whose effect is a ledger line); request ids carry a try; a resume is checked against its four conditions (Q42); a scripted planner and scripted agents drive the supervisor in tests. Then the bot's definition file and allowance (core spec 8); the supervisor starts task agents through the door, with admission (Q21) and every guardrail of [bot.md](bot.md), section 2.4; a run holds a lease |
| Needs | S10, S12, S17 |
| Fails today | the first slice: (1) a scripted run of one task, aborted after each of the eleven steps of [detail/crash-table.md](detail/crash-table.md) 2 in turn, then a second app program on the same app data and vault: for every crash point the scripted agent-program port starts at most one agent for attempt n across both programs; after a crash at steps 4 to 9 the second program calls the receipt query for that id and never sends it; after a crash at steps 8 or 9 the ledger gains "started" from the receipt; (2) stop it mid-attempt: the attempt is interrupted and resumed on the same branch, and is not counted as failed; (3) a scripted planner that asks for one attempt beyond Q20 is refused (I15); (4) stop the app after a task agent's report was answered "received": after restart the report is in the queue; (5) an attempt is not resumed while its old agent has no exit proof, and one resume past Q42 counts the attempt as failed; (6) a power cut simulated by dropping every unflushed line after step 11: the run does not pause with "changed outside Atlas"; (7) a power cut between steps 5 and 8: at most one agent alive and two started in total, under two attempt ids, and the first is shown as "ended with the machine; whether it started is not known", never "did not start" ([detail/crash-table.md](detail/crash-table.md) 3); (8) the restart guard restarts the supervisor while its `agent_start` waits on a card: the query answers `Waiting`, no second card is made, and the person's press starts the agent under the reserved id (crash-table 3.1); (9) the counters file is put back from a copy taken before the run: the run pauses and reserves nothing; a crash between the keychain write and the file does the same; (10) narrow the setting, then resume an interrupted attempt: the resumed agent's next write gets a card (turn-engine.md 2.3.1). Then, on the fleet fixture with a scripted planner: Q20 holds; the breaker opens after the third failed attempt and no operation closes it; with an empty report queue no model is called; the restart guard restarts the supervisor and each task agent's mandate is as it was (turn-engine.md 2.3.1); withdraw the bot during a live run: no step is reserved after it, a task agent's next write gets a card, the run's waiting cards are refused, and no due run starts (R-BOT-5, turn-engine.md 2.3.2) |
| Record | D3 (decided). D5 as decided keeps today's scope, so in this slice every act a run asks for but a vault Markdown write is a card. Widening a cell needs a record of its own, decided when this slice is built |
| Rollback | bots are off unless a person allows one; revert |
| Deletes | nothing |
| On Linux, Windows | load is not read on Linux and Windows, so admission uses free memory alone and says load is not read |
| Size | L |

| | **S23. Playbooks and the planner's tools** |
|---|---|
| Does | a playbook is a Markdown file; `pnpm playbook:new`, `playbook:check`; the planner is given the catalogue of the running build; `model-providers` gets its rows and the page's provider lists become generated. Adds T12 and T14 |
| Owns | new crate `model-providers`; `standing-work/src/playbooks/` |
| Fails today | a playbook that names an operation the catalogue does not hold is loaded with that name skipped and named (T14). Adding a provider that speaks an existing dialect touches one row and two golden files (Q24) |
| Rollback | revert |
| Deletes | the page's provider lists |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S24. The fleet gate** (dropped as a slice) |
|---|---|
| Dropped | its own probe, a planted second process listing per round, already fails two tests of `machine-facts`, which ask for exactly one, so a round that lists nothing fails too. What no test counts yet (Git at 50 worktrees, the fact sheet's bytes, keepers) belongs to S07, S08 and S20, and each brings its count |
| Comes back | with the first slice that runs agents with no page (S16) or a keeper (S20) |

### The app crate, and small features

Atlas will gain a great many small features, built by agents in parallel, and will drop some again.
The structure is right when a small feature costs the same with ten times as many beside it, and when
taking it out leaves nothing behind. A trial of 2026-12-24 made the same changes in the old way and the
new one ([the change trial](../experiments/2026-12-24-architecture-change-trial.md)), and a review of
the same day read the plan against the code. The new way caught more of the planted mistakes (four of
five against two), and most checks took as long with 120 operations more, though a rebuild rose from
8.0 s to 10.9 s. It was not cheaper: it took more changed lines in all three changes, and it lost the
trial by the rule written before the start. A new failure took eight files against seven, and no check
asked for its sentence. These slices close that.

| What is measured | On 2026-12-24 | Reached when |
|---|---|---|
| files every new operation shares with the others | 3, and 4 message files with a new code | none is edited by hand |
| two operations of one domain, made apart and merged | 7 files in conflict, none settled by a tool | none, or settled by the generator |
| a failure code misspelt or left without a sentence | nothing notices | the page's type check and a contract test |
| a whole small feature taken out | 18 files deleted, 19 edited, 5 stored keys left on the disk | its folder and one line; nothing left |
| app modules in one dependency cycle | 19 of 45 | 0 (S31) |
| edges between the app's domains, without those that end in a leaf helper | 103 before S31, 79 after it | each falls as a domain leaves |
| references past another module's front door | 175 of 652 | 0 for the modules of S33 |

S31, which unties the cycle, comes first. S33 to S35 follow it before S06; S34 needs nothing and may
start at once. S32 was dropped.

| | **S32. Dropped on 2026-12-24: foundation crates for the modules that need no other** |
|---|---|
| Was to | move the app's leaf modules (`blocking`, `verbatim`, `home` and their like) into foundation crates in one slice |
| Dropped because | it frees no slice: S33 needs private modules, not crates, and each later slice needs two or three of the helpers. They are 1% of the app crate's lines, so a compile saves about as much, and `verbatim`, `directory_handles`, `home` and `lower_hex` alone are named in 142 files. A crate is created by its first user (section 1, rule 6) |
| In its place | the slice that takes a domain out of the app crate first moves the helpers that domain needs, one commit for each, to the place below. No new crate is needed |
| Would change this | a second crate copies a helper because it cannot reach the app's; or `llm` is to leave the app crate next, and then its helpers move in that slice's first commits |

| Module | Place | Slice |
|---|---|---|
| `verbatim`, `directory_handles`, the app's `confined_files` | `confined-files` | the first crate that needs one |
| `lower_hex` | `hex_digest` of `confined-files`, widened to any length | with the row above |
| `home` | `machine-calls` | S07, or S09's resolver if it is reopened |
| `rfc3339` | `rfc3339-time`: it needs a library, and `iso-time` takes none | the first area that needs it (S40) |
| `child_process` | `machine-calls` | S07, with the Git runner |
| `blocking` | `actor-kit`, as `run_blocking` of C4, and `command-pool` on Tauri's runtime | the first slice that needs it outside the app crate |
| `terminal_profiles` | `machine-calls`, beside `home` | S40, before the areas that read it leave |
| `system_calls` | each part to what it is about: the window, `llm`, `confined-files`, `machine-calls` | with its user |
| `coded_error` | stays: a crate returns a typed error, and the app names the code | none |

| | **S33. One front door for each module others use** |
|---|---|
| Does | `vault`, `llm` and `git` first: what others may use is named at the module's top, and everything below is private, so the compiler refuses the rest. A caller that needs more gets an answer from the module, not its parts |
| Needs | S31 |
| Fails today | `vault` is reached by 25 paths from 17 modules, 47 of 58 references past its top. A planted reference to an inner module does not compile afterwards |
| Rollback | revert |
| Deletes | `pub(crate)` on every inner module of the three |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S34. A small operation touches its own files** |
|---|---|
| Does | five parts, each a pull request of its own: (1) the contract names each operation's failure codes as a closed set, and the sentence contract test reads them (R-ERR-12 and R-PAGE-6, brought forward from S10); (2) one line registers an operation: its module, its entry and its page types; (3) the lists merge by keeping both sides, and `conflicts:resolve` writes the contract files again; (4) the typed fake of [ai-extension.md](ai-extension.md) 3.1; (5) a test says in its own file that it needs isolation |
| Fails today | a misspelt code compiles; a code without a sentence passes; two operations of one domain made on two branches conflict in seven files |
| Rollback | revert, part by part |
| Deletes | the second, third and fourth place an operation is registered |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S35. A feature stands in one folder and leaves whole** |
|---|---|
| Does | a design note first, then one feature as the pattern: its folder declares its settings rows, stored keys, messages and where the shell shows it, and the registries read that. What others use of it moves out first (`chat-waits`, `open-where-waiting`). A key whose feature is gone is removed 30 days after the first start without it. The features after it follow when they are next changed; none is moved for its own sake |
| Built | parts 1 to 4, the page, and part 5, the Rust side. The borrowed parts are in `src/shared/lib/agent-chat/`; `src/features/listed/list.ts` names a feature by one line; the shell, the settings sheet and the clearing of stored keys read it, each feature's words are in its folder, and the background notices are the first on it. Their Rust stands in `src-tauri/src/features/`, one line of `features.rs`, with four operations. How to add and remove one is [small-features.md](small-features.md) |
| Accepted | a clock set 30 days ahead clears a retired feature's keys early; an older build does not know a moved key and shows the default. Two builds of one version number that list different features count as the same build |
| Left | S10 gives the cue its row in the table of who may ask what, and a feature its first act. Each feature's words are one more small file read at every start: when a start shows it, join them into one file for each language |
| Needs | S31 and S34 for part 5, both done |
| Fails today | taking out the background notices edits 19 files and leaves five keys on the disk. Afterwards: delete the folder and its line, every check passes, the keys are gone 30 days after the first start without it, and a revert brings it back whole after unrelated work |
| Rollback | revert |
| Deletes | the feature's lines in the shared lists |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S36. Git takes turns** |
|---|---|
| Does | two parts. **Restore keeps the text it replaces**, as Discard does, and offers Put back. **19 commands take a turn**, one line each: pull, push, fetch, commit, discard, put back, merge, conflict, the recheck and its recovery, the remote and the identity, and those of a fix that write (S12 adds its own). They stay commands. Push compares branch, head and upstream already, and Discard, Merge abort and Settle hold more than the door gives |
| Needs | turns for the second part; the first needs nothing |
| Fails today | a Pull pressed while a commit runs its hook: it runs after the commit. A quit during a Git write: it is waited for. Restore over an uncommitted line, then Put back: the line is there |
| Rollback | revert, each part by itself |
| Deletes | Git's three tables of who may change what: `held_text/only_act.rs`, `recheck/turn.rs` and the refusal in `repository_commit/running.rs` |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S37. A deleted project comes back** |
|---|---|
| Does | the project page offers Undo after Delete, as the map, the documents page and the automations do. No command of the person's folder becomes an act: a save, a removal and a ruling already state what they replace and are refused when it changed |
| Needs | nothing |
| Fails today | delete a project, press Undo: the bytes are the same |
| Rollback | revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | S |

| | **S38. What guards the app crate's code goes with it** |
|---|---|
| Does | before any module leaves: the refusals of `src-tauri/clippy.toml` (a folder opened without a grant, an HTTP body sent outside `llm`, a wait without an end, a signal to a bare process id) hold in every crate that takes the app's code; the check for security surfaces names what the code is, not `src-tauri/src/`; the count of locks and thread starts covers those crates; a crate is tested on the systems its code was tested on. `pnpm review:facts` says what a change adds to each module of the app crate |
| Needs | nothing |
| Fails today | plant `VaultRoot::of_real_path` in a crate beside the app: no lint refuses it; change a file of the grant after a move: no security review is asked |
| Rollback | revert |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S39. What asks a model leaves** |
|---|---|
| Does | the helpers it needs go to the crates S32 names, one commit each; then the half of `llm` that the others stand on, `llm_audit` and `secrets` leave as `model-calls`. The commands stay in the app as thin wrappers, so names and rights do not change. It is the pilot: it is measured before and after by the rows of [layers.md](layers.md) 4.4, and the series stops here if they fail |
| Needs | S38, and the measurement of which module costs a build most |
| Fails today | one line changed in `llm` compiles the whole app before its test runs |
| Rollback | revert, while nothing later stands on it |
| Deletes | their rows on the lists of modules and edges |
| On Linux, Windows | the same on all three |
| Size | M |

| | **S40. The other crates leave, side by side** |
|---|---|
| Does | one crate a pull request, by the table and the order of [layers.md](layers.md) 4.4: `granted-vault`; the thin edges go down; `git-calls` and `connected-code`; the areas on them. Each moves whole, with no edit but paths and visibility, and is announced to the sessions at work in it. A rule that lets the edges between areas only shrink comes with the thin edges; what an area may name of `model-calls` is held (T24) before the first area that uses it leaves |
| Needs | S39 passed; the owner's word was given on 2026-12-25 |
| Stands today | all eleven areas have left the app crate, and the lists `modules` and `edges` are gone |
| Rollback | last in, first out |
| Deletes | the lists `modules` and `edges`, with their rule |
| On Linux, Windows | the same on all three |
| Size | L |

| | **S41. The largest are cut inside** |
|---|---|
| Does | the grant goes under its search index; *Git review* and *work screen* part into about five crates. Each part states what it was `cut_from`, and by that opens no edge its area did not have (R17, [layers.md](layers.md) 4.4) |
| Needs | the crate has left (S39, S40) |
| Failed before | one line changed in *Git review* compiled 58,565 lines with tests |
| Stands today | *Git review* is five crates, *work screen* seven, `granted-vault` and `agent-hosting` two each |
| Rollback | last in, first out |
| Deletes | nothing |
| On Linux, Windows | the same on all three |
| Size | L |

**How S38 to S41 are judged.** Written on 2026-12-26, when a pilot alone (`model-calls`) had left, so that the result cannot choose
its own measure. *Before* is `e02cdc8fae`, the last commit with every module in the app crate; *after* is `main`
when S41 has landed. Both are built in turn on the same quiet machine, three rounds each, and counted in
processor instructions beside the seconds. The `tech-writer` writes one post in `docs/experiments/`, also when a
row fails.

| Question | Measure | A large effect | None |
|---|---|---|---|
| Is work inside an area quicker? | one changed line in each area to its built tests, the median of the areas | a tenth of *before*, or less | more than three quarters |
| Is a real change quicker? | the last 20 landed changes that touch the app's Rust, drawn before the measurement: the app built again, then the tests of what each touched | a tenth of *before* at the median, or less | less than 10 % saved |
| Is a feature cheaper to add and to take out? | the change trial once more, by an agent that built none of this | fewer files edited outside the feature, and no more tokens | the same or more |
| What did it cost? | a build from nothing; the app's start and its size | — | more than 5 % dearer stops the series |
| Is anything lost? | tests by name, commands and operations by name, a walk of each moved area | — | one is missing |

The replay over lines in [layers.md](layers.md) 4.4 warns of the likely limit: with every crate of the workspace counted,
a typical change compiles as much as before.
The owner asks for nine tenths less (2026-12-26). The crates alone do not promise that for a real change, so what else
it takes is looked for before the remaining areas are cut, and a result between the two marks is reported as what it is.

**The result** (2026-12-26, [the post](../experiments/2026-12-26-what-cutting-the-app-crate-bought.md)): work inside an area went from
10.4 to 2.1 s, between the marks; a real change builds the app no quicker, a feature is no cheaper, and nothing is lost. A build from
nothing takes 6 % more instructions for the app and 20 % more for the tests after it, so that row fails: no further crate is cut for
speed until it is back within its mark.

### What a slice that moves a family must show

Every slice that moves a family of commands behind the dispatcher adds these lines to its
acceptance, beside its own "Fails today" test.

| It must show | By |
|---|---|
| names on the old handler list fall by exactly the family's count | ratchet R1 |
| if the family leaves the app crate: every script, workflow and test that names its old path names the new one, and none of them now reads nothing | a search for the old path, in the pull request |
| hand-written bridge types fall by the family's count; its bridge file is deleted, not emptied | ratchet R2 |
| no new edge inside the app crate; the family's own edges leave the list | ratchet R11 |
| every fake of the family goes through the typed helper | the page's type check |
| generated files are current, and only the family's domain changed | test T5, budget Q37 |
| its first new operation was written from the scaffold, and the scaffold's dry run equals the budget | budget Q24, test T15 |
| the time from scaffold to a green check, written once into the slice's walk | evidence, never a gate |

## 4. Where the control tower's product slices land

The Running spec's build order is unchanged. Each of its slices now names what it stands on.

| Running slice | Stands on |
|---|---|
| 1. What each agent is doing; answer Atlas's own | being built now on today's commands; it moves under the owners when S09's resolver or S08 is reopened, with no change a person sees |
| 2. Every agent on this Mac | S08, refused for now |
| 3. Jobs and the computer: ports, Stop | S11 |
| 4. Worktrees managed | S12 |
| 5. Manage agents: end one, start one here | S17 |
| 6. Review one unmerged branch | S12 (a fetch) |
| 7. Programs no agent started; a second agent program's records | S09 (an adapter) |

Workshop terminals (the core spec's steps 1 to 3, [the Workshop terminals spec](../specs/2026-12-01-workshop-terminals.md))
remain their own track. They plug into the same parts: a terminal session is a hosted agent with a
keeper of the terminal kind (S20), its hook words are one more word an agent says of itself (S09), and its acts
pass the door (S10).

## 5. What each invariant waits for

| Invariant | First held from |
|---|---|
| I13 | today (`family_boundary.rs`) |
| I5 for processes | S03 |
| I3 | S04 |
| I10 | S05a for every fetch, S05c for the service crates |
| I1, I17 | S05c for the process list and the service crates; I1 for load S05d; the clock port of I17 comes with the first part that must see a sleep |
| I16 | the first slice with an inbox, S16 |
| I7, I9 | S08, if it is reopened |
| I4 | S09, for the roll of agents and the session lists |
| I11 | S04 (the list and its inventory test), S25 (T22 for the files it owns), S29 (the owners it left); the two round files with S16 |
| I5, I6 | S10 |
| I14 | S17a, with the second kind of caller |
| I2 | S10 (Cleanup), S11 (a dev server's stop) and S12 (a fix's worktree) for what has no way back; S36 for the turns of Git; a person's file states what it replaces today |
| I8 | S16, complete at S18 |
| I15 | S22 |
| I12 | S20 |

## Revisions

- 2026-12-26: S49a is built. The settings file of a run names twelve hooks, one thread hears them for every terminal, and a
  task's agents have a conversation each, streamed as `task_talk`. A question's answer goes through the fold, and a full disk
  lets no leave go. `StopFailure` joined the hooks, since a turn that failed read as unknown without it. Every report of the
  made-up task was lost and was heard late in turn: no run claims something false. Two losses at once were not tried, and
  no real Claude Code was started. S49b still owes sending a message, Stop and the terminal's switch.
- 2026-12-26: S49 to S52 are planned and come before S42. The seam between a conversation and its runner was built twice and
  measured (decision `0dfee3d5`). Of a task with 9 true rows, the terminal posing as a program of the protocol
  showed 4 and the fold 9; with one hook lost, 5 of 17 runs claimed something false, against none. turn-engine.md 2.2 had said
  that a `Runner` trait was there; it was not.
- 2026-12-26: S42 to S48 are planned. S18 deletes a client that nine kinds of panel still use, and named folders the
  cards still read.
  - One road goes away with them: today a round's rule that answers with a text allows a request before the judge and
    before *Ask before every write* are asked (`permissions/ask-permission.ts`). In the engine no text decides.
  - The built-in agent's loop does not join the engine now. It already asks the same judge; it would put 8,601 lines
    behind an engine that mostly speaks a protocol it does not use. It comes when a scheduled job runs on that agent.
- 2026-12-26: `confined-files` stays one crate. About 70 crates stand above it, so it looked like the next cut. The
  last 100 landed changes that touch Rust were replayed over the crate graph with each way of dividing it, by a model
  that lies within 3 units of the builds really measured.
  - The best division compiles 4.2 % fewer units in sum and the same 32 at the median; over the 200 changes before
    those it gains nothing. Had the crate never changed at all, the sum would be 19 % lower.
  - Thirteen of its modules need one another in a circle, and what changes in it moves from month to month. Dividing
    it would also make crate-private ways to open a file public.
  - `atlas-contract`, `machine-calls` and `hardened-git` were counted the same way: none pays for a crate either.
  - What is left to take: `session-signals` names `confined-files` for one call, and without it the sum falls about
    1 % in all three windows. Nothing was compiled for these figures.
  - Falsifier: a division that takes 10 % off the sum of a later 100 changes that it was not fitted to.
- 2026-12-26: an audit read the package against the code. S16 is built and its switch is on for no program, so
  README, `turn-engine.md`, `concurrency.md`, `processes.md` and `layers.md` now say what runs. Two things were left
  on a slice that is called built: the round files the page still parses (`rounds.json`, `map-check-schedule.json`)
  wait for the clock in Rust, which is S22's. And S18 deletes the page's client, which the conversations with a
  screen's own rules (library, organization, rounds, fixes) still run on: S42 to S48 move them first.
- 2026-12-22: the build of wave 1 (S01, S02, S03, S25, S26, S27) and the plan of wave 2 (S04, S28)
  settled these points the entries above left open.
  - `llm-audit.jsonl`'s closing line moves from S25 to S28. The page's reader
    (`llm-audit-log.ts`) pairs only start and close lines of downloads; a chat closing line written
    before S28 changes that reader would show each request twice, so S25 could not ship alone.
  - T22 runs before `app-files.toml` exists. S25 writes each case as an
    `a_newer_<file>_is_kept_as_it_is` test in its owner's module; S04's inventory test then fails
    for every record, derived or log line of `app-files.toml` that has no such case.
  - A file with no format field today (the recheck journal, an undo record) reads a missing
    `format` as 1. A damaged record is set aside beside itself, never deleted.
  - R-CFG-3 meets decision a5248290 (Improve "on once a repository is connected, after a one-line
    notice") this way: the stored switch has no value until someone chooses, the first-check
    notice is the choice that writes it on, and nothing starts before it.
  - The Windows job object began in the app crate, because `machine-calls` arrived only in S05b,
    which moved it there with its system calls (`machine-calls/src/{job,windows}.rs`). `hardened-git` takes a spawn hook and knows nothing of Windows.
  - S04's compile-fail tests are rustdoc `compile_fail` blocks in `atlas-contract`, not a new
    dependency. Generated TypeScript comes from the existing `ts-rs` into `src/shared/contract/`.
  - `app-files.toml` is `src-tauri/app-files.toml`. Operations inside the app crate follow
    `<module>/operations.rs` and `<module>/operations/<name>.rs`; S04 sets it and S28 uses it.
  - `atlas-contract` and `act-door` are `kind = "foundation"`, `domain = "shared"`; the crate
    register of crates and routes is regenerated by its test, never edited by hand.
- 2026-12-22: `topics!` and its compile-fail test (I7) move from S04 to S05. S04 declares only
  fetches, so its topic list would be a public item that no shipped code names, which
  `unread-rust-code.contract.test.ts` refuses. S05 makes the first owner whose facts change, and
  R-NAME-8, the rule about topic names, is planned there too.
- 2026-12-22: S29 is added after S04, beside S28. S04's `app-files.toml` holds 38 lines of Atlas's
  own formats with no case of T22: one waits for S10, eight for S28, and 29 belonged to no slice.
  They get one of their own, with the consent files and the undo store first, because only those
  lose what a person cannot get back. Until then each stands in `NO_CASE_YET` of
  `source-rules/tests/app_files_inventory/newer_cases.rs`, whose counts only fall.
- 2026-12-24: the design review of S04 part 2 (Running's twelve reads in the catalogue) settled these.
  - A command, its wrapper and its line on the handler list go in the commit that adds its
    operation. The first version kept all twelve beside the catalogue, where nothing could reach
    them, and compared the two in tests that ran one function twice: inverted steps, dropped
    session pids and a field's swapped sides passed.
  - `Fetch` has no deadline, ceiling or cancel handle yet. [processes.md](processes.md) 4 and
    [ai-extension.md](ai-extension.md) 1 promise both and no slice owned them; S05 does now.
  - S05's design note first settles how load becomes a query (its "Does" row says what stands in
    the way).
  - On the wire a read resolves with its bare value and rejects with its failure; the page's one
    `call` turns both into a `Reply`. [acts.md](acts.md) 2 said the JSON never changes while
    [detail/errors.md](detail/errors.md) 3 and 11 and R-PAGE-4 wrapped every reply; those now say the
    same. The failure object still arrives with S05 for reads and S10 for acts; until then `call`
    passes on what the wire gives, a value or a rejection with the code.
  - `SUMMARY` joins `Operation` in S04 part 3b, with `catalogue:find`, before S28.
  - Debt: all twelve reads declare that they cannot fail (`Infallible`), and ten turn a typed
    `Unread` into `null`, because today's JSON says no more. It is due when a read first rejects
    with a typed failure.
- 2026-12-24: S05 is five parts, S05a to S05e, by [its design](../specs/2026-12-24-s05-one-owner-for-this-computer.md);
  that file has the measurements.
  - Load and the process reads stay fetches in S05; each read becomes a query with its signal in S08.
  - No actor, inbox, restart guard or clock trait is built in S05. A sampled source has an owner that
    is a value behind a short lock, and its lane rests longer after each miss. C2, I16, R-EVT-1,
    R-EVT-5 and R-PROC-2 wait for the first slice with an inbox (S09 or S10); C6, R-LIFE-1 and
    R-LIFE-2 for S10.
  - `topics!` and I7 move to S06, whose lease is the first reader of a topic; T8, Q44 and R-OBS-5 to
    S08; R-TEST-2 to S19; R-LIFE-7 and the twenty wire rules to S28, whose wire types are the first
    new ones.
  - The failure object for reads arrives with S28 and its wire rules, not with S05; acts bring theirs
    in S10.
  - A newer fetch does not cancel an older one: the command lines of Running are asked for all at
    once, and the rule would have cancelled all but the last.
  - S05a, as built: `SUMMARY` came with it, so each operation file changes once; `catalogue:find`
    stays in S04 part 3b. A failure has its class now, and the failure object is still to come. What
    a late read had not read is unknown for that answer only. The twelve
    deadlines are proposals until the logged times say otherwise.
  - S05a, after review: a whole read that failed because one part was late lost more than it
    protected. One commit Git could not open emptied the board of a repository, and the next ask
    began again from nothing. So a part has a share of the deadline, what Git answered is kept, and
    the board says whether it is whole (`whole`), on which the page asks for the rest. Slots are by
    subject, because one dead repository took both slots of every other one.
  - S05a, after a second review: one worktree's activity has `whole` too, and answers its commits when
    its files are late, because a push question showed the count of the last read in time.
  - S04 part 3b, as built: the catalogue has no JSON file; the page's generated types carry each
    summary, and `catalogue:find` reads those. One operation is 2 new files and 6 lines in 2 files,
    not 1 line: Q24 is corrected. The lists R1 and R11 compare hold names, in
    `src-tauri/shrinking-lists.toml`, because a count hides one new edge behind one that went. A
    moved command keeps a name with a verb first, on the list `kept_names`. S05e no longer teaches
    `weakened-checks.mjs` about `#[expect(`: part 3b did. After its review: R2 counts 400 types, not
    348, found by what crosses to Rust and not by a file's name; the shell commands are named on a
    list; R11 counts no mutual pairs, because a new edge fails already.
- 2026-12-24: S28 is six parts, S28a to S28f, by [its design](../specs/2026-12-24-s28-the-pages-own-vault-files.md).
  - It moves reads and the two logs, not all eight files. A legacy write command is refused by
    `shrinking-lists.toml` and undone by S10, so `connectors.json` gets a slice of its own after S10
    (S30) and the two round files go with their runner in S19.
  - The entry said `audit_read.rs` reads both logs by four commands. It reads `llm-audit.jsonl` alone,
    by five; `activity.jsonl` has `read_vault_text_tail`.
  - No operation of S28 takes a path inside the vault, so `RelativePath` lands with the first that does.
  - R-VAL-3, R-TEST-3, R-PAGE-3 and R15 are withdrawn: no input of S28 has a number to clamp, and the
    generated types already refuse a wrong fake when the page compiles.
  - `agent-activity.json` is scratch, not a record: it is rewritten in each turn and stale after five
    minutes, and the same build's server reads it.
  - S28a, as built, is in the design's Revisions: what the attribute writes needs neither serde nor
    `ts-rs` in the crate it stands in, and twenty-three shapes are held instead of fourteen.
- 2026-12-24: S29 is built in two parts. Part 1 holds every row of its table down to `bin/` and
  `.atlas-signed-in-here`; its "today" column is what an older build did before it. Part 2, after
  S28, holds the source briefing's `llm-audit.jsonl` and the last two rows, which stay in
  `NO_CASE_YET`. Three choices the table left open:
  - Improve's four files name each other, so one of them written by a newer Atlas keeps the
    repository's whole folder until the person deletes the history or takes the folder off the
    list. Delete then removes that repository's folder whole, dismissals included.
  - The undo scan, the pull request copies and the built-in model keep their places as format 1. A
    build before this slice empties `models/bge-m3` of names it does not know, so a later model's
    folder stands beside it, never inside it.
  - The 30-day removal of Q53 for the undo scan, the pull request copies, the model and the last
    places is `format_folders.rs` in `confined-files`. The derived index keeps its own, which
    takes each index's writer lock (`vault-index/src/formats.rs`).
- 2026-12-24: the review of S29 part 1 found that a read that failed was taken for an absent file
  and written over. `read_stored` and `replace_stored` (`confined-files/src/stored_record.rs`) now
  hold the rule for every whole-file record of app data the slice owns: a failed read gives nothing
  to save with. The grant lists are saved as a change to the file, never from memory, and an
  `index.txt` is a newer Atlas's only by a first line `format N`, not by any line that does not
  parse, which stopped every sweep after one crash.
- 2026-12-24: two faults older than S29 go to its part 2, as they need their own tests. A folder
  chosen in this launch stays in `granted-vault-roots.json` when it is taken off the list, so the
  next launch grants it again; the removal must reach the file while the grant of the running
  launch stays (`granted-vault/src/taking_off.rs`, `forget_folder`). A folder taken off the list and chosen again
  during one agent turn loses that turn's undo when the turn ends (`agent-undo`,
  `forget_when_closed`).
- 2026-12-24: S05c, as built.
  - A lane is also its owner: `Lane` keeps the last reading and says how it is known. The sketch's
    separate `Owner`, `Facts` and `Moment` had nothing to do for a table that each reading replaces
    whole. S05d adds what load needs, a reading that follows another.
  - `Why` gained `late`, `failed` and `stopped`. The page treats each like a refusal, and says of
    `stopped` that Atlas has to be opened again, because nothing restarts a lane whose own task died.
  - The port gained `login_parent`, so the owner reads the terminal's `login` with the listing and the
    cache `HOPS` had no reason left.
  - R-PROC-1 moved to S08 with the first query of an owner; R-EVT-3 to S09 with the first fold;
    R-ERR-10, R-OBS-2 and R-OBS-6 to S09, as this slice writes no log line; the rule-crate half of
    R-TEST-1 to S09, because no `Clock` exists to name.
  - R8 is a list of names, not four numbers: a number hides one new lock behind one that went.
  - S05c, after review: a table may be older than the end of a conversation Atlas ran, and its agent
    then read as one outside Atlas. The registry keeps each ended key as long as a table can be told
    (Q57). The session list answers `refused` and not `read` when its processes are not from now.
- 2026-12-24: S05d, as built.
  - `Source::read` is given the reading before it and the time between their beginnings
    (`actor_kit::Earlier`). That was all a rate needed: the sketch's `Moment` and clock stayed out, as
    did a type for a repository or a lease, which would have had no user before S06.
  - No lane exists until load is switched on. So "unread" and "off" are one state, and off is waiting
    for the lane to end. It does not wait longer than a read may take (Q58), so a read that hangs
    cannot hold the switch; nobody is told what that read finds.
  - Load's own port, `Resources`, stands beside `Processes` in `machine-calls`, held by one table of
    cases for both sources. The table found that an ended process keeps its time until its parent
    waits for it.
  - Whether a process ended is asked of its key and not of the table, which may be a second old: a
    program that ended since would else have its time given twice.
  - A folder is no longer read again for each stop offer: the table has it. The stop itself reads it
    again before it signals. Its listings stand in `work_status::process_signal` (R4: still 17 names).
  - An offer now outlives an ask about another repository, and goes ten seconds after the last ask
    about its own. A stop whose every look was refused is told as asked for and not checked.
  - Load answers a late or failed read by its reason. A late one is refused as late, so the page keeps
    what it showed; `null` means switched off or not granted, and no longer "another sample runs".
  - S05d, after review: what a read needs of another owner is waited for before it begins
    (`Source::needs`). So the time between two readings leaves out the wait for a table, a table that
    does not come lengthens no rest of load's, and the wait holds no thread.
  - After off during a read that hangs, on starts no lane until that read returned; until then load is
    late. A program's arguments have a port of their own, `ProgramArguments`, which only the reading of
    load names. The page sends "off" when its last screen with load on goes, not when another
    repository's takes its place.
- 2026-12-24: S28b, as built, is in [its design's](../specs/2026-12-24-s28-the-pages-own-vault-files.md)
  Revisions. R-VAL-4 and R-ERR-3 move to S10: a read's failure has no details yet, so neither
  `field`, `rule` and `limit` nor the `Detail` bound has a place to stand.
- 2026-12-24: S28c, as built, is in the same Revisions. The `app-closing` half of R-LIFE-7 moves to
  S10, whose door is the first that closes. T22 of `activity.jsonl` counts the lines of a newer format;
  no screen says the number yet.
- 2026-12-24: S28d, as built, is in the same Revisions. T22 of `llm-audit.jsonl` counts the lines of a
  newer format, and the Models screen says the number, and that of the damaged ones.
  The writer adds to the reserved line instead of writing it again, and a cut last line no longer
  swallows the next record, so S28e has only the closing line of its own.
- 2026-12-24: S28e, as built, is in the same Revisions; the format is in
  [its decision](../records/decisions/2026-12-24-sent-request-ends-in-its-own-line-96f0f206-bf8e-4d7c-b00e-16fe5c1d0da2.md).
- 2026-12-24: S28f, as built, is in the same Revisions, and S28 is done. T22 holds for
  `rounds-ledger.jsonl`, `map-check-result.json` and the source briefing's `llm-audit.jsonl`, so S28 has
  no line in `NO_CASE_YET`. Three files the page parses belong to no slice; its test names them.
- 2026-12-24: S28g, added after the review of S28f, as built, is in the same Revisions. It takes those three
  files, and S28 is done with it.
- 2026-12-24: S05e, as built. The rules stand in `structure_rules`, not in a contract test, because
  the reader of shipped code and the shrinking lists are there. The tree held 69 `mod.rs`, 111
  `#[allow]`, 8 named events and 23 golden switches. R-TEST-10 judges only a `tests/` file with a
  module's name: no source says whether `vault-edit/tests/whole_keys.rs` asks about one module, and
  about 750 files under `src/` hold tests in another of the four placements.
- 2026-12-24: S29 part 2, as built. The last two rows of its table and the two older faults have
  their tests, and the S29 list of `NO_CASE_YET` is gone. The source briefing's `llm-audit.jsonl`
  moves to S28's list, as S28d and S28e change that log.
  - Newer lines have no cap in `map-analysis.jsonl` and `acp-work.jsonl`: an older build cannot tell
    which of them may go.
  - A folder chosen again during a turn keeps that turn's undo alone. What the person asked to be
    deleted before it, earlier turns and other conversations, still goes when the turn ends.
  - After review: a removal takes the recorded root above the folder too, as Atlas opens the map inside
    the folder picked, and records the folders that stay in its place (`granted-vault/src/grants/narrowing.rs`).
    A newer Atlas's list is searched for any path that grants the folder, whatever its shape. A
    launch deletes only the undo stores a removal marked, never one the list merely lacks.
- 2026-12-24: S31, a new slice, as built. The review of the architecture found the app crate's modules
  tied in one knot, so no family could leave it alone.
  - Before: 219 edges, 19 modules in one cycle, 14 mutual pairs. After: 196 edges, none, none. No edge
    is new, and no two modules were merged to hide one.
  - Most edges went by moving a thing down: where a program is found (`machine-calls`), which project
    a vault was opened for, a binding's meaning and the place of the undo stores (`vault`). Six files
    that answer for the folder a window holds moved from `vault` up to `open_vault`.
  - The root passes in what runs rather than what is: Git's lookup for the grants, the listener of the
    folder watcher, the Improve history to forget, the end of a fix's chat, the smoke test's grant and
    what a panic may not quote. `llm::FolderSide` is the one trait: a turn takes the
    folder and seven answers of its tools, and tests give it a stand-in child.
  - One log line changed its target: "a rename that stopped left its new file" is now from
    `open_vault::edit`, and was from `vault::edit`. Its words are the same.
- 2026-12-24: two checks of the plan before its large steps, by people who did not write it. A review
  read it against the code and Git's history; a trial made four changes in the old way and the new.
  - The structure stays, for what it catches and not yet for what it costs. S31 to S37 are new: the
    cycle of modules, the foundation crates, front doors, a small feature in and out, and the acts of
    Git and the vault. The plan had named 3 of 291 old commands.
  - Cancel had two designs that could not both hold. It is one now, and it is what the app does today:
    ask the agent, and end the process after Q47 (R-PROC-4).
  - S14's test asked the published library for bytes it does not promise; it asks for meaning now.
  - S13 keeps what takes something away and leaves preferences out. S22 and S23 wait for a user.
  - Rules 11 to 13 of section 1: land within a day, finish a family, and add a check after a fault.
- 2026-12-24: S35, parts 1 to 3, as built.
  - One object per feature and one list, not one list per place: the notices' page side stood in five
    shared files, and two of those five conflicted when a removal was reverted.
  - A stored key outlives its feature by 30 days, where the plan said one start. Features go in and out,
    and stable and beta read one storage, so clearing at once would turn muted notices on again. The count
    starts at the first start without the feature: a month away from Atlas takes nothing.
  - The keys start with `atlas.feature.<id>.` (R-CFG-9). The notices' five choices moved to them once.
  - An older build does not know the moved keys: opened again, it shows the notices' defaults.
- 2026-12-24: S35, closed before a second feature joins.
  - A feature that threw took the whole app down at every start. Each part has its own boundary now.
  - A feature's row says that its value was changed, which it could not. A plain switch is one line, and the
    notices' 84 lines of reading and writing five of them are gone.
  - The list merges by `merge=union` under a T1 of the page's own, since T1 reads Rust alone. In a scratch
    clone, two branches that each added a feature met in `list.ts` before and not after.
  - A build older than the newest that has started neither counts nor clears: it may never have known the
    feature. The types a declaration needs stand in `shared`, and `runs` is an interface there.
- 2026-12-24: S35, part 4, as built. The composer and the page read `src/features/*/messages/` beside
  `messages/`, so a feature needs no line in `LAYOUT_NAMESPACES` and no file in four shared folders. In a
  scratch clone, two branches that each added a feature with a setting and its words merged with no
  conflict; before, they met in `LAYOUT_NAMESPACES`.
  - Taking the notices' page side out leaves three lines, each named by a check but the last: the old
    keys in the scope registry, one hand-written wire type (part 5) and a test's line in `vitest.config.ts`.
  - The commit hook's check of message files had never run on macOS. It does now.
- 2026-12-24: S35, part 5, as built. The Rust side of a feature is one folder and one line of `features.rs`,
  a fifth place in the app crate. The notices' four commands are two queries and two cues.
  - A cue is new: a small effect on the person's screen that keeps nothing. As acts, the notices would have
    waited for S10; as fetches, two of them would have been called reads. S10 owes the cue its row in the
    table of who may ask what.
  - The notices' Rust was named in eight shared files. Left are its line in the list and the
    crate only it uses. Its page types join the typed `call` from its own folder, its
    failure has its sentence there, and it brings its own plugin. Why a query or a cue never waits stands in
    its file, where one list for all of them was.
  - In a scratch clone the notices went out with their folders, two lines and what three checks named: the
    crate only they used (T25), its licence texts, and the row they then had in `surfaces.md`. Every check passed, and
    the revert after another feature had joined had no conflict and gave the files back unchanged.
  - Two branches that each added a feature with a Rust side changed two shared files by one line each and
    merged without a hand.
  - Its review found that a cue's own file was read and what stands behind its `Needs` was not, so a cue could
    remove a file. The feature's whole folder is read now, and of the app it uses a list of three names.
  - The notices' row left `surfaces.md`. A row for each feature would be read by every agent that opens
    a Rust file, and `features.rs` and the generated types say the same.
  - A feature drawn on one screen may be imported by that one file, inside a `FeaturePart`. Before, the page
    told a person to import it and the test refused it once it had a setting.
  - Following the page as a newcomer, for a feature with one read, one setting and one button, found that the
    type check of the tests did not know a feature's operations unless a file of the feature imported its
    `contract.ts`. Both programs beside the page's now read every such file.
  - A `feature.ts` that throws while it loads is still not caught. The list is read before the first screen;
    catching it would make the shell and the settings search wait for each feature, and the tests
    load every one before it lands. What throws only in the app's own web view still takes the app down.
- 2026-12-24: S33 part 1, `git`, as built. Its top file names what other modules may ask, in five
  groups with a line for each; every inner module is private, so `crate::git::status::…` from
  another module no longer compiles.
  - Before, others used 26 names, 10 of them past the top through seven inner modules. The top has 27
    now, so it is no shorter; what changed is that none is a part. Four answers replace what callers
    put together: the repository of a folder with a search that can be stopped, a vault's code folders
    with the repository around it, the dates of a few paths, and the environment Git starts in.
  - Its review found two plain values that could be swapped, and a swapped grant had hidden all newer
    code from "Find what the ontology misses". The dates are now two questions, a vault's notes and a
    `BoundSource`'s files, and a repository's top is a type that only the trust check makes.
  - `git::commands` is the one inner name left, for `lib.rs` alone. A command is a function and two
    macros of Tauri's, so it takes whole files, and the shapes of the answers come with them. The
    compiler lets every module name one, so T24 refuses it. The other two modules join its list.
  - The stand-in for Git is `src/test_git.rs`, beside `test_program.rs`, and no part of `git`.
  - `git` cannot leave the app crate yet. It asks `vault` for grants, bindings and guarded writes,
    `llm` for the chat of a source briefing and the reads of a public pull request, and
    `code_reader` for which files and lines stay hidden. The other nine modules are helpers,
    which move with the slice that takes `git` out (S32).
- 2026-12-24: S33 part 2, `llm`, as built. Its top file has four groups, and `llm::commands` is for
  `lib.rs` alone, by T24.
  - Before, others used 64 names, 63 of them past the top through seven inner modules. The top has 43
    names now, three of them for tests, and eight commands stand behind it. 18 of the 43 are for
    search by meaning alone and stand in a submodule of their own, `llm::meaning`.
  - A fault came out: any module could send any body to any address with no line in the transfer log.
    A test in `jev` did, before the transport became private. Another module now sends a body only
    with `send_with_line`, which takes the reserved line and refuses another host or other bytes than
    the line names. Without a line it has a GET over https, which has no body.
  - The first form of that check read the host as text and the transport read it again, so
    `https:/evil.example/x://good.example/` passed for a line that names `good.example` and went to
    `evil.example`. An address of a body is now parsed once (`llm/address.rs`), and the parsed value
    is what is checked and what is sent to. It is https or this computer, by the one rule the
    address of a runner follows, and holds no id or password. A refused request ends its line as
    `not-sent`, which the list in Settings shows as "Not sent" and no total counts.
  - `reqwest` is named inside `llm` alone, but for `reqwest::header`. The compiler cannot hold that
    and Clippy knows only the sends on its list, so T24 reads every file for it.
  - The question of a source briefing is one answer. Its caller had put together the page's request,
    the folder of the log and the folder side, and so could have named another folder for the line.
  - Four things are still the caller's. The folder a line or a build of numbers is written in is a
    plain path, as `llm` stands below the grants. The address and
    headers of a GET are its own words. So are the path, the query and the headers of a `LoggedPost`:
    its line names the host and the bytes of the body only. The checks of a runner on this computer
    that name only a model write no line.
  - The first new feature that asks a model adds a question of its own to the top of `llm`, built on
    `chat_with` as the source briefing is. `chat_with` holds what a question to a model needs: the
    refusal of a cloud model under a local name and of a wrong target, the request form of each
    provider, and what the line says of the tools. `send_with_line` has none of these. It is for a
    service that is not a model, as `jev` is. No wrapper is built before that feature exists.
  - `llm` cannot leave the app crate yet. It needs seven app modules: `blocking`, `child_process`,
    `coded_error`, `lower_hex` and `system_calls`, whose places S32 names, and `secrets` and `llm_audit`.
    Its commands and `http` also stand on Tauri: the window, its state and the one runtime.
- 2026-12-24: S33 part 3, `vault` and `open_vault`, as built. Two modules, a door each: `git` stands
  between them, so one module would tie the cycle S31 untied. Their inner modules are private, and T24
  leaves `commands`, `launch`, `operations` and `reads` to `lib.rs`, and lets no file take a door under
  another name.
  - Before, others used 65 shipped names of `vault`, all past its top through 14 inner modules, and six
    of `scope` had a second name at the crate's root, which no rule saw. The top has 36 now, and
    twelve for tests. `open_vault` has seven: a pool, what the log leaves out, and
    three answers that replace the four states `lib.rs` put together.
  - A `GrantedVault` or a `GrantedSource` is what the check of a grant answers with, and a caller reads
    from it: a text, an open file, the folder, the records. The old reader without links took any path and asked
    no grant; seven callers outside `vault` used it. A `VaultRoot` opened from a bare path is refused by
    Clippy, as a `VaultSidecar` was, and seven places say why they may: four of Git's, for the repository around the vault,
    one of `llm`, which stands below the grants, and two of `vault` itself.
  - The folder is kept as a path. A `VaultRoot` made by its real path refuses to name or list a file
    once that path leads elsewhere, for a window opened before too. A file already listed is read
    without asking again, so a folder replaced during one listing can still be read until it ends.
  - What grants a folder is not on the door: the two pickers are commands of `vault`, and the grant of
    a verified launch stands in `launch`.
  - A `BoundSource` keeps its folder to itself until its grant is asked, which refuses one that is
    hidden below the grant. Only Harness asked that before; Gray area and Merged now ask for a pick.
  - A write still takes the text of the path, and asks the grant itself at each call, so none passes it.
    Taking a `GrantedVault` there would hold a grant across a chain of saves, while a folder can be taken
    off the list between two.
  - `std::fs` on a path a module put together still compiles, as a granted folder lends its path to Git
    and to the walks. Closing that is the family lint file of R-VAL-5, one family at a time.
  - One launch, `vault::launch::initialize`, reads the grants, the last places and the undo stores; `lib.rs`
    names no file of the app's data for them.
- 2026-12-24: S34, part 1, as built. The sentences of R-ERR-12 and the keys of R-PAGE-6 are held from
  now on, not from S10: a trial that day found that a new code passed every check without a sentence.
  Each operation's codes are in its generated type, from `#[lists_codes]`. S10 still brings the details
  with their placeholders and the agent's line.
- 2026-12-24: S34, parts 2 and 3, as built. One line of `act_door::operations!` is an operation's
  module, its entry and its page types, and the operation's file includes its own tests. The test
  that compared the two lists is gone with the second list. Lists merge by `merge=union`, held by T1;
  `conflicts:resolve` writes the page's types again and merges JSON by its keys, as two new failure
  codes otherwise conflict in four message files. `cargo fmt` does not follow a module a macro
  names, so the format check gives rustfmt those files. The register line of S10's acts, which takes
  an owner beside the reader, is S10's to add.
- 2026-12-24: S14, as built. `turn-engine` holds the lines of the agent protocol and nothing uses it.
  - The two directions are read in opposite ways. A line of Atlas with a member nobody planned is an
    error. A line of an agent never is: a member of another shape reads as absent, an unknown kind is
    kept, and the line stays beside what was read.
  - The goldens also hold what the page made of each line, and the types must read the same. A list in
    `wire_tests.rs` names the members they leave in the line.
  - They found one thing the plan did not name: a text cut inside an emoji, which JavaScript writes and
    `serde_json` refuses. The page shows such a line, so the types mend it.
  - R-FLAG-3 moves to S16, which brings the first switch.
  - A review before anything used the types found what the first goldens left out: the names an Allow
    without a card rests on. They are recorded now. It also found that a member said twice erased
    the object it was in, since `serde` refuses a struct for it where the page takes the last one.
- 2026-12-24: S34, parts 4 and 5, as built. A test answers an operation through `OperationFakes`, whose
  answers have the generated type; every fake of a catalogue operation moved, and T2 refuses a new one
  by hand. The compiler then refused 43 lines of the Vitest files, among them boards without `loadRead`,
  `whole` or a worktree's own fields. One stand-in stays untyped, the gateway's capture script, which is
  JavaScript. A Vitest file runs alone because of what its text does, or because it says
  `// @runs-alone: <why>`; the three lists of `vitest.config.ts` are gone. A Rust test that shares
  something of the computer stands in a module `one_at_a_time_tests`. The list of `.ts` tests that need
  a DOM, `domUnitFiles`, stays: it says what a file needs, not that it runs alone.
- 2026-12-24: S32 is dropped, after a reading of it against the code. The places it had for the leaf
  modules stand in its entry, and the slice that needs one moves it. C4 had no slice; it is S06's now.
- 2026-12-24: S29 part 3, as built. One operation, `vault_removals_told`, says what taking folders off
  the list takes, by the code that takes it; the page's guess from the text of the paths is gone.
  - The review's three faults have tests: the dialog of missing folders says what goes, a map at
    `docs/ontology` is named and one whose nearer code folder or repository stays is not, and an undo
    store loses every entry although one vanished.
  - Three kinds of grants no row showed can no longer pile up: a pick turned down is never recorded,
    a connected code folder goes with its last map, and Clear all empties both records.
  - A second review found that a map which cannot say what it reads lost its code to another's
    removal, and that opening a listed map by picking its project no longer recorded the project. The
    first is a type now (`MapCode`), the second a value the page sends with the open.
  - `vault_index_forget` takes no folder for Clear all, as the act still has no kind in the catalogue.
- 2026-12-24: S06 is another slice than the one planned, as built, and S07 and S08 are refused for now.
  - An agent that had not written the design tried to refuse it, and its argument stands: one shared
    question is one place to fail silently for every fact at once, and most of the CPU is in the
    Git reads the calls start. So no `Watched`, `facts_changed`, topic, lease or owner per repository.
  - The number that reopens S08: the page's calls above 0.3 % of one core, in a release build with
    Monitor visible and nothing changing. Measured
    now: a bare call costs 1.2 ms (0.66 in the app, 0.56 in the page; load 8), and Monitor makes 182 a
    minute, 0.37 %. That is over the number, and the lead of the refactor decided the same day
    that it does not reopen S08: most of the calls are cheap looks, which also keep the watcher alive.
  - Counted for four minutes each with `pnpm walk … idle:240`, in optimised builds, one waiting
    stand-in agent, a repository of 2,000 files. Monitor: 22 `git status` before, 4
    after; the Git screen: 96 Git programs, 16 after; the map did not change. Load 3 to 10. The
    app's own CPU shows no clear change: the saving is in the Git programs, 66 ms each on
    that repository and 216 ms on this one.
  - Refused of the verdict: `FETCH_HEAD` in the stamp. An editor's fetch that brings nothing writes it, so
    every worktree would be read; what a fetch brings moves a remote's ref, which is in.
  - A minute, not five, for a watched worktree: macOS drops notices on a busy Mac and does not
    always say so. The Git screen is watched now too (record `10c3e187`).
  - Using it showed what no test had: this Mac told 6 of 30 changes, and a second listener heard the
    same 6. After the Mac's notice service was restarted, both heard 14 of 14. A read that finds a change nobody told of now brings ten seconds back for ten minutes.
  - A review then found that ordinary use brought that doubt on: a commit in Atlas, or a file changed
    while the screen was away. A loss now needs the same watch and the same stamp, before and after,
    and the doubt belongs to the repository, so it outlives the screen.
  - The loops that did not move are in S06's Deletes row. S09 no longer waits for S08. S12 still names
    S07; whoever starts S12 says first what of S07 it needs.
- 2026-12-24: S10 is five slices, and A is built: the door and the act log, with no act listed.
  - The order changed. The plan verified a target and then wrote its line; a target that changed while
    the line was written was changed all the same. The line now comes first, then the second look, then
    the change ([acts.md](acts.md), section 4).
  - What an act names and what it saw are two types, since a second look that returns its argument
    proves nothing.
  - A disk that cannot lock and a second Atlas have codes of their own, and no sentence of
    `offer-expired` says that nothing was changed, because a forgotten answer reads the same.
  - The entry above names what moved to later slices and what was cut.
- 2026-12-24: S10's slice B is built: an act crosses to the page, the app holds the door, and a quit waits
  for acts and saves against one deadline. No act is listed.
  - Acts have a generated map of their own beside the operations, so an act asked as a question does not
    compile.
  - The page has no queue: a press runs, or says `act-busy`. A call that offers and presses at once was built
    and taken out, since it hid what an act shows, told one target only and waited by name.
  - At a quit the door closes before the agents are ended and the writers of notes after it, because ending
    the agents still writes their undo.
- 2026-12-24: invariant I2 is narrower, and the slices after S10 shrink with it. "Every act passes the
  door" became "a change with no way back passes the door; every other change of a repository holds a
  turn; every change of a person's file states what it replaces" ([acts.md](acts.md), section 4.1).
  - Why: 134 of 312 commands change something. Beside Cleanup's four, three destroy or end what no press
    brings back, and they are two acts (S11, S12). Two more lost a text, and keeping it is worth more
    to a person than a line in a log (S36, S37). The old wording cost about 125 more commands at about 200
    lines each (an estimate).
  - Turns are built (`act-door/src/turns.rs`): one table, first come first served. A press waits up to 30
    seconds for its claims, before its line and its second look (Q32).
  - Dropped: S13 whole; acts for push, pull and restore; the stop of leftovers. A smaller trait in front of
    `Performs` and a macro for failure codes were tried and saved nothing.
  - *Wrong if* a second caller, a bot or a run, may push, pull or restore: it needs an offer on a card, and
    that act is written then, with that caller (S19, S22).
- 2026-12-24: S12 is built: `fix_worktree_delete` replaces Discard and Remove of a fix's worktree, and the
  fix's three other commands that write take a turn.
  - "Commits only here" asks every other branch, tag and remote branch, so whether HEAD holds the branch is
    no question of its own. `git log --all` would have said that nothing is lost: it counts the HEAD of the
    very worktree that is deleted.
  - One digest covers every file's stamp, ignored files too, so a note written after the question opened
    keeps the worktree. It is read before and after the status, and the act looks once more after the
    fix's conversations have ended.
  - Kept, each with a reason: another repository or worktree inside, an unfinished Git operation there, a
    HEAD on no branch or another, the branch in use elsewhere. Cleanup and this act share those checks in
    `hardened-git`.
  - The `.git` file goes last, so a folder deleted in part is still the fix's and can be asked for again.
  - A turn is taken only in a command's own file and lent as `&Turn`.
  - Its review found losses nobody named, and is answered: a stash holds no commit; hidden edits, commits
    of the reflog and changes of the check are named; a lock keeps the worktree.
  - The folder is renamed to `deleting-<name>` before it is deleted, and the slow part runs without the
    turn (`Cleared::out_of_turn`). Only what was read is deleted, so a file saved meanwhile stays. The next
    question finds that folder after a stop, or the branch alone, and offers to delete the rest.
  - A fix is marked as starting (`atlas-fix-starting`) until its last file is written. The start lets the
    turn go while it writes, and one cut off there was listed as a fix, whose check committed each file
    not yet written as deleted: 17,367 in the reviewer's trial. The mark goes last, and the commit refuses
    a worktree without an index.
  - *Wrong if* reading every file's stamp makes the question of an ordinary fix take longer than a person
    waits: then ignored folders need a cheaper mark.
- 2026-12-24: S10's slice D is built: a small feature may write.
  - `pnpm operation:new -- --kind=act` asks what becomes of what is changed, and writes an act, a command
    that takes a repository's turn, or a checked save of a person's file.
  - T8 and T18 hold a feature to those three: a fetch changes nothing, and an act changes a file only where
    it performs. They see the names a feature spells, not what a program it starts changes.
  - Walked once with a feature made for it: an act and its page part take 11 new files, 4 of them words,
    and one line in each of two lists. Two deletes and those two lines take it out, with nothing left.
  - `act_door::FileNow` is not built: no act changes a file of the person's own.
- 2026-12-24: S10's slice E is built, and S10 with it: Needs you tells the changes without an ending.
  - `acts_cut_off` is the first composition, since its lines are of every domain. The act log is read at
    the start, so its lock is held from then on and not from the first press.
  - Dismiss is a command of `app_shell/`, not an act: it ends a line of the log and changes nothing of the
    person's, and as an act it would write a line about a line.
  - An act has words of its own under `cutOff.act.<name>`, and any other gets the general sentence. No
    sentence says that the change had begun.
- 2026-12-24: S30, as built. Its change is no act and does not wait for S10.
  - By the narrower I2 above: a server taken off the list can be added again.
  - So the change crosses as the vault's other checked saves do, by a command on the handler list,
    which grew by one line (`vault_connectors_change`) in `shrinking-lists.toml`.
  - What a guided setup checked on the page (its server as it saw it, no other of that name) is
    checked in Rust, on the bytes that are then written.
- 2026-12-24: S30, after its security review.
  - What a secret looks like has one owner, the crate `secret-text`: the shown command line and the
    server list both ask it, and the page has no rule of its own.
  - "A secret typed by hand never reaches the page's messages" holds for the names Atlas always withheld.
    A server that works with a secret under a name newly known would stop without it, and the page is what
    starts it, so that value still crosses, marked; no screen shows it and no approval keeps it. A secret in
    the arguments or the address crosses too, since the person allows that line by reading it.
  - A save or a removal names the version of its row, so a change nobody saw is not undone.
- 2026-12-24: S09, built as two facts and not as a resolver.
  - Planned: the rule crate `agent-status`, the owner `agent-facts`, `agent_sessions/` moved into it, and
    the status rules taken out of the page. The row was out of date: one place decides already,
    `running-board.ts`; `work-tracks.ts` holds no rule, and For you only maps the list's words.
  - Built instead: the last word of each session over a failed read, and the roll of who left. What was
    wrong was not where the rule stands but that an absence reached it.
  - Why no resolver in Rust: the first line of the rule is an open request, and that lives in the page
    until S15 to S17. A resolver without it would be a second place that decides.
  - Not built: both crates, the move of `agent_sessions/`, the six-field Status and its headlines, ratchet
    R7, the clock port of I17 and what earlier entries moved to S09 (R-EVT-3, R-ERR-10, R-OBS-2, R-OBS-6,
    the rule-crate half of R-TEST-1). They wait with the resolver, and `home`, `rfc3339` and
    `terminal_profiles` stay in the app crate. The other architecture files describe the resolver as
    the target, not as what runs.
  - Reopen it when a second reader needs the lower lines of the rule with no page open, for example a
    notice that an agent outside Atlas waits.
  - Limits: the roll is in memory, so an agent that left before Atlas started is not told; it holds the
    last 64 to leave; and the page still names an outside agent by its process number alone.
- 2026-12-24: what other projects learned goes into the slices that are not built yet. The sources, with
  their licences, are in [the research](../research/2026-12-24-open-projects-for-the-unbuilt-agent-parts.md);
  no library fits, and no code is copied.
  - **S16.** After every `session/load` the runner sets the mode the person last saw, reads the program's
    answer, and only then sends a prompt; without that answer it sends none. The Claude adapter Atlas pins
    can come back in a mode that never asks. An over-long notification, or an answer whose id can be read,
    does not end the turn.
  - **S17.** Once a stop began, no new question is let in. Ending a group's members one by one is not
    needed: in seven groups tried on macOS 27.2, the group signal was refused only when nobody was left.
  - **S19.** Wait a little after the computer wakes; start missed runs of different schedules one after
    another; report a due time that has passed from outside the scheduler; resume only when today's
    permissions equal the saved ones.
  - **S20 and S21** stay behind their trigger: three projects with such a program each had grave faults with
    it. If it fires, a signed copy started by launchd is the first plan, not the fallback.
  - **S22.** A stop works on an abandoned attempt too; the limit of agents at once is reserved in one step;
    the base is checked before an attempt is counted.
- 2026-12-24: the trial the plan asks for before S15 ran with the real Claude adapter (0.119.2, 22 prompts):
  the actor, the two runners and the pure judge stand, and a cancel keeps the process alive. Codex was not
  signed in on that computer, so all its cases are open; they are needed before S16 takes Codex.
- 2026-12-24: S15 is cut in slices, and the first, built now, holds no Rust: the built-in agent's
  conversation moves from the map's page to a store beside the pages
  (`src/widgets/vault-agent-panel/model/conversation-store.ts`), one for each folder.
  - It comes before the entry's first test, the reload, because of what ends a turn in use. The app
    reloads its page only from an error's button; leaving the map ended a turn every time, and a Build
    from code turn sends up to 24 requests. How often a person leaves during one is not known.
  - Nothing of it is thrown away: a turn that Rust keeps across a reload changes who fills the store,
    not who reads it.
  - A turn no page watches needs its permission watched elsewhere. A keeper in the app's layout ends it
    when the folder is left or unlisted, the key cleared or the local address changed, and
    `turn-engine.md` 2.3.2's row for a cleared key holds in the page until the engine takes it over.
  - The app's reload still ends the turn, the gate is still decided in the page, and events still have
    no bound.
- 2026-12-25: the second slice of S15 is built: whether an agent's write waits for a card is one rule in the
  new crate `agent-writes`. The built-in agent's turn asks it directly, so the first slice's "the gate is still
  decided in the page" no longer holds; for a hosted agent the page asks through a query
  (`vault_agent_write`, since S16 `agent_request_verdict`).
  It differs from the plan: the crate is not `turn-judge` and knows no mandate, and hosted agents get the
  rule before S16. The page still lets three requests of a hosted agent through by itself (the crate's header
  names them) and still reads the setting and the undo state. Not built: `turn-judge`, the actor, the
  loop's move into `turn-engine`, a turn that outlives a reload, the bound on events.
- 2026-12-25: S19 is one small slice, and S24 and the third slice of S15 are dropped; each entry names what
  would bring it back. A round stopped in the middle cost a second agent turn and left no line, and the
  write that caused it, the due time coming last, repairs it by coming first. The plan's reason for a clock
  in Rust holds in part: the page's timer goes silent about five minutes after its window is hidden
  (measured in WebKit alone), which one line of the window's configuration changes.
- 2026-12-25: section 2.1 says how each slice stands, and `pnpm architecture:check` refuses a rule planned for
  a slice that is over. The first run of it changed the rulebook. Rules that had a check now name it; rules
  nothing can hold say *review*; 30 rules are withdrawn, most of them the parts of S07 and S08, which come back
  if those slices do.
  - What S10 left to "the first act" goes to the slice that has the second kind of caller, S17; what waited for
    an inbox, to S16; what S19 was to bring for runs, to S22. The two round files the page still parses wait
    for S16, whose clock is in Rust.
  - A line that joins `commands`, `modules` or `edges` of `shrinking-lists.toml` is refused against the merge
    base, since the Rust test cannot tell it from an old one. A command that takes a repository's turn may
    join, as [acts.md](acts.md) 4.1 has it.
  - No count was added. Those of the detail files that nothing held are called what they are, counts of
    2026-12-21.
- 2026-12-25: the finished structure was tried again by the changes of the first trial and by a feature that
  reads the folder ([the trial, repeated](../experiments/2026-12-25-architecture-change-trial-repeated.md)). Both
  silent mistakes are refused now; the size of a change did not fall.
  - A listed feature could not take the open folder within the rules, and one that asked nobody passed them. It
    now reads by the names below the folder, and one that reaches a disk by itself is refused
    ([small-features.md](small-features.md)).
  - Seven units of `src/shared/lib` needed one another. None do, and a test refuses the next circle.
  - A place in Needs you for listed features was built, measured and left out: none asks for it. The first that
    does adds it to `Feature`.
  - Not done: the app crate shrinks no further by itself. A module leaves it when it is next changed
    (overturned on 2026-12-25: S38 to S41).
- 2026-12-25: Codex was signed in, and the trial S16 waited for ran with `codex-acp` 2.18.0 in 31 cases.
  Neither ground for changing the design came up: a cancel keeps the process alive, and no program's name has to
  stand in the judge. What differs goes to the adapter, in the row *Per program* of S16.
  - One fault of today's page came out and is repaired with this entry: Codex takes a narrower mode in the
    middle of a turn and writes on unasked, and the page took its answer as proof. The turn is stopped now.
  - The documents said, from reading the adapter's source, that Codex may write in `read-only` without a card.
    It did not in any run.
  - `CODEX_RUNS_WITHOUT_ASKING` stays off: a fix that ran in `workspace-write` could be narrowed only by a stop.
- 2026-12-25: the first slice of S16 is built: the page answers no request of a hosted agent by a rule of its
  own. The three it still let through (a read in the vault, a look into the code folder, an edit in a fix's own
  worktree) are in `agent-writes`, and the page asks one operation, `agent_request_verdict`, in place of two
  commands and a query.
  - Rust places the files itself, from the session. The page used to carry that answer from one question to
    the next.
  - A request is judged as it comes, where only a read in the open folder is answered, and again when its turn
    comes, because what the turn has removed may have changed by then.
    So a read of a code folder that was connected while it waited goes without a card.
  - An independent review found nothing newly allowed beyond that, and three gaps older than the slice, now
    closed: a vault that is not the session's own, a second file an edit lists, and a path deep in a read's
    arguments each ask. One is left: the `repoRoot` of an Atlas read is not judged, so such a read can tell
    which of the vault's `path:` lines exist below another folder.
  - The page still reads the setting and the undo state, and a screen's own rule still runs first. Not built:
    `turn-judge` and the mandate, the conversation actor, the protocol runner and its switch.
- 2026-12-25: the protocol runner's core is built, and nothing uses it yet: `ProtocolClient` in `turn-engine`, a
  state machine that reads no pipe and is told the time. It writes and reads in each of the page client's 15
  recordings what the page did, and over the 38 recordings of real programs every question gets one answer or is
  taken back.
  - It differs from the page in three ways. A request too long to read is answered, which the page never could,
    because the reader ended the program first. An Allow pressed after a cancel is dropped by the client itself
    and not by its caller. Choosing a program's own setting is there, which Claude needs for its model.
  - What a program says its own way stands in two places, `question.rs` and the `ModeHabits` its adapter fills.
    The list of modes that ask is still the page's and moves with the adapters.
  - Not built: the process it speaks to, the actor above it, and the switch.
- 2026-12-25: the judge of S16 is built: `agent-writes` became `turn-judge`, whose one function `judge`
  answers both roads from a mandate and facts. Every recorded answer of the old rule stands.
  - The crate was taken in and not depended on. Two crates would have left the old functions open to a caller
    that holds no mandate; now they are private.
  - The two roads still differ in four places, kept as they were. A read of the Atlas server that names the
    project beside the vault goes for the built-in agent whatever the setting, and for a hosted one by the
    setting and the undo. A hosted read is judged by the first path it names, a built-in one by all of them.
    A read outside the opened folders is a card for a hosted agent and a refusal for the built-in one. A map
    write of the tool server asks the undo store about its files on the built-in road alone.
  - A mandate cannot widen, and a hosted turn of today can: with Ask before every write switched off in
    mid-turn, its next write goes without a card. Under the actor it waits until the next turn.
  - Not built: the holder of a mandate. A deliverable's own names, the checks of a round and the judgement of
    a page's text are still the screen's rules.
  - Unlisting a folder has no narrowing yet. Each write asks whether its vault is still granted, and S17,
    which brings the revocation, says what a turn left without a place does.
- 2026-12-25: streams are built, and no operation is one yet; S16 opens the first. A stream is declared in one
  file like a query, and `pnpm operation:new -- --kind=stream` writes it. What S15 still owed of them moved here.
  - An attachment is not ended when the page stops, as page-joint.md section 10 said: its owner waits, and goes on
    with the next item or with a new snapshot, as events.md said.
  - No code was added for an attachment that is gone. Its acknowledgement answers `false` and its part is empty,
    and only the client reads either.
- 2026-12-25: `agent-protocol` and `agent-programs` are built, the second brought forward from S17, and
  nothing in the app asks them yet. The lines of the protocol left `turn-engine`; what Claude and Codex do
  their own way is one file each, and the engine and the judge name neither (T13).
  - The 67 questions of the 53 recordings read as the page read them: tool, kind, arguments, path, listed files,
    server, the call each is tied to, title and options.
  - It differs from the page in four places no recording reaches. Input that is no object is unreadable and
    only a person may allow it; the page takes it for none. An edit that lists a file with a hidden character
    keeps its list, which the page drops whole. A mode is measured for its own program alone. One program's
    mark on a question means nothing from another: such a question gets a card, where the page refuses it.
  - Not built: sign-in repair and the start of a program in its adapter, and T13 for the app crate and the page.
- 2026-12-25: the conversation actor is built, and nothing in the app holds one yet. One task owns a
  conversation, takes everything that happens one at a time, and has its host do what follows; no method of
  the host waits.
  - A stop and a switch to asking are levels in a cell that is read before every line and every command, so
    neither waits behind what a program still says (R-PROC-4, R-TURN-13).
  - The actor puts a question to the judge in one place and checks a proof against that same question, its
    mandate and its turn just before the answer line is written. A proof that no longer holds is judged once
    more, and then it is the person's.
  - Where a turn may write is fixed as it starts. An independent review found that adding the fix's worktree
    later let an edit go that had been held, which R-TURN-4 forbids; so it is no narrowing any more.
  - Questions are judged one after another, since a removal that is allowed counts for the next one, and none
    before the turn's undo is taken.
  - The view of a conversation is written once: its types cross to the page as they are, and the function
    that folds a change into it is the stream's. A card carries the request as the program sent it.
  - A second independent review found no allow after a stop or a switch, and twelve other faults, all mended.
    Each program has lines of its own, so an opening may come before the end of the program before it was
    told. A question that closed holds up no other. The judge and the door have 10 seconds and the undo 30;
    then the person is asked. An allow is handed over only once every line before it reached the program,
    because a host cannot take back what waits at a full pipe.
  - The same reviewer looked again: 10,001 random plays sent no allow they should not have, and six smaller
    faults were mended. A card holds the arguments that were judged, since the program may tell others for
    the same call while the card is open. A stop whose answer was lost stays a stop. A program that takes no
    answer any more has no open question, and one nobody listens to is ended.
  - Differences from the page. A question of another conversation of the program gets a card where the page
    lets it go by the setting. The history told before a program died in the middle of a load is kept. A
    program that lists only modes that never ask counts as one that does not ask.
  - The host sets the changes of others apart before it brings an allow, the person's or the judge's: the
    conversation cannot, for it waits for nobody.
  - Not built: the facts read from the disk, the holder of the program, the act that carries a judged allow,
    and the stream and the switch of the page.
- 2026-12-25: the app can hold a conversation, and the page does not ask it to yet. The holder starts a
  program and passes its lines on, the judge's facts are read from the disk, a turn's undo is taken in Rust,
  and the page has nine operations: `agent_start`, `agent_prompt`, `agent_choice`, `agent_end` and
  `request_answer` are acts, `agent_turn_stop` and `agents_asking` cues, `agent_conversations` a query and
  `agent_conversation` the stream.
  - The acts are brought forward from S17. The list of the app crate's commands only shrinks, so the page
    could reach the engine by no other road. What S17 still brings is the turn socket, the tools offered in a
    turn, the generated lists of programs and the end of `acp_send`.
  - `turn_cancel` became a cue, `agent_turn_stop`. A stop writes one cell in memory, so there is nothing to
    offer and nothing that a full disk could refuse; the turn's end is in the conversation's stream.
  - The judge's allow goes through the door as `request_answer` by a proof: a line says that the judge began
    it and by which rule, and never which file. The proof is made by the conversation and spent by one change.
  - What an agent would leave of a document in `organization/` or `deliverables/` is judged in Rust now
    (`vault-screens/src/organization/agent_write.rs`), by the same rules as the page's.
  - A reload of the page ends the undo of the page's own turns, and not of a conversation the app holds.
  - The tests press the acts as the page does, with a stand-in program and the app's own judge, undo and log.
    They found that a stop of a turn there never was hid every later stop.
  - An act is done once the program has its line, no longer when the engine took it: the crash test of every
    act found a request logged as done that no program had. A line that was lost is told as unknown, and a
    request whose turn ended before it went as `prompt-stopped`. This is point (4) of S17, met early.
  - A line of these acts says which agent program it was and marks the project, never by its path.
  - Not built: the page's side, with the switch for each program.
- 2026-12-25: S16 is built, with its switch off. For each program that `switches.json` in the app's data
  folder names, the map's chat draws a conversation the app holds; every other screen keeps the page's client.
  - The page's side (`src/features/acp-session/model/held/`) reads the stream and presses the acts, and
    returns to the panel what the old hook returned. One recording of changes, folded by both languages, holds
    the two folds to each other.
  - The switch covers the map alone. A panel with rules of its own over writes, or with a fix, stays with the
    page: no rule of a screen reaches the app.
  - After a reload the page takes back the conversation its window held, with its open card, and ends the
    window's others. Taken back is what the screen would begin: the same program, folder and conversation.
  - An answer that did not arrive is said on its card, which takes another press. A refusal is recorded once
    the app took it.
  - Asking switched off in the middle of a turn counts from the next request, where the page took it at once:
    a mandate never widens (R-TURN-4). Switched on, it counts at once in both.
  - Walked with Codex in a throw-away repository: a write allowed, refused and applied without a card; a stop;
    leaving and coming back; a reload with a card open, which came back and was allowed, twice; a stop pressed
    with the request; the program killed at rest and in the middle of an answer; the app started again, and
    quit in the middle of an answer, which left no program behind.
  - A card of an Atlas write gives up after 60 seconds, as before. One taken back later than that is gone, and
    the agent says that nothing was written.
  - Owed before the switch goes on for a program: a walk with Claude signed in, and a second independent
    review, of what the first one had repaired. S18 counts its two releases from there.
  - S18 deletes folders that `held/` still reads from (`permissions/`, `tool-calls/`, `turns/`,
    `runtime-wiring/`, `connection/`), and the hook's types come from `useAcpSession`. What stays moves out of
    them first, in a slice of its own.
- 2026-12-25: the app crate is cut on purpose, and no longer as its modules happen to be changed (S38 to S41).
  - It had grown to 276,358 lines, nearly three times its size of 14 days before. Three designs were made apart from
    one another and replayed over the 168 changes that landed in that time; a reviewer who made none tried to break the
    fourth, which joined them.
  - The review found that a move would have dropped the lint that keeps a folder without a grant shut. S38 stands
    first for that reason.
  - It also found that the finer cuts were not needed. A crate of 27,048 lines was then measured: one changed line costs a
    tenth of what it costs in the app.
  - The owner's condition is above the number: what breaks something else is not done, however much it saves.
- 2026-12-25: S38 as built. A crate cut from the app crate says `kind = "area"` in its manifest, and by that
  word it is held to what the app is held to.
  - It has no lint file: Clippy then reads the app's own, so there is no copy to forget. A test refuses the file, and
    another plants code in such a crate that opens a folder without a grant.
  - The security review, the count of locks, threads and endless queues, and the tests on macOS and Windows follow the
    same word. Each was broken on purpose once, and each was caught.
  - Moved to S39: the size rule. No crate stands yet that it could be held to.
- 2026-12-25: S39 as built, and two corrections of the design it came from.
  - There is no ground crate. A crate for helpers that share nothing would be the bag the naming rule refuses, and S32 had
    already said where each goes. `rfc3339` stays in the app: it needs a library, and `iso-time` takes none.
  - Only the lower half of `llm` left, 19,696 lines. The agent turn uses the vault's tools, so it goes with them.
  - A stand-in of the key store is chosen by a feature that only the app's tests turn on. Under `cfg(test)` alone, as
    before, the app's tests would have reached the person's own keychain once the store stood in another crate.
  - The size rule waits for the first crate that is over it: this one is not.
  - The owner decides on S40 from the measured times.
- 2026-12-25: S10 is built whole.
  - Each ask has an id that its transport's mint makes, and a failure cannot be told to a caller without it.
  - At its start the door keeps what its log says of every request. Pressed again, one an earlier Atlas had is
    answered `act-on-record` where every target of its offer has its ending, and `act-cut-off` where nobody can tell. It used
    to be `offer-expired`, which reads as if nothing had begun. The page takes both as unknown, never as refused.
  - The answer itself is not kept across a restart: the log holds the word of an ending and none of what a
    receipt would show.
- 2026-12-25: S17 is built in part: the lists of agent programs, and what its acts still lacked.
  - The lists come from `agent-programs`. A chat opens for a program with a file there and for no other, so the
    file is written only after the run of the installed app that used to be asked of its list.
  - At most 40 agents run in conversations the app holds, and an end is asked first and forced only when it is
    asked again. The page asks the second time by itself where a person pressed, and only there: a person who
    pressed End wants it ended. Until it has ended the conversation is held and marked as ending: no turn, no allow of the
    judge and no reloaded page takes it up, and the page that was ending it can go without leaving it to run.
  - S16's switch waits for the repairs of a second look at these acts, for what it found shows only with the switch
    on: the panel starts no chat while the app does not say which programs it holds; a request made while an agent is being
    ended keeps its words; only a person's press forces an end; and nothing starts beside an agent whose end is
    not known. What is left is a limit: the crash of a page is heard on macOS alone (lifecycle.md 7).
  - Held, as S17a: the turn socket and the turn tools, until the first named reader. That is a bot's planner
    (S22), or a named set of facts for an agent in a conversation. The rules that only they could break wait
    with them.
  - Not reached from here: the end of the conversations that hold a removed connector's values, and what
    unlisting a folder takes from a turn that runs. Both begin in the code that removes and unlists.
  - Moved to S18, with R-TURN-3: the end of `acp_send`. The page's own client sends each line of its own by it, and that client
    is what people use while the switch of S16 is off. `acp_send` and `acp_stop` refuse an agent whose
    conversation the app holds: a page could write to one, or end it, with no act and no line in the log.
- 2026-12-25: the crates of S40 stand side by side, not in a line (layers.md 4.4). The owner gave the word for S40 and for this
  shape the same day.
  - Outside reading said that a line of crates gains least, and the plan was one. An engineer who had not drawn it tried to refuse the new
    shape and made it better: `workarounds` goes low whole, and *work screen* needs nothing of *Git review*.
  - The same check found what it does not buy: with every crate counted the median change compiles as much as before.
  - Two errors of the old text: `rfc3339` cannot stay in the app, and the crate of what is kept beside a vault was a bag.
- 2026-12-26: S40 is built in part. All eleven areas have left the app crate on one integration branch, not yet on `main`; `automations`
  was the last.
  - The lists `modules` and `edges` do not empty by this alone: what they still name is no area. It is the doors `git` and `llm`,
    `secrets`, the leaves `blocking`, `child_process` and `system_calls`, the updater's two modules and the window's checks.
- 2026-12-26: the lists `modules` and `edges` are gone, with T23 and the table of who may lend what.
  - `git`, `llm`, `blocking` and `child_process` only passed names on: the root or the caller names the crate itself. The commands of
    `secrets` went to `vault-agent`, beside the other commands of a model's key.
  - `system_calls`, the window's checks and the updater went into `app_shell`. The updater is no crate: it takes one GET of
    `model-calls`, and R17 takes no new edge between areas.
  - The rule reads better without exceptions: a module beside the named places fails, one place that names another fails, and
    the root alone names a crate cut from the app.
- 2026-12-26: S40 and S41 are built, landed together. The areas came as slices of one integration branch, with only conflicts settled
  between them and every check run once at the end.
  - The first run of every Rust test then failed 23 of 8,243, and none for what the app does. Seventeen started their own program
    again by a module path that had changed; the rest read the source by shapes the app had.
  - The checks found two gaps that no test of the app would show: a release of version fields alone would have run every Rust job, and a
    crate that reads a file of the crate beside it was not tested when that file changed.
  - `agent-hosting` stands just over the size at which a crate takes no new file (layers.md 4.4). It is cut next, and the rule comes with that cut.
- 2026-12-26: `agent-hosting`, 30,477 lines with its tests, is two crates: `agent-setup` has an agent program ready, `agent-hosting`
  speaks with it.
  - Remove and Reconnect stand above both, as they end conversations and then delete. The lead weighed a port that the root fills
    and refused it: it would have had one real implementation, and a forgotten line of the root would have failed only at the press.
- 2026-12-26: a review of the engine before S16's switch found four faults, each repaired with a test that failed before.
  - A file of allows that nobody can read ended every new agent and left the conversation at rest, which a screen reads as "start
    one": 131 starts in 3 s. It is an error now (turn-engine.md 2.3).
  - "No program" was read as "its end is known". A start waits now until the program before is seen gone, and is refused where it is not
    (detail/lifecycle.md 7).
  - The page kept a work record only of a write whose card a person answered. One that applied without a card is told to it now, and
    has its record and its mark on the map (turn-engine.md 2.4).
  - After a reload an agent worked on with no screen until its chat was opened. The page looks back once as it opens and keeps
    it as a chat put away, and no write goes without a card while no page hears the conversation (detail/page-joint.md 9).
  - A second review of the repairs found that Stop pressed during such a start left the chat in an error, that a chat taken back
    could be ended before the page had heard of it, and that an agent that ended late kept its place. Each is repaired with a
    test that failed before; that a record can still be lost is written in turn-engine.md 2.4.
