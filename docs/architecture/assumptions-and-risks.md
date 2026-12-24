---
title: "Assumptions and risks: what is not proven, and what would prove it"
doc_type: architecture
status: current
area: architecture
date: 2026-12-21
---

# Assumptions and risks: what is not proven, and what would prove it

**In one minute.** Nothing in this package has been built. Every claim about today's code is
VERIFIED at a file and line or MEASURED; every claim about the target is a design. This file holds,
once, everything the design rests on that is not proven: sixteen assumptions, each with the check
that settles it and the slice that runs that check, and the risks we accept on purpose. An
assumption that fails has a named plan B, so no slice is a bet on its own.

Words: [glossary.md](glossary.md). Numbers: [quality-and-budgets.md](quality-and-budgets.md).

## 1. Assumptions

Ordered by how early each is settled. "Settled by" names a check that can fail.

| # | We assume | Why we think so | Settled by | If it is false |
|---|---|---|---|---|
| **A2** | The app's invoke handler can ask the catalogue first and fall through to today's handler list, and a fall-through command answers exactly as today | **shown** on tauri 2.13.1's mock runtime: nine fall-through replies equal the old handler's byte for byte, a planted change fails ([detail/joints.md](detail/joints.md), J1); the handler's bound is `tauri-2.13.1/src/app.rs:1852-1858`. It stays here because only a real webview on each system can show the whole path | S04's first test, before anything moves: three fall-through commands, one with a channel argument, one with a raw-bytes reply, one that is not `async`, answer byte for byte as before | plan B: generated `#[tauri::command]` wrappers that call the dispatcher. Authors still write one operation file; the handler list is generated instead of composed |
| **A7** | The catalogue can be assembled from one list line per operation, without a library that collects items at link time | the list line is plain Rust; link-time collection was not tried on the release targets ([ai-extension.md](ai-extension.md) 2.1) | S04: the generated catalogue equals the hand-counted set of the first family | nothing changes: the list line is the design, and link-time collection was only an alternative |
| **A8** | Working in a small domain crate is faster to check than working in the app crate | the app crate is large and tangled (N22, N18); S04 measured 0.6 s in a new, nearly empty crate and 10 to 11 s in the app crate from one changed line to a green check ([quality-and-budgets.md](quality-and-budgets.md) 1.1) | S05c repeats it for a crate that holds a real domain; both write the time from a one-line change to a green check into their walk, for a domain crate and for the app crate | the layout still holds for its other reasons (closed interfaces, T17 to T20), but "developer speed" loses its main evidence |
| **A4** | The dispatcher's lookup adds no cost a person or a budget can notice | one map lookup, against an idle page's calls today (N17) | the fleet fixture's scripted catalogue ([quality-and-budgets.md](quality-and-budgets.md), section 5) | a perfect hash generated at build time; the interface does not change |
| **A9** | The slice sizes in [migration.md](migration.md) are right within a factor of two | they are estimates from line counts (N7, N8), not from built work | each slice records its real size; after S04 and S05 the remaining estimates are corrected once | the order does not depend on sizes; only the calendar moves |
| **A10** | Every act has an observation that tells "happened" from "did not" | true for the acts named in this package: an exit proof, Git's list, the agent's answer, a file's version | test T21 for every act: three scripted worlds and a crash after each step | an act with no observation cannot be added; the scaffold's stubs fail until it has one |
| **A5** | The agent protocol's published Rust library is not needed, or can be adopted without changing the engine's shape | **settled by S14: not adopted.** `agent-client-protocol-schema` 1.26.1 (Apache-2.0) refuses 11 of the goldens' 114 messages, ten of which the page reads and one it sends, and it switches on `serde_json`'s `preserve_order`, which would reorder every JSON map the app writes ([turn-engine.md](turn-engine.md) 4) | S14's goldens, which the hand-written types read and the library does not | the runner is the one place that changes; the actor, the judge and the adapters do not name the wire |
| **A3** | A peer on the turn socket that is under the conversation's agent in the process tree may be trusted as that agent | the kernel gives the peer's process id (M5); the agent's children share its mandate by design | S17: a peer outside the agent's tree is refused with or without the token; a child of the agent is admitted with the agent's mandate and no more | the token alone admits, and the peer check becomes a second factor that only refuses |
| **A6** | An agent program answers a session load while a turn is running, or refuses it cleanly | today's page client loads only between turns (`acp-client.ts:366-368`) | S20: the keeper suite asks each real adapter in the middle of a scripted turn | history after a restart is loaded when the turn ends, which is what [processes.md](processes.md) 6.5 already shows the person |
| **A1** | A keeper started by one signed build keeps running, and its agent keeps its privacy access, after Atlas is updated to the next signed build | the keeper is a separate program of the person's session; the core spec lists this as its open risk (7.9) | S21's walk on two release-signed betas: update while an agent runs; its turn completes and it can still read a protected folder | the keeper ships only for runs inside one version; an update ends hosted agents as today, and attempts resume from files (S19), which is already correct |
| **A11** | The budgets marked *proposed* are right | each is argued from one measurement, none from the running target | the slice named beside each budget measures it on the fleet fixture and corrects the number once | a number changes in one table; no design depends on a proposed value |
| **A12** | The mechanisms measured on macOS have an equal on Windows and Linux | not looked at. The exit notice (M4) and the peer's process id (M5) are macOS calls | the first slice that ships a platform runs the same fixture against that platform's port | on a platform with no exit notice the process lane probes tracked keys each round; exit proofs become slower, never wrong |
| **A13** | A ledger stays small enough to fold at every start | a run writes a few lines per attempt; no run exists to measure | S19: the fleet fixture folds a ledger of ten thousand lines inside its walk's start time | the ledger is cut into one file per run; the fold reads only runs that are not ended |
| **A14** | The new names (crates, operations, words of the glossary) clash with nothing in the repository or a known product | checked by reading, not by the repository's naming gates or a count over the tree | the slice that adds each name runs those gates | the name changes; the glossary is its one home |
| **A15** | The figures quoted from outside sources are as their authors state | they are the maintainers' own measurements, several read through a fetching tool's summary (the research files mark these `part`) | a second full reading of each cited page before any figure is published outside the repository | the figure is removed; no decision rests on an outside number alone, because each "Why" names repository evidence first |
| **A16** | Statements marked PRIOR still hold | they come from the core spec and its records at their dates, and a few from a branch not yet on `main`, not from this session's reads | each slice rechecks the PRIOR lines it relies on, as `AGENTS.md` requires of any record | the claim is corrected in its owning file in the same change |
| **A17** | The three traits (`Query`, `Act`, `Stream`) carry the first three real operations as they are, with no escape hatch (an untyped input, a raw `invoke` beside the dispatcher, a second door) | the door sketch compiles one query and one act with every proof, and six wrong additions fail to compile ([detail/joints.md](detail/joints.md), J2); no real family has been moved | S04 moves three real operations, one of each kind, and the pull request lists every place the traits did not fit | the trait gains what the operation needed, in S04, before any family moves; an escape hatch is never added |
| **A18** | On Windows the runtime's timers stop while the computer sleeps | Rust's `Instant` there is the performance counter, whose behaviour across sleep the platform does not specify; macOS and Linux are shown ([detail/joints.md](detail/joints.md), J15) | a 30 s timer across a 60 s sleep on the Windows runner, in S05c | deadlines run through a sleep on Windows: the clock port wraps the runtime's timers with `QueryUnbiasedInterruptTime`, so a deadline is checked on the awake reading when it fires |
| **A19** | The tool server's hand-written schemas match the Rust types of its tools until S04 generates them | each tool's handler parses its input with the same names, and the tool server's own tests call every tool (`crates/mcp-server/tests/`) | S04: the generator writes `surface/` from the Rust types and T5 compares; the first run lists every difference | a tool an outside agent was told takes a field it does not, or the reverse: the agent's call is refused `invalid-input` with the field named, and S04's first run fixes the schema |

