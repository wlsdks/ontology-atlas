---
title: "The turn engine: one conversation, one judge"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# The turn engine: one conversation, one judge

**In one minute.** A conversation with an agent is the person's own program in Atlas's terminal, and the chat panel
draws it. A *runner* hears the program and says what is so now; one fold, `Talk` in the crate `turn-engine`, keeps
the conversation; the page draws that and sends what the person decides. Whether a request goes without the person is
answered by one pure function, the *judge* (`turn-judge`), from the turn's *mandate*: allow, refuse, or ask.

**What runs today.** Work's tasks are such conversations (S49). Every other chat still speaks the agent protocol (ACP)
from the page (`src/features/acp-session/model/acp-client.ts`) over the pipes of `agent-hosting`, and the built-in
agent has its own loop (`vault-agent/src/llm/agent_turn`). Both ask the same judge. **ACP leaves Atlas** for every
program, with nothing of it kept as a fallback (decision `68d29bca`): the engine that spoke it in Rust, never switched on,
went first, and the page's client goes as the terminal takes its places (S52, S18).
Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

## 1. What was wrong on 2026-12-21

| Fault | Evidence | Now |
|---|---|---|
| A conversation with an agent program lives in the page | 6,644 lines of TypeScript outside tests hold its protocol, state and rules (N7); Rust holds only the pipes (`acp/session.rs`, N8) | so in every chat but a task's |
| A page reload loses the conversation | since S02 the reload ends the agents that are idle or waiting, where they ran on before; the conversation itself is still lost | a task's is read again from Rust |
| Permission is decided in two languages | 1,345 lines under `permissions/` in the page (N7), and 252 lines in `acp/session/permission_verdict.rs` (N8) | the verdict is the judge's (`agent_request_verdict`); a screen's own rule is still the page's |
| The page composes what the agent receives | `acp_send(line: String)`: VERIFIED `acp/session.rs:798-810` | until S18 |

What was already right: the API runner's loop reaches everything outside itself through four traits,
`Outbound`, `Server`, `Gate` and `Sink` (VERIFIED `vault-agent/src/llm/agent_turn/rounds.rs:83-102`), and its
behaviour is pinned by goldens taken from the TypeScript loop it replaced.

## 2. The design

```
  page ── what the person decides ──► operations of the app
       ◄─ stream: task_talk (a snapshot first, then changes; bounded, Q27)
                      │
        ┌─────────────▼──────────────┐        ┌───────────────────────────┐
        │ Talk (turn-engine): a fold │        │ JUDGE (turn-judge, pure)  │
        │ turns, rows, open asks     │        │ mandate + call + facts    │
        └─────▲───────────────┬──────┘        └──▲─────────────────────▲──┘
         Said │               │ Order            │                     │
        ┌─────┴───────────────▼──────┐   agent_request_verdict     write_gate
        │ terminal runner            │           │                     │
        │ hooks in, an answer out    │   the page's ACP client   the built-in
        └─────┬──────────────────────┘   (until S18)             agent's loop
              │
     the person's own, unmodified Claude Code
```

### 2.1 One owner for each conversation

A task's conversation is one `Talk`, held by the app process (`src-tauri/src/compositions/task_asks/talks.rs`) and
private to it; a page that attaches late gets the whole and then the changes. It has no actor of its own: folding a word
waits for nothing, so one short lock is enough ([concurrency.md](concurrency.md), C1).

**R-TURN-1. Withdrawn with S16: nothing outside the actor changes a conversation's state.**
**R-TURN-2. Withdrawn with S16: the actor is never restarted by the restart guard; if it fails, the conversation ends
as failed and says so.** Both were rules of an actor for each conversation, and that actor was dropped. The first owner
that waits for something of its own brings them back.

### 2.2 A runner under one fold

| Runner | Speaks to | Through | Where |
|---|---|---|---|
| terminal runner | the person's own, unmodified Claude Code in Atlas's terminal | in: the hooks that this run's settings file names, one line each. Out: the answer of a hook that waits, or a pasted message and Enter. Atlas watches this program and does not drive it: the person can type there too | `terminal-host/src/talk/` hears it, answers its questions, sends a message and stops a turn |

