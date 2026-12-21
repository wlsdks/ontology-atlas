---
title: "The rulebook: every rule, what holds it, what it prints, and when it binds"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# The rulebook

**Read this first.** Coding agents and people read this file before they change Atlas below the page or the page's joint to it. It
holds every rule of the architecture in one form: an id, one sentence, where its reason is argued,
what enforces it, the exact message a violation prints, its state today, and what code it binds.
A rule is argued in one other file and listed here; no other file restates a rule, it links to
the id.

This file is **built, not written**: its tables are lifted by a script from the closing "Rules"
table of each detail file, so a rule has one source. It holds 135 rows of the detail files
(20 enforced today, 15 ratcheted, 100 planned), then the package's
17 invariants, 6 concurrency rules, 21 architecture tests and 16
ratchets under their own ids.

**Honest limits of this draft.** (1) The package's invariants, concurrency rules and tests are
listed with their own ids and "held by" text; they are not yet rewritten as `R-<AREA>-<n>` rows
with a state each. (2) The rules of `facts.md`, `events.md`, `processes.md`, `turn-engine.md` and
`bot.md` that are not invariants or tests are not lifted at all. (3) Section 5 lists the overlaps
found between the three files compared; the page-joint rows were not compared with the others.

---

## 1. How to read a row

| Column | Means |
|---|---|
| **Id** | `R-<AREA>-<n>`. Areas: NAME, SIZE, DOC, LINT, FLAG, CHECK (conventions); VAL, SER, CFG (validation, wire types, settings); TEST; ERR; LIFE; OBS; PERS; STATE; PAGE; JOINT. An id is never reused and never renumbered |
| **Rule** | one sentence, present tense, one rule |
| **Why** | the file and section where the rule is argued against at least two alternatives |
| **Mechanism** | what holds it, strongest first: a **type** (it does not compile), a **lint**, an **architecture test** (reads the source tree), **generated-and-compared** (a generated file must equal the committed one), a **suite** (runs over every member of a kind), a **ratchet** (a count that only falls), or **review** |
| **Failure message** | what the check prints. It starts with the rule's id, says what is wrong, then what to do instead |
| **State** | `enforced`: a check exists today and is named. `ratcheted`: a count that only falls, with today's count. `planned`: the slice whose landing adds the check |
| **Binds** | `all`: every file from the day the check lands. `new`: files created after that day. `touched`: an old file from the first change that touches the offending part. `new, then touched`: both |

Two rules about the rulebook itself (conventions.md, R-CHECK-1 and R-CHECK-3): every check prints
its rule's id, and a test of this file fails when an `enforced` or `ratcheted` rule has no check
that prints its id, or a check prints an id this file does not hold. A rule held only by review
says why nothing stronger can hold it; section 4 lists them all.

---

## 2. How existing code comes under the rules

Atlas has about 290 commands, 51 modules in the app crate and 4,588 Rust tests written before any
of this. **No rule is applied to all of it in one change.**

| Principle | What it means in practice |
|---|---|
| **No big-bang rewrite** | No pull request exists whose purpose is "make old code follow rule X". A rule reaches old code through the slice that moves it, or through a count that falls |
| **New code is bound at once** | A new crate turns on every lint, has every `//!` line, uses the wire rules, the one fake and the one clock from its first commit. It has no exception list |
| **Old code is bound when it moves** | A command family that moves behind the dispatcher is rewritten to the rules in the slice that moves its page callers: its inputs become typed with limits, its errors become the failure object, its types follow the wire rules, its tests use the fakes. Its **name** does not change |
| **What does not move is counted** | For every rule old code breaks, today's offenders are counted and the count is committed. The check fails when the count rises, and fails when it falls without the committed number being lowered, so progress is recorded |
| **A count never rises, for any reason** | A new offender is not "added to the list". The pull request fixes it or changes the rule, with a record |
| **Touched means the part, not the file** | Editing line 40 of an old file does not oblige anyone to fix line 400. A `touched` rule binds the function, type or test that the change edits |
| **An opt-out is visible** | `#[expect(…, reason = "…")]`, a committed list entry, or a migration switch. `pnpm review:facts` lists each new one in the pull request (R-CHECK-4) |

Which state a rule starts in follows from one question: **how many offenders are there today?**

| Offenders today | The rule starts as | Example |
|---|---|---|
| none | `enforced` for all code the day its check lands | no file named `utils`; no feature flag; no `.unwrap()` outside tests |
| a few (under about ten) | fixed in the slice that adds the check, then `enforced` for all | one `types.rs`, one `test_` name, one pattern-named type |
| many, in code that will move | `planned` for new code; old code is rewritten as its family moves | untyped inputs, prose errors, the wire rules |
| many, in code that will not move soon | `ratcheted`, with today's count | 65 `mod.rs`, 86 `#[allow]`, 68 sleeps in tests, 107 files with no `//!` |

---

## 3. The order in which planned rules become enforced

A rule turns from `planned` to `enforced` when its slice lands, and a slice is not done until each
of its rules has a check proven by a planted failure (R-TEST-14). The slices are those of
`migration.md`; nothing here starts one.

| Slice | Rules whose check lands with it |
|---|---|
| S03 | R-LIFE-6 |
| S04 | R-NAME-1, R-NAME-2, R-NAME-3, R-NAME-4, R-NAME-6, R-NAME-7, R-NAME-8, R-NAME-9, R-NAME-11, R-NAME-12, R-NAME-14, R-NAME-16, R-NAME-17, R-NAME-18, R-SIZE-2, R-DOC-1, R-DOC-2, R-DOC-4, R-DOC-5, R-LINT-1, R-LINT-2, R-FLAG-1, R-FLAG-2, R-FLAG-4, R-CHECK-1, R-CHECK-2, R-CHECK-3, R-CHECK-4, R-VAL-1, R-VAL-2, R-VAL-3, R-VAL-4, R-VAL-5, R-VAL-6, R-SER-1 to R-SER-10, R-SER-11, R-CFG-1, R-CFG-3, R-CFG-4 to R-CFG-8, R-TEST-1, R-TEST-2, R-TEST-3, R-TEST-9, R-TEST-10, R-TEST-11, R-TEST-13, R-TEST-14, R-TEST-15, R-ERR-2, R-ERR-3, R-ERR-4, R-ERR-6, R-ERR-10, R-ERR-12, R-LIFE-3, R-LIFE-7, R-OBS-3, R-OBS-4, R-OBS-6, R-PERS-1, R-PERS-8, R-PERS-10, R-PAGE-3, R-PAGE-4, R-PAGE-7, R-PAGE-8, R-PAGE-10 |
| S05 | R-NAME-10, R-NAME-19, R-LINT-5, R-TEST-1, R-TEST-4, R-TEST-5, R-TEST-6, R-ERR-8, R-LIFE-1, R-LIFE-2, R-LIFE-6, R-OBS-2, R-OBS-5, R-PERS-6 |
| S08 | R-PAGE-9, R-PAGE-12, R-PAGE-15, R-PAGE-21 |
| S10 | R-NAME-5, R-CFG-2, R-ERR-1, R-ERR-8, R-ERR-11, R-LIFE-3, R-PERS-4, R-PERS-5, R-STATE-2, R-PAGE-16, R-PAGE-17, R-PAGE-18, R-PAGE-19, R-PAGE-20, R-JOINT-3 |
| S14 | R-NAME-15, R-FLAG-3 |
| S15 | R-PAGE-22 |
| S16 | R-SIZE-4, R-ERR-13 |
| S17 | R-VAL-1 |
| S19 | R-TEST-2, R-STATE-3 |
| S20 | R-LIFE-4 |
| S22 | R-ERR-11, R-STATE-1, R-STATE-4, R-STATE-5 |

