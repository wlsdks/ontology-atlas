---
title: How busy projects merge many changes without waiting for CI or review
doc_type: research
status: current
area: process
date: 2026-12-24
---

# How busy projects merge many changes without waiting for CI or review

**Question.** How do large open-source projects take hundreds to thousands of
pull requests a week without CI or review becoming the bottleneck, how do they
avoid a full CI run on each one, and what fits a public repository with one owner
where agents write most changes?

**Answer.** None of the nine we sampled merges without checks: of 281 pull
requests merged on 2026-12-17, none had zero (S42). They run a small set before
merge, choose it by what the change touches, and move the slow rest to after the
merge or to one run shared by several changes. For us, moving slow systems out of
the pull request saves the most, but only if the hourly run stays believable:
OpenClaw's full hourly run was green 41 times out of 2,127 (S42).

"Measured" means we ran `gh api` or `gh pr list` against public repositories on
2026-12-23, 15:30 to 15:45 UTC, for the week 14 to 20 December. "Ours" means local
Git and CI logs. Everything else is what a project says about itself.

## How they avoid a full run for each pull request

| Mechanism | Who, and how | What still runs on every pull request |
|---|---|---|
| One run for several changes | Rust: a person joins approved low-risk pull requests in a rollup (S10). Kubernetes: Tide joins up to 15 by itself (S13, S14). | Rust: a Linux set of about 40 minutes (S11). Kubernetes: its always-run jobs, then again on the newest base (S13, S43). |
| Only what the change can reach | Home Assistant tests the touched integrations, everything when core files change (S31). LLVM picks projects for each system (S20). Zed picks crates that depend on the changed ones (S28). | The planning job, lint and the chosen tests. |
| Small before, full after | OpenClaw moves Windows, macOS and real-gateway tests to the hour (S7). LLVM's buildbots test `main` after the merge (S18). Chromium leaves slow tests to after submission (S22). | OpenClaw: median 26 checks. LLVM: median 12; only Linux and Windows are required (S42). |
| Reusing results | Chromium reuses a pass until `main` has moved 1,300 commits (S22). LLVM keeps a compiler cache (S20). | Everything whose result is not reusable. |
| No rerun because `main` moved | LLVM, Zed, nixpkgs, Home Assistant, Orca and OpenClaw do not require an up-to-date branch (S42). | The first run. Rust and Kubernetes do the opposite and test on the newest base (S11, S13). |

**How a red batch is split.** Not by clever search. In Rust a person finds the
culprit in the log, takes its approval away, closes the rollup and makes a new one
(S10). In Tide a failed batch falls back to single pull requests (S13). GitHub's
queue drops the failing entry and rebuilds those behind it (S35).

**Batching pays, and it costs.** Rust says one at a time allows about 10 a day
(S11); we measured 193 merged in seven days, 160 of them inside 19 rollups. In the
same week 26 rollups were closed unmerged, many after a failed job (S42). On 16
December, hours after a release ended its freeze, Kubernetes merged 85 pull
requests in 19 separate minutes (S42). A study on Chrome's test history found that
a constant batch of four cuts test executions by up to 75% (S39).

**GitHub's queue is not a batch in this sense.** Its merge limits do not combine
builds: each entry gets its own (S35). It adds a run. Zed keeps that second run to a
few Linux checks: median 3.5 minutes beside 10.9 for the pull request (S28, S42).

**What would save us the most.** We already pick affected checks, reuse a passing
run of the same tree and join parallel branches.

1. *Small before, full after* saves the most. macOS moved our slowest tenth from 15
   to 58 minutes. With macOS gone, Windows tests finish last in 108 of 116
   runs of that workflow, on three runners of about 8.5 minutes each (ours).
   OpenClaw defers Windows, LLVM requires it, so try it only after counting how
   often Windows alone fails.
2. *Batching* is second. Our busiest hour from 20 to 23 December had five merges
   (ours), so batches would be small, and we already have the tool.
3. *Reach, reuse and no rerun* are in place; more work there gives little.

## Orca and OpenClaw: what we did not know yet

