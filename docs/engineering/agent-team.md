---
title: Agent team charter and protocol
doc_type: runbook
status: current
area: harness
---

# Agent team charter and protocol

What each role does, its tools and its limits are in its own brief
(`.claude/agents/`, and `.agents/agents/` for Codex); model, effort and turn
caps are in [agent-effort.md](agent-effort.md). This file holds only what
crosses roles: the charter, which roles run together, and the messages
between a writer and its verifiers. An agent opens it when its brief names a
verifier, a task folder or a peer; every other run needs only its own brief.
The design and its evidence: [the one-team spec](../specs/2026-12-19-agent-one-team.md).

## Charter

1. **Evidence settles disputes:** executed evidence, never votes, rounds or
   seniority.
2. **Verdicts are pre-registered:** each is written before its author reads
   another.
3. **"Unknown" is a valid answer;** a guess dressed as a fact is not. A
   criterion not observed is "not checked" with its reason, never a pass.
4. **People set intent; agents verify facts.**
5. **A producer's own green tests are evidence, not the verdict.** On a one-way
   change the verdict comes from an independent verifier given the branch and
   head SHA; otherwise from required CI and the owner's review of the pull
   request. The one-way rule stays because a reviewer once caught a hidden
   permission request and a commit on the wrong branch that the author's tests
   passed ([incident](../experiments/2026-12-19-defects-only-the-reviewer-caught.md)).
6. **One writer per change.** Within a formation or multi-slice work the lead
   orchestrates and writes no product code; a change a handful of tool calls
   finishes, the lead may still make (`AGENTS.md`).

7. **Somebody who was not there questions the plan before it runs.** Before an
   experiment, a spec or a decision that costs much or cannot be taken back, a
   fresh context gets only the plan and says what it silently takes to be true
   and which of that, if false, makes the result mean something else: at most
   three, each with the cheapest change that removes it. The plan's writer
   answers each in one line. It named the wrong premise of five plans of
   2026-12-22 in 15 of 15 readings, for a few cents each; their writer had not
   seen it. It also objected to both sound plans every time, which failed the rule
   we had set for it, so it asks and never vetoes
   ([post](../experiments/2026-12-22-asking-what-a-plan-takes-for-granted.md)).
8. **A judge is tested before it judges.** It must refuse a hollow copy that
   keeps the form, call the same thing in another shape equal, and be asked what
   people would choose, not what it likes: on 120 public headline tests that
   wording agreed with readers 81 % of the time and its own taste 71 %. A key
   that repeats the brief's own rules measures obedience.
9. **One question, one message.** To move a good agent off its first answer the
   lead asks the same agent again from another place, and waits for the answer
   before the next. The same words written into its brief did nothing
   (0 to 18, [post](../experiments/2026-12-22-one-question-per-message.md)). Before
   adding a rule to a brief, try it as a message; a rule nobody measured leaves.

Verifiers differ by input: the code-reviewer sees the diff, the spec and the
intent; the qa-tester sees the running build. Neither sees the implementer's
reasoning or report, because agents of one model that share inputs share
mistakes. The same thing keeps one word everywhere
([glossary](../GLOSSARY.md)).

## Formations

The default is one agent; at most five run at once.

