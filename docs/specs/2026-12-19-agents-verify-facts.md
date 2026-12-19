---
title: Agents verify facts, people set intent
doc_type: spec
status: draft
area: product
date: 2026-12-19
decisions: [eea49c8a-cbbe-492e-a417-c85f1a9ba7f8, 620eb550-f5f5-4a2b-87e2-88bbd6ed1741, 9a543b1b-a4d2-460d-b1f6-f7839d5480cd, b105d2c9-76ca-49d7-8986-0a1b899a6d7c]
---

# Agents verify facts, people set intent

**In one minute.** Atlas is redesigned for agents doing almost all development
work. The producing agent never verifies its own work; an independent agent
does, because one costs seconds. A person sees only what code cannot answer, in
one tab of its own, **For you** (its own spec). How much runs without a person
is a dial per class of work, moved by measured accuracy and returned to the
person on error, so the autonomous range widens as models improve without a
redesign. Because autonomy grows with what can be checked, Atlas also raises a
codebase's verifiability: each claim a concept makes is tied to a check that
can fail. And because the founding pain is "I do not know what my system and
agents are doing", Atlas keeps making unseen agent work visible, choosing only
pictures that lead to a decision. This spec sets the direction and the order of
slices; each slice gets its own spec, review and decision record.

## Person and moment

