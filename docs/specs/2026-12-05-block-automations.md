---
title: Block automations, Atlas's own, in both kinds of folder
doc_type: spec
status: draft
area: automations
date: 2026-12-05
decisions: [0891a70d, 4a783c06]
---

# Block automations

## One-minute summary

The owner has asked more than once for automation assembled from blocks, in the manner of
the block-assembly services, and on 2026-12-05 said what it is for: Atlas's own automation,
in a codebase folder as well as an organization folder, connected to outside services
wherever that can be done, with the aim of automating the work itself.

This plan is that product:

- **One canvas, both kinds of folder.** An automation is blocks joined left to right:
  something starts it, things are read, a condition picks a way, an AI step works in the
  person's own words, something is made, a service is reached, the person is asked. The
  three-slot builder of 2026-12-03 was the first step; its five chains open on the canvas
  unchanged and it retires when the canvas does everything it did.
- **An automation is a Markdown file in the folder.** It is read, diffed and shared like
  any other file, and it runs on this computer: there is no server to host and no account.
- **It reaches the services the person uses** through the MCP servers a folder can already
  attach, and through an address the person types. That is the integration list, and it
  grows without Atlas shipping a line of anyone else's code.
- **Its AI steps know the folder.** A step answers from the code map or from the
  organization's record, with the lines it rests on. No general automation tool has that
  memory; it is the reason to build this one here.
- **Nothing leaves silently.** The person fixes where a send goes, a trial sends nothing,
  a send is allowed per computer and written to the local log, and no model is served a
  tool that sends.

The bot that runs automations and can be talked to is planned in
`docs/specs/2026-12-05-engagement-assistant.md`.

## Person and moment

**An engineer inside a customer, after a meeting.** The minutes land in `sources/`. They
want the decisions, promises and open questions pulled out, checked against the record, a
summary drafted, and that summary posted to the project channel after one look.

**The same engineer on Thursday.** The weekly review is at four. At two the automation has
read the processes and the measures and left a draft, and a line says one promise is three
days late.

**A developer on a codebase folder.** A branch merged overnight. In the morning the
concepts whose code changed have been reread, the ones still accurate are stamped, two
proposals wait for review, and an issue was opened in the tracker for a concept whose
code no longer does what its document says.

**Anyone, the first time.** They have never drawn a flow. In two minutes they must be able
to pick a ready-made automation, try it once on their own folder, see what each block
did, and turn it on.

## Why Atlas and not a general automation service

A general service moves data between other people's products and keeps nothing itself;
its AI block starts from an empty page each run. Atlas holds the thing the work is about:
the code map, or the organization's record with who said what and when. A start such as
"a concept's code changed" or "two accounts now differ" cannot exist elsewhere, an AI step
can be asked how it knows, and what it makes waits for review where the record lives. It
also runs on the person's own computer on their own files, which matters when the files
are a customer's.

What a general service has and this will not: thousands of ready connectors, a server
that is always on, and events pushed in from outside. The first is answered by MCP
servers; the other two are stated limits below.

## What already worked elsewhere

General methods of the kind, in our own words, none tied to one product: a trigger and a
chain of steps; each step's result visible after a run and usable by later steps; a trial
before switching on; a run history that opens to the step that failed; credentials kept
apart from the flow; a stop that waits for a person; ready-made flows to start from.

Only tools under an open-source licence may be studied further, and only after their
licence file is read on the day; none has been opened yet. The two best-known
block-assembly services are not open source (one is under a source-available licence that
restricts use, the other is proprietary): their source is never read and nothing of theirs
is copied, including screens, names and icons. The canvas is built in Atlas's own design
system; no canvas library is added.

## The blocks

A closed set that grows by release. A file with a block or a field outside the set is
refused with the field named beside the file; its valid neighbours still work.

