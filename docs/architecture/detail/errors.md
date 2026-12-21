---
title: "Errors: one shape from a function to the person"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# Errors: one shape from a function to the person

**In one minute.**

- Three different things can go wrong, and they never share a form. A **failure** is a value: what
  was asked did not happen, and somebody can act on it. **Cannot tell** is not an error: it is
  `Unknown` in a fact and `Unsettled` in an act's reply. A **defect** is Atlas being wrong: it is
  caught at an edge, logged once, and arrives as one fixed failure.
- Every transport answers with the same reply, of four kinds: `ok`, `failed`, `unsettled`, or `waiting`
  for the person. A failure carries a code, a failure class, a retry rule, typed details and the
  request id. It carries no sentence and no error text.
- An act has one outcome type with three values, `Done`, `Failed` and `Unsettled`, used by the
  function that observes an effect, by the receipt and by a send.
- The **failure class** says who must act. It alone decides how the page treats a failure and
  whether a caller may repeat the call. There are seven.
- Inside Rust an error is a typed enum. `String` errors, `anyhow` and boxed errors are refused. No
  code outside tests may `unwrap`, `expect`, `panic!` or index.
- An error is **handled exactly once**: returned, turned into a value, or dropped for a named
  reason. It is logged exactly once, at the edge where it stops being an error.
- The person reads a sentence the page owns: what happened, what state things are in, what to do.

Words: `glossary.md` of the package. Numbers: `quality-and-budgets.md` of the package; new ones are
listed at the end with provisional ids. Research: `docs/research/2026-12-21-architecture-styles.md`
("styles") and `docs/research/2026-12-21-open-source-system-architectures.md` ("systems"), by S-id.

## 1. Today, measured

Counted at `7cfd84fb46` in each file's text before its first `#[cfg(test)]`, so each count is a
lower bound (MEASURED, a Python scan over `src-tauri/src` and `src-tauri/crates`).

| What | App crate | Tool server | Other crates |
|---|---|---|---|
| `Result<_, String>` in a signature | 507 | 1 | 42 |
| `Err("…")` with a string literal | 193 | 0 | 14 |
| `map_err(… to_string())` | 161 | 36 | 14 |
| typed error enums (`derive(Error)`, `thiserror` 2) | 0 | 8 | 42 |
| `.unwrap()` | 74, all in test-support files | 0 | 0 |
| `.expect(` | 27 | 11 | 83 |
| `let _ =` (a result dropped without a word) | 199 | 5 | 53 |
| places that handle a poisoned lock | 102 | 20 | 53 |
| `catch_unwind` | 8 | 5 | 16 |

- **The app crate's errors are strings.** A helper already fixes their form: `<code>` or
  `<code>: <detail>`, the code kebab-case and the detail a machine fact (VERIFIED
  `src-tauri/src/coded_error.rs:1-5`, used 313 times (count not redone)). But of the 193 string literals returned as an
  error, 75 are such codes, 110 are English sentences and 8 are a code with a detail.
- **The page guesses.** With no code it matches the operating system's English, for example
  `'os error 13)'` (VERIFIED `src/shared/lib/failures/failure-code.ts:31-36,88-96`). Sentences live
  in one catalogue, `failures` (122 sentences, `messages/en/failures.json`).
- **The tool server already has the target shape**: a closed `ErrorCode` of 15 codes, a message and
  typed details (VERIFIED `crates/mcp-server/src/error.rs:27-51,73-79`), answered as a result with
  `isError` and "the structure that lets an agent repair it" (`answer.rs:56-75`).
- **Unwrap is already held.** `unwrap_used`, `indexing_slicing` and `panic` are Clippy warnings for
  the workspace (VERIFIED `src-tauri/Cargo.toml:62-65`) and CI runs Clippy with `-D warnings`
  (`.github/workflows/linux-check.yml:174`). `expect_used` is not on.
- **Panics unwind, on purpose.** `panic = "abort"` was weighed and refused: "today a panic inside one
  command fails that command and leaves the window standing" (VERIFIED `Cargo.toml:335-337`). A
  panic is written to `panic.log` by a hook that never touches the logger
  (`app_shell/app_log.rs:84-96`).

