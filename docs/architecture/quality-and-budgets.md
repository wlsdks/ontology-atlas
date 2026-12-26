---
title: Quality, measurements and budgets
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Quality, measurements and budgets

**In one minute.** This file is the only home of a number. Other files point here by id. It holds
what was measured (M), what was counted in the code today (N), the budgets the target must meet (Q),
the counts that may only fall (R), and the fleet fixture every tower slice is tested on.

Two rules, kept from record `4ad7e639`: a measured time is evidence and never a CI gate; a budget is
a count or a size on a fixture and names the slice that must first meet it. Slices are those of
[migration.md](migration.md).

## 1. Measured on 2026-12-21

One Mac, 18 cores, 48 GB, while other builds ran on it, so times are upper readings. The two probe
programs are C, about 30 lines each, kept with this package's working files; they call only the
kernel and change nothing.

| Id | What | Result | How |
|---|---|---|---|
| **M1** | one process listing, as Atlas takes it | 1,037 processes, 683 the person's own. Ids and basic facts for all: 0.46 ms. Usage for the 683: 1.1 ms more. Working folder for the 683: 0.8 ms more. **Whole listing: 2.4 ms of CPU** | `proc_listallpids`, `proc_pidinfo`, `proc_pid_rusage`, 50 rounds, twice |
| **M2** | Git reads | `git status --porcelain=v2 --branch`: 94 ms median in one worktree; the same over 15 worktrees one after another: 1,244 ms; `git worktree list`: 20 ms; starting `git` at all: 23 ms. A second run by another architect, plain `git status --porcelain`: 50 ms, 11 ms and 9 ms | timing of `git`, 5 runs each, two runs an hour apart on a loaded machine |
| **M3** | the installed app, one reading | 72 threads, 135 MB resident | `ps -M`, `ps -o rss` on the running app |
| **M4** | does the kernel report the exit of a process that is not Atlas's child, with no polling? | yes: one notice, at the exit, 0 polls | `kqueue` with `EVFILT_PROC`, `NOTE_EXIT`, on a re-parented `sleep` |
| **M5** | does a local socket tell the listener who connected? | yes: the connecting process id; its parent and start time can then be read | `getsockopt(LOCAL_PEERPID)` on an accepted connection |
| **M7** | how large are agent session files on this Mac? | 4,308 files; median 2.6 MiB; 99th percentile 100.8 MiB; largest 414 MiB; 44 over 100 MiB | file sizes only, nothing opened |
| **M8** | do the two system clocks differ? | by 1.21 h after 37.85 h up: one stops while the computer sleeps, one does not | `clock_gettime` on both |
| **M9** | how often does Atlas ship? | 73 release tags in the last 30 days | `git tag`, by date |
| **M10** | what does a small Rust helper program hold? | the bundled tool server: 1.8 to 4.2 MB resident (2 readings) | `ps` |
| **M11** | how much room is left in the instructions every agent always loads? | 3 bytes: 19,997 of 20,000 | `wc -c` on the four files; the limit is a test |
| **M12** | how fast does the repository change? | 7,694 commits and 2,276 merges in the last 30 days | `git log --since` |
| **M14** | what does flushing one act log line cost? | 200 appends of one 200-byte line on this Mac: no flush 0.002 ms at the median; plain `fsync` 0.03 ms; a full flush (`F_FULLFSYNC`) 4.0 ms (95th percentile 7.1 ms); Rust `File::sync_all` 4.1 ms (7.9 ms) and `File::sync_data` 4.1 ms. So `sync_all` is the full flush here | a small Rust and Python probe in a scratch folder |
| **M15** | does a flush per call reach the device on Linux? | Linux 7.2 in a virtual machine (a virtio disk in write-back mode), two runs: no flush 0.001 ms at the median; `File::sync_all` 0.76 to 1.99 ms; `File::sync_data` 0.45 to 2.11 ms. A flush reaches the device and is waited for; times below M14 suggest the host did not force its own cache | a container on this Mac (2026-12-22) |
| **M13** | how soon can a process id come back? | ids here run to 99,999 and start again; the highest alive during this work was 99,860. A core spec probe got a number back after 99,181 forks (PRIOR) | `ps -axo pid=` |
| **M6** | how long does a passing local push check take? | 14 s at the median, 282 s at most, over 146 pushes. By lane at the median: typecheck 1 s, lint 3 s, scripts 5 s, unit tests 51 s, crates 1 s | read from the push hook's own timing file in the Git folder |

What the numbers say. A process listing is cheap: at one listing every 5 seconds it is 0.05 % of one
core. Git is not: a full pass over 50 worktrees would take about 4 seconds one after another (M2), so
Git must be read on file notices and never on a short timer. A 100 MB session file is one in a hundred
here, not a stress case (M7). An update during a bot's run is the normal case (M9). The kernel pushes exits (M4), so "did it
end" never needs a poll. A passing check is quick (M6), so what makes an addition slow today is the
number of places it touches (N15), not the checks.

### 1.1 Adding one operation, measured on 2026-12-24

The same Mac, one Cargo command at a time with four jobs. Each run's command is
`cargo test --lib` with the operation's name; the three later runs change one line of the operation.

| What | By hand, before S04 part 3b | With `pnpm operation:new` |
|---|---|---|
| a fetch in Running | 5 files, about 46 lines typed | 2 new files and 6 lines, none typed; what is left is the operation's fields, body and tests |
| the scaffold itself, up to compiled and generated types | none | 24 s in the app crate, 5 s for a new crate, 1 s for the next in that crate |
| stubs filled to a green check | not timed | 16 s in the app crate, 0.6 s in the small crate |
| one line changed to a green check | not timed | 10 to 11 s in the app crate, 0.5 to 0.6 s in the small crate, three runs each |

## 2. Counted in the code before the refactor

At commit `7cfd84fb46` of 2026-12-21, before any slice landed; a row that says another day was counted again
then, or corrected by a slice. The audit read `cd01eb2bc9`; where it differs, both are given. No row is kept
current, and "today" in this package means these counts where it cites one: what a list holds now is in the
list (`src-tauri/shrinking-lists.toml`, `tests/contract/architecture/wire-types.json`), and the crates of each
kind are [the register](../.generated/crates-and-routes.md).

