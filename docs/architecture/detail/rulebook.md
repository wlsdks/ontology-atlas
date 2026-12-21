---
title: "The rulebook: every rule, what holds it, what it prints, and when it binds"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# The rulebook

**Read this first.** Coding agents and people read this file before they change Atlas's Rust or
the page's side of its joint to Rust. It is the one table of rule rows: an id, one sentence, the
file and section that state and argue the rule, what holds it, the exact message a violation
prints, its state today, and what code it binds. A rule is stated once, in bold, in its owner file,
with its reasons and what holds it; it is indexed here once; no other file restates it.

This file is written and kept by hand, and checked as section 5 says. The counts below are computed
from its rows:

268 rows: 20 enforced, 13 ratcheted, 225 planned, 10 withdrawn

| Area | enforced | ratcheted | planned | withdrawn | All |
|---|---|---|---|---|---|
| NAME | 1 | 0 | 18 | 0 | 19 |
| SIZE | 1 | 0 | 2 | 1 | 4 |
| DOC | 2 | 0 | 1 | 2 | 5 |
| LINT | 2 | 0 | 3 | 1 | 6 |
| FLAG | 0 | 0 | 4 | 0 | 4 |
| CHECK | 0 | 0 | 3 | 1 | 4 |
| VAL | 1 | 0 | 5 | 0 | 6 |
| SER | 0 | 0 | 10 | 1 | 11 |
| CFG | 1 | 0 | 8 | 0 | 9 |
| TEST | 3 | 1 | 9 | 2 | 15 |
| ERR | 2 | 2 | 9 | 0 | 13 |
| LIFE | 2 | 1 | 5 | 0 | 8 |
| OBS | 1 | 1 | 3 | 1 | 6 |
| PERS | 3 | 2 | 5 | 0 | 10 |
| STATE | 0 | 0 | 6 | 0 | 6 |
| PAGE | 0 | 6 | 16 | 0 | 22 |
| JOINT | 0 | 0 | 3 | 0 | 3 |
| FACT | 0 | 0 | 11 | 0 | 11 |
| EVT | 0 | 0 | 10 | 0 | 10 |
| PROC | 0 | 0 | 12 | 0 | 12 |
| TURN | 0 | 0 | 10 | 0 | 10 |
| BOT | 0 | 0 | 13 | 0 | 13 |
| invariant | 1 | 0 | 16 | 0 | 17 |
| concurrency | 0 | 0 | 6 | 0 | 6 |
| test | 0 | 0 | 22 | 0 | 22 |
| ratchet | 0 | 0 | 15 | 1 | 16 |

---

## 1. How to read a row

| Column | Means |
|---|---|
| **Id** | `R-<AREA>-<n>`. Areas: NAME, SIZE, DOC, LINT, FLAG, CHECK (conventions); VAL, SER, CFG (validation, wire types, settings); TEST; ERR; LIFE; OBS; PERS; STATE; PAGE; JOINT; FACT (facts); EVT (events); PROC (processes and the keeper); TURN (the turn engine); BOT (bots). The package's own ids keep their own form (section 7): `I<n>` an invariant, `C<n>` a concurrency rule, `T<n>` an architecture test, `R<n>` a ratchet. An id is never reused and never renumbered; a rule that goes is a `withdrawn` row that says where its content went |
| **Rule** | one sentence, present tense, one rule, shortened from the owner's statement and never different from it in meaning |
| **Source** | the file and section of the owner statement: a bolded `**R-X-n. sentence.**`, a `### R-X-n.` heading, or a table row whose first cell is `**R-X-n**`. There the rule is argued, and its "Held by" names the check. A row that points to another rule names it here |
| **Mechanism** | what holds it, strongest first: a **type** (it does not compile), a **lint**, an **architecture test** (reads the source tree), **generated-and-compared** (a generated file must equal the committed one), a **suite** (runs over every member of a kind), a **ratchet** (a count that only falls), or **review**, which says why nothing stronger can hold it |
| **Failure message** | what the check prints. It starts with the rule's id, says what is wrong, then what to do instead. "that of X" means the check of rule or test X prints it |
| **State** | `enforced`: a check exists today and is named. `ratcheted`: a count that only falls, with today's count. `planned`: the slice whose landing adds the check. `withdrawn`: the id is kept and its content lives where the Rule cell says |
| **Binds** | `all`: every file from the day the check lands. `new`: files created after that day. `touched`: an old file from the first change that touches the offending part. `new, then touched`: both |

Two rules about the rulebook itself (conventions.md R-CHECK-1, testing.md R-TEST-14): every check prints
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
| **New code is bound at once** | A new crate turns on every lint, uses the wire rules, the one fake and the one clock from its first commit. It has no exception list |
| **Old code is bound when it moves** | A command family that moves behind the dispatcher is rewritten to the rules in the slice that moves its page callers: its inputs become typed with limits, its errors become the failure object, its types follow the wire rules, its tests use the fakes. Its **name** does not change |
| **What does not move is counted** | For every rule old code breaks, today's offenders are counted and the count is committed. The check fails when the count rises, and fails when it falls without the committed number being lowered, so progress is recorded |
| **A count never rises, for any reason** | A new offender is not "added to the list". The pull request fixes it or changes the rule, with a record |
| **Touched means the part, not the file** | Editing line 40 of an old file does not oblige anyone to fix line 400. A `touched` rule binds the function, type or test that the change edits |
| **An opt-out is visible** | `#[expect(…, reason = "…")]`, a committed list entry, or a migration switch. `pnpm review:facts` lists each new one in the pull request (R-CHECK-4). `#[expect(` appears 226 times at `7cfd84fb46`, 556 after the deps-and-idioms branch |

Which state a rule starts in follows from one question: **how many offenders are there today?**

| Offenders today | The rule starts as | Example |
|---|---|---|
| none | `enforced` for all code the day its check lands | no file named `utils`; no feature flag; no `.unwrap()` outside tests |
| a few (under about ten) | fixed in the slice that adds the check, then `enforced` for all | one `types.rs`, one `test_` name, one pattern-named type |
| many, in code that will move | `planned` for new code; old code is rewritten as its family moves | untyped inputs, prose errors, the wire rules |
| many, in code that will not move soon | `ratcheted`, with today's count | 65 `mod.rs`, 86 `#[allow]`, 68 sleeps in tests |

---

## 3. The order in which planned rules become enforced

A rule turns from `planned` to `enforced` when its slice lands, and a slice is not done until each
of its rules has a check proven by a planted failure (R-TEST-14). The slices are those of
[migration.md](../migration.md); nothing here starts one. The table is computed from the State
column; a row that names two slices is listed under both.

| Slice | Rows whose check lands with it |
|---|---|
| S03 | R-LIFE-6, I5 |
| S04 | R-NAME-1, R-NAME-2, R-NAME-3, R-NAME-4, R-NAME-6, R-NAME-7, R-NAME-8, R-NAME-9, R-NAME-11, R-NAME-12, R-NAME-14, R-NAME-16, R-NAME-17, R-NAME-18, R-SIZE-4, R-DOC-2, R-LINT-1, R-LINT-2, R-LINT-6, R-FLAG-1, R-FLAG-2, R-FLAG-4, R-CHECK-1, R-CHECK-2, R-CHECK-4, R-VAL-1, R-VAL-2, R-VAL-3, R-VAL-4, R-VAL-5, R-VAL-6, R-SER-1, R-SER-2, R-SER-3, R-SER-4, R-SER-5, R-SER-6, R-SER-7, R-SER-8, R-SER-9, R-SER-10, R-CFG-1, R-CFG-3, R-CFG-4, R-CFG-5, R-CFG-6, R-CFG-7, R-CFG-8, R-TEST-1, R-TEST-2, R-TEST-3, R-TEST-10, R-TEST-11, R-TEST-13, R-TEST-14, R-ERR-2, R-ERR-3, R-ERR-4, R-ERR-6, R-ERR-10, R-ERR-12, R-LIFE-3, R-LIFE-7, R-OBS-4, R-OBS-6, R-PERS-1, R-PERS-8, R-PERS-10, R-PAGE-3, R-PAGE-4, R-PAGE-6, R-PAGE-7, R-PAGE-8, R-PAGE-10, R-JOINT-1, I3, I7, I11, T1, T2, T3, T4, T5, T6, T15, T16, T17, T18, T20, R1, R2, R11, R15 |
| S05 | R-NAME-10, R-NAME-19, R-LINT-5, R-TEST-1, R-TEST-4, R-TEST-5, R-TEST-6, R-ERR-8, R-LIFE-1, R-LIFE-2, R-LIFE-6, R-OBS-2, R-OBS-5, R-PERS-6, R-STATE-6, R-FACT-1, R-FACT-2, R-FACT-3, R-EVT-1, R-EVT-3, R-EVT-5, R-PROC-1, R-PROC-2, I1, I10, I16, I17, C1, C2, C4, C5, C6, T8, T19, R4, R8 |
| S06 | R-FACT-7, R-FACT-8, I9 |
| S07 | R-FACT-4, R-FACT-11 |
| S08 | R-PAGE-9, R-PAGE-12, R-PAGE-15, R-PAGE-21, R-FACT-9, R-FACT-10, R-EVT-7, R-EVT-8, R3 |
| S09 | R-EVT-2, R-EVT-4, I4, R7 |
| S10 | R-NAME-5, R-CFG-2, R-ERR-1, R-ERR-8, R-ERR-11, R-LIFE-3, R-PERS-4, R-PERS-5, R-STATE-2, R-PAGE-16, R-PAGE-17, R-PAGE-18, R-PAGE-19, R-PAGE-20, R-JOINT-3, R-FACT-5, R-EVT-6, R-EVT-10, R-PROC-3, I2, I5, I6, I14, C6, T7, T9, T10, T21, R5, R10 |
| S11 | R5 |
| S14 | R-FLAG-3 |
| S15 | R-SIZE-1, R-PAGE-22, R-TURN-1, R-TURN-2, R9 |
| S16 | R-ERR-13, R-LIFE-8, R-PROC-4, R-TURN-4, R-TURN-5, R-TURN-6, R-TURN-7, R-TURN-8, R-TURN-9, I8, R6 |
| S17 | R-NAME-15, R-VAL-1, R-EVT-9, R-TURN-3, T11, T13, R12 |
| S18 | I8 |
| S19 | R-TEST-2, R-STATE-3, R-BOT-1, R-BOT-3, R-BOT-7, R-BOT-8, R-BOT-11, I15 |
| S20 | R-LIFE-4, R-PROC-5, R-PROC-6, R-PROC-12, I12 |
| S21 | R-PROC-7, R-PROC-8, R-PROC-9, R-PROC-10, R-PROC-11, R-TURN-10 |
| S22 | R-ERR-11, R-STATE-1, R-STATE-4, R-STATE-5, R-FACT-6, R-BOT-2, R-BOT-4, R-BOT-5, R-BOT-6, R-BOT-9, R-BOT-10, R-BOT-12 |
| S23 | R-BOT-13, T12, T14, R13, R14 |
| S25 | I11, T22 |

