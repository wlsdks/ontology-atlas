---
title: "Observability: local logs, one request id, counters a developer can read"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Observability: local logs, one request id, counters a developer can read

**In one minute.**

- Everything here stays on the person's computer. Nothing is sent anywhere.
- A log line has a fixed code and typed fields. Free text cannot be logged, so a
  secret, a file's text, a name or a path cannot reach the log by accident.
- One **request id** joins everything one ask causes: the page's ask, the dispatcher's log line, the
  door's steps, the act log's lines, the receipt.
- Four levels with fixed meanings. An idle app writes no line.
- The log has a size cap and keeps a few old files. Counters live in memory and are read through
  one query.

Words: `glossary.md`. Failure shape: `errors.md`. Files: `persistence.md`.

## 1. Today, measured

| What exists | Where |
|---|---|
| `log` 0.4 through `tauri-plugin-log` 2.9.0: one file in the system's log folder, level Info, local time, 5 MiB, the old file dropped at rotation | VERIFIED `src-tauri/Cargo.toml:160,168`; `src-tauri/src/lib.rs:111-122,230-248` |
| File-watcher targets are switched off "so paths never reach the log" | VERIFIED `lib.rs:111-122` |
| A panic is written to `panic.log` by a hook that never touches the logger | VERIFIED `app_shell/app_log.rs:84-96` |
| The plugin can keep all, one, or some old files | VERIFIED `tauri-plugin-log-2.9.0/src/lib.rs:124-131` |
| The act log of cleanup: time, action, branch, sha, "Never a path" | VERIFIED `work_status/cleanup/act_log.rs:1-2` |
| The tool server writes `activity.jsonl` in the vault; an LLM transfer writes `llm-audit.jsonl` | public contracts; unchanged |

MEASURED at `7cfd84fb46`, app crate, production text: 15 `log::error!`, 37 `warn!`, 26 `info!`,
1 `debug!`, each a free format string. `tracing` is in the lock file once, through a dependency;
no Atlas crate uses it.

## 2. A coded line, not a sentence

**R-OBS-1. A log line has a fixed code and typed fields.**

```rust
log_line!(Warn, "lane-read-timed-out", source = SourceKind::SessionList, after_ms = 10_000, request_id);
// 2026-12-21T16:40:03.120+09:00 WARN lane-read-timed-out source=session-list after_ms=10000 request_id=0193b2e4…
```

- The code is kebab-case, declared once in the crate that raises it, and listed in a generated
  file a reviewer sees in the diff.
- A field's type must implement `LogValue`: numbers, booleans, closed enums, ids, codes, durations,
  counts, an OS error number, a process key. It is not implemented for `&str`, `String`, `Path` or
  any error type.
- One `log_line!` call is one log line. A value never contains a line break, by its type.

**What is never logged**, and why the type holds it:

| Never | Why it cannot happen |
|---|---|
| a secret, a token, a key | no `LogValue` for text |
| the text of a vault file, a prompt, an agent's words | the same |
| a person's name, a branch name, a file name, a path | the same. A place is logged as an id Atlas made, which means nothing outside this computer |
| a program's error output | it is outside text: shown to the person in the technical fold, never logged (`errors.md` 3.2) |
| an error's `Display` text | an error is logged as its variant's name and an OS number (`errors.md` R-ERR-10) |

