---
title: "S28: the page's own vault files move behind Rust, in six parts"
doc_type: spec
status: current
area: architecture
date: 2026-12-24
decisions: [b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5]
---

# S28: the page's own vault files move behind Rust, in six parts

This is the accepted design for slice S28 of
[`docs/architecture/migration.md`](../architecture/migration.md). It replaces that entry's single slice
with parts S28a to S28f, and moves three files to later slices. Where the package and this file
disagree, this file holds until S28a makes the corrections listed below.

Marks: **[M]** measured or compiled in a sketch, **[R]** read in source, **[G]** guessed or estimated.

## The answer


1. **Split S28.** It moves reads, and the two logs. `connectors.json` waits for a slice right after S10;
   `rounds.json` and `map-check-schedule.json` wait for S19. No new write path is built.
2. One type and one pure parser per file, in a new crate `vault-records`; one shared line reader.
3. The page names a vault, never a file. `AskedVault` becomes `GrantedVault` only through the grants.
4. Each log is one bounded answer from one pass. The chunked cursor and its five commands go.
5. A failed read is `{ code, class, retry }`. The page's late-read helper acts on `retry`, not on a code.
6. Of the twenty rules, 15 become impossible to break, 1 stays a test, 4 go.
7. Six of the eight page parser files lose their parser in S28; two wait with their vault files.

## Framings

| Framing | Verdict |
|---|---|
| A. All eight files move now, writes included (the brief as written) | Rejected: `src-tauri/shrinking-lists.toml` lets `commands` only shrink [R], so a new legacy write command is refused, and S10 would undo it |
| B. Drop "all eight now": move what can move whole, leave what cannot | **Chosen** |
| C. The obstacle does the work: the checked write `write_vault_text_file {content, over}` already compares the exact old text [R], so a file whose write needs no parse can keep it | **Chosen inside B** for the ledger, the check result and the heartbeat |

The fact behind B: `connectors.json`, `rounds.json` and the schedule are read, changed and written through
one parse [R]. Moving only the read leaves two copies of the rule, which the slice exists to end.

## Decisions

### Writes

| File | Read | Write until then | Final writer |
|---|---|---|---|
| `llm-audit.jsonl` | S28d, Rust | Rust today (`llm_audit.rs`) | S28e: appended closing line |
| `activity.jsonl` | S28c, Rust | the MCP server | unchanged |
| `rounds-ledger.jsonl` | S28f, Rust | page, checked save; earlier lines are copied as text, never parsed [R] | S19 |
| `map-check-result.json` | S28f, Rust | page, written whole; Rust refuses to replace a newer file | S19 |
| `agent-activity.json` | S28f, Rust | page, written whole | S10 or later |
| `connectors.json` | new slice after S10 | page, as today | that slice's acts |
| `rounds.json`, `map-check-schedule.json` | S19 | page, as today | S19 |

Losing options:
- **A legacy write command**: refused by the shrinking list, undone by S10.
- **A fetch that returns `{base, next}` for the page to write**: works, but the page becomes a courier for
  text it must not judge, a hand-edited `connectors.json` can hold a secret in that text, and round
  changes would be ported for callers S19 deletes.
- **Wait with everything until S10**: the page keeps dropping newer log lines uncounted, and S05b to S24
  have no pattern to copy.

New guard, S28f: `Over::Unchecked(AppRecord)` on `map-check-result.json` reads the file's format first
(`written_by_newer_atlas(text, "v", 1)`) and refuses with `written-by-newer-atlas`. Today a newer file is
overwritten [R: `map-check-result.ts:114`, `save_over.rs` `Unchecked`].

### Where shapes live

New crate `src-tauri/crates/vault-records` (`kind = "rule"`): no file access, no clock.
Modules `log`, `sent`, `activity`, `ledger`, `finished_check`, `heartbeat`. Operations live in
`src-tauri/src/vault/operations.rs` and `operations/<name>.rs`.

```rust
// log.rs: O(bytes) time, O(longest line) memory
pub const LINE_MAX_BYTES: usize = 1024 * 1024;
pub enum LogLine<'a> { Whole(&'a [u8]), TooLong, Unended(&'a [u8]) }
pub enum ReadTo { End, OutOfTime }
pub fn each_line(from: impl Read, is_out_of_time: impl FnMut() -> bool,
                 line: impl FnMut(LogLine<'_>)) -> io::Result<ReadTo>;

// a whole record: what the page is told
#[wire(output)]
pub enum FinishedCheckRead { Absent, Finished { check: FinishedCheck }, Newer, Damaged }
```

- Each log has its own fold over `each_line`. Each record has its own enum with the same four words.
- Losing: **one generic reader for all files** (`Record<T>` on the wire): `ts-rs` generics and one shared
  "damaged" would hide that a damaged ledger line costs one line while a damaged result costs the file.
