---
title: Harness › Checks — the path one change takes, from the agent's edit to CI
doc_type: spec
status: historical
area: harness
date: 2026-12-14
decisions: []
---

# Harness › Checks — the path one change takes, from the agent's edit to CI

**In one minute.** Today the Checks tab is a long list of names grouped by file kind. Slice 1
redraws it as the path one change takes, in five stages: Edit, Commit, Push, Pull request, After
merge. A dashed line marks where the change leaves this computer. Each stage shows its name and a
count; the selected stage says in one line when it runs and lists what runs there. A pull
request's CI jobs are grouped by what Atlas can tell from the files: Only in CI, Also before push,
or Can't tell (the job runs a script Atlas does not read). Atlas reads the same files as today plus
`.github/check-programs.yml`, needs no new permission, and runs none of them. Durations, recent CI failures and running checks
from the tab come in later slices.

Mockups (dark, token values from `pnpm design:tokens`): **`refined/simplified/S1-push-ko.png`**,
`S1-push-en.png`, `S2-pull-request-ko.png` (1440×900) and `S3-narrow-1040-ko.png` (1040×720) are
the build target. `refined/R*.png` (before the complexity pass), `00-today.png`, `B-matrix.png` and
`C-layers.png` stay for comparison.

## Person and moment

1. **The owner, a developer who runs Claude Code and Codex, dogfooding the installed app on this
   repository** (2026-12-14). They looked at Checks and said (translated): "It's just a list of
   text here, and I can't tell what it means. Can it be redesigned?" Earlier the same day: "It
   would be better if CI and pre-push could be managed from the Harness tab too." Their standing
   rule is that local checks catch everything CI can catch, so a CI failure after a local pass
   is a defect in the local checks. They want to answer two questions on this tab: "Will my push
   pass CI?" and "What does CI check that my machine doesn't?"
2. **Someone learning coding agents** (not observed). They open Checks and see `pre-push`,
   `checks.yml` and `test:contracts` with no idea when any of them runs. The owner's dual-persona
   rule says this person must also understand the screen in one look.
3. **Someone who wants an ontology without agents** rarely opens Harness. Not served.

**Who it is for, and what Atlas should be remembered for:** a developer who works with agents.
Atlas shows, from the repository's own files, where each check runs on the way from an edit to a
release, and what only CI catches. No capture of today's screen exists, so criterion 1 takes one
first.

## Today

- Checks has four groups: hooks after a tool or a reply, Scripts, Git hooks and CI workflows
  (`src/widgets/harness-setup/model/harness-setup.ts:130`). Its lead promises "in the order they
  run after a change" (`messages/en/harness.json:503`), but the list is ordered by file kind.
- Script, Git-hook and workflow rows are built by one `plain` item that carries only a name, a
  path and a quoted declaration (`harness-setup.ts:312-338`). In the lead's dogfood walk
  (2026-12-14, inspect app on this repository) these rows had no accessible name and opened
  nothing. Only hook rows open the cause-chain detail.
