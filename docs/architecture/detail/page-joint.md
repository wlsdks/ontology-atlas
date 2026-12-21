---
title: "The page joint: one client, one reply, nothing stale"
doc_type: architecture
status: draft
area: architecture
date: 2026-12-21
---

# The page joint: one client, one reply, nothing stale

**In one minute.** The page reaches Rust through one hand-written client of five functions. Every
type that crosses is generated. Every answer has one shape: a value, a failure, and for an act
also "Atlas cannot tell" or "waiting for the person". A failure becomes a sentence through one table and is treated by its failure
class through one function. An unknown value is drawn as unknown through one helper, and can never
become a zero. A fact on screen is held in one form by one hook, which asks again when a signal
says so and removes what it cannot confirm. An act is sent once per press, and its result is drawn
from the fact it changed, never guessed. This file decides only the page's side. The failure's own
shape is [errors.md](errors.md)'s, the wire rules are
[validation-and-config.md](validation-and-config.md)'s, the fake is [testing.md](testing.md)'s.
Words: [glossary.md](../glossary.md). Every rule is listed once more in section 14, in the
rulebook's row form.

Marks, the five criteria of a "Why" table and the citation form are the package's
([README.md](../README.md), "How each choice is argued"). Budgets and counts keep their ids; a
number this file adds has an id that starts with `pj-` and is listed in section 13.

---

## 1. What is wrong today

Each line is VERIFIED at commit `7cfd84fb46` unless marked.

| # | Today | Where |
|---|---|---|
| 1 | The page calls Rust from 270 places in 69 files, and declares 348 types by hand in 61 bridge files (N4, N5). A bridge says so itself: "Mirrors `src-tauri/src/work_status/`, which owns the contract." | `src/shared/lib/work-status/tauri-work-status.ts:3` |
| 2 | Generated types exist for one family only, written by a Rust test that fails while the committed copy differs. | `src-tauri/src/open_vault/bindings_tests.rs:34-35`, `:60`; `ts-rs` is a test-only dependency, `src-tauri/Cargo.toml:96-98` |
| 3 | A failure arrives as a rejected promise holding a bare string, `<code>` or `<code>: <detail>`. TypeScript types a caught value as `unknown`, so every caller parses it again. | `src-tauri/src/coded_error.rs:1-17`; `src/shared/lib/desktop-shell/native-error.ts:12`, `:30-35` |
| 4 | Seven helpers turn a failure into text, used from 5 to 40 files each (pj-1). One sentence table exists: `failures`, with 122 sentences (pj-2). | `src/shared/lib/failures/`, `native-error.ts`; `messages/en.json` |
| 5 | The page guesses a code by matching the operating system's English text against four lists. | `src/shared/lib/failures/failure-code.ts:31-53`, `:88-96` |
| 6 | A code with no sentence shows the machine's English detail to the person. | `native-error.ts:45` (`return detail \|\| raw`) |
| 7 | "A newer request answers instead" is a set of three code strings kept by one hook. | `src/shared/lib/open-vault/use-held-answer.ts:17` |
| 8 | One command answers `null` for five different reasons, and the page cannot tell them apart: the folder is not granted, the app data folder is missing, another read is running, a lock is poisoned, the person switched the read off. | `src-tauri/src/work_status/mod.rs:128-129`; `work_status/agent_sessions.rs:132-136` |
| 9 | When that ask is rejected, the page writes the status `'failed'` itself, the same word Rust uses for "the program failed", and keeps the old rows on screen with no bound. | `src/shared/lib/work-status/use-agent-sessions.ts:87-95` |
| 10 | A field typed `number \| null` cannot say whether `null` means "none" or "could not be read". One bridge has 23 such lines (pj-3). | `tauri-work-status.ts` |
| 11 | The page asks on timers: 18 of them (N5). The session list is asked every 2 s, and the timer keeps running while the window is hidden. | `use-agent-sessions.ts:13`, `:80` |
| 12 | Nine page modules compute a fact from facts: a verdict on the computer, wait ages, a session board. | `src/shared/lib/work-status/signals/` |
| 13 | 27 page files read the window's visibility themselves (pj-4). | `visibilitychange`, `document.visibilityState` under `src`, tests excluded |
| 14 | A reload forgets what the page was waiting for: an open permission card lives only in the page's memory, and the agent waits for ever. | `src-tauri/src/lib.rs:276-294` ends other families' work and leaves `AcpSessions`; `src/features/acp-session/model/use-acp-session.ts:173`, `:219` |
| 15 | The one place that already holds an answer correctly does three things the rest does not: it keeps the last answer until the next arrives, drops a reply for an older input, and names a wait after 400 ms and a failure after 10 s. | `use-held-answer.ts:8-11`, `:60-64`; `src/shared/lib/open-vault/reply-is-current.ts:8-10` |

Line 15 is the pattern this file makes general. Lines 1 to 14 are what it removes.

---

## 2. The shape, in one picture

```
 a screen ──► useFact(name, input)      ──┐
          ──► useAct(name)              ──┤        src/shared/lib/atlas-client/        (hand-written, once)
          ──► call(name, input)         ──┼──► call.ts ── invoke(name, input, { headers: request id })
          ──► openStream(name, input)   ──┤        ▲   the only file that imports `invoke`
          ──► whenKnown(value, arms)    ──┘        │
                                                   │ types only
                              src/shared/contract/<domain>.ts          (generated, committed)
                              src/shared/contract/<domain>.examples.ts (generated, committed)
                              src/shared/contract/reply.ts             (generated from `atlas-contract`)

 Rust ──► one signal stream ──► signal-stream.ts ──► the hooks that hold a fact of that topic ask again
```

| The page's function | Is for | Returns |
|---|---|---|
| `call(name, input)` | one fetch, or a query outside a component | `Promise<Reply<Output, Code>>` |
| `useFact(name, input)` | a query a screen draws | `Held<Output, Code>` (section 7) |
| `useAct(name)` | an act a person presses | `{ press(input), state }` (section 9) |
| `openStream(name, input, onFrame)` | content that flows: a terminal, a turn's items | a handle to close (section 10) |
| `whenKnown(value, arms)` | reading a `Known<T>` | what the arm returns (section 6) |

Nothing else on the page speaks to Rust for an operation. A *shell command* (the window, the tray,
a system panel; [acts.md](../acts.md), section 2) keeps its own small bridge and is the only other
user of Tauri's API.

---

## 3. Types are generated, and the page validates nothing twice

### R-PAGE-1. The page reaches an operation only through the client

**Rule.** `invoke`, `Channel` and `listen` are imported in `src/shared/lib/atlas-client/` and in the
bridge of a shell command, and nowhere else.

**Example.**

```ts
// before: src/shared/lib/work-status/tauri-work-status.ts:199-203
export async function readAgentSessions(repositoryPath: string, heldSerial: number | null): Promise<AgentSessionsRead | null> {
  if (!isWorkStatusAvailable()) return null;
  const readSerial = /* a safe integer, or null */;
  return invoke<AgentSessionsRead | null>('work_status_agent_sessions', { repositoryPath, readSerial });
}

// after: no bridge file. The screen writes
const sessions = useFact('agent_sessions', { repository });
```