*Why.* (a) Free format strings with a review rule "log nothing private": 79 call sites today, and
one `{}` of a path breaks it without anyone seeing. (b) Scrub text after formatting: a scrubber
knows patterns, not meaning, and misses a name. (c) Chosen: what cannot be passed cannot leak. The
cost is that a developer cannot log an arbitrary string, and that is the point.
*Held by.* The trait bound ("a log field must be a LogValue: log an id or a closed enum, not
text"). Clippy `disallowed-macros` for `log::info!`, `warn!`, `error!`, `debug!`, `println!` and
`eprintln!` in service crates ("use log_line!: free text may carry the person's data"); a ratchet in
the app crate.

**Why not `tracing`.** It would add spans, subscribers and a second way to log beside the plugin's
sink, for one need: joining lines. A request id on each log line does that. Systems this size that
keep logs local write flat lines with an id; what would make us switch is a measured need for
timing nested work across threads that counters cannot show.

## 3. Levels

**R-OBS-2. Four levels, each with one meaning.**

| Level | Means | Examples | In a release build |
|---|---|---|---|
| `error` | a defect: Atlas is wrong | a caught panic; `atlas-defect`; an actor failed for good | written |
| `warn` | something outside failed, or Atlas lost sight | a failure of class `outside`; a gap; a restart by the guard; a deadline passed | written |
| `info` | a lifecycle step or an act's step | a start stage; admission opened; an act's "will do" and outcome; a keeper proved | written |
| `debug` | one read, one pace of a lane, one observation | a lane's read; a fold | not compiled in |

- **An idle app writes no line.** Nothing at `info` or above is raised per pace of a lane, per read or per
  observation (the same rule as Q2: idle costs nothing).
- **A repeated log line is counted, not repeated.** The same code within 10 s (ob-3) is written once,
  then once more as "repeated N times" when it stops or the window ends. A program that fails every
  second cannot fill the file.
- The level of a failure follows its failure class (`errors.md` R-ERR-10): nobody chooses it.

## 4. Where lines go, and how large

**R-OBS-3. Every log has a cap and is on the list of files.**

| Log | Where | Cap | Holds |
|---|---|---|---|
| the app log | the system's log folder, `ontology-atlas.log` | 5 MiB a file, 3 old files kept (ob-1, ob-2): 20 MiB at most | log lines |
| `panic.log` | the same folder | the last panics, trimmed at start | the panic's place and message as the hook gives it; shown only on this computer |
| a keeper's file | the same folder, one small file per keeper | replaced, not grown (4 KiB) | counts and codes: bytes held, lines dropped, links made |
| the act log | app data (it is a record, not a log: `persistence.md`) | Q13 | what the door did, by request id |
| `activity.jsonl`, `llm-audit.jsonl` | the vault | their own contracts | unchanged |
| the tool server | its error output, to the agent program that started it | the host's | codes only |

Keeping one old file (today) means a burst erases the lines that explain it. Three old files cost
15 MiB and keep them.

## 5. Following one act from press to receipt

**R-OBS-4. Every log line an ask causes carries that ask's request id.**

| Step | Who | What is written, with the request id |
|---|---|---|
| the press | the page | nothing on disk; the id is minted here and shown under "Copy details" |
| the ask arrives | the dispatcher | `ask-begin operation=… caller=person` |
| admit, verify | the door | `act-refused code=…` when refused; nothing when admitted |
| the log step | the door | the act log's "will do" line; `act-will-do` |
| the effect | a port | `program-started process_key=…` when a program starts |
| settle | the door | `act-settled outcome=done seen=now ms=…`, or `unsettled why=…` |
| the reply | the dispatcher | `ask-end kind=ok ms=…` |
| the fact changes | the owner | a signal to the page; `debug` only |

A "span" is the pair `ask-begin` and `ask-end` with the same id. No span library is needed.

```text
$ pnpm trace:act 0193b2e4
16:40:03.101 ask-begin    operation=worktree-remove caller=person
16:40:03.104 act-will-do  step=log                      (act log, line 812)
16:40:03.131 program-started program=git process_key=pk_612_1766302803
16:40:03.380 act-settled  outcome=done seen=now ms=279   (act log, line 813)
16:40:03.381 ask-end      kind=ok ms=280
```

The script reads the app log and the act log and prints the lines of one request id in time order.
It is a read of two local files and sends nothing.

*Why.* (a) Timestamps alone: two acts within a second cannot be told apart. (b) A span tree: more
than one ask needs. (c) Chosen: one id, made at the edge, carried in `Ask` so nobody passes it by
hand.
*Held by.* The dispatcher's suite: for every operation in the catalogue, one call produces
`ask-begin` and `ask-end` with the reply's request id.

## 6. Counters a developer can read

**R-OBS-5. Counts live in memory, in `actor-kit`, and are read through one query.**

| Counter | Says |
|---|---|
| per lane: reads, skipped reads, timed-out reads, the time of the last good read | is a source slow or silent |
| per inbox: the high-water mark, drops by overflow rule | is a bound too small |
| per actor: restarts | is something failing repeatedly |
| per operation: calls, failures by failure class, time in four buckets | what is slow, what fails |
| the blocking pool, per work class: in use, the high-water mark, `busy` refusals | is the pool starved |
| the hub: slots held, frames sent | |
| streams: stops for a slow page, resumes | |
| the door: acts by outcome, open unsettled, receipts held | |
| `ignore`: drops by reason | are results being dropped for the stated reason |

- The query `diagnostics.counters` is an ordinary query in the catalogue. Settings shows it under
  "Copy details", next to the button that opens the log folder, which exists today. No route is
  added: `/diagnostics/*` is retired and stays retired.
- At a clean exit one `info` log line writes the totals, so a log tells a session's story.
- Counters are numbers and closed labels only. They hold no id of a person's thing.
- Nothing is exported. There is no telemetry.

*Why.* (a) Log every measurement: the file fills and idle is no longer free. (b) A metrics library
with an exporter: an outbound path nobody asked for, against the local-first rules. (c) Chosen:
integers in memory cost nothing to keep and one query to read.

## 7. Across the joints

| Joint | How these rules cross it |
|---|---|
| the page | writes no log. A page error reaches Rust as one report with a code and the request id; its text stays in the page's console |
| a run, an agent | their asks carry request ids like any other; the caller kind is a field |
| a keeper | cannot use the app's sink; writes its own small file with the same log-line form |
| the tool server | the same `log_line!` form on its error output; `activity.jsonl` is its public record |
| failures | the level comes from the failure class; the fields from `errors.md` R-ERR-10 |
| tests | an in-memory sink; a test asserts on codes and fields, never on text |

## 8. Rules

| Id | Rule | Why | Mechanism | Failure message | State |
|---|---|---|---|---|---|
| R-OBS-1 | A log line has a fixed code and typed fields; free text cannot be logged | observability.md 2 | type (`LogValue`), lint (`disallowed-macros` for the `log` macros and `println!`) | "use log_line!: free text may carry the person's data" | ratcheted: ob-4 |
| R-OBS-2 | Four levels with fixed meanings; an idle app writes no line; a repeated event is counted | observability.md 3 | suite (an idle fixture writes 0 lines in 60 s; a program failing each second writes 2 lines in 10 s) | "this event fires per beat: lower it to debug or count it" | planned: S05 |
| R-OBS-3 | Every log has a cap and is on the list of files | observability.md 4 | generated-and-compared (`app-files.toml`, `persistence.md` R-PERS-10) | "add a cap to app-files.toml, and name what trims it" | enforced for the app log's size (`lib.rs:111`); planned for the rest: S04 |
| R-OBS-4 | Every event an ask causes carries its request id | observability.md 5 | suite (the dispatcher's suite, per operation), type (`log_line!` inside an ask takes the id from `Ask`) | "this event has no request id: raise it through ask.log_line!" | planned: S04 |
| R-OBS-5 | Counts live in memory and are read by one query; nothing is exported | observability.md 6 | architecture test (no outbound host for counters: the outbound inventory test that exists), suite | "counters stay on this computer: read them through diagnostics.counters" | enforced for "no export" (`outbound-inventory.contract.test.ts`); planned for the query: S05 |
| R-OBS-6 | A secret, vault text, a name, a path, a program's error output and an error's text are never logged | observability.md 2 | type (no `LogValue` for text); a contract test greps the generated log-line list for a field named like text | "this field is text: log an id Atlas made" | planned: S04 |

## 9. Numbers this file needs

| Provisional id | What | Value today or proposed | Kind |
|---|---|---|---|
| ob-1 | the app log's size per file | 5 MiB (today, `lib.rs:111`) | budget |
| ob-2 | old app log files kept | 3 (*proposed*; today 1) | budget |
| ob-3 | the window in which a repeated log line is counted | 10 s (*proposed*) | budget |
| ob-4 | free-text log calls in the app crate | 79 (15 error, 37 warn, 26 info, 1 debug) | ratchet, to 0 |
| ob-5 | lines an idle app writes in 60 s | 0 | budget, test |
| ob-6 | a keeper's counts file | 4 KiB, replaced (*proposed*) | budget |
