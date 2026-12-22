---
title: Agent model and effort routing
doc_type: runbook
status: current
area: harness
---

# Agent model and effort routing

Every agent that judges runs on Opus, and so does the `implementer`, except for
a small screen repair ([below](#a-small-screen-repair-runs-on-sonnet)); the
`opus` alias is Opus 5.6 from Claude Code 2.1.354. Two lookups run cheaper
because they decide nothing: Explore, with `model: sonnet` on the call, since a
built-in agent otherwise runs on the lead's model, and `citation-checker`
([why](../research/2026-12-19-how-to-build-a-research-agent.md)). A lookup that
needs judgment goes to a judging agent. No agent runs on Fable (owner,
2026-12-22). Each agent's name says what it does, and each has one role (owner, 2026-11-27).

An effort level is calibrated per model, so a level chosen on an older model is
a guess on the next one. Anthropic's
[Opus 5.6 guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6)
says to start at `medium` and compare levels on your own tasks;
[Claude Code's](https://code.claude.com/docs/en/model-config) gives `medium` to
work with a clear scope and `high` to work where verification matters or edge
cases are likely.

Compared here on 2026-12-22 on the planted-fault bars
([post](../experiments/2026-12-22-effort-levels-on-opus-5-6.md)): the
`code-reviewer` caught 6 of 6 with no false alarm at `xhigh` and at `high`, and
`high` cost about a quarter less, so it runs at `high`. The `implementer` left
no more planted faults at `medium` than at `high` and its build cost 18% less,
so it runs at `medium`. The other levels were set on earlier models and are not
measured on Opus 5.6.

The same guide says its prompt snippets are for applications that call the API
and are not needed in Claude Code, so none is copied into a brief or a rule.

| Task | Agent | Model · effort | Turn cap |
|---|---|---|---|
| decide, plan small changes, talk to the owner | lead session | the owner's choice · high from `.claude/settings.json` | none |
| build one slice from `/delegate`, deciding inside its owned files | `implementer` | Opus · medium | 300 |
| root cause of a reproduced failure or flake, then the fix | `bug-fixer` | Opus · xhigh | 250 |
| the product spec: person and moment, problem, patterns that already worked, options, first slice and its acceptance; and the design partner for a screen or flow change | `product-planner` | Opus · high | 250 |
| who a page or feature is for and what Atlas should be remembered for: segment, target, persona, journey stage, one-sentence message; never edits | `marketer` | Opus · high | 150 |
| split a decided change into slices: file ownership, cross-slice decisions, order, acceptance | `work-splitter` | Opus · high | 200 |
| the engineering design of a change: data structure and complexity at real input size, types, errors, crates, boundaries; settles a contested design by building and measuring the alternatives; never writes a slice's branch | `principal-engineer` | Opus · high | 200 |
| independent review of a diff or a routed decision: correctness, security, contracts; never edits | `code-reviewer` | Opus · high | 150 |
| what a tab, screen, action and state are called in en and ko, the screen's lead sentence and its place in the nav; works with the product-planner; never edits | `content-designer` | Opus · high | 120 |
| draws a screen whole from real data, led one question at a time, writes the scale sheet, keeps the screen-pattern layer, judges the build; mockups never committed; never edits product code | `product-designer` | Opus · high | 300 |
| one research question from public sources it is allowed to read, a ranked short answer and a draft for [`docs/research/`](../research/README.md); never edits | `web-researcher` | Opus · high | 150 |
| whether each cited page says what the claim says, before research is published or decides something; never edits | `citation-checker` | Sonnet · medium | 60 |
| a read-only audit or inventory of the repository, ranked findings; the policy brief that binds a change before its spec; never edits | `repo-inspector` | Opus · high | 150 |
| try to break a built change against its spec's criteria by driving the running build; verdict with what it tried; never edits the repository | `qa-tester` | Opus · high | 200 |
| walk the whole app as a person, on a hidden build, and list what annoys or misleads: returns, half-written text, Escape, false success; never edits the repository | `usability-inspector` | Opus · high | 300 |
| rank the next work for the owner's intent, each item cited and each value marked measured or guessed; the debrief's brief diffs; never edits | `product-manager` | Opus · high | 120 |
| the permanent record of finished work, called last: experiment posts in `docs/experiments/` with sourced metrics, and a feat pull request's change record; never judges or edits code, specs, decisions or existing posts | `tech-writer` | Opus · high | 120 |
| locate files or symbols | Explore | Sonnet (`model: sonnet` on the call) | none |

A slice whose mistake is costly (what is written to disk, a permission or
security path, concurrency) or whose design is still open runs at `high`: the
lead passes `effort: high` on the Agent call.

Which roles run together for each task class, and how they message each other:
[agent-team.md](agent-team.md).

The correction the owner picks after a design verdict goes to `implementer`.
Sealed-probe grading and five-second tests stay on `general-purpose`.

The Agent tool's `model` and `effort` arguments override an agent's own for
one call.

## A small screen repair runs on Sonnet

The lead passes `model: sonnet, effort: high` on the Agent call when the slice
owns only screen code, none of it a security surface, and the brief names the
cause and what must be true after. `pnpm brief:new` reads the owned files and
prints which of the two to use. Rust, what is written to disk, permissions,
concurrency, how long a chat panel lives, a review and a design stay on Opus.

- In 64 builds of four real repairs, Sonnet at `high` left about as many faults
  as Opus at `medium` for about half the money
  ([post](../experiments/2026-12-22-replay-of-four-real-fixes.md)). The faults
  were counted by a reviewer that later missed most real defects, so this shows
  the cost, not equal quality.
- Read the whole diff. Of the first three real slices, one went back for a
  serious mistake (it widened a signal another screen listens to), one for words
  that could name work that was not open, and one was right at once.
- `pnpm harness:tokens` prints both models' runs, their median price and how
  often the lead wrote again. If Sonnet needs more than one message for each
  slice, or its price with the repairs passes Opus's on work of the same size,
  go back to Opus.

## Token budget

Every turn re-reads the whole context, so cost is context size times turns.
Three settings bound it; `pnpm harness:tokens` measures them from the local
transcripts.

- `autoCompactWindow: 400000` in `.claude/settings.json`, the owner's choice
  over 200K for answer quality. Claude Code's own default is now 400K too; the
  setting still holds it for a resumed or scheduled session, which otherwise
  runs to 1M, and a subagent inherits it.
- `maxTurns` per agent (table above): above the p90 of the implementer,
  code-reviewer and product-planner runs measured on 2026-10-04, and below the
  runs that were missions outside the role. The web-researcher, qa-tester,
  product-manager, tech-writer and usability-inspector caps are first settings
  with no runs behind them. At the cap the agent stops with
  what it has: the lead starts a fresh agent from a handoff file, because a
  resumed one re-reads its whole context.
- A `tools:` allowlist on every agent. Without one an agent also loads the skill
  listing and every deferred tool, about 23K tokens per turn: implementers and
  bug-fixers started at about 50.5K tokens against a code-reviewer's 27.5K. A workflow
  is a file under `.agents/skills/<name>/workflow.md`, so no agent needs the
  Skill tool.

The four costliest bug-fixer runs that week (565 to 684 turns each) were
feature and redesign missions, not failures. Those go to `work-splitter`, then
`implementer` slices.

## Where the tokens go

Measured 2026-12-22 over 482 subagent runs since 2026-12-11, weighting cache
writes 1.25, cache reads 0.05 and output 5 (Opus 5.6 prices): `implementer` was
58% of the subagent cost and `code-reviewer` 10%. The lead took 33% of all
context tokens (`pnpm harness:tokens`). Nearly all of these runs were on Opus
5.5.

A one-hour cache for subagents (`subagentPromptCacheTtl`) would have cost 3.3%
more over the same runs, because few of their pauses pass five minutes, so the
five-minute default stays.

- Keep the lead small: delegate wide reads, filter command output to the lines
  needed (`grep`, `tail`, `jq`), never print whole workflows, logs or files,
  and start a new session for a new task instead of extending a long one.
- Use a typed agent with a tools allowlist (`repo-inspector` for read-only audits),
  not `general-purpose`, which carries every tool and skill into every turn.
- One agent per independent question; fold small lookups that read the same
  files into one brief, since each agent pays its start context every turn.
- `omitClaudeMd: true` starts the `web-researcher` and the `citation-checker`
  without this repository's instructions, which neither uses.
- Do not fork a large lead: a fork starts with the lead's whole context.

## Steps

1. The lead starts at `high` from the project's `.claude/settings.json`
   (`effortLevel`). A model cannot raise its own effort; the owner raises one
   session with `/effort` when a task warrants it.
2. Do not export `CLAUDE_CODE_EFFORT_LEVEL`. It outranks every agent's
   `effort:` line.
3. Delegate by agent type; the type sets the default effort. The Agent tool's
   `effort` argument changes it for one call (costly slices, above); in a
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
