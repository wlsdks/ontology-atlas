---
title: Shared machine resources — what parallel sessions cost each other, measured in Harness › Improve
doc_type: spec
status: historical
area: harness
date: 2026-12-12
decisions: [623539a6-6d28-4bfd-aaef-05f2982c84ac]
---

# Shared machine resources — what parallel sessions cost each other, measured in Harness › Improve

**In one minute.**

- Someone who runs several agent sessions on one Mac loses time to the Mac, not to the code: ports
  taken by a neighbour, the same build compiled in every worktree, ten test runs fighting for 12
  cores, and turns spent only checking whether something finished.
- **Part A, the feature (slice 1).** Harness › Improve learns two patterns from the session files
  it already reads, with no new read: *waiting turns* (turns that only check again) and *overlapping
  heavy commands* (commands of 30 s or more running while another session's do). Each is a proposal
  like the five today: figure, threshold, weekly cost, Keep writes a habit note, Since you started
  judges it. Workshop's live view gains nothing in slice 1.
- **Part B, the model.** What a repository's own tooling does so parallel sessions stop colliding,
  which the overlap proposal recommends: build outputs shared by a hash of their inputs; exclusive
  things (a port, a heavy job, a browser run) taken when used and given back, never assigned ahead;
  everything else kept per worktree. This repository has the first and part of the second; it lacks
  one place that lists who holds what now.

**Words.** *Session*, *check*, *proposal*, *habit note*, *ledger*, *net share*, *weekly cost* and
*turn* keep their meanings from `docs/specs/2026-11-27-harness-self-improvement.md` (its "Words").
A *long command* is a Bash call not run in the background whose result came 30 s or more after the
call. A *waiting turn* is defined under Part A. A *lease* is an exclusive resource held by one run
from its start to its end and released by the operating system if the run dies.

## Person and moment

1. **The owner, who runs one lead Claude Code session, many subagents and other sessions in
   parallel worktrees on one 12-core Mac.** 2026-12-12 (Korean, translated): "Running several
   sessions at once causes a lot of problems… maybe we need a shared-resource design! And record
   these experiences well, and let's build them right into the Harness tab as a feature, so
   optimization becomes possible." What they saw that day is under Today; what they did next was
   fix four of the causes in this repository's tooling by hand (#4387, #4390, #4392). No capture of
   them reading Improve on these patterns exists; criterion 1 takes one.
2. **Someone learning coding agents (not observed)** runs two sessions and does not know that a
   turn spent sleeping and checking re-reads the whole conversation; a proposal says so with their
   own numbers.
3. **Someone who wants an ontology without agents** has no sessions; nothing changes for them.

## Today

**What the owner lost on 2026-12-12**, measured by the lead over the owner's session files, CI runs
and build logs (working files, not committed; the figures are the lead's):

| Cause | Measured | Fixed in this repository |
|---|---|---|
| Ports | briefs named a port free when written, not when Playwright started; static runs take port + 1; two contract suites failed because another worktree served 3100 | #4387: Playwright picks a free pair at start (`playwright.config.ts:12-20`) and refuses a server from another checkout (`scripts/lib/ci/playwright-server-owner.mjs:42-51`) |
| Repeated builds | 54 release builds of the MCP program in 3 days, 35-45 s and 78 s of CPU each, mostly of sources another worktree had built; 14 of 149 sessions had no program, so their ontology tools never started; 23 were refused a stale one | #4390: a store keyed by SHA-256 of the build's inputs in the clone's Git common folder (`scripts/mcp/server-build/program-cache.mjs:1-13`, `:45-46`); 33 s to 0.28 s |
| CPU contention | ten agents each running every lane held load 104 on 12 cores and timed out a probe twice; load 9-17 while measuring | partly: the MCP build waits for `/tmp/atlas-heavy.lock` through `lockf` (`scripts/mcp/server-build/build-command.mjs:12-24`); nothing else takes it |
| Late errors | a type error found only at integration cost a 10-minute rerun | #4387: slices type-check |
| Oversized slices | one agent got about 130 specs and twice returned unfinished | #4387 (brief template) |
| Waiting | about 1,235 polling turns in 3 days (sleep and until loops, `gh run view`, TaskStop), each re-reading about 200K of context; the main session alone took 28% of all cache reads over 1,000+ turns in 21 hours | none |
| CI | reruns of red trains were 62% of queue wait; Rust lint reruns always failed again | #4392 skips them |

**What Atlas reads today.**

- Improve has five kinds (`src-tauri/src/harness_improve/contract.rs:25-30`) with fixed thresholds
  (`src-tauri/src/harness_improve/analysis/mod.rs:27-42`). Bash commands are compared by a keyed
  hash "within this file only" (`analysis/mod.rs:58`; `analysis/reader.rs:266-273`); the key is
  drawn per check and never stored (`contract.rs:468`).
- Each Bash or Agent call's start and result times are read and turned into a duration
  (`analysis/reader.rs:370-380`); only the five largest instances per kind are kept per session
  (`docs/specs/2026-11-27-harness-self-improvement.md:179-182`). No call's times are compared with
  another session's.
- The kept "Reuse a command's output" note already tells the agent to wait with one command
  (`messages/en/harnessImprove.json:188-192`); its kind counts the third run of a command and costs
  minutes, not the context each check re-reads (spec `:206`).
- The ledger is per repository (`docs/specs/2026-11-27-harness-self-improvement.md:176`); its
  sessions include every worktree Git lists for it (record `0dd7655c`).
- Workshop reads load every 5 s only while visible and keeps an hour in page memory, never written
  (`.claude/rules/surface-exceptions-workshop.md:25`, `:30`); from session files it takes tool-use
  times as counts per 20 s, never a tool result (`:49`). It shows which agent holds which worktree,
  its cores and memory, and the computer's verdict (`docs/specs/2026-12-09-workshop-tower.md:146-175`).
- The owner's personal hook outside the repository waits up to 300 s before a heavy command while
  the 1-minute load exceeds the core count (read on this Mac, not in Git).

**Unknown:** how many of the 1,235 polling turns a text-free rule finds (criterion 2 measures it);
whether overlapped minutes are lost minutes (Risk 2); whether sharing Rust build folders between
worktrees would pay; how the owner reads Improve with these kinds.

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | What Atlas borrows (mechanism only) |
|---|---|---|---|
| Content-addressed build caches (Bazel remote caching, https://bazel.build/remote/caching; ccache) | An output is stored under a hash of every input; any builder with the same inputs takes it instead of building | an input missing from the key hands out a wrong output | Part B's first rule, already in `program-cache.mjs`; Atlas only recommends it |
| Leases (Gray and Cheriton, "Leases", SOSP 1989); `lockf` locks the kernel drops when the holder exits | Exclusive use is granted for the run that holds it and ends on its own if the holder dies, so no stale owner blocks others | a holder that outlives its need; a probe-then-use gap where two runs pick the same port | Part B's second rule: take at use time, never assign ahead |
| GNU make's jobserver (https://www.gnu.org/software/make/manual/html_node/Job-Slots.html) | Every recursive build draws from one pool of job tokens, so total parallel work stays near the core count | a tool that ignores the tokens; a pool sized for one build when ten run | Measuring overlap as the symptom a machine-wide pool cures; the proposal names the pool |
| Event notification instead of polling (kqueue, Lemon, USENIX 2001) | A waiter sleeps until the kernel says the thing changed, instead of asking again and again | a notice that never comes, so a timeout is still needed | The waiting-turn habit: one background command whose end is the notice |

New in Atlas's combination: the symptoms are measured from the person's own sessions without
keeping a command, each fix is a reviewable note judged later by the same figure, and the cure that
a note cannot give is named, not hidden.

## Problem and alternatives

**Cause or symptom.** The causes are in tooling: resources assigned ahead, builds not shared,
no machine-wide pool. Sessions see only symptoms: long commands, overlapping commands, turns spent
checking. A habit note cannot make a port free or a build shared; it can make an agent wait its
turn and wait for a notice. So slice 1 measures the symptoms where Atlas already reads them, and
the proposal points to Part B for the cure.

**Ranked by value against cost.**

1. **Waiting turns.** The largest cost measured (about 1,235 turns at about 200K each, some 247M
   tokens re-read in 3 days), cheap: every field is read today and the comparison stays within one
   file. First.
2. **Overlapping heavy commands.** The owner's main complaint (load 104, timeouts), and the only
   pattern that needs more than one session; cost: compare call times across session files, from
   numbers already read. Second.
3. **The same command in several worktrees.** Real (54 builds), but most of those builds ran from
   the MCP launcher and Git hooks, not from a Bash call a session records, and the fix is a shared
   cache, which a note cannot give. Later 1.
4. **A lead session's length.** "New task, new session" already raises past 150K context; adding
   hours and share of the week is copy. Later 3.
5. **Ports, lock waits, error text.** Sessions cannot show them: a port appears only inside command
   or error text, which is never kept; a wait for `lockf` looks like run time. Not measurable
   without a new read; Later 4.

| Option | Gives back | Costs | Verdict |
|---|---|---|---|
| Status quo: fix each cause in this repository by hand | four fixes today | other users get nothing; the owner cannot see a cause come back | loses |
| Workshop live only: show who is running a long command now | the moment of contention | a new field in the fifth exception (whether a call has its result); no weekly cost, Keep or verdict | loses for slice 1; Later 5 |
| A new Harness tab, "Shared resources" | a place named for it | a second proposals machine beside Improve's cap of three; a fifth tab | loses |
| Read leases and ports now | the real cause | nothing lists leases yet, so there is nothing to read; a new read needs its own record | loses until Part B's lease list exists |
| **Two Improve kinds from fields already read; Part B as the recommended pattern** | the symptoms' weekly cost, a note, a judged verdict, and the cure named | one ledger field of numbers | **chosen** |

Existing users: the two kinds compete for the same three places by net share, so a person who
runs one session never sees the overlap kind (it needs two at once) and keeps today's proposals.

## Part A — two Improve kinds (slice 1)

| Proposal | Raised by | Figure per session (`figures.*`) | Weekly cost |
|---|---|---|---|
| Wait for one notice (`waitTurns`) | sessions with 10 or more waiting turns | waiting turns | context tokens of those turns |
| Take turns on heavy commands (`overlap`) | sessions with 2 minutes or more of overlapped long commands | minutes of its long commands that overlapped another session's | those minutes, as a share of turn minutes |

Raising, ranking, the cap of three, Not now, Never, expiry and verdicts are Improve's, unchanged
(spec `:210-252`). A session's figure includes its subagent runs.

**Waiting turn.** An assistant turn with no typed message since the turn before, whose tool calls
are all either a Bash call whose keyed hash already ran earlier in the same file with no Edit,
Write, MultiEdit or NotebookEdit call since that run, a Bash call that only waits or checks
status, or a call to `TaskOutput` or `BashOutput`. A command only waits when each of its parts is
a `sleep` or `wait`, a `gh run view|list|watch` or `gh pr checks|view|status` that reads no log
or comments, or output shaping such as `grep` or `tail`, at least one part is a wait or a status
check, and nothing is written to a file; an `until`, `while` or `if` condition may also probe
(`curl`, `pgrep`). The check decides it in memory from the text it already hashes; the ledger keeps
the turns' number, their context tokens, the first one's time and the rule number, never the
answer per call (`src-tauri/src/harness_improve/analysis/waits.rs`, decision `623539a6`).

**Overlap.** For each long command of a session, the seconds during which at least one long
command of another session file of this repository also ran. Calls in the same file never overlap
each other; a subagent and its parent are different files. A session's figure and cost are clock
time: a stretch in which several of its files overlap at once counts once, so the share of turn
time stays within the turn time it divides by. *Peak* is the most long commands running at one
instant in the last 7 days.

**One ledger field.** Per session file, the start and end times of its long commands, at most 200,
newest kept. They are numbers already read (`reader.rs:370-380`), inside exception sixteen's
"numbers per session file", so no new read and, in this spec's reading, no new record; the lead
adds a record fragment extending `a5248290` if the review reads it as a new field. With them every
check computes overlap over the whole 7-day window, also against files it did not re-read.

**One cause, one proposal.** "Wait for one notice" and "Reuse a command's output" share a cause:
when both are raised only the higher net share shows; either kept note (`atlas-wait-turns.md` or
`atlas-repeat-command.md`) holds both kinds. "Reuse a command's output" keeps its figure, so its
ledger rows and verdicts stay comparable.

**Keep** writes a habit note by Improve's contract (spec `:223-233`): `rules.waitForNotice.*` or
`rules.takeTurns.*`. Repository changes, such as a lock in the repository's scripts, are Later 2
of that spec. The overlap proposal says so in `kinds.overlap.limit` and carries an (i) whose
popover is Part B in three sentences (`info.sharedMachine.*`).

**What sessions alone cannot see**, said in `info.sharedMachine.cannotSee`: which port a run
wanted, whether a long command waited for a lock, why a command failed, the machine's load at the
time, and builds started by hooks or launchers. No new read in slice 1.

**What Workshop shows live:** nothing new in slice 1. Waiting turns appear in Workshop's lane as
tool runs once TW-18's live line ships (`docs/specs/2026-12-09-workshop-tower.md:116-118`); a live
count of long commands running now needs a new field (Later 5); current leases need Part B's list
first (Later 4).

## Part B — the shared-resource model for a repository's tooling

Three rules, in the order a session meets them:

1. **Same inputs, one build, shared by hash.** An output any worktree could rebuild from the same
   sources is stored once under a hash of every input, in a place all worktrees of the clone find
   (the Git common folder), and written by rename so no reader sees half a file.
2. **Exclusive things are leased at use time.** A port, a heavy job's share of the cores, a browser
   run: the run that uses it takes it when it starts, through the operating system (bind to port 0,
   or a kernel lock), and loses it when it ends or dies. A brief, a note or a config never names a
   port or slot ahead.
3. **Everything else stays per worktree.** Installed packages' folders, build output, test results
   and dev servers belong to the worktree that made them and are never read across.

| Resource | Rule | Exists here | Missing |
|---|---|---|---|
| MCP program | 1 | `program-cache.mjs` store, SHA-256 of inputs, rename (`:66-101`) | — |
| Packages | 1 | pnpm's own store; `pnpm install` took 4.2 s in a fresh worktree on 2026-12-12 | — |
| Rust build folders | 3 today | per worktree | unknown whether a shared cache pays (Later 6) |
| Heavy jobs | 2 | `/tmp/atlas-heavy.lock` for the MCP build only (`build-command.mjs:12-24`); the owner's personal load hook | the lock for type checks, test lanes and e2e |
| Ports | 2 | Playwright picks a free pair at start (`playwright-server-owner.mjs:58-79`); `ui:look` binds port 0 (`scripts/design/ui-look.mjs:68-73`) | Playwright probes, then binds: two runs can still pick one pair between the two |
| Browser runs | 2 | none | a lease that bounds how many run at once |
| Who holds what now | — | none | one list of current leases (resource, worktree, start), which `pnpm` could print and Workshop could show (Later 4) |

## Flow

1. When a check reads this repository's sessions, Atlas counts waiting turns per file and stores
   each file's long-command times, as numbers; nothing new is read and nothing is shown.
2. When waiting turns pass the bar in two sessions, Improve shows "Wait for one notice" with its
   figure and cost among at most three proposals; the rail count includes it.
3. When two or more sessions' long commands overlapped for 2 minutes or more each in two sessions
   and the net share is 2% or more, Improve shows "Take turns on heavy commands" with the minutes,
   the peak and `kinds.overlap.limit`.
4. When the person presses the (i) beside `kinds.overlap.limit`, the popover shows Part B's three
   rules and what sessions cannot see; Escape or a press outside closes it.
5. When they press **Keep**, Atlas writes the habit note as for every kind; Since you started adds
   the figure's row and, once enough sessions follow, a verdict.
6. When "Reuse a command's output" is raised in the same check, only the higher of the two shows;
   when either note exists, neither is proposed.
7. **Evidence missing or wrong.** A call without both times makes that session's overlap unknown
   and raises nothing; a session still being written (30 minutes) waits for the next check; when a
   session overlapped only with sessions of another repository, Atlas cannot see it and counts
   nothing (Edge cases).

## States

| State | Website | macOS app |
|---|---|---|
| Any | App-only page (`ce69837e`) | as below |
| Measured, not raised | App-only page | nothing new shows; `figures.waitTurns` and `figures.overlap` rows appear in Since you started only once the kind was raised at any check |
| Wait raised | App-only page | `kinds.waitTurns.title`, `.problem`, evidence columns `evidence.col*` with `evidence.figure.waitTurns`; Keep, Dismiss |
| Overlap raised | App-only page | `kinds.overlap.title`, `.problem`, `.limit`, (i) `info.label`; evidence columns `evidence.col*`, `evidence.figure.overlap` and `evidence.colPeak`; Keep, Dismiss |
| Shared machine popover | App-only page | `info.sharedMachine.title`, `.body`, `.cannotSee`; Escape closes |
| Held by a note | App-only page | neither kind shows while `atlas-wait-turns.md` or `atlas-repeat-command.md` exists; nothing announces it |
| Kept, judged | App-only page | `since.*`, `verdict.*` as for every kind, with `figures.waitTurns` or `figures.overlap` |
| One session at a time | App-only page | overlap is 0 and never raised |
| Overlap unknown | App-only page | a session missing a call time raises nothing; `partial.body` only when a file was unreadable, as today |
| Largest measured | App-only page | 149 sessions in 3 days, peak about 10 long commands at once, 1,235 polling turns: 200 intervals per file |

## Copy

New keys, written into `messages/en/harnessImprove.json` and `messages/ko/harnessImprove.json`
(Korean there); the table shows ICU `other` forms. ja and zh fall back to English until the
localisation pass, as `pnpm messages:coverage` reports.

| Key | Where | English |
|---|---|---|
| `kinds.waitTurns.title` | proposal | Wait for one notice, not by checking again |
| `kinds.waitTurns.problem` | proposal | In {sessions} sessions the agent spent {turns} turns only checking again whether something had finished, {largest} in the largest. Each of those turns re-read the whole conversation: {tokens} in all. |
| `kinds.waitTurns.trigger` | (i), Since you started | Ten turns or more in one session that only check again |
| `kinds.overlap.title` | proposal | Take turns on heavy commands |
| `kinds.overlap.problem` | proposal | In {sessions} sessions, commands of 30 seconds or more ran at the same time as another session's for {minutes}; at the peak {peak} ran at once on this Mac. Builds and tests that overlap slow each other down and can time out. |
| `kinds.overlap.limit` | proposal | A note can make each agent wait its turn; only a shared lock in your repository's scripts makes it certain. The (i) beside this says how. |
| `kinds.overlap.trigger` | (i), Since you started | Commands of 30 seconds or more overlapping another session's |
| `evidence.figure.overlap`, `evidence.colPeak` | proposal | Minutes overlapped · At once (beside Session and Time) |
| `figures.waitTurns` | Since you started | name: Turns spent only checking again; unit: per session |
| `figures.overlap` | Since you started | name: Minutes overlapping another session's long command; unit: per session |
| `info.sharedMachine.title` | popover | How sessions share one Mac |
| `info.sharedMachine.body` | popover | Build output made from the same inputs is built once and kept where every worktree finds it by a hash of those inputs. A port, a heavy build or a browser run is taken by the run that uses it when it starts and given back when it ends; a note or a brief never assigns one ahead. Everything else a worktree makes, such as its packages folder and build output, stays in that worktree. |
| `info.sharedMachine.cannotSee` | popover | Atlas reads only numbers from your sessions, so it cannot see which port a run wanted, whether a command waited for a lock, why a command failed, how busy the Mac was then, or builds that hooks started. |
| `rules.waitForNotice.name` | written on Keep | Wait for one notice |
| `rules.waitForNotice.description` | written on Keep | Do not check again turn after turn while waiting |
| `rules.waitForNotice.body` | written on Keep | To wait for a build, a test run or CI, start one command in the background that ends when the work ends, and go on when its notice arrives. Do not sleep and check again across many turns: each turn re-reads the whole conversation. |
| `rules.takeTurns.name` | written on Keep | Take turns on heavy commands |
| `rules.takeTurns.description` | written on Keep | Do not start a whole-repository build or test while another session runs one |
| `rules.takeTurns.body` | written on Keep | Before a build, a full test run or a type check of the whole repository, check whether this Mac is busy: if the 1-minute load from `uptime` is above the number of cores, run only the checks your change needs, or wait. When the repository's scripts take a shared lock, run heavy commands through it. Hold the lock only while the command builds, and give it back before the tests run, so that no other session waits for your tests. |

No existing key changes.

## Edge cases

- **Zero, one, largest.** No sessions: Improve's Empty. One session at a time: overlap 0. Largest
  measured: 149 sessions in 3 days, about ten agents at once; 200 intervals per file bound the
  ledger, and a file past 200 keeps the newest, counted in What this read as skipped.
- **First run.** The first check backfills intervals from every session file that exists, so
  overlap is judged over the whole window at once.
- **Hangul.** Commands are hashed as UTF-8 bytes, as today; no text is compared or kept.
- **Moved, renamed or unreadable folder.** A moved checkout is a new ledger (Improve's rule); a
  removed worktree's sessions still count while their files exist; an unreadable file is Partial.
- **Two edits at once.** Two sessions in one worktree are two files and can overlap each other;
  two checks never run at once (one check thread, spec `:161`).
- **Other repositories.** Sessions of another repository on the same Mac contend too but sit in
  another ledger; slice 1 does not combine ledgers (Later 7), and `info.sharedMachine.cannotSee`
  does not claim otherwise.
- **Sleep and clock.** A command spanning the Mac's sleep counts as long, as Improve's long-call
  kind does today; times come from one Mac's clock.
- **Offline.** Nothing changes; nothing is sent.

## Out of scope

- Reading ports, lock files, process lists or error text for Improve: a new read needing its own
  record (Later 4, 5).
- Writing a lock, a cache or a script into the person's repository: Improve's Later 2.
- Combining several repositories' ledgers into one machine view: Later 7.
- Codex sessions: Improve reads Claude Code only.
- Building Part B's missing rows in this repository: repository tooling work the lead schedules,
  not this product slice.

## Acceptance criteria

1. **The moment.** On the owner's Mac, a capture of Improve before the build; then the installed
   app over their real sessions shows at least one of the two kinds; a recording shows them
   reading it and, within ten seconds, saying what it counts and what Keep writes, then opening the
   (i) and naming one Part B rule. The pull request quotes them (installed-app walk).
2. **Waiting turns, counted right.** Fixtures in `src-tauri/src/harness_improve/analysis/tests/`:
   a rerun of a hash with no edit between counts; one after an Edit does not; a `TaskOutput` turn
   counts; a turn with any other tool does not; a typed message ends a run; 9 waiting turns raise
   nothing and 10 do. On the owner's last 3 days the count is within 25% of the lead's text-based
   count (1,235), or the pull request names the difference and Risk 1's probe decides.
3. **Overlap, counted right.** Fixtures: two files with 60 s commands sharing 30 s give 0.5 minutes
   each; a 29 s command and a background command count nothing; two calls in one file never
   overlap; a file the check did not re-read still overlaps through its stored intervals; three
   files at once give peak 3; the 201st interval keeps the newest 200.
4. **Numbers only.** `no_planted_text_leaves_any_improve_store` extended with planted commands,
   ports and paths inside long commands: no text, port or path appears in any ledger file, log,
   error or page payload; intervals are integers.
5. **One cause, one proposal; old kinds unchanged.** With "Reuse a command's output" and "Wait for
   one notice" both over the bar, one shows; `atlas-repeat-command.md` holds both and so does
   `atlas-wait-turns.md`. Over the existing fixtures, the five kinds' figures and findings are
   byte-identical to before (Rust tests).
6. **Keep and Undo.** Keep writes each note with the catalogue text in English and Korean; Undo
   leaves memory byte-identical; the figure row and a verdict appear in Since you started
   (`tests/e2e/harness/harness-improve.spec.ts`).
7. **The popover fits and the website stays app-only.** At 1040 and 1512 px, en and ko, the overlap
   proposal and its popover show without clipping and Escape returns focus to the (i)
   (`pnpm ui:look`); `/en/architecture/?view=improve` in a browser shows the app-only page
   (`tests/e2e/gateway/app-address-in-a-browser.spec.ts`).
8. **Recovery.** Deleting `harness-improve/` and checking again rebuilds the same waiting-turn and
   overlap proposals from the session files that still exist (Rust test).

## Risks

1. **The text-free waiting rule misses most polling** (a sleep whose length changes each time, a
   different `gh run view` id). Probe: criterion 2 on the owner's files. Under half of the
   text-based count: Later 8, a one-bit "this command waits" kept per call under its own record.
2. **Overlapped minutes are not lost minutes**, so the figure moves without anything getting
   faster. Probe: in the pull request, for commands run both alone and overlapped in the owner's
   window (one check, in memory, within each file), compare median durations; under 20% slower
   when overlapped, drop the overlap kind before merge.
3. **A note cannot cure contention**, so "Take turns" reads No change and the person loses faith in
   Improve. Answer: `kinds.overlap.limit` says only a lock makes it certain and the (i) gives the
   pattern; a No change verdict on this kind makes Improve's Later 2 (repository writes) next.

## Later

1. **The same command in several worktrees**, comparing hashes across files within one check; next
   when Improve's Later 2 can write the shared cache it would recommend.
2. **Part B's lock for type checks, test lanes and e2e in this repository**, as tooling; next now,
   by the lead, because load 104 recurs without it.
3. **A lead session's hours and share of the week** in "New task, new session"'s evidence; next
   when that kind is raised for a session over 8 hours.
4. **A lease list** (resource, worktree, start) in the Git common folder, printed by a `pnpm`
   command, then shown in Workshop's This computer under its own record; next once rule 2 covers
   heavy jobs and browser runs.
5. **Workshop: long commands running now**, from whether a call has its result, extending the
   fifth exception under a record; next when the overlap kind reads Helped.
6. **A shared Rust build cache across worktrees**; next when a measurement shows per-worktree Rust
   builds over 10% of a day's CPU.
7. **One machine view across connected repositories' ledgers**; next when a person connects two.
8. **A one-bit waiting classification per command**, under a record; next if Risk 1's probe fails.
   Built 2026-12-12 as a classification in memory whose answer per call is never kept (`623539a6`).

## Owner question

None. Decided: slice 1 lives in Improve, because only Improve has history, a weekly cost, Keep
and a verdict; Workshop shows live state once Part B's lease list exists (reverse: build Later 5
first). No new read (reverse: Later 4 or 8 under a record).

## Revisions

- 2026-12-12: first draft.
- 2026-12-12: slice 1 built. Note names follow Improve's kebab-case files (`atlas-wait-turns.md`,
  `atlas-overlap.md`, `atlas-repeat-command.md`). Risk 1 on the owner's last 3 days: the text-free
  rule counted 187 waiting turns against 924 by a text pattern over the same files (1,235 in the
  lead's wider count), under half, so Later 8 is the next step for this kind. Risk 2: grouping
  commands by their first two words, overlapped runs took a median 20.4% longer within one file
  (92.2 s against 67.7 s, 28 groups) and 13.4% across files (37 groups); the kind stays. 779 of 934
  long commands overlapped another session's; the peak was 11 at once.
- 2026-12-12: Later 8 built. A Bash call that only waits or checks status now counts toward a
  waiting turn on its first run, decided in memory where the check hashes the command; the answer
  per call is never kept (`623539a6`). On the owner's last 3 days, re-measured over the same files: 599
  waiting turns against 190 by the text-free rule alone and 1,039 by the text pattern (58%; 65% of
  slice 1's 924). The text pattern also counts a session's first turn, turns right after a typed
  message, `TaskStop` and any command naming `sleep`, such as a build that sleeps first. Of 20
  counted turns read by shape, 2 read a failed run's log (`gh run view --log-failed`), which now
  counts as work; a second 20 showed only waits and status reads, one of them listing several
  runs' jobs, which may be diagnosis.
- 2026-12-12: review fixes. A row records the waiting rule it was counted under; an earlier row is
  read once more, an earlier waiting-turn Keep reads Not enough history, and a gone file's earlier
  row leaves its waiting figure unknown, so a baseline counted by fewer rules never reads Worse.
  The classifier reads substitutions inside double quotes, and counts as work `curl` sending or
  saving, `sort -o`, `>&` into a file and `gh … -c`/`-w`. Re-measured on the owner's last 3 days:
  607 waiting turns against 1,067 by the text pattern.
- 2026-12-12: the overlap cost summed each parallel subagent's overlap, so eleven at once counted
  eleven times against the lead session's turn time and a proposal read 137% of it; a session's
  overlap is now its clock time, shared among its files by their own overlap.
- 2026-12-12: findings record the rule their weekly starting points were counted under
  (`FIGURE_RULE`); one kept from an earlier rule is counted again at the next check, so a
  starting point is never set against weeks counted another way.
- 2026-12-19: status set to historical. Slice 1 and Later 8 built 2026-12-12 with review fixes; the rest is named as Later.
- 2027-01-02: `rules.takeTurns.body` says to hold the lock only while the command builds. Held to the
  end of the tests, it made every other session of this repository wait
  (`docs/improvements/checks/only-the-build-takes-a-turn.md`).
