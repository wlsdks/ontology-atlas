---
title: "Worked examples: three paths from today's code to the target"
doc_type: architecture
status: current
area: architecture
date: 2026-12-22
---

# Worked examples: three paths from today's code to the target

**In one minute.** Three ordinary paths are walked twice: as the code ran them before the
first slice, and as the target runs them. Each step of the target names the rule that holds it, by its id in
[detail/rulebook.md](detail/rulebook.md), so a reader can check that the rules are enough to build
the path and that no step needs a rule the rulebook lacks. The three are a read the person waits
for (Running's agent list), an answer the person gives (an agent asks permission), and a write an
outside program makes (the tool server changes a note). The steps before are VERIFIED at `4584c9ce63`
(`main` with the deps-and-idioms branch merged, the base of [migration.md](migration.md)). Words:
[glossary.md](glossary.md).

**What runs today** is between the two: the reads are fetches and the lanes for processes and load exist, a
reload ends an agent that waits for an answer (S02) but the card is still the page's (S16, S17), and the page
parses the vault's notes nowhere (S28). A step that names a rule withdrawn with S07 or S08 is the plan for the
day that slice is reopened.

---

## 1. Running asks for the agents of a repository

### At the base, 2026-12-21

1. The Running screen mounts the hook with the person's switches
   (`src/views/work-status/ui/WorkStatusPage.tsx:129-135`).
2. The hook asks every 2 s while the window is visible (`src/shared/lib/work-status/use-agent-sessions.ts:13,85-112`)
   through a hand-typed bridge (`tauri-work-status.ts:270-273`).
3. The command checks the grant, lists processes and reads the session list in the same call
   (`src-tauri/src/work_status/mod.rs:126-148`). A read already running answers `None`
   (`agent_sessions.rs:156-163`), and the list is re-read at most every 10 s by its own pace
   (`agent_sessions/pace.rs:8-41`).
4. Rust joins sessions to worktrees and sends rows only when a serial differs
   (`agent_sessions.rs:267-298`).
5. **The page decides the status shown**: asks, waiting, failed, replied, quiet by age, working
   (`src/shared/lib/work-status/signals/running-board.ts:509-543,617-636`), counting "quiet" on its
   own clock.
6. On Windows the process reader returns an empty list, which the page draws as no agents
   (`work_status/agent_processes.rs:541-545`).

Three things are wrong with it, each a rule of the target: the page decides a fact (the status),
a timer asks whether or not anything changed, and "could not read" looks like "nothing there".

### Target

| # | Step | Held by |
|---|---|---|
| 1 | The screen holds the question `agent_sessions { repository }` through `useFact`, one copy per question, and asks on mount | R-PAGE-12, R-PAGE-1 |
| 2 | The page transport runs the six checks and sends it to the dispatcher with the caller the transport minted | R-VAL-1, I3 |
| 3 | `agent_sessions` is a query of `agent-facts`: it answers at once from the owner's present, with the revisions it was built from, and never waits | T8, R-PROC-1, Q44 |
| 4 | Behind the owner, the process lane makes one full read per round for both owners that use it, only while the screen's lease lives | R-FACT-1, I9 |
| 5 | The session-list lane runs the agent program's own listing with its deadline; a list that fails or times out is "no list", never an empty one | R-FACT-3, R-EVT-2, Q50 |
| 6 | The resolver in `agent-status` turns the observations into life, waiting, doing and the headline, by the tables of [state-and-recovery.md](state-and-recovery.md) 5; ages are on the awake clock | I16, I17, R-EVT-4 |
| 7 | When the status changes, the owner raises the revision of `Agents{repository}` in the same step; the hub fills one slot for the page | R-EVT-7, R-EVT-8, I7 |
| 8 | The page sees the frame, asks once, and drops any reply older than what it shows | R-PAGE-13, R-FACT-9 |
| 9 | The screen draws the closed headline in the person's language; an unknown value is drawn with its reason, never as zero | R-PAGE-9, R-PAGE-11, R-ERR-12 |
| 10 | On Windows the owner answers `Unknown(NoSource)`, and Running says once that it does not read running programs there | R-STATE-6 |

**What leaves the code.** The 2 s timer, `readSerial` and the status rules of `running-board.ts` (S08), and
the empty-list fallback (S26, done). **Slices.** S04 declared the read as a fetch, S05 made the process lane,
S09 keeps the last word of each source, S26 gave Windows its answer. Steps 1, 3 and 6 to 9 wait with S08,
which is refused until a number reopens it.

---

## 2. An agent asks permission for a tool call

### At the base, 2026-12-21

1. Rust reads the agent's output line by line and passes each line to the page unread
   (`src-tauri/src/acp/session.rs:467-472,595-617`).
2. The page parses the protocol and routes the permission request
   (`src/features/acp-session/model/acp-client.ts:233-252,285-299`).
3. **The page decides**, in this order: a verdict asked from Rust for a path or a shell command
   (`acp/session/permission_verdict.rs:4-40`; an error there falls back to asking), an automatic
   allow for reads inside the vault (`permissions/permission-answer.ts:51-73`), then five more
   deciders and a standing approval that needs undo to be ready
   (`permissions/ask-permission.ts:157-303`), else a card.
4. The person's answer is checked against the request's options
   (`permission-answer.ts:80-87`) and written back as a raw line through `acp_send`
   (`acp/session.rs:798-810`).
5. **A reload loses the card.** The page-load hook does not touch the conversation
   (`src-tauri/src/lib.rs:282-301`); the open request is never answered, and the agent waits.

So permission rules live in 27 page files and one Rust file, and an answer exists only as long as
one window does.

### Target

| # | Step | Held by |
|---|---|---|
| 1 | The protocol runner in `turn-engine` reads the line into the wire types; the conversation actor alone changes the conversation's state | R-TURN-1, S14 |
| 2 | The request names an act the tool call would do. The door's admit step reads that act's cell for the caller kind "agent in a conversation": `Never` is refused at once, before any read and before the judge | R-TURN-6, I14 |
| 3 | For a `Judge` cell, the judge answers from the mandate fixed when the turn began and the facts handed to it (`JudgeFacts`: the target inside the vault, undo ready, the removal budget). It has no I/O | R-TURN-4, R-TURN-5, I8 |
| 4 | A fact the judge needs and cannot know never allows: the answer is `AskPerson` | R-TURN-7 |
| 5 | Allowed: the judge's answer is the act `request_answer`, carrying the `JudgedAllow` proof only the judge's `Allow` makes, through the door's seven steps as in step 7, so an automatic Allow is logged as a press is. Its do step writes the line through `AgentLink`; a write past its deadline mid-line is `Unsettled`, never "failed" | I2, I6, R-TURN-3, R-EVT-9 |
| 6 | Ask the person: the card is a level the conversation owns. Its topic's revision rises; every window draws it from the one offer shape | R-TURN-9, R-PAGE-17, I16 |
| 7 | The person presses Allow once: one act `request_answer` with one request id passes the door's seven steps: admit, offer, verify the request is still open, log, do (write the line), settle (the agent's next line, Q46), record | R-PAGE-16, I2, I6, I5 |
| 8 | A second window's answer gets `already-so`; no mandate can choose a lasting allow for the person | R-TURN-9, R-TURN-8 |
| 9 | After a reload the page asks what is pending and draws the same card; it stores no request id | R-PAGE-20 |
| 10 | The result is drawn from the conversation's fact, not from the button | R-PAGE-18 |