## 2. Risks we accept, stated once

| Risk | Why it is accepted | What keeps it small |
|---|---|---|
| **On Windows and Linux a power cut may lose a "will do" line.** There `sync_all` is `FlushFileBuffers` and `fsync`. On macOS the disk's cache is forced (M14). On Linux a flush per call was measured to reach the device and be waited for, in a virtual machine (M15); a drive that ignores a flush can still lose the line. Windows is from the platform's documentation only | the Linux mechanism is shown; whether a given drive honours a flush is the hardware's promise, which no program can check | no fact is ever answered from the log, so after a power cut the person still sees the world as it is |
| **A process id is reused between verify and the signal**, for a process that is not Atlas's child | macOS offers no handle that pins a process that is not one's child | the window is the few instructions between two system calls; verify registers the exit notice first, so a death before the signal is seen; the number space must wrap inside that window (M13). Atlas's own children are waited on and cannot be reused under it |
| **A crash between starting a program and its step line** leaves an act the door cannot close by itself | the alternative is one more synced line before every start | it is `Unsettled`, shown with what is there now, and never repeated ([failure-modes.md](failure-modes.md) 2.1) |
| **A logout or a restart of the computer ends every hosted agent** | nothing of Atlas runs at login, by choice | a run resumes from its files; a conversation offers Resume |
| **Hook words sent while the app was down are gone** | they cannot be read again | the status says unknown until the next word or a level source speaks |
| **The list of operations becomes the file every change touches** | one list line per operation is the price of a catalogue with no link-time collection | each domain has its own list in its own crate; a change rewrites only its own domain's generated files (Q37) |
| **Indirection slows a person reading the code** (SOURCE styles S24 reports it of boundary work) | one place and one shape per kind of thing is worth one hop | `pnpm catalogue:find`; an operation is one file; a failing test names the fix |
| **Thirty-seven slices is a long road** | each ships alone and keeps every feature | the two fixes that stop real faults come first (S01, S02), and every ratchet moves one way only |

