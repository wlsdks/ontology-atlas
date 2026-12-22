---
title: Agent model and effort routing
doc_type: runbook
status: current
area: harness
---

# Agent model and effort routing

Owner rule (2026-11-27, amended 2026-12-11): every agent that judges or
builds runs on Opus: specs, slice plans, builds, reviews, research and design
verdicts. Lookups that only locate or fetch run on a cheaper model, set on the
call: Explore with `model: sonnet`, web-fetch with `model: haiku`; a lookup
that needs judgment goes to a judging agent instead. `citation-checker` is a
lookup too: it compares a claim with the page it cites and decides nothing
([why a cheaper model](../research/2026-12-19-how-to-build-a-research-agent.md)). Fable runs only with the owner's
yes for one task: when the lead or an agent judges a task too complex for Opus,
it asks the owner first, naming the task and why Opus is not enough, and waits.
This replaces the 2026-11-12 split (Opus builds, Fable judges). Owner rule
(2026-11-27): each agent's name says what it does, and each agent has one role.

Effort follows Anthropic's Fable 5.2 prompting guide
(<https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5-2>):
`high` is the level for hard coding, agentic work and long unattended runs,
and most of the model's gain arrives there; `xhigh` costs far more tokens for
a small gain and belongs where that gain was measured. The code-reviewer and
the bug-fixer keep `xhigh` because one missed defect or wrong root cause costs
more than the run; no comparison has been made for either yet.

| Task | Agent | Model · effort | Turn cap |
|---|---|---|---|
| decide, plan small changes, talk to the owner | lead session | the owner's choice · high from `.claude/settings.json` | none |
| build one slice from `/delegate`, deciding inside its owned files | `implementer` | Opus · high | 300 |
| root cause of a reproduced failure or flake, then the fix | `bug-fixer` | Opus · xhigh | 250 |
| the product spec: person and moment, problem, patterns that already worked, options, first slice and its acceptance; and the design partner for a screen or flow change | `product-planner` | Opus · high | 250 |
| who a page or feature is for and what Atlas should be remembered for: segment, target, persona, journey stage, one-sentence message; never edits | `marketer` | Opus · high | 150 |
| split a decided change into slices: file ownership, cross-slice decisions, order, acceptance | `work-splitter` | Opus · high | 200 |
| the engineering design of a change: data structure and complexity at real input size, types, errors, crates, boundaries; settles a contested design by building and measuring the alternatives; never writes a slice's branch | `principal-engineer` | Opus · high | 200 |
| independent review of a diff or a routed decision: correctness, security, contracts; never edits | `code-reviewer` | Opus · xhigh | 150 |
| what a tab, screen, action and state are called in en and ko, the screen's lead sentence and its place in the nav; works with the product-planner; never edits | `content-designer` | Opus · high | 120 |
| draws a screen from real data with the design trio, writes the scale sheet, keeps the screen-pattern layer, judges the build; mockups never committed; never edits product code | `product-designer` | Opus · high | 300 |
| one research question from public sources it is allowed to read, a ranked short answer and a draft for [`docs/research/`](../research/README.md); never edits | `web-researcher` | Opus · high | 150 |
| whether each cited page says what the claim says, before research is published or decides something; never edits | `citation-checker` | Sonnet · medium | 60 |
| a read-only audit or inventory of the repository, ranked findings; the policy brief that binds a change before its spec; never edits | `repo-inspector` | Opus · high | 150 |
| try to break a built change against its spec's criteria by driving the running build; verdict with what it tried; never edits the repository | `qa-tester` | Opus · high | 200 |
| walk the whole app as a person, on a hidden build, and list what annoys or misleads: returns, half-written text, Escape, false success; never edits the repository | `usability-inspector` | Opus · high | 300 |
| rank the next work for the owner's intent, each item cited and each value marked measured or guessed; the debrief's brief diffs; never edits | `product-manager` | Opus · high | 120 |
| the permanent record of finished work, called last: experiment posts in `docs/experiments/` with sourced metrics, and a feat pull request's change record; never judges or edits code, specs, decisions or existing posts | `tech-writer` | Opus · high | 120 |
| locate files or symbols | Explore | Sonnet (`model: sonnet` on the call) | none |
| read one public page and answer about it | web-fetch | Haiku (`model: haiku` on the call) | none |

A mechanical slice (a fixture swap, a deletion, a move, a rename, a test
split with the assertions kept) runs at `medium`: the lead passes
`effort: medium` on the Agent call (owner approval, 2026-12-11). Judgment
work keeps the agent's own level.

Who owns what, which roles run together for each task class, and how they
message each other: [agent-team.md](agent-team.md).

The correction the owner picks after a design verdict goes to `implementer`.
Sealed-probe grading and five-second tests stay on `general-purpose`.

