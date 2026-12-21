---
title: "Testing: one style per layer and per joint, one fake per port, no real time"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Testing: one style per layer and per joint

**In one minute.** Each layer has one kind of test and each joint has one suite, so a person or an
agent who adds a part knows which test to write without asking. A port has one fake, named
`Scripted<Port>`, that lives beside the port. No test reads a real clock or sleeps. The page has
one typed fake for every operation, fed by examples that Rust generates, so a page test cannot
answer with a shape Rust would never send. Every slice adds a named set of tests, and every new
check is proven by a planted failure before it is trusted.

The rules are listed in [rulebook.md](rulebook.md). Existing test rules stay in force and are not
repeated: `.claude/rules/testing.md` owns timing, priority and the shape of a browser spec.
Marks: VERIFIED means read at commit `7cfd84fb46`; MEASURED means counted there on 2026-12-21.

---

## 1. Today, measured

| Thing | Today | Evidence |
|---|---|---|
| Rust tests | 4,588 (2,077 in the app crate, 2,511 in the crates); none async | MEASURED |
| property tests | 13 uses in 4 crates (the largest runs 3,000 cases, `path_confinement.rs:203`) | MEASURED |
| compile-fail tests | none; no `trybuild` | MEASURED |
| golden files | 371 for the tool server's differential, 99 for layout, 13 for the agent turn; 24 case tables run by both TypeScript and Rust | MEASURED |
| rewriting a golden | 15 `*_WRITE_BINDINGS` variables with a message that names the command, and 6 other switches, several with no such message | MEASURED |
| fakes of a trait | named four ways: `Fake…`, `Scripted…`, `Counting…`, `Recording…`; three separate `Clock` traits, no shared one | MEASURED |
| real time in Rust tests | 68 sleeps in 42 files; 109 clock reads outside tests go around any clock trait | MEASURED |
| real programs in tests | 167 places start one; 81 run real `git`; one stand-in script helper and two copies of it | MEASURED; `src-tauri/src/test_program.rs` |
| the page's fake of Rust | no shared one: 71 unit files mock the invoke function by hand; 30 browser files install their own; three different "not answered" messages | MEASURED |
| the one shared browser fake | `installDesktopRailRuntime`; an unanswered command fails with `unstubbed native command: <name>` | VERIFIED `tests/e2e/desktop-rail-arrival-harness.ts:341,976,1485` |
| proving a check | `/gate-probe`: a planted failure, the real tree green, a guard against reading nothing. 4 of 10 tests in `family_boundary.rs` plant a crate; 32 `probe:` cases in 24 contract files | VERIFIED |
| flaky tests | a quarantine list of at most 10 entries for 14 days, empty today | VERIFIED `tests/quarantine.json` |
| browser specs | never run before a merge; nightly on `main` and at release | VERIFIED `.claude/rules/testing.md` |

The habits that work (sentence names, shared case tables, planted failures, a message that names
the rewrite command) become rules. The gaps (four fake names, three clocks, 68 sleeps, a hundred
hand-made fakes of Rust) each get one answer.

---

## 2. Which test, for which part

### 2.1 Per layer

| Layer | Its one style | Never | Runs |
|---|---|---|---|
| **rule crate** (a pure decision: status, the judge, the plan) | a table test for each rule; a property test for each law ("unknown never becomes known without a source") | a fake, a clock, a file | in its own crate, in milliseconds |
| **service crate** (an owner and its operations) | its ports filled by scripted fakes and the test clock; asserts on the present and on what the owner asked of each port | a real program, file or clock; another service crate | in its own crate |
| **an operation** | its example and one test per failure variant, in `operations/<name>_tests.rs` | a transport | with its crate |
| **foundation crate that touches the OS** | the real thing, against a scratch folder or the stand-in program | a fake of the OS | with its crate; the slow ones marked |
| **`act-door`** | the door suite: every act, a crash after each step (T21) | an act that is not in the suite | one suite, in the app crate's tests |
| **an adapter, a provider** | the adapter suite, the provider suite, with recorded goldens | a live program or the network | with its crate |
| **the generators** | generate, then compare with the committed file | a hand-edited output | with its domain |
| **the page's model code** | unit tests through the one typed fake | a hand-written reply for an operation | Vitest |
| **a screen** | a browser spec through `installDesktopRailRuntime` and the same typed fake | its own install of the fake | nightly and at release |

