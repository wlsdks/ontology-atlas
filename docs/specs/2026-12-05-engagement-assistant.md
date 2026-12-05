---
title: An assistant for the engagement, built from the folder
doc_type: spec
status: draft
area: product
date: 2026-12-05
decisions: [4a783c06]
---

# An assistant for the engagement

## One-minute summary

The owner asked for a bot made only for a deployed engineer, inside Atlas, in the manner of
the open-source agent bots, learning their methods where the licence allows. This plan
makes one from parts Atlas has or already plans (the conversation with the person's own
coding agent, automations, Today, Deliverables) and adds three: **playbooks** as Markdown
in the folder, a **look-around** that speaks first and is allowed to stay silent, and
**limits enforced where a tool is called**, not in a prompt.

What it is not: a second store of memory, a process that sends anything, a registry of
other people's skills, or a model loop of Atlas's own. Its memory is the organization
folder, whose every line already carries a source and a quote; that is what a general bot
lacks and the reason to build this one here.

## Person and moment

An engineer three weeks into a customer, alone, with six meetings a week. On Monday
morning they open the folder. The assistant has already looked: one promise passed its due
day on Friday, a note from Thursday's call was never read in, and the weekly note is due
today. It says those three things once, each with the record it rests on and a draft one
press away. The engineer edits the follow-up and sends it from their own mail. Nothing
left the machine by itself.

## Why Atlas and not a general bot

A general bot remembers in a notes file it writes for itself; the public accounts of
switching one off name forgetting, stale statements made as current, cost, and one inbox
emptied because a rule lived only in the prompt. Here the memory is the folder: each fact
is a claim with who said it, when, and a quote the judge found in its source, so the
assistant can be asked "how do you know" and a wrong fact is corrected in one place. The
drafts it writes cite those claims. And it has no way to send.

## What already worked elsewhere

Methods only, in our own words; licences read on 2026-12-05 before any source was opened.

| Project | Licence | Read | Method taken |
|---|---|---|---|
| stablyai/orca (Bots) | MIT | source | Turns run on the person's own coding agent; the first-speaking run happens at fixed daytime hours, catches up a slept slot the same day only, is told what is still open and what was dismissed, offers few items and may end silent; read-only is enforced at the tool call; memory upkeep is a tools-free draft the app checks and writes; a pre-check command can skip the model |
| openclaw/openclaw | MIT | docs | A proactive check that is off by default and answers "nothing" as a first-class result; its incidents: an exposed gateway, a one-click token leak, malicious skills in a public registry, a rule lost to compaction |
| NousResearch/hermes-agent | MIT | docs | An index of skills first, a body loaded on demand; an approval asked while the person is away is denied when unanswered |
| HKUDS/nanobot | MIT | docs | A separate step must decide to notify, otherwise nothing is said; missed runs are never replayed; memory edits are commits that can be restored |
| qwibitai/nanoclaw | MIT | README | A script gate decides whether the agent wakes at all |
| nightly-labs/openbot | PolyForm Noncommercial | README only | Nothing taken; its agents run with full access |

Public guidance this plan follows: private data, untrusted content and a way to send must
not meet in one agent (Willison, "The lethal trifecta", 2025); memory poisoning is a named
risk (OWASP Top 10 for Agentic Applications, 2025, ASI06).

## What is built

### 1. Playbooks

What the assistant knows how to do is a file the person can read and change:
`playbooks/<name>.md` in the folder, frontmatter and a body.

| Field | Meaning |
|---|---|
| `title` | The name shown |
| `offer_when` | One of a fixed list Atlas computes: `source-arrived`, `promise-past-due`, `promise-due-soon`, `accounts-differ`, `fact-unconfirmed`, `weekday`, `asked` |
| `reads` | What the turn is given: `changed-since-last`, `the-record`, `the-process`, `the-goal` (fixed list) |
| `writes` | `deliverables` (a draft file) or `review` (proposed records on Today) |