## 2. Three kinds, never one form

| Kind | Means | Its form in Rust | Its form on the wire | Example |
|---|---|---|---|---|
| **Failure** | what was asked **did not happen**, and its failure class says who can act | `Err(F)`, where `F` is the operation's closed failure enum | a reply of kind `failed` | the worktree is gone; the input is too long; Git is not installed |
| **Cannot tell** | Atlas does not know. Not an error | a value with a reason from one list: `Known::Unknown(why)` or `Known::AsOf(…)` in a fact, `Outcome::Unsettled(why)` for an act | inside `ok` for a fact; a reply of kind `unsettled` for an act | a source is silent; a signal was sent and no exit was seen |
| **Defect** | Atlas is wrong: a broken invariant or a panic | `Defect`, made by `defect!("what")`, which every failure enum accepts | a failure with the fixed code `atlas-defect` | a match arm that "cannot happen" happened |

**R-ERR-1. A failure promises that it did not happen.** A function that cannot keep that promise
does not return `Err`: an act answers `Unsettled`, a read answers `Unknown`.

```rust
// wrong: the write may have reached the agent, and the caller will send again
Err(SendFailure::TimedOut)
// right
Ok(Outcome::Unsettled(Unsettled::sent_not_answered(turn)))
```

*Why.* (a) One failure form for both: every caller's failure branch reads an unknown as a "no" and
repeats the act; this is today's fault at `acp/session.rs:201-203`. (b) An error for "cannot tell"
in facts: one silent source would hide every other field of a row. (c) Chosen: two forms with two
meanings; invariant I4 in the reply type itself.
*Held by.* The type: `Outcome` has three values, and the reply to a query or a fetch has neither
an `unsettled` nor a `waiting` kind. Test T21 (a crash after each door step) fails a failure that was really unknown.
*Across joints.* The page, a run and an agent all receive the same three kinds; none has to infer
"unknown" from a code.

## 3. The reply, at every transport

One reply type serves every transport: the page, the turn socket, a run and the tool server's turn tools. Field names
are camelCase and a union is tagged with `kind`, like every wire type (`validation-and-config.md`).

```jsonc
{ "kind": "ok", "value": { } }
{ "kind": "failed", "failure": {
    "code": "target-gone",               // kebab-case; closed per operation
    "class": "changed",                  // the failure class, one of seven
    "retry": { "kind": "never" },        // computed by the dispatcher from the failure class
    "details": { "target": "wt_7f3a" },  // typed, named; never prose
    "requestId": "0193b2e4-…"            // the id of this ask
} }
{ "kind": "unsettled", "unsettled": {    // acts only
    "why": "timed-out", "step": "settle", "targets": ["pk_500_1766300000"],
    "sinceAt": "2026-12-21T07:13:54.567Z", "requestId": "0193b2e4-…"
} }
{ "kind": "waiting", "waiting": {        // acts only: the person must say yes first
    "cardId": "card_91", "requestId": "0193b2e4-…"
} }
```

**The four kinds are the whole envelope.** It is defined once, in `atlas-contract`, and generated
for the page and for the tool server.

| Kind | Means | For |
|---|---|---|
| `ok` | a query's or a fetch's value; for an act, its receipt with the outcome `Done` | every operation |
| `failed` | it did not happen. The door's own refusals and an operation's failures are the same object; the door's codes are reserved names | every operation |
| `unsettled` | Atlas cannot tell whether it happened; `why` is one of the reasons of the one list (`state-and-recovery.md`) | acts |
| `waiting` | nothing happened yet: a card in *Needs you* asks the person, and the same request id answers later | acts |

### 3.0 One outcome type

```rust
pub enum Outcome<F> {
    Done(Seen),            // Seen: Now | AfterRestart | AlreadySo; with the revisions the effect raised
    Failed(F),             // it did not happen
    Unsettled(Why),        // cannot tell; Why is the one list of reasons
}
```

- An act's `settled` answers happened, did not, or cannot tell with a reason, as a pure function of
  the owner's fresh read; the door makes the outcome from that answer and attaches the fresh read's
  revision ([acts.md](../acts.md), section 3).
