---
title: "Answers to the review: honest counts, unsourced budgets, three parts that could go, the first operations placed"
doc_type: architecture
status: historical
area: architecture
date: 2026-12-21
---

# Answers to the review, for the extension design

**A record of the review of 2026-12-21.** Each answer here was written into the file it names, which owns it from then on and wins wherever the two differ. This file is kept as the reasoning of its day and is not updated.

**In one minute.** This file answers the review's findings about the "add one" claim (I12 and the section "The
AI-extension claim"), the unsourced budgets (I14), the three parts that could go, and two of the
joints it called assumed (the act traits, and placing the first operations). Each section ends
with the text to put in the package. Nothing here was built; the one thing that was run is
`cargo check` on a standalone sketch outside the repository.

---

## 1. The honest "add one" counts

**Accepted in full.** The package's counts described the best case and called it the case. The
recount below is from what a newcomer must hold to write a correct addition with only the
scaffold and the failing tests. It is higher than the reviewer's in two rows, because the detail
round added things every operation carries (typed limits, an example, sentences in four locales).

### 1.1 Ideas a newcomer must hold

| To add | The package said | The reviewer counted | Recount | They are |
|---|---|---|---|---|
| **a query** | 3 | 7 | **8** | an operation is a type with a name and a summary; a query has an input, an output and a failure type; `Answers` is written on the owner's present; the topics it is built from; an input's types state their limits and refuse unknown fields; a failure is a code, a failure class, an agent line and a sentence in four locales; the example; the one write command |
| a query whose data no owner holds yet | not counted | not counted apart | **10** | plus the owner's fold and the shape of its present |
| a query with a new source | not counted | 13 | **14** | plus a port, its real implementation in a foundation crate, a lane, an observation, a gap, a topic |
| **an act** | 6 | 14 | **15**, of which 3 only when they apply | the eight of an operation, less the topics (7); the authority class, which is also the set of ports it is handed; the target kind and its check; the offer, which must name exactly what will change; `perform`, which only calls a port; `settled`, which answers done, did not or cannot tell and never guesses; the three scripted worlds; the authority row, which must be read and not only pasted. When they apply: a written exception; an undo, which is another act; a new target kind's verifier |
| **an agent program** | 2 | 9 | **9** | the six parts of an adapter, each optional; the adapter suite; goldens recorded from the real program; the stand-in agent |
| a model provider | 2 | (see below) | **2 for a row, 6 for a dialect** | a row and its golden; or, for a provider that does not speak an existing dialect: the dialect module, its request and stream forms, its sign-in, the suite, the outbound row |