Read as an order: **S04 first** (names, wire rules, examples, the settings list, the rulebook's
own test: everything the first typed operation needs), **S05** (the actor kit, the service lint
file, the clock, the fakes), **S10** (the act door: the proofs, the crash suite, the log), then the
turn engine's slices, then runs and bots.

---

## 4. Rules held only by review

Each says why no type, lint or test can hold it. If a row here gains a mechanism, it leaves this
list. Computed from the rows whose Mechanism starts with "review".

| Id | Rule | Why nothing stronger holds it |
|---|---|---|
| R-NAME-13 | A function's first word has one meaning | a lint on a first word gives too many false alarms (`read_` also names plain accessors); the five trait words are fixed by the traits themselves |
| R-DOC-3 | A comment gives a reason, in three lines at most | a tool cannot tell a reason from a restatement of the code; the cited paths and the language are checked by `docs:comment-refs` and `source:language` |
| R-CHECK-4 | A pull request names the rules it weakens | whether a pull request explains each weakening is a person's reading. The tool it relies on, `pnpm review:facts`, lists each new opt-out, list entry and switch; S04 adds `#[expect(` to the silenced patterns of `scripts/harness/weakened-checks.mjs`, so the tool sees opt-outs written under R-LINT-2 |
| R-VAL-3 | An input over a limit is refused; a cut output says so | for the input half: a `.min(` or `.take(` on an input has the same shape as an honest one on other data; the output half is held by the generator test |
| R-TEST-12 | A property test names its law | whether a name states a law is a judgement |
| R-TEST-13 | A slice adds its named tests | that the listed tests are the right ones for a slice is a person's reading; the scaffold writes the stubs, which fail until filled |
| R-ERR-10 | An error is logged once, at the edge where it stops being an error | "logged on the way" is not a shape a lint can name; the `log_line!` macro makes the edge the short path |
| R-JOINT-2 | A joint is called shown only when something supports the joint itself, not its two sides | whether evidence supports the joint itself or only one side is a reading of the evidence |
| R-JOINT-3 | One question has one decider; a second part that needs the answer asks the first | a second decider is a property of a design, not of a line; the door suite and the fleet gate hold the two named cases |
| C3 | An actor never waits for another actor's answer; the answer comes back as a message | an await on another actor's answer has the shape of any other await |

---

## 5. How this file is checked

The package check reads this file and every owner file. Slice S04 adds it to the repository as
`pnpm architecture:check`, beside the rulebook's own test (R-CHECK-1), with the command table of
`docs/DEVELOPMENT-CHECKS.md`; until then the review of a change to this package runs it.

| The package check fails when | Because |
|---|---|
| a rule id is bolded in an owner file and has no row here | a rule nobody can look up is a rule nobody follows |
| a row here names no bolded owner statement | an index entry with no argued rule behind it is a second statement |
| one id is bolded in two owner files | a rule has one owner |

The check does not judge whether a row's sentence says what its owner says; a pull request that
changes an owner statement changes its row in the same commit.

---

## 6. The rules, by area

### Names, places, size, comments, lints, switches, checks ([conventions.md](conventions.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-NAME-1 | A crate is kebab-case and named for what it owns | conventions.md 1.2 | architecture test | "[R-NAME-1] crate `x-utils` is named for a kind: name it for what it owns" | planned, S04; 0 offenders today | all |
| R-NAME-2 | A file is named for what it owns, never a kind or a label | conventions.md 1.2 | architecture test | "[R-NAME-2] `vault/vectors/types.rs` is named for a kind: name it for what its types describe" | planned, S04; ratchet from 1 | all |
| R-NAME-3 | No new `mod.rs` | conventions.md 1.2 | architecture test | "[R-NAME-3] new `mod.rs`: write `name.rs` beside the folder" | planned, S04; ratchet from 65 | new |
| R-NAME-4 | An operation is subject first; a query is a noun phrase | conventions.md 1.2 | generator test (T4) | "[R-NAME-4] `get_listening_ports` starts with a verb: a query is named for what it returns, `listening_ports`" | planned, S04 | new |
| R-NAME-5 | An act ends in a verb from the closed list | conventions.md 1.2 | generator test (T4) | "[R-NAME-5] `dev_server_kill` ends in `kill`, which is not an act verb: use `end`, or add the verb to `ACT_VERBS` in `atlas-contract` with its one meaning" | planned, S10 | new |
| R-NAME-6 | An operation's types are named from its name | conventions.md 1.2 | generator test (T4) | "[R-NAME-6] `ListeningPorts::NAME` is `agent_port_list`: the name is the type in snake_case, `listening_ports`" | planned, S04 | new |
| R-NAME-7 | A failure code names what is wrong as `<thing>-<state>`; kebab-case and uniqueness are R-ERR-2's | conventions.md 1.2; kebab-case and uniqueness: errors.md 3.1 (R-ERR-2) | suite | "[R-NAME-7] `ListeningPortsFailure::Failed` has the code `failed`: say what is wrong, as `<thing>-<state>`" | enforced for every shipped file under `src-tauri/src` (`coded-failure-sentences.contract.test.ts:167-171,235-238`); the catalogue suite from S04 | new |
| R-NAME-8 | No named event; topics only | conventions.md 1.2 | architecture test | "[R-NAME-8] `emit(\"x-changed\")` outside the signal hub: declare a topic in `topics!`" | planned, S04; ratchet from 7 | new |
| R-NAME-9 | An id is a newtype ending in `Id` | conventions.md 1.2 | generator test | "[R-NAME-9] field `agentId: String` in a wire type: use `AgentId`" | planned, S04 | new |
| R-NAME-10 | A port is a noun; its fake is `Scripted<Port>` | conventions.md 1.2 | architecture test | "[R-NAME-10] trait `ClockPort`: name the need, `Clock`" | planned, S05 | new |
| R-NAME-11 | No type ends in Manager, Service, Handler, Helper, Util, Impl | conventions.md 1.2 | architecture test | "[R-NAME-11] `struct SessionManager`: name what it holds or decides (an owner, an actor, a table)" | planned, S04; ratchet from 1 | new |
| R-NAME-12 | A quantity's name carries its unit | conventions.md 1.2 | generator test (wire types); review elsewhere | "[R-NAME-12] `timeout: Millis` in a wire type: name it `timeoutMs`" | planned, S04 | new |
| R-NAME-13 | A function's first word has one meaning | conventions.md 1.2 | review: a lint on a first word gives too many false alarms (`read_` also names plain accessors); the five trait words are fixed by the traits themselves | none: held by review (section 4) | planned, no check can hold it | new |
| R-NAME-14 | A test's name is a sentence, without `test_` | conventions.md 1.2 | architecture test | "[R-NAME-14] test `test_remove`: name the behaviour and its condition as a sentence" | planned, S04; ratchet from 1 | all |
| R-NAME-15 | Another product's name only in its adapter or row | conventions.md 1.2 | T13 | that of T13: "ask the adapter: `program.conversation()`"; a ratchet until it reaches zero | planned, S17; ratchet until zero | touched |
| R-NAME-16 | One operation, wholly in one file | conventions.md 2 | T1, T3 | that of T1: "`listening_ports.rs` is not registered: add `catalogue.query::<ListeningPorts>(facts.present());` to `operations.rs`" | planned, S04 | new |
| R-NAME-17 | `operations.rs`, a service `lib.rs` and `ports.rs` hold one kind of line | conventions.md 2 | architecture test | "[R-NAME-17] `operations.rs` holds a function body: it lists operations, put the logic in `operations/<name>.rs`" | planned, S04 | new |
| R-NAME-18 | A limit is a named constant in `limits.rs` and cites its budget | conventions.md 2 | architecture test | "[R-NAME-18] limit `OFFER_LIFE_MS` cites no budget: add `// Q<n>`, or say `// not a budget: <reason>`" | planned, S04 | new |
| R-NAME-19 | `pub` only on what `lib.rs` exports | conventions.md 2 | T19 | that of T19: "make it private, or export it from lib.rs" | planned, S05 | new |
| R-SIZE-1 | A file over 800 lines is on the list by name | conventions.md 3 | ratchet R9 | "[R-SIZE-1] `x.rs` crossed 800 lines: split it by job (`architecture.md`, 'When to split a file'), or add it to the list with its one-sentence job" | planned, S15; ratchet R9 from 16 | all |
| R-SIZE-2 | withdrawn: stated by R-NAME-16 | conventions.md 3 | withdrawn | withdrawn | withdrawn | none |
| R-SIZE-3 | At most seven arguments | conventions.md 3 | clippy | the existing check's own message | enforced | all |
| R-SIZE-4 | A definition stays under its byte budget | conventions.md 3 | generator test | "[R-SIZE-4] the definition of `agent_ports` is 5,210 bytes as an agent receives it, over its budget (Q36): shorten the doc lines of its fields, or split the operation" | planned, S04 | new |
| R-DOC-1 | withdrawn: a file says what it owns by its place (layers.md 4.3) | conventions.md 4 | withdrawn | withdrawn | withdrawn | withdrawn |
| R-DOC-2 | Every field of a type an agent reads has a doc line | conventions.md 4 | generator test | "[R-DOC-2] field `agent` of `ListeningPortsInput` has no doc line: an agent reads it to fill the field in" | planned, S04 | new |
| R-DOC-3 | A comment gives a reason, in three lines at most | conventions.md 4 | review: a tool cannot tell a reason from a restatement of the code; the cited paths and the language are checked by `docs:comment-refs` and `source:language` | none: held by review (section 4) | enforced in part (`docs:comment-refs`, `source:language`) | all |
| R-DOC-4 | `unsafe` is explained, and exists only in the crates that touch the OS | conventions.md 4 | lint (`undocumented_unsafe_blocks`), `unsafe_confined.rs`; the `forbid` line of a new crate is R-LINT-6 | the existing check's own message | enforced (`src-tauri/Cargo.toml:62-72`, `unsafe_confined.rs`) | all |
| R-DOC-5 | withdrawn: stated by R-ERR-3 and R-ERR-12 | conventions.md 4 | withdrawn | withdrawn | withdrawn | withdrawn |
| R-LINT-1 | No crate has its own lint table | conventions.md 5.2 | `family_boundary.rs` | "[R-LINT-1] crate `x` has its own `[lints]`: use `workspace = true`" | enforced for the shared file; the table check planned, S04 | all |
| R-LINT-2 | An opt-out is `#[expect]` with a reason | conventions.md 5.2 | clippy | "[R-LINT-2] use `#[expect(…, reason = \"…\")]`" | planned, S04; ratchet from 86 | new, then touched |
| R-LINT-3 | withdrawn: held by R-LINT-1 and R-ERR-7 | conventions.md 5.2 | withdrawn | withdrawn | withdrawn | withdrawn |
| R-LINT-4 | Default formatting; no lint warning | conventions.md 5.2 | CI | the existing check's own message | enforced | all |
| R-LINT-5 | A service crate carries the service lint file | conventions.md 5.2; the rules it switches on: README.md 2 (I10, I17), concurrency.md 2.1 (C1 to C5); its test-side line: R-TEST-6 | `family_boundary.rs` | "[R-LINT-5] service crate `machine-facts` does not include the service lint file: add the shared `clippy.toml` line for service crates, which refuses thread spawn, unbounded channels, blocking calls and clock reads" | planned, S05 | new |
| R-LINT-6 | Every service and rule crate forbids `unsafe_code` | conventions.md 5.2 | `family_boundary.rs` | "[R-LINT-6] crate `x` is a service crate and does not forbid `unsafe_code`: add `#![forbid(unsafe_code)]`" | planned, S04 | new |
| R-FLAG-1 | No product behaviour behind a feature or a variable | conventions.md 6 | architecture test | "[R-FLAG-1] feature `fast-path` in crate `x` is not on the list: wire the code at the root, or remove it" | planned, S04; 0 offenders today | all |
| R-FLAG-2 | Every environment variable read is on one list | conventions.md 6 | architecture test | "[R-FLAG-2] `std::env::var(\"X\")` in `y.rs` is not on the list: add it with its purpose, or pass the value in" | planned, S04 | all |
| R-FLAG-3 | A migration switch is one enum variant that names its end | conventions.md 6 | architecture test | "[R-FLAG-3] switch `RustProtocolRunner` names no slice: say which slice removes it" | planned, S14 | new |
| R-FLAG-4 | Unfinished code is not registered | conventions.md 6 | T1 | that of T1: "`listening_ports.rs` is not registered: add `catalogue.query::<ListeningPorts>(facts.present());` to `operations.rs`" | planned, S04 | new |
| R-CHECK-1 | A check prints its rule's id | conventions.md 7 | the rulebook's test | "[R-CHECK-1] check prints `[R-NAME-40]`, which the rulebook does not hold" | planned, S04 | new |
| R-CHECK-2 | An addition starts from its scaffold | conventions.md 7 | T15 | that of T15: the extra file | planned, S04 | new |
| R-CHECK-3 | withdrawn: stated by R-TEST-14 | conventions.md 7 | withdrawn | withdrawn | withdrawn | none |
| R-CHECK-4 | A pull request names the rules it weakens | conventions.md 7 | review: whether a pull request explains each weakening is a person's reading. The tool it relies on, `pnpm review:facts`, lists each new opt-out, list entry and switch; S04 adds `#[expect(` to the silenced patterns of `scripts/harness/weakened-checks.mjs`, so the tool sees opt-outs written under R-LINT-2 | none: held by review (section 4) | planned, S04 (the tool's `#[expect(` pattern); the rest held by review | all |