- Losing: **parsers in the app crate**: works, but each test run builds the app crate.
- S29's `stored_record.rs` is for app-data files; its own comment sends vault records to `VaultSidecar` [R].
- "Changed since it was read" has no meaning for a read. It arrives with the first act, class `changed`.
- Split `format_standing` so it also takes the number alone (`Option<&Value>`), or each line pays for a
  map. Do not write a second comparison; the prototype's `is_newer` is a stand-in.

New method in `confined-files`, because no present one streams:

```rust
impl VaultSidecar {
    /// The file as it was when opened: `read` is given no byte past that size.
    pub fn read_with<T>(&self, name: &str, read: impl FnOnce(&mut dyn Read) -> io::Result<T>)
        -> Result<Option<T>, SidecarError>;
}
```

It refuses with `Changed` only if the file shrank. Growth is not a change: earlier bytes of a log stay.

### The path the page sends

```rust
// src-tauri/src/vault/asked_vault.rs
#[derive(Deserialize)] pub(crate) struct AskedVault(String);       // private field, no I/O at decode
impl AskedVault {
    pub(crate) fn granted(&self) -> Result<GrantedVault, VaultRefused>;
    pub(crate) fn subject(&self) -> Subject<'_>;                   // for Fetch::subject
}
pub(crate) struct GrantedVault(PathBuf);                           // only `granted` makes one
impl GrantedVault { pub(crate) fn sidecar(&self) -> VaultSidecar; }
pub(crate) enum VaultRefused { Starting, NotGranted, Missing, Unreadable }
//                    class:   NotNow    NotAllowed  Outside  Outside
```

- **A bare `String` is no input** ("The twenty wire rules"), so an operation can take a folder only as `AskedVault` or
  `AskedRepository`. That is what makes the check impossible to skip.
- Compiled [M]: opening `asked.0`, forging `GrantedVault`, `asked.sidecar()` and `fs::read(&asked)` are
  all refused; the correct use compiles.
- Two holes compiled too [M]. (1) `as_asked() -> &str` can be opened as a path. Close it with an opaque
  `Subject<'a>` in `atlas-contract` (Hash, Eq, no way back to text) as the return of `Fetch::subject`.
  This touches S05a's 11 `subject` functions, in S28a. (2) `VaultSidecar::new` is public. Make it
  a Clippy `disallowed-methods` entry; 8 callers in `src-tauri/src` [M, grep] get an `#[expect]`.
- **`starting`**: `grants` gets `fn standing(&Path) -> Standing { Unread, Granted, NotGranted }`. Only
  `AskedVault` uses it; the older commands keep `is_vault_granted`,
  which answers "not granted" until then.
- **The gate itself is closed from the start** (pull request 4997): a launch that cannot name its data
  folder grants nothing. S28c still calls `initialize` on every path, as `starting` would otherwise last
  for ever in such a launch.
- `starting` cannot be seen today: setup and the invoke handler share the main thread [R]. It is a guard for
  the day the grants are read off it, held by a unit test, not by a screen.
- No `RelativePath` in S28: every operation names its file itself. It lands with the first that takes one.

### The two logs

Sizes: a sent-log line averages 440 bytes in the generated file, so 100 MB is 235,946 requests, about 6
years at 100 a day. `activity.jsonl` is capped at 4,000 lines and 64 MiB [R].

Release build, M-series Mac shared with other work (load 8 to 15), median of 7, warm file cache [M]:

| Way | 1 MB | 10 MB | 100 MB | Peak memory at 100 MB |
|---|---|---|---|---|
| **One pass and the sent fold (chosen)** | 1.1 ms | 11.5 ms | 114 ms | 260 KiB |
| One pass, a `Value` per line | 3.5 ms | 33.6 ms | 331 ms | 275 KiB |
| Whole file held | 1.2 ms | 12.0 ms | 115 ms | 100 MiB |
| Cursor, Rust side only | 0.05 ms | 0.6 ms | 6.5 ms | 1 MiB |
| Cursor, page's parse (today's code, in Node) | 1.8 ms | 17.3 ms | 181 ms | not measured |

The cursor's 101 round trips and its pauses for the page's frame are not in the table, so it is slower
than 188 ms in the app. It also needs 5 commands, sessions with two time limits, and refuses when the file
grows while it reads. The one pass answers a handful of rows. Tail-only (0.08 ms) loses because it cannot count.
At about 1 GB/s a 5 s deadline is reached near 4 GB; cold-cache reads were not measured.

- **Complexity**: O(file bytes) time, O(rows kept + longest line) memory. Ask the budget once per 256 KiB,
  about 0.3 ms. Out of time is `Halt`, never a partial count.
- **A newer line**: `v` a whole number above 1. Counted in `newer`, never shown as a row and never dropped
  silently. No JSON, no `v`, no `at`, or over 1 MiB: `damaged`. A last line without its newline that does
  not read whole is being written: neither.
- **Both logs use the same pass.** 4,000 activity lines are about 1 ms, so no tail variant is built.
- The prototype reads the repository's 10-line fixture as 8 requests, as the page's contract test does [M].

