---
title: "Acts: one dispatcher, and a door for everything that changes the world"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Acts: one dispatcher, and a door for everything that changes the world

**In one minute.** Every caller's request enters one function, the *dispatcher*: a person through
the page, a run, an agent in a turn. It finds the operation by name and checks the caller. A query
is answered at once and can change nothing, because it is handed nothing that changes anything. An
*act* passes the *act door*, written once: an offer names the exact targets, a press names the offer,
and for each target the door writes a line, reads the target again, makes the change and writes how it
ended. An act's own code is four functions. Sections 3 and 4 say what is built and what later slices add.
Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).
The catalogue and what is generated from it: [ai-extension.md](ai-extension.md).

## 1. What is wrong today

| Fault | Evidence |
|---|---|
| One act has the full shape; the others each have their own | Cleanup, now through the door: an offer, a log line first, Put back. A fix's worktree had its own remover with its own checks: no offer, no act log line, and force only when the person chose Discard. It is the act `fix_worktree_delete` since S12 |
| A process is signalled by its id alone | until S05b; since then only a process key or an uncollected child is signalled (`src-tauri/crates/machine-calls/src/process_key.rs`); 61 sites signal or end a program (N11) |
| Stopping a conversation checks only its session id | VERIFIED at `abd83933b4` `acp/session.rs:813-818,227-237` |
| The page can send an agent any line, and Rust puts secrets into it | VERIFIED `acp/session.rs:798-810` (`acp_send(line: String)`, `resolve_secret_refs`) |
| "Not sent" can be false | a send answers `write-timeout` after 45 s while the writer may still be writing that line: VERIFIED `acp/session.rs:24`, `:211-219`. The page is told it failed; the agent may get it; a retry sends it twice |
| Three logs, three shapes | N12 |
| Nothing says who may ask for what | no caller appears in any command's signature; app commands from the app's own page are not gated by Tauri's permission list (VERIFIED `src-tauri/capabilities/default.json:4`); the framework refuses them only from a remote origin that no capability names (VERIFIED `tauri-2.13.1/src/webview/mod.rs:2228-2236`) |
| Three ways to choose a thread, for acts alone | `in_place` at `acp/session.rs:813`, the blocking pool at `workarounds.rs:80-91`, a spawned thread in Cleanup until it moved to the door; N10 |
| A second caller needs a second copy | the API runner parses the tool server's two JSON files with its own parser: VERIFIED `vault-agent/src/vault_agent_tools.rs:38-39`, `:80-116` |

What is already right: the tool server has one path for every tool call, with checks in a fixed
order and a write record (VERIFIED `mcp-server/src/dispatch.rs:1-7`). The dispatcher gives the app
process the same thing.

## 2. The dispatcher

```
 page ── invoke(name, json) ──► invoke handler ─┬─ name in the catalogue ──► dispatch(caller, name, json)
                                                └─ else ──► the old handler list (shell commands, and
                                                            families that have not moved yet)
 run ─────────── typed call ───────────────────────────────► dispatch::<C>(caller, input)
 agent in a turn ── turn socket ── (name, json) ───────────► dispatch(caller, name, json)

 dispatch:  1 find the operation          unknown name → `unknown-operation`
            2 take the caller's kind       from the transport (invariant I3)
            3 exposed to this caller?      the authority table (section 5), which may ask the judge
            4 query → answer from an owner's present, at once
              fetch → the blocking pool, with its deadline and ceiling
              act   → the act door (section 4)
```

- **The page still calls Tauri by name.** Command names and their JSON do not change, so no page
  call site and no browser fake changes when a family moves behind the dispatcher. Tauri accepts any
  function of an invoke as its handler (VERIFIED `Builder::invoke_handler`,
  `tauri-2.13.1/src/app.rs:1852-1858`); the handler reads the name and the body
  (`src/ipc/mod.rs:554`, `:572`) and answers through the resolver (`:408`). The fakes of the browser
  tests answer by name in JavaScript before Rust is reached (VERIFIED at
  `abd83933b4`, `tests/e2e/work-status-bridge.ts:233-321`).
- **A read's reply is its bare value.** The call resolves with the value as today's command sends it
  and rejects with the failure. The page's one `call` makes both a `Reply`
  ([detail/page-joint.md](detail/page-joint.md), R-PAGE-4), so a screen reads one form while the
  wire, and every fake of it, stays as it is.
- **A shell command is not an operation.** A command of the app itself that needs the window or the tray
  stays an ordinary Tauri command on a named list. Only the page can call it.
- **A cue is an operation, and not an act.** It is a small effect on the person's own screen that keeps
  nothing and that nothing depends on, as a notification: there is no target to offer, nothing to verify and
  nothing to settle. It is answered at once, as a query is. What changes a file, a program, a repository
  or another computer is an act.
  One cue does reach an agent, because it only takes power away and must never be refused or wait:
  `agents_asking` ends the agents a page left behind once every write is to ask. Only the page calls the dispatcher; the slice that adds a second kind of caller gives the cue its row
  in the table of section 5, and `dispatch` does not compile with a second kind of caller before that is
  decided.
- **A run calls typed.** The typed form and the name-and-JSON form reach the same code; a test calls
  every operation both ways and compares the answers.
- **The thread is the dispatcher's choice, never the author's.** The kind of operation decides, as
  step 4 shows. The rule itself is [concurrency.md](concurrency.md)'s.

**This overturns core spec 5.11**, which decided "no dispatcher until a second caller exists"
(record `4ad7e639`, whose falsifier is exactly that caller). Two more callers now exist, and the
three costs 5.11 listed do not apply to this shape:

| Cost 5.11 feared | Why it does not apply |
|---|---|
| every handler that takes the window is rewritten | those are shell commands and do not move |
| about 50 browser tests answer by command name | names and JSON do not change |
| the list of commands a window may call shrinks to one | that list does not gate app commands today (`capabilities/default.json:4`) |

A command that falls through answers exactly as it does today. This is shown on tauri 2.13.1's
mock runtime: nine fall-through requests, among them one with a `Channel` argument, one with a
raw-bytes reply, one that is not `async`, argument errors and an unknown name, answer byte for byte
as the plain handler list does, and the dispatcher answers its own names with the request id from a
header ([detail/joints.md](detail/joints.md), J1). Slice S04 repeats the probe in the app before
anything moves.

## 3. The shape of an act

Authority is **what the code is handed**, never a label someone types. A label can lie: a handler
that says "reads only" and starts a program would compile, which is why the core spec rejected
labels (5.9). A function that was never handed a way to start a program cannot.

