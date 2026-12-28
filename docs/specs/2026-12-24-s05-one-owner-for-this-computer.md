---
title: "S05: one owner for what this computer is doing, in four parts"
doc_type: spec
status: current
area: architecture
date: 2026-12-24
decisions: [b6aa98bb-dbd1-4ab4-9d92-86d7fcd5e2e5]
---

# S05: one owner for what this computer is doing, in four parts

This is the accepted design for slice S05 of
[`docs/architecture/migration.md`](../architecture/migration.md). It replaces that entry's single
slice with parts S05a to S05e. Where the package and this file disagree, this file holds until S05a
makes the corrections listed below.

## Verdict
S05 is not one slice. Build four parts in order: fetch deadlines, `machine-calls`, the process table's owner, load's owner. 32 of its 79 rules become two test-only parts and 13 move to later slices. No read becomes a query in S05. The restart guard, inboxes, the clock trait, the lane's own timer and newer-cancels-older are not built.
CPU is no reason to do this: today's listings cost about 20 ms a minute. The reasons are four faults in the code:
1. A listing macOS refuses is answered as "no agent at work". `own_processes()` turns `None` into `vec![]` and `system_processes()` wraps it in `Some` (`agent_processes.rs`, near 487 and 652).
2. A fetch has no deadline, and a polling page hook waits for its last answer before it asks again, so one hung read silences that hook until reload.
3. A second load ask during a sample is answered `None` (`load.rs:606`, `try_lock`).
4. Asking about another repository drops the CPU totals, so the next figure has no rate (`load.rs:535`).

## The problem, moved three ways
- **A. Drop "load becomes a query in S05"** (chosen). A query needs three things S05 does not have: a way to say someone is looking (S06), worktrees in memory (S07), and a signal that says when to ask again (S08). Without the signal the first ask answers "not read yet" and the page asks again 5 s later (`LOAD_SAMPLE_MS`); a fetch that waits for the read gets its figure in milliseconds.
- **B. The page's timers do the work** (chosen with A). Until S08 the page asks 57 times a minute anyway, so the lane reads when asked and shares the reading. It needs no pace, grid or beat yet.
- **C. Full actors now: task, inbox, overflow rule, guard.** Rejected by measurement: folding 800 processes costs 28 us under a lock and 33 us through an inbox and a task, with the same allocations. A fold cannot wait, so an inbox protects nothing here.