The built-in agent's loop (`vault-agent/src/llm/agent_turn/rounds.rs`) speaks to a model provider and is not under the
fold: its conversation stands in a store of the page. It joins when a scheduled job runs on that agent.

**The seam** (decision `0dfee3d5`) stands below what is drawn: a runner owns *how its program is driven*, and the
conversation is one fold of what runners say. Both sides speak `agent-talk`, a foundation crate that stands on nothing.

- **R-TURN-16. A runner says what is so now, of a thing with a name; the fold names no wire.** There is no word for
  "append" or "next": a part of a message is said by its place, a call by what it is now. So a word said twice, late or
  out of order changes nothing that is known better.
- **R-TURN-17. What was not heard is shown as not heard, never as nothing happened.** Whoever says a turn ended must
  say what it knows of the last words (`LastWords`), and whether a call may run on (`RunsOn`). The compiler asks for both.
- **R-TURN-18. The line of a leave is on the disk before the leave reaches the agent.** The order that carries an answer
  takes the proof (`Noted`) that only the writer of the act log makes. A full disk lets nothing go; a refusal needs no line.
  The line has `saidBy`: the person, a setting of theirs or the screen's own rule, as the page says it, which is no proof.
- **A tool is Atlas's own only by the name its server got for that run.** The name has a random part, so no `.mcp.json`
  can take it before the run begins. Rust marks each request and step with it (`isAtlas`), and a page reads no name.
- **A terminal that is heard no more says so.** After more than eight faults of Atlas the conversation reads `no-more`, its
  questions close here and its hooks end, so each stands in the terminal. An end that fell together with a fault is told
  again.
- **A panel's conversation outlives its terminal.** It is held under the id of its opening. Going on ends the program that
  still runs, starts another with the session the hooks named last, and keeps the lines. A page names the opening alone.
- **A run whose rules Atlas makes is a value** (`RuledRun` in `terminal-host`): how it starts, its rules, servers, tools
  and mode, each a type. The page chooses, `task_asks/panel_run.rs` makes the value, and one line of a shell is made of
  it.
- **A panel's agent follows the person's own settings; Atlas judges a call before it runs.** The hook on `PreToolUse`
  asks `JudgesCalls`, which `task_asks/panel_judge.rs` makes of three parts: the pure ruling (`turn-judge`,
  `talk_call.rs`), the guard of the person's words (`vault-screens`, `agent_write.rs`) and the undo of a turn
  (`task_asks/panel_keeps.rs` over `vault-archives`, `turn_keeper.rs`). What nobody limits is left to the agent. A
  change is the turn's only where a tool's own word or a receipt of Atlas's server names its text before and after;
  `agent-undo`'s `Whose` has a third answer beside that and "somebody else's", and every doubt is that one. No time
  decides, and no order of ends: a file is judged once no call that was given it can say more (`undo_store/whose.rs`).
- **A limit holds before the message it is for is typed** (`talk/desk/limits.rs`). While one holds, a file stands in the
  run's folder and a hook that gets no answer refuses. A message with a limit goes only to an agent that was heard.
- **An agent that has nothing to do gives its terminal back** (`task_asks/talks/of_panels.rs`). `Talk::is_at_rest` says
  so, and what is not known counts as no. The end and a message exclude each other: one that is being ended takes none.
  Right before the end the processes under the terminal's shell are looked at (`talk_left_running`): a command that runs
  keeps the terminal, and so does a listing that fails.
- **A judge gets the arguments as they were given, or is told that they are cut.** Past 256 KiB they are, and then no rule
  lets the request go.
- **The right to answer is a value without a copy** (`RightToAnswer`). The first answer takes it, whether it came from the
  panel, the menu bar or the terminal; the second is told that nothing waits.
