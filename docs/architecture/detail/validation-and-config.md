---
title: "Validation, wire types and settings: what may enter, how it is spelled, where a setting lives"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Validation, wire types and settings

**In one minute.** Everything that enters Atlas's Rust code passes one sequence of checks, in one
order, at every transport, and a bad input is always the same failure: the code `invalid-input`
with the field, the rule it broke and the limit, never the value. A type that crosses a transport
is spelled by ten rules, so the page, an agent and a log line read the same JSON. A setting has one
home, one default and one way to change, and a file that outlives a build says its format and what
a reader does with another one.

The rules are listed in [rulebook.md](rulebook.md); they are argued here. The failure object is
[errors.md](errors.md)'s. How a file is written safely is [persistence.md](persistence.md)'s.
Marks: VERIFIED means read at commit `7cfd84fb46`; MEASURED means counted there on 2026-12-21.

---

## 1. Before the refactor, measured on 2026-12-21

| Thing | Today | Evidence |
|---|---|---|
| inputs that refuse an unknown field | 36 types (20 in the app crate, 16 in the crates) of several hundred | MEASURED `deny_unknown_fields` |
| what a command returns on a bad input | 231 of 294 commands return `Result<_, String>`; many strings are prose ("relative path must stay inside the selected vault", `granted-vault/src/scope.rs:12`) | MEASURED; VERIFIED |
| limits on inputs | about 40 named constants in about 25 files, each with its own failure code (`search-malformed`, `request-too-large`, `vectors-prefix-too-long`, `too-many-files`); the tool server uses `too_large` and `invalid_arguments` | MEASURED |
| an input over its limit | refused in most places; **clamped** in search (`vault-screens/src/open_vault/search.rs:38`, `.min`); **cut short** in two (`document-recheck/src/recheck.rs:39,42`, `computer-load/src/load.rs:42`) | VERIFIED |
| the size of one page call | no ceiling found; `write_vault_text_file` takes content of any size (`granted-vault/src/write.rs:232-242,246-269`; `write_vault_text_file` passes to `write_vault_text_file_checked`, neither checks the size) | VERIFIED |
| paths | 153 of 294 commands take a path as a `String`, none as a typed path; one gate (`granted-vault/src/granted.rs`) resolves and checks the grant, and answers with a `GrantedVault` or a `GrantedSource` | MEASURED |
| the grant gate before start-up finishes | refuses everything; only a test build answers yes, to a test that sets no grants (`granted-vault/src/grants.rs`, `is_granted`) | VERIFIED |
| 64-bit numbers | 22 fields forced to a TypeScript `number` by hand, each trusting "far below 2^53" | MEASURED `ts(type = "number")` |
| moments | two forms: 64 fields of epoch milliseconds, 38 of RFC 3339 text; two printers in `rfc3339-time` (`Z` and `+00:00`) | MEASURED |
| unions | tag names in use: `kind` 15, `ask` 4, `test` 3, `status` 2, `state` 2, `phase` and others; 31 untagged | MEASURED |
| absent values | `skip_serializing_if` on 300 fields, so the page sees `undefined`, `null` or a missing key for "none" | MEASURED |
| the page's stored keys | about 55 keys under seven prefixes; a test lists about 26 of them | MEASURED; `preference-storage-keys.test.ts:332` |
| settings Rust needs with no page open | four switches of Running are in-memory flags the page feeds from its own storage (`work-screen/src/work_status.rs:154,202,248,286`), so Rust forgets them at every start until a page loads | VERIFIED |
| format numbers in files | five spellings: `v`, `version`, `schema`, `contractVersion`, `analysis_schema`; three behaviours on another version, none written down as a rule | MEASURED |

---

## 2. One order of checks, at every transport

### 2.1 The order

