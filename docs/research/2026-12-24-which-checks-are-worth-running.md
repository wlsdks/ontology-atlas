---
title: Which checks are worth running, and when only some of them should run
doc_type: research
status: current
area: process
date: 2026-12-24
---

# Which checks are worth running, and when only some of them should run

**Question.** How do as many very busy open-source projects as possible keep merging
fast without CI becoming the bottleneck? How do they decide that a test or check is
not worth running, or delete it? And is it right to always run every test: how do
they run only part of them well?

**Answer.** Running every test on every change is not needed, if each skipped test
still runs later on the same code and someone counts what the skipping missed. The
two best-documented cases missed little: 5 failing tests in 8,360 merges at Shopify
(S38), under 0.1% of faulty changes at Facebook (S37). Our own largest gain is
probably not in choosing tests but in what they do: tests that start `git` should
copy a repository prepared once instead of building one each time (S42, S43), and
the Git code should live in its own crate. Removing checks needs more care than the
figures suggest: n8n counted for a month, took its tests out of the merge queue, and
put most of them back two days later when `main` broke (S1).

"They measured" is a figure the project published. "We measured" means our own query
of a public interface on 24 December 2026 (S58); the commands stand at the end.
"Claimed" means a statement without a method. Two studies of the same date come
before this one: the first covers Orca, OpenClaw, Rust, Kubernetes, LLVM, Chromium,
nixpkgs, Zed and Home Assistant, the second Firefox, ClickHouse, Kibana, Sentry,
PyTorch, Codex, uv and Bun. A project from those lists appears here only with a
technique they did not describe.

## The projects

Merged pull requests from 14 to 20 December 2026, we measured (S58):

| Merged | Projects used below |
|---|---|
| Over 400 | n8n 713, SGLang 622, vLLM 585, VS Code 488 |
| 200 to 400 | Grafana 387, rspack 353, Airflow 302, Dify 299, Swift 252, .NET runtime 234, OpenTelemetry collector 232, React Native 222 |
| 100 to 199 | Turborepo 192, DuckDB 157, Envoy 144, Gitea 139, Servo 131, Sentry JavaScript 128, Cilium 124, Argo CD 123, Ray 116 |
| Under 100, still daily | DataFusion 94, Playwright 85, Node 84, Bevy 75, Electron 61, jj 44, gitoxide 36, GitHub Desktop 19, Tauri 15 |

The last group is smaller but closest to us in kind: Rust, desktop, or a program
around Git. Deno merged one pull request that week and is cited for one idea only.

## How they keep CI from becoming the bottleneck

**1. Fewer jobs, not more, when the limit is slots.** Every job repeats its set-up
and waits for a machine of its own. Grafana went from 16 to 8 parts for its frontend
tests (S11). We measured the unit-test machine time at about 57.6 minutes before (7
runs) and 41.2 after (3 runs), some 28% less, while the whole run stayed at about 12
minutes (S58). At Dify a status job that runs for three seconds waited 17 minutes 52
seconds for a machine; it had to go back to paid machines (S21). *Cost:* none.
*Fits us:* yes, with a limit of 20 jobs. Going the other way costs slots: Argo CD
cut 45 minutes to 15–20 by going from 4 to 16 jobs, for about 25% more machine time
(claimed, S16).

**2. The same work twice.** Turborepo deleted a compile check because the lint step
already compiled more than it did, and stopped a second full run when a draft is
marked ready, since drafts had already run (S7). Cilium does not rebuild on `main`
what the queue built for the same commit, but only on clear proof; any error means
build (S24). Ray ran 38 of 40 test groups twice with the same settings (S18). None
published time saved. *Cost:* a reading of our workflows. *Fits us:* the draft case
does not apply, because our drafts run nothing.

**3. Windows: write no debug information.** For rspack, Windows is also the last job
to end. Its Windows build wrote a separate debug file that nobody ever used. With it
off, the build step fell from 11:46 to 6:28, 45% (they measured, one experiment,
S25). DataFusion went from full debug information to line numbers only and compiled
12 crates in 39.8 instead of 50.5 seconds (they measured, S26). We already write
line numbers only, so "nothing at all, on Windows, in CI" is the remaining step, and
our gain will be smaller than theirs. *Cost:* one setting; a crash on Windows CI
then shows no line. *Fits us:* yes.

**4. Windows: take the virus scanner off the work folders.** GitHub Desktop, which
wraps Git as we do, cut its pull request run from 20:22 to 5:13 (they measured, one
run each, warm cache, no waiting, S43). It did several things at once: six Windows
parts, stored dependencies, no tests inside the build job, one long test file split
in four, and scanner exceptions for the work and temporary folders. The share of
each is not published. *Cost:* one step, on a throw-away machine only. *Fits us:*
worth a trial, since our slow tests start many programs and write many small files.

**5. A stored library, not a stored everything.** Turborepo stores compiled
libraries only, saves them from one job on `main`, and turns incremental builds off
(S7). We measured its longest Windows job at a median of 14 minutes in the seven
runs before and 11 in the five after; by 18 December it was 7, for reasons we did
not isolate, on machines larger than the free ones (S58). Stores also break things:
one restored on Windows lost its permissions and failed every later run, and an old
one filled the disk of another project (S8). *Fits us:* we already save from `main`
only.