**R-TEST-1. A part is tested in the style of its layer, and in no other.** *Why.* (a) Free choice,
as today: the same owner is tested by a real `git` in one file and a fake in the next, and a
reader cannot tell which test is the proof. (b) Everything through the top (browser only): slow,
and a failure names a screen, not a rule. (c) Chosen: the layer decides, so the dependency rule
and the test style say the same thing. A rule crate cannot name a clock, so it needs no fake one.
*Held by.* The lint files of each kind (a rule crate cannot name `Clock`; a service crate cannot
name a file or a program), and for the page ratchet R15.

### 2.2 Per joint

| Joint | Its one suite | What the suite is fed |
|---|---|---|
| sources to owners to status | the fleet fixture | recorded source readings and a test clock |
| every transport to the dispatcher | the bad-frame table: one list of bad inputs, run against each transport, must give one answer (R-VAL-1) | `tests/fixtures/bad-frame-cases.json` |
| Rust to the page: values | the examples (section 3) | generated by Rust, type-checked by TypeScript |
| Rust to the page: signals and streams | committed frames: the frames Rust sends for a scripted change are recorded once and replayed in the page's tests | `tests/fixtures/signal-frames/` |
| the dispatcher to the act door | the door suite (T21), with the three scripted worlds of each act | each act's test file |
| a run to the act door across a restart | the door suite with a scripted ledger port, so a run's crash cases live with the door's | the same suite |
| the turn engine to an agent | the engine suite, run once on the in-app holder and once through a real keeper | recorded agent lines |
| the catalogue to the turn socket to the tool server | committed frames of the turn socket, replayed against a real tool server | `tests/fixtures/turn-socket-frames/` |
| Rust to a file | the crash suite of persistence.md | every file kind on the list |

**R-TEST-2. A joint has one suite, and both sides run from one committed file.** This is today's
rule for a contract between packages (`.claude/rules/testing.md`: one table, one runner), applied
to every joint. Three joints of the table had no suite before the review of this package: signals
and streams, the turn socket end to end, and a run across a restart. *Why committed frames and not
a live pair:* a live pair needs both programs in one test and fails for either side's reason; a
frame file fails on the side that changed.
*Held by.* The joint map lists each joint with its suite; a joint with none fails that file's own
test: "[R-TEST-2] joint `turn socket to tool server` names no suite".

---

## 3. One fake of Rust for the page, and examples

**R-TEST-3. Each operation commits at least one example of its output and one of every failure
variant. The page has one fake, `fakeOperation`, and it answers the example unless a test gives
another typed reply.**

```rust
// crates/machine-facts/src/operations/listening_ports_tests.rs
pub(crate) fn examples() -> Examples<ListeningPorts> {
    Examples::new()
        .output("two-ports", vec![PortRow { port: 5173, held_by: key(500) }, PortRow { port: 3000, held_by: key(501) }])
        .failure("process-gone", ListeningPortsFailure::ProcessGone { process: key(999) })
}
```

```ts
// src/shared/contract/machine-facts.examples.ts   GENERATED, never edited
export const listeningPortsExample = {
  "two-ports": { kind: "ok", value: [{ port: 5173, heldBy: "pk_500_…" }, { port: 3000, heldBy: "pk_501_…" }] },
  "process-gone": { kind: "failed", failure: { code: "process-gone", class: "changed", retry: { kind: "never" }, details: { process: "pk_999_…" }, requestId: "…" } },
} satisfies Examples<"listening_ports">;

// a page test
await fakeOperation(page, "listening_ports");                           // answers the first example
await fakeOperation(page, "listening_ports", listeningPortsExample["process-gone"]);
```

