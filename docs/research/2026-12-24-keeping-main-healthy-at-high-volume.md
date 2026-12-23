---
title: What other busy projects do to merge fast and keep main healthy
doc_type: research
status: current
area: process
date: 2026-12-24
---

# What other busy projects do to merge fast and keep main healthy

**Question.** Which techniques do other very busy open-source projects use to keep
merging fast and `main` healthy, beyond those in our first study, and what effect
did each have? And what do busy projects run on the developer's or agent's own
computer before a push, and what do they leave to CI?

**Answer.** The best-measured gains are on Windows: moving temporary files to the
runner's fast drive cut pip's test jobs by 11 to 28% on free runners (S23), and
building once, then sharing the result between test machines, cut one of Codex's
slow lanes from 47–55 to 31–35 minutes (S15). For a red `main`, PyTorch and
ClickHouse now let an AI name the guilty change, but only after proof that the
failure is real, because most red patterns are not one change's fault (S2, S10).
Before a push, none of the fifteen projects we looked at runs its test suite in a
Git hook: hooks check format and lint, or nothing, and tests stay with CI.

"They measured" is a figure the project published. "We measured" means our own
query of a public interface on 23 or 24 December 2026 (S47); the commands stand at
the end. "Claimed" means a statement without a method. The first study covers Orca,
OpenClaw, Rust, Kubernetes, LLVM, Chromium, nixpkgs, Zed and Home Assistant, and
is not repeated here.

## The projects

Merged from 14 to 20 December 2026, we measured (S47):

| Project | Merged | Why it is here |
|---|---|---|
| Firefox | 2,126 commits on its integration branch | Chooses tests by failure history |
| ClickHouse | 2,068, of which 569 by its own agent and 549 backports | Agent finds the cause of a red `main`; new tests are repeated and proven |
| Kibana | 841, of which 204 backports | Agents repair flaky tests, other agents check the repair |
| Sentry | 758 | Chooses tests by coverage, and publishes what slipped through |
| PyTorch | 434 | Automatic revert |
| Codex | 391 | Rust, agents, the most detailed Windows work |
| uv | 247, of which 40 by its own bot | Rust, Windows, agents sort failures and repair conflicts |
| Bun | 241 | Most open changes from one agent account; Windows test packing |

Next.js (171) and Flutter (249) add one technique each. PostHog and CockroachDB
were dropped: neither public repository has changed since early December. ClickHouse,
Bun, Codex and uv are closest to us, because agents do much of the work.

## Making Windows tests fast

**1. Put temporary files on the fast drive.** Free Windows runners have a slow
system drive and a faster `D:`. pip points its temporary folder at `D:`. Averages of
100 earlier runs against the first five after: 17:35 to 12:41, 15:00 to 10:44, 11:15
to 9:53 and 10:44 to 9:32 (they measured, December 2024, S23; the percentages are
ours). A special "Dev Drive" was slower than plain `D:` for them. uv saw a smaller
gain, 5:44 to 5:12, in the pictures of a change whose title says 27%, and a later
try on a free runner with `D:` was mixed; its full tests were too slow there (S21).
*Needs:* one step in the workflow. *Risk:* GitHub has changed this drive several
times. It was taken away and given back in 2025. A new file system planned for 30
November 2026 was undone on 2 December, says a GitHub contributor (S24). *Fits us:*
yes.

**2. Build once, run on several machines.** Codex packs the compiled tests into one
archive and replays it on four machines, so no machine compiles again. The Windows
on Arm lane went from 47–55 minutes (three runs) to 31–35 (two runs; they measured,
S15). Part of that gain came from compiling on a faster machine. The test tool's
manual says the target needs the same source revision but no Rust compiler, and that
tests with build-time paths in them may break (S31). *Needs:* the `nextest` tool and
one upload. *Fits us:* yes, if our Windows machines each compile the same code today.

**3. Compile Windows programs on Linux, use Windows only to run tests.** Codex's
Windows test job took 28:12 built on Windows and 9:16 built on Linux machines (they
measured, one run each, S14). A full native run stays, after the merge. Bun has built
all its Windows programs on Linux since May, and gives no time saved (S12). *Cost:*
Codex uses paid remote machines, and left some tests out for a month (S14). Bun had
to repair two real bugs and lost an optimisation (S12). The tool exists for normal
Rust projects (S32), but Tauri's own guide calls this route less tested and a last
resort (S33). In six of Codex's pull requests in June, its four Windows machines took
4 to 15 minutes each and its Linux tests 4 to 6 (we measured, S47), so this does not
make Windows as quick as Linux. *Fits us:* as a trial only.

