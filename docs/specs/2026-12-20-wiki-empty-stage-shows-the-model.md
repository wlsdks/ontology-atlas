---
title: The empty Wiki shows who writes it and how to ask it
doc_type: spec
status: draft
area: library
date: 2026-12-20
decisions: []
---

# The empty Wiki shows who writes it and how to ask it

**In one minute.** The empty Wiki leads with what a notes app cannot do here:
every page cites its source, is marked when that source changes, and can name
the parts of the code map it explains. A still, labelled example with a made-up
file shows exactly that, in the anonymous drawing's place. Below it, three
steps carry their real state: add documents; *who* writes the pages, by real
name, with what leaves the computer; how to ask, with the meaning model's state
and size. Writing and search are how, not the point (owner, 2026-12-20: Atlas
will not beat Obsidian or Notion as a document tool). A separate section
settles the owner's "one-click local model": it exists for search, not for
writing, and says what the next slice is.

## Person and moment

1. **Who.** The core person of decision 1c8b10e1 and the marketer's brief
   (2026-12-20, group A): a developer who hands changes to Claude Code or
   Codex. For them the Wiki is the door for documents behind the code: specs,
   tickets, design notes.
2. **Moment.** They open Wiki in a folder with no sources and no pages, before
   handing work to an agent, wanting it to read the PDF specs outside the repo.
3. **Observed.** Only the owner's words of 2026-12-20, relayed by the lead: the
   empty Wiki looks like a drop area; nothing shows that a model writes and
   searches it; he cannot tell whether his one-click local model ask was built.
   Nobody else has been watched on this screen; criterion 1 captures that.
4. **First time** sees the three steps, the example and the drop area. **Every
   day** never sees this stage (it shows only while the folder has neither
   sources nor pages, `use-library-index-column.ts:80`); their shortcuts are
   the Wiki's own and stay unchanged.
5. **For whom, remembered for what.** For the developer whose documents pile up
   behind the code: the pages that stay tied to the code map and say when their
   source changed. Owner, 2026-12-20, via the lead: "I don't think we can beat
   Obsidian or Notion as a document tool. We need specialized features in a
   different direction." So writing and meaning search are never the headline.

## Today

No policy brief was read: the brief named no repo-inspector, so
`pnpm decisions:find wiki empty` was run here. Binding: 52f7a576 (the anonymous
constellation heads the start column), narrowed by 8f921b06 (no backdrop behind
it); 68e79289 (Library is one Wiki); e4505512 (meaning vectors stay on this
computer, loopback only).

- **Capture** (`pnpm ui:look -- --route=/en/library --vault=<empty folder>`,
  1440 wide, faked app runtime): title "Add the documents you already have", the
  body "Your coding agent reads them and writes the wiki…", "No coding agent is
  connected yet…", **Connect an agent**, the constellation, the drop area with
  PDF, DOCX and XLSX glyphs, and the privacy line. Nothing names meaning search.
- **The stage lies on the local route.** It passes `agentConnected` only when
  `agent.route === "agent"` (`LibraryPage.tsx:385`, `:619`), and shows the
  no-agent line whenever that is false (`LibraryEmptyFolderStage.tsx:74`). The
  route is `local` when only a connect-by-address runner is saved, or when both
  exist and the person chose it (`use-library-agent.ts:123-125`,
  `compile-brain.ts:41-45`). So a person whose runner will write the pages reads
  "Your coding agent" and "No coding agent is connected yet".
- **Local writing reads only text formats.** `read_source_text` opens Markdown,
  text, CSV, TSV, JSON and HTML; PDF, Word, PowerPoint and Excel come back
  unread (`docs/features/library/workspace.md:792-794`). The drop area shows PDF
  and XLSX glyphs to everyone.
- **Meaning search reads Markdown only.** The desk line says "This folder has no
  Markdown files to prepare" and offers no setup when the count is zero
  (`features/vault-vectors/model/desk-line.ts:115`, `library.json` en line 7).
  The built-in model downloads 2,288,243,938 bytes and keeps 1,150,553,036
  (`src-tauri/src/llm/embed/builtin/pins.rs:19,25,36`); the size reaches the
  page as `downloadBytes` (`tauri-vault-vectors.ts:72`).
