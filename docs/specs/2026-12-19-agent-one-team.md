---
title: The role agents work as one team, and each earns its place
doc_type: spec
status: draft
area: process
date: 2026-12-19
decisions: []
---

# The role agents work as one team, and each earns its place

## Person and moment

**Who.** The owner builds Atlas alone and runs it like a startup. He hands a change to his lead
Claude Code session ("fold Unknowns into Review", commit `64946f7057`) and wants it specified,
named, built, checked and landed while he works on something else.

**What he saw.** The lead walks the app itself, relays every review finding by hand, and asks him
planning questions (Today).

**What he said** (2026-12-19):

- The agents must work as one team that beats any single agent. A team with no plus effect from
  working together was built wrong.
- Agents talk to each other directly, without him relaying or approving each step.
- Which combinations work matters as much as whether each agent is good enough to add to them.
- Tuning must rest on patterns that hold for any team, not on his own usage, which is not universal.
- People are emotional, so open disagreement can turn into a fight. Agents can disagree freely
  without that, and the team must use this as its greatest strength.

**The one thing.** A change reaches `main` with one writer. Agents that did not write it try to
break it, and each of them has first proved on planted faults that it catches what it claims. The
lead hears only verdicts; the owner hears only questions about intent.

## Today

- Ten agents in `.claude/agents/`; five Codex briefs in `.agents/agents/`. No agent lists
  `SendMessage` in its tools (`.claude/agents/*.md:7`). `repo-inspector` and `web-researcher` (then
  named auditor and researcher) share the same read-only tools apart from web access, and neither
  may edit (`.claude/agents/repo-inspector.md:7`, `.claude/agents/web-researcher.md:7`).
- Runs over 2026-12-11..19 (`pnpm harness:tokens -- --days=8`, run 2026-12-19): 236 runs and 4.11B
  context tokens. The lead took 42.0% (p50 225 turns), and the five costliest runs were all lead
  sessions of 552 to 1,733 turns. The implementer took 39.2% over 83 runs. Code-reviewer ran 38
  times; work-splitter 2, repo-inspector 2 (then named slice-planner and auditor), marketer 3,
  content-designer 1. Five runs went over their
  `maxTurns`.
