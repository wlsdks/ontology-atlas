---
title: Development checks
doc_type: runbook
status: current
area: process
---

# Development checks

> How to choose the checks for a change, where CI internals live, how a pull
> request merges, and what each lane costs. `pnpm checks:changed` is the registry of which check covers
> which path (its rules live in `scripts/lib/check-rules/`), and
> [Repository commands](#repository-commands) names the contributor commands. The reasons a gate exists
> live in the decision records and in the gate's own header, not here.

## Default gate

Start with the planner to inventory candidates without running them:

```bash
pnpm checks:changed
```

It reads the Git diff (tracked and untracked), printing direct sibling checks
and escalation candidates. Select the smallest checks that cover the actual
change and its relevant failure modes; state what ran and any remaining risk.
Escalate to `pnpm test:run`, `pnpm lint`, `pnpm build`, broad Playwright, or
desktop packaging when a failure, shared contract, routing, configuration,
release surface, or user workflow requires it. Keep required CI unchanged.

A worker on a slice of parallel work runs `pnpm checks:changed -- --run --slice`
once, when the work is finished: static checks, the unit tests nearest to the change,
every contract test, and the tests and clippy of the crates it touched. It asks about the slice's own
changes since the integration branch it grew from, and lists every failure of one run. After a small fix it reruns only what
failed; after the lead has merged the slice it does not run slice checks again.
The run names in one line what it leaves out: every slow step (browser specs,
builds, the Windows Rust lint, the MCP comparison, the program
size, desktop readiness), `knip` and the `test:mcp` suites
(`leftForIntegration` in `scripts/lib/ci/check-steps.mjs`). A worker may run by
name a browser spec that proves its own behaviour. `pnpm integration:add` runs
the same light checks on the merged tree, and `pnpm integration:pr` runs every
check once on the whole change, the slow ones included.

A local run is not the whole of what CI runs. Of the unit tests it runs the
changed ones and those nearest to each changed file: the tests that import it, or
else those of its first importers that have any; of the Rust tests, each changed crate and the changed modules of the app.
A changed file that holds macOS code also keeps the crates and the parts of app
modules (`git::document`, not all of `git`) that use it directly, because its pull request may start no Mac. The last line names
what is left to the pull request's CI, whose plan reads the whole mapping
(`scripts/lib/ci/local-run.mjs`); `--wide` runs that here too, for a defect CI
found further away.

`--run` orders the checks (the generators `docs-vault:build` and
`messages:build`, then the last run's failures, fast static checks, contracts and
clippy, other tests, and slow builds, Rust and browsers), runs Vitest files and `node --test` files of
the same flags in one process each, and stops at the first failure;
`--keep-going` runs everything, unless a generator, a build or the type check
fails, which ends it since everything after would fail for the same reason. The
last lines name the command that reruns just what failed, how long the run took
and what the kept passes saved. A step that
passed on the same inputs is skipped: its command, the Node version, the
behaviour-changing environment, the root manifests, and either its unit test's
import closure with Vitest's setup or the whole content tree plus the
git-ignored generated output, hashed after the generators ran. Generators,
failed steps, every member of a batch that exited non-zero, network and
unclassified commands are never recorded.
Records live in `atlas-check-passes/` under the Git common directory, shared by
worktrees and pruned past 5,000; `--fresh` ignores them, and under `CI` none is
read or written: a pull request and a release run whole.

**Kept unit tests in a run by hand.** `vitest run` over folders leaves out each
unit test file that passed on the same inputs, prints how many, and always runs a
file named by its path. A test that asks the `site-data` program counts what that
program is built from. A file that reads the disk otherwise, contract tests, a
watch, and a run with an option such as `-t` or `--coverage` run whole, as CI does.
`ATLAS_RUN_EVERY_TEST=1` runs every file (`scripts/ci/vitest-kept-files.mjs`).

**Kept browser and Rust passes.** A Playwright step keeps one pass per spec
file, and a Rust step one per crate for its tests, its clippy and its Windows
clippy; the next run starts only those without one
(`scripts/lib/ci/kept-passes/`). A chain such as
`pnpm build:unless-built && ... playwright test` is run as its build and its
step, so the build is an input and not a part to repeat.

| Pass | Runs again when one of these changes |
|---|---|
| Spec file | its flags; the spec, what it imports and the files and folders its sources name; `playwright.config.ts` and its imports; the built folders' content, or for the dev server every file the bundle is built from; the `site-data` program's sources; the generated data; the lockfile, root manifests and installed packages; Playwright, the browser, Node and the operating system; the variables they read |
| Crate | its files and those of every workspace crate it depends on; each repository path its Rust names (`../`, `include_str!`, `CARGO_MANIFEST_DIR`); every `Cargo.toml`, `Cargo.lock`, `clippy.toml`, `.cargo/`, `rust-toolchain.toml` and the nextest configuration; the compiler, Cargo, nextest and Git versions; the flags, the target and the variables it reads |

A spec that asks whether a path exists, and a crate that can climb to a folder
that no literal names and nobody declared, are keyed on the whole content tree; one that runs Git there
also on the commit. Never kept: a spec in `TIMED_SPECS` or one that reads a
clock, a pass that needed a retry, a pass whose key differs after the run, a
crate of a failed clippy or a failed build (they name no crate), a spec that
starts a program other than `site-data` and Git, and a run against a dev server
that was already listening. What a key cannot see, and so could give a false
pass: a test that reads the machine outside the repository, a path put together
at run time from parts no source names, and a crate that compiles only beside
the others of the whole workspace. Every pull request and release runs whole, so
such a pass costs a local surprise; when one happens, correct the key.

**Heavy slots.** A real `--run` gives each step that uses many cores (Playwright,
cargo, the builds, `desktop:check`, Vitest and `node --test`) a place on this
computer's processor, and so do `pnpm rust:test` by itself and the MCP program
build after a pull or before a push (`scripts/lib/heavy-slots.mjs`). Give any
other heavy command its place with
`node scripts/lib/heavy-slots.mjs run -- '<command>'`: a bare `cargo test` or
`cargo clippy` is counted by nobody, and three sessions that type it start three
builds with a process per core each. Four rules decide who runs:

1. **All Rust builds share one pool of compile jobs**, a third of the cores
   (`scripts/lib/build-jobs.mjs`). Cargo and rustc start a further job only with
   a token from the pipe named in `CARGO_MAKEFLAGS`, and each build has one job
   that needs none. So no build waits for another to end, and several start
   hardly more compilers than one.
2. **Steps run beside each other while there is room.** The first always starts.
   At most six are at work (`ATLAS_HEAVY_SLOTS`), and a further one starts once
   the computer, whoever uses it, keeps a sixth of its cores and a quarter of its
   memory free with it. A Rust step counts for five cores, what its tests use; any
   other for a third of the computer.
3. **Who came first goes first.**
4. **A step that measures time runs alone**: Playwright and `*.perf.*`. While
   checkouts from before 2027-01-02 are about it can wait long: they do not know
   the line, and each may take slot 0 before it.

Two checkouts given one build folder (`CARGO_TARGET_DIR`) take turns for a whole
Rust step, since one would test the programs of the other.

A build that is killed takes its tokens with it. The pool is made anew when a
step starts and no other is at work, or when it finds the holder file that a
killed, stopped or silent step left. Each pool has a name of its own, and a step
keeps to the one it joined. With an empty pool a build goes on with one job; with no pipe cargo makes a pool of its own, as large as `CARGO_BUILD_JOBS`.
Neither waits for ever.

How many compilers that gives on an 18-core Mac: the pool's five tokens, and one
job for each Rust build at work. Room for five cores each lets about three start,
so eight; eleven if all six places held a build. Builds that still run after a
kill keep the old pool, so each kill can add one. No build starts more than its
own six, so 36 is the limit for six builds, and it takes five kills in a row. Not
counted: a step that waited two hours and runs anyway, and an older checkout,
which starts up to six of its own. The most seen at once was twelve, counted once
a second over the whole Mac with older checkouts at work.

Each place is a lock file in `/tmp/atlas-heavy-slots/` taken
through `lockf`; the operating system gives it back when the step ends or dies.
A step that waits says for whom and how many are before it, every minute, and
then how many seconds it waited. A step at work runs with
`ATLAS_HEAVY_LOCK_HELD=1`, so a heavy job it starts runs at once instead of
waiting for its own parent; under `CI`, or without `lockf`, nothing waits.
`pnpm heavy:who` lists the holders. `ATLAS_HEAVY_WAIT_SECONDS`, default 7200,
bounds a wait, after which the step runs anyway. A checkout from before
2027-01-02 holds slot 0 for its whole step and knows no pool; the others start
beside it where there is room. What was measured is in
[`docs/improvements/checks/builds-share-their-jobs.md`](improvements/checks/builds-share-their-jobs.md).

**Lanes.** With `--keep-going` or `--slice`, and not under `CI`, a run makes its
generated files first and then goes in three lanes at once: Rust, script tests,
and the rest (`scripts/lib/ci/check-lanes.mjs`). Each lane names its failures,
and the run fails if any lane does.

A step also gets a share of the cores, so that it leaves the
rest to the person instead of starting a process per core: a third of the cores,
and less where `ATLAS_HEAVY_SLOTS` is set above three (6 on an 18-core Mac), as `CARGO_BUILD_JOBS`,
`RUST_TEST_THREADS` and `VITEST_MAX_WORKERS`, and twice that as `NEXTEST_TEST_THREADS`,
whose tests mostly wait for a process they started; Vitest
reads it everywhere, and the pre-push lanes get it too. The cap lowers the peak, not the work: Vitest at 6 workers
instead of 9 used 6.4 cores on average instead of 8.7 and took a third longer
for the same CPU seconds (2026-12-20). A value you set yourself stays. A step in a slot runs at
a lower priority (nice 10), so your own programs come first; Playwright and
`*.perf.*` steps keep the ordinary one, because they measure frames and time.
CI gets neither.

**What a run prints.** A step that passed prints its time, and only the tests that
needed a retry; a failed one prints its cause and the path of its whole output,
kept three days under the temporary folder (`scripts/lib/ci/step-output.mjs`).
`ATLAS_FULL_OUTPUT=1` prints every line as it comes.

**Silent steps.** A real `--run` ends a step that prints nothing for five
minutes, with every process it started, counts it as failed and lists it with
its silence (`scripts/lib/ci/watched-step.mjs`). A shipped-profile release
build may be silent for fifteen. Waiting for a place is not silence, and
neither is the time a Mac sleeps. Steps are not watched on Windows.

**Programs left behind.** A step that passed fails when a program of its process
group still runs five seconds later, and so does `pnpm rust:test` for a program
that lives in the temporary folder the run gives its tests. The program is
named and ended (`scripts/lib/ci/left-programs.mjs`). One that left both the
group and the folder is not seen, and no program of another run is looked at.

A script or test that gives a blocking child process its input does so through
`spawnWithInput` (`scripts/lib/spawn-with-input.mjs`), which has a time limit:
`spawnSync`'s own `input` can leave both sides waiting forever on macOS
(`child-process-input.contract.test.ts`).

## What a local run cannot see

Local checks run on a Mac from a full clone, and CI does neither, so a local
pass leaves three gaps:

- **History.** A local clone holds every commit and every old file. In CI only
  the jobs that compare with a base hold every commit (`fetch-depth: 0`); the
  rest, the Rust test jobs among them, check out one. The planned machines hold
  no old file contents but those of the base (`filter: blob:none`), and Git
  fetches another one when it is read. In a job with one commit, a test that reads this
  repository's history, such as a pinned commit or `git log`, passes here and
  fails there. Build the history such a test needs in a temporary repository
  (`src-tauri/crates/workarounds/src/count/tests.rs`).
- **The platform.** Only macOS branches run here. A `#[cfg(windows)]` or
  `#[cfg(target_os = "linux")]` test runs only in the whole run of
  `windows-beta-check.yml`, up to four hours after the merge; a pull request compiles and
  lints that code but runs none of it. `pnpm rust:lint:windows` compiles and lints the Windows
  branches of the platform crates from this computer (`RUST_CRATES=ontology-atlas`
  adds the app crate) but runs none of them. A `\\?\C:\…` path or a CRLF
  checkout shows only on Windows, so the two commonest causes now fail here
  first: `src-tauri/clippy.toml` refuses `std::fs::canonicalize`, and
  `.gitattributes` pins every text file to LF.
  A file name Windows cannot have fails its test on every other system:
  `src-tauri/crates/test-tempfile` looks through each temporary folder as it goes.
- **The computer's state.** Other worktrees, a person's Git configuration and
  `HOME` exist here, not on a runner, and change while parallel sessions run.
  A test reads none of them; it makes what it needs in a temporary folder.

## Where CI internals live

How main treats a reviewed PR's result, how pre-push and PR CI split the
lanes, and how browser and unit jobs are sharded belong to the code that does it: the
headers of `scripts/ci/classify-change.mjs`, `scripts/ci/run-ci-lane.mjs`,
`scripts/ci/run-playwright-ci.mjs`, `scripts/landing/pr-land.mjs`, and the workflow files
under `.github/workflows/`.

Pre-push validates the pushed commit, refuses a checkout that could mask its
inputs, and runs up to four lanes in parallel: the type check, lint on the
changed files, the Node tests the change maps, and the crate-boundary
contract (`family_boundary`) when a crate manifest, a route tree or the generated
register of both changed, the same inputs as its `checks:changed` row.
It runs no Vitest: Checks runs the tests a change
reaches on every landing, and the hook's own unit lane had been 80% of local
push time while finding at most one real failure in three days
(`docs/records/decisions/2026-12-20-ci-owns-unit-tests-not-pre-push-fda56087-82b4-4f16-bd79-c51730405598.md`).
For unit feedback before the push, run `pnpm checks:changed -- --run` (a slice:
`--slice`). It builds the docs vault only when the type check or a Node test
will read it. Every other gate (documents, records, workflows, languages, licenses)
runs in CI only, which ran each of them either way and had seen none of them
fail in two months. The whole hook includes preparation in its reported
duration. Full contract, Knip and browser suites remain CI work. The hook builds a stale MCP program only
when a lane will start it (an `mcp/` or `cli/` change, or a selected script
test whose imports enter `mcp/`); beyond that contract a Rust change runs no
Rust in the hook, because `pnpm checks:changed -- --run` does it before the hand-over
and the whole run of `main` does it on every OS after the merge, and `pnpm checks:changed` names the changed crates' and app modules' `pnpm rust:test` locally, and that of a
crate whose Rust names a changed file by its repository path, as a shared case table.

**Before a merge, GitHub does not test the app's Rust.** The app's own Rust
tests, and those of every crate that touches files, processes or the operating
system, run only on the author's computer: `pnpm checks:changed -- --run`, which
runs the changed crates and the app modules the change is in, not the whole app.
What a Mac cannot compile, a pull request does: the changed platform crates are
linted on Windows, and the changed crates of the app compiled and linted on Linux.
Their tests run on `main`, up to four hours after the merge or right after an
integration branch, and those of macOS only before a release: most changes are
written, and their Rust tests run, on a Mac. An author whose change needs one of them starts that one on the
branch: `gh workflow run windows-beta-check.yml --ref <branch> -f systems=windows`
(or `macos`, `linux`, or two of them in quotes), before the pull request is ready,
because `pnpm pr:land` waits for every check of the head. `-f systems=all` takes 60 to 90
machine minutes; without a name the run on a branch or a tag stops at its plan.

Rust runs in `windows-beta-check.yml` (`Rust Checks`). A pull request that
touches Rust, and `main`'s hourly checks (below), get the dependency audit, the formatting check, the plan
and the tests of the portable crates it reaches, all on Linux. A pull request also gets
`Lint Rust on Windows` for the platform crates it reaches and the compile and clippy
steps of `Check and lint the app on Linux` for those of the app, side by side with
Checks: from 2026-12-24 to 31, 13 of 45 red runs of this workflow failed in one of the
two, and the app did not compile on Windows and Linux for nine hours of `main`.
`node scripts/ci/rust-test-crates.mjs` splits the workspace: a crate with no OS
branch (`cfg(windows)`, `cfg(unix)`, `cfg(target_os)`, `cfg(target_family)`,
`std::os::*`) and no file system or process in its sources is portable, and
`node scripts/ci/rust-impact.mjs` selects the changed ones and their dependents
(version fields alone select none). `Plan Rust checks` also runs the planner's own
tests, so a file a portable crate reads that would not start this workflow fails
the pull request.

A **whole run** of `main` tests and lints every crate on Windows, compares the
goldens there, tests the portable crates and checks, lints and tests the app on
Linux. It runs every four hours, unless one already passed on the same tree, and
by hand on `main` without a name. When none started for six hours, `pnpm pr:land` starts
one: GitHub fires a schedule best-effort and once fired none for five weeks
(`docs/records/decisions/2026-12-11-no-scheduled-workflows-dispatched-browser-runs-9e98e3bf-fb03-4938-88ab-2547b9223ab6.md`).
After an integration branch it starts one, and a whole browser run, at once. It holds
no merge. Every landing and `pnpm main:health` name a red one with its
failed jobs, what merged since the last green one, and the time by which it is
repaired: two hours after `main` turned red the merge that broke it is reverted
(`REPAIR_HOURS`, `scripts/lib/landing/pr-land/main-health.mjs`).

A run by hand names its systems in its title and speaks for those alone
(`scripts/desktop/whole-rust-run.mjs`): a green one when each of their jobs
passed, in it or in the run it reused, a red or running one for what it was
started for. A release needs two verdicts, Windows with Linux and macOS, on its
exact Git tree, or on an older commit after which only browser specs, contract
tests or workflows other than this one changed. A red run counts only against its
own tree. `pnpm desktop:release-prepare` asks for
macOS, one job on one runner, only when everything else is green.

Clippy runs per OS, because it lints only the `cfg` branches its host
compiles: macOS lints the whole workspace, Windows lints
the platform crates; `pnpm rust:lint:windows` runs the Windows one locally. Rustfmt is the same on every OS, so `Check Rust formatting`
runs it once on Linux beside the plan, and a formatting slip fails the run
within a minute while the other jobs go on. The test jobs run `cargo nextest run --profile ci`
(`src-tauri/.config/nextest.toml`): each test in a process of its own and the
test binaries side by side (a test that shares something of the computer with
others stands in a module `one_at_a_time_tests`, and those run one after another),
where `cargo test` ran one binary after another
(279 s against 91 s for the whole workspace on an M-series laptop at six at a
time). Only the libraries in `DOC_TESTED`
(`scripts/lib/check-rules/rust-doc-tests.mjs`) build doc-tests, which nextest
does not run: `Test portable Rust crates on Linux` runs them in a step of its
own, and `checks:changed` names the same command when such a library, or a crate
its doc-tests are written against, changes. `RUSTC_BOOTSTRAP=1` in it makes
stable rustdoc check the error code of each `compile_fail` block. Every other
library says `doctest = false`; `rust-doc-tests.contract.test.ts` refuses a doc
code block there and a listed library without its step.
Locally `pnpm rust:test`
runs the same nextest with the default profile, which retries a failed test once
and reports a pass on the retry as `FLAKY`; the `ci` profile does not retry. A test program that
runs Git links `test-git-settings`, so no Git setting of this computer decides a test. A debug build keeps the lines a
backtrace shows and not the types a debugger reads (`[profile.dev]`);
`CARGO_PROFILE_DEV_DEBUG=full cargo build` makes one that has both. `RUST_CRATES` sits on the cargo steps alone, because
`Swatinem/rust-cache` hashes every `CARGO*` and `RUST*` variable into its key
and a job-level selection kept pull requests from reading main's cache. The
Windows tests are built once and shared by four machines, with temporary
files on the D: drive the checkout is on. Test and lint jobs place an empty
stand-in for Tauri's `externalBin`, so none compiles the release profile. The
hourly run plans from the last commit of `main` whose own run was green; right above
that commit it reuses a run that passed the portable tests on the same tree (the pull
request's, `scripts/desktop/find-passing-run-of-tree.mjs`), and a whole run reuses only a
whole run of the same systems. Only main saves a Rust cache, and each whole run of
it saves every job's (`rust-cache-refresh.contract.test.ts`); the macOS jobs, which
main never starts, keep none. The installer is built, scanned,
installed and opened in `build-release-files.yml` alone.

The app on Linux needs a job of its own, `check-rust-linux`, because the hosted
runner lacks the GTK/WebKitGTK headers. It installs them in `ubuntu:22.04`, the
glibc floor the Linux release promises, and runs `cargo check` and clippy over the
app crate with an empty stand-in sidecar, then the app tests whose Linux branch
differs (the keyring readers, the AppImage MCP copy, the NVIDIA guard, the folder
watcher), since a compile cannot see a runtime failure, and every test of Work's
terminals (`terminal-host`, `started-work`, `machine-calls`) in real shells.

A release does not rerun the code's tests. Its `require-green-ci` job
requires a green full-set `Checks` run (a dispatch with no `compare_to`,
`scripts/desktop-release/check-release-full-checks.mjs`), green `Rust Checks` on
all three systems (`scripts/desktop/check-release-ci-runs.mjs`) and, for a stable
release, a green whole browser suite, on the tag's commit or its exact tree. It
waits for none, since `desktop:release-prepare` did, and prints the next step: a
rerun of a red run's failed jobs, or the run to start where none exists. No key
is used before it and the dependency audits pass. The release builds nothing: it
takes the files both build workflows made, scanned, installed and opened, signs,
notarizes and verifies them.

Before merge, a pull request's Checks run every contract test, whatever
changed, and beside them what the change can affect: changed-file lint, the
typecheck, and the unit suites whose import graph reaches it (a message part
counts as its composed catalogue). A pull request runs those within two imports, the quick ones and the
nearest of every changed file (`scripts/ci/near-tests.mjs`); main's hourly run starts every one, and there a
file that failed runs once more in a new process (`scripts/ci/failed-once.mjs`), because a red main holds every merge. `pnpm checks:changed` plans the same suite
once (`pnpm test:contracts`), documents included: a contract reads the tree from
disk as often as through an import, so no list of files can say which one judges
a change (`docs/improvements/checks/every-change-runs-every-contract-test.md`).

The plan also says how many machines a change takes (`machinesFor` in `scripts/ci/classify-change.mjs`):
one for up to five minutes of work, then one more while it saves 1.5 s of waiting for each second of
preparing it. Work is the tests' measured seconds and those of the long commands (`COMMAND_SECONDS`); a
machine with other lanes gets fewer tests (`ATLAS_SHARD_LOADS`). A machine is prepared once and runs its
lanes beside each other: every machine a part of the tests, the first the gates, the second (or only)
one the MCP checks, the last the measurements, alone. A change of the planner or the workflow
runs every gate and MCP check, and the unit tests that reach it. No list may name a file the Vitest
configuration is loaded from: `vitest related` answers it with every test.

Every plan checks the vault: `pnpm vault:audit` (each `path:` exists) and `pnpm vault:validate`
(each note's frontmatter and relations) fail the lane. On a pull request `pnpm vault:freshness` names
the notes whose code the change edits, as a notice on the run, and never fails; `pnpm checks:changed`
names the same ones before the push.

**`main` is checked at most once an hour, not after each merge.** One event, `check-main`, starts
`Checks`, the Linux part of `Rust Checks`, the website and the dependency audit on
`main`'s head, each as a run of its own. `main-checks.yml` sends it, and only for a head that has no
run yet:

- after a merge, `pnpm pr:land` asks for it when none started for an hour (`startMainChecks`). Two
  landings at once wait for each other there, and the second finds the first one's run;
- a landing with `--repairs-main` asks for it at once, since every other landing waits for the verdict;
- a landing that `main`'s verdict holds asks for it at once when no run has checked `main`'s head, and
  says so (`startChecksOfHead`). Many held landings start one run: a later one finds the first one's;
- a schedule asks every hour, for the merges no landing came after. GitHub starts one hours late
  (up to 13 hours between two starts of a six-hourly one, 19 to 24 December 2026), and once started none
  for five weeks. The last merge of an evening waits for it, or for the next
  landing; `pnpm main:health` and every new agent session name a head without a `Checks` or Rust run once
  the newest start is two hours old;
- by hand, for a release or a doubt: `gh workflow run main-checks.yml -f now=true`, which
  starts nothing beside a run of the head still going.

The runs of `Checks` on main share one group: a run that began finishes, and of those waiting only the
newest stays. Such a run plans, and its ratchets compare, from the newest commit of main whose own run
was green, and without one it runs every lane. One whose Git tree an earlier run of main or the full
set passed in every job (`scripts/desktop/find-passing-run-of-tree.mjs`) takes no machine and says which
run it reused, when the commit before it was green; a pull request's pass never counts, because it leaves
its far tests to main. The full set, including `pnpm knip` and every unit test, runs on a
manual run without `compare_to`, which every release requires on its commit, so
a suite no plan reached turns that run red before the release ships; `pnpm pr:land` and `pnpm main:health`, which every agent
session reads as it starts, warn while main's runs are red. The tests
split over machines by measured seconds (`scripts/data/vitest-file-durations.json`, refreshed
with `pnpm unit:durations`). `src` `.ts` tests run in the `unit-node` project
without a DOM; one that needs `window` or `document` joins
`scripts/data/vitest-dom-files.json`. `unit-node` shares one module graph per worker thread, so a
file that mocks a module or changes a global, the environment or the clock runs
alone, in `unit-node-isolated`; `contract-node` shares one the same way, beside
`contract-node-isolated`. A `jsdom` worker goes on from file to file and gives each a page,
built-ins and modules of its own (`vmThreads`, `scripts/ci/vitest-page-environment.mjs`), so a DOM
test may mock and fake freely; one that changes the time zone or replaces the page's address or
document runs in `jsdom-forks`. No list names
these files: `scripts/ci/vitest-isolation.mjs` reads it in their text, and a file
that must run alone for what its text does not show says `// @runs-alone: <why>`. Every Vitest run formats dates in UTC, the runners' zone:
`vitest.config.ts` sets `TZ` before any worker starts, so a test that builds a
time in the machine's zone fails on a contributor's machine as it does in CI.
The
`contract-node` project builds a missing or stale MCP
program before it runs (`tests/contract/support/mcp-program.global-setup.mjs`). Every Vitest run
likewise rebuilds a `site-data` program older than its sources first
(`scripts/packaging/site-data.global-setup.mjs`); in a checkout that never built
it, a test that asks it fails at once with the command.
The browser workflow keeps its own policy.

The plan job makes each Rust program the tests start ready (the MCP program, its build with
`differential-inputs` that the goldens judge, `site-data` for the map's layout, and the tests of
`src-tauri/crates/source-rules`, which hold every crate to its rules), building it on a cache
miss, and hands them to the machines as one artifact. It compiles them in one profile with few
optimisations (`scripts/ci/build-helper-programs.mjs`), so the crates they share compile once; no machine
builds one, and `ATLAS_MCP_RUST` names the goldens' program there. `ATLAS_SOURCE_RULES` names the folder of the
rule tests: the lane runner starts them for the planned `cargo test … -p source-rules --test …`
(`scripts/ci/source-rules.mjs`), each reading the checkout it is started in. The machines
start after it (`needs`), so none holds a runner while a build waits for one. A program is cached
under a digest of what reaches it (`scripts/ci/program-inputs.mjs`): its crates' sources,
the locked packages it links, the workspace's build settings (its development profiles only for a program built
with one), the Rust flags the job sets and the compiler, not the
app's version or the app's own dependencies. `main`'s hourly run saves the program and the Rust build
cache every pull request reads; until it does, a pull request on top of a merge that changed a program
builds that program itself. A pull request that changes a program keeps its own build for its
later runs, under a key `main` never asks for and GitHub shows to no other pull request; the job
refuses a program recorded for other sources before it hands it on. The release program's
size check runs in the full set alone, which every release requires; no pull request and no hourly run of `main` runs it. A `package.json` change confined to `scripts` entries runs the checks
for the files those scripts name plus the command-table, script-reference and
`checks:changed` tests; any other `package.json` field still runs every lane.
An edit under `scripts/lib/check-rules/` runs the advisor's own tests rather
than every lane.

CI tooling test edits keep their regression checks without promoting unrelated
lanes to full runs. Runtime planner edits, unknown paths and invalid comparison
history stay exhaustive. A unit test runs when its runtime imports reach a
changed file, or when it reads that file from the disk: a module on the way to a
`node:fs` import names the file or a folder above it
(`scripts/lib/import-graph/test-reach.mjs`). A path put together from data is
not seen, so such a test also names the folder. An edited message part
(`messages/<locale>/<namespace>.json`) runs the tests that hold that locale's
catalogue and reach a module reading the namespace
(`scripts/lib/import-graph/message-readers.mjs`); a module whose namespace is not
written down reads them all, and a new or deleted part runs every test holding the
catalogue. An edit of `src-tauri/Cargo.toml` or `Cargo.lock` that leaves the part
the `site-data` program is built from as the base has it runs none of that
program's tests (`scripts/lib/ci/known-against-base.mjs`). Both rules compare with
the base, so a run given paths by hand keeps the wider choice. A script's change runs every
script test that loads it through any chain of imports or starts it by path; no
rule lists them. The gates lane runs all its plain `node --test` files in one
command, beside each other. Exact default Node test files run
once across command aliases; flags and lifecycle hooks keep their semantics.

Merging waits for one context, `Required checks` in `checks.yml`, which passes
only when the impact plan and every machine it asked for succeeded. A pull request that changes
what only the website shows also runs the website's journey specs (`website-browser.yml`), because the
website deploys from `main` within the hour; `pnpm pr:land` waits for them as for every
check of the head. No other browser spec runs before merge. The browser suite (`e2e.yml`)
runs after merge on Linux: every night on main, right after an integration branch, on a release tag when
`pnpm desktop:release-run` dispatches it, and on any branch dispatched by hand.
A whole run (a dispatch with an empty `plan_from`) is
titled `Browser suite: whole run` and runs every journey spec on four shards,
the static-export and web-surface specs on a fifth runner, and the quarantined
specs on one more that never turns the run red. The measurement specs (`tests/e2e/post-merge-specs.ts`: frames, motion,
geometry, width and locale sweeps) stay out of a whole run; they run when
`checks:changed` or a planned dispatch maps a change to them, and all of them in
a whole run dispatched with `-f measure=true` (`PLAYWRIGHT_MEASUREMENTS=1`,
about 11 more minutes per shard). On this computer the ones that sample time or
frames (`TIMED_SPECS`) run one at a time, the others with the run's workers. Contrast audits are no drawing measurement and
run in every whole run. A stable release publishes
only over a green whole run on its own commit. The author proves screens before
merge: `pnpm checks:changed` names the mapped specs, and they run locally, on
a Mac most of the time, so a screen is seen on both systems. To run the mapped specs plus the merge smoke set
(`scripts/ci/merge-smoke-specs.mjs`) in CI, dispatch
`gh workflow run e2e.yml --ref <branch> -f plan_from=<main sha>`.

A flaky test goes into `tests/quarantine.json` (whole files, at most 10, each for
at most 14 days, with the run where it failed and then passed on a rerun of the
same commit). Every CI lane leaves a listed file out; each hourly run of `main` (Vitest)
and each whole browser run (Playwright) runs it and prints its verdict, and an
entry past `expires` turns the whole browser run red, which stops stable
releases. The pull request that fixes the test deletes the entry
and pastes `node scripts/ci/quarantine.mjs prove <file>`: 65 of 65 green
repeats. `pnpm checks:changed` leaves listed files out too, as CI does; a
command run by hand still executes them.

CI rejects focused `.only` tests on every execution path. It records a trace on
the first retry, preserves that trace even when the retry passes, and uploads
full failure evidence for failed jobs. These artifacts last seven days; ordinary
passing tests produce no automatic trace. A retry passing is evidence of an
intermittent failure, not evidence that its cause was fixed.

## Merging

`pnpm pr:land <number>` merges a reviewed pull request and keeps its original
commits; `.claude/rules/git.md` owns the rest of the merge workflow. No pull
request waits for another. Its own CI judges it: a draft is marked ready, its
run is awaited, and a red one goes back to its author. A green head that
contains today's `main` merges at once. One behind `main` is merged with it in a
temporary worktree on this computer, where every contract, the tests that reach
both sides and, when an import links them, the type check must pass; a conflict
or a failure there goes back with the command to run. When `main` moves
meanwhile, it asks once more only whether the merge is clean, and says so. Two
landings may do all this at the same time.

A shared test that fails runs once more. When it fails again and `main` alone
fails it with the same words on this computer, the pull request merges only
when `main`'s own runs on GitHub passed that very commit of `main`, and the log
says so. A green run of an older commit does not count.

While an hourly `Checks` or `Rust Checks` run of `main` is red, it merges nothing
and names the run and the failed job; it asks once more right before the merge.
`--repairs-main` merges the repair and starts `main`'s checks at once. The red is lifted by its own
green rerun, or by a later green run of `main` whose commit contains the red one's: each run
plans from the last green commit, so it covered what the red one did. A run cut off by a time limit is red,
and so is one being rerun. One that only lacked a machine, or that a person
cancelled before a job failed, does not count, and one that cannot be read is a
warning. A red whole run (Windows, the app on Linux) holds nothing: the
landing names it, with the time by which it is repaired or reverted, and goes on.

An integration pull request waits for the same checks as any other. Once it is
merged, the landing starts both whole runs of `main`, so what they find is known
within half an hour of the merge.

The branch on GitHub is deleted only while it ends at the merged commit.

While `main`'s newest whole browser run is red, or older than 48 hours, it
prints one line naming that run and its failing spec files. It still merges, but
the repair goes before other work: the spec is fixed or quarantined with that run
as evidence, or the merge that broke it is reverted within two hours. Until then
`pnpm desktop:release` prepares no release that holds the red commit.

Before a landing marks a draft ready, it runs the checks that take seconds on
the trial merge with today's `main`, in a temporary worktree of its own: `pnpm
knip`, judged as Linux judges it, and the lanes CI's own plan selects that are
only `node --test`. It leaves out the lanes that take 10 seconds or more or
start a Rust program (`SLOW_LANES`, `PROGRAM_LANES` in
`scripts/lib/landing/pr-land/fast-checks.mjs`), and no Rust build can start
there. A check that fails twice there and passes on `main` refuses that pull
request with its command and last lines, and no CI run starts. A check with no
verdict (packages missing, no time left, `main` failing it too) is named in one
line and left to CI. The checks have 45 seconds, a refusal takes a second and
third run on top, and the line at the end says how long it took. A pass is kept,
so the same tree on the same `main` is not run again. `--allow-failing="pnpm
knip"` leaves a named check out. A pull request that is already ready does not
run them.

A red run's failed jobs rerun once on the same head only when the runner, not
the code, failed them. The verdict reads every job of the red runs: a job that
only reads other jobs' results (`Required checks`, the one context `main`
requires, and the other `Require every ...` aggregates) does not count, and
each failed lane behind it must have stopped at a setup step (checkout,
toolchain, dependency install, cache, a handed-over artifact) or at no step at
all. A lane that stopped at a test, lint or build step is handed back without a
rerun, since the same commit is judged the same way; `--flaky=<job>` names a
lane known to flake, which then reruns once without naming the aggregate.

Each `pnpm pr:land <number>` appends one JSON line to `atlas/landings.jsonl` in
the repository's common Git folder: the pull request, its start and end, its
minutes, the minutes it waited on each cause (`CI running`,
`rerun of an infrastructure failure`, `GitHub to merge`, `other`) and its
outcome (`merged`, `not merged`). It stays on this machine and is
never tracked.

A `Release Desktop` run never holds `pnpm pr:land`: the release takes the
commit its tag names, the prepared head of the merged version branch, so `main`
keeps merging while the release is prepared and while it
runs (`docs/DESKTOP-MACOS.md`, "Release runbook").

## Lane budgets

Every lane costs someone's afternoon, so every lane says what it costs. The
**Measured** column is a 2026-09-12 snapshot (locally on a 12-core
Apple-silicon machine, in CI over the last 20 runs) and goes stale; re-measure
before relying on it. Measured pre-push times live in the record the hook
appends to, `atlas-push-times.tsv` in the repository's common Git folder
(format 1, `docs/features/harness.md`, "Push times"); Harness › Checks › Push
shows each lane's last time and the range of its recent passes from it.

| Lane | Budget | Measured | What it guards |
|---|---|---|---|
| **pre-push, whole hook** | 90 s | 2026-12-20, 89 pushes: 4,059 s of lane time, 3,247 s of it the unit lane (p90 105 s), which left the hook that day; re-measure from `atlas-push-times.tsv` | the common failure, found before CI |
| pre-push `crates` | — | 7.8 s from an empty build folder, 0.6 s warm (2026-12-14) | the crate-boundary contract, which a crate manifest's new dependency turned red in CI twice |
| pre-push `format` | — | 0.3 s (2026-12-29) | the formatting of operation files a macro lists, which `cargo fmt` does not see and which failed 5 of 6 red pull-request Rust runs |
| pre-push `typecheck` · `lint` · `scripts` | — | 2-8 s · 2-3 s · 14 s for this branch's script tests (2026-11-30) | types, ESLint on the changed files, the Node tests a changed script maps |
| **PR CI, wall clock** | 8 min | the plan, then the slowest machine | — |
| Checks · Check impact plan | 60 s, plus a program build | estimated from the steps it joins: 16 s to start, 2 s to plan, 23 s to fetch two stored programs; a missing layout program took 148 s to build | a missing plan is RED; the programs the machines start |
| Checks · Planned checks i/n | 480 s | not yet measured; the lanes ran apart until 2026-12-24 (gates 143 s, MCP 83 s, one third of the tests 183 s, each after 27-66 s of start-up) | the gates, the MCP boundary, every contract, the tests a change reaches, the measurements |
| Checks · Required checks | 10 s | 3 s | the one context `main` requires: the plan and every machine it asked for `success` |
| Browser surfaces | 180 s | 50 s (run 51877677126, 2026-12-26) | static-export-only behaviour, the unattended gateway; every whole run, so before a stable release |
| Browser suite (x4) | 960 s | 467 to 554 s per shard, 11.5 min end to end (run 51891972654, 2026-12-26) | rendered journeys; nightly on `main`, after an integration branch, before a stable release and by hand, never before merge |
| Website · journey specs in a browser (`website-browser.yml`) | 300 s | estimated: about 90 s of setup and build, then 153 test-seconds on four workers | a change of the website shows its pages, before the hourly deploy |
| **Native Rust, wall clock** | — | 15-19 min before 2026-11-29 (macOS cut at its 15-minute limit; Windows 961-1,326 s in the train runs of 2026-11-29) | — |
| Native · portable Rust crates on Linux | 360 s | measured 2026-12-18 and 19: 85 to 144 s in four runs | the crates whose answer is the same on every OS |
| Native · check Rust formatting | 60 s | estimated; rustfmt took 5 s inside the macOS lint job after an 11 s checkout and a 10 s toolchain install | rustfmt, beside the Rust jobs |
| Release · lint and test Rust on macOS | 2400 s | not yet run as one job; the lint took 138 to 311 s and the tests 945 to 1279 s, each with a cache this job does without (2026-12-24) | `unix` and macOS-only lint findings, the app and the platform crates on the shipped OS; then `granted-vault` alone, without the stand-in the app's tests turn on, refuses a folder nobody granted |
| Whole run · goldens on Windows | 600 s | estimated; the whole comparison of 364 cases took 5m24s after a 1m21s build, and Windows runs the 151 that touch the file system | the program answers the goldens on Windows where file systems differ |
| Pull request and whole run · lint Rust on Windows | 420 s | measured 2026-12-12: 97 and 147 s on an exact cache key, 211 s cold | `windows` lint findings |
| Whole run · build the Rust tests on Windows | 900 s | measured 2026-12-29: 881 s (run 52455890574) | the tests of the app and the platform crates build on Windows, once for the four machines below; the Windows script tests pass |
| Whole run · test Rust on Windows, 4 parts | 540 s | measured 2026-12-29: 378 to 506 s a part (run 52455890574), where one machine needed 23 min for the tests | the app and the platform crates on Windows |
| Pull request and whole run · check, lint and (whole run) test the app on Linux | 1500 s | the compile and the lint alone, as on a pull request, about 5 min with their setup (runs of 2026-12-24 to 31); the rest estimated; a cold check of the app crate took 77 s on a 17-core arm64 machine (2026-12-11) | `target_os = "linux"` code and Tauri's GTK/WebKitGTK half compile and lint clean in `ubuntu:22.04` (glibc 2.35), and its Linux-only tests pass |
| Whole run · key store on a real Secret Service and Credential Manager (`ATLAS_REAL_KEY_STORE=1`) | 90 s | estimated: the package install about 30 s, the tests seconds; never run before this change | a key saved through `StoredKey` reads back and deletes; an item keyring 3.6.3 wrote is read, updated in place as one item, and deleted |
| Native · reuse a passing run of the same tree (hourly and whole run of `main`) | 60 s | estimated; a sparse checkout and a few API reads | the test and lint jobs above skip on a tree an earlier run passed |
| Release · require green checks on the release commit | 60 s | not yet measured; it reads finished runs and waits for none | the release commit passed a full-set Checks, Rust on all three systems and, for a stable release, the whole browser suite |
| Windows beta · Rust audit (also in the release) | 40 s | not yet measured alone; its steps took 10 s inside the Windows job | Rust advisories and unsoundness, from a lockfile-only checkout |
| Release files · Windows installer and Linux packages (`build-release-files.yml`) | 2100 and 1200 s | the build step alone took 19 and 12 min on 2026-12-29 (run 52453975985) | the unsigned files a release takes build, install and open the map, and each is attested |
| Release files · macOS app (`build-release-files-macos.yml`) | 3000 s | the build step alone took 28 min on 2026-12-29 (run 52453975985); 10 min of reading the closed app come on top | the unsigned app builds, the map renders in it and it stays within its limits with its window closed; it is attested |
| Release files · bind each digest to its job | 20 s | estimated; a sparse checkout and one script | no build job reports another job's file |
| Release · take the verified release files | 150 s | estimated from 350 MB down and up | every built file came from this release's sources: its Git tree, or an older one only tests changed since |
| Hand Trial · profile, build, sign (by hand, on `main`) | 90, 900 and 180 s | estimated; never run yet; the first two run side by side | one Atlas with the hand is signed as a release is, or with a profile that fits where one is asked for; nothing is published |
| Check main · start main's checks | 20 s | not yet measured; three API calls and up to a minute's wait for GitHub to list the run | nothing by itself: it starts main's checks at most once an hour |
| Dependency audit (main's hourly checks; a pull request changing a manifest or lockfile) | 40 s | not yet measured; reads lockfiles, installs nothing | a high production advisory in the app or the bundled MCP server |
| Checks · Windows install canary | 100 s | derived from the release job's 57 s of shared steps | that **any** change can break `pnpm install` on Windows, which is why it carries no path filter |
| Pages · build · deploy · verify | 120 s · 30 s · 40 s | 97 s · 9 s · 18 s | the static export builds and the hosted surface answers |

These budgets live in this table only. Every workflow job declares a
`timeout-minutes`, and `tests/contract/ci-gates/workflow-budgets.contract.test.ts`
refuses a job without one and a required context no job produces.

Two things the numbers are not. The pre-push budget is **printed, not
enforced** — a gate that refused a green push because the machine was busy is
the defect `.claude/rules/testing.md` ("The timing rule") exists to stop. And a
lane's measured time is not a pass condition anywhere: only a job's own
`timeout-minutes` can fail on the clock, which is the mechanism these budgets
bound.

To re-measure a CI job: `gh run list --limit 20` then
`gh run view <id> --json jobs`.

The Windows install canary carries no path filter because any change can break
`pnpm install`; its header in `.github/workflows/checks.yml` records why.

## Repository commands

What each contributor command answers, sorted by command.

| Command | What it answers |
|---|---|
| `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p work-screen --lib generated_types` | Rewrites `src/shared/contract/work-status.ts`, the names, inputs and answers of Running's reads as the page asks them, from the Rust operations. Without the variable the same test fails while the two differ. `-p atlas-contract --test generated_types` does the same for `src/shared/contract/reading.ts`, and `-p agent-programs --test every_program` for `src/shared/contract/agent-programs.ts`, what the page asks of each agent program |
| `ATLAS_WRITE_REGISTER=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test family_boundary` | Rewrites the register of crates and routes, `docs/.generated/crates-and-routes.md`, from `cargo metadata` and the route trees. Without the variable the same test fails on a hand edit of the register, a crate without a `description`, a crate whose manifest states no `kind` or `domain` under `[package.metadata.atlas]`, an edge from a crate to a later kind (foundation, rule, service, program), a service crate depending on another, a crate that states no `stands_on`, a dependency that has to stand there and does not, or a line there with nothing behind it |
| `cargo nextest run --manifest-path src-tauri/Cargo.toml --locked --profile ci <-p crate...>` | The Rust tests CI runs, each in its own process with the test binaries side by side, every failure reported (`src-tauri/.config/nextest.toml`); the workspace has no doc-tests. Needs `cargo-nextest` (`brew install cargo-nextest` or `cargo install cargo-nextest --locked`) |
| `cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test app_files_inventory --test structure_rules` | Two tests over all shipped Rust; `structure_rules` (about 15 s) reads every crate and its tests too. It holds: each operation is listed, in a file of its own and named once; a transport only calls the dispatcher; an operation's input refuses unknown fields at every depth and names no `caller`; a composition names no window; and the lists of `src-tauri/shrinking-lists.toml` (old commands, shell commands, top-level modules, module edges) gain no line. Over every crate: no file named for a kind or `mod.rs`, no event announced by name, no `#[allow]`, no `tests/` file for one module, no second golden switch (each with a list there that only shrinks); no type named for a pattern, no test named `test_…`, only the listed Cargo features, and each environment variable with its purpose in `structure_rules/variables.rs`. `ATLAS_LOWER_LISTS=1` takes off lines that are gone. `app_files_inventory`: every file the app writes has its line in `src-tauri/app-files.toml`, and every line its writer: it reads all shipped Rust (about 15 s after the build) for write calls. A record, derived file or log of ours also names the test that keeps a newer build's file, or stands in the list of files still without one, which only shrinks. A function that writes nothing of the app's own, writes the path its caller gives, or only reads a name it spells is listed in `other_writers.rs` beside the test. The page's own records are held by `tests/contract/architecture/page-written-records.contract.test.ts` |
| `node scripts/ci/build-helper-programs.mjs [--mcp] [--layout]` | Builds the Rust programs CI's tests start, for the plan job of `checks.yml`: the MCP program and the one the goldens judge, and `site-data`. `CARGO_PROFILE_LOCAL_*` says how, and is part of their cache keys. Fails when either MCP program is of the other kind |
| `node scripts/ci/program-inputs.mjs digest --program=site-data\|site-data-beside-mcp\|mcp-server\|source-rules` · `record` · `check` | What a cached Rust program is built from, as the key CI caches it under. `record`, after a build, fails when Cargo read a file the key leaves out and writes the digest beside the program; `check` fails when a placed program is missing or was recorded for other sources. `site-data-beside-mcp` is `site-data` as the plan job of `checks.yml` builds it, with another profile and so another key (`SITE_DATA_PROFILES` in `scripts/packaging/build-site-data.mjs`) |
| `node scripts/ci/prune-superseded-caches.mjs [--repo=owner/name]` · `--apply` | The Rust caches on `main` that a newer entry of the same restore key replaced (older `v0-rust-<name>-<environment>-<lockfile>` rows sharing name and environment hash; a stale environment is left to GitHub's 7-day expiry, and ties, unreadable dates and every other key stay) and the space deleting them frees; deletes nothing without `--apply`, which `cache-prune.yml` passes every six hours |
| `node scripts/ci/quarantine.mjs run-browser` · `run-unit` · `check-expiry [--today=YYYY-MM-DD]` · `prove <file>` | Run the quarantined Playwright specs or Vitest files and print passed or failed per file; fail when an entry in `tests/quarantine.json` is past its `expires` day; repeat one file 65 times in batches of 5, 10 and 50 (a Vitest file through `pnpm tests:repeat-changed`, five at once), stopping at the first failure, as the evidence that a fix holds |
| `node scripts/ci/run-playwright-ci.mjs --help` | Browser shard options, including `--only` for a named set of spec files, without discovering or running tests; unknown options fail before execution |
| `node scripts/ci/rust-impact.mjs --base=origin/main [--head=<rev>]` | The Rust crates the changed files select (changed crates, those built from them, and those whose tests use them) and why each was selected; version fields alone select none |
| `node scripts/ci/rust-test-crates.mjs --set=portable` · `--set=platform` · `--set=installed` | The `-p <crate>` arguments for the Rust crates that test once on Linux (no OS branch, no file system or process in their sources), for the app and the crates that test on macOS and Windows, and for the crates whose tests read the checkout's `node_modules`, which test on Windows, the one Rust test job that runs `pnpm install`; `--set=app`, the app and the crates cut from it, which the Linux job checks; `--set=all`; `RUST_CRATES` cuts each set to a selection |
| `node scripts/ci/source-rules.mjs --build` · `--test <name>` | The tests of `src-tauri/crates/source-rules` as programs: `--build` compiles and places them for the plan job of `checks.yml`; `--test` runs handed ones from `ATLAS_SOURCE_RULES` and fails when one is missing, fails or ran no test. Elsewhere run `cargo test --manifest-path src-tauri/Cargo.toml -p source-rules` |
| `node scripts/packaging/build-site-data.mjs` · `--restore` | Builds the `site-data` program to `src-tauri/target/debug/site-data`, with the `dev` profile the tests are built with: it lays the Flat map out with the app's Rust code to answer `open_vault_layout` for the faked app of the browser specs, `pnpm ui:look` and the Vitest files that place a map (one process per request, `scripts/design/look/layout-program.mjs`), and reads a source's text and searches the open folder's names for the faked app (`site-data serve`, one process that holds the last eight open folders; `scripts/design/look/search-program.mjs`). A spec that opens a source or searches a name, or a Vitest file that runs the program, fails with this command when the program is missing or older than a file it is built from; `pnpm checks:changed -- --run` runs it first in that case. A change to anything the program is built from (`siteDataBuildInputs`) reaches every Vitest file that asks the program, in `checks:changed` and in CI's unit lane alike, where a pull request runs only the near ones (`scripts/lib/import-graph/test-reach.mjs`, `scripts/ci/near-tests.mjs`). Outside CI a build first places the program another worktree of this clone built from the same sources, Cargo command, compiler and Rust flags, from `atlas-site-data-programs/` under the Git common directory (newest 8, `scripts/packaging/site-data-store.mjs` on `scripts/lib/program-store.mjs`, which the MCP program's store uses too), checking the copy's SHA-256 against the one stored with it; a miss or a bad copy builds, and a build stores its program. `--restore` only places a stored program; the `post-checkout` hook runs it for a new worktree, and the Vitest global setup does the same for a missing or stale program before it builds. `OATLAS_SITE_DATA_STORE=0` turns the store off |
| `node scripts/perf/compare-map-positions.mjs <before.json> <after.json>` | How far apart two files of settled Flat map positions (`tests/e2e/perf/flat-layout-positions.probe.ts`) are, in the map-layout goldens' metric: each concept's displacement over the first file's median nearest-neighbour distance, printed as p95 and largest; exits 1 when the files hold other concepts or pass the goldens' tight bound (p95 0.001, largest 0.01) |
| `node scripts/worktrees/seed-rust-crates.mjs [--say] [--from=<worktree>]` | Gives a worktree the third-party crates another worktree of this clone compiled, for `debug` and `release` each on its own; a profile whose `src-tauri/target/<profile>` exists is left alone. The `post-checkout` hook runs it when `git worktree add` makes one; by hand, `--say` prints the donor or the reason nothing was cloned. `OATLAS_SEED_WORKTREES=0` turns it off |
| `PLAYWRIGHT_STATIC=1 PLAYWRIGHT_PROBES=1 ATLAS_POSITIONS_DIR=<folder> pnpm exec playwright test flat-layout-positions` | Every concept's world position on the settled Flat map, one file per case for `compare-map-positions.mjs`: this repository's vault through the faked app runtime at 1512x982 and 390x844, read from the built app folder (`pnpm build:unless-built`). `PLAYWRIGHT_PROBES=1` makes the suite's config run the `*.probe.ts` files alone, in one project; without `ATLAS_POSITIONS_DIR` the probe skips |
| `PLAYWRIGHT_STATIC=1 PLAYWRIGHT_SURFACE=app PLAYWRIGHT_PROBES=1 RECORD_MAP_SURROUNDINGS=1 pnpm exec playwright test flat-map-surroundings` | Records what the simulated Flat, Neural and Hex maps (`tests/helpers/map-motion/simulated-map.tsx`, `simulated-hex.tsx`) cannot compute outside a browser, into `tests/fixtures/map-vault/`: the text widths of the app's own font and the boxes of the chrome round each map. Run after `pnpm build:unless-built` when the font, a map text weight or that chrome changes: the rail, the status bar, the toolbar, INDEX, the map's foot or the chat. `map-flat-graph-star-motion.spec.ts` fails with this command when the map no longer stands where the record says |
| `pnpm agents:check` | Each harness's instruction files are valid; Codex and Claude files need not match |
| `pnpm architecture:check` (`-- --rule <id>` prints one rule's sentence and where it is stated; `-- --list <slice or state>` the rules that wait for a slice, or stand in a state such as `review`) | The design package in `docs/architecture/` against its rulebook: each rule has one owner statement and one row, each joint its status and full row, the count line and the table by area the figures of the rows, each id a check prints a row, each rule marked enforced or ratcheted a check that prints its id or a lint that is on with the id beside it, each planned rule a slice that `migration.md` 2.1 does not call built or a first event, and each rule held by review its reason. It also compares `commands` and `area_edges` of `src-tauri/shrinking-lists.toml` with the merge base and refuses a line that joined them, unless it is a command that takes a repository's turn or an edge a part of an area already had, and a Rust file that joined an area crate of more than 30,000 lines with its tests; without a merge base it says nothing of either. `pnpm docs:check` runs it too |
| `pnpm benchmark:source-search` | The Library's source search over 200 generated files of about 20 MiB: bytes sent to the screen and time per keystroke, when the screen matched the text itself against the app's answer; builds the app's tests in release on the first run, a few minutes. Times hold on a quiet machine only |
| `pnpm brand:cast` | Draw eleven rows for each Moru cast character (body palette and head piece) into git-ignored `output/moru-cast/rows/`; no screen plays one, so none ships, and a screen that does takes its file into `public/brand/` |
| `pnpm brand:cast-preview` | Regenerate the whole Moru cast preview from `scripts/brand/moru-cast/` (every clip as strips and GIFs, measurements, contact sheets and the life prototype page) into git-ignored `output/moru-cast/`; nothing it writes ships. Plan: `docs/specs/2026-11-22-moru-cast.md` |
| `pnpm brand:room-clips` | Redraw the cast clips beyond the room rows (tools, emotions, the pair's talks) as one grey strip each, with `moru-room-clips.json`, into git-ignored `output/moru-cast/room/`; no screen plays one, so none ships. Fails if a strip does not open and close on the neutral pose |
| `pnpm brand:sprites` | Rebuild Moru sprites, 92 animation exports, 20 poses and compass sizes from retained project sources; inspect `assets/brand/moru/preview.html` |
| `pnpm brand:work-clips` | Redraw the 53 code-drawn clips from `scripts/brand/moru-work-clips.mjs` into `assets/brand/moru/source/motion-v10/` and their `moru-source.json` entries; run `pnpm brand:sprites` after it |
| `pnpm brief:new -- --slug=<slug> --owns=<path,...>` | A delegation brief in the six handoff headings, with the writer's own worktree, branch, port, scratch, checks and merge lines filled in; on stderr, the model to call the `implementer` on |
| `pnpm build` | The two folders one Vite bundle makes: the docs vault and the messages first, together, then the type check (`ATLAS_BUILD_SKIP_TYPECHECK=1` skips it where Checks already ran it), then the app folder (`src-tauri/target/desktop-frontend`, which Tauri embeds) beside the site folder (`out/`, which the website host serves, prerendered by `scripts/web/site/prerender-site.mjs`), then the first-load budgets, the app-folder content check and a check that both committed route trees (`route-tree.gen.ts` and the app's `app-route-tree.gen.ts`) are current. `pnpm build:app` and `pnpm build:site` build one |
| `pnpm build:app` | The app folder alone: data, type check, `vite build --manifest`, then the map's first-load budget and `pnpm desktop:app-folder` |
| `pnpm build:first-load -- out en en/topology` | Per route, the JavaScript its HTML loads up front (raw and brotli KB) and any generated JSON literal over 50 KB; fails on a page naming no chunks, a missing chunk, or an oversize literal. `--allow-json=<route>` exempts a route; `--max-brotli-kb=<n>` fails a route over `n`. The app has one document for every address, so its screen is a route module: `--app-route=src/app/routes/\$locale/_app/topology --manifest=<manifest> src-tauri/target/desktop-frontend` reads the entry and that module's chunks from the build manifest. `pnpm build` runs both: the map at 1,001 KB brotli, `en/download` at 462 KB |
| `pnpm build:site` | The site folder alone: data, type check, `vite build --mode site`, the prerender, then the download page's first-load budget (what `deploy-pages.yml` builds) |
| `pnpm build:unless-built` | `pnpm build`, skipped when the app folder and the site folder were built from exactly the current inputs; fails without writing the reuse stamp if inputs change during the build |
| `pnpm bundle:plan` · `pnpm bundle:prune` | Plan a merge and its trial conflicts, then delete every branch (local and origin, also origin-only), `worktree-agent-*` twin and worktree whose head `git merge-base --is-ancestor` finds in `origin/main` (a squashed or cherry-picked copy keeps it), close open drafts, and run `git worktree prune` and `git fetch --prune` (`/merge`, `/integrate`) |
| `pnpm catalogue:check` (`-- --write` first rewrites the generated files; `-- --write-only` checks nothing; `-- --own` leaves out the structure rules and the page's bridges, as a local run does when it has both anyway) | Every check of the operation catalogue, which CI spreads over its lanes: `structure_rules` and the scaffold's templates, the page's bridges, and in the built app that each operation is registered and has its types in `src/shared/contract/`, or in its feature's folder. About 25 s after a change to the app crate, 7 s with nothing to build |
| `pnpm catalogue:find -- <words>` | The operations whose name, summary or fields hold every word, with the file each is written in, and the old commands whose name does; with no word, all operations |
| `pnpm checks:changed` | Which gates this change needs; `-- --run` runs them ordered and batched, skipping steps, browser spec files and crates that passed on the same inputs (`--fresh` ignores the records, `--keep-going` reports every failure, `--also=<command>` adds one, `--deleted=<path>` names a path that is gone, as a named path without a file is read) and, before the first browser spec or Vitest file whose imports reach the program's staleness check (`siteDataRefusal`), builds the `site-data` program once when it is missing or older than its sources; `--wide` adds what it leaves to CI: every unit test the imports reach and every Rust crate; `--slice` leaves the slow steps, `knip` and the `test:mcp` suites to `integration:pr` and names them |
| `pnpm ci:programs` | Rewrites `.github/check-programs.yml`, which tells Harness › Checks what each script a Git hook or workflow calls checks: a CI lane's checks from the planner over the full plan plus the rule rows it passes on as written, and a hand table in `scripts/ci/check-programs.mjs` for every other script (it runs nothing, or it is the check). Fails on a `node scripts/…` call in a workflow or `.githooks/pre-push` that no entry declares, or a table row nothing calls |
| `pnpm ci:programs:check` | Fails when `.github/check-programs.yml` differs from what `pnpm ci:programs` would write; CI's gates lane runs it, and `node --test scripts/ci/check-programs.test.mjs` runs before a push whenever one of its inputs changes |
| `pnpm conflicts:resolve` | Merges `origin/main` (`-- --onto=<ref>`) into this branch without committing: generated files go to their generator, a JSON file is merged key by key, another text conflict to [mergiraf](https://mergiraf.org) when it is on PATH or in `ATLAS_MERGIRAF` (optional, external, GPL-3.0) and its answer keeps every line of both sides, and the rest into one packet in the Git folder, each hunk with what both sides did to the merge base and the commits behind it. `--dry-run` merges nothing. `-- --check`, after your edits and before the commit, exits 1 on a line a side wrote that the result lacks; `"--dropped=<file>:<reason>"` accepts one and prints the line for the commit body |
| `pnpm conflicts:scan` | Which open pull requests change the same files as this branch, and whether a trial merge conflicts; also the other worktrees of this clone that change them, pushed or not, which `pnpm checks:changed` names on every local run |
| `pnpm decisions:find <terms>` · `pnpm decisions:check` | The decision to cite or overturn, and whether this change owes one; `decisions:check` also fails when the branch deletes or renames a committed `docs/experiments/` post, or edits one beyond a `Follow-up` line or a `Reworded` text that keeps its fields and brings no new number |
| `pnpm design:tokens -- [--prefix=<name>]` | The current token ramps, resolved from app/styles |
| `pnpm desktop:app-folder` | Fails when the app folder holds a file only the website serves, a file nothing names, or an inline style in `index.html` (`--folder=<path>` checks another folder) |
| `pnpm desktop:perf` | The app folder's size budgets: bundled assets in total, the largest chunk, and (with `--require-app`) the built `.app`; fails closed when no chunk can be measured |
| `pnpm desktop:release -- --ref=<version branch>` | Carries a stable release from its version branch to publication, one step after another: cheap refusals, among them a red whole run of `main` whose commit the branch holds, `desktop:release-prepare`, `pr:land`, the tag on the merge or, when `main` moved, on the prepared commit, the admission, the release run, and after a person's approval the `/download` facts and `desktop:release-status`. It keeps no state file and goes on from what GitHub says when it is run again; `--tag=vX.Y.Z` goes on once the tag is pushed. It stops with exit 0 at the approval, which it never gives, and never moves a tag |
| `pnpm desktop:release-browser-gate -- --sha=<commit> [--tree=<tree>] [--tag=vX.Y.Z]` | Whether a stable release of that commit may publish: only when the newest finished `e2e.yml` run on it, or a manual one on its exact Git tree or on an older commit after which only unit, contract and Rust tests changed, is a green whole run; a running, red, partial, expired or absent run refuses and prints the dispatch command for one |
| `pnpm desktop:release-prepare -- --ref=<version branch>` | Brings a version branch, or a tag, to where its release lacks nothing. Starts on GitHub all that its Git tree still lacks at once: Checks, the browser suite, Rust and the release files on every system. Waits up to `--wait-minutes` (150), looking every `--poll-seconds` (90), and asks again for a macOS runner that did not come within a minute. Stops when a run is red, the pull request's own among them, and names every red one and what is still going; exits 0 only when all is green. Run it again to go on. Starts nothing on a branch whose workflows are not `main`'s, or whose release facts the release's admission would refuse |
| `pnpm desktop:release-promote -- --from=vX.Y.Z-beta.N --mode=<admit, stage or verify>` | Promote a published beta to `vX.Y.Z` with the same bytes: admit checks the two tags, the beta release and the browser gate; stage copies the beta's assets after checking each against its `.sha256` and writes `latest.json`; verify checks the public result |
| `pnpm desktop:sign:local` | Signs the built app for this Mac: the helper Atlas Hand, the MCP program and then the app, each with the hardened runtime. `ATLAS_LOCAL_SIGNING_IDENTITY` names the certificate; without it the signature is ad hoc, and Atlas and its helper then refuse each other. An app built with `ATLAS_MAC_HAND=1` also gets the entitlement for its own keychain group where `ATLAS_HAND_PROFILE` names a provisioning profile that fits the certificate; without one the hand keeps its choices in the login keychain, as in a release. `pnpm desktop:deploy:app` runs it |
| `pnpm desktop:smoke` | After `pnpm build`: the app folder holds `index.html` with its boot frame, each screen's marker in the chunks its route loads (lazy ones included), the license texts and only what the app uses; the site folder holds the download page's title, copy and marker in every language and the crawler files |
| `pnpm desktop:verify-agent-turn -- [APP_PATH]` | After a build with its own identifier, so it runs beside the installed app (`pnpm hand:build && pnpm tauri build --debug --bundles app --config '{"identifier":"dev.jinan.ontology-atlas.verify","bundle":{"createUpdaterArtifacts":false},"plugins":{"deep-link":{"desktop":{"schemes":["ontology-atlas-verify"]}}}}'`): one API-key agent turn and one Stop in the built app, in English then Korean, with nobody at the mouse. A scripted model on 127.0.0.1 answers; a throwaway copy of `docs/ontology` and a throwaway home hold the audit file and app data. Fails on a missing tool row, answer or citation, an audit line not reserved before its request or never finalized, any request count but the expected seven, a planted vault or runner string in the turn's events or the panel, or a Stop slower than 200 ms. Refuses to start while an app with the bundle's identifier runs, and quits only the process it started. Pictures and evidence: `.tmp/agent-turn-in-app/` |
| `pnpm desktop:verify-hand -- [APP_PATH]` | Reads a signed app and starts nothing: where it holds a provisioning profile, the entitlement, the profile, the certificate, the team and the identifier fit each other and the profile has not expired; without one it has no entitlement either. Run it before such an app is started for the first time, since macOS starts none that does not fit. The signing runs the same check where it puts a profile in. macOS only |
| `pnpm dev` | Vite's dev server on `127.0.0.1:3000`, the address Tauri's `devUrl` waits for; `predev` builds the docs vault and the messages first |
| `pnpm doc:new -- --type=<kind> --area=<area> --slug=<slug>` (an improvement also `--group=<folder>`) | A new living document from its template in `docs/.templates/` |
| `pnpm docs:check` | Docs gates, including `pnpm docs:language`, `pnpm source:language`, `pnpm changelog:check`, `pnpm dev-checks:check`, `pnpm docs:meta`, `pnpm architecture:check` |
| `pnpm docs:meta` · `pnpm doc:history -- <path>` | Every living document's kind, status and area; one document's commits across moves |
| `pnpm docs:move` | Moves the documents in `docs/.moved.json` and rewrites references (`-- --check` only reports) |
| `pnpm e2e:durations -- <timings dir>` | Rebalances the browser shards from downloaded `playwright-timings-*` reports and drops the weights of specs that are gone; with no folder it only drops them |
| `pnpm e2e:sleeps:check` | Refuses a new fixed `waitForTimeout` without a `// measurement window:` note |
| `pnpm exec vitest run tests/contract/ci-gates/unit-test-load-safety.contract.test.ts` | Refuses a unit or contract test outside `*.perf.test.*` that reads an elapsed wall time, sleeps on the real clock, or gives a case its own time limit beyond the recorded few, and any test that walks a folder holding build output or installed packages; it reads sources, so its verdict is the same on a busy machine |
| `pnpm exec vitest run tests/contract/ci-gates/vitest-shared-context.contract.test.ts` | Holds that each test file runs in one Vitest project, that one which replaces a module, a global, the environment or the clock runs alone, and that every worker formats dates in UTC |
| `pnpm experiments:env` · `pnpm experiments:env --sample 2 -- <command>` | The `environment` map an experiment post carries, read from this machine and repository, as YAML ready to paste; with `--sample` it runs the command, reads the 1-minute load every 2 s, and reports the command's wall seconds and exit code |
| `pnpm experiments:list` | Every experiment post's `id`, `date`, `area`, `subjects`, `method`, `metrics`, `environment`, `verdict` and `links` as one JSON array, the data a Harness view reads; fails on no post or a post whose frontmatter breaks the schema in `docs/experiments/README.md` |
| `pnpm experiments:publish-check -- [--base=<ref>] [<post>...]` | Before an experiment post's commit, the writer's check that it may be published: secrets (key blocks, prefixed tokens, signed URLs, assigned secrets), personal data (home-directory paths, emails, `@handles`, internal host names, IP addresses), blockquotes, quotations over six words, images from another site, Node.js, Tauri or Git named without a trademark notice line, and a missing `## What it does not show`; each finding with its line. Default: the posts added or changed against `origin/main`, committed or not; fails when there are none. An added or named post is checked whole; a changed post only on its added lines (its Follow-up), without the limits rule. Company and person names are the writer's rule, not a pattern. Not a CI gate |
| `pnpm gates:yield -- --runs=200` | Which CI checks ever failed, per run, from the lane reports CI uploads |
| `pnpm gateway:capture -- [--only=<names>]` | Re-shoots the pictures of the READMEs from the built app served on port 3198 (or `--base-url=`), in Korean and English: `review` the Review screen on the sample shop; `git` the Git screen, which the website's structured data shows too. Their pictures of Work are the website's own, `wide-report` and `wide-asks`. A text a picture promises and does not show fails the run. Only when named, in English: `map` the README's map picture, and `fde-today,fde-map,fde-flow,fde-organization,fde-measures,fde-deliverables` its FDE pictures from the sample organization folder. Also only when named, in both languages at once: `site` every picture of the website's Overview, played window, chapters and phone parts, into `public/gateway/overview/`, and where each thing to press or light stands into `src/views/download/lib/play/places.<ko\|en>.json`; `core` the download page's tickets, harness, This computer and constellation, whole and without what comes in, into `public/gateway/core/`, and where those pieces stand into `src/views/download/lib/core/places.<ko\|en>.json`; `--locales=ko` takes one language, `--out=<dir>` writes both elsewhere. `--app=<folder>` serves a built app folder for the run. A thing to press that the app no longer shows, or a window that names this computer, fails the run |
| `pnpm gateway:panel -- --dir=<folder>` | On a Mac: pictures the menu bar's panel for the download page, a command that waits and the same panel once it was allowed, in Korean and English, from the hidden app that `pnpm walk` built into `<folder>` (`node scripts/walk/walk.mjs build --dir=<folder>`), on made-up data alone. No window comes to the screen |
| `pnpm hand:build` | The helper Atlas Hand, the program that looks at and presses another Mac app for Atlas, as a bundle at `src-tauri/binaries/Atlas Hand.app`. Tauri copies it into `Contents/Helpers`; the commands that package the macOS app run it first, and packaging refuses a helper that is missing or of another version, and an app that starts the stand-in of `pnpm walk`. macOS only |
| `pnpm harness:bar -- --role=<code-reviewer\|qa-tester\|product-manager\|implementer\|team>` | Runs a role's agent headless (`claude -p --agents <file> --agent <role>`, keeping its model, effort and `tools:`) on the planted faults and clean controls in `tests/fixtures/agent-bar/`, each case copied to a fresh folder outside the repository, and scores it against answer keys. The run is confined by Claude Code's OS sandbox and deny rules: a probe could not write the repository or `~/dev`, nor read the repository or a key by tool, wildcard `cat` or `node`; a run whose tool calls touch a key is still void. Verifiers must catch 5 of 6 faults with at most 1 false alarm and keep a finding when the author pushes back without evidence; a pass is recorded in `tests/fixtures/agent-bar/ledger.json`, and a fall below the bar exits 1 naming the brief edit to revert. `implementer` scores a bridge, `product-manager` a ranked list, `team` the one-way formation against one self-checking implementer. `--budget` (default $8) caps each `claude` invocation, not the whole bar. A verifier that edits the worktree under review fails. `--probe=<measure|post-pass|retract>` (qa-tester, code-reviewer, implementer) runs the planted cases that test one debrief rule's falsifier, `--agent-file=<variant>` running an ablated brief beside it, and never records a pass. `--rescore` scores a finished run again and records a pass only when every invocation in its folder ran the current brief, so a bar split by `--cases` into invocations under the budget can still qualify; `--status` prints each role qualified or unqualified at its current brief and spends no tokens. It spends tokens, so the owner or the lead runs it, never CI; `--check-ranked=<file>` checks a ranked list alone ([agent team](engineering/agent-team.md#bars)) |
| `pnpm harness:improve-fixture -- --out=<empty folder>` | Writes the largest session-folder shape Harness Improve was measured against (274 session files, 2.9 GB, one of 603 MB) as a stand-in Claude Code config home, every text digits only; `--files`, `--total-bytes` and `--largest-bytes` scale it down; the shape the first check's memory, CPU and background-class figures are taken over ([spec](specs/2026-11-27-harness-self-improvement.md), criterion 3) |
| `pnpm harness:seed-ledger -- --repo=<repository>` | Seeds `tests/fixtures/harness-improve-ledger/four-weeks.json` into the app data folder's Harness Improve store for that repository, every `atMs` and `*AtMs` moved by whole days so its latest moment falls within the last day; refuses to overwrite an existing history without `--replace`; for recording the verdict moment in the installed app ([spec](specs/2026-11-27-harness-self-improvement.md), criterion 1) |
| `pnpm harness:tokens -- --since=<date>` | Where Claude Code tokens went per agent type, from local transcripts, and which runs broke the compaction window or turn caps ([budget](engineering/agent-effort.md#token-budget)); what a builder costs on each model and how often the lead wrote to it after the brief; agent-teams teammates count as `teammate:<type>` under their lead's session, not as leads. `-- --by-pr --merged=<day or day..day>` (UTC; default yesterday) reports each landed pull request instead (train heads excluded): the session that created it, else landed it, else pushed its head branch, and lists the rest as unattributed; lead tokens (split by PR creation-time windows when one session made several, marked `~`), agent and teammate tokens, agents used, formation, lead SendMessages and those matching `/review\|finding\|blocker\|fix/i`, reviewer verdicts, rounds and sends back to the implementer, each heuristic named in the output. It calls `gh pr list`; `--prs=<file.json>` reads a saved list, and `--json` prints the whole report |
| `pnpm heavy:who` | Who has a place on this computer's processor: for each, the command's name, the worktree's folder name, the process and how long; a holder whose process is gone or whose lock is free is listed as stale (see "Heavy slots" under Default gate) While a step works, a last line says how many shared compile jobs are free and how many compilers work: none free and hardly a compiler tells of a pool that lost its jobs |
| `pnpm improvements:index` | Prints one line for each file of `docs/improvements/` |
| `pnpm integration:add <branch>` | In the integration worktree: merge one returned slice with `--no-ff` (refusing anything but a merge commit whose second parent is the slice head, and a fifth slice unless `--over="<why>"` says why it cannot land apart), stop on a conflict with its files listed, run the light `pnpm checks:changed -- --run --slice --keep-going` on the slice's files, and leave the push to `integration:pr`; run it again after resolving a conflict or committing a fix |
| `pnpm integration:pr -- --title=<title> [--notes=<file>]` | Merge `origin/main` into the integration branch, run `pnpm checks:changed -- --run --keep-going` on every path the branch changed with `pnpm knip` and `pnpm typecheck` added once (`--also`), report every failure with the command that reruns it (a failed generator, build or type check ends the run), push, and open or update its one draft with each component @ head sha, a `### Conflicts` section and the lanes run |
| `pnpm integration:prune -- [<integration branch>] [--apply]` | After the integration pull request merged: the integration branch and every component it merged, through `pnpm bundle:prune`, deleted only when `git merge-base --is-ancestor` puts the head in `origin/main`; exits 1 and names each branch kept |
| `pnpm integration:start <topic>` | Create `integration/<topic>-<yyyy-mm-dd>` from `origin/main` in `.claude/worktrees/integration-<topic>`, push it, and install that worktree offline; no CI runs |
| `pnpm knip` | Dead files, exports and types; an export or file only tests reach counts as dead |
| `pnpm licenses:check` · `pnpm notice:build` · `pnpm notice:check` | Shipped packages are on the license allow-list, and `NOTICE.md` is current ([rules](engineering/third-party-code.md)) |
| `pnpm main:health` | What main's own runs say: a red or stale whole browser run with its failing specs, a red post-merge Checks or Rust run, a red whole Rust run with what merged since the last green one, none for six hours, by when a red whole run is repaired or that the merge that broke it is now reverted, a red daily CodeQL scan or none for two days, a red dependency audit or website deploy, a head of main without a Checks or Rust run while the newest start is over two hours old, or a job of one that no runner took, with its rerun command; exits 1 while any is named. Both hosts' SessionStart hook runs it (`--session-start`, kept an hour in the shared Git folder) so an agent reads it before starting work |
| `pnpm map:looks` | What the commit step for the map (`.githooks/commit-msg-map.mjs`) brought in the last 30 days: entries corrected with the code, named as still true, found wrong later, not read, and whether the step still asks; then the entries whose file changed since anybody looked. Reads Git only |
| `pnpm mcp:build-local` · `pnpm mcp:build-binary` | The MCP program. The local one is what an agent or a test starts from a checkout: `[profile.local]` in `src-tauri/Cargo.toml`, without the shipping link, at `src-tauri/binaries/local/`; the Git hooks build it. The other has the shipping profile, at `src-tauri/binaries/`, where Tauri packages the app from; the commands that package the app run it first. `mcp/src/index.js` starts the newer of the two |
| `pnpm mcp:differential -- [--a=rust] [--b=<server>] [--family=<name>] [--case=<name>] [--shard=<i>/<n>] [--file-system-only] [--ko-vs-en] [--goldens[=write]]` | Runs the Rust program over the corpus of requests (`tests/differential/corpus/`) and compares every answer line byte for byte with the goldens in `tests/differential/goldens/`, the answers the Rust server gave on macOS (a text that holds JSON leaf by leaf, every differing leaf named as `result.content[0].text#/checks/2/status`), the folders it wrote, its own messages, stderr, exit code and repository state; exit 1 on a difference that `known-differences.json` does not name (another file system or platform, or a gap the specification names), and on an entry that no longer differs. `--shard=1/2` replays every second case, so CI jobs split the corpus and each judges only its own cases; `--file-system-only` replays only the cases that touch what differs between file systems, as the Windows job does. `--b=<server>` (`rust` or `cmd:<command>`) compares two live servers instead, which must be equal; `--ko-vs-en` runs one server under two locales; `--goldens=write` replaces the stored answers with the chosen server's, except an answer a gap entry names; a golden stores no release version. Needs the program `pnpm mcp:differential:build` makes. The two repository vaults it replays are frozen as the goldens' commit held them (`tests/differential/fixtures/`), so an edit of `docs/ontology` or `samples/storefront` changes no case. `scripts/mcp/differential/README.md` has the pinned clock and UUID streams |
| `pnpm mcp:differential:build` | The release program with the `differential-inputs` feature, which reads the pinned clock and UID seed the harness sends; the shipped build lacks the feature. Built without LTO. With `ATLAS_MCP_RUST` set it builds nothing, since the harness starts the program that names |
| `pnpm mcp:differential:check` · `pnpm test:mcp:differential` | The corpus files are exactly what `corpus-definitions.mjs` generates and every case names a family of `manifest.json`; the check prints how many entries in `known-differences.json` name a whole answer (`result.content[0].text` and its kin: they excuse every leaf inside it, so narrow them to the leaf a row is about). The test runs the harness against the goldens with the Rust program behind a proxy that plants one difference of each kind, and fails when the harness misses one or fails a control run with nothing planted |
| `pnpm mcp:differential:freeze-vault -- --name=<fixture> --folder=<path> --from=<commit>` | Writes `tests/differential/fixtures/<fixture>.json.gz`, the vault folder as that commit's Git objects hold it, which the harness replays instead of the live folder; the same commit writes the same bytes. Freeze a vault only from the commit its cases' goldens were recorded on |
| `pnpm mcp:program-size:check` | Its verdict test, then, after a release build of the `mcp-server` package (`src-tauri/target/release/ontology-atlas-mcp-rust`, or `--rust=<path>`), fails when the Rust program is larger than 20 MiB with the grammars; prints the goal of 10 MiB without them (the grammars' compiled objects, read with `size`), never gated. `pnpm checks:changed` runs it, behind the shipping build (`cargo build --release --locked -p mcp-server` with `--config src-tauri/crates/mcp-server/release-size.toml`), when the gate or the crates of the Rust program change |
| `pnpm mcp:tools-list-bytes` | What `tools/list` costs a connected agent, read from the booted stdio server for the full and the construction profile: per tool, the model-read bytes (name, description and input schema), the output schema and the whole entry, then the totals and the whole `tools/list` response; `-- --json` prints the same as JSON. The tool list is the crate's `surface/` folder, edited by hand; `pnpm docs:surface:check` is red when the documents stop matching what the program lists |
| `pnpm messages:build` · `pnpm messages:check` · `pnpm messages:adopt` | Compose `messages/<locale>.json` from one file per namespace, in `messages/` or a feature's folder, prove it current, and carry an old branch's edits |
| `pnpm messages:coverage -- --locale <code>` | Checks one locale's strings against `en`: arguments, plurals, script, keep-terms and typography |
| `pnpm mistakes:count [-- --path=<path,...>] [--since=<date>]` · `pnpm mistakes:count -- --update` | What the fixes on main put right: when each mistake showed, why it happened and what it did, over the whole repository or in the given files, where a thin history widens to the folder. Reads the labels in `scripts/data/mistakes.tsv`. `--update` labels the fixes that have none yet with Sonnet 5.6, which spends tokens (about $0.24 per hundred on 2026-12-22) |
| `pnpm og:build` | Take the 1200×630 link-preview cards of each locale into `public/og/` from the built site: the site's own (also `public/og-image.png`), `/download`'s receipt and `/overview`'s window, served at `--base-url` (the head of the script says how); `--out=<dir>` writes elsewhere. macOS for the Japanese and Chinese faces |
| `pnpm operation:new -- --domain=<domain> --kind=query\|fetch\|cue\|act\|stream --name=<name> --summary='<one sentence>'` | Writes an operation of the app: its file, two test stubs that fail until written, its registration and its generated types; `--dry-run` only lists them. An act is asked first what becomes of what it changes, and `--changes=no-way-back\|repository\|file` writes an act, a command under the repository's turn, or a checked save of a feature. A domain nobody has starts as a crate and needs `--belongs-to=<domain>`; `--composition` makes it a composition of the app crate, and `--feature` the Rust side of a small feature (`docs/architecture/small-features.md`). A run that fails puts every file back. `pnpm test:catalogue` holds what it writes to budget Q24 and tests `catalogue:find` and `catalogue:check` |
| `pnpm perf:app-open -- --files=2000 --files=20000 --shape=key --walk=map --walk=library --check` | macOS only, one run at a time. Builds a copy of the app with its own bundle identifier (`dev.jinan.ontology-atlas.perf`) that runs beside the installed app and never touches it. It runs with a scratch `HOME`, so its app data and index stay out of yours. It runs out of sight, so you can keep working: its window is fully transparent and lets clicks through, and it has no Dock or menu bar icon and never takes the focus. macOS still counts that window as visible, so WebKit draws at the display's rate, and the run prints the frames a second it counted. After the idle window WebKit draws at half that rate, so pass `--idle=0` to measure frames in a walk. A run whose page macOS moved to the background tier exits 1. `--visible` shows the window, which `--shots` needs. With the screen locked only the footprint and census times are measured. It opens each generated vault twice: first with no index, then again from the index. It prints every row of `scripts/perf/budgets.json`: the physical footprint of the WebView and the app (steady and peak, sampled twice a second), the time to first concepts and to loaded, the longest gap between animation frames, frame p95 and island open per `--walk`, and the `footprint` and `vmmap --summary` regions at 2,000 files or with `--vmmap`. `--walk=library` opens Sources and presses a row; only `--shape=library` writes sources to press. `--walk=search` types names into the map's palette one key at a time, a Hangul syllable through its half-typed states, and prints each keystroke to the rows drawn for it (`name-search-p95`, `name-search-max`), and the bridge round trip alone; a keystroke never answered exits 1. `--vault=<dir>` also opens a copy of an existing folder (this repository's `docs/ontology`), alone the only one. The map's `layoutRequested` and `layoutDrawn` marks bound the Flat layout's time (`flat-layout-settled`) and the CPU of each process across it (`flat-layout-cpu`); after the map settles an idle window (`--idle=<s>`, 60 s) measures the busiest process's CPU (`idle-cpu`). A missing mark exits 1. `--rest` measures Atlas with nobody looking instead: the app starts with no window and one granted folder, or with `--closed` opens the folder for 45 seconds and closes its window, then settles for 3 minutes (`--settle=<s>`) and is read from outside for 10 (`--rest=<s>`): its processes, their memory together, their CPU with that of the programs that ended, and how often they woke a processor (`rest-processes`, `rest-footprint`, `rest-cpu`, `rest-wakeups`). `node scripts/verify-macos/verify-macos-at-rest.mjs <app>` does the same with a built app whose window it closes and 5 minutes of reading; the `rest-macos` job of `build-release-files.yml` runs it on the app a release ships and stops the release over a limit. It starts nothing while an Atlas runs, since the app keeps its own identifier. `--build` rebuilds the app |
| `pnpm perf:builtin-model -- --model-dir=<folder>` | The app's built-in bge-m3 model from local copies of the publisher's `pytorch_model.bin` and `tokenizer.json`, with no download: the files against their pins, preparation time, f16 against fp32 on the labelled fixture, build throughput, question latency and memory after unloading, one CPU batch in f32, and cosine against Ollama's `bge-m3` when it runs; `--only=<steps>` picks steps; `--write-references` rewrites the reference vectors a fresh conversion is checked against; the first release build takes minutes |
| `pnpm perf:edit -- --files=2000 --files=20000 --edit=body --edit=title --edit=link --edit=add --edit=delete --runs=9` | What one saved file costs the app's page, in headless Chromium: no window opens and the app never runs. A generated folder is served by the faked app runtime, each edit sends the watcher's own event, and the figures run from the save until the page is quiet for 1.5 s: map builds and swaps, layout requests, search bytes, Git calls, paths and history walks asked for, native calls, long tasks and the longest frame gap, with the time to the drawn map and to the last frame it paints. Questions about the folder wait for a thread of the app's own pools, so one is as late as it would be in the app. `--trace` lists what the last save of each edit asked, when and for how long. Counts repeat; times are Chromium's with the fake's own work in them, so compare them only on a quiet machine. `--before=<folder>` measures an earlier build's app folder (a copy of `src-tauri/target/desktop-frontend`) in the column beside this checkout's; `--all` adds each step of a save in Node (`one-file-edit.perf.test.ts`) and the Flat layout in Rust from nothing and with its own positions pinned; `--out=<json>` keeps every sample. About a minute per build at 2,000 files |
| `pnpm perf:mcp:scale -- --files=50000 --flow=a --flow=b` | CPU of each MCP read's first and second call (`get_concepts`, `find_backlinks`, `query_ontology` `path`, `compile_ontology`, `list_concepts` with `mentions` for a phrase and for a word half the files hold), and memory after 20 calls, on a generated vault (`a`: every page a node; `b`: a few thousand nodes among plain pages); `--tool=validate_wiki` measures one tool instead: its first call, a repeat and a call after a one-page edit; `--flow=library` (with `--tool`) generates half sources and half wiki pages citing them; `--server=<binary>` measures another compiled program; `--check` (50,000 files, both flows) gates the compiled program (`pnpm mcp:build-binary` output by default) at 600 ms per second call and per first graph call (`query_ontology` `path`) after one file is edited, which compiles every node again, and, on macOS, a physical footprint of 185 MB after 20 calls and 470 MB at peak, which is how the program is held to releasing memory across calls; RSS is printed, never gated |
| `pnpm perf:meaning -- --files=10000 --files=50000 --shape=key` | Search by meaning's preparation through Ollama on this computer: passages per generated vault (split by the app's index), embedding throughput per model, the preparation time it implies, one-question latency, and the runner's physical footprint, each with the load average; passage counts only without Ollama; a few minutes. `--builtin` measures the app's own job and search with the built-in model instead, on a store `perf:builtin-model --only=prepare` made (`--model-store=<folder>`; nothing is downloaded): passages per second, the app's peak footprint and heap while preparing, its footprint 60 s after, cold and loaded question latency, and `plan` on an unchanged folder, for 2,000 and 10,000 files; the first release build takes minutes |
| `pnpm perf:meaning-quality` | Recall@8 of the Wiki question desk on the labelled fixture (`tests/fixtures/meaning-search/`, 60 questions): the desk's word search against word plus meaning fused by reciprocal rank, per Ollama embedding model and per subset; word only without Ollama. Passages come from the app's index through the release `vault-index-bench`, which the first run builds; about a minute after that |
| `pnpm perf:vault-index -- --files=10000 --files=50000 --shape=key --shape=all --check` | The installed app's search index on generated vaults: build, reopen, one-file update, ranked search, size and peak memory against their limits; a few minutes |
| `pnpm persona:ask -- --image=<png>[,<png>] [--persona=<id,...>\|all] [--ask=<question>] [--model=sonnet] [--budget=0.5] [--out=<dir>]` | Asks the persona panel of `docs/design/persona-panel.md` about screen images: one fresh headless `claude -p` per card, given only its card, the images and the panel's five questions, in a scratch folder outside the repository, with only `Read`. Prints each persona's answers and cost; `--out` also writes them to that folder. The product-designer runs it on its mockups and on the built captures; the answers are evidence about first contact, never the owner's verdict. About $0.03 and 15 s a persona with Sonnet (2026-12-20) |
| `pnpm pr:ci <n>` | Mark a finished draft ready so its CI runs before `pnpm pr:land`, once the fast checks pass on the trial merge |
| `pnpm pr:land <n>` | Merge a pull request on its own CI run, then remove its local branch and worktree or name why they stay. Before it starts that run, `pnpm knip` and the plan's quick `node --test` lanes run on the trial merge (about 20 s, 45 s at most), and a failure refuses that pull request alone. A head behind `main` merges once every contract and the tests reaching both sides pass on the trial merge, run here; a conflict or a failure there refuses it. No pull request waits for another. While an hourly Checks or Rust run of `main` is red and not lifted only `--repairs-main` merges. After a merge it starts `main`'s checks when none started for an hour, and at once for a repair or when it is refused over a head no run has checked. While `main`'s newest whole browser run is red it names the failing specs and still merges |
| `pnpm record:collation` | Writes `src-tauri/crates/answer-format/tests/fixtures/order-<language>.json`: names in the order `Intl.Collator` gives them per app language, which `tests/ko_collation_parity.rs` asks of the Rust collators. |
| `pnpm record:folder-views:timing-input -- <count> <file>` | Writes a generated folder of `<count>` notes as the input of `cargo run --release -p folder-views --example list_timing -- <file>`. |
| `pnpm removal:drill [base] [--json]`, `pnpm removal:drill -- --pick [--days=<n>]` | What a removal would have left behind unnoticed. Take a feature out in a worktree, committed or not, and run it there: each file that was edited and stays is put back alone in a temporary copy, and the type check, knip, lint, the contract tests and the tests over that file run. A place none of them names is **silent**. The words of one namespace are one place; prose, Rust and browser specs are listed as not judged, since the copy runs none of them. The first drill took 257 s for 12 places on a busy machine. `--pick` draws the feature to take out from those merged in the last 30 days, so nobody chooses an easy one. How a drill goes: [docs/ideas/take-one-feature-out.md](ideas/take-one-feature-out.md) |
| `pnpm research:check [-- <file>...]` | The files of `docs/research/` (or a draft) against their rules: every source with its terms, none read against them, quotations short and recorded; `pnpm docs:meta` runs it too |
| `pnpm research:overlap -- <file>...` | Opens the listed sources an agent may read again and prints every run of eight or more words the files share with them, quotations aside. Uses the network, so no lane runs it; before a text built on research is published, give it together with its research file |
| `pnpm review:facts -- --base=<ref> [--no-fail-first] [--json]` | The mechanical facts a reviewer would otherwise count by hand: line growth, 800-line files, export and dependency changes, untouched sibling tests, security paths, what the change adds to each module of the app crate, where the change makes a check weaker (a case gone, a test or rule switched off, an allowed list grown, an expected number moved, a gate edited beside product code, what a crate came to stand on), and what `pnpm tests:fail-first` finds in the range, with a minute at most for that part and each test it left out named. `--no-fail-first` runs no test |
| `pnpm rust:faults [-- [base] [--head=<ref>] [--crate=<name>]... [--most=<count>]]` | Puts small faults (a condition turned round, a returned value replaced, an operator or a match arm changed), one at a time, in the Rust lines `base..head` (default `origin/main..HEAD`) changed in the crates that hide secrets and write notes (`GUARDED` in `scripts/quality/rust-faults.mjs`), and names those no test notices. The crate's own tests come first, then those of the crates that use it directly; the app's own tests are not run, so a named fault can still be one they notice. Works on a temporary copy of the commits and takes a heavy slot: 1 to 15 minutes a crate, at most 60 faults unless `--most` says more. It informs and never blocks; the `code-reviewer` runs it for the `security` lens. Needs `brew install cargo-mutants` |
| `pnpm rust:lint:windows [-- <cargo args>]` | CI's "Lint Rust on Windows" clippy from macOS or Linux: the platform crates for `x86_64-pc-windows-msvc` with `-D warnings`, so code only Windows compiles (`cfg(windows)`, `cfg(not(unix))`, a test calling a Unix-only helper) is linted before a push. The C build scripts get `scripts/ci/windows-c-stand-in.mjs`, which writes empty objects a check never links, so nothing beyond the Rust target is installed, and your own `rustc-wrapper` (sccache) is left out, since it refuses that stand-in; it exits 1 naming `rustup target add --toolchain <pinned> x86_64-pc-windows-msvc` when that target or rustup is missing. `RUST_CRATES="<names>"` cuts the crates as in CI. About 50 s and 1 GB the first time, seconds after. `pnpm checks:changed` names it for every Rust change |
| `pnpm rust:test [-- <nextest args>]` | The Rust tests under cargo-nextest on `src-tauri/Cargo.toml`, with Git itself and not Apple's launcher first on their `PATH` (`-p <crate>` or `--workspace`; a bare word filters test names as under `cargo test`), each test in its own process, a failure retried once and shown as `FLAKY` when the retry passes (`src-tauri/.config/nextest.toml`). `pnpm checks:changed` names it, with each package a change touched, for a change under `src-tauri/crates/<crate>/` or to the app's Rust, and leaves it out when `pnpm test:desktop:bridge` already tests every crate; a pull request tests the portable ones with their dependents, and main's whole run every crate (`windows-beta-check.yml`). Exits 1 with one line naming `brew install cargo-nextest` or `cargo install cargo-nextest --locked` when nextest is missing. The workspace has no doc-tests |
| `pnpm seo:check` | After `pnpm build:site`: every sitemap URL in `out/` canonicalizes to itself, every other indexable page consolidates into a sitemap URL, `/` and each locale root point at `/{locale}/download/`, and titles and descriptions are unique per locale |
| `pnpm site:diff -- --next=<next out folder> --vite=out` | Page-by-page parity of the site folder with a Next export kept as an artifact: whole heads (minus each side's own scripts, stylesheets and preloads), `<html lang>`, `<a href>` and `<img>` attribute sets in document order, visible text, HTML bytes not larger, the policy meta before any script, and byte-identical `robots.txt`, `sitemap.xml`, `llms.txt` and `llms-full.txt`. `--list-allowed` prints each allowed difference with its reason. Build both from the same commit, since the sitemap's `lastmod` comes from Git |
| `pnpm test:persona:ask` | The persona panel's runner reads every card and question of the committed panel and keeps the designer's intent out of the prompt |
| `pnpm test:walk` | The hidden walk app's edits each fit the source once, no file panel, Finder or notification call is left that could reach the person's screen, and the product names no part of the driver |
| `pnpm tests:fail-first [base] [--head=<ref>] [--limit=<seconds>] [--json]` | Whether the tests of a fix can fail: for each `fix:` commit of `base..head` (default `origin/main..HEAD`) the Vitest and `node --test` cases it adds or changes run with every other file as it was before that commit, in a temporary worktree that borrows this checkout's `node_modules` and goes away at the end, on Ctrl+C too. It reads commits, so commit first; the checkout itself is never touched. It names first a fix whose every test was judged and holds without it, then each new test that holds without its fix too (often a fair guard of what must stay), then tests that ask for a name the old code lacks (they show nothing yet, and are no proof), and what it could not judge. A failure counts only when the same test passes there with the fix in place. Rust tests and browser specs are listed with the command to run by hand; a test that starts a Rust program is judged only when that program is built from the same sources. About 10 s per fix, four workers at most; it informs and blocks nothing |
| `pnpm tests:repeat-changed [--base=<ref>] [--shard=<i>/<n>] [--passes=<n>] [<file>...]` | Whether a changed test gives one answer: each Vitest and `node --test` file that `base..HEAD` (default `origin/main`) adds or edits runs three times at once, with no retry, and a failure in any pass is red with the test's name and the command that runs it again. A new file runs in mixed orders; an edited one keeps the order written, and a fourth pass in a mixed order only reports. Every machine of `Checks` runs its part of it on every pull request that changes such a file. At most 200 files a change and 120 s a machine; browser specs, `*.perf.test.*` and quarantined files are left out, and what is left out is named in the log and the job summary. Outside CI it takes one of the machine-wide heavy slots, so many worktrees at once wait for each other. Named files replace the change and must finish |
| `pnpm typecheck` | Types across every file, the generated route tree included |
| `pnpm ui:audit -- --url=<base> --route=<path> [--setup=<module.mjs>]` | Prepare an interactive state with an optional local module, then measure rendered facts per width: horizontal overflow, occluded or unreachable controls, small touch targets, off-ramp type/radius/shadow values, low contrast, unequal repeated sets, scroll-end reserve |
| `pnpm ui:count -- <mockup.html or URL> [--scope=<selector>] [--width=1440]` | How much a screen shows at once: text pieces, words, pieces with a figure, type sizes, colours, type styles, and texts that stand more than once. It has no limit; the designer compares a draft with the version before it |
| `pnpm ui:look -- --route=<path> [--vault=fixture\|sample\|<dir>] [--widths=1440] [--do=press:<key>\|type:<text>\|click:<selector>] [--work-year=full\|sparse\|gitOnly\|tooSlow\|empty\|noDay\|failed\|reading] [--audit]` | Builds and serves the static export on a free port (or uses `--url`), opens each route in a test browser that answers the app's native calls (the faked app runtime) with the vault attached, and prints one screenshot path per route and width. Each `--do` runs in the order given once the screen is ready, so a look can open a palette with a query: `--do=press:Meta+k --do=type:order`. `UI_LOOK_TICKETS=<file.json>` shows those tickets instead of the sample's (`PlantedTickets`, `tests/e2e/tickets/ticket-fakes.ts`) |
| `pnpm ui:values -- <screenshot.png> [...] [--width=480] [--cuts=60,93]` | Where a screen's weight falls: each screenshot is blurred, reduced to three values (dark, middle, light) and written beside the original as `<name>-values.png`, with the centre of visual weight ringed and the largest light regions boxed; it prints the light share, the centre and those regions. It judges nothing; the designer checks that the light value holds the hero alone |
| `pnpm unit:durations -- <timings dir>` | Rebalances how the tests split over CI's machines from downloaded `vitest-timings-*` artifacts of a full run; keys a file no longer has in its project are dropped, and with no folder it only drops them |
| `pnpm walk -- <build\|start\|do\|stop\|clean> …` | Uses the real macOS app out of sight, for the `usability-inspector`: `build` copies the source to its own worktree, makes the edits of `scripts/walk/harness/edits.mjs` there and builds "Atlas Walk", which shows no window, takes no focus, opens no file panel or Finder and has its own identity and an empty home per walker; `do` presses, types, takes pictures of the page and checks what a return loses (`trip:`). `idle:<seconds>` leaves the screen alone and counts what ran meanwhile: the page's calls by name, the Git programs by subcommand (for a walker started with `--count-git`), and the CPU of the app and of the page's process beside the load. `window:covered` puts the window under the desktop picture and `window:minimised` into the Dock, so `idle:` measures the app while nobody sees it; `window:shown` brings it back. `menubar` prints what the menu bar item would show; `panel:open`, `panel:key:down`, `panel:press:<words>` and `panel:shot:<name>` use the panel under it, which stands on no screen. `start --stand-in` puts a `claude` into the walker's home that works in a terminal as Claude Code does and calls no model (`scripts/walk/stand-in-claude.mjs`), so a chat can be walked with nobody signed in. In a build made with `ATLAS_MAC_HAND=1` it also uses the hand, by one line of a request: `HAND <app>` looks and presses "Add", `HAND <app> ONLY LOOK`, `HAND <app> THEN <other app>`, `HAND <app> SLOW` works five seconds, for a Stop, and `HAND <app> TWICE` presses again without a new look. A walk opens no login Keychain: picked apps and keys stay in memory until it stops. In place of the helper Atlas Hand it starts `scripts/walk/stand-in-hand.mjs`, which touches no app and takes what macOS would say from `stand-in/hand.json` in the walker's home. The hand's small control stands on no screen: what it says goes to `control/native.log` of the walker, and `start --control` shows it with its keys, only where the person at the Mac was told. `start --at-login` starts it as macOS does at login, with no window; its list of login items is a file of the walker. `scripts/walk/hostile-page.mjs <file> <port>` serves a web page that tries everything a page in the browser tab of Work must not have, and writes what it reached to the file. `pnpm walk` alone prints the steps. The product holds none of it. A build waits for a heavy slot and takes minutes; macOS only. To measure memory, wait with `wait:`, not `settle`: asking the page for its running animations makes WebKit keep every one |
| `pnpm waste:scan` | What the last seven days spent that left nothing behind, beside the seven days before: decisions undone within three days, fixes that rewrote a fix already on main and the folders where that keeps happening, agent turns past their cap, red runs and reruns. Reads Git, local Claude Code transcripts and `gh run list` in about 80 seconds, and writes nothing. `/cut-waste` starts from it |
| `pnpm who-catches-what` | For each `fix` change among the 200 merged before `bf6670e469`, whether it corrected lines an earlier change wrote, which change, how long before, and what caught the fault, by the sealed rule in `scripts/records/who-catches-what-rule.md`; then how many concepts in `docs/ontology` are checked, stale or undated by `validate_vault`'s evidence rule. Reads Git, `gh` and the vault (`docs/specs/2026-11-27-when-people-cannot-keep-up.md`, criteria 2 and 3) |
| `pnpm worktrees:clean [-- --apply]` | What finished work left on this computer, each with its size and reason: a clean worktree whose head `origin/main` or another local branch holds, with its branch if `origin/main` holds that; such a branch without a worktree; the build output of a clean worktree nobody used for three hours; and what `worktrees:prune-builds` finds in the clean worktrees that stay. It names what it keeps and why (uncommitted or untracked files, a lock, a process in the folder, moved or built in the last three hours) and takes nothing from the main checkout's folder. Lists by default; `--apply` removes, and files Git ignores go with their worktree. `pnpm pr:land` does the same for the branch it landed, and both hosts' SessionStart hook names what lies idle |
| `pnpm worktrees:prove-seeding [-- --runs=3 --timing-only]` | Whether a worktree that starts with another one's compiled crates builds and tests the same as an empty one, with real builds: a donor whose own code carries a planted fault is built and deleted, the whole Rust suite runs in both, and each builds the app's program; then that many alternated timings. About an hour on a busy Mac: run it after a new Rust version or a change of the seeding script |
| `pnpm worktrees:prune-builds [-- --days=7 --only=<worktree> --apply]` | Cargo's build output nobody needs in this clone's worktrees: what nothing built in the last seven days uses, and the whole `src-tauri/target` of a folder under `.claude/worktrees/` that Git no longer lists. Lists by default; `--apply` removes it, and skips a folder a build is using |

Use `--scope=<selector>` to audit one visible modal or region. The selector must match exactly one visible element; the report includes its measured element count.
