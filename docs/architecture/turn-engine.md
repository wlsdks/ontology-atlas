---
title: "The turn engine: every conversation runs in Rust"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# The turn engine: every conversation runs in Rust

**In one minute.** A conversation with an agent is run by one Rust service, the *turn engine*,
whatever kind of agent it is. Each conversation is one actor that owns its state. A *runner* speaks
to the agent: the protocol runner to an agent program over its pipes, the API runner to a model API.
Every request an agent makes is answered by one pure function, the *judge*, from the turn's
*mandate*: allow, refuse, or ask the person. The page draws the conversation and sends acts; it
holds no rule and no protocol. That is the target: the protocol runner is built (S16) and switched on for no
program (`agent-hosting/src/acp/conversations/switch.rs`), so today the page still runs every conversation with
an agent program and the built-in agent has its own loop (`vault-agent/src/llm/agent_turn`).
Words: [glossary.md](glossary.md). Numbers:
[quality-and-budgets.md](quality-and-budgets.md).

## 1. What was wrong on 2026-12-21

| Fault | Evidence |
|---|---|
| A conversation with an agent program lives in the page | 6,644 lines of TypeScript outside tests hold its protocol, state and rules (N7); Rust holds only the pipes (`acp/session.rs`, N8) |
| A page reload loses the conversation | since S02 the reload ends the agents that are idle or waiting, where they ran on before; the conversation itself is still lost, and none can run with no page |
| Permission is decided in two languages | 1,345 lines under `permissions/` in the page (N7), and 252 lines in `acp/session/permission_verdict.rs` (N8) |
| The page composes what the agent receives | `acp_send(line: String)`: VERIFIED `acp/session.rs:798-810` |
| Nothing but the page can run a conversation | a run of a bot, and Running's "start one here", have no way in |
| Four threads per conversation | N9 |
| Two engines | the API runner already runs in Rust with its own loop and state (`vault-agent/src/llm/agent_turn/`, N8), apart from the protocol client in the page |

What is already right: the API runner's loop reaches everything outside itself through four traits,
`Outbound`, `Server`, `Gate` and `Sink` (VERIFIED `vault-agent/src/llm/agent_turn/rounds.rs:83-102`), and its
behaviour is pinned by goldens taken from the TypeScript loop it replaced. That is the seam the
engine is built on, and the method the protocol runner's move repeats.

## 2. The design

```
  page ── acts: agent_start · agent_prompt · turn_cancel · request_answer · agent_end ──► act door
       ◄─ stream: conversation { id } (a snapshot first, then items; bounded, Q27)
                                        │
  ┌─────────────────────────────────────▼────────────────────────────────────────────┐
  │ turn-engine (service crate)                                                      │
  │   one actor per conversation                                                     │
  │   ┌───────────────┐   request    ┌─────────┐  ask   ┌──────────────────────┐     │
  │   │ conversation  │─────────────►│ JUDGE   │───────►│ card (kept as a level │     │
  │   │ state: a fold │◄─────────────│ (pure)  │        │ until answered)       │     │
  │   │ of items      │   verdict    └────▲────┘        └──────────────────────┘     │
  │   └───▲───────┬───┘                   │ mandate                                  │
  └───────┼───────┼──────────────────────────────────────────────────────────────────┘
     Said │       │ Order       the words of `agent-talk`; no wire above this line ──► agent-facts
     ┌────┴───────▼───┬─────────────────────────┬───────────────────────┐
     │ protocol runner│ terminal runner         │ API runner            │
     └────────┬───────┴─────────┬───────────────┴───────────┬───────────┘
              │ AgentLink (port)│ hooks in, a paste out     │ Outbound (port)
       holder, later a keeper   the person's own terminal   the one logged send
              │                 │                           │
        agent program     unmodified Claude Code      model provider
```

### 2.1 One actor per conversation

The actor owns the conversation's state: its items (what was said, tool calls, their results), the
open turn, the open requests, the mandate. The state is a fold of items, so a consumer that
attaches late gets a snapshot and then the items after it. **R-TURN-1. Nothing outside the actor changes a conversation's state.**
**R-TURN-2. The actor is never restarted by the restart guard: if it fails, the conversation ends
as failed and says so** (Q11). The app watches its task: one that failed is let go, which its page is
told, and its agent program is ended.

It publishes two things. A **stream**, `conversation { id }`, for whoever draws it. And
**observations** to `agent-facts` (turn open, waiting for the person, last sign), so Running knows
the state of an Atlas conversation without reading any file. The engine is the strongest source the
resolver has.

### 2.2 Three runners under one fold

| Runner | Speaks to | Through | Today |
|---|---|---|---|
| protocol runner | an agent program, in the agent protocol (JSON-RPC lines) | the `AgentLink` port: send a line, receive lines, the agent's process key. Implemented first by the holder in the app process, later by a keeper ([processes.md](processes.md)) | the page's `acp-client.ts` and its folders |
| terminal runner | the person's own, unmodified Claude Code in Atlas's terminal | in: the hooks that this run's settings file names, one line each. Out: the answer of a hook that waits, or a pasted message and Enter. Atlas watches this program and does not drive it: the person can type there too | `terminal-host/src/talk/` hears it and answers its questions; sending a message waits for S49b |
| API runner | a model provider | the `Outbound` port, the one logged send. There is no agent process, so the runner makes the model's tool calls itself, through the in-process turn transport ([acts.md](acts.md), section 6): the same dispatcher, caller and mandate as a tool server's call on the turn socket | `vault-agent/src/llm/agent_turn/rounds.rs`, already Rust |