### Validation, wire types, settings ([validation-and-config.md](validation-and-config.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-VAL-1 | Every transport runs the six checks in one order, through the dispatcher | validation-and-config.md 2.1 | type; suite of bad frames | "[R-VAL-1] the turn socket answered `not-allowed` where the page answered `invalid-input`: a transport calls the dispatcher and checks nothing itself" | planned, S04 (page), S17 (turn socket) | new, then each moved family |
| R-VAL-2 | An input field's type states its limit | validation-and-config.md 2.3 | generator test | "[R-VAL-2] field `title: String` in `NoteAddInput`: use `Name`, `Text<N>` or a newtype that states its limit" | planned, S04 | new |
| R-VAL-3 | An input over a limit is refused; a cut output says so | validation-and-config.md 2.3 | review for the input half: a `.min(` or `.take(` on an input has the same shape as an honest one on other data; the output half is held by the generator test | "[R-VAL-3] `Vec<Row>` in an output with no `truncatedAt`: a list with a ceiling says when it was cut" | planned, S04 | new |
| R-VAL-4 | A bad input is `invalid-input` with field, rule and limit, never the value | validation-and-config.md 2.3 | type | "[R-VAL-4] `InvalidInput` has a field `value`: a refusal names `field`, `rule` and `limit` only; the caller already holds the value" | planned, S04 | new |
| R-VAL-5 | A path is lexical at decode and resolved inside its grant by the port | validation-and-config.md 2.4 | lint (enforced: `canonicalize`, family file); generator test | "[R-VAL-5] `rootPath: String` in an input: use `GrantedRoot` or `RelativePath`" | enforced in part; planned, S04 | all |
| R-VAL-6 | Before the grants are read, a path is refused with `starting` | validation-and-config.md 2.4 | test | "[R-VAL-6] a path was answered before the grants were read: answer `starting`, which the caller retries after `afterMs`" | planned, S04 | all |
| R-SER-1 | Field names are camelCase; a quantity says its unit, a moment ends in `At`, an id in `Id` | validation-and-config.md 4 | generator test per domain | "[R-SER-1] field `size_bytes` in `FileRow` is not camelCase: name it `sizeBytes`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-2 | An enum without data is a kebab-case string | validation-and-config.md 4 | generator test per domain | "[R-SER-2] `enum Verdict` has no data and is not a kebab-case string: add `rename_all = \"kebab-case\"`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-3 | An enum with data is tagged inside with `kind`, kebab-case tag values and camelCase fields | validation-and-config.md 4 | generator test per domain | "[R-SER-3] `enum JobState` is tagged `state`: tag a wire enum with `kind`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-4 | In an output an `Option<T>` is always present, as `T` or `null`; no field is skipped | validation-and-config.md 4 | generator test per domain | "[R-SER-4] `skip_serializing_if` on `FileRow.note`: an output field is always present; use `null`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-5 | "Atlas cannot tell" is `Known<T>`, never `null`; `Option<Known<T>>` is refused | validation-and-config.md 4 | generator test per domain | "[R-SER-5] `Option<Known<u32>>` in `AgentRow`: cannot tell is `Known<T>`, and none inside it is `Known<Option<T>>`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-6 | No raw `u64`, `i64` or `usize`; a quantity is `Count`, `ByteSize` or `Millis`, an identity an opaque string | validation-and-config.md 4 | generator test per domain | "[R-SER-6] `sizeBytes: u64` in `FileRow`: use `ByteSize`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-7 | A moment for a person is an RFC 3339 UTC string in a field ending in `At`; a duration is `Millis`; an awake-clock reading never crosses | validation-and-config.md 4 | generator test per domain | "[R-SER-7] `startedAt: Millis` in `AgentRow`: a moment is an RFC 3339 UTC string; a duration is `Millis`" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-8 | A map is a `BTreeMap<String, T>`; floats are finite and rare | validation-and-config.md 4 | generator test per domain | "[R-SER-8] `HashMap` in `PortRows`: use `BTreeMap<String, T>`, so a golden file is stable" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-9 | An input refuses unknown fields; `flatten` is refused; an input field has no `default` but the absent optional | validation-and-config.md 4 | generator test per domain | "[R-SER-9] `#[serde(flatten)]` in `NoteAddInput`: write the fields out, so unknown fields are refused" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-10 | No hand-written TypeScript type for a wire type, and no `ts(type = …)` override | validation-and-config.md 4 | generator test per domain | "[R-SER-10] `ts(type = \"number\")` on `FileRow.size`: remove the override and use the generated type" | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-11 | withdrawn: folded into R-PERS-1, whose list gains the file's kind (record, derived, log, scratch) | validation-and-config.md 6 | withdrawn | withdrawn | withdrawn | withdrawn |
| R-CFG-1 | A setting has one home, on one list | validation-and-config.md 5.1 | generated-and-compared | "[R-CFG-1] setting `sessionNames` has no row: add it with its type, default and home" | planned, S04 | new, then touched |
| R-CFG-2 | A Rust-held setting is read by a query and changed by one act, `setting_set` or `setting_clear`, of class Consent | validation-and-config.md 5.1 | architecture test | "[R-CFG-2] `settings.json` is named outside the settings owner, in `x.rs`: read the setting with the query `settings`, change it with `setting_set`" | planned, S10 | new |
| R-CFG-3 | A setting always has a value, its default; what sends, starts or allows defaults to off, with one exception: the update check ships on and can be turned off | validation-and-config.md 5.1 | table test over the `settings` list | "[R-CFG-3] setting `x` has no default, or defaults to on for something that sends, starts or allows: give it a default, and make it off; only `updateCheck` ships on (`.claude/rules/local-first.md`)" | planned, S04 | all |
| R-CFG-4 | A new setting is added with a default; a removed setting's key is left and ignored | validation-and-config.md 5.2 | table test over committed old files | "[R-CFG-4] `fixtures/settings/v1.json` no longer loads to its stated values: add the new setting with a default, and change nothing else" | planned, S04 | all |
| R-CFG-5 | A setting that changes meaning gets a new key, read once from the old one by a line in `renames` | validation-and-config.md 5.2 | table test over committed old files | "[R-CFG-5] setting `x` changed meaning under its old key: give it a new key and a line in `renames` that names the slice that deletes it" | planned, S04 | all |
| R-CFG-6 | Unknown keys are kept on rewrite | validation-and-config.md 5.2 | table test over committed old files | "[R-CFG-6] `kept.someNewerKey` was lost on rewrite" | planned, S04 | all |
| R-CFG-7 | `format` rises only when the file's frame changes; a build that meets a higher number reads nothing and writes nothing | validation-and-config.md 5.2 | table test over committed old files | "[R-CFG-7] a settings file of a higher `format` was rewritten: read nothing, use the defaults and leave the file" | planned, S04 | all |
| R-CFG-8 | A settings file that does not parse is renamed `settings.damaged-<time>.json` and defaults apply | validation-and-config.md 5.2 | table test over committed old files | "[R-CFG-8] a settings file that does not parse was overwritten: rename it `settings.damaged-<time>.json` and use the defaults" | planned, S04 | all |
| R-CFG-9 | Every page key is listed and goes through the helper | validation-and-config.md 5.3 | key test (enforced for 26 keys); lint | the existing check's own message | enforced in part; ratcheted | all |