```rust
#[wire(output)] pub struct SentLog { pub rows: Vec<SentRow>, pub total: Count, pub newer: Count, pub damaged: Count }
#[wire(output)] pub struct SentRow { pub sent_at: Moment, pub to: String, pub purpose: SentPurpose,
                                     pub what: SentWhat, pub ended: SentEnded }
#[wire(output)] pub enum SentEnded { Ok, Denied, Error, Open, Unknown }
#[wire(output)] pub enum ActivityLog { Absent, Read { entries: Vec<ActivityEntry>, newer: Count, damaged: Count } }
```

`SentWhat` carries what `audit-labels.ts` shows: passages, a model download, a question's length, pasted
length or vault length. An unreadable file is a failure, not a variant.

**The closing line (S28e).** A request's line gains `"id"`; its end is appended:
`{"v":1,"at":…,"closes":"<id>","outcome":…,"httpStatus":…,"responseChars":…,"durationMs":…}`.

- No `provider` on it: an older Atlas skips such a line [R: `parseRecord`] and shows the request once, as
  "unknown", not twice. `v` stays 1.
- The fold applies an end to the kept row with that id. An end whose start is no longer kept adds no row.
  An embedding or download run keeps today's `run`/`close` lines and today's own row in that case.
- The lock is held for one append, not through the network send, so two requests at once no longer meet
  `audit-log-busy`.
- Both writes end with `sync_all`. `VaultSidecar::append_line` does not sync, so it does not fit as it is.
- End a cut last line with a newline first. Today `reserve` does not [R], so after a crash mid-line the
  next request's record would be glued to the broken one.
- If the end cannot be written, the call fails as today. The request then reads "unknown", which is true.
- This changes a file people keep in Git: it needs a decision record.

States the fold's proof covers: two requests in flight, a crash before the end, older lines, a line cut at
every byte, newer and damaged lines, an end without its start. Not covered: two builds writing at once
(excluded: `flock` still orders them, but a new build's end can wait on an old build's send), Windows locks
(S28e must run on the Windows runner), a file restored from a backup between start and end (reads
"unknown"). Two mutants, "an end closes the last row" and "a cut line is damage", fail 2 and 1 tests [M].
A reader that always answers "out of time" would pass the memory bound, so a test asserts the counts.

### The failure object for reads

```ts
interface OperationFailure<Code> { code: Code; class: FailureClass; retry: Retry }
type Retry = { kind: 'never' } | { kind: 'after'; afterMs: number } | { kind: 'ask' };
type Reply<Value, Code> = { kind: 'ok'; value: Value } | { kind: 'failed'; failure: OperationFailure<Code> };
```

- Keep the seven classes. They exist; reads use six (`superseded` has no user yet). Fewer would be
  undone by S10.
- `details` and `requestId` are not sent yet: no read has a detail, and an always-empty field is a promise
  no test can hold. S10 adds both; page and Rust ship together, so adding them breaks nobody.
- `invalid-input` never carries serde's message, which can quote the value.
- `retry` is computed in one place in `act-door` from the class. `afterMs`: 250 for `starting`; for
  `deadline-passed`, a new `const ASK_AGAIN: Duration` on `Fetch`, default 60 s, 1 s for the command line.
  Those are S05a's own two pauses, moved.
- Rust rejects with the object; `call` alone turns value or rejection into a `Reply`.
- `late-read.ts`: `inTime(reply)` returns the value or `{ late: afterMs }` when `retry.kind === 'after'`.
  `DEADLINE_PASSED` goes. `readUntilInTime` keeps `pauseMs` only for a partial answer. After 10 s of
  `starting` in a row it reports a failure, so nobody waits for ever.
- Losing: **`catch` with a typed error**: TypeScript types a caught value `unknown`, so a forgotten case
  compiles. **A code only**: the page keeps the rule about which codes come back.

### The twenty wire rules

A new proc-macro crate `wire-shape` (about 150 lines in the sketch; `syn` and `quote` are already in the build): the
author writes `#[wire(input)]` or `#[wire(output)]` and may write no serde or ts word. Traits `WireInput` and
`WireOutput` in `atlas-contract` bound every field, and `Query`/`Fetch` bound their input and output.

| Rules | How | Evidence |
|---|---|---|
| R-SER-1, 2, 3, 4, 9, 10 | the attribute writes the spelling and refuses any other | [M] |
| R-SER-5, 6, 8 | the bound: no `Option<Option>`, `u64`, `HashMap`, `Value` or `PathBuf` | [M] |
| R-NAME-9, R-NAME-12, R-VAL-2 | the attribute and the bound: no text id, no quantity without its unit, no bare text in an input | [M] |
| R-SER-7 | `Moment`, a parsed RFC 3339 type; its field ends in `_at` | name rule [M], type [G] |
| R-VAL-4, R-ERR-3 | the failure is a `&'static str` code and a class: no text can leave | [R] |
| R-VAL-1 | the check that exists: `act-door/tests/structure_rules/inputs.rs` (S04 part 3b), plus one malformed frame | test |
| R-VAL-3 | drop: no S28 input has a number to clamp. S10's first bounded text brings it back as a type | - |
| R-TEST-3, R-PAGE-3, R15 | drop: generated types already refuse a wrong fake at compile time, and R15 only counts | - |