**4. Split tests by Windows' own timings.** Bun shares test files between machines
by recorded duration, longest first. Windows on Arm had been packed with the timings
of another system and finished last in 46 of 47 builds; with its own, the slowest
part fell from 922 to 673 seconds in a replay (they measured, S11). *Needs:* one file
of durations, renewed on a schedule. *Fits us:* yes.

**5. Run the quick, steady test files together.** Bun runs files that are fast and
were never flaky in the last 300 builds as one parallel group, and the rest one by
one. A failing file runs again alone. The average Windows part fell from 8.6 to 6.0
minutes, and from 9.9 to 7.3 on Arm (they measured, one build each, S11). Codex did
the reverse for heavy tests: at most two at a time, plus one retry, and Windows
timeouts fell from 5 to 0 (they measured, one run, S15). *Fits us:* yes, for
whichever of our tests still run one at a time.

**6. Give each chosen test to one system.** When Firefox picks tests, it spreads some
groups over systems instead of running them on all, cheapest system first (S5). No
effect on Windows alone is published. *Fits us:* only for tests that touch nothing
of the operating system.

## Choosing and ordering tests

- **By failure history.** Firefox trains a model on which tests failed when which
  files changed. It ran 70% fewer test tasks than its earlier method (they measured,
  in 2020, S4). Today every 20th push, or one every four hours, runs everything
  (S5). *Needs:* years of history and a service. *Fits us:* the regular full run
  does; the model does not.
- **By coverage.** Sentry and ClickHouse record which lines each test touches and
  pick from that (S9, S19). ClickHouse adds tests that failed earlier in the same
  pull request (S9). Neither publishes the time saved.
- **Finding what the choice cannot see.** This is the part worth learning. Sentry
  names five cases where a test chosen away broke `main`. Such tests start another
  program, read source files, or walk a list filled at start-up. Since 19 December a
  scan finds them and always runs them (S19). If the list of changed files is cut
  short, everything runs (S19). No effect is published yet.
- **Trying a choice in silence first.** Kibana works out what it would run on `main`
  but still runs everything, and compares (S18). No result is published.
- **Changed tests first.** Bun runs the tests a change edits before the others (S13).
  No effect given.

## Stopping flaky tests before they land

- **Repeat what is new.** Next.js runs every new or changed test file three times at
  once, with no retry (S25). ClickHouse repeats them many times with random settings
  (S9). In the first 20 days of December that job found a failure in 470 of the 3,457
  pull requests it ran on, 13.6% (we measured, S10). We cannot say how many of those
  were real flaky tests. A study of 55 Java projects is reported to find that 75% of
  flaky tests were flaky from the day they were added, and that 85% would be caught
  by checking new and edited tests; we saw this only in a search result, so it is
  unconfirmed (S34). *Fits us:* yes; it costs a few runs of the changed files.
- **Prove that a repair's test can fail.** ClickHouse runs the new test on the old
  program and demands a failure (S9). 330 of 1,680 pull requests had a failing row
  there, 19.6% (we measured, S10). Bun asks its agents for the same proof on the
  released version (S44). *Fits us:* very well, because a test that cannot fail is an
  easy mistake for an agent. The cost is one extra run of one test.
- **Repair instead of hiding.** ClickHouse never mutes and never repeats a failed
  test on its own. It says about 700 repairs in two months took it from about 200
  findings a day to 3 to 5 in ten million tests (claimed; the two figures use
  different units, S6). Commits on its `main` with any failure in the main test group
  fell from 46% in November 2025 to 13% this December (we measured, all failures, not
  only flaky ones, S10).
- **Let agents repair, and let another agent check.** In Kibana one agent proposes a
  repair, another runs it up to 30 times and refuses repairs that only weaken the
  test, and a third learns from repairs that did not hold (S17). Of 1,720 such pull
  requests since June, 1,060 were merged and 576 closed; 210 issues carry the label
  for a repair that did not hold. Open failed-test issues went from 2,471 in June to
  316 (we measured, S47). We did not check how many were closed for other reasons.
  ClickHouse keeps a repair marked "verifying" until `main` has been clean for two
  days (S7).
- **A list alone does not last.** Bun let only listed files retry, and took that back
  after four days because flaky tests not yet listed failed good builds. Now all may
  retry, and an unlisted one that passes on a retry is reported as new (S13).
  Flutter opens an urgent issue when a test is flaky in 2% of runs (S26).

## When main turns red