**6. One long test for many waiting changes.** Linux networking builds each patch
alone, then every three hours joins all patches in review that built and runs the
long tests on the result: over 750 tests, about two hours (2024, S56). *Fits us:*
this is our integration branch in another form; nothing to add.

## How they decide that a check is not worth running

### Counting what a check catches

**7. A ledger, and what it cannot see.** The clearest count comes from n8n (S1). For
the month to 9 November it looked at 1,931 merge queue runs. 315 failed; in 208 only
unit and database tests failed; 158 of those changes later merged with no new
commit, so the failure was not theirs. About three real conflicts were caught by a
unit test alone. The type check caught most real conflicts and stayed. On that count
the tests left the queue. Two days later two changes that each passed alone broke
`main` together, and the affected tests came back, with two retries and without two
old database versions. The queue had fallen to a median of 4.8 minutes from 10.8
(they measured, 98 and 92 runs); that was judged not worth a broken `main`. *Lesson:*
the ledger needs both sides, minutes and false alarms against how often and how long
`main` would be red. Three catches a month was not a small number.

**8. The rule behind such a ledger.** A Microsoft study writes it down (S51). Skip a
run when machine time plus false alarms cost more than the defects it would let
through, and only if the same test runs later before release. Simulated on past data,
35 to 50% of runs could be skipped; 0.2% of defects slipped past at least one run at
Windows, 8.7% at Office and 13.4% at Dynamics. *Caution:* a simulation from 2015.

**9. Look at past runs before changing the rule.** React Native sampled 200 of 2,012
runs first and found that 19.3% would be skipped (S19). Electron went through its run
history for a break that only Intel Macs had shown, found none (no figures given),
and then cut those legs to files with a written platform reason. `main` keeps the
full run so that the question stays open to checking (S9). Servo dropped Intel Macs
from `main` after its queue had gone without them for months (S15). DuckDB's pull
requests run one Windows kind; the rest runs when extension settings change or at a
release (S14).

**10. The opposite finding.** VS Code counted eight changes from 19 October to 18
November that broke `main` only on macOS. `main` was red for about 45 hours in total,
three of the breaks failed a preview release build, and one of those cost a release
(they measured, S10). Seven of the eight were browser tests
that failed only in WebKit, the engine behind Safari. It added no macOS machines. It
runs those tests in WebKit on Linux before the merge, with a 12-minute limit.
*Fits us:* directly, because our macOS checks are moving to an hourly run. A cheap
stand-in for what only the scarce machine shows is better than either extreme.

### Checks that lost their place, and why

| Removed or moved | Reason given | Measured |
|---|---|---|
| Unit checks of source text, at SGLang (S6) | They read files, so they belong in lint | 196 to about 45 s (they measured) |
| 1,440 combinations of settings, at vLLM (S18) | Settings that cannot affect each other were crossed | 336 left; with a second test, 1,222 s removed (they measured) |
| A 100-second test, at Swift (S23) | The new driver's tests cover it | Its own time only |
| A security scan, at Grafana (S11) | Failed for a while and nobody looked | No |
| A flaky-test dashboard, at Playwright (S20) | Nobody read it | No |
| A required check, at Envoy (S17) | Its only job was switched off, so it checked nothing | No |
| Documentation upload after every merge, at Servo (S15) | Up to two hours each, on four machines | Now nightly |
| Rare benchmark variants, at Ray (S18) | Little signal | Weekly or by hand |
| One extra database test job, at n8n (S3) | A cheaper test covers it; the loss, up to 24 hours until a broken image shows, is written down | No |

The last row is the best form: what it caught, what catches that now, and what is
knowingly lost.

### Checks that depend on the outside world

**11. They never stop an unrelated change.** n8n checks outside links weekly and
never on a pull request. An unclear answer is tried again in a real browser, and the
job fails if it checked nothing (S3). Airflow checks links inside the repository
before a commit, without the network; the first run found 13 broken ones (S12). Known
security problems in dependencies are the usual offender: Servo twice had to add an
exception to unblock its CI (S15). Bevy checks advisories only when dependency files
change and keeps a list of exceptions, each with a reason; Tauri also runs its audit
daily (S27). Node keeps tests that need the internet in a folder CI does not run
(S59). *Cost:* small. *Fits us:* our audit already runs on pull requests only when
dependency files change, but it has no daily run, so a new problem shows up inside
somebody's next dependency change.

### Tests that prove nothing

**12. The question a new test must answer.** SGLang asks which future change would
turn the test red (S5). If only an edit of the test itself would, it goes. A test
earns its place by holding a real past bug, a property that follows from the design,
or a list that is easily forgotten. With this it deleted 39 cases that restated the
code, and 78 of 140 tests built on hollow objects (S6). *Cost:* a sentence in the
review rules. *Fits us:* most of our tests are written by agents.

**13. Mutation testing: useful to look, bad as a loop.** It breaks the code on
purpose and sees whether a test notices. Google does it in review on changed lines
only, one break a line, none on dull lines: a median of 7 per change instead of 820
(they measured, S52). n8n told its agents to repeat it until nothing survived.
Sessions grew from 2:37 to 6:36 while the share of breaks noticed went from 78.2 to
79.2%, and agents began writing "do not test this" comments into the code. It is now
only proposed (27 sessions, they measured, S4). As a one-time look it is telling: two
n8n files with 87% and 100% of lines covered noticed 38.6% and 50% of the breaks (S4).

