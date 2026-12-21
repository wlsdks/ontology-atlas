---
title: "Conventions: names, places, sizes, comments, switches and the checks an agent runs"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Conventions: names, places, sizes, comments, switches and the checks an agent runs

**In one minute.** A person or a coding agent who opens any Rust file of Atlas should be able to
guess its neighbours' names, where a new piece goes, and which check will say so if they guess
wrong. This file fixes those answers. Most of them are today's habits written down and given a
check: all 36 crates are already kebab-case, all 293 command names are snake_case, one test in 4,588
starts with `test_`, and no file is called `utils`. What is new is the grammar of an operation's
name, one closed list of verbs for acts, one way to opt out of a lint, and the rule that Atlas has
no feature flags.

Every rule has an id, a check and the sentence that check prints. The one list of all rules is
[rulebook.md](rulebook.md); this file is where these rules are argued. Words are those of
`glossary.md`. Numbers this file needs are listed at its end with provisional ids.

Marks: VERIFIED means read at commit `7cfd84fb46`; MEASURED means counted there with a read-only
command on 2026-12-21.

---

## 1. Names

### 1.1 What is true today

| Thing | Today | Evidence |
|---|---|---|
| crate names | 36 of 36 kebab-case; suffixes in use: `-format`, `-record` | MEASURED `ls src-tauri/crates` |
| command names | 293 of 293 snake_case, none one word. Most start with the domain (`git_` 39, `vault_` 28, `organization_` 22, `acp_` 22, `work_status_` 18); 21 start with `read_` and about 30 with another verb | MEASURED at `abd83933b4` over `src-tauri/src/lib.rs:389-681` (`about 30 with another verb` is not recounted) |
| event names | 7, kebab-case; one is a bare literal with no constant (`vault/watch.rs:284`) | MEASURED |
| Rust test names | sentences: `a_line_the_agent_never_reads_fails_at_its_deadline_instead_of_blocking`. 1 of 4,588 starts with `test_`; the average name is about 11 words | MEASURED |
| files named for a kind | 1 in Rust (`vault/vectors/types.rs`), 0 in TypeScript; no file carries `v2`, `new` or `old` | MEASURED `find` |
| type names ending in Manager, Service, Handler, Helper, Util, Impl | 1 (`HookHandler`) | MEASURED |
| failure codes | kebab-case, held by a contract test over every shipped Rust file under `src-tauri/src` | VERIFIED at `abd83933b4` `src-tauri/src/coded_error.rs:1-5`, its test `tests/contract/messages/coded-failure-sentences.contract.test.ts:235-238` (`mints only kebab-case codes`) |
| module files | 65 `mod.rs` files beside the `name.rs` plus `name/` form | MEASURED |
| the naming rules themselves | prose only; no check reads a file, crate, command or test name | VERIFIED `.claude/rules/architecture.md:33-40,84-93`; a search of `tests/contract`, `scripts/` and `.githooks` found none |

So the habits are good and nothing holds them. The rules below keep each habit and give it a check,
which is cheap exactly because today's code already passes.

### 1.2 The rules