| Block | In an organization folder | In a codebase folder |
|---|---|---|
| **Start** | at set times; a source file arrives; a promise nears its due day; two accounts newly differ; a measure moves away from its target | at set times; a commit lands on a branch; a concept's code changed; a file under a path changes |
| | by hand; another automation finished; a fetch found something new (both) | |
| **Read** | the new sources; the record around them; a process; a goal's measures | the files changed since the last run; the concepts whose code changed; a concept and its neighbours; wiki documents |
| | a file the person names; what a Connect block fetched (both) | |
| **Branch** | Rust answers with no model: a list is empty or longer than a number, something differs from the record, something is past due, a text holds a word | the same, plus: a concept is stale, a check failed |
| **For each** | runs the blocks after it once per item of a list, up to a cap the block shows | the same |
| **AI step** | an instruction in the person's own words, and who does it; its result is a text or a list the block names | the same |
| **Make** | a draft in Deliverables; proposed records for review; a line on Today | a proposal left for review; a "still accurate" stamp; a wiki draft |
| | a Markdown file under a folder the person names inside the opened folder (both) | |
| **Ask me** | stops until the person says yes; an unanswered question is never a yes | the same |
| **Connect** | fetch from, or send to, a service the person connected; send to an incoming address the person pasted, which the block names | the same |

**Results travel.** Every block's result has a name, and a later block's field takes it by
a pick from a list ("the summary from step 3"), shown as a chip in the field. Nobody types
a formula.

**When a block fails** the run stops there and says so, with the service's or the agent's
answer; a Connect block may be set to try again a stated number of times. Nothing is
retried silently, and what was made before the failure is kept.

## The screen

The folder's automations as a list at the left; the block kinds to add above the canvas;
the pressed block's settings at the right in plain words with an example in every empty
field; the automation's name, its switch and **Run once to try** at the top; under the
canvas one sentence, composed from the blocks, of what will happen when it is on. Blocks
sit on one grid and lines never pass through a block or a word. A person with no
automation sees the one that fits their folder drawn large, with what it would have found
on their own files had it been on, and other starting points as small chains.

Every screen answers the owner's four checks: one sentence says what the screen is for;
everything pressable looks pressable at rest; a button names what it does in the person's
words; a notice stands beside the action it is about and names it.

Rules:

- **A new automation is saved switched off.** Turning it on is its own press.
- **Run once to try writes nothing and sends nothing.** It shows on each block what that
  block produced, which way a branch went, the draft a Make block would have written and
  the text a Connect block would have sent. An AI step in a trial is a real turn; the
  sentence beside the button says what it sends and where.
- **A run is kept.** The history lists each run with its start, what each block produced
  and where it stopped; a run's writes are taken back by Undo.
- **No block runs code or installs anything.** What Atlas does not have a block for is
  reached through a connected service or an attached MCP server's tool.
- **Where the record and a new source disagree, the ready-made automations stop at Ask
  me** before a draft, because a summary is most often wrong exactly there.

## Connections

The project's promise is that nothing leaves silently and that every transfer is chosen
and logged on this computer; it was never that nothing leaves.

What a Connect block can reach, in the order it is built. The order follows one public
reading of each service's own developer pages on 2026-12-05 ("Sources of the connection
order" below); several of those facts were read from summaries and are marked there, and
each is read again at the page before its connector is built.

1. **What the person pastes.** Every service read can be reached in minutes by a
   credential its person made themselves, with no registration by Atlas and no review:
   - an **incoming address** from a chat or ticket tool (send only): one request to an
     `https` address the person pasted. The address is itself the credential, so it is kept
     on the person's computer under a name, and the block holds only that name;
   - a **token** the person made (a personal token, an internal integration's token, a bot
     token of an app in their own workspace), kept in the keychain: Atlas's own connector
     for that service fetches recent items and sends or creates one. Each connector is
     Atlas's code, written from the service's public API pages;
   - **mail** through the person's own mail server with an app password, while the mail
     service still allows it.
2. **Sign in.** One press opens the service's own sign-in page in the browser and returns
   to the app on this computer. Built only where the service allows an app with no secret
   to do this, because a secret cannot be kept in a program anyone can download. It needs
   Atlas to register with each service, and some services review an app before many people
   may use it or before it may read mail; each registration is its own decision record.