**Built by S10, slice A**, in `atlas-contract/src/operation.rs` and `act-door/src/performs.rs`:

```rust
pub trait Act: Operation {
    const DEADLINE: Duration = Duration::from_secs(30);   // of the offer; a press has none
    type Input; type Shown; type Did; type Failure: FailureCode;
}

pub trait Performs<A: Act>: Send + Sync + 'static {
    type Target: Send + 'static;             // how to find one exact thing, and what to do to it
    type Seen: PartialEq + Send + 'static;   // every fact read from the world the choice rested on
    fn offer(&self, input: A::Input, budget: &Budget) -> OfferOf<A, Self>;   // shown, and [(Target, Seen)]
    fn look(&self, target: &Self::Target) -> Result<Self::Seen, A::Failure>;
    fn recorded(target: &Self::Target, seen: &Self::Seen) -> Record;
    fn perform(&self, cleared: Cleared<'_, Self::Target, Self::Seen>) -> Became<A::Did, A::Failure>;
    fn word(did: &A::Did) -> &'static str { "done" }
    fn recorded_after(did: &A::Did) -> Record { Record::default() }          // a fact there was none of before
    fn claims(targets: &[(Self::Target, Self::Seen)]) -> Vec<Claim> { vec![Claim::act::<A>()] }
    const REMOVES_REMADE: Option<EffectOf<A, Self, LineFollows>> = None;     // section 7, "A full disk"
    const ONLY_MOVES_A_BRANCH_FORWARD: bool = false;                         // section 5, "A rule of a person"
}
```

- **What an act names and what it saw are two types.** The door compares two `Seen`. So a `look` that
  hands back its argument does not compile, and neither does a `Seen` that holds nothing; an act whose
  two types are one makes no catalogue. A `look` that copies a fact out of its target still passes: a
  review of each act looks for that.
- **`Cleared` is the one proof** an effect function takes. It has no public constructor and no `Clone`,
  and it cannot be kept past the call (`atlas-contract/src/wrong_acts.rs`).
- **What `Cleared` proves of the line is in its type.** `Cleared<Target, Seen>` means `LineStands`, which
  only a line on the disk hands out, and it is all that `perform` takes. `Cleared<Target, Seen,
  LineFollows>` is made only after the disk answered that it is full (for `NEEDS_NO_LOG`, after any failure), and only the function an act names in
  `REMOVES_REMADE` or, for what only takes away, `ONLY_TAKES_AWAY` or `NEEDS_NO_LOG` takes it. An act that names none has no function the door could hand it to.
- **`Became`** is `Done`, `NotDone` or `Unknown`. Until the first act needs a settle step, each act
  answers it itself.

**Not built.** The rest of this section is the plan for later slices. An act of S10 has no authority
class, no ports of a class and no `settled`. The authority table comes with the second kind of caller
(S17a or S22), revisions with S08 if it is opened again, `settled` with S10's last part or S22, and each as an addition: an act that is
already written does not change.

The domain crate writes *what would this touch*, *do it to a verified target*, and *how to tell
from the owner's answer that it happened*. It is handed only the ports of its class: an act of
class Process gets the signal port and no file port. Everything else is the door's. `settled` reads
nothing: it has no receiver, so the act's own handles are out of reach, and only the door can make
a `Fresh`, from the owner's fresh read of the target. It answers happened, did not, or cannot tell
with a reason; the door turns that into the outcome and attaches the revision the fresh read
carried, so no act can state a revision ([detail/errors.md](detail/errors.md), section 3.0, owns
`Outcome`). A `settled` that reads elsewhere does not build ([detail/joints.md](detail/joints.md),
J2 and J3). `Revision` itself is a plain number, not sealed against the door: the door's own code
could write one by hand. The door suite holds that half with a planted door that does, whose receipt
names a revision no owner raised and fails.

## 4. The door, step by step

**Built by S10, slice A** (`act-door/src/door.rs` and `door/`):

```
 OFFER   offer(input)   → what a person is shown, and an id that stands for ten minutes (Q14)
 PRESS   the id         → its first press begins, once its claims are free | a later one gets the same answer | offer-expired
         for each target, in the offer's order:
           1 LINE       "will": one line, flushed to the disk
           2 LOOK       the target is read again; what is seen must equal what the offer saw
           3 CHANGE     perform(Cleared)        → done | not done | unknown
           4 LINE       how it ended, not flushed
         Atlas closing is asked before 1 and again between 2 and 3
```

One kind of act goes on where step 1 finds the disk full, and has one line after step 3 instead: section 7,
"A full disk".

- **Why the line comes before the second look.** The plan verified first and logged after. A line takes
  3 ms at the median and 7 ms at the worst here, and a target that changed in that time was changed all
  the same: planted in that order, the test `what_changed_while_its_line_was_written_is_left_alone`
  fails. Now nothing stands between the look and the change. What stays open is the change itself, so
  an act uses a tool that refuses by itself where there is one, such as `update-ref -d <ref> <sha>`.
- **The offer's id is the request id.** It is at once the expiry, the single use and the place of the
  answer, so there is no id of the page's own, no hash of the input and no `request-id-reused`. An
  answer is kept for ten minutes after its press ended. An answer that was forgotten and an offer that
  ran out read the same, `offer-expired`, so its sentence never says that nothing was changed.
  A request that an earlier Atlas was pressed for reads otherwise, by what the log says of it:
  `act-on-record` where each target of its offer has its ending, `act-cut-off` where one was never begun or
  nobody can tell. Pressed under another act's name it reads `offer-expired`, as an offer that stands does.
- **A press belongs to the door, not to its caller.** It runs on a blocking thread that goes on when the
  caller goes away (C6).