**PyTorch reverts by itself.** It looks for a test that was green on older commits
and is red on newer ones, then runs the job again on both sides before it acts
(S1). That step matters: in their test on 26,993 commits, the plain pattern fitted
2,566 times and only 12.3% of those ended in a revert (they measured, S2). Since
April an AI also reads the change and the log, without write access, and must say
related, not related, infrastructure, or unsure (S3). From 1 September to 20 December
it made 115 reverts. In four cases we timed, 48 to 146 minutes passed from merge to
revert (we measured, S47). One open issue switches it off, and that has been used
after doubtful reverts (S1). No accuracy is published.

**ClickHouse asks an agent every hour.** A test that failed on two or more commits in
a day goes to an agent with no credentials, which names the change and its confidence
(S8). Limits: two reverts a run, nothing older than three days, only clean reverts.
The change is also reopened as a draft so nothing is lost. Of 1,626 investigations,
538 blamed a merged change, 674 did not, 394 were undecided and 20 failed (we
measured, S10). Nine of 19 bot reverts were merged. One took under two hours, and a
person undid it two days later (we measured, S47). On 19 December they made the
revert itself pass CI, because an unchecked one had broken another check (S8).

**A label is the simple form.** At Sentry and Flutter a person puts a label on a merged
pull request, and a bot makes the revert (S20, S26). 26 of Sentry's 6,863 merges from
October to 20 December carry it, 0.4% (we measured, S47). No time saved is published.

*Fits us:* the finding part, as advice, with a draft revert for the owner. Merging
reverts automatically gains little for one owner and adds a new way to be wrong.

## Telling a broken runner from broken code

uv gives each failed run to an agent that can only read. It answers in a fixed form:
flaky or real, and new, already known, or nothing to do. A separate job, which the
agent cannot reach, repeats flaky runs at most three times. A run with both kinds
counts as real (S22). It has run 3,469 times (we measured, S47); no accuracy is
published. PyTorch added "infrastructure" as its own answer after a week in which
nearly all failures its AI called garbage came from machines (they measured, S3).
Bun marks each failure as new or also seen on `main` (S44). *Fits us:* yes. Start with
fixed rules, such as no runner taken or a failed download, and ask an agent only about
the rest.

## Stacks, conflicts and limits on open work

- **Stacked pull requests** are in GitHub for all plans since 6 October 2026. GitHub
  claims 9% more merged code and 5% better time to merge for projects that use them,
  without a method (S27). Each part runs its own checks (S28). That is the opposite of
  our small changes joined for one test run.
- **Conflicts.** uv lets an agent redo a branch that conflicts, with only focused
  checks, and another job pushes it (S22). It ran 1,834 times; of the last 100, 75
  ended well (we measured, S47). Its agents may update only one package at a time in
  the lock file (S22). Codex tells Git never to blend one generated file, so it must be
  made again (S16). Sentry keeps one shared file that conflicts on purpose when two
  changes add a database step (S20). None publishes an effect.
- **Open work.** Bun has 2,142 open pull requests, 1,055 from its agent (we measured,
  S47). It closes the agent's idle ones after 90 days, and once folded 597 into one
  change of 699 files, which needed repairs afterwards (S13). We found no project with
  a firm limit on open agent work, and no measured effect.
- **Review of agent work.** ClickHouse uses a fresh session and a model from another
  maker, tied to the exact commit, and a maintainer decides. 86.5% of its agent's
  decided pull requests were merged (they measured, S7). Bun wrote its review rules
  from some 2,500 earlier pull requests, with no effect given (S44).
- **Caches on free runners.** GitHub gives 10 GB for each repository, drops what is
  unused for seven days, and lets a pull request read `main`'s cache but not the
  reverse (S29). So only `main` should save. Bun's saving of 1 GB per Windows machine
  comes from its own machine images (S12), not from GitHub's standard ones (S30).

## What runs on the own computer, and what is left to CI