| Id | Count | Then | Where |
|---|---|---|---|
| **N1** | Tauri commands, in one handler list | 293 names in the list at the census; the four of Cleanup are gone since it moved to the door | the list is `lib.rs:389-681`; `#[tauri::command]` at line starts under `src-tauri/src`. That one file changed in 198 commits in the 30 days to 2026-12-22 (`git log --since=2026-11-21 --until=2026-12-22 abd83933b4 -- src-tauri/src/lib.rs`) |
| **N2** | crates by kind | no service crate; 36 crates beside the app, 28 of them rule crates | `[package.metadata.atlas]` in each manifest |
| **N3** | Rust files with generated TypeScript types | 63, none under `work_status/` | `derive(TS)` |
| **N4** | page bridges, and types declared by hand for what crosses between the app and the page | 61 files; 400 types, counted on 2026-12-24 by what crosses `invoke`, a channel or an event, in whichever file. Before, 348 were counted: every exported type of the bridge files, which held some that never cross and missed those declared elsewhere | `src/**/tauri-*.ts`; `scripts/catalogue/wire-types.mjs`, listed in `tests/contract/architecture/wire-types.json` |
| **N5** | page timers, event listeners, `invoke` call sites | 18; 13; 270 in 69 files | `setInterval(`, `listen(`, `invoke(` or `invoke<` under `src`, outside tests |
| **N6** | Running's page timers | 1 to 4 s (worktrees), 1 to 4 s (stamps), 2 s (file notices), 2 s (sessions), 5 s (load) | `src/views/work-status/model/use-*.ts`, `src/shared/lib/work-status/use-agent-sessions.ts:13` |
| **N7** | conversation code in the page | 6,644 lines outside tests (audit: 6,753), 1,345 of them deciding permissions | `src/features/acp-session/model/` |
| **N8** | conversation code in Rust | `acp/session.rs` 1,346 lines; the API runner's loop 14,878 lines with tests; the verdict 252 lines | `src-tauri/src/acp/`, `src-tauri/crates/vault-agent/src/llm/agent_turn/` |
| **N9** | threads per conversation | 4: output, errors, input, exit | `acp/session.rs:74`, `:494`, `:602` |
| **N10** | concurrency sites in the app crate | 132 `in_place`, 81 blocking-pool calls, 49 thread spawns outside tests, 78 static locks, 18 `try_lock`, 31 unbounded channels, 11 bounded | `grep` over `src-tauri/src` |
| **N11** | sites that start a program, and that signal one | 50, 61 | `Command::new(`, signal and terminate calls, outside tests |
| **N12** | logs of acts | 3: the act log (it replaced `workshop-cleanup.log`), `llm-audit.jsonl`, `activity.jsonl` | `crates/act-door`, `llm_audit/`, `mcp-server/src/audit/` |
| **N13** | app-crate files over 800 lines, outside tests | 16 | `wc -l` |
| **N14** | tools the tool server offers | 24: 13 queries, 11 acts. Its file holds 30 entries, 6 of them retired | `mcp-server/surface/tools.json`, `surface/registry.json:23`; the count is asserted at `mcp-server/src/surface.rs:238-241` |
| **N15** | files touched today to add one: a tool-server tool; an agent program; a model provider; a Running read; an act; a screen; a round kind | 11 to 15; about 35; about 22; 9 to about 20; about 16; about 20; about 9 | traced file by file in [ai-extension.md](ai-extension.md), which lists them |
| **N16** | caps on a session-file read | 256 KiB a file tail, 1 MiB a session, 64 KiB a subagent's meta | `tail.rs:13`, `session_files.rs:42`, `subagents.rs:22` |
| **N17** | calls from the page in an idle minute with Running open | 114, or 126 with Sessions open | counted from the page's timers on 2026-12-24; the 102 of core spec 18.1 left some out |
| **N20** | events and streams Rust sends the page today | 7 event names; 11 kinds of channel at 21 sites; a message over 8,192 bytes waits in a map with no bound until the page fetches it | event-name constants and `Channel<…>` under `src-tauri/src`; `tauri-2.11.6/src/ipc/channel.rs:48,71` |
| **N21** | the largest single line an agent may send | 16 MiB | `agent-protocol/src/limits.rs`, `LONGEST_LINE_BYTES` |
| **N22** | Rust in the app crate, outside tests | 3.53 MB; largest folders `llm/` 544 KB, `vault/` 412 KB, `acp/` 330 KB, `harness_improve/` 316 KB, `git/` 303 KB, `work_status/` 260 KB | bytes per folder under `src-tauri/src` |
| **N28** | lines that may wait for one agent's input | 16 | `acp/session.rs:30` |
| **N29** | time work in flight gets when the person quits | 3 s | `EXIT_DRAIN_LIMIT` in `blocking.rs`, shared by acts and saves |
| **N30** | page files of the conversation code that name an agent program | 21 outside tests: 5 in `permissions/`, 3 in `tool-calls/`, 3 in `trouble/`, 3 in `runtime-wiring/`, 2 in `session-updates/`, the rest at the folder's top | `src/features/acp-session/model/` |
| **N31** | deadline of one line sent to an agent | 45 s | `acp/session.rs:24` |
| **N32** | the deadline of the session-list read today | 10 s for all config homes, 5 s for one (VERIFIED `session-reading/src/agent_sessions.rs:131-139`) | |
| **N33** | how long exit waits for work in flight today | 3 s (VERIFIED `blocking.rs:12`) | |
| **N23** | separate lists that name agent programs | about 29: 15 in Rust, 14 in TypeScript; one product has 6 spellings; 6 lists have no test that catches drift | traced; sample `acp/registry.rs:74`, `acp/isolation.rs:33-48`, `agents-at-work/src/agent_processes.rs:31-34`, `harness_scopes/paths.rs:35-38` |
| **N24** | separate lists that name model providers | 12; nothing ties the keychain's list to the provider enum | sample `secrets.rs:23`, `vault-agent/src/llm/agent_turn/protocol.rs:15-20`, `tauri-secrets.ts:16,23` |
| **N25** | places that state whether one tool is a query or an act; places that pin the tool count | 5; at least 4 | `registry.json:4`, `tools.json`, `write_tool.rs:31`, `atlas-tool-policy.ts:2-21`, `inventory.mjs:1,17`; `surface.rs:240`, `mcp/package.json:4`, `mcp/README.md:329`, `vault_agent_tools/tests.rs:193` |
| **N26** | the tool definitions an agent is handed today | 24 tools: 64,054 bytes of JSON, median 2,396 a tool, largest 7,312. The API runner's 16: 48,002 bytes | `mcp-server/surface/tools.json`, each entry written compactly |
| **N27** | test files that reach the stand-in for Tauri | 188 | `grep` over `tests/` and `src/` |
| **N18** | module edges inside the app crate | 247 between 51 top-level modules on 2026-12-21, 14 of them mutual pairs, 260 a day later, and 272 with 15 pairs on 2026-12-24 (242 and 14 without tests); 4 modules have no edge; no test read them then | every `crate::<module>` path in one top-level module of `src-tauri/src` naming another, counted once per ordered pair; R11's test counts 221 edges on 2026-12-24, with 45 modules outside the shell and the transports: shipped code only, by its syntax, against the list in `src-tauri/shrinking-lists.toml`. S31 took 19 modules out of cycles: 196 edges, no mutual pair |
| **N19** | scaffolds for a command, a route or a feature | 0; `operation:new` came with S04 and S10 (`doc:new`, `record:new`, `brief:new` exist for documents) | `package.json` |