*Why.* (a) Hand-written replies, as in about a hundred files today: nothing ties them to Rust, so a
renamed field leaves every page test green and the screen empty. (b) A schema check of each
hand-written reply: it proves the shape, not that serde really sends it. (c) Chosen: the example is
serialised by the same code that answers a real call, and `satisfies` makes the generated
TypeScript type judge it, so one file proves both directions. A failure example for every variant
means every failure sentence can be seen on a screen in a test.
*Held by.* The domain's generator test: "[R-TEST-3] `ListeningPortsFailure::ProcessGone` has no
example: add `.failure(\"process-gone\", …)` to `examples()`". Ratchet R15 counts hand-written
replies for an operation outside `fakeOperation` (N27 today's count) and only falls. An operation
with no fake answer still fails as today: `unstubbed native command: <name>`, now the one message.

**An act's test file also gives three scripted worlds**: before, after, and "the program that
carries the effect is still running". The door suite runs every act through a crash after each
step in each world. *Limit, stated:* the author writes both `settled` and the worlds it is run in,
so the suite proves the door's steps and not that `settled` matches the real OS. The foundation
crate's own tests against the real thing are what tie a world to reality.

**The catalogue suite** runs over every operation with no test written per operation:

| Checked for every operation | Message |
|---|---|
| it has an example, and one for each failure variant | above |
| each failure code is kebab-case, unique, not a door-level name, and in the committed list of codes | "[R-ERR-2] code `process-gone` was removed: a code that shipped stays, or the page loses its sentence" |
| each failure code has a sentence in all four locales and one agent line; each placeholder of the sentence is a detail of that variant | "[R-ERR-12] code `process-gone` has no sentence in ko: add `failures.process-gone`" |
| every `outside` code carries `what`; every `not-allowed` code carries `needs` | "[R-ERR-3] `signal-refused` is of class outside and names no `what`" |
| the input refuses an unknown field (one generated case per input) | "[R-SER-9] `ListeningPortsInput` accepted an unknown field" |
| the wire rules hold for input, output and failures | the R-SER messages |

---

## 4. One fake per port

**R-TEST-4. A port has exactly one fake, named `Scripted<Port>`, written beside the port and shared
by every test that needs it.**

```rust
let processes = ScriptedProcesses::new()
    .listing(vec![program(500, "node"), program(501, "vite")])
    .then_gap(Gap::Deadline);              // the second read fails as a real one would
let clock = TestClock::at("2026-12-21T09:00:00Z");
let facts = MachineFacts::start(Ports { processes: processes.clone(), clock: clock.clone() });

clock.advance(Millis::seconds(2));
assert_eq!(processes.listings_asked(), 1);  // work counted, not time measured
```

A scripted fake does three things and no more: it answers what the test wrote, in order; it counts
what it was asked; and it can answer with each failure the real port can give. It decides nothing.
*Why.* (a) A fake per test file, as today (four naming styles): each drifts from the port, and a
new port method breaks none of them. (b) A mocking library: expectations written per test hide
what the port really does and make every test a copy of the implementation. (c) Chosen: one fake,
owned with the port, so a new port method is one change, and "the port's failures" are listed once.
*Held by.* Architecture test: "[R-TEST-4] `struct FakeProcesses` in `x_tests.rs` implements the
port `Processes`: use `ScriptedProcesses`, or extend it". Counted for today's fakes; no new one.

**R-TEST-5. The real thing behind a port is tested once, in the foundation crate that holds it,
against the real OS.** A scripted fake and the real implementation run one shared table of cases
(the port's contract), so the fake cannot answer what the real one never would:
"[R-TEST-5] `ScriptedProcesses` answered case `gone-between-list-and-read` differently from
`KernelProcesses`".

---

## 5. Time and programs

**R-TEST-6. No test reads a real clock or sleeps. Time is the clock port's, and a test owns it.**
There is one `Clock` port, in `actor-kit` (invariant I17), with three readings: the awake clock for
ages and deadlines, the wall clock for display and due times, the continuous clock for noticing a
sleep. `TestClock` moves only when the test
says, and can move them apart, which is how a sleep of the computer and a clock set by hand are tested
apart.
*Why.* 68 sleeps today, the longest waiting 2.2 s for the file system's time grain; a sleep is
either too short on a loaded machine or too long everywhere. *Not covered:* a foundation crate's
test of the real OS may wait on a **condition** with a deadline (the existing timing rule), never
for a duration.
*Held by.* The service lint file refuses `Instant::now`, `SystemTime::now` and `thread::sleep` in
a service or rule crate: "[R-TEST-6] `Instant::now()` in a service crate: ask the `Clock` port".
In tests elsewhere, a count that only falls (ts-1).

**R-TEST-7. A test never starts a real agent program, and starts a real program at all only in
the foundation crate that owns that program's port.** Elsewhere the port is scripted. Where a
child process is the thing under test, it is the one stand-in program (`test_program.rs`, a shell
script written by the test), which moves to `machine-calls`' test support; its two copies go.
*Why.* 81 test sites run real `git` today, so those tests need Git installed, are slow, and fail
for reasons that are not theirs. *Held by.* The family lint file already refuses
`std::process::Command` outside the crates that own it; tests are counted (ts-2).

**R-TEST-8. A test changes no environment variable, shares no folder and depends on no other
test.** Each gets a scratch folder that is removed with it (`TestFolder`). *Held by.* The existing
test of environment writes (`unsafe_confined.rs`), kept.

---

## 6. Names and places

| Id | Rule | Held by |
|---|---|---|
| **R-TEST-9** | A test's name is a sentence: the behaviour and its condition (conventions.md, R-NAME-14) | architecture test |
| **R-TEST-10** | A test lives beside what it tests: `<name>_tests.rs` beside `<name>.rs`, included with `#[cfg(test)] mod`. A crate's `tests/` folder holds only what must see the crate from outside: `catalogue.rs` and the architecture tests | architecture test: "[R-TEST-10] `tests/ports.rs` tests one module from outside: move it beside the module". Today the app crate has four placements (102 `tests.rs`, 31 `*_tests.rs`, 50 in a folder, 74 inline); new files use the one, old ones move when touched |
| **R-TEST-11** | A golden file is rewritten by one switch, `ATLAS_WRITE_GOLDENS=1`, and every golden test's failure names the exact command | architecture test over golden tests: "[R-TEST-11] this golden's failure does not name its rewrite command". Today 21 different switches; they are folded in as each generator is touched |
| **R-TEST-12** | A property test states its law in its name and commits the seeds of past failures | review; the regressions file is committed by the library |

---

## 7. What every slice adds

**R-TEST-13. A slice lands with these, or says in its pull request which do not apply and why.**

| The slice adds | It must add |
|---|---|
| any operation | its example and one test per failure variant; nothing else, the catalogue suite does the rest |
| an act | the three scripted worlds; its line in the generated authority table, read and committed |
| a port | its `Scripted…` fake, the shared table of cases, and the real implementation's test |
| an owner | a counting test: one ask causes exactly the reads it should (work counted, not time) |
| a source | a recorded reading in the fleet fixture, and one case per kind of gap |
| a check that holds a rule | a planted failure, the real tree green, and a guard against reading nothing (section 8) |
| a moved command family | the old command's answer and the new operation's, compared byte for byte on recorded inputs, until the old one is deleted |
| anything a person sees | the existing rule: the screen captured from real data (`pnpm ui:look`) |

"Fails today" stays the entry bar: each slice of the migration names a test that fails on today's
code, and that test is written first.

---

## 8. Proving a check

**R-TEST-14. A check that holds a rule is itself proven three ways before it counts as enforced.**

1. **A planted failure fails it**, with the message the rulebook gives, naming what and where.
2. **The real tree passes.**
3. **It fails if it read nothing**: a check that scans files asserts how many it scanned.

This is today's `/gate-probe`, made a condition of the rulebook's state `enforced`. For a rule
held by a type, the planted failure is a compile-fail case. Today there are none; this package
adds the first four, tried on paper in a compile-only sketch outside the repository: an act that
reaches for another class's port, a proof kept after the call, a proof built outside the door, and
a query that tries to cause an effect each fail to compile, with rustc's `E0609`, `E0521` and
`E0451`.
*Held by.* The rulebook's own test (conventions.md, R-CHECK-1 and R-CHECK-3).

---

## 9. Speed and flakes

Unchanged, and stated so nobody re-derives them: checks run by what changed
(`pnpm checks:changed`), a passing check is not repeated, a flaky test is quarantined at once and
is not investigated inline (at most 10 entries, 14 days), and browser specs run nightly and at
release. One addition:

**R-TEST-15. A new crate's tests finish within the budget for a first green check (Q37), measured
in the slice that creates it.** A suite that cannot is split by layer, never skipped.

---

## 10. Rules of this file, in the rulebook's form

| Id | Rule in one sentence | Mechanism | State | Binds |
|---|---|---|---|---|
| R-TEST-1 | A part is tested in the style of its layer | lint files per kind; ratchet R15 | planned, S04, S05 | new |
| R-TEST-2 | A joint has one suite, fed to both sides from one committed file | the joint map's test | enforced for package contracts (24 case tables); planned for the rest, S04 to S19 | new |
| R-TEST-3 | Each operation commits examples; the page has one typed fake | generator test; ratchet R15 | planned, S04 | new, then each moved family |
| R-TEST-4 | A port has one fake, `Scripted<Port>`, beside the port | architecture test | planned, S05 | new |
| R-TEST-5 | A fake and the real thing pass one table of cases | suite | planned, S05 | new |
| R-TEST-6 | No test reads a real clock or sleeps | service lint file; count ts-1 | planned, S05; ratcheted from 68 | new, then touched |
| R-TEST-7 | No real agent program; a real program only in its port's crate | family lint file (enforced outside tests); count ts-2 | ratcheted from 167 | new, then touched |
| R-TEST-8 | A test shares nothing | `unsafe_confined.rs` | enforced | all |
| R-TEST-9 | A test's name is a sentence | architecture test | planned, S04; 1 offender | all |
| R-TEST-10 | A test lives beside what it tests | architecture test | planned, S04 | new, then touched |
| R-TEST-11 | One switch rewrites goldens, and the failure names the command | architecture test | planned, S04; ratcheted from 21 switches | new, then touched |
| R-TEST-12 | A property test names its law | review: a tool cannot judge a law's name | planned | new |
| R-TEST-13 | A slice adds its named tests | the scaffold writes the stubs; review of the pull request | planned, S04 | new |
| R-TEST-14 | A check is proven by a planted failure, a green tree and an idle guard | the rulebook's test | enforced as a method; planned as a test, S04 | new |
| R-TEST-15 | A new crate's tests meet the first-green budget | measured per slice | planned, S04 | new |

## 11. Numbers this file needs

Provisional ids; the integrator assigns final ones.

| Id | What | Value | Source |
|---|---|---|---|
| ts-1 | sleeps in Rust tests | 68 in 42 files today; only falls | MEASURED |
| ts-2 | places in Rust tests that start a real program | 167 in 89 files today (81 run `git`); only falls | MEASURED |
| ts-3 | fakes of a port not named `Scripted…` | counted when the first port lands; no new one | not yet counted: today's traits are not yet ports |
| ts-4 | switches that rewrite a golden | 21 today; to 1 | MEASURED |
| ts-5 | compile-fail cases | 0 today; 4 with the act door | MEASURED; the sketch |
| ts-6 | page test files that fake Rust by hand | 71 unit files and 30 browser files today; only falls (R15, N27 hold the same) | MEASURED |
| ts-7 | joints with no suite | 3 named by the review; to 0 | the review of this package |

**Not settled here.** Which library runs compile-fail cases was not chosen: none is in the lock
file today, so adding one is a new dependency and needs its reason in the pull request.