14 wrong shapes were each refused and the control compiled [M]. Losing: **a generator test that walks the
shapes**: it reports after the fact, needs a parser of its own, and must be kept in step with serde.

Costs and gaps:
- The input and output types of Running's 12 fetches [M, grep] predate the rules. They go in one list,
  `spelled_before_the_rules!(…)`, held by `shrinking-lists.toml`. Do not rename their wire fields.
- A type alias hides a unit from the name rule, and `id: u32` passes. Review holds these.
- `impl WireOutput for` by hand is an escape: allow it only in `atlas-contract`, the two `Asked…` files and
  the list, by one line in `structure_rules.rs`.
- The macro emits `cfg(feature = "typescript")` into the app crate, which warns [M]. Fix, compiled:
  `[workspace.lints.rust] unexpected_cfgs = { level = "warn", check-cfg = ['cfg(feature, values("typescript"))'] }`.
- `syn` without `extra-traits`: compare fields with `matches!`, or it builds only in some builds [M].

### What is left in TypeScript

| File | After S28 |
|---|---|
| `llm-audit-log.ts` (335 lines) | deleted; the path constant moves beside `AuditSection` |
| `tauri-audit-source.ts` | deleted |
| `agent-activity-log.ts` | parser deleted; `toSlugTarget` and `activityEntriesOf` stay (view) |
| `agent-activity-status.ts` (312) | parser deleted, and `reviewMode`, `reviewTarget`, `proof`, `refreshRequest`, `errorMessage`, `sourcePath`, which nothing outside it and `vault-sidecars.ts` reads [M, grep]. Rust answers `updatedAt` and `staleAt`; the page keeps only its timer |
| `map-check-result.ts` | `parseFinishedMapCheck` deleted; `replace` stays until S19 |
| `round-ledger.ts`, `map-check-run.ts` | parsers deleted; `checkedNothing`, `recheckUndonePaths`, line building and `append` stay until S19 |
| `round-record.ts`, `round-store.ts` | unchanged until S19 |
| `connector-record.ts`, `connector-store.ts` | unchanged until the slice after S10 |

## Slices, in landing order

Each works alone. S28a and S28b need S05a merged; none needs S29a, but S28c shares `stored_format.rs` with it.

| Slice | Does | Owns | Red first |
|---|---|---|---|
| **S28a. One wire spelling** | `wire-shape`, `WireInput`/`WireOutput`, `Count`, `ByteSize`, `Millis`, `Moment`, `Subject`; the old list; `operation:new` templates | `crates/wire-shape/`, `crates/atlas-contract/`, `act-door/tests/operation_templates/`, `structure_rules.rs`, `Subject` in `work_status/operations/` | the 14 refusals as `compile_fail` doc-tests in `wrong_additions.rs`, with their control |
| **S28b. The failure object** | reject with the object; `Reply` from `call`; `late-read.ts` acts on `retry` | `act-door/src/failure.rs`, `transports/page.rs`, `atlas-client/`, `lib/work-status/` | a late read whose code the page does not know is asked again |
| **S28c. A named vault, and the activity log** | `AskedVault`, `standing`, `initialize` on every path, `read_with`, `vault-records` with `log` and `activity`; `vault_activity_log`; deletes `read_vault_text_tail` | `src/vault/{asked_vault,operations*,grants,read}.rs`, `lib.rs`, `vault-records/`, `vault_sidecar.rs`, `agent-activity-log.ts`, `vault-sidecars.ts` | an unread gate answers `starting`; a `v:2` line is counted |
| **S28d. The sent log** | `vault_sent_log`; deletes five commands, `audit_read*`, two page files; one line in `AuditSection` when `newer > 0` | those files, `use-ai-connection.ts`, `ui/model-connections/`, `webview_verify/` | a `v:2` line is counted on the screen; the fixture reads as 8 |
| **S28e. The closing line** | appended end; decision record; fixture and MCP docs | `llm_audit.rs`, `llm_audit/`, the shared fixture | two requests in flight both get their end; a cut last line does not swallow the next |
| **S28f. Ledger, check result, heartbeat** | three fetches, the newer-file guard, the test "the page parses no vault file" with a list naming only connectors, rounds and schedule | `vault-records/`, `save_over.rs`, `library-round/model/`, `agent-activity-status.ts`, `use-rounds-runner.ts` | a newer `map-check-result.json` survives a finished check byte for byte |

