---
title: "The rulebook: every rule, what holds it, what it prints, and when it binds"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# The rulebook

**Read this first.** Coding agents and people read this file before they change Atlas's Rust or
the page's side of its joint to Rust. It is the one table of rule rows: an id, a link to the
file and section that state and argue the rule, what holds it, the exact message a violation
prints, its state today, and what code it binds. A rule is stated once, in bold, in its owner file,
with its reasons and what holds it; it is indexed here once, and its sentence is not copied here:
`pnpm architecture:check -- --rule <id>` prints it from the owner (section 5).

This file is written and kept by hand, and checked as section 5 says. The counts below are computed
from its rows:

281 rows: 154 enforced, 6 ratcheted, 58 planned, 17 review, 46 withdrawn

| Area | enforced | ratcheted | planned | review | withdrawn | All |
|---|---|---|---|---|---|---|
| NAME | 17 | 0 | 0 | 1 | 1 | 19 |
| SIZE | 1 | 0 | 1 | 1 | 1 | 4 |
| DOC | 1 | 0 | 1 | 1 | 2 | 5 |
| LINT | 5 | 0 | 0 | 0 | 1 | 6 |
| FLAG | 4 | 0 | 0 | 0 | 0 | 4 |
| CHECK | 3 | 0 | 0 | 0 | 1 | 4 |
| VAL | 5 | 0 | 0 | 0 | 1 | 6 |
| SER | 10 | 0 | 0 | 0 | 1 | 11 |
| CFG | 4 | 0 | 5 | 0 | 0 | 9 |
| TEST | 9 | 0 | 0 | 3 | 3 | 15 |
| ERR | 9 | 0 | 2 | 1 | 1 | 13 |
| LIFE | 5 | 0 | 1 | 2 | 0 | 8 |
| OBS | 2 | 0 | 3 | 0 | 1 | 6 |
| PERS | 8 | 0 | 0 | 1 | 1 | 10 |
| STATE | 2 | 0 | 4 | 0 | 0 | 6 |
| PAGE | 8 | 1 | 1 | 3 | 9 | 22 |
| JOINT | 1 | 0 | 0 | 2 | 0 | 3 |
| FACT | 4 | 0 | 1 | 0 | 6 | 11 |
| EVT | 2 | 0 | 1 | 1 | 6 | 10 |
| PROC | 1 | 0 | 10 | 0 | 1 | 12 |
| TURN | 14 | 0 | 4 | 0 | 0 | 18 |
| BOT | 0 | 0 | 13 | 0 | 0 | 13 |
| invariant | 12 | 0 | 3 | 0 | 2 | 17 |
| concurrency | 5 | 0 | 0 | 1 | 0 | 6 |
| test | 20 | 0 | 5 | 0 | 1 | 26 |
| ratchet | 2 | 5 | 3 | 0 | 7 | 17 |

---

## 1. How to read a row

| Column | Means |
|---|---|
| **Id** | `R-<AREA>-<n>`. Areas: NAME, SIZE, DOC, LINT, FLAG, CHECK (conventions); VAL, SER, CFG (validation, wire types, settings); TEST; ERR; LIFE; OBS; PERS; STATE; PAGE; JOINT; FACT (facts); EVT (events); PROC (processes and the keeper); TURN (the turn engine); BOT (bots). The package's own ids keep their own form (section 7): `I<n>` an invariant, `C<n>` a concurrency rule, `T<n>` an architecture test, `R<n>` a ratchet. An id is never reused and never renumbered; a rule that goes is a `withdrawn` row that says where its content went |
| **Owner statement** | a link to the file and section of the owner statement: a bolded `**R-X-n. sentence.**`, a `### R-X-n.` heading, or a table row whose first cell is `**R-X-n**`. There the rule is argued, and its "Held by" names the check. A row that points to another rule names it here |
| **Mechanism** | what holds it, strongest first: a **type** (it does not compile), a **lint**, an **architecture test** (reads the source tree), **generated-and-compared** (a generated file must equal the committed one), a **suite** (runs over every member of a kind), a **ratchet** (a committed list of names, which loses a name with the code that goes), or **review**, which says why nothing stronger holds it |
| **Failure message** | what the check prints. It starts with the rule's id, says what is wrong, then what to do instead. "that of X" means the check of rule or test X prints it |
| **State** | `enforced`: a check exists today and is named. `ratcheted`: a check compares a committed list with the code. `planned`: the slice whose landing adds the check, one that [migration.md 2.1](../migration.md) does not call built, refused or dropped, or the first event that will. `review`: a person's reading holds it, and the mechanism says why. `withdrawn`: the id is kept, and the cell says why the rule went and what brings it back. A rule held in part says what the rest waits for |
| **Binds** | `all`: every file from the day the check lands. `new`: files created after that day. `touched`: an old file from the first change that touches the offending part. `new, then touched`: both |

Two rules about the rulebook itself (conventions.md R-CHECK-1, testing.md R-TEST-14): every check prints
its rule's id, and the check of this file fails when no check prints the id of an `enforced` or
`ratcheted` rule, or a check prints an id this file does not hold.

---

## 2. How existing code comes under the rules

On 2026-12-21 Atlas had about 290 commands, 51 modules in the app crate and 4,588 Rust tests, all written
before any of this. **No rule is applied to all of it in one change.**

| Principle | What it means in practice |
|---|---|
| **No big-bang rewrite** | No pull request exists whose purpose is "make old code follow rule X". A rule reaches old code through the slice that moves it, or through a list that loses its name |
| **New code is bound at once** | A new crate turns on every lint, uses the wire rules, the one fake and the one clock from its first commit. It has no exception list |
| **Old code is bound when it moves** | A command family that moves behind the dispatcher is rewritten to the rules in the slice that moves its page callers: its inputs become typed with limits, its errors become the failure object, its types follow the wire rules, its tests use the fakes. Its **name** does not change |
| **What does not move is listed, where a check needs the list** | An `enforced` or `ratcheted` rule that old code breaks names today's offenders on a committed list (`src-tauri/shrinking-lists.toml`, `wire-types.json`). The check fails for one that is not on it, and for a name whose code is gone. A rule with no such list holds old code by review alone: a count that nothing needs is not kept |
| **Two lists take no new line** | `commands` and `area_edges` of `shrinking-lists.toml` hold what the plan ends. A line that joins one since the merge base is refused by `pnpm architecture:check`, which says what to do instead; only a part of an area may bring in lines its area already had (`cut_from`, R17). On the others a new line is a reviewer's decision, and `pnpm review:facts` shows it |
| **Touched means the part, not the file** | Editing line 40 of an old file does not oblige anyone to fix line 400. A `touched` rule binds the function, type or test that the change edits |
| **An opt-out is visible** | `#[expect(…, reason = "…")]`, a committed list entry, or a migration switch. `pnpm review:facts` lists each new one in the pull request (R-CHECK-4) |

Which state a rule starts in follows from one question: **how many offenders are there on the day it is written?** The examples are those of 2026-12-21.

| Offenders | The rule starts as | Example |
|---|---|---|
| none | `enforced` for all code the day its check lands | no file named `utils`; no feature flag; no `.unwrap()` outside tests |
| a few (under about ten) | fixed in the slice that adds the check, then `enforced` for all | one `types.rs`, one `test_` name, one pattern-named type |
| many, in code that will move | `planned` for new code; old code is rewritten as its family moves | untyped inputs, prose errors, the wire rules |
| many, in code that will not move soon | `enforced` for new code, with the old offenders on a list; `review` where a list would cost more than the rule protects | 69 `mod.rs`, 111 `#[allow]` on lists; sleeps in tests by review |

---

## 3. What a rule waits for

A rule turns from `planned` to `enforced` when its slice lands, and a slice is not done until each
of its rules has a check proven by a planted failure (R-TEST-14). A rule that a landed slice did not
bring is planned for the one that truly will, held by review, or withdrawn; it does not stay planned for a
slice that is over. The slices and how each stands are in [migration.md](../migration.md), section 2.1.

No table of the rules by slice is kept here, since the State column has it:
`pnpm architecture:check -- --list S16` prints the rules that wait for S16.

---

## 4. Rules held only by review

`pnpm architecture:check -- --list review` prints them, each with the reason why no type, lint or test
holds it, which stands in its Mechanism cell. Where a check could be written, the reason says why it would cost more than it protects.
A rule that gains a check changes its state in the same pull request.

---

## 5. How this file is checked

The package check, `pnpm architecture:check`, reads this file and every owner file, and holds the
rulebook to the checks that exist (R-CHECK-1).

| The package check fails when | Because |
|---|---|
| a rule id is bolded in an owner file and has no row here | a rule nobody can look up is a rule nobody follows |
| a row here names no bolded owner statement | an index entry with no argued rule behind it is a second statement |
| one id is bolded in two owner files | a rule has one owner |
| the count line or the table by area differs from the rows | a figure kept by hand is wrong after the first row that changes |
| a planned row names no slice and no first event, or a slice that migration.md 2.1 calls built, refused or dropped | nobody will bring the check, and the row says somebody will |
| a row held by review gives no reason | "nothing holds it" and "nothing can hold it" are told apart by the reason |
| a line joined `commands` or `area_edges` of `shrinking-lists.toml` since the merge base | the Rust test asks for a line and cannot tell an old one from one typed by hand (R1, R17) |
| a check prints an id with no row here, or no check prints the id of an `enforced` or `ratcheted` row | the rulebook and the checks are one list |

Because no row copies its rule's sentence, a row cannot drift from its owner; the first version of
this file kept a copy, and the review of 2026-12-22 found copies that had (I6 had lost its
exception). A pull request that changes what holds a rule, or its state, changes its row in the same
commit.

---

## 6. The rules, by area

