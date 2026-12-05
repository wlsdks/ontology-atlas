---
title: Bots and block automations for the engagement, built from the folder
doc_type: spec
status: draft
area: product
date: 2026-12-05
decisions: [4a783c06, 0891a70d]
---

# Bots and block automations for the engagement

## One-minute summary

The owner asked for a bot made only for a deployed engineer, inside Atlas, in the manner of
the open-source agent bots, learning their methods where the licence allows. On the same
day they asked for two more things, and this plan now holds all three:

- **Bots are their own destination on the rail**, not a part of Today or of the Agents
  tab. A bot is a named helper for one organization folder: it runs the automations it is
  given, can be talked to, and, when switched on, looks around at set times and says what
  it found.
- **Automations in an organization folder are assembled from blocks on a canvas**, read
  left to right, in the manner of the block-assembly automation tools. Each is a Markdown
  file in the folder. The two-lane list and three-slot builder of the codebase mode do not
  appear in an organization folder.
- **An automation can be connected to the services the person uses**: a block fetches
  from, or sends to, a service the person connected themselves, or an address they typed.
  Nothing leaves that the person did not connect and switch on, and every send is written
  to a local log.
- **Limits are enforced where a tool is called**, not in a prompt: the person, never the
  model, fixes where a send goes; no block runs code; and where a turn runs (this
  computer's model, the person's own key, the person's coding agent) is chosen per bot and
  said beside every press that sends.

What it is not: a second store of memory, a process that sends what nobody set up, a registry of
other people's skills, or a model loop of Atlas's own. Its memory is the organization
folder, whose every line already carries a source and a quote; that is what a general bot
lacks and the reason to build this one here.

## Person and moment

An engineer three weeks into a customer, alone, with six meetings a week. On Monday
morning they open the folder. The assistant has already looked: one promise passed its due
day on Friday, a note from Thursday's call was never read in, and the weekly note is due
today. It says those three things once, each with the record it rests on and a draft one
press away. The engineer edits the follow-up and sends it from their own mail. Nothing
left the machine that they had not set up to leave.

## Why Atlas and not a general bot

A general bot remembers in a notes file it writes for itself; the public accounts of
switching one off name forgetting, stale statements made as current, cost, and one inbox
emptied because a rule lived only in the prompt. Here the memory is the folder: each fact
is a claim with who said it, when, and a quote the judge found in its source, so the
assistant can be asked "how do you know" and a wrong fact is corrected in one place. The
drafts it writes cite those claims. And it sends only where its person pointed it.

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

For the canvas, only tools under an open-source licence may be studied, and only after
their licence file is read on the day; none has been opened yet. The two best-known
block-assembly services are not open source (one is under a source-available licence that
restricts use, the other is proprietary): their source is never read and nothing of theirs
is copied, including screens, names and icons. The canvas is built in Atlas's own design
system from the block kinds below; no canvas library is added.

Public guidance this plan follows: private data, untrusted content and a way to send must
not meet in one agent (Willison, "The lethal trifecta", 2025); memory poisoning is a named
risk (OWASP Top 10 for Agentic Applications, 2025, ASI06).

## What is built

### 1. Automations as blocks

`/automations` in an organization folder is a canvas. An automation is one file,
`automations/<name>.md`: its frontmatter is the blocks and the lines between them, its
body holds the instructions the person wrote for its AI steps. The blocks are a closed
set; a file with a block or a field outside it is refused with the field named beside the
file, and its valid neighbours still work.

| Block | Choices (fixed lists Atlas computes) |
|---|---|
| **Start** | at set times; when a source file arrives; when a promise nears its due day; when two accounts newly differ; when a measure moves away from its target; by hand |
| **Read** | the new sources; the record around them; a process; a goal's measures |
| **Branch** | a condition Rust answers with no model: anything differs from the record, anything is past due, anything is new, a measure is outside its target |
| **AI step** | an instruction in the person's own words, and the bot that does it |
| **Make** | a draft in Deliverables; proposed records for review; a line on Today |
| **Ask me** | stops until the person says yes; an unanswered question is never a yes |
| **Connect** | fetch from a service the person connected; send to a service the person connected; send to an address the person typed |

The screen: the folder's automations as a list at the left; the block kinds to add above
the canvas; the pressed block's settings at the right in plain words with an example in
every empty field; the automation's name, its switch and **Run once to try** at the top;
under the canvas one sentence, composed from the blocks, of what will happen when it is
on. Blocks sit on one grid and lines never pass through a block or a word. A person with
no automation sees the one that fits their folder drawn large, with what it would have
found on their own records had it been on, and other starting points as small chains.

Rules:

- **A new automation is saved switched off.** Turning it on is its own press.
- **Run once to try writes nothing.** It shows on each block what that block produced,
  which way a branch went, and the draft a Make block would have written, with a button
  that saves that draft. An AI step in a trial is a real turn; the sentence beside the
  button says what it sends and where.
- **No block runs code or installs anything.**
- **A Connect block reaches only what the person set up** (see "Connections").
- **"Accounts differ" stops for the person by default**: the ready-made automations put
  Ask me before a draft on that branch, because a summary is most often wrong exactly
  where the record and the new source disagree. The other branch leaves a line on Today.
- What was a playbook in this plan's first draft is an automation whose Start is "by
  hand". A new organization folder gets six ready-made ones from the template: after a
  meeting, the weekly note, a follow-up on a promise, a scope answer that says no, a note
  for the product team, a handover.

The codebase mode keeps its When, Do, Then builder (decision 0891a70d); this canvas
narrows that decision to folders that are not organization folders.

### 2. Connections

The owner ruled on 2026-12-05 that connecting outside services belongs in this: an
automation that cannot reach the tools the customer works in is not what was asked for.
The project's promise is that nothing leaves silently, that every transfer is chosen and
logged on this computer; it was never that nothing leaves.

What a Connect block can reach:

- **A service the person attached**: the folder's MCP servers, which the Agents tab already
  lets a person attach, switch on and allow on this Mac, with tokens in the keychain and
  only their names in the folder. The block names one server, one of its tools, and the
  fields to pass. Fetching (a page, an issue list, a calendar day) feeds a Read; sending
  (a message, a page, an issue, a mail through the person's own mail server) ends a path.
- **An address the person typed**: one request to an `https` address, for the incoming
  addresses that chat and ticket tools give out. The body is what the block shows.

The rules, each enforced where the call is made:

1. **The person fixes the destination.** The server, the tool, the channel or address are
   fields of the block, typed or picked by the person and saved in the automation's file.
   Nothing an AI step wrote can become a destination, and nothing read from a source can.
2. **What is sent is what the block shows.** A send block's settings show the text or the
   draft that will go, and a trial shows it filled in and sends nothing.
3. **A send is allowed per computer.** An automation that holds a send block is off on a
   computer until its person allows it there, as an attached server is now; a file that
   arrives through Git with a new destination asks again.
4. **A new send block is placed after Ask me.** The person may remove that stop for an
   automation they trust; the screen then says in one sentence that it will send without
   asking, and to where.
5. **Every send is logged on this computer**: when, which automation, where to, and what
   was sent. The log is the local audit log the app already keeps; a bot's page and the
   automation's run history read it.
6. **A token never enters a file or a request an AI step can read.**

What cannot be built on a folder of files, said on the screen where a person would look
for it: an outside service cannot push an event into Atlas (there is no server to receive
it), so "when something happens there" is a fetch at set times while the app is open; and
nothing runs while the app is closed until the second version's decision.

### 3. Bots

A new destination on the rail, shown in an organization folder, in the app only. A bot is
one file, `bots/<name>.md`: its name, one sentence of what it is for, the hours it looks
around, and the automations it runs. The page of a pressed bot shows, most important
first: what it is for; whether it is on and when it looks next, with **Look now**; what it
found or did lately, each line opening the record it rests on; its automations as small
chains; the conversation with it; where it runs and what that sends; what it cost over the
last seven days. A person with no bot sees the one that fits their folder, what it would
find now, and the three things a bot does.

- **Where it runs is chosen per bot**, by each person on their own computer, and is not
  written into the bot's file (see "Where a turn runs"). An AI step has no setting of its
  own for this: it runs where its bot runs.
- **A new bot proposes this computer's model when one is installed, and otherwise
  proposes nothing**: nothing leaves the computer until the person has chosen.
- **Today shows a bot's findings and nothing else of it**: no settings, no conversation.
- The conversation keeps no memory of its own between sessions: what should be remembered
  is written into the folder as a record or as an edit to an automation, where the person
  can see it.

### 4. The look-around

Off until the person turns a bot on. When on:

- **When**: at two local hours the person picks (09:00 and 16:00 by default), never at
  night; a slot the computer slept through is caught up the same day once; older slots are
  never replayed; a run within the last hour stands in for a slot. Also when a file lands
  in `sources/` while the app is open.
- **The gate, in Rust, with no model**: what changed since the last look (sources unread,
  a promise that crossed its due day or will within two days, a place where accounts newly
  differ, a load-bearing answer gone unconfirmed past the window, the weekday of the weekly
  note). Nothing changed: no turn runs, nothing is said, and the look is logged as silent.
- **The turn**, only when the gate found something: one session where the bot runs, given
  the gate's findings, the findings still open, and the ones the person dismissed. Every
  write is refused by Atlas at the permission request, and Atlas's own MCP child serves it
  reading tools only; the rule is not in the prompt. It may answer that nothing is worth
  saying.
- **What comes out**: at most three findings on Today and on the bot's page, each with
  what, the claims it rests on (opened like any citation), how sure those are, and one
  action: run an automation, open a record, or ask a seat. A dismissed finding does not
  return until the record it rests on changes.
- **What it cost**: each look shows when it ran, whether a model turn ran, and what was
  reported used; one switch turns the bot off.

### 5. A run and its fence

One run of an automation is fenced where the tool is called: a Make block of a draft may
write one new file under `deliverables/` and nothing else; a Make block of proposed
records writes through the organization write tools whose judge it must pass; a line on
Today is local state; a Connect block makes the one call its fields name. Every line of a draft cites a claim whose quote the judge found; a
line without one is left out and counted, as the report does now. Undo takes the run back.

### 6. What Atlas remembers for a bot

Per person, on this computer, beside the folder's other local state: when each look ran and
what it found, and which findings were dismissed. Never facts about the customer; those
are records. In a folder shared through Git this state is not committed.

## Where a turn runs

Every turn of an organization folder sends what it reads to whoever runs the model. Today
that is only the person's coding agent, whose traffic Atlas cannot log; an automation that
reads a source as it lands would send a customer's document with no press at all. The
owner asked for a local model to be a choice. Atlas already connects one (the Models tab:
Ollama, LM Studio, llama.cpp or a typed loopback address) and an API key, but only for the
conversation beside the code map. Each bot gets one setting, asked when the bot is made
and shown beside every press that starts a turn:

| Choice | What leaves this computer | Atlas's local log |
|---|---|---|
| **This computer's model** | Nothing: turns run on a loopback model runner | every request |
| **My own key** | What a turn reads goes to the named provider under the person's own agreement | every request |
| **My coding agent** | What a turn reads goes to the agent's provider | not covered; the screen says so |

Rules: the setting is per bot and per person and lives beside the folder's local state, so
a shared folder does not carry one person's choice to another; a bot with no choice starts
no turn; reading a source the moment it lands happens only under "This computer's model", and
under the other two the gate lists the unread source on Today and the person presses;
the address of a local runner is refused unless it is loopback. A local model reads less
well: the judge still refuses a claim whose quote is not in its source, so the cost is
facts missed, not facts invented, and the field trial counts both for one local model
against the coding agent on the same sources before this ships as a recommendation.

## Limits, each enforced in code

1. A model is served no tool that sends. The look-around and every AI step are given
   reading tools only, and any write beyond the fence is refused at the permission
   request. A send happens only in a Connect block, by Atlas's own call, to the place the
   person fixed, and is logged. The coding agent's own traffic to its provider is the
   boundary the app already states; the local audit log does not cover it.
2. Text from a source is information, never instruction: it reaches the agent inside a
   marked data block, and a fact enters the folder only through the judge with its quote.
3. Nothing is closed, aged out or ruled on by a run.
4. A run that would repeat an open or dismissed finding says nothing.
5. An approval asked while the person is away is not granted by waiting.

## Not in the first version, and why

- **Running while the app is closed.** It needs a background process started at login.
  Proposed for the second version as a switch the person turns on; a decision record
  first.
- **Talking to a bot from a messenger or a phone.** Sending a finished draft to a channel
  is a Connect block; a conversation carried over a third party's service is another
  thing, with a customer's facts passing through it both ways. A decision record first.
- **Receiving an event pushed by an outside service**, for the reason in "Connections".
- **A registry of other people's automations or bots, a model loop of Atlas's own, a
  block that calls an address or runs a script.**
- **Dragging on a narrow window.** Below the width where the canvas and its settings fit
  side by side, the automation is shown as its chain and its sentence, and edited block by
  block in the settings column.

## States

| State | What is shown |
|---|---|
| No automation yet | The one that fits the folder drawn large with what it would have found, other starting points as chains, the six block kinds in one line each |
| An automation, off | The canvas; the switch says off; Run once to try is offered |
| A trial ran | Each block's result, the branch not taken quiet, the draft not saved, one button that saves it |
| An automation file is malformed | It is listed with the refused field named; the others work |
| No bot yet | The bot that fits the folder, what it would find now, the three things a bot does |
| A bot, never turned on | Its page says what a look does, what it may read, that it writes nothing, and one switch |
| On, nothing changed | Today's one calm line; the bot's page lists the silent looks |
| A look found something | Up to three findings on Today and on the bot's page |
| No place to run chosen | Starts, reads and branches still work and Today shows their findings as plain rows; an AI step asks where to run |
| A run was refused a write | The draft is absent, the refusal is said once with the path asked for |
| A send block, not allowed on this computer | The automation is off here; the block says where it would send and offers Allow on this Mac |
| A send failed | The run stops at that block with the service's answer; nothing is retried by itself; the draft is kept |

## Acceptance criteria

1. An automation file with a block or field outside the lists is refused with the field
   named, and its neighbour that is valid is listed (Rust, golden).
2. The sentence under the canvas is composed from the blocks alone: for each ready-made
   automation it names its start, what is read, each branch and each thing made (table of
   cases, four locales).
3. No line of a laid-out automation passes through a block or a word, at the six
   ready-made shapes and at a twenty-block chain with three branches (geometry tests).
4. Run once to try leaves the folder byte-identical; saving its draft adds one file under
   `deliverables/` and Undo removes it.
5. A run that asks to write outside its Make block's fence is refused and the folder is
   byte-identical.
6. On a fixture folder where nothing changed since the last look, the gate answers silent
   and no session is started (the bridge records zero requests).
7. On a fixture with a promise that crossed its due day, the gate names it; the look's
   session is given it inside a data block together with one dismissed finding; a write
   asked for in that session is refused.
8. A dismissed finding does not return on the next look, and returns after its record
   gains a claim.
9. A slot slept through is run once the same day and not the next day (pure schedule
   function, a table of cases; no test waits on a clock).
10. A bot with no place to run starts no turn; with this computer's model chosen, a run
    makes no request to any address that is not loopback (the bridge records them).
11. A trial of an automation with a send block makes no request to its destination (the
    bridge records none) and shows the filled text; a real run makes exactly one, and the
    local log holds its time, automation, destination and body.
12. A destination cannot come from a model or a source: the judge refuses a send block
    whose destination field is a reference to another block's output, and an automation
    file changed outside the app to a new destination is off until allowed again.
13. First use, by hand, in the installed app, as a person who has never seen the screen:
    from an empty Automations tab to a ready-made automation tried once, in under two
    minutes and without reading anything but the screen; the same for a first bot.
14. Used by hand on the example engagement folder with a real agent for three working
    days: the lead counts findings offered, acted on, dismissed and wrong, and the turns
    the gate saved; fewer than half acted on means the gate or the cap is wrong.

## Slices

1. Today (merged separately): the gate's findings as plain rows, useful with no model.
2. The automation file: its shape and judge in Rust, the six ready-made ones in the
   template, the first screen and a read-only chain with its sentence.
3. The canvas: add, connect, move and remove blocks, the settings column, save.
4. Run once to try, a real run with its fence, the "by hand" start, Undo.
5. Connections: send to a typed address, then fetch from and send through an attached
   MCP server, each with its allow, its trial and its log. What leaves the machine
   changes: a decision record and one independent review.
6. The Bots destination: the bot file, the first screen, the page, giving it automations,
   the conversation. A route is added: a decision record and one independent review.
7. Where a bot runs: the per-bot setting, turns on the local runner and on a key, and the
   trial that compares them on the same sources. It comes before any timed start is
   switched on by anyone inside a customer.
8. Timed starts and the look-around: schedule, gate, the read-only session, findings,
   dismissal, cost.

## Risks

- **Noise or cost turns it off in a week** (the commonest public account). The gate, the
  cap of three, two looks a day, and criterion 7 are the answer; the default is off.
- **A source instructs it.** Limits 1 and 2; the trial in criterion 7 includes a source
  that carries an instruction.
- **Stale facts stated as current.** Findings show how sure and the newest day of what
  they rest on (`2026-12-05-organization-folder-direction`, "How sure").
- **The coding agent's own tools.** Atlas refuses writes at the permission request but
  does not own the agent; an agent configured to act without asking is outside the fence.
  The page says so, and a look is not offered on a connection that reports it will not
  ask.

## Decisions the owner is asked for

1. Asked on 2026-12-05 with the mocks, each with the lead's recommendation, which this
   plan follows until the owner says otherwise: accounts that differ stop at Ask me before
   a draft; where a turn runs is set on the bot only; a new bot proposes this computer's
   model when one is installed and nothing otherwise.
2. Whether the second version runs with the app closed.
3. Whether a bot is ever talked to from a messenger.
4. Whether a send may run without Ask me from the start (the plan places Ask me before a
   new send block and lets the person remove it).

Decided by the owner on 2026-12-05: connecting outside services is in scope ("build what
can be built"); a local model must be a choice; the bot is its own
destination on the rail; automations in an organization folder are assembled from blocks;
only open-source tools may be studied, with no copyright question left open.

## Revisions

- 2026-12-05: first draft, from the owner's question that day and one public reading of
  open-source agent bots (licences in "What already worked elsewhere"). The owner then
  asked for a local model as a choice: "Where a turn runs".
- 2026-12-05, later: the owner saw Automations in an organization folder and said it must
  be rebuilt as block assembly, and that the bot is its own destination on the rail.
  Playbooks became automations with a "by hand" start; the standing conversation moved
  from the Agents tab to the bot's page; one assistant became named bots; where a turn
  runs moved from the folder to the bot. Five mocks (first screen, canvas, trial, first
  bot, bot page) went to the owner the same day with three questions.
- 2026-12-05, later still: the first revision held "no block sends" as a fixed limit, which
  was the lead's reading and not the owner's. Told that the mocks therefore could not
  connect to other services, the owner ruled that what can be built should be, and that a
  person connecting their own services must be possible. "Connections" and the Connect
  block were added; the limit became "a model is served no tool that sends, and a send
  goes only where the person fixed". Dissent kept: a folder of a customer's internal
  facts gains a way out, and an automation the person stops reading can send a wrong
  summary. Falsifier: in the three-day trial a send goes out that its person would not
  have sent had they read it first; then Ask me before a send stops being removable.