## 3. Budgets

"Fixture" is the fleet fixture of section 5. A budget marked *proposed* has no measurement yet: its
slice measures it first and may lower the number, never raise it without a line in this file.

| Id | Budget | The number | First met by |
|---|---|---|---|
| **Q1** | page calls in an idle minute, Running visible, nothing changing | at most 6, all lease renewals (today N17) | S08, refused for now |
| **Q2** | reads with Running hidden, no run active and no standing job allowed | 0 lane timers, 0 source reads, 0 watchers, 0 exit notices for outside agents, from the lease's expiry (Q6). With a standing job allowed and nothing else, the one timer is the sleep to its next due time; still 0 source reads | S08, refused for now; hidden, the page asks nothing |
| **Q3** | process listings in one beat | exactly 1, shared by every owner and by load (up to 3 an ask until S05c, and one more for load until S05d) | S05c, S05d |
| **Q4** | Git processes | a full board at 50 worktrees: at most 51. One batch of file notices touching one worktree: at most 2. At most 4 at once | S07, refused for now |
| **Q5** | deadline of one local Git read | 10 s, then its process group is ended and the fact is unknown | S01 |
| **Q6** | the lease | renewed every 10 s while its screen is visible; gone 20 s after the last renewal; dropped at once when the page hides | S08, refused for now |
| **Q7** | freshness while a screen holds a lease | processes, load and session files every 5 s; the session list every 10 s; Git on a file notice, at most once per worktree per 2 s, and once in full when the lease opens | S08, refused for now. S06: a worktree on a notice or a stamp, at most every 10 s, else once a minute |
| **Q8** | a signal | at most 100 bytes; ids and a revision only | S08, refused for now |
| **Q9** | the agents fact sheet | at most 256 KiB on the fixture (*proposed*) | S08, refused for now |
| **Q10** | an actor's inbox | 64 messages. The act log has no inbox (S10, slice A). *Proposed*: no number exists to keep (today a bounded channel holds 1 and about 30 are unbounded); the first slice with an inbox measures the highest depth in the fleet fixture | S16 |
| **Q11** | the restart guard | at most 3 restarts in 60 s of one actor that restarts at once; then the actor is failed and its topics are unknown. A conversation's actor is never restarted: it ends as failed, and the guard's failure path sends that conversation's `agent_end` by process key, so its agent program is not left running unowned ([detail/lifecycle.md](detail/lifecycle.md) 7). *Proposed*: more than one, so one bad reading does not fail an actor; few enough that a loop stops within a minute | the first slice with an inbox, S16 |
| **Q12** | receipts | built by S10, slice A: a person's answer, for 10 minutes after its press ended, in memory. Planned: a person's and an agent's: at most 1,024, each for 10 minutes (the life of an offer, Q14), in memory. A run's: kept until its supervisor acknowledges it, with no time or count limit. A judged answer (an automatic Allow): none, because no caller sends it again, so it never counts here. An unsettled receipt, of any caller: kept until an observation or the person closes it, counted toward Q13, not here. At start every open line of the kept act log becomes an unsettled receipt, and every finished pair younger than 10 minutes its recorded result | S10 |
| **Q13** | the act log | one file. A start that finds it past 1 MiB cuts it to its newest 768 KiB, about 3,500 lines of 220 bytes, and keeps every older line that has no ending or that a newer Atlas wrote. It is never cut while acts run. Four times Cleanup's old trimmed log (256 KiB). When agents act often enough to pass this within one run of the app (Q55), it is cut then too | S10 |
| **Q14** | an offer | valid for 10 minutes, and only while its targets still verify (Cleanup's rule from the start) | S10 |
| **Q15** | reading a session file of any size | at most N16's caps per read; a 100 MB file costs one 256 KiB tail read | S05c (kept) |
| **Q16** | hosted agents at once | at most 40; the 41st start is refused with a named code (`agent-too-many`; the conversations the page itself holds are not counted) | S17 |
| **Q17** | threads | 0 per outside agent; 0 dedicated threads per conversation in the app process (today N9); 3 in each keeper | S16, S20 |
| **Q18** | what a keeper holds for the engine | at most 1 MiB of inbound lines the engine has not acknowledged, or one whole line if larger (N21); at the cap it stops reading the agent's output and drops nothing. *Proposed; only with a keeper*: one sixteenth of the longest line an agent may send | S20 |
| **Q19** | a terminal session's memory | 10 MiB each, 410 MiB for 40 (core spec budget 3, unchanged) | the terminal track |
| **Q20** | a run's limits, defaults | 4 task agents at once; depth 1; 3 attempts per task; 0 model calls while the report queue is empty. *Proposed; the owner's to set*: a product default, not an engineering figure | S22 |
| **Q21** | admission of a task agent | refused while the computer's verdict is overloaded, or free memory is under 1.5 GB (*proposed*; one agent program held 922 MB, PRIOR) | S22 |
| **Q22** | ending a program or an agent | settle waits at most 2 s after the signal, then answers how many ended and how many still run (core spec 7.7, unchanged) | S11 |
| **Q23** | cost of all tower reads in real use | under 1 % of one core over 10 minutes, with lanes pacing themselves and no beat actor (record `a4745bcf`). **Evidence in the walk, not a gate** | S08's walk, refused for now |
| **Q24** | written by hand to add one (today: N15) | the best case, which [detail/attack-answers.md](detail/attack-answers.md), section 1.2, bounds with "true when": a query, a fetch, a cue or a stream of a domain in the catalogue: 2 new files, and 1 line in 1 file (its line in the domain's list). As the first of a feature: 4 new files, and 1 line in 1 file. As the first of a new domain: 8 new files, and 3 lines in 2 files, because a new domain is a crate; its generated file joins the page's maps by itself. As the first of the first composition: 7 new files, and 2 lines in 1 file. An act: 2 new files, and 1 line in 1 file. A change under a repository's turn: 2 new files, and 4 lines in 4 files: its crate's modules and its `commands.rs`, the root's handler list, and the list of commands that otherwise only shrinks. A checked save: 2 new files, and 0 lines in 0 files. An agent tool: 1 name in a playbook. A vault tool for outside agents: 2 new files and 2 lines. An agent program: 2 new files and 1 line. A model provider: 1 variant with its row and 2 golden files. A playbook: 1 Markdown file. A screen: about 11 files, all written by its scaffold. The scaffold's dry run must list exactly these (test T15). Policy files a one-way change needs are outside the count | S04, then each first addition |
| **Q26** | a lane | at most one read in flight; a due read that finds its lane busy is skipped and counted | S05c |
| **Q27** | a stream to the page | at most 256 KiB not yet acknowledged per attachment; then it stops (core spec budget 5, widened from terminals to every stream). An item over the cap is sent as a marker (its id, kind and size), and the page reads its body by a fetch, in parts. After a stop the stream resumes from the last acknowledged position while the owner still holds it, and from a snapshot only when it does not. A window holds at most 32 streams open | S15 |
| **Q28** | notes of unrecorded stops held in memory while the log cannot be written | at most 64 (record D7). *Proposed*: the inbox size, so one burst fits | the first stop that is an act (S16, S17) |
| **Q29** | the checkpoint the engine leaves in a keeper | at most 4 KiB, which the keeper cannot read. *Proposed; only with a keeper*: it holds ids and a revision, never content | S20 |
| **Q30** | keepers | one per hosted agent. An idle keeper's resident memory at most 4 MiB (*proposed*, from M10's figure for a program of the same size); a holding keeper adds what it holds, at most Q18 or one line of at most N21. So at most 160 MiB idle at Q16. Measured in S20 with a scripted agent that sends one N21 line while the app is stopped | S20 |
| **Q31** | a keeper whose agent has ended | waits at most 1 hour of awake time for the app to collect the result, then exits (*proposed*) | S20 |
| **Q32** | the door's claims | a press waits for its claims at most 30 s, first come first served, and is then refused with `act-busy`; its offer stands. Not the ten minutes of an offer, because a change made long after its press surprises whoever pressed; a commit's hooks can take 30 s. Wrong if people wait over 2 s with nothing on screen: then the page says what it waits for | S10, S36 |
| **Q33** | how a sleep is noticed | the continuous clock ran more than 5 s ahead of the awake clock within one round of the clock port's grid. *Proposed*: larger than any pause of a loaded machine within one round, smaller than any real sleep; to be measured on the test clock and in the walk on a real sleep | the resolver, which S09 did not need |
| **Q34** | when a source counts as speaking | its last good read is younger than twice its pace (Q7), on the awake clock, and it is in no gap | the resolver, which S09 did not need |
| **Q35** | bytes the architecture adds to the instructions every agent always loads | 0 (M11 leaves 3) | S04 |
| **Q36** | what an agent is handed | an operation's one-line summary: at most 160 bytes. One operation's whole definition: at most 4 KiB (*proposed*; N26). All definitions under one mandate: at most 48 KiB, today's figure for the API runner (N26) | S04, S17a |
| **Q37** | generated files one operation's change rewrites | its own domain's one, `src/shared/contract/<domain>.ts`; the first operation of a new domain also changes `Cargo.lock` and the crate register `docs/.generated/crates-and-routes.md` | S04 |
| **Q38** | withdrawn: "adding an operation rebuilds only its own domain crate and the programs that link it" is what invariant I13 makes true by construction, so a budget would count what a dependency check already refuses | | |
| **Q39** | when a sign of work is recent, when a row reads "no new sign", when it is quiet | not this package's: `docs/specs/2026-12-21-running-tab.md`, "Working right now" (60 s, 10 min, and 2 min for a step whose programs are gone). The resolver takes them as one committed table that cites that spec | the resolver, which S09 did not need |
| **Q40** | rest of a lane after a miss (a late, failed or panicked read) | 2 s, then doubled each time, up to one minute, on the awake clock; it never gives up (*proposed*) | S05c |
| **Q41** | a line or a tail parsed off the async tasks | larger than 256 KiB (*proposed*; the same size as one tail read, N16) | S05c, S15 |
| **Q42** | resumes of one interrupted attempt | at most 3, counted by the counter beside the allowance, never by the ledger's fold; then the attempt counts as failed (*proposed*) | S22 |
| **Q43** | app processes that may write one act log | 1, held by an exclusive lock on `acts.lock` beside it; another process refuses every act | S10 |
| **Q44** | a query's answer, from an owner's present | no wait on any source; at most 5 ms at the 99th percentile on the fixture. *Proposed*: a query is a memory read, and anything slower is a fetch in disguise (test T8) | S08, refused for now |
| **Q45** | a verify or settle fresh read | the deadline of the target's source: a Git read Q5; a process-key probe 1 s; a vault file's version 2 s. *Proposed*: one system call or one program each, so a dead mount is answered `deadline-passed` rather than waited on | S10 |
| **Q46** | an act's settle bound | every act names one Q id for it: ending a program Q22; removing a worktree Q5; answering a request, until the agent's next line and at most 10 s (*proposed*) | S10, S16 |
| **Q47** | `turn_cancel` | the protocol's cancel is sent and the turn has 5 s to end, today's `TURN_STOP_GRACE_MS`; then the process is ended by key and the conversation opens again from the agent's own session (R-PROC-4). `Unsettled(TimedOut)` is left for an end nobody could observe | S16, S17 |
| **Q48** | a keeper's proof and greeting | 2 s from connect. *Proposed*: a local socket and one keyed hash | S20 |
| **Q49** | the turn socket's peer check and greeting | 1 s. *Proposed*: two system calls (M5) | S17a |
| **Q50** | a session-file or vault read on the blocking pool | 5 s, then `deadline-passed` to a fetch or a miss in a lane; the pool's slot stays held until the read returns ([concurrency.md](concurrency.md), section 2.3). *Proposed*: the size cap (N16) bounds bytes, not time | S05c |
| **Q51** | a due-time sleep of standing work | at most 60 s of awake time; then the clock port reads the wall clock again, so a missed start is seen within this after a wake. *Proposed*: one clock read a minute costs nothing | S22 |
| **Q52** | flushed writes per reserved step of a run | 3: the reservation, the act log's "will do", the ledger's "started" ([detail/crash-table.md](detail/crash-table.md), section 2), plus the keychain write of Q54 | S22 |
| **Q53** | a derived folder of another format number | removed when no build has opened it for 30 days. *Proposed*: long enough for a person who tries a beta for a month, short enough that a model or an index is not kept twice for long | S25 |
| **Q54** | the keychain write that raises a counters file's generation, once per reserved step | under 50 ms at the median. *Proposed*, not measured: a run's step takes seconds to minutes, so this is under 5 % of the shortest; S22's suite measures it on each system and the number is replaced by the reading | S22 |
| **Q55** | an automatic Allow | one `request_answer` act, so one fully flushed line, about 4 ms (M14), for each request that is allowed today with no card (`src/features/acp-session/model/permissions/permission-answer.ts:51-73`: Atlas's reads, and read or search tools inside the vault or a fix worktree). Paid on the conversation's task, never the page's; a turn of 100 such reads adds about 0.4 s. *Proposed*: the price of answering "what did Atlas allow without me?" from one log | S16 |
| **Q56** | a revocation reaching a holder that cannot be narrowed | 1 s: a process holding a removed secret, or a keeper not answering by then whose agent holds one, is ended; any other unreachable keeper is narrowed at reattach. A turn or a run is narrowed by writing the cell beside its inbox, which does not wait, so it is never ended by this limit. *Proposed*: the cell write and the stored mandate's line (R-TURN-12) take milliseconds | S16 |
| **Q57** | the table of processes | a listing that takes 2 s counts as a miss; a table is told for 10 s and dropped 10 s after the last ask. *Proposed*: a listing takes 2.4 ms (M1), so one that takes 2 s hangs; ten seconds is how long a hidden page keeps names | S05c |
| **Q58** | the reading of load | shared for 4 s, under the page's 5 s, so each of its asks gets a new one; a reading that takes 4 s, its table's 2 s included, is late, which is under the fetch's 5 s; a rate needs a reading at most 15 s before. Kept as long as a table (Q57). *Proposed*: the three numbers but the second are those the sampler had | S05d |
| **Q25** | turn tools offered under one mandate | at most 24, chosen by the mandate, never the whole catalogue (today's largest set is 24; the API runner is given 16) | S17a |

## 4. Counts that may only fall

Each starts in the slice that first lowers it. A count nobody has moved is not a gate, and one that is no
gate yet is a plan. Those that are one compare a committed list of names with the code. What the lists hold
now is not repeated here; the numbers are those at the start. `commands` and `area_edges` take no new
line (`pnpm architecture:check`, against the merge base), but for a command that takes a repository's turn.

| Id | Count | At the start | Target | First lowered by |
|---|---|---|---|---|
| **R1** | command names answered by the old handler list instead of the catalogue | 291 on 2026-12-24, without the shell commands, which stand on a list of their own (`shell_commands`) and stay in `app_shell/` | the names a slice moves reach 0. The rest, plain reads and settings no slice moves, get generated types where they stand and are listed by name with a reason once S36 and S37 are built; the shell commands are outside the count | S04 |
| **R2** | types declared by hand for what crosses between the app and the page | 400 (N4) | 0 | S04 |
| **R3** | withdrawn with S08, whose lease renewal was to be the one timer left | | | |
| **R4** | files that run a process listing, `git status` or a session-file read outside their fact owner | 21 modules on 2026-12-24 | 0 | S05b |
| **R5** | withdrawn: a change with no way back passes the door by its types (I5, I6), and any other change of a repository takes a turn (I2) | | | |
| **R6** | page files that decide a permission | 11 under `permissions/`, plus `round-scope.ts`, `judge-page-write.ts` (core spec 9.3) | 0 | S16 |
| **R7** | withdrawn: S09 landed without the resolver that was to make one place of the three | | | |
| **R8** | static locks, thread starts and queues without a bound in the app crate, by name in `src-tauri/shrinking-lists.toml` | 72; 36; 11 on 2026-12-24, in shipped code (N10 counted tests too). The first count said 52 and missed 19 statics whose own struct holds the lock; the twentieth came with `main`. `in_place` left this count: only a command calls it, and R1 refuses a new one | each falls; a new one needs its line in the list, which a reviewer sees | S05c |
| **R9** | withdrawn: a count of files over 800 lines asks for a split by length, which `architecture.md` forbids; whether a long file is one job is a reading (R-SIZE-1) | | | |
| **R10** | withdrawn: the app's own logs of acts became one, that of the door; `llm-audit.jsonl` and `activity.jsonl` are public vault contracts and stay | | | |
| **R11** | the app crate's module graph: its top-level modules outside the shell, the transports, the compositions and the features; the edges between its modules | 45 modules; 221 edges, 196 of them left by S31 | reached on 2026-12-26: 0 and 0, so the two lists are gone and one edge fails at once; a module outside the named places fails by T20 | S04 |
| **R12** | lists of agent programs outside `agent-programs` | about 29 (N23) | 0 | S17 |
| **R13** | lists of model providers outside `model-providers` | 12 (N24) | 0 | S23 |
| **R14** | places that state a tool's kind | 5 (N25) | 1, its line in `tools.json` | S23 |
| **R15** | withdrawn: a count alone holds nothing, and the generated types refuse a wrong typed fake | | | |
| **R16** | withdrawn: merged into R11, which counts the same modules in the same file | | | |
| **R17** | the edges between the area crates, those still to leave the app included, in `area_edges` of the same file | 35 on 2026-12-25, one of them between crates that stand | no target: what is left keeps the areas side by side. An edge that is not listed fails; so does a listed one that two standing crates no longer have, and a test that takes a crate which stands on its own | S40 |

**Why one ratchet for the app crate, and no rebuild budget.** *Problem:* the review asked whether
two counts each solve an Atlas problem the other does not. *Alternatives:* keep R11, R16 and Q38;
merge R16 into R11 and drop Q38 (chosen); keep only R16.

| Alternative | Failure | Cost | Migration | Test | Speed |
|---|---|---|---|---|---|
| **A. Keep all three** | 0 | − two committed lists of the same modules, one budget that re-measures I13 | 0 | − three checks over one graph | − a moved module edits two lists |
| **B. R11 over the whole module graph; Q38 withdrawn** (chosen) | 0: a new module outside the named places still fails at once | + one file, one test | + | + | + a moved module removes its own lines from one file |
| **C. R16 only** | − a new edge inside the app crate is no longer seen | + | + | 0 | 0 |

*Evidence:* R16's modules are the nodes of the graph whose edges R11 already lists (N18), so one
committed file holds both, with the four modules that have no edge listed as nodes; in a model of
the crate graph one added operation rebuilt only its domain's crate and the app, while I13's check
passed. A word added to `atlas-contract` rebuilds every crate: that is a change of the contract,
which is rare and reviewed as one-way, not the addition of an operation; I13 is held by `family_boundary.rs` today, so a service crate that
depended on another would fail before any build was counted. *Would make us switch:* a change that
rebuilds a service crate it does not touch while I13's check passes; then Q38 returns as a count
from the build's own list.

## 5. The fleet fixture

One scripted world, built by the stand-in agent and a counting source for each kind of read. It
holds no real agent, no network and no timing: tests own the clock.

| Part | Size | Why this size |
|---|---|---|
| agents | 40, each with 5 subagents; 12 conversations, 28 outside agents | the person's own limit (core spec 7.3); 5 is the median at work here (Running spec) |
| worktrees | 50, in 2 repositories | core spec budget 12; two repositories catches every cache keyed wrongly |
| processes | 1,000 | M1 |
| one session file | 100 MB | Q15 |
| one Git read that never returns | 1 | Q5 |
| one agent that ends without a word, one that hangs, one whose process id is reused | 1 each | invariants I4 and I5 |
| a catalogue | every real operation and 300 scripted ones | the lookup, the authority table and the generated files must not grow worse than linearly; 300 is about today's command count (N1) |
| agent programs and model providers | every real adapter and row, each run through its one suite | a new member is tested by adding it (T11, T12) |

**Rules of the fleet gate.**

1. It compares the candidate with the last release on the same fixture, by counts: source reads per
   beat, Git processes, signals per change, page calls per minute, bytes per fact sheet.
2. A run whose workload did not happen is *incomplete*, and incomplete is a failure, never a pass
   (SOURCE runtime S28). Otherwise a gate that started no agents would show green on a fleet it
   never ran.
3. Each added agent may add at most a fixed number of bytes to the app process, counted by a counting
   allocator in the test. No slice sets the number while S08 is refused (*proposed*).

## 6. Gates by kind

| Kind | Examples | Where it runs |
|---|---|---|
| does not compile | a caller built outside a transport; an effect without its proof (invariants I3, I5, I6) | `cargo test`, compile-fail cases |
| lint | a service crate that spawns a thread, opens an unbounded channel, waits on a program with no deadline (I10) or reads the time outside the clock port (I17) | `cargo clippy` with the service lint file |
| architecture test | who depends on whom; every act has a row in the authority table (S17a); every app-data file is on the inventory | `family_boundary.rs` and its kin |
| generated, then compared | the catalogue, the TypeScript types, the tool schemas | the generator test |
| names on a list | section 4 | `source-rules` and contract tests |
| count on a fixture | section 3 | unit tests, and the fleet gate once it is built |
| once, by hand | Q23; page memory; a signed build's keeper surviving an update | the slice's walk |

Every architecture test fails with a message that names the fix, in the form
"*what is wrong*: *what to do instead*", as `family_boundary.rs:1045-1052` already does. The
tests that hold the catalogue (T1 to T16, and T21 for acts) are listed in
[ai-extension.md](ai-extension.md), section 6. Six more hold the layout of [layers.md](layers.md):

| # | Test | Fails when | Its message says |
|---|---|---|---|
| **T17** | a transport calls only the dispatcher | a file under `transports/` names a domain crate or another module of the app | "a transport calls `dispatch`: put the logic in an operation" |
| **T18** | a composition has no window, and a feature stands alone | a file under `compositions/` names `tauri`, or one under `features/` names another feature, or a module or crate of Atlas that is not on `MAY_USE` | "pass what you need in as a port"; "move what both need down"; "what changes something is an act" |
| **T19** | a service crate is closed | a service crate has a public item its `lib.rs` does not export by name | "make it private, or export it from lib.rs" |
| **T20** | a new domain is a crate | a shipped top-level module of the app crate is not one of the named places | "a new domain starts as a crate: `pnpm operation:new --domain=<new>`" |
| **T23** | withdrawn: no module of the app crate names another (R11), so none can reach itself | | |
| **T24** | what stands behind a front door is asked through it | a file of the app crate other than `lib.rs`, a test too, names a crate with `kind = "area"`, or the `commands`, `launch`, `operations` or `reads` of anything a `use` line of `lib.rs` lends of one; any file, `lib.rs` too, takes what is lent under another name or whole; a file outside `model-calls` names `reqwest` for anything but `reqwest::header`, the updater's check of its client apart; a crate takes more of `model-calls` than its line of `TAKEN_BY_CRATES` names, or of `granted-vault` what is there for the root | "`<file>` names `git_review`: the root of the app alone names a crate cut from it: ask through what a `use` line of `src/lib.rs` lends, or have the root pass it in" |
| **T25** | a crate the app links is used | no file under `src-tauri/src/` names a dependency of `src-tauri/Cargo.toml`, as when a feature left | "take it out of `src-tauri/Cargo.toml`, then run `pnpm notice:build`" |
| **T26** | an area crate is cut before it grows on | a change adds a Rust file to a crate with `kind = "area"` that has more than 30,000 lines with its tests; a file under a new name and any edit pass | "`git-review` has 30,412 lines with its tests, over 30000, and takes no new file: `<file>`. Cut a part out of it (`cut_from`), or put the file in the crate below that keeps its kind" |

One more holds the files of [detail/persistence.md](detail/persistence.md), section 2.1:

| # | Test | Fails when | Its message says |
|---|---|---|---|
| **T22** | a file meets another build | for a line of `app-files.toml`, a committed file of format number +1 read by this build is rewritten or deleted (record), its folder is touched (derived), or its lines are dropped without a count (log) | "[T22] `<path>` is a <kind>: a newer file is kept as it is; see persistence.md 2.1" |

Each new gate is proven as `/gate-probe` requires: one planted case that must fail, one that must
pass, and a check that the inventory it reads is not empty.

**The deletion test.** Three checks together prove an operation is removed in one place.

1. *Nothing names an operation except through its type* (T2). So every user stops compiling when
   the file is gone, and the compiler lists them.
2. *Nothing generated depends on the others.* For every operation, the catalogue is generated
   without it; the output must equal the full output minus that operation's own entries, byte for
   byte. A pinned count or an index fails it, which today's tool server would (N25).
3. *Nothing outside the build still asks for it.* T7 names an authority row with no act, T10 an
   exception marker nothing acts under, T14 a shipped playbook that lists it.

**Deliberately not a gate.** The time to a green check (evidence, once per kind of addition, in its
slice's walk). Lines per file as a hard limit. The number of crates. Test coverage as a
percentage.

## 7. Quality attributes the core spec already decided

Section 19 of the core spec (reliability, integrity of files, start-up, size, accessibility,
localization, observability without telemetry, portability, upgrade of files on disk) stays as
written and moves here unchanged when the package lands. This package changes three of its rows:

| Attribute | Change |
|---|---|
| Reliability: a page reload | a conversation survives it, from S16 (today it is lost) |
| Reliability: an update, a crash | an attempt of a run resumes from files, from S22; hosted agents themselves survive both, from S21 (core spec: after two betas, terminals only) |
| Energy | reads follow leases, if S08 is opened again; the bot adds a second kind of lease holder, by record D3 |

## 8. The detail files' own numbers

Each detail file names the counts and limits only it uses with a prefix of its own (`er-` errors, `pj-` the page joint, `ps-` persistence, `ct-` the crash table, `lc-` lifecycle, `ob-` observability, `vc-` validation and settings, `ts-` testing, `cv-` conventions). They are kept here so that every number of the package has one home. A count was taken once, on 2026-12-21, unless its row says otherwise. Of the counts only those whose kind names a check are held by one; for the rest a target is what a slice aims at, and nothing fails when the count rises.

### 8.1 [detail/errors.md](detail/errors.md)

| Provisional id | What | Value counted or proposed | Kind |
|---|---|---|---|
| er-1 | `Result<_, String>` signatures in the app crate | 507 (lower bound) | count, to 0; R-ERR-5 holds the failure of an operation |
| er-2 | `.expect(` outside tests: app crate, tool server, other crates | 27, 11, 83 | count; whether an `expect` is right is a reading |
| er-3 | `let _ =` outside tests in the app crate | 199 | count, to 0 |
| er-4 | string literals returned as an error that are English sentences | 110 | count, to 0 |
| er-5 | repeats of a `not-now` query or fetch by the page's link helper | at most 3 (*proposed*) | budget |
| er-6 | `afterMs` when no detail gives a number | 1,000 ms (*proposed*) | budget |
| er-7 | outside text | at most 512 bytes, one line (*proposed*) | budget |
| er-8 | a `Label` | at most 120 characters (*proposed*) | budget |
| er-9 | signatures in the page's table that guesses a code from OS text | 4 lists (`failure-code.ts:50-72`) | count, to 0 |
| er-10 | places that catch a panic in a service crate | 4 named edges | count held by an architecture test |

### 8.2 [detail/page-joint.md](detail/page-joint.md)

Their home is [quality-and-budgets.md](quality-and-budgets.md), section 8.

| Id | Kind | What | Counted | Target | Counted by |
|---|---|---|---|---|---|
| pj-1 | count | page files, tests excluded, that name a helper turning a failure into text: `codedFailure` 40, `failureCodeOf` 33, `useFailureSentence` 24, `useNativeErrorLookup` 10, `parseNativeError` 8, `toErrorMessage` 5, `nativeErrorMessage` 5 | as listed | one road: `useFailureSentence` and `FailureLine` | `grep -rl` under `src` |
| pj-2 | count | sentences in the `failures` catalogue | 122 (VERIFIED at `abd83933b4`) | one per failure code | keys of `messages/en.json` |
| pj-3 | count | lines typed `number \| null` in `tauri-work-status.ts` (357 lines) | 23 | the file is gone | `grep -c` |
| pj-4 | count | page files that read the window's visibility | 27 | 1 | `grep -rl` for `visibilitychange`, `document.visibilityState` |
| pj-5 | count; T2 holds a new one | `invoke` call sites outside the client | 270 in 69 files (N5) | shell bridges only | N5's count |
| pj-6 | count | page modules that compute a fact from facts | 9 files in `signals/` | 0 | file count |
| pj-7 | budget | give-up bound: a held fact with no answered ask | 10 s for search (`SEARCH_GIVE_UP_MS`) | 10 s for every fact | the client's test |
| pj-8 | budget | repeats of one call by the client on `not-now` | none | at most 5, and never past pj-7 (*proposed*) | the client's test |
| pj-9 | budget | hand-written lines of the client, tests excluded | 0 | at most 800 (*proposed*) | line count in the slice |
| pj-10 | budget | naming bound: `unconfirmed` or first ask before the screen says so | 400 ms for search (`SEARCH_WAIT_NAMED_AFTER_MS`) | 400 ms for every fact | the client's test |

**What the page joint needs from the package's files.** The first and the third wait with S08, the second
with S16:

| Of | What | Why |
|---|---|---|
| [acts.md](acts.md), section 4 | a done act's receipt carries the `(topic, revision)` pairs at which its owner showed the effect | R-PAGE-18 |
| [facts.md](facts.md) | a query `pending_for_window`: the receipts not yet read and the cards open for this window | R-PAGE-20 |
| [events.md](events.md), section 6 | the signal stream's first frame carries a stream id | R-PAGE-13 |
| [ai-extension.md](ai-extension.md), section 3 | the generated file list gains `reply.ts` | R-PAGE-2 |

**Not proven, and withdrawn with S08.** That a selector lint can catch every read of a `Known` (R-PAGE-9): ASSUMED until
the first fact sheet moves; plan B is an opaque branded type whose only reader is `whenKnown`.
That `ts-rs` writes rule-conforming unions for every wire type without an override: held by the tests
of `#[wire(…)]` in `atlas-contract`. That a header reaches a command that falls through
to the old handler list: part of the probe of assumption A2.

### 8.3 [detail/persistence.md](detail/persistence.md)

| Provisional id | What | Value today or proposed | Kind |
|---|---|---|---|
| ps-1 | plain `fs::write(` outside tests: app crate, other crates | 8, 12 (lower bounds) | count; the family lint file holds every crate but the app at 0 (R-PERS-2) |
| ps-2 | `from_utf8_lossy` outside tests: app crate, other crates | 28, 60 (lower bounds) | count |
| ps-3 | one appended line | at most 4 KiB (*proposed*) | budget |
| ps-4 | wait for an append lock | at most 2 s (*proposed*) | budget |
| ps-5 | cost of one act's "will do" line with a full flush | 4.0 ms median, 7.1 ms at the 95th percentile, measured here; budget 15 ms at the 95th percentile (*proposed*) | measured, budget |
| ps-6 | cost of an append with no flush | 0.003 ms at the median, measured here | measured |
| ps-7 | scratch files made by hand under the system's temporary folder | 4 sites | count, to 0 |

### 8.4 [detail/crash-table.md](detail/crash-table.md)

| Provisional id | What | Value | Kind |
|---|---|---|---|
| ct-1 | one flushed write with Rust's `sync_all` on this Mac | 4.1 ms median, 7.9 ms at the 95th percentile, 14.8 ms at most (200 appends); `sync_data` the same | measured |
| ct-2 | unacknowledged receipts a run may hold | Q20's width plus one | bound |
| ct-3 | T21's new assertion | after a crash at each step the same id is asked about; the effect port reads at most one | test |
| ct-4 | I15's new case | a ledger with its failed-attempt lines removed still refuses the attempt past Q20 | test |

### 8.5 [detail/lifecycle.md](detail/lifecycle.md)

| Provisional id | What | Value today or proposed | Kind |
|---|---|---|---|
| lc-1 | `Command::new` outside the process port: app crate, other crates | 30, 3 (lower bounds; N11 counts 50 with tests) | count, to 0 |
| lc-2 | time for Atlas's helper programs to be gone at shutdown | 1 s (*proposed*) | budget |
| lc-3 | wait between TERM and KILL for Atlas's own program with an effect | 2 s (*proposed*, equal to Q22) | budget |
| lc-4 | Windows: a job object per started program in place of `taskkill /T /F` | built (`src-tauri/crates/machine-calls/src/job.rs`) | S27 |
| lc-5 | unbounded `.output()`, `.status()` and `wait_with_output()` in the app crate | 0 since 2026-12-23 (13 before, a lower bound) | lint: `src-tauri/clippy.toml` |
| lc-6 | the hosted agent's end: code waits 1 s then kills; the core spec and Q22 say 2 s and no automatic KILL | the code changes to the spec | built for `agent_end`; quit and the page's own client keep 1 s |

### 8.6 [detail/observability.md](detail/observability.md)

| Provisional id | What | Value today or proposed | Kind |
|---|---|---|---|
| ob-1 | the app log's size per file | 5 MiB (today, `lib.rs:111`) | budget |
| ob-2 | old app log files kept | 3 (*proposed*; today 1) | budget |
| ob-3 | the window in which a repeated log line is counted | 10 s (*proposed*) | budget |
| ob-4 | free-text log calls in the app crate | 79 (15 error, 37 warn, 26 info, 1 debug) | count, to 0 |
| ob-5 | lines an idle app writes in 60 s | 0 | budget, test |
| ob-6 | a keeper's counts file | 4 KiB, replaced (*proposed*) | budget |

### 8.7 [detail/validation-and-config.md](detail/validation-and-config.md)

Provisional ids; the integrator assigns final ones.

| Id | What | Value | Source |
|---|---|---|---|
| vc-1 | one page call's input | 1 MiB unless the operation names its own | *proposed*; none today |
| vc-2 | one turn-socket line | 8 MiB | today's RPC readers, `vault-agent/src/vault_agent_tools.rs:50` |
| vc-3 | one keeper frame | the agent line's ceiling plus a header | *proposed*; only with a keeper |
| vc-4 | a `Name` | 200 characters | today, two places |
| vc-5 | a search text | 4,096 bytes | today |
| vc-6 | a `RelativePath` | 1,024 bytes | today's lower value |
| vc-7 | untagged wire enums | 31 then; a new one is refused, and the old stand on `spelled_before_the_rules` of `shrinking-lists.toml` | MEASURED |
| vc-8 | `skip_serializing_if` on a wire field | 300 then; a new one is refused, and the old stand on `spelled_before_the_rules` of `shrinking-lists.toml` | MEASURED |
| vc-9 | hand overrides of a generated type | 28 then; a new one is refused, and the old stand on `spelled_before_the_rules` of `shrinking-lists.toml` | MEASURED |
| vc-10 | `flatten` in a wire type | 50 then; a new one is refused, and the old stand on `spelled_before_the_rules` of `shrinking-lists.toml` | MEASURED |
| vc-11 | inputs clamped or cut short | 3 places then; to 0 | VERIFIED |
| vc-12 | page keys not on the list | about 29 of 55 then; to 0 | MEASURED |

**Not settled here.** Whether `Text<N>` is a const-generic type or one newtype per limit is a
choice for the slice that writes `atlas-contract`: the generator must be able to read the limit,
and that was not tried.

### 8.8 [detail/testing.md](detail/testing.md)

Provisional ids; the integrator assigns final ones.

| Id | What | Value | Source |
|---|---|---|---|
| ts-1 | sleeps in Rust tests | 68 in 42 files then | MEASURED |
| ts-2 | places in Rust tests that start a real program | 167 in 89 files then (81 run `git`) | MEASURED |
| ts-3 | fakes of a port not named `Scripted…` | counted when the first port lands; no new one | not yet counted: today's traits are not yet ports |
| ts-4 | switches that rewrite a golden | 21 then; to 1, and the rest stand on `golden_switches` | MEASURED |
| ts-5 | compile-fail cases | 0 then; now the doc-tests of `wrong_shapes.rs`, `wrong_additions.rs` and `wrong_acts.rs` in `atlas-contract` and of `machine-calls` | MEASURED |
| ts-6 | page test files that fake Rust by hand | 71 unit files and 30 browser files then; N27 holds the same | MEASURED |
| ts-7 | joints with no suite | 3 named by the review; to 0 | the review of this package |

**Settled since.** No library runs compile-fail cases: each is a `compile_fail` doc-test, which Cargo runs.

### 8.9 [detail/conventions.md](detail/conventions.md)

Provisional ids; the integrator assigns final ones in `quality-and-budgets.md`.

| Id | What | Value | Source |
|---|---|---|---|
| cv-1 | `mod.rs` files | 65 then; a new one is refused, and the old stand on `mod_files` of `shrinking-lists.toml` | MEASURED |
| cv-3 | `#[allow]` attributes | 86 then (11 in the app crate, 75 in the crates), 16 with a reason; a new one is refused, and the old stand on `lint_opt_outs` of `shrinking-lists.toml` | MEASURED |
| cv-4 | migration switches at once | at most 3 | *proposed* |
| cv-5 | event names sent to the page | 7 then; a new one is refused, and the old stand on `named_events` of `shrinking-lists.toml` (N20 holds the same count) | MEASURED |
| cv-6 | files named for a kind; types named for a pattern; tests named `test_` | 1; 1; 1 then; `kind_names` lists what is left, the others are 0 | MEASURED |
| cv-7 | Cargo features | 6 in 5 crates, all for tests or generators; the list is closed | MEASURED |