- **Claims.** A press takes all the claims of its offer or none, and gives them back however it ends, a
  panic included. A claim is this or another act, one repository with all its worktrees, or one file. A
  place is known by the folders that hold it, so it is one place under each of its paths and before its
  file is made (`confined-files/src/place.rs`); two names that differ in case alone count as one, which
  can only make a press wait. An act that names none runs once at a time. A press that finds a claim
  taken waits for it, before its line and before its second look ([Turns](#41-turns)).
- **A press that is joined holds a blocking thread** until the first one ends, one for each caller. The
  door sets no bound on them; the page does, which has one press of an offer under way.
- **What stops one target and what stops the rest.** A target that changed, or that its act refuses,
  stops no other. A line that cannot be written, a quit and a panic stop every target after them. A
  panic before the change is `atlas-defect`, because it is known that nothing was changed; one inside
  the change is `unknown`. Neither costs the targets before it their answer, and a panic as the door lets go of what
  an act gave it costs none. No code of an act runs while a lock of the door is held.
- **A target that was refused is asked for anew.** Its failure says `never` whatever its class, because the
  offer is spent and the same press gets the same answer. A press refused as a whole keeps its offer.
- **A quit** closes the door (`Door::close`) and then waits for what runs, and for whoever else holds a turn (`Door::drain`), until a moment
  its caller names, so the door and the writers of notes can share one deadline.
  [Quitting](#quitting-with-an-act-under-way) says how the app uses the two.
- **After a crash** a line without an ending means one thing: Atlas has no record of how it ended.
  `Door::unended` lists such lines, and nothing is repeated. Needs you tells each of them
  (`acts_cut_off`), and Dismiss ends its line with `became: "seen"` (`Door::seen`). No line at all means
  that nothing was changed, except for an act that `REMOVES_REMADE` output (section 7, "A full disk").

**Built by S10, slice B: from the page to the door.** Cleanup and its Put back are asked this way.

- **The app holds one door** (`src-tauri/src/app_shell/act_door.rs`), made before the window opens, with
  its log in app data. Without that folder every press is refused with `cannot-record`.
- **An act crosses as two calls of its name** (`transports/page.rs`): `{ask:'offer',input}` and
  `{ask:'press',id,steps}`, where `steps` is the channel that hears each target begin and end. A channel that
  is not one refuses the press before anything changes; a window that is gone stops nothing.
- **The page asks with `offer` and `press`** (`src/shared/lib/atlas-client/act.ts`). A second press of an
  offer under way is the same promise, and another offer whose claim is taken hears `act-busy` at once, as a
  silent wait behind a long removal would look like a dead button. Acts have a generated map of their own,
  `Acts`, so `call` cannot ask one.
- **A press whose answer was lost is `unknown`.** `bridge-broken` and `atlas-defect` leave open whether
  anything was changed, so after a press they are no refusal; after an offer they are. No step is heard
  after the answer.
- **Not built: one call that offers and presses at once.** When a feature needs it, it takes only acts whose
  `shown` is `null`, tells what became of every target, and has no queue by name: what an act touches, its
  claims, decides what waits.

### 4.1 Turns

Invariant I2 asks a change with no way back to pass the door. Every other change of a repository takes a
**turn**, and an act takes the same turn for its claims (`act-door/src/turns.rs`, `Turns::of_the_app`):

- **All claims or none, first come first served.** Whoever waits holds nothing, so two that wait cannot
  lock each other, and nobody passes one who waits for the same thing. A turn is given back as it is dropped, a
  panic included.
- **`wait` waits 30 seconds at most** (Q32), then answers `act-busy`; an act's offer still stands, however
  long the wait took, and a second press of it meanwhile hears the answer of the first. `now` answers
  `act-busy` at once, for what may run only while nothing else does. A wait that a sleeping computer
  stretched ends with `act-busy` as well, once it goes on after waking.
- **Only a command takes a turn**, in its own file and inside `run_blocking`, since the wait stops its
  thread; the app's door takes one for each press. Whatever changes something is lent `&Turn`, by the
  command or by `Cleared::turn`, so an act and a command share one function. It can be lent to the threads
  of a scope; the turn itself never leaves its thread. A structure rule holds the first sentence
  (`source-rules/tests/structure_rules/turns.rs`), and the compiler the rest.
- **A quit** answers everyone who waits with `app-closing` and waits for whoever holds.
- **Who waits can be stopped** (`Turns::wait_unless`, `look_again`): it leaves the line at once. A commit does.
- **A repository has two parts to claim.** Its files, index and branch are one, `Claim::repository`; its
  remote is the other, the config file that names it. Git's own locks keep the two apart, so a commit goes
  through beside a fetch or a push. A change of the remote's address claims both, and so do Cleanup's
  removal and a fix's deletion: a remote branch can be what made a commit safe to let go, and a fetch
  prunes. While a fix's files are deleted neither is held, and both are looked at again after it. A start of
  work holds the repository while it makes the branch, then only its own folder, so a long hook holds nobody up.
- **A thread that holds a turn and asks again** would wait for itself, so it is refused at once with
  `atlas-defect`, and so is one that claims nothing. A helper thread it started is not known as its own, and waits out the 30 seconds.
- **It is memory of one process.** A second Atlas, an agent or a terminal that runs Git takes no turn; Git's own lock
  and the second look are what hold there.

First ask whether a change can keep what it takes; that is worth more to a person than a line in a log. Of
312 commands 134 change something, and beside Cleanup's four only three have no way back. A door for all of
them would have cost about 125 more commands at about 200 lines each (an estimate). *Wrong if* a second
caller, a bot or a run, may push, pull or restore: that act is written then, with its offer on a card.

### Quitting with an act under way

The door closes first, before the agents are ended, so no act begins meanwhile. Ending the agents writes
their undo, so the writers of notes close after it. Then both are waited for until one moment, 3 s later
(N29): an act that takes long never takes the time of a note being saved. A Git run that is still under way then is
ended with its process group, as a stopped commit is, and what it was part of has 6 s to clean up; if that
hangs too, it is ended as well and no later run starts. So no hook and no merge goes on after Atlas is gone.
The window cannot stay meanwhile and say so: the page is asked only before a quit begins, and only when it
holds unsaved words, and that question is where a commit message not yet used is named. What was cut off
is in the app log, and a change that was cut off keeps its line without an ending, which the next start tells in Needs you.

**A gap: an update in the app on Windows.** The updater plugin ends the process itself
(`std::process::exit(0)`, 2.14.1), so no exit event comes and none of the above runs: an act or a save in
hand is cut off, and agents are not ended. Its `on_before_exit` hook is set on each updater, and the
page's check makes its updater inside the plugin, whose own builder offers no such hook. Closing the gap
takes a check of our own in Rust that sets it.

**A long change may let its turn go.** `Cleared::out_of_turn` runs the slow part on what nobody else can
reach any more, as a folder under a new name, and then waits for the same turn again. An act that is not
given it makes no further change: it answers with what it did so far, and a later target of the same press
is `act-busy`. A quit waits for the slow part as for any change.

**Clearing build output claims its own act and no repository.** A press can take minutes, and a commit that
waited for it would end with `act-busy`. It changes nothing Git tracks. What a removal of the same worktree
or a build could take from it, it asks again for each folder and once more with Cargo's locks held. So only
a second clear waits. A quit cuts it before its next file (`build_output::stop_on_exit`), and its line says so.

**Planned, for later slices.** The seven steps below are the plan this door is a part of. Where a step
differs from the text above, the text above is what runs.

```
 1 ADMIT    the caller; its request id; its cell in the authority table. `Never` stops here, before any read
            same caller and request id: done → its receipt | still running → join it | other input → refused
 2 OFFER    the exact targets, by identity and name; an id that expires (Q14)    ◄─ shown to a person
            then the cell is applied to them: yes | after the press | the judge | ask the person
 3 LOG      "will do": one line, flushed to the disk
 4 VERIFY   each target again, right now                     → the proof
 5 DO       the domain's perform                             → sent; a started program is logged at once
 6 SETTLE   fresh reads from the target's owner, bounded     → Done | Failed | Unsettled
 7 RECORD   one line; the receipt is kept (Q12), with the owner's revision it settled on
```

- **Admit.** The caller is a value only a transport can build (invariant I3). Admit reads the cell
  of the caller's kind and the act's class; a `Never` cell is refused here, before the offer reads
  anything, and the judge is never asked. Every other cell is applied after the offer, because the
  judge and the person decide about the exact targets the offer names. "Ask the person" is
  not a failure: it puts a card in *Needs you* and the reply is of kind `waiting`, not a failure ([detail/errors.md](detail/errors.md), section 3; there `already-so` is an outcome and `timed-out` a reason for unsettled, so neither is a failure code). Every act carries a
  request id from its caller, and the door alone handles it. The id is entered as "in flight" at
  admit, with a hash of the input; for an act a person confirms, admit is the press, and the offer's
  id is part of that input (see Offer). A second call with the same id has three cases:
  the first is done, and its receipt is answered; the first is still running, and the second joins
  it and gets the same receipt; the input differs, and it is refused with `request-id-reused`. Without the
  second case a retry after a timeout would run the act twice, which is what the id exists to stop.
  A run derives the id from run, task, attempt, step and **try**. Two calls exist, and they differ.
  *Sending* an act with an id the door holds returns the held receipt and does nothing. *Reading* a
  receipt is a query that never admits anything. It answers one of four things: the receipt;
  `InFlight`, while the act is between admit and record; `Waiting(card)`, while it waits on a card;
  or none. The page's *Check again* is this query by name, never a resend. A waiting act belongs to
  its card, not to its caller's task: if the caller goes away, the card stays and its answer still
  runs the act. A supervisor that restarts uses only the query: `InFlight` and `Waiting` make it wait
  for the receipt, only none spends the id, and it never sends a reserved id again
  ([bot.md](bot.md), section 2.3). Without the two middle answers a supervisor the restart guard
  restarts inside a living app would spend an id whose card the person can still press, and the act
  would then run under a spent id ([detail/joints.md](detail/joints.md), J8: 56 scenarios break). A failure before the log step leaves no receipt, so the door would
  admit the id again; a supervisor never resends it after a restart and spends it instead
  ([detail/crash-table.md](detail/crash-table.md), section 3). A failure after the log step is the
  recorded outcome.
- **Offer.** The offer names the targets; then the cell is applied to them: `Yes` and
  `Within(scope)` go on, `AfterOffer` waits for the offer's id, `Judge` asks the judge with the
  offer, and `Asks` or the judge's `AskPerson` makes a card. For an act a person confirms, the page asks for the offer, shows exactly what it
  names, and the press sends the offer's id. This is Cleanup's plan id, made general. The offer call
  is a query: it runs admit's first half, so a `Never` cell is refused before it reads, but it carries
  no request id, takes no claim, enters nothing in flight and writes no line. The press is the act's
  admit, with its own request id and the offer's id; verify then checks that the targets are still
  what the offer named. So a person thinking over a dialog holds nothing, and Stop on a process the
  dialog names is answered at once. An offer has
  **one shape for every act**: a list of targets, each with its id, kind, name, one line of detail
  and whether the act can be undone. So one dialog and one *Needs you* card draw any act, and a new
  act brings no page code. An act may
  take one call instead only when its input already names every target by identity (answer this
  request, end the agent with this process key); the door still runs all seven steps. A test
  refuses `OneCall` for an act whose offer can return a target its input did not name.
- **One act at a time per target.** The door takes a *claim* on each target: an entry in a table,
  never a lock held across a wait. A claim lasts from admit (the press, for a confirmed act) to record; when the receipt is
  `Unsettled` and a step line names a program that still carries the effect, it lasts until that
  program's exit proof, which its own deadline bounds (Q5 for Git). That program is a target of its
  own, so ending it is allowed while the claim holds. A second act on a claimed target waits a short bounded time and is
  then refused with `act-busy` (Q32). Every code the door itself answers is a reserved name of
  [detail/errors.md](detail/errors.md), section 3.1, which alone lists them.
- **An act does not die with its caller.** From the log step on, the act runs on a task the door
  owns, a child of the app's root token only. The caller waits for the result. If the caller goes
  away (a page reloads, the restart guard restarts a supervisor) the act still reaches *record*, and
  the receipt waits for whoever asks with that id. A panic inside it is caught at that task's edge
  and recorded as `Unsettled`. Otherwise an act could stop between two steps inside a living app,
  where the start scan never runs.
- **Verify.** Written once per kind of target, not per act. Verify asks the target's fact owner for
  a *fresh read*: the owner's own read function, called directly with the act's deadline. A fresh
  read needs no lease and never waits for a lane's turn ([facts.md](facts.md), section 2.3, owns
  it). The door never reads a source itself (invariant I1).

  | Target | Verified by |
  |---|---|
  | a process | the exit notice is registered first, then its process key, owner, parent, name and folder are read and must be what the offer named; never process 1, Atlas or its ancestors, or another user's (the "never" list of record `ed30a160`, kept) |
  | a worktree | Git still lists it for that repository; its clean and ignored state is read again |
  | a request of a conversation | it is still open, and the hash of what was shown matches (core spec 3.8: a yes is for what was shown) |
  | a vault file | it is still at the version the caller saw (`expected_mtime`, today's rule) |
  | a hosted agent | Atlas started it and a holder or keeper still has it, by process key |

- **Log, verify, then do** (invariants I5, I6). `perform` cannot be called without the proof of both,
  which is made only inside the door. What carries the effect is reported by the effect port, never typed by
  the act's author: an effect inside the app, or a program by its process key. A port that starts a
  program hands the door that key as soon as the program is started and before it waits for it, and
  the door writes a step line at once.
- **Settle.** "The call returned" is not "it happened". A signal that was delivered does not prove
  an exit; a line that timed out may still arrive. The door asks the owner verify asked for fresh
  reads, bounded (Q22), until one shows the effect took hold (an exit proof, the agent's answer, Git
  listing the worktree gone) or the bound passes. The act's `settled` judges each read. `Done`
  carries the owner's revision, so the page holds a pressed control until its row has reached it.
  The owner, not the door, raises the revision; the door and the owner cannot disagree about whether
  it happened, because only the owner reads.
  `Unsettled` means the effect was sent and Atlas cannot tell. It is shown as that, and only an
  observation or the person closes it. Atlas never repeats an unsettled act (invariant I4; SOURCE runtime
  S34 states the same rule for a message whose delivery is not known).
- **Record.** The outcome line, and the receipt. A receipt that is `Unsettled`, of any caller, has no
  time limit and no count limit: it is kept until an observation or the person closes it, and
  counts toward Q13, not Q12. So an unsettled act's id, sent again however late, is answered from
  its receipt and never admitted. A closed receipt of a person or an agent lives as Q12 says; an id
  sent after that is new, and the page sends an id again only on `retry`, after a reply that never
  came. A receipt whose caller is a run has no time limit
  and no count limit: it is kept until the supervisor acknowledges it, which the supervisor does
  only after its own ledger line is on disk, or until the run is ended or removed, which
  acknowledges all of its receipts. The trim of the log carries such lines over, as it carries open
  ones, and they count toward Q13; past it the log refuses new acts with `cannot-record` and says
  so, and never drops an unacknowledged line.

**After a crash.** At start the act log is read once, for one purpose: to make a receipt for every
open line however old, and for every closed line that Q12 would still hold. A finished pair of lines gives its recorded result, so a caller that
asks again with that id is answered and nothing runs a second time. A "will do" line with no
outcome line becomes an unsettled receipt. The joined walk of the ledger and the act log, crash
point by crash point, is [detail/crash-table.md](detail/crash-table.md). The door then closes it as
the settle step does: one fresh read from the target's owner, judged by the act's own `settled`,
which answers one of three things:

| `settled` answers | When | The receipt becomes |
|---|---|---|
| happened | the target reads "gone as intended" | done, "seen after restart" |
| did not | the target is untouched **and** what carried the effect is proven gone: an effect inside the app died with the app; a program named in a step line has an exit proof | failed, "not done" |
| cannot tell | anything else, including a program that is still running, and a "will do" of an act whose port starts a program but with no step line | unsettled, shown with what is there now |

"Untouched" alone is not enough. A Git effect runs as a program the app started, with no group of its own (VERIFIED at `abd83933b4`
`worktree-cleanup/src/cleanup/removal.rs`: `git worktree remove` runs through `.status()`, with no deadline), so it outlives a crashed app: the worktree can read "still there" while
that program is still removing it. The log is never read to answer a fact about the world.
[failure-modes.md](failure-modes.md), section 2.1, walks each point where the crash can fall, and
test T21 holds it for every act.

**Undo is another act.** An act names the act that undoes it, if any. That act has its own offer,
log line and receipt, as Cleanup's Put back already has. An act with no undo
says so on screen before the press: a signal and an answered request cannot be taken back.

## 5. Who may do what

One table, authority class by caller kind, written by hand and committed. A cell is one of a closed
set, so every cell can be tested (invariant I14):

| Cell | Means |
|---|---|
| `Yes` | admitted |
| `AfterOffer` | admitted once the caller has been shown the offer and sent its id |
| `Asks` | becomes a card in *Needs you*; a person's press runs it |
| `Within(scope)` | admitted only for targets the named scope allows |
| `Judge` | the door asks the judge ([turn-engine.md](turn-engine.md), section 2.3) with the caller's mandate and the act's offer: `Allow` admits, `Refuse` is `not-allowed`, `AskPerson` is `Asks` |
| `Never` | refused; no setting changes it, and the judge is not asked |

A **scope** is a named pure function in a rule crate, written once and table-tested:
`own_task_agents`, `own_attempt`, `made_by_this_run`, `merged_or_clean`, `named_by_definition`.
**A rule of a person, built.** A person may set a rule that begins an act later with nobody there to press.
It is no caller: nothing arrives over a transport, so there is no kind to forge and no cell to read. The code
that watches for the rule calls `Door::by_rule`, which makes the offer and begins it in one step, through the
same claims, second look and log. It compiles only for an act that declares one of two things, and never both:

- `REMOVES_REMADE`: all it removes is made again by a tool. One act does, `build_output_clear`.
- `ONLY_MOVES_A_BRANCH_FORWARD`: all it does is move a branch to a commit that its remote has and that holds
  the branch's own. One act does, `main_forward` (`git-auto-pull`). Its line always stands before the move:
  with this it may declare none of the forms whose line follows or is left out.

A structure rule names both acts (`lines_afterwards.rs`), for the type cannot check what an act says of itself.
Nobody
watches, so the act's own look asks before each change whether the person still wants it: `build_output`
reads the rule and the grant again, and refuses once the amount is free. A stop or a failure of one step
ends the rule's clear; it never goes on to a larger one. `main_forward` reads the switch, the grant and all
six waiting rules again, then which branch the folder is on, and any difference from the first look means no move. Records: `7367e8e8`, `1b5ed682`.

**A press outside the page, built.** The small window that turns the hand off is drawn by Atlas itself, so no
transport carries its press. It calls `Door::by_person`: the offer and its press in one step, by the person,
through the same claims, second look and log. Only `app_shell` reaches it, from a press in that
window or the keys that do the same; Off refuses in memory before it, and is done without it where no act may begin.

No act writes a caller rule in its own code, and no operation carries a list of
callers.

**One decider for "does this agent need the person".** An agent in a turn reaches a write two ways:
it asks its program's permission question before the program writes, or it calls a turn tool that
is an act. Both are answered by the judge, from the same mandate, so the answer cannot differ by
the road taken. **An agent can never answer its own request.** `turn-judge`'s `Allow` alone makes a `JudgedAllow`: a
type with no public constructor, no `Deserialize` and no `Clone`, bound to the call and the mandate it was judged under.
The act that answered such a request, and left a line for each automatic Allow, went with S16: an ACP chat answers from
the page and leaves no line, until S18. For a task, `task_ask_answer` writes the person's leave before it goes (R-TURN-18).
An agent in a turn meets its cell for class Agent, `Never`, so no call from the turn socket answers a request. Opening that
cell would let an agent approve its own request, past Ask before every write and R-TURN-8; making
it `Judge` would ask the judge twice for one request. A vault write in a hosted conversation is the first
road, never an act: the agent calls the tool server's own write tool, its program asks the
permission question first because Atlas turns the write consent on for every hosted program
(`acp/isolation.rs:211-212`), and the written change is recorded in `activity.jsonl` by the tool
server's contract ([layers.md](layers.md), 7). No scope reads a mandate; the judge alone does. A card that `Asks` or `AskPerson`
makes belongs to whoever asked: the conversation for an agent in a turn, the run for a run's task
agent.

| Class | Person | Run of an allowed bot | Agent in a turn | Outside agent |
|---|---|---|---|---|
| **Read, shared**: a query or a fetch whose file says an agent may read it | `Yes` | `Within(named_by_definition)` | `Judge`: the turn tools its mandate offers (Q25) | the tool server's own, unchanged |
| **Read, person only**: every other query and fetch, among them consent, grants, settings and the act log | `Yes` | `Never` | `Never` | `Never` |
| **Own**: Atlas's own records in app data: what the person marked seen or dismissed. A setting is never Own (validation-and-config.md R-CFG-2) | `Yes` | `Yes` | `Never` | `Never` |
| **Vault**: the person's vault files | `Yes` | `Judge` | `Judge`, on the permission road: the write is the tool server's own tool | the tool server's own rules, unchanged |
| **Repository**: add or remove a worktree or a branch | `AfterOffer` | `Within(made_by_this_run)` | `Asks` | `Never` |
| **Process**: signal a program | `AfterOffer` | `Within(own_task_agents)` | `Never` | `Never` |
| **Agent**: start, prompt, end, answer a request | `Yes` | `Within(own_task_agents)` | `Never` | `Never` |
| **Run record**: a run's own ledger lines, a task agent's `report` and its `ask`. Its port appends to the ledger and does nothing else | `Yes` | `Yes` | `Within(own_attempt)` | `Never` |
| **Consent**: grants, allowances, switches, secrets | `Yes` | `Never` | `Never` | `Never` |
| **Outbound**: anything that leaves the computer | `Yes`, listed paths only | `Never` | `Never` | `Never` |

A query or a fetch states its read class with one constant, `READ`, which is person only unless
its file says `Shared`. So an agent reads nothing by accident, whether an agent may read it is one
cell of this table, and it shows in the generated table below. A value that must never leave Rust (a process handle, a secret's slot) has a
type with no `Serialize`, so no read class can expose it.

An act may be stricter than its class, never looser, and says so with one constant. Two do:

| Act | Narrows |
|---|---|
| remove a worktree | a run: `Within(made_by_this_run)` and `merged_or_clean`, else `Asks` |
| answer a request | a run: `Judge`, never a lasting allow. Atlas never answers an agent started elsewhere (record `0b5b52b6`) |

**What is in force, and what is proposed** (record D5, decided by the owner on 2026-12-21). The
*Person* and *Outside agent* columns are in force as written. For a run and for an agent in a turn,
today's scope stays:

| Caller | In force | Proposed in the table above, with no effect until a later record |
|---|---|---|
| a run; an agent in a turn | `Judge` for the class Vault, with today's answer rule in the mandate: a Markdown write in the vault applies without a press while undo is ready. Every other act is `Asks`: it becomes a card and waits for the person. `Never` stays `Never`. Reads are as the table says | the cells `Yes` and `Within(...)` for the classes Own, Repository, Process and Agent |

The class **Run record** is in force for all four callers as written, because a run cannot exist
without its own record: a ledger line is never a card. The committed table carries the cells in force. Widening a cell is decided again when the bot slices
are built, by a record of its own, and is then one changed cell in one file.

The table per act by caller kind is **generated** from the class table and the constants, and
committed. A new act fails the test until its generated row is committed, so the diff of a pull
request shows exactly what the new act lets whom do.

## 6. Transports: who comes through where

The core spec's table of transports (5.8, "Doors") stays; one row is new and two change.

| Transport | Who | Identity taken from | Test that can fail |
|---|---|---|---|
| Page | the person | the window that sent the call. Atlas has one window kind today. The framework can restrict app commands per window at build time and leaves them open to every window by default (SOURCE systems S17); a second window kind must use that before it ships | a folder never granted is refused |
| **Menu bar panel**, built (macOS) | the person | the app's own buttons, drawn with no page: `transports/panel.rs` holds the panel's mint and a catalogue of `task_ask_answer` alone, held in Rust to a plain command of a task. No window sends the call: the root alone names the transport and hands its one function to the panel | another act stops the app at its start; a plan, a file, a tool, a chat's request is refused; another file that names the mint or the transport is refused |
| Run | the supervisor of an allowed run | the run mint (below), which the root hands to `standing-work` alone | code without the mint cannot build a caller (compile-fail) |
| **Turn socket** (new) | an agent in a turn, through its conversation's tool server | the socket's peer process (M5), by process key: a descendant of that conversation's agent, or the tool server the engine started for that conversation | a peer that is not under the agent is refused, with the right token or without; a request naming another conversation is refused |
| **Turn, in process** (new) | an agent in a turn whose runner is the API runner: there is no agent process, and the engine itself makes the tool calls | the conversation that made the call; the turn mint is used inside the engine's one transport module, which serves both this call and the turn socket | a call for another conversation, or from code outside that module, cannot build a caller (compile-fail) |
| Tool server | an outside agent | none: it gets the vault tools only, as today (N14). There is no outside-agent mint, so no caller of that kind can exist at the dispatcher; the table's outside-agent column records the tool server's own rules and is otherwise unreachable, which is stronger than `Never` | the existing differential and consent tests |
| the others (notice socket, keeper sockets, deep link, second launch, dropped file, harness, updater, watched folder) | as in core spec 5.8 | unchanged | unchanged |

**How a caller is made.** Transports live in three crates, so a private constructor alone cannot
hold invariant I3. `act-door` therefore makes *mints*, each once: one for the page transport, one for
the menu bar panel, one for the turn socket, one for runs; the first two are built. Only a mint can make a `Caller`, and each makes only its own kind:
the page mint from a window, the turn mint from a verified peer and its conversation, the run mint
from a run's id. Each transport module takes its own, and a second taking
fails. A test reads the code's structure: a mint is named in its transport and nowhere else
(`person-mints-taken-once.contract.test.ts`).

**Why a peer check and not a token alone.** On macOS a program of the same person can read another
program's environment, so a token handed to the tool server could be read and replayed (core spec
4.3). The kernel's answer to "who connected" is not something another process can supply (M5). The
check proves the peer is under the agent. It cannot tell the agent from a program the agent itself
started; that is the trust the person already gave the agent, and the mandate bounds it
(assumption A3).

**How a turn tool reaches an agent.** The tool server the agent started connects to the turn socket
and asks for the turn tools of its conversation. The app process answers from the generated
catalogue, filtered by the mandate (Q25). So the tool server holds no list of app operations and
links none of the app's crates. In the tool server a turn tool is a second branch beside its
compiled vault tools (`mcp-server/src/dispatch.rs:173`): a name learned from the socket is forwarded
as conversation, tool and input after the server's own argument checks, and the reply comes back as
the tool's result. The tool server mints the request id of each forwarded call and reads the receipt
by it when a reply is lost; an agent's own retry is a new call, which the act's verify answers (a
request already answered is `already-so`). The peer is to be taken as a handle the kernel pins to
one process, the audit token on macOS and a process descriptor on Linux, so a process id reused
between the connect and the check cannot pass; S17a builds that. Shown on macOS with three
processes, reading the peer by its process id: the agent's own tool server is answered; a request
naming another conversation, one that carries a `caller` field, and the same request from a program
not under the agent are each refused ([detail/joints.md](detail/joints.md), J12).

## 7. One log

**Built by S10, slice A:** `acts.log` in app data, readable by the person only. A change has two lines:

```
{"v":1,"at":1798100725247,"id":"fe13…","n":0,"act":"work_status_cleanup","of":1,"will":{"branch":"feat/1"}}
{"v":1,"at":1798100725437,"id":"fe13…","n":0,"became":"done"}
```

`of` says how many targets the offer had, so that a press cut short between two of them is not read as one that ended.

An act a rule began, and no press, has `"by":"rule"` on its lines; a line without `by` is a person's.

The second line also holds `after`, where the act has a fact to add that there was none of before its change:
free space, for build output.

No line holds a path. `Record::in_repository` adds `will.repository`: a hash of the line's own `id` and
the real path of the folder every worktree of the repository shares. `Unended::is_in_repository_of` makes
it again from a folder the person opened, so a row knows whether it is of the open project. The `id`
is random, so two lines of one repository share nothing and there is no key to lose; who holds the log can
still test a path they already guess. A line without it says nothing of where it was.

`id`, `n`, `will` and `became` keep their meaning in every later format, and a line of a newer Atlas is
kept as it is. The lock is on `acts.lock`, which nothing replaces, and is held from the start, when Atlas
reads the log, until it quits; so a press on a disk that filled up since finds the log open. There is no writer task and no inbox: a mutex is enough, as a line costs 3 ms and only a
person's presses write. A log that cannot be written (`cannot-record`), a disk that cannot lock
(`cannot-lock-record`) and a second Atlas (`another-atlas`) are three codes, because the person has to do
something else about each. What the disk answered goes to the app's own log as an error kind and number,
never as text, which may name a path. Not built: the kind of any other caller on a line, and step lines.

**A full disk: the line may follow the change, for output that is made again.** An act that clears build
output is needed most when the disk is full, and the line it could not write would keep it from making the
room. So an act may declare, by `REMOVES_REMADE`, that all it removes is made again by the next run of the
tool that made it. For such an act alone:

- **Only "no space left" counts** (`StorageFull`). No permission, any other failed write or flush, a used-up quota, a disk that
  cannot lock and a second Atlas refuse it as they refuse every act.
- **Nothing else is skipped.** The offer, the claims, the second look and the question whether Atlas closes
  are the same.
- **One line follows each change**, flushed. It holds both halves and says how it came, so nobody reads it as
  a line that stood before: `{"v":1,…,"act":"…","will":{…},"became":"done","written":"afterwards"}`. The
  next target asks for a line of its own first, so once there is room the order is the usual one.
- **If that line fails too**, whatever the reason, the target's answer carries `"isUnrecorded": true` and the
  next target is still begun. Atlas does not try that line again.
- **No log yet and no room to make one:** the act goes on in the same way, and the log is made after the first
  change. Until then Atlas holds no lock, so a second Atlas could clear at the same time. Each still looks
  again before each change, and the act's own locks (Cargo's, for build output) decide between them.
- **If Atlas dies between the change and its line**, the next start finds no line, or a torn one it skips. It
  cannot know that the change was made, and `Door::unended` does not name it. So for these acts a missing
  line is never told as "it did not happen"; what is there is read from the disk. A normal quit waits for
  the line (`Door::drain`).

It is safe because the worst a missing record hides is output that was made again: no source, no setting and no
work of a person or an agent. The types keep every other act out, a structure rule lists who may declare it
(`lines_afterwards.rs`), but neither can check the declaration itself: a review of an act that sets `REMOVES_REMADE` asks whether each thing it removes is made again. Decided in
[the build output spec](../specs/2026-12-25-build-output.md) and its first decision
record, `031362b2`. `build_output_clear` is the one act that declares it. It is apart from the unrecorded stop of record D7 below, which still deletes nothing.

The plan, for what is not said above:

- **The act log** is one append-only file in app data. A line holds the time, the act's name, the
  request id, the caller kind, the targets by id and name, the step and a code. It never holds what
  an agent or a person said, a command's output or an environment value. It replaces
  `workshop-cleanup.log` (Q13).
- The two logs in the vault, `llm-audit.jsonl` and `activity.jsonl`, are public vault contracts and
  stay. They gain one optional key naming the act, so one act can be followed across all three.
- **A "will do" line is synced before its effect**, as a vault write is
  (`confined-files/src/atomic_write.rs:334`). Step and outcome lines are written without a sync, so a
  power cut may lose the last of them; [detail/crash-table.md](detail/crash-table.md) walks each case,
  and it is an accepted risk
  ([assumptions-and-risks.md](assumptions-and-risks.md)).
- **Trimming never loses an open act.** The file is trimmed to its newest part (Q13) by writing a
  new file and renaming it. Every "will do" with no outcome is carried over, however old.
- **One writer.** The log's writer takes an exclusive lock on the file. A process that cannot take
  it refuses every act with `cannot-record` (Q43). One instance is already promised by a plugin
  (`lib.rs:205`); this makes the promise checked at the one place it matters.
- **If the log cannot be written, the act does not happen.** The door answers `cannot-record`. What is made
  again is the built exception above.
  Queries and fetches still work. If the log writer's inbox is full (Q10), the door answers `act-busy`;
  it never queues an act behind the log.
- **An unrecorded stop** (record D7, decided by the owner on 2026-12-21). Built for
  the refusal of a task's question (`task_ask_answer`, whose leaves are refused then, R-TURN-18) and the stop of a
  turn (`talk_stop`, record `40f6fe71`) by `ONLY_TAKES_AWAY`: where the disk has no room for its line, the line follows the change as it does for
  output that is made again, and an answer without any line says so. The stop of the hand in Mac apps (`hand_stop`)
  and its switch (`hand_turn_off`) do so by `NEEDS_NO_LOG` after any failure to write the log, one that another Atlas
  holds included (record `be40f8a7`). A disk that hangs is no failure, so both also name what `STOPS_FIRST`: the door runs that
  with the press, before it asks for the log or a turn; it never waits. Agents are refused and the helper is told to stop by then,
  and `perform` tells what became of it and keeps it once the line stands. The rest of this item is the plan for the other acts of its list. A full
  disk is when a person most needs to end the agent that is filling it. So when the log cannot be
  written, an act that only takes something away may still run: end an agent, cancel a turn, pause a
  run, refuse a request, and a revocation that only narrows ([turn-engine.md](turn-engine.md)
  2.3.2: Ask before every write, a read switched off, unlisting, withdrawing a bot, removing a
  connector or a key). The list is closed. Every other act but the built exceptions is refused with `cannot-record`.
  - The receipt and the row say "Stopped. Not recorded.", or for a revocation what was taken away
    and "Not recorded."
  - The door keeps a note of each unrecorded stop in memory (Q28). When the log can be written
    again, it writes one *note line* per stop before any other line: the act, its targets, the
    caller kind and the time it ran, marked as written after the fact. A note line is its own line
    kind, so nobody can read it as a line that was on disk before the effect.
  - If the app exits before the log returns, the notes are lost; the person was told at the press.
  - The type holds it in two places: only acts with `TAKES_AWAY_ONLY` are handed the unrecorded form
    of `Logged`, and only four port functions accept it: writing a narrowing cell, dropping a lease,
    ending a process, refusing a card. Every port that writes or deletes a file takes `Logged` alone,
    so a revocation's deletions wait for the log ([turn-engine.md](turn-engine.md) 2.3.2). This
    amends "logged first" of record `ed30a160` for that list alone.

## 8. Why

**Problem.** Atlas is about to stop programs, remove worktrees and start and end agents for a
person, a bot and an agent. Today each act is its own code with its own checks, thread and log, and
each new caller would need its own copy.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: each feature builds its own confirm, check and log | −− a bare process id can be signalled; "not sent" can be false; a second caller needs every check copied | 0 | ++ | − one harness per act | −− every act reinvents the steps (N15: about 16 files) |
| **B. A door for acts only**; queries stay plain commands | ++ for acts | + | + | + | − every fact an agent may read needs a second wrapper for the turn socket |
| **C. One dispatcher for queries, fetches and acts; the door inside it; names unchanged** (chosen) | ++ no step can be skipped; a query cannot act; an unknown result has a name | + one log writer, receipts in memory, one lookup a call | + a family moves when it is touched; the old list answers the rest | ++ one test per target kind covers every act of that kind; every operation is called typed and by name | ++ a new operation is one file and one list line, for every caller at once |
| **D. Replace Tauri's commands with one generic command** | + | 0 | −− every page call site (N5) and every fake changes | + | + |
| **E. Guards in the page**: confirm flows in TypeScript over today's commands | −− a run and an agent do not pass the page | 0 | + | − | − |

**Evidence.** Section 1, each VERIFIED. Record `4ad7e639`'s own falsifier. The three costs of 5.11,
answered in section 2. The repository already refuses a function by lint outside its one allowed
place (`src-tauri/clippy.toml` refuses each network send outside the calls that say why they may) and
already proves with a planted bypass that a write cannot skip its check
(`source-rules/tests/family_boundary.rs:835-911`, `mcp-server/src/dispatch.rs:236`). SOURCE runtime S23: a
host interface whose methods each name an operation, refuse unknown fields and log every change
under the caller's identity, with its reference generated from the schemas. Atlas's gap is the one
section 1 measures: no command knows its caller, and a change can be made with no log line. SOURCE runtime S25, S34: a state
that cannot be established is kept open, and a send that cannot be confirmed is not repeated.

Three more sources, each on one part of C:

- SOURCE styles S25: a command bus routes a command to its one handler and puts logging, locking
  and transactions in middleware, once for all handlers. The door's seven steps are that middleware,
  fixed in order.
- SOURCE systems S12: an editor whose every client, its own screens included, goes through one
  self-describing interface, with machine-readable metadata that clients are generated from and a
  written rule that the interface only grows.
- SOURCE systems S23: in one agent runtime a command that needs a person's approval waits for a
  client able to answer, and is rejected when none is connected. `Asks` is the same rule: a missing
  person is never a yes.

**Why C wins.** B was this package's first position. It lost in discussion on one point: "a fact an
agent can read" is a goal, and under B every such fact is written twice. C costs no more to
migrate, because the page's names do not change.

**What would make us switch.** The S04 probe failing in the real app where it passed on the mock
runtime: then generated `#[tauri::command]` wrappers that call `dispatch`, so authors still write
one operation file. Or the proofs making domain code clumsy in the first three act families: then the trait is reshaped
and the seven steps stay.

**Where receipts live.** In memory, rebuilt at start from every request id in the kept act log (chosen),
against a table in the app's index database or a file in the vault. A store that is read to answer
"what is true" would be a second truth, which `local-first.md` forbids. The log is read only to
learn "Atlas may have done this", which no source outside Atlas can say.

## 9. What moves

| On 2026-12-21 | Becomes | Slice |
|---|---|---|
| the handler list at `lib.rs:389-681` | the dispatcher in front of it; each domain lists its own operations; the old list goes to the shell commands (R1) | S04 onward |
| `worktree-cleanup/src/cleanup/` (plan, removal, put_back) | the door's first act family; its plan id is the offer, its log the act log | S10, built |
| `machine-calls`'s `ProcessKey::signal` | `machine-calls::signal`, which takes the door's proof of the process key; the bare-id function is gone since S05b | S03, S11 |
| stop a dev server (built with a log and a lock of its own) | the act `server_stop` | S11, built |
| `workarounds/fix_worktree.rs` removal, by Discard and by Remove | the act `fix_worktree_delete` (`workarounds/fix_worktree/deletion.rs`) | S12, built |
| Git's commands that change a repository | the same commands, each holding a turn | S36, built |
| `acp_stop`, `acp_send`, the permission answer in the page | none: they went with the page's client, and a program in a terminal is stopped and answered there or by `task_ask_answer` | S18 |

Each slice keeps every feature: the same press does the same thing, now through the door.