## 3. What would prove a decision wrong

One falsifier per decision that matters most. Each is a result we could observe, not an opinion.

| Decision | It is wrong if |
|---|---|
| One dispatcher and one catalogue for every caller | after S04 to S12, adding an operation still touches more files than Q24, or names are still added to the old handler list (R1 stops falling) |
| One owner per fact, read only under a lease | the fleet fixture cannot hold Q3 and Q4 with forty agents, or a screen needs a fact faster than any lane can give it |
| The door's seven steps with `Unsettled` | people close unsettled receipts by hand so often that they ask for automatic retry. Then a class of act that is safe to repeat is declared, and still logs both lines |
| The turn engine in Rust with one judge | the Rust runner cannot reproduce S14's goldens for a real agent program without a program's name in the judge |
| A code-led supervisor with its state in vault files | planners propose well only when they can act between proposals, or the ledger's fold is too slow at real sizes (A13) |
| One keeper per hosted agent, built last | A1 fails on signed builds, or a keeper measures well above its memory budget (Q30) |

## 4. Not done in this work

- No code of the target exists. No test, build or app run was made. Every measurement was a
  read-only command.
- The tool server was read at its surface and its dispatch only.
- The page's own layout (routes, its layers, the URL, languages) is `docs/ARCHITECTURE.md`'s; this package holds the page's side of the joint ([detail/page-joint.md](detail/page-joint.md)).
- What people say in public about the open-source workspace the research describes was not read,
  by the research rules; the research file says so itself.
- The owner decided D3, D5 and D7 on 2026-12-21 ([decisions.md](decisions.md), section 2). D5 keeps
  today's scope: in S22 every act a run asks for, but a vault Markdown write, is a card. Widening a
  cell is a one-way change with a record of its own.
- This is a design; the refactor follows [migration.md](migration.md) slice by slice once the
  package is reviewed.