| Project | Hook | When | What it runs | Told to agents |
|---|---|---|---|---|
| Orca | On after install | Commit | Lint and format, staged files only (S35) | One gate before push: types, lint and close tests. Never skip hooks (S35) |
| OpenClaw | On after install | Commit | Only a guard for private text (S37) | Touched tests with one worker; the wide gate is optional; CI owns the rest (S37) |
| Home Assistant | On after the set-up script | Commit | Format, lint, spelling, types, generated files; no tests (S42) | More than people: set up each worktree, run all hooks on the branch's files at the end (S42) |
| Sentry | How it is installed was not checked | Both | Commit: format and lint. Push: Python types and unused code (S19) | Run that tool before finishing; single test files, never the whole suite (S19) |
| Rust | Opt-in | Push | Style check only; says how to skip (S38) | Nothing found |
| LLVM | Opt-in | Push | Sanity check of the commits (S39) | Nothing found |
| Chromium | Always | Upload | Scripts that check the changed files (S40) | Always build what was edited (S40) |
| Firefox | Opt-in | Either | Lint; worktrees share one hook (S45) | Run picked tests; ask before using CI (S45) |
| ClickHouse | Opt-in | Push | Only refuses generic author names (S46) | Nothing about tests found |
| Kibana | Opt-in | Commit | Lint and file names (S48) | One script for tests, types and lint of the change; never all types (S48) |
| PyTorch | None | None | Nothing automatic (S43) | Lint before each commit (S43) |
| Zed | None found | None | Nothing automatic (S41) | Use its lint script (S41) |
| Bun | None in Git | None | Nothing for people (S44) | Format after every edit; wrong commands refused; push only after the touched test passes (S44) |
| Codex | None found | None | Nothing automatic (S16) | One change notes that no tests were run locally, by its own rule (S15) |
| uv | None found | None | Nothing automatic (S22) | Single tests; check from Unix that Windows compiles (S22) |

**Skipping.** Rust's hook tells people how to skip it (S38). Orca forbids skipping
(S35). We found no rule in the others.

**Times.** Bun asks for one second a test and ten a file (S44), OpenClaw for under
five seconds a file (S37). No project states a budget for the hook itself.

**Who published an effect.** Only Orca, and it is close to our case: many agents on
one machine (they measured, S36).

- Two thirds of 285 agent sessions ran the gate more than once. 57 runs came right
  after a pass. Repeated type checks alone cost about 400 minutes in 21 days.
- Testing only what imports the changed file directly, not everything reachable, took
  one replayed gate from 482 to 118 seconds on a busy machine. All 931 direct
  importers were found; CI still ran everything.
- On a very busy machine a commit hook took 72 seconds against 1.5 without it.
- A new worktree that starts with the results of an old one checks types in 3.6
  seconds, not 9.3.
- Leaving too much to CI also failed. Among 61 pull requests red on their first run,
  the causes were partial checks, old checks and skipped hooks; 70 of 825 commit and
  push commands skipped the hook.

OpenClaw shows the direction too. Its hook held a full check in March and only a text
guard now (S37). It gives no figure.

**A sensible split for one owner with many agents on one Mac.** This is our judgement.

| Moment | On the Mac | Why |
|---|---|---|
| While editing | The touched test file, one or two workers | It is the only fast answer |
| Commit | Format and lint of staged files, a few seconds, one core | Cheap, and it keeps style out of review |
| Once before push | Types for the parts touched, and tests that import the change directly | Aims at first-run failures without the whole set |
| In CI | Everything wider: all affected tests, Windows, Linux, macOS, browser and full runs | It has 20 machines; the Mac is one |

Three rules make it hold. First, one place on the whole Mac hands out turns, so two
heavy checks never run at once. Second, a pass is stored by content and shared between
worktrees, so the same tree is not checked twice. Third, no agent skips the hook; when
the hook is slow, repair the hook.

## What we would adopt, in order

**1. Temporary files on `D:` for Windows.** *Cost:* one workflow step, with a fallback
when the drive is missing. *Measure:* median and slowest tenth of each Windows job for
the 50 runs before and after. *Drop it if* the median gains less than 5%, or tests fail
because of the drive.

**2. Build Windows tests once, and split them by Windows' own times.** *Cost:* a change
to the test workflow, a duration file, and repairs to tests with fixed paths.
*Measure:* time from start to the last Windows job, and total Windows minutes. *Drop it
if* the upload and the wait for the build cost more than the saved compiling. Compiling
on Linux comes only after this, as a trial beside the normal job. It ends if any test
passes there and fails on native Windows.

**3. Repeat new and changed tests, and prove a repair's test on the old code.** *Cost:*
one small job: three repeats at first, on Linux, and on Windows only for files that
touch the system. *Measure:* tests put in quarantine within 30 days of landing, before
and after, and how often the job stops a good change. *Drop it if* after 200 pull
requests it has caught nothing, or if more than half its stops are wrong.

**4. Guard our choice of affected tests.** A scan marks tests that start programs, read
source files or walk lists, and those always run; a full run on `main` shows what was
missed. *Cost:* one script and its test. *Measure:* failures on `main` that the pull
request had skipped, counted each week. *Drop the scan if* a month of full runs shows
no such miss.