Read as an order: **S04 first** (names, wire rules, examples, the settings list, the rulebook's
own test: everything the first typed operation needs), **S05** (the service lint file, the clock,
the fakes), **S10** (the act door: the proofs, the crash suite, the log), then the turn engine's
slices, then runs. A rule with no slice in its state is enforced today or ratcheted.

---

## 4. Rules held only by review

Each says why no type, lint or test can hold it. If a row here gains a mechanism, it leaves this
list.

| Id | Rule | Why nothing stronger holds it |
|---|---|---|
| R-NAME-13 | A function's first word has one meaning | a lint on a first word gives too many false alarms (`read_` also names plain accessors); the five trait words are fixed by the traits themselves |
| R-DOC-3 | A comment gives a reason, in three lines at most | a tool cannot tell a reason from a restatement of the code; the cited paths and the language are checked by two existing commands |
| R-CHECK-4 | A pull request names the rules it weakens | the tool lists every new opt-out, list entry and switch; whether the pull request explains each is a person's reading |
| R-VAL-3 | An input over a limit is refused; a cut output says so | a `.min(` or `.take(` on an input has the same shape as an honest one on other data; the output half is held by the generator test |
| R-TEST-12 | A property test names its law | whether a name states the law is a judgement |
| R-ERR-10 | An error is logged once, at the edge where it stops being an error | review: "logged on the way" is not a shape a lint can name; the `log_line!` macro makes the edge the short path |
| R-JOINT-1 | Every joint between two parts has a row in this file with its status. | review, because the list of parts is prose today; an architecture test is on the open list |
| R-JOINT-2 | A joint is called shown only when something supports the joint itself, not its two sides. | review |
| R-JOINT-3 | One question has one decider; a second part that needs the answer asks the first. | review; the door suite and the fleet gate for the two named cases |
| R-TEST-13 | A slice adds its named tests | the scaffold writes the stubs, so the usual case is held; that the listed tests are the right ones for a slice is a person's reading |

---

## 5. One rule, stated in two places

Found while building this file. Each pair is one rule; the first file owns it and the second
should only point to it.

| Rule | Owner | Also stated in | Difference to remove |
|---|---|---|---|
| a failure code is kebab-case, unique and never removed | errors.md (R-ERR-2, R-ERR-3) | conventions.md R-NAME-7; testing.md, the catalogue suite | none in meaning; conventions adds the `<thing>-<state>` form, which errors.md does not state |
| no `unwrap`, `expect`, `panic!`, indexing outside tests | errors.md R-ERR-7 | conventions.md R-LINT-3 | conventions only points; no difference |
| a person's sentence is the page's, never Rust's | errors.md R-ERR-12 | conventions.md R-DOC-5 | none |
| a test's name is a sentence | conventions.md R-NAME-14 | testing.md R-TEST-9 | none; testing.md points |
| no real clock in a service crate | the package's invariant I17 | testing.md R-TEST-6; conventions.md R-LINT-5 | I17 speaks of product code, R-TEST-6 of tests; one lint line holds both |
| every file Atlas writes is on one list | persistence.md R-PERS-1 | the package's invariant I11; validation-and-config.md R-SER-11 | R-SER-11 adds the file's kind (derived, record, log) as a column of the same list |
| the reply and the `Known` value | errors.md 3 | validation-and-config.md R-SER-5 | **spelling differs**: errors.md writes the tag `asOf` and the fields `since` and `card`; the wire rules give `as-of` (R-SER-3: tag values are kebab-case), `sinceAt` and `cardId` (R-SER-1). One of the two must change before the first generated type |
| an act's example name | the package (`dev_server_end`) | conventions.md R-NAME-5 (`dev_server_end`) | the closed verb list has `end`, not `stop` |

---

## 6. The rules, by area