### Names, places, size, comments, lints, switches, checks ([conventions.md](conventions.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-NAME-1 | [conventions.md 1.2](conventions.md) | architecture test | "[R-NAME-1] crate `x-utils` is named for a kind: name it for what it owns" | enforced (`source-rules/tests/family_boundary.rs`) | all |
| R-NAME-2 | [conventions.md 1.2](conventions.md) | architecture test | "[R-NAME-2] `vault-search/src/vectors/types.rs` is named for a kind: name it for what its types describe" | enforced (`source-rules/tests/structure_rules/tree_names.rs`); offenders on `kind_names` of `shrinking-lists.toml` | all |
| R-NAME-3 | [conventions.md 1.2](conventions.md) | architecture test | "[R-NAME-3] new `mod.rs`: write `name.rs` beside the folder" | enforced (`source-rules/tests/structure_rules/tree_names.rs`); offenders on `mod_files` of `shrinking-lists.toml` | new |
| R-NAME-4 | [conventions.md 1.2](conventions.md) | generator test (T4) | "[R-NAME-4] `get_listening_ports` starts with a verb: a query is named for what it returns, `listening_ports`" | enforced (`source-rules/tests/structure_rules.rs`); a moved command keeps its name, on `kept_names` of `src-tauri/shrinking-lists.toml` | new |
| R-NAME-5 | [conventions.md 1.2](conventions.md) | withdrawn | withdrawn | withdrawn: the four acts that exist are named by verbs outside its list, and none is unclear for it; what a name says is R-NAME-4 | none |
| R-NAME-6 | [conventions.md 1.2](conventions.md) | generator test (T4) | "[R-NAME-6] `ListeningPorts::NAME` is `agent_port_list`: name the type `AgentPortList`" | enforced (`source-rules/tests/structure_rules.rs`) | new |
| R-NAME-7 | [conventions.md 1.2](conventions.md); kebab-case and uniqueness: [errors.md 3.1](errors.md) (R-ERR-2) | suite | "[R-NAME-7] `ListeningPortsFailure::Failed` has the code `failed`: say what is wrong, as `<thing>-<state>`" | enforced for a failure enum of any crate (`failure-enums.contract.test.ts`) and for every `coded(…)` under `src-tauri/src` (`coded-failure-sentences.contract.test.ts`) | new |
| R-NAME-8 | [conventions.md 1.2](conventions.md) | architecture test | "[R-NAME-8] `emit(\"x-changed\")` outside the signal hub: declare a topic in `topics!`" | enforced (`source-rules/tests/structure_rules/tree_names.rs`); offenders on `named_events` of `shrinking-lists.toml` | new |
| R-NAME-9 | [conventions.md 1.2](conventions.md) | type (`#[wire(…)]`) | "[R-NAME-9] `round_id: String` is an id as text: use a type of its own" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new |
| R-NAME-10 | [conventions.md 1.2](conventions.md) | architecture test | "[R-NAME-10] trait `ClockPort`: name the need, `Clock`" | enforced for the endings `Port`, `Trait` and `Impl` (`source-rules/tests/structure_rules/service_crates.rs`); the noun is held by review | new |
| R-NAME-11 | [conventions.md 1.2](conventions.md) | architecture test | "[R-NAME-11] `struct SessionManager`: name what it holds or decides (an owner, an actor, a table)" | enforced (`source-rules/tests/structure_rules/tree_names.rs`) | all |
| R-NAME-12 | [conventions.md 1.2](conventions.md) | type (`#[wire(…)]`); review elsewhere | "[R-NAME-12] `timeout: Millis` does not say its unit: name it `timeout_ms`" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new |
| R-NAME-13 | [conventions.md 1.2](conventions.md) | review: a lint on a first word gives too many false alarms (`read_` also names plain accessors); the five trait words are fixed by the traits themselves | none: held by review | review | new |
| R-NAME-14 | [conventions.md 1.2](conventions.md) | architecture test | "[R-NAME-14] test `test_remove`: name the behaviour and its condition as a sentence" | enforced for a `test_` prefix and a name under three words (`source-rules/tests/structure_rules/tree_names.rs`); that the sentence is true is a person's reading | all |
| R-NAME-15 | [conventions.md 1.2](conventions.md) | T13 | that of T13; a ratchet until it reaches zero | enforced for `agent-protocol`, `turn-engine` and `turn-judge` (`agent-programs/tests/no_name_outside.rs`); ratcheted for the app crate and the page: the files that still name one by its id are listed there, and the list only shrinks | touched |
| R-NAME-16 | [conventions.md 2](conventions.md) | T1, T3 | that of T1: "`listening_ports.rs` is not registered: add `query listening_ports::ListeningPorts;` to `operations.rs`" | enforced (`source-rules/tests/structure_rules.rs`) | new |
| R-NAME-17 | [conventions.md 2](conventions.md) | architecture test | "[R-NAME-17] `operations.rs` holds a function body: it lists operations, put the logic in `operations/<name>.rs`" | enforced (`source-rules/tests/structure_rules/tree_names.rs`) | new |
| R-NAME-18 | [conventions.md 2](conventions.md) | architecture test | "[R-NAME-18] limit `OFFER_LIFE_MS` cites no budget: add `// Q<n>`, or say `// not a budget: <reason>`" | enforced for every service crate (`source-rules/tests/structure_rules/service_crates.rs`; that the cited budget exists, `pnpm architecture:check`) | new |
| R-NAME-19 | [conventions.md 2](conventions.md) | T19 | that of T19: "make it private, or export it from lib.rs" | enforced by T19 (`source-rules/tests/structure_rules/service_crates.rs`) | new |
| R-SIZE-1 | [conventions.md 3](conventions.md) | review: a check of the length asks for a split by length, which the rule refuses; whether a long file is one job is a reading of it | none: held by review | review | all |
| R-SIZE-2 | [conventions.md 3](conventions.md) | withdrawn | withdrawn | withdrawn: stated by R-NAME-16 | none |
| R-SIZE-3 | [conventions.md 3](conventions.md) | clippy | the existing check's own message | enforced | all |
| R-SIZE-4 | [conventions.md 3](conventions.md) | generator test | "[R-SIZE-4] the definition of `agent_ports` is 5,210 bytes as an agent receives it, over its budget (Q36): shorten the doc lines of its fields, or split the operation" | planned, S17a | new |
| R-DOC-1 | [conventions.md 4](conventions.md) | withdrawn | withdrawn | withdrawn: a file says what it owns by its place (layers.md 4.3) | withdrawn |
| R-DOC-2 | [conventions.md 4](conventions.md) | generator test | "[R-DOC-2] field `agent` of `ListeningPortsInput` has no doc line: an agent reads it to fill the field in" | planned, S17a | new |
| R-DOC-3 | [conventions.md 4](conventions.md) | review: a tool cannot tell a reason from a restatement of the code; the cited paths and the language are checked by `docs:comment-refs` and `source:language` | none: held by review | review | all |
| R-DOC-4 | [conventions.md 4](conventions.md) | lint (`undocumented_unsafe_blocks`), `unsafe_confined.rs`; the `forbid` line of a new crate is R-LINT-6 | the existing check's own message | enforced (`src-tauri/Cargo.toml:99-108`, `unsafe_confined.rs`) | all |
| R-DOC-5 | [conventions.md 4](conventions.md) | withdrawn | withdrawn | withdrawn: stated by R-ERR-3 and R-ERR-12 | withdrawn |
| R-LINT-1 | [conventions.md 5.2](conventions.md) | `family_boundary.rs` | "[R-LINT-1] crate `x` has its own `[lints]`: use `workspace = true`" | enforced (`source-rules/tests/family_boundary.rs`) | all |
| R-LINT-2 | [conventions.md 5.2](conventions.md) | architecture test | "[R-LINT-2] use `#[expect(…, reason = \"…\")]`" | enforced (`source-rules/tests/structure_rules/tree_switches.rs`); offenders on `lint_opt_outs` of `shrinking-lists.toml` | new, then touched |
| R-LINT-3 | [conventions.md 5.2](conventions.md) | withdrawn | withdrawn | withdrawn: held by R-LINT-1 and R-ERR-7 | withdrawn |
| R-LINT-4 | [conventions.md 5.2](conventions.md) | CI | the existing check's own message | enforced | all |
| R-LINT-5 | [conventions.md 5.2](conventions.md); the rules it switches on: [README.md 2](../README.md) (I10, I17), [concurrency.md 2.1](../concurrency.md) (C1 to C5); its test-side line: R-TEST-6 | `family_boundary.rs` | "[R-LINT-5] service crate `machine-facts` does not include the service lint file: add the shared `clippy.toml` line for service crates, which refuses thread spawn, unbounded channels, blocking calls and clock reads" | enforced (`source-rules/tests/family_boundary.rs`, with a planted crate for each line) | new |
| R-LINT-6 | [conventions.md 5.2](conventions.md) | `family_boundary.rs` | "[R-LINT-6] crate `x` is a service crate and does not forbid `unsafe_code`: add `#![forbid(unsafe_code)]`" | enforced (`source-rules/tests/structure_rules/service_crates.rs`) | new |
| R-FLAG-1 | [conventions.md 6](conventions.md) | architecture test | "[R-FLAG-1] feature `fast-path` in crate `x` is not on the list: wire the code at the root, or remove it" | enforced (`source-rules/tests/structure_rules/tree_switches.rs`) | all |
| R-FLAG-2 | [conventions.md 6](conventions.md) | architecture test | "[R-FLAG-2] `std::env::var(\"X\")` in `y.rs` is not on the list: add it with its purpose, or pass the value in" | enforced (`source-rules/tests/structure_rules/tree_switches.rs`); the list is `structure_rules/variables.rs` | all |
| R-FLAG-3 | [conventions.md 6](conventions.md) | architecture test | "[R-FLAG-3] switch `conversations-in-app` names no slice: say which slice removes it" | enforced (`src-tauri/crates/agent-hosting/src/acp/conversations/switch.rs`) | new |
| R-FLAG-4 | [conventions.md 6](conventions.md) | T1 | that of T1: "`listening_ports.rs` is not registered: add `query listening_ports::ListeningPorts;` to `operations.rs`" | enforced (`source-rules/tests/structure_rules.rs`) | new |
| R-CHECK-1 | [conventions.md 7](conventions.md) | the rulebook's test | "[R-CHECK-1] check prints `[R-NAME-40]`, which the rulebook does not hold" | enforced (`scripts/docs/architecture-check.mjs`) | new |
| R-CHECK-2 | [conventions.md 7](conventions.md) | T15 | that of T15: the extra file | enforced for an operation (`scripts/catalogue/operation-new.test.mjs`): what its scaffold writes is what Q24 says. That a pull request used it is a person's reading; T1 to T6 refuse what a hand forgets | new |
| R-CHECK-3 | [conventions.md 7](conventions.md) | withdrawn | withdrawn | withdrawn: stated by R-TEST-14 | none |
| R-CHECK-4 | [conventions.md 7](conventions.md) | review: whether a pull request explains each weakening is a person's reading. The tool it relies on, `pnpm review:facts`, lists each new opt-out, list entry and switch; `#[expect(` included (`scripts/harness/weakened-checks.mjs`) | none: held by review; of the tool: "[R-CHECK-4] `#[expect(` is an opt-out the tool does not list: widen SILENCED" | enforced for what the tool lists (`weakened-checks.test.mjs`); the rest held by review | all |