**5. One turn at a time on the Mac, and one narrow gate before push.** *Cost:* a queue
shared by all worktrees and a store of passes, on top of the affected checks we have.
*Measure:* gate time at the median and the slowest tenth, gates run on an unchanged
tree, and the share of pull requests red on their first CI run. *Drop the narrow choice
if* that share rises by more than three points.

**6. A finder for a red `main`, as advice.** Fixed rules first name machine failures;
then a rerun; then a read-only agent names the change and prepares a draft revert that
must pass CI. *Cost:* the largest piece here, plus model use for each red run.
*Measure:* time from first red to green, and how often the owner agrees with the answer,
for a month without any action. *Drop it if* fewer than eight in ten named changes are
right, or `main` is red too seldom to need it.

## What to skip

- **A learned model for tests** (S4). It needs history and a service we do not have.
- **Reverts that merge themselves** (S1, S8). Even the largest projects keep limits, and
  most red patterns were not one change's fault.
- **Stacks** (S28), while every part costs its own run. We join small changes for one.
- **Own machine images and paid remote building** (S12, S14). Not on free runners.
- **Muting by a list alone** (S13), and one large clean-up change of many agents' work
  (S13).
- **A full local gate.** Orca required it on 2 November and narrowed it on 20 November
  (S36).
- **Dropping slow tests from pull requests.** Bun did so on macOS and went back after 18
  days, because a change could break a skipped test and stay green (S13). Our hourly
  macOS run has the same weakness.

## What stays unproven

- Codex's Windows gain rests on one run each way, and part of its work moved out of
  public view in summer. In June its native job on `main` took 5 to 7 minutes, quicker
  than the split one, and we do not know why; stored results are likely. Only a trial
  on our own code settles it.
- pip's gain is two years old and for Python tests that write many small files. Ours may
  gain less.
- We found no figure for how often an automatic revert hits the wrong change.
- The study behind repeating new tests was not opened. A person could read the paper.
- Effects of conflict repair by agents, generated-file rules and limits on open work are
  not published anywhere we looked. Dependency updates gave almost nothing. This is the
  thinnest part of the study.