| Id | Rule | Why, and what was rejected | Held by, and what it prints |
|---|---|---|---|
| **R-NAME-1** | A crate's name is kebab-case and says what it owns in the glossary's words. It never ends in `-utils`, `-common`, `-core`, `-lib`, `-shared`, `-manager` or `-service` | A kind word says nothing about ownership, so such a crate collects whatever has no home. Rejected: prefixing every crate with the product name (noise in every path); naming by layer (`services-agents`), which repeats what the manifest's `kind` already states | `family_boundary.rs`, over `cargo metadata`: "crate `x-utils` is named for a kind: name it for what it owns" |
| **R-NAME-2** | A file or folder is named for what it owns. Never a kind (`utils`, `helpers`, `common`, `misc`, `types`, `manager`) and never a label (`v2`, `new`, `old`, `tmp`, an option letter) | Kept from `architecture.md:33-40`, which is prose today. Rejected: allowing `types.rs` per module (it becomes the file every change touches); a version in a name (allowed only for a data format's own version) | architecture test over paths: "`vault/vectors/types.rs` is named for a kind: name it for what its types describe" |
| **R-NAME-3** | A module with children is `name.rs` beside `name/`. No new `mod.rs` | Twenty open tabs called `mod.rs` tell a person nothing, and a search for a module's name should find its file. Rejected: `mod.rs` everywhere (the older form); leaving both (two answers to one question) | architecture test: "new `mod.rs`: write `name.rs` beside the folder". A count that only falls for the 65 that exist |
| **R-NAME-4** | An operation's name is snake_case, at least two words, **subject first**. A query or a fetch is a noun phrase for what it returns (`listening_ports`, `git_history`); it never starts with `get_`, `read_`, `list_` or `fetch_`. An act is `<target>_<verb>` (`dev_server_end`, `worktree_remove`) | Subject first sorts a domain's operations together in the catalogue, in a diff and in an agent's tool list, and today's largest families already do it (1.1). A query's kind is known from its trait, so a verb in front adds nothing and `read_` would suggest I/O a query never does. Rejected: verb first (`end_dev_server`), which scatters one subject over the alphabet; a dotted form (`agent.ports`), which is not a Rust identifier and would change today's names | test T4 in the generator: "`get_listening_ports` starts with a verb: a query is named for what it returns, `listening_ports`" |
| **R-NAME-5** | An act's last word is one of a closed list of verbs, each with one meaning: `start`, `end` (a program or an agent); `add`, `remove` (a thing in Git or on disk); `write` (a vault file); `set`, `clear` (a setting); `grant`, `withdraw` (consent); `prompt`, `cancel`, `answer` (a turn and its requests); `pause`, `resume` (a run); `report` (a task agent's one report); `seen`, `dismiss` (Atlas's own view); `put_back` (undo of a removal) | One verb, one meaning (`architecture.md:89-93`), made checkable. An agent choosing among tools reads the verb first, so `stop`, `kill`, `end` and `terminate` for one thing is four chances to pick wrong. Rejected: free verbs with review; a verb per authority class (too coarse: `set` and `grant` differ in what the person is asked) | T4: "`dev_server_kill` ends in `kill`, which is not an act verb: use `end`, or add the verb to `ACT_VERBS` in `atlas-contract` with its one meaning" |
| **R-NAME-6** | An operation's types are named from its name: the type `ListeningPorts`, its input `ListeningPortsInput`, its failures `ListeningPortsFailure`. Its output is a domain noun (`PortRow`) | The scaffold writes them, a reader finds them without a search, and the generated TypeScript gets the same names for free. Rejected: `Request` and `Response` suffixes (they describe transport, and one operation has four transports); free naming | T4: "`ListeningPorts::NAME` is `agent_port_list`: the name is the type in snake_case, `listening_ports`" |
| **R-NAME-7** | A failure code is kebab-case and names what is wrong as `<thing>-<state>` (`agent-unknown`, `worktree-dirty`). It never contains `error`, `failed` or `invalid` alone, never names a remedy, and never reuses a door-level code | The page turns a code into a sentence and an agent reads the code first; "what is wrong" is stable while "what to do" changes with the caller. Kept from `coded_error.rs:1-4` (at `abd83933b4`). The shape of a failure is `errors.md`'s | the catalogue suite (testing.md): "`ListeningPortsFailure::Failed` has the code `failed`: say what is wrong, as `<thing>-<state>`" |
| **R-NAME-8** | A topic is an UpperCamel noun for the facts it covers (`Machine`, `Worktrees`); a stream is the singular of what flows (`conversation`). Nothing is announced to the page by a named event | A signal is declared only through `topics!` (invariant I7). The seven event names of today are the old road; a new one is a second way to do one thing. Rejected: keeping named events for "small" notices, which is how seven of them appeared | architecture test: "`emit(\"x-changed\")` outside the signal hub: declare a topic in `topics!`". A count that only falls for the 7 |
| **R-NAME-9** | An id is a newtype whose name ends in `Id` (`AgentId`, `WorktreeId`); a process is a `ProcessKey`. A signature or a wire type never carries an id as a bare `String` or integer | Two ids of different things cannot be swapped when they are different types, and invariant I5 depends on a process never being a bare number. Rejected: type aliases (they do not stop a swap); bare strings with careful naming | the generator test: "field `agentId: String` in a wire type: use `AgentId`" |
| **R-NAME-10** | A port is a trait named for what is needed, as a noun (`Grants`, `Clock`, `AgentLink`), with no `I` prefix and no `Port`, `Trait` or `Impl` suffix. Its real implementation is named for the thing behind it (`KernelProcesses`, `SystemClock`); its one fake is `Scripted<Port>` | A reader should see the need at the call site and the mechanism at the wiring. One fake per port needs one predictable name (testing.md). Rejected: `FooPort` and `FooImpl`, which name the pattern instead of the thing | architecture test over `ports.rs` and the fakes: "trait `ClockPort`: name the need, `Clock`" |
| **R-NAME-11** | A type is named for what it is. In a new crate no type ends in `Manager`, `Service`, `Handler`, `Helper`, `Util` or `Impl` | These words hide what a type holds. Today there is one. Rejected: allowing `Service` for the service kind (the kind is in the manifest, and the glossary's words are owner, actor, runner, door) | architecture test: "`struct SessionManager`: name what it holds or decides (an owner, an actor, a table)" |
| **R-NAME-12** | A quantity's name carries its unit: `_ms`, `_bytes`, `_count` in Rust, `Ms`, `Bytes`, `Count` on the wire. A moment ends in `_at` or `At`; a boolean reads as a question (`is_`, `has_`, `can_`) | Kept from `architecture.md:84-88`. A unit in the name is the cheapest unit test there is. On the wire the generator checks it against the type (validation-and-config.md, section 4) | the generator test for wire types: "`timeout: Millis` in a wire type: name it `timeoutMs`". Elsewhere: review |
| **R-NAME-13** | A function's first word has one meaning: `read` touches a file or the OS; `load` puts into memory what was read; `parse` turns text into a value and touches nothing; `answer`, `fetch`, `offer`, `perform`, `settled` are the operation traits' own; `resolve` is the status resolver's; `judge` is the judge's; `verify` and `mint` belong to the act door | An agent reads a call and must know whether it can block or change something. Kept from `architecture.md:89-93` and extended with the package's own verbs. Rejected: a lint on every verb (too many false alarms); nothing | review, except the five trait words, which the traits fix. Listed in the rulebook as held by review, with this reason |
| **R-NAME-14** | A test's name is a sentence that states a behaviour and its condition, in the present tense, with no `test_` prefix: `a_removed_worktree_is_reported_gone` | A failing test's name is the first thing a person or an agent reads; a sentence is a finding, `test_remove_2` is a riddle. Kept from `testing.md:171-172` and from 4,587 of 4,588 Rust tests | architecture test: "test `test_remove`: name the behaviour and its condition as a sentence" |
| **R-NAME-15** | Another product's name appears only where that product is described: an adapter file in `agent-programs`, a row in `model-providers`. Nowhere else, and never a company codename or a person's name | `forbidden.md`, "Naming", plus test T13: every other crate asks the adapter. Rejected: a shared enum of products, which invites a `match` in every crate | T13 |

### 1.3 An operation, named end to end

```
name on every wire          listening_ports                  dev_server_end
Rust type                   ListeningPorts                   DevServerEnd
its file                    operations/listening_ports.rs  operations/dev_server_end.rs
its tests                   operations/listening_ports_tests.rs
input / failures            ListeningPortsInput, ListeningPortsFailure
a failure code              agent-unknown                process-is-an-agent
generated TypeScript        listeningPorts (the typed call), ListeningPortsInput, ListeningPortsFailure
generated example           listeningPortsExample
page words for the code     messages: failure.agent-unknown   (four locales)
```

One name, spelled by rule in each place. A person who knows `listening_ports` can write every other
line of this table without opening a file, and so can an agent.

The package's worked example calls its act `dev_server_end`. Under R-NAME-5 it is `dev_server_end`:
the glossary says a program *ends*, and `stop` is reserved for the stop acts as a group. The
integrator renames it at the merge.

### 1.4 Names that already exist

The package keeps a command's name when it moves behind the dispatcher, so that no page call and no
browser fake changes. So R-NAME-4 and R-NAME-5 bind an operation **created** after the check lands.
A moved command keeps its name on a committed list (`read_vault_text_file` stays). Renaming one is a
separate, optional change with its own pull request; nothing forces it. The list only shrinks.

---

## 2. Where each kind of code goes

The crate and the folder are decided in `layers.md`, section 5 ("Where does this go?"). This section
decides the file.

| I am writing | It goes in | Never in | Rule |
|---|---|---|---|
| an operation's name, types, failures and its answer | one file, `operations/<name>.rs` | `lib.rs`, the owner, a shared `types` file | R-NAME-16 |
| its tests and its examples | `operations/<name>_tests.rs`, beside it | a crate-level `tests/` file | testing.md |
| the list of a domain's operations | `operations.rs`: registration lines and nothing else | | R-NAME-17 |
| what the root needs from a crate | `lib.rs`: `mod` lines, the named exports and `register` | logic | R-NAME-17 |
| what a crate needs from outside | `ports.rs`: traits and nothing else | an implementation | R-NAME-17 |
| a ceiling on an input, a queue or a wait | `limits.rs` of the crate that enforces it, as a named constant with its unit | a literal at the use | R-NAME-18 |
| a type two operations of one domain share | `present.rs` if it is part of the present; else a file named for the thing | `types.rs` | R-NAME-2 |
| a type two domains share | `atlas-contract`, only if it is an id, a quantity or a word of the glossary | a new shared crate | `layers.md` L1 |
| a pure decision | a rule crate, in a file named for the decision | a service crate's owner | `layers.md` 5 |

| Id | Rule | Why, and what was rejected | Held by, and what it prints |
|---|---|---|---|
| **R-NAME-16** | Everything that defines one operation is in its one file: its name, input, output type if only it uses it, failures and answer | Removing an operation is then deleting a file and a line (the deletion test). Rejected: inputs in one file and handlers in another, which is today's bridge-and-command split in a new place | T1, T3 |
| **R-NAME-17** | `operations.rs`, `lib.rs` of a service crate and `ports.rs` each hold one kind of line | A file with one kind of line cannot grow a second job, and two agents adding to it collide on a line, never on logic. Rejected: a size cap on these files, which says nothing about what is in them | architecture test: "`operations.rs` holds a function body: it lists operations, put the logic in `operations/<name>.rs`" |
| **R-NAME-18** | A number with a meaning is a named constant with its unit. A limit lives in its crate's `limits.rs`; a limit that is a budget names its id in one comment (`// Q14`) | A ceiling that is a literal at its use cannot be found, compared with the budget or tested at its edge. Kept from `architecture.md:86`. Rejected: one global limits file (every domain would edit it); limits in a settings file (a ceiling a person can raise is not a ceiling) | architecture test for `limits.rs`: "limit `OFFER_LIFE_MS` cites no budget: add `// Q<n>`, or say `// not a budget: <reason>`". The package's consistency check confirms the id exists |
| **R-NAME-19** | Inside a service crate an item is private, `pub(super)` or `pub(crate)`. `pub` appears only on what `lib.rs` exports by name | A crate's surface is then readable in one file, and nothing is reachable by accident. Today the app crate has 909 `pub(crate)` functions against 157 `pub` ones, so the habit exists. Rejected: `pub` everywhere with `#[doc(hidden)]` | test T19 |

---

## 3. Size

**There is no line limit, and there will not be one.** `architecture.md:135` says a file is not split
for its length alone, and `pnpm review:facts` marks a changed file over 800 lines as "a prompt to
look, never a reason to split" (VERIFIED `scripts/harness/review-facts.mjs:157`,
`architecture.md:116-117`). A number of lines cannot tell one long algorithm from two jobs in one
file. What can be checked is the shape.

| Id | Rule | Why, and what was rejected | Held by, and what it prints |
|---|---|---|---|
| **R-SIZE-1** | A file over 800 lines is on a committed list by name, with one line saying why it is one job. The count only falls | Splitting for length produces files that must be read together anyway. A named list makes each long file a decision someone made. Rejected: a hard cap (it would force exactly the split the rule file forbids); no rule (16 files in the app crate are over the line and nothing notes a seventeenth) | ratchet R9: "`x.rs` crossed 800 lines: split it by job (`architecture.md`, 'When to split a file'), or add it to the list with its one-sentence job" |
| **R-SIZE-2** | A file under `operations/` holds one operation | T3 | T3 |
| **R-SIZE-3** | A function takes at most seven arguments | More than seven is a missing type. This is clippy's own default, on today because CI denies warnings | `clippy::too_many_arguments` (enforced; VERIFIED `linux-check.yml:174`, `-D warnings`) |
| **R-SIZE-4** | An operation's definition, as an agent receives it, stays under its byte budget | A long tool definition is paid for by every turn that is offered it | the generator test, against Q36 |

Rejected for functions: a line cap (`clippy::too_many_lines`) and a complexity score. Both invite
extracting helpers that are called once, which `architecture.md:102-103` forbids ("no wrapper layer
… that no current caller needs").

---

## 4. Comments and doc comments

| Id | Rule | Why, and what was rejected | Held by, and what it prints |
|---|---|---|---|
| **R-DOC-1** | Withdrawn. A file says what it owns by its place: one operation per file under `operations/`, the crate's kind and domain in its manifest ([layers.md](../layers.md), 4.3) | `.claude/rules/architecture.md` keeps a doc comment only when the name and signature leave a caller guessing; a `//!` in every file is the restating comment that rule deletes. Rejected: keeping both rules, which would make one of them a lie in every file | none |
| **R-DOC-2** | Every field of a type an agent reads (a tool's input or output) has a `///` line, which the generator publishes as the field's description. An operation has no other description than its `SUMMARY` | The agent is the caller the repository's comment rule names: it sees only the schema, so the name and type alone leave it guessing. Written once, in the place that cannot drift from the field. Rejected: a separate description file per operation (a second place to keep in step); a `///` on every wire field, which the page's generated types do not need | the generator test: "[R-DOC-2] field `agent` of `ListeningPortsInput` has no doc line: an agent reads it to fill the field in" |
| **R-DOC-3** | A comment states a present constraint or a reason the code cannot show, in at most three lines. It never restates the code, tells history, or keeps code that was commented out | Kept from `.claude/rules/architecture.md:105-116` (at `abd83933b4` it reads: no comment by default; a comment stays for a safety argument, a license marker, a marker a gate reads, or a constraint or reason no name or type can express, in at most three lines). History lives in a record, cited by its path | review; `pnpm docs:comment-refs` holds cited paths; `pnpm source:language` holds the language. Listed in the rulebook as held by review: a tool cannot tell a reason from a restatement |
| **R-DOC-4** | An `unsafe` block says why it is sound, and `unsafe` exists only in the crates that touch the OS | Today's rule, kept: `undocumented_unsafe_blocks = "deny"` (VERIFIED `src-tauri/Cargo.toml:62-72`) and `unsafe_confined.rs`. New: every new crate except `machine-calls` states `#![forbid(unsafe_code)]` | the lint; `family_boundary.rs`: "crate `x` does not forbid unsafe code: add `#![forbid(unsafe_code)]`, or add it to the list of crates that touch the OS, with a record" |
| **R-DOC-5** | Text that reaches a person is never written in Rust. Rust sends a code and details; the page owns the words in four locales | Kept from `coded_error.rs:1-4` (at `abd83933b4`): "Rust cannot know the reader's locale". The one English sentence Rust holds per failure code is for an agent caller, and it is fixed text | the catalogue suite: every failure code has page words in all four locales (testing.md) |

**Example.**

```rust
//! The listening TCP ports under one agent, answered from the machine owner's present.

/// One port a program under the agent listens on.
pub struct PortRow {
    /// The port number.
    pub port: u16,
    /// The program that holds it, by process key.
    pub held_by: ProcessKey,
}
```

---

## 5. Lints

### 5.1 What is on today

Five lints for the whole workspace: `unwrap_used`, `indexing_slicing` and `panic` as warnings,
`undocumented_unsafe_blocks` and `unsafe_op_in_unsafe_fn` as errors; CI turns every warning into an
error (VERIFIED `src-tauri/Cargo.toml:62-72`; `linux-check.yml:174`). Thirty crates carry one shared
lint file that forbids naming a file or a program, held equal by a test (VERIFIED
`family_boundary.rs:577-593`). There is no `rustfmt.toml`: the default format is the format, and CI
checks it.

### 5.2 The rules

| Id | Rule | Why, and what was rejected | Held by, and what it prints |
|---|---|---|---|
| **R-LINT-1** | A crate has no lint table of its own. Its lints are the workspace's, plus the one lint file of its kind | Thirty-six of 36 crates do this today. A crate with its own exceptions is a crate with its own rules. Rejected: per-crate tuning | `family_boundary.rs` (enforced for the shared file); extended: "crate `x` has its own `[lints]`: use `workspace = true`" |
| **R-LINT-2** | Opting out of a lint is `#[expect(lint, reason = "…")]` on the smallest item. Never `#[allow]`, never without a reason | `expect` fails when the lint no longer fires, so an opt-out cannot outlive its cause; `allow` stays forever. Today: 226 `expect` against 86 `allow`, 16 of those with a reason. Rejected: `allow` with a reason (still immortal) | clippy `allow_attributes` and `allow_attributes_without_reason`: "use `#[expect(…, reason = \"…\")]`". On for a new crate; a count that only falls elsewhere (86) |
| **R-LINT-3** | The lints that hold the error rules (no `unwrap`, `expect`, `panic!`, `todo!`, indexing, printing) are `errors.md`'s; a new crate turns all of them on | One owner per rule. This file only says where they are switched on: the workspace table | `errors.md`, area ERR |
| **R-LINT-4** | Formatting is `cargo fmt` with no configuration, and ESLint with no warnings allowed | No format is ever discussed in review. Today's rule (VERIFIED `windows-beta-check.yml:222`; `pnpm lint` runs with `--max-warnings 0`) | CI, enforced |
| **R-LINT-5** | A service crate carries the service lint file, which adds to the shared one: no thread spawn, no unbounded channel, no blocking in place, no clock read | These are invariants I10 and I17 and rules C1 to C5 of `concurrency.md`, switched on in one file | `family_boundary.rs` holds the copies equal and proves each line can fail, as it does today for the shared file |
| **R-LINT-6** | Every service and rule crate starts with `#![forbid(unsafe_code)]`; `unsafe` lives only in the foundation crates that wrap system calls, each block under the existing `undocumented_unsafe_blocks` rule | The door's proofs are types an act cannot build, and `unsafe` is the one way around a private field: `mem::zeroed()` makes a `Logged` that never touched the log ([detail/joints.md](joints.md), J2). Rejected: `deny`, which an item can lift with `allow` | `family_boundary.rs`: "crate `x` is a service crate and does not forbid `unsafe_code`" |

---

## 6. Feature flags and switches

**Atlas has no feature flags, and this design adds none.**

Today: the page has no flag mechanism at all. Rust has six Cargo features in five crates, all for
tests or generators (`test-hooks`, `typescript`, `differential-inputs`, `index-dir-override`), and
the root manifest has none. Environment variables switch only the verification harness and the tool
server's start-up (MEASURED: the sweep found no `import.meta.env.DEV` in the page, and no product
behaviour behind a variable).

| Id | Rule | Why, and what was rejected | Held by, and what it prints |
|---|---|---|---|
| **R-FLAG-1** | No product behaviour depends on a compile-time feature or an environment variable. A Cargo feature is one of a closed list: `test-hooks` (pause points and planted faults for tests), `describe` (the generators; today's `typescript`), and the two that exist for measurement | A flag doubles the states to test and hides which one a person runs. Atlas ships about twice a day (M9), so an unfinished part is kept out by not being wired at the root, not by a flag. Rejected: a flag service (there is no server); build-time flags per feature (two binaries to test) | `family_boundary.rs` over `cargo metadata`: "feature `fast-path` in crate `x` is not on the list: wire the code at the root, or remove it". Release builds name no feature (a check of the build scripts) |
| **R-FLAG-2** | An environment variable read outside tests is on one committed list with its one purpose. The list holds no variable that changes what the product does for a person | The list exists in pieces today (`unsafe_confined.rs` already tests environment writes). A read nobody listed is a hidden input | architecture test: "`std::env::var(\"X\")` in `y.rs` is not on the list: add it with its purpose, or pass the value in" |
| **R-FLAG-3** | A migration that needs the old and the new path side by side uses a **switch**: one variant of one closed enum, stored by Rust, naming the slice that deletes it. At most three exist at once | The turn engine's move needs one (the page client and the Rust runner run behind a switch until the walk passes). One mechanism, visible in one file, with an end in the form of a slice. Rejected: an environment variable (invisible to a person, and not in a bug report); a setting a person finds in Settings (it is not theirs to keep) | architecture test on the enum: "switch `RustProtocolRunner` names no slice: say which slice removes it"; a count of at most three (cv-4) |
| **R-FLAG-4** | Code that is not finished is not reachable: it is registered with the catalogue in the slice that finishes it | "A part is built by its first user" (core spec 2). An unregistered operation cannot be called by any caller, which is a stronger off than a flag | T1 fails for an operation file that is not listed, so the slice lands file and line together |

---

## 7. The checks a person or an agent runs

One loop, in this order. Each step is a command that exists today unless marked *new*.

| When | Command | What it answers |
|---|---|---|
| before writing | `pnpm catalogue:find <word>` (*new*) | does this operation exist already? |
| before writing | `pnpm rules:for <path…>` (*new*) | which rules of the rulebook bind these paths, with their ids |
| to start | `pnpm operation:new …` and its siblings (*new*) | the files, the one list line, and what is left to fill in |
| while editing | `cargo check -p <crate>`, `cargo test -p <crate> <name>`, `tsc` on the project | seconds (`testing.md`, "Cadence") |
| when the change is whole | `pnpm checks:changed -- --run` | the checks this change maps to, skipping what already passed on the same inputs |
| before the pull request | `pnpm review:facts` | which files grew, which crossed 800 lines |
| before the pull request | `pnpm catalogue:check` (*new*) | are the generated files current, and the command that makes them so |
| on push | the pre-push hook: typecheck, lint, scripts, `family_boundary` | 14 s at the median (M6) |

| Id | Rule | Why, and what was rejected | Held by, and what it prints |
|---|---|---|---|
| **R-CHECK-1** | Every check that holds a rule prints the rule's id first: `[R-NAME-4] …` | A person or an agent who meets a failure can look the rule up, and a script can tell which rules have a check. Rejected: ids only in documents (the failure and the rule then drift apart) | a test of the rulebook itself: every rule marked enforced or ratcheted has exactly one check that prints its id, and every id a check prints is in the rulebook: "check prints `[R-NAME-40]`, which the rulebook does not hold" |
| **R-CHECK-2** | A pull request that adds an operation, an agent program, a provider or a playbook is made from its scaffold | The scaffold is the only place where the file list of budget Q24 is kept true. Rejected: a written checklist (it goes stale, and the always-loaded instructions have 3 bytes left, M11) | T15 |
| **R-CHECK-3** | A new or changed check is proven before it is trusted: one planted case fails with the right message, the real tree passes, and the check fails if it read nothing | Today's method (`/gate-probe`), required for every rule in the rulebook. A check that reads no files passes forever | the rulebook's own test: each check has a planted case and an idle guard (testing.md) |
| **R-CHECK-4** | The pull request names the rule ids it touches when it adds an opt-out, a list entry or a switch | These are the three places a rule can be weakened quietly. Rejected: naming every rule that applies (noise that nobody reads) | `pnpm review:facts` lists new `#[expect]` lines, new entries on any committed list and new switches; a person reads that list |

---

## 8. At the joints

The owner asked that the parts join without a visible seam. For names, that means one spelling rule
across every boundary, applied by a generator and never by hand.

| Joint | What crosses | The one form |
|---|---|---|
| Rust to the page | an operation's name | `listening_ports` in Rust and on the wire; `listeningPorts` as the generated TypeScript function. Nobody types the second form (T2) |
| Rust to an agent | the same name | `listening_ports` as the tool's name, with the `SUMMARY` and the field docs (R-DOC-2) |
| Rust to the act log | the same name | a query never appears there; `dev_server_end` appears exactly as declared |
| a failure to a person | a code | `agent-unknown` on every wire; the page's message key is the code |
| a failure to an agent | the same code | plus one fixed English line from the operation's file |
| a file on disk | a setting, a log line | field names follow the wire rule of validation-and-config.md, section 4 |
| a test to a reader | a name | a sentence in Rust and in TypeScript alike (R-NAME-14) |

---

## 9. Rules of this file, in the rulebook's form

State is `enforced` (a check exists today), `ratcheted` (a count that only falls; today's count
given) or `planned` (the slice that adds the check). "Binds" says what the rule applies to on the
day its check lands.

| Id | Rule in one sentence | Mechanism | State | Binds |
|---|---|---|---|---|
| R-NAME-1 | A crate is kebab-case and named for what it owns | architecture test | planned, S04; 0 offenders today | all |
| R-NAME-2 | A file is named for what it owns, never a kind or a label | architecture test | planned, S04; ratchet from 1 | all |
| R-NAME-3 | No new `mod.rs` | architecture test | planned, S04; ratchet from 65 | new |
| R-NAME-4 | An operation is subject first; a query is a noun phrase | generator test (T4) | planned, S04 | new |
| R-NAME-5 | An act ends in a verb from the closed list | generator test (T4) | planned, S10 | new |
| R-NAME-6 | An operation's types are named from its name | generator test (T4) | planned, S04 | new |
| R-NAME-7 | A failure code is `<thing>-<state>` in kebab-case | suite | enforced for every shipped file under `src-tauri/src` (`coded-failure-sentences.contract.test.ts:167-171,235-238`); the catalogue suite from S04 | new |
| R-NAME-8 | No named event; topics only | architecture test | planned, S04; ratchet from 7 | new |
| R-NAME-9 | An id is a newtype ending in `Id` | generator test | planned, S04 | new |
| R-NAME-10 | A port is a noun; its fake is `Scripted<Port>` | architecture test | planned, S05 | new |
| R-NAME-11 | No type ends in Manager, Service, Handler, Helper, Util, Impl | architecture test | planned, S04; ratchet from 1 | new |
| R-NAME-12 | A quantity's name carries its unit | generator test (wire types); review elsewhere | planned, S04 | new |
| R-NAME-13 | A function's first word has one meaning | review | planned: no check can hold it | new |
| R-NAME-14 | A test's name is a sentence, without `test_` | architecture test | planned, S04; ratchet from 1 | all |
| R-NAME-15 | Another product's name only in its adapter or row | T13 | planned, S14; ratchet | touched |
| R-NAME-16 | One operation, wholly in one file | T1, T3 | planned, S04 | new |
| R-NAME-17 | `operations.rs`, a service `lib.rs` and `ports.rs` hold one kind of line | architecture test | planned, S04 | new |
| R-NAME-18 | A limit is a named constant in `limits.rs` and cites its budget | architecture test | planned, S04 | new |
| R-NAME-19 | `pub` only on what `lib.rs` exports | T19 | planned, S05 | new |
| R-SIZE-1 | A file over 800 lines is on the list by name | ratchet R9 | ratcheted, 16 | all |
| R-SIZE-2 | One operation per file | T3 | planned, S04 | new |
| R-SIZE-3 | At most seven arguments | clippy | enforced | all |
| R-SIZE-4 | A definition stays under its byte budget | generator test | planned, S16 | new |
| R-DOC-1 | Withdrawn: a file says what it owns by its place | none | withdrawn | none |
| R-DOC-2 | Every field of a type an agent reads has a doc line | generator test | planned, S04 | new |
| R-DOC-3 | A comment gives a reason, in three lines at most | review | enforced in part (`docs:comment-refs`, `source:language`) | all |
| R-DOC-4 | `unsafe` is explained and confined | lint, `unsafe_confined.rs`; `forbid` in new crates | enforced; the `forbid` check planned, S04 | all |
| R-DOC-5 | No sentence for a person is written in Rust | suite | planned, S04 | new |
| R-LINT-1 | No crate has its own lint table | `family_boundary.rs` | enforced for the shared file; the table check planned, S04 | all |
| R-LINT-2 | An opt-out is `#[expect]` with a reason | clippy | planned, S04; ratchet from 86 | new, then touched |
| R-LINT-3 | The error lints are on in every new crate | see `errors.md` | see `errors.md` | new |
| R-LINT-4 | Default formatting; no lint warning | CI | enforced | all |
| R-LINT-5 | A service crate carries the service lint file | `family_boundary.rs` | planned, S05 | new |
| R-LINT-6 | A service or rule crate forbids `unsafe_code` | `family_boundary.rs` | planned, S04 | new |
| R-FLAG-1 | No product behaviour behind a feature or a variable | architecture test | planned, S04; 0 offenders today | all |
| R-FLAG-2 | Every environment variable read is on one list | architecture test | planned, S04 | all |
| R-FLAG-3 | A migration switch is one enum variant that names its end | architecture test | planned, S14 | new |
| R-FLAG-4 | Unfinished code is not registered | T1 | planned, S04 | new |
| R-CHECK-1 | A check prints its rule's id | the rulebook's test | planned, S04 | new |
| R-CHECK-2 | An addition starts from its scaffold | T15 | planned, S04 | new |
| R-CHECK-3 | A check is proven by a planted case and an idle guard | the rulebook's test | enforced as a method (`/gate-probe`); as a test planned, S04 | new |
| R-CHECK-4 | A pull request names the rules it weakens | `review:facts`, then a person | planned, S04 | all |

## 10. Numbers this file needs

Provisional ids; the integrator assigns final ones in `quality-and-budgets.md`.

| Id | What | Value | Source |
|---|---|---|---|
| cv-1 | `mod.rs` files | 65 today; only falls | MEASURED |
| cv-3 | `#[allow]` attributes | 86 today (11 in the app crate, 75 in the crates), 16 with a reason; only falls | MEASURED |
| cv-4 | migration switches at once | at most 3 | *proposed* |
| cv-5 | event names sent to the page | 7 today; only falls (N20 holds the same count) | MEASURED |
| cv-6 | files named for a kind; types named for a pattern; tests named `test_` | 1; 1; 1 today; each to 0 | MEASURED |
| cv-7 | Cargo features | 6 in 5 crates, all for tests or generators; the list is closed | MEASURED |