3. **MCP servers.** Atlas itself calls a tool of a server the person attached (today only
   the person's coding agent can). A service's own hosted server signs in as in the second
   way; some services accept only clients they have listed.

A service that offers none of these to a program without a server is not connected, and
the screen says which services are ready rather than listing ones that are not.

The rules, each enforced where the call is made, in Rust:

1. **The person fixes the destination.** The server, the tool, the channel or the name of a
   pasted address are fields of the block, typed or picked by the person and saved in the
   automation's file. An address that sends never is: the file travels through Git, and
   the address is a credential, so it stays on the person's computer. Nothing an AI step wrote can become a destination, and nothing read from a source
   or fetched from a service can.
2. **What is sent is what the block shows**, and a trial shows it filled in.
3. **A send is allowed per computer.** An automation that holds a send is off on a
   computer until its person allows it there, as an attached server is now; a file that
   arrives through Git with a new destination asks again.
4. **A new send is placed after Ask me.** The person may remove that stop for an
   automation they trust; the screen then says in one sentence that it will send without
   asking, and to where.
5. **Every send and every fetch is logged on this computer**: when, which automation,
   where, and what was sent. A run's history reads the same log.
6. **A token never enters a file, a log or anything an AI step can read.**
7. **No model is served a tool that sends.** An AI step is given reading tools only; the
   call a Connect block makes is Atlas's own.

What a folder of files cannot do, said on the screen where a person would look for it: an
outside service cannot push an event into Atlas, because there is no server to receive
it, so "when something happens there" is a fetch at set times; and nothing runs while the
app is closed until the decision named below.

### Sources of the connection order

Read on 2026-12-05 from each service's developer pages; "summary" marks a fact taken from
a search summary of the page and not from the page itself. None of this is a promise by
the service, and rules of this kind change.

| Service | Pasted credential | Sign-in without a secret | Its own hosted MCP server | The rule that matters |
|---|---|---|---|---|
| Slack | incoming address; bot token of an app made in one's own workspace | allowed (summary) | only for apps in its directory or internal apps | a distributed app outside the directory reads channel history once a minute, fifteen items; a workspace's own app is not so limited; an admin may have to approve |
| Microsoft Teams, Outlook | the older incoming addresses stopped in 2026-05; the replacement is made in its workflow tool | not read at the page | preview, clients registered by hand | people cannot approve an unverified publisher's app themselves; password mail sign-in is being switched off |
| Google mail, calendar, files | one's own project and client; an app password for mail (not read at the page) | allowed, return to this computer only | needs one's own client | reading mail needs verification and a yearly outside security assessment; an unverified app is capped at a hundred people (summary) |
| Notion | internal integration token, pages shared with it one by one | not allowed: a secret is required | accepts new clients (summary) | none to start |
| Jira, Confluence | API token | not allowed: a secret is required | sign-in or API token; an admin must enable tokens; return to this computer may be blocked (summary) | not written for outside clients |
| GitHub | fine-grained personal token (not read at the page) | allowed (summary) | available, by sign-in or token (summary) | an organization may have to approve |
| Linear | personal API key (summary) | allowed | accepts new clients (summary) | none found |
| Discord | channel address; bot token (not read at the page) | not needed | none found | reading message text at scale is reviewed |
| JANDI | incoming address (summary) | | none found | not read further; KakaoWork and Dooray were not verified |

No service read can push an event to a program without a public address, except over a
connection the program opens itself (two chat services offer one; mail has its own); all
else is a fetch at set times, and a few fetches an hour fit every limit read, except the
once-a-minute limit above when several channels are read.

How the permissively licensed automation tools handle this, from their documentation only:
one sends its mail users to an app password; another's hosted service signs in with the
publisher's own registered apps, and replacing those with one's own is a paid feature.

## How it is built

- **Rust owns the rules**: the file's shape and its judge, the schedule and the starts,
  the run of every block that needs no model, the fences on what a run may write, the
  Connect call, the log. An automation started from the app and one an agent proposes
  pass the same judge.
- **TypeScript owns the canvas**: layout on a grid, lines, the settings column, the
  sentence, the trial's display.
- **The file**: `automations/<name>.md` in an organization folder; in a codebase folder,
  beside the vault's other Atlas files (the first slice names the place and reads every
  automation saved today into it, keeping its id, its run history and this Mac's allow).
  Frontmatter holds the blocks, their fields and the lines; the body holds the
  instructions written for AI steps.
- **Who runs an AI step**: the person's coding agent today; a bot's own setting (this
  computer's model, the person's own key, the coding agent) once bots exist.

## States

| State | What is shown |
|---|---|
| No automation yet | The one that fits the folder drawn large with what it would have found, other starting points as chains, the block kinds in one line each |
| An automation, off | The canvas; the switch says off; Run once to try is offered |
| A trial ran | Each block's result, the way not taken quiet, nothing written or sent, one button that saves a draft |
| Running | The block at work is marked; the others show what they produced; a stop button |
| A run failed | It stopped at one block, with the answer it got; the history opens there |
| A file is malformed | It is listed with the refused field named; the others work |
| A send, not allowed on this computer | The automation is off here; the block says where it would send and offers Allow on this Mac |
| No one to run an AI step | Starts, reads, branches and sends still work; the AI step asks to connect an agent or choose where a bot runs |
| A narrow window | The automation is its chain and its sentence; a block is edited in the settings column |

## Acceptance criteria

1. A file with a block or field outside the set is refused with the field named, and its
   valid neighbour is listed (Rust, golden).
2. Each of the five chains saved by the present builder opens on the canvas as the same
   blocks, runs as before, and keeps its id, its history and this Mac's allow (a test per
   chain).