- Whether a stack repeats its checks after an automatic rebase is not in GitHub's page.
- Web pages were read through a tool that summarises them. A second reader compared the
  figures from S4, S6, S7, S13, S23 and S36 with their pages and found them right. The
  700 repairs of S6 include repairs of the test machines, not only of tests.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [PyTorch autorevert documents](https://github.com/pytorch/test-infra/tree/main/aws/lambda/pytorch-auto-revert) | PyTorch, undated | 2026-12-24, part, api | BSD-style; ideas only | How a revert is decided, and the switch | ours | rule |
| S2 | [PyTorch backtests, 6887](https://github.com/pytorch/test-infra/pull/6887) and [6853](https://github.com/pytorch/test-infra/pull/6853) | PyTorch, 2025-07 | 2026-12-24, part, api | BSD-style; facts only | Share of red patterns that were reverted | ours | measured |
| S3 | [PyTorch AI advisor, 7908](https://github.com/pytorch/test-infra/pull/7908) and [8213](https://github.com/pytorch/test-infra/pull/8213) | PyTorch, 2026-07-09 | 2026-12-24, part, api | BSD-style; facts only | The answers it may give; the week of machine failures | ours | measured |
| S4 | [Testing Firefox with machine learning](https://hacks.mozilla.org/2020/07/testing-firefox-more-efficiently-with-machine-learning/) | Mozilla, 2020-07 | 2026-12-24, part | CC BY-SA 3.0 | How tests are learned; the 70% | ours | measured |
| S5 | [Firefox test choice files](https://github.com/mozilla-firefox/firefox/tree/main/taskcluster/gecko_taskgraph) | Mozilla, undated | 2026-12-24, part, api | MPL-2.0; ideas only | Full runs, spreading over systems | ours | rule |
| S6 | [Agentic coding at ClickHouse](https://clickhouse.com/blog/agentic-coding) | Alexey Milovidov, 2026-07-14 | 2026-12-24, part | No licence found; facts only | No muting, and the fall in findings | ours | asserted |
| S7 | [Meet GroeneAI](https://clickhouse.com/blog/meet-groeneai-our-autonomous-contributor-to-clickhouse) | ClickHouse, 2026-10-29 | 2026-12-24, part | No licence found; facts only | Agent's results, review, two clean days | ours | measured |
| S8 | [ClickHouse revert job](https://github.com/ClickHouse/ClickHouse/blob/master/ci/jobs/revert_ci_regressions.py) and [change 143649](https://github.com/ClickHouse/ClickHouse/pull/143649) | ClickHouse, 2026-12-19 | 2026-12-24, part, api | Apache-2.0 | How a cause is found; limits | ours | rule |
| S9 | [ClickHouse test jobs](https://github.com/ClickHouse/ClickHouse/blob/master/ci/jobs/functional_tests.py) and [test choice](https://github.com/ClickHouse/ClickHouse/blob/master/.claude/docs/relevant_tests.md) | ClickHouse, undated | 2026-12-24, part, api | Apache-2.0 | Repeats, proof on the old program, coverage | ours | rule |
| S10 | [ClickHouse public CI database](https://play.clickhouse.com/?user=play) | ClickHouse, undated | 2026-12-24, part, api | Public read-only access; no terms found | Our counts of failures and verdicts | ours | measured |
| S11 | [Bun, parallel group 36175](https://github.com/oven-sh/bun/pull/36175) and [timings 41070](https://github.com/oven-sh/bun/pull/41070) | Bun, 2026-09-01 | 2026-12-24, full, api | MIT core, LGPL parts; facts only | Windows times before and after | ours | measured |
| S12 | [Bun, built on Linux 31431](https://github.com/oven-sh/bun/pull/31431) and [stored packages 34438](https://github.com/oven-sh/bun/pull/34438) | Bun, 2026-07-19 | 2026-12-24, part, api | MIT core, LGPL parts; facts only | Cross-building and its costs; 1 GB saved | ours | measured |
| S13 | [Bun, skipping undone 41205](https://github.com/oven-sh/bun/pull/41205), [retry list 41204](https://github.com/oven-sh/bun/pull/41204), [597 folded 44968](https://github.com/oven-sh/bun/pull/44968), [changed first 24463](https://github.com/oven-sh/bun/pull/24463) | Bun, 2026-10-14 | 2026-12-24, part, api | MIT core, LGPL parts; facts only | What was tried and taken back | ours | asserted |
| S14 | [Codex, Windows tests built on Linux 20585](https://github.com/openai/codex/pull/20585) | OpenAI, 2026-05-01 | 2026-12-24, part, api | Apache-2.0 | 28:12 against 9:16, and the cost | ours | measured |
| S15 | [Codex, one archive 23358](https://github.com/openai/codex/pull/23358) and [heavy tests 23253](https://github.com/openai/codex/pull/23253) | OpenAI, 2026-05-20 | 2026-12-24, full, api | Apache-2.0 | Lane times; timeouts; no local tests | ours | measured |
| S16 | [Codex attributes file](https://github.com/openai/codex/blob/main/.gitattributes) | OpenAI, undated | 2026-12-24, full, api | Apache-2.0 | A generated file Git may not blend; its top folder lists no hook files | ours | rule |
| S17 | [Kibana flaky test workflows](https://github.com/elastic/kibana/blob/main/.github/workflows/flaky-fix-verifier.md) | Elastic, undated | 2026-12-24, part, api | Elastic, SSPL or AGPL; ideas only | Repairing, checking and learning agents | ours | rule |
| S18 | [Kibana silent trial 297348](https://github.com/elastic/kibana/pull/297348) | Elastic, 2026-10-13 | 2026-12-24, part, api | Elastic, SSPL or AGPL; ideas only | Compare the choice before using it | ours | rule |
| S19 | [Sentry test choice 113247](https://github.com/getsentry/sentry/pull/113247), [scan 135438](https://github.com/getsentry/sentry/pull/135438), [long lists 129917](https://github.com/getsentry/sentry/pull/129917), [agent file](https://github.com/getsentry/sentry/blob/master/AGENTS.md), [hooks](https://github.com/getsentry/sentry/blob/master/.pre-commit-config.yaml) | Sentry, 2026-12-19 | 2026-12-24, part, api | Source-available, not open; ideas only | What slipped through, the scan, local checks | ours | asserted |
| S20 | [Sentry revert label](https://github.com/getsentry/sentry/blob/master/.github/workflows/fast-revert.yml) and [database step file](https://github.com/getsentry/sentry/blob/master/migrations_lockfile.txt) | Sentry, undated | 2026-12-24, part, api | Source-available, not open; ideas only | One-label revert; conflict on purpose | ours | rule |
| S21 | [uv, temporary folder 6680](https://github.com/astral-sh/uv/pull/6680) and [free runner 10180](https://github.com/astral-sh/uv/pull/10180) | Astral, 2025-01-17 | 2026-12-24, full, api | Apache-2.0 or MIT | Windows times on two drives | ours | measured |
| S22 | [uv failure question](https://github.com/astral-sh/uv/blob/main/agents/prompts/diagnose-workflow-failure.md), [conflict question](https://github.com/astral-sh/uv/blob/main/agents/prompts/rebase-pull-request.md), [agent file](https://github.com/astral-sh/uv/blob/main/AGENTS.md) | Astral, undated | 2026-12-24, part, api | Apache-2.0 or MIT | Sorting failures; repairing conflicts; local rules | ours | rule |
| S23 | [pip, temporary files on D: 13129](https://github.com/pypa/pip/pull/13129) | pip, 2024-12-29 | 2026-12-24, full, api | MIT | Averages before and after | ours | measured |
| S24 | [Runner images: file system change 15315](https://github.com/actions/runner-images/issues/15315), [drive returned 12744](https://github.com/actions/runner-images/issues/12744) | GitHub, 2026-11-12 | 2026-12-24, part, api | MIT repository; GitHub terms | The history of the drive | ours | asserted |
| S25 | [Next.js new-test script](https://github.com/vercel/next.js/blob/canary/scripts/test-new-tests.mjs) | Vercel, undated | 2026-12-24, part, api | MIT | Three runs, no retry | ours | rule |
| S26 | [Flutter submit bot](https://github.com/flutter/flutter/blob/main/docs/infra/Landing-Changes-With-Autosubmit.md) and [flakiness](https://github.com/flutter/flutter/blob/main/docs/infra/Reducing-Test-Flakiness.md) | Flutter, undated | 2026-12-24, part, api | BSD-3-Clause | Revert label; the 2% line | ours | rule |
| S27 | [Stacked pull requests for all](https://github.blog/changelog/2026-10-06-stacked-pull-requests-generally-available) | GitHub, 2026-10-06 | 2026-12-24, part | GitHub terms; facts only | The 9% and 5% | ours | asserted |
| S28 | [Stacked pull requests reference](https://docs.github.com/en/pull-requests/reference/stacked-pull-requests) | GitHub, undated | 2026-12-24, part | CC BY 4.0 | Each part runs its checks | ours | rule |
| S29 | [Dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching) | GitHub, undated | 2026-12-24, part | CC BY 4.0 | Size, age and who may read | ours | rule |
| S30 | [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) | GitHub, undated | 2026-12-24, part | CC BY 4.0 | What free machines there are | ours | rule |
| S31 | [Archiving and reusing builds](https://nexte.st/docs/ci-features/archiving/) | nextest, undated | 2026-12-24, part | CC BY 4.0 | What the second machine needs | ours | rule |
| S32 | [cargo-xwin](https://github.com/rust-cross/cargo-xwin) | cargo-xwin, undated | 2026-12-24, part, api | Licence not detected; Microsoft kit terms apply | Windows builds from Linux exist | ours | asserted |
| S33 | [Tauri Windows installer guide](https://v2.tauri.app/distribute/windows-installer/) | Tauri, 2026-12-22 | 2026-12-24, part | CC BY or MIT | Its warning about this route | ours | asserted |
| S34 | [Longitudinal study of flaky tests](https://2020.splashcon.org/details/splash-2020-oopsla/78/A-Large-Scale-Longitudinal-Study-of-Flaky-Tests) | Lam and others, 2020 | 2026-12-24, search result | Not looked up | The 75% and 85%, unconfirmed | ours | asserted |
| S35 | [Orca commit hook](https://github.com/stablyai/orca/blob/main/.husky/pre-commit) and [agent file](https://github.com/stablyai/orca/blob/main/AGENTS.md) | Orca, 2026-12-15 | 2026-12-24, part, api | MIT | What runs locally | ours | rule |
| S36 | [Orca, one hop 45093](https://github.com/stablyai/orca/pull/45093), [sessions 45094](https://github.com/stablyai/orca/pull/45094), [first failures 37281](https://github.com/stablyai/orca/pull/37281), [hook 42184](https://github.com/stablyai/orca/pull/42184), [worktrees 73765](https://github.com/stablyai/orca/pull/73765) | Orca, 2026-12-19 | 2026-12-24, full, api | MIT | All local timings | ours | measured |
| S37 | [OpenClaw hook](https://github.com/openclaw/openclaw/blob/main/git-hooks/pre-commit) and [testing skill](https://github.com/openclaw/openclaw/blob/main/.agents/skills/openclaw-testing/SKILL.md) | OpenClaw, undated | 2026-12-24, part, api | MIT | Hook history; agent rules | ours | rule |
| S38 | [Rust pre-push hook](https://github.com/rust-lang/rust/blob/main/src/etc/pre-push.sh) | Rust, undated | 2026-12-24, full, api | MIT or Apache-2.0 | Style check at push | ours | rule |
| S39 | [LLVM pre-push hook](https://github.com/llvm/llvm-project/blob/main/llvm/utils/git/pre-push.py) | LLVM, undated | 2026-12-24, part, api | Apache-2.0 with exception | Commit check at push | ours | rule |
| S40 | [Chromium contributing](https://github.com/chromium/chromium/blob/main/docs/contributing.md) | Chromium, undated | 2026-12-24, part, api | BSD-3-Clause | Checks at upload | ours | rule |
| S41 | [Zed agent file](https://github.com/zed-industries/zed/blob/main/AGENTS.md) | Zed, undated | 2026-12-24, part, api | GPL or AGPL; ideas only | No hook; lint script | ours | rule |
| S42 | [Home Assistant hooks](https://github.com/home-assistant/core/blob/dev/.pre-commit-config.yaml) and [agent file](https://github.com/home-assistant/core/blob/dev/AGENTS.md) | Home Assistant, undated | 2026-12-24, part, api | Apache-2.0 | Commit checks; agents do more | ours | rule |
| S43 | [PyTorch agent file](https://github.com/pytorch/pytorch/blob/main/AGENTS.md) | PyTorch, undated | 2026-12-24, part, api | BSD-style; ideas only | Lint before commit | ours | rule |
| S44 | [Bun agent file](https://github.com/oven-sh/bun/blob/main/CLAUDE.md) and [review rules](https://github.com/oven-sh/bun/blob/main/REVIEW.md) | Bun, undated | 2026-12-24, part, api | MIT core, LGPL parts; ideas only | Test budget, proof, failure marks | ours | rule |
| S45 | [Firefox lint use](https://github.com/mozilla-firefox/firefox/blob/main/docs/code-quality/lint/usage.md) and [agent file](https://github.com/mozilla-firefox/firefox/blob/main/AGENTS.md) | Mozilla, undated | 2026-12-24, part, api | MPL-2.0; ideas only | Opt-in hook; ask before CI | ours | rule |
| S46 | [ClickHouse pre-push hook](https://github.com/ClickHouse/ClickHouse/blob/master/.githooks/pre-push) | ClickHouse, undated | 2026-12-24, full, api | Apache-2.0 | Author name check only | ours | rule |
| S47 | [GitHub REST API](https://docs.github.com/en/rest) | GitHub, undated | 2026-12-24, part, api | GitHub terms | Every count marked "we measured", except S10 | ours | measured |
| S48 | [Kibana set-up guide](https://github.com/elastic/kibana/blob/main/docs/extend/getting-started/set-up-a-development-environment.md) and [agent file](https://github.com/elastic/kibana/blob/main/AGENTS.md) | Elastic, undated | 2026-12-24, part, api | Elastic, SSPL or AGPL; ideas only | Optional hook; one check script | ours | rule |

### Commands behind S10 and S47

- Merged in the week: `gh api "search/issues?q=repo:<repo>+is:pr+is:merged+merged:2026-12-14..2026-12-20&per_page=1"`, with `+author:<bot>`, `+label:<label>` or `+is:open`. Firefox: the commits list of `autoland` for the same days. PyTorch: closed pull requests with its merged label, because its bot closes them.
- PyTorch reverts: `gh api "search/commits?q=repo:pytorch/pytorch+%22pytorch's+autorevert%22+committer-date:2026-09-01..2026-12-20"`. Minutes from merge to revert: issue events of 208351, 208677, 209452 and 209587.
- ClickHouse reverts: the same search with `author:app/clickhouse-gh` and `revert` in the title; the example is 144883, undone by 145145. The bot account may also hold reverts of an older job.
- ClickHouse tests and verdicts: queries on `default.checks` and `default.checks_investigated` at the address of S10, each read twice. The failure share counts commits with at least one failing row in checks whose name starts with `Stateless`.
- Kibana repairs and issues: the search with labels `flaky-test-fixer`, `failure:fix-did-not-hold` and `failed-test`; the open count on a past day adds issues still open and issues closed later.
- Sentry reverts: the search with label `Trigger: Revert`, merged 2026-10-01 to 2026-12-20.
- Codex job times: `gh api "repos/openai/codex/actions/runs/<id>/jobs"` for six successful pull request runs and six `main` runs of `bazel.yml`, 26 to 28 June 2026, the last public ones.
- uv workflow counts: `gh api "repos/astral-sh/uv/actions/workflows/<file>/runs?per_page=100"`. A run that ended well may have had nothing to repair.
