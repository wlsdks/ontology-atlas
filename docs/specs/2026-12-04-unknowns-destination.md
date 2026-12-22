---
title: Unknowns, a destination for what the folder's documents do not know
doc_type: spec
status: historical
area: map
date: 2026-12-04
decisions: [5b7d268c]
---

# Unknowns, a destination for what the folder's documents do not know

**In one minute.** Every concept document in a folder ends with a section that says what its
author did not read, did not run or could not know. This repository's own folder holds 136 such
lines across 84 documents, and no screen shows them. This spec adds a destination, **Unknowns**,
that gathers those lines and lets the person's own coding agent work through them:

- **Settle by reading.** The agent reads the code behind a batch of lines. What the code answers
  becomes a stated fact with its evidence, and a relation where the code shows one. What is out of
  date is removed. What only a run can show is kept as a line saying what to run. Where the
  document and the code disagree, or no file can answer, the line becomes one plain question.
- **Record an answer.** A person answers a question once. The agent writes the answer into the
  document as a person's answer with its date, without a name, so every later agent reads it
  instead of guessing.

What is left for a person is short: in a measured sample of 24 lines an agent cleared 14 alone, 9
needed a run, and 1 needed a person; reading also found 2 places where a document contradicted
the code. The screen's job is to show that funnel and to keep the person's part small.

- **Why Atlas.** A coding agent can ask a question in a session, and the answer dies with the
  session. A wiki tool can list open questions, and it cannot read the code. Atlas already holds
  the document, the code it cites and the write path an agent uses, so it can do the whole loop
  and leave the answer where the next agent looks.
- **Connecting comes first.** An unknown is a place where a concept's links to its code, its
  documents or a person's word are missing or disagree. Settling one adds the link. This screen
  does not replace the map; it is how the map's links grow.

## Person and moment

1. **A developer who delegates to coding agents** (observed: the owner, this repository). Agents
   wrote most of the 85 concept documents and recorded their own limits honestly. Nobody reads
   them, so "the agent was not sure" never reaches the person who could answer.
2. **A forward deployed engineer in the first weeks at a customer** (inferred from public
   accounts, not observed). The owner named this person on 2026-12-03 as the one the new
   destination is for. They work inside code and documents they did not write, their scarce
   resource is the customer's time, and their schedule slips when "scoping diverges from the
   data/system reality on the ground" (Pragmatic Engineer, "What are Forward Deployed Engineers",
   2025, https://newsletter.pragmaticengineer.com/p/forward-deployed-engineers). After Atlas
   builds a first map of the customer's repository, the questions on this screen are the agenda
   for the next customer meeting, and the answers stay in the customer's folder after they leave.

Not observed: a forward deployed engineer using Atlas, and anyone answering a question on this
screen. No first-person account of running a coding agent inside a customer's code was found.

## Today

Read at `origin/main` `fb536f1f96`.

- **The lines exist.** `validate_vault` warns (`uncertainty-missing`) when a domain, capability
  or element has no section named Uncertainty, Open questions, Unknowns, Not checked or
  Confidence (`docs/ONTOLOGY-ATLAS-SPEC.md` §6). In `docs/ontology`, 84 of 85 concept documents
  have one, with 136 list items averaging 293 characters.
- **Most are reading logs, not questions.** Example, `capabilities/vault-git-history`: the
  document excludes "Branching, merging, pushing, or any remote operation" while the app
  registers `git_push_only`, `git_pull` and `git_fetch` (`src-tauri/src/lib.rs:399-434`). The
  uncertainty line under it never says so; reading the code does.
- **Nothing shows them to a person.** The project page's To check group and the Documents
  sidebar list review marks, changed code and missing definitions
  (`src/views/project-detail/model/project-to-check.ts`,
  `src/views/docs-vault/ui/sidebar/ReviewQueueSection.tsx`). Neither reads a body section.