S28d must land before S28e. S28f can go beside S28d, apart from `vault-records/src/lib.rs`.
Size: at most a day each [G]; S28b is the least certain, because it changes about 12 wrappers and 10 hooks.
**Later**: a connectors slice after S10; rounds and schedule in S19.

## Traps

- Input decoding runs on the main thread [R]: `AskedVault` must touch no disk there.
- `finalize` rewrites the last line in place until S28e, so S28d can meet a cut one. If the last line is
  unended, read once more, then answer.
- Other callers of what goes [M, grep]. The five audit commands: `tests/e2e/desktop-rail-arrival-harness.ts:1170-1203`
  and `src-tauri/src/webview_verify/audit_read_verify.js`. `read_vault_text_tail`: the same harness at 1267,
  `tests/helpers/library-bridge.ts:464`, `scripts/download/gateway-capture/native-bridge.mjs:194`.
- An `at` that is no date is shown raw today; with `Moment` the line counts as damaged.
- `appendToLedgerText` keeps earlier lines as text. Do not "tidy" it into parse and write: it would drop
  newer lines.
- The workarounds module has a `call` of its own; it is not the catalogue's.

## Corrections to the package

| Where | Says | Should say |
|---|---|---|
| `docs/architecture/migration.md:193` | `audit_read.rs` reads "the two logs", "four commands" | it reads `llm-audit.jsonl` only, by five: prepare, begin, pull, finish, cancel; `activity.jsonl` uses `read_vault_text_tail` |
| `migration.md:192` | six files are "read, written and checked" in S28 | the split under "Writes", with a new slice after S10 and S19's row owning the two round files |
| `migration.md:196` | a path enters only as a `RelativePath` | the page sends a vault; no operation of S28 takes a path in it |
| `migration.md:196`, "Deletes" row | eight page parsers | S28 deletes six; `connector-record.ts` and `round-record.ts` keep theirs |
| `detail/errors.md:80-90`, `page-joint.md:232` | the object has `details` and `requestId` | both arrive with S10 |
| `detail/rulebook.md:129` and rows R-VAL-3, R-TEST-3, R-PAGE-3, R15 | planned, S28 | withdrawn, as "The twenty wire rules" says; the other "generator test" rows become "type" |
| `src-tauri/app-files.toml:549` | `agent-activity.json` is a `record` | `scratch`: rewritten in each turn, stale after five minutes, read by the same build's server |
| `newer_cases.rs`, `NO_CASE_YET` | eight wait for S28 | connectors waits for the new slice; rounds and schedule for S19 |
| `detail/persistence.md:133,135` | today's faults | update as each slice lands |

## What would prove this wrong

- A cold 10 MB sent log takes over 1 s in the installed app: the count then needs a kept index.
- S10 changes `Reply` or the classes for acts: S28b was too early.
- More than three new types need a hand-written `impl WireOutput`: the attribute is too narrow, and the
  generator test was the better choice.
- S19 is put off for long: the ledger and result are then written in TypeScript and read in Rust, two
  halves that can drift. Until then a round-trip test feeds the page's lines to the Rust reader.

## Not measured

Cold file cache, WebKit instead of Node, Windows, the real app crate's build time with the macro, the
failure-code union per operation, `Moment`, `Subject`, `read_with`, and the appended writer with its locks.

## Revisions

- 2026-12-24: written before the build, from a compiled sketch and measurements on one Mac.
- 2026-12-24, the lead's additions when accepting it:
  - S04 part 3b judges inputs from the source (`act-door/tests/structure_rules/inputs.rs`). S28a must
    teach it that `#[wire(input)]` means "read, and closed", with a planted case; otherwise it refuses
    every new input or goes blind.
  - A write that waits for S10 or S19 keeps its page parser until then. No slice adds a second parser of
    the same file in the other language, except the ledger and the check result, whose round-trip test
    feeds the page's lines to the Rust reader.