**What was cut, so the act's number is not higher.** Three of the act's constants get defaults
(`STOPS_ONLY = false`, `UNDONE_BY = None`, `EXCEPTION = None`); the sketch compiles with them, and
an author meets each only when it applies. The request id, the receipt and the carrier are the
door's and the port's alone: an author writes nothing about them (the sketch's `perform` returns
the port's own `Sent`). The two proofs are arguments the scaffold has already written; an author
passes them on and cannot do anything else with them. That removes five of the reviewer's
fourteen as things to *hold*; the three every operation shares bring it to fifteen.

### 1.2 Files a newcomer writes or edits

"By hand" is files written or edited. Generated files are rebuilt by **one** command (`pnpm
catalogue:check -- --write`; section 3.2 removes the third generated kind and the second command) and are
committed.

| Adding | Best case, by hand | True when | Otherwise, by hand | Generated |
|---|---|---|---|---|
| a query | 2 new files and 1 line, all by the scaffold | the data is in one owner's present and it has no failure code of its own | **a failure code of its own:** plus 4 locale files edited. **Data not yet held:** plus `present.rs`, `owner.rs` and the owner's test: 5 files. **A new source:** plus a line in `ports.rs`, the real implementation and its scripted fake in a foundation crate, a wiring line in the root, a line in `topics!`, and for a read outside the vault the exception text, the feature document and a record: 10 to 12. **Two domains:** a composition and its test in the app crate, a port, a wiring line: 4 more. **On a screen:** a hook, a component, locale entries | 3 files |
| an act | 2 new files, 2 lines | the target kind, the port method and the class exist, and the class needs no exception | **A new effect:** a method on a port trait in `act-door`, its real implementation in a foundation crate, its scripted fake. **A new target kind:** a verifier. **Undo:** a second act. **An exception:** the exception text and a record. **Always:** 4 locale files, and a control on a screen that asks for it | 3 files and the authority table |
| an agent program | 2 new files, 1 line | it speaks the protocol with no quirk and keeps no session files | **Session files:** a parser, which is code. **Goldens:** recorded from the real program, which must be installed and driven. Until ratchet R12 is zero, the old lists as well. Typically 4 to 6 files and the recorded goldens | 1 file |
| a model provider | 1 row, 2 goldens, 1 outbound row | it speaks an existing dialect with Bearer sign-in | `secrets.rs:15` says a fourth vendor "needs its own non-Bearer auth protocol", so **the next provider is a dialect module, not a row**: 3 to 5 files | 1 file |
| an agent tool | nothing more than the operation | always | every act it names is a card for the person while record D5 stands | the tool definition |

### 1.3 What no test tells an author

Accepted as the reviewer lists it. Four judgements stay with the author and the reader of the pull
request, and the package now says so instead of implying the tests cover them: which topics make
an answer stale; that a query's output reaches agents as well as the page; that an offer names the
right targets and no more; that `settled` is right in the real world. Section 4 of the sketch's
README lists the same limits for the types.

### 1.4 Not measured

No addition has been timed. Slice S04 times one query, one act and one adapter with a coding
agent, as the research asks. **Until then the counts are counts of files and ideas, not of time,
and no public text should give them as results.**

**Replacement text.** In `ai-extension.md` section 5, each "Ideas to learn" cell takes the recount
of 1.1, and each table gains the "true when" and "otherwise" columns of 1.2. The sentence "2 new
files and 1 line" becomes "at best 2 new files and 1 line; the table says when". The one-page
summary's claim becomes: "Adding a fact is at best two files and a line, and usually five; adding
an act asks an author to hold about fifteen ideas, most of which the scaffold writes as
stubs."

### 1.5 The showcase example

**Accepted.** `agent_ports` in `machine-facts` with an `AgentId` input put a two-domain fact in one
domain. The example becomes `listening_ports`, whose input is a process key and whose failure is
`process-gone`; it needs only the machine owner's present. The sketch uses it. `agent_ports`, if a
screen wants to pass Atlas's own agent id, is a composition in the app crate and is shown as the
"two domains" row. The rename also removes a clash the sketch found: the ports of authority class
Process are named `ProcessPorts`.

---

## 2. I14: the ten budgets with no source

**Accepted.** None of the ten was measured. Each is marked *proposed* below with the one reason
for its value and what would measure it. Two are not free choices and say so.

| Budget | Value | Mark and reason | Measured by |
|---|---|---|---|
| Q10 an actor's inbox | 64; the act log's writer 256 | *proposed.* Today a bounded channel holds 1 (9 places) and about 30 are unbounded (MEASURED), so no number exists to keep. 64 is small enough that a full inbox is seen in a test and large enough for one round of every lane's results | S09 or S10, the first slice with an inbox: the highest inbox depth in the fleet fixture; the budget becomes that depth times four |
| Q11 the restart guard | 3 restarts in 60 s | *proposed.* More than one, so a single bad reading does not fail an actor; few enough that a loop is stopped within a minute | S09 or S10, the first slice with an inbox: the planted-panic test |
| Q12 receipts | 1,024, each for 10 minutes | **not a free choice.** Ten minutes is the life of an offer (Q14, which is Cleanup's today). The review's B1 shows the count and the life decide correctness for a run; the fix keeps a run's receipts until the supervisor has acknowledged them, so for a run this budget is replaced by that rule | S10: the door suite |
| Q13 the act log | 1 MiB | *proposed.* Today's only log of acts is trimmed at 256 KiB (`work-screen/src/work_status/cleanup.rs:49`) for one family; four times that for every family | S10: bytes per line times acts per day on the measured machine |
| Q18 what a keeper holds | 1 MiB of lines not yet acknowledged | *proposed; only with a keeper.* One sixteenth of the longest line an agent may send (16 MiB, `acp/session/agent_process.rs:56`), with the rule "or one whole line if larger" | S20 |
| Q20 a run's limits | 4 task agents; 3 attempts | *proposed; the owner's to set.* A product default, not an engineering figure | S22, in the beta |
| Q28 notes of unrecorded stops | 64 | *proposed.* A stop while the log cannot be written is rare; 64 is the inbox size, so one burst fits | S10 |
| Q29 the checkpoint in a keeper | 4 KiB | *proposed; only with a keeper.* The size of the other small bounded names today (`MAX_NAME_BYTES`, `vault-agent/src/llm/agent_turn/command.rs:35`); it must hold ids and a revision, never content | S20 |
| Q32 a claim on a target | wait 2 s, then `act-busy` | *proposed.* Long enough for one signal and one listing (2.4 ms, M1) many times over; short enough that a person sees an answer | S10 |
| Q33 how a sleep is noticed | the wall clock 5 s ahead of the awake clock | *proposed.* Larger than any pause of a loaded machine within one round; smaller than any real sleep | S09, on the test clock; the walk on a real sleep |

Also accepted: the "Ideas to learn" figures (replaced by section 1.1) and the slice sizes, which
stay estimates and are marked as such where they appear.

**Replacement text.** Each of the ten rows of `quality-and-budgets.md` section 3 gains the word
*proposed* and the reason clause above; Q18 and Q29 gain "only with a keeper".

---

## 3. The three parts that could go

### 3.1 The beat as its own actor: **goes**

| | |
|---|---|
| **Decision** | There is no beat actor. A lane paces itself from the lease table; the clock port notices a sleep; standing work wakes itself for its due times. "One round" stays as a rule of the clock port: due times lie on one grid, so lanes that are due together wake together |
| **Evidence** | (1) Each of the beat's three jobs already has another owner in the package's own text: what is wanted is the lease table's; a jump between the two clocks can only be seen by the clock port, which holds both; and the review's seam table found a second timer for due times already ("the clock of standing work"). An actor none of whose jobs is its own is a relay. (2) `facts.md` itself names the fallback: "each owner paces itself". (3) "One listing a round" (Q3) is a property of one lane per source, and the test that holds it counts listings, not rounds. (4) With one beat, a beat that fails makes every topic unknown; with lanes pacing themselves a failure costs one source |
| **What is lost** | One place to read "what is due and why". Kept another way: the lease table answers that as a query for diagnostics |
| **What goes with it** | `LeaseProof` (a lane asks the table; an architecture test holds that only a lane calls a source) and the "act lease" as a separate idea (the door asks the table for one read, like any reader). Budget Q23 (the beat's cost) goes; Q2 ("no lease, no timer") holds unchanged |
| **Falsifier** | Measured wake-ups with three leased lanes are more than twice those of one timer at the shortest period. Then a shared tick returns, as a function of the clock port, still not an actor |

Three ideas fewer for anyone adding a source: 14 in section 1.1 already assumes this.

### 3.2 The generated catalogue pages in Markdown: **go**

| | |
|---|---|
| **Decision** | No Markdown page is generated. The catalogue is the generated JSON, one file per domain; `pnpm catalogue:find` reads it, and with no argument prints the table a page would have shown |
| **Evidence** | (1) Every reader named in the package (a coding agent looking for an existing operation, the check for a second operation on one fact) reads the JSON. (2) A third generated file per change is a third file two parallel slices both rewrite, in a repository that lands parallel slices through one integration branch daily. (3) It makes the generated set 3 files by 1 command instead of 3 by 2: the types, the examples, the catalogue |
| **What is lost** | A page a person can browse on the code host. The architecture documents link to the command instead |
| **Falsifier** | A reader who cannot run the command needs the list (a reviewer on the code host). Then one page for the whole catalogue is generated at release, not per change |

### 3.3 The keeper as part of the record: **its shape stays decided; its slices leave the committed order**

| | |
|---|---|
| **Decision** | Record D4 stays as the decision of what a keeper is, so nobody designs a second one. Slices S20 and S21 are marked "not started until the trigger". Everything a keeper needs from the rest is already in the record and stays: the `AgentLink` port with the in-app holder as its one implementation, and the engine suite written so that it can run on a second link |
| **Evidence** | (1) `bot.md:139`: "the keeper is not needed for correctness". (2) `processes.md` 8.2 names its own condition to wait: "B alone proving enough in the beta: if cut attempts cost little, S20 and S21 wait". (3) Its cost is the largest in the package: two slices, a second signed program, four budgets (Q18, Q29, Q30, Q31), the wire's goldens, and the largest open risk (privacy access for a second program). (4) Two of the review's important findings (I5, I6) and four of its person-visible seams exist only if a keeper does. (5) For the other side: Atlas ships about twice a day (M9), and every update ends every hosted agent's program unless something outlives the app. How much that costs is **not measured** |
| **The trigger** | After S19 in a beta: the number of attempts cut by an app restart per week, and what each costs to resume. The owner sets the threshold; the package does not guess it |
| **What is lost by waiting** | Until then an update or a crash interrupts a hosted agent, and the conversation resumes through the program's own resume (`acp-client.ts:366-368`). This is today's behaviour, made honest by `Interrupted` |
| **Not this package's to cut** | The keeper for terminal sessions comes from the core spec of 2026-12-01 (7.9), which the owner approved. D4 changes its form (one per agent). Whether terminals get theirs earlier is the owner's call |

---

## 4. Joint 2, shown: a compile-only sketch of the act traits

`arch/sketch/` (in the session scratchpad, never in the repository) is a standalone project with
no dependency and no behaviour. `cargo check` passes; four wrong additions, each behind a feature,
fail to compile. `RESULTS.txt` holds the output.

| The package claims | The sketch shows |
|---|---|
| one list line registers an operation (S34 gave it the form `query listening_ports::ListeningPorts;`) | `catalogue.query::<ListeningPorts>(present)` and `catalogue.act::<DevServerEnd>(acts)` compile |
| an act's class picks the ports it is handed | `Act::Authority: AuthorityClass`, with `type Ports`; two acts of two classes run through one `Door::run` |
| an act that uses more than its authority does not compile | `error[E0609]: no field vault_files on type &ProcessPorts` |
| a proof "cannot be stored" (the review: "no stated mechanism") | the proofs borrow the door's step scope and `perform` is generic over that lifetime: `error[E0521]: borrowed data escapes outside of method` |
| a proof cannot be made outside the door | private fields: `error[E0451]` |
| a query cannot cause an effect | every effect port method takes the log proof, and a query is handed neither: `error[E0451]` |
| the door's steps have one order | the log step takes the verify step's proof, `perform` takes the log's by value, the record step takes an outcome |

**Three corrections to the package's text that the sketch forces.**

1. `layers.md` says the catalogue holds "trait objects". The operation traits carry types and
   constants and are not object safe. The catalogue holds **one closure per operation**, made by
   the builder, which knows the types (the review's m14).
2. The registration line compiles as written only if the builder takes `impl Answers<Q>` in
   argument position. With a second named type parameter it would be `query::<Q, _>(…)`.
3. Three of the act's constants take defaults (section 1.1).

**What it does not show**, said in its README: that a service crate cannot reach a real port some
other way (the dependency rule and the lint file hold that), that an offer or `settled` is right,
and anything at run time.

Joint 2 moves from "assumed" to "**shown for the types, assumed for behaviour**".

---

## 5. Joint 16, on paper: the first three operations placed

The rule under test: service crates never depend on each other, and what needs two owners is a
composition in the app crate.

| Operation | Kind | Crate | What it reads or changes | Ports | Compositions |
|---|---|---|---|---|---|
| `listening_ports` | query | `machine-facts` | the machine owner's present, by process key | 0 | 0 |
| `dev_server_end` | act, class Process | `machine-facts` | offer and `settled` from the same present; `perform` calls `Processes::end` | 1 effect port, which exists for Cleanup | 0. Its refusal `process-is-an-agent` is answered from the machine owner's own present, because slice S05c moves the recognition of agent programs' trees into `machine-facts` |
| `permission_answer` | act, class Consent | `turn-engine` | the open request of one conversation; `perform` sends the answer through `AgentLink` | 1 effect port; 1 new target kind (an open request) with its verifier | 0 |

**Result.** None of the three needs a composition, **on one condition that the package must
state**: an operation's input names things by the key its own domain holds (a process key for
`machine-facts`, a conversation and a request for `turn-engine`). The moment an input is Atlas's
own agent id in `machine-facts`, the operation is a composition: one file, one test, one port and
one wiring line more. The glossary's *agent key* carries the process key, so the page already
holds what it needs to ask the single-domain form.

**One of the three worked examples does not use the new structure.** A vault write by an agent
goes through the tool server's own tools, with its own permit and its own log, as the review's
seam table asks the package to say. It is not an operation and passes no act door. A reader who
takes "an MCP vault write" as a worked example of the act door will be misled; the worked example
should say in its first line which road it takes.

Joint 16 moves from "assumed" to "**partly shown, on paper, for three operations**". The first
real proof is S05c's architecture test with one service crate, and S07's with two.

---

## 6. One reply type and one outcome type

Agreed, and written in `errors.md` section 3: one reply with four kinds (`ok`, `failed`,
`unsettled`, `waiting`; the last two for acts only) and one `Outcome` with three values, used by
`settled`, a receipt and a send. The sketch has both as types (`Answer`, `ActReply`, `Outcome`)
and the door's record step compiles against them.

**Three spellings still differ between `errors.md` and the wire rules** and must be made one
before the first type is generated: the tag `asOf` (the wire rules give `as-of`: tag values are
kebab-case), and the fields `since` and `card` (the wire rules give `sinceAt` and `cardId`: a
moment ends in `At`, an id in `Id`). The rulebook's section 5 lists it.