### Names, places, size, comments, lints, switches, checks ([conventions.md](conventions.md), 41 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-NAME-1 | A crate is kebab-case and named for what it owns | conventions.md 1.2 | architecture test | "[R-NAME-1] crate `x-utils` is named for a kind: name it for what it owns" | planned, S04; 0 offenders today | all |
| R-NAME-2 | A file is named for what it owns, never a kind or a label | conventions.md 1.2 | architecture test | "[R-NAME-2] `vault/vectors/types.rs` is named for a kind: name it for what its types describe" | planned, S04; ratchet from 1 | all |
| R-NAME-3 | No new `mod.rs` | conventions.md 1.2 | architecture test | "[R-NAME-3] new `mod.rs`: write `name.rs` beside the folder" | planned, S04; ratchet from 65 | new |
| R-NAME-4 | An operation is subject first; a query is a noun phrase | conventions.md 1.2 | generator test (T4) | "[R-NAME-4] `get_listening_ports` starts with a verb: a query is named for what it returns, `listening_ports`" | planned, S04 | new |
| R-NAME-5 | An act ends in a verb from the closed list | conventions.md 1.2 | generator test (T4) | "[R-NAME-5] `dev_server_kill` ends in `kill`, which is not an act verb: use `end`, or add the verb to `ACT_VERBS` in `atlas-contract` with its one meaning" | planned, S10 | new |
| R-NAME-6 | An operation's types are named from its name | conventions.md 1.2 | generator test (T4) | "[R-NAME-6] `ListeningPorts::NAME` is `agent_port_list`: the name is the type in snake_case, `listening_ports`" | planned, S04 | new |
| R-NAME-7 | A failure code is `<thing>-<state>` in kebab-case | conventions.md 1.2 | suite | "[R-NAME-7] `ListeningPortsFailure::Failed` has the code `failed`: say what is wrong, as `<thing>-<state>`" | enforced for 15 files (`coded_error.rs`); the catalogue suite from S04 | new |
| R-NAME-8 | No named event; topics only | conventions.md 1.2 | architecture test | "[R-NAME-8] `emit(\"x-changed\")` outside the signal hub: declare a topic in `topics!`" | planned, S04; ratchet from 7 | new |
| R-NAME-9 | An id is a newtype ending in `Id` | conventions.md 1.2 | generator test | "[R-NAME-9] field `agentId: String` in a wire type: use `AgentId`" | planned, S04 | new |
| R-NAME-10 | A port is a noun; its fake is `Scripted<Port>` | conventions.md 1.2 | architecture test | "[R-NAME-10] trait `ClockPort`: name the need, `Clock`" | planned, S05 | new |
| R-NAME-11 | No type ends in Manager, Service, Handler, Helper, Util, Impl | conventions.md 1.2 | architecture test | "[R-NAME-11] `struct SessionManager`: name what it holds or decides (an owner, an actor, a table)" | planned, S04; ratchet from 1 | new |
| R-NAME-12 | A quantity's name carries its unit | conventions.md 1.2 | generator test (wire types); review elsewhere | "[R-NAME-12] `timeout: Millis` in a wire type: name it `timeoutMs`" | planned, S04 | new |
| R-NAME-13 | A function's first word has one meaning | conventions.md 1.2 | review | none: held by review (section 4) | planned: no check can hold it | new |
| R-NAME-14 | A test's name is a sentence, without `test_` | conventions.md 1.2 | architecture test | "[R-NAME-14] test `test_remove`: name the behaviour and its condition as a sentence" | planned, S04; ratchet from 1 | all |
| R-NAME-15 | Another product's name only in its adapter or row | conventions.md 1.2 | T13 | that of T13: "ask the adapter: `program.conversation()`"; a ratchet until it reaches zero | planned, S14; ratchet | touched |
| R-NAME-16 | One operation, wholly in one file | conventions.md 2 | T1, T3 | that of T1: "`listening_ports.rs` is not registered: add `catalogue.query::<ListeningPorts>(facts.present());` to `operations.rs`" | planned, S04 | new |
| R-NAME-17 | `operations.rs`, a service `lib.rs` and `ports.rs` hold one kind of line | conventions.md 2 | architecture test | "[R-NAME-17] `operations.rs` holds a function body: it lists operations, put the logic in `operations/<name>.rs`" | planned, S04 | new |
| R-NAME-18 | A limit is a named constant in `limits.rs` and cites its budget | conventions.md 2 | architecture test | "[R-NAME-18] limit `OFFER_LIFE_MS` cites no budget: add `// Q<n>`, or say `// not a budget: <reason>`" | planned, S04 | new |
| R-NAME-19 | `pub` only on what `lib.rs` exports | conventions.md 2 | T19 | that of T19: "make it private, or export it from lib.rs" | planned, S05 | new |
| R-SIZE-1 | A file over 800 lines is on the list by name | conventions.md 3 | ratchet R9 | "[R-SIZE-1] `x.rs` crossed 800 lines: split it by job (`architecture.md`, 'When to split a file'), or add it to the list with its one-sentence job" | ratcheted, 16 | all |
| R-SIZE-2 | One operation per file | conventions.md 3 | T3 | that of T3: "split it: one operation, one file" | planned, S04 | new |
| R-SIZE-3 | At most seven arguments | conventions.md 3 | clippy | the existing check's own message | enforced | all |
| R-SIZE-4 | A definition stays under its byte budget | conventions.md 3 | generator test | not yet worded: written with the check, in the slice named | planned, S16 | new |
| R-DOC-1 | Every Rust file starts with `//!` | conventions.md 4 | architecture test | "[R-DOC-1] `x.rs` has no `//!` line: say in one sentence what this file owns" | planned, S04; ratchet from 107 in the app crate | new, then touched |
| R-DOC-2 | Every wire field and failure variant has a doc line | conventions.md 4 | generator test | "[R-DOC-2] field `agent` of `ListeningPortsInput` has no doc line: an agent reads it to fill the field in" | planned, S04 | new |
| R-DOC-3 | A comment gives a reason, in three lines at most | conventions.md 4 | review | none: held by review (section 4) | enforced in part (`docs:comment-refs`, `source:language`) | all |
| R-DOC-4 | `unsafe` is explained and confined | conventions.md 4 | lint, `unsafe_confined.rs`; `forbid` in new crates | "[R-DOC-4] crate `x` does not forbid unsafe code: add `#![forbid(unsafe_code)]`, or add it to the list of crates that touch the OS, with a record" | enforced; the `forbid` check planned, S04 | all |
| R-DOC-5 | No sentence for a person is written in Rust | conventions.md 4 | suite | not yet worded: written with the check, in the slice named | planned, S04 | new |
| R-LINT-1 | No crate has its own lint table | conventions.md 5.2 | `family_boundary.rs` | "[R-LINT-1] crate `x` has its own `[lints]`: use `workspace = true`" | enforced for the shared file; the table check planned, S04 | all |
| R-LINT-2 | An opt-out is `#[expect]` with a reason | conventions.md 5.2 | clippy | "[R-LINT-2] use `#[expect(…, reason = \"…\")]`" | planned, S04; ratchet from 86 | new, then touched |
| R-LINT-3 | The error lints are on in every new crate | conventions.md 5.2 | see `errors.md` | not yet worded: written with the check, in the slice named | see `errors.md` | new |
| R-LINT-4 | Default formatting; no lint warning | conventions.md 5.2 | CI | the existing check's own message | enforced | all |
| R-LINT-5 | A service crate carries the service lint file | conventions.md 5.2 | `family_boundary.rs` | not yet worded: written with the check, in the slice named | planned, S05 | new |
| R-FLAG-1 | No product behaviour behind a feature or a variable | conventions.md 6 | architecture test | "[R-FLAG-1] feature `fast-path` in crate `x` is not on the list: wire the code at the root, or remove it" | planned, S04; 0 offenders today | all |
| R-FLAG-2 | Every environment variable read is on one list | conventions.md 6 | architecture test | "[R-FLAG-2] `std::env::var(\"X\")` in `y.rs` is not on the list: add it with its purpose, or pass the value in" | planned, S04 | all |
| R-FLAG-3 | A migration switch is one enum variant that names its end | conventions.md 6 | architecture test | "[R-FLAG-3] switch `RustProtocolRunner` names no slice: say which slice removes it" | planned, S14 | new |
| R-FLAG-4 | Unfinished code is not registered | conventions.md 6 | T1 | that of T1: "`listening_ports.rs` is not registered: add `catalogue.query::<ListeningPorts>(facts.present());` to `operations.rs`" | planned, S04 | new |
| R-CHECK-1 | A check prints its rule's id | conventions.md 7 | the rulebook's test | "[R-CHECK-1] check prints `[R-NAME-40]`, which the rulebook does not hold" | planned, S04 | new |
| R-CHECK-2 | An addition starts from its scaffold | conventions.md 7 | T15 | that of T15: the extra file | planned, S04 | new |
| R-CHECK-3 | A check is proven by a planted case and an idle guard | conventions.md 7 | the rulebook's test | the existing check's own message | enforced as a method (`/gate-probe`); as a test planned, S04 | new |
| R-CHECK-4 | A pull request names the rules it weakens | conventions.md 7 | `review:facts`, then a person | not yet worded: written with the check, in the slice named | planned, S04 | all |