| # | Step | Refuses with | Costs |
|---|---|---|---|
| 1 | **Size.** The frame is within the transport's ceiling | the transport's own refusal; nothing is parsed | a length |
| 2 | **Shape.** The frame parses as the transport's message | the transport's protocol error | one parse |
| 3 | **Name.** The operation exists in the catalogue *as this caller sees it* | `unknown-operation` | a lookup |
| 4 | **Input.** The input decodes into the operation's input type: no unknown field, every type right, every string, number and list within its limit, every path lexically clean | `invalid-input` with `field`, `rule`, `limit` | one decode, no I/O |
| 5 | **Authority.** The dispatcher admits the caller for this operation | `not-allowed`, or a card | a table cell |
| 6 | **World.** A path is resolved inside its grant; a target is verified | `invalid-input` with rule `outside-grant` or `not-found`; `target-gone`, `target-changed` | I/O, in the owner or the act door |

**R-VAL-1. Every transport runs these steps in this order, and steps 3 to 5 are the dispatcher's,
not the transport's.**

*Why this order.* (a) Authority first: the caller would learn nothing from a bad input, but a
refusal could not say what it was refusing, and the authority check needs a decoded target.
(b) World first, as today's commands often do (`GrantedVault::named` is the first line of many): a
caller who is not allowed could probe which paths exist. (c) Chosen: cheapest first, nothing about
the disk is revealed before the caller is admitted, and step 3 uses the caller's own view of the
catalogue, so an agent cannot learn that an operation it may not call exists.
*Held by.* The type: a transport holds only `Catalogue::ask(caller, name, bytes)`; it cannot reach
an operation's input type. Suite: one table of bad frames, run against every transport
(testing.md, section 2), fails if two transports answer one bad input with different codes:
"[R-VAL-1] the turn socket answered `not-allowed` where the page answered `invalid-input`: a
transport calls the dispatcher and checks nothing itself".

### 2.2 The four transports, and the three other ways in