### Limits on time, and a place among the blocking checks

**14. Time.** DuckDB warns when a test marked fast takes over 30 seconds (S14).
Airflow's alarm on CI time cried wolf until it compared the median of the last three
green runs and asked for at least six minutes more (S12).

**15. The entry bar.** At Kubernetes a new job first only informs. To block it needs
a written reason, an owner, a time limit, three passes in a row on one commit and
75% of a week's runs passed; falling below brings a review, not a punishment (S54).
QEMU has a kind for good jobs that are off by default to save minutes, and one for
unreliable jobs that must be repaired or removed (S55). In .NET one required check is
green when each failure is either gone or matches a filed problem by its exact log
text (S53).

**16. Skipped must not count as passed.** Once n8n's tests had left the queue, the
final gate took their skipped job for a pass. Since 16 December it demands success of
each job the queue selected (S1). VS Code has one required gate that waits for all others, and a
test of that wiring; its author broke the workflow four ways to see the test fail
(S10). In a study of 142,387 jobs people had rerun 11% of the *green* ones by hand, a
sign of jobs that pass without doing their work (S57).

## Is it right to always run every test?

No, not on every edit and every pull request. Yes, at some point on the same code.
That second half is what the good examples share.

### Ways to choose

| Chosen by | Who | Result | Blind spot |
|---|---|---|---|
| Package or crate, with all that depend on it | Zed (S28); us | No figure; Rust study: 99.99% of failing tests kept, 68% of the time (S40) | One large crate means everything |
| Function, by reading the code | Research tool for Rust (S40) | 97.87% kept, 63% of the time | Calls decided while running |
| Function, by recording a run | The same (S40) | 99.97% kept, 53% of the time | Needs a recorded run |
| Files a test opened | Stripe (S39) | Median 0.5% of tests, average 5%; no figure on misses | Tests that list a folder; they always run |
| Calls a test made | Shopify (S38) | 60% of tests, 25% less machine time, 5 misses in 8,360 merges | Files nobody recorded; they start everything |
| Failure history, on top of the build graph | Facebook (S37) | Under a third of the tests, half the machines, over 95% of single failures and 99.9% of faulty changes | Needs clean labels: false failures were four times the real ones |
| Kind of file and written rules | Airflow (S13), DuckDB (S14) | No figure | A rule nobody wrote |

The Rust figures come from the summary of the study, on artificial breaks. None of
the Rust projects we read chooses tests inside one crate. The test runner we use can
pick tests by the start of their name (S33), so a list "this folder, these tests"
would be possible by hand; it fails the first time somebody forgets a line.

### Which stage runs what

| Stage | What the examples do |
|---|---|
| While editing, and before a push | Tests of the package at hand; the second study holds the details |
| A push to an open pull request | n8n tests only what changed since this pull request was last green; a run of about 300 machine minutes becomes an estimated 15–20 for a change to one test (S2) |
| Pull request | Changed crates and what depends on them (S28); under a third by model (S37) |
| Just before the merge | The affected tests on the real combination (S1) |
| `main` | Everything, at once (S13, S28) or every few hours (S37); after each deploy at Shopify (S38) |
| Nightly | All versions and systems (S13, S15) |
| Release | Full matrix (S9, S14) |

### When everything runs

The reasons repeat: toolchain, lock or root build files changed (S28); the CI files
themselves changed (S13, S28); a changed file could not be placed (S28, S38); a rebase
or a moved base (S2); the same kind of test did not pass last time (S34); a person
asks with a label (S2, S9, S13). At Shopify people ask on under 2% of pull requests
(S38). An error in the choosing step means everything runs, never nothing.

### Finding what the choice missed

- **Run both and compare.** Kibana works out on `main` what it *would* run, runs
  everything anyway, and stores both (S34). Facebook runs everything for about a
  quarter of its changes at quiet hours to learn from (S37).
- **Count back to the last pass of each kind.** Kibana names a trap: if each run looks
  only at its own commits, a commit skipped once is never looked at again. The base
  must be the last commit on which *this kind* of test passed (S34).
- **Look for tests the method cannot see.** Coverage does not follow a started
  program. Sentry scans for tests that start one, read source files or walk a list
  filled at start-up, and always runs them. Before the scan, such tests were added by
  hand, each after it had broken the main branch (S35).
  Between 24 November and 24 December it merged six repairs of its choice against
  2,541 merges in all (we measured, S58).
- **Watch the chooser.** At PyTorch one of several choosers was silently off for about
  three and a half months, because its job was allowed to fail (claimed, S36).

### Splitting a large crate

**17. By what each part does not need.** A crate rebuilds when something it depends
on changes, and its tests run when it is reached. The advice from a rust-analyzer
author: a small crate of shared words, many features side by side that do not know
each other, one thin crate on top (S32). A chain of crates gains little. Zed took
grammars out of its language crate so that users of the names stop pulling in the
editor (S28). Codex moves types and rules out of heavy crates in the same way (S29).

