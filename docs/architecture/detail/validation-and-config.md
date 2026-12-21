---
title: "Validation, wire types and settings: what may enter, how it is spelled, where a setting lives"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Validation, wire types and settings

**In one minute.** Everything that enters Atlas's backend passes one sequence of checks, in one
order, at every transport, and a bad input is always the same failure: the code `invalid-input`
with the field, the rule it broke and the limit, never the value. A type that crosses a transport
is spelled by ten rules, so the page, an agent and a log line read the same JSON. A setting has one
home, one default and one way to change, and a file that outlives a build says its format and what
a reader does with another one.

The rules are listed in [rulebook.md](rulebook.md); they are argued here. The failure object is
[errors.md](errors.md)'s. How a file is written safely is [persistence.md](persistence.md)'s.
Marks: VERIFIED means read at commit `7cfd84fb46`; MEASURED means counted there on 2026-12-21.

---

## 1. Today, measured

| Thing | Today | Evidence |
|---|---|---|
| inputs that refuse an unknown field | 36 types (20 in the app crate, 16 in the crates) of several hundred | MEASURED `deny_unknown_fields` |
| what a command returns on a bad input | 231 of 294 commands return `Result<_, String>`; many strings are prose ("relative path must stay inside the selected vault", `vault/scope.rs:12`) | MEASURED; VERIFIED |
| limits on inputs | about 40 named constants in about 25 files, each with its own failure code (`search-malformed`, `request-too-large`, `vectors-prefix-too-long`, `too-many-files`); the tool server uses `too_large` and `invalid_arguments` | MEASURED |
| an input over its limit | refused in most places; **clamped** in search (`open_vault/search.rs:32`, `.min`); **cut short** in two (`git/recheck.rs:34,37`, `work_status/load.rs:39`) | VERIFIED |
| the size of one page call | no ceiling found; `write_vault_text_file` takes content of any size (`vault/write.rs:200-217`) | VERIFIED |
| paths | 153 of 294 commands take a path as a `String`, none as a typed path; one gate (`vault/scope.rs`, 66 uses of `canonical_root`) resolves and checks the grant | MEASURED |
| the grant gate before start-up finishes | allows everything until `initialize` runs (`vault/grants.rs:17,342,368`) | VERIFIED |
| 64-bit numbers | 22 fields forced to a TypeScript `number` by hand, each trusting "far below 2^53" | MEASURED `ts(type = "number")` |
| moments | two forms: 64 fields of epoch milliseconds, 38 of RFC 3339 text; two printers in `rfc3339.rs` (`Z` and `+00:00`) | MEASURED |
| unions | tag names in use: `kind` 15, `ask` 4, `test` 3, `status` 2, `state` 2, `phase` and others; 31 untagged | MEASURED |
| absent values | `skip_serializing_if` on 300 fields, so the page sees `undefined`, `null` or a missing key for "none" | MEASURED |
| the page's stored keys | about 55 keys under seven prefixes; a test lists about 26 of them | MEASURED; `preference-storage-keys.test.ts:343` |
| settings Rust needs with no page open | four switches of Running are in-memory flags the page feeds from its own storage (`work_status/mod.rs:147,194,240,272`), so Rust forgets them at every start until a page loads | VERIFIED |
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
(b) World first, as today's commands often do (`canonical_root` is the first line of many): a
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
| **tool server, stdio** | 10 MiB unread (today, `protocol/mod.rs:56`) | JSON-RPC | its own tools: its own `normalize_tool_arguments` (today, `dispatch.rs:301-342`), which already does step 4. Turn tools: the dispatcher, through the turn socket |
| **keeper socket** | vc-3 per frame | the keeper's framed wire | none: it carries bytes the engine has already checked, and the keeper reads none of them |
| a deep link | 4,096 bytes of payload (today, `deep_link.rs:19`) | one scheme, one destination, one key | becomes one act through the dispatcher; today it is logged and dropped on any refusal, which stays |
| a second launch | arguments are ignored (today, `lib.rs:199-201`) | none | none; stays |
| dropped files | 20,000 files, depth 8 (today, `library/dropped.rs:22-24`) | paths come from the OS, never from the page | become one fetch's input; the caps become limits |

A line from an agent program is not an input in this sense: it is read by the adapter under its
own ceiling (16 MiB a line today, `acp/session/agent_process.rs:56`) and judged by the turn
engine.

### 2.3 Input types carry their limits

**R-VAL-2. An input field's type states its limit. A bare `String`, `Vec<T>`, `u64` or path in an
input is refused.**