### Validation, wire types, settings ([validation-and-config.md](validation-and-config.md), 13 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-VAL-1 | Every transport runs the six checks in one order, through the dispatcher | validation-and-config.md 2.1 | type; suite of bad frames | "[R-VAL-1] the turn socket answered `not-allowed` where the page answered `invalid-input`: a transport calls the dispatcher and checks nothing itself" | planned, S04 (page), S17 (turn socket) | new, then each moved family |
| R-VAL-2 | An input field's type states its limit | validation-and-config.md 2.3 | generator test | "[R-VAL-2] field `title: String` in `NoteAddInput`: use `Name`, `Text<N>` or a newtype that states its limit" | planned, S04 | new |
| R-VAL-3 | An input over a limit is refused; a cut output says so | validation-and-config.md 2.3 | review (input); generator test (output) | "[R-VAL-3] `Vec<Row>` in an output with no `truncatedAt`: a list with a ceiling says when it was cut" | planned, S04 | new |
| R-VAL-4 | A bad input is `invalid-input` with field, rule and limit, never the value | validation-and-config.md 2.3 | type | not yet worded: written with the check, in the slice named | planned, S04 | new |
| R-VAL-5 | A path is lexical at decode and resolved inside its grant by the port | validation-and-config.md 2.4 | lint (enforced: `canonicalize`, family file); generator test | "[R-VAL-5] `rootPath: String` in an input: use `GrantedRoot` or `RelativePath`" | enforced in part; planned, S04 | all |
| R-VAL-6 | Before the grants are read, a path is refused with `starting` | validation-and-config.md 2.4 | test | not yet worded: written with the check, in the slice named | planned, S04 | all |
| R-SER-1 to R-SER-10 | The ten wire rules | validation-and-config.md 4 | generator test per domain | "[R-SER-3] `enum JobState` is tagged `state`: tag a wire enum with `kind`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-11 | A file states its format and its kind decides the reader | validation-and-config.md 6 | inventory test | not yet worded: written with the check, in the slice named | planned, S04 | all |
| R-CFG-1 | A setting has one home, on one list | validation-and-config.md 5.1 | generated-and-compared | "[R-CFG-1] setting `sessionNames` has no row: add it with its type, default and home" | planned, S04 | new, then touched |
| R-CFG-2 | A Rust-held setting is read by a query and changed by one act | validation-and-config.md 5.1 | architecture test | not yet worded: written with the check, in the slice named | planned, S10 | new |
| R-CFG-3 | A setting always has a value; what sends or allows defaults to off | validation-and-config.md 5.1 | table test | not yet worded: written with the check, in the slice named | planned, S04 | all |
| R-CFG-4 to R-CFG-8 | Add with a default; a new meaning is a new key; unknown keys kept; a damaged file is set aside | validation-and-config.md 5.2 | table test over committed old files | "[R-CFG-6] `kept.someNewerKey` was lost on rewrite" | planned, S04 | all |
| R-CFG-9 | Every page key is listed and goes through the helper | validation-and-config.md 5.3 | key test (enforced for 26 keys); lint | the existing check's own message | enforced in part; ratcheted | all |

### Testing ([testing.md](testing.md), 15 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-TEST-1 | A part is tested in the style of its layer | testing.md 2.1 | lint files per kind; ratchet R15 | not yet worded: written with the check, in the slice named | planned, S04, S05 | new |
| R-TEST-2 | A joint has one suite, fed to both sides from one committed file | testing.md 2.2 | the joint map's test | "[R-TEST-2] joint `turn socket to tool server` names no suite" | enforced for package contracts (24 case tables); planned for the rest, S04 to S19 | new |
| R-TEST-3 | Each operation commits examples; the page has one typed fake | testing.md 3 | generator test; ratchet R15 | "[R-TEST-3] `ListeningPortsFailure::ProcessGone` has no example: add `.failure(\"process-gone\", …)` to `examples()`" | planned, S04 | new, then each moved family |
| R-TEST-4 | A port has one fake, `Scripted<Port>`, beside the port | testing.md 4 | architecture test | "[R-TEST-4] `struct FakeProcesses` in `x_tests.rs` implements the port `Processes`: use `ScriptedProcesses`, or extend it" | planned, S05 | new |
| R-TEST-5 | A fake and the real thing pass one table of cases | testing.md 4 | suite | "[R-TEST-5] `ScriptedProcesses` answered case `gone-between-list-and-read` differently from `KernelProcesses`" | planned, S05 | new |
| R-TEST-6 | No test reads a real clock or sleeps | testing.md 5 | service lint file; count ts-1 | "[R-TEST-6] `Instant::now()` in a service crate: ask the `Clock` port" | planned, S05; ratcheted from 68 | new, then touched |
| R-TEST-7 | No real agent program; a real program only in its port's crate | testing.md 5 | family lint file (enforced outside tests); count ts-2 | not yet worded: written with the check, in the slice named | ratcheted from 167 | new, then touched |
| R-TEST-8 | A test shares nothing | testing.md 5 | `unsafe_confined.rs` | the existing check's own message | enforced | all |
| R-TEST-9 | A test's name is a sentence | testing.md 6 | architecture test | not yet worded: written with the check, in the slice named | planned, S04; 1 offender | all |
| R-TEST-10 | A test lives beside what it tests | testing.md 6 | architecture test | "[R-TEST-10] `tests/ports.rs` tests one module from outside: move it beside the module" | planned, S04 | new, then touched |
| R-TEST-11 | One switch rewrites goldens, and the failure names the command | testing.md 6 | architecture test | "[R-TEST-11] this golden's failure does not name its rewrite command" | planned, S04; ratcheted from 21 switches | new, then touched |
| R-TEST-12 | A property test names its law | testing.md 6 | review: a tool cannot judge a law's name | none: held by review (section 4) | planned | new |
| R-TEST-13 | A slice adds its named tests | testing.md 7 | the scaffold writes the stubs; review of the pull request | not yet worded: written with the check, in the slice named | planned, S04 | new |
| R-TEST-14 | A check is proven by a planted failure, a green tree and an idle guard | testing.md 8 | the rulebook's test | the existing check's own message | enforced as a method; planned as a test, S04 | new |
| R-TEST-15 | A new crate's tests meet the first-green budget | testing.md 9 | measured per slice | not yet worded: written with the check, in the slice named | planned, S04 | new |