**Why.** The alternatives are a bridge file per family (today's 61, each free to shape failures,
`null` and timing its own way) and generated bridge functions, one per operation (no hand types,
but 270 call sites would still each choose how to hold, repeat and drop an answer). One client is
the only form in which the rules of sections 4 to 10 are written once.

**Held by.** ESLint `no-restricted-imports` on `@tauri-apps/api/core` and `@tauri-apps/api/event`,
with an allow-list of the client folder and the named shell bridges. Message: "`invoke` is imported
outside the client: call the operation with `call`, `useFact` or `useAct` from
`@/shared/lib/atlas-client`". Old call sites are a ratchet (pj-5: 270 sites in 69 files today, N5),
so no file has to change on the day the client lands.

**Across the joints.** The request id rides in a header of the call, not in its arguments, so the
argument JSON of a command does not change when its family moves behind the dispatcher (VERIFIED
`InvokeOptions.headers`, `@tauri-apps/api` 2.11.1 `core.d.ts:109-127`; Rust reads it at
`tauri-2.11.6/src/ipc/mod.rs:579`). A run and an agent in a turn give the same id in their own
transport's envelope ([joints.md](joints.md)).

### R-PAGE-2. No hand-written type mirrors a wire type

**Rule.** A type the page receives from or sends to an operation is imported from
`src/shared/contract/`. That folder holds generated files only.

**Example.**

```ts
// src/shared/contract/agent-facts.ts — generated; do not edit.
// Rewrite: ATLAS_WRITE_CATALOGUE=1 cargo test -p agent-facts catalogue
export type AgentSessionsInput = { repository: RepositoryId };
export type AgentSessions = { read: Known<null>; sessions: AgentSession[]; from: Revisions };
export type AgentSessionsCode = 'repository-not-granted' | DoorCode;
export interface AgentFactsOperations {
  agent_sessions: { kind: 'query'; input: AgentSessionsInput; output: AgentSessions; code: AgentSessionsCode };
}
```

**Why.** The alternatives are hand mirrors (today's 348 types; a renamed Rust field is a silent
`undefined`) and types inferred from a runtime schema library on the page (a second source of truth
beside the Rust type). Generation from the Rust type is the only form with one author.

**Held by.** T5 (generated files are current; its message is the command that rewrites them).
Ratchet R2 (348 hand types in bridges, to 0). An architecture test over `src/shared/contract/`:
"`x.ts` in `src/shared/contract/` has no generated header: this folder is written by the catalogue
tests; put hand-written code in `src/shared/lib/atlas-client/`".

### R-PAGE-3. The page trusts the types and proves them with examples, not with a runtime check

**Rule.** The page does not parse or validate a reply of its own Rust at run time. The proof that
the TypeScript type and the bytes agree is made once, at build time: the generator test writes at
least one real output and one value of every failure code per operation into
`<domain>.examples.ts`, each `satisfies` its generated type, and the page's type check compiles
them. Rust validates everything the page sends, because Rust cannot tell a press from a page script
(`surface-exceptions-workshop.md`, ninth exception).

**Why.** The page and the Rust it speaks to are one build: the app's folder is the Vite bundle
(`AGENTS.md`, "Product and architecture"), so the two cannot be of different versions. What can
still differ is the generator's reading of a type and what `serde` really writes, for a type with
its own `Serialize`.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: hand types, no check | −− a renamed Rust field is a silent `undefined` on screen | 0 | ++ | − each bridge needs its own contract test | − 348 types to keep by hand |
| **B. A runtime schema for every reply** (`zod` is a dependency already) | ++ a wrong reply is caught | −− a second schema per type to generate and ship; a parse of a fact sheet of up to 256 KiB (Q9) on every change | − | + | − |
| **C. Generated types and compiled examples of real bytes** (chosen) | + the same drift is caught, at build time; a reply from a different build cannot occur | ++ no run-time work, no bytes shipped (examples are imported by tests only) | + the generator already exists for one family | ++ the examples are also every fake's default answer | ++ a new operation writes no page type |
| **D. Generate at build time with a framework's binding generator** | + | − a generator linked into the normal build, which core spec 9.2 refuses | −− every command rewritten to its macro | + | + |

**Switch condition.** If a page is ever served to a Rust it was not built with (a remote page, a
second app version on one socket), B becomes necessary at that transport only.

**Held by.** The page's type check over `*.examples.ts`. An architecture test: "`agent_sessions`
has no example of code `repository-not-granted`: add it to the examples in its operation's file"
(the function's name is [testing.md](testing.md)'s).

**Across the joints.** The same examples are the default answers of the one fake, the goldens of the
tool server's replies and the cases of the typed-against-named call test ([acts.md](../acts.md),
section 2). One value, written once, serves four joints.

---

## 4. One reply

### R-PAGE-4. An answer is one tagged value; no screen catches an operation's rejection

**Rule.** `call` resolves with a `Reply` and never rejects. A screen narrows on `kind`. The one
`try`/`catch` around `invoke` is inside `call.ts`, and it turns a broken bridge into a failure of
the same shape.

```ts
// src/shared/contract/reply.ts — generated from the `atlas-contract` crate
export type Reply<Value, Code extends string> =
  | { kind: 'ok'; value: Value }
  | { kind: 'failed'; failure: Failure<Code> }
  | { kind: 'unsettled'; unsettled: Unsettled }           // acts only: Atlas cannot tell
  | { kind: 'waiting'; waiting: Waiting };                // acts only: a card asks the person ({ cardId, requestId })

export type Failure<Code extends string> = {
  code: Code;
  class: FailureClass;      // invalid | not-allowed | changed | superseded | not-now | outside | defect
  retry: Retry;             // { kind: 'never' } | { kind: 'after'; afterMs: Millis } | { kind: 'ask' }
  details: DetailsOf<Code>; // typed named values; never prose
  requestId: RequestId;
  outsideText: string | null;   // one squeezed line of a program's own words; the technical fold only
};
```

The shape, the seven failure classes and what sets `retry` are [errors.md](errors.md)'s, section 2.
The envelope follows the wire rules like any other union: tagged with `kind`, camelCase fields.

**Example.**

```ts
const reply = await call('note_text', { note });
switch (reply.kind) {
  case 'ok':     return draw(reply.value);
  case 'failed': return showFailure(reply.failure);   // section 5
}                // 'unsettled' and 'waiting' are not in a fetch's type, so the compiler asks for nothing more
```

**Why.**

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: a rejected promise with a string, or a bare `null` | −− the compiler cannot see a forgotten failure; 33 files read the code again (pj-1); five causes share one `null` (line 8 of section 1) | 0 | ++ | − | − |
| **B. Reject with a typed object** | − `catch (error)` is still `unknown`; an act's "cannot tell" has no place but an exception | + | + | − | + |
| **C. Resolve with a tagged value** (chosen) | ++ a `switch` without the failed arm does not compile; "cannot tell" is an arm, not an error | + one envelope per reply, about 20 bytes | + a family's replies change in the slice that moves it, with its fakes ([ai-extension.md](../ai-extension.md), 3.1) | ++ a fake answers a failure as plain data | ++ |
| **D. Two calls**: one for the value, one for "what went wrong last" | −− a race between the two | + | − | − | − |