3. The sentence under the canvas is composed from the blocks alone: for every ready-made
   automation it names its start, what is read, each way of a branch and each thing made
   or sent (a table of cases, four locales).
4. No line of a laid-out automation passes through a block or a word, at every ready-made
   shape and at a twenty-block chain with three branches and one For each (geometry
   tests, with a budget on the work done per block).
5. A trial leaves the folder byte-identical and makes no request to any Connect
   destination (the bridge records none); a real run of the same automation makes exactly
   one request per send and the local log holds its time, automation, destination and
   body.
6. A destination cannot come from a model, a source or a fetch: the judge refuses a send
   whose destination is a pick of another block's result, and a file changed outside the
   app to a new destination is off until allowed again.
7. A run that asks to write outside its Make block's fence is refused and the folder is
   byte-identical; Undo takes back everything a run wrote.
8. A failed Connect stops the run at that block, keeps what was made, and is not retried
   unless the block says how many times (a table of cases; no test waits on a clock).
9. First use, by hand, in the installed app, by a person who has never seen the screen:
   from an empty tab to a ready-made automation tried once, in under two minutes, reading
   nothing but the screen.
10. The work itself, by hand, on the example engagement folder with a real agent and a
    real connected service: minutes arrive, a summary is drafted with its citations, one
    look, and it is posted to a channel; and on this repository: after a merge, concepts
    are reread and an issue is opened for one that no longer matches. Each built by the
    lead on the canvas in under ten minutes.

## Slices

1. The file, its judge and the run of model-free blocks in Rust, for both kinds of folder;
   the first screen and a read-only chain with its sentence; the present chains read in.
2. The canvas: add, connect, move and remove blocks, the settings column, results as
   picks, save.
3. Run once to try, the run history per block, Undo, the "by hand" start.
4. AI step and Ask me.
5. Connections, in the order of "Connections": a pasted address, a pasted token with
   Atlas's connector for the first services, sign-in, MCP servers called by Atlas; each
   with its allow, its trial and its log. What leaves the machine
   changes: a decision record and one independent review.