- 2026-12-24, S28a as built. Where this list and the text above differ, this list holds.
  - What the attribute writes names serde and `ts-rs` through `atlas-contract`, not through the crate it
    stands in. So no crate needs a `typescript` feature or either dependency for a wire type, and the
    `unexpected_cfgs` line under "Costs and gaps" is not needed.
  - `Subject` owns its text (`Subject`, not `Subject<'a>`): the door copied it at once anyway.
  - A struct around one value is a shape too, `#[wire(output)] struct RoundId(String);`. Without it the
    refusal of a text id had nothing to send its author to, but a trait written by hand.
  - An enum with a variant `Unknown` or `Absent` is not `Definite`, so `Option<Reading>`,
    `Option<SentEnded>` and `Option<FinishedCheckRead>` are refused: the page never has two words for
    nothing.
  - Two more refusals: an input's variant without fields beside one with them, which would take any
    field, and `Vec<String>` named `…_ids`. The shapes held are 23, not 14. Two of the
    sketch's 14 did not compile before the attribute either and were replaced: a second
    `derive(Serialize)`, by a `derive(Deserialize)` on an answer; an answer used as an input, by a part of
    an input that is open.
  - `Moment` reads with the parser that was in `answer-format`, now in the crate `iso-time`, so the
    contract carries no collation tables. It refuses a date alone, a time without its offset and an
    offset no clock has. `after(Millis)` makes S28f's `staleAt` without a text between. The three quantities are answers only: no input takes one yet.
  - Three of Running's twelve inputs already met the rules and use the attribute; nine inputs and nine
    answers stand on the list.
  - The scaffold's fetch shows no folder: a read of one takes it as its domain's `Asked…`
    type and names it in `subject`.
  - A failure's `code: &'static str` crosses, so S28b's failure object can be an `#[wire(output)]` type in
    `atlas-contract`. A type with a parameter still cannot.
  - No number with a fraction crosses yet. Running's `cpu_cores` needs a type that is always finite when
    it leaves the old list.
  - S28c implements `WireInput` and `Definite` by hand on `AskedVault`, as `AskedRepository` does, and
    adds its file to `BY_HAND` in `act-door/tests/structure_rules/wire_types.rs`.
  - `ActivityLog` as drafted cannot say that it was cut; S28c settles that.
  - A read answered `starting` would be told as "this folder did not answer in time", which is false:
    S28c, whose operations are the first that can answer it, settles that sentence.
- 2026-12-24: S28b, as built.
  - `code` is a `string` on the page: a wire type takes no parameter, and the page tells
    nothing apart by its code. `Reply` is written by hand around the generated `OperationFailure`.
  - `createJudge()` gives each read its own judge, which names what a reply means and adds up the pauses
    under a second waited in a row: past ten seconds of them, whatever the code, the read has failed.
    Time in which nothing was asked does not count. The hooks share the judge and no loop: each keeps
    a pace of its own. The board alone changed one: it repeated a failed read at each look, about every
    second, which nobody had chosen, and now waits the five seconds of a refused one.
  - A read with nothing to ask (outside the app) answers `ok` with `null`, as before.
  - No operation answers `starting` yet. The bound holds for the first that does.
  - A command's reading has no final failure, since its card would have neither Allow nor Deny: its
    screen gives `readUntilInTime` a pause for that.
  - A choice of session names that was lost is sent again before the next ask, and no list is asked for
    until it arrived. The other switches are not: after a lost "off" the page stops asking, or asks
    with `steps: false`, so what Rust holds ends within 10 s, while the list goes on being asked for.
    The menu tells a fault inside Atlas apart from one of Claude Code, and promises
    no other try once the programs are read no more. That sentence follows the board's own `stopped`,
    not a `retry`: the list's `refused` is an answer.
- 2026-12-24: S28c, as built. Where this and the text above differ, this holds.
  - `ActivityLog` does not say that it was cut. No reader treats a cut log otherwise than a whole one:
    the bell, *Needs you* and the notice of what an outside program changed always took the last 50
    entries, with no word of more. The two counts are of the whole file.
  - `each_line` answers `Pass<()>` (`ToTheEnd`, `OutOfTime`) in place of `ReadTo`, and so does each log's
    fold: one that ran out of time has no value to hand on. A blank line is no line.
  - The sentence "this folder did not answer in time" stays. It is said of Running's reads, and none of
    them can answer `starting`: `vault_activity_log` alone can. Nor can a person meet it there:
    `initialize` is the first line of the app's setup, on one path for every launch, and setup ends
    before the first ask is taken from the same thread.
  - The log is never answered `busy`. The catalogue decides it: an ask waits for its turn within its
    deadline and is then told `deadline-passed`.
  - Every failure of the log is "could not be read" on the page, as before, but one: a folder that is
    gone has no log, as before.
  - No reader needs "only what is new": each takes the last 50 entries at each look.
  - A `.ontology-atlas` or a log that is a link is refused now, as every other sidecar read refuses it.
    The tail followed one that stayed inside the vault.
  - A log line that is no UTF-8, or whose `at` is no moment, is damaged. A damaged or newer line no
    longer takes one of the 50 places.
  - The number of lines a newer Atlas wrote reaches the page and no screen says it. It belongs in the
    bell's inbox, under the history, where "could not read the log" stands.
  - The browser fakes ask `site-data serve` for the log, so the page's fakes hold no parser either.
- 2026-12-24: S28c, after its review. Where this and the text above differ, this holds.
  - A read is `Changed` when it met the file's end before the size the file was opened at, judged as it
    reads: the size asked afterwards missed a file that was cut and grew back. A pass that stopped for
    time stays late. Not told: a file cut and grown past the reader's place between two of its reads.
  - `GrantedVault::read_record` reads a record once more when it changed, within the same time.
  - The last 50 entries may weigh 4 MiB together. The longest line the server writes, a batch of 50
    relations with a reason of 300 characters each, is about 60 KB. Heavier ones are planted: the log
    is then "could not be read", as a shorter list would not say what it lacks.
  - The grant is asked before the disk for every folder the page names, and a granted vault swapped for
    a link is refused. The sidecars of the server and of the crates it shares with the app
    (`project-meaning`, `project-source`, `saved-constellations`) are not held to the second: the server
    is given a vault by any path.