- A receipt holds it. "Seen after the restart" and "it was already so" are values of `Seen`, not
  extra results.
- A send to an agent ends in it: answered is `Done`, never left the queue is `Failed`, and a write
  in progress at its deadline is `Unsettled`. "Queued" and "written" are progress, shown in the
  conversation's stream, and are not outcomes.
- A `Done` receipt names the topics and revisions its effect raised, so the page keeps a pressed
  control in "doing" until its row has reached that revision (`page-joint.md`).

### 3.1 The seven failure classes

**R-ERR-2. Every failure has exactly one failure class, and it says who must act.**

| Failure class | Who must act | The same call again? | `retry` | Reserved codes |
|---|---|---|---|---|
| `invalid` | the caller: change the input | no | never | `unknown-operation`, `invalid-input`, `request-id-reused` |
| `not-allowed` | the person: grant something; or nobody, ever | no | never | `not-allowed` |
| `changed` | the caller: read again, then ask anew | no | never | `target-gone`, `target-changed`, `offer-expired`, `tool-changed` |
| `superseded` | nobody: a newer request answers instead | no | never | `superseded` |
| `not-now` | nobody: nothing is wrong | yes, later | after `afterMs` | `busy`, `deadline-passed`, `starting`, `app-closing` |
| `outside` | the person, perhaps: a program, the network, the disk, a provider or the keychain failed or is missing | only when the person says so | ask | `cannot-record` |
| `defect` | Atlas's developers | no | never | `atlas-defect` |

- An operation adds its own codes in these failure classes. It cannot add a failure class and cannot
  reuse a reserved name. `unsettled` is a reserved word and is not a failure code.
- A system limit (the 41st hosted agent, Q16) is `not-now`. An input over a size limit is `invalid`.
- `retry` is computed in one place, the dispatcher, from the failure class alone:
  `{ "kind": "never" }`, `{ "kind": "after", "afterMs": 1000 }` (or the number a detail gives),
  `{ "kind": "ask" }`. An author never sets it. The page and an agent read the field and hold no
  table.

```rust
pub enum RemoveWorktreeFailure {
    Dirty { worktree: WorktreeId, files: Count },
    NotMerged { worktree: WorktreeId, branch: Label },
    GitFailed { what: Outside, exit: ExitStatus },
    Defect(Defect),
}
impl FailureCode for RemoveWorktreeFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Dirty { .. } => "worktree-dirty",
            Self::NotMerged { .. } => "worktree-not-merged",
            Self::GitFailed { .. } => "git-failed",
            Self::Defect(_) => "atlas-defect",
        }
    }
    fn class(&self) -> FailureClass {                // required; no default
        match self {
            Self::Dirty { .. } | Self::NotMerged { .. } => FailureClass::Changed,
            Self::GitFailed { .. } => FailureClass::Outside,
            Self::Defect(_) => FailureClass::Defect,
        }
    }
}
```

*Why seven and not "retryable: bool".* (a) A flag per code: authors disagree, and callers guess what
"retryable" means for a removal. (b) Numeric statuses as in HTTP: a hundred values nobody treats
differently. (c) Chosen: the smallest set in which every member needs a different treatment by the
page (`page-joint.md`) or a different retry rule. `busy` and `deadline-passed` share a failure class
because only their sentence differs.
*Held by.* `class` is a trait method with no default, written as a match with no wildcard arm (lint
in failure modules). The generated suite of `testing.md` checks each code is kebab-case, unique, not
a reserved name, and present in a committed golden, so a renamed code fails.
*Across joints.* The same seven words are in the catalogue an agent reads, in the page's generated
union and in a log line's `class` field.

### 3.2 Details

**R-ERR-3. A failure carries typed details and no text.** A field of a failure variant must
implement `Detail`. It is implemented for ids, counts, bytes, milliseconds, closed enums, an OS
error number, an exit status, a process key, a path relative to a grant, and `Label` (a name Atlas
already shows, at most 120 characters, control characters removed). It is not implemented for
`String`.