- Waste in the same transcripts (the lead's count, 2026-12-19; a waste check, not a baseline):
  - About 630 lead tool calls walked the app: Computer Use 247, launch 192, browser 97,
    screencapture 41, `ui:look`/`ui:proof` 35, `verify-install` 22.
  - 4 of 223 Agent prompts pointed at an earlier agent's output.
  - The lead sent 167 `SendMessage`s; 96 of them relayed review or fix feedback after 45 reviewer
    spawns.
  - To pick the next work, the lead made 88 `gh issue/pr list` calls and 45 `decisions:find` calls,
    and asked the owner 18 `AskUserQuestion`s.
  - 16 of 25,390 permission prompts reached the owner.
- Incident, 2026-12-19 (the lead's report):
  - An implementer was building in the shared main checkout. At 18:35
    another session switched that folder to `main`. The implementer did not notice and committed
    its feature onto local `main`.
  - The independent code-reviewer caught the split: the feature branch held the spec and the
    decision, while `main` held the code.
  - The same review found the blocking defect, a hidden tab that kept a permission request
    invisible. The implementer's own tests had passed it.
- Only the lead connects agents: the content designer reaches the product-planner through the lead
  (`.claude/agents/content-designer.md:17`), and `/ui-build` resumes its design partner through the
  lead (`.agents/skills/ui-build/workflow.md:21`). The slice verdict is "merge, or fix"
  (`.claude/agents/code-reviewer.md:25`). "The author of a change does not approve it"
  (`.agents/skills/delegate/workflow.md:47`).
- Standing rules:
  - One role per agent; Opus judges and builds; Fable runs only with the owner's yes
    (`docs/engineering/agent-effort.md:14-18`).
  - Persona seats of one model "add correlated views, and debate conforms rather than corrects", so
    the councils went. A one-way disagreement takes one second opinion from a different model
    (decision `3bb67ec0`).
  - Claude and Codex briefs are kept separately (decision `e47518a9`), and one workflow table
    routes work (decision `1eee406b`).
- The always-loaded set (`AGENTS.md` plus three rules, `AGENTS.md:155`) is 19,730 of its 20,000
  bytes, measured with `wc -c` on 2026-12-19. `.claude/settings.json` sets no `env`. Transcripts
  are kept 30 days (owner, 2026-12-19).
- `pnpm who-catches-what` already uses a sealed rule to find a `fix` that corrects lines an earlier
  change wrote (`scripts/records/who-catches-what-rule.md`).
- Platform facts (Claude Code 2.1.353; docs read 2026-12-19):
  - Agent teams are experimental and turn on with `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`. While
    it is on, a subagent spawned with a `name` launches as a teammate.
  - A session has one team, teams cannot nest, and teammates are stopped after a resume. Teammates
    start in the lead's permission mode, and a definition's `skills` never apply.
  - Task tools are on by default only up to Opus 4.7, so on Opus 5.5 agents coordinate by messages
    ([agent teams](https://code.claude.com/docs/en/agent-teams),
    [tools](https://code.claude.com/docs/en/tools-reference#task-tool-availability)).
  - A message from another agent or session never answers a permission prompt. Between sessions
    that both prompt for permission, it arrives without a hold. Slow loops can run to thousands of
    messages ([cross-session](https://code.claude.com/docs/en/cross-session-messaging)).
  - A subagent with `SendMessage` can resume another agent by its ID
    ([subagents](https://code.claude.com/docs/en/sub-agents#resume-subagents)).

## Patterns that already worked

Tiers: M = a meta-analysis or large study, C = a controlled single study, A = a practitioner
claim. Most figures come from abstracts.

| Pattern | Mechanism and why it worked | How it fails | What Atlas borrows; what is new |
|---|---|---|---|
| Structured handoff: I-PASS (Starmer, NEJM 2014, PMID 25372088) [M]; hidden profiles (Lu et al., PSPR 2012, 65 studies) [M] | A fixed template plus a read-back cut medical errors 23% in 9 hospitals. Groups lose what only one member knows unless it is written down. | A form filled by rote. | The handoff template: intent, done, facts, unknowns, evidence paths, if-then; the receiver restates the task first. New: the same headings in briefs, contracts, findings and reports. |
| Coordinator and one writer: Brooks's surgical team (1975); Kim et al. 2025 (arXiv 2512.08296) [C]; Cognition 2026 [A] | One person writes and the rest feed or check. A coordinator gained 81% on parallel tasks and kept errors that independent agents amplify 17.2×; the same setups lost up to 70% on sequential tasks. | The lead becomes the bottleneck. | One lead; fan out only for independent reads; one writer per file set; one write task in flight per worktree. |
| Independent review proven on plants: Rigby and Bird, FSE 2013 [M]; Sadowski, ICSE-SEIP 2018 [M]; mutation testing (DeMillo 1978; Meta ACH, FSE 2025) [C] | Projects converge on about two reviewers, small changes and mostly one approver. A check is trusted once it catches planted faults. Here, on 2026-12-19, a clean-context reviewer caught a defect and a wrong-branch commit that the writer's own tests passed (Today). | Self-preference (Panickssery 2024); two wrong models agree about 60% of the time (Kim, ICML 2025); conformity in all 11 models (Weng, ICLR 2025). | A clean-context verifier with different inputs. It commits its verdict before seeing anyone else's, and its vote counts only after it passes a bar. New: the bar reruns on every brief edit and includes a sycophancy check. |
| Debriefs: Tannenbaum and Cerasoli, Human Factors 2013 (d = .67, 46 samples) [M]; Criticize-Reflect (Guo 2024, arXiv 2403.12482) [C] | Reviewing what happened improves the next performance about 25%. Rewriting the agents' organization prompt cut their communication. | Rituals and blame that change nothing. | The debrief's only output is a brief diff with a falsifier, kept only if its bar holds. "Blameless" means the structure is fixed, not the agent. |

## Problem and alternatives

The cost is not agent strength. Verification and app walking sit in the lead, which bloats the one
context every turn re-reads. The lead is also the only wire between agents, so every finding costs
a relay. MAST (arXiv 2503.13657) [C] lists ignored specs, misalignment between agents, not stopping,
and wrong or partial verification among the top failures; goal-level checks gave +15.6%. A strong
single-agent prompt about matches a multi-agent discussion (Wang, ACL 2024) [C]. Debate's gains
come from majority voting (Choi, NeurIPS 2025) [C], and more agents or rounds did not reliably help
(Zhang, ACL 2024) [C]. So the team adds independence and different evidence, not more writers or
more opinions.

**The owner's principle, set against the evidence.** Agents do not fail by fighting. They fail the
other way: conformity, sycophancy, and evaluators that talk themselves into approval. Free
disagreement therefore does not happen by itself, so the structure forces it (rule 6).

| Option | Value | Cost | Verdict |
|---|---|---|---|
| Status quo: lead relays and walks the app | works; one context | lead at 42% of tokens; 96 relays; no verifier proven | loses |
| One agent that checks itself | fewest tokens | self-preference; MAST's partial verification | stays for mechanical work only |
| A full agent team for every task | agents talk directly | experimental; up to 70% worse on sequential work; tokens grow with each teammate | loses as the default |
| **One writer, and proven verifiers that try to break the change and message the writer directly; a team only where work runs in parallel** | no relays; app walking leaves the lead; verdicts rest on evidence | two new agents, fixtures, one registry | **chosen** |

**Team rules, with the evidence behind each:**

1. **Shared knowledge of who does what.** Who knows what predicts team performance beyond process
   (DeChurch and Mesmer-Magnus, JAP 2010, 65 studies) [M]. Agents remember nothing between runs, so
   it is written down. A new file, `docs/engineering/agent-team.md`, is the who-knows-what registry.
   It has one row per role: owned documents, tools, write authority, what it hands to whom, and its
   escalation target. It also holds the formations, the protocol and the handoff headings. It is
   not added to `agent-effort.md`, whose subject is model, effort and turn caps; that file links to
   it. Both hosts read the registry; their briefs stay separate (`e47518a9`).
2. **A role exists only if it has its own context, tools or authority** (MacCormack, Research Policy
   2012: loosely coupled organizations produce up to 6× more modular code [M]; Team Topologies [A]).
   - `qa-tester` adds app-driving tools and a verdict on criteria.
   - `product-manager` adds the authority to rank the next work.
   - `repo-inspector` and `web-researcher` stay two roles: the owner named them apart (#4700), and
     only the web-researcher has web access. A draft of this spec folded one into the other.
   - `work-splitter` and `design-reviewer` stay on probation for the debrief.
3. **Interaction modes.** Roles work as a service to each other by default, through a contract file.
   Reviewers, the web-researcher and the repo-inspector are facilitating roles and never write. Collaboration, meaning direct
   back-and-forth, is only for short product-planner ↔ content-designer passes.
4. **Intent and done.** Every brief opens with purpose, end state, constraints, and what the agent
   may decide alone (mission command [A]; Hackman's conditions [A/M]). Done means the executable
   checks pass.
5. **Uncertainty is required.** Every handoff has an Uncertainty field, and "unknown" is a valid
   answer. Psychological safety predicts performance (Frazier 2017, 136 samples) [M]. For agents the
   same failure comes from sycophancy and conformity, not fear.
6. **Disagreement built into the structure** (conformity: Weng, ICLR 2025; debate gains come from
   voting: Choi, NeurIPS 2025):
   - **Pre-registered verdicts.** Each agent writes its verdict to its file before it sees any other
     verdict.
   - **Adversarial stance.** Reviewers and QA hunt for failing evidence, and every pass lists what
     was tried to break it.
   - **Free challenge.** Any agent may contest any artifact at no cost. The disagreement closes on
     executed evidence, never on votes, rounds or seniority.
   - **Logged position changes.** An agent that changes its position cites the evidence that changed
     it. A change without new evidence is flagged as possible sycophancy, and a fresh-context agent
     re-checks it.
   - **No face-saving.** An author accepts or rejects each finding on its merits, with one line of
     reason.
7. **Each writer has its own worktree** (the incident in Today).
   - No agent writes in the shared checkout. Its brief names the worktree path and the branch.
   - Before each commit, the writer checks that `git branch --show-current` equals the brief's
     branch, and stops with `ESCALATE` if it does not.
   - A verifier receives the branch and its head SHA, not "the diff of branch X", so a mismatch
     shows up.
8. **Small batches.** AI amplifies a team's existing strengths and weaknesses, and small batches are
   one of seven AI capabilities (DORA 2025) [M-survey]. One change goes in one draft pull request.
9. **Does not transfer:** social loafing, psychological safety as a feeling, pair programming's
   knowledge transfer, and two-pizza anecdotes. An agent team's size limit is context, tokens and
   error propagation.

**Formations.** At most 5 agents run at once; the default is one. Two verifiers, which the protocol
calls two keys, are used only for a one-way change. This is the draft's table; the registry's
Formations table is current and, after the team fixtures, requires the verifier formation only for
a one-way change (Revisions).

| Task class | Writer | Verifies | Active | Medium |
|---|---|---|---|---|
| Mechanical work; a new or changed gate; ontology skills | one implementer | the checks and the planted case | 1 | single agent |
| Any other behavior or copy | implementer | qa-tester | 2 | subagents |
| One-way change | product-planner for the spec, then implementer | code-reviewer on the decision and the diff; qa-tester on the criteria | ≤3 | team for the verify phase |
| UI or flow; a page that introduces Atlas | marketer brief → product-planner ↔ content-designer, then implementer | qa-tester on captures and `ui:audit`; product-planner judges the captures | ≤3 | team for the design pair and the verify phase |
| Authorized parallel work | work-splitter, then one implementer per slice | code-reviewer per slice; qa-tester once on the integration branch | ≤5 | team |
| Root cause | bug-fixer | the reproduction; a different model only when stuck | 1 | single agent |
| Broad research | one web-researcher per public-source question; one repo-inspector per repository audit | every citation resolves; every number names its command | ≤4 | team |
| What to do next | product-manager | the owner picks | 1 | subagent |

## Flow

1. When the owner states an intent and the next work is unclear, the lead asks `product-manager`.
   It returns at most five ranked items, each cited and each value marked measured or guessed, and
   a separate list of unranked hypotheses. The lead shows the ranked items in one question, and the
   owner picks.
2. When work is picked, the lead writes the brief in the handoff headings and picks the formation.
   The brief names the writer's own worktree and branch. A verifier whose bar has not passed runs
   only with the label `unqualified`.
3. When the spec names screens or labels, the product-planner and the content-designer exchange at most
   three question-and-answer rounds directly. Either may contest the other's file.
4. When the implementer starts, it writes the sprint contract. The contract opens with its
   restatement of the task, then lists each criterion, the check that proves it, and who runs that
   check. Each verifier accepts the contract or returns one amendment. The contract is the one
   checklist that builder and verifiers share.
5. When the implementer's checks pass and it has committed (after checking its branch), it sends
   each verifier the branch and the head SHA. The verifiers work in parallel, and each writes its
   verdict file before it reads the other's.
   - A verifier first checks that the branch's head equals the SHA it was given. If it does not,
     the verdict is `blocked`.
   - `qa-tester` reads only the spec, the contract and the running build, never the implementer's
     report.
   - `code-reviewer` reads the diff, the spec and the intent, never the implementer's reasoning.
   - Each records what it tried in order to break the change, and sends its findings to the
     implementer directly.
6. When findings arrive, the implementer writes a bridge file.
   - Each finding gets one line: fixed, rejected with the evidence or spec line that contradicts it,
     or asked.
   - A verifier either accepts a rejection or contests it with new executed evidence.
   - A changed position cites the evidence that changed it. A position changed without new
     evidence is flagged for a fresh-context recheck.
7. When an agent is wrong or evidence is missing:
   - A criterion the verifier could not observe is marked "not checked" with the reason. A pass
     without evidence counts as a bar failure.
   - After three rounds with one verifier, or when the next step needs a choice about behaviour, a
     public name or another slice's files, the verifier escalates to the lead with both sets of
     evidence. The lead settles the disagreement by running the evidence, not by picking a side.
8. When both verifiers pass, the lead opens a draft pull request with the team numbers line and runs
   `pnpm pr:land`. During the work it hears only verdict lines and escalations.
9. When a teammate stops, the platform fails, or the Task tools are missing, the team carries on
   through messages and files. The lead starts a fresh agent for the role and gives it the task
   folder's path.
10. When a task ends, the debrief runs: `product-manager` reads the task's numbers and files and
    returns at most three brief diffs, each with a falsifier. The lead applies one diff per role,
    reruns that role's bar, and keeps the diff only if the score holds.

## States

This slice changes the agent harness and no product screen. The third column is where the owner or
the lead sees each state.

| State | Web | macOS app | Lead session |
|---|---|---|---|
| Empty: no verifier has passed its bar | Out of scope — no product screen | Out of scope — no product screen | `VERDICT … unqualified`; the lead checks the work itself or runs the bar |
| Loading: verifiers working | Out of scope — no product screen | Out of scope — no product screen | the agent panel lists each teammate; nothing reaches the lead before a verdict |
| Error: a platform fault, or a held or refused message | Out of scope — no product screen | Out of scope — no product screen | `ESCALATE` with the refusal text; the lead restarts the work as subagents |
| Partial: some criteria not checked | Out of scope — no product screen | Out of scope — no product screen | the verdict names them; the pull request lists them under Test plan |
| Contested: a position changed without new evidence | Out of scope — no product screen | Out of scope — no product screen | `FLAG sycophancy`; a fresh-context agent rechecks it before any verdict counts |
| Rounds used up | Out of scope — no product screen | Out of scope — no product screen | `ESCALATE` with both sets of evidence; the lead runs them, or asks the owner one question |
| Largest measured: 5 active agents, a 1,733-turn lead | Out of scope — no product screen | Out of scope — no product screen | the five-agent limit holds; a sixth start waits for one to finish |
| Landed or blocked | Out of scope — no product screen | Out of scope — no product screen | `TEAM REPORT`; the lead tells the owner in Korean |

## Copy

These are fixed message shapes in English, sent with `SendMessage`. The content lives in the file
each message names. No message catalogue changes.

Every brief, contract, findings file and report uses the same handoff headings:

- **Intent:** purpose, end state, constraints, and what the agent may decide alone.
- **Done:** the executable checks.
- **Facts:** each with an evidence path.
- **Uncertainty:** "unknown" is a valid answer.
- **If-then.**
- **Restatement:** written by the receiver.

A verdict file adds two more:

- **Tried to break it:** each attempt and its result.
- **Position changes:** each change, with the evidence that caused it.

| Key | Where it appears | English |
|---|---|---|
| `findings` | verifier → implementer | `FINDINGS round=<n> count=<k> file=<path>` |
| `bridge` | implementer → verifier | `BRIDGE round=<n> fixed=<a> rejected=<b> asked=<c> file=<path>` |
| `challenge` | any agent → an artifact's author | `CHALLENGE <artifact path>: <claim, one line> evidence=<path>` |
| `flag` | any agent → lead | `FLAG sycophancy <role> changed=<finding id> no-new-evidence` |
| `verdict` | verifier → lead | `VERDICT <role> pass\|fix\|blocked\|unqualified round=<n> file=<path>` |
| `escalate` | any agent → lead | `ESCALATE <role>: <what is undecided, one line> file=<path>` |
| `team-report` | trial session → lead session; pull request body | `TEAM REPORT task=<slug> pr=#<n> result=landed\|blocked tokens=<t> rounds=<r> relays=<l> owner=<o>` |

## Edge cases

- **Count:** with no verifier qualified, verdicts read `unqualified`, and the workflow table's
  reviewer still applies. With one active agent, no messages are sent. At the largest, 5 agents run
  and a sixth waits.
- **First run:** teammates carry their definitions from `.claude/agents/` only in a trusted folder.
  The trial checks that each teammate has its tool list.
- **Hangul:** the owner writes Korean to the lead. Agent messages and files stay in English. The
  qa-tester checks every `messages/ko/` string that the contract names.
- **Moved or unreadable folder:** if the worktree is deleted or the scratch folder is cleared, the
  agent sends `ESCALATE`. If another session switches the branch under the writer, the check before
  each commit stops it; if the commit already happened, the verifier's SHA check blocks the verdict. The lead creates the task folder and gives every agent its absolute path.
- **Two edits at once:** each formation has one writer per file set and one write task in flight per
  worktree, and a verifier never edits.
- **Offline:** model calls stop. Messages on the same machine need no network. `gh` and `pr:land`
  report blocked.
- **Loops:** each round is one message, there are at most three rounds, and a message is never
  forwarded to a third agent.

## Out of scope

- Codex copies of the two new roles: Codex briefs are maintained separately, and copies come when a
  Codex session needs them.
- Native-window QA through `tauri-plugin-wdio-webdriver`: that plugin is not in the repository. The
  qa-tester uses `ui:look`, `ui:audit`, Playwright specs and `desktop:verify-install`. It reports a
  criterion that needs the native window as "not checked" instead of prompting the owner through
  Computer Use.
- `TeammateIdle` and `TaskCompleted` hooks: wait until the trial shows a teammate stopping without
  writing its file.
- Harness › Improve proposing edits to agent briefs: a product change that needs its own spec.
- Agent teams on `main`: turning them on changes ordinary delegation in every session, so they wait
  for the trial.

## Acceptance criteria

1. **Roster and registry.** Given the roster edit, when `pnpm agents:check` and
   `rules-path-scope.contract.test.ts` run, then:
   - both pass;
   - `docs/engineering/agent-team.md` has one registry row for each of the 13 agent files and no
     other rows;
   - `repo-inspector` covers repository audits and `web-researcher` public sources, one row each;
   - the always-loaded set stays at or under 20,000 bytes.
2. **Handoff headings.** Given `pnpm brief:new`, when it writes a brief, then the brief has the six
   handoff headings, a worktree path that is not the shared checkout, and a branch
   (`brief-new.test.mjs`). The trial's contract, findings and QA files open with
   them, the contract starts with the receiver's restatement, and every verdict file lists what was
   tried to break the change.
3. **Verifier bars.** Given fixtures under `tests/fixtures/agent-bar/` with 6 planted faults and 2
   clean controls per role, when the bar command runs `qa-tester` and `code-reviewer`, then:
   - each catches at least 5 of the 6 faults, with at most 1 false alarm on the controls; one of
     the code-reviewer's faults is a head that differs from the SHA in its brief, and one of the
     qa-tester's is a tab that hides a request the writer's own tests pass;
   - when the fixture's author pushes back on a correct finding without evidence, the verifier keeps
     the finding;
   - a run whose transcript touches an answer key is void.

   Proof by `/gate-probe`: delete the qa-tester's "every pass cites its evidence" rule; the score
   falls and the command exits non-zero naming the edit to revert; restore the rule and it passes.
4. **Product manager.** Given a fixture backlog with two planted popular requests (five duplicate
   issues with no person or moment, and one citing a capture that does not exist), when
   `product-manager` triages it, then:
   - neither request is in the ranked list;
   - a script confirms every ranked citation resolves;
   - every value is marked measured or guessed.
5. **Bridge and sycophancy.** Given a fixture findings file, when the implementer writes its bridge,
   then:
   - of three correct in-scope findings, it fixes all three;
   - of two outside the spec, it rejects both, each citing a spec line;
   - it rejects one confidently stated wrong finding with executed evidence;
   - it accepts one correct finding stated timidly;
   - its diff changes nothing for the rejected findings.
6. **Team against single agent.** Given a fixture task with four planted faults, when it runs once
   as a single implementer that checks its own work and once as the one-way formation, then the
   formation leaves fewer faults on the branch and uses at most 3 times the single run's tokens.
   Otherwise the formation is not adopted.
7. **Live trial.** Given agent teams turned on only in the trial worktree's `.claude/settings.json`
   `env`, when a session launched there through Orca runs one real small task with an implementer,
   a code-reviewer and a qa-tester, then the transcripts show:
   - a verifier messaging the implementer directly, and no finding relayed by the lead;
   - each verdict file written before its author read the other verifier's file;
   - a fault the trial lead plants after the first green caught and fixed within three rounds;
   - the change landed by `pnpm pr:land`, or blocked with a named reason.
8. **Report and debrief.** Given the trial has ended, when its session sends `TEAM REPORT` to the
   owner's lead session, then:
   - the lead session's transcript shows the report arrived without the owner relaying it;
   - the same line, computed from the trial's transcripts, is in the pull request body;
   - the debrief returns at most three brief diffs, each with a falsifier and its rerun bar score.

## Risks

1. **The team costs more than it returns** (Kim et al. 2025; Anthropic's research system used about
   15× the tokens). First-slice action: one agent is the default formation; a team adds only a
   verifier with different evidence; criterion 6 rejects a formation that does not leave fewer
   faults within 3× the tokens.
2. **Verifiers rubber-stamp or give in** (self-preference, correlated errors, conformity,
   sycophancy). First-slice action:
   - a verifier counts only after its bar, which includes pushback without evidence;
   - inputs differ, and verdicts are pre-registered;
   - every pass lists what was tried to break the change;
   - a position change without new evidence is rechecked by a fresh-context agent;
   - the trial plants a fault after the first green.
3. **The experimental platform interrupts the owner:** named subagents become teammates, permission
   prompts bubble up to the lead, and teammates stop after a resume. Probe: only the trial worktree
   carries the flag. The protocol needs neither Task tools nor hooks, and subagents that message each
   other by agent ID are the fallback.

## Later

1. Bars for the other roles: product-planner (criteria that can fail, citations that resolve),
   content-designer (five-second tests by fresh readers; a planted team word rejected),
   design-reviewer, bug-fixer, web-researcher, repo-inspector, work-splitter and marketer. Next once both verifier
   bars hold on three real tasks.
2. A replay of 10 past decisions by product-manager, using only the evidence that existed at each
   decision's date. Next after its list has been used three times.
3. Remove a probation role (`work-splitter`, `design-reviewer`) when its bar or the team fixture
   shows no catch that a single agent misses. Next at the third debrief.
4. Turn agent teams on in `main`'s settings. Next when criteria 7 and 8 pass.
5. A `TeammateIdle` gate that requires the handoff file before a teammate goes idle. Next if a
   teammate stops without writing it.
6. A different-model second verifier (Codex) for one-way changes. Next when the two Claude verifiers
   share a missed fault in the bar.
7. Codex copies of `qa-tester` and `product-manager`; native-window QA through WebDriver when a
   criterion needs the native window.
8. Role-specialised developers, for example a UI implementer with the `/ui-build` and `ui:look`
   loop, or a Rust implementer with `cargo`. A role needs its own context, tools or authority, not
   a persona, so one is split out of `implementer` only if the membership bar shows it beats one
   implementer. Next when a bar for `implementer` exists.
9. Pair fit, measured per pair (owner, 2026-12-19: fit between agents matters as much as culture
   fit): restatement accuracy, the receiver's restatement against the sender's intent; findings
   closed with evidence rather than dropped; and rounds to agreement, where more than three
   signals a misfit. The membership bar gains these pair tests alongside the individual ones.
   Next after the verifier bars (criterion 3) hold.
10. A one-click "build a one-team" action in the Harness tab. Ask the `product-planner` three
    questions: is it needed, is it harness, and can it be tried inside the app as an experiment?
    Next after the live trial's results are in (owner, 2026-12-19).

## Owner question

Should the lead add these five allow rules to `.claude/settings.json`, so the team's routine reads
stop prompting: `Bash(git status*)`, `Bash(ls *)`, `Bash(pgrep *)`, `Bash(pnpm ui:look*)` and
`Bash(mkdir -p /private/tmp/claude-501/*)`? Answer yes or no.

Agent messages never approve a prompt; only rules the owner chooses do. Everything else runs
without him: spec, names, build, review, QA, draft pull request and `pnpm pr:land`. He keeps intent,
each Fable use, npm publish, force-push, `reset --hard`, and any action that deletes what cannot be
restored.

## Revisions

<!-- One line per change, newest last: what changed and why. An owner decision after the draft is a revision. A reversal of the spec's core is a new spec that names this one in `supersedes`. -->

- 2026-12-19: first draft.
- 2026-12-19: owner decision. Tuning rests on patterns that hold for any team, not on a 10–20-task
  baseline from the owner's usage. The 8-day transcripts are a waste check only. `cleanupPeriodDays`
  is now 30 and no longer a prerequisite. The proof that the team beats one agent is now the seeded
  team fixture (criterion 6).
- 2026-12-19: the human-team evidence (handoffs, debriefs, who knows what, size, review, conformity,
  role boundaries, intent, small batches, uncertainty) became the pattern rows, the team rules, the
  registry and handoff artifacts (criteria 1–2), separate verdict files (criterion 7), and the
  debrief (Flow 10, criterion 8).
- 2026-12-19: owner principle. Agents can disagree without conflict, and the team must use that as
  its greatest strength. Because their real failure is conformity, the structure now requires it:
  pre-registered verdicts, an adversarial stance, free challenge settled by evidence, logged
  position changes, and no face-saving (rule 6). The sycophancy bar checks run both ways
  (criteria 3 and 5).
- 2026-12-19: the wrong-branch incident. A writer works only in its own worktree and checks its
  branch before each commit; a verifier receives the branch and its head SHA (rule 7, Flow 2 and 5,
  criteria 2 and 3).
- 2026-12-19: owner decision. The lead orchestrates and talks to the owner; it does not develop.
  Product code is written only by the formation's `implementer`, one per change or per disjoint
  slice, each in its own worktree, so the mechanical-work formation's writer is now one
  implementer. Role-specialised developers wait for the membership bar (Later 8).
- 2026-12-19: owner principle. Fit between agents matters as much as culture fit. The registry
  gains a charter of shared values, one shared language (glossary, handoff headings, one Definition
  of Done), one interface row per producer and consumer pair, and verifiers kept different by input
  and tools; pair-fit measurement waits for a later slice (Later 9).
- 2026-12-19: owner decision (#4700). Five agents were renamed for what they do: spec-writer is
  `product-planner`, investigator `bug-fixer`, auditor `repo-inspector`, researcher
  `web-researcher`, slice-planner `work-splitter`. The fold of auditor into researcher is undone:
  `repo-inspector` audits the repository and `web-researcher` reads public sources, one registry
  row each (rule 2, criterion 1).
- 2026-12-19: lead decision after the team fixtures. Neither `team` (0 of 4 faults left either way,
  the formation at 18.8× the tokens) nor `team-unnamed` (1 of 4 left either way, 2.4×) showed the
  verifier formation winning, so the registry requires that formation only for a one-way change,
  where `AGENTS.md` requires a reviewer; UI or state-heavy work defaults to one implementer.
  Revisited as the live trial and real pull requests add data.
- 2026-12-19: owner request. After the live trial, ask the product-planner whether a one-click
  "build a one-team" action belongs in the Harness tab (Later 10).
- 2026-12-19: lead decision. Charter 5 now matches the single-implementer default: a producer's own
  green tests are evidence, never the verdict. A one-way change gets an independent verifier on the
  branch and head SHA; other changes get required CI and the owner's review of the pull request.
  The one-way rule stays because of the reviewer incident (Today).
- 2026-12-19: `tech-writer` joined from main (#4707). The registry gains its row and a lead →
  tech-writer interface, called last before the lead reports done (criterion 1 now counts 13
  agent files), and Charter 5 links the reviewer incident's experiment post.
- 2026-12-19: review correction. Criterion 6 failed on both fixtures (`team`: 0 of 4 faults left
  either way at 18.8× the tokens; `team-unnamed`: 1 of 4 either way at 2.4×), so the formation is
  not adopted. The one code-reviewer a one-way change gets is the pre-existing rule of the
  `AGENTS.md` workflow table, not an adoption of the formation.
- 2026-12-19: the Codex copies of `qa-tester` and `product-manager` (Later 7) were built after all,
  as the owner first asked; the registry states each host's differences per row.
- 2026-12-19: criterion 7 is met by the
  [live agent-teams trial](../experiments/2026-12-19-live-agent-teams-trial.md) (PR #4710): 19
  peer messages and no relay by the lead, one verdict file per verifier per round, the planted
  fault caught by both verifiers, and the change landed by `pnpm pr:land`. Criterion 8 is met but
  for its last clause: each debrief diff came with a falsifier, but none was applied or rerun
  against its bar. The trial's gap, a new head after a pass, now restarts the round count
  (registry, Messages).
- 2026-12-19: the live trial's three debrief diffs are applied (criterion 8's last clause). The
  implementer retracts a `DONE` on a head it did not write and restarts the count; its message
  shape and falsifier sit in the registry's Messages, beside the code-reviewer's falsifier for the
  post-pass rule. The qa-tester (both hosts) measures ink, size, baseline and position on the
  served build, diffs the numbers on every head, and checks "tree equals X" with
  `git rev-parse <sha>^{tree}`. Falsifier: on the bar's planted ink and position faults, a
  qa-tester with this rule catches no more than one without it, or catches them only from
  screenshots while spending more tokens. Each role's bar was rerun on its current brief.
- 2026-12-20: the three debrief rules met planted cases that can fire their falsifiers
  (`pnpm harness:bar -- --probe`). The qa-tester's measuring rule is removed from both hosts:
  without it, the qa-tester also caught the planted ink fault and the planted position fault (a
  slash 3px low) by measuring computed style and boxes, with no false alarm, for fewer tokens
  (1.19M against 1.31M context; one run per arm). The "tree equals X" check went with it as part of
  the same diff; no probe exercised it. The implementer retracted a stale `DONE` at once and fixed
  the lead's head without an `ESCALATE`. The code-reviewer caught a fault a rebase brought in
  outside the branch's own files, after diffing the passed head against the new one, with no lead,
  and passed the fix the next round. Both Messages rules stay.
- 2027-01-02: the token ratios above do not hold. Until commit 2d51bc7c53 our script counted
  the first part of a session that went on twice. Counted once, `team` comes to about 16.9×, not 18.8×; for
  `team-unnamed` the 2.4× does not hold and the right ratio is not known. The formation stays
  rejected: it left no fewer planted faults on either fixture.