## Decisions
| # | Decision | Evidence | What lost, and its cost |
|---|---|---|---|
| 1 | **The owner's present is keyed by process and knows no repository.** `work_status_load` stays a fetch: the app crate joins the present with the granted worktrees. It becomes a query in S08. `RepositoryId` stays in S07 | Only stop offers and folder names use worktrees (`load.rs` `Surroundings`, `FolderNames`). 40 sessions from the present: 4 us, 8 allocations (today's attribution, modelled: 138 us, 4,728). 40 agents to 50 worktrees: 102 us | `RepositoryId` in S05: changes the input of 11 operations and still leaves load without worktrees or a signal. A query now: rewrites `use-worktree-load.ts` in S05 and again in S08 |
| 2 | **`Fetch` declares `DEADLINE`; the reader gets a `Budget`; the door runs it in two slots per operation and subject, eight per operation.** Deadline and slots land together | Dead mount, 600 asks: with slots 2 threads held, all told in 55 ms (50 ms deadline), another job waits 59 us. Without slots 512 threads held and no other blocking job in the app starts | A deadline alone is worse than today: the page would ask again and pile up threads. One shared pool of slots: one dead folder starves every other read |
| 3 | **A newer call does not cancel an older one.** `Budget` is opaque, so a stop flag can join it later without touching a reader | Ten of the twelve never overlap themselves: their hooks wait for the last answer. `field_names` can, as the pointer moves, and reads memory. `command_line` is asked once per waiting command, all at once (`use-command-reads.ts`): the package's rule would cancel all but the last | The rule as written breaks Running's command lines. `Fetch::subject` names what a fetch is about for its slots; a later cancel can opt in by the same name |
| 4 | **An owner is a value, not a task**: `Mutex<Facts>` plus the last present. `fold` is synchronous; the lane calls it on the blocking thread that read | C above. The door's fresh read (R-FACT-5) becomes a call that returns, with no reply channel | A task with an inbox stays right for what waits: the act log's writer (S10), conversations (S16), keeper links (S20). Its constructor and overflow rules land with the first of them |
| 5 | **Publish `Arc<Present>` through a `watch`; hand out only the clone** | 0.04 us at p99; 1.1 us at worst during a hung read. The lock is held for a pointer swap | `arc-swap`: a new dependency for nothing measurable. A borrowed guard: could be held across work |
| 6 | **No restart guard. A lane rests longer after each miss: 2, 4, 8 up to 60 s, and never gives up** | A source that always panics is read 14 times in ten minutes. A panicked fold poisons the lock and the next fold starts from empty facts | "3 in 60 s, then failed for good" needs a state, a Settings row and a press, and a passing fault stays broken. The limit still suits an actor that restarts at once; land it there |
| 7 | **A lane is one task that owns its source and moves it into each read.** Two reads at once cannot be written | A hung read holds one thread, its askers are told at the deadline, and no second read starts | A thread per lane: `lease.rs` starts one today. A flag: what `activity.rs` needed a guard for |
| 8 | **Two lanes: the process table (shared 1 s) and load (shared 4 s, today's gap).** Load reads the table from the owner | Board ask with load: one listing (test). Load's port and GPU reads cannot delay who is running | One lane with a "needs" argument: my first sketch. A narrow ask followed by a wider one listed twice |
| 9 | **The lane reads the clocks and passes a `Moment`; no `Clock` trait.** Tests pause the runtime's clock | Ten lane tests, one of them an hour long, end in 0.5 s | A trait, a fake and a type parameter on every owner. The continuous clock lands in S09, with the first thing that shows `Woke` |
| 10 | **Age is judged when asked.** Within the bound: known, or "as of" after a miss. Past it: unknown, with the miss as the reason | A full read replaces the last one, so a missed sample loses nothing. A lane that says nothing at all still turns unknown | Two paths, `TimedOut` now and failed later (R-FACT-3). A gap stays for sources that lose something: notices and tails |

A lane forgets ten seconds after the last ask, as load does today. That is S06's lease with one unnamed holder; S06 adds holders and window events, S08 adds the pace.

## Types (compiled in the sketch except the last block; some bounds left out here)
```rust
// atlas-contract
pub struct Late;
pub struct Budget { /* until */ }
impl Budget { pub fn of(limit: Duration) -> Self;  pub fn at_most(&self, most: Duration) -> Result<Duration, Late>; }
pub enum Halt<E> { Late, Refused(E) }                       // From<Late>, so `budget.at_most(GIT)?` ends a reader
pub trait Fetch: Operation { const DEADLINE: Duration; type Input; type Output; type Failure: FailureCode; }
pub trait Fetches<F: Fetch> { fn fetch(&self, input: F::Input, budget: &Budget) -> Result<F::Output, Halt<F::Failure>>; }
// act-door: `PendingFetch::run(self)` becomes async: slot, deadline, panic. New code: "deadline-passed"
// actor-kit
pub struct Slots;     // new(AtOnce { each_subject, altogether }); run(subject, limit, work) -> Result<T, Stopped>. Waiting counts; a slot frees when the work returns
pub struct Moment { pub awake: Instant, pub wall: SystemTime }
pub trait Source: Send + 'static { fn read(&mut self, at: Moment) -> Result<(), Refused>; }     // folds into its owner
pub enum Missed { Refused, TimedOut, Panicked }   pub enum Word { Missed(Missed), Unwanted }
pub struct Pace { pub shared_for: Duration, pub deadline: Duration, pub longest_rest: Duration, pub kept_for: Duration }
impl Lane { pub fn start<S: Source>(pace: Pace, make: impl Fn() -> S, tell: impl Fn(Word)) -> Self;  pub async fn fresh(&self, limit: Duration); }
pub trait Facts: Default + Send { type Reading; type Present; fn fold(&mut self, reading: Self::Reading); fn present(&self) -> Self::Present; }
impl<F: Facts> Owner<F> { pub fn fold(&self, reading: F::Reading);  pub fn present(&self) -> Arc<F::Present>; }
pub enum Known<T> { Yes(T), AsOf(T, Instant), Unknown(Why) }
impl<T> Held<T> { pub fn at(&self, now: Instant, bound: Duration) -> Known<&T>; }

// machine-facts (not compiled). A fetch waits with `Handle::block_on` on its blocking thread. Presents hold paths: no Serialize, no Debug
pub struct ProcessRow { pub key: ProcessKey, pub parent: u32, pub name: Box<str>, pub tool: Option<AgentTool>, pub folder: Option<PathBuf>, above: Option<u32>, agent: Option<u32> }
impl MachineFacts { pub async fn processes(&self, limit) -> Known<Arc<ProcessTable>>;  pub async fn load(&self, limit) -> Known<Arc<Load>>;  pub fn switch_load(&self, on: bool); }
```

## The twelve fetches: each gains `DEADLINE` and `budget` (deadlines are proposals)
| Fetch | Deadline | Beyond the signature |
|---|---|---|
| `work_status_read` | 30 s | `git_read(cwd, args, budget)` at 8 call sites; processes from the owner (part 3) |
| `work_status_activity` | 15 s | 5 Git reads of up to 10 s each today, so up to 50 s |
| `work_status_field`, `field_lights` | 15 s | pass the budget to the tracked-file lists, which either of the two may be the one to read |
| `work_status_agent_sessions` | 15 s | its own 10 s stays; processes from the owner |
| `work_status_file_pulse` | 15 s | pass the budget to `git_check` |
| `work_status_fingerprint` | 5 s | processes from the owner |
| `work_status_load` | 5 s | the join of decision 1 (part 4) |
| `activity_stamps`, `step_trail`, `field_names` | 5 s | nothing |
| `command_line` | 5 s | nothing; it stays a fetch because a command may be 256 KiB and a query runs on the main thread |

The page did not handle a late read. `DotName` (`FieldPane.tsx:279`) had no catch, and a refusal emptied the board, blamed Claude Code, dropped the steps, or was asked again without a pause. S05a gives every read one rule (`src/shared/lib/work-status/late-read.ts`): what was shown stays, and the read is asked for again after a pause counted from its end.

## Parts, in order
| Part | Owns | Fails today | Deletes | Size (estimate) |
|---|---|---|---|---|
| **S05a. A fetch ends on time** | `atlas-contract`, `act-door`, new `actor-kit` (`Slots` only), `transports/page.rs`, the 12 operation files, `FieldPane.tsx`, `git_read.rs` and its callers, `git/runner.rs` | (1) a reader that never returns: every asker hears `deadline-passed`, at most 2 threads held for its subject, another subject and another operation still answer; (2) a stand-in Git that hangs in each of activity's reads: one deadline, not five | the fixed deadline in `local_git_read`, for these callers | 400 lines, 26 files |
| **S05b. `machine-calls`** | `system_calls/macos/{processes,host,accelerator,program_arguments}.rs`, `child_process/{process_key,signal,job}.rs`, the listings in `agent_processes.rs` and `acp/install/node/older.rs` | a test that only `machine-calls` lists or signals a process: 2 app modules list today, 4 implementations. The listing returns `Result`, so fault 1 cannot be written | 2 of the 4 listings | 1,226 lines move; 43 files change imports |
| **S05c. The process table has one owner** | rest of `actor-kit`; new `machine-facts`; `agent_processes.rs`; the read, sessions and fingerprint operations; `use-monitor.ts` | (1) counting source: a board ask lists once and shows a process started since the last ask (3 listings today); (2) a refusing source answers unknown (known and empty today); (3) a planted panic: the next ask after the rest answers | static `HOPS`; the listings in 3 operations | 700 new, 500 moved |
| **S05d. Load has one owner** | `work_status/load.rs` and `load/`; the load operation | (1) two asks at once are both answered (second gets `None` today); (2) repository A, then B: B's first figure has a rate; (3) a hung GPU read leaves the process rows fresh | statics `SAMPLER` and load's `LEASE`, `Sampler`, `AskedFor` | 900 moved, 250 new |
| **S05e. Tree-wide name and lint checks** (any time) | one contract test, `weakened-checks.mjs` | 12 rules, each with a planted offender | nothing | tests only |
| **Wire rules** (with S28, whose types are the first new ones) | the generator test | 20 rules: R-SER, R-VAL-1 to 4, R-NAME-9 and 12, R-TEST-3, R-PAGE-3, R-ERR-3, R15 | nothing | tests only |

- **A trap in S05c.** `platformOf` (`use-monitor.ts:69`) reads any unknown process answer as Windows. It must test `why === 'no-source'`, or a slow Mac is called Windows. `Why` gains reasons, each with a sentence in both languages.
- **Switches in S05c.** Five privacy switches start on until the page sends the person's choice: the list and
  its names (`agent_sessions.rs`, `off` and `names_off`), the steps (`agent_sessions/session_files.rs`,
  `steps_off`), the file pulse (`file_pulse.rs`, `off`) and load (`load.rs`, `off`). The owner must start
  with them unread, a third state, and read nothing before the choice arrives.
- **Stays until later.** `RECENT`, and `lease.rs` for its three other users, until S09. Names, masking and stop offers stay in the app crate until S07 and S11. The stop and Cleanup keep their own fresh listing: that is verification, not a second owner.
- **Rules by part.** a: C4, C5, I10, R-ERR-2, 6. b: R-LIFE-6, R-STATE-6, R-TEST-5, R-NAME-1, R-LINT-1, R4. c: R-FACT-1 to 3, R-PROC-1, I1, I17, C1, R-LINT-5, 6, R-NAME-10, 18, 19, T19, R-TEST-1, 4, 6, R-ERR-8, 10, R-EVT-3, R-PERS-6, R-OBS-2, 6, R8.
- **Rules that move.** C2, I16, R-EVT-1, R-EVT-5, R-PROC-2 to the first slice with an inbox (S09 or S10); C6, R-LIFE-1, 2 to S10; R-LIFE-7 to S28; I7 to S06, whose lease is the first reader of a topic; T8, Q44, R-OBS-5 to S08; R-TEST-2 to S19.

## Corrections to the package
- `migration.md` S05: replace with S05a to S05e. Drop "the load and process reads become queries", the inbox, the guard and `topics!`. S08 gains "each read becomes a query with its signal". S07's "today the load sampler can" is no longer true (`AskedFor` checks the root); `facts.md` 1, caches row, says the same.
- `processes.md` 3: fact owners and lanes leave the actor table. 3.1: R-PROC-2 covers only actors that restart at once. 4: strike "newer asks had already cancelled it" and the "newer fetch" row, or make it opt-in by subject.
- `concurrency.md` 2.1: C1 "one owner, a value or an actor"; C2 "every inbox, where there is one". 2.3: a fetch's class is its operation, two at once; its queue is bounded by the deadline.
- `facts.md` 2.2: until S06 a lane reads when asked. R-FACT-3: a late read and a failed read are one miss, and age decides. 2.1: load is a second lane.
- `events.md` 4: `TimedOut` and `Restarted` are reasons, not gaps; R-EVT-5 then has three gaps.
- `ai-extension.md` 1, Fetch row: "a deadline"; cancel by newer is opt-in. `state-and-recovery.md` 7.2: the third clock arrives in S09.
- `quality-and-budgets.md`: N17 is 114 to 126, not 102. N18 is 272 edges and 15 mutual pairs with tests, 242 and 14 without. Q10 leaves S05. Q11 covers actors only. `rulebook.md` 3: the S05 row holds 79 rules.

## Numbers
| | Today | After S05 | Later |
|---|---|---|---|
| Listings per board ask (read, sessions, digest) | 3, and 1 more for load | 1 | 1 |
| Listings in an idle minute | 57 (derived: 15 digest, 30 sessions, 12 load) | 33 (sketch, today's timers); at most 1 s staler | 12 (S08) |
| Page calls in an idle minute | 114, or 126 on Sessions (derived: 102, plus step trail 12, field lights 12) | the same | 6 (S08) |
| One listing (556 own of 900 processes; no child process) | 0.30 to 0.41 ms, 1,591 allocations, 118 KiB (M1's bare listing: 0.46 ms) | the same | |
| Usage and ports of all 556, per load sample | 0.8 ms | the same | |
| Longest wait for a fetch | no limit | its deadline | |
| App crate module edges | 272 | 271: only `work_status -> system_calls` goes | S07, S09 |
| Files that name one read (`work_status_field_lights`) | 13, 12 by hand | about 8 (estimate) | 5 (S08, the package's figure) |

## What the sketch cannot show
- **Not in it:** app quit, the computer sleeping, a second window, Linux and Windows sources, a real dead mount (a blocked thread stood in for one). The 800-process figures use made-up trees; this Mac had 556 processes and few agents.
- **A test that proved nothing.** My first "one listing per board ask" passed with sharing removed, because all asks came before the read began. S05c's test must also space asks out within the second and require a new reading after it; a lane that never reads would pass otherwise.
- **If a caller dies:** its fetch ends at the deadline and the lane forgets in ten seconds. If a source hangs for ever, one thread stays held and its facts say unknown until it returns. If the lane's own task dies, facts turn unknown and stay so until restart: plant that panic in S05c.

## Not settled
- The twelve deadlines, the shares of their parts, and the two and eight slots are proposals; no field timing exists. Log how long each fetch takes in S05a, then tighten.
- Page calls are derived from the timers. I did not run the app, and risk A18 (Windows sleep) stays open.
- Whether `actor-kit` keeps its name while it holds no actor. I would keep it, because S10 brings the first.

## Revisions

- 2026-12-24: written before the build, from a compiled sketch and measurements on one Mac.
- 2026-12-24, after three reviews of S05a as first built: three rules changed.
  - A late part is unknown and the rest leaves in time (`Budget::share`); before, the whole read was
    late and nothing was kept. With one commit replaced by a pipe the board took 30.0 s and answered
    nothing; now it takes 5.2 s and answers every other row. One worktree's activity took 15.0 s and
    answered nothing; now it takes 10.0 s and names its uncommitted files.
  - Slots are by subject: two for a repository, eight for an operation. The first build let one dead
    repository hold both slots, so every other repository waited. A reader with a lock of its own still
    stops the others while it hangs (`concurrency.md` 2.3); S05c and S05d take those locks away.
  - The page keeps what it showed through a late read. This file said the page handled a refused call;
    with a worktree that was always late it asked 38 times in ten minutes, and now 8. `command_line` has
    5 s, as one second included the wait for a slot.
- 2026-12-24, after a second look at S05a: late, refused and unknown were still mixed in five places.
  - The uncommitted files are no longer the part an activity read cannot do without. A late `git status`
    ended the answer before Git was asked about commits, so a push question could say 2 while Allow
    pushed 3. The commits are now read, the page keeps the files it held, and a wholly late read hides
    the push count.
  - `WorktreeActivity` has `whole`. The page had taken every `null` for late: three idle worktrees on
    branches with no history in common with the base were read 30 times in ten minutes, now 3 times.
  - A config read that did not end was called refused, which put out lit files; it is late.
  - The board without a late part is kept for its minute, naming the base has 10 s, and a head Git was
    late for may take all that is left at the next ask. The lights have 15 s, as they can be the first
    to list a worktree's files.
  - What the page holds and is old says so, and a folder that is back is read at once.
- 2026-12-24: S05c, as built, where it differs from the types above.
  - `Lane` and `Owner` are one type, and `Facts`, `Word` and `Moment` are left out: a process table
    is replaced whole, so nothing folds it and nothing asks when the last one was.
  - `Pace` names the first rest too. A read that ends after its deadline still gives its table, told
    as of then, and an asker behind a hung read is answered at once and not at its own limit.
  - `Known` is `Yes`, `AsOf` or `Unknown`; the board shows no row that is not from now, and the session
    list and the fingerprint compare with the last table for ten seconds.
  - The listing switch is looked at before the processes are asked for. Before, a session list that was
    switched off still listed them.
- 2026-12-28: `work_status_field`, `field_names` and `field_lights` are deleted with their tracked-file lists; no screen
  asked for them.