*Why.* (a) Today's `<code>: <detail>`: the detail is English or stderr, and it can reach a person
(`src/shared/lib/desktop-shell/native-error.ts`). (b) A free `message` field, as the tool server
has: right for an agent, wrong for a person in four languages. (c) Chosen: values the page's
sentence places by name, so no sentence is ever built in Rust.
*Held by.* The trait bound: a `String` field does not compile ("a failure field must be a Detail:
use an id, a number, a closed enum or Label"). The generated suite checks that every placeholder of
a code's sentence is a detail of that code, that every `outside` code has the detail `what` (git,
agent-program, provider, network, disk, keychain, os), and that every `not-allowed` code has the
detail `needs`.

**Outside text.** One line of what a program wrote to its error output, squeezed as
`coded_error.rs:18-20` does today, at most 512 bytes. It exists only for the failure class
`outside`, is sent only to the page for its technical fold (`outsideText`), and is **never** written
to a log, never put in a sentence and never given to an agent. It is the person's own data on the
person's own screen.

### 3.3 The request id

**R-ERR-4. Every ask has one request id, and it is on everything that ask causes.** The page mints
it per ask; a run derives it; the dispatcher mints one for a caller that gave none. It is on the
reply, on every log line of that ask and on the act log's lines (`observability.md`). "Copy
details" on any failure copies the code, the failure class, the request id and the app's version.

## 4. Inside Rust

**R-ERR-5. An error is a closed, typed enum; three forms are refused.**

| Layer | Error type | Library |
|---|---|---|
| foundation and rule crates | one enum per crate or module, each variant with typed fields and its source | `thiserror` 2, as eight crates already do |
| an operation (service crate) | its `…Failure` enum, one variant per code, plus `Defect` | none: plain enums and the `FailureCode` trait of `atlas-contract` |
| the dispatcher | `Failure`, the wire object, built from any `FailureCode` | `serde` |

Refused outside tests: `Result<_, String>`, `Box<dyn Error>`, `anyhow` and its kin.

```rust
// a rule crate
#[derive(Debug, thiserror::Error)]
pub enum TailError {
    #[error("the file changed identity while it was read")]
    Replaced,
    #[error("reading {bytes} bytes failed")]
    Read { bytes: u64, #[source] source: std::io::Error },
}

// an operation: the conversion is written, never automatic
fn map_git(error: GitError) -> RemoveWorktreeFailure {
    match error {
        GitError::Exited { status, .. } => RemoveWorktreeFailure::GitFailed { what: Outside::Git, exit: status },
        GitError::NotRunnable(_)        => RemoveWorktreeFailure::GitFailed { what: Outside::Git, exit: ExitStatus::NOT_STARTED },
        GitError::Refused(_)            => defect!("a hardened Git command was refused").into(),
    }
}
```

**R-ERR-6. A lower error becomes a failure by a written match, never by `?` alone.** There is no
blanket `From<io::Error>` for a failure enum. Each lower variant is given a code on purpose, or is
declared a defect.

*Why.* (a) Keep strings: 110 sentences nobody can translate, and a page that matches English.
(b) `anyhow` everywhere: quick to write, but the code a caller needs is lost at the first `?`, and a
coding agent cannot see which failures a function has (it is in the lock file once, through a
dependency, and no Atlas crate uses it). (c) One app-wide enum: every crate depends on it and every
change rebuilds everything. (d) Chosen: typed where it is made, mapped where it crosses a transport. The
cost is the match; the gain is that a new failure is a compile error in every place that must decide
about it.
*Held by.* Clippy `disallowed-types` for `anyhow::Error` and `Box<dyn std::error::Error>` in the
service lint file ("use a typed error enum: see errors.md R-ERR-5"). An architecture test counts
`Result<_, String>` in the app crate, a ratchet that only falls, and allows none in a service crate.
*Across joints.* A rule crate's enum never crosses a transport; only `Failure` does, so the page and an
agent never meet two shapes.

## 5. Defects and panics

**R-ERR-7. Outside tests, no `unwrap`, `expect`, `panic!`, `unreachable!`, `todo!`,
`unimplemented!`, indexing or slicing.** An expected failure is a typed error. An impossible state
returns `Defect`:

```rust
let Some(lane) = self.lanes.get(&source) else {
    return Err(defect!("a lease names a source with no lane").into());
};
```

`defect!` records the file, the line and a fixed English phrase, and takes nothing from user data. A
`debug_assert!` is allowed in a rule crate for an invariant the types cannot carry.

*Why.* (a) Allow `expect("reason")`: 121 exist today, and each is a place where one bad session file
could end forty conversations. (b) Panic on purpose and let the edge catch it: it works, but a panic
unwinds through whatever was half done; a returned `Defect` runs the normal exits. (c) Chosen: a
defect is a value with one arrival form.
*Held by.* Clippy `unwrap_used`, `indexing_slicing`, `panic` (on today), plus `expect_used`,
`unreachable`, `todo`, `unimplemented`, `exit`, `dbg_macro`. A new crate denies all of them from its
first commit. In the app crate `expect_used` is a ratchet: each remaining site carries
`#[expect(clippy::expect_used, reason = "…")]`, as `llm/agent_turn/compile/review.rs:20` already
does, and the count only falls.

**R-ERR-8. The app process unwinds, and a panic stops at one of four edges.**

| Edge | Catches a panic in | What the caller gets | What is logged |
|---|---|---|---|
| the dispatcher | a query or a fetch | `atlas-defect` | one `error` log line with the request id |
| the door's own task | an act | before its log step: `atlas-defect` (nothing happened). After it: `unsettled` | one `error` log line; the act log's outcome line says `unsettled` |
| the restart guard | an actor | nothing directly: its topics say `Unknown(Restarted)`; past Q11 the actor is failed | one `error` log line per restart |
| `run_blocking` | a blocking job | `atlas-defect` from the operation that asked | one `error` log line |

`panic.log` is still written by the existing hook. No other `catch_unwind` exists in a service
crate.

- **The profile stays `unwind`.** With `abort`, a panic ends the program before any guard sees it
  (styles S29), and the restart guard and decision 5 of the core spec depend on unwinding. A test
  plants a panic in an actor and fails if the profile changes.
- **A keeper aborts.** Its panic hook writes one line and calls `abort`. A keeper holds no rule and
  has nothing to unwind; the app sees its socket close (`failure-modes.md` 6.3).
- **The tool server** keeps today's rule: a tool's panic is answered as an error and the session
  goes on (VERIFIED `crates/mcp-server/src/server.rs:29-34`).