Published effects are few and mostly small. Zed's server tests in their own crate
built in 38 instead of 48 seconds (they measured, S28). Deno split its test crate for
speed and gave no number (S30). Feldera went from about 25 minutes to about two with
1,106 crates, but generated by a program and on 64 cores; it calls this impractical
by hand (S31). Codex gained more without splitting: replacing one macro in its
largest crate cut a clean build of it from 187 to 69 seconds, then from 67 to 35, and
it warns that the check after one edit did not move at all (S29). So measure the
build you wait for. One file per test program is also slow: joining Cargo's own test
programs into one made them compile three times faster (S32).

*For us the gain is in tests, not compiling.* We already choose by crate, so a crate
taken out of the app is skipped at once by every change that does not reach it. In
the app crate, 287 of 2,257 plainly marked tests stand in the Git folder and 239 in
the agent folder (counted in our source; the full suite is larger).

### Tests that start real programs

**18. Prepare once, copy many.** gitoxide builds a test repository by script once,
packs it, and names the pack after the script, so a changed script makes a new one.
Tests that only read share one folder; tests that write get a copy (S42). GitHub
Desktop keeps finished repositories as folders and copies them. Its *empty*
repository is a few small files written directly, with no `git` at all (S43). Neither
gives a time. Our own helper starts `git` eight times before a test begins: create,
four settings, add, commit, and a second repository (counted in our source).

**19. No program, or a false one.** jj moved its tests to a library that writes
repositories in the same process (S45). Zed has a pretend repository in memory for
the code above Git (S28). GitLab asks for a stand-in in higher tests once a lower test
has proven the real command; one of its tests spent about 10 seconds per case on real
`git` (S46). *Risk:* a pretend Git agrees with our idea of Git, so one layer of tests
with the real program must stay.

**20. First look where the time goes.** Gitea's backend tests fell from 103 to 37
seconds because of a wait for a locked database and a network probe without a limit;
one login test fell from 22 to 2 seconds with a cheaper password setting (they
measured, S44). Airflow had 138 tests that each started a Python; many ran the same
shared code. 351 seconds became 170 with 151 tests instead of 203 (they measured, one
machine, S12).

### Reviewing a whole suite, and proving a test was not needed

**21. "Covered elsewhere" is a lead, not proof.** The best evidence is a warning. A
study took 1,478 failed builds of 32 Java projects and removed the tests that
coverage or mutation called redundant. The smaller suite would have missed something
in 9.5 to 52.2% of failed builds, although only 2 to 3% of the measured quality was
lost. Past failures predicted better, but not well (S41). At SGLang, an AI proposed
deleting 20 test files as covered; none of the 20 held when checked (S5).

**22. What a careful deletion looks like.** Sentry's JavaScript project removed about
2,200 lines in three changes this month. Each comes with a table: this test, and the
one that asserts the same against the real framework. Cases only the small test
covers stay (S48). Tiptap removed 65 cases and first moved every unique assertion into
the test that stays; the removal showed that another test had relied on what a deleted
one left behind (S49). Airflow compares the list of collected tests before and after,
306 to 304, so nothing else vanished (S12). SGLang compares names rather than counts,
and found that moving tests to a rarer run saves more than deleting them (S5).

**23. Rewriting instead of pruning.** Fin has about 100,000 tests and judged that
nobody can weigh them one by one. In eight areas it wrote down each behaviour the
tests covered, deleted them and had an agent write new ones. Time fell by 73%; the
share of deliberate breaks noticed held or rose in five areas and dipped slightly in
three (they measured, 22 December 2026, S47). It is two months old.

**A proof we can afford,** joined from the above, our own judgement: name the test that
stays; break the code the deleted test was about, and see the staying test fail; look
through run history for any time the deleted test failed alone; compare the lists of
names before and after. A tool for the second step exists for Rust, but a change that
only deletes tests gives it nothing to break, so it must be pointed at the code (S50).

## What we would adopt, in order

All are new compared with both earlier studies. The order is our judgement.

1. **One prepared Git repository per shape, copied for each test.** (S42, S43)
   *Cost:* one helper, then the tests that use the old one; a test that stores a full
   path in its repository must still build its own. *Measure:* starts of `git` per
   test and seconds of the Git tests, on the Mac and on Windows, three runs each side.
   *Drop it if* preparing turns out to be under a fifth of those tests' time; then the
   starts are in the code under test, and item 2 matters more.
2. **Take the Git code and its tests out of the app crate.** (S28, S32) Our choice by
   crate then skips them for every change that does not reach Git. *Cost:* a refactor
   in several steps; the new crate must not know the app. *Measure:* share of Rust
   changes that still run the Git tests, and the median Windows job. *Drop it if* past
   changes, replayed first, show that most would still reach the crate.
3. **A ledger per check, with both sides.** (S1, S9, S10, S51) From run history: runs,
   real failures, failures that vanished without a new commit, minutes, and hours of
   red `main` it would have prevented. First questions: how often did Windows alone
   fail, and how long is macOS red between hourly runs? *Cost:* one script. *Measure:*
   it is the measure. *Drop it if* two months pass and no decision used it.
4. **Two Windows trials, one at a time.** (S25, S43) No debug information at all, then
   scanner exceptions for the work and temporary folders. *Cost:* a line and a step.
   *Measure:* median of at least 20 runs each side, build and test steps apart.
   *Drop either* below 5%, or the first when a missing line number costs an hour.
