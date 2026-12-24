---
title: Architecture glossary
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Architecture glossary

One word per thing. Every file of this package uses only these words. A word the
2026-12-01 core spec already defined keeps its meaning; the last column says so.

## The pieces

| Word | Meaning | Usually called | From the core spec |
|---|---|---|---|
| **Page** | the WebView and its TypeScript | frontend, renderer | kept |
| **App process** | the Rust program that owns the window | backend, main process | kept |
| **Keeper** | a small separate program that holds one hosted agent's pipes or terminal, so the agent outlives the app process. One keeper per agent | session daemon | kept, widened from terminals to pipes |
| **Checkpoint** | the few bytes the turn engine leaves in a keeper, which the keeper cannot read | resume token | new |
| **Holder** | the code inside the app process that does the keeper's job before the keeper exists | in-process host | kept ("terminal holder") |
| **Tool server** | the bundled program `ontology-atlas-mcp`, which serves tools to an agent | MCP server | kept |
| **Domain** | one bounded responsibility with the facts it alone owns | bounded context | kept |
| **Actor** | a long-lived part of the app process: one task, its own state, one bounded inbox | actor, service task | new |
| **Restart guard** | the part of the app process that starts every actor and restarts one that fails | supervisor tree | new |

## What travels

| Word | Meaning | Usually called | From the core spec |
|---|---|---|---|
| **Fact** | something true or false of the person's computer that a screen or an agent can be told | state | kept |
| **Source** | where a fact comes from: the process table, Git, a session file, the turn engine, the keeper | data source | new |
| **Query** | a named question answered at once from what a fact owner already holds; it changes nothing and never waits | read, query | narrows "command" |
| **Fetch** | a named question whose answer must be read from disk or from a program, so it can wait: a page of history, one file's text. It has a deadline and a size ceiling, and changes nothing | paged read, document read | narrows "command" |
| **Act** | a named request that changes something outside Atlas's memory: a file (Atlas's own files among them), a process, an agent's input, a consent | command, mutation | narrows "command" |
| **Fact sheet** | the reply to a query: the facts one part of a screen draws, with the revisions it was built from | view model | kept |
| **Snapshot** | the whole present state a stream starts from. It replaces the one before it. One whole reading of a source is a *full read*, and what a fact owner holds is its *present*; neither is called a snapshot | dump | narrowed to one meaning |
| **Topic** | the name of one owned set of facts, keyed by ids | channel | kept |
| **Revision** | the number of the state of one topic; it only rises while the app process lives | version | kept |
| **Signal** | a notice that a topic changed: the topic and its revision, never content | invalidation event | kept |
| **Stream** | a typed one-way flow of content that a consumer opens; it starts with the present | subscription | kept |
| **Operation** | one declared query, fetch, cue, act, topic or stream. The word was "capability" until the review of 2026-12-21: the ontology and the framework both use that word for other things | endpoint | new |
| **Transport** | one way a caller reaches the dispatcher: the page's calls, a run's typed call, the turn socket, the in-process turn call. It alone says who the caller is. "Door" means only the act door | entry point | new as a word |
| **Catalogue** | the one list of every operation, with its types, its authority and who may call it | registry, API surface | was "table of names" |
| **Port** | an operation a crate needs from outside itself, written as a trait in the crate that uses it | interface | kept |
| **Composition** | a named module that joins two or more domains | orchestrator, use case | kept |

## Reading