- **Locks.** No lock is shared between actors, so a panic poisons nothing another part reads. The
  two short locks that exist (the hub's table, the claim table) live in `actor-kit` behind one type
  that recovers from poison, because their data is valid after any interrupted write. A bare `Mutex`
  in a service crate is refused.

*Why not `abort`.* It saves 1.7 MB and "takes the whole app down" for one bug (`Cargo.toml:335-337`).
*Why not catch at every call.* Each extra catch is a place that can swallow a defect; four named
edges can each be tested with one planted panic (styles S6: a restart guard restarts by a declared rule and gives up upward past a bound).

## 6. Handled exactly once

**R-ERR-9. A `Result` is returned, turned into a value, or dropped through `ignore` with a reason.**
`let _ = fallible()` is refused.

```rust
ignore(reply.send(answer), Dropped::ReceiverGone);          // the asker went away
ignore(fs::remove_file(&temp), Dropped::BestEffortCleanup);
```

`Dropped` is a closed enum (`ReceiverGone`, `BestEffortCleanup`, `AlreadyClosing`). `ignore` counts
each drop by reason (`observability.md`) and logs nothing.

*Why.* (a) Today's 199 silent `let _ =`: nobody can tell a considered drop from a forgotten one.
(b) Log every dropped error: a flood of "receiver gone" at every reload. (c) Chosen: a reason a
reader can check and a counter a developer can read.
*Held by.* Clippy `let_underscore_must_use` in the service lint file ("a dropped Result needs a
reason: use ignore(result, Dropped::…)"); a ratchet in the app crate.

**R-ERR-10. An error is logged once, at the edge where it stops being an error, and nowhere on the
way.** The edges are the four of R-ERR-8, a lane that turns a failed read into a gap, and `ignore`.
A function that returns an error does not log it.

| Failure class | Level | Why |
|---|---|---|
| `defect` | error | a developer must look |
| `outside` | warn | it explains "it stopped working" in a report |
| `not-allowed` | info | a refusal is worth a record, with the caller kind and the operation |
| `invalid` from the page | warn | the generated types should have made it impossible |
| `invalid` from an agent | counted only | agents err often and are told how to repair |
| `changed`, `superseded`, `not-now` | counted only | normal life |

What an error log line may hold is `observability.md`'s rule: the code, the failure class, the request
id, the operation, the caller kind, the lower error's *variant name* and an OS error number. Never
its `Display` text.

## 7. Who retries

**R-ERR-11. Only the outermost caller retries, and only as the failure class allows.** The
dispatcher, the door, a port and an adapter each try once.

| Caller | `not-now` | `outside` | `changed` | a reply of kind `unsettled` |
|---|---|---|---|---|
| the page's link helper | repeats after `afterMs`, at most 3 times (er-5), only for a query or a fetch; an act is repeated only by a press | shows "Try again" | reads again; never repeats | shows the row state; never repeats |
| a run's supervisor | waits `afterMs`, same request id | the attempt fails and counts toward the breaker (Q20), or waits, as the definition says | asks the planner with what is true now | never repeats; asks what happened with the same id |
| an agent in a turn | told by the code's agent line | told | told to read again | told "do not repeat; read … to see what is true now" |
| a lane | its own back-off (Q40) | the same | | |

**A failure before an act's log step leaves no receipt.** Nothing happened and nothing was written,
so the request id is free and the same id may ask again. A failure after the log step is the act's
recorded outcome, and asking again needs the next try (`acts.md`, Admit).

*Why.* (a) Retry inside a port: three layers each trying three times make 27 tries, and an act's
effect may repeat. (b) A retry flag per code: one more thing an author can get wrong. (c) Chosen:
one table, by failure class, at the edge that owns a budget.
*Held by.* The scripted run's tests: a `not-now` is repeated within its bound, an `outside` trips
the breaker at the third attempt, an `unsettled` is never repeated. A loop around a port call inside
a service crate is found by review; nothing stronger holds it, because "a loop that retries" is not
a shape a lint can name.

## 8. What the person reads

**R-ERR-12. The person reads a sentence the page owns, keyed by the code. Rust sends no sentence.**
The form, which the 22 sentences of `failures` already follow (`messages/en.json`):

1. **What happened**, in the person's words, without "error", "failed to" or a code.
2. **What state things are in now**: "so nothing changed", "the file is as it was".
3. **What to do**, when there is something to do.

> This folder refused the write, so nothing changed. Allow Ontology Atlas to reach this folder in
> System Settings, under Privacy & Security, then try again.

- `defect` has one sentence for every code: Atlas hit a fault of its own; the state is what the
  reply says (`failed`: nothing changed; `unsettled`: Atlas cannot tell); the action is "Copy
  details".
- The technical fold shows the code, the failure class, the details, the request id and the outside
  text. It is the only place a code is seen.
- An agent reads one static English line per code from the catalogue, never built from data
  (`ai-extension.md`; systems S25: a model corrects itself from an error it can read).

*Held by.* The generated suite: every code has a sentence in all four locales and an agent line. A
contract test refuses a page string that places `outsideText` or a raw error in a sentence.

## 9. The page, by failure class

`page-joint.md` owns the treatments. The contract from this file: the page switches on the failure
class for the treatment and on the code only to pick the sentence; it never inspects text; a reply
of kind `unsettled` is never drawn as a failure.

| Failure class | Treatment |
|---|---|
| `invalid` | inline, at the field the detail `field` names |
| `not-allowed` | inline, with the grant action the detail `needs` names |
| `changed` | inline "this changed", and the page reads again |
| `superseded` | silent |
| `not-now` | the link helper repeats within its bound, then inline |
| `outside` | inline or a banner, with "Try again" |
| `defect` | the one defect sentence, with "Copy details" |

## 10. The same failure in an agent protocol

**R-ERR-13. An operation's failure is a result the agent can read, never a protocol error.**

| Where | An operation's failure | A malformed message |
|---|---|---|
| The tool server's public tools | unchanged: its own `ErrorCode`, `isError: true`, the text `Error: <message>` and the repair structure (`error.rs`, `answer.rs:56-75`). This is a public contract | unchanged: `-32601` unknown method, `-32602` invalid tool call, `-32603` otherwise (VERIFIED `protocol/reply.rs:37-39`) |
| Turn tools (Atlas's operations offered in a turn) | `isError: true`; the text is the code's agent line; the structure is the failure object without `outsideText`. A reply of kind `unsettled` is rendered with the reserved code `unsettled` and its fixed line | the same three numbers |
| A request an agent makes of Atlas over the agent protocol | a refused permission is that request's own outcome ("rejected", "cancelled"), not an error. Another failure is a JSON-RPC error: `invalid` is `-32602`, an unknown method `-32601` (`acp-client.ts:59`), every other failure class `-32603`, each with `data: { code, class }` and the agent line as the message | `-32700`, `-32600`, as JSON-RPC defines |
| An agent's error answer to Atlas | becomes a failure of class `outside`, code `agent-refused`, details `what: agent-program` and the number; the agent's words are outside text | the conversation ends as failed |

For turn tools the tool server is the agent's only road to Atlas, so, like the page (R-PAGE-5), it
makes failures of its own from one closed list, carried as a readable result: `app-unreachable`
(class `not-now`: the turn socket is gone or refused the greeting; retry later) and `no-answer`
(class `defect`: no reply within the call's deadline). Every other failure comes from the app.

ASSUMED: that the agent protocol reserves a number for "sign-in needed". The engine's first slice
reads the protocol's schema and maps it to a code of the failure class `outside`.

*Why a result and not a protocol error.* A model reads a tool result and can correct itself; a
protocol error is often shown to nobody (systems S25). The tool server already works this way.

## 11. Migration

- A family's errors become the reply object in the slice that moves its page callers to generated
  types. Until then a legacy command keeps `<code>` or `<code>: <detail>`, and the page helper reads
  both.
- The table that guesses a code from OS text (`failure-code.ts:88-96`) may not grow, and is deleted
  with the last legacy command. The page's sentences are already one `failures` catalogue.
- The 110 English sentences returned as errors are a ratchet that only falls.

## 12. Why, in one table

| Decision | Alternatives | Why this one |
|---|---|---|
| typed enums and a written mapping | keep strings; `anyhow`; one app-wide enum | section 4 |
| "cannot tell" is not a failure | one failure form with a class "cannot tell"; an error | a failure can then promise "it did not happen" (R-ERR-1) |
| seven failure classes | a retry flag per code; numeric statuses | one treatment and one retry rule per class (3.1) |
| details, no text | a detail string; a message | four languages, and no stderr in a sentence (3.2) |
| unwind, four edges | `abort`; catch at every call | one bug costs one ask or one actor (R-ERR-8; styles S29, S6) |
| `Defect` as a value | `expect("reason")`; a deliberate panic | normal exits run; one arrival form (R-ERR-7) |

**What would make us switch.** A measured case where the written mapping hides the cause a developer
needed (then a typed cause chain is added to `Defect`). Or two failure classes the page has treated
identically for a year (then they merge).

## 13. Rules

| Id | Rule | Why | Mechanism | Failure message | State |
|---|---|---|---|---|---|
| R-ERR-1 | A failure means it did not happen; "cannot tell" is `Unknown`, `AsOf` or `Unsettled`, never `Err` | errors.md 2 | type (one `Outcome` with three values; one reply with four kinds, two of them for acts only) and suite T21 | "this failure may have happened: answer Outcome::Unsettled instead of Err" | planned: S10 |
| R-ERR-2 | Every failure has one of seven failure classes, by a required method | errors.md 3.1 | type (no default method), lint (no wildcard arm in a failure module) | "class() has no arm for this variant: say who must act" | planned: S04 |
| R-ERR-3 | A failure carries typed details and no text | errors.md 3.2 | type (`Detail` bound), generated-and-compared | "a failure field must be a Detail: use an id, a number, a closed enum or Label" | planned: S04 |
| R-ERR-4 | Every ask has one request id, on its reply and on every log event it causes | errors.md 3.3 | suite (the dispatcher's suite checks every reply and event) | "this reply has no request id: take it from the Ask" | planned: S04 |
| R-ERR-5 | Errors are typed enums; `String`, boxed and `anyhow` errors are refused outside tests | errors.md 4 | lint (`disallowed-types`), ratchet | "use a typed error enum: see errors.md R-ERR-5" | ratcheted: er-1; none allowed in a service crate |
| R-ERR-6 | A lower error becomes a failure by a written match | errors.md 4 | architecture test (no blanket `From` for a failure enum) | "map this error to a code by hand, or declare it a defect" | planned: S04 |
| R-ERR-7 | No `unwrap`, `expect`, `panic!`, `unreachable!`, `todo!`, `unimplemented!`, indexing or slicing outside tests | errors.md 5 | lint (Clippy with `-D warnings`) | Clippy's own message, then "return defect!(\"what\") for an impossible state" | enforced for `unwrap_used`, `indexing_slicing`, `panic` (`Cargo.toml:62-65`); ratcheted for `expect_used`: er-2 |
| R-ERR-8 | The app unwinds; a panic stops at one of four named edges | errors.md 5 | suite (one planted panic per edge), architecture test (no other `catch_unwind` in a service crate) | "catch_unwind belongs to the four edges of errors.md R-ERR-8" | planned: S05, S10 |
| R-ERR-9 | A `Result` is returned, turned into a value, or dropped through `ignore` with a reason | errors.md 6 | lint (`let_underscore_must_use`), ratchet | "a dropped Result needs a reason: use ignore(result, Dropped::…)" | ratcheted: er-3 |
| R-ERR-10 | An error is logged once, at the edge where it stops being an error | errors.md 6 | review: "logged on the way" is not a shape a lint can name; the `log_line!` macro makes the edge the short path | "log at the edge that answers, not here" | planned: S04 |
| R-ERR-11 | Only the outermost caller retries, by failure class; a failure before the log step leaves no receipt | errors.md 7 | suite (scripted run, door suite) | "retry belongs to the caller: return the failure" | planned: S10, S22 |
| R-ERR-12 | The person reads a sentence the page owns, in three parts; Rust sends none | errors.md 8 | generated-and-compared (a sentence and an agent line per code, four locales) | "code X has no sentence in ko: add failures.X" | planned: S04 |
| R-ERR-13 | An operation's failure reaches an agent as a readable result, never a protocol error | errors.md 10 | suite (engine suite, the tool server's contract tests) | "answer isError with the failure object: a protocol error is for a malformed message" | enforced for the public tools (`answer.rs`); planned for turn tools: S16 |

## 14. Numbers this file needs

| Provisional id | What | Value today or proposed | Kind |
|---|---|---|---|
| er-1 | `Result<_, String>` signatures in the app crate | 507 (lower bound) | ratchet, to 0 |
| er-2 | `.expect(` outside tests: app crate, tool server, other crates | 27, 11, 83 | ratchet, to 0 |
| er-3 | `let _ =` outside tests in the app crate | 199 | ratchet, to 0 |
| er-4 | string literals returned as an error that are English sentences | 110 | ratchet, to 0 |
| er-5 | repeats of a `not-now` query or fetch by the page's link helper | at most 3 (*proposed*) | budget |
| er-6 | `afterMs` when no detail gives a number | 1,000 ms (*proposed*) | budget |
| er-7 | outside text | at most 512 bytes, one line (*proposed*) | budget |
| er-8 | a `Label` | at most 120 characters (*proposed*) | budget |
| er-9 | signatures in the page's table that guesses a code from OS text | 4 lists (`failure-code.ts:31-53`) | ratchet, to 0 |
| er-10 | places that catch a panic in a service crate | 4 named edges | count held by an architecture test |