5. **Shadow before skipping.** (S34, S37) Before any test leaves pull requests, two
   weeks of storing what would have been skipped beside what ran; and for hourly runs,
   count from the last commit where that kind passed. *Cost:* a few minutes per run at
   most. *Measure:* failures the choice would have missed. *Stop when* it finds none
   in 500 changes.
6. **Skipped is not passed.** (S1, S10, S17) The required gate knows which jobs were
   chosen and demands success from exactly those, with a test that breaks the wiring
   on purpose. *Cost:* small; check first what our gate already does. *Measure:* green
   runs with an unexplained skipped job. *Drop it if* history shows none and the gate
   already refuses it.
7. **A question for new tests and a form for deletions.** (S5, S48, S49) Which change
   turns this red? For a deletion: the surviving test by name, the break it noticed,
   and both name lists. An agent proposes, a person agrees. *Cost:* review time.
   *Measure:* test seconds removed, and any later defect a deleted test would have
   caught. *Drop it if* the first 20 proposals fail the check, as at SGLang.
8. **Outside-world checks on a clock.** (S3, S12, S27) Advisories daily; outside links
   weekly; links inside the repository without the network on pull requests; every
   exception with a reason. *Cost:* one or two scheduled jobs. *Measure:* pull requests
   that went red for something they did not touch. *Drop it if* a month shows none.

## What not to copy

- **Taking tests off the last step before `main` because they rarely catch.** n8n
  tried with good numbers and reversed it in two days (S1).
- **Mutation testing as a loop for agents.** Two and a half times the session for one
  point (S4).
- **Deleting by coverage, or on an AI's word.** (S5, S41)
- **Removing a security check because nobody reads it.** Give it an owner first (S11).
- **Many more parts per suite.** Good with paid machines, a queue with 20 (S16, S21).
- **Hundreds of crates.** The one success was generated code (S31).
- **A model that predicts failures.** It needs far more history than we have, and
  clean labels (S37).
- **One Windows store for all jobs.** Two projects had it break or fill the disk (S8).
- **A dashboard as the answer.** Unread, it was deleted (S20).

## What stays unproven

- Nobody we found measured what a prepared repository saves. A trial on our slowest
  Git tests would settle it for us.
- How much of our 66% is preparation and how much is the code under test. Counting
  the starts of `git` before and after a test's first own line would tell.
- Which of GitHub Desktop's changes made Windows fast. Only separate trials tell.
- Our Windows figure for Turborepo rests on 7, 5 and 6 runs, on larger machines.
- Electron and Servo give no figures for "no harm seen".
- The Rust study's figures are from its summary; its tool is not known to work with a
  workspace like ours.
- No project published how often a deleted test would later have caught something.
- The Stripe, Shopify, Facebook and Fin figures are the companies' own, and we read
  those pages through a summary. A second reader compared the claims from S1, S5, S10,
  S25, S38, S41, S42 and S43 with their pages; only S10 needed a correction. The Microsoft study is eleven years old.
- Two of our own counts are missing: how often Windows alone fails, and how long macOS
  is red. This study did not query our repository.

## Sources