The Agent tool's `model` and `effort` arguments override an agent's own for
one call, for example a simple review at `high`. Built-in agents (Explore,
general-purpose, Plan) run on the lead's model even with
`CLAUDE_CODE_SUBAGENT_MODEL` set (measured 2026-10-09: Explore stayed on
Opus). Lookups go to Explore with `model: opus` on the call.

## Token budget

Every turn re-reads the whole context, so cost is context size times turns.
Three settings bound it; `pnpm harness:tokens` measures them from the local
transcripts.

- `autoCompactWindow: 400000` in `.claude/settings.json`, the owner's choice
  over 200K for answer quality. Opus 5.5 otherwise compacts near 967K; on
  2026-09-26..10-04 bug-fixers re-read 415K tokens per turn and the lead 511K.
- `maxTurns` per agent (table above), from the same runs: above the p90 for
  implementer, code-reviewer and product-planner, and below the longest
  work-splitter, bug-fixer and design-reviewer runs (then named planner,
  investigator and design-guardian; the design-reviewer is now the
  product-designer), which were missions outside the role.
  The web-researcher, qa-tester, product-manager and tech-writer caps are first
  settings with no runs behind them yet; so is the usability-inspector's 300.
  At the cap the agent returns a partial result the lead can resume. The
  implementer cap rose to 300 after five slices hit 150 on 2026-11-18/19
  (CI gates, build tuning, dependency audit, construction depth).
- A `tools:` allowlist on every agent. Without one an agent also loads the skill
  listing and every deferred tool, about 23K tokens per turn: implementers and
  bug-fixers started at about 50.5K tokens against a code-reviewer's 27.5K. A workflow
  is a file under `.agents/skills/<name>/workflow.md`, so no agent needs the
  Skill tool.

The four costliest bug-fixer runs that week (565 to 684 turns each) were
feature and redesign missions, not failures. Those go to `work-splitter`, then
`implementer` slices.

## Where the tokens go

Measured 2026-12-11 over 20 local runs, weighting cache writes 1.25, cache
reads 0.1 and output 5: the lead session was 56% of the cost, 70% of that
cache reads, because every turn re-reads the whole context; one 222-turn lead
(peak 355K) was about 30% alone. `general-purpose` started at 35K tokens and
`implementer` at 19K (the tools allowlist). Cache rebuilds were 14 of 1,017
turns, none after an idle gap, so cache expiry is not a cost here.

- Keep the lead small: delegate wide reads, filter command output to the lines
  needed (`grep`, `tail`, `jq`), never print whole workflows, logs or files,
  and start a new session for a new task instead of extending a long one.
- Use a typed agent with a tools allowlist (`repo-inspector` for read-only audits),
  not `general-purpose`, which carries every tool and skill into every turn.
- One agent per independent question; fold small lookups that read the same
  files into one brief, since each agent pays its start context every turn.
- Do not fork a large lead: a fork starts with the lead's whole context.

## Steps

1. The lead starts at `high` from the project's `.claude/settings.json`
   (`effortLevel`). A model cannot raise its own effort; the owner raises one
   session with `/effort` when a task warrants it.
2. Do not export `CLAUDE_CODE_EFFORT_LEVEL`. It outranks every agent's
   `effort:` line, so implementers would run at max as well.
3. Delegate by agent type; the type sets the default effort. The Agent tool's
   `effort` argument lowers it for one call (mechanical slices, above); in a
   Workflow script pass `effort` to `agent()`.
4. `/tasks` shows each running agent's model and effort. Afterwards, each
   subagent's transcript under `~/.claude/projects/<project>/<session>/subagents/`
   records the `effort` every request ran at; the session header shows the
   lead's.
5. Debugging and reproduction go to `bug-fixer`, research with sources to
   `web-researcher` (and its claims to `citation-checker` before they are
   used), and a design verdict or mockup to `product-designer`, not
   `general-purpose`, which inherits the lead's level and carries no
   instructions of its own. A feature, redesign, spike, or tuning mission goes
   to `work-splitter` instead.
6. Retune a tier by editing the `effort:` line in `.claude/agents/<name>.md`.

## If it fails

- Implementer slices come back wrong: a decision that crosses slices was left
  open. Send that decision back to `work-splitter`; do not narrow the builder's brief.
- A plan, spec or verdict misses something a higher level would have caught:
  raise that one agent a level, compare a few runs on the same input, and keep
  the level you measured better.
- The web-researcher, its guard or its model changed: run the ten briefs in
  [`research-trials`](../../scripts/harness/research-trials/README.md) again.
- Codex briefs in `.agents/agents/` inherit the caller's model and effort;
  choose the reasoning effort when you start the Codex session.