| Word | Meaning | Usually called |
|---|---|---|
| **Fact owner** | the actor that alone reads a source and keeps the present of its topics | cache owner |
| **Beat** | one round of the clock port's grid. Due times lie on one grid, so lanes that are due together wake together. It is not an actor: a lane paces itself from the lease table, the clock port notices a sleep, and standing work wakes itself for its due times | tick, scheduler |
| **Lane** | the one worker that reads one source, one read at a time, with its own deadline | single-flight worker |
| **Gap** | a source's statement that it may have missed something: an overflow, a skipped stretch of a file, a sleep, a restart | loss marker |
| **Lease** | a renewable mark that says "someone the person allowed needs this topic now". A source is read only while a lease on it is alive | subscription with a time limit |
| **Observation** | one source's statement about one agent at one time | sample |
| **Resolver** | the one pure function that turns an agent's observations into its status | state reducer |
| **Status** | what Atlas says of an agent: its life, what it is doing, what it waits for, and which source said so | session state |
| **Unknown** | the status value for "Atlas cannot tell", always with one reason of the list in state-and-recovery.md 4 (`Unnamed` among them: an effect carried by a program Atlas could not name). It is a value, never an error, and never shown as ended, sent or done | indeterminate |
| **Agent key** | the name of one agent that cannot be confused after a restart or a reused process id: Atlas's own agent id with its program's process key, or for an outside agent the process key alone | session id |
| **Process key** | a process id together with its start time. Atlas never names a process by its id alone | pid plus start time |
| **Exit proof** | the evidence that a process ended. There are four forms, listed in [state-and-recovery.md](state-and-recovery.md): a wait status, an exit notice, a probe, a keeper's line. Being absent from a list is not one | "gone", exit status |
| **Awake clock** | the clock that stops while the computer sleeps. Every age and deadline uses it | monotonic uptime |
| **Continuous clock** | the clock that runs through sleep and is never set. It is used only to notice a sleep | boot time |
| **Wall clock** | the clock a person reads. It is for display only | system time |

## Acting

| Word | Meaning | Usually called |
|---|---|---|
| **Caller** | who asks: a person through the page, a run, an agent in a turn, or an outside agent. The transport says which; a request never does | principal |
| **Authority class** | what an act touches: Atlas's own state, the vault, a repository, a process, an agent, consent, or the network | permission tier |
| **Dispatcher** | the one function every caller's request enters. It finds the operation by name, checks the caller, and runs a query at once or an act through the act door | router, RPC entry |
| **Act door** | the steps every act passes inside the dispatcher: admit, offer, verify, log, do, settle, record | command handler, gateway |
| **Cue** | an operation with a small effect on the person's own screen that keeps nothing, as a notification. It is answered at once and needs no door | side effect, fire and forget |
| **Shell command** | a Tauri command of the app itself that needs the window or the tray. Only the page can call it, and it is never an operation | window command |
| **Offer** | what the door answers to "what would this act do": the exact targets, named, with an id that expires. It has one shape for every act | dry run, plan |
| **Carrier** | what carries an act's effect: the app process itself, or a program by its process key. The effect port reports it | executor |
| **Claim** | the door's mark that an act is under way on a target, so a second waits or is refused. Only the door claims | per-target lock |
| **Reservation** | a run's mark in its counters that a step (an attempt, a report, a due time) is spent before the step is done; to reserve. Never resent | claim, lease |
| **Fresh read** | the door's one bounded read of a target from its owner, at verify and at settle; folded into the owner's present. It is not a lease | re-check |
| **Read class** | whether an agent may read a query (`Shared`) or only the person (`PersonOnly`, the default) | visibility |
| **Mint** | one of three values that alone can make a caller, each handed to one transport module | capability token |
| **Scope** | a named pure function that says which targets a caller may touch, from facts alone: its own task agents, its own attempt, what this run made, a branch merged or clean, a target named by the bot's definition. It never reads a mandate; that is the judge's | policy predicate |
| **Receipt** | the recorded result of one act, kept under its request id. The receipt query answers it, `InFlight` while the act runs, `Waiting` while it waits on a card, or none | idempotency record |
| **Unrecorded stop** | the one exception to "logged before done": a stop that ran while the act log could not be written. It is marked so on screen, and a note line is written when the log returns (record D7) | emergency stop |
| **Judged allow** | `JudgedAllow`: the proof that only the judge's `Allow` makes, in the conversation actor, for one permission request: the conversation, the agent's request number, the option, the shown hash and the mandate's revision. The door's admit takes it in place of the cell, so an automatic Allow passes the door without a second judge call, and an agent cannot make one | approval token |
| **Unsettled** | a receipt's value when Atlas cannot tell whether the effect happened. Only an observation or the person closes it | in doubt |
| **Act log** | the append-only local file of every act: one line before it and one after | audit log |