### Errors ([errors.md](errors.md), 13 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-ERR-1 | A failure means it did not happen; "cannot tell" is `Unknown`, `AsOf` or `Unsettled`, never `Err` | errors.md 2 | type (one `Outcome` with three values; one reply with four kinds, two of them for acts only) and suite T21 | "this failure may have happened: answer Outcome::Unsettled instead of Err" | planned: S10 | new |
| R-ERR-2 | Every failure has one of seven failure classes, by a required method | errors.md 3.1 | type (no default method), lint (no wildcard arm in a failure module) | "class() has no arm for this variant: say who must act" | planned: S04 | new |
| R-ERR-3 | A failure carries typed details and no text | errors.md 3.2 | type (`Detail` bound), generated-and-compared | "a failure field must be a Detail: use an id, a number, a closed enum or Label" | planned: S04 | new |
| R-ERR-4 | Every ask has one request id, on its reply and on every log event it causes | errors.md 3.3 | suite (the dispatcher's suite checks every reply and event) | "this reply has no request id: take it from the Ask" | planned: S04 | new |
| R-ERR-5 | Errors are typed enums; `String`, boxed and `anyhow` errors are refused outside tests | errors.md 4 | lint (`disallowed-types`), ratchet | "use a typed error enum: see errors.md R-ERR-5" | ratcheted: er-1; none allowed in a service crate | new, then touched |
| R-ERR-6 | A lower error becomes a failure by a written match | errors.md 4 | architecture test (no blanket `From` for a failure enum) | "map this error to a code by hand, or declare it a defect" | planned: S04 | new |
| R-ERR-7 | No `unwrap`, `expect`, `panic!`, `unreachable!`, `todo!`, `unimplemented!`, indexing or slicing outside tests | errors.md 5 | lint (Clippy with `-D warnings`) | Clippy's own message, then "return defect!(\"what\") for an impossible state" | enforced for `unwrap_used`, `indexing_slicing`, `panic` (`Cargo.toml:62-65`); ratcheted for `expect_used`: er-2 | all |
| R-ERR-8 | The app unwinds; a panic stops at one of four named edges | errors.md 5 | suite (one planted panic per edge), architecture test (no other `catch_unwind` in a service crate) | "catch_unwind belongs to the four edges of errors.md R-ERR-8" | planned: S05, S10 | new |
| R-ERR-9 | A `Result` is returned, turned into a value, or dropped through `ignore` with a reason | errors.md 6 | lint (`let_underscore_must_use`), ratchet | "a dropped Result needs a reason: use ignore(result, Dropped::…)" | ratcheted: er-3 | new, then touched |
| R-ERR-10 | An error is logged once, at the edge where it stops being an error | errors.md 6 | review: "logged on the way" is not a shape a lint can name; the `log_line!` macro makes the edge the short path | "log at the edge that answers, not here" | planned: S04 | new |
| R-ERR-11 | Only the outermost caller retries, by failure class; a failure before the log step leaves no receipt | errors.md 7 | suite (scripted run, door suite) | "retry belongs to the caller: return the failure" | planned: S10, S22 | new |
| R-ERR-12 | The person reads a sentence the page owns, in three parts; Rust sends none | errors.md 8 | generated-and-compared (a sentence and an agent line per code, four locales) | "code X has no sentence in ko: add failures.X" | planned: S04 | new |
| R-ERR-13 | An operation's failure reaches an agent as a readable result, never a protocol error | errors.md 10 | suite (engine suite, the tool server's contract tests) | "answer isError with the failure object: a protocol error is for a malformed message" | enforced for the public tools (`answer.rs`); planned for turn tools: S16 | all |