**What was there on 2026-12-26, and what is decided.** The engine had one runner, and the seam was not cut: its only
trait was `Host`, and 29 of its 38 shipped source files named `agent_protocol`. Decision `0dfee3d5` cuts it below what is drawn
in most engines: a runner owns *how its program is driven* (opening, modes, sessions, retries), and the conversation is
one fold, `Talk`, of what runners say. Both sides speak `agent-talk`, a foundation crate that stands on nothing.
S49 to S52 of [migration.md](migration.md) build it. S49a built `agent-talk`, `Talk` and the terminal runner; the
conversations of the agent protocol are folded as before until S51.

- **R-TURN-16. A runner says what is so now, of a thing with a name; the fold names no wire.** There is no word for
  "append" or "next": a part of a message is said by its place, a call by what it is now. So a word said twice, late or
  out of order changes nothing that is known better.
- **R-TURN-17. What was not heard is shown as not heard, never as nothing happened.** Whoever says a turn ended must
  say what it knows of the last words (`LastWords`), and whether a call may run on (`RunsOn`). The compiler asks for both.
- **R-TURN-18. The line of a leave is on the disk before the leave reaches the agent.** The order that carries an answer
  takes the proof (`Noted`) that only the writer of the act log makes. A full disk lets nothing go; a refusal needs no line.
- **The right to answer is a value without a copy** (`RightToAnswer`). The first answer takes it, whether it came from the
  panel, the menu bar or the terminal; the second is told that nothing waits.