- **Review does not wait for a person.** Neither requires an approval. Of 40 pull
  requests merged on 17 December, 13 in Orca and one in OpenClaw had a formal
  review, and in Orca a bot had written one on all 13 (S42).
- **OpenClaw reviews before the pull request.** The author first removes what is
  not needed, then runs one AI reviewer on the final commits and names the result
  (S5). That reviewer reports only blocking findings by default (S9). The hosted
  bot reviews once, not after each push, and is advice (S5). Of those 40, it had
  finished on 15 and been overtaken by the merge on 11 (S42).
- **How work is split is barely written down.** We found no public rule that sizes
  an agent's task. What we found: fixed rules flag a branch with unrelated work
  (S5), and one Orca revert says its change returns in smaller parts (S42).
- **Flaky tests.** OpenClaw says a passing retry proves nothing, and an unknown
  failure belongs to the pull request until its message matches one on `main` (S6).
  Orca reruns only the failed jobs (S4).
- **Duplicates and stale work.** OpenClaw closes duplicates only from a list a
  maintainer gives, after checking for a shared issue or overlapping lines; quiet
  work gets a notice after 7 days and closes 7 days later (S8). Orca's maintainers
  often rebuild an outside idea in a new pull request (S47).
- **A bad merge.** They differ. Orca merged 19 reverts in the week, half within 18
  minutes of opening. OpenClaw had two among 4,809 (S42) and repairs forward (S49).
- **Merging fast does not empty the queue.** Orca had 6,689 pull requests open,
  OpenClaw 3,607 (S42).
- **Hourly runs go blind.** OpenClaw's newest green hourly run was ten days old. The
  newest has 178 jobs. Of its six newest failures, three had one failed job, a
  different one each time (S42). Orca's hourly macOS run only builds, skips when
  `main` stood still (S2), and passed 47 of its newest 50 (S42).
- **Moving a check has a price.** After OpenClaw moved its architecture checks out
  of pull requests, a change apart from its Windows and macOS move, four import
  cycles and two database rule breaks reached `main`. It brought back those cheap
  checks, about 14 to 57 seconds each (S7).

## Seven projects, seven answers

| Project | Merged in the week | Median files, lines | Median hours open | Reverts |
|---|---|---|---|---|
| Rust | 193 | 4, 73 | 168 | 1 |
| Kubernetes | 115 | 2, 72 | 675 (after a freeze) | 0 |
| LLVM | 1,521 | 2, 39 | 13.7 | 21 |
| Chromium | 7,535 commits | not measured | not measured | not counted |
| nixpkgs | 2,184 | 1, 6 | 5.9 | 1 |
| Zed | 55 | 2, 143 | 0.7 | 0 |
| Home Assistant | 769 | 2, 28 | 4.5 | 1 |
| *Orca* | 2,635 | 6, 134 | 0.3 | 21 |
| *OpenClaw* | 4,809 | 3, 82 | 0.5 | 2 |
| *Ours, 17 to 23 December* | 184 merges | 12, not counted | not counted | not counted |

All measured (S42). Sizes and hours come from up to 200 pull requests merged on 16
December. Reverts are titles with the word, so a few are something else. A tenth
of our merges touch 194 files or more (ours).

**Rust: nothing enters `main` untested.** A bot tests the merged result with the
full suite, one at a time (S11), so `main` should stay green. macOS and Windows
run only there (S12). A new job runs without blocking until it proves steady
(S11). A try build runs chosen jobs on request (S11). Releases move `main` to beta
and beta to stable, with picked fixes (S45).

**Kubernetes: the machine batches, and flakes are debt.** Test jobs may not retry.
A flaky test leaves the blocking set only with an urgent issue in the current
milestone, and comes back or is deleted (S15). Fixes for flaky and failing tests
merge first (S14). It asks for many small pull requests over few large ones (S16).
Releases freeze the code, then branch (S17).

**LLVM: merge, watch, revert.** Small changes and changes by a component's owner
may be reviewed after the commit (S19). Reverting is normal and blames nobody: put
`main` back first, investigate later, land again with the reason (S18). Large work
goes in as small steps, not long branches (S18). Releases branch twice a year (S46).