### Lifecycle ([lifecycle.md](lifecycle.md), 7 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-LIFE-1 | The app starts in nine stages; each takes what earlier stages made | lifecycle.md 2 | type (stage constructors), suite (a failed stage gives the table's result) | "stage N needs stage M's value: pass it, do not look it up" | planned: S05 | new |
| R-LIFE-2 | Shutdown is the start order backwards, each stage bounded | lifecycle.md 3 | suite (a stuck part at each stage; quit still ends within the sum of bounds) | "this stage has no bound: give it one from quality-and-budgets.md" | enforced for the blocking drain (`lib.rs:718-731`); planned for the rest: S05 | all |
| R-LIFE-3 | Everything a crash can leave is handled at the next start | lifecycle.md 4 | suite (one planted leftover per row), generated-and-compared against `app-files.toml` | "this file kind has no row in the start-cleanup suite: add one" | planned: S04, S10 | new |
| R-LIFE-4 | One app per channel, one keeper per hosted agent; a second start changes no file | lifecycle.md 5 | suite | "a second start wrote a file: do the check before stage 2" | enforced for the app (`lib.rs:199`); planned for keepers: S20 | all |
| R-LIFE-5 | Every program starts through the process port: no shell, an absolute path, a stated environment and folder, its own group, a cap on every pipe, a deadline | lifecycle.md 6 | lint (`disallowed-types`), type (`Start` has no defaults) | "start programs through the process port: see lifecycle.md R-LIFE-5" | ratcheted: lc-1 | new, then touched |
| R-LIFE-6 | A program is ended by whose it is; a signal goes only to a process key | lifecycle.md 7 | type (`End`, `ProcessKey`), lint (`disallowed-methods`), suite (a program that ignores TERM) | "signal a ProcessKey through the port: a bare process id may be another program" | planned: S03, S05 | new |
| R-LIFE-7 | Before admission opens an ask is `starting`; after it closes, `app-closing`; nothing is queued in Rust | lifecycle.md 2, 3 | suite (the dispatcher's suite) | "answer starting or app-closing: do not hold the ask" | planned: S04 | new |

### Observability ([observability.md](observability.md), 6 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-OBS-1 | A log line is an event: a fixed code and typed fields; free text cannot be logged | observability.md 2 | type (`LogValue`), lint (`disallowed-macros` for the `log` macros and `println!`) | "use log_line!: free text may carry the person's data" | ratcheted: ob-4 | new, then touched |
| R-OBS-2 | Four levels with fixed meanings; an idle app writes no line; a repeated event is counted | observability.md 3 | suite (an idle fixture writes 0 lines in 60 s; a program failing each second writes 2 lines in 10 s) | "this event fires per beat: lower it to debug or count it" | planned: S05 | new |
| R-OBS-3 | Every log has a cap and is on the list of files | observability.md 4 | generated-and-compared (`app-files.toml`, `persistence.md` R-PERS-10) | "add a cap to app-files.toml, and name what trims it" | enforced for the app log's size (`lib.rs:111`); planned for the rest: S04 | all |
| R-OBS-4 | Every event an ask causes carries its request id | observability.md 5 | suite (the dispatcher's suite, per operation), type (`log_line!` inside an ask takes the id from `Ask`) | "this event has no request id: raise it through ask.log_line!" | planned: S04 | new |
| R-OBS-5 | Counts live in memory and are read by one query; nothing is exported | observability.md 6 | architecture test (no outbound host for counters: the outbound inventory test that exists), suite | "counters stay on this computer: read them through diagnostics.counters" | enforced for "no export" (`outbound-inventory.contract.test.ts`); planned for the query: S05 | all |
| R-OBS-6 | A secret, vault text, a name, a path, a program's error output and an error's text are never logged | observability.md 2 | type (no `LogValue` for text); a contract test greps the generated event list for a field named like text | "this field is text: log an id Atlas made" | planned: S04 | new |

### Persistence ([persistence.md](persistence.md), 10 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-PERS-1 | Atlas writes in five places; each file has one writer, on one committed list | persistence.md 2 | generated-and-compared (inventory test against `app-files.toml`) | "this path is not in app-files.toml: add its line with an owner and a kind" | planned: S04 | new |
| R-PERS-2 | A file is replaced whole or appended to; never written in place | persistence.md 3 | lint (`disallowed-methods`: `std::fs::write`, `File::create`, `set_len`, `seek` on a writer, in service crates) | "write through confined_files::write_atomically or the log port" | ratcheted: ps-1 | new, then touched |
| R-PERS-3 | A write to an existing file names the version it read; a mismatch is `changed`, never an overwrite | persistence.md 3.1 | type (`write_atomically` takes an `Expectation`) | "say what you read: Expectation::ModifiedAt(..) or ::Text(..)" | enforced in `confined-files` (`atomic_write.rs:21,384`) | all |
| R-PERS-4 | An append is one whole line in one write, with the flush its kind needs | persistence.md 3.2 | type (the log port takes a finished line and a `Durable`), suite (crash suite) | "build the whole line, then append once" | planned: S10 | new |
| R-PERS-5 | Every reader accepts what a crash can leave: a temporary, the old file, a torn last line | persistence.md 4 | suite (one crash suite over every file kind on the list) | "add app-files.toml's new kind to the crash suite" | planned: S10; the sweep is enforced (`temporary_name.rs`) | new |
| R-PERS-6 | A lock is advisory, short, never held across a wait, never deleted, and never the only guard | persistence.md 5 | lint (no lock guard alive across `.await`, in the service lint file); review for "never the only guard", because it is a property of a design, not of a line | "release the lock before waiting; correctness comes from the expectation check" | planned: S05 | new |
| R-PERS-7 | Atlas's own files are UTF-8, line feeds, JSON Lines or sorted JSON; the person's files are never normalised | persistence.md 6 | suite (round-trip case), lint (`from_utf8_lossy` outside the process port) | "this text may be written back: read it as UTF-8 and fail with not-utf8" | enforced for the vault's Markdown (`document.rs` tests); ratcheted: ps-2 | all |
| R-PERS-8 | What Atlas creates is readable only by the person (`0700`, `0600`) | persistence.md 7 | suite (the inventory test checks the mode of every file it finds) | "create this file through the port: it sets 0600" | planned: S04 | new |
| R-PERS-9 | A scratch file comes from `scratch-files`; earlier starts' scratch is removed at start | persistence.md 7 | lint (`disallowed-methods`: `std::env::temp_dir` outside `scratch-files`) | "ask scratch-files for a folder: it is removed at the next start" | ratcheted: ps-7 | new, then touched |
| R-PERS-10 | Every file that grows has a cap and something that enforces it | persistence.md 7 | generated-and-compared (inventory test) | "add a cap to app-files.toml, and name what trims it" | planned: S04 | new |

### State after a crash ([crash-table.md](crash-table.md), 5 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-STATE-1 | A run reserves a step in its counters, under the keyed hash, before the step; a counter only rises | crash-table.md 1, 2 | type (the supervisor can build a request id only from a `Reservation` the counters returned), suite (I15: a ledger with its failed-attempt lines removed still refuses the attempt past Q20) | "this step has no reservation: call counters.reserve(step) and use the id it returns" | planned: S22 | new |
| R-STATE-2 | At start the door makes a receipt for every request id in its kept log; a run's receipt stays until acknowledged | crash-table.md 3 | suite T21: a crash after each step, then the same id is asked about, and the effect port reads at most one | "T21: the effect ran twice for one request id after a crash at step N" | planned: S10 | new |
| R-STATE-3 | After a restart a supervisor reads receipts; it never sends a reserved id again | crash-table.md 3, 4 | type (`Reservation` is not rebuilt from a ledger line; only `counters.reserve` makes one, and it returns only a new id), suite (the scripted run) | "a reserved id is asked about, never sent again: read its receipt" | planned: S19 | new |
| R-STATE-4 | Every ledger line carries the installation's id; a fold uses only its own installation's lines for state | crash-table.md 4 | type (the line constructor takes the id), suite (a ledger with another id's "started" line resumes nothing) | "this ledger line has no installation id: build it with Line::new" | planned: S22 | new |
| R-STATE-5 | Where the counters and the ledger disagree beyond the newest reservation, the counters win and the run pauses with one sentence | crash-table.md 4 | suite (one case per row of section 4) | "the fold shows less than the counters: pause the run, do not continue" | planned: S22 | new |

### The page joint ([page-joint.md](page-joint.md), 22 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-PAGE-1 | The page reaches an operation only through the client. | page-joint.md 3 | lint; ratchet | "`invoke` is imported outside the client: call the operation with `call`, `useFact` or `useAct` from `@/shared/lib/atlas-client`" | ratcheted: 270 sites, pj-5 | new, then touched |
| R-PAGE-2 | No hand-written type mirrors a wire type. | page-joint.md 3 | generated-and-compared; ratchet | "the generated files differ: `ATLAS_WRITE_CATALOGUE=1 cargo test -p <crate> catalogue`" | ratcheted: 348 types, R2 | new, then touched |
| R-PAGE-3 | The page validates no reply at run time; compiled examples prove the types. | page-joint.md 3 | generated-and-compared; type | "`<operation>` has no example of code `<code>`: add it to the examples in its operation's file" | planned: S04 | new |
| R-PAGE-4 | An answer is one tagged value (ok, failed, and for acts unsettled or waiting), and no screen catches an operation's rejection. | page-joint.md 4 | type; lint | "the `failed` arm of `Reply` is not handled: show it with `FailureLine` or `treatmentOf`" | planned: S04 | new |
| R-PAGE-5 | A failure the page makes comes from the closed page list. | page-joint.md 4 | architecture test; ratchet | "`codedFailure('x', …)` builds a failure outside the page list: return it from the operation in Rust, or add `x` to `page-failures.ts` with its failure class" | ratcheted: 40 files, pj-1 | new, then touched |
| R-PAGE-6 | A failure's sentence comes from its code and details through one table. | page-joint.md 5 | generated-and-compared; ratchet | "code `<code>` has no sentence in `<locale>`: add `failures.<code>` to `messages/<locale>/failures.json`" | ratcheted: 90 sentences in `nativeErrors`, pj-2 | new, then touched |
| R-PAGE-7 | A screen treats a failure by its failure class, through `treatmentOf`. | page-joint.md 5 | lint | "the failure class is read in one place: use `treatmentOf(failure)` or `FailureLine`" | planned: S04 | new |
| R-PAGE-8 | Only the client repeats a call, and only as `retry` says. | page-joint.md 5 | architecture test; suite | "a screen does not repeat a call: `retry` in the failure decides, and the client does it" | planned: S04 | new |
| R-PAGE-9 | A `Known` value is read through `whenKnown` or `KnownValue`, both arms given. | page-joint.md 6 | lint; type | "a `Known` value is read with `whenKnown` or `KnownValue`, so the unknown arm cannot be skipped" | planned: S08 | new |
| R-PAGE-10 | `null` means "known, none", a whole reply is never `null`, and `undefined` never crosses. | page-joint.md 6 | generated-and-compared | the wire rule's message (validation-and-config.md 4) | planned: S04 | new |
| R-PAGE-11 | The page computes no fact from facts. | page-joint.md 6 | ratchet; review, because no lint can tell arithmetic that formats from arithmetic that decides | "`signals/` gained a file: compute it in the fact owner and send the field" | ratcheted: 9 files, pj-6 | new, then touched |
| R-PAGE-12 | A fact on screen is held by `useFact`, one copy per question. | page-joint.md 7 | architecture test | "`useEffect` in `<file>` calls `call(` for a query: use `useFact`, which also listens for the signal" | planned: S08 | new |
| R-PAGE-13 | A signal says when to ask; the page never polls. | page-joint.md 7 | suite; ratchet | "a page timer asks for a fact: hold it with `useFact`; the signal says when" | ratcheted: 18 timers, R3 | new, then touched |
| R-PAGE-14 | The page has one timer that asks and one ticker that draws; no threshold is crossed on the page. | page-joint.md 7 | lint; ratchet | "a screen keeps no timer: ask with `useFact`, word an age with `useNow`" | ratcheted: 27 files, pj-4 | new, then touched |
| R-PAGE-15 | A value is drawn as current only while it is confirmed; it is named behind, then removed. | page-joint.md 7 | suite | "row `<n>` of the four conditions does not hold: `<what was still drawn>`" | planned: S08 | new |
| R-PAGE-16 | A press sends one act with one request id, and the control's state is the request's. | page-joint.md 9 | suite | "two presses sent two calls: read `state` from `useAct`" | planned: S10 | new |
| R-PAGE-17 | An offer and a card are drawn by `OfferCard` from the one offer shape. | page-joint.md 9 | suite | "`<act>`'s example offer does not render: an offer has one shape (acts.md 4)" | planned: S10 | new |
| R-PAGE-18 | An act's result is drawn from the fact it changed. | page-joint.md 9 | type; suite | "the control went idle before the fact reached revision `<n>`: `useAct` waits for the receipt's revisions" | planned: S10 | new |
| R-PAGE-19 | "Cannot tell" offers Check again with the same request id, never Try again. | page-joint.md 9 | type; suite | "the unsettled state offers a new request: use `checkAgain`" | planned: S10 | new |
| R-PAGE-20 | After a reload the page asks what is pending and stores no request id. | page-joint.md 9 | architecture test | "`sessionStorage` is written in `<file>`: pending work is asked from Rust with `pending_for_window`" | planned: S10 | new |
| R-PAGE-21 | First ask, none, unknown and failed each have one component. | page-joint.md 8 | ratchet; review, because "is a wait" cannot be told by a lint | "a screen draws its own wait: compose `FactView`" | planned: S08 | new |
| R-PAGE-22 | A stream is consumed through the client, in order or from a new snapshot. | page-joint.md 10 | suite; lint | "`Channel` is imported outside the client: use `openStream`" | planned: S15 | new |

### The joint map ([joints.md](joints.md), 3 rows)

| Id | Rule | Why | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-JOINT-1 | Every joint between two parts has a row in this file with its status. | joints.md 1 | review, because the list of parts is prose today; an architecture test is on the open list | "a new joint has no row: add it to detail/joints.md with its status" | planned: with the full rows | new |
| R-JOINT-2 | A joint is called shown only when something supports the joint itself, not its two sides. | joints.md, "In one minute" | review | "the evidence is for one side only: mark the joint assumed" | planned | new |
| R-JOINT-3 | One question has one decider; a second part that needs the answer asks the first. | joints.md 2 | review; the door suite and the fleet gate for the two named cases | "two parts decide `<question>`: name the owner and make the other ask" | planned: S10 | new |

---

## 7. The package's own ids

These keep their ids and are cited as such. An invariant (`I`) or a concurrency rule (`C`) is a
rule; an architecture test (`T`) and a ratchet (`R<n>`, with no area code) are mechanisms that the
rows above name.

### Invariants (17)

| Id | Rule | Held by |
|---|---|---|
| **I1** | **A fact has one owner.** One module reads a source; everyone else asks the owner | the source's read functions are refused by lint outside the owner's module; ratchet R4 |
| **I2** | **Every act passes the door.** No code changes a file, a process, an agent's input or a consent except inside an act the door runs | an act's code is handed the effect ports of its authority class and nothing else, and a query is handed none; effect functions take proofs only the door can make (I5, I6) and are refused by lint elsewhere; ratchet R5 |
| **I3** | **The transport says who is calling.** A request never names its own caller or authority | `Caller` has no public constructor and no `Deserialize`; only one of three mints can make one, and the root hands each mint to one transport module; a compile-fail test builds one without a mint; a schema test refuses an input with a caller field |
| **I4** | **Unknown is never written as ended, sent or done.** | the types: `Life::Ended` can be built only from an exit proof; a receipt has `Unsettled`; a property test removes each source in turn and checks no status becomes ended |
| **I5** | **A target is verified again just before the effect.** A process is named by its process key, never its id alone | effect functions take `Verified<T>`, which only the door's verify step returns and which cannot be stored |
| **I6** | **Logged before done.** The line that says what will happen is on disk before it happens. One exception (record D7): when the log cannot be written, an act that only stops something may still run as an *unrecorded stop*; it is marked so on screen, and a note line is written when the log returns | effect functions also take `Logged`, which the act log's writer returns after the line is flushed; only the stop acts' code accepts the unrecorded form |
| **I7** | **A signal carries no content.** | the `topics!` macro accepts only id types; a compile-fail test holds a text field |
| **I8** | **Permission rules live once, in Rust.** | one judge function; ratchet R6 to zero; the engine's suite refuses a request outside the mandate with no page running |
| **I9** | **Nothing is read without a lease.** | a lane reads only what the lease table says is wanted, and an architecture test holds that only a lane calls a source; a test with counting sources sees no read after the lease is gone (budget Q2) |
| **I10** | **Every wait has a deadline and every queue a bound.** | the service lint file refuses unbounded channels, thread spawns, blocking in place and waiting on a program without a deadline; ratchet R8 |
| **I11** | **Files are the truth.** App data holds only what can be rebuilt, records of what Atlas did, and consent | an inventory test lists every file the app process can write under app data, each marked rebuildable, record or consent; a test starts with empty app data and gets the same facts, run twice: with nothing alive, and with a live keeper |
| **I12** | **The keeper holds handles, never rules.** | a dependency check on the keeper's closure; its message list is a committed file with no domain word in it |
| **I13** | **Domains meet through a fact, then a composition, then a port.** No service crate depends on another | `family_boundary.rs`, which already fails this edge by name |
| **I14** | **An agent gets no authority the person did not give.** | the authority table: authority class by caller kind, each cell one of a closed set, committed; the table of every act by caller kind is generated from it, and a new act fails the test until its generated row is committed |
| **I15** | **A run's limits are code.** Depth, attempts, ceilings and the breaker are checked by the supervisor and the door, never left to a prompt | a scripted planner that asks for one attempt too many is refused, with no model in the test; a ledger with its failed-attempt lines removed still refuses the fourth attempt, because the counters are kept beside the allowance and not in the ledger |
| **I16** | **An edge is kept as a level, or its loss is declared.** What happened once (a report, a request, an exit) is held by its owner until consumed; a source that may have missed something says so with a gap | the only inbox constructor takes an overflow rule (coalesce, gap or refuse); a property test drops each single observation from each script and checks the status stays equal or becomes unknown, never another definite value |
| **I17** | **Time comes from one clock port, and every age uses the awake clock.** | a lint refuses reading the time outside one module; resolver tests own both clocks |

### Concurrency rules (6)

| Id | Rule | Held by |
|---|---|---|
| **C1** | **State that lives long belongs to one actor.** One async task owns it; others send messages. No new static lock | one owner is invariant I1 in code; a lock shared by callers is how facts got keyed by nothing |
| **C2** | **Every inbox is bounded and says what overflow does**: coalesce (only the latest matters), gap (tell the owner something was missed), or refuse (the sender gets `busy`) | invariants I10 and I16. The constructor takes the rule, so no inbox exists without one. Which rule fits which queue is argued in [events.md](../events.md), section 11.3 |
| **C3** | **An actor never waits for another actor's answer.** It sends and goes on; the answer comes back as a message | two actors waiting on each other is the only way this pattern can deadlock |
| **C4** | **Anything that can block runs through one function**, `run_blocking(class, deadline, work)`, on the one blocking pool, with a bound per class | one place to bound, time and count; a runtime worker is never held |
| **C5** | **Every wait on something outside has a deadline, made by the clock port, and expiry is a named outcome**, never silence. For a program, expiry ends its process group | invariant I10; today's Git read has none (`work_status/git_read.rs:23-28`) |
| **C6** | **Cancellation runs down a tree, for reads, turns and attempts.** The app holds a root token; an actor, a turn and an attempt each hold a child. Ending the parent ends the children. **An act hangs from the root alone**, never from its caller | a closed window, a cancelled turn and a quit are then one mechanism; a half-done act is never cut because someone stopped looking |

### Architecture tests (21)

| Id | Holds | Fails when | Failure message |
|---|---|---|---|
| T1 | every operation file is listed | a file under a `operations/` folder is not in that domain's `operations.rs` | "`listening_ports.rs` is not registered: add `catalogue.query::<ListeningPorts>(facts.present());` to `operations.rs`" |
| T2 | a name is typed in one place | an operation's name appears as a string in hand-written Rust outside its own file, or in the page outside the generated names | "`\"listening_ports\"` is typed by hand in `x.rs`: use `ListeningPorts::NAME`" |
| T3 | one operation per file | a file under `operations/` implements two operation traits, or none | "split it: one operation, one file" |
| T4 | names are well formed | a name is not unique, is not lower snake case, or its summary is over 160 bytes | the two files that share the name, or the length |
| T5 | generated files are current | a declaration and its generated files differ | the command that rewrites them |
| T6 | an input refuses unknown fields | an input schema allows extra properties | "add `deny_unknown_fields` to `ListeningPortsInput`" |
| T7 | the authority table is complete | an act has no row, or a row names no act, or a generated row is wider than its class cell for any caller kind | the row to add, ready to paste |
| T8 | a query cannot wait | a query's file names a port, an adapter, the file system or a program | "`listening_ports` reads a port, so it can wait: make it a `Fetch`, which has a deadline" |
| T9 | a one-call act names its targets | an act marked `OneCall` whose `offer` returns a target its input did not name | "make it two calls: the caller must see the offer" |
| T10 | every exception slug exists | an operation names a slug with no marker in the exception files, or a marker is named by nothing | the slug and the file to add it to |
| T11 | every adapter passes one suite | an agent program's adapter fails any case of the shared suite | the part and the case |
| T12 | every provider passes one suite | a provider's row and its goldens disagree | the row and the golden |
| T13 | no agent program or provider is named outside its crate | a program's id, a provider's id or a field only one program sends (`claudeCode`) appears in another crate, the judge and the turn engine included | "ask the adapter: `program.conversation()`"; a ratchet until it reaches zero |
| T14 | a playbook names real operations | a shipped playbook names an operation the catalogue does not hold | the name and the nearest three real names |
| T15 | scaffolds match the budget | a scaffold's dry run lists more files than Q24 allows | the extra file |
| T16 | the handler list only shrinks | a name is added to the fall-through list that is not a shell command | "declare it as an operation: `pnpm operation:new`" |
| T17 | a transport calls only the dispatcher | a file under `transports/` names a domain crate or a legacy module | "a transport calls `dispatch`: put the logic in an operation" |
| T18 | a composition has no window | a file under `compositions/` names `tauri` | "pass what you need in as a port" |
| T19 | a service crate is closed | a service crate has a public item its `lib.rs` does not export by name | "make it private, or export it from lib.rs" |
| T20 | a new domain is a crate | a new top-level module appears in the app crate outside the named places | "a new domain starts as a crate: `pnpm operation:new --domain=<new>`" |
| T21 | every act can say whether it happened | an act's test file does not give the door suite its three scripted worlds, or `settled` answers wrongly in one of them, or a crash after one of the door's steps leaves a receipt that is not true, or, after that crash, the second program asks about the same request id and the effect port has been called more than once across both | "fill in `after()` in `dev_server_end_tests.rs`: the world once the act has happened" |

### Ratchets (16)

| Id | Counts | Today | Target | Slice |
|---|---|---|---|---|
| **R1** | command names answered by the old handler list instead of the catalogue | 290 (N1) | the shell commands only, each on a named list | S04 |
| **R2** | types declared by hand in bridges | 348 (N4) | 0 | S04 |
| **R3** | page timers that ask for facts | 18 (N5) | 1, the lease renewal | S08 |
| **R4** | files that run a process listing, `git status` or a session-file read outside their fact owner | counted by S05 | 0 | S05 |
| **R5** | sites that signal a process or remove a worktree outside the act door | counted by S10 from N11 | 0 | S11 |
| **R6** | page files that decide a permission | 11 under `permissions/`, plus `round-scope.ts`, `judge-page-write.ts` (core spec 9.3) | 0 | S16 |
| **R7** | places that decide an agent's status | 3 in the page (audit finding 4) | 1, in Rust | S09 |
| **R8** | `in_place` calls; thread spawns; static locks; unbounded channels | 132; 49; 78; 31 (N10) | each falls; new code adds none | S05 |
| **R9** | app-crate files over 800 lines | 16 (N13) | falls as a family moves. A file may stay on a committed list for good, with one line saying why it is one job (`architecture.md` forbids splitting for length alone); what fails is a file that crosses the line without being added by name | S15 |
| **R10** | logs of acts | 3 (N12) | 1 for the app process, 1 for the tool server, one line shape | S10 |
| **R11** | module edges inside the app crate; mutual pairs | 223; 11 (N18) | each falls; a new edge or a new mutual pair fails at once; a listed edge that is gone fails until its line is removed | S04 |
| **R12** | lists of agent programs outside `agent-programs` | about 29 (N23) | 0 | S17 |
| **R13** | lists of model providers outside `model-providers` | 12 (N24) | 0 | S23 |
| **R14** | places that state a tool's kind | 5 (N25) | 1, its line in `tools.json` | S23 |
| **R15** | test files that answer a catalogue operation by name outside the typed helper | counted when the first family moves | 0 | S04 |
| **R16** | top-level modules of the app crate that are not the shell, the transports or the compositions | 51 (N18) | 0 | S04 |