**What leaves the code.** The page's protocol client and its permission rules
(`src/features/acp-session/model/`, S18; R6 to 0); `acp_send(line)` (S17). The rules of
`permission_verdict.rs` become rows of the judge's table tests (S16). **Slices.** S10 (the door),
S14 (wire types), S15 and S16 (the engine and the judge), S17 (agent acts), S18 (deletion).

---

## 3. An outside agent changes a note through the tool server

### At the base, 2026-12-21

1. The tool server dispatches `patch_concept` and refuses a retired tool or a read-only session
   before reading arguments (`src-tauri/crates/mcp-server/src/dispatch.rs:173-182,212-236`).
2. A permit is taken: a missing guard is refused, the person is asked before the write, and the
   session's write lock is taken (`write_checkpoint.rs:142-166`).
3. The write checks the version the agent read (`expected_revision`, else the older mtime with a
   digest) (`tools/writes/write_guard.rs:226-268`), and the plan carries the exact text it read
   (`tools/writes/patch_document.rs:168-195`).
4. `apply_all_or_nothing` re-checks text, file identity and time, stages, and replaces only a file
   that still holds the planned text; any failure rolls back
   (`src-tauri/crates/confined-files/src/write_plan.rs:221-248,399-494`).
5. One line is appended to `.ontology-atlas/activity.jsonl` (`audit/activity_log.rs:58-70`).
6. The app's watcher sees the change after its 500 ms debounce and sends the page a batch
   (`src-tauri/crates/granted-vault/src/watch.rs:267-284`), which the page applies
   (`TauriVaultWatchBridge.tsx:32-35`).

This path is already close to the target: steps 2 to 4 are the write contract the rest of Atlas
will meet.

### Target

| # | Step | Held by |
|---|---|---|
| 1 | The tool server stays its own program; it is not behind the app's door, because the app may not be running. Its write contract is kept as it is: consent, the expectation, all or nothing, then one activity line | [layers.md](layers.md) 7, R-PERS-3, R-PERS-2 |
| 2 | A refused write reaches the agent as a readable result naming the field or the changed file, never a protocol error | R-ERR-13, R-VAL-4 |
| 3 | Two writers (the app's act, an editor, this server) race only through the file: the loser gets `changed` (`vault-conflict`) and reads again; nothing is overwritten | R-PERS-3 |
| 4 | On Windows the write is checked on the handle it writes through | [layers.md](layers.md) 8, S27 |
| 5 | `activity.jsonl` is a log with a format: a line from a newer build is kept and counted by any reader | [detail/persistence.md](detail/persistence.md) 2.1, T22 |
| 6 | The app learns of the change by a file notice to the owner of the vault's derived index, which re-reads the file and raises the revision of the vault's topic (today's `vault-changed` becomes that topic, [events.md](events.md) 9) | I1, R-EVT-7 |
| 7 | The signal carries no content; the page asks the index for what it shows | I7, R-PAGE-13, R-PAGE-11 |
| 8 | Inside a hosted conversation the same tool writes in the same way. Atlas turns the program's write consent on (`acp/isolation.rs:208-209`), so before the write the program asks its permission question, which the judge answers on the road of the second example; the write itself stays the tool server's and is recorded in `activity.jsonl`, not the act log | [acts.md](acts.md) 5, R-TURN-6 |

**What leaves the code.** The batch that `vault-changed` carries to the page, when the vault's
domain joins the hub ([events.md](events.md) 9); the page's own parsers of vault files (S28); the page's silent skip of a newer
activity line (S28). **Slices.** S25, S27, S28; the vault's topic follows the hub of S08.

---

## 4. What the walks checked

Every target step above names a row of the rulebook or a section that owns it. Two places needed
text that did not exist before the walks, and it is now written: that I2 and I6 bind the app process
and the tool server keeps its own write contract ([layers.md](layers.md) 7), and that a source with no
implementation on a system answers `Unknown(NoSource)` (R-STATE-6). No step needed a rule the
rulebook did not hold on the day of the walk; those withdrawn since say with which slice.