**Chromium: a curated queue and a person on duty.** A new configuration should take
under 40 minutes at the median and catch enough to be worth it (S22). A failure is
retried, then run without the change; if it fails there too, it is ignored (S22).
Each failure is labelled new or already on `main` (S24). The person on duty may
revert on suspicion, and a closed tree still lets reverts in (S23). New tests are
tried for flakiness before landing (S22). A branch is cut every two weeks (S25).

**nixpkgs: split by blast radius.** A change that rebuilds 1,000 packages or more
goes to a separate branch and is built with others like it (S26). A bot merges on
the word of a package's maintainer when only that package changed (S27); half of
the week's merged pull requests carried the label for it (S42). Users get a
branch that moves only to commits the build farm passed (S27).

**Zed: the closest in kind, on paid machines.** A Rust desktop app for three
systems; tests run on all three before merge, on rented runners (S28). It
refuses giant refactorings and more than three open pull requests per person (S29).
It builds twice a day and has a button that carries a merged fix to a release
branch (S48).

**Home Assistant: one thing each.** A dependency update stands alone, so only one
integration's tests run (S30). An AI reviewer comments first and skips pull
requests over a size limit (S32); a person must approve (S42). On `main` a newer
push cancels the older run: 86 of the newest 100 ended so (S42). Releases are
monthly after a week of beta (S33).

## What to adopt, ranked

**1. Make the hourly macOS run believable from its first day.**
Few jobs; a verdict for each job, not one for all; each red compared with the run
before and shown as *new* or *known*, with the merges since the last green. Keep a
pointer to the last commit green on every system, and cut releases from it, as
nixpkgs does (S27). Skip when `main` has not moved (S2), let a running one
finish, and avoid minute 0, when GitHub may delay or drop scheduled runs (S37).
- *Why us:* a free account runs 20 jobs at once and at most five on macOS (S36).
- *Cost:* one small script and one pointer; a macOS break is seen up to about an
  hour and a run later.
- *On a day like ours:* the 48 runs that never got a Mac would not have held a
  pull request, and a red hour would name at most five suspects.
- *It failed if:* no green for 24 hours, or the same red twice with nobody on it.

**2. One idea per pull request; join them only to test them.**
Give each agent slice its own small draft pull request, which runs no CI. The
integration branch becomes a rollup: at most about ten, open for one day, a bad
member taken out and the rest run again. GitHub marks the members merged when
their commits reach `main` (S38). Move renames and generated files into their own.
Google calls about 100 lines reasonable and 1,000 usually too large (S41).
- *Why us:* our joined branches are where the large ones come from, and rejected
  agent pull requests tend to be larger (S40).
- *Cost:* our rule that parallel work never gets a pull request for each slice has
  to change first; more planning before agents start.
- *On a day like ours:* the 490-file change would have been a row of small ones,
  and one fault would have held one of them. We did not test this.
- *It failed if:* after two weeks the median is still above six files, or members
  are taken out of more than one rollup in three.

**3. Revert first when `main` is red and the cause is not fixed in 30 minutes.**
One command opens the revert with the failing run and runs the short set only.
- *Why us:* the author is an agent session that may be gone; a revert needs
  nobody's memory. LLVM, Chromium and Orca work this way (S18, S23, S42).
- *Cost:* some work lands twice. A reverted merge commit needs its revert undone
  before it can land again. In a chain, a revert can make things worse (S18).
- *The other view:* OpenClaw repairs forward and has almost no reverts (S42, S49),
  but its hourly run is almost never green.
- *On a day like ours:* small. We found no red `main` caused by macOS to replay.
- *It failed if:* `main` stays red over two hours, or a third of reverts were
  aimed at the wrong change.

**4. Ask "is it red on `main` too?" before anyone investigates.**
Compare the failing test and its message, not the job name, with the newest run on
`main`; print *yours*, *already there* or *unknown*, and treat unknown as yours
(S6, S24). Run a new or changed test several times before it lands (S22).
- *Why us:* agents spend effort on failures they did not cause.
- *Cost:* results of each `main` run kept by test name.
- *On a day like ours:* not measured; count how many red runs were not the
  change's fault.