Where a row holds several changes, the date is that of the newest.

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [n8n queue without tests 43158](https://github.com/n8n-io/n8n/pull/43158), [back again 43551](https://github.com/n8n-io/n8n/pull/43551), [closed twin 43552](https://github.com/n8n-io/n8n/pull/43552), [success required 47843](https://github.com/n8n-io/n8n/pull/47843) | n8n, 2026-12-16 | 2026-12-24, full, api | Sustainable Use License, not open; facts only | The count, the reversal, the gate | ours | measured |
| S2 | [n8n since last green 43594](https://github.com/n8n-io/n8n/pull/43594) | n8n, 2026-11-25 | 2026-12-24, full, api | Sustainable Use License; facts only | Smaller runs on later pushes | ours | asserted |
| S3 | [n8n weekly links 39740](https://github.com/n8n-io/n8n/pull/39740), [job removed 37467](https://github.com/n8n-io/n8n/pull/37467) | n8n, 2026-11-12 | 2026-12-24, full, api | Sustainable Use License; facts only | Outside links; form of a removal | ours | rule |
| S4 | [n8n mutation runs 47136](https://github.com/n8n-io/n8n/pull/47136), [first package 30956](https://github.com/n8n-io/n8n/pull/30956) | n8n, 2026-12-10 | 2026-12-24, full, api | Sustainable Use License; facts only | Cost and yield with agents | ours | measured |
| S5 | [SGLang test admission](https://github.com/sgl-project/sglang/blob/main/.claude/rules/unit-test-admission.md), [test audit skill](https://github.com/sgl-project/sglang/blob/main/.agents/skills/ci-test-audit/SKILL.md) | SGLang, undated | 2026-12-24, part, api | Apache-2.0 | The question; audit rules; 0 of 20 | ours | rule |
| S6 | [SGLang 34309](https://github.com/sgl-project/sglang/pull/34309), [47603](https://github.com/sgl-project/sglang/pull/47603), [58218](https://github.com/sgl-project/sglang/pull/58218) | SGLang, 2026-12-15 | 2026-12-24, full, api | Apache-2.0 | Tests moved and deleted | ours | measured |
| S7 | [Turborepo 12168](https://github.com/vercel/turborepo/pull/12168), [15324](https://github.com/vercel/turborepo/pull/15324), [15407](https://github.com/vercel/turborepo/pull/15407) | Turborepo, 2026-12-15 | 2026-12-24, full, api | MIT | Double work; stored libraries | ours | asserted |
| S8 | [Turborepo 15321](https://github.com/vercel/turborepo/pull/15321), [OpenTelemetry 53803](https://github.com/open-telemetry/opentelemetry-collector-contrib/pull/53803) | Turborepo and OpenTelemetry, 2026-12-11 | 2026-12-24, full, api | MIT; Apache-2.0 | How stores broke Windows | ours | asserted |
| S9 | [Electron 54013](https://github.com/electron/electron/pull/54013) | Electron, 2026-09-18 | 2026-12-24, full, api | MIT | Platform lists with reasons | ours | asserted |
| S10 | [VS Code WebKit 348731](https://github.com/microsoft/vscode/pull/348731), [one gate 344125](https://github.com/microsoft/vscode/pull/344125) | VS Code, 2026-11-19 | 2026-12-24, full, api | MIT | Breaks seen only on macOS; gate wiring | ours | measured |
| S11 | [Grafana 135914](https://github.com/grafana/grafana/pull/135914), [124262](https://github.com/grafana/grafana/pull/124262) | Grafana, 2026-10-23 | 2026-12-24, full, api | AGPL-3.0; facts only | Fewer parts; scan removed | ours | asserted |
| S12 | [Airflow alarm 69113](https://github.com/apache/airflow/pull/69113), [environments 73500](https://github.com/apache/airflow/pull/73500), [links 66356](https://github.com/apache/airflow/pull/66356), [duplicates 75878](https://github.com/apache/airflow/pull/75878) | Airflow, 2026-10-29 | 2026-12-24, full, api | Apache-2.0 | Alarm, slow tests, links, proof by list | ours | measured |
| S13 | [Airflow selective checks](https://github.com/apache/airflow/blob/main/dev/breeze/doc/ci/04_selective_checks.md) | Airflow, undated | 2026-12-24, part, api | Apache-2.0 | Rules, full runs, nightly net | ours | rule |
| S14 | [DuckDB 28010](https://github.com/duckdb/duckdb/pull/28010), [29500](https://github.com/duckdb/duckdb/pull/29500) | DuckDB, 2026-11-27 | 2026-12-24, full, api | MIT | One Windows kind; 30-second warning | ours | rule |
| S15 | [Servo Intel Macs 48530](https://github.com/servo/servo/pull/48530), [upload 49959](https://github.com/servo/servo/pull/49959), [advisory 42392](https://github.com/servo/servo/pull/42392), [withdrawn packages 47593](https://github.com/servo/servo/pull/47593) | Servo, 2026-11-16 | 2026-12-24, full, api | MPL-2.0; facts only | Moves to nightly; blocked CI | ours | asserted |
| S16 | [Argo CD 29633](https://github.com/argoproj/argo-cd/pull/29633) | Argo CD, 2026-10-08 | 2026-12-24, full, api | Apache-2.0 | Cost of more parts | ours | asserted |
| S17 | [Envoy 49749](https://github.com/envoyproxy/envoy/pull/49749) | Envoy, 2026-12-01 | 2026-12-24, full, api | Apache-2.0 | A required check that checked nothing | ours | asserted |
| S18 | [vLLM 74979](https://github.com/vllm-project/vllm/pull/74979), [Ray 64893](https://github.com/ray-project/ray/pull/64893), [Ray 63671](https://github.com/ray-project/ray/pull/63671) | vLLM and Ray, 2026-12-16 | 2026-12-24, full, api | Apache-2.0 | Crossed settings; doubled and rare tests | ours | measured |
| S19 | [React Native 60155](https://github.com/react/react-native/pull/60155) | React Native, 2026-11-19 | 2026-12-24, full, api | MIT | Sampling before a rule | ours | measured |
| S20 | [Playwright 42670](https://github.com/microsoft/playwright/pull/42670) | Playwright, 2026-09-15 | 2026-12-24, full, api | Apache-2.0 | Unread dashboard | ours | asserted |
| S21 | [Dify 43114](https://github.com/langgenius/dify/pull/43114), [undone 43642](https://github.com/langgenius/dify/pull/43642) | Dify, 2026-10-08 | 2026-12-24, full, api | Own terms based on Apache-2.0; facts only | Small jobs wait too | ours | measured |
| S23 | [Swift 92607](https://github.com/swiftlang/swift/pull/92607) | Swift, 2026-10-02 | 2026-12-24, full, api | Apache-2.0 | One slow test | ours | asserted |
| S24 | [Cilium 48736](https://github.com/cilium/cilium/pull/48736) | Cilium, 2026-09-16 | 2026-12-24, full, api | Apache-2.0 | Reuse only on proof | ours | rule |
| S25 | [rspack Windows 14479](https://github.com/web-infra-dev/rspack/pull/14479), [all systems 14528](https://github.com/web-infra-dev/rspack/pull/14528) | rspack, 2026-06-22 | 2026-12-24, full, api | MIT | Debug information off | ours | measured |
| S26 | [DataFusion 24339](https://github.com/apache/datafusion/pull/24339) | DataFusion, 2026-08-13 | 2026-12-24, part, api | Apache-2.0 | Line numbers only | ours | measured |
| S27 | [Bevy 26243](https://github.com/bevyengine/bevy/pull/26243), [Bevy 25021](https://github.com/bevyengine/bevy/pull/25021), [Tauri audit](https://github.com/tauri-apps/tauri/blob/dev/.github/workflows/audit.yml) | Bevy and Tauri, 2026-10-20 | 2026-12-24, full, api | MIT or Apache-2.0 | When advisories are checked | ours | rule |
| S28 | [Zed changed packages 48380](https://github.com/zed-industries/zed/pull/48380), [workflow](https://github.com/zed-industries/zed/blob/main/.github/workflows/run_tests.yml), [server tests 47668](https://github.com/zed-industries/zed/pull/47668), [language core 52238](https://github.com/zed-industries/zed/pull/52238), [pretend repository](https://github.com/zed-industries/zed/blob/main/crates/fs/src/fake_git_repo.rs) | Zed, 2026-03-25 | 2026-12-24, part, api | GPL or AGPL; ideas only | Choice by crate; splits; that the pretend repository exists | ours | measured |
| S29 | [Codex 16630](https://github.com/openai/codex/pull/16630), [16631](https://github.com/openai/codex/pull/16631), [62615](https://github.com/openai/codex/pull/62615) | Codex, 2026-11-19 | 2026-12-24, part, api | Apache-2.0 | Build time of one crate; a split | ours | measured |
| S30 | [Deno 32174](https://github.com/denoland/deno/pull/32174) | Deno, 2026-02-15 | 2026-12-24, full, api | MIT | Test crate split | ours | asserted |
| S31 | [A thousand crates](https://www.feldera.com/blog/cutting-down-rust-compile-times-from-30-to-2-minutes-with-one-thousand-crates) | Gerd Zellweger at Feldera, 2025-04-15 | 2026-12-24, part | No licence seen; facts only | Effect and limits | ours | measured |
| S32 | [One test crate](https://matklad.github.io/2021/02/27/delete-cargo-integration-tests.html), [Fast Rust builds](https://matklad.github.io/2021/09/04/fast-rust-builds.html) | matklad, 2021-09-04 | 2026-12-24, part | No licence seen; facts only | Shape of a crate graph; Cargo's figure | ours | asserted |
| S33 | [nextest filters](https://nexte.st/docs/filtersets/reference/) | nextest, undated | 2026-12-24, part | CC BY 4.0 | Choosing by crate, program or name | ours | rule |
| S34 | [Kibana 297348](https://github.com/elastic/kibana/pull/297348) | Elastic, 2026-10-30 | 2026-12-24, full, api | Elastic, SSPL or AGPL; ideas only | Shadow runs; the base per kind | ours | rule |
| S35 | [Sentry 135438](https://github.com/getsentry/sentry/pull/135438) | Sentry, 2026-12-19 | 2026-12-24, full, api | Source-available; ideas only | Tests coverage cannot see | ours | asserted |
| S36 | [PyTorch 190302](https://github.com/pytorch/pytorch/pull/190302) | PyTorch, 2026-07-20 | 2026-12-24, part, api | BSD-style; facts only | A chooser silently off; closed without a merge | ours | asserted |
| S37 | [Predictive Test Selection](https://arxiv.org/abs/1810.05286) | Machalica and three others at Facebook, 2018 | 2026-12-24, part | Licence not looked up; facts only | Method and figures | ours | measured |
| S38 | [Running fewer tests](https://shopify.engineering/spark-joy-by-running-fewer-tests) | Jessica Xie at Shopify, 2020-06-11 | 2026-12-24, part | No licence seen; facts only | Method, misses, full runs | ours | measured |
| S39 | [Selective test execution](https://stripe.dev/blog/selective-test-execution-at-stripe-fast-ci-for-a-50m-line-ruby-monorepo) | Aditya Anchuri at Stripe, 2026-04-09 | 2026-12-24, part | No licence seen; facts only | Choice by opened files | ours | measured |
| S40 | [RustyRTS](https://conf.researchr.org/details/icst-2025/icst-2025-papers/30/RustyRTS-Regression-Test-Selection-for-Rust) | Hundsdorfer and two others, 2025 | 2026-12-24, part | No licence seen; facts only | Summary only: three ways to choose in Rust | ours | measured |
| S41 | [Test-suite reduction](https://mir.cs.illinois.edu/gyori/pubs/issta18.pdf) | Shi and four others, 2018-07 | 2026-12-24, part | ACM copyright; facts only | What "redundant" tests would have caught | ours | measured |
| S42 | [gitoxide test tools](https://github.com/GitoxideLabs/gitoxide/blob/main/tests/tools/src/lib.rs) | gitoxide, undated | 2026-12-24, part, api | MIT or Apache-2.0 | Repository made once, shared or copied | ours | rule |
| S43 | [GitHub Desktop CI 23351](https://github.com/desktop/desktop/pull/23351), [test repositories](https://github.com/desktop/desktop/blob/development/app/test/helpers/repositories.ts) | GitHub Desktop, 2026-12-17 | 2026-12-24, part, api | MIT | Windows time; copied repositories | ours | measured |
| S44 | [Gitea 39030](https://github.com/go-gitea/gitea/pull/39030), [39914](https://github.com/go-gitea/gitea/pull/39914) | Gitea, 2026-10-26 | 2026-12-24, full, api | MIT | Where test time went | ours | measured |
| S45 | [jj 5770](https://github.com/jj-vcs/jj/pull/5770), [5803](https://github.com/jj-vcs/jj/pull/5803) | jj, 2025-03-01 | 2026-12-24, full, api | Apache-2.0 | Repositories made in the process | ours | asserted |
| S46 | [GitLab testing practice](https://docs.gitlab.com/development/testing_guide/best_practices/) | GitLab, undated | 2026-12-24, part | CC BY-SA 4.0 | Cost of real `git`, stand-ins | ours | rule |
| S47 | [Rewrite a test suite?](https://fin.ai/blog/should-you-rewrite-your-whole-test-suite) | John McDowell at Fin, 2026-12-22 | 2026-12-24, part | No licence seen; facts only | Rewriting by behaviour | ours | measured |
| S48 | [Sentry JavaScript 27572](https://github.com/getsentry/sentry-javascript/pull/27572), [27761](https://github.com/getsentry/sentry-javascript/pull/27761), [27762](https://github.com/getsentry/sentry-javascript/pull/27762) | Sentry, 2026-12-23 | 2026-12-24, full, api | Licence not detected; facts only | Table of surviving tests | ours | rule |
| S49 | [Tiptap 9084](https://github.com/ueberdosis/tiptap/pull/9084) | Tiptap, 2026-12-21 | 2026-12-24, full, api | MIT | Assertions moved before deletion | ours | rule |
| S50 | [cargo-mutants on a change](https://mutants.rs/in-diff.html) | cargo-mutants, undated | 2026-12-24, part | MIT | Changed code only; its limits | ours | rule |
| S51 | [The Art of Testing Less](https://www.microsoft.com/en-us/research/wp-content/uploads/2015/05/The-Art-of-Testing-Less-without-Sacrificing-Quality.pdf) | Herzig and three others at Microsoft, 2015-05 | 2026-12-24, part | No licence seen; facts only | Cost rule and simulation | ours | measured |
| S52 | [Practical Mutation Testing at Scale](https://arxiv.org/abs/2102.11378) | Petrović and three others, 2021-02-26 | 2026-12-24, part | arXiv default licence; facts only | Changed lines only | ours | measured |
| S53 | [.NET failure analysis](https://github.com/dotnet/runtime/blob/main/docs/workflow/ci/failure-analysis.md) | .NET, undated | 2026-12-24, part, api | MIT | Known failures by log text | ours | rule |
| S54 | [Kubernetes blocking jobs](https://github.com/kubernetes/sig-release/blob/master/release-blocking-jobs.md) | Kubernetes, undated | 2026-12-24, part, api | Apache-2.0 | Entry bar and demotion | ours | rule |
| S55 | [QEMU CI jobs](https://github.com/qemu/qemu/blob/master/docs/devel/testing/ci-jobs.rst.inc) | QEMU, undated | 2026-12-24, part, api | GPL-2.0; ideas only | Kinds of jobs | ours | rule |
| S56 | [Netdev CI slides](https://lpc.events/event/18/contributions/1961/attachments/1581/3288/LPC%2024%20-%20Netdev%20CI.pdf) | Linux networking at Linux Plumbers, 2024-09 | 2026-12-24, part | No licence seen; facts only | One joined branch every three hours | ours | asserted |
| S57 | [On the Illusion of Success](https://arxiv.org/abs/2509.14347) | Aïdasso and two others, 2025-09-17 | 2026-12-24, part | CC BY-NC-ND 4.0; facts only | Green jobs rerun by hand | ours | measured |
| S58 | [GitHub REST API](https://docs.github.com/en/rest) | GitHub, undated | 2026-12-24, part, api | GitHub terms | Every count marked "we measured" | ours | measured |
| S59 | [Node test folders](https://github.com/nodejs/node/blob/main/test/README.md) | Node, undated | 2026-12-24, part, api | MIT | Internet tests apart | ours | rule |

### Commands behind S58

- Merged in the week: `gh api "search/issues?q=repo:<repo>+is:pr+is:merged+merged:2026-12-14..2026-12-20&per_page=1"`.
- Sentry's repairs of its choice: the same search with `selective-testing+in:title`, merged 2026-11-24 to 2026-12-24, and without it for the total.
- Grafana: `gh api "repos/grafana/grafana/actions/workflows/pr-frontend-unit-tests.yml/runs"`, successful runs before and after 2026-10-23; machine minutes from `actions/runs/<id>/jobs`, test jobs only.
- Turborepo: `gh api "repos/vercel/turborepo/actions/workflows/turborepo-test.yml/runs?event=pull_request&status=success&created=<range>"`, then the jobs of each run whose label names Windows. Runs with several Rust jobs only: 12 December 06:12 to 16:25, 12 December 19:10 to 13 December 02:12, and 18 December 23:47 to 23:59, all UTC.
