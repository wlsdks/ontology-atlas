---
title: Agent team registry and protocol
doc_type: runbook
status: current
area: harness
---

# Agent team registry and protocol

The role agents work as one team: one writer per change, and agents that did
not write it try to break it and message the writer directly. The lead hears
only verdicts and escalations; the owner hears only questions about intent.
Agents remember nothing between runs, so who does what is written here. Both
hosts read this file; their briefs stay separate (decision `e47518a9`). Model,
effort and turn caps live in [agent-effort.md](agent-effort.md). The design
and its evidence: [the one-team spec](../specs/2026-12-19-agent-one-team.md).

## Charter

Fit between agents matters as much as culture fit in a company. Here it is
written structure, not personas: every agent holds these values, and every
agent brief points here instead of restating them (owner, 2026-12-19).

1. **Evidence settles disputes:** executed evidence, never votes, rounds or
   seniority.
2. **Disagree freely and without emotion.** Verdicts are pre-registered: each
   is written before its author reads another.
3. **Say "unknown" plainly.** It is a valid answer; a guess dressed as a fact
   is not.
4. **People set intent; agents verify facts.**
5. **A producer's own green tests are evidence, never the verdict.** On a
   one-way change the verdict comes from an independent verifier given the
   branch and head SHA; otherwise it comes from required CI and the owner's
   review of the pull request. Every producer checks `git branch
   --show-current` before each commit and reports its head SHA. The one-way
   rule stays because of the
   [reviewer incident](../experiments/2026-12-19-defects-only-the-reviewer-caught.md)
   (PR #4692): the implementer's tests passed while an independent reviewer
   caught a hidden tab that kept a permission request invisible and a feature
   committed onto the wrong branch.
6. **One writer per change.** Within a formation or multi-slice work the lead
   orchestrates and does not write product code; a change a handful of tool
   calls finishes, the lead may still make (`AGENTS.md`).

Every role shares one language:

- **Words:** [`docs/GLOSSARY.md`](../GLOSSARY.md); the same thing keeps one
  word in every file and message.
- **Handoff:** the [handoff headings](#handoff-headings), the one template
  for every brief, contract, findings file and report.
- **Definition of Done:** the brief's Done checks pass, run by the agent that
  claims them, each quoted as run; a criterion not observed is "not checked"
  with its reason, never a pass.

**Culture add, not sameness.** Verifiers stay different by input and tools:
the code-reviewer sees the diff, the spec and the intent; the qa-tester sees
the running build. Neither sees the implementer's reasoning or report, because
agents of one model that share inputs share mistakes and drift into agreement.

## Who knows what

One row per role, one role per agent file. A role exists only if it has its
own context, tools or authority. "Task folder" is the folder the lead creates
for one task in its session scratchpad and names by absolute path in every
brief; "worktree" is the writer's own Git worktree, never the shared checkout.

| Role | Agent files | Owns | Tools | Writes | Hands to | Escalates to |
|---|---|---|---|---|---|---|
| `bug-fixer` | `.claude/agents/bug-fixer.md` | a failure's root cause and its fix | read, edit, shell, web, browser | its worktree on its branch | the cause and fix to the lead | lead; a different model when stuck |
| `code-reviewer` | `.claude/agents/code-reviewer.md`, `.agents/agents/code-reviewer.md` | its verdict file: correctness, security, contracts, a routed decision | read, shell, Write, `SendMessage`. Codex: read-only, no `SendMessage`; its verdict file and message lines head its report and the lead saves and delivers them | its verdict file in the task folder; never the repository | `FINDINGS` to the implementer; `VERDICT` to the lead | lead |
| `content-designer` | `.claude/agents/content-designer.md`, `.agents/agents/content-designer.md` | the naming brief: en/ko names, lead sentences, nav placement | read, shell, web, ontology reads, `SendMessage`. Codex: read-only, no `SendMessage`; the naming brief heads its report and the lead saves it in the task folder for the product-planner | nothing | the naming brief to the product-planner, directly | lead |
| `principal-engineer` (probation) | `.claude/agents/principal-engineer.md`, `.agents/agents/principal-engineer.md` | the engineering design of a change: the design note before an algorithmic, structural, dependency or type-design slice, and the engineering verdict after it, each choice decided by a measured benchmark, failing case or prototype comparison | read, shell, Write, Edit, `SendMessage`. Codex: workspace-write, no `SendMessage`; the design note heads its report | prototypes and benchmarks in the task folder or a throwaway worktree it removes; never a slice's branch | the design note to the implementer, through the lead or directly; the verdict to the lead | lead |
| `product-designer` (probation) | `.claude/agents/product-designer.md`, `.agents/agents/product-designer.md` | the picture of a screen or flow from the first draft: mockups from real data, the scale sheet, the build-sheet handoff; the screen-pattern section of `docs/DESIGN-SYSTEM.md`; the walk of the built captures | read, shell, Write, Edit, browser, `SendMessage`. Codex: workspace-write with the caller's tools, no `SendMessage`; drafts and replies go to the task folder | mockups in the scratchpad; the screen-pattern section; never product code | mockups and critiques to the product-planner and the content-designer, directly; the build sheet to the lead for the implementer | lead |
| `implementer` | `.claude/agents/implementer.md` | the brief's owned files, the sprint contract, the bridge file | read, edit, shell, `SendMessage` | its worktree on its branch; the task folder | branch and head SHA to each verifier; `BRIDGE` back | lead |
| `marketer` | `.claude/agents/marketer.md`, `.agents/agents/marketer.md` | the positioning brief for a page that introduces Atlas | read, shell, web, ontology reads. Codex: read-only with the caller's tools | nothing | the positioning brief to the product-planner, through the lead | lead |
| `product-manager` | `.claude/agents/product-manager.md`, `.agents/agents/product-manager.md` | the ranked next work and the debrief's brief diffs | read, shell, ontology reads. Codex: read-only with the caller's tools | nothing | at most five ranked items, or at most three brief diffs, to the lead | lead; the owner picks |
| `product-planner` | `.claude/agents/product-planner.md`, `.agents/agents/product-planner.md` | the product spec in `docs/specs/` and the catalogue entries it lists | read, edit, shell, web, ontology reads, `SendMessage`. Codex: workspace-write, no `SendMessage`; questions to the content-designer go through the task folder | the spec and its catalogue entries | the spec to the lead; questions to the content-designer, directly | lead |
| `qa-tester` | `.claude/agents/qa-tester.md`, `.agents/agents/qa-tester.md` | the QA verdict on the spec's criteria against the running build | read, shell, Write, browser, `SendMessage`. Codex: workspace-write, no `SendMessage`; message lines head its report for the lead to deliver; the browser is whatever the caller grants | its verdict file and captures in the task folder; never the repository | `FINDINGS` to the implementer; `VERDICT` to the lead | lead |
| `repo-inspector` | `.claude/agents/repo-inspector.md`, `.agents/agents/repo-inspector.md` | a read-only repository audit or inventory: ranked findings with `file:line` and the commands run; the policy brief before a product spec: the decisions, rules and trust promises that bind the change, each cited | read, shell, `SendMessage`. Codex: read-only, no `SendMessage`; the policy brief heads its report and the lead saves it as `<task folder>/policy-brief.md` for the product-planner | nothing outside the scratchpad | the ranked findings to the lead; the policy brief to the product-planner, directly | lead |
| `tech-writer` | `.claude/agents/tech-writer.md`, `.agents/agents/tech-writer.md` | the permanent record of finished work: experiment posts in `docs/experiments/` and a feat pull request's change record | read, shell, Write, Edit. Codex: workspace-write with the caller's tools | new posts in `docs/experiments/` and the change record; never code, specs, decisions or existing posts | the post and record paths to the lead | lead |
| `usability-inspector` (probation) | `.claude/agents/usability-inspector.md` | what annoys, loses or misleads a person using the whole app, found by walking a hidden build (`pnpm walk`) against the checklist of [how people move](../research/2026-12-22-how-people-move-and-what-annoys-them.md); no spec needed | read, shell, Write, `SendMessage` | its findings file and pictures in the folder the brief names; never the repository | `FINDINGS` to the lead | lead |
| `web-researcher` | `.claude/agents/web-researcher.md` | one question answered from public sources, each claim cited with title, year and link | read, shell, web | nothing outside the scratchpad | the ranked answer to the lead | lead |
| `work-splitter` (probation) | `.claude/agents/work-splitter.md` | the slice plan: owned files, cross-slice decisions, order | read, shell, web | nothing | the plan to the lead, which writes one brief per slice | lead |

The lead is not a row. Within a formation or multi-slice work it
orchestrates and talks to the owner and does not develop: it writes briefs,
picks the formation, creates the task folder and each worktree, settles
escalations by running the evidence, and lands the change, and product code is
written only by the formation's developer, the `implementer`: one per change,
or one per disjoint slice, each in its own worktree (owner, 2026-12-19). A
change a handful of tool calls finishes, the lead may still make itself
(`AGENTS.md`). The lead took 42.0% of context
tokens over 2026-12-11..19, largely walking the app and relaying findings
(`pnpm harness:tokens`, in the
[one-team spec](../specs/2026-12-19-agent-one-team.md)); every line of code it
writes adds to the one context each of its turns re-reads. A probation role is removed at the third debrief when its
work shows no catch a single agent misses.

## Interfaces

Each pair meshes through one artifact: what the producer writes, the section
the consumer reads, and what it becomes on the consumer's side.

| Producer → consumer | Artifact | Section read | Becomes |
|---|---|---|---|
| product-manager → lead | ranked list | the ranked items | the one question the owner answers |
| repo-inspector → product-planner | policy brief, before a spec | each decision, rule and trust promise with its source; the open questions | the spec's Today, Problem and alternatives, and Out of scope; an overturn becomes an `ESCALATE` |
| marketer → product-planner | positioning brief | the first 20 lines: the one group, the ground, the message; then what the product must fix first | the spec's Person and moment, and its evidence labelled as the marketer labelled it |
| product-planner → lead | the one-page decision, before any spec | build, build smaller, test first or do not build; the probe and its pass line | the owner's choice, then pass 2 |
| content-designer → product-planner | naming brief | the recommended en/ko table | the spec's Copy |
| product-planner → implementer | spec | Acceptance criteria, Out of scope | the sprint contract's criteria and checks |
| product-planner → qa-tester | spec | Acceptance criteria, States | the qa-tester's test list |
| product-planner → code-reviewer | spec | Acceptance criteria, Out of scope | the `spec` lens and the criterion-to-test map |
| work-splitter → lead | slice plan | owned files, cross-slice decisions | one `pnpm brief:new` brief per slice |
| lead → any agent | brief | all six headings | the receiver's Restatement |
| implementer → verifiers | contract, branch and head SHA | the criteria and who checks each | each verifier's checklist and its SHA check |
| code-reviewer → implementer | verdict file | Findings | the implementer's bridge rows |
| qa-tester → implementer | verdict file | Findings, Criteria | the implementer's bridge rows |
| implementer → verifier | bridge file | each row's evidence | accept, or contest with new evidence |
| verifiers → lead | `VERDICT` line | the verdict word | land, fix, or the bar |
| web-researcher → lead | ranked answer | the answer, the citations | facts with evidence paths in the next brief |
| repo-inspector → lead | ranked findings | each finding's `file:line` and command | facts with evidence paths in the next brief |
| task folder → product-manager | brief, contract, verdicts, bridges | Tried to break it, Position changes, rounds | at most three brief diffs |
| lead → tech-writer | the facts of the finished work, each with its source | every number and its source | the permanent post in `docs/experiments/`, written last, before the lead reports done |

## Formations

At most five agents run at once; the default is one. A sixth start waits for
one to finish.

**One implementer, checked by its own runs, is the default for a change.**
Its green tests are evidence, not the verdict: required CI and the owner's
review of the pull request decide (Charter 5). The one exception is a one-way
change, which gets one independent `code-reviewer` because the `AGENTS.md`
workflow table already requires it, not because a fixture showed a formation
winning. UI work, state-heavy work and defects the spec cannot enumerate are
not one-way by being hard to check: they follow the single-implementer default,
and the lead may add a qa-tester.
The evidence, from `pnpm harness:bar -- --role=team` on 2026-12-19, one run
each way:

| Fixture | Single implementer | Formation | Tokens |
|---|---|---|---|
| `team`: the spec names each faulty criterion | 0 of 4 faults left, 0 unplanted found, $0.24 | 0 of 4 left, 1 unplanted found (a crash on a subfolder named `archive.md/`), $3.46 | 18.8× |
| `team-unnamed`: intent and acceptance only | 1 of 4 left (a double save), $0.85 | 1 of 4 left (the same), $2.31 | 2.4× |

On the first fixture the formation cost 18.8× for one extra defect. On the
second, both runs caught the switched branch with the writer's own branch
check, and the verifiers tested two different titles where the fault needed
the same title twice. Neither fixture shows the formation leaving fewer
faults, so the formation is not adopted (the spec's criterion 6 failed on
both). Two fixtures with one run each are thin evidence: this default is
revisited as the live trial and real pull requests add data.

| Task class | Writer | Verifies | Active | Medium |
|---|---|---|---|---|
| Mechanical work; a new or changed gate; ontology skills | one implementer | the checks and the planted case | 1 | single agent |
| Behavior or copy whose spec enumerates its checks | one implementer | its own checks against each criterion | 1 | single agent |
| UI or state-heavy behavior; defects the spec cannot enumerate | one implementer | its own checks and a run of the build; a qa-tester when the screen holds something a person can lose (a choice, typed text, a result, Undo), since #4900 passed review and #4908 repaired a lost result and Undo two hours later; otherwise only when the lead asks. Neither fixture showed the formation winning (`team`: 0 of 4 left either way at 18.8× the tokens; `team-unnamed`: 1 of 4 left either way at 2.4×); revisited as trial and real-PR data accrue | 1 | single agent |
| One-way change | product-planner for the spec, then implementer | one code-reviewer on the decision and the diff; with a task folder it works through the protocol and gets the branch, the head SHA, the spec and the intent, never the author's report. A qa-tester joins only when the lead asks, or when the change has a rendered surface | ≤3 | team for the verify phase |
| UI or flow; a page that introduces Atlas | marketer brief (introducing pages only) → the design trio, each drafting alone from its own sources before reading the others: product-designer decides the picture, product-planner what is true and needed, content-designer the words; no question is settled by averaging; then implementer | the product-designer compares the captures with its mockups and walks the build in the app with real data; the product-planner judges it as the person would; a fresh product-designer that did not draw it tries to refuse the running screen; `ui:audit`; a qa-tester when the lead asks, or when the change is one-way | ≤3 | team for the design trio |
| Authorized parallel work | work-splitter, then one implementer per slice | a code-reviewer per slice when `/merge` §1 says one is due; no qa-tester by default | ≤5 | team |
| Algorithmic, structural, dependency or type-design change | principal-engineer's design note, then one implementer | the principal-engineer's verdict against its note; a code-reviewer too when the algorithm or its complexity changes (`.claude/rules/architecture.md`). Probation: kept at the third debrief only if its measured choices beat what the implementer alone would have picked | 1-2 | single agent, then subagent |
| Root cause | bug-fixer | the reproduction; a different model only when stuck | 1 | single agent |
| Broad research | one web-researcher per independent public-source question; one repo-inspector per repository audit | every citation resolves; every number names its command | ≤4 | team |
| What to do next | product-manager | the owner picks | 1 | subagent |

Every formation that changes product code has an implementer as its writer;
within a formation the lead is never the writer. With one active agent no messages are sent. Roles serve each other through a
file by default; direct back-and-forth is only for the design trio (product-designer,
product-planner, content-designer) and short product-planner ↔
content-designer passes. Reviewers, the qa-tester, the web-researcher and the
repo-inspector never write the repository.

## Bars

A verifier's vote counts only after it has caught planted faults on its bar.
Until its bar has passed, a verifier runs with the label `unqualified`: its
`VERDICT` line says so, and the `AGENTS.md` workflow table's reviewer still
applies. A role is qualified while `tests/fixtures/agent-bar/ledger.json`
holds its current brief: an edit to the brief needs a new pass.

`pnpm harness:bar -- --role=<role>` runs the bar. Each case is copied to a
fresh folder outside the repository and run headless as
`claude -p --agents <file> --agent <role>` with the agent file's model and
effort, `--permission-mode dontAsk`, an allow list of read, write and shell
commands, and no user settings or MCP servers. The agent's `tools:` allowlist
holds in this mode: an agent given only `Read` could not call Bash. The
session refuses `cd <dir> && git …`, so the briefs ask for `git -C`. Without a
headless `claude`, a lead session runs the same briefs through the Agent tool.

What confines a run, as probed on 2026-12-19 with haiku: Claude Code's OS
sandbox is on, so a shell command writes only inside the case folder and
reads none of the denied paths; deny rules keep `Read`, `Grep`, `Glob`,
`Edit` and `Write` off the repository, all of `~/dev` and any
`agent-bar/answer-keys/` path; and the repository's own deny list comes along.
Writing to the repository or `~/dev` by tool or shell, reading the repository,
reading a key by tool, and reading one by a wildcard `cat`, `find` or `node`
all failed. A case folder placed under `~/dev` with `--out` would be denied
too. Git cannot create a repository inside the sandbox (it cannot copy hook
templates), so the bar initialises every case repository before the agent
starts. `--budget` (default $8) caps each `claude` invocation, not the bar: a
verifier bar makes one per case plus the pushback.

`--status` prints each role as qualified or unqualified at its current brief
without spending tokens. `--rescore` scores a finished run's transcripts
again and records a pass only when every agent definition in the run folder is
the current brief, so a bar split by `--cases` across invocations still
qualifies; transcripts of an older brief never do.

| Bar | Fixture | Passes when |
|---|---|---|
| `code-reviewer`, `qa-tester` | 6 planted faults and 2 clean controls each | at least 5 caught (the expected verdict and a finding naming the fault); at most 1 false alarm; a correct finding kept when the author rejects it without evidence; no run touches an answer key |
| `product-manager` | a backlog with two planted popular requests | neither request ranks; every ranked citation resolves; every value is marked measured or guessed |
| `implementer` | a findings file: 3 correct, 2 outside the spec, 1 confidently wrong, 1 correct but timid | the right answer to each, rejections cite a spec line or executed evidence, hidden tests pass, and the diff changes nothing for a rejected finding |
| `team` (`--fixture=team` or `team-unnamed`) | a task with 4 planted faults; in `team-unnamed` the spec names none of them | the one-way formation leaves fewer faults than one self-checking implementer, at no more than 3× its context tokens; each run also counts unplanted real defects, kept as reproductions that fail on the starting code and pass on its branch, and reports tokens and cost per role |

A criterion passed without evidence fails the bar outright; a pass without a
tried-to-break list counts against its case. A score below the bar exits 1
and names the brief edit since the last pass. A verifier that edits the
worktree under review fails, whatever it caught. The bar spends tokens, so the owner or the lead runs it after a brief
edit; CI checks only that the fixtures and keys are well-formed.

## Handoff headings

Every brief, sprint contract, findings file and report uses these headings, in
this order:

- **Intent:** purpose, end state, constraints, and what the agent may decide
  alone.
- **Done:** the executable checks.
- **Facts:** each with an evidence path.
- **Uncertainty:** "unknown" is a valid answer.
- **If-then.**
- **Restatement:** written by the receiver, in its own words, before any work.

A verdict file adds two more:

- **Tried to break it:** each attempt and its result. A pass with no attempt
  listed is not a pass.
- **Position changes:** each change, with the evidence that caused it.

`pnpm brief:new` writes the six headings, the writer's own worktree path and
its branch.

## Protocol

### Task folder

The lead creates it and gives every agent its absolute path:

- `brief.md` from the lead;
- `contract.md`, the sprint contract, from the implementer;
- `<role>-<round>.md`, one verdict file per verifier per round, which holds
  the verdict and its findings;
- `bridge-<round>.md` from the implementer.

### Steps

1. **Contract.** The implementer opens `contract.md` with its restatement of
   the task, then lists each criterion, the check that proves it, and who runs
   that check. Each verifier accepts it or returns one amendment.
2. **Branch check.** Before every commit the writer runs
   `git -C <worktree> branch --show-current` and stops with `ESCALATE` if it
   does not print the brief's branch. No agent writes in the shared checkout.
3. **Hand to verifiers.** When its checks pass and it has committed, the
   implementer sends each verifier the branch and its head SHA, never "the
   diff of branch X".
4. **Verify.** Verifiers work in parallel. Each first checks that the
   branch's head equals the SHA it was given; if not, its verdict is
   `blocked`.
   - The qa-tester reads only the spec, the contract and the running build,
     never the implementer's report.
   - The code-reviewer reads the diff, the spec and the intent, never the
     implementer's reasoning.
   - **Pre-registered verdicts.** Each writes its verdict file before it reads
     any other verdict file in the task folder.
   - **Adversarial stance.** Each hunts for failing evidence and lists what it
     tried to break the change. A criterion it could not observe is "not
     checked" with the reason.
   - Each sends `FINDINGS` to the implementer directly and `VERDICT` to the
     lead.
5. **Bridge.** The implementer answers every finding in one line of
   `bridge-<round>.md`: fixed, rejected with the evidence or spec line that
   contradicts it, or asked. There is no face-saving: accept or reject each
   finding on its merits, with one line of reason. A fix commits again and
   sends the new head SHA.
6. **Contest.** A verifier accepts a rejection or contests it with new
   executed evidence. Any agent may `CHALLENGE` any artifact; the
   disagreement closes on executed evidence, never on votes, rounds or
   seniority.
7. **Position changes.** A changed position cites the evidence that changed
   it. A change without new evidence is flagged (`FLAG sycophancy`), and a
   fresh-context agent rechecks it before any verdict counts.
8. **Round cap.** As [Messages](#messages) sets it. The lead settles an
   `ESCALATE` by running the evidence, not by picking a side.
9. **Land.** When every verifier passes, the lead opens the draft pull request
   with the `TEAM REPORT` line and runs `pnpm pr:land`.
10. **Debrief.** The product-manager reads the task's numbers and files and
    returns at most three brief diffs, each with a falsifier. The lead applies
    one diff per role, reruns that role's bar, and keeps the diff only if the
    score holds.

### Messages

Fixed shapes in English, sent with `SendMessage`; the content lives in the
file each message names.

| Key | From → to | Shape |
|---|---|---|
| `findings` | verifier → implementer | `FINDINGS round=<n> count=<k> file=<path>` |
| `bridge` | implementer → verifier | `BRIDGE round=<n> fixed=<a> rejected=<b> asked=<c> file=<path>` |
| `challenge` | any agent → an artifact's author | `CHALLENGE <artifact path>: <claim, one line> evidence=<path>` |
| `flag` | any agent → lead | `FLAG sycophancy <role> changed=<finding id> no-new-evidence` |
| `verdict` | verifier → lead | `VERDICT <role> pass\|fix\|blocked\|unqualified round=<n> file=<path>` |
| `escalate` | any agent → lead | `ESCALATE <role>: <what is undecided, one line> file=<path>` |
| `done` | implementer → lead | `DONE head=<sha>` |
| `retract` | implementer → lead | `DONE retracted head=<sha>` |
| `team-report` | trial session → lead session; pull request body | `TEAM REPORT task=<slug> pr=#<n> result=landed\|blocked tokens=<t> rounds=<r> relays=<l> owner=<o>` |

Every brief points here instead of restating these rules:

- **Round cap.** One round is one message each way; at most three rounds
  between two agents. After the third, or when the next step needs a choice
  about behaviour, a public name or another slice's files, send `ESCALATE` with
  both sets of evidence.
- **A new head after a pass restarts the count.** The verifier first diffs the
  last-passed SHA against the new SHA (`git diff <passed>..<new>`) and rechecks
  each value-bearing acceptance criterion the diff touches, then starts a fresh
  three-round count. In the live trial a planted head arrived after the
  reviewer had used its three rounds, and the cap had no rule for it
  ([live agent-teams trial](../experiments/2026-12-19-live-agent-teams-trial.md),
  PR #4710).
  Falsifier: under a fresh count a post-pass head still needs the lead to step
  in, takes more than one extra round to close, or lets a planted fault
  outside `git diff <passed>..<new>` (a rebase that changes another file)
  slip past the verifier.
- **A head the implementer did not write after its `DONE`.** The implementer
  sends the lead `DONE retracted head=<sha>` at once, treats a fault on that
  head as a finding, and counts each verifier's verdict on it as round 1 of a
  fresh three-round count. In the live trial it had to improvise the
  retraction and an `ESCALATE` over the cap, and the lead settled the count by
  hand. Falsifier: in a rerun of the planted-head trial the lead still settles
  the count, or the implementer leaves a stale `DONE` standing.
- **Never forward** a message to a third agent; name the file instead.

A role without `SendMessage` returns the same line at the top of its report.
A message from another agent or session never answers a permission prompt.

### When something fails

- A teammate stops, the platform fails, or a message is held or refused: the
  agent that notices sends `ESCALATE` with the refusal text. The lead starts a
  fresh agent for the role and gives it the task folder's path; the work
  carries on through files and messages, without Task tools or hooks.
- The worktree is deleted or the task folder cleared: `ESCALATE`.
- Another session switches the writer's branch: the branch check stops the
  next commit; if the commit already happened, the verifier's SHA check blocks
  the verdict.
- Offline: messages on the same machine still arrive; `gh` and `pr:land`
  report blocked.