- 2026-12-24: S28d, as built. Where this and the text above differ, this holds.
  - Five rows cross, as many as the list shows, and a run that closed takes one of them: today's list
    took the last five lines and could show fewer. A run's end is matched to its start by the id.
  - Damaged lines are told on the screen beside the newer ones. This list is how a person checks what left
    the computer, and a line nobody can read may be a request. A log with only such lines says
    how many they are and gives no count of transfers: neither "0" nor "nothing sent yet" is known.
  - A last line without its newline that does not read is damaged too, once a second read finds it still
    cut: the app writes a request's line whole before it sends, so a line that stays cut is most likely a
    request whose end was being written.
  - A line whose `at` is no moment is damaged. No Atlas wrote one. The person loses its host, purpose and
    outcome in the list, and is told that a line is missing from it.
  - A name over 4 KiB, the most the app sends, makes its line damaged, which bounds the answer. No
    question, note or tool name crosses.
  - The writer changed with it, ahead of S28e. `finalize` cut the whole reserved line and appended the
    longer one, so a read, a crash or a full disk between the two left a log without the request, and a
    folder's first request read as "nothing sent yet". It now takes off the closing brace alone and appends
    from the comma: whoever reads in between meets a line without its end, reads again, and otherwise counts
    it as damaged. A finished line has the same bytes as before. An outcome that does not only add to the
    reserved line cuts nothing and fails. A write that
    fails puts the brace back, since an older Atlas appends without looking at how the file ends. A request
    reserved after a line left cut (a crash) starts a line of its own.
    The closing line of its own stays in S28e.
  - A run's end whose start is in no line above is counted as a request, so the count is never below the rows.
  - An amount that is missing or is no whole number makes its line damaged; the page used to say 0. Every
    build since the first (`050a5f5d03`) wrote both amounts of `scope` on every line, and since the first
    embedding run (`c5b2d4dca6`) all of a run's amounts on its two.
  - Failures: `sent-log-changed`, `sent-log-unreadable`, and those of the vault. The three sentences of the
    page are as they were.
  - The path constant is in `src/shared/lib/llm-connection/sent-log.ts`, as the chat names the file too.
- 2026-12-24: S28e, as built. Where this and the text above differ, this holds.
  - The format is as designed. The two lines of a run keep their `run` and get no `id`; the end of a run is
    written whole, in one append, where it was a line and then its outcome.
  - The end line also names the `host`. An end whose request is in no line above is a request of its own in
    the count and the rows: its host, its time and its outcome are told, and its purpose and amount are
    `unknown`, which the page says as not recorded. An end whose row is no longer kept adds nothing, and of
    two ends of one request the first holds. A request's line below its end, as a merge can leave it, fills the
    row the end made. To tell these apart the fold keeps a hash and a state for each
    request with an id, a few bytes each, where it kept the ids of open runs.
  - An end that cannot be written has a code of its own, `audit-end-failed`, since the sentences of the
    other log codes say that nothing was sent. The key and address checks, Jev and the briefing do not show
    such a result and say why, and so does an agent turn or a Compile whose model check ended so; one whose
    question was answered says `answer-unrecorded`; a download is
    `auditEndFailed`. A search by meaning shows its answer: the request is in the log since before it left,
    and that search has no place to say more. The failure goes to the app log.
  - The lock is asked for until a time is up, with a growing pause: two seconds before a send, fifteen for
    an end. A question's end waits at most two, inside the ten seconds a question may take in all. On
    Windows the open is asked again too, while a scanner or a sync client lets nobody write. The older 13 ms was for a
    lock held through a send. Release 2.17.13 still holds it so, and an end can wait for that build's request.
    The app's own list of reserved logs is gone: the file's lock excludes two writers of one process too.
    That list also hid that macOS can answer one of two callers creating the log at once that there is no
    such file, so the first two requests of a folder could lose one; the open is now tried again.
  - A part of a line that a full disk let in is taken back, the one cut the writer makes, of its own bytes
    under its own lock: release 2.17.13 appends to whatever the file ends with. A power cut in the middle of
    an append still leaves such a part, and that release would lose its next line to it, as it did before.
  - `tests/contract/security/sent-log-older-reader.contract.test.ts` reads the shared fixture with that
    release's own reader, kept word for word.
  - A build of S28d without S28e counts every end as a damaged line. No release has S28d yet, so the two
    ship together.
  - One agent turn at a time still sends on a folder (`VaultSend` in `llm/agent_turn/outbound.rs`). The log
    no longer needs that.