- **What a runner can do is data** (`Can`): whether a second message waits, whether an unanswered Stop ends the program
  (never the person's own), who else may answer, how fine the words come, who holds the mode. No screen asks which
  program it is. Built of these: who else may answer.
- **A report carries the time its hook began.** The runner holds one for 50 ms and tells them in the order of those
  times, as two hooks that run at once may connect in either order. One that comes later still is placed by its time.
- **One owner types for Atlas** (`talk/desk/typing.rs`). It pastes a message only into an input line it sees empty, and
  presses Enter only where the whole message is seen there, alone. The program's own file in
  `agent-programs` alone reads what is drawn, and what it does not know it calls not found. The last look and Enter, or the Escape of a stop, share the lock under
  which the program's output is read and the person's keys pass, and nothing goes while output waits unread, so only
  what the program had not written yet can come between.
- **What a program draws can neither fault nor hold Atlas** (`talk/drawn_screen.rs`). The held output is copied under
  the lock and read outside it, in small pieces, for 100 ms at most, and 10 ms under the lock for what came since. A
  reading that is not whole by then, or that faults, is not found. A fault at one terminal leaves the others heard.
- **A message has a state, and the fold holds it**: typing, entered, sent, not entered (and why), or not told. It is sent
  once the program says it back; three seconds without that are "not told", and a word that comes later still counts. A
  stop is asked until its turn ends, however that ended.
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

A new kind of agent is a new runner. No runner holds a rule.

**Agent programs differ,** and what differs stands in one file for each program in `agent-programs`: its name, how it
signs in, what makes it ask, which mode asks, and whether it tells a change of mode. The page's lists of programs are
generated from it, and test T13 fails where another crate names a program for a reason of its own.

**R-TURN-3. The engine composes every line an agent receives.** `acp_send(line)`, by which the page hands Rust text to
pass on, goes with the page's client (S18).

### 2.3 The mandate and the judge

**R-TURN-4. A mandate is fixed when a turn starts; during the turn it may narrow at once and never
widens, across a restart included.** It holds who started the turn (a person, a run), the vault and worktree it may
write in, the answer rule (ask before every write, or allow writes in the vault while undo is ready, as `AGENTS.md`
states today's rule), the turn tools it is offered (Q25), and its ceilings. A `Mandate` has no setter but `narrow`.

A request can come when no turn is open (2.6), and then no mandate exists. It is never allowed automatically: the
judge answers `AskPerson`, and `Refuse` where the tool server refuses a write outside a turn.

The **judge** is one pure function:

```rust
pub fn judge(mandate: Option<&Mandate>, call: &Call, facts: &JudgeFacts) -> Verdict
// Verdict: Allow(JudgedAllow) | Refuse(Refusal) | AskPerson(Because)
pub fn turns_on(mandate: &Mandate, call: &Call, facts: &JudgeFacts) -> Option<Fact>
```

Its caller reads a fact only once `turns_on` names it, from the same rules, so a request that is held anyway costs no
look at the disk. Two callers ask it, and each makes a mandate for one call:

- `agent_request_verdict` (`agent-hosting`), for a request of an agent of the page. One that waits in the conversation of
  a panel's terminal is named by that terminal and its own id: what was asked and where the agent was started is held
  here, and a request of a task is judged for nobody. One of an ACP session comes with what the page read, until that
  client is gone. The mandate is the widest of the conversation, as the page holds the turn, its setting and its undo.
- `write_gate` (`vault-agent`), for each write of the built-in agent.

The rules such a turn needs, and no
caller uses today, stand in the judge with their tests: narrowing an open turn, a turn that may only read, a run's card
slot and the offered turn tools.

A `JudgedAllow` holds the mandate it was judged under, not a revision number, and is stale once the turn's own is
not equal to it, so no copy can be mistaken for another. Where a turn may write is fixed at its start and is no
narrowing, since a fix's worktree lets something go that the vault alone does not. **R-TURN-5. The judge has no I/O.**
`JudgeFacts` carries what it needs (is undo ready, is the path inside the vault), read by the caller before the call. So
every rule is a table test, and the same function answers whoever asks (invariant I8).

**R-TURN-6. The judge is the only reader of a mandate, and a `Never` cell is refused before it is
asked.** So the answer to "may this agent write here without the person" cannot depend on the road the agent took.
The cell is the one of the authority table ([acts.md](acts.md), section 5), which comes with the turn socket (S17a).

**R-TURN-7. A fact the judge needs and cannot know never allows.** Each field of `JudgeFacts` is known or unknown
with a reason ([state-and-recovery.md](state-and-recovery.md), section 4); a rule that would allow
on a known value answers `AskPerson` on an unknown one, and `Refuse` when no person can be asked
(a run's task agent whose run has no open card slot). Undo not yet ready is unknown, so a write
waits for the person rather than applying without undo.

**R-TURN-8. Two rules are fixed in the judge and cannot be set by a mandate: no lasting allow is
ever chosen for the person, and an agent started elsewhere is never answered** (record
`0b5b52b6`). An `Allow` names no option of the program, so it cannot name a lasting one; the page answers with the
option that allows once, and offers a lasting one to the person alone.

### 2.3.1 Wherever a mandate is carried

Nothing carries a mandate today: each is made for one call. A mandate that is carried past the moment it was judged, by
a conversation that a keeper holds (S20, S21) or a run that resumes (S22), goes by one rule set, so that none restores
more than the person last allowed.

**R-TURN-11. A mandate is restored as last narrowed, then narrowed again by today's settings; it is
never restored wider.** **R-TURN-12. A narrowing is on disk before it takes effect:** it rewrites
the stored mandate and the checkpoint's mandate hash, and only then takes effect. A crash between the two leaves the
narrowed mandate on disk with nothing yet judged under it, which is the safe side; the next start narrows by today's
settings anyway. **Its one exception is a full disk:** a narrowing must not wait for space, so it takes effect
in memory at once and says "Taken away for now; not saved until there is space".

**R-TURN-13. Withdrawn with S16: the moment that decides is the write to the agent.** The conversation's actor compared
the proof with the mandate again as it wrote the answer line. The page's client reads the setting again at each request
(`src/features/acp-session/model/permissions/ask-permission.ts`), and no part holds an Allow and an agent's link
together. The first that does brings it back.

After an answer line a stop or a narrowing is too late, and the agent's status does not say whether the
write happened (2.6).

| Where a mandate is carried | What decides it | Its test |
|---|---|---|
| an app restart with a keeper: the rebuilt conversation (R-PROC-9) | R-TURN-11 and R-TURN-12: the stored mandate, as last narrowed, matched by the checkpoint's hash, then today's settings | S20: narrow, kill the app, reattach; the next write gets a card |
| the keeper's handoff on update, and reattach after a crash | the same: the keeper gives the hash of the mandate it holds (processes.md 6), which is the last narrowed one; a mismatch interrupts the turn | S21: narrow, update, reattach; the next write gets a card |
| a run: a resumed attempt, and a supervisor restarted by the restart guard | the task agent's mandate is made from the allowance and the playbook, each narrowing only, then today's settings; the supervisor holds no mandate, so its restart carries none; a changed playbook has no allowance ([bot.md](bot.md) 2.5) | S22: narrow the setting, resume an attempt; its next write gets a card. A supervisor restart leaves each task agent's mandate as it was |

### 2.3.2 Whenever the person takes authority back

The dual of 2.3.1: a person's action that takes authority back from something already live. The
live holders are the turns, a run's supervisor and its task agents, the tool server started beside a hosted agent, a keeper holding an
agent, the cards waiting for an answer, an LLM request on its way out, and the clock of standing
work.

**R-TURN-14. A revocation reaches every live holder before the person's action returns: each holder
is narrowed, and only a holder that cannot be narrowed is ended, after Q56.** Built for Ask before every write alone, as
the end of this section says; the rest waits for S52 (a conversation in a terminal) and S22 (bots). **R-TURN-15. A holder
never recreates what the person removed.** Each revocation is one act of class Consent. It is never
refused, never kept waiting and never ends work that is only busy:

- **A turn or a run is narrowed through a cell beside its inbox,** as cancel is (R-PROC-4). The act
  writes the mandate's new revision, or the run's pause, into that cell, and writing it is the
  holder's answer; the cell is read at every write to the agent, and by the supervisor before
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
| Ask before every write, on | each request re-reads the setting (`ask-permission.ts:120`, `:224`, `:234`); the API runner's turn read it once at its start, until #4883 (`7b27888588`) made each gate of a turn take a switch to on (`src/widgets/vault-agent-panel/model/use-vault-agent.ts:209`), and an open card or a card in its settle delay is not re-checked (`ask-permission.ts:277-281`) | every live turn, the API runner's included, narrowed at once (R-TURN-4); a program that goes by an allow given for good is ended (below); a waiting card stays for the person and is never answered automatically; the tool server already asks before every write in a hosted conversation, and its question is judged under the narrowed mandate | a request: the page's own tests; what a program keeps: `acp/session/kept_allows_tests.rs`; a turn in a terminal: S52 |
| Plan mode, an investigation turn | read at each request's arrival (`ask-permission.ts:120`, `:220`) | plan mode is the program's own and ends with the plan, so it narrows a copy of the mandate for each question and the turn goes on as before after it; an investigation is a mandate fixed at its start | S52 |
| A Running read switched off: session list, steps, names, file pulse, load | each drops what it holds and stops its reads at once (`agent_sessions.rs:322-337`, `:343-348`, `:352-363`; `file_pulse.rs:290-300`; load by dropping its lane, `machine-facts/src/owner.rs`); the walk that names an agent's terminal reads the process tree, not the session list, and runs whatever that switch says (`agent_processes.rs:281-296`), which is what record `ed30a160` and the Running spec decide (`docs/specs/2026-12-21-running-tab.md:236-238`) | the owner of that source drops its lease and its held data before the act returns, and its topics read `Unknown(SwitchedOff)`; the terminal walk stays governed by `ed30a160` | S09 |
| Unlist a folder (Privacy, the recent list) | deletes the folder's undo store, last place, index and records (`granted-vault/src/taking_off.rs`, `forget_folder`); agents, tool servers and turns in it run on, and its grant stays for the launch (`granted-vault/src/taking_off.rs`, `is_granted_now`) | every live turn and task agent loses that folder from its mandate at once; a turn left with no place to write is interrupted; a run of that vault pauses; a waiting card for a write there is refused "this folder is no longer listed"; the tool server's next write or read there is judged under the narrowed mandate and refused; no writer recreates what was deleted (R-TURN-15) | S52: unlist during a turn; the next write there is refused, and no undo store, index or hosted line comes back |
| Ungrant a folder | no such action exists: a grant is kept for the launch and only a missing root is forgotten (`granted-vault/src/grants.rs:331-338`) | none today. An ungrant added later is a row of this table with the holders of unlisting | with the action, when it exists |
| Dismiss a hosted session's line | memory only (`running-board.ts:864-880`); a hosted line is never kept once it departs (`:806`) | dismissing a live hosted session is End first (next row), then the line is removed; no holder writes the line again | S52 |
| Stop a turn; End an agent; a fix worktree's Discard | Stop refuses the open card, cancels, and ends the process after 5 s (`use-acp-session.ts:692-705`); End ends the process group, the tool server child with it (`acp/session.rs:815-821`, `:449`); Discard ends every agent of the fix, then deletes the worktree and branch, and stops if an end fails (`workarounds/fix_worktree.rs:107-124`) | a stop of the turn, an end of the program and the worktree act: the open cards are refused at once, the tool server ends with its agent's group (a job object on Windows), a keeper holding the agent ends it; an End of a run's task agent pauses that task, and the supervisor starts no new attempt for it until the person allows it | S52; S22 for a run's task agent; S12 for Discard |
| Withdraw, change or switch off a bot (an allowance, a round's switch, an edited definition) | a running pass stops at once through a subscription (`use-rounds-runner.ts:427`, `:502-504`), and the pass's next turn is refused (`:644`) | every live task agent of its runs narrowed at once to ask the person; the run pauses; the supervisor checks the allowance's hash and generation before every reserved step (R-BOT-5), so nothing more is reserved; the run's waiting cards are refused "this bot was withdrawn"; the clock of standing work starts no due run. Today's at-once stop is kept | S22: withdraw during a live run; no step is reserved after it, the next write of a task agent gets a card, no due run starts |
| Remove a connector, its key, or switch it off | a hosted agent already started keeps the values it was given at session start (`acp/session.rs:805-810`); the next session fails without them | the offer names every live conversation and run given that connector's values; the act ends them, because a value cannot be taken back from a process; new sessions are not given it; its file and key are removed by their own logged acts | S52: on a full disk, the holders end at once and the file and key are removed after the log returns |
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
given back unsent with the reason. The mode is set back at once and not after that look. A Claude that began
before the setting always counts, whatever the files say: it was told nothing, so a hook or an agent file of
the repository could let it write. One new start for each time the setting goes on is the price.

An agent at work whose page was loaded anew has no page that could ask or stop it, so Rust ends it as the
setting goes on (`end_orphans` in `acp/session/ending.rs`, by the cue `agents_asking`).

### 2.4 A request that needs the person

A question of a program is a level, not an event: it stays in the conversation until it is answered, whatever the page
does (invariant I16). A task's question stands in its `Talk`, so the panel, the menu bar and *Needs you* draw it from the
same state after any reload. In the chats that speak ACP the card is the page's and goes with it.

**R-TURN-9. Withdrawn with S16: a card is a level owned by whoever asked, answered through `request_answer`; whichever
answer arrives first wins, and the second gets `request-not-open`.** That act is gone. For a task the right to answer
(`RightToAnswer`, 2.2) says the same: the first answer takes it, and the second is told that nothing waits.

**A stop in an ACP chat.** A cancelled turn answers each open permission request with the protocol's own `cancelled`,
never with a refusal: the protocol asks it of a client that cancels, and a refusal would tell the agent to go on without
that step. `session/cancel` goes first, then the answers: `cancelled` alone does not stop a turn (2.6). The agent can take
its question back (`$/cancel_request`), after the turn's own answer too; the card closes and says so.

### 2.5 After an interruption

If the app process stops under a turn, the turn ends as *interrupted*. What happens next is owned by
[processes.md](processes.md) (what a keeper held) and [state-and-recovery.md](state-and-recovery.md)
(what Atlas says). History comes from the agent: an ACP chat loads the session again (VERIFIED `acp-client.ts:366-368`,
`connection/open-session.ts:113`), and a continued task reads the program's own conversation file (S50).
**R-TURN-10. A request the agent made before the interruption is answered "interrupted" unless
its act is proven not to have started; it is never run a second time.** The program neither asks it
again nor ends its call (2.6).

### 2.6 What the real programs do

Measured 2026-12-24 with `claude-agent-acp` 0.119.2, the version Atlas pins, once each on one Mac.
The recordings that a test still reads are in `tests/fixtures/agent-protocol/programs/`; the others named here are in Git at
`d3288a883f`, under `src-tauri/crates/turn-engine/tests/goldens/programs/`. Codex has its own table below. This section
holds for the chats that speak ACP, and goes with them; what it says of the programs themselves, their modes and what they
keep of an allow, holds in a terminal too.

| What it does | So | Recording |
|---|---|---|
| Takes back an open card when the turn is cancelled, also a card that came after the turn's answer | 2.4 | `cancel-and-card-not-answered`, `cancel-withdraws-a-background-agents-card` |
| Asks and speaks with no turn open: a finished background agent wakes the model | R-TURN-4 | `card-with-no-turn-open` |
| Reports a write as `failed`, "NOT written", that is on the disk: the Allow was written, the cancel on its heels. `status` and `nonExecutionKind` are the same for a refused call | an allowed write is never told as not done | `cancel-on-the-heels-of-allow` |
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
(`programs/codex-acp-2.18.0/`). Where a row differs from Claude, the difference stands in the program's file of `agent-programs`, never in the judge:

| What it does | So | Recording |
|---|---|---|
| Takes `session/set_mode` in the middle of a turn, tells the new mode, answers, and **goes on writing without a card until the turn ends** (5 of 5) | a turn that must be narrowed is stopped; only an adapter recorded to ask for its next write keeps the turn | `mode-narrowed-in-the-turn` |
| Ends the whole turn, `cancelled`, when one card is refused; its `reject_once` option has the id `cancel` | the conversation says that the agent stopped over the refusal | `refused` |
| Does the same when a card is answered `cancelled` without `session/cancel` | the opposite of Claude: either way the turn is over | `cancelled-answer-without-a-cancel` |
| Takes back an open card when the turn is cancelled, and never settles that call; nor does it settle a refused edit (7 of 7 edits, refused or cancelled), where a refused command ends as `failed` | the page closes the call itself | `cancel-and-card-not-answered`, `refused` |
| Wrote nothing when a cancel followed the Allow at once (one run is kept) | as for Claude: a run or two is no promise | `cancel-on-the-heels-of-allow` |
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

## 3. What goes, and what stays

| Part | Goes |
|---|---|
| the engine that spoke ACP in Rust: the crate `agent-protocol`, the client, the actor and the first fold of `turn-engine`, `acp/conversations` of `agent-hosting`, the page's `held/` | gone on 2026-12-26 |
| the page's client: `acp-client.ts`, `use-acp-session.ts`, `session-updates/`, `connection/`, `permissions/`, `turns/`, and the commands `acp_start`, `acp_send`, `acp_stop` | S18 |
| the adapters of the programs, their download and the registry that names them | S52, S18 |

The chat panel stays as it looks: `src/widgets/acp-chat-panel/` takes its conversation through one prop, `useSession`
(`UseSession` of `src/features/acp-session`), so the terminal's conversation is the next hook of that type. Stay too, because
they are drawing and choice of words: `map-presentation/`, `session-choices/`, `chat-suggestions/` and the view parts of
`analysis-capture/`.

## 4. Why

**Problem.** A conversation lives in the page, so it dies with a reload, and its permission rules existed twice.

| Alternative | Failure | Cost | Test | Speed |
|---|---|---|---|---|
| **A. The protocol client in the page**, as in every chat but a task's | −− a reload loses the conversation and orphans the agent | 0 | − needs a page and a fake bridge | − every agent feature is written in two languages, for an adapter that is not the program people use |
| **B. The protocol client in Rust, one actor per conversation** (chosen on 2026-12-21, built, dropped on 2026-12-26) | ++ survives a reload | − a second program between Atlas and the agent stays, with its versions, its modes and its sign-in | ++ a scripted agent, no window | + |
| **C. The person's own program in a terminal, one fold, one judge** (chosen) | ++ survives a reload; the person's program, account and settings are the ones they know; the terminal is always there to fall back on | + no adapter and no download; what the program does not tell by a hook is not known, and is shown so (R-TURN-17) | ++ scripts of hooks, no window | + a runner is one place per way to hear a program |

**Why C.** Atlas's own words stand between the program and what is drawn (2.2), measured before they were chosen: of a task
with 9 true rows, the terminal posing as a program of the protocol showed 4 and the fold 9 (decision `0dfee3d5`).

**What would make us switch.** A program people ask Atlas to run that can be neither read nor answered in a terminal
(the falsifier of decision `68d29bca`).

## 5. Language and cost

Rust, because the fold and the judge hold rules, shared by the page and by agents, and because a conversation must live
longer than the page. No conversation has a thread of its own (Q17).