- *It failed if:* something marked *already there* turns out to be the change's.

**5. Keep a list of what slips through, and an "all systems" switch.**
Each break the hourly run finds is written down with the check that would have
caught it. A cheap one returns to pull requests, as OpenClaw did (S7). A label
runs macOS on a risky change, as Rust and Home Assistant allow for theirs (S11, S31).
- *Cost:* a few lines for each break; the label uses scarce Macs.
- *On a day like ours:* only changes to macOS code would have asked for a Mac.
- *It failed if:* more than two macOS breaks a week reach `main`, or the label is
  on more than one pull request in ten.

**6. One independent AI review, before CI, on the final commits, blockers only.**
Too large to review means split it, not review it badly (S32). The owner reads what
cannot be undone; the rest may be read after the merge (S19).
- *Why us:* the busy projects do not wait for approvals, and one owner cannot read
  this many changes.
- *Cost:* model use for each change. It is the same kind of model that wrote the
  code, so shared blind spots remain. We have no figure for what it catches.
- *On a day like ours:* 34 merges on the busiest day; no owner reads those well.
- *It failed if:* reverts follow faults the review should have named, or most of
  its findings are dismissed.

## What not to copy

- **GitHub's merge queue.** Only for public repositories owned by an organization,
  or private ones of organizations on Enterprise Cloud (S34). A personal account
  has auto-merge and branch rules instead. Moving to a free organization would
  open the queue, but not more Macs: Free, Pro and Team all stop at five (S36).
- **Orca's width.** Up to 40 test machines for one pull request, on a plan it says
  allows 1,000 jobs at once (S1).
- **Zed's paid runners** (S28), and **a person on duty** as in Chromium (S23).
- **One verdict over 178 jobs**, which almost never turns green (S42).
- **Retesting everything on the newest `main`, one at a time.** Rust pays hours for
  each full run (S11).
- **Stopping all merges while `main` is red.** With one owner that stops everything.
- **Retry until green as proof.** Chromium needs retries because it counts about
  20,000 flaky tests (S22). We do not; a retry stays a sign of a flake.
- **Rules against agents that act alone** (S21, S29). They protect volunteer
  reviewers from strangers. The part to keep: someone answers for each change.

## What stays unproven

- Whether GitHub withheld Macs because of the limit of five. Our runs used two each,
  so a third at once would wait. One look on 2026-12-23, 15:43 UTC, speaks against
  it: one macOS job ran while four had waited six to nine minutes (ours).
- Whether Windows can leave pull requests: count failures seen only there.
- Whether small pull requests lower faults here. No source we read proves it for
  agents; S40 shows a weak link with acceptance, not with quality.