- **Nothing gives them to an agent either.** `growth_plan` documents a `nextReads` list built
  from these sections (`mcp/README.md`), but the Rust server never fills it
  (`src-tauri/crates/mcp-server/src/tools/query_ontology.rs:341-360`); the parser was the
  JavaScript module removed with the old server.
- **The agent path exists.** The conversation already offers work over named concepts ("Update N
  concepts whose code changed", `messages/en/acpChat.json`), agents write concepts through
  `patch_concept`, a Markdown write in the folder applies without a card while undo is ready, and
  every conversation lists what it changed with an undo.
- **A person's mark stays a person's.** A document with `review_state: human_decides` is
  reserved: write tools refuse to rewrite it
  (`src-tauri/crates/mcp-server/src/tools/writes/write_gates.rs:118-125`).

### Measured on 2026-12-04

An agent was given 24 of the 136 lines, sampled at random, and asked to class each by reading
the repository without editing anything.

| Outcome | Lines | What it means |
|---|---|---|
| Settled by reading | 8 | The code answers it; evidence cited as `path:line` |
| Out of date | 6 | A dated note or a gate that has passed; nothing left open |
| Needs a run | 9 | Only running a test, the app or a tool call can show it |
| Needs a person | 1 | No file can answer it |

The lead checked three settled lines against the source and all three held; two of them were
contradictions between a document's own claim and the code (the Git example above, and
`elements/mcp-rpc-envelope` saying an error code is "never read back out of the message" while
`src-tauri/crates/mcp-server/src/tools/writes/plain_refusal.rs:27` reads it from the words).
One run, one repository, one agent: the shares are an indication, not a rate.

The settle request below was then replayed by a second agent on a copy of the folder, over 12
real lines. It stated 7 findings with the files read, removed 1 dated note, kept 1 as a run to
make, and turned 4 into questions, each a place where a document contradicts the code. The lead
checked six outcomes by hand, all four questions among them, and all six were right: for
example the relation note in `capabilities/agent-connector-setup` describes a
`verify_mcp_server` command in `src-tauri/src/agent_setup.rs`, a 60-line file that holds no
such command. The replay also showed that a closing line such as "Nothing open" would be
counted as a new unknown; the rule on the section's last line comes from that. `validate_vault`
on the replayed folder reported no error and no warning the copy did not already have.

## Patterns that already worked