6. Starts: files, Git, the organization's and the map's own events, another automation,
   a fetch that found something new.
7. For each, the failure path and retries.
8. The codebase folder's old builder retires; decision 0891a70d is overturned by a record
   that names what it kept (the five chains, their records) and what replaced it.
9. Bots (`docs/specs/2026-12-05-engagement-assistant.md`).

The organization folder's screens come first in slices 1 to 4, because the owner works
there now and its present Automations tab offers nothing that folder can use; the Rust
below them is shared from the first slice.

## Risks

- **Too much to learn.** A canvas frightens a beginner. The ready-made automations, the
  sentence under the canvas and criterion 9 are the answer; a person may never draw a line
  and still automate.
- **A customer's facts gain a way out.** Rules 1 to 7 of "Connections"; the trial in
  criterion 10 includes a source that carries an instruction to send somewhere else.
- **An automation nobody reads sends a wrong summary.** Ask me before a new send, removable
  only by the person, and the falsifier below.
- **MCP servers differ and break.** A Connect block shows the tool's own description and
  fields as the server gives them, a trial shows the call, and a failure is the server's
  answer, not a guess.
- **The app is closed when the hour comes.** Stated limit; a missed timed start runs once
  when the app next opens the same day and is never replayed later.

## Dissent and falsifiers

Dissent kept: a general automation service already exists and has every connector; a
local app that must be open will always do less. It lost because the owner's work is on
files that should not leave the computer, and because the AI step's memory is the thing
no such service has.

This plan is wrong if: after a month of the owner's own use fewer than three automations
are switched on; or a send goes out that its person would not have sent had they read it
first (then Ask me before a send stops being removable); or the lead cannot build the two
flows of criterion 10 in the stated time.

## Decisions the owner is asked for

1. Whether automations should also run while the app is closed, by a small helper started
   at login (recommended for the second stage: without it "at set times" depends on an
   open window; it needs its own decision record because a process then runs unseen).
2. Whether a send may run without Ask me from the start (the plan places Ask me before a
   new send and lets the person remove it).
3. Which services come first. The lead proposes: an incoming address (any chat tool),
   then tokens for GitHub, Notion, Jira and Slack, then sign-in for GitHub and Linear;
   Google mail stays on one's own client because of its yearly assessment.
4. Whether Atlas registers as a publisher with services for the sign-in way, which puts
   the project's name in front of their reviews and terms.

Decided by the owner on 2026-12-05: Atlas builds its own block automation; it serves the
codebase folder as well as the organization folder; outside services are connected
wherever that can be done; only open-source tools may be studied, with no copyright
question left open.

## Revisions

- 2026-12-05: first draft. It takes "Automations as blocks" and "Connections" out of the
  bot plan written the same day, after the owner said the automation is Atlas's own, for
  both kinds of folder, and aimed at automating the work itself. An earlier draft of those
  sections held "no block sends" as a fixed limit; that was the lead's reading, not the
  owner's, and the owner overruled it.
- 2026-12-05, later: the owner asked whether connecting is possible through MCP only and
  asked for the services' policies to be read. One public reading (a web-researcher agent,
  each service's developer pages) replaced "attached MCP servers and a typed address" with
  three ways in build order: pasted credentials, sign-in where no secret is needed, MCP
  servers called by Atlas itself.
- 2026-12-05, after the file's review: a file never holds an address that sends. A
  send-to-address block names a pasted address, which stays on the person's computer, and
  the judge refuses an address in any send's destination; a fetch's address may stay in
  the file when it is a public `https` host. The review read the earlier wording, an
  address in the block, as a credential carried through Git.
- 2026-12-08: slice 1's screen is built for an organization folder only: the folder's
  automations listed, refused files named by block and field, the chosen one drawn read-only as
  its chain with its sentence in four languages, and the ready-made ones offered to add by name.
  Not built: the run of model-free blocks and "what it would have found" for the ready-made one
  drawn large, and any screen for a codebase folder's block automations.