| Way in | Size ceiling (step 1) | Shape (step 2) | Steps 3 to 6 |
|---|---|---|---|
| **page invoke** | vc-1, per operation | the framework's message | the dispatcher |
| **turn socket** (an agent's turn tools) | vc-2 per line | one JSON line | the dispatcher, with the caller minted from the peer |
| **tool server, stdio** | 10 MiB unread (today, `protocol/mod.rs:56`) | JSON-RPC | its own tools: its own `normalize_tool_arguments` (today, `dispatch.rs:315-356`), which already does step 4. Turn tools: the dispatcher, through the turn socket |
| **keeper socket** | vc-3 per frame | the keeper's framed wire | none: it carries bytes the engine has already checked, and the keeper reads none of them |
| a deep link | 4,096 bytes of payload (today, `deep_link.rs:23`) | one scheme, one destination, one key | becomes one act through the dispatcher; today it is logged and dropped on any refusal, which stays |
| a second launch | arguments are ignored (today, `lib.rs:205-207`) | none | none; stays |
| dropped files | 20,000 files, depth 8 (today, `source-library/src/library/dropped.rs:24-28`) | paths come from the OS, never from the page | become one fetch's input; the caps become limits |

A line from an agent program is not an input in this sense: it is read by the adapter under its
own ceiling (16 MiB a line today, `MAX_LINE_BYTES` of `agent-setup`), and what it asks for is judged by
`turn-judge`.

### 2.3 Input types carry their limits

**R-VAL-2. An input field's type states its limit. A bare `String`, `Vec<T>`, `u64` or path in an
input is refused.**

```rust
#[wire(input)]
pub struct NoteWriteInput {
    /// The note, relative to the vault's root.
    pub path: RelativePath,            // lexical: no `..`, no root, no NUL, no `\`; at most vc-6 bytes
    /// The whole new text.
    pub text: Text<{ limits::NOTE_BYTES }>,
    /// What the caller last read, so a changed file is not overwritten.
    pub expected: ContentHash,
}
```

| Type (in `atlas-contract`) | Accepts | Rule named on refusal |
|---|---|---|
| `Name` | one line, 1 to 200 characters, no control or invisible formatting character, no space at either end | `missing`, `too-long`, `bad-characters` |
| `Text<N>` | UTF-8 of at most `N` bytes; control characters other than line feed and tab refused | `too-large`, `bad-characters` |
| `List<T, N>` | at most `N` items | `too-large` |
| `Count`, `ByteSize`, `Millis` | a whole number from 0 to 2^53 − 1 | `out-of-range` |
| `Ranged<MIN, MAX>` | a whole number within the two bounds | `out-of-range` |
| `RelativePath` | a path of normal parts only, at most vc-6 bytes | `bad-characters`, `too-long` |
| an id newtype (`AgentId`, `ProcessKey`) | the id's own form | `wrong-type` |
| a closed enum | one of its kebab-case names | `wrong-type` |

The nine rules a refusal can name are closed: `missing`, `unknown-field`, `wrong-type`, `too-long`,
`too-large`, `out-of-range`, `bad-characters`, `outside-grant`, `not-found`.

*Why.* (a) Check in the handler, as today: about 40 constants in 25 files with 15 different codes,
and the tool definition an agent reads cannot state a limit the type does not know. (b) A schema
file beside the type: a second place to keep in step. (c) Chosen: the type is the limit, so the
decode enforces it, the generated JSON Schema states it to an agent, and the generated TypeScript
names it. `Name`'s rule is the tool server's `require_non_blank` (`dispatch.rs:360-392`), moved
into a type.
*Held by.* The type: `#[wire(input)]` bounds each field by `WireInput`, which a bare `String`, `Vec` or
`u64` does not have, so the input does not compile. `Text<N>` came with `gray_area_change` and
`List<T, N>` with `cited_code`; `Name` and `Ranged` land with the first input that takes one.

**R-VAL-3. Withdrawn: no input has a number to clamp. The first that does brings the rule back as `Ranged`,
whose decode refuses what is outside its bounds.**

**R-VAL-4. A bad input is one failure: `invalid-input`, with `field` (a JSON pointer), `rule` and
`limit`. It never carries the value.** The value may be a secret or megabytes long, and an agent
already has it. One code lets the page and an agent handle every bad input with one branch; the
fifteen codes of today become one. Today it carries none of the
three either: `field`, `rule` and `limit` come with the first failure whose sentence needs a value. *Held by.*
The door's suite: what is told of a bad input is its code, its class and its retry.

### 2.4 Paths

**R-VAL-5. A path enters as a `RelativePath` under a named grant, or as a root the person picked.
It is checked lexically at decode and resolved inside its grant by the port that opens it, without
following a link out. Nothing else resolves a path.**

```
decode (no I/O)      RelativePath: normal parts only            -> invalid-input / bad-characters
admit                the caller may use this grant              -> not-allowed (needs: folder-grant)
the port (I/O)       confined-files opens each part no-follow   -> invalid-input / outside-grant
                     and checks the real path is inside         -> invalid-input / not-found
```

*Why.* (a) Resolve in the handler with `canonicalize`, as 66 call sites do: it follows links, and a
check followed by a later open can be raced. (b) Trust a lexical check: a link inside the vault
can point out. (c) Chosen: the open is the check (`directory_handles.rs:47-69` already opens each
part with no-follow), and a query, which has no port, cannot touch a path at all.
*Held by.* The type: a bare text is no input, so a folder enters as an `AskedVault` or an
`AskedRepository`, whose text is private; only the check of the grants makes a `GrantedVault`, of an
`AskedVault` or of the text an older command takes, and only that opens the vault's records. The lints: `clippy.toml` refuses `canonicalize` outside
`verbatim`, and a `VaultRoot` or a `VaultSidecar` opened outside `GrantedVault` and `GrantedSource`, and the family lint file sends every open
to `confined-files`. The grant is asked before the disk: a relative path, or a share or a device outside
every grant, is refused unlooked-at (`may_look_at` in `src-tauri/crates/granted-vault/src/scope.rs`), as asking about a
share signs the person in to its host. A granted folder is kept by its real path
(`VaultSidecar::of_real_path`, `VaultRoot::of_real_path`), so its records, a listing and a file named in
it are refused once a link has taken its place. A file already listed is read without asking again. `RelativePath` lands with the first operation that takes one.

**R-VAL-6. Until the grants are read at start, every path is refused with `starting`.** The older
commands answer "not granted" until then. A launch that cannot name its data folder has read them too,
and grants nothing. *Held by.* A test that asks before `initialize`
(`src-tauri/crates/granted-vault/src/asked_vault.rs`).

---

## 3. What each transport's limits are

The numbers live in the integrator's table. This file names what must have one.

| Limit | Today | Proposed | Why this number |
|---|---|---|---|
| one page call's input (vc-1) | none | 1 MiB, or the operation's own named limit | the largest honest input is a note; notes are refused above their own limit |
| one turn-socket line (vc-2) | 8 MiB for the two RPC line readers (`vault-agent/src/vault_agent_tools.rs:50`) | the same | kept |
| one keeper frame (vc-3) | none (no keeper) | one agent line plus a header | the agent line's own ceiling decides |
| a `Name` | 200 characters (tool server, `size_caps.rs:13`; `vectors/commands.rs:25`) | 200 | kept; two places agree today |
| a search text | 4,096 bytes (`vault-screens/src/open_vault/search.rs:40`) | the same | kept |
| a `RelativePath` (vc-6) | 1,024 bytes in one reader (`code_reader/refusal.rs:5`), 4,096 in search | 1,024 | the lower of today's two; a path longer than this is not a note's |
| a note's text | 24,576 bytes through the tool server (`size_caps.rs:15`); none through the page | per operation, named | the two callers differ on purpose: an agent's write is capped, a person's is not |
| a batch | 50, 20, 50, 256, 32 by family | per operation, named | kept |

---

## 4. Wire types: ten rules

A **wire type** is a Rust type that crosses a transport or is written to a file Atlas reads back.
One spelling, so the page, an agent's tool schema and a log line agree.

| Id | Rule | Why, and what was rejected |
|---|---|---|
| **R-SER-1** | Field names are camelCase. A quantity says its unit (`…Ms`, `…Bytes`, `…Count`); a moment ends in `At`; an id ends in `Id` | 665 of about 720 `rename_all` uses are camelCase today. Rejected: snake_case on the wire (the page would rename every field) |
| **R-SER-2** | An enum without data is a kebab-case string | the spelling of failure codes; 52 uses today. Rejected: numbers (unreadable in a log) |
| **R-SER-3** | An enum with data is tagged inside, with the tag `kind`, kebab-case tag values and camelCase fields; variants are unit or struct. Never untagged, never serde's default form, never adjacent | `kind` is today's most used tag (15 of 60). Untagged (31 today) makes the reader guess by shape, and a new variant can be read as an old one. Rejected: a tag name per type (`phase`, `status`, `ask`: six names today, so every page switch is different) |
| **R-SER-4** | In an output an `Option<T>` is always present, as `T` or `null`, and means "known, none". No field is skipped. In an input an optional field may be absent or `null`; both mean none | 300 skipped fields today give the page three spellings of "none". Rejected: skip to save bytes (a row is small; a missing key is a silent bug) |
| **R-SER-5** | "Atlas cannot tell" is never `null`. It is `Known<T>`: `{kind:"known", value}`, `{kind:"as-of", value, sinceAt, basis}` or `{kind:"unknown", why}`, with one list of reasons in `atlas-contract`. `Option<Known<T>>` is refused; `Known<Option<T>>` is the one nesting | `null` for unknown is today's source of "none" on screen where the truth is "not read". The three values are errors.md's |
| **R-SER-6** | No raw `u64`, `i64` or `usize`. A quantity is `Count`, `ByteSize` or `Millis`: a JSON number checked below 2^53 when built. An identity (a hash, a process key, a revision compared only for equality) is an opaque string. A revision compared with `>` is a `Count` | 22 hand overrides today each trust "far below 2^53" in a comment. Rejected: every 64-bit number as a string (arithmetic on the page); `bigint` (not JSON) |
| **R-SER-7** | A moment for a person is an RFC 3339 UTC string ending in `Z`, in a field ending in `At`. A duration or an age is `Millis`. An awake-clock reading never crosses a transport | two forms and two printers today. An awake-clock value means nothing outside the process that read it (invariant I17). Rejected: epoch milliseconds for moments (unreadable in a log line, and it invites subtracting two clocks) |
| **R-SER-8** | A map is a `BTreeMap<String, T>`; no number with a fraction crosses until a type that is always finite does | sorted keys make a golden file stable; `NaN` is not JSON |
| **R-SER-9** | An input refuses unknown fields. `flatten` is refused in a wire type. An input field has no `default` other than rule 4's absent optional | serde documents that `flatten` and `deny_unknown_fields` do not work together; 50 uses today. A default in an input hides a caller's mistake |
| **R-SER-10** | No hand-written TypeScript type for a wire type, and no `ts(type = …)` override | 28 overrides today; each is a place where Rust and the page can disagree with a green build |

One exception to rule 9, stated once: **an operation's input refuses unknown fields, because its
caller is the same build; a file that outlives a build keeps them** (section 6).

*Held by.* The type. An author writes `#[wire(input)]` or `#[wire(output)]` and no serde or `ts` word:
the attribute writes the spelling, refuses any other, and bounds each field by `WireInput` or
`WireOutput` of `atlas-contract`. A wrong shape does not compile, and the error names the rule, the field
and what to write: `src-tauri/crates/atlas-contract/src/wrong_shapes.rs` holds each beside a twin that
does. An id is a type around one value, `#[wire(output)] struct RoundId(String);`. A trait of the wire
is implemented by hand only in `atlas-contract` and on the folders a caller names (`AskedVault`, `AskedRepository`).
An enum with a variant `Unknown` or `Absent` has its word for nothing, so an `Option` of it does not
compile either.

Running's types that crossed before the rules keep their spelling on one list,
`spelled_before_the_rules!`, whose names `src-tauri/shrinking-lists.toml` holds: a new one fails.

Review holds what the names cannot tell: a unit or an id behind a type alias, an id kept as a number, a
`Count` that is a duration (`waited: Count`), a number whose name has no unit or one the attribute does
not know (`_days`), a word for nothing that is neither `Unknown` nor `Absent`, and an answer that was cut
and does not say so.

---

## 5. Settings

### 5.1 One home each

**R-CFG-1. A setting has exactly one home, chosen by one question: who needs it when no page is
open?**

| Who needs it | Home | Written by | Examples |
|---|---|---|---|
| only the page, to draw | the page's own storage, through the one helper | the page | text size, panel widths, the last tab |
| Rust: it changes what Rust reads, starts or sends | `<app data>/settings.json` | Rust alone, through one act | the four Running switches, the update check, an allowance |
| it belongs to the folder and travels with it | a file under `.ontology-atlas/` in the vault | Rust, as a vault write | connectors, a map-check schedule |
| it is a secret | the OS keychain | Rust, through the secrets port | provider keys |

*Why.* (a) Everything in the page's storage, as today: Rust forgets the Running switches at each
start, and a standing job that runs with no window has no settings at all. (b) Everything in one
Rust file: every panel width becomes an act with a log line. (c) Chosen: the question has one
answer per setting, and the page's storage keeps only what a lost copy would not change in
behaviour.
*Held by.* One list, `settings` in `atlas-contract`: each row is a key, a type, a default and a
home. A generated-and-compared test: "[R-CFG-1] setting `sessionNames` has no row: add it with its
type, default and home". A page key not on the page's list fails the existing key test, extended
to all keys (about 55 today, 26 listed).

**R-CFG-2. A Rust-held setting is read by a query and changed by one act, `setting_set` or
`setting_clear`, of class Consent; a change raises the topic `Settings`.** Every Rust-held setting changes what Rust reads, starts or sends (R-CFG-1), so a run or an agent can never change one, its own allowance included (invariant I15); a preference only the page draws is the page's own. No operation reads the
file, and no page code writes a Rust-held setting into its own storage. *Why:* one way to read and
one to write is what lets a run, a test and the page see the same value. *Held by.* The
architecture test for file reads (only the settings owner names the file) and the lint that
already confines the page's storage to one helper.

**R-CFG-3. A setting always has a value: its default. The default of anything that sends, starts
or allows is off, with one exception: the update check ships on and can be turned off.** A missing
key, a value of the wrong type
and a value out of range each read as the default, and the second and third are counted and shown
in diagnostics. A setting is never "unknown". *Why:* a setting is the person's wish, not a fact
about the world; when the wish cannot be read, the safe wish is the default. The update check is
the one transfer that runs unasked and can be turned off (`.claude/rules/local-first.md`); a second
exception needs a decision record. *Held by.* A table test over the `settings` list.

### 5.2 The file, and how a setting changes shape

```jsonc
{ "format": 1,
  "settings": { "sessionNames": true, "updateCheck": "daily" },
  "kept": { "someNewerKey": 3 } }      // keys this build does not know, written back untouched
```

| Id | Rule | Why |
|---|---|---|
| **R-CFG-4** | A new setting is added with a default; nothing else changes. A removed setting's key is left in the file and ignored | adding must never need a migration |
| **R-CFG-5** | A setting that changes meaning gets a **new key**. The old key is read once into the new one by a line in one `renames` table, which names the slice that deletes the line | a value read under two meanings is the fault to avoid. Rejected: a format number raised per change (with about two releases a day, M9, the number would move weekly) |
| **R-CFG-6** | Unknown keys are kept on rewrite | a person who runs an older build after a newer one must not lose the newer one's settings |
| **R-CFG-7** | `format` rises only when the file's frame changes. A build that meets a higher number reads nothing, uses defaults, and does not write the file | the frame should never change; this is the stated behaviour if it does |
| **R-CFG-8** | A file that does not parse is set aside beside itself as `<name>.damaged-<time>-<pid>-<n>` and defaults apply; a damaged settings file is no consent. A set-aside copy goes after 30 days, except a grants record, which is consent evidence and is kept | today's rule for the grants files (`granted-vault/src/grants.rs:224-242`), kept: nothing the person may want is deleted while it can still matter |

*Held by.* A table test over committed old files (`fixtures/settings/*.json`): each must load to
the stated values and write back with its unknown keys: "[R-CFG-6] `kept.someNewerKey` was lost on
rewrite".

### 5.3 The page's own keys

**R-CFG-9. Every key the page stores is on one list, goes through the one helper, and a new key
starts with `atlas.`** Today there are seven prefixes; the existing keys stay as they are, since a
rename would lose every person's preferences. A feature that stands in one folder needs no line on the
list: its keys start with `atlas.feature.<id>.`, by which they are found when it leaves (S35). *Held by.* The key test, extended; a lint on a
direct `localStorage` call (2 files today, counted down).

---

## 6. Files that outlive a build

**R-SER-11. Withdrawn: folded into R-PERS-1, whose list declares each file's kind; what each kind
does with another format is [persistence.md](persistence.md), section 2.1.**

---

## 7. At the joints

| Joint | What crosses | The one form |
|---|---|---|
| the page to Rust | an input | steps 1 to 6; the generated TypeScript input type is exact, so a wrong field fails the type check before it fails at run time |
| an agent to Rust | the same input, as a tool call | the same steps; the JSON Schema is generated from the same type and states the same limits |
| Rust to the page | an output | the ten rules; `null` is "none", `Known` is "cannot tell" |
| Rust to a file | a setting, a log line | the same ten rules for names and values; the file's kind for its format |
| a bad input, to anyone | `invalid-input` | one code, three details, one page sentence per rule |

---

## 8. Numbers

This file's numbers (`vc-1` to `vc-12`) are in [quality-and-budgets.md](../quality-and-budgets.md), section 8, with the package's other numbers.