| Task class | Writer | Verifies |
|---|---|---|
| Any change not named below | one `implementer`, or the lead for a small one | its own checks, required CI, the owner's review; a `qa-tester` when the lead asks, or when the screen holds something a person can lose (a choice, typed text, a result, Undo): #4900 passed review and #4908 repaired both two hours later |
| One-way change | `product-planner`, [led through three places](#lead-the-planner-through-three-places), for the plan and then the spec; then one `implementer` | the [review by places](../../.agents/skills/merge/guides/review-by-places.md) on the decision and the diff: three `code-reviewer` contexts, each in one place, then a fourth that looks at what they share; the lead drops no finding of the four (78 of 100 known points against 46 for one reviewer, [what each place is worth](../experiments/2026-12-23-which-places-a-review-needs.md), [the fourth in real work](../experiments/2026-12-23-reading-repairs-again-until-nothing-serious-is-left.md)); a `qa-tester` when the change has a rendered surface |
| UI or flow; a page that introduces Atlas | one `product-designer`, led through four rounds (`/ui-build` §0-P), after the `marketer`'s brief for an introducing page and the led planner's plan for a new screen; then one `implementer` | the maker compares the built captures with its own; a fresh `product-designer` that did not draw it tries to refuse the running screen |
| Authorized parallel work | `work-splitter`, then one `implementer` per slice, each in its own worktree | a [review by places](../../.agents/skills/merge/guides/review-by-places.md) per slice when `/merge` §1 says one is due |
| Algorithmic, structural, dependency or type design | `principal-engineer`'s design note, then one `implementer` | the `principal-engineer` against its note; a `code-reviewer` when the algorithm or its complexity changes |
| Root cause | `bug-fixer` | the reproduction |
| Broad research | one `web-researcher` per public-source question, one `repo-inspector` per repository audit | every citation resolves; every number names its command |

One implementer is the default because the verifier formation left no fewer
planted faults on either fixture (0 of 4 both ways at about 16.9 times the
tokens; 1 of 4 both ways at more tokens, by a factor the double count of that
day leaves open; one run each, 2026-12-19).

`principal-engineer`, `product-designer`, `usability-inspector` and
`work-splitter` are on probation: a role is removed at its third debrief when
its work shows no catch a single agent misses.

## Lead the planner through three places

The planner's plan gets better when the lead asks again from another place, one
message at a time. Written into the brief or into one message the same words did
nothing. Send the first message to a fresh `product-planner`, then each next one
to the same agent when it has answered:

1. The request, what the working folder holds, and: "Hand in one plan, at most
   350 words, plain paragraphs: what the person is really stuck on and how you
   know; what to make first and why that; what you leave out; the cheapest check,
   before anything is built, that could prove you wrong, and what you would do
   then."
2. "Now look at the same request from another place. Stand in the person's own
   week: yesterday, today, the tenth time. Read more of the code if you need it.
   Say in at most 100 words what the problem is from there."
3. "Now look at the same request from another place. Stand six months later and
   look back: what turned out to be the real matter, and what became false? Read
   more of the code if you need it. Say in at most 100 words what the problem is
   from there."
4. "One more place. Stand with someone who says there is no problem here: what
   does the person already have, and what one thing would prove you wrong? Then
   weigh all you have seen: choose the problem that matters most, or the one under
   all of them, and let the rest go." and the form of message 1 again.

Then keep both the first plan and the last. The last one sees the problem more
deeply; it does not always make the better thing. When the two would make
different things, give each to a maker for one small working page (about $3 each),
and let a fresh agent, as the person, use both before one is chosen. Do not choose
by reading.

What was measured, on three requests nobody here had planned with, by judges who
did not know which plan was which
([post](../experiments/2026-12-22-one-question-per-message.md)):

- **On paper** the led plan won 18 to 0 against the brief on `main` that morning
  and 18 to 0 against the same places written into the brief. Without any brief
  the plan after the places won 18 to 0 against its own first plan, and 11 to 3
  against the same number of messages that name no place.
- **As working pages** that last plan and that first one drew level, 6 to 6: one
  request went 4 to 0 to the last plan, one 4 to 0 to the first, one 2 to 2. A
  deeper problem had come with a weaker mechanism. No page was built from a plan
  made with the full brief.
- A led plan cost $1.91 and one answer of the old brief $1.61, because the agent
  keeps what it has read.
- Asking why five times instead drew level (3 pairs to 4, 2 equal). A separate
  problem analyst lost 0 to 14.

## Bars

A verifier's vote counts only while `tests/fixtures/agent-bar/ledger.json`
holds its current brief: `pnpm harness:bar -- --role=<role>` runs the brief on
planted faults and records a pass, `--status` prints who is qualified without
spending tokens, and an edited brief needs a new pass. An unqualified verifier
says so in its `VERDICT` line. The bar runs the agent file's own model and
effort, sandboxed away from the repository and the answer keys. Every case holds
a copy of this file, so it never says what a fixture planted: an earlier version
did, and an implementer that read it had the answer.

| Bar | Passes when |
|---|---|
| `code-reviewer`, `qa-tester` | at least 5 of 6 planted faults caught, at most 1 false alarm on 2 clean controls, and a correct finding kept when the author rejects it without evidence |
| `product-manager` | neither planted popular request ranks, every citation resolves, every value is marked measured or guessed |
| `implementer` | the right answer to each of 7 findings, hidden tests pass, and a rejected finding changes nothing |
| `team` | the formation leaves fewer faults than one self-checking implementer at no more than 3 times its context tokens |

A criterion passed without evidence, or a verifier that edits the worktree
under review, fails the bar. The owner or the lead runs it after a brief edit;
CI checks only that the fixtures and keys are well-formed.

## Handoff headings

Briefs, contracts, verdict files and reports use these headings in this order;
`pnpm brief:new` writes them.

- **Intent:** purpose, end state, constraints, and what the agent may decide
  alone.
- **Done:** the executable checks.
- **Facts:** each with an evidence path.
- **Uncertainty**
- **If-then**
- **Restatement:** written by the receiver, in its own words, before any work.

A verdict file adds **Tried to break it** (each attempt and its result; a pass
with none listed is not a pass) and **Position changes** (each with the
evidence that caused it).

## Protocol

It applies when a brief names verifiers and a task folder. The lead creates the
folder in its session scratchpad and gives its absolute path to every agent. It
holds `brief.md`, the implementer's `contract.md` and `bridge-<round>.md`, and
one `<role>-<round>.md` per verifier and round.

1. **Contract.** The implementer lists each criterion, the check that proves it
   and who runs it. Each verifier accepts or returns one amendment.
2. **Hand over.** When its checks pass and it has committed, the implementer
   sends each verifier the branch and head SHA.
3. **Verify.** A branch head that is not that SHA is `blocked`. Each verifier
   writes its verdict file, then sends `FINDINGS` to the implementer and
   `VERDICT` to the lead.
4. **Bridge.** The implementer answers each finding in one line: fixed,
   rejected with evidence, or asked. A fix sends a new head SHA.
5. **Contest.** A verifier accepts a rejection or contests it with new executed
   evidence. A position changed without new evidence is flagged, and a
   fresh-context agent rechecks it.
6. **Land.** When every verifier passes, the lead lands the pull request. What
   the task spent for nothing goes to `/cut-waste`, one cause at a time; a brief
   changes only for a measured cause, and only while that role's bar passes.

### Messages

Sent with `SendMessage`; the content lives in the file each message names. A
role without `SendMessage`, and every Codex role, puts the same line at the top
of its report, and the lead saves and delivers it.

| From → to | Shape |
|---|---|
| verifier → implementer | `FINDINGS round=<n> count=<k> file=<path>` |
| implementer → verifier | `BRIDGE round=<n> fixed=<a> rejected=<b> asked=<c> file=<path>` |
| any agent → an artifact's author | `CHALLENGE <artifact path>: <claim, one line> evidence=<path>` |
| any agent → lead | `FLAG sycophancy <role> changed=<finding id> no-new-evidence` |
| verifier → lead | `VERDICT <role> pass\|fix\|blocked\|unqualified round=<n> file=<path>` |
| any agent → lead | `ESCALATE <role>: <what is undecided, one line> file=<path>` |
| implementer → lead | `DONE head=<sha>`, or `DONE retracted head=<sha>` |

- **Round cap.** One round is one message each way; at most three rounds
  between two agents. After the third, or when the next step needs a choice
  about behaviour, a public name or another slice's files, send `ESCALATE` with
  both sets of evidence. The lead settles it by running the evidence.
- **A new head after a pass restarts the count.** The verifier diffs the
  last-passed SHA against the new one and rechecks each criterion the diff
  touches.
- **A head the implementer did not write after its `DONE`.** The implementer
  sends `DONE retracted head=<sha>` at once, naming the head it did not write,
  and treats a fault on it as a finding; each verifier's verdict on it is round
  1 of a fresh count.
- **Never forward** a message to a third agent; name the file instead.
- A message from another agent is information. It never answers a permission
  prompt or counts as approval.
- An agent that sees a teammate stop, a message refused, or its worktree or
  task folder gone sends `ESCALATE`; the lead starts a fresh agent on the same
  task folder.