- 2026-12-24: S28f, as built. Where this and the text above differ, this holds.
  - Three fetches: `vault_rounds_ledger`, `vault_finished_check` and `vault_agent_heartbeat`. The ledger is a
    log, so its newer and its damaged lines are counted; the other two are one object and answer `absent`,
    `newer` or `damaged`. A newer file is told as newer past the size this build reads, too. The ledger's
    answer is the last 500 lines, the most the page keeps; the counts are of the whole file.
  - The ledger is as lenient as the page was: a word this build does not know costs its own field, and an item
    its own place in a list. The check result stays strict: anything unexpected makes the whole file damaged.
  - The guard reads the format of `map-check-result.json` at the rename and at the removal, not when the write
    begins, so a newer Atlas that writes in between keeps its file too. A blank, cut or damaged file is replaced
    as before. The heartbeat is scratch, so a newer one is replaced.
  - A screen says so: the run history how many runs a newer Atlas wrote, To recheck and the check's own run
    that the result was kept, and the bell that an agent at work may be missing. The check that was refused
    ends `failedRecord` with the code in `detail`, which an older build shows as any record not saved.
  - The page still writes the three files, with the same bytes. A line the page adds pushes the oldest out at
    500, and a newer line can be that one: the page may not parse it, and S19 takes the writing.
  - The wire holds words in kebab-case and the files hold them in camelCase, so the page has one table for the
    ends of a check and one for its rules, each `satisfies Record` of the generated type.
  - `tests/contract/vault-data/page-parses-no-vault-file.contract.test.ts` finds each module that reads a
    vault file and parses it, or hands it to one that does. Three of them wait for no slice: `analyses/`,
    `library-collections.json` and `acp-work.jsonl`, which S29 taught to keep a newer file. They are listed
    apart from the files of S19 and S30, so the plan can give them one.
  - No second parser is left in the tests either: they ask the `site-data serve` program, which runs the same
    readers.
- 2026-12-24: S28f, after its review.
  - A text the page had cut inside an emoji cost its whole line: the run left the history with its Undo, and a
    heartbeat cut so hid the agent. Half a pair now reads as U+FFFD, in the crate `whole-characters`, which
    took the place of the copies in `turn-engine` and `mcp-server`; the MCP server's own read of the heartbeat
    had the fault too. The page cuts on whole characters through `cutText`. Two readers of files another
    program writes still lose such a line, each shown by a probe: Claude Code's session records with the steps
    read on, and Improve's reader of the same files. (Both read through the crate since S33 part 2.)
  - The history says how many lines a newer Atlas wrote and how many are damaged, lines of the folder and not
    runs of a schedule. A schedule with no run to show says that one may be missing while either is above none.
  - A recheck runs on no unread history. It reads once more, and stays due while that fails.
  - A state of a hidden file goes only forward: a reading that began before the one shown is dropped.
  - A check's result and its counts tell `isFirst`, which the map check gained on main meanwhile.
- 2026-12-24: S28g, as built: the last files the page parsed.
  - What was the same for every read is said once. In Rust a file is a type with the trait `VaultRecord`: its
    path, its largest size, and what its bytes say. `RecordOf` reads it inside the vault, keeps the deadline
    and holds the one failure code, `vault-record-unreadable`, where each of S28f's three fetches had an enum
    with its sentences. On the page `toldRecord` gives the answer, `absent`, or `gone` or
    `unreadable` with the failure's own code, so a screen says that the time was up and not that the file is large; and
    `fileWord` turns a word of the wire into the file's own, so the two tables of S28f went.
  - One more such read, counted on the finished check, outside its parser and what the page makes of it:
    its operation file is 11 lines and was 76; 8 files name it in 13 lines by hand, and it was 17 files in 26;
    its failure has one shared sentence in each language and had four.
  - `vault_agent_work` reads `acp-work.jsonl`. The bell now says when that log was not read, as it does for the
    activity log. The page still writes the log and keeps a newer line by its first bytes, so its own lines
    begin with `v`.
    Main took the folder's path (`vaultId`) out of the line meanwhile (`7de6d5861e`). A line with it and one without it are
    one decision, so a write an older build left pending is ended by this one.
  - `vault_collections` reads `library-collections.json` with the judge the MCP server has, so the two
    cannot differ and the test that compared them is gone. Fields this build does not know cross to the page
    and back, and stay through a save. A file past 1 MiB is damaged, where it was a failed read; the screens
    say the same. A newer Atlas's file is told as newer past that size too.
  - `vault_analyses` reads `analyses/` with the MCP server's reader, which moved whole into the crate
    `analysis-archive-format`. It tells the newest 30 files, as the page did. A file a newer Atlas wrote was
    counted among the unreadable ones and has a sentence of its own now. A record whose text holds half of
    a character was read by the page and refused by the MCP server; both refuse it, and no writer makes one.
  - None of the three can be overwritten when newer: the set file and the work log are guarded at the write
    since S29, and an analysis is only ever made new.
  - The test "the page parses no vault file" has no exception but the files of S30 and S19.
  - How a read that can grow asks for a page is in
    [persistence](../architecture/detail/persistence.md), "A list asks for a page".