The body is the instruction in the person's words. A new organization folder gets six from
the template: notes after a session, the weekly note, a follow-up on a promise, a scope
answer that says no, a note for the product team, a handover. Atlas reads the index
(frontmatter) for every decision and gives a body to the agent only for the run that uses
it. A playbook cannot run code, name a tool, or widen what a run may write; a field outside
the lists is refused with words beside the file. Nothing is installed from anywhere: a
playbook arrives by the template or by the person's hand, and every change is a Git diff.

### 2. The look-around

Off until the person turns it on, per folder. When on:

- **When**: at two local hours the person picks (09:00 and 16:00 by default), never at
  night; a slot the computer slept through is caught up the same day once; older slots are
  never replayed; a run within the last hour stands in for a slot. Also when a file lands
  in `sources/` while the app is open.
- **The gate, in Rust, with no model**: what changed since the last look (sources unread,
  a promise that crossed its due day or will within two days, a place where accounts newly
  differ, a load-bearing answer gone unconfirmed past the window, the weekday of the weekly
  note). Nothing changed: no turn runs, nothing is said, and the look is logged as silent.
- **The turn**, only when the gate found something: one session on the person's coding
  agent over ACP, given the gate's findings, the suggestions still open, and the ones the
  person dismissed. Every write the agent asks for is refused by Atlas at the permission
  request, and Atlas's own MCP child serves it reading tools only; the rule is not in the
  prompt. It may answer that nothing is worth saying.
- **What comes out**: at most three suggestions on Today, each with what, the claims it
  rests on (opened like any citation), how sure those are, and one action: run a playbook,
  open a record, or ask a seat. A dismissed suggestion does not return until the record it
  rests on changes.
- **What it cost**: each look shows when it ran, whether a model turn ran, and what the
  agent reported using, on the assistant's own page; one switch turns it off.

### 3. Running a playbook

From a suggestion, from Today's field, or from the conversation. One turn; the write is
fenced where the tool is called: a `deliverables` playbook may write one new file under
`deliverables/` and nothing else, a `review` playbook may write through the organization
write tools whose judge it must pass. Every line of a draft cites a claim whose quote the
judge found; a line without one is left out and counted, as the report does now. The
person edits, copies, and sends from their own tools. Undo takes the run back.

### 4. The standing conversation

One conversation per folder, opened from the rail's Agent tab as now, that starts from the
folder's state (what Today shows) instead of an empty box, and offers the playbooks by
name. It keeps no memory of its own between sessions: what should be remembered is written
into the folder as a record or a playbook edit, where the person can see it.

### 5. What Atlas remembers for the assistant

Per person, on this computer, beside the folder's other local state: when each look ran and
what it found, and which suggestions were dismissed. Never facts about the customer; those
are records. In a folder shared through Git this state is not committed.

## Where a turn runs

Every turn of an organization folder sends what it reads to whoever runs the model. Today
that is only the person's coding agent, whose traffic Atlas cannot log; an automation that
reads a source as it lands would send a customer's document with no press at all. The
owner asked for a local model to be a choice. Atlas already connects one (the Models tab:
Ollama, LM Studio, llama.cpp or a typed loopback address) and an API key, but only for the
conversation beside the code map. Each organization folder gets one setting, asked when
the folder is first opened and shown on every screen that starts a turn:

| Choice | What leaves this computer | Atlas's local log |
|---|---|---|
| **This computer only** | Nothing: turns run on a loopback model runner; the coding agent and keyed providers are not offered in this folder | every request |
| **My own key** | What a turn reads goes to the named provider under the person's own agreement | every request |
| **My coding agent** | What a turn reads goes to the agent's provider | not covered; the screen says so |

Rules: the setting is per folder and lives beside the folder's local state, so a shared
folder does not carry one person's choice to another; a folder with no choice starts no
turn; reading a source the moment it lands happens only under "This computer only", and
under the other two the gate lists the unread source on Today and the person presses;
the address of a local runner is refused unless it is loopback. A local model reads less
well: the judge still refuses a claim whose quote is not in its source, so the cost is
facts missed, not facts invented, and the field trial counts both for one local model
against the coding agent on the same sources before this ships as a recommendation.

## Limits, each enforced in code