- Scripts are the `package.json` entries named `lint`, `test*` or `typecheck*`
  (`src/entities/agent-files/model/repo-scan.ts:75`). There are 54 here, folded to 8 rows
  (`src/widgets/harness-setup/ui/HarnessSectionView.tsx:30,288`). Only about 5 of the 54 are named
  by a hook or workflow line. The rest are run by programs such as `scripts/ci/run-ci-lane.mjs`
  (counted by the lead's own script over `.githooks/`, `.github/workflows/` and the hook configs).
- The scan already reads the text of every `.githooks/*` file and every top-level
  `.github/workflows/*.y{a,}ml` (`repo-scan.ts:133-155`;
  `src/entities/agent-files/model/harness-read-scope.ts:107-108`). It reads nothing under `.git/`
  (`harness-read-scope.ts:64`), so whether Git uses `.githooks` as its hooks folder
  (`core.hooksPath`) is unknown to Atlas.
- The workflow group line says "run in CI after a push" (`messages/en/harness.json:476`). Four of
  the 11 workflows here run only when started by hand or by a release: `e2e.yml`,
  `promote-release.yml`, `publish-mcp-registry.yml` and `release-macos.yml` (their `on:` blocks).
- `.githooks/pre-push` begins with a comment that says what it does
  (`.githooks/pre-push:2-4`). It runs lanes named in its own text: `typecheck`, `lint`,
  `scripts` and `unit` (`:135-154`), plus `crates` once PR #4515 lands
  (`fix/local-gates-catch-ci`). The unit command is produced by a program at run time (`:80`).
  It prints lane times and stores none (`:169-212`). The only durations on record are in
  `docs/DEVELOPMENT-CHECKS.md` "Lane budgets".
- In `checks.yml` the gates, unit, perf and MCP jobs run `node scripts/ci/run-ci-lane.mjs
  --lane=…`, which decides the commands at run time (`.github/workflows/checks.yml:263,358,441`).
  Jobs in `windows-beta-check.yml` and `linux-check.yml` name their commands (`cargo clippy`,
  `cargo fmt --check`, `cargo nextest`, `cargo check`) directly in `run:`.
- `checks.yml`'s Windows install canary runs only on push or by hand: it has a job-level `if:` on
  `github.event_name` (`checks.yml`, job `install-windows-canary`).
- The lead's audit found 45 failed pull-request CI runs between 2026-09-28 and 12-14. About 37 were
  CI-only or flaky: browser shards 16, Windows 12, Linux 4, host OS 1, flakes 6. About 8 could have
  been caught locally, in three gaps that PR #4515 closes.
- Standing decisions: Harness is tabs on one page scroll (`5172ef7d`, `ded93434`). A coverage
  matrix of areas was overturned for the agent loop (`c52ae218`). Pre-push lanes are path-based
  and parallel, and the browser suite stays in CI (`docs/DECISIONS.md` (96)).

**Unknown:** the privacy paragraph the owner saw at the top (its message key was not located);
how often a person opens Checks; whether other repositories call their checks directly in
`run:` lines (as most small repositories do) or through a program (as this one does).

## Patterns that already worked

| Pattern | Mechanism, and why it worked | How it fails | Atlas borrows |
|---|---|---|
| [GitHub Actions visualization graph](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-the-visualization-graph) | Each job is a node, lines show what waits on what, and selecting a job opens its log. You see order before you read detail | Shows one workflow and one run, after the fact. It cannot show what runs on your own computer | stages in run order; selecting one opens what runs there |
| [Nx task graph (`--graph`)](https://nx.dev/docs/features/explore-graph) | Shows what a command *would* run, built from configuration, before anything runs | A large workspace becomes a tangle | a preview built only from configuration; a fixed five-stage line instead of a free graph |
| [lefthook configuration](https://github.com/evilmartians/lefthook/blob/v1.5.6/docs/usage.md) | One file lists each Git hook's commands, and they can run in parallel, so "what does pre-push run" is a readable list | Works only for repositories that adopt lefthook | a hook's commands as a list, read from any hook script as written |
| Swiss cheese model (J. Reason, *BMJ* 2000;320:768, cited from memory) | Each defensive layer has holes. Harm passes only where the holes line up, so you ask which layer catches which hazard | More layers can feel safer while the holes still line up; alarm fatigue | "only in CI" means a hole in every local layer |

New in Atlas: the agent's own hooks, Git's hooks and CI form one path, drawn from files without
running anything. The line where work leaves this computer is drawn as part of that path.

## Problem and alternatives

**Cause or symptom.** "Too much text" is the symptom. The cause is that the screen is organized by
file kind (where a check is written down), while the person's question is about time (when a check
runs and what it would catch). Bare names are a second symptom of the same cause: a name alone has
no moment.

**Ranked by value against cost.**

| Problem | Value | Cost | Slice |
|---|---|---|
| Which check runs at which moment; the inventory as a picture | answers both personas; turns three dead groups into something you can open | reads only files already read; no new permission | **1** |
| What only CI catches | the owner's standing rule; 37 of 45 failures were CI-only | same files plus a matching rule. Programs hide some jobs (this repository's main jobs), so part of the answer goes to the agent | **1** |
| How long each pre-push lane takes | budget visibility | no file records it. It needs a timing record the hook writes and a new read path; `.git/` is denied today | 2 |
| Why CI failed recently after a local pass | the owner's last question | network: `gh` or the GitHub API, opt-in, logged. This is a separate decision | 3 |
| Run a check from the tab | manage, not just look | Atlas would run repository code. Separate decision (below) | 4 |

**Shape.**

| Option | Gives | Costs | Verdict |
|---|---|---|
| Status quo, plus details on bare rows | the smallest change | still a list by file kind; the owner's complaint stands | loses |
| **A. The path** (`A1`, `A2`) | order and the computer/CI boundary at a glance; counts; one stage open at a time, so the wide screen is used and never crowded | a new stage model and a command-matching rule | **chosen** |
| B. Matrix of check × moment (`B-matrix.png`) | the most direct answer to "what runs where" | rows need a check's meaning, and a fixed tool table misses unknown commands. It is a grid of dots to a newcomer and close to the coverage matrix overturned in `c52ae218` | loses; its "only in CI" grouping moves into A's pull-request detail |
| C. Layers (`C-layers.png`) | the Swiss-cheese story, readable to a newcomer | a vertical stack fills the height and leaves the width bare. The detail falls below the fold | loses |

**What the person gives up.** The flat inventory as the first view, and two lines that answered no
question on this screen. Hooks, Git hooks and workflows sit in their stage, and "Other events" sits
in Edit. Git hooks that run after a pull or a branch switch sit last in Commit. Check scripts that
no hook or workflow names are not shown in slice 1: here that count is 49 of 54, because programs
call most of them, so it would read as 49 gaps that are not gaps (Later 5).

**Running checks from the tab is a separate decision, not proposed here.** Atlas never executes
repository code to inspect it. If it ever runs a check, the trust boundary is the one Workshop's
hosted terminals already cross: the person starts a command in a terminal they can see, under
their own permissions, and Atlas only fills the command line. Slice 1 copies a command; it does not
run one.

## What slice 1 does

- **Stages, in order:** Edit (hooks on `PostToolUse`, `Stop` and `SubagentStop`, with Other events
  and Unwired hooks last in its list) · Commit (`pre-commit`, `prepare-commit-msg`, `commit-msg`,
  then `post-checkout`, `post-merge` and `post-rewrite` in a last group) · Push (`pre-push`) ·
  **boundary** · Pull request (`pull_request`, `pull_request_target`, `merge_group`, or `push`
  with no branch filter) · After merge (`push` filtered to branches, `release`, tag pushes,
  `schedule`, or a workflow whose only triggers are `workflow_dispatch` or `workflow_call`; its
  list has two groups, On main and Release or by hand). A workflow sits in every stage and group
  its triggers name. An extra `workflow_dispatch` only adds "or by hand" to its When.
- **A stage on the path** shows its name and one count: hooks (Edit), Git hooks (Commit), commands
  (Push), jobs (Pull request), workflows (After merge). Pull request alone adds a second line, the
  ring and its Only in CI count. Nothing else sits on the path: no start node, no gate label, no
  per-stage line. The selected stage's heading carries its one line of when it runs.
- **A job's moment:** a job-level `if:` that compares only `github.event_name` is applied. Any
  other `if:` keeps the job in place with "runs only when its condition holds", and the condition
  is quoted in its detail. Path filters become When text ("when src-tauri/ changes"; past two
  paths, "or N other paths").
- **Commands:** taken from the non-comment lines of a Git hook and from workflow `run:` lines. A
  command starts with a known runner (`pnpm`, `npm`, `npx`, `yarn`, `bun`, `node`, `deno`,
  `cargo`, `make`, `go`, `python`, `uv`, or a known tool name). Setup lines are left out:
  `install`, `corepack`, `rustup`, `apt-get`, `mkdir`, `chmod`, `touch`, `rm`, `cd`, `echo`,
  `printf`, `git`. A command becomes a **check** when it names a tool in a fixed table (tsc → Type
  check, eslint → Lint, vitest/jest → Unit tests, `node --test` → Node tests, playwright → Browser
  tests, `cargo test`/`nextest` → Rust tests, `cargo clippy` → Rust lint, `cargo fmt` → Rust
  format, `cargo audit`/`pnpm audit`/`npm audit` → Dependency audit, `tauri build` → App build) or a
  check script, which links to the script. A command that runs a repository file (`node
  scripts/…`) becomes a **script** that Atlas does not read. Commands are shown as written. Push
  lists its hook, then "Checks it runs", then "Scripts it calls".
- **A CI job's group:** **Only in CI** when one of its checks is not run before CI, or when it runs
  on Windows while this computer is a Mac (and the reverse). A check counts as run before CI when
  an Edit, Commit or Push stage runs the same command line after normalizing: `pnpm exec`/`npx`
  and spacing, and per-run words (`--base=`, `--shard=`, `--changed=` and what follows) cut. A
  script or check script matches only on the same normalized arguments too. The same tool, script
  or check script with other arguments is noted in the detail ("cargo test runs before push, with
  other arguments"), never matched. Otherwise, **Also before push** when every check it runs is
  matched. Otherwise, **Can't tell**: a command that is not a setup line and names no tool in the
  table makes its job Can't tell, and never drops the job from the list. Pull request lists its jobs in these groups, in that order, each headed by its
  mark and count; a group with no jobs is not drawn. Rows carry the job name and its workflow file,
  no per-row mark, system chip or command. Marks differ by shape (ring, filled dot, dashed ring),
  never by colour alone, and none is amber: Only in CI is a fact, not a problem.
- **Detail on the right** for a Git hook: its name, its path with **Copy file path**, and one
  line, `checks.path.hooksFolder`. For a job: its workflow, its name, the verdict sentence, Runs on
  (`runs-on` as a system name), When, and the commands as written with **Copy command**. **Ask an
  agent** is an ordinary button, not the primary one: it fills the map conversation's box
  (`queueAgentChatIntent(…, 'draft')`, as Harness already does) with the jobs grouped Only in CI or
  Can't tell and asks which a local check could catch. Nothing is sent until the person presses
  send, which the filled box itself shows, so no note sits under the button.
- **Long groups:** a group shows up to 12 rows; past that, `checks.showAll` opens the rest in place
  (existing key). This repository's largest group has 11 rows, so nothing folds here.
- **The tab filter** (All · Claude Code · Codex) narrows only Edit. The rest still run whichever
  tool worked, so their stages carry `checks.everyTool`, as today.

## Flow

1. When the person opens Checks, Atlas draws the five stages with their counts and selects Push.
   With no pre-push, it selects the first stage that has something.
2. When they select a stage (click, or arrow keys along the path), its heading says when it runs,
   its contents fill the left column and the right column shows its first item.
3. When they select Pull request, its jobs are listed in groups (Only in CI, Also before push,
   Can't tell), each with its count. Selecting a job shows the sentence that says why it sits in
   its group, then its commands as written.
4. When a job only runs scripts, it sits under Can't tell, its detail says Atlas does not read
   scripts, and **Ask an agent** hands it on. The agent, not Atlas, reads the script and answers.
5. When the agent's answer is wrong (for example, it calls a check local that pre-push skips on
   this path), the screen does not change. Groups come only from the files, and the person can
   re-check them against the commands shown as written.
6. When a hook file is missing, or a workflow's YAML cannot be read, that stage says so in place
   and keeps the other stages.
7. When the person presses Read files again after editing pre-push, the counts and groups follow
   the files.

## States

| State | Website | macOS app |
|---|---|---|
| Any | App-only page, as today | as below |
| Not connected or not granted | App-only page | Harness's existing connect, grant or rebind stage |
| Reading | App-only page | today's wait rule (after 400 ms); stages drawn hollow with no count |
| Nothing found | App-only page | `checks.empty.title`, `checks.empty.body` (existing); the five stages drawn hollow, so they still read |
| A stage with nothing | App-only page | hollow node, count `0`, `checks.path.none`; still selectable |
| No CI folder | App-only page | CI stages hollow; `checks.path.noCi` in their detail |
| Unreadable workflow | App-only page | `checks.path.unreadable` on that workflow's row, with its path; the other workflows stay |
| Job with another `if:` | App-only page | `checks.path.conditional`; the condition quoted in the detail |
| Only scripts in a job | App-only page | listed under Can't tell (dashed ring, `checks.path.cantTellWhy`); detail `checks.path.cantTellJob`; **Ask an agent** |
| A group with no jobs | App-only page | not drawn (here, Also before push) |
| Windows host | App-only page | Out of scope: Harness's binding is macOS-only today (`docs/features/harness.md`) |
| Largest measured | App-only page | this repository: 11 workflows, 52 jobs, 5 Git hooks, 54 scripts; one stage open at a time; largest group 11 rows, so nothing folds |

## Copy

Namespace `harness`. The spec's catalogue entries are not yet written to `messages/{en,ko}/harness.json`
because this draft lives outside the repository. The lead writes them when the spec moves into
`docs/specs/`. Korean follows the catalogue's existing polite register; the Korean strings live in `messages/ko/harness.json`, not here, because contributor prose is English.

| Key | Where | English |
|---|---|---|
| `checks.title` (unchanged) | heading | What checks the work after an agent acts |
| `checks.lead` (changed) | under it | Select a stage to see what runs there. Atlas only reads these files. |
| `checks.path.local` | zone | This computer |
| `checks.path.ci` | zone | GitHub (CI) |
| `checks.path.stage.edit.name` / `.when` | stage / heading | Edit / Runs after an edit or when a reply ends. |
| `checks.path.stage.commit.name` / `.when` | stage / heading | Commit / Runs when you commit. |
| `checks.path.stage.push.name` / `.when` | stage / heading | Push / Runs before commits leave this computer. A failure stops the push. |
| `checks.path.stage.pullRequest.name` / `.when` | stage / heading | Pull request / CI runs these before a merge. |
| `checks.path.stage.merged.name` / `.when` | stage / heading | After merge / Runs on main, at a release, or when started by hand. |
| `checks.path.count.hooks` | Edit | {count, plural, one {# hook} other {# hooks}} |
| `checks.path.count.gitHooks` | Commit | {count, plural, one {# Git hook} other {# Git hooks}} |
| `checks.path.count.commands` | Push | {count, plural, one {# command} other {# commands}} |
| `checks.path.count.jobs` | Pull request | {count, plural, one {# job} other {# jobs}} |
| `checks.path.count.workflows` | After merge | {count, plural, one {# workflow} other {# workflows}} |
| `checks.path.onlyCi` | Pull request, second line | {count} only in CI |
| `checks.path.group.checks` | Push list | Checks it runs |
| `checks.path.group.scripts` | Push list | Scripts it calls |
| `checks.path.group.afterPull` | Commit list, last | After a pull or a branch switch |
| `checks.path.group.onMain` | After merge list | On main |
| `checks.path.group.release` | After merge list | Release or by hand |
| `checks.path.mark.ciOnly` | group, verdict | Only in CI |
| `checks.path.mark.local` | group, verdict | Also before push |
| `checks.path.mark.cantTell` | group, verdict | Can't tell |
| `checks.path.cantTellWhy` | Can't tell group, right | These run a script Atlas does not read. |
| `checks.path.ciOnlyWhy` | job verdict | No hook on this computer runs {commands}. |
| `checks.path.otherSystem` | job verdict | It runs on {system}, and this computer is {host}. |
| `checks.path.localWhy` | job verdict | {hook} runs the same command first. |
| `checks.path.cantTellJob` | job verdict | This job runs {script}. Atlas does not read scripts, so it can't tell what that checks. |
| `checks.path.sameToolOtherArgs` | job detail | {tool} runs before push, with other arguments. |
| `checks.path.hooksFolder` | Git hook detail | Runs only if Git uses {folder} as its hooks folder. |
| `checks.path.runsOn` | job detail | Runs on |
| `checks.path.when` | job detail | When |
| `checks.path.commands` | job detail | Commands as written |
| `checks.path.conditional` | job | Runs only when its condition holds. |
| `checks.path.none` | empty stage | Nothing runs here in this repository. |
| `checks.path.noCi` | CI stage | This repository has no .github/workflows folder, so nothing checks a change after it leaves this computer. |
| `checks.path.unreadable` | workflow row | Atlas could not read this workflow's YAML. Fix the file and press Read files again. |
| `checks.path.askPush` | Push detail | Ask an agent what push misses |
| `checks.path.askJob` | job detail | Ask an agent to catch this before push |
| `checks.path.copyCommand` | job detail | Copy command |

Reused as they are: `copyPath` (Copy file path), `checks.showAll`, `checks.everyTool`,
`checks.empty.*`. Retired: `loop.groupLine.workflows` ("run in CI after a push") is untrue for 4
of the 11 workflows here. Hangul text uses `word-break: keep-all`, so a word is never split inside a
stage.

## Edge cases

- **Zero:** no hooks, Git hooks or workflows: all five nodes are hollow and the empty copy shows.
  **One:** only a `pre-commit`: Commit is selected first. **Largest measured:** this repository
  (52 jobs; Pull request alone has 21, in groups of 11 and 10). A group shows up to 12 rows, then
  `checks.showAll` opens the rest in place.
- **First run:** same as reading.
- **Hangul** in a file name, job name or comment is shown as written, and quoted text wraps without
  splitting a word.
- **Moved, renamed or unreadable folder:** Harness's existing grant and rebind stages.
- **A hook folder Git does not use** (no `core.hooksPath`): unknown to Atlas, so the detail says so
  (`checks.path.hooksFolder`). Atlas never claims the hook runs.
- **Composite actions** (`uses: ./.github/actions/…`) and reusable workflows called from another
  repository: shown as "uses {name}" and counted as scripts (Can't tell).
- **Two edits at once / offline:** the read is local. Offline changes nothing in slice 1.
- **The same command at two stages:** shown in both. A check in a commented-out line is never
  counted.

## Out of scope

- **Lane durations** need a timing record the hook writes and a read path beside the denied `.git/`
  (Later 1).
- **Recent CI results** need the network, through `gh` or the GitHub API (Later 2).
- **Running a check from the tab** is a separate decision (Problem and alternatives).
- **Reading programs** (`scripts/ci/*`) would widen `harness-read-scope.ts` to arbitrary code; the
  agent reads them instead.
- **Judging "by design" against "gap"**: Atlas states the fact and the person or the agent judges.
- **GitLab CI, CircleCI and other hosts**: only `.github/workflows` is read today.

## Acceptance criteria

1. **Today, captured first.** Given the inspect app on this repository, when Checks opens, then a
   1440×900 capture of today's screen is attached to the pull request before any code changes
   (installed-app walk).
2. **The moment.** Given this repository, when the owner opens Checks in the installed app, then
   within ten seconds they name which stage runs Rust lint (Pull request) and one job that is Only
   in CI. A newcomer given the same screen says in their own words that the left half runs on the
   computer and the right half on GitHub. Recorded walk, both personas.
3. **Stages are true.** Given `tests/fixtures/harness-checks-path/*.yml` (every trigger in Flow
   plus path filters, an extra `workflow_dispatch`, `workflow_call` alone, a job `if:` on
   `event_name`, another `if:`), each workflow and job lands in exactly the stages GitHub's trigger
   rules give (unit test beside the stage model).
4. **Marks are true and can fail.** Given fixtures where pre-push runs `pnpm exec tsc -b` and CI
   runs `npx tsc -b`, `cargo test -p a` against `cargo test -p b`, a Windows job, and a job that only
   runs `node scripts/x.mjs`, the groups are Also before push, Only in CI (noted "other
   arguments"), Only in CI (Windows) and Can't tell. *Fails if* matching drops to tool names
   alone (unit test).
5. **Nothing new is read or run.** Given the scan of this repository, the set of paths read is
   today's set plus `.github/check-programs.yml` (`harness-read-scope` tests), and no process is spawned while Checks is drawn
   (`tests/e2e/harness/harness-checks-path.spec.ts`, process-count probe).
6. **Every row opens.** Given any Git hook, workflow, job or command row, keyboard selection shows
   its detail, and each row has an accessible name (`HarnessSectionView` test plus an axe pass in
   the e2e spec).
7. **Recovery.** Given an unreadable `checks.yml`, its row says `checks.path.unreadable` with its
   path and the other workflows stay. After the file is fixed, Read files again restores the job
   groups (e2e spec).
8. **Ask an agent sends nothing.** Pressing it fills the conversation box with the Only in CI and
   Can't tell jobs by name, and no message leaves until send (existing draft-intent test, extended).
9. **The programs file cannot drift.** Given a hand edit to `.github/check-programs.yml`, or a
   changed input (a workflow, `.githooks/pre-push`, `package.json`, the planner or a rule file)
   without `pnpm ci:programs`, `pnpm ci:programs:check` fails before the push and in CI. An
   untracked workflow or hook refuses the push, so the local gate reads what CI reads; each lane is
   generated for the system its job runs on (`scripts/ci/check-programs.test.mjs`,
   `scripts/lib/prepush/fast-checks.test.mjs`).
10. **No Can't tell here.** Given this checkout, no pull-request job sits under Can't tell, and
    every job that runs `run-ci-lane.mjs` is judged against pre-push
    (`tests/contract/harness/checks-path-this-repository.contract.test.ts`).
11. **One mark size.** Every mark is drawn at the one `--harness-mark-size` step, the four shapes
    differ by drawing (fill, stroke, dash) and never by hue, and the token is declared once
    (`tests/contract/harness/harness-mark-size.contract.test.ts`).
12. **Motion and fold.** Moving the selection lights the wires it passes nearest first, or darkens
    them farthest first, over the base motion duration; the first selection and reduced motion draw
    at once (`lit-trail.test.ts`). A group past twelve rows folds and Show all opens it in place
    (`ChecksPathView.test.tsx`).

## Risks

1. **Scripts hide the answer in the repository that matters most.** Here, 10 of the 21
   pull-request jobs run a script, so Also before push is empty and not drawn. The owner may take
   that as wrong. *Answer:* the Can't tell group says why in one line; Ask an agent hands the
   script to someone who reads it. *Probe:* before building, run the rule over this repository and
   three public repositories, then count the Can't tell jobs. If the count is over half in most of
   them, promote a declarative mapping (Later 3) into slice 1. When that file exists, those jobs
   move into the other two groups and Can't tell disappears by the empty-group rule, with no layout
   change.
2. **Only in CI turns into alarm.** Eleven rows under one ring may read as eleven defects, while
   the audit says most are by design (Windows, browser). *Answer:* the ring is neutral, never
   amber; the verdict sentence names the reason (`checks.path.otherSystem` for Windows). Nothing
   counts toward the tab's warning dot.
3. **The pass cut too far for daily use.** Rows no longer show commands or systems, so the owner
   may have to open each job to see what it runs. *Probe:* in criterion 2's walk, count the job
   rows the owner opens to name one Only in CI check. If it is more than two, bring the first
   command back into the row as quiet monospace text (the refined mockup's column) and nothing
   else.

## Later

1. **Lane durations:** the pre-push hook appends one line per lane (name, seconds) to a file Atlas
   may read; Push shows the usual time. Next when the owner asks for budgets on screen.
2. **Recent CI after a local pass:** opt-in `gh run list` for the current branch, the transfer
   logged locally. Pull request shows the last red job and whether Push passed on the same tree.
   This is a separate decision under `local-first.md`. Next after slice 1's walk.
3. **Declarative local twin:** a repository file names which local check covers which CI job, so
   jobs that run scripts leave Can't tell. Next if Risk 1's probe says so.
4. **Run from the tab:** fill a Workshop terminal with a stage's command. This is a separate trust
   decision.
5. **Check scripts that no hook or workflow names:** a count and list, once Later 3 removes the
   script-hidden false gaps. Next when that count stops being mostly false.
6. **A file's opening comment as its description** in the detail. Cut in the complexity pass: it
   repeats the stage heading and the commands, and it is often in another language from the
   screen. Next if the walk shows people cannot tell what a hook is for.

## Owner question

None. Decided: Push is selected on arrival, because it is the last moment the person controls before
CI. Reverse it by making the first stage with something the default.

## Revisions

- 2026-12-14: drafted outside the repository. Scope widened to the whole Checks view on the owner's
  "it's just a list of text" (via the lead).
- 2026-12-14: complexity pass on the owner's "design quality must be truly good; reduce
  complexity". Six stages became five (Release or by hand joins After merge as a group). The start
  node, gate label, per-stage line and fact line, off-path line, trust chip, mark tally, per-row
  marks, system chips and commands in job rows, quoted file comment and the note under Ask were
  cut or moved. CI jobs are grouped by mark instead of by workflow. Korean copy moved to the
  catalogue's polite register. Mockups in `refined/simplified/`.
- 2026-12-14 (lead, after the slice plan): on this repository every pull-request job that shares a
  check with pre-push also runs one that pre-push does not, so the strict "Also before push" group
  would stay empty and every job would read "Only in CI", which is untrue. A fourth mark,
  **Partly before push** (half-filled dot), takes those jobs; its detail names which checks run
  before push and which only in CI. A group with no jobs is still not drawn, so this repository
  shows two groups. Jobs that run no check are not listed (plan D4). The program correspondence
  file `.github/check-programs.yml` is generated (`pnpm ci:programs`), and drift is checked locally
  and in CI. The harness read scope grows by exactly that one path.
- 2026-12-14 (review round): criterion 5 counts `.github/check-programs.yml` among the paths read.
  Criteria 9 to 12 add the drift gate, no Can't tell on this repository, one mark size, and motion
  and fold. The matching rule now matches a script or check script only on the same normalized
  arguments, and an unknown non-setup command makes its job Can't tell instead of dropping it.
- 2026-12-19: status set to historical. Built: Checks draws the path a change takes; checks-push-lane-times built on it as its Later 1; cited by docs/features/harness.md.