### Testing ([testing.md](testing.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-TEST-1 | A part is tested in the style of its layer | testing.md 2.1 | lint files per kind; ratchet R15 | "[R-TEST-1] rule crate `x` names `Clock` in a test: a rule crate is tested by inputs and outputs only, so pass the instant in"; for the page half, that of R15 | planned, S04, S05 | new |
| R-TEST-2 | A joint has one suite, fed to both sides from one committed file | testing.md 2.2 | the joint map's test | "[R-TEST-2] joint `turn socket to tool server` names no suite" | enforced for package contracts (24 case tables); planned for the rest, S04 to S19 | new |
| R-TEST-3 | Each operation commits examples; the page has one typed fake | testing.md 3 | generator test; ratchet R15 | "[R-TEST-3] `ListeningPortsFailure::ProcessGone` has no example: add `.failure(\"process-gone\", …)` to `examples()`" | planned, S04 | new, then each moved family |
| R-TEST-4 | A port has one fake, `Scripted<Port>`, beside the port | testing.md 4 | architecture test | "[R-TEST-4] `struct FakeProcesses` in `x_tests.rs` implements the port `Processes`: use `ScriptedProcesses`, or extend it" | planned, S05 | new |
| R-TEST-5 | The real thing behind a port is tested once, in its foundation crate, against the real OS, on the same table of cases as its fake | testing.md 4 | suite | "[R-TEST-5] `ScriptedProcesses` answered case `gone-between-list-and-read` differently from `KernelProcesses`" | planned, S05 | new |
| R-TEST-6 | No test reads a real clock or sleeps | testing.md 5; the product-code rule: README.md 2 (I17); the lint file that holds both: R-LINT-5 | service lint file; count ts-1 | "[R-TEST-6] `Instant::now()` in a service crate: ask the `Clock` port" | planned, S05; ratcheted from 68 | new, then touched |
| R-TEST-7 | No real agent program; a real program only in its port's crate | testing.md 5 | family lint file (enforced outside tests); count ts-2 | "[R-TEST-7] test in `x_tests.rs` starts a real agent program: script the port with `ScriptedAgentLink`; a child process under test is the one stand-in, `test_program`" | ratcheted from 167 | new, then touched |
| R-TEST-8 | A test shares nothing | testing.md 5 | `unsafe_confined.rs` | the existing check's own message | enforced | all |
| R-TEST-9 | withdrawn: stated by R-NAME-14 | testing.md 6 | withdrawn | withdrawn | withdrawn | withdrawn |
| R-TEST-10 | A test lives beside what it tests | testing.md 6 | architecture test | "[R-TEST-10] `tests/ports.rs` tests one module from outside: move it beside the module" | planned, S04 | new, then touched |
| R-TEST-11 | One switch rewrites goldens, and the failure names the command | testing.md 6 | architecture test | "[R-TEST-11] this golden's failure does not name its rewrite command" | planned, S04; ratcheted from 21 switches | new, then touched |
| R-TEST-12 | A property test names its law | testing.md 6 | review: whether a name states a law is a judgement | none: held by review (section 4) | planned | new |
| R-TEST-13 | A slice adds its named tests | testing.md 7 | review: that the listed tests are the right ones for a slice is a person's reading; the scaffold writes the stubs, which fail until filled | none: held by review (section 4). The stub's own failure: "[R-TEST-13] `agent_ports_tests.rs` still holds the scaffold's stub `failure_variant_has_a_test`: write it, or say in the pull request why it does not apply" | planned, S04 | new |
| R-TEST-14 | A check is proven by a planted failure, a green tree and an idle guard | testing.md 8 | the rulebook's test | "[R-TEST-14] check `x` passed with no file read: give it an idle guard, and a planted case that fails" | enforced as a method (`/gate-probe`); planned as a test, S04 | new |
| R-TEST-15 | withdrawn: the time to a first green check is evidence written into a slice's walk, not a gate (quality-and-budgets.md 6) | testing.md 9 | withdrawn | withdrawn | withdrawn | withdrawn |

### Errors ([errors.md](errors.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-ERR-1 | A failure means it did not happen; "cannot tell" is `Unknown`, `AsOf` or `Unsettled`, never `Err` | errors.md 2 | type (one `Outcome` with three values; one reply with four kinds, two of them for acts only) and suite T21 | "[R-ERR-1] this failure may have happened: answer Outcome::Unsettled instead of Err" | planned, S10 | new |
| R-ERR-2 | Every failure has one of seven failure classes, by a required method | errors.md 3.1 | type (no default method), lint (no wildcard arm in a failure module) | "[R-ERR-2] class() has no arm for this variant: say who must act" | planned, S04 | new |
| R-ERR-3 | A failure carries typed details and no text | errors.md 3.2 | type (`Detail` bound), generated-and-compared | "[R-ERR-3] a failure field must be a Detail: use an id, a number, a closed enum or Label" | planned, S04 | new |
| R-ERR-4 | Every ask has one request id, on its reply; the log lines it causes carry it by R-OBS-4 | errors.md 3.3 | suite (the dispatcher's suite checks every reply) | "[R-ERR-4] this reply has no request id: take it from the Ask" | planned, S04 | new |
| R-ERR-5 | Errors are typed enums; `String`, boxed and `anyhow` errors are refused outside tests | errors.md 4 | lint (`disallowed-types`), ratchet | "[R-ERR-5] use a typed error enum: see errors.md R-ERR-5" | ratcheted, er-1; none allowed in a service crate | new, then touched |
| R-ERR-6 | A lower error becomes a failure by a written match | errors.md 4 | architecture test (no blanket `From` for a failure enum) | "[R-ERR-6] map this error to a code by hand, or declare it a defect" | planned, S04 | new |
| R-ERR-7 | No `unwrap`, `expect`, `panic!`, `unreachable!`, `todo!`, `unimplemented!`, indexing or slicing outside tests | errors.md 5 | lint (Clippy with `-D warnings`) | Clippy's own message, then "[R-ERR-7] return defect!(\"what\") for an impossible state" | enforced for `unwrap_used`, `indexing_slicing`, `panic` (`Cargo.toml:62-65`); ratcheted for `expect_used`: er-2 | all |
| R-ERR-8 | The app unwinds; a panic stops at one of four named edges | errors.md 5 | suite (one planted panic per edge), architecture test (no other `catch_unwind` in a service crate) | "[R-ERR-8] catch_unwind belongs to the four edges of errors.md R-ERR-8" | planned, S05, S10 | new |
| R-ERR-9 | A `Result` is returned, turned into a value, or dropped through `ignore` with a reason | errors.md 6 | lint (`let_underscore_must_use`), ratchet | "[R-ERR-9] a dropped Result needs a reason: use ignore(result, Dropped::…)" | ratcheted, er-3 | new, then touched |
| R-ERR-10 | An error is logged once, at the edge where it stops being an error | errors.md 6 | review: "logged on the way" is not a shape a lint can name; the `log_line!` macro makes the edge the short path | none: held by review (section 4) | planned, S04 | new |
| R-ERR-11 | Only the outermost caller retries, by failure class; a failure before the log step leaves no receipt | errors.md 7 | suite (scripted run, door suite) | "[R-ERR-11] retry belongs to the caller: return the failure" | planned, S10, S22 | new |
| R-ERR-12 | The person reads a sentence the page owns, in three parts; Rust sends none | errors.md 8 | generated-and-compared (a sentence and an agent line per code, four locales) | "[R-ERR-12] code X has no sentence in ko: add failures.X" | planned, S04 | new |
| R-ERR-13 | An operation's failure reaches an agent as a readable result, never a protocol error | errors.md 10 | suite (engine suite, the tool server's contract tests) | "[R-ERR-13] answer isError with the failure object: a protocol error is for a malformed message" | enforced for the public tools (`answer.rs`); planned for turn tools: S16 | all |