1. No tool sends. The look-around and playbook runs are served no outbound tool by Atlas,
   and any write beyond the fence is refused at the permission request. The coding agent's
   own traffic to its provider is the boundary the app already states; the local audit log
   does not cover it.
2. Text from a source is information, never instruction: it reaches the agent inside a
   marked data block, and a fact enters the folder only through the judge with its quote.
3. Nothing is closed, aged out or ruled on by a run.
4. A run that would repeat an open or dismissed suggestion says nothing.
5. An approval asked while the person is away is not granted by waiting.

## Not in the first version, and why

- **Running while the app is closed.** It needs a background process started at login.
  Proposed for the second version as a switch the person turns on; a decision record
  first.
- **A messenger or a phone.** It would put a customer's internal facts through a third
  party's service and give the assistant the third leg (a way out). If it is ever built it
  is an opt-in the screen spells out, logged locally, to the engineer only and never to
  the customer; a decision record first.
- **More than one assistant, a registry, a model loop of Atlas's own.**

## States

| State | What is shown |
|---|---|
| Never turned on | The assistant's page says what a look does, what it may read, that it writes nothing, and one switch |
| On, nothing changed | Today's one calm line; the page lists the silent looks |
| A look found something | Up to three suggestions on Today |
| No coding agent connected | The gate still runs and Today shows its findings as plain rows; the turn and playbooks ask to connect |
| A playbook file is malformed | It is listed with the refused field named; the others work |
| A run was refused a write | The draft is absent, the refusal is said once with the path asked for |

## Acceptance criteria

1. A playbook with a field outside the lists is refused with the field named, and its
   neighbour that is valid is listed (Rust, golden).
2. On a fixture folder where nothing changed since the last look, the gate answers silent
   and no session is started (the bridge records zero requests).
3. On a fixture with a promise that crossed its due day, the gate names it; the look's
   session is given it inside a data block together with one dismissed suggestion; a write
   the agent asks for in that session is refused.
4. A `deliverables` playbook run that asks to write outside `deliverables/` is refused and
   the folder is byte-identical; inside, one file appears and Undo removes it.
5. A dismissed suggestion does not return on the next look, and returns after its record
   gains a claim.
6. A slot slept through is run once the same day and not the next day (pure schedule
   function, a table of cases; no test waits on a clock).
7. Used by hand in the installed app on the hand-test folder with a real agent for three
   working days: the lead counts suggestions offered, acted on, dismissed and wrong, and
   the turns the gate saved; fewer than half acted on means the gate or the cap is wrong.

## Slices

1. Today (its own plan in the direction document) with the gate's findings as plain rows:
   the assistant's ground, useful with no model.
2. Playbooks: the file shape, the judge, the template's six, the list, a run with its
   fence.
3. The look-around: schedule, gate, the read-only session, suggestions, dismissal, the
   cost page.
4. The standing conversation's start from the folder's state.
5. Where a turn runs: the per-folder setting, organization turns on the local runner and on a
   key, and the trial that compares them. It comes before the look-around is switched on by
   anyone inside a customer.

## Risks

- **Noise or cost turns it off in a week** (the commonest public account). The gate, the
  cap of three, two looks a day, and criterion 7 are the answer; the default is off.
- **A source instructs it.** Limits 1 and 2; the trial in criterion 7 includes a source
  that carries an instruction.
- **Stale facts stated as current.** Suggestions show how sure and the newest day of what
  they rest on (`2026-12-05-organization-folder-direction`, "How sure").
- **The coding agent's own tools.** Atlas refuses writes at the permission request but
  does not own the agent; an agent configured to act without asking is outside the fence.
  The page says so, and a look is not offered on a connection that reports it will not
  ask.

## Decisions the owner is asked for

1. The Korean name on the rail and in copy (the owner said "bot").
   (Decided 2026-12-05 by the owner: a local model must be a choice; see "Where a turn
   runs".)
2. Whether the second version runs with the app closed.
3. Whether a messenger channel is ever built.

## Revisions

- 2026-12-05: first draft, from the owner's question that day and one public reading of
  open-source agent bots (licences in "What already worked elsewhere"). The owner then
  asked for a local model as a choice: "Where a turn runs".