```rust
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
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
names it. `Name`'s rule is the tool server's `require_non_blank` (`dispatch.rs:346-378`), moved
into a type.
*Held by.* The generator test: "[R-VAL-2] field `title: String` in `NoteAddInput`: use `Name`,
`Text<N>` or a newtype that states its limit".

**R-VAL-3. An input over a limit is refused, never clamped and never cut short. An output that can
be cut says so.** A clamped request is answered as if it were a different question (today: search,
recheck, load). An output list that has a ceiling carries `truncatedAt: Count | null`.
*Why not clamp:* the caller cannot tell a full answer from a cut one. *Why not refuse large
outputs:* a list of 20,001 files is still worth 20,000 rows and the truth about the rest.
*Held by.* Review for the input side (a `.min(` or `.take(` on an input is not a shape a lint can
tell from an honest one); the generator test for the output side: "[R-VAL-3] `Vec<Row>` in an
output with no `truncatedAt`: a list with a ceiling says when it was cut".

**R-VAL-4. A bad input is one failure: `invalid-input`, with `field` (a JSON pointer), `rule` and
`limit`. It never carries the value.** The value may be a secret or megabytes long, and an agent
already has it. One code lets the page and an agent handle every bad input with one branch; the
fifteen codes of today become one. *Held by.* The type: `InvalidInput` has no field for a value.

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
*Held by.* Today's lint (`clippy.toml`: `canonicalize` is refused outside `verbatim`), the family
lint file ("open files through confined-files"), and the generator test: "[R-VAL-5] `rootPath:
String` in an input: use `GrantedRoot` or `RelativePath`".

**R-VAL-6. Until the grants are read at start, every path is refused with `starting`.** Today the
gate allows everything until then. *Held by.* A test that asks before `initialize`.

---

## 3. What each transport's limits are

The numbers live in the integrator's table. This file names what must have one.

| Limit | Today | Proposed | Why this number |
|---|---|---|---|
| one page call's input (vc-1) | none | 1 MiB, or the operation's own named limit | the largest honest input is a note; notes are refused above their own limit |
| one turn-socket line (vc-2) | 8 MiB for the two RPC line readers (`vault_agent_tools.rs:50`) | the same | kept |
| one keeper frame (vc-3) | none (no keeper) | one agent line plus a header | the agent line's own ceiling decides |
| a `Name` | 200 characters (tool server, `size_caps.rs:13`; `vectors/commands.rs:25`) | 200 | kept; two places agree today |
| a search text | 4,096 bytes (`open_vault/search.rs:34`) | the same | kept |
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
| **R-SER-8** | A map is a `BTreeMap<String, T>`; floats are finite and rare | sorted keys make a golden file stable; `NaN` is not JSON |
| **R-SER-9** | An input refuses unknown fields. `flatten` is refused in a wire type. An input field has no `default` other than rule 4's absent optional | serde documents that `flatten` and `deny_unknown_fields` do not work together; 50 uses today. A default in an input hides a caller's mistake |
| **R-SER-10** | No hand-written TypeScript type for a wire type, and no `ts(type = …)` override | 28 overrides today; each is a place where Rust and the page can disagree with a green build |

One exception to rule 9, stated once: **an operation's input refuses unknown fields, because its
caller is the same build; a file that outlives a build keeps them** (section 6).

*Held by.* One generator test per domain reads every wire type's shape and fails with the rule:
"[R-SER-3] `enum JobState` is tagged `state`: tag a wire enum with `kind`"; "[R-SER-6] `sizeBytes:
u64` in `FileRow`: use `ByteSize`"; "[R-SER-4] `skip_serializing_if` on `FileRow.note`: an output
field is always present; use `null`". Old types are counted and the counts only fall (vc-7 to
vc-10); a type that moves behind the dispatcher is rewritten to the rules in the slice that moves
its page callers.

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

**R-CFG-3. A setting always has a value: its default.** A missing key, a value of the wrong type
and a value out of range each read as the default, and the second and third are counted and shown
in diagnostics. A setting is never "unknown". *Why:* a setting is the person's wish, not a fact
about the world; when the wish cannot be read, the safe wish is the default, and the default of
anything that sends, starts or allows is **off**.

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
| **R-CFG-8** | A file that does not parse is renamed `settings.damaged-<time>.json` and defaults apply | today's rule for the grants files (`vault/grants.rs:215-233`), kept: nothing the person may want is deleted |

*Held by.* A table test over committed old files (`fixtures/settings/*.json`): each must load to
the stated values and write back with its unknown keys: "[R-CFG-6] `kept.someNewerKey` was lost on
rewrite".

### 5.3 The page's own keys

**R-CFG-9. Every key the page stores is on one list, goes through the one helper, and a new key
starts with `atlas.`** Today there are seven prefixes; the existing keys stay as they are, since a
rename would lose every person's preferences. *Held by.* The key test, extended; a lint on a
direct `localStorage` call (2 files today, counted down).

---

## 6. Files that outlive a build

**R-SER-11. A file Atlas reads back states its format, and its kind decides what a reader does
with a format it does not know. There are three kinds and no fourth.**

| Kind of file | Another format means | Unknown fields | Today |
|---|---|---|---|
| **derived** (an index, a cache) | discard and rebuild | not kept | the vault index (`lifecycle.rs:419-421`), the PR cache |
| **record** (the person's or the folder's truth) | refuse to write, keep the file, say so | kept on rewrite | `project-meaning.json` ("Malformed, not overwritten"), frontmatter (every unknown key kept, `vault-edit/document_edit.rs:1-5`) |
| **log** (lines appended) | skip the line and count it; an unknown "will do" line of the act log is shown as unsettled, never skipped | kept, since lines are not rewritten | `activity.jsonl`, `llm-audit.jsonl` |

A new file names its format in a field called `format`, a whole number from 1. The five spellings
that exist stay in their files. *Why three kinds:* each existing reader already behaves as one of
them; the rule is that the kind is declared (in persistence.md's list of files) instead of being
found by reading the reader. *Held by.* The inventory test of persistence.md: "[R-SER-11]
`recheck-pending/*.json` declares no kind: say derived, record or log".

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

## 8. Rules of this file, in the rulebook's form

| Id | Rule in one sentence | Mechanism | State | Binds |
|---|---|---|---|---|
| R-VAL-1 | Every transport runs the six checks in one order, through the dispatcher | type; suite of bad frames | planned, S04 (page), S17 (turn socket) | new, then each moved family |
| R-VAL-2 | An input field's type states its limit | generator test | planned, S04 | new |
| R-VAL-3 | An input over a limit is refused; a cut output says so | review (input); generator test (output) | planned, S04 | new |
| R-VAL-4 | A bad input is `invalid-input` with field, rule and limit, never the value | type | planned, S04 | new |
| R-VAL-5 | A path is lexical at decode and resolved inside its grant by the port | lint (enforced: `canonicalize`, family file); generator test | enforced in part; planned, S04 | all |
| R-VAL-6 | Before the grants are read, a path is refused with `starting` | test | planned, S04 | all |
| R-SER-1 to R-SER-10 | The ten wire rules | generator test per domain | planned, S04; counts vc-7 to vc-10 only fall | new, then each moved family |
| R-SER-11 | A file states its format and its kind decides the reader | inventory test | planned, S04 | all |
| R-CFG-1 | A setting has one home, on one list | generated-and-compared | planned, S04 | new, then touched |
| R-CFG-2 | A Rust-held setting is read by a query and changed by one act | architecture test | planned, S10 | new |
| R-CFG-3 | A setting always has a value; what sends or allows defaults to off | table test | planned, S04 | all |
| R-CFG-4 to R-CFG-8 | Add with a default; a new meaning is a new key; unknown keys kept; a damaged file is set aside | table test over committed old files | planned, S04 | all |
| R-CFG-9 | Every page key is listed and goes through the helper | key test (enforced for 26 keys); lint | enforced in part; ratcheted | all |

## 9. Numbers this file needs

Provisional ids; the integrator assigns final ones.

| Id | What | Value | Source |
|---|---|---|---|
| vc-1 | one page call's input | 1 MiB unless the operation names its own | *proposed*; none today |
| vc-2 | one turn-socket line | 8 MiB | today's RPC readers, `vault_agent_tools.rs:50` |
| vc-3 | one keeper frame | the agent line's ceiling plus a header | *proposed*; only with a keeper |
| vc-4 | a `Name` | 200 characters | today, two places |
| vc-5 | a search text | 4,096 bytes | today |
| vc-6 | a `RelativePath` | 1,024 bytes | today's lower value |
| vc-7 | untagged wire enums | 31 today; only falls | MEASURED |
| vc-8 | `skip_serializing_if` on a wire field | 300 today; only falls | MEASURED |
| vc-9 | hand overrides of a generated type | 28 today; only falls | MEASURED |
| vc-10 | `flatten` in a wire type | 50 today; only falls | MEASURED |
| vc-11 | inputs clamped or cut short | 3 places today; to 0 | VERIFIED |
| vc-12 | page keys not on the list | about 29 of 55 today; to 0 | MEASURED |

**Not settled here.** Whether `Text<N>` is a const-generic type or one newtype per limit is a
choice for the slice that writes `atlas-contract`: the generator must be able to read the limit,
and that was not tried.