### Validation, wire types, settings ([validation-and-config.md](validation-and-config.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-VAL-1 | [validation-and-config.md 2.1](validation-and-config.md) | type; suite of bad frames | "[R-VAL-1] the turn socket answered `not-allowed` where the page answered `invalid-input`: a transport calls the dispatcher and checks nothing itself" | enforced for the page (`src-tauri/src/transports/page/tests.rs`, `source-rules/tests/structure_rules/inputs.rs`); planned, S17a (turn socket) | new, then each moved family |
| R-VAL-2 | [validation-and-config.md 2.3](validation-and-config.md) | type (`#[wire(…)]`) | "[R-VAL-2] a text, a list or a 64-bit number has a type that states its limit and refuses what is over it" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new |
| R-VAL-3 | [validation-and-config.md 2.3](validation-and-config.md) | withdrawn | withdrawn | withdrawn: no input has a number to clamp; the first that does brings it back as `Ranged` | none |
| R-VAL-4 | [validation-and-config.md 2.3](validation-and-config.md) | the door's suite | "[R-VAL-4] a refusal quotes nothing of what was sent" | enforced for "never the value" (`act-door/src/catalogue/tests.rs`); `field`, `rule` and `limit` planned, the first failure whose sentence needs a value | new |
| R-VAL-5 | [validation-and-config.md 2.4](validation-and-config.md) | type (`AskedVault`, `AskedRepository`); lint (`canonicalize`, a `VaultRoot` or a `VaultSidecar` opened elsewhere, family file) | "[R-VAL-5] a folder the person opened is a granted_vault::GrantedVault or GrantedSource: ask it to `open`" | enforced for the catalogue (`src-tauri/crates/granted-vault/src/asked_vault.rs`, `src-tauri/clippy.toml`); older commands take a text and make a `GrantedVault` of it (`src-tauri/crates/granted-vault/src/granted.rs`) | new, then each moved family |
| R-VAL-6 | [validation-and-config.md 2.4](validation-and-config.md) | test | "[R-VAL-6] a path was answered before the grants were read: answer `starting`, which the caller retries after `afterMs`" | enforced for an operation that takes a vault (`src-tauri/crates/granted-vault/src/asked_vault.rs`); older commands answer "not granted" until they move | new, then each moved family |
| R-SER-1 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-1] `Log` derives `Deserialize`: remove it, `#[wire(…)]` writes what its way needs" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-2 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-2] a word is kebab-case": the attribute writes it, so only a change of the attribute fails (`atlas-contract/tests/wire_shapes.rs`) | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-3 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-3] `untagged` on `Sent`: remove it, an enum with data is told by its `kind`" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-4 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-4] `skip_serializing_if` on `note`: write `Option<…>`, which an answer always holds, as `null` for none" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-5 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-5] `null` is known and none: what Atlas cannot tell is a variant with its reason" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-6 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-6] a 64-bit number is a `Count`, a `ByteSize` or a `Millis`" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-7 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-7] `sent_at: String` is named for a moment: use `Moment`, or name it otherwise" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-8 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-8] a map is a `BTreeMap<String, T>`" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-9 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-9] `flatten` on `row`: write the fields out, so an unknown one is refused" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-10 | [validation-and-config.md 4](validation-and-config.md) | type (`#[wire(…)]`) | "[R-SER-10] `#[ts(…)]` on `size`: remove it, the page's type is made from the Rust type" | enforced (`wire-shape`, `atlas-contract/src/wrong_shapes.rs`); older types on `spelled_before_the_rules` of `src-tauri/shrinking-lists.toml` | new, then each moved family |
| R-SER-11 | [validation-and-config.md 6](validation-and-config.md) | withdrawn | withdrawn | withdrawn: folded into R-PERS-1, whose list gains the file's kind (record, derived, log, scratch) | withdrawn |
| R-CFG-1 | [validation-and-config.md 5.1](validation-and-config.md) | generated-and-compared | "[R-CFG-1] setting `sessionNames` has no row: add it with its type, default and home" | planned, the first slice that moves a setting into Rust | new, then touched |
| R-CFG-2 | [validation-and-config.md 5.1](validation-and-config.md) | architecture test | "[R-CFG-2] `settings.json` is named outside the settings owner, in `x.rs`: read the setting with the query `settings`, change it with `setting_set`" | planned, the first slice that moves a setting into Rust | new |
| R-CFG-3 | [validation-and-config.md 5.1](validation-and-config.md) | table test over the `settings` list | "[R-CFG-3] setting `x` has no default, or defaults to on for something that sends, starts or allows: give it a default, and make it off; only `updateCheck` ships on (`.claude/rules/local-first.md`)" | enforced | all |
| R-CFG-4 | [validation-and-config.md 5.2](validation-and-config.md) | table test over committed old files | "[R-CFG-4] `fixtures/settings/v1.json` no longer loads to its stated values: add the new setting with a default, and change nothing else" | planned, the first slice that moves a setting into Rust | all |
| R-CFG-5 | [validation-and-config.md 5.2](validation-and-config.md) | table test over committed old files | "[R-CFG-5] setting `x` changed meaning under its old key: give it a new key and a line in `renames` that names the slice that deletes it" | planned, the first slice that moves a setting into Rust | all |
| R-CFG-6 | [validation-and-config.md 5.2](validation-and-config.md) | table test over committed old files | "[R-CFG-6] `kept.someNewerKey` was lost on rewrite" | enforced | all |
| R-CFG-7 | [validation-and-config.md 5.2](validation-and-config.md) | table test over committed old files | "[R-CFG-7] a settings file of a newer build was rewritten" | enforced for Harness's settings file, the one Rust holds (`agent-harness/src/harness_improve/runtime/tests/store.rs`) | all |
| R-CFG-8 | [validation-and-config.md 5.2](validation-and-config.md) | table test over committed old files | "[R-CFG-8] a settings file that does not parse was overwritten: rename it `settings.damaged-<time>.json` and use the defaults" | planned, the first slice that moves a setting into Rust | all |
| R-CFG-9 | [validation-and-config.md 5.3](validation-and-config.md) | key test (enforced for 26 keys); lint | the existing check's own message | enforced | all |

### Testing ([testing.md](testing.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-TEST-1 | [testing.md 2.1](testing.md) | lint file of the service crates; review elsewhere, because which style fits a test is a reading of it | that of R-LINT-5 | enforced for service crates by R-LINT-5; elsewhere held by review | new |
| R-TEST-2 | [testing.md 2.2](testing.md) | review: that a table is run by both sides shows only in the two test files; the package contracts are written so, and nothing fails when one side stops | none: held by review | review | new |
| R-TEST-3 | [testing.md 3](testing.md) | withdrawn | withdrawn | withdrawn: the generated types already refuse a wrong fake when the page compiles | none |
| R-TEST-4 | [testing.md 4](testing.md) | architecture test | "[R-TEST-4] `struct FakeProcesses` in `x_tests.rs` implements the port `Processes`: use `ScriptedProcesses`, or extend it" | enforced for `Processes`, the one port with a scripted source (`source-rules/tests/structure_rules/service_crates.rs`) | new |
| R-TEST-5 | [testing.md 4](testing.md) | suite | "[R-TEST-5] `ScriptedProcesses` answered case `gone-between-list-and-read` differently from `KernelProcesses`" | enforced for the one port with a scripted source (`machine-calls/tests/one_table_for_both_sources.rs`) | new |
| R-TEST-6 | [testing.md 5](testing.md); the product-code rule: [README.md 2](../README.md) (I17); the lint file that holds both: R-LINT-5 | service lint file | "[R-TEST-6] `Instant::now()` in a service crate: ask the `Clock` port" | enforced for service crates by R-LINT-5, their tests included; elsewhere held by review | new, then touched |
| R-TEST-7 | [testing.md 5](testing.md) | review: a test that starts a program is written like one that starts the stand-in; the family lint file refuses `Command` outside tests only | none: held by review | review | new, then touched |
| R-TEST-8 | [testing.md 5](testing.md) | `unsafe_confined.rs` | the existing check's own message | enforced | all |
| R-TEST-9 | [testing.md 6](testing.md) | withdrawn | withdrawn | withdrawn: stated by R-NAME-14 | withdrawn |
| R-TEST-10 | [testing.md 6](testing.md) | architecture test | "[R-TEST-10] `tests/ports.rs` tests one module from outside: move it beside the module" | enforced for a `tests/` file named for a module of its crate (`source-rules/tests/structure_rules/tree_names.rs`); offenders on `tests_from_outside` of `shrinking-lists.toml`; where a test stands under `src/` is held by review | new, then touched |
| R-TEST-11 | [testing.md 6](testing.md) | architecture test | "[R-TEST-11] this golden's failure does not name its rewrite command" | enforced (`source-rules/tests/structure_rules/tree_switches.rs`); offenders on `golden_switches` and `silent_goldens` of `shrinking-lists.toml` | new, then touched |
| R-TEST-12 | [testing.md 6](testing.md) | review: whether a name states a law is a judgement | none: held by review | review | new |
| R-TEST-13 | [testing.md 7](testing.md) | review: that the listed tests are the right ones for a slice is a person's reading; the scaffold writes the stubs, which fail until filled | none: held by review. The stub's own failure: "[R-TEST-13] `agent_ports_tests.rs` still holds the scaffold's stub `failure_variant_has_a_test`: write it, or say in the pull request why it does not apply" | enforced for the stubs (`pnpm operation:new` writes them); the rest held by review | new |
| R-TEST-14 | [testing.md 8](testing.md) | the rulebook's test | "[R-TEST-14] check `x` passed with no file read: give it an idle guard, and a planted case that fails" | enforced for the scripts that print a rule (`scripts/docs/architecture-check.mjs`); a method for the other checks (`/gate-probe`) | new |
| R-TEST-15 | [testing.md 9](testing.md) | withdrawn | withdrawn | withdrawn: the time to a first green check is evidence written into a slice's walk, not a gate (quality-and-budgets.md 6) | withdrawn |