**Switch condition.** None foreseen: B is strictly weaker under TypeScript's typing of `catch`.

**Held by.** The lint of R-PAGE-1 makes `call` the only way, so no screen can see a rejection of
an operation. `@typescript-eslint/switch-exhaustiveness-check` on unions from
`src/shared/contract/`: "the `failed` arm of `Reply` is not handled: show it with `FailureLine` or
`treatmentOf`".

### R-PAGE-5. A failure the page makes itself has the same shape and comes from one closed list

**Rule.** The page may build a failure only with `pageFailure(code)`, for a code of the closed list
in `src/shared/lib/atlas-client/page-failures.ts`. The list starts with four:

| Code | Failure class | When |
|---|---|---|
| `no-runtime` | `outside` | there is no app runtime: a plain browser or a test without the fake (`surfaces.md`, "One build, thin bridges") |
| `no-answer` | `defect` | no reply within the give-up bound (pj-7): the app not answering its own page is none of the things `outside` names, and a person cannot fix it, so "Try again" is followed by "Report"; today's `NO_ANSWER_CODE`, `use-held-answer.ts:14` |
| `bridge-broken` | `defect` | `invoke` itself rejected: the command is not registered, or a reply did not serialize |
| `legacy-failure` | `outside` | during migration only: a command that has not moved behind the dispatcher rejected with today's `code: detail` string; the detail `code` is the text before its first colon (for example `write-timeout`, VERIFIED `acp/session.rs:22`). So a screen sees one failure form for the whole migration. It leaves the list with the last fall-through command (ratchet R1) |

A rule the page used to check itself (a name already taken, a path outside the vault) is not a page
failure: it is Rust's, because a rule the app and agents share lives in Rust (`AGENTS.md`). A wrong
value in a form field is not a failure at all; it is the field's own state.

**Why.** The alternatives are to let any page code mint a failure (today's: 40 files name
`codedFailure`, so a rule can live on the page unseen by a run or an agent) and to forbid page
failures altogether (the three above have no Rust to come from). A closed list of three keeps the
exception visible.

**Held by.** An architecture test: "`codedFailure('x', …)` builds a failure outside the page list:
return it from the operation in Rust, or add `x` to `page-failures.ts` with its failure class".
Today 40 files name `codedFailure` (pj-1); that is the ratchet's start.

---

## 5. Showing a failure

### R-PAGE-6. A failure's sentence comes from its code and its details through one table

**Rule.** There is one sentence table, the `failures` namespace of each locale. Its keys are
exactly the codes the catalogue declares plus the page list. A sentence's placeholders are exactly
the details of its code. No text that arrives in a failure is parsed, matched or shown as the
sentence. `outsideText` appears only inside the fold "Copy details", beside the code, the failure
class, the request id and the app's version.

**Example.**

```jsonc
// messages/en/failures.json
"worktree-busy": "{agent} is working in {worktree}. End it first, or wait until it stops."
```
```ts
// the generated code's details: { agent: Label; worktree: Label }
const { sentence } = useFailureSentence(reply.failure);   // one argument; no fallback text to pass
```

Today's hook takes a fallback because a code may be missing (`use-failure-sentence.ts`). In the
target a code cannot be missing, so the fallback argument goes.

**Why.** The form of the sentence itself (what happened, why, what to do) is
[errors.md](errors.md)'s. This rule is only that the page has one road from failure to words.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: two tables, seven helpers, a fallback to English detail | −− a person reads machine English (line 6 of section 1); a code can lack a sentence in one locale | 0 | ++ | − | − |
| **B. Rust sends the finished sentence** | − Rust cannot know the reader's locale (`coded_error.rs:1-3`, unchanged lines); an agent would be handed prose to parse | + | − | − | + |
| **C. One table keyed by generated codes, typed details** (chosen) | ++ a missing sentence fails the build in every locale; a placeholder that is not a detail fails it too | + | + the one `failures` catalogue is keyed by code family by family | ++ generated, then compared | ++ a new code is one line per locale |
| **D. A sentence per screen** | − the same failure reads differently in two places | − | + | −− | − |

**Switch condition.** If a locale needs a sentence whose structure no placeholder set can give
(plural or gender agreement over two details), that sentence gets an ICU message in the same
table; the table does not split.

**Held by.** A generated-then-compared test: "code `worktree-busy` has no sentence in `ko`: add
`failures.worktree-busy` to `messages/ko/failures.json`"; "sentence `x` names `{count}`, which is
not a detail of `x`: use one of `agent`, `worktree`"; "`failures.y` is no code of any operation:
delete it". Ratchets: files that derive a code from text (pj-1, to 0, when the four lists of
`failure-code.ts:31-53` are deleted). The page already holds its sentences in one `failures`
catalogue of 122 (VERIFIED at `abd83933b4`, commit `3c4068b626`), so what remains is keying it by
generated codes.

### R-PAGE-7. A screen treats a failure by its failure class, through one function

**Rule.** `treatmentOf(failure)` is the only code that reads `class` and `retry`. A screen never
chooses silence, a banner or a retry by looking at a code.

| Failure class | What the page does, everywhere | Offers |
|---|---|---|
| `superseded` | nothing: the reply is dropped inside the client and no screen sees it | — |
| `invalid` | the sentence at the field the detail `field` names; the input stays as typed | — |
| `not-allowed` | the sentence in place | the grant the detail `needs` names, when there is one |
| `changed` | the sentence in place, and the facts this screen holds are asked again | — (never the same call again) |
| `not-now` | nothing at first: the client repeats the call as `retry` says (R-PAGE-8); past its bound, the sentence in place | "Try again" |
| `outside` | the sentence in place; as a banner only when the whole screen depends on it | "Try again" |
| `defect` | one fixed sentence, the same on every screen | "Copy details" |

```ts
// src/shared/lib/atlas-client/failure-treatment.ts
export function treatmentOf(failure: Failure<string>): Treatment {
  switch (failure.class) { /* seven arms, no default */ }
}
// a screen
<FailureLine failure={held.failure} onTryAgain={held.askAgain} />
```

A screen may add a **repair**: a button that fixes one named code ("Choose the folder again" for
`vault-root-not-granted`). It is declared as data, `repairs: Partial<Record<Code, Repair>>`, passed
to `FailureLine`. A repair adds an action; it never changes the treatment.