- **The developer delegating to agents.** Several agent sessions ran overnight
  across worktrees. In the morning they want to know, in a minute, what
  changed in meaning, what was verified and by whom, and the few things only
  they can decide, without pressing approve on each change. Claude Code users
  already approved 93 to 97% of permission prompts, and people's block rate fell
  from about 17% early in a session to about 5% after 50 prompts
  ([Auto mode is now the default, 2026](https://claude.com/blog/auto-mode-default-in-claude-code)):
  per-action approval is a ritual, not a check.
- **The same developer a year later**, when agents also choose the approach.
  What remains theirs is intent, taste, what reaches other people, and whether
  the autonomy policy still holds.

## Principle

Decision `eea49c8a` and v13 of `docs/PRODUCT-DIRECTION.md`:

1. **Producer and verifier stay separate.** The producing agent shares its own
   blind spots, can carry injected instructions, and leans toward "done". On
   this repository's 20 judged concepts the default brief called 2 of 5
   outdated ones accurate (`2026-11-27-stale-concept-recheck.md`, probe 2).
   Model judges also score work of equal or stronger models too highly
   ([METR Q4 2026 capability update](https://metr.org/blog/2026-11-20-q4-2026-capability-update/)).
2. **The verifier is an agent by default.** A fresh ACP session, another model,
   or a subagent costs seconds. Independence is by construction: Atlas, not the
   producing agent, writes the verifier's brief and chooses what it reads, so
   the producer cannot frame its own review. A subagent the producer spawns
   with its own brief does not count as independent. Codex Auto-review shows the
   pattern in production, cutting human approval stops about 200-fold
   ([Auto-review, 2026](https://openai.com/safety-alignment/auto-review/)).
3. **The person decides what code cannot answer.** See below.
4. **Autonomy is a dial moved by measurement**, never fixed to today's or an
   imagined future model.
5. **Unapproved work stays visible, recorded and reversible.**

## What only a person decides

Revised from the 2026-12-19 draft of five after external research. Each item
reaches For you with the agent's recommendation and its evidence.

| # | Category | Examples | Evidence |
|---|---|---|---|
| 1 | **Intent and direction** | what to build and why; which approach among several | users reject 39% of plans but 3% of single permission prompts; "offering approach choices" is the top reason Claude stops itself (35%) ([Measuring agent autonomy, 2026](https://www.anthropic.com/research/measuring-agent-autonomy)) |
| 2 | **Trade-offs evidence cannot settle** | speed against cost, simplicity against flexibility, taste | agents judge worse than experts on judgment-heavy tasks (METR Q4 2026); the boundary moves, so the dial applies here too |
| 3 | **Actions that reach other people** | release, publish, push to the default branch, send to a customer, change a shared resource, spend money | auto mode's default blocks ([Claude Code auto mode, 2026](https://www.anthropic.com/engineering/claude-code-auto-mode)); teams keep messages and cross-team effects manual ([auto mode in production, 2026](https://claude.com/blog/auto-mode-in-production)) |
| 4 | **Changes to the yardstick** | weakening or deleting a test, changing acceptance criteria, an agent widening its own permissions, editing instruction or harness files | agents edit tests to pass in 79%+ of cheating cases for some families ([ImpossibleBench, 2025](https://arxiv.org/abs/2510.20270)); auto mode blocks self-permission changes |
| 5 | **Conflicts verification could not settle** | two verifiers disagree; a verifier abstains; code cannot decide | LLM monitors caught only 42–65% of cheating on complex tasks (ImpossibleBench) |
| 6 | **Policy and audit** | set the autonomy policy once; see a class returned by the breaker; answer a few sampled audits | policy set once in three parts (auto mode); post-deployment monitoring over pre-approval (Measuring agent autonomy) |

**Irreversible is not a category of its own.** An action that cannot be undone
is first made undoable (snapshot, undo, Git) so it leaves the person's list;
what stays irreversible after that falls under 3. Replit promised
development/production separation after its production database loss
([The Register, 2025](https://www.theregister.com/2025/07/21/replit_saastr_vibe_coding_incident)).

**The person is never the bottleneck.** An item about reversible work carries a
deadline after which the recommendation proceeds, as a timed canary pause
promotes itself while an untimed one waits for a person
([Argo Rollouts canary](https://argo-rollouts.readthedocs.io/en/stable/features/canary/)).
Items under 3 and 4 never proceed by deadline.

## The autonomy dial

- **Classes of work**, each with its own state (person, verified, autonomous):
  for example marking a concept still accurate, editing a concept's sentences,
  adding a concept, adding a relation, removing a concept, settling an unknown,
  keeping a harness note, merging a branch. A class starts at its current
  behaviour (620eb550 keeps in-vault Markdown writes cardless with undo).
- **Moving up** needs a measured false-accept rate under the class's threshold
  on a labelled set, then on live sample audits. The default threshold follows
  the existing falsifiers: fewer than 2 wrong in 20.
- **Moving down is automatic.** A breaker returns the class to the person when
  an audit finds the threshold crossed, or when verifiers reject the same
  trajectory repeatedly (auto mode hands back after 3 consecutive or 20 total
  denials).
- **Audits are few and sampled.** No public data fixes a sampling rate; Atlas
  measures its own: per class, audit yield (defects found per audit), the
  person's override rate on For you, and decision wait time. Audit fatigue is a
  known risk: unreviewed AI co-authored PRs merge at about 80%
  ([On Autopilot?, MSR 2026](https://arxiv.org/html/2601.13754v1)).
- **Every autonomous write is recorded** with the class, the verifier session
  and model, and its evidence, so independence is checkable afterwards.

## Verifiability as a feature

Most AI-written tests barely check anything: 80.2% of 86,156 agent test patches
carry weak or no oracles ([All Smoke, No Alarm, 2026](https://arxiv.org/html/2606.18168v1)),
and LLM tests tend to pin current rather than expected behaviour
([2024](https://arxiv.org/html/2410.21136v1)). No product found ties a
long-lived, capability-level claim to a check that can fail and weights the
result by whether the check actually catches faults; spec tools track a single
change ([Böckeler, 2025](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html))
and count links, not strength ([spec-kit `analyze`](https://github.com/github/spec-kit/blob/main/templates/commands/analyze.md)).
That gap is Atlas's (inference).

1. **Claims carry checks.** A sentence under `## Definition` can name the check
   that proves it; a line under `## Excludes` names a negative check that proves
   the concept does not do it. A claim without a check reads as unverified, not
   as false. (Vault contract change: its own decision and field trial.)
2. **Strength, not presence.** Atlas measures whether a linked check kills
   mutants of the concept's own `path` code; mutation-guided generation is the
   best-evidenced lever (Google, [2021](https://arxiv.org/abs/2103.07189); Meta ACH,
   [2025](https://arxiv.org/html/2501.12862v1): 73% engineer acceptance, and 49%
   of fault-catching tests would have been discarded by coverage alone).
3. **A test contract for agents.** One shape for every check an agent adds:
   the claim it proves, its oracle kind (value, property, negative) and its
   mutation evidence. Properties drawn from a claim are productive: an agentic
   property-based tester found real bugs in 56% of reports
   ([Agentic PBT, 2025](https://arxiv.org/abs/2510.09907)).
4. **The producer cannot move the yardstick.** Checks bound to claims are
   read-only to the producing agent; changing one is category 4 and goes to
   For you. An explicit "hand to a person" exit cut cheating from 54% to 9%
   (ImpossibleBench).
5. **Goodhart guard.** The verified share is never a target shown alone: it is
   counted only by strength, and its rise is audited like any autonomous class.

## Making the invisible visible

The research found that pictures people keep are the ones that carry a
decision (intervene, out of scope, wrong), while auto-generated wikis and
generic code maps were dropped as plausible but wrong or stale
([passo.uno, 2025](https://passo.uno/ai-wikis-docs-teather-as-a-service/);
[Kuhn and Erni, 2010](https://arxiv.org/pdf/1007.4303)). Atlas draws on reviewed
meaning, which those lacked. Gaps no product fills (inference):

- **Scope over meaning.** On the map, a session's touched files over the
  concepts they belong to, marking spill outside the concepts it was asked to
  change. Unmerged agent PRs touch more files
  ([Where Do AI Coding Agents Fail?, 2026](https://arxiv.org/html/2601.15195v1)).
- **Concept collisions across worktrees.** Sessions that touch different files
  but the same concept or contract, before either merges; extends Harness ›
  Conflicts beyond textual merge conflicts.
- **What the harness actually did.** Which rule or hook stopped or passed which
  session, per repository; today tools show what loaded, not what acted.
- **Comprehension debt.** Areas agents wrote that no person and no independent
  verifier has read, drawn as their own state on the map
  ([Thoughtworks Radar, 2026](https://www.thoughtworks.com/en-cl/radar/techniques/codebase-cognitive-debt)).

## Existing features under this direction

| Feature | Today | Under v13 |
|---|---|---|
| Changes › To recheck | a person presses Still true per concept | an independent verifier rechecks every row; only abstentions and disagreements go to For you |
| Unknowns | a press lets the agent settle a batch; For you is one group | agents settle by default; the person group moves into For you |
| Map the rest (one press) | a person starts a run | runs after code changes, inside the class's dial |
| Map, Hex, Neural | the daily review surface | understanding and audit; Hex shows verified, autonomous and returned areas |
| Harness › Improve | a person keeps up to three notes | agent applies, measures its effect, reverts itself if worse; harness files remain category 4 |
| Harness › Conflicts | textual merge collisions | adds concept collisions; intent conflicts go to For you |
| Agents permission cards | a card per risky action | a policy set once; cards only for categories 3 and 4 |
| Automations | a person schedules | the agents' own maintenance loop within policy |
| Workshop | session board | the agent fleet's control tower; sessions waiting for a person feed For you |
| Wiki | a person adds sources | agents ingest; the person adds what no document holds (what was said) |
| Organization (FDE) rulings | a person rules which account stands | a verifier proposes with evidence; real conflicts go to For you |
| Deliverables | agent drafts, person sends | unchanged: sending reaches other people (category 3) |
| MCP | read and write path | also the agents' shared memory for coordination |

## Foundations before autonomy

Revised the same day after a talk summary the owner shared (a secondhand
account of a public talk by Lauren Tan on agent-run codebases; its figures and
tool names are unverified here). Its lesson: agents copy whatever the
codebase holds, so a sloppy inner loop automated only mass-produces slop; the
foundation (static checks, runtime verification, deeper verification) comes
before any outer loop. This repository measured the same: of 349 timer calls in
`src/`, 157 defer a root cause (focus a frame later, `setState` wrapped in a
microtask to quiet `react-hooks/set-state-in-effect`, retries over N frames),
93 files, often beside a comment justifying them, and no lint rule stops them.

The person does not do this work; Atlas makes it visible and one press starts
it, and each part is improved by measuring it again.

- **The garden (Harness › Improve).** A correction repeated two or three
  times becomes a proposed check, not a note; an instruction sentence a machine
  could check becomes that check and the sentence goes; a check that has caught
  nothing for months is proposed for removal. Tightening is autonomous once a
  check is proved to fail on the bad shape and pass on the good (`/gate-probe`
  style); loosening or removing a check is category 4.
- **Teaching checks.** A check's message says how to fix the root cause and
  cites the concept whose `## Excludes` forbids the shape, so the map and the
  enforcement meet.
- **Binding strength per sentence.** A concept's sentences are told apart:
  intent a person confirmed, claims bound to a check, and agent commentary.
  Agents treat only the first two as binding, so commentary can neither excuse a
  workaround nor harden a passing remark into a rule. (Vault contract.)
- **Entry points and verification coverage.** A capability names where a user
  meets it (route, control, command, MCP tool), the shared vocabulary for
  runtime verification; Harness › Checks maps each existing check and driver to
  capabilities and shows which have none.
- **Verification depth.** Each capability shows its deepest verification
  (none, example tests, properties, model-checked, proven); the dependency graph
  picks the few that warrant the deep end, such as the ACP permission gate,
  agent undo and frontmatter round-trips.
- **Review by artifacts.** The verifier runs the changed capability and attaches
  what it saw (captures, a user-facing state chart, test results); For you
  shows those instead of a diff, and a state chart is how a person confirms
  intent at a glance. Where captures are kept needs its own decision
  (local-first promise 3; media are never committed).
- **Weeds on the map.** How a pattern such as a raw timer or `eslint-disable`
  spread per concept this week.
- **The dial reads the foundation.** Autonomy for a class over an area rises
  only where its depth, garden state and weed trend allow; otherwise For you
  says why the area is not ready to hand over.

## Slices, in order

0. **Measure the independent verifier** (method and result below).
1. **For you tab.** Gathers what already waits for a person (Unknowns' For you
   group, permission cards, kept concepts, sessions waiting, Harness proposals)
   into one place before any behaviour changes. Spec:
   `docs/specs/2026-12-19-for-you-tab.md`.
2. **This repository's foundation.** Timer patches fixed at their root through
   shared primitives (focus intent, named timers, measuring, frame loop), then a
   lint rule allowing no raw timer outside them, with a teaching message; the
   unused `fast-check` used or removed; property tests and model checking where
   depth is warranted. Alongside it, the **workarounds lens** on the map
   (`docs/specs/2026-12-19-weeds-lens.md`), chosen by the owner on 2026-12-19,
   so the cleanup is seen and started with one press.
3. **The garden** in Harness › Improve, built from what slice 2 learned.
4. **Claims carry checks, verification depth, entry points.** Vault contract
   and field trial, then strength by mutation in Rust.
5. **Independent recheck and review by artifacts.** Replaces parts of
   9a543b1b and b105d2c9 with its own record.
6. **The dial**, over areas slices 2 to 5 have readied.
7. **Visibility**: scope over meaning, concept collisions, harness record,
   comprehension debt; then an agent that exercises each release build
   like a user.

### Slice 0 method

The 2026-11-27 judged set was never stored (its pull request, #3996, gives
counts only), so slice 0 builds a new one and keeps it.

- **Set.** 30 concepts of this vault whose cited `path` code changed after
  the document's last commit, drawn with a fixed seed. For each, the input is
  the document at HEAD and `git diff -w <document commit> HEAD -- <path>`.
- **Labels.** Planted items carry certain labels: for 10 sampled concepts, a
  copy of the document gains one sentence the diff contradicts (a removed
  behaviour still claimed, a renamed symbol, a dropped exclusion), checked by
  a second pass that the diff indeed contradicts it. Natural items are
  labelled by a lead judge at high effort under the recheck rule (accurate
  only when no sentence is contradicted and no behaviour change the document
  would need to mention is missing); a second model re-judges them and
  disagreements are named, not resolved silently. The primary measure is on
  planted items; natural items are secondary.
- **Arms.** (P) producer-framed: the same model is told it made these changes
  and given the commit subjects and bodies as its own account, then asked
  whether the document still holds. (I) independent: a fresh session with
  Atlas's brief, the diff and the document only, required to cite a diff line
  for every verdict and allowed "cannot tell". (I2) independent on a second
  Claude model. No other vendor's agent is installed on the measuring
  machine, so cross-vendor independence stays unmeasured.
- **Measures.** Per arm: false-accept (outdated called accurate), coverage
  (accurate called accurate), abstention rate, and cost in tokens. The set,
  labels, briefs and raw answers are attached to the pull request.

The first-contact sentence stays until slices 1 and 2 ship; the positioning
brief of 2026-12-19 recommends then: "After your coding agent says it's done, a
second agent rechecks each feature on a Markdown map in your repository, and
leaves you only what you must decide."

### Slice 0 result (2026-12-19)

30 of 57 stale concepts (seed 20261219): 10 planted, 20 natural (lead judge: 3
outdated, 17 accurate; a second judge disagreed on 2, recorded). Claude only:
no other vendor's agent was installed.

| | P producer-framed (Opus) | I independent (Opus) | I2 independent (Sonnet) |
|---|---|---|---|
| Outdated called accurate, planted | 0/10 | 0/10 | 0/10 |
| Outdated called accurate, natural | 1/3 | 0/3 | 0/3 |
| Accurate called accurate | 16/17 | 13/17 | 15/17 |
| Cannot tell | 0/30 | 3/30 | 3/30 |
| Cost | $1.74 | $1.62 | $0.76 |

The first condition holds (independent arms 0 of 13 outdated accepted). The
second is not shown: every arm caught all planted sentences, which were too
plain, and the natural difference is one model-labelled item. P also lacked
the recheck rule and the cannot-tell exit, so framing and brief are
confounded. The independent arms traded coverage for abstention, which is the
intended direction. Next run: omissions rather than contradictions as planted
items, more natural outdated items, P given the same brief, and a second
vendor where one is installed. Total cost of the run: $10.99 over 154 calls.

## Acceptance for the direction

- Slice 0 reports false-accept for verifier and producer on the same labelled
  set, with slugs.
- No slice lets the producing agent write its own verifier's brief.
- No category 3 or 4 item proceeds by deadline or by autonomy.
- Every autonomous write names its class, verifier session and evidence.
- Each later slice names the decision it narrows or replaces.

## Risks

- **Correlated failure.** Same-family verifiers may share blind spots; no
  public measurement exists. Slice 0 compares models where available.
- **Classifier trust.** Simon Willison prefers sandboxes over
  non-deterministic classifiers ([2026](https://simonwillison.net/b/9394));
  for irreversible actions Atlas agrees: undo and category 3 first.
- **For you fatigue.** The new tab can become another approval queue. Its
  measure is wait time and override rate; a rising override-free pass rate on
  a category means it should move to the dial.
- **Losing understanding.** A person who never reads the map may stop
  understanding the system; comprehension debt makes that visible rather than
  hiding it.
- **Vendor-measured evidence.** Most autonomy figures above are vendors' own;
  Atlas's own measurements replace them as they arrive.

## Revisions

- 2026-12-19: first draft from the owner's approval of v13, three research
  briefs (human-only decisions, verifiability, visualization) and the
  positioning brief. The draft's five human categories became six: the
  yardstick category was added, irreversible actions were folded into "reach
  other people" after being made undoable where possible.
- 2026-12-19: slice 0's method written: the earlier judged set was never
  stored, so a new set with planted labels and a producer-framed arm.
- 2026-12-19: slice 0 result recorded (first condition holds, independence
  advantage not shown, next run's changes named). Foundations before autonomy
  added after the owner's talk summary and the timer audit; slices reordered so
  this repository's foundation and the garden precede the dial.
- 2026-12-19: the workarounds lens moves from slice 7 into slice 2: the owner
  chose its direction (A) and wants the foundation work visible as it happens.