- **Sources-only folder** (capture at `/en/library` and `?tab=wiki` with one
  Markdown source): it opens on Sources (`library-preferences.ts:18-19`), whose
  shelf already names both writing paths. The question desk sits on the Wiki
  place (`LibraryPage.tsx:429`): one press on **Wiki** in the index column. The
  meaning setup line did not render in the faked runtime; in the app it is
  `MeaningSetupPress` on the desk (`LibraryQuestionDesk.tsx:379`). Unverified in
  the installed app.

## Patterns that already worked

1. **Empty states that carry status and a path** (NN/g, https://www.nngroup.com/articles/empty-state-interface-design/):
   the empty screen says what the system is doing and what each press does.
   Fails when the status misleads, as Atlas's local route does today.
   Borrowed: each step states its real state.
2. **Privacy labels before acting** (Kelley et al., SOUPS 2009; Apple,
   https://developer.apple.com/app-store/app-privacy-details/): one line of
   what leaves, read before the choice. Fails when self-declared and generic.
   New in Atlas: the line is chosen from the runner's loopback flag.
3. **Out-of-date marks from a dependency rule** (GNU make,
   https://www.gnu.org/software/make/manual/make.html#Rule-Introduction): a
   product is stale when an input changed. Fails by alarm fatigue. Borrowed:
   the explanation only; the hash mark exists.
4. **Worked examples** (Sweller and Cooper, *Cognition and Instruction* 2(1),
   1985): one complete example teaches faster than instructions. Fails when
   taken for the person's own data (52f7a576's falsifier). Borrowed: one
   labelled, made-up file.

## Problem and alternatives

Ranked by value to the person against cost: (1) who writes, the cause of the
owner's complaint and an untrue sentence on the local route, on every empty
visit; (2) meaning search unseen, useful only once Markdown exists; (3) the
local model question, answered here by honest state lines and by the section
below, since building a download is the largest cost.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| Status quo | none | none | Lost: the local route reads a false sentence; the owner cannot tell. |
| Three steps with real state, a still example in the drawing's place | names the writer and the meaning model before any press | copy, one new still figure; the drawing leaves | **Chosen** |
| Move the desk's moving meaning sample onto the stage | reuses a built part | shows search only, never writing or citations; nothing to prepare in an empty folder | Lost |
| A first-run tour over the Wiki | none of the stage changes | a tour is skipped and gone on the second visit (assumption) | Lost |

**Where this departs from the marketer's brief.** (a) The example is still, not
played like the meaning sample: motion carries state only
(`.claude/rules/design.md`) and the desk keeps the one moving sample. (b) Setup
is visible when empty, but its press appears only when the folder holds Markdown
files: before that a 2.3 GB download buys nothing. (c) "This format needs a
coding agent" becomes "stays unread": whether every coding agent reads PDF is
unverified. (d) The marketer's title words "wiki pages written from your documents" become the
example and the lede's citation and change mark, because the owner's direction
above puts writing below what a notes app cannot do. (e) Removing the drawing overturns the object clause of 52f7a576 as
narrowed by 8f921b06: **ESCALATE** to the lead (Owner question).

## Flow

1. When the person opens Wiki in a folder with no sources and no pages, Atlas
   shows the title and lede (citations, change marks, the map), the example,
   the three steps, and the drop area beside them.
2. While the agent check runs, Atlas holds step 2's line unseen in its place.
3. Once it answers, step 2 names the one that will write: the coding agent,
   with what goes through its service; or the runner's model, "on this
   computer" only when its address is loopback, else "at {host}", with what is
   sent and which formats stay unread. With nothing, it offers **Connect a
   coding agent** and **Connect a model on this computer** with equal weight.
4. When the folder holds Markdown files and the model is absent or cut off,
   step 3 states the size or what is kept, and its press opens the existing
   model dialog; only the dialog's **Download and prepare** downloads. With no
   Markdown files, step 3 states when meaning search can start and offers no press.
5. When the person drops files, today's copy flow runs; once a source exists,
   the folder leaves this stage for Sources.

## States

| State | Web | macOS app |
|---|---|---|
| Writer checking | Out of scope: the website opens no folder (local-first promise 2) | step 2 line held unseen; steps 1 and 3 usable |
| Coding agent writes | Out of scope: same | `start.steps.write.agent` + `leavesAgent`; drop area |
| Runner on this computer writes | Out of scope: same | `write.localHere` + `leavesHere` + `formatsLocal` |
| Runner at another address writes | Out of scope: same | `write.localRemote` + `leavesRemote` + `formatsLocal` |
| Both connected | Out of scope: same | the chosen one's title and line, then `write.alsoConnected` |
| Nothing connected | Out of scope: same | `write.none`; two links to Agents › Chat agents and Agents › Models with their notes |
| Meaning: no Markdown files | Out of scope: same | `ask.meaningNoFiles`, no press |
| Meaning: not set up | Out of scope: same | `ask.meaningNotSet`; **Set up search by meaning** opens the dialog |
| Meaning: model here, folder not prepared | Out of scope: same | `ask.meaningModelHere`; **Prepare N files** opens the dialog |
| Meaning: download cut off | Out of scope: same | `questionDesk.meaning.modelDownloadPaused`; **Continue the download** |
| Meaning: preparing | Out of scope: same | `questionDesk.meaning.preparing` (300 of 1,200 files) and the minutes left; the person keeps adding files |
| Meaning: ready | Out of scope: same | `ask.meaningReady` naming the model |
| Meaning: index off in Settings | Out of scope: same | `questionDesk.meaning.indexOff`; **Open Settings** |
| Meaning: status not arrived | Out of scope: same | step 3 line held unseen, height kept |
| Wiki pages, no sources | Out of scope: same | unchanged: `start.title`, `start.bodyWikiOnly` |

## Copy

English below; Korean in `/private/tmp/claude-501/s/274994076072/scratchpad/keep/wiki-empty-stage-ko.json`
(the builder writes both catalogues). New keys sit under `library.start`.

| Key | Where | English |
|---|---|---|
| `steps.title` | h1 of the empty-folder stage | Pages that cite their sources and show when those sources change |
| `steps.lede` | under the h1 | Each page can name the parts of your code map it explains, and stays Markdown in this folder beside the map. |
| `steps.label` | list label | How the wiki is written |
| `steps.add.title` | step 1 | Add documents |
| `steps.add.body` | step 1 | Specs, tickets and design notes from outside the code, in any format. |
| `steps.write.agent` | step 2 title | {agent} writes the pages |
| `steps.write.localHere` | step 2 title | {model} on this computer writes the pages |
| `steps.write.localRemote` | step 2 title | {model} at {host} writes the pages |
| `steps.write.none` | step 2 title | Connect a coding agent or a model to write the pages |
| `steps.write.body` | step 2 | Each sentence names the document it came from, and a page is marked when that document changes. |
| `steps.write.leavesAgent` | step 2 | What it reads goes through {agent}'s service. |
| `steps.write.leavesHere` | step 2 | Nothing leaves this computer, and each request is noted in this folder's log. |
| `steps.write.leavesRemote` | step 2 | What it reads is sent to {host}, and each request is noted in this folder's log. |
| `steps.write.formatsLocal` | step 2 | It reads Markdown, text, CSV, TSV, JSON and HTML; PDF, DOCX, PPTX and XLSX files stay unread. |
| `steps.write.alsoConnected` | step 2 | {other} is also connected; you choose when you write. |
| `steps.write.connectAgent` | step 2 link | Connect a coding agent |
| `steps.write.connectAgentNote` | under it | What it reads goes through that agent's service. |
| `steps.write.connectModel` | step 2 link | Connect a model on this computer |
| `steps.write.connectModelNote` | under it | Needs a model runner you install. Nothing leaves this computer; PDF, DOCX, PPTX and XLSX files stay unread. |
| `steps.ask.title` | step 3 | Ask by words or by meaning |
| `steps.ask.body` | step 3 | Every answer opens the passage it came from. Search by meaning also finds the same thing said in other words or another language. |
| `steps.ask.meaningNoFiles` | step 3 | Search by meaning reads Markdown files, so it can be set up once this folder holds some. Its model downloads once ({size}) and runs on this computer. |
| `steps.ask.meaningNotSet` | step 3 | Search by meaning is not set up. Its model downloads once ({size}) and runs on this computer; nothing from this folder is sent. |
| `steps.ask.meaningModelHere` | step 3 | The model is already on this computer; this folder is not prepared yet. |
| `steps.ask.meaningReady` | step 3 | Search by meaning is ready here, with {model} on this computer. |
| `example.label` | above the figure | Example, with a made-up file |
| `example.where` | source row | {file} · line {line, number} |
| `example.sourceLine` | source row | When a payment fails, the order stays pending for 30 minutes. |
| `example.pageTitle` | page row | Checkout |
| `example.pageSentence` | page row | A failed payment keeps the order pending for 30 minutes. |
| `example.describes` | page row | Explains on the map: {concept} |
| `example.concept` | value of `{concept}` | Checkout payment |
| `example.caption` | under the figure | If checkout-flow.md changes, the page is marked until it is written again from the new version. |

Reused unchanged: `questionDesk.meaning.setup`, `.prepare`, `.preparing`,
`.modelDownloadPaused`, `.continueDownload`, `.indexOff`, `.openSettings`, and
`questionDesk.sourceChanged` ("Source changed") as the example's mark.
`{size}` is `downloadBytes` formatted as the model dialog formats it. The file
name `checkout-flow.md` is the meaning sample's (`guide-script.ts:23`), so the
two examples read as one story. Retired once unused: `start.body`,
`start.agentFallback`, `start.noAgent`, `start.noAgentLink`.

## Edge cases

- **Zero / one / largest.** No Markdown files: no setup press. One file:
  "Prepare 1 file". The largest measured folder, 50,000 files (e4505512):
  "Prepare 50,000 files" fits one line at 1040 wide.
- **First run.** The agent check and the vector status each hold their line
  unseen until they answer, so no sentence swaps words.
- **Hangul.** Model names and hosts stay as typed; Korean folder names are NFC.
  Korean copy puts the vowel-form subject particle after `{agent}` and
  `{model}`, as `start.body` does today.
- **Moved, renamed or unreadable folder.** The Wiki's existing folder error
  wins; the stage is not drawn.
- **Two edits at once.** A drop while a copy runs keeps today's busy notice.
- **Offline.** The writer line still names the writer; the download fails in
  the dialog with its existing message, and step 3 stays "not set up".

## Out of scope

- The sources-only screen: it already names both writing paths, and the desk is
  one press away; a meaning line there waits for criterion 1's evidence.
- A per-file "stays unread" mark in Sources for the local route: needs the
  source list to know the brain (Later 2).
- A guide chapter for people searching "LLM wiki" (answer 5 below).
- The website: it opens no folder.

## Acceptance criteria

1. **Capture first.** Given an empty folder, `pnpm ui:look -- --route=/en/library
   --vault=<empty>` and `/ko/library` at 1440 and 1040×949, before and after;
   the owner, shown the after capture for ten seconds in the installed app,
   names what a page does that a note does not (cites, is marked, names the
   map), who writes the pages, and whether meaning search is set up.
   Installed-app walk.
2. **The local route tells the truth.** Given route `local` with a loopback
   `gemma4:12b`, then the stage reads "gemma4:12b on this computer writes the
   pages" and `formatsLocal`, and contains no "No coding agent". Fails today.
   `LibraryEmptyFolderStage.test.tsx`.
3. **Never "on this computer" off it.** Given an `https://` runner at another
   host, then the title and line name the host and the text holds no "on this
   computer". Same test file.
4. **Two equal doors.** Given nothing connected, then both links render with
   one control class and open `AGENTS_CHAT_ADDRESS` and
   `AGENTS_MODELS_ADDRESS`. Same test file.
5. **Setup only when there is something to prepare.** Given zero Markdown files,
   no setup press renders and the size shows; given one or more, the press
   opens `MeaningModelDialog`, and the faked bridge receives no download call
   until **Download and prepare**. `LibraryPage.meaning-setup.test.tsx`.
6. **Recovery.** Given a download cut off at 1.1 of 2.3 GB, then step 3 shows
   `modelDownloadPaused` and **Continue the download**, which opens the dialog
   where it stopped. Same test file.
7. **Still and labelled.** The example has no animation with motion on or off,
   carries `example.label`, and uses the same Source changed badge as the
   desk; the 1040×949 capture shows the stage without scrolling and
   `--audit` reports zero overflow and overlap.

## Risks

1. **The stage gets crowded.** Action in slice: the drawing, `start.body` and the
   no-agent line leave; each step is a title and at most two lines; criterion 7
   checks 1040×949.
2. **People drop PDFs on the local route and get nothing.** Action in slice:
   `formatsLocal` shows before anything is added. Probe: count unread files
   after a local Compile in criterion 1's walk.
3. **People still cannot tell.** Probe: criterion 1; if the owner cannot name
   both in ten seconds, the steps move above the drop area in one column.

## Later

1. One-press hookup of a runner already on this computer (section below). Next now.
2. "Stays unread" per file in Sources on the local route. Next if risk 2's count is above zero.
3. A wiki-writing check for local models. Next once slice 1 ships.
4. A meaning line on the sources-only screen. Next if criterion 1 shows people missing it.
5. **A page marked when the code behind it changes.** A page whose `describes:`
   names concepts gets the same mark when those concepts' cited code changes,
   not only its source document. True first: Recheck's per-concept "cited code
   changed" signal (ai-native spec, line 84) holds on real folders; most pages
   carry valid `describes:` (today the check only flags bad ones,
   `workspace.md:710-711`); and of 20 pages it marks, at least 5 are really
   outdated, or it cries wolf.
6. **A document sentence offered as evidence on a concept.** A cited page
   sentence that names a concept shows on that concept's panel as evidence to
   judge, never as accepted meaning. True first: the panel can show a cited
   passage with its source line; a person accepts each one; nothing settles by
   itself (ai-native spec, "attention only goes up").

## One-click local model: what exists, what waits

- **Exists.** Search: the built-in bge-m3 downloads in one press from the
  meaning dialog and runs only here (e4505512; `workspace.md:97-130`). It turns
  passages into numbers; it cannot write a page. Writing: a runner the person
  installs (Ollama, LM Studio, llama.cpp), connected by address in Agents ›
  Models; Compile then names it (`workspace.md:777-780`), text formats only.
- **Deferred.** A model Atlas downloads to *write* is Later 2 of
  `docs/specs/2026-12-17-ai-native-atlas.md` (lines 115, 241, 272): next "once a
  4B-class model passes" its criterion 2, a check that a model names the one
  outdated sentence on Recheck. No report of that check was found in
  `docs/experiments/` or the records; a 4B model failed as a judge before
  (19077fe5). That spec stands; this one does not overturn it.
- **What would have to be true.** Writing a page is a harder job than naming one
  sentence, so passing criterion 2 does not show a small model can write the
  wiki. Three things: (a) a wiki-writing check (Later 3): on 20 fixture sources,
  a model's proposals pass the local Compile contract (every citation anchor
  resolves inside the bytes read) on at least 16, with at most one unsupported
  sentence per page by two independent labellers; (b) its 3 to 4 GB loaded fits
  the shared-machine gate; (c) a decision on reading PDF and Office files, or
  "turn your PDFs into a wiki without anything leaving" stays false even after a
  download.
- **Recommended next slice.** One-press hookup: when a runner already answers on
  this computer, **Connect a model on this computer** lists its chat models and
  connects the chosen one in one press, with nothing downloaded. It is the
  "hookup" half of the owner's ask, needs no engine, and fits the loopback path.
  Whether Agents › Models detects a runner today is unverified (no such string
  in `messages/en/agents.json`).

**Owner's idea against this spec.** The owner proposed a one-click local model
download and hookup; this spec recommends the one-press hookup now and the
download only after the wiki-writing check. Evidence: no size has passed any
check, and the local route cannot read PDF. Falsifier: a 4B-class model passes
Later 3's check on 16 of 20 sources.

## Answers to the marketer's questions

1. Sources-only: one press (**Wiki**) to the desk, one to the meaning dialog;
   reachable, so no new entry there. The empty stage carries setup instead.
2. No writer: two equal links, each with what leaves (step 2, Nothing connected).
3. Yes: the runner's formats are fixed by its tool list, so `formatsLocal`
   shows before any file is added.
4. Separate: the stage's example is still, the desk keeps the one moving
   sample, and both use `checkout-flow.md`; they never share a screen.
5. Grow the wiki section of `docs/guide/atlas-compared.md` with the download
   pointer at its end; a chapter waits for the marketer's own falsifier.

## Owner question

May the empty Wiki drop the constellation (52f7a576, narrowed by 8f921b06) for
the still example? If no, the example waits under Later and the steps sit
beside the drawing.

## Revisions

- 2026-12-20: first draft.
