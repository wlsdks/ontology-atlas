---
title: "Bots: a supervisor in code, a planner that proposes"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Bots: a supervisor in code, a planner that proposes

**In one minute.** A bot is a standing job a person made and allowed. Its *run* is driven by a
*supervisor*, a Rust state machine that holds every limit. A *planner*, a conversation with a
model, only proposes: a plan, the next task, what to do with a report. *Task agents* do the tasks,
one attempt each, in their own worktrees, and report once. Everything a run needs to go on after a
cut is in files: the plan, the ledger, the branch, the agent's own session id. The supervisor calls
the same dispatcher as everyone else, under the authority of a run. Words:
[glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

This file builds on the core spec's section 8 (the definition file, the allowance, the ledger),
which stays as written and moves here when the package lands. What is new is that a run can hand
tasks to agents.

## 1. What exists today

| Fact | Evidence |
|---|---|
| Built-in rounds run from a page timer, in TypeScript | `use-rounds-runner.ts:624-771`, `:907-908` (traced by the extension architect); a round kind touches about 9 files (N15) |
| Rounds run only while the app is open | record `0e82da66`, kept |
| The rule crate for standing work exists | `automation-flow`, kind `rule`, domain `standing-work` (VERIFIED its manifest) |
| Nothing can start an agent but a screen | [turn-engine.md](turn-engine.md), section 1 |
| Of a run, only its start survives the page | `started` in `rounds.json`, written before the agent is asked (S19, `run-claim.ts`); the rest of the runner's state is React state |

## 2. The design

```
   person ── allows a bot, approves a plan, answers what only a person may ──┐
                                                                             ▼
  ┌──────────────────────────── standing-work (service crate) ──────────────────────────────┐
  │                                                                                         │
  │   SUPERVISOR  one actor per run. A state machine. Holds: depth, attempts, ceilings,     │
  │      │        the breaker, admission, the report queue.                                 │
  │      │                                                                                  │
  │      │ wakes only when the report queue changes          proposals                      │
  │      ├──────────────────────────────────────────────►  PLANNER (a conversation)         │
  │      │◄──────────────────────────────────────────────  "start task 3", "ask the person" │
  │      │                                                                                  │
  │      │ acts, as caller "run":  worktree_add · start, ask and end a task's agent         │
  │      ▼                                                                                  │
  └──── dispatcher and act door ────────────────────────────────────────────────────────────┘
         │                                   ▲ report (once), question
         ▼                                   │ through the turn socket
     TASK AGENT, one per attempt, in its own worktree, under a mandate from the bot's definition

   files:  <vault>/bots/<name>.md            the definition (person-written)
           <vault>/bots/<name>/plan-<run>.md the plan (planner-proposed, person-approved)
           <vault>/.ontology-atlas/ledger.jsonl   one line per step: intent first, then outcome
```

### 2.1 Who does what

| Part | Is | Decides | Never |
|---|---|---|---|
| **Supervisor** | Rust, deterministic; its transitions are pure functions in the rule crate `run-plan` | whether a proposal is allowed: depth, attempts, ceilings, the breaker, admission; when to wake the planner; what the run's state is | calls a model; guesses |
| **Planner** | a conversation of the turn engine, with a playbook | what to propose: the plan, the next task, how to read a report | acts directly: every proposal is a turn tool call the supervisor checks |
| **Task agent** | a hosted agent, one per attempt | how to do its task, inside its mandate | starts another agent (depth, Q20); reports twice |
| **Person** | | section 4 | |

The split follows one rule: **a limit is code** (invariant I15). A prompt may ask a model to stop
after three tries; only the supervisor can make the fourth impossible. SOURCE runtime S12 draws the same
line in its own product's security page, between what the app enforces and what the model is told.

**R-BOT-1. The supervisor never calls a model; its transitions are pure functions in `run-plan`.**
*Held by.* A dependency check: `run-plan` is a rule crate.
**R-BOT-2. The planner never acts directly: every proposal is a turn tool call the supervisor
checks.** *Held by.* The authority table.

### 2.2 The run, step by step

1. **Start.** A trigger the definition names fires. A trigger is one of a closed list in `run-plan`
   (a press, a time while the app is open, a change of a topic), decided by one pure function,
   `fires(trigger, signal, now)`. It is a topic and a condition, so it adds no timer of its own kind (standing work
   sleeps on the clock port until its next due time, at most Q51 of awake time, then reads the wall
   clock again, so a missed start is seen within Q51 of a wake and catches up once) and no watcher (the fact owners hold them). The supervisor then checks the allowance
   against the current bytes of the definition and of every playbook it names: a changed definition or
   a changed playbook has no allowance (core spec 8). **R-BOT-3. A trigger is one of a closed list,
   decided by `fires`, and adds no timer and no watcher of its own.** **R-BOT-5. An allowance covers
   the current bytes of the definition and of every playbook it names, checked at a run's start and
   again before every reserved step.** A run already live when the person withdraws or changes its
   bot is reached at once ([turn-engine.md](turn-engine.md) 2.3.2): its task agents are narrowed to
   ask the person and the run pauses; the check before each step means nothing more is reserved
   even if that reach were missed.

   **R-BOT-4. A trigger is never a reason to read.** A topic trigger fires only from topics something else
   already holds a lease on: a visible screen, or another allowed run of that repository; the bot's
   definition says so where the person allows it ("starts when this changes while Atlas is reading
   this repository"). A run a time trigger starts with no press holds no lease (record D3), so it
   starts no task agent, which it could not watch: its history records the due start and why it
   waits, one card in *Needs you* says so, and when a screen next holds a lease the start catches
   up once, by the rule for a missed start after a sleep (record `0e82da66`). Tested by a scripted
   job due with no lease: zero source reads, zero task agents, one history line, one card; after a
   lease opens, one start.
2. **Plan.** The planner proposes a plan as Markdown: tasks, their order, the worktree each needs.
   A new plan waits for the person unless the definition says plans of this bot need no approval
   and the person allowed exactly that.
3. **Admit.** Before each attempt the supervisor asks `machine-facts`: is the computer overloaded,
   is there memory for one more agent (Q21), are fewer task agents alive than the limit (Q20)? If
   not, the task waits; nothing is started and no model is called. **R-BOT-6. No attempt starts
   before admission says yes.**
4. **Attempt.** Ledger line "attempt 2 of task 3 will start", then `worktree_add` and
   the start of the task's agent through the door, with a request id derived from run, task, attempt, step and try.
   By record D5 each of these is a card that waits for the person, until a later record widens it.
5. **Wait.** The supervisor sleeps. It holds a lease so the task agent's status stays known (record
   D3). It wakes on three things only: a report or a question arrives in the report queue, the
   agent's status changes to ended or unknown-for-too-long, or a ceiling is reached. For an agent
   unknown for too long the supervisor ends it (a stop act) and waits for its exit proof, or asks
   the person. **R-BOT-7. The supervisor never starts a second attempt beside the first.**
6. **Report.** **R-BOT-8. A task agent reports once, through a turn tool.** `report` is an act, and its effect
   is one line appended to the ledger: "reported". The agent is told "received" only after that
   line is on disk. The report queue is therefore not memory: it is the ledger's "reported" lines
   that have no outcome line yet (invariant I16). A queue held only in memory would lose a report in
   a crash, the agent would not repeat it, and a second report is refused by rule, so the attempt
   would wait for a ceiling. The planner is
   woken with the queue's content and proposes the next step. **R-BOT-9. With an empty queue no model is
   called** (Q20).
7. **End.** All tasks done, the breaker open, a ceiling reached, or the person stopped it. The
   ledger says which. **R-BOT-10. Worktrees a run made are removed only if merged or clean; else they are left
   and listed for the person.**

### 2.3 What is in files, and why a cut attempt is not a lost run

| Thing | Where | Truth or record |
|---|---|---|
| the definition | `<vault>/bots/<name>.md` | truth; the person's |
| the allowance | the keychain: a keyed hash of the definition and a generation number (core spec 8), raised only when the person allows the playbook. Each counters file has a generation of its own, with one writer ([detail/crash-table.md](detail/crash-table.md), 1) | consent |
| the plan | `<vault>/bots/<name>/plan-<run>.md` | truth; a diff the person can read |
| the ledger | `<vault>/.ontology-atlas/ledger.jsonl`, appended; every line carries this installation's id | the record of what this run did, and the place a run resumes from. It is not the counter |
| the counters | beside the allowance, in app data, under the allowance's keyed hash | what every limit reads: attempts, resumes, the breaker, runs today. They only rise (core spec, lines 1918 and 1924 to 1931, kept) |
| the work | the task's branch in its worktree | truth; Git's |
| what was said | the agent program's own session file, named by its session id in the ledger. The ledger is a vault file and can be committed, so the ids of a run's own agents are written to disk there; record D5 says so. An outside agent's session id still never leaves Rust | truth; the agent's |

The supervisor acknowledges a receipt to the door only after its own ledger line for that step is
on disk; until then the door keeps the receipt, across a restart too. After a restart a supervisor
asks about a reserved step and never sends it again ([detail/crash-table.md](detail/crash-table.md)).

The supervisor's memory holds nothing that is not a fold of these and of the counters.

**The ledger can be changed from outside; a limit cannot be lowered that way.** A task agent has a
shell in a worktree of the same repository, Git can roll the file back, and a second computer can
pull it. So: a fold ignores a line that carries another installation's id. Where the fold shows
less than a counter, the counter wins, the run pauses, and the person is told "the ledger changed
outside Atlas". Removing ledger lines therefore buys nothing.

So after a quit, a crash or an update, the supervisor reads the counters and the ledger and
rebuilds every run:

- A task with "ended: done" is done.
- A step the counters show as reserved and the ledger does not explain is **asked about, never sent
  again**. The supervisor reads its receipt ([acts.md](acts.md), section 4). Done: it writes the
  missing ledger line from the receipt. Failed: the step failed, and counts where its limit counts.
  Unsettled: the task pauses and the person is asked. `InFlight` or `Waiting`, when only the
  supervisor was restarted and the app lived on: it waits for the receipt, because the act and its
  card outlived it ([detail/crash-table.md](detail/crash-table.md), 3.1). None: the reservation is spent ("lost before its
  start"), and the work is reserved anew under the next id if the limit allows.
- An attempt with "started" and no "ended" is *interrupted* unless a keeper still holds its agent.
  An interrupted attempt is resumed, not counted as failed: a new task agent is started in the same
  worktree, on the same branch, and asked to load the same session id. If the agent program cannot
  resume, the attempt restarts from the branch as it stands, and that does count as one attempt.

**R-BOT-11. A resume has four conditions, each checked in Rust before the new agent starts:**

| Condition | Why |
|---|---|
| an exit proof of the old agent, by the process key in this installation's "started" line of the ledger; no key, no resume: the person is asked | otherwise two agents write one worktree |
| no program left running in that worktree; the resume waits and lists them, or ends them if the allowance covers programs in worktrees the run made | a cut agent can leave a build or a server there |
| resumes of one attempt are counted by the counters beside the allowance and bounded (Q42), never by the ledger's fold; past the bound the attempt counts as failed | the app restarts often (M9), and an attempt cut every time would loop for ever (invariant I15) |
| the resume prompt is fixed text from Rust, not the planner's: the agent was interrupted, its last step may or may not have finished, so it checks the worktree before going on | a model must not decide what an interrupted agent is told about its own state |

This is why the keeper is not needed for correctness. A keeper makes the common case cheap (an
update no longer cuts every attempt, M9); the files make every case correct.

### 2.4 Guardrails, each in code

| Guardrail | Rule | Held by |
|---|---|---|
| depth | a task agent cannot start an agent | the authority table: caller "agent in a turn" may start no agent ([acts.md](acts.md), section 5) |
| attempts | Q20 per task; then the breaker opens for that task | the supervisor's state machine; a scripted planner asking for one more is refused (invariant I15) |
| the breaker | once open, no turn tool closes it | no operation exists for a run or an agent to reset it; only the person's act does |
| width | Q20 task agents at once | admission, step 3 |
| the computer | no start while overloaded or short of memory (Q21) | admission reads `machine-facts` |
| spend | ceilings on turns, tokens and awake time per run, from the definition; held by the counters | the supervisor counts from the engine's observations; at a ceiling it stops starting and tells the person |
| quiet | no model call with an empty report queue | the planner is a conversation the supervisor prompts; it has no timer |
| one answer | a question a task agent asks is answered once; the first answer wins | the right to answer, a value without a copy ([turn-engine.md](turn-engine.md), section 2.2) |
| reports | one per attempt; a second is refused | the report queue keys by attempt |

**R-BOT-12. Once the breaker is open, no operation of a run or an agent closes it; only the
person's act does.** *Held by.* The authority table.


**Where a guardrail is written.** Depth is a cell of the authority table, and "one answer" is the
act's verify step. The other seven are the supervisor's, and they are one ordered list of pure
checks in `run-plan`: `allow(proposal, run, limits) -> Result<(), Refusal>`, one file each with its
cases. One generic test holds invariant I15 for all of them: a scripted planner asks for what each
check refuses, and is refused. A new guardrail is one file, one line in the list and its cases.

The first three follow guardrails that SOURCE runtime S10, S24, S25 and S26 report for a product that runs
many agents: a depth limit, a breaker after failed starts, a task agent that reports once, and a
coordinator that ends its turn and is woken. Atlas needs them for the same fault: without them a
planner could start agents without end and retry a failed start for ever, and only a check in code,
not a prompt, makes the fourth try impossible. Our numbers are our own (Q20) and stricter on depth.

**Which agent a planner is.** Either. The built-in agent makes its tool calls in process, as the row
"Turn, in process" of [acts.md](acts.md), section 6, says; the person's own program in a terminal makes them
through the turn socket. The door sees the same caller kind in both.

### 2.5 Playbooks

A playbook is a Markdown file in the vault: a brief, the turn tools it may use, by name, and its
ceilings. It is data, never code (`forbidden.md`: Atlas never executes third-party plugin code). A
tool name the catalogue does not hold is named and skipped at load, never guessed. The planner is
given the catalogue generated from the running build, never a hand-kept copy.
[ai-extension.md](ai-extension.md) owns how a playbook is added.

**A playbook cannot widen what the person allowed.** An agent may write Markdown in the vault without a
card while undo is ready (`AGENTS.md`), and a playbook is Markdown in the vault. So two rules hold it.
The allowance's hash covers the definition and the bytes of every playbook it names, so an edited playbook
has no allowance until the person gives one. And a playbook can only narrow: the supervisor takes the
smaller of each ceiling and the intersection of the tools the definition and the playbook name. Playbooks
that ship with Atlas are in the app's bundle, not the vault.

**R-BOT-13. A playbook only narrows: the supervisor takes the smaller of each ceiling and the
intersection of the tools the definition and the playbook name.** *Held by.* A table test of
`allow`.

## 3. Why

**Problem.** A person wants to hand a bot a goal and have it split the work among agents, safely,
on their own computer, while models cannot be trusted to keep limits.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep today's**: rounds on a page timer, no task agents | − state dies with the page | + | ++ | − page tests | − a round kind is about 9 files |
| **B. A model-led bot**: the planner calls tools freely; limits are in its prompt | −− a limit in a prompt is a request | − the planner polls; tokens burn while waiting | + | −− needs a model to test | + |
| **C. A code-led supervisor with a planner that proposes; state in vault files** (chosen) | ++ limits cannot be talked past; a cut attempt resumes from files | ++ no model call while waiting | 0 two slices (S22, S23); S22 begins with the attempts that S19 was to bring | ++ a scripted planner and scripted agents, no model | + a playbook is one Markdown file |
| **D. Supervisor state in a database the app owns** | − a second store of truth | + | 0 | + | 0 |
| **E. An embedded durable-execution library**: workflow code replayed against a step log in a local database | + resumes by itself | 0 | − workflow code must be deterministic and versioned | + | − a second vocabulary; a young dependency |

Against D: a database of run state would be a second store of truth, which `local-first.md`
forbids, and it would hide from the person what a Markdown plan and a readable ledger show. The
ledger's intent-then-outcome lines give the one property a transaction would have been used for.

**Evidence.** Section 1. Invariant I15's test needs no model, which only C allows. M9: 73 releases
in 30 days, so a run meets an update as a matter of course; 2.3 makes that survivable from files.

Outside evidence on the shape:

- SOURCE styles S16, S36: a multi-step job that cannot be one transaction becomes a sequence of
  steps with a central part that keeps its state and chooses the next step. Coordination by events
  alone hides the flow. The supervisor is that central part.
- SOURCE styles S17, S18: engines that resume by replaying workflow code demand that the code is
  deterministic and that a running workflow is versioned when it changes. C replays data, the
  ledger's lines, never code, so neither demand arises (SOURCE systems S22 resumes the same way).
- SOURCE styles S31: an embedded step log repeats a step when the crash falls between the effect
  and its log entry, so every effect needs a key that makes a repeat harmless. The ledger's intent
  line and the door's request id are that key.
- SOURCE styles S34: a Rust library for E exists. It is at version 0.5, first released in July
  2026, and keeps its steps in a local database. It is not adopted: its store would be a second
  place for run state, and its age is a risk. It is the first thing to evaluate if the ledger fold
  proves too weak.

**What would make us switch.** Planners that propose well only when they can act between proposals:
then a class of low-risk acts (Own) is opened to the planner directly; the limits stay with the
supervisor. A ledger fold that becomes slow at start: then it is cut into one file per run; it
stays a file.

## 4. What stays with the person

No run, planner or task agent can do these, whatever is later decided about the rest. Each is a row
of the authority table marked "never" or "asks", and the test of invariant I14 holds it. By record
D5 the list is longer today: every act but a vault Markdown write waits for the person.

| Only a person | Why |
|---|---|
| allow a bot; allow a changed definition | consent (core spec 8) |
| approve a plan, unless they allowed plans of this bot beforehand | the plan says what will be touched |
| change a setting, a grant or a secret | class Consent |
| choose a lasting allow | never chosen for the person (core spec 3.8) |
| answer an agent started elsewhere | record `0b5b52b6`: Atlas never does |
| push, merge, or open a pull request | class Outbound; a run ends with branches for the person to review |
| remove a worktree that holds unmerged work | the work may exist nowhere else |
| close an open breaker; raise a ceiling | a limit a run could lift is not a limit |
| stop a program the run did not start | class Process, outside its own agents |

## 5. Records this needs

D3 and D5, both decided by the owner on 2026-12-21, and the core spec's own bot records.
[decisions.md](decisions.md) has the text.

- **D3: yes, bounded.** A run the person started and allowed holds its lease for its own life only;
  the lease is dropped when the run ends, is paused or is stopped.
- **D5: today's scope stays.** A Markdown write in the vault applies without a press while undo is
  ready. Every other act a run asks for (add a worktree, start, prompt or end a task agent) becomes
  a card and waits for the person. So a run built on this design works at once with a person
  present, and the cells that would let it work alone are a proposal ([acts.md](acts.md), section
  5), decided again when the bot slices are built.