### Errors ([errors.md](errors.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-ERR-1 | [errors.md 2](errors.md) | type (one `Outcome` with three values; one reply with four kinds, two of them for acts only); the door's suite | "[R-ERR-1] a change that may have happened was told as a failure" | enforced for every act (`act-door/tests/door/changes.rs`) | new |
| R-ERR-2 | [errors.md 3.1](errors.md) | type (no default method), architecture test (no wildcard arm in an `impl FailureCode`) | "[R-ERR-2] class() has no arm for this variant: say who must act" | enforced (`atlas-contract/src/wrong_additions.rs`, `failure-enums.contract.test.ts`) | new |
| R-ERR-3 | [errors.md 3.2](errors.md) | type (`Detail` bound), generated-and-compared | "[R-ERR-3] a failure field must be a Detail: use an id, a number, a closed enum or Label" | planned, the first failure whose sentence needs a value | new |
| R-ERR-4 | [errors.md 3.3](errors.md) | suite (the dispatcher's suite checks every reply) | "[R-ERR-4] this reply has no request id: take it from the Ask" | enforced (`act-door/src/catalogue/tests.rs`, `src-tauri/src/transports/page/tests.rs`) | new |
| R-ERR-5 | [errors.md 4](errors.md) | type (`FailureCode`); review elsewhere, because the app crate still has commands that answer a text | "[R-ERR-5] a failure is an enum with …", from the compiler | enforced for the failure of an operation (`atlas-contract/src/failure.rs`); a function inside a crate is held by review | new, then touched |
| R-ERR-6 | [errors.md 4](errors.md) | architecture test (no `From` for a failure enum but that of `Defect`) | "[R-ERR-6] map this error to a code by hand, or declare it a defect" | enforced (`failure-enums.contract.test.ts`) | new |
| R-ERR-7 | [errors.md 5](errors.md) | lint (Clippy with `-D warnings`) | Clippy's own message, then "[R-ERR-7] return defect!(\"what\") for an impossible state" | enforced for `unwrap_used`, `indexing_slicing` and `panic` (`src-tauri/Cargo.toml`); `expect` with its reason is held by review | all |
| R-ERR-8 | [errors.md 5](errors.md) | suite (one planted panic per edge), architecture test (no other `catch_unwind` in a service crate) | "[R-ERR-8] catch_unwind belongs to the five edges of errors.md R-ERR-8" | enforced for service crates by R-LINT-5, for the dispatcher (`act-door/src/catalogue/tests.rs`), a blocking job (`actor-kit/src/slots/tests.rs`), a stream (`actor-kit/src/stream/tests.rs`), the lane (`actor-kit/src/lane/tests.rs`), the door (`act-door/tests/door/changes.rs`) and the task of a conversation (`src-tauri/crates/agent-hosting/src/acp/conversations/tests.rs`) | new |
| R-ERR-9 | [errors.md 6](errors.md) | withdrawn | withdrawn | withdrawn: the helper was never built; `unused_must_use` already makes a dropped `Result` a visible `let _ =` | none |
| R-ERR-10 | [errors.md 6](errors.md) | review: "logged on the way" is not a shape a lint can name | none: held by review | review | new |
| R-ERR-11 | [errors.md 7](errors.md) | suite (scripted run, door suite) | "[R-ERR-11] retry belongs to the caller: return the failure" | planned, S22 | new |
| R-ERR-12 | [errors.md 8](errors.md) | generated-and-compared (a sentence and an agent line per code, four locales) | "[R-ERR-12] code X has no sentence in ko: add failures.X" | enforced for the sentences (`coded-failure-sentences.contract.test.ts`); the agent line planned, S17a | new |
| R-ERR-13 | [errors.md 10](errors.md) | suite (engine suite, the tool server's contract tests) | "[R-ERR-13] answer isError with the failure object: a protocol error is for a malformed message" | enforced for the public tools (`answer.rs`); planned for turn tools: S17a | all |

### Lifecycle ([lifecycle.md](lifecycle.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-LIFE-1 | [lifecycle.md 2](lifecycle.md) | review: the order of a start is the order of the calls in `src-tauri/src/lib.rs`; a type for each stage was not built, and nothing has started in a wrong order | none: held by review | review | new |
| R-LIFE-2 | [lifecycle.md 3](lifecycle.md) | suite (a stuck part at each stage; quit still ends within the sum of bounds) | "[R-LIFE-2] this stage has no bound: give it one from quality-and-budgets.md" | enforced for acts and saves (`app_shell/act_door/tests.rs`) and for the end of all agents (`agent-setup/src/agent_process/tests.rs`); planned: S17a (sockets), S20 (keepers), S22 (supervisors) | all |
| R-LIFE-3 | [lifecycle.md 4](lifecycle.md) | review: a leftover is cleaned by the owner of its file, and which one is missing shows only in a crash | none: held by review | review | new |
| R-LIFE-4 | [lifecycle.md 5](lifecycle.md) | suite | "[R-LIFE-4] a second start wrote a file: do the check before stage 2" | planned, S20; the app does it today (`src-tauri/src/lib.rs:204`), and no check fails when that line goes | all |
| R-LIFE-5 | [lifecycle.md 6](lifecycle.md) | lint (`disallowed-types` of the family lint file); type (`Start` has no defaults) | "[R-LIFE-5] a family crate may start a program of its own" | enforced for every crate but the app, by a planted one (`source-rules/tests/family_boundary.rs`); in the app crate held by review | new, then touched |
| R-LIFE-6 | [lifecycle.md 7](lifecycle.md) | type (`End`, `ProcessKey`), lint (`disallowed-methods`), suite (a program that ignores TERM) | "[R-LIFE-6] signal a ProcessKey through the port: a bare process id may be another program" | enforced for the key (`machine-calls` doc-tests, `src-tauri/clippy.toml`, `source-rules/tests/structure_rules.rs`); `End` and the program that ignores TERM too (`agent-setup/src/agent_process/tests.rs`, `acp/conversations/tests.rs`) | new |
| R-LIFE-7 | [lifecycle.md 2](lifecycle.md) | suite (the dispatcher's suite) | "[R-LIFE-7] answer starting or app-closing: do not hold the ask" | enforced for `starting` (`src-tauri/crates/granted-vault/src/operations/vault_activity_log_tests.rs`) and for an act's `app-closing` (`act-door/tests/door/quit.rs`) | new |
| R-LIFE-8 | [lifecycle.md 7](lifecycle.md) | the engine suite's TERM-ignoring child at each moment of the table in section 7 | "[R-LIFE-8] `agent_end` sent KILL after Q22 with a person present: answer `Unsettled` and offer `agent_end` again" | enforced for the act, which ends the conversations the engine holds (`agent-setup/src/agent_process/tests.rs`, `acp/conversations/tests.rs`); one the page holds is still killed after a second, until S18 |  |

### Observability ([observability.md](observability.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-OBS-1 | [observability.md 2](observability.md) | type (`LogValue`), lint (`disallowed-macros` for the `log` macros and `println!`) | "[R-OBS-1] use log_line!: free text may carry the person's data" | planned, the first service crate that writes a log line | new, then touched |
| R-OBS-2 | [observability.md 3](observability.md) | suite (an idle fixture writes 0 lines in 60 s; a program failing each second writes 2 lines in 10 s) | "[R-OBS-2] log line `lane-read-timed-out` is written per beat: lower it to debug or count it" | planned, the first service crate that writes a log line | new |
| R-OBS-3 | [observability.md 4](observability.md) | withdrawn | withdrawn | withdrawn: stated by R-PERS-10; a log is a file that grows | none |
| R-OBS-4 | [observability.md 5](observability.md) | suite (the page transport's) | "[R-OBS-4] this log line has no request id" | enforced for every ask of the page (`src-tauri/src/transports/page/tests.rs`, `page/tests/acts.rs`) | new |
| R-OBS-5 | [observability.md 6](observability.md) | architecture test (no outbound host for counters: the outbound inventory test that exists), suite | "[R-OBS-5] counters stay on this computer: read them through diagnostics.counters" | enforced for "no export" (`outbound-inventory.contract.test.ts`); the counters and their query planned, the first slice that shows a person a count | all |
| R-OBS-6 | [observability.md 2](observability.md) | type (no `LogValue` for text); a contract test greps the generated log-line list for a field named like text | "[R-OBS-6] this field is text: log an id Atlas made" | planned, the first service crate that writes a log line | new |

### Persistence ([persistence.md](persistence.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-PERS-1 | [persistence.md 2](persistence.md) | generated-and-compared (inventory test against `app-files.toml`) | "[R-PERS-1] this path is not in app-files.toml: add its line with an owner and a kind: record, derived, log or scratch" | enforced (`source-rules/tests/app_files_inventory.rs`; the page's files: `page-written-records.contract.test.ts`) | new |
| R-PERS-2 | [persistence.md 3](persistence.md) | lint (`disallowed-methods` of the family lint file) | "[R-PERS-2] a family crate may write a file of its own" | enforced for every crate but the app, by a planted one (`source-rules/tests/family_boundary.rs`); in the app crate held by review | new, then touched |
| R-PERS-3 | [persistence.md 3.1](persistence.md) | type (`write_atomically` takes an `Expectation`) | "[R-PERS-3] say what you read: Expectation::ModifiedAt(..) or ::Text(..)" | enforced in `confined-files` (`atomic_write.rs:21,384`) | all |
| R-PERS-4 | [persistence.md 3.2](persistence.md) | type (the log port takes a finished line and a `Durable`), suite (crash suite) | "[R-PERS-4] build the whole line, then append once" | enforced for the act log (`confined-files/src/own_log/tests.rs`) | new |
| R-PERS-5 | [persistence.md 4](persistence.md) | review: each reader has its own test of a torn file, and no list says which one is missing | none: held by review | review | new |
| R-PERS-6 | [persistence.md 5](persistence.md) | lint (no lock guard alive across `.await`, in the service lint file); review for "never the only guard", because it is a property of a design, not of a line | "[R-PERS-6] release the lock before waiting; correctness comes from the expectation check" | enforced for service crates, which may hold no lock at all (`source-rules/tests/family_boundary.rs`) | new |
| R-PERS-7 | [persistence.md 6](persistence.md) | suite (round-trip case), lint (`from_utf8_lossy` outside the process port) | "[R-PERS-7] this text may be written back: read it as UTF-8 and fail with not-utf8" | enforced for the vault's Markdown (`document.rs` tests) | all |
| R-PERS-8 | [persistence.md 7](persistence.md) | suite | "[R-PERS-8] others can read <file>" | enforced for the logs Atlas keeps for itself and for its files in a vault (`confined-files/src/own_log/tests.rs`, `vault_sidecar.rs`) | new |
| R-PERS-9 | [persistence.md 7](persistence.md) | withdrawn | withdrawn | withdrawn: `scratch-files` was never built; the owner of each scratch file is on R-PERS-1's list | none |
| R-PERS-10 | [persistence.md 7](persistence.md) | generated-and-compared (inventory test) | "[R-PERS-10] `<path>` grows with no cap: bound it where it is written, and say the bound in its `cap`" | enforced for every log on `app-files.toml` but the four `NO_CAP` names (`source-rules/tests/app_files_inventory/line_claims.rs`) | all |

### State after a crash, and what cannot be known ([crash-table.md](crash-table.md), [state-and-recovery.md](../state-and-recovery.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-STATE-1 | [crash-table.md 2](crash-table.md) | type (the supervisor can build a request id only from a `Reservation` the counters returned), suite (I15: a ledger with its failed-attempt lines removed still refuses the attempt past Q20) | "[R-STATE-1] this step has no reservation: call counters.reserve(step) and use the id it returns" | planned, S22 | new |
| R-STATE-2 | [crash-table.md 3](crash-table.md) | suite T21: a crash after each step, then the same id is asked about, and the effect port reads at most one | that of T21 | enforced (`src-tauri/src/act_crash_tests.rs`, `act-door/tests/door/log.rs`); a receipt a run acknowledges comes with S22 | new |
| R-STATE-3 | [crash-table.md 3](crash-table.md) | type (`Reservation` is not rebuilt from a ledger line; only `counters.reserve` makes one, and it returns only a new id), suite (the scripted run) | "[R-STATE-3] a reserved id is asked about, never sent again: read its receipt" | planned, S22 | new |
| R-STATE-4 | [crash-table.md 4](crash-table.md) | type (the line constructor takes the id), suite (a ledger with another id's "started" line resumes nothing) | "[R-STATE-4] this ledger line has no installation id: build it with Line::new" | planned, S22 | new |
| R-STATE-5 | [crash-table.md 4](crash-table.md) | suite (one case per row of section 4) | "[R-STATE-5] the fold shows less than the counters: pause the run, do not continue" | planned, S22 | new |
| R-STATE-6 | [state-and-recovery.md 4](../state-and-recovery.md) | type (a listing is a `Result`, and `Listed` has no default), suite: a source's stand-in with no implementation for the platform, asked for every fact it feeds | "[R-STATE-6] source `session-list` has no implementation here and answered an empty list: answer `Unknown(NoSource)`" | enforced for the process list (`machine-calls/tests/one_table_for_both_sources.rs`, `agents-at-work/src/agent_processes.rs`) | new |

### The page joint ([page-joint.md](page-joint.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-PAGE-1 | [page-joint.md 3](page-joint.md) | that of T2, on the page's side | that of T2 | enforced (`page-bridges.contract.test.ts`); the bridges older than the client are its list | new, then touched |
| R-PAGE-2 | [page-joint.md 3](page-joint.md) | generated-and-compared; ratchet | that of R2; for a generated file that differs, that of T5 | ratcheted: `tests/contract/architecture/wire-types.json` (`page-bridges.contract.test.ts`) | new, then touched |
| R-PAGE-3 | [page-joint.md 3](page-joint.md) | withdrawn | withdrawn | withdrawn: the generated types already refuse a wrong fake when the page compiles | none |
| R-PAGE-4 | [page-joint.md 4](page-joint.md) | type; the client's suite | "[R-PAGE-4] a rejection is a reply" | enforced (`src/shared/lib/atlas-client/call.test.ts`) | new |
| R-PAGE-5 | [page-joint.md 4](page-joint.md) | review: the bridges older than the client still make failures of their own, and a list of them would hold code that goes with S17 and S23 | none: held by review | review | new, then touched |
| R-PAGE-6 | [page-joint.md 5](page-joint.md) | generated-and-compared | "[R-PAGE-6] code `<code>` has no sentence in `<locale>`: add `failures.<code>` to messages/<locale>/failures.json" | enforced for the keys (`coded-failure-sentences.contract.test.ts`); the placeholders planned, the first failure whose sentence needs a value | new, then touched |
| R-PAGE-7 | [page-joint.md 5](page-joint.md) | withdrawn | withdrawn | withdrawn: no screen reads the class of a failure, so there is nothing to gather in one place | none |
| R-PAGE-8 | [page-joint.md 5](page-joint.md) | review: a second call after a failure is written like any other call | none: held by review | review | new |
| R-PAGE-9 | [page-joint.md 6](page-joint.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PAGE-10 | [page-joint.md 6](page-joint.md) | generated-and-compared | that of R-SER-4 | enforced for what an operation answers, by R-SER-4 and R-SER-5 | new |
| R-PAGE-11 | [page-joint.md 6](page-joint.md) | review: no lint can tell arithmetic that formats from arithmetic that decides | none: held by review | review | new, then touched |
| R-PAGE-12 | [page-joint.md 7](page-joint.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PAGE-13 | [page-joint.md 7](page-joint.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PAGE-14 | [page-joint.md 7](page-joint.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PAGE-15 | [page-joint.md 7](page-joint.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PAGE-16 | [page-joint.md 9](page-joint.md) | suite | "[R-PAGE-16] two presses of one offer are one call" | enforced (`src/shared/lib/atlas-client/act.test.tsx`) | new |
| R-PAGE-17 | [page-joint.md 9](page-joint.md) | suite | "[R-PAGE-17] `<act>`'s example offer does not render: an offer has one shape (acts.md 4)" | planned, S17a | new |
| R-PAGE-18 | [page-joint.md 9](page-joint.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PAGE-19 | [page-joint.md 9](page-joint.md) | type; suite | "[R-PAGE-19] a press whose answer was lost is unknown" | enforced (`src/shared/lib/atlas-client/act.test.tsx`) | new |
| R-PAGE-20 | [page-joint.md 9](page-joint.md) | architecture test | "[R-PAGE-20] a reload lost the open conversation: ask Rust with `agent_conversations`" | enforced (`src/features/acp-session/model/held/left-behind.test.ts`) | new |
| R-PAGE-21 | [page-joint.md 8](page-joint.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PAGE-22 | [page-joint.md 10](page-joint.md) | suite; ratchet | "[R-PAGE-22] `Channel` is taken outside the client in `<file>`: declare a stream and read it with `openStream`" | enforced (`open-stream.test.ts`, `page-bridges.contract.test.ts`); the channels older than the client are its list | new |

### The joint map ([joints.md](joints.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-JOINT-1 | [joints.md 1](joints.md) | the package check fails a joint of README's part list with no row in joints.md; an architecture test when the joints table gains its full rows | "[R-JOINT-1] a new joint has no row: add it to detail/joints.md with its status" | enforced (the package check, `pnpm architecture:check`) | new |
| R-JOINT-2 | [joints.md 1](joints.md) | review: whether evidence supports the joint itself or only one side is a reading of the evidence | none: held by review | review | new |
| R-JOINT-3 | [joints.md 2](joints.md) | review: a second decider is a property of a design, not of a line; the door's suite holds the case of an act | none: held by review | review | new |

### Facts ([facts.md](../facts.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-FACT-1 | [facts.md 2.1](../facts.md) | suite: a counting process source; one board ask causes exactly one listing (Q3) | "[R-FACT-1] one board ask caused 3 process listings: read through the process lane, which hands one full read to every owner" | enforced for the board (`machine-facts/src/process_table/tests.rs`, `work-screen/src/work_status/operations/one_at_a_time_tests.rs`) | new |
| R-FACT-2 | [facts.md 2.2](../facts.md) | type (the lane holds one read in flight); suite with a slow scripted source (Q26) | "[R-FACT-2] lane `git` queued a second read behind a slow one: skip the due read and count it" | enforced (`actor-kit/src/lane/tests.rs`) | new |
| R-FACT-3 | [facts.md 2.2](../facts.md) | suite: a scripted source that hangs, then one that fails | "[R-FACT-3] lane `session-list` handed a value after its deadline: count a miss, rest longer, and let its age decide" | enforced (`actor-kit/src/lane/tests.rs`) | new |
| R-FACT-4 | [facts.md 2.2](../facts.md) | withdrawn | withdrawn | withdrawn: with S07, which was refused; it comes back if that slice is opened again | none |
| R-FACT-5 | [facts.md 2.3](../facts.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-FACT-6 | [facts.md 2.3](../facts.md) | suite with counting sources: no read after the run ends | "[R-FACT-6] source `session-files` was read after run `r1` was paused: drop the run's lease with its end" | planned, S22 | new |
| R-FACT-7 | [facts.md 2.3](../facts.md) | suite: with the switch off, no holder's lease reads the source, and its facts are `Unknown(SwitchedOff)` | "[R-FACT-7] source `session-list` was read with its switch off: a switch wins over every lease" | enforced for the five switches (`work-screen/src/work_status/operations/one_at_a_time_tests.rs`, `machine-facts/src/owner/tests.rs`); no lease exists | new |
| R-FACT-8 | [facts.md 2.3](../facts.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-FACT-9 | [facts.md 2.4](../facts.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-FACT-10 | [facts.md 2.4](../facts.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-FACT-11 | [facts.md 2.5](../facts.md) | withdrawn | withdrawn | withdrawn: with S07, which was refused; it comes back if that slice is opened again | none |

### Events ([events.md](../events.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-EVT-1 | [events.md 3](../events.md) | suite: no room for more lines during an exit; a teller that went away | "[R-EVT-1] the end of a program came before its lines: whoever tells it waits for room" | enforced for the program of a conversation (`turn-engine/src/actor/tests.rs`, `turn-engine/src/actor/tests/nobody_waits.rs`) | new |
| R-EVT-2 | [events.md 3](../events.md) | type (the lane's result has no empty-list form for a failure); suite | "[R-EVT-2] a list that did not come took session 41 away" | enforced for the session lists (`session-reading/src/agent_sessions/held_list/tests.rs`) | new |
| R-EVT-3 | [events.md 4](../events.md) | withdrawn | withdrawn | withdrawn: S09 landed as a held word for each source, and nothing folds observations; the first owner that folds them brings it back | none |
| R-EVT-4 | [events.md 4](../events.md) | withdrawn | withdrawn | withdrawn: S09 landed as a held word for each source, and nothing folds observations; the first owner that folds them brings it back | none |
| R-EVT-5 | [events.md 4](../events.md) | withdrawn | withdrawn | withdrawn: no lane has an inbox; it answers `Known` with a reason | none |
| R-EVT-6 | [events.md 5](../events.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-EVT-7 | [events.md 6](../events.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-EVT-8 | [events.md 6](../events.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-EVT-9 | [events.md 7](../events.md) | suite: a send whose write passes its deadline mid-line | "[R-EVT-9] a send cut mid-line was answered `failed`: a line being written is `Unsettled`" | planned, S17 | new |
| R-EVT-10 | [events.md 8](../events.md) | review: the module that reads the log is private to `act-door`, so another reader would open the file by its path, which looks like any other path | none: held by review | review | new |

### Processes ([processes.md](../processes.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-PROC-1 | [processes.md 3](../processes.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R-PROC-2 | [processes.md 3.1](../processes.md) | unit test with a failing actor (concurrency.md 4) | "[R-PROC-2] actor `machine-facts` was restarted a fourth time in 60 s: mark it failed for good" | planned, S22 (no actor before it is restarted) | new |
| R-PROC-3 | [processes.md 3.1](../processes.md) | that of I11's inventory test | that of I11 | planned, S22, with R-PROC-2 | new |
| R-PROC-4 | [processes.md 4](../processes.md) | engine suite: a real child that never reads and a writer stuck on a full pipe, gone within Q22 (joints.md, J6) | "[R-PROC-4] an end waited for a line at a full pipe: signal by process key" | enforced (`turn-engine/src/actor/tests/taken_back.rs`, `turn-engine/src/actor/tests/lost_answers.rs`; a real program that never reads: `acp/session/tests.rs`) | new |
| R-PROC-5 | [processes.md 6.3](../processes.md) | suite: the keeper's wire killed at every moment (joints.md, J10) | "[R-PROC-5] line 41 was folded twice after a restart: skip every line at or below the checkpoint's `upto`" | planned, S20 | new |
| R-PROC-6 | [processes.md 6.3](../processes.md) | suite with a scripted agent and a stopped app side | "[R-PROC-6] the keeper dropped a line at its cap: stop reading the agent instead" | planned, S20 | new |
| R-PROC-7 | [processes.md 6.4](../processes.md) | suite: a line per live hosted agent with no proving socket gives no live row | "[R-PROC-7] agent `a1` is drawn alive from its line alone: run the proof, and probe the process key if it fails" | planned, S21 | new |
| R-PROC-8 | [processes.md 6.4](../processes.md) | type (the signal takes a `ProcessKey` from a proven socket or a lock holder); suite | "[R-PROC-8] a process id read from a file was signalled: ask whether it exists, and signal only a process the kernel names" | planned, S21 | new |
| R-PROC-9 | [processes.md 6.5](../processes.md) | suite: a restart with the mandate removed, then with it changed, then after a narrowing | "[R-PROC-9] a redelivered request was judged under a wider mandate than the last narrowed: judge it under the mandate as last narrowed and today's settings" | planned, S20 | new |
| R-PROC-10 | [processes.md 6.5](../processes.md) | suite: a crash between the checkpoint and the prompt | "[R-PROC-10] a prompt was sent again after a restart: it is `Unsettled` until the agent or the person closes it" | planned, S21 | new |
| R-PROC-11 | [processes.md 6.6](../processes.md) | type (the keeper's start takes `Logged`); suite | "[R-PROC-11] a keeper was started outside `agent_start`: start it inside the act, after its log line" | planned, S21 | new |
| R-PROC-12 | [processes.md 6.6](../processes.md) | suite: the committed frame of every message of every released wire number is read by this build | "[R-PROC-12] wire 2's committed frame `line` no longer decodes: the app reads every released number" | planned, S20 | new |

### The turn engine ([turn-engine.md](../turn-engine.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-TURN-1 | [turn-engine.md 2.1](../turn-engine.md) | type (the state is private to the actor); suite: a late attachment | "[R-TURN-1] 7 from 3: only a published change may change the state" | enforced (the state is private to `turn-engine/src/actor.rs`; `turn-engine/src/conversation/tests/folding.rs`) | new |
| R-TURN-2 | [turn-engine.md 2.1](../turn-engine.md) | suite: a planted panic in the actor (Q11) | "[R-TURN-2] a conversation outlived its task: let it go and end its agent" | enforced (`src-tauri/crates/agent-hosting/src/acp/conversations/tests.rs`) | new |
| R-TURN-3 | [turn-engine.md 2.2](../turn-engine.md) | architecture test: no operation takes a raw line for an agent | "[R-TURN-3] operation `acp_send` passes a line from its caller to an agent: send an act, and let the engine compose the line" | planned, S18 | new |
| R-TURN-4 | [turn-engine.md 2.3](../turn-engine.md) | type (a `Mandate` has no setter but `narrow`; a proof holds the mandate it was judged under); verify refuses a `JudgedAllow` of an older revision; suite with a restart and a switch mid-turn | "[R-TURN-4] the mandate of an open turn grew: it may narrow, never widen" | enforced for a turn (`turn-judge/tests/turn_judge/turns.rs`, `turn-engine/src/actor/tests/taken_back.rs`); across a restart planned, S20 | new |
| R-TURN-5 | [turn-engine.md 2.3](../turn-engine.md) | dependency check: what `turn-judge` depends on is a list | "[R-TURN-5] `turn-judge` depends on `machine-calls`: read the fact before the call and pass it in `JudgeFacts`" | enforced (`source-rules/tests/family_boundary.rs`) | new |
| R-TURN-6 | [turn-engine.md 2.3](../turn-engine.md) | architecture test: only `turn-judge` reads a `Mandate`'s rules; type: only its `Allow` makes a `JudgedAllow`; S16's suite: a turn-socket `request_answer` is refused | "[R-TURN-6] `<arguments>`: a road decides for itself: ask the judge" | enforced (`turn-judge/tests/turn_judge/roads.rs`, `act-door/tests/door/proof.rs`); the turn socket's `request_answer`: S17a | new |
| R-TURN-7 | [turn-engine.md 2.3](../turn-engine.md) | table test: each rule that allows on a known value, run on unknown | "[R-TURN-7] rule `vault-write` allowed with undo unknown: an unknown fact answers `AskPerson`" | enforced (`turn-judge/tests/turn_judge/rules.rs`) | new |
| R-TURN-8 | [turn-engine.md 2.3](../turn-engine.md) | table test | "[R-TURN-8] a mandate chose a lasting allow: only the person chooses one" | enforced (`turn-judge/tests/turn_judge/rules.rs`) | new |
| R-TURN-9 | [turn-engine.md 2.4](../turn-engine.md) | engine suite: a card stays open across a page reload and is answered once from either screen | "[R-TURN-9] a card was answered twice: the first answer stands" | enforced (`turn-engine/src/conversation/tests/questions.rs`; across a reload: `src/features/acp-session/model/held/left-behind.test.ts`) | new |
| R-TURN-10 | [turn-engine.md 2.5](../turn-engine.md) | suite: a restart under a turn with an open request | "[R-TURN-10] request `r7` ran again after a restart: answer it interrupted" | planned, S21 | new |
| R-TURN-11 | [turn-engine.md 2.3.1](../turn-engine.md) | suite: one case per row of 2.3.1's table, each narrowing first | "[R-TURN-11] the next write went by the wider mandate: narrow the open turn" | enforced for a live turn (`turn-engine/src/actor/tests/taken_back.rs`); planned, S20 (reattach), S22 (resume) | new |
| R-TURN-12 | [turn-engine.md 2.3.1](../turn-engine.md) | suite: a crash injected after the switch and before the stored mandate's write | "[R-TURN-12] a narrowing took effect before the stored mandate held it: write the mandate and the checkpoint's hash first" | planned, S20 | new |
| R-TURN-14 | [turn-engine.md 2.3.2](../turn-engine.md) | suite: one case per row of 2.3.2's table, each with a live holder of every kind it names | "[R-TURN-14] an open turn still writes without asking: tell every live conversation" | enforced for Ask before every write in every open turn (`src-tauri/crates/agent-hosting/src/acp/conversations/tests.rs`); planned, S17 (places, End, connectors), S22 (bots) | new |
| R-TURN-15 | [turn-engine.md 2.3.2](../turn-engine.md) | type: a writer of a removable file takes a `Listed` proof the unlisting act withdraws first; suite: unlist during a turn, then the turn writes | "[R-TURN-15] the line of hosted agent `a1` was written after its folder was unlisted: write nothing for a removed place" | planned, S17 | new |
| R-TURN-13 | [turn-engine.md 2.3.1](../turn-engine.md) | type: the answer line's writer takes the `JudgedAllow` and the mandate's current revision; suite: narrow between verify and do | "[R-TURN-13] an answer judged under a wider mandate was written: have it judged again" | enforced (`turn-engine/src/actor/tests/taken_back.rs`) | new |
| R-TURN-16 | [turn-engine.md 2.2](../turn-engine.md) | suite: every script said twice and the 53 recordings attached at each place; `stands_on` of `agent-talk` is empty | "[R-TURN-16] a word said twice changed a row: say what is so now, by its name" | enforced for `Talk` (`src-tauri/crates/turn-engine/src/talk/tests.rs`); the protocol's conversations: planned, S51 | new |
| R-TURN-17 | [turn-engine.md 2.2](../turn-engine.md) | type (`LastWords`, `RunsOn`); suite: each script with one hook removed | "[R-TURN-17] a lost hook gave `finished`: show that it was not heard" | enforced (`src-tauri/crates/terminal-host/src/talk/runner/tests.rs`) | new |
| R-TURN-18 | [turn-engine.md 2.2](../turn-engine.md) | type (the order takes `Noted`); suite: a full disk | "[R-TURN-18] a leave left before its line was on the disk: write the line first" | enforced (`src-tauri/src/compositions/task_asks/operations/task_ask_answer_tests.rs`) | new |

### Bots ([bot.md](../bot.md))

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R-BOT-1 | [bot.md 2.1](../bot.md) | dependency check: `run-plan` is a rule crate, and the supervisor holds no `Outbound` port | "[R-BOT-1] the supervisor calls a model: the planner proposes, the supervisor checks" | planned, S22 | new |
| R-BOT-2 | [bot.md 2.1](../bot.md) | the authority table: the planner's caller kind has no act cell | that of T7 | planned, S22 | new |
| R-BOT-3 | [bot.md 2.2](../bot.md) | type (a closed enum in `run-plan`); table test of `fires` | "[R-BOT-3] trigger `every-minute` starts its own timer: a trigger is a topic and a condition" | planned, S22 | new |
| R-BOT-4 | [bot.md 2.2](../bot.md) | suite: a scripted job due with no lease gives zero source reads, zero task agents, one history line and one card; after a lease opens, one start | "[R-BOT-4] a time-triggered run read `session-files` with no lease: record the due start and wait for a lease" | planned, S22 | new |
| R-BOT-5 | [bot.md 2.2](../bot.md) | suite: one byte changed in a named playbook refuses the run; a bot withdrawn mid-run reserves no further step | "[R-BOT-5] run `nightly` reserved a step under a changed or withdrawn allowance: a changed file has no allowance until the person gives one" | planned, S22 | new |
| R-BOT-6 | [bot.md 2.2](../bot.md) | suite on the fleet fixture (Q20, Q21) | "[R-BOT-6] an attempt started while the computer was overloaded: admit it first, and let the task wait" | planned, S22 | new |
| R-BOT-7 | [bot.md 2.2](../bot.md) | suite: a scripted planner asking for a second attempt while one lives | "[R-BOT-7] attempt 3 of task 2 started while attempt 2 lived: end it and wait for its exit proof first" | planned, S22 | new |
| R-BOT-8 | [bot.md 2.2](../bot.md) | suite: a crash before and after the line; a second report is refused | "[R-BOT-8] `report` answered received before its ledger line was on disk: append the line, then answer" | planned, S22 | new |
| R-BOT-9 | [bot.md 2.2](../bot.md) | suite: the scripted run counts zero model calls (Q20) | "[R-BOT-9] the planner was prompted with an empty report queue: wake it only when the queue changes" | planned, S22 | new |
| R-BOT-10 | [bot.md 2.2](../bot.md) | suite: a run ends with one dirty and one merged worktree | "[R-BOT-10] run `r1` removed worktree `wt_7f3a` with unmerged work: leave it and list it" | planned, S22 | new |
| R-BOT-11 | [bot.md 2.3](../bot.md) | suite: one case per condition (Q42) | "[R-BOT-11] an attempt resumed with no exit proof of the old agent: ask the person" | planned, S22 | new |
| R-BOT-12 | [bot.md 2.4](../bot.md) | the authority table: no caller kind but the person has the act that closes it | that of T7 | planned, S22 | new |
| R-BOT-13 | [bot.md 2.5](../bot.md) | table test of `allow` | "[R-BOT-13] playbook `triage` widened a ceiling: take the smaller of the two" | planned, S23 | new |

---

## 7. The package's own ids

These keep their ids and are cited as such. They are rows in the same form, so a check of an
invariant, a test or a ratchet is held to the same states and messages as any rule.

### Invariants ([README.md](../README.md), section 2)

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| I1 | [README.md 2](../README.md) | lint: the source's read functions are refused outside the owner's module; ratchet R4 | that of R4 | enforced for the process list and load, which share one source: only `machine-facts` and the listed verifiers name it (R4), only `machine-calls` implements its ports (R-TEST-4), and only `agents_at_work::running` starts the owner | new, then touched |
| I2 | [README.md 2](../README.md) | type: `perform` takes proofs only the door makes (I5, I6), and a Git command that changes a repository starts only with a `&Turn` (`hardened-git/src/purpose.rs`), which one table with a test tells from a question | "[I2] `git/x.rs` names `MayChange`: take `&act_door::Turn` instead" (`source-rules/tests/structure_rules/turns.rs`), or it does not compile | enforced | all |
| I3 | [README.md 2](../README.md) | type: `Caller` has no public constructor and no `Deserialize`, and only three mints, one per transport, make one; a compile-fail case; a test of the source refuses an input with a caller field | "[I3] input `NoteAddInput` has a field `caller`: the transport says who is calling" | enforced (`atlas-contract/src/wrong_additions.rs`; `source-rules/tests/structure_rules.rs`) | all |
| I4 | [README.md 2](../README.md) | property tests over random readings: only a listing that came ends a program | "[I4] only a program that ended is told as ended" | enforced for the roll of agents (`agents-at-work/src/agent_roll/tests.rs`); for a session that is missing from a list, by R-EVT-2 | new |
| I5 | [README.md 2](../README.md) | type: `perform` takes `Cleared`, which only the door makes after its second look and which cannot be stored; suite: a target that changed is left alone | "[I5] a target that changed was changed all the same: look again after its line"; the compile-fail case's name | enforced for what an act names (`atlas-contract/src/wrong_acts.rs`, `act-door/tests/door/changes.rs`), a server it stops included (`computer-load/src/dev_server_stop/tests.rs`) | new |
| I6 | [README.md 2](../README.md) | type: `perform` takes `Cleared`, which the door makes after the line's flush; only an act that declares `REMOVES_REMADE` (clearing build output; a structure rule lists it) is handed the form whose line follows, and only for want of space; planned: only the acts that take something away (`TAKES_AWAY_ONLY`: the stops and the narrowing revocations, record D7) are handed the unrecorded form, and only the four take-away ports accept it; a file port that accepts it does not compile | "[I6] a change was made without its line: write it first"; the compile-fail case's name | enforced: `Cleared` is made only after the flush (`act-door/tests/door/log.rs`, `full_disk.rs`); planned, S17 (the unrecorded form) | new |
| I7 | [README.md 2](../README.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| I8 | [README.md 2](../README.md) | one judge function; ratchet R6 to zero; the engine's suite refuses a request outside the mandate with no page running | "[I8] a request outside the mandate went without the person" | enforced for a conversation the app holds (`turn-judge/tests/turn_judge/roads.rs`, `src-tauri/crates/agent-hosting/src/acp/conversations/tests.rs`); planned for the page's own rules: S18 | new, then touched |
| I9 | [README.md 2](../README.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| I10 | [README.md 2](../README.md) | suites: a reader that never returns holds two threads for its subject, and a Git that hangs in every read of one fetch costs one deadline; the service lint file refuses unbounded channels, thread spawns, blocking in place and waiting on a program with no deadline; ratchet R8 | "[I10] one deadline covers the whole read, not <time>"; that of R-LINT-5, and of R8 | enforced for every fetch and its Git reads (`act-door/src/catalogue/tests.rs`, `worktree-files/src/activity/tests.rs`); the lint file (`source-rules/tests/family_boundary.rs`) and R8 for the rest | new, then touched |
| I11 | [README.md 2](../README.md) | inventory test over every file the app process can write under app data | that of R-PERS-1 | enforced: the inventory (`source-rules/tests/app_files_inventory.rs`); that a start with empty app data gives the same facts is held by review | all |
| I12 | [README.md 2](../README.md) | dependency check on the keeper's closure; its message list is a committed file with no domain word | "[I12] the keeper's closure includes `turn-engine`: a keeper holds handles, never rules" | planned, S20 | new |
| I13 | [README.md 2](../README.md) | architecture test: `family_boundary.rs` | the existing check's own message (`family_boundary.rs` names the edge) | enforced (`family_boundary.rs`) | all |
| I14 | [README.md 2](../README.md) | generated-and-compared: the authority table by caller kind, and the table of every act generated from it (T7) | that of T7 | planned, S17a | new |
| I15 | [README.md 2](../README.md) | suite: a scripted planner asking for one attempt too many is refused, with no model; a ledger with its failed-attempt lines removed still refuses the fourth attempt | "[I15] the scripted planner's attempt past Q20 was admitted: the supervisor checks the limit from the counters" | planned, S22 | new |
| I16 | [README.md 2](../README.md) | type: the only inbox constructor takes an overflow rule; a property test drops each single observation from each script | "[I16] a lost line counts as sent: say that it is unknown" | enforced for a conversation (`turn-engine/src/actor/tests/lost_answers.rs`); the property test waits for the first owner that folds observations | new |
| I17 | [README.md 2](../README.md); for tests: [testing.md 5](testing.md) (R-TEST-6); the lint file: [conventions.md 5.2](conventions.md) (R-LINT-5) | lint: reading the time outside one module is refused; resolver tests own both clocks | that of R-LINT-5 (its clock-read line) | enforced for service crates by the clock lines of R-LINT-5; elsewhere held by review | new, then touched |

### Concurrency rules ([concurrency.md](../concurrency.md), section 2.1)

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| C1 | [concurrency.md 2.1](../concurrency.md) | the service lint file refuses a static lock; ratchet R8 | that of R-LINT-5 (its static-lock line), and of R8 | enforced: service crates by the lock lines of R-LINT-5, the app crate by R8 | new |
| C2 | [concurrency.md 2.1](../concurrency.md) | type: the inbox constructor takes the rule | "[C2] a queue grew past its bound: whoever fills it waits" | enforced (`actor-kit/src/mailbox/tests.rs`, `source-rules/tests/family_boundary.rs`; the app crate: R8) | new |
| C3 | [concurrency.md 2.1](../concurrency.md) | review: an await on another actor's answer has the shape of any other await | none: held by review | review | new |
| C4 | [concurrency.md 2.1](../concurrency.md) | the door's suite: a fetch reads off the thread that asked; the service lint file refuses `std::thread::spawn` and blocking in place; ratchet R8 | "[C4] the asker read the disk itself"; that of R-LINT-5, and of R8 | enforced for every fetch (`act-door/src/catalogue/tests.rs`); the lint file for service crates (`source-rules/tests/family_boundary.rs`) | new, then touched |
| C5 | [concurrency.md 2.1](../concurrency.md) | type (`Fetch` has no default `DEADLINE`); the door's suite with a reader that never returns; the service lint file refuses waiting on a program with no deadline (I10) | "[C5] an asker was left waiting"; that of R-LINT-5 | enforced for every fetch (`act-door/src/catalogue/tests.rs`); the lint file for service crates (`source-rules/tests/family_boundary.rs`) | new, then touched |
| C6 | [concurrency.md 2.1](../concurrency.md) | suite: the door suite drops the caller's task after the log line and the act still reaches its record step | "[C6] a press ends with its caller: run it on a thread of the door's own" | enforced for an act (`act-door/tests/door/changes.rs`) and for a conversation with its turn (`turn-engine/src/actor/tests/nobody_waits.rs`); planned for attempts, S22 | new |

### Architecture tests ([ai-extension.md](../ai-extension.md), section 6; [quality-and-budgets.md](../quality-and-budgets.md), section 6)

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| T1 | [ai-extension.md 6](../ai-extension.md) | architecture test | "[T1] `listening_ports.rs` is not registered: add `query listening_ports::ListeningPorts;` to `operations.rs`" | enforced (`source-rules/tests/structure_rules.rs`); `transports/page/tests.rs` compares the built catalogue with the page's types | all |
| T2 | [ai-extension.md 6](../ai-extension.md) | architecture test (Rust); generator test (the page) | "[T2] `\"listening_ports\"` is typed by hand in `x.rs`: use `ListeningPorts::NAME`" | enforced for shipped code (`source-rules/tests/structure_rules.rs`; the page: `page-bridges.contract.test.ts`); a test may type a name, and answers one only through the typed fakes (the same file) | all |
| T3 | [ai-extension.md 6](../ai-extension.md) | architecture test | "[T3] split it: one operation, one file" | enforced (`source-rules/tests/structure_rules.rs`) | all |
| T4 | [ai-extension.md 6](../ai-extension.md) | generator test | "[T4] <the two files that share the name, or the summary's length>" | enforced (`source-rules/tests/structure_rules.rs`) | all |
| T5 | [ai-extension.md 6](../ai-extension.md) | generated-and-compared | "[T5] <the command that rewrites the generated files>" | enforced (`operations/generated_types_tests.rs` of each domain, `atlas-contract/tests/generated_types.rs`) | all |
| T6 | [ai-extension.md 6](../ai-extension.md) | architecture test: every type an operation reads, nested ones too | "[T6] `ListeningPortsInput` takes a field it does not know: add `deny_unknown_fields`" | enforced (`source-rules/tests/structure_rules.rs`) | all |
| T7 | [ai-extension.md 6](../ai-extension.md) | generated-and-compared | "[T7] <the row to add, ready to paste>" | planned, S17a | all |
| T8 | [ai-extension.md 6](../ai-extension.md) | architecture test | "[T8] `listening_ports` reads a port, so it can wait: make it a `Fetch`, which has a deadline" | enforced (`source-rules/tests/structure_rules/operations.rs`, `feature_folders.rs`) | all |
| T9 | [ai-extension.md 6](../ai-extension.md) | suite over each act's examples | "[T9] make it two calls: the caller must see the offer" | planned, S17a | all |
| T10 | [ai-extension.md 6](../ai-extension.md) | architecture test | "[T10] <the slug and the file to add it to>" | planned, S17a | all |
| T11 | [ai-extension.md 6](../ai-extension.md) | suite | "[T11] <the part and the case>" | enforced (`agent-programs/tests/every_program.rs`) | all |
| T12 | [ai-extension.md 6](../ai-extension.md) | suite | "[T12] <the row and the golden>" | planned, S23 | all |
| T13 | [ai-extension.md 6](../ai-extension.md) | architecture test; a ratchet until it reaches zero | "[T13] x.rs:7 names `claude`: ask the `Adapter`, and write it in the program's file of `agent-programs`" | enforced for `agent-protocol`, `turn-engine` and `turn-judge` (`agent-programs/tests/no_name_outside.rs`); ratcheted for the app crate and the page, there too | new, then touched |
| T14 | [ai-extension.md 6](../ai-extension.md) | suite (`playbook:check`) | "[T14] <the name and the nearest three real names>" | planned, S23 | all |
| T15 | [ai-extension.md 6](../ai-extension.md) | suite | "[T15] <the extra file>" | enforced for `pnpm operation:new` (`scripts/catalogue/operation-new.test.mjs`); each later scaffold brings its own case | all |
| T16 | [ai-extension.md 6](../ai-extension.md) | architecture test | "[T16] declare it as an operation: `pnpm operation:new`"; for one in `app_shell/`, "[T16] … is a new shell command", and one whose signature takes neither the window nor the app joins no list | enforced (`source-rules/tests/structure_rules.rs`; `architecture-check.mjs`, against the merge base) | all |
| T17 | [quality-and-budgets.md 6](../quality-and-budgets.md) | architecture test | "[T17] a transport calls `dispatch`: put the logic in an operation" | enforced (`source-rules/tests/structure_rules.rs`) | all |
| T18 | [quality-and-budgets.md 6](../quality-and-budgets.md) | architecture test | "[T18] pass what you need in as a port" | enforced (`source-rules/tests/structure_rules.rs`) | all |
| T19 | [quality-and-budgets.md 6](../quality-and-budgets.md) | architecture test | "[T19] make it private, or export it from lib.rs" | enforced (`source-rules/tests/structure_rules/service_crates.rs`) | new |
| T20 | [quality-and-budgets.md 6](../quality-and-budgets.md) | architecture test | "[T20] `lamp` is a module of the app crate beside its named places: a new domain starts as a crate: `pnpm operation:new -- --domain=<new>`" | enforced (`source-rules/tests/structure_rules.rs`) | all |
| T21 | [ai-extension.md 6](../ai-extension.md) | suite: Atlas is ended at each operation on its act log, for every act the app registers | "[T21] an act without a scene: say in `SCENES` what it can change in a test" | enforced (`src-tauri/src/act_crash_tests.rs`); an end in the middle of an effect, and `settled`, come with the act that needs them | all |
| T22 | [quality-and-budgets.md 6](../quality-and-budgets.md) | suite (the older-build suite) | "[T22] `<path>` is a <kind>: a newer file is kept as it is; see persistence.md 2.1" | enforced (`source-rules/tests/app_files_inventory/newer_cases.rs`); the two files that wait for S16 are its `NO_CASE_YET` | all |
| T23 | [quality-and-budgets.md 6](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: merged into R11, which refuses the one edge a cycle would need | withdrawn |
| T24 | [quality-and-budgets.md 6](../quality-and-budgets.md) | architecture test | "[T24] `src/app_shell/app_log.rs` names `git_review`: the root of the app alone names a crate cut from it" | enforced for every crate whose manifest says `kind = "area"`, for `reqwest` outside `model-calls`, and for what a crate takes of `model-calls` and `granted-vault` (`source-rules/tests/structure_rules/front_doors.rs`) | all |
| T25 | [quality-and-budgets.md 6](../quality-and-budgets.md) | architecture test | "[T25] nothing in `src/` names the crate `desk-lamp`: take it out of `src-tauri/Cargo.toml`, then run `pnpm notice:build`" | enforced (`source-rules/tests/structure_rules/linked_crates.rs`) | all |
| T26 | [quality-and-budgets.md 6](../quality-and-budgets.md) | package check, against the merge base | "[T26] `git-review` has 30,412 lines with its tests, over 30000, and takes no new file" | enforced (`scripts/docs/architecture-check.mjs`) | all |

### Ratchets ([quality-and-budgets.md](../quality-and-budgets.md), section 4)

| Id | Owner statement | Mechanism | Failure message | State | Binds |
|---|---|---|---|---|---|
| R1 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a committed list of names) | a new one: that of T16. "[R1] command names answered by the old handler list instead of the catalogue fell: take them off `src-tauri/shrinking-lists.toml`" | ratcheted: `commands` of `src-tauri/shrinking-lists.toml` (`source-rules/tests/structure_rules.rs`); a line that joins it is refused by the package check, but for a command that takes a repository's turn ([acts.md 4.1](../acts.md)) | all |
| R2 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a committed list of names) | "[R2] types written by hand of what crosses to Rust rose, `NoteRow`: declare what crosses in Rust as an operation (`pnpm operation:new`), whose types are generated" | ratcheted: `tests/contract/architecture/wire-types.json` (`page-bridges.contract.test.ts`) | all |
| R3 | [quality-and-budgets.md 4](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: with S08, which was refused; it comes back if that slice is opened again | none |
| R4 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a committed list of names) | "[R4] files that run a process listing, `git status` or a session-file read outside their fact owner: <listed> listed, <now> now: `<kind>: <module>` is new: ask the module that reads it already" | ratcheted: `unowned_reads` of `src-tauri/shrinking-lists.toml` (`source-rules/tests/structure_rules.rs`) | all |
| R5 | [quality-and-budgets.md 4](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: a change with no way back passes the door by its types (I5, I6), and every other takes a turn (I2) | none |
| R6 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a contract test that counts) | "[R6] page files that decide a permission rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S18; counted when the list is committed | all |
| R7 | [quality-and-budgets.md 4](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: S09 landed without the resolver that would have made one place of the three | none |
| R8 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a contract test that counts) | "[R8] `in_place` calls; thread spawns; static locks; unbounded channels rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | enforced (`source-rules/tests/structure_rules/waits.rs`), as a list of names; `in_place` is held by R1 | all |
| R9 | [quality-and-budgets.md 4](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: a count of long files asks for splits by length; R-SIZE-1 is held by review | none |
| R10 | [quality-and-budgets.md 4](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: the app's own logs of acts became one, that of the door; the two in a vault are public contracts and stay | none |
| R11 | [quality-and-budgets.md 4](../quality-and-budgets.md) | architecture test | "[R11] `ontology_atlas::compositions::rooms` names `app_shell`: no place of the app crate names another: pass the value in where the root calls, or put what both need in a crate"; a module beside the places: that of T20 | enforced, with no list since the last line left (`source-rules/tests/structure_rules/app_crate.rs`) | all |
| R12 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet | "[R12] [R-NAME-15] a program's name is used outside its adapter: …" | ratcheted, as a list of files and not a number (`agent-programs/tests/no_name_outside.rs`): 26 | all |
| R13 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a contract test that counts) | "[R13] lists of model providers outside `model-providers` rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S23; from 12 | all |
| R14 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a contract test that counts) | "[R14] places that state a tool's kind rose from <committed> to <now>: fix the new one, or lower the committed number when it falls" | planned, S23; from 5 | all |
| R15 | [quality-and-budgets.md 4](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: the count held nothing by itself; the generated types refuse a wrong typed fake | none |
| R16 | [quality-and-budgets.md 4](../quality-and-budgets.md) | withdrawn | withdrawn | withdrawn: merged into R11, which counts the same modules in the same file | withdrawn |
| R17 | [quality-and-budgets.md 4](../quality-and-budgets.md) | ratchet (a committed list of names) | "[R17] area crate work-screen depends on area crate agent-hosting, an edge not on area_edges: have the root pass it in, or put what both need in a crate below" | ratcheted: `area_edges` of `src-tauri/shrinking-lists.toml` (`source-rules/tests/family_boundary.rs`); a line that joins it is refused by the package check | all |