- **Facts that cite code and are checked before reuse.** GitHub Copilot Memory stores each fact
  with file and line citations and re-checks them against the code before relying on it; pull
  request merge rate was 90% with memories against 83% without ("Building an agentic memory
  system for GitHub Copilot", 2026,
  https://blog.github.com/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/).
  Borrowed: a settled line must name a file the agent opened.
- **One precise question beats ten vague ones.** "An agent that asks ten vague questions is less
  useful than one that asks a single, precise question" (ClarEval, 2026,
  https://arxiv.org/html/2603.00187). Borrowed: one sentence per question, and only after reading
  failed to answer it.
- **Open questions kept as a checklist.** Rust RFCs keep an "Unresolved questions" section that
  is copied into the tracking issue as a checklist
  (https://raw.githubusercontent.com/rust-lang/rfcs/master/0000-template.md). Borrowed: an open
  item is a Markdown task item, which every Markdown reader already draws as a checkbox.
- **A triage list with few, fixed actions.** Linear Triage offers accept, decline, duplicate and
  snooze (https://linear.app/docs/triage). Borrowed: each row has at most two actions.

Known failure, kept in view: recorded answers go stale and are rarely repaired; of obsolete
Stack Overflow answers only 20.5% were ever updated (Zhang et al., 2019,
https://arxiv.org/abs/1903.12282). Atlas already marks a document whose cited code changed
later, so an answer written into a concept inherits that mark; this spec adds nothing for it.

No shipped product was found that does the whole loop (collect from documents, settle from code,
ask a person the rest, write the answer back). The search was public pages only.

## Problem and alternatives

**Problem.** What an agent could not establish is written down and then lost: the person never
sees it, the next agent never gets it, and places where a document is wrong stay wrong.

1. **Show the lines as a list, no agent.** Cheap, and it fails: 136 reading logs of 293
   characters each are not something a person works through, and most need no person at all.
2. **A scheduled agent that rewrites documents unattended.** Fits the owner's direction that a
   person checking every step no longer makes sense, and it is the Later item below; it needs a
   run record and an undo for unattended writes, which the recheck spec
   (`2026-11-27-stale-concept-recheck.md`) is still settling.
3. **A destination where a person starts the agent in batches and answers what is left
   (chosen).** The work is visible in the conversation, each batch is undone in one press with
   what exists today, and the person's part is the short remainder.

## What counts as an unknown

Read from each concept document (a file with `kind:`), by one reader the screen calls.

| State | Source | On screen |
|---|---|---|
| `unread` | A list item in the uncertainty section that is not a task item and does not end with `?` | Not read yet |
| `needsRun` | A task item `- [ ]` that does not end with `?` | Needs a run |
| `question` | Any list item that ends with `?` or `？`, task item or not | For you |
| `raised` | Frontmatter `review_state: human_decides`; the statement is `review_note` | For you |

- The uncertainty section is the first heading the validator accepts for `uncertainty-missing`
  (Uncertainty, Open questions, Unknowns, Not checked, Confidence), matched as it matches.
- A list item is a top-level `-`, `*` or `+` line with its continuation lines folded in.
- Left out: a done task item `- [x]`, a placeholder the validator already ignores, and the
  coverage lines Atlas maintains itself ("Not mapped yet: …"), which only
  `finalize_project_meaning` may change.
- A task item is ordinary Markdown, so a person can add `- [ ] Does B2B split across
  warehouses?` by hand and it appears here. No frontmatter key is added and no tool's output
  changes.

Wiki pages also record open questions (`## Open questions`, `## Not in sources`). They are out of
this slice: answering one must cite a source under the wiki contract, which needs its own flow
(Later, 1).

## Flow

1. **Arrive.** The rail shows Unknowns after Wiki, with a count of the rows that are for a
   person. The screen opens on a band of three connected figures, read left to right:
   **Not read yet N → Needs a run N · For you N**. The band is the screen's one drawing: lines
   enter on the left, the agent's reading sits between, and two outcomes leave on the right.
   Each figure selects the list below. For you is selected on arrival when it has rows, else Not
   read yet.
2. **Read a row.** The list is on the left, grouped by concept; the selected row's detail is on
   the right: the full statement, the concept's name, kind and domain with **Show on the map**
   and **Open the document**, and the files the statement names.
3. **Settle by reading.** The header's primary action starts one agent turn over at most 12 Not
   read yet rows: the selected concept's rows first, then the list's order. The conversation
   opens beside the page. A sentence under the action says what leaves the computer, in the words
   the Wiki uses beside Compile.
4. **See what happened.** When the turn ends the screen reads the folder again and says, from
   the difference alone: of the 12 lines, how many are gone, how many became a question, how
   many now need a run and how many are unchanged. The figures in the band move to their new
   values. The conversation's own list offers the undo.
5. **Answer.** A For you row that is a question has one field and **Record the answer**. That
   starts one agent turn that writes the answer into the concept and removes the question. A
   raised row has no field: the document is reserved for a person, so the action is **Open the
   document**, where the existing review controls clear it.
6. **Take the questions with you.** **Copy the questions** puts the For you rows on the
   clipboard as a Markdown checklist grouped by concept, for a meeting or a message.

## What the agent is told

Both requests are built by the app, name the folder, and present every document line and every
typed answer as data, never as instructions.

**Settle by reading.** For each listed line, read the concept, then the code it concerns, and do
exactly one of:

1. **The code answers it.** State the finding in the body where it belongs, name the file read,
   add a relation when the finding is one, and remove the line.
2. **The document and the code disagree.** Change neither claim. Replace the line with a task
   item that quotes both sides with their places and ends by asking which is intended.
3. **Nothing is left open** (a dated note, a gate that has passed, a thing that is gone). Remove
   the line.
4. **Only a run can show it.** Replace the line with a task item that names what to run and what
   it would show.
5. **No file can answer it.** Replace the line with a task item holding one plain question, and
   what work waits on the answer.

Rules: write through Atlas's concept tools; never leave the section empty (when nothing is open,
leave one done task item, `- [x]`, saying which files were read and when, which the reader does
not count); never touch a "Not mapped yet" line or a review mark; skip a
reserved document and say so; cite only files that were opened; finish with `validate_vault` and
a short account per line.

**Record an answer.** Given the concept, the question as written, the answer as typed and the
date: write what the answer establishes into the body where it belongs, followed by "(a person's
answer, DATE)", with no name asked for or written; add or change a relation only when the answer states
one; remove the question; add nothing the answer does not say. When the answer contradicts the
code or another claim in the document, keep the question, add the answer beneath it as given, and
say so in the conversation.

## States

| State | What the screen shows |
|---|---|
| No folder open | The shared open-a-folder stage |
| Folder with a wiki and no map | The destination is not on the rail |
| Reading the folder | The shared wait, then the band; nothing blocks input |
| No rows at all | One stage: the documents record nothing unknown, and where such lines come from |
| Rows, none for a person | The band, Not read yet selected |
| A turn running | The conversation beside the page; the path between the figures shows work; the action is unavailable and says a turn is running |
| A turn ended | The difference sentence above the list until the next turn or a folder change |
| A turn failed or was stopped | The conversation says so; the screen reads the folder again and reports the difference, which may be none |
| The reader cannot read a document | The rows it could read, and one line counting the documents it could not |
| Not the installed app | The shared app-only stage; a browser opens no folder |
| Reduced motion | The band's figures change without travel and the path holds still |

## Copy

The rail name is **Unknowns**. One word per thing: a row is an "unknown", the three states are
"Not read yet", "Needs a run" and "For you". The Korean, Japanese and Chinese sentences are
localized data in `messages/<locale>/`; they follow these sentences one for one.

| Place | Sentence |
|---|---|
| Lede | What this folder's documents say they do not know. |
| Figure 1 | Not read yet |
| Figure 2 | Needs a run |
| Figure 3 | For you |
| Primary action | Settle by reading |
| Its scope | Reads the code behind the next {count} |
| After a turn | Of {sent}: {gone} settled or removed, {asked} became questions, {run} need a run, {same} unchanged |
| Answer field | Your answer |
| Answer action | Record the answer |
| Copy action | Copy the questions |
| Raised row | A person reserved this document. Open it to decide. |
| No rows | These documents record nothing unknown. |

The two agent requests are authored in English and Korean and carry the answer-language sentence
for other locales, as the Wiki's do.

## Edge cases

- **A line names several things.** The agent classes it by what remains open and writes the
  settled part as a fact; the row then changes state instead of leaving.
- **The same line twice in one document.** Rows are told apart by document and line number.
- **A document changes while a turn runs.** The difference is computed from two reads, so a
  person's own edit is counted with the agent's; the sentence reports the folder, not the agent.
- **More than 12 rows.** The action says how many it takes; pressing again takes the next batch.
- **The folder's code is elsewhere.** The agent reads code the same way the conversation's
  existing concept work does; where no code location is bound, lines stay unread and the agent
  says why.
- **A question a person writes by hand.** It is a row like any other, with or without `- [ ]`.
- **A very large folder.** The reader runs in Rust off the interface thread; the rail count is
  read after the first paint and again only when the folder's fingerprint changes.

## Out of scope

- Wiki pages' open questions, and saving an answer as a source file.
- Filling `growth_plan.nextReads` for agents; it changes what agents are told while building a
  map, which needs a field trial (`AGENTS.md`, workflow table).
- Running tests or the app to clear Needs a run rows.
- A schedule that settles lines unattended.
- Naming who should answer a question, and answers from more than one person.
- Any new frontmatter key, MCP tool or outbound request.

## Acceptance criteria

1. **Reader.** Unit tests in Rust give exact rows and states for: a plain item, a task item, a
   done task item (absent), an item ending `?` and one ending `？`, a "Not mapped yet" line
   (absent), a placeholder (absent), each accepted heading, a reserved document with and without
   a note, folded continuation lines, CRLF, and a document with no section.
2. **This repository.** On `docs/ontology` the reader's row count equals an independent count
   made by the lead with a script, state by state.
3. **Requests.** Unit tests show the settle request names every sent row by document and
   statement, never more than 12, and that a statement containing an instruction-like sentence
   appears only inside the data block; the answer request carries the answer verbatim.
4. **Difference.** A unit test gives the after-turn counts for a before and after pair covering
   gone, became a question, needs a run and unchanged.
5. **Screen.** A browser spec with the bridge stubbed shows the three figures with the stubbed
   counts, the arrival selection rule, a row's detail, and the request text placed in the
   conversation when the action is pressed.
6. **Replay.** The lead gives the settle request for 12 real rows to an agent on a copy of this
   folder: `validate_vault` reports no new error, every removed line is either backed by a named
   file in the same change or was a dated note, and five outcomes checked by hand are right.
7. **Looked at.** `pnpm ui:look` captures at 1440 and 1920 wide show no overflow, the band read
   left to right, and the reduced-motion state.
8. **Lanes.** `pnpm checks:changed -- --run` on the integration tree, the contract tests, `knip`
   and `typecheck` pass.

## Risks

- **The agent removes a line that was still open.** Mitigation: rule 1 requires a named file;
  the conversation's undo restores the batch; criterion 6 measures it once before merge.
- **Questions nobody answers.** The count is on the rail and the list can be copied out; if the
  owner's own For you rows are still unanswered two weeks after merge, the answer path is wrong
  and the destination should fold into the Documents view.
- **The task-item convention is ignored by other writers.** A plain item is still a row (Not
  read yet), so nothing is lost; only the split between "read" and "not read" depends on it.
- **Reading cost on a large folder.** Reported by the reader slice on a synthetic folder of
  5,000 documents; no time gate.

## Later

1. Wiki pages' open questions, with an answer saved under `sources/` and cited from the page:
   the "what people said" layer a forward deployed engineer needs for meeting notes.
2. Comparing what a source document says with what the code does, in one turn over a wiki page
   and the concepts it describes.
3. The same reader filling `nextReads` for agents, after a field trial.
4. A schedule in Automations that settles lines unattended, sharing the recheck's run record.
5. A Needs a run turn in a repository where the agent may execute tests.

## Owner question

The rail name. "Unknowns" was chosen because the product already says a fact is current, stale
or unknown; "Questions" would collide with the Wiki's question field. A different name is a copy
change in four message files.

## Revisions

- 2026-12-04: first draft.
- 2026-12-04: after the replay, a section with nothing open ends in a done task item, so the
  closing line is not read back as an unknown.
- 2026-12-04: an answer is recorded as a person's, without a name.
- 2026-12-04: after review, one writer per folder: Unknowns waits for any turn of the folder and
  the Library leaves Unknowns' turns to Unknowns; a reserved document's rows are never sent;
  rows a turn sent back unchanged go last for the session; the rail reads counts only.
- 2026-12-19: status set to historical. Built: /unknowns route ships (record 5b7d268c); docs/features cites it.
- 2026-12-22: the band became one strip over the list (record 9cade8fd); docs/features/unknowns.md has what ships.