- How Orca and OpenClaw instruct their agents outside their public files.
- Chromium's sizes and reverts, and the cause of each closed Rust rollup.
- Sources marked `part` were read by section or through a tool that summarises.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Orca, CI runners](https://github.com/stablyai/orca/blob/main/docs/readme/ci-runners.md) | Orca, undated | 2026-12-24, full | MIT | Free runners on an Enterprise plan; up to 40 shards | ours | asserted |
| S2 | [Orca, hourly macOS build](https://github.com/stablyai/orca/blob/main/.github/workflows/hourly-mac-build.yml) | Orca, undated | 2026-12-24, part | MIT | A build, not tests; skips when nothing moved | ours | rule |
| S4 | [Orca, Git and review work](https://github.com/stablyai/orca/blob/main/docs/agents-md-refs/git-workflow.md) | Orca, undated | 2026-12-24, full, api | MIT | Rerun only the failed jobs | ours | rule |
| S5 | [OpenClaw, pull request review flow](https://github.com/openclaw/openclaw/blob/main/contributing/reference/pull-request-review-flow.md) | OpenClaw, undated | 2026-12-24, full, api | MIT | Simplify, one local review, advisory bots | ours | rule |
| S6 | [OpenClaw, testing skill](https://github.com/openclaw/openclaw/blob/main/.agents/skills/openclaw-testing/SKILL.md) | OpenClaw, undated | 2026-12-24, part, api | MIT | A retry proves nothing; match messages, not job names | ours | rule |
| S7 | [OpenClaw, which checks run where](https://github.com/openclaw/openclaw/blob/main/contributing/ci/scope-and-routing/selection.md) | OpenClaw, undated | 2026-12-24, part, api | MIT | What moved to the hour, what slipped through, what came back | ours | measured |
| S8 | [OpenClaw, scheduled workflows](https://github.com/openclaw/openclaw/blob/main/contributing/ci/scheduled-workflows.md) | OpenClaw, undated | 2026-12-24, part, api | MIT | Duplicates and inactivity | ours | rule |
| S9 | [Autoreview skill](https://github.com/openclaw/agent-skills/blob/main/skills/autoreview/SKILL.md) | OpenClaw, undated | 2026-12-24, part, api | MIT | Blocking findings only by default | ours | rule |
| S10 | [Rust Forge, rollup procedure](https://github.com/rust-lang/rust-forge/blob/main/src/release/rollups.md) | Rust project, undated | 2026-12-24, part, api | Apache-2.0 | How a rollup is made and split | ours | rule |
| S11 | [Rust compiler guide, testing with CI](https://github.com/rust-lang/rust/blob/main/src/doc/rustc-dev-guide/src/tests/ci.md) | Rust project, undated | 2026-12-24, part, api | MIT or Apache-2.0 | Linux set, full suite in turn, about 10 a day, try builds | ours | asserted |
| S12 | [Rust, CI job list](https://github.com/rust-lang/rust/blob/main/src/ci/github-actions/jobs.yml) | Rust project, undated | 2026-12-24, part, api | MIT or Apache-2.0 | macOS and Windows only in the full suite | ours | rule |
| S13 | [Tide, maintainer's guide](https://github.com/kubernetes-sigs/prow/blob/main/site/content/en/docs/components/core/tide/maintainers.md) | Kubernetes, undated | 2026-12-24, part, api | Apache-2.0 | Batches first, singles after a failed batch | ours | rule |
| S14 | [Kubernetes, Prow settings](https://github.com/kubernetes/test-infra/blob/master/config/prow/config.yaml) | Kubernetes, undated | 2026-12-24, part, api | Apache-2.0 | Batches of up to 15; flake fixes first | ours | rule |
| S15 | [Kubernetes, flaky tests](https://github.com/kubernetes/community/blob/main/contributors/devel/sig-testing/flaky-tests.md) | Kubernetes, undated | 2026-12-24, part, api | Apache-2.0 | No automatic retries; quarantine with an urgent issue | ours | rule |
| S16 | [Kubernetes, pull request guide](https://github.com/kubernetes/community/blob/main/contributors/guide/pull-requests.md) | Kubernetes, undated | 2026-12-24, part, api | Apache-2.0 | Many small over few large | ours | asserted |
| S17 | [Kubernetes, release phases](https://github.com/kubernetes/community/blob/main/contributors/devel/sig-release/release.md) | Kubernetes, undated | 2026-12-24, part, api | Apache-2.0 | Freeze, then a branch | ours | rule |
| S18 | [LLVM developer policy](https://github.com/llvm/llvm-project/blob/main/llvm/docs/DeveloperPolicy.md) | LLVM, undated | 2026-12-24, part, api | Apache-2.0 with LLVM exception | Revert first; small steps | ours | rule |
| S19 | [LLVM code review policy](https://github.com/llvm/llvm-project/blob/main/llvm/docs/CodeReview.md) | LLVM, undated | 2026-12-24, part, api | Apache-2.0 with LLVM exception | Review after the commit | ours | rule |
| S20 | [LLVM, checks before merge](https://github.com/llvm/llvm-project/blob/main/.github/workflows/premerge.yaml) | LLVM, undated | 2026-12-24, part, api | Apache-2.0 with LLVM exception | Projects chosen for each system; compiler cache | ours | rule |
| S21 | [LLVM AI tool policy](https://github.com/llvm/llvm-project/blob/main/llvm/docs/AIToolPolicy.md) | LLVM, undated | 2026-12-24, full, api | Apache-2.0 with LLVM exception | A person answers for each change | ours | rule |
| S22 | [Chromium commit queue](https://github.com/chromium/chromium/blob/main/docs/infra/cq.md) | Chromium, undated | 2026-12-24, full, api | BSD-3-Clause | Reuse, retry without the change, entry bar, flaky count | ours | asserted |
| S23 | [Chromium gardening](https://github.com/chromium/chromium/blob/main/docs/gardener.md) | Chromium, undated | 2026-12-24, full, api | BSD-3-Clause | Duty, authority to revert, tree states | ours | rule |
| S24 | [Chromium fault attribution](https://github.com/chromium/chromium/blob/main/docs/cq_fault_attribution.md) | Chromium, undated | 2026-12-24, full, api | BSD-3-Clause | New or already on the main line | ours | rule |
| S25 | [Chrome release cycle](https://github.com/chromium/chromium/blob/main/docs/process/release_cycle.md) | Chromium, undated | 2026-12-24, part, api | BSD-3-Clause | A branch every two weeks | ours | rule |
| S26 | [nixpkgs contributing guide](https://github.com/NixOS/nixpkgs/blob/master/CONTRIBUTING.md) | NixOS, undated | 2026-12-24, part, api | MIT | Large rebuilds go to a staging branch | ours | rule |
| S27 | [nixpkgs CI notes](https://github.com/NixOS/nixpkgs/blob/master/ci/README.md) | NixOS, undated | 2026-12-24, full, api | MIT | Merge bot; branches that move only when the build passes | ours | rule |
| S28 | [Zed, test workflow](https://github.com/zed-industries/zed/blob/main/.github/workflows/run_tests.yml) | Zed, undated | 2026-12-24, part, api | GPL and AGPL project; ideas only | Affected crates; a small second run in the queue; rented runners | ours | rule |
| S29 | [Zed contributing guide](https://github.com/zed-industries/zed/blob/main/CONTRIBUTING.md) | Zed, undated | 2026-12-24, full, api | GPL and AGPL project; ideas only | Three open at most; no giant refactorings; no agents acting alone | ours | rule |
| S30 | [Home Assistant review process](https://github.com/home-assistant/developers.home-assistant/blob/master/docs/review-process.md) | Home Assistant, undated | 2026-12-24, full, api | licence not identified; ideas only | One thing each; dependency updates alone | ours | rule |
| S31 | [Home Assistant CI](https://github.com/home-assistant/core/blob/dev/.github/workflows/ci.yaml) | Home Assistant, undated | 2026-12-24, part, api | Apache-2.0 | Partial or full suite; a label for full | ours | rule |
| S32 | [Home Assistant AI reviewer](https://github.com/home-assistant/core/blob/dev/.github/workflows/pr-reviewer.md) | Home Assistant, undated | 2026-12-24, part, api | Apache-2.0 | First review by a bot; a size limit | ours | rule |
| S33 | [Home Assistant releases](https://contributors.home-assistant.io/releases/) | Home Assistant, undated | 2026-12-24, part | no licence seen; facts only | Monthly, after a week of beta | ours | rule |
| S34 | [GitHub, who may use merge queues](https://github.com/github/docs/blob/main/data/reusables/gated-features/merge-queue.md) | GitHub, 2025-01-29 | 2026-12-24, full, api | CC BY 4.0 | Organizations only | ours | rule |
| S35 | [GitHub, managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) | GitHub, undated | 2026-12-24, full, api | CC BY 4.0 | One build for each entry; how a red one is dropped | ours | rule |
| S36 | [GitHub Actions limits](https://docs.github.com/en/actions/reference/limits) | GitHub, undated | 2026-12-24, part | CC BY 4.0 | 20 jobs on Free; five on macOS up to Team | ours | rule |
| S37 | [GitHub, delays of scheduled runs](https://github.com/github/docs/blob/main/data/reusables/actions/schedule-delay.md) | GitHub, 2024-03-06 | 2026-12-24, full, api | CC BY 4.0 | The start of an hour is busy; runs may be dropped | ours | rule |
| S38 | [GitHub, pull request merges](https://docs.github.com/en/pull-requests/reference/pull-request-merges) | GitHub, undated | 2026-12-24, part, api | CC BY 4.0 | Members count as merged when their commits arrive | ours | rule |
| S39 | [Parallel batch testing](https://arxiv.org/abs/2308.13129) | Fallahzadeh, Bavand, Rigby, 2023-08-25 | 2026-12-24, part | arXiv default licence; ideas only | A batch of four on Chrome's history | ours | measured |
| S40 | [Where AI coding agents fail](https://arxiv.org/html/2601.15195) | Ehsani and others, 2026-01-21 | 2026-12-24, part | CC BY 4.0 | Unmerged agent pull requests tend to be larger | ours | measured |
| S41 | [Google, small changes](https://google.github.io/eng-practices/review/developer/small-cls.html) | Google, undated | 2026-12-24, part | licence not identified; ideas only | 100 lines reasonable, 1,000 usually too large | ours | asserted |
| S42 | [GitHub REST API](https://docs.github.com/en/rest) | GitHub, undated | 2026-12-23, part, api | GitHub terms; facts only | Every figure marked measured; commands below | none | measured |
| S43 | [Prow jobs](https://github.com/kubernetes-sigs/prow/blob/main/site/content/en/docs/jobs.md) | Kubernetes, undated | 2026-12-24, part, api | Apache-2.0 | Always-run and by-path jobs | ours | rule |
| S45 | [Rust Forge, release process](https://github.com/rust-lang/rust-forge/blob/main/src/release/process.md) | Rust project, undated | 2026-12-24, part, api | Apache-2.0 | Beta and stable branches, picked fixes | ours | rule |
| S46 | [How LLVM is released](https://github.com/llvm/llvm-project/blob/main/llvm/docs/HowToReleaseLLVM.md) | LLVM, undated | 2026-12-24, part, api | Apache-2.0 with LLVM exception | Branches in January and July | ours | rule |
| S47 | [Orca contributing guide](https://github.com/stablyai/orca/blob/main/.github/CONTRIBUTING.md) | Orca, undated | 2026-12-24, part | MIT | Outside ideas are often rebuilt in a new pull request | ours | asserted |
| S48 | [Zed nightly release](https://github.com/zed-industries/zed/blob/main/.github/workflows/release_nightly.yml) and [cherry-pick](https://github.com/zed-industries/zed/blob/main/.github/workflows/cherry_pick.yml) | Zed, undated | 2026-12-24, part, api | GPL and AGPL project; ideas only | Twice a day; a fix carried to a release branch | ours | rule |
| S49 | [OpenClaw, landing rules](https://github.com/openclaw/openclaw/blob/main/.agents/skills/openclaw-pr-maintainer/references/landing.md) | OpenClaw, undated | 2026-12-24, part | MIT | A red main line is repaired by a direct fix | ours | rule |

### Commands behind S42

- Merged, revert titles, open and closed counts: `gh api "search/issues?q=repo:<repo>+is:pr+is:merged+merged:2026-12-14..2026-12-20&per_page=1"`, with `+revert+in:title`, `+is:open` or `+is:closed+is:unmerged`.
- Sizes and hours: `gh pr list --state merged --limit 200 --search "merged:2026-12-16" --json changedFiles,additions,deletions,createdAt,mergedAt`.
- Checks and reviews of merged pull requests: the same with `--limit 40`, `merged:2026-12-17` and `statusCheckRollup`, `reviews` or `comments`. Checks counted are those not skipped or neutral, including small ones such as a contributor agreement. Rust gave 19, Kubernetes 15, Zed 7, the others 40, VS Code included.
- Rollups: `--search "\"Rollup of\" in:title merged:2026-12-14..2026-12-20"`, sizes from the titles.
- Hourly runs: `gh api "repos/<repo>/actions/workflows/<file>/runs?event=schedule"`, with `status=success` for the green count.
- Branch rules: `gh api repos/<repo>/rules/branches/<branch>`.
- Chromium: the last page number of the commits list with `per_page=1`.