## Agents

| Word | Meaning | Usually called | From the core spec |
|---|---|---|---|
| **Agent** | one running agent program Atlas knows of | session | new as the common word |
| **Hosted agent** | an agent whose program Atlas started. Two kinds follow | managed session | widened |
| **Conversation** | a hosted agent Atlas speaks to through the agent protocol or a model API | chat, ACP session | kept |
| **Terminal session** | a hosted agent whose terminal Atlas holds (specified, not built) | PTY session | was "hosted session" |
| **Outside agent** | an agent started elsewhere; Atlas only observes it | external session | was "outside session" |
| **Subagent** | a helper an agent started by itself | subagent | kept ("helper") |
| **Agent program** | one product that runs as an agent, under one id | agent CLI | new as the common word |
| **Adapter** | the one file that describes one agent program: how to start it, what it can do, how its words map to observations | driver | kept |
| **Model provider** | one service that answers model requests, as one row: id, dialect, host, key slot | vendor | new |
| **Dialect** | how a request to a model is built and its answer read; several providers can share one | wire format | new |
| **Turn** | one request in a conversation and everything the agent does until it stops | turn | kept |
| **Turn engine** | the one service that runs every conversation's turns | agent runtime | kept |
| **Runner** | the part of the turn engine that speaks to one kind of agent: the protocol runner, or the API runner | backend | kept |
| **Mandate** | what one turn may do: who started it, what it may read and write, how each request is answered, its ceilings | permission policy | kept |
| **Judge** | the one pure function that answers a request from the mandate: allow, refuse, or ask the person. The only reader of a mandate; the door asks it for a cell marked `Judge` | policy engine | kept |
| **Card** | a request that waits for the person's answer | permission prompt | kept |
| **Turn tools** | the operations an agent in a turn may call | agent tools | new |
| **Turn socket** | the local socket through which the tool server reaches the app process for turn tools | IPC endpoint | new |

## Standing work

| Word | Meaning | Usually called | From the core spec |
|---|---|---|---|
| **Standing job** | work that starts without a press: a built-in round or a bot | automation | kept |
| **Bot** | a standing job a person made: one definition file and one allowance | bot | kept |
| **Allowance** | the person's yes, on this computer, to one exact definition | local approval | kept |
| **Run** | one execution of a standing job | job run | kept |
| **Plan** | a run's list of tasks and their order, as a Markdown file | task graph | new |
| **Task** | one piece of a plan that one agent can finish | task | new |
| **Attempt** | one try at a task by one task agent | attempt | new |
| **Interrupted** | how an attempt or a turn ends when Atlas or a keeper stopped under it. It is not a failure of the task | aborted | new |
| **Supervisor** | the Rust state machine that drives a run. It holds every limit | orchestrator | new |
| **Planner** | the conversation that proposes a plan and reads reports. It holds no limit | coordinator model | new |
| **Task agent** | a hosted agent started for one attempt | worker | new |
| **Report** | what a task agent says once when its attempt ends | completion message | new |
| **Report queue** | the reports and questions a run has not yet handled: the ledger's "reported" lines with no outcome line. It is never memory alone | mailbox | new |
| **Try** | one request to the door for one step of an attempt. Asking again with the same try answers what happened; only "did not" allows the next try | retry | new |
| **Breaker** | the rule that stops retries after a fixed number of failed attempts | circuit breaker | new |
| **Ledger** | the append-only file in the vault that records what standing jobs did | run log | kept |
| **Playbook** | a Markdown file in the vault that gives a planner or a task agent a brief, the operations it may use and its ceilings. It can narrow what the bot's definition allows, never widen it. "Skill" means only an agent's instruction file, as in the rest of the repository | prompt pack | was "skill" |
| **Trigger** | what starts a run: a topic and a condition, from a closed list | schedule, hook | new |