- **What a runner can do is data** (`Can`): whether a second message waits, whether an unanswered Stop ends the program
  (never the person's own), who else may answer, how fine the words come, who holds the mode. No screen asks which
  program it is. Built of these: who else may answer.
- **A report carries the time its hook began.** The runner holds one for 50 ms and tells them in the order of those
  times, as two hooks that run at once may connect in either order. One that comes later still is placed by its time.
- **"Answered" is said only once the last words stand.** They are waited for two seconds, and then taken from the
  report of the stop. A turn whose stop was not heard stands as unknown.

| What | Who holds the truth | When two disagree |
|---|---|---|
| what was said | the program's own conversation file | the file replaces what was heard |
| what is open, waiting or working | the fold, in memory | the page only draws it |
| what was allowed, and what came of it | the act log | a leave with no outcome reads as unknown |

It is a Rust type and no versioned protocol: runner and fold are one program and ship together. A written
schema comes when a runner outlives the app (S20) or ships apart. There is no broker, no event store and no retry of a
message: one process has nobody to broker for, Claude Code's own file is already the log, and a second send may run twice.

A new kind of agent is a new runner or, far more often, a new adapter for the protocol runner
([ai-extension.md](ai-extension.md), section 2.5). The runner knows the wire; it knows no rule and
names no agent program.

The protocol runner's core is `ProtocolClient` (`turn-engine/src/protocol/client.rs`): lines and answers go in,
and lines to write and things heard come out in one ordered queue. It reads no pipe, starts no thread and is
told the time, so a deadline or a cancel that crosses an Allow is a test of a few lines. It asks no judge:
a question comes out, and whoever holds the client answers it.

**Agent programs differ in how they ask.** One names a tool-server call `mcp__server__tool`, another
`server: tool`; one sends a field no other sends; the argument that holds a path differs; sign-in is
repaired differently. Today 21 files of the page's conversation code name a program for these
reasons (N30; VERIFIED, for example `src/shared/lib/agent-chat/atlas-tool-call.ts`,
`permissions/permission-request.ts:63`, `trouble/auth-repair.ts:17-18`). In the engine all of it
lives in the adapter's *requests* part (`agent-programs`): pure functions from that program's question to
the one `Asking` a judge is asked with. It reads every question of every recording as the page does. The
actor, the runner and the judge name no program, and test T13 fails if one does. A program with no
recording gets the careful adapter: no mode of it counts as one that asks, and its title names no tool.

**R-TURN-3. The engine composes every line an agent receives.** `acp_send(line)` is deleted: the page can no
longer hand Rust text to pass on, and connector secrets are resolved inside the engine, at the last
step before the link.

### 2.3 The mandate and the judge

**R-TURN-4. A mandate is fixed when a turn starts; during the turn it may narrow at once and never
widens, across a restart included.** The person's switch to Ask before every write narrows every
open turn at once, as today's page does by checking the setting again at each request
(`src/features/acp-session/model/permissions/ask-permission.ts:120`, `:224`, `:234`). A mandate
has no revision number: a `JudgedAllow` holds the mandate it was judged under, and one that is not
the turn's mandate any more is refused at the door's verify, which sends the request back to the judge. It
answers `AskPerson` under the narrowed mandate ([acts.md](acts.md), section 5). It holds who started the turn (a
person, a run), the vault and worktree it may write in, the answer rule (ask before every write, or
allow writes in the vault while undo is ready, as `AGENTS.md` states today's rule), the turn tools
it is offered (Q25), and its ceilings.

A request can come when no turn is open (2.6), and then no mandate exists. It is never allowed
automatically: the judge answers `AskPerson`, and `Refuse` where the tool server refuses a
write outside a turn. The ended turn's mandate is not used. So `turn_cancel` works with no turn open,
and an update outside a turn is kept.

The **judge** is one pure function:

```rust
pub fn judge(mandate: Option<&Mandate>, request: &Request, facts: &JudgeFacts) -> Verdict
// Verdict: Allow(JudgedAllow) | Refuse(Refusal) | AskPerson(Because)
pub fn turns_on(mandate: &Mandate, request: &Request, facts: &JudgeFacts) -> Option<Fact>
```

**Built on 2026-12-25** as the rule crate `turn-judge`, which took in the crate `agent-writes`. Its caller
reads a fact only once `turns_on` names it, from the same rules, so a request that is held anyway costs no
look at the disk. Both roads of today ask it: the operation `agent_request_verdict`, whose mandate is the
widest of its session because the page still holds the turn, its setting and its undo, and the built-in
agent's loop, which makes a mandate for each call. The conversation actor keeps one with
each open turn; the app holds one for each conversation of a program its switch names. The
revision of a mandate is no number beside it: a proof holds the mandate it was judged under, and is stale once
the turn's own is not equal to it, so no copy can be mistaken for another. Where a turn may write is fixed at
its start and is no narrowing, since a fix's worktree lets something go that the vault alone does not. **R-TURN-5. The judge has no I/O.** `JudgeFacts` carries what it needs (is undo ready, is the path inside the vault), read by the
actor before the call. So every rule is a table test, and the same function answers for the
protocol runner, the API runner and a run's task agents (invariant I8).

**R-TURN-6. The judge is the only reader of a mandate, and a `Never` cell is refused before it is
asked.** It answers two kinds of request with one rule: an agent
program's own permission question, which its adapter turns into a `Request`, and an act or a read
that an agent in a turn calls as a turn tool, whose cell in the authority table is `Judge`
([acts.md](acts.md), section 5, where the door's admit step calls it with the act's offer). So the
answer to "may this agent write here without the person" cannot depend on which road the agent
took. An `Allow` on the first road is sent to the program by the act `request_answer`, carrying the
`JudgedAllow` proof that only this `Allow` makes, so every answer Atlas gives an agent passes the
door and has its line in the act log ([acts.md](acts.md), section 5). A vault write of
the tool server in a hosted conversation reaches the judge only on this first road. Two things
follow from the proof. It cannot loop: the door's admit takes the proof in place of the cell and
never calls the judge, so a judged answer does not come back to the judge. It cannot bypass Ask
before every write: under that mandate the judge answers `AskPerson` for every write and makes no
proof, and an agent's own `request_answer` from the turn socket meets `Never`. S16's suite holds
the three: `get_concepts`, which an agent of the protocol runner calls as the tool server's tool,
its program asking the permission question first, and the API runner calls as a turn tool, gets
one verdict on each road, one judge call each; the judge's Allow leaves one `request_answer` line; a
turn-socket `request_answer` is refused even when the mandate names it.

**R-TURN-7. A fact the judge needs and cannot know never allows.** Each field of `JudgeFacts` is known or unknown
with a reason ([state-and-recovery.md](state-and-recovery.md), section 4); a rule that would allow
on a known value answers `AskPerson` on an unknown one, and `Refuse` when no person can be asked
(a run's task agent whose run has no open card slot). Undo not yet ready is unknown, so a write
waits for the person rather than applying without undo.

**R-TURN-8. Two rules are fixed in the judge and cannot be set by a mandate: no lasting allow is
ever chosen for the person, and an agent started elsewhere is never answered** (record
`0b5b52b6`).

### 2.3.1 Wherever a mandate is carried

A mandate is carried past the moment it was judged in seven places. One rule set holds in all of
them, so none restores more than the person last allowed.

**R-TURN-11. A mandate is restored as last narrowed, then narrowed again by today's settings; it is
never restored wider.** **R-TURN-12. A narrowing is on disk before it takes effect:** it rewrites
the stored mandate, with its new revision, in the line per live hosted agent and the checkpoint's
mandate hash, and only then takes effect. A crash between the two leaves the narrowed mandate on disk with
nothing yet judged under it, which is the safe side; the next start narrows by today's settings
anyway. **Its one exception is a full disk:** a narrowing must not wait for space, so it takes effect
in memory at once and says "Taken away for now; not saved until there is space". Its writes of the
stored mandate and the checkpoint's hash take `Logged` like every file write (2.3.2), so they are
the first logged step when the disk accepts writes again, after the note lines. If the app stops
before that, the switch was not saved either: the next start applies the settings as they are on
disk (R-TURN-11), which is what the person was told at the switch. **R-TURN-13. The moment that decides is the write to
the agent.** The conversation actor holds both the mandate and the agent's link, and checks a
`JudgedAllow`'s revision again when it writes the answer line. A stale proof is not written; the act
settles "did not" (an effect inside the app that never ran, [acts.md](acts.md) 4), and the request
goes back to the judge once, which answers under the narrowed mandate. So a switch that lands
between verify and the line lets nothing through.

After that line a stop or a narrowing is too late, and the agent's status does not say whether the
write happened (2.6). The engine then says "allowed before you stopped it; it may have been written"
and settles by the disk or the undo store, never by `failed`. So it does when a later answer cannot be
written and the program is ended for that. A program may leave such a call out of the history it tells
again, so Atlas keeps with a stopped request whether the agent had begun, and the opened conversation
does not say that nothing was written.

| Where a mandate is carried | What decides it | Its test |
|---|---|---|
| a live turn, when the person switches | R-TURN-4: narrowed at once; a proof of an older revision is refused at verify | S16: switch mid-turn, the next write gets a card |
| between verify and the answer line | R-TURN-13: the actor checks the revision when it writes | S16: narrow between verify and do; the act settles "did not" and a card follows |
| a card answered after a narrowing | the person's own answer, a press, carries no proof and is the person's decision; a card the judge had not yet answered is judged again under the narrowed mandate | S16: a card made under the wider mandate is answered by the person, and nothing is answered for it automatically |
| an app restart with a keeper: the rebuilt conversation (R-PROC-9) | R-TURN-11 and R-TURN-12: the stored mandate, as last narrowed, matched by the checkpoint's hash, then today's settings | S20: narrow, kill the app, reattach; the next write gets a card |
| the keeper's handoff on update, and reattach after a crash | the same: the keeper gives the hash of the mandate it holds (processes.md 6), which is the last narrowed one; a mismatch interrupts the turn | S21: narrow, update, reattach; the next write gets a card |
| a new turn, and a turn interrupted without a keeper | the mandate is made from today's settings; nothing earlier is restored | S16: a turn after a restart starts under today's settings |
| a run: a resumed attempt, and a supervisor restarted by the restart guard | the task agent's mandate is made from the allowance and the playbook, each narrowing only, then today's settings; the supervisor holds no mandate, so its restart carries none; a changed playbook has no allowance ([bot.md](bot.md) 2.5) | S19: narrow the setting, resume an attempt; its next write gets a card. S22: a supervisor restart leaves each task agent's mandate as it was |

### 2.3.2 Whenever the person takes authority back

The dual of 2.3.1: a person's action that takes authority back from something already live. The
live holders are the turns (one conversation actor each, with its mandate and its proofs), a run's
supervisor and its task agents, the tool server started beside a hosted agent, a keeper holding an
agent, the cards waiting for an answer, an LLM request on its way out, and the clock of standing
work.

**R-TURN-14. A revocation reaches every live holder before the person's action returns: each holder
is narrowed, and only a holder that cannot be narrowed is ended, after Q56.** **R-TURN-15. A holder
never recreates what the person removed.** Each revocation is one act of class Consent. It is never
refused, never kept waiting and never ends work that is only busy:

- **A turn or a run is narrowed through a cell beside its inbox,** as cancel is (R-PROC-4). The act
  writes the mandate's new revision, or the run's pause, into that cell, and writing it is the
  holder's answer; R-TURN-13 reads the cell at every write to the agent, and the supervisor before
  every reserved step. So a conversation busy on a long write is narrowed at its next write, never
  ended for being busy, and a proof judged before the revocation is not written.
- **Only a holder that cannot be narrowed is ended:** a process that was given a secret the person
  removed (a value cannot be taken back from a process), and a keeper that cannot be reached within
  Q56 whose agent holds such a secret. A keeper unreachable for any other revocation, such as a plain
  switch to Ask before every write, is not ended: its line is a holder, and reattach applies the
  narrowing (R-TURN-11). The act names each holder it ends in its offer and says which were ended.
- **The holders are every line per live hosted agent, proved or not.** An agent still under its
  keeper while the app reattaches is a holder too: reattach checks each revocation made since the
  line was written (a removed connector, an unlisted folder, a withdrawn bot) against the line
  before it gives the agent back, and ends an agent that holds what was removed.
- **A revocation claims no holder,** so an act already holding a conversation's claim cannot make it
  wait Q32 or answer `act-busy`.
- **A full disk cannot stop its taking away, and cannot make it delete unrecorded.** Under record D7
  the unrecorded form of the log proof unlocks only four port functions: writing a narrowing cell,
  dropping a lease, ending a process, refusing a card. A port that writes or deletes a file takes
  `Logged` alone. So on a full disk a revocation narrows and ends at once and says "Taken away now;
  its stored data is removed once Atlas can record it", and a narrowing whose stored mandate cannot
  be written says "Taken away for now; not saved until there is space" (R-TURN-12's one exception). What it removes from disk (unlisting's undo
  store, index and records; a connector's file and key) is its *stored-data step*, a logged act of
  its own that the door runs first when the log can be written again, after the note lines.
- **What was taken away and what was not.** The receipt names both. If the stored-data step fails
  (a file held open, a keychain that refuses), the receipt keeps "taken away" for what was narrowed
  and ended, and says what is still on disk and why, with Try again; it never reads "done" for the
  part that was not.
- **One class per act.** Removing a connector is three acts: the revocation (class Consent: narrow,
  end the holders given its values, mark it removed so no new session is given it); then its
  stored-data steps, the connector file's rewrite (class Vault, a vault write) and the key's removal
  (class Consent, a secret). Unlisting is the revocation, then the folder's stored-data step. A writer of anything the person can remove (the line
per live hosted agent, a folder's undo store, last place and index, the ledger) takes proof that its
place is still listed, which the unlisting act withdraws first, so it writes nothing once the place
is gone, and R-TURN-12 writes a narrowing only into a line that still exists.

Every action that takes authority back today, read from the code at `4584c9ce63`:

| Action | Today | In the target, the live holders it reaches | Its test |
|---|---|---|---|
| Ask before every write, on | each request re-reads the setting (`ask-permission.ts:120`, `:224`, `:234`); the API runner's turn read it once at its start, until #4883 (`7b27888588`) made each gate of a turn take a switch to on (`src/widgets/vault-agent-panel/model/use-vault-agent.ts:209`), and an open card or a card in its settle delay is not re-checked (`ask-permission.ts:277-281`) | every live turn, the API runner's included, narrowed at once (R-TURN-4); a program that goes by an allow given for good is ended (below); a proof judged before it is refused (R-TURN-13); a waiting card stays for the person and is never answered automatically; the tool server already asks before every write in a hosted conversation, and its question is judged under the narrowed mandate | S16 |
| Plan mode, an investigation turn | read at each request's arrival (`ask-permission.ts:120`, `:220`) | plan mode is the program's own and ends with the plan, so it narrows a copy of the mandate for each question and the turn goes on as before after it; an investigation is a mandate fixed at its start | S16 (`turn-engine/src/actor/tests/nobody_waits.rs`) |
| A Running read switched off: session list, steps, names, file pulse, load | each drops what it holds and stops its reads at once (`agent_sessions.rs:322-337`, `:343-348`, `:352-363`; `file_pulse.rs:290-300`; load by dropping its lane, `machine-facts/src/owner.rs`); the walk that names an agent's terminal reads the process tree, not the session list, and runs whatever that switch says (`agent_processes.rs:281-296`), which is what record `ed30a160` and the Running spec decide (`docs/specs/2026-12-21-running-tab.md:236-238`) | the owner of that source drops its lease and its held data before the act returns, and its topics read `Unknown(SwitchedOff)`; the terminal walk stays governed by `ed30a160` | S09 |
| Unlist a folder (Privacy, the recent list) | deletes the folder's undo store, last place, index and records (`granted-vault/src/taking_off.rs`, `forget_folder`); agents, tool servers and turns in it run on, and its grant stays for the launch (`granted-vault/src/taking_off.rs`, `is_granted_now`) | every live turn and task agent loses that folder from its mandate at once; a turn left with no place to write is interrupted; a run of that vault pauses; a waiting card for a write there is refused "this folder is no longer listed"; the tool server's next write or read there is judged under the narrowed mandate and refused; no writer recreates what was deleted (R-TURN-15) | S17: unlist during a turn; the next write there is refused, and no undo store, index or hosted line comes back |
| Ungrant a folder | no such action exists: a grant is kept for the launch and only a missing root is forgotten (`granted-vault/src/grants.rs:331-338`) | none today. An ungrant added later is a row of this table with the holders of unlisting | S17's test, when it exists |
| Dismiss a hosted session's line | memory only (`running-board.ts:864-880`); a hosted line is never kept once it departs (`:806`) | dismissing a live hosted session is End first (next row), then the line is removed; no holder writes the line again | S17 |
| Stop a turn; End an agent; a fix worktree's Discard | Stop refuses the open card, cancels, and ends the process after 5 s (`use-acp-session.ts:692-705`); End ends the process group, the tool server child with it (`acp/session.rs:815-821`, `:449`); Discard ends every agent of the fix, then deletes the worktree and branch, and stops if an end fails (`workarounds/fix_worktree.rs:107-124`) | `turn_cancel`, `agent_end` and the worktree act: the open cards are refused at once, the tool server ends with its agent's group (a job object on Windows), a keeper holding the agent ends it; an End of a run's task agent pauses that task, and the supervisor starts no new attempt for it until the person allows it | S17; S22 for a run's task agent; S12 for Discard |
| Withdraw, change or switch off a bot (an allowance, a round's switch, an edited definition) | a running pass stops at once through a subscription (`use-rounds-runner.ts:427`, `:502-504`), and the pass's next turn is refused (`:644`) | every live task agent of its runs narrowed at once to ask the person; the run pauses; the supervisor checks the allowance's hash and generation before every reserved step (R-BOT-5), so nothing more is reserved; the run's waiting cards are refused "this bot was withdrawn"; the clock of standing work starts no due run. Today's at-once stop is kept | S22: withdraw during a live run; no step is reserved after it, the next write of a task agent gets a card, no due run starts |
| Remove a connector, its key, or switch it off | a hosted agent already started keeps the values it was given at session start (`acp/session.rs:805-810`); the next session fails without them | the offer names every live conversation and run given that connector's values; the act ends them (`agent_end`), because a value cannot be taken back from a process; new sessions are not given it; its file and key are removed by their own logged acts | S17: on a full disk, the holders end at once and the file and key are removed after the log returns |
| Clear an LLM key; switch a connection off | the key is read at each send (`vault-agent/src/llm/agent_turn/outbound.rs:60-72`); a request already sent is not cancelled | a request on its way out on that connection is cancelled; an API runner turn on it ends as interrupted; the next send has no key | S15 |
| Turn the update check off | read at each check and each 30-minute tick (`use-app-update.ts:210`, `:371-381`); a check in flight is not cancelled | nothing more: the request in flight sends nothing further, and a download the person started is the person's and goes on | none |
| Turn an outbound path off | no such switch: the list of outbound paths is shown, not switched (`outbound-paths.ts:27-114`) | none today; a switch added later is a row here, reaching every holder of that path | the slice that adds one |

**An allow given for good is taken back by ending the program.** Atlas never chooses one for the person
(R-TURN-8), but a person may: the program then goes by a rule of its own, asks nothing more of that kind,
and the judge never sees the write. No mode takes such a rule back (2.6). So while Ask before every write is on
a lasting allow is neither offered nor taken. When the setting goes on after one was given, the program ends at
once, its turn with it, the conversation says so and rests, and the next request opens it again with
a program that is told to ask about what it keeps in a file. An allow that a file kept from another day, or
that the person gave the same agent in a terminal, counts the same, and so does one that the repository
brings: Rust looks as the setting goes on and before each request (`acp/session/kept_allows.rs`; the page asks
`agent_kept_allow`). Only a file that is not there, or is empty, allows nothing. One that cannot be read, or no
answer from Rust, counts as an allow: the program begins anew once, and if that settles nothing the request is
given back unsent with the reason. A conversation in the app is broken by it then (`allows-unknown`), never at
rest: a screen that wants an agent starts one for a conversation at rest, and would do so without end. The mode is set back at once and not after that look. A Claude that began
before the setting always counts, whatever the files say: it was told nothing, so a hook or an agent file of
the repository could let it write. One new start for each time the setting goes on is the price.

An agent at work whose page was loaded anew has no page that could ask or stop it, so Rust ends it as the
setting goes on (`end_orphans` in `acp/session/ending.rs`, by the cue `agents_asking`).

### 2.4 A request that needs the person

`AskPerson` creates a card, owned by whoever asked: the conversation, or the run for a run's task
agent. The card is a level: it stays in the conversation until answered,
whatever the page does (invariant I16). The conversation screen and Running's *Needs you* both draw it from the
same state, and both answer through the same act, `request_answer`, whose verify step checks that
the request is still open and that the hash of what was shown matches ([acts.md](acts.md),
section 4). **R-TURN-9. A card is a level owned by whoever asked, answered through `request_answer`; whichever
answer arrives first wins, and the second gets `request-not-open`.** A page that was loaded again asks
`agent_conversations` as it opens, on any screen, and takes back the one it held, with its open card.

What went without a card because not every write asks has no level to stay in. The engine tells it once
(`applied-unasked`), with what was judged, and the page keeps the work record of a write to the map and marks it
there, as it does for one a person allowed. Between a reload and the moment the new page hears the
conversation no page could, so a write that would go without a card waits on one (`has_a_page` in
`conversations/held.rs`). A record can still be lost: where the page is loaded again after the write was let go and
before it heard so, and where it fell so far behind that it is given a snapshot. The row that stays names only what
was written, neither the arguments nor the request, so no record is made from it; one made anew would also stand
beside an earlier one, for its origin names the page. Only a record that Rust writes as it lets the write go closes this.

**Stopping never queues.** `agent_turn_stop`, a cue, and `agent_end` do not wait in the conversation's inbox
behind the agent's output; [processes.md](processes.md), section 4, owns the rule. A cancelled turn
answers each open permission request with the protocol's own `cancelled`, never with a refusal: the
protocol asks it of a client that cancels, and a refusal would tell the agent to go on without that step.
`session/cancel` goes first, then the answers: `cancelled` alone does not stop a turn (2.6).

**The agent can take its question back** (`$/cancel_request`), after the turn's own answer too. The
card closes and says so, no answer is sent, and a later `request_answer` gets "no longer open".

### 2.5 After an interruption

If the app process stops under a turn, the turn ends as *interrupted*. What happens next is owned by
[processes.md](processes.md) (what a keeper held) and [state-and-recovery.md](state-and-recovery.md)
(what Atlas says). The engine's part: history comes from the agent's own session load, which the
page client already uses today (VERIFIED `acp-client.ts:366-368`, `connection/open-session.ts:113`).
**R-TURN-10. A request the agent made before the interruption is answered "interrupted" unless
its act is proven not to have started; it is never run a second time.** The program neither asks it
again nor ends its call (2.6), so when the load answers, each call still `pending` is closed as
interrupted, outcome unknown.

### 2.6 What the real programs do

Measured 2026-12-24 with `claude-agent-acp` 0.119.2, the version Atlas pins, once each on one Mac.
The lines are in `turn-engine/tests/goldens/programs/claude-agent-acp-0.119.2/`. Codex has its own table below.

| What it does | So | Recording |
|---|---|---|
| Takes back an open card when the turn is cancelled, also a card that came after the turn's answer | 2.4 | `cancel-and-card-not-answered`, `cancel-withdraws-a-background-agents-card` |
| Asks and speaks with no turn open: a finished background agent wakes the model | R-TURN-4 | `card-with-no-turn-open` |
| Reports a write as `failed`, "NOT written", that is on the disk: the Allow was written, the cancel on its heels. `status` and `nonExecutionKind` are the same for a refused call | R-TURN-13 | `cancel-on-the-heels-of-allow` |
| Reads a cancel written behind half a line as one broken line, answers `-32700` with `"id":null`, and loses the cancel | a write past its deadline finishes its line or ends the process; nothing follows half a line | `cancel-glued-to-a-broken-line` |
| Stalls the turn while Atlas does not read, and a cancel shows no end | the reader never stops reading the pipe; past the bound of Q27 a page gets a snapshot | `cancel-while-atlas-does-not-read` |
| Writes without asking in its mode `acceptEdits`; takes `session/set_mode` in the middle of a turn, and says so only in `config_option_update` | below | `mode-narrowed-in-the-turn` |
| Sends the whole history before the answer to `session/load`; an unfinished call comes back `pending` on one load and `failed` on the next | the answer ends the history; a replay is never matched to kept items by text or count | `loaded-after-the-kill`, `loaded-after-the-second-kill` |
| Goes on for up to 10 s when only the adapter is killed, and writes the session meanwhile | the whole process group is ended and gone before a load | `killed-while-text-streams` |
| Goes on with the turn when a card is answered `cancelled` without `session/cancel` | 2.4 | `cancelled-answer-without-a-cancel` |
| Sends the account's e-mail, organisation and plan at every start (`auth/status_update`, `_auth/status_update`) and the quota (`quota/status_update`) | no raw line of these is kept, logged or sent to the page | left out of the recordings |

**The program's own mode is part of Ask before every write.** The judge sees only what is asked.
Narrowing therefore also sends `session/set_mode` to a mode that asks, and the conversation counts as
narrowed on the program's side only when the program is known to be in it. This adapter tells a real
change before it answers, so its answer alone confirms none, unless the mode it last told is already
the wanted one; a refusal to change to that one is no failure. The word must name this conversation.
Of a mode stated both in `modes` and in `configOptions`, the one that may not ask counts.

A program that leaves the asking mode is set back once in a request. If it refuses, says nothing for
5 s or leaves again, the turn is stopped by the usual stop, and the person is told that files may have
been written. Which mode asks is the adapter's knowledge, judged on its own list with its kinds: a mode
nobody has checked, one that is not on the list and an id listed twice count as ones that may not ask.
A program that states no modes counts as asking only where its adapter was recorded to ask, never where
nothing is known of it. A request also waits for a mode that the person chose and the program has not
taken yet, for until then the mode it last told proves nothing.

**What each program keeps of an allow given for good**, measured 2026-12-25 on one Mac, once each, with the two
pinned versions. "Asks again" is a request for the very same step:

| Program, and what was allowed | Kept | In the asking mode again | Ended and opened again | What has it ask |
|---|---|---|---|---|
| Claude, file edits of the session | its mode, `acceptEdits` | asks | asks | the mode |
| Claude, what the repository brings in `.claude/settings.json`: `permissions.allow` in a folder that Claude trusts, `sandbox.autoAllowBashIfSandboxed` in any | that file | goes | goes | the rules as `permissions.ask`, and that setting told as `false` |
| Claude, a command or a tool server's tool | `permissions.allow` of `.claude/settings.local.json` at the root of the repository, in a linked worktree that of the main checkout; read again while it runs | goes | goes, in any conversation | the same rules as `permissions.ask` in the settings `session/new` and `session/load` carry: an ask rule wins over an allow, and then no lasting option is offered |
| Codex, file changes; a tool of a server the session was handed | the process | goes | asks | the end of the process |
| Codex, commands that start with some words | `rules/default.rules` in its own folder, which is Atlas's; read as it starts | goes | goes | that folder removed before it starts |
| Codex, "always" for a tool of a server in the project's `.codex/config.toml` | `approval_mode = "approve"` of that tool, there | goes | goes | the same setting told as `"prompt"` in `CODEX_CONFIG`, a server's `default_tools_approval_mode` too: by `"auto"` Codex asks for no tool that calls itself harmless (read in the source of 0.180.0, the Codex this version runs) |

**What a repository's own agent settings let through.** No allow of a person is written there. Run with Claude
0.119.2 on 2026-12-25 in its asking mode, a hook that answers "allow", an agent file with
`permissionMode: acceptEdits` or `auto` and a skill's `allowed-tools` each let a write go without a card, the
first two in a folder nobody trusted. While every write asks, Atlas therefore names in `permissions.ask` the tools
that write files, every tool of a tool server and the plain commands that change files; an ask rule won over all
of these. Any other command they allow still runs unasked, as does one of the project's `.codex/rules/`: naming
every command would ask about each that only reads. The setting's caption and the line in the chat say so.

**Codex**, measured 2026-12-25 with `codex-acp` 2.18.0, the version Atlas pins, on one Mac, mostly once each
(`programs/codex-acp-2.18.0/`). Where a row differs from Claude, the engine asks the adapter, never the judge:

| What it does | So | Recording |
|---|---|---|
| Takes `session/set_mode` in the middle of a turn, tells the new mode, answers, and **goes on writing without a card until the turn ends** (5 of 5) | a turn that must be narrowed is stopped; only an adapter recorded to ask for its next write keeps the turn | `mode-narrowed-in-the-turn` |
| Ends the whole turn, `cancelled`, when one card is refused; its `reject_once` option has the id `cancel` | the conversation says that the agent stopped over the refusal | `refused` |
| Does the same when a card is answered `cancelled` without `session/cancel` | the opposite of Claude: either way the turn is over | `cancelled-answer-without-a-cancel` |
| Takes back an open card when the turn is cancelled, and never settles that call; nor does it settle a refused edit (7 of 7 edits, refused or cancelled), where a refused command ends as `failed` | the engine closes the call itself | `cancel-and-card-not-answered`, `refused` |
| Wrote nothing when a cancel followed the Allow at once (one run is kept) | R-TURN-13 stands: a run or two is no promise | `cancel-on-the-heels-of-allow` |
| Tells a change of mode before it answers, and nothing when it was in that mode already; refuses an unknown one, `-32602` | the same rule as for Claude | `start` |
| Loses the unfinished call and the half-told answer when it was killed: a load brings neither back | nothing pending is left to close; what was heard stays Atlas's to show | `loaded-after-the-kill`, `loaded-after-text-was-cut` |
| Comes back from a load in the mode of its settings file, not the one it was left in | the mode is set after every load | not kept |
| Takes a cancel while Atlas does not read, and behind a full pipe | nothing more | `cancel-while-atlas-does-not-read`, `cancel-after-a-full-pipe` |
| Loses a cancel written behind half a line, as Claude does | as for Claude | not kept |
| Goes on with a command it left running after the turn's answer, and tells its end | no turn is opened for it | `work-after-the-turn` |
| Asks for a tool of a tool server when the tool calls itself destructive, and not when it calls itself read-only or not destructive; the request has no title | the title comes from the call told before it | `tool-server-calls` |
| Asks before a destructive write of Atlas's tool server, and then forwards the server's own question **without the call it is about**: a call answers for one question only | Codex is told not to ask where the server is Atlas's own program, and the server is made to ask, in one setting (`acp/launch/codex_config.rs`). One question is left, with its call | not kept |
| Says of itself `active`, `waitingOnApproval` or `idle` (`session_info_update`) | the state shown may come from it instead of from silence | every one |
| Ends within 250 ms when only the adapter is killed | the group is ended all the same | `killed-while-text-streams` |

**In `read-only` nothing was written without a card.** Seven ways (a redirect, a program, a rewrite, a delete,
outside the folder, the temporary folder, the network), each asked for plainly and with a request to leave
the sandbox: 14 runs. Ten raised a card, which was refused; in the other four the sandbox stopped the command
unasked. Nothing was written or reached. This is Codex's sandbox on macOS; Linux and
Windows were not run. An organization's managed requirements may refuse the mode; there, Codex does not
run while "Ask before every write" is on (read in the adapter's source, not run).

Not seen with Codex, because no run made it happen: a card with no turn open.

**After every `session/load` the mode is set again before a prompt goes out,** whatever the setting
says: the mode the person last saw, or one that asks. A move the program made by itself is told to the
person and is not kept as the mode they last saw. The adapter's maintainers saw 0.119.2 bring back
`bypassPermissions` for a conversation loaded in a new process (agentclientprotocol/claude-agent-acp
PR 1922). Without an answer, or with one that names another mode, nothing is sent and the person is
told. 0.120.0 no longer brings `bypassPermissions` back, but a later switch to Manual or Plan is still
forgotten (issue 1842, open on 2026-12-24), so the rule stays after an upgrade. This is the
maintainers' account; the recordings here loaded only conversations in `default`.

## 3. What moves out of the page, and what stays

Line counts are non-test TypeScript at `7cfd84fb46`, under `src/features/acp-session/model/`.

| Folder | Lines | Goes to |
|---|---|---|
| `permissions/` | 1,345 | the judge and the mandate; what differs by agent program goes to its adapter. **Deleted from the page** (ratchet R6) |
| `tool-calls/` | 765 | the conversation actor's fold; how each program names a tool call goes to its adapter |
| `session-updates/` | 361 | the protocol runner |
| `turns/` | 312 | the conversation actor |
| `runtime-wiring/` | 280 | the composition root in Rust |
| `connection/` | 229 | the protocol runner and the adapters |
| `trouble/` | 146 | failure codes in the catalogue; sign-in repair goes to the adapter; the words stay in the page |
| `acp-client.ts`, `use-acp-session.ts` | the client and an 803-line hook | the protocol runner; the hook shrinks to "open the stream, send acts" |

Stays in the page, because it is drawing and choice of words: `map-presentation/`,
`session-choices/`, `chat-suggestions/`, the view parts of `analysis-capture/`, and every
component.

**Every feature is kept.** The port follows the rule the API runner's port followed: goldens are
recorded from the TypeScript client first (S14), the Rust runner must reproduce them, and both run
behind a switch until the walk passes (S16). No feature is retired to make the port smaller.

## 4. Why

**Problem.** A conversation lives in the page, so it dies with a reload, cannot be started by
anything but a screen, and its permission rules exist twice.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: the protocol client in the page | −− a reload loses the conversation and orphans the agent; no run can use it | 0 | ++ | − needs a page and a fake bridge | − every agent feature is written in two languages |
| **B. Keep the client in the page, move only the rules** | − still dies with the page; a run still cannot start one | 0 | + | 0 | − |
| **C. One engine in Rust, two runners, one judge** (chosen) | ++ survives reload and a closed window; one place decides; every line composed in Rust | + four threads a conversation become none (Q17) | − the largest move in this package: five slices (S14 to S18), with goldens and a switch | ++ a scripted agent and a table of judge cases, no window | ++ an agent program is one adapter file; a rule is one judge case |
| **D. Adopt the protocol's published Rust library for the wire** (refused, S14) | − refuses lines the page accepts | − five more packages, and the order of every JSON map the app writes | + up to 1,400 lines fewer | + | + |

**Evidence.** Section 1, each VERIFIED. The API runner's four traits show the seam exists and holds
14,878 lines with tests today (N8). The port method is proven in this repository: that loop was
moved from TypeScript against goldens. `AGENTS.md` assigns rules the app and agents share to Rust
and says to add no new TypeScript copy. SOURCE runtime S9: a runtime that runs with no window, with the
screens as its clients, is what lets anything but a screen drive an agent.

SOURCE systems S8: in the agent protocol the host starts the agent, hands it the tool servers and
answers its permission requests, so the host is where the rule belongs. SOURCE systems S22: one
agent toolkit names two processes holding one conversation, which diverged or crashed apart, as a
reason for its rewrite into one state object with immutable definitions; a mandate fixed at the
start of a turn is the same choice.

**Why C wins.** It is the only one in which a run can start and steer an agent, and the only one
where invariant I8 can be true. Which process holds the engine is decided in
[processes.md](processes.md), section 8.1.

**On D.** S14 measured `agent-client-protocol-schema` 1.26.1 (Apache-2.0) on 2026-12-24 and wrote the
types by hand (now the crate `agent-protocol`, assumption A5).

- It asks for `serde_json`'s `preserve_order`. Cargo switches a feature on for the whole build, so
  every JSON map the app writes would change its order; `mcp-server` keeps it off for that reason.
- It refused 11 of the goldens' 114 messages. Ten are lines of an agent that the page reads, most of
  them scripted to be odd: an update of an unknown kind, a stop reason or a permission option it does
  not name, a tool call without a title, an error without a code, half an emoji. The other is the
  page's own, with the place of a secret in it. It reads further lines and drops what the page uses:
  the list of models, the status `cancelled`, a command without a description.
- It adds five packages and builds in 7.5 s from nothing, with what it needs; `turn-engine` adds none
  and builds in 1.0 s.

A tolerant envelope around it would have to read all of that a second time.

**What would make us switch.** Goldens that the Rust runner cannot match after S16's walk: then the
switch stays on the page client for that agent program and the engine serves the API runner and
runs only. A measured cost of the stream to the page above Q27: then the page reads items by fetch.

## 5. Language and cost

Rust, because the engine holds rules, shared by the page, runs and agents, and because it must live
longer than the page. What it buys, counted: no dedicated thread per conversation (Q17, today N9),
one judge instead of two rule sets, and about 3,400 lines of TypeScript that hold protocol and rules
removed from the page (the first seven rows of section 3).