**Why.** The seven failure classes each answer "who must act" ([errors.md](errors.md)), so a
treatment per failure class is complete, and a new code needs no page code at all. The
alternatives are a treatment per code (every new code needs page code; two screens drift) and a
treatment per screen (today's: the same failure is a banner here and silence there). Both fail the
"one way" seam test.

**Held by.** ESLint `no-restricted-syntax`: a `switch` or comparison on `.class` or `.retry`
outside `failure-treatment.ts` fails with "the failure class is read in one place: use
`treatmentOf(failure)` or `FailureLine`". A comparison of `.code` to a string literal outside a
`repairs` table fails with "a screen does not branch on a code: declare a repair, or ask for a
detail in the operation's failure".

### R-PAGE-8. Only the client repeats a call, and only as `retry` says

**Rule.** `retry.kind` is `never`, `after` or `ask`. On `after`, the client waits `afterMs` and
sends the same call with the same request id, at most pj-8 times and never past the give-up bound
(pj-7). On `ask`, nothing repeats until the person presses. On `never`, nothing repeats. No screen,
hook or effect contains a retry loop.

**Example.** An act answers `busy` (`not-now`, `after` 1000 ms) because another act holds the claim
on its target (Q32). The client asks again once a second; the pressed control stays in "doing"
(R-PAGE-16); after the bound the control shows the sentence for `busy` with "Try again".

**Why a repeat is safe.** A query and a fetch change nothing. An act carries its request id, and
the door answers a second call with that id by its receipt or by joining it
([acts.md](../acts.md), section 4). So the same repeat rule holds for all three kinds. The
alternatives, a retry loop per hook (today's: each with its own count and delay) and no automatic
repeat at all (a person presses "Try again" on a wait of one second), fail "one way" and "no
visible joint" in turn.

**Held by.** The client's own tests on the fake's clock. An architecture test over `src/`: a
`setTimeout`, `setInterval` or recursion around `call(` outside the client fails with "a screen does
not repeat a call: `retry` in the failure decides, and the client does it".

---

## 6. Unknown values

### R-PAGE-9. Unknown is read through one helper and drawn as unknown

**Rule.** A value Rust cannot always tell is a `Known<T>` on the wire:
`{ kind: 'known', value } | { kind: 'as-of', value, sinceAt, basis } | { kind: 'unknown', why }`
([attack-fixes.md](attack-fixes.md), "One form for cannot tell"). The page reads it only with
`whenKnown(value, { known, unknown })` or draws it with `KnownValue`. Both arms are required; the
`known` arm is also handed the "as of" time when there is one, and `KnownValue` draws that mark
itself, so a screen cannot show a value known only as of earlier as if it were current.
The `unknown` arm returns what a person sees for "Atlas cannot tell": never a number, an empty
list, a default, or the value last shown. The one list of reasons and the rule for "known as of a
time" are [state-and-recovery.md](../state-and-recovery.md)'s; the page draws what arrives and
adds no state of its own.

**Example.**

```tsx
// before: an unknown count is a null that some screen turns into 0
<Count value={row.ahead ?? 0} />

// after
<KnownValue of={row.ahead} known={(ahead) => <Count value={ahead} />} />
// with no `unknown` prop, KnownValue draws the one default: a dash whose accessible name and
// tooltip are the sentence for `why`, for example "Not read yet" or
// "Atlas missed some changes while the computer slept. It is reading again."
```

The sentences for `why` live in one namespace, `unknown`, keyed by the closed list of reasons.
Each says what will end the unknown, because each reason names that.

**Why.**

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: `T \| null`, each screen decides | −− "could not be read" is drawn as none or as 0; record `236a2b21`'s falsifier, "a hung agent shows a mark of work", is this bug | 0 | ++ | − | − |
| **B. A separate flag beside each value** (`ahead`, `aheadKnown`) | − the flag can be ignored; two fields can disagree | + | + | − | − |
| **C. A tagged value read through one helper** (chosen) | ++ the value cannot be reached without naming the unknown arm; every unknown says why and since when | + about 40 bytes per unknown value; none for a value that is always known | + a fact sheet changes with its slice | ++ one component test covers every reason | ++ |
| **D. Unknown as a failure of the whole reply** | −− one unreadable source blanks a screen whose other values are fine | + | + | + | − |

**Switch condition.** If a fact sheet's size on the fleet fixture passes Q9 because of unknowns, the
sheet carries one `unknown` per source and marks each value by reference; the page's helper keeps
its shape.

**Held by.** ESLint `no-restricted-syntax`: reading `.kind`, `.value` or `.why` of a `Known`
outside `known.ts` fails with "a `Known` value is read with `whenKnown` or `KnownValue`, so the
unknown arm cannot be skipped". The generator refuses a `Known` nested in anything but
`Known<Option<T>>` (wire rule 5, [validation-and-config.md](validation-and-config.md)). A component
test renders `KnownValue` for every reason and fails on one with no sentence in a locale.

### R-PAGE-10. `null` means "known, none"; `undefined` never crosses

**Rule.** An output's optional field is always present, as `T | null` (wire rule 4). The page
treats `null` as a known absence and draws the empty form for it. A whole reply is never `null`.
The page sends an absent optional input as an omitted key.

**Example.** `branch: string | null` is a detached checkout, drawn as "no branch".
`branch: Known<string | null>` can also be "Atlas cannot tell", drawn by R-PAGE-9. The five causes
behind today's `null` reply of the session read (line 8 of section 1) become: one failure
(`repository-not-granted`, `not-allowed`), one defect, one that no longer exists (a query never
waits for a lock: it reads the owner's present), and one unknown (the person switched the read
off).

**Why.** The alternatives are to let `null` mean either (today's) and to drop absent fields from
the JSON (today's 307 `skip_serializing_if`, counted in
[validation-and-config.md](validation-and-config.md)). The first hides a failed read; the second
gives the page `undefined`, a third state no type names.

**Held by.** The generator test refuses `skip_serializing_if` and an `Option` as an operation's
whole output, with the wire rule's message. On the page,
`@typescript-eslint/no-unnecessary-condition` flags `=== undefined` on a generated field.

### R-PAGE-11. The page computes no fact from facts

**Rule.** A threshold, a verdict, a headline, an aggregate over rows of which one may be unknown,
and an ordering that carries meaning are computed in Rust and arrive as fields. The page formats,
lays out and translates. The one thing the page derives from a clock is the wording of an age
(R-PAGE-14).

**Example.** "This computer is under load" is `machine.verdict` in the fact sheet, a closed enum
the page translates. Today `signals/computer-verdict.ts` computes it on the page. How long a
session has waited is an age Rust sends.

**Why.** A rule the app and agents share lives in Rust (`AGENTS.md`). A run and an agent in a turn
read the same fact sheet through the same query ([events.md](../events.md), section 6); a verdict
computed on the page would not exist for them, and a second copy in Rust would drift. The
alternatives are to keep the page's derivations (a run cannot see them) and to compute in both
places (two copies of a rule, which `AGENTS.md` forbids: "Add no new TypeScript copy").

**Held by.** Ratchet pj-6: files under `src/shared/lib/work-status/signals/` (9 today), to 0, each
moving with its fact sheet. Review holds the general rule, because no lint can tell arithmetic that
formats from arithmetic that decides; the fleet gate's page spec is the backstop: it compares each
headline and verdict on screen with the sheet's field.

---

## 7. Holding a fact

### R-PAGE-12. A fact on screen is held in one form, by one hook

**Rule.** A component that draws a query's answer uses `useFact`. It returns:

```ts
export type Held<Value, Code extends string> =
  | { status: 'first-ask'; waitNamed: boolean }                               // nothing to draw yet
  | { status: 'shown'; value: Value; unconfirmed: boolean; waitNamed: boolean }    // drawn; maybe being confirmed
  | { status: 'failed'; failure: Failure<Code>; askAgain: () => void };       // nothing drawn but the failure
```

There is one copy of a held fact per question (`name` and input), shared by every component that
asks it, and it is dropped when the last one unmounts. No store, context or module variable holds a
second copy.

**Example.**

```tsx
const held = useFact('agent_sessions', { repository });
return (
  <FactView held={held} none={(sheet) => sheet.sessions.length === 0}>
    {(sheet) => <SessionList sessions={sheet.sessions} />}
  </FactView>
);
```

`FactView` draws the four states that are not a value, each with one component (R-PAGE-21).

**Why.** This is `useHeldAnswer` (line 15 of section 1) made the only pattern.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: each hook its own `useState`, timer and visibility check | −− 18 timers, 13 listeners (N5); each decides staleness its own way | 0 | ++ | − | − |
| **B. A general data-fetching library** | + caching and deduplication exist | − a dependency whose cache is time-based (stale times, refetch on focus), against "a signal says when, never a clock"; a second cache beside Rust's present | − | + | + |
| **C. One small hook over the client's table of questions** (chosen) | ++ one place decides what is current | + a few hundred lines, no dependency (pj-9) | + a hook moves with its family | ++ one fake, one clock | ++ a screen writes one line |
| **D. A global store filled by pushed content** | − content on a push is what signals forbid (I7); a hung page would queue it | − | −− | − | + |

**Switch condition.** If three or more screens need paged or endless lists with their own cache
rules, B is looked at again for fetches only; queries stay on C.

**Held by.** The lint of R-PAGE-1 (a component cannot ask another way). An architecture test:
"`useEffect` in `x.tsx` calls `call(` for a query: use `useFact`, which also listens for the
signal".

### R-PAGE-13. A signal says when to ask; the page never polls and never trusts a push for content

**Rule.** The client opens one signal stream for the window. A frame is a list of
`(topic, revision)` (Q8). Every reply to a query carries `from`, the revisions it was built from
([facts.md](../facts.md), section 2.4). For each held fact the client applies four steps, in this
order, and no screen can change them:

1. **Ask on mount**, and when the input changes.
2. **Ask again** when a frame names a topic of `from` with a higher revision than the one held.
3. **One ask in flight per question.** A frame that arrives during an ask sets "ask once more";
   a hundred frames set it once.
4. **Drop a reply that is older** than what is shown: any topic of its `from` below the held one.
   This is `replyIsCurrent` (`reply-is-current.ts:8-10`), for every fact.

A new stream (the page reloaded, or the app process restarted) carries a new stream id. Revisions
restart with the app process ([events.md](../events.md), section 6), so on a new stream id every
held fact is marked `unconfirmed` and asked again, and no old revision is compared with a new one.

**Example.** An agent ends. `agent-facts` raises `Agents{repository}` to 41 and the hub fills the
page's slot. The frame `[(Agents{r}, 41)]` arrives; `useFact('agent_sessions')` holds `from`
`Agents{r}: 40`, so it asks; the reply carries 41 and replaces the sheet. A second screen that asks
the same question shares the one ask. Today's hand-made form of this is the `readSerial` the page
sends back so that an unchanged answer carries no rows (`work_status/mod.rs:122-123`); the signal
replaces it, because the page no longer asks when nothing changed.

**Why.** [events.md](../events.md), section 11.1, decided signals over levels against a content
bus and an event log. This rule is the page's half: the consumer re-reads the level.

**Held by.** Two tests, one style on each side. The client's property test on the fake: for any
order of frames and replies, the value shown is never built from a lower revision than one already
shown, and after the last frame the page shows the last revision. Step 4 has a test of its own,
because it carries the rule: in a replay of 20,000 steps with replies out of order, about as many
older replies arrived as frames, and without the compare the page ended on a stale value
([joints.md](joints.md), J4). The test plants a reply built from revision 40 after one from 41 and
asserts that 41 stays. And committed frames: the Rust
side's signal frames, with their acknowledgements and one restart, are recorded once by a Rust test
and replayed in the page's tests, so the joint is tested from both sides against one file (the
method is [testing.md](testing.md)'s). Ratchet R3: page timers that ask for facts, 18 to 1. The
lint of R-PAGE-1 forbids `listen` outside the client (13 listeners today, N5).

### R-PAGE-14. The page has one timer that asks and one ticker that draws

**Rule.**

- **The lease renewal** is the one timer that sends anything (R3). The client renews, while the
  window is visible, the lease for the topics of the facts now held; hidden, it stops, the lease
  lapses, and the fact owner stops reading ([facts.md](../facts.md), section 2.3). The client alone
  reads the window's visibility.
- **The ticker** is `useNow(stepMs)`: one shared interval for the page, at the coarsest step any
  mounted reader asked for, stopped while the window is hidden. It is for wording an age from a
  moment in a fact sheet ("3 min ago").
- **A threshold is never crossed on the page.** "No sign for ten minutes" is a headline the
  resolver computes; the owner raises the revision when the age crosses the bound
  ([state-and-recovery.md](../state-and-recovery.md), section 5.6), and the page learns it by
  signal.

**Example.** `lastSignAt` is a moment in the sheet; the row shows `ageWords(now, lastSignAt)` and
repaints every 30 s. Whether the row says "working" or "says it is working; no sign for 12
minutes" is `headline`, never a comparison on the page.

**Why.** The alternatives are a timer per hook (today's 18, each with its own visibility rule, one
of which keeps ticking while hidden: line 11 of section 1) and no clock on the page at all (Rust
would raise a revision every second to keep "3 s ago" true, which spends the signal budget on
wording).

**Held by.** Ratchet pj-4: files that read `visibilitychange` or `document.visibilityState`
(27 today), to the client's one. Lint: `setInterval` outside `use-now.ts` and the client fails with
"a screen keeps no timer: ask with `useFact`, word an age with `useNow`".

### R-PAGE-15. Nothing unconfirmed stays drawn as current

**Rule.** The page shows a value as current only while all four hold. When one fails, the value
changes as the table says. This is what "the page shows nothing stale" means.

| # | Condition | When it fails |
|---|---|---|
| 1 | it answers the question now asked: same repository, folder and input | **at once**, nothing of the old scope stays drawn; the fact is `first-ask` |
| 2 | the page knows of no newer revision of its topics | `unconfirmed` is true; the old value stays, so the screen does not blink |
| 3 | `unconfirmed` has lasted less than the naming bound (pj-10) | `waitNamed` is true and the screen says it is updating |
| 4 | an ask has been answered within the give-up bound (pj-7) | the value is **removed**; the fact is `failed` with `no-answer` and "Try again" |

A hidden window holds no lease, so on becoming visible every held fact is `unconfirmed` until its first
reply. An unknown is not stale: a value Rust cannot tell arrives as unknown with its reason
(R-PAGE-9), and that is current. A value Rust knows only as of an earlier time arrives marked so,
with that time, and the page draws the mark; the page never decides that by its own clock.

**Why hold and then remove.** Holding avoids a blink on every change (the reason for
`useHeldAnswer`'s hold-then-swap). Removing after the bound keeps the promise: a value older than
the bound with no confirmation is no longer a fact the page may state. The two bounds are today's,
for search, with their source in the code (`use-held-answer.ts:8-11`).

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: each screen decides | −− the session list keeps its old rows with no bound after a failed ask (line 9 of section 1) | 0 | ++ | − | − |
| **B. Blank on every change until the new reply** | + never stale | − a blink on every signal; rows jump | + | + | − |
| **C. Hold, name the wait, then remove** (chosen) | ++ stale has a bound and a name | + two clocks per held fact, on the one ticker | + already the behaviour of search | ++ on the fake's clock | ++ |
| **D. Show the value with its age and let the person judge** | − a person must read an age on every number | + | − | − | − |

**Switch condition.** If a fact's normal read takes longer than the give-up bound (a first Git pass
on a very large repository), its owner answers unknown, "not read yet", at once and signals when
it has read; the bound is not raised per screen.

**Held by.** The client's tests on the fake's clock for the four rows. The fleet gate's page spec:
after the stream is cut for longer than pj-7, no row of the old sheet is in the document.

---

## 8. What a first ask, an empty answer, an unknown and a failure look like

### R-PAGE-21. The four states that are not a value have one component each

**Rule.** A screen composes `FactView`. It does not draw its own wait, empty line, unknown mark
or failure line.

| State | Means | Component (`src/shared/ui/fact-state/`) |
|---|---|---|
| first ask | nothing can be said yet | `first-ask.tsx`: nothing for pj-10, then the screen's skeleton |
| none | known, and there is nothing | `none-line.tsx`, with the screen's own sentence |
| unknown | Atlas cannot tell, and why | `unknown-value.tsx` (R-PAGE-9) |
| failed | the ask did not work | `failure-line.tsx` (R-PAGE-7) |

**Why one each.** A person must be able to tell "none" from "cannot tell" from "broken" at a
glance, the same way on every screen; a second look for one of them is a visible joint. The
alternatives are a look per screen (today's) and one shared "nothing here" state for all four,
which is the confusion of line 8 of section 1 drawn on screen.

**Held by.** Review, and the design system's screen-pattern layer, because whether a component is
"a wait" cannot be told by a lint. A ratchet counts imports of the generic spinner primitive
outside `fact-state/` (pj-11; counted when the slice starts).

---

## 9. Acts and receipts

### R-PAGE-16. A press sends one act with one request id, and the control's state is the request's

**Rule.** `useAct(name)` mints the request id at the press. Until the act settles, the hook's
`state` is `doing`, and that state, not a local flag, disables the control. A second press while
`doing` sends nothing. If the same id is asked again (a repeat by `retry`, or after a reload), the
door joins it or answers its receipt.

```ts
export type ActState<Receipt, Code extends string> =
  | { status: 'idle' }
  | { status: 'offered'; offer: Offer }                        // waits for the person's confirmation
  | { status: 'waiting'; cardId: CardId }                      // a run's or an agent's act waits for the person
  | { status: 'doing' }
  | { status: 'done'; receipt: Receipt }
  | { status: 'failed'; failure: Failure<Code> }               // it did not happen
  | { status: 'unsettled'; unsettled: Unsettled; checkAgain: () => void };   // Atlas cannot tell

const end = useAct('end_agent');
<Button disabled={end.state.status === 'doing'} onPress={() => end.press({ agent: row.key })}>End</Button>
<ActLine state={end.state} />
```

**Why.** The alternatives are a `settled` flag in each component's state (today's:
`use-permission-answer.ts:28-37` guards a double press with React state, so two presses inside one
render can both pass) and a guard in Rust alone (correct, but the control would look pressable
while it is not). The request id gives one guard both sides read.

**Held by.** The hook's tests: two presses in one frame send one call. T21's door suite proves the
other half (the same id twice gives one effect).

### R-PAGE-17. An offer and a card are drawn by one component from the one offer shape

**Rule.** An act a person confirms goes `press` → `offered` → the person's confirmation →
`doing`. `OfferCard` draws any offer: its targets, each with kind, name, one line of detail and
whether the act can be undone ([acts.md](../acts.md), section 4). The same component draws a card
in *Needs you* for an act a run or an agent asked for. A new act brings no page code for its
confirmation.

**Why.** The alternatives are a dialog per act (today's: Cleanup's plan, the leftover question,
the permission card are three components with three state machines) and a free-form card the act
fills with its own markup (the page would run layout an act chose). One shape keeps "no visible
joint": a person learns one confirmation.

**Held by.** The `Offer` type is generated (R-PAGE-2). A component test renders `OfferCard` for
the example offer of every act in the catalogue: "`<act>`'s example offer does not render: an offer
has one shape (acts.md 4)".

### R-PAGE-18. An act's result is drawn from the fact it changed, never guessed

**Rule.** The page never edits a held fact. After an act is done, the changed fact arrives by
signal like any other change. The door settles an act from its fact owner's level, so the receipt
of a done act carries the `(topic, revision)` pairs at which the owner showed the effect
([acts.md](../acts.md), section 4). `useAct` stays in `doing` until every fact the page holds of
those topics is at that revision, or the give-up bound passes.

**Example.** The person ends an agent. The act answers `ok` with `settledAt: [(Agents{r}, 41)]`.
The row still shows the agent, and its button still shows "Ending…". The frame for 41 arrives, the
sheet is asked, the row leaves. At no moment is the button idle beside a living row, and a receipt
is never newer than the row beside it.

**Why.**

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: each screen refreshes after its command | − a refresh that is forgotten leaves the old row; a refresh that races shows it for a frame | 0 | ++ | − | − |
| **B. Draw the expected result at once and undo it on failure** | −− the page states something Atlas has not observed; an unsettled act has no truth to undo to (I4) | + | − | − | + feels instant |
| **C. Hold "doing" until the fact arrives at the receipt's revision** (chosen) | ++ what is drawn was observed | + one list of pairs per receipt | + | ++ on the fake | + |
| **D. The act's reply carries the new fact sheet** | − a second road for content, and the other screens still need the signal | − | − | − | + |

**Switch condition.** If a person can feel the wait on the fleet fixture (the walk of the slice
judges it), the answer is a faster targeted read by the owner after the act; never B.

**Held by.** The type: a held fact has no setter, so there is nothing to call. The hook's tests on
the fake prove the order.

### R-PAGE-19. "Cannot tell" is its own state, with its own words and its own action

**Rule.** An `unsettled` reply is drawn as "Atlas cannot tell whether this happened", with the step
it reached and since when. It offers **Check again**, which asks with the same request id and can
only answer what the door has since observed. It never offers "Try again", and the client never
repeats it ([failure-modes.md](../failure-modes.md): an unknown result is never repeated). An
unrecorded stop (record D7) is drawn from its own receipt value: "Stopped. Not recorded.", then
"Recorded afterwards".

**Why.** The alternatives are to draw it as a failure (a person presses "Try again" and the effect
may happen twice) and to draw it as done (the page states what Atlas did not observe). Both break
invariant I4.

**Held by.** The type: `unsettled` is an arm of `Reply` and of `ActState`, so `FailureLine` cannot
be handed it. A component test of `ActLine` for the example of every act: the unsettled example
renders no control whose action is a new request id.

### R-PAGE-20. After a reload the page asks what is pending; it stores no request id

**Rule.** Pending acts and open cards live in Rust: receipts with the door (Q12), a card with the
conversation or the run that asked. On mount the client asks the query `pending_for_window` and
fills each `useAct` and *Needs you* from its answer. The page writes no request id, offer or card
to `localStorage`, `sessionStorage` or IndexedDB.

**Why.** `local-first.md`: the page's stores hold folder records and preferences only; "no user
state, edits, approvals or drafts". A reload is then not a special case: it is a first ask. The
alternatives are to keep pending work in the page's memory (today's: line 14 of section 1, the
agent waits for ever) and to keep it in the page's storage (a new store for approvals, which that
rule forbids).

**Held by.** The existing storage contract tests (IndexedDB holds folder records only). An
architecture test: "`sessionStorage` is written in `x.ts`: pending work is asked from Rust with
`pending_for_window`".

---

## 10. Streams

### R-PAGE-22. Content that flows is consumed through the client, in order or not at all

**Rule.** `openStream` attaches to a stream. The first frame is a snapshot: the whole present
state. Each later frame has a sequence number one above the last. The client acknowledges what
it has handed on. On a gap, a frame out of order, or more than Q27 not acknowledged, the client
drops what it has, detaches and attaches again from a new snapshot. It never patches a hole, and a
screen never sees a frame out of order. One item larger than the cap is sent in parts by the
stream's owner ([events.md](../events.md) owns that rule); the client joins the parts before a
screen sees the item.

**Example.** A conversation's events are a stream. The page hangs for a second; Rust stops at
256 KiB not acknowledged (Q27) and ends the attachment; the client attaches again, receives the
conversation as it is now, and the screen redraws once. Today the page buffers early events itself
with its own two bounds and stops the agent on overflow
(`src/shared/lib/agent-chat/tauri-acp.ts:295-296`, `:305-315`); in the target the overflow costs a
redraw, not the conversation.

**Why.** The alternatives are an unbounded buffer on either side (a hung page grows Rust's memory)
and a patch protocol that asks for the missing frames (a second, rarely run path whose bugs show
only under load). Starting again from a snapshot is the one path, and it is run on every attach.

**Held by.** The client's property test: for any interleaving of frames, drops and reattachments,
the screen's fold equals the fold of a fresh attachment. Committed frames, as for signals
(R-PAGE-13): one recorded stream with a restart in it, replayed on the page. The lint of R-PAGE-1
(`Channel` is imported only in the client).

---

## 11. Where each file lives

| Path | Holds | Written by |
|---|---|---|
| `src/shared/contract/<domain>.ts` | the types and the operation map of one domain | its crate's catalogue test |
| `src/shared/contract/<domain>.examples.ts` | real values, each `satisfies` its type | the same test |
| `src/shared/contract/reply.ts` | `Reply`, `Failure`, `FailureClass`, `Retry`, `Known`, the reasons, `Unsettled`, `Offer`, `Receipt`, the signal frame, the door's codes | the `atlas-contract` crate's test |
| `src/shared/lib/atlas-client/call.ts` | `call`; the one import of `invoke`; the request id | hand |
| `src/shared/lib/atlas-client/signal-stream.ts` | the one stream, the table of questions, the lease renewal, visibility | hand |
| `src/shared/lib/atlas-client/use-fact.ts`, `use-act.ts`, `open-stream.ts`, `use-now.ts` | the hooks | hand |
| `src/shared/lib/atlas-client/known.ts`, `failure-treatment.ts`, `page-failures.ts` | the helpers of sections 5 and 6 | hand |
| `src/shared/ui/fact-state/` | `fact-view.tsx`, `first-ask.tsx`, `none-line.tsx`, `unknown-value.tsx`, `failure-line.tsx`, `act-line.tsx`, `offer-card.tsx` | hand |
| `messages/<locale>/failures.json`, `unknown.json` | the two sentence tables | hand, checked against the generated codes |

The hand-written client is small on purpose (pj-9). It is `shared`, so every layer may import it
(`.claude/rules/architecture.md`, "Layers"), and it imports no layer above it. Names follow that
rule file: kebab-case modules, a name that says what the file owns.

---

## 12. The six seam tests, applied to this joint

The same six questions are asked of every joint in [joints.md](joints.md). Here they are for the
six things that reach the page.

| What reaches the page | One shape | One word | One way | One failure form | One test style | No visible joint |
|---|---|---|---|---|---|---|
| a type | a generated declaration | the Rust name, camelCase fields | imported from `src/shared/contract/` | — | generated, then compared (T5) | a new operation needs no page type |
| a reply | `Reply` with `kind` | ok, failed, unsettled | `call` resolves; nothing rejects | `Failure` | the examples compile | the same value is the fake's answer, the tool server's golden and the run's typed result |
| a failure | `Failure` | failure, failure class, detail, request id | `treatmentOf`, `FailureLine` | itself | every code has a sentence in every locale | a person, an agent and the log see one code and one request id |
| an unknown | `Known<T>` | unknown, with its reason | `whenKnown`, `KnownValue` | not a failure | every reason renders | "cannot tell" reads the same in a row, a card and a tool's answer |
| a signal | `(topic, revision)` | topic, revision, signal | the one stream; `useFact` asks | a lost stream is `unconfirmed`, then `no-answer` | the ordering property, and committed frames | the page, a run and a waiting fetch all re-read the same query |
| a receipt | the `ok` arm's receipt, or `Unsettled` | receipt, request id, unsettled | `useAct` | `Failure`, or the unsettled arm | T21's suite and the hook's tests | the control stays "doing" until the fact shows the change |

---

## 13. Numbers this file adds

Their home is [quality-and-budgets.md](../quality-and-budgets.md), section 8.

| Id | Kind | What | Today | Target | Counted by |
|---|---|---|---|---|---|
| pj-1 | count, ratchet | page files, tests excluded, that name a helper turning a failure into text: `codedFailure` 40, `failureCodeOf` 33, `useFailureSentence` 24, `useNativeErrorLookup` 10, `parseNativeError` 8, `toErrorMessage` 5, `nativeErrorMessage` 5 | as listed | one road: `useFailureSentence` and `FailureLine` | `grep -rl` under `src` |
| pj-2 | count | sentences in the `failures` catalogue | 122 (VERIFIED at `abd83933b4`) | one per failure code | keys of `messages/en.json` |
| pj-3 | count | lines typed `number \| null` in `tauri-work-status.ts` (357 lines) | 23 | the file is gone | `grep -c` |
| pj-4 | ratchet | page files that read the window's visibility | 27 | 1 | `grep -rl` for `visibilitychange`, `document.visibilityState` |
| pj-5 | ratchet | `invoke` call sites outside the client | 270 in 69 files (N5) | shell bridges only | N5's count |
| pj-6 | ratchet | page modules that compute a fact from facts | 9 files in `signals/` | 0 | file count |
| pj-7 | budget | give-up bound: a held fact with no answered ask | 10 s for search (`SEARCH_GIVE_UP_MS`) | 10 s for every fact | the client's test |
| pj-8 | budget | repeats of one call by the client on `not-now` | none | at most 5, and never past pj-7 (*proposed*) | the client's test |
| pj-9 | budget | hand-written lines of the client, tests excluded | 0 | at most 800 (*proposed*) | line count in the slice |
| pj-10 | budget | naming bound: `unconfirmed` or first ask before the screen says so | 400 ms for search (`SEARCH_WAIT_NAMED_AFTER_MS`) | 400 ms for every fact | the client's test |
| pj-11 | ratchet | imports of the generic spinner outside `fact-state/` | not counted | falls | counted when its slice starts |

**What this file needs from the package's files**, each written there in the fix round:

| Of | What | Why |
|---|---|---|
| [acts.md](../acts.md), section 4 | a done act's receipt carries the `(topic, revision)` pairs at which its owner showed the effect | R-PAGE-18 |
| [facts.md](../facts.md) | a query `pending_for_window`: the receipts not yet read and the cards open for this window | R-PAGE-20 |
| [events.md](../events.md), section 6 | the signal stream's first frame carries a stream id | R-PAGE-13 |
| [ai-extension.md](../ai-extension.md), section 3 | the generated file list gains `<domain>.examples.ts` and `reply.ts` | R-PAGE-2, R-PAGE-3 |

**Not proven.** That a selector lint can catch every read of a `Known` (R-PAGE-9): ASSUMED until
the first fact sheet moves; plan B is an opaque branded type whose only reader is `whenKnown`.
That `ts-rs` writes rule-conforming unions for every wire type without an override: ASSUMED; the
examples (R-PAGE-3) are what catches a miss. That a header reaches a command that falls through
to the old handler list: part of the probe of assumption A2.

---

## 14. Rules

| Id | Rule | Why | Mechanism | Failure message | State |
|---|---|---|---|---|---|
| R-PAGE-1 | The page reaches an operation only through the client. | page-joint.md 3 | lint; ratchet | "`invoke` is imported outside the client: call the operation with `call`, `useFact` or `useAct` from `@/shared/lib/atlas-client`" | ratcheted: 270 sites, pj-5 |
| R-PAGE-2 | No hand-written type mirrors a wire type. | page-joint.md 3 | generated-and-compared; ratchet | "the generated files differ: `ATLAS_WRITE_CATALOGUE=1 cargo test -p <crate> catalogue`" | ratcheted: 348 types, R2 |
| R-PAGE-3 | The page validates no reply at run time; compiled examples prove the types. | page-joint.md 3 | generated-and-compared; type | "`<operation>` has no example of code `<code>`: add it to the examples in its operation's file" | planned: S04 |
| R-PAGE-4 | An answer is one tagged value (ok, failed, and for acts unsettled or waiting), and no screen catches an operation's rejection. | page-joint.md 4 | type; lint | "the `failed` arm of `Reply` is not handled: show it with `FailureLine` or `treatmentOf`" | planned: S04 |
| R-PAGE-5 | A failure the page makes comes from the closed page list. | page-joint.md 4 | architecture test; ratchet | "`codedFailure('x', …)` builds a failure outside the page list: return it from the operation in Rust, or add `x` to `page-failures.ts` with its failure class" | ratcheted: 40 files, pj-1 |
| R-PAGE-6 | A failure's sentence comes from its code and details through one table. | page-joint.md 5 | generated-and-compared | "[R-PAGE-6] code `<code>` has no sentence in `<locale>`: add `failures.<code>` to `messages/<locale>/failures.json`" | planned, S04 |
| R-PAGE-7 | A screen treats a failure by its failure class, through `treatmentOf`. | page-joint.md 5 | lint | "the failure class is read in one place: use `treatmentOf(failure)` or `FailureLine`" | planned: S04 |
| R-PAGE-8 | Only the client repeats a call, and only as `retry` says. | page-joint.md 5 | architecture test; suite | "a screen does not repeat a call: `retry` in the failure decides, and the client does it" | planned: S04 |
| R-PAGE-9 | A `Known` value is read through `whenKnown` or `KnownValue`, both arms given. | page-joint.md 6 | lint; type | "a `Known` value is read with `whenKnown` or `KnownValue`, so the unknown arm cannot be skipped" | planned: S08 |
| R-PAGE-10 | `null` means "known, none", a whole reply is never `null`, and `undefined` never crosses. | page-joint.md 6 | generated-and-compared | the wire rule's message (validation-and-config.md 4) | planned: S04 |
| R-PAGE-11 | The page computes no fact from facts. | page-joint.md 6 | ratchet; review, because no lint can tell arithmetic that formats from arithmetic that decides | "`signals/` gained a file: compute it in the fact owner and send the field" | ratcheted: 9 files, pj-6 |
| R-PAGE-12 | A fact on screen is held by `useFact`, one copy per question. | page-joint.md 7 | architecture test | "`useEffect` in `<file>` calls `call(` for a query: use `useFact`, which also listens for the signal" | planned: S08 |
| R-PAGE-13 | A signal says when to ask; the page never polls. | page-joint.md 7 | suite; ratchet | "a page timer asks for a fact: hold it with `useFact`; the signal says when" | ratcheted: 18 timers, R3 |
| R-PAGE-14 | The page has one timer that asks and one ticker that draws; no threshold is crossed on the page. | page-joint.md 7 | lint; ratchet | "a screen keeps no timer: ask with `useFact`, word an age with `useNow`" | ratcheted: 27 files, pj-4 |
| R-PAGE-15 | A value is drawn as current only while it is confirmed; it is named unconfirmed, then removed. | page-joint.md 7 | suite | "row `<n>` of the four conditions does not hold: `<what was still drawn>`" | planned: S08 |
| R-PAGE-16 | A press sends one act with one request id, and the control's state is the request's. | page-joint.md 9 | suite | "two presses sent two calls: read `state` from `useAct`" | planned: S10 |
| R-PAGE-17 | An offer and a card are drawn by `OfferCard` from the one offer shape. | page-joint.md 9 | suite | "`<act>`'s example offer does not render: an offer has one shape (acts.md 4)" | planned: S10 |
| R-PAGE-18 | An act's result is drawn from the fact it changed. | page-joint.md 9 | type; suite | "the control went idle before the fact reached revision `<n>`: `useAct` waits for the receipt's revisions" | planned: S10 |
| R-PAGE-19 | "Cannot tell" offers Check again with the same request id, never Try again. | page-joint.md 9 | type; suite | "the unsettled state offers a new request: use `checkAgain`" | planned: S10 |
| R-PAGE-20 | After a reload the page asks what is pending and stores no request id. | page-joint.md 9 | architecture test | "`sessionStorage` is written in `<file>`: pending work is asked from Rust with `pending_for_window`" | planned: S10 |
| R-PAGE-21 | First ask, none, unknown and failed each have one component. | page-joint.md 8 | ratchet; review, because "is a wait" cannot be told by a lint | "a screen draws its own wait: compose `FactView`" | planned: S08 |
| R-PAGE-22 | A stream is consumed through the client, in order or from a new snapshot. | page-joint.md 10 | suite; lint | "`Channel` is imported outside the client: use `openStream`" | planned: S15 |