## Replies, failures and the wire

Used by the files under [detail/](detail/).

| Word | Meaning | Usually called |
|---|---|---|
| **Wire type** | a type that crosses a transport, written by the wire rules of [detail/validation-and-config.md](detail/validation-and-config.md) | DTO |
| **Reply** | the one shape of every answer: a value, a failure, unsettled, or waiting for the person (the last two for acts only) | result, response |
| **Failure** | what a reply carries when the ask did not work and nothing happened: a code, a failure class, how to retry, details and the request id | error |
| **Failure class** | one of seven answers to "who must act": invalid, not-allowed, changed, superseded, not-now, outside, defect. Always written in full; "authority class" and a blocking job's "work class" are other things | error category |
| **Detail** | a typed named value a failure carries for its sentence: a count, a name Atlas already shows, a path inside a grant. Never prose | error parameter |
| **Request id** | the id of one ask, minted by its caller. It keys the receipt, joins every log line of the ask, and is what "Copy details" copies | trace id, idempotency key |
| **Defect** | the failure class for "Atlas is wrong": a broken invariant or a caught panic | bug, internal error |
| **Outside text** | one line of a program's own words kept beside a failure for the technical fold. Never a sentence, never logged, never sent to an agent | stderr |
| **Superseded** | the failure class for "a newer request answers instead". Never shown | cancelled, stale |
| **Outcome** | what an act came to: done, failed, or unsettled with a reason. One type for the settle step, the receipt and a send | result |
| **Known as of** | a fact Atlas knew at an earlier time and cannot confirm now, sent with that time and its basis (`Behind`: its lane is busy or backing off; `Woke`: the computer slept). Between known and unknown | stale |
| **Unconfirmed** | the page's mark on a held fact whose stream was lost or restarted, kept on screen until it is asked again | stale |
| **Log line** | one record of a log; one `log_line!` call | event, log event |
| **Limit** | a named ceiling checked while the app runs: on an input at a transport, or on a run by its supervisor. A *budget* is checked on a fixture | cap |
| **Held fact** | a query's answer as the page keeps it: first ask, shown, or failed | cache entry |

## Quality

| Word | Meaning |
|---|---|
| **Budget** | a count or a size that must hold on a fixture, with the slice that must first meet it |
| **Ratchet** | a committed list of names or a count that may only fall, held by a test. A count no test holds is a target, not a ratchet |
| **Fleet fixture** | the scripted test world of many agents and worktrees |
| **Architecture test** | a test that reads the code's structure and fails with the fix in its message |

## Marks

| Mark | Meaning |
|---|---|
| **VERIFIED** | read at the named file and line, at commit `7cfd84fb46` unless another is named ("VERIFIED at `abd83933b4`"). The owned paths of migration.md are at `main` with the deps-and-idioms branch merged (`4584c9ce63`) |
| **MEASURED** | measured for this package on 2026-12-21; the id (M1, M2 …) points at [quality-and-budgets.md](quality-and-budgets.md) |
| **PRIOR** | measured by an experiment of the core spec (E*n*), or stated by the audit of 2026-12-21 |
| **SOURCE** | an outside source, written as a file key and the id in that file's table: `SOURCE styles S19`. The keys are `runtime`, `styles` and `systems`; [decisions.md](decisions.md), section 5, names the three files. An id after a comma keeps the key before it |
| **ASSUMED** | not proven; the id (A1, A2 …) points at [assumptions-and-risks.md](assumptions-and-risks.md) |

A bare S with two digits (S04, S19) is always a slice of [migration.md](migration.md). A source id
is always written after its file key, as the row above shows.

New names here have not been through the count-only check of the core spec's section 15.
[decisions.md](decisions.md) lists them for that check before any of them lands in code.