### Lifecycle ([lifecycle.md](lifecycle.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-LIFE-1 | The app starts in nine stages; each takes what earlier stages made | lifecycle.md 2 | type (stage constructors), suite (a failed stage gives the table's result) | "[R-LIFE-1] stage N needs stage M's value: pass it, do not look it up" | planned, S05 | new |
| R-LIFE-2 | Shutdown is the start order backwards, each stage bounded | lifecycle.md 3 | suite (a stuck part at each stage; quit still ends within the sum of bounds) | "[R-LIFE-2] this stage has no bound: give it one from quality-and-budgets.md" | enforced for the blocking drain (`lib.rs:718-731`); planned for the rest: S05 | all |
| R-LIFE-3 | Everything a crash can leave is handled at the next start | lifecycle.md 4 | suite (one planted leftover per row), generated-and-compared against `app-files.toml` | "[R-LIFE-3] this file kind has no row in the start-cleanup suite: add one" | planned, S04, S10 | new |
| R-LIFE-4 | One app per channel, one keeper per hosted agent; a second start changes no file | lifecycle.md 5 | suite | "[R-LIFE-4] a second start wrote a file: do the check before stage 2" | enforced for the app (`lib.rs:199`); planned for keepers: S20 | all |
| R-LIFE-5 | Every program starts through the process port: no shell, an absolute path, a stated environment and folder, its own group, a cap on every pipe, a deadline | lifecycle.md 6 | lint (`disallowed-types`), type (`Start` has no defaults) | "[R-LIFE-5] start programs through the process port: see lifecycle.md R-LIFE-5" | ratcheted, lc-1 | new, then touched |
| R-LIFE-6 | A program is ended by whose it is; a signal goes only to a process key | lifecycle.md 7 | type (`End`, `ProcessKey`), lint (`disallowed-methods`), suite (a program that ignores TERM) | "[R-LIFE-6] signal a ProcessKey through the port: a bare process id may be another program" | planned, S03, S05 | new |
| R-LIFE-7 | Before admission opens an ask is `starting`; after it closes, `app-closing`; nothing is queued in Rust | lifecycle.md 2 | suite (the dispatcher's suite) | "[R-LIFE-7] answer starting or app-closing: do not hold the ask" | planned, S04 | new |
| R-LIFE-8 | A hosted agent is never force-ended while a person can still act | lifecycle.md 7 | the engine suite's TERM-ignoring child at each of the five moments of section 7 | "[R-LIFE-8] `agent_end` sent KILL after Q22 with a person present: answer `Unsettled` and offer `agent_kill`" | planned, S16 |  |

### Observability ([observability.md](observability.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-OBS-1 | A log line has a fixed code and typed fields; free text cannot be logged | observability.md 2 | type (`LogValue`), lint (`disallowed-macros` for the `log` macros and `println!`) | "[R-OBS-1] use log_line!: free text may carry the person's data" | ratcheted, ob-4 | new, then touched |
| R-OBS-2 | Four levels with fixed meanings; an idle app writes no line; a repeated log line is counted | observability.md 3 | suite (an idle fixture writes 0 lines in 60 s; a program failing each second writes 2 lines in 10 s) | "[R-OBS-2] log line `lane-read-timed-out` is written per beat: lower it to debug or count it" | planned, S05 | new |
| R-OBS-3 | withdrawn: stated by R-PERS-10; a log is a file that grows | observability.md 4 | withdrawn | withdrawn | withdrawn | none |
| R-OBS-4 | Every log line an ask causes carries its request id | observability.md 5 | suite (the dispatcher's suite, per operation), type (`log_line!` inside an ask takes the id from `Ask`) | "[R-OBS-4] this log line has no request id: write it through `ask.log_line!`" | planned, S04 | new |
| R-OBS-5 | Counts live in memory and are read by one query; nothing is exported | observability.md 6 | architecture test (no outbound host for counters: the outbound inventory test that exists), suite | "[R-OBS-5] counters stay on this computer: read them through diagnostics.counters" | enforced for "no export" (`outbound-inventory.contract.test.ts`); planned for the query: S05 | all |
| R-OBS-6 | A secret, vault text, a name, a path, a program's error output and an error's text are never logged | observability.md 2 | type (no `LogValue` for text); a contract test greps the generated log-line list for a field named like text | "[R-OBS-6] this field is text: log an id Atlas made" | planned, S04 | new |

### Persistence ([persistence.md](persistence.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-PERS-1 | Atlas writes in five places; each file has one writer and one kind (record, derived, log, scratch), on one committed list; R-SER-11 is folded here | persistence.md 2 | generated-and-compared (inventory test against `app-files.toml`) | "[R-PERS-1] this path is not in app-files.toml: add its line with an owner and a kind: record, derived, log or scratch" | planned, S04 | new |
| R-PERS-2 | A file is replaced whole or appended to; never written in place | persistence.md 3 | lint (`disallowed-methods`: `std::fs::write`, `File::create`, `set_len`, `seek` on a writer, in service crates) | "[R-PERS-2] write through confined_files::write_atomically or the log port" | ratcheted, ps-1 | new, then touched |
| R-PERS-3 | A write to an existing file names the version it read; a mismatch is `changed`, never an overwrite | persistence.md 3.1 | type (`write_atomically` takes an `Expectation`) | "[R-PERS-3] say what you read: Expectation::ModifiedAt(..) or ::Text(..)" | enforced in `confined-files` (`atomic_write.rs:21,384`) | all |
| R-PERS-4 | An append is one whole line in one write, with the flush its kind needs | persistence.md 3.2 | type (the log port takes a finished line and a `Durable`), suite (crash suite) | "[R-PERS-4] build the whole line, then append once" | planned, S10 | new |
| R-PERS-5 | Every reader accepts what a crash can leave: a temporary, the old file, a torn last line | persistence.md 4 | suite (one crash suite over every file kind on the list) | "[R-PERS-5] add app-files.toml's new kind to the crash suite" | planned, S10; the sweep is enforced (`temporary_name.rs`) | new |
| R-PERS-6 | A lock is advisory, short, never held across a wait, never deleted, and never the only guard | persistence.md 5 | lint (no lock guard alive across `.await`, in the service lint file); review for "never the only guard", because it is a property of a design, not of a line | "[R-PERS-6] release the lock before waiting; correctness comes from the expectation check" | planned, S05 | new |
| R-PERS-7 | Atlas's own files are UTF-8, line feeds, JSON Lines or sorted JSON; the person's files are never normalised | persistence.md 6 | suite (round-trip case), lint (`from_utf8_lossy` outside the process port) | "[R-PERS-7] this text may be written back: read it as UTF-8 and fail with not-utf8" | enforced for the vault's Markdown (`document.rs` tests); ratcheted: ps-2 | all |
| R-PERS-8 | What Atlas creates is readable only by the person (`0700`, `0600`) | persistence.md 7 | suite (the inventory test checks the mode of every file it finds) | "[R-PERS-8] create this file through the port: it sets 0600" | planned, S04 | new |
| R-PERS-9 | A scratch file comes from `scratch-files`; earlier starts' scratch is removed at start | persistence.md 7 | lint (`disallowed-methods`: `std::env::temp_dir` outside `scratch-files`) | "[R-PERS-9] ask scratch-files for a folder: it is removed at the next start" | ratcheted, ps-7 | new, then touched |
| R-PERS-10 | Every file that grows, every log among them, has a cap and something that enforces it | persistence.md 7 | generated-and-compared (inventory test) | "[R-PERS-10] add a cap to app-files.toml, and name what trims it" | enforced for the app log's size (`lib.rs:111`); planned for the rest: S04 | all |

### State after a crash, and what cannot be known ([crash-table.md](crash-table.md), [state-and-recovery.md](../state-and-recovery.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-STATE-1 | A run reserves a step in its counters, under the keyed hash, before the step; a counter only rises | crash-table.md 2 | type (the supervisor can build a request id only from a `Reservation` the counters returned), suite (I15: a ledger with its failed-attempt lines removed still refuses the attempt past Q20) | "[R-STATE-1] this step has no reservation: call counters.reserve(step) and use the id it returns" | planned, S22 | new |
| R-STATE-2 | At start the door makes a receipt for every request id in its kept log; a run's receipt stays until acknowledged | crash-table.md 3 | suite T21: a crash after each step, then the same id is asked about, and the effect port reads at most one | that of T21 | planned, S10 | new |
| R-STATE-3 | After a restart a supervisor reads receipts; it never sends a reserved id again | crash-table.md 3 | type (`Reservation` is not rebuilt from a ledger line; only `counters.reserve` makes one, and it returns only a new id), suite (the scripted run) | "[R-STATE-3] a reserved id is asked about, never sent again: read its receipt" | planned, S19 | new |
| R-STATE-4 | Every ledger line carries the installation's id; a fold uses only its own installation's lines for state | crash-table.md 4 | type (the line constructor takes the id), suite (a ledger with another id's "started" line resumes nothing) | "[R-STATE-4] this ledger line has no installation id: build it with Line::new" | planned, S22 | new |
| R-STATE-5 | Where the counters and the ledger disagree beyond the newest reservation, the counters win and the run pauses with one sentence | crash-table.md 4 | suite (one case per row of section 4) | "[R-STATE-5] the fold shows less than the counters: pause the run, do not continue" | planned, S22 | new |
| R-STATE-6 | A source with no implementation on this operating system answers `Unknown(NoSource)` for every fact it feeds, and a feature not offered says so once | state-and-recovery.md 4 | suite: a source's stand-in with no implementation for the platform, asked for every fact it feeds | "[R-STATE-6] source `session-list` has no implementation here and answered an empty list: answer `Unknown(NoSource)`" | planned, S05 | new |

### The page joint ([page-joint.md](page-joint.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-PAGE-1 | The page reaches an operation only through the client | page-joint.md 3 | lint; ratchet | "[R-PAGE-1] `invoke` is imported outside the client: call the operation with `call`, `useFact` or `useAct` from `@/shared/lib/atlas-client`" | ratcheted, 270 sites, pj-5 | new, then touched |
| R-PAGE-2 | No hand-written type mirrors a wire type | page-joint.md 3 | generated-and-compared; ratchet | "[R-PAGE-2] the generated files differ: `ATLAS_WRITE_CATALOGUE=1 cargo test -p <crate> catalogue`" | ratcheted, 348 types, R2 | new, then touched |
| R-PAGE-3 | The page validates no reply at run time; compiled examples prove the types | page-joint.md 3 | generated-and-compared; type | "[R-PAGE-3] `<operation>` has no example of code `<code>`: add it to the examples in its operation's file" | planned, S04 | new |
| R-PAGE-4 | An answer is one tagged value (ok, failed, and for acts unsettled or waiting), and no screen catches an operation's rejection | page-joint.md 4 | type; lint | "[R-PAGE-4] the `failed` arm of `Reply` is not handled: show it with `FailureLine` or `treatmentOf`" | planned, S04 | new |
| R-PAGE-5 | A failure the page makes comes from the closed page list | page-joint.md 4 | architecture test; ratchet | "[R-PAGE-5] `codedFailure('x', …)` builds a failure outside the page list: return it from the operation in Rust, or add `x` to `page-failures.ts` with its failure class" | ratcheted, 40 files, pj-1 | new, then touched |
| R-PAGE-6 | A failure's sentence comes from its code and details through one table | page-joint.md 5 | generated-and-compared | "[R-PAGE-6] code `<code>` has no sentence in `<locale>`: add `failures.<code>` to `messages/<locale>/failures.json`" | planned, S04 | new, then touched |
| R-PAGE-7 | A screen treats a failure by its failure class, through `treatmentOf` | page-joint.md 5 | lint | "[R-PAGE-7] the failure class is read in one place: use `treatmentOf(failure)` or `FailureLine`" | planned, S04 | new |
| R-PAGE-8 | Only the client repeats a call, and only as `retry` says | page-joint.md 5 | architecture test; suite | "[R-PAGE-8] a screen does not repeat a call: `retry` in the failure decides, and the client does it" | planned, S04 | new |
| R-PAGE-9 | A `Known` value is read through `whenKnown` or `KnownValue`, both arms given | page-joint.md 6 | lint; type | "[R-PAGE-9] a `Known` value is read with `whenKnown` or `KnownValue`, so the unknown arm cannot be skipped" | planned, S08 | new |
| R-PAGE-10 | `null` means "known, none", a whole reply is never `null`, and `undefined` never crosses | page-joint.md 6 | generated-and-compared | that of R-SER-4 and R-SER-5 | planned, S04 | new |
| R-PAGE-11 | The page computes no fact from facts | page-joint.md 6 | ratchet; review, because no lint can tell arithmetic that formats from arithmetic that decides | "[R-PAGE-11] `signals/` gained a file: compute it in the fact owner and send the field" | ratcheted, 9 files, pj-6 | new, then touched |
| R-PAGE-12 | A fact on screen is held by `useFact`, one copy per question | page-joint.md 7 | architecture test | "[R-PAGE-12] `useEffect` in `<file>` calls `call(` for a query: use `useFact`, which also listens for the signal" | planned, S08 | new |
| R-PAGE-13 | A signal says when to ask; the page never polls | page-joint.md 7 | suite; ratchet | "[R-PAGE-13] a page timer asks for a fact: hold it with `useFact`; the signal says when" | ratcheted, 18 timers, R3 | new, then touched |
| R-PAGE-14 | The page has one timer that asks and one ticker that draws; no threshold is crossed on the page | page-joint.md 7 | lint; ratchet | "[R-PAGE-14] a screen keeps no timer: ask with `useFact`, word an age with `useNow`" | ratcheted, 27 files, pj-4 | new, then touched |
| R-PAGE-15 | A value is drawn as current only while it is confirmed; it is named unconfirmed, then removed | page-joint.md 7 | suite | "[R-PAGE-15] row `<n>` of the four conditions does not hold: `<what was still drawn>`" | planned, S08 | new |
| R-PAGE-16 | A press sends one act with one request id, and the control's state is the request's | page-joint.md 9 | suite | "[R-PAGE-16] two presses sent two calls: read `state` from `useAct`" | planned, S10 | new |
| R-PAGE-17 | An offer and a card are drawn by `OfferCard` from the one offer shape | page-joint.md 9 | suite | "[R-PAGE-17] `<act>`'s example offer does not render: an offer has one shape (acts.md 4)" | planned, S10 | new |
| R-PAGE-18 | An act's result is drawn from the fact it changed | page-joint.md 9 | type; suite | "[R-PAGE-18] the control went idle before the fact reached revision `<n>`: `useAct` waits for the receipt's revisions" | planned, S10 | new |
| R-PAGE-19 | "Cannot tell" offers Check again with the same request id, never Try again | page-joint.md 9 | type; suite | "[R-PAGE-19] the unsettled state offers a new request: use `checkAgain`" | planned, S10 | new |
| R-PAGE-20 | After a reload the page asks what is pending and stores no request id | page-joint.md 9 | architecture test | "[R-PAGE-20] `sessionStorage` is written in `<file>`: pending work is asked from Rust with `pending_for_window`" | planned, S10 | new |
| R-PAGE-21 | First ask, none, unknown and failed each have one component | page-joint.md 8 | ratchet; review, because "is a wait" cannot be told by a lint | "[R-PAGE-21] a screen draws its own wait: compose `FactView`" | planned, S08 | new |
| R-PAGE-22 | A stream is consumed through the client, in order or from a new snapshot | page-joint.md 10 | suite; lint | "[R-PAGE-22] `Channel` is imported outside the client: use `openStream`" | planned, S15 | new |

### The joint map ([joints.md](joints.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-JOINT-1 | Every joint between two parts has a row in this file with its status | joints.md 1 | the package check fails a joint of README's part list with no row in joints.md; an architecture test when the joints table gains its full rows | "[R-JOINT-1] a new joint has no row: add it to detail/joints.md with its status" | planned, S04 (the package check, `pnpm architecture:check`); the architecture test planned with the full rows | new |
| R-JOINT-2 | A joint is called shown only when something supports the joint itself, not its two sides | joints.md 1 | review: whether evidence supports the joint itself or only one side is a reading of the evidence | none: held by review (section 4) | planned, no check can hold it | new |
| R-JOINT-3 | One question has one decider; a second part that needs the answer asks the first | joints.md 2 | review: a second decider is a property of a design, not of a line; the door suite and the fleet gate hold the two named cases | none: held by review (section 4); the two named cases print the door suite's and the fleet gate's | planned, S10 | new |

### Facts ([facts.md](../facts.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-FACT-1 | The process lane makes one full read per round and hands it to both owners that use it | facts.md 2.1 | suite: a counting process source; one board ask causes exactly one listing (Q3) | "[R-FACT-1] one board ask caused 3 process listings: read through the process lane, which hands one full read to every owner" | planned, S05 | new |
| R-FACT-2 | A lane runs one read at a time; a due read that finds it busy is skipped and counted, never queued | facts.md 2.2 | type (the lane holds one read in flight); suite with a slow scripted source (Q26) | "[R-FACT-2] lane `git` queued a second read behind a slow one: skip the due read and count it" | planned, S05 | new |
| R-FACT-3 | A read past its deadline hands the gap `TimedOut`; a read that fails hands nothing and the lane backs off | facts.md 2.2 | suite: a scripted source that hangs, then one that fails | "[R-FACT-3] lane `session-list` handed a value after its deadline: hand the gap `TimedOut` and back off" | planned, S05 | new |
| R-FACT-4 | Git is never read on a timer: a file notice marks a worktree dirty, the repository's lane reads its dirty worktrees as one batch, and one repository's lane never waits on another's | facts.md 2.2 | suite on the 50-worktree fixture (Q4) | "[R-FACT-4] one file notice caused 5 Git processes: mark the worktree dirty and let its repository's lane read the batch" | planned, S07 | new |
| R-FACT-5 | A fresh read is not a lease: the door's verify and settle call the owner's read function for one target, the owner folds the result into its present, and the door gets the revision back | facts.md 2.3 | suite: the door suite with counting sources sees no read after the act and a receipt that names the owner's revision | "[R-FACT-5] the receipt names no revision of the owner: verify and settle ask the owner, and the receipt carries the revision it returns" | planned, S10 | new |
| R-FACT-6 | A run's lease ends at once when the run ends, is paused or is stopped | facts.md 2.3 | suite with counting sources: no read after the run ends | "[R-FACT-6] source `session-files` was read after run `r1` was paused: drop the run's lease with its end" | planned, S22 | new |
| R-FACT-7 | A Settings switch that turns a source off wins over every lease | facts.md 2.3 | suite: with the switch off, no holder's lease reads the source, and its facts are `Unknown(SwitchedOff)` | "[R-FACT-7] source `session-list` was read with its switch off: a switch wins over every lease" | planned, S06 | new |
| R-FACT-8 | Exit notices for outside agents are dropped with the lease | facts.md 2.3 | suite: after the last lease ends, zero watchers (Q6) | "[R-FACT-8] an exit notice is still registered after the last lease ended: drop it with the lease" | planned, S06 | new |
| R-FACT-9 | A reply older than what the consumer has seen is dropped | facts.md 2.4 | suite of the client: a reply built from an older revision does not replace the newer one | "[R-FACT-9] a reply of revision 4 replaced one of revision 6: drop a reply older than what was seen" | planned, S08 | new |
| R-FACT-10 | A fact sheet has a ceiling in bytes; what grows without one is a stream or a fetch | facts.md 2.4 | count on the fleet fixture (Q9) | "[R-FACT-10] fact sheet `tower_agents` is 300 KiB on the fixture, over Q9: cap it, or make the growing part a stream or a fetch" | planned, S08 | new |
| R-FACT-11 | A tower topic is keyed by `RepositoryId`, the canonical granted root until S07, and never by "the current repository" | facts.md 2.5 | type: a tower topic takes a `RepositoryId` | "[R-FACT-11] topic `Worktrees` is built with no repository: key it by `RepositoryId`" | planned, S07 | new |

### Events ([events.md](../events.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-EVT-1 | An exit notice is never lost: on overflow the lane sends a gap and the next full read settles each tracked key, and "ended" is never unset for a process key | events.md 3 | suite: a full inbox during an exit, then the next full read | "[R-EVT-1] the exit of `pk_500` was dropped on overflow with no gap: send a gap, and settle each tracked key at the next full read" | planned, S05 | new |
| R-EVT-2 | A session list that fails or times out is "no list", never an empty list | events.md 3 | type (the lane's result has no empty-list form for a failure); suite | "[R-EVT-2] a failed session-list read was folded as an empty list: say no list, with its reason" | planned, S09 | new |
| R-EVT-3 | The same observation twice gives the same present | events.md 4 | property test over the fleet fixture's scripts | "[R-EVT-3] observation 12 of script `two-agents` folded twice gave another present: make the fold a set or a replace" | planned, S05 | new |
| R-EVT-4 | Two observations a few milliseconds apart give the same present in either order, except pairs on a committed list with their reason | events.md 4 | property test that swaps each near pair; the committed list of pairs | "[R-EVT-4] observations 3 and 4 of script `hook-words` give two presents when swapped: make the fold order-free, or add the pair to the list with its reason" | planned, S09 | new |
| R-EVT-5 | A lane raises only the five gap reasons; a wake is not a gap | events.md 4 | type: the lane's gap has five variants | "[R-EVT-5] a lane raised `Woke` as a gap: a wake makes facts known as of, it is not a gap" | planned, S05 | new |
| R-EVT-6 | An owner raises a topic's revision when it observes an act's change, never when the act returns | events.md 5 | suite: the door suite sees no new revision before the owner's observation | "[R-EVT-6] topic `Worktrees` rose when `worktree_remove` returned: raise it when the owner observes the change" | planned, S10 | new |
| R-EVT-7 | An owner raises a topic's revision in the same step as the change; revisions only rise, and one not newer than the one seen is ignored | events.md 6 | type (the owner's state and revision change in one call); suite | "[R-EVT-7] topic `Machine` changed without its revision rising: raise it in the same step as the change" | planned, S08 | new |
| R-EVT-8 | The hub keeps one slot per topic per subscriber, and at most one frame is on its way to a page | events.md 6 | suite: a hundred changes to one topic while the subscriber is busy leave one slot | "[R-EVT-8] 100 changes left 100 entries for one subscriber: keep one slot per topic" | planned, S08 | new |
| R-EVT-9 | A line being written to an agent when its deadline passes is `Unsettled`, never "failed" | events.md 7 | suite: a send whose write passes its deadline mid-line | "[R-EVT-9] a send cut mid-line was answered `failed`: a line being written is `Unsettled`" | planned, S17 | new |
| R-EVT-10 | Only the record reader and the door's start step open the act log; no fact about the world is answered from it | events.md 8 | architecture test over the code's structure | "[R-EVT-10] `x.rs` opens the act log: only the record reader and the door's start step read it" | planned, S10 | new |

### Processes ([processes.md](../processes.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-PROC-1 | A query never waits on an actor: an owner publishes its present as an immutable value, and a busy, restarting or failed owner still answers at once | processes.md 3 | suite: an owner held in a stuck read answers a query within Q44 | "[R-PROC-1] query `tower_machine` waited on its owner: read the last present the owner published" | planned, S05 | new |
| R-PROC-2 | The restart guard restarts a failed actor at most Q11 times in Q11's window; then the actor is failed for good and named in Settings | processes.md 3.1 | unit test with a failing actor (concurrency.md 4) | "[R-PROC-2] actor `machine-facts` was restarted a fourth time in 60 s: mark it failed for good" | planned, S05 | new |
| R-PROC-3 | Restart means read again: an actor keeps no state it cannot rebuild from a source or a file | processes.md 3.1 | that of I11's inventory test | that of I11 | planned, S10 | new |
| R-PROC-4 | A stop never waits in a queue: Cancel and End set the handle, write the synced log line and signal by process key, in that order, outside the inbox and the agent's pipe | processes.md 4 | engine suite: a real child that never reads and a writer stuck on a full pipe, gone within Q22 (joints.md, J6) | "[R-PROC-4] `turn_cancel` went through the conversation's inbox: set the handle, write the line, signal by process key" | planned, S16 | new |
| R-PROC-5 | One frame acknowledges and checkpoints; an engine that restarts skips every redelivered line at or below `upto` | processes.md 6.3 | suite: the keeper's wire killed at every moment (joints.md, J10) | "[R-PROC-5] line 41 was folded twice after a restart: skip every line at or below the checkpoint's `upto`" | planned, S20 | new |
| R-PROC-6 | A keeper never drops a line: at Q18 it stops reading the agent, and one whole line is always admitted | processes.md 6.3 | suite with a scripted agent and a stopped app side | "[R-PROC-6] the keeper dropped a line at its cap: stop reading the agent instead" | planned, S20 | new |
| R-PROC-7 | A keeper is alive when its proof succeeds, never because a file is there | processes.md 6.4 | suite: a line per live hosted agent with no proving socket gives no live row | "[R-PROC-7] agent `a1` is drawn alive from its line alone: run the proof, and probe the process key if it fails" | planned, S21 | new |
| R-PROC-8 | A process id read from a file is used only to ask whether that process exists; a signal goes only to a process the kernel names | processes.md 6.4 | type (the signal takes a `ProcessKey` from a proven socket or a lock holder); suite | "[R-PROC-8] a process id read from a file was signalled: ask whether it exists, and signal only a process the kernel names" | planned, S21 | new |
| R-PROC-9 | A rebuilt conversation judges redelivered requests under the mandate its turn began with; a missing or changed mandate interrupts the turn | processes.md 6.5 | suite: a restart with the mandate removed, then with it changed | "[R-PROC-9] a redelivered request was judged under today's settings: judge it under the turn's own mandate" | planned, S21 | new |
| R-PROC-10 | The engine writes the checkpoint before a prompt; a prompt it cannot vouch for is `Unsettled` and never sent again by itself | processes.md 6.5 | suite: a crash between the checkpoint and the prompt | "[R-PROC-10] a prompt was sent again after a restart: it is `Unsettled` until the agent or the person closes it" | planned, S21 | new |
| R-PROC-11 | A keeper starts only inside a start act, after its log line; a keeper that fails to start fails that act, and nothing retries | processes.md 6.6 | type (the keeper's start takes `Logged`); suite | "[R-PROC-11] a keeper was started outside `agent_start`: start it inside the act, after its log line" | planned, S21 | new |
| R-PROC-12 | A keeper never upgrades and never hands its handles to another program; the app reads every released wire number | processes.md 6.6 | suite: the committed frame of every message of every released wire number is read by this build | "[R-PROC-12] wire 2's committed frame `line` no longer decodes: the app reads every released number" | planned, S20 | new |

### The turn engine ([turn-engine.md](../turn-engine.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-TURN-1 | Nothing outside the conversation actor changes a conversation's state | turn-engine.md 2.1 | type (the state is private to the actor); suite: a late attachment | "[R-TURN-1] `x.rs` writes a conversation's items: send the actor a message" | planned, S15 | new |
| R-TURN-2 | The conversation actor is never restarted by the restart guard: if it fails, the conversation ends as failed and says so | turn-engine.md 2.1 | suite: a planted panic in the actor (Q11) | "[R-TURN-2] conversation `c1`'s actor was restarted: end the conversation as failed and end its agent" | planned, S15 | new |
| R-TURN-3 | The engine composes every line an agent receives; the page hands Rust no text to pass on, and connector secrets are resolved in the engine at the last step before the link | turn-engine.md 2.2 | architecture test: no operation takes a raw line for an agent | "[R-TURN-3] operation `acp_send` passes a line from its caller to an agent: send an act, and let the engine compose the line" | planned, S17 | new |
| R-TURN-4 | A mandate is fixed when a turn starts and never widens during it, across a restart included | turn-engine.md 2.3 | type (a `Mandate` has no setter); suite with a restart | "[R-TURN-4] the mandate of turn `t1` gained a worktree: a mandate is fixed when its turn starts" | planned, S16 | new |
| R-TURN-5 | The judge has no I/O: what it needs comes in `JudgeFacts`, so every rule is a table test | turn-engine.md 2.3 | dependency check: `turn-judge` is a rule crate | "[R-TURN-5] `turn-judge` depends on `machine-calls`: read the fact before the call and pass it in `JudgeFacts`" | planned, S16 | new |
| R-TURN-6 | The judge is the only reader of a mandate, and a `Never` cell is refused before the judge is asked | turn-engine.md 2.3 | architecture test: only `turn-judge` reads a `Mandate`'s rules | "[R-TURN-6] `x.rs` reads the mandate's answer rule: ask the judge" | planned, S16 | new |
| R-TURN-7 | A fact the judge needs and cannot know never allows: it answers `AskPerson`, or `Refuse` when no person can be asked | turn-engine.md 2.3 | table test: each rule that allows on a known value, run on unknown | "[R-TURN-7] rule `vault-write` allowed with undo unknown: an unknown fact answers `AskPerson`" | planned, S16 | new |
| R-TURN-8 | No mandate can choose a lasting allow for the person, or have an agent started elsewhere answered | turn-engine.md 2.3 | table test | "[R-TURN-8] a mandate chose a lasting allow: only the person chooses one" | planned, S16 | new |
| R-TURN-9 | A card is a level owned by whoever asked; every screen answers it through `request_answer`, the first answer wins and the second gets `already-so` | turn-engine.md 2.4 | engine suite: a card stays open across a page reload and is answered once from either screen | "[R-TURN-9] card `card_91` was answered twice: the second answer gets `already-so`" | planned, S16 | new |
| R-TURN-10 | A request an agent made before an interruption is answered "interrupted" unless its act is proven not to have started; it never runs a second time | turn-engine.md 2.5 | suite: a restart under a turn with an open request | "[R-TURN-10] request `r7` ran again after a restart: answer it interrupted" | planned, S21 | new |

### Bots ([bot.md](../bot.md))

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R-BOT-1 | The supervisor never calls a model; its transitions are pure functions in `run-plan` | bot.md 2.1 | dependency check: `run-plan` is a rule crate, and the supervisor holds no `Outbound` port | "[R-BOT-1] the supervisor calls a model: the planner proposes, the supervisor checks" | planned, S19 | new |
| R-BOT-2 | The planner never acts directly: every proposal is a turn tool call the supervisor checks | bot.md 2.1 | the authority table: the planner's caller kind has no act cell | that of T7 | planned, S22 | new |
| R-BOT-3 | A trigger is one of a closed list, decided by one pure function `fires`; it adds no timer of its own and no watcher | bot.md 2.2 | type (a closed enum in `run-plan`); table test of `fires` | "[R-BOT-3] trigger `every-minute` starts its own timer: a trigger is a topic and a condition" | planned, S19 | new |
| R-BOT-4 | A trigger is never a reason to read: a topic trigger fires only from topics already leased, and a run a time trigger started with no press starts no task agent | bot.md 2.2 | suite: a scripted job due with no lease gives zero source reads, zero task agents, one history line and one card; after a lease opens, one start | "[R-BOT-4] a time-triggered run read `session-files` with no lease: record the due start and wait for a lease" | planned, S22 | new |
| R-BOT-5 | An allowance covers the current bytes of the definition and of every playbook it names; a changed one has no allowance | bot.md 2.2 | suite: one byte changed in a named playbook refuses the run | "[R-BOT-5] run `nightly` started under a changed playbook: a changed file has no allowance until the person gives one" | planned, S22 | new |
| R-BOT-6 | Before each attempt the supervisor admits it by the computer's verdict, its memory and the width; a task that is not admitted waits, and nothing is started | bot.md 2.2 | suite on the fleet fixture (Q20, Q21) | "[R-BOT-6] an attempt started while the computer was overloaded: admit it first, and let the task wait" | planned, S22 | new |
| R-BOT-7 | The supervisor never starts a second attempt beside the first | bot.md 2.2 | suite: a scripted planner asking for a second attempt while one lives | "[R-BOT-7] attempt 3 of task 2 started while attempt 2 lived: end it and wait for its exit proof first" | planned, S19 | new |
| R-BOT-8 | A task agent reports once, through an act whose effect is one ledger line; it is told "received" only after that line is on disk | bot.md 2.2 | suite: a crash before and after the line; a second report is refused | "[R-BOT-8] `report` answered received before its ledger line was on disk: append the line, then answer" | planned, S19 | new |
| R-BOT-9 | With an empty report queue no model is called | bot.md 2.2 | suite: the scripted run counts zero model calls (Q20) | "[R-BOT-9] the planner was prompted with an empty report queue: wake it only when the queue changes" | planned, S22 | new |
| R-BOT-10 | A worktree a run made is removed only if it is merged or clean; else it is left and listed for the person | bot.md 2.2 | suite: a run ends with one dirty and one merged worktree | "[R-BOT-10] run `r1` removed worktree `wt_7f3a` with unmerged work: leave it and list it" | planned, S22 | new |
| R-BOT-11 | A resume is checked in Rust against its four conditions before the new agent starts, and its prompt is fixed text from Rust | bot.md 2.3 | suite: one case per condition (Q42) | "[R-BOT-11] an attempt resumed with no exit proof of the old agent: ask the person" | planned, S19 | new |
| R-BOT-12 | Once the breaker is open, no operation of a run or an agent closes it; only the person's act does | bot.md 2.4 | the authority table: no caller kind but the person has the act that closes it | that of T7 | planned, S22 | new |
| R-BOT-13 | A playbook only narrows: the supervisor takes the smaller of each ceiling and the intersection of the tools the definition and the playbook name | bot.md 2.5 | table test of `allow` | "[R-BOT-13] playbook `triage` widened a ceiling: take the smaller of the two" | planned, S23 | new |

---

## 7. The package's own ids

These keep their ids and are cited as such. They are rows in the same form, so a check of an
invariant, a test or a ratchet is held to the same states and messages as any rule.

### Invariants ([README.md](../README.md), section 2)

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| I1 | A fact has one owner: one module reads a source; everyone else asks the owner | README.md 2 | lint: the source's read functions are refused outside the owner's module; ratchet R4 | that of R4 | planned, S05 | new, then touched |
| I2 | Every act passes the door: no code changes a file, a process, an agent's input or a consent outside an act the door runs | README.md 2 | type: an act's code is handed the effect ports of its authority class and a query none; effect functions take proofs only the door makes (I5, I6) and are refused by lint elsewhere; ratchet R5 | that of R5; an effect without the door's proofs does not compile (that of I5, I6) | planned, S10 | new, then touched |
| I3 | The transport says who is calling; a request never names its own caller or authority | README.md 2 | type: `Caller` has no public constructor and no `Deserialize`, and only three mints, one per transport, make one; a compile-fail case; a schema test refuses an input with a caller field | "[I3] input `NoteAddInput` has a field `caller`: the transport says who is calling" | planned, S04 | all |
| I4 | Unknown is never written as ended, sent or done | README.md 2 | type: `Life::Ended` only from an exit proof, a receipt has `Unsettled`; a property test removes each source in turn | "[I4] with source `session-list` removed, agent `a1` became ended: say unknown with a reason" | planned, S09 | new |
| I5 | A target is verified again just before the effect; a process is named by its process key, never its id alone | README.md 2 | type: effect functions take `Verified<T>`, which only the door's verify step returns and which cannot be stored | "[I5] an effect was called without `Verified<T>`: verify the target in the door's verify step" (the compile-fail case's name) | planned, S03 (processes), S10 | new |
| I6 | Logged before done: the line that says what will happen is on disk before it happens; an act that only stops something may run as an unrecorded stop (record D7) | README.md 2 | type: effect functions take `Logged`, which the act log's writer returns after the flush; only the stop acts accept the unrecorded form | "[I6] an effect was called without `Logged`: write the will-do line first" (the compile-fail case's name) | planned, S10 | new |
| I7 | A signal carries no content | README.md 2 | type: `topics!` accepts only id types; a compile-fail case holds a text field | "[I7] topic `Worktrees` has a text field: a signal carries ids only" | planned, S04 | all |
| I8 | Permission rules live once, in Rust | README.md 2 | one judge function; ratchet R6 to zero; the engine's suite refuses a request outside the mandate with no page running | that of R6 | planned, S16, S18 | new, then touched |
| I9 | Nothing is read without a lease | README.md 2 | architecture test: only a lane calls a source; a test with counting sources sees no read after the lease is gone (Q2) | "[I9] source `git` was read after its last lease ended: a lane reads only what the lease table wants" | planned, S06 | new |
| I10 | Every wait has a deadline and every queue a bound | README.md 2 | the service lint file refuses unbounded channels, thread spawns, blocking in place and waiting on a program with no deadline; ratchet R8 | that of R-LINT-5, and of R8 | planned, S05 | new, then touched |
| I11 | Files are the truth: app data holds only what can be rebuilt, records of what Atlas did, and consent | README.md 2 | inventory test over every file the app process can write under app data; a test that starts with empty app data gets the same facts, with nothing alive and with a live keeper | that of R-PERS-1; the empty-app-data test: "[I11] fact `tower_agents` differs after a start with empty app data: keep only what can be rebuilt, records and consent" | planned, S04, S25 | all |
| I12 | The keeper holds handles, never rules | README.md 2 | dependency check on the keeper's closure; its message list is a committed file with no domain word | "[I12] the keeper's closure includes `turn-engine`: a keeper holds handles, never rules" | planned, S20 | new |
| I13 | Domains meet through a fact, then a composition, then a port; no service crate depends on another | README.md 2 | architecture test: `family_boundary.rs` | the existing check's own message (`family_boundary.rs` names the edge) | enforced (`family_boundary.rs`) | all |
| I14 | An agent gets no authority the person did not give | README.md 2 | generated-and-compared: the authority table by caller kind, and the table of every act generated from it (T7) | that of T7 | planned, S10 | new |
| I15 | A run's limits are code: depth, attempts, ceilings and the breaker are checked by the supervisor and the door, never left to a prompt | README.md 2 | suite: a scripted planner asking for one attempt too many is refused, with no model; a ledger with its failed-attempt lines removed still refuses the fourth attempt | "[I15] the scripted planner's attempt past Q20 was admitted: the supervisor checks the limit from the counters" | planned, S19 | new |
| I16 | An edge is kept as a level by its owner until consumed, or its loss is declared with a gap | README.md 2 | type: the only inbox constructor takes an overflow rule; a property test drops each single observation from each script | "[I16] with observation 7 of script `two-agents` dropped, agent `a1` became idle: say unknown with a gap" | planned, S05 | new |
| I17 | Time comes from one clock port, and every age uses the awake clock | README.md 2; for tests: testing.md 5 (R-TEST-6); the lint file: conventions.md 5.2 (R-LINT-5) | lint: reading the time outside one module is refused; resolver tests own both clocks | that of R-LINT-5 (its clock-read line) | planned, S05 | new, then touched |

### Concurrency rules ([concurrency.md](../concurrency.md), section 2.1)

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| C1 | State that lives long belongs to one actor; others send messages; no new static lock | concurrency.md 2.1 | the service lint file refuses a static lock; ratchet R8 | that of R-LINT-5 (its static-lock line), and of R8 | planned, S05 | new |
| C2 | Every inbox is bounded and says what overflow does: coalesce, gap or refuse | concurrency.md 2.1 | type: the inbox constructor takes the rule | "[C2] an inbox was made without an overflow rule: pass `Coalesce`, `Gap` or `Refuse`" (the compile-fail case's name) | planned, S05 | new |
| C3 | An actor never waits for another actor's answer; the answer comes back as a message | concurrency.md 2.1 | review: an await on another actor's answer has the shape of any other await | none: held by review (section 4) | planned: no check can hold it | new |
| C4 | Anything that can block runs through `run_blocking(class, deadline, work)`, on the one blocking pool, with a bound per class | concurrency.md 2.1 | the service lint file refuses `std::thread::spawn` and blocking in place; ratchet R8 | that of R-LINT-5, and of R8 | planned, S05 | new, then touched |
| C5 | Every wait on something outside has a deadline made by the clock port, and expiry is a named outcome; for a program, expiry ends its process group | concurrency.md 2.1 | the service lint file refuses waiting on a program with no deadline (I10) | that of R-LINT-5 | planned, S05 | new, then touched |
| C6 | Cancellation runs down a tree for reads, turns and attempts; an act hangs from the root alone, never from its caller | concurrency.md 2.1 | suite: the door suite drops the caller's task after the log line and the act still reaches its record step | "[C6] act `worktree_remove` stopped when its caller's task was dropped: run it on the door's task, a child of the root token" | planned, S05, S10 | new |

### Architecture tests ([ai-extension.md](../ai-extension.md), section 6; [quality-and-budgets.md](../quality-and-budgets.md), section 6)

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| T1 | Every operation file is listed in its domain's `operations.rs` | ai-extension.md 6 | architecture test | "[T1] `listening_ports.rs` is not registered: add `catalogue.query::<ListeningPorts>(facts.present());` to `operations.rs`" | planned, S04 | all |
| T2 | An operation's name is typed in one place | ai-extension.md 6 | architecture test (Rust); generator test (the page) | "[T2] `\"listening_ports\"` is typed by hand in `x.rs`: use `ListeningPorts::NAME`" | planned, S04 | all |
| T3 | A file under `operations/` holds one operation | ai-extension.md 6 | architecture test | "[T3] split it: one operation, one file" | planned, S04 | all |
| T4 | Names are unique, lower snake case, with a summary of at most 160 bytes | ai-extension.md 6 | generator test | "[T4] <the two files that share the name, or the summary's length>" | planned, S04 | all |
| T5 | Generated files are current | ai-extension.md 6 | generated-and-compared | "[T5] <the command that rewrites the generated files>" | planned, S04 | all |
| T6 | An input refuses unknown fields | ai-extension.md 6 | generator test | "[T6] add `deny_unknown_fields` to `ListeningPortsInput`" | planned, S04 | all |
| T7 | The authority table is complete, and no generated row is wider than its class cell | ai-extension.md 6 | generated-and-compared | "[T7] <the row to add, ready to paste>" | planned, S10 | all |
| T8 | A query cannot wait: its file names no port, adapter, file system or program | ai-extension.md 6 | architecture test | "[T8] `listening_ports` reads a port, so it can wait: make it a `Fetch`, which has a deadline" | planned, S05 | all |
| T9 | A one-call act names its targets in its input | ai-extension.md 6 | suite over each act's examples | "[T9] make it two calls: the caller must see the offer" | planned, S10 | all |
| T10 | Every exception slug an operation names has a marker, and every marker is named | ai-extension.md 6 | architecture test | "[T10] <the slug and the file to add it to>" | planned, S10 | all |
| T11 | Every agent program's adapter passes one suite | ai-extension.md 6 | suite | "[T11] <the part and the case>" | planned, S17 | all |
| T12 | Every provider's row agrees with its goldens | ai-extension.md 6 | suite | "[T12] <the row and the golden>" | planned, S23 | all |
| T13 | No agent program or provider is named outside its crate, the judge and the turn engine included | ai-extension.md 6 | architecture test; a ratchet until it reaches zero | "[T13] ask the adapter: `program.conversation()`" | planned, S17 | new, then touched |
| T14 | A shipped playbook names only operations the catalogue holds | ai-extension.md 6 | suite (`playbook:check`) | "[T14] <the name and the nearest three real names>" | planned, S23 | all |
| T15 | A scaffold's dry run lists no more files than Q24 allows | ai-extension.md 6 | suite | "[T15] <the extra file>" | planned, S04 | all |
| T16 | The handler list only shrinks: no name is added that is not a shell command | ai-extension.md 6 | architecture test | "[T16] declare it as an operation: `pnpm operation:new`" | planned, S04 | all |
| T17 | A transport calls only the dispatcher | quality-and-budgets.md 6 | architecture test | "[T17] a transport calls `dispatch`: put the logic in an operation" | planned, S04 | all |
| T18 | A composition has no window | quality-and-budgets.md 6 | architecture test | "[T18] pass what you need in as a port" | planned, S04 | all |
| T19 | A service crate is closed: every public item is exported by name from `lib.rs` | quality-and-budgets.md 6 | architecture test | "[T19] make it private, or export it from lib.rs" | planned, S05 | new |
| T20 | A new domain is a crate | quality-and-budgets.md 6 | architecture test | "[T20] a new domain starts as a crate: `pnpm operation:new --domain=<new>`" | planned, S04 | all |
| T21 | Every act can say whether it happened, across a crash after each of the door's steps | ai-extension.md 6 | suite (the door suite, three scripted worlds per act) | "[T21] fill in `after()` in `dev_server_end_tests.rs`: the world once the act has happened" | planned, S10 | all |
| T22 | A file another build of Atlas wrote is kept by its kind | quality-and-budgets.md 6 | suite (the older-build suite) | "[T22] `<path>` is a <kind>: a newer file is kept as it is; see persistence.md 2.1" | planned, S25 | all |

### Ratchets ([quality-and-budgets.md](../quality-and-budgets.md), section 4)

| Id | Rule | Source | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|---|
| R1 | The count of command names answered by the old handler list instead of the catalogue only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R1] command names answered by the old handler list instead of the catalogue rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S04; from 290 | all |
| R2 | The count of types declared by hand in bridges only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R2] types declared by hand in bridges rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S04; from 348 | all |
| R3 | The count of page timers that ask for facts only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R3] page timers that ask for facts rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S08; from 18 | all |
| R4 | The count of files that run a process listing, `git status` or a session-file read outside their fact owner only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R4] files that run a process listing, `git status` or a session-file read outside their fact owner rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S05; from counted by S05 | all |
| R5 | The count of sites that signal a process or remove a worktree outside the act door only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R5] sites that signal a process or remove a worktree outside the act door rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S11; from counted by S10 from N11 | all |
| R6 | The count of page files that decide a permission only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R6] page files that decide a permission rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S16; from 13 | all |
| R7 | The count of places that decide an agent's status only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R7] places that decide an agent's status rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S09; from 3 | all |
| R8 | The count of `in_place` calls; thread spawns; static locks; unbounded channels only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R8] `in_place` calls; thread spawns; static locks; unbounded channels rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S05; from 132; 49; 78; 31 | all |
| R9 | The count of app-crate files over 800 lines that are not on the committed list only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R9] app-crate files over 800 lines that are not on the committed list rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S15; from 16 | all |
| R10 | The count of logs of acts only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R10] logs of acts rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S10; from 3 | all |
| R11 | The count of the app crate's top-level modules outside the shell, the transports and the compositions; its module edges; its mutual pairs only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R11] the app crate's top-level modules outside the shell, the transports and the compositions; its module edges; its mutual pairs rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S04; from 51; 223; 11 | all |
| R12 | The count of lists of agent programs outside `agent-programs` only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R12] lists of agent programs outside `agent-programs` rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S17; from about 29 | all |
| R13 | The count of lists of model providers outside `model-providers` only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R13] lists of model providers outside `model-providers` rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S23; from 12 | all |
| R14 | The count of places that state a tool's kind only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R14] places that state a tool's kind rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S23; from 5 | all |
| R15 | The count of test files that answer a catalogue operation by name outside the typed helper only falls | quality-and-budgets.md 4 | ratchet (a contract test that counts) | "[R15] test files that answer a catalogue operation by name outside the typed helper rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S04; from counted when the first family moves | all |
| R16 | withdrawn: merged into R11, which counts the same modules in the same file | quality-and-budgets.md 4 | withdrawn | withdrawn | withdrawn | withdrawn |
