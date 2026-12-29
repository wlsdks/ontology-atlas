---
title: "For you: one place for what only you decide"
doc_type: spec
status: draft
area: product
date: 2026-12-19
decisions: [eea49c8a-cbbe-492e-a417-c85f1a9ba7f8, 37ad7ca2-e4bc-4da2-a0af-a31c35a8afaa]
---

# For you: one place for what only you decide

Slice 1 of `docs/specs/2026-12-19-agents-verify-facts.md` (decision `eea49c8a`). It gathers what
already waits for a person into one rail destination and changes no write, permission or
autonomy rule. The owner asked on 2026-12-19 for what a person must specially do to be a tab of
its own.

## Person and moment

- **Who.** The core person of decision `1c8b10e1`: a developer who hands changes to Claude Code
  or Codex. Several sessions ran overnight across worktrees; one ran in Atlas's own agent dock.
- **Moment.** They open Atlas in the morning and want to know, in one look, whether any agent is
  stopped waiting for them and what only they can decide, then go and decide it.
- **Observed.** Nothing yet: no capture or walk of this moment exists. Criterion 1 captures it
  before the build. The scene above is the direction spec's, not an observation.
- **Remembered for.** Atlas tells you in one look whether an agent is waiting on you, and what
  only you can decide.
- **Two people.** First visit: the page explains itself in one sentence and a calm day says what
  will arrive here. Daily: `g y`, Up/Down, Enter, and one count on the rail.

## Today

Five places hold what waits for a person; two carry no rail count.

| Source | Where it waits today | Category (direction spec) | Slice 1 |
|---|---|---|---|
| Atlas agent asks (permission cards) | the card in the dock that started the turn (`src/widgets/acp-chat-panel/ui/AcpPermissionCard.tsx`); held as `PendingPermission` (`src/features/acp-session/model/permissions/ask-permission.ts:19`); a turn's ask as `TurnRunAsk` with `since` (`src/features/work-run/model/turn-run.ts:23`); the dock publishes only agent and folder name (`src/features/agent-attention/model/chat-waits.ts:8`); the OS notification (`messages/en/agentAttention.json:5`). No rail count | by trigger (decision `620eb550`): instruction file, dot path, unlisted tool: 4; shell, outside the vault, other file type, `absorb_document`, undo not ready: 3; sixth removal (`standing-approval.ts:31`): 6; plan, investigation, rounds: 1 | In |
| Claude Code sessions waiting | Workshop rooms "Waiting for your approval / answer" (`docs/features/work-status.md:86`); no rail tile (`work-status.md:15`); read only while Work status is visible (`work-status.md:100`, `.claude/rules/surface-exceptions-workshop.md:45`); Atlas never reads the question and sends no answer (`work-status.md:137`) | unknown, since the ask is not read; treated as 3 | In, if the owner says yes (see Owner question) |
| Questions in concept documents | Unknowns' For you to decide bin: a line ending in `?` or in a `human_decides` document (`docs/features/unknowns.md:117`, `src/views/unknowns/model/unknown-figures.ts:7`); the rail counts them (`src/views/unknowns/model/use-for-you-count.ts:10`, `src/widgets/app-nav-rail/ui/AppNavRail.tsx:155`) | 5 | In |
| Concepts kept for a person | Recheck's Needs a decision: `review_state: human_decides` with the agent's note (`docs/features/change-briefing.md:49`, `src/views/change-briefing/model/recheck.ts:9`, `:24`) | 1 | In |
| Harness › Improve proposals | at most three, each with its evidence and Keep (`docs/features/harness.md:297`); rail count (`harness.md:342`, `AppNavRail.tsx:172`) | 4 | In |
| Recheck's code-changed, changed-after-review, file-gone, description-behind rows | `docs/features/change-briefing.md:42` | none: facts a verifier settles | Out until slice 2 sends abstentions |
| Unknowns' Needs a run, Not read yet | `docs/features/unknowns.md:116` | none: a run or a read settles them | Out |
| Organization rulings and drafts waiting | Today: accounts that differ, Drafts waiting (`docs/features/organization.md:51`, `:116`) | 5 and 3 | Today stays that folder's For you |

Counted on this repository's vault on 2026-12-19 with a script that approximates the reader: 144
uncertainty rows, 1 question, 0 `human_decides` documents. In the Unknowns sample, 1 of 24 lines needed a person
(`docs/specs/2026-12-04-unknowns-destination.md:82`). Codebase rail order:
`src/shared/config/destinations.ts:53`; shortcut letters `:157` (`y` is free).

## Patterns that already worked

1. **Claude Code agent view** ([docs](https://code.claude.com/docs/en/agent-view)): Ready for
   review and Needs input above Working; a row is a name, the question in one line and an age; a
   permission prompt is answered only by attaching to the session. Works because blocked work
   comes first and says what it asks. Fails: rows can flip state wrongly
   ([issue](https://claudeissues.com/issue/75878-docs-agent-view-needs-input-row-can-flip-back-to-working-after-a-turn-that-produ)),
   and it knows sessions, not meaning. Borrowed: blocked first, the ask in one line, age, the
   decision taken where its context is.
2. **GitHub mission control and session status**
   ([docs](https://docs.github.com/en/copilot/concepts/agents/coding-agent/agent-management),
   [changelog](https://github.blog/changelog/2026-03-26-agent-activity-in-github-issues-and-projects/)):
   one list across agents with a live state; the review happens in the pull request. Fails when
   every session asks for review and review turns into a ritual. Borrowed: a state per row, the
   jump to the evidence.
3. **Clinical alarm management** ([Joint Commission SEA 50](https://jointcommission.org/sea_issue_50)):
   alarm fatigue was the most common factor in alarm-related harm; the remedy decides which
   signals need a person. Borrowed: an admission rule. Fails when the rule loosens.

New in Atlas: agents stopped mid-turn and decisions about meaning in the person's own files
(kept concepts, questions, rule changes) in one list read on the computer. Like both outside
patterns it is a list with state, not a map.

## Problem and alternatives

**Problem (inference).** Each feature put its "needs you" where its own work happens. A person
must visit Unknowns, Recheck, Harness, Workshop (no tile) and every dock to learn whether anything
is theirs, so a blocked agent can sit unseen and a question waits until someone happens by. The
cause is structure, not the person. The substitute is Claude Code's own agent view plus OS
notifications, which already show Claude Code sessions and nothing about meaning.

| Option | Value | Cost | Verdict |
|---|---|---|---|
| A. Status quo: counts per tile, notifications | none new | none | Lost: five places, notifications vanish once dismissed |
| B. New rail destination `/for-you`, first on a codebase rail | one look, one count | one route: decision fragment, `docs/ARCHITECTURE.md`, a feature doc; one tile | **Chosen** |
| C. A tab inside Recheck | no route | Recheck needs a repository and is about code drift; agent asks would hide under "Recheck" | Lost on naming and reach |
| D. Reuse `/today` for codebase folders | no route | one address with two meanings by folder shape; the owner named it For you | Lost on clarity |
| E. A line in the map's top chrome | seen daily | the map becomes the audit surface; crowds it | Lost on fit |

`/for-you` is not a retired route (`.claude/rules/forbidden.md`). **Removed to pay for it:** the
Unknowns and Harness tiles lose their counts; For you's tile carries the one count. Harness still
opens Improve while proposals wait. Reversal: restore the two badges.

**Deadlines: none in slice 1.** Nothing proceeds without a person yet (`620eb550` and Unknowns
are unchanged), so a deadline would promise an action that never fires. A row shows how long it
has waited instead. Deadlines arrive with the dial (slice 3), never for categories 3 and 4.

## Flow

1. When the person opens the app on a codebase folder, the rail's first tile, For you, shows one
   count: the rows waiting. Unknowns and Harness show none.
2. When they press it or `g y`, Atlas opens `/for-you`: title, one sentence, a head line with the
   count and the longest wait, then **Agents stopped for you** (longest wait first) and
   **Decisions waiting** (kept concepts, then questions by concept, then Harness proposals). The
   first row is selected. From 1100px of the page's width the detail stands at the right; below,
   it opens under its row.
3. When they move with Up/Down or click a row, the detail shows what is asked, the agent's
   recommendation line, the evidence (at most five chips, the rest counted) and one action. The
   recommendation is what the source already holds: an Atlas ask is its own request, with the
   person's request that started the turn as evidence; a kept concept shows the agent's note; a
   Harness proposal shows its note and figure; a question and a Claude Code session hold none.
4. When they press the action or Enter, Atlas opens where it is decided, already selected: the
   conversation on the screen that started it with its card in view; Unknowns with the line
   selected; the document with its review controls; Improve with the proposal; Workshop with the
   room outlined. For you decides nothing itself.
5. When they decide there and come back, the row is gone and the selection moves to the next row.
6. When an agent starts or stops waiting while For you is visible, its row enters or leaves with
   one 200 ms fade and height change; nothing pulses or glows.
7. When the evidence is missing, the row says so: a source without a recommendation shows the
   fixed line for it, never an invented one; a Claude Code row says Atlas does not read its
   question. When the row's thing is gone at the press (answered elsewhere, session ended), Atlas
   opens nothing, says so in a toast and redraws the list.
8. When one source cannot be read, the other rows draw and one line under the head names it.
9. In an organization folder `/for-you` opens Today with a notice; the rail shows no For you.

## States

| State | Web | macOS app |
|---|---|---|
| Any state on the website | App-only page (`appOnly.title`, `appOnly.body`); next: its download action | Out of scope — the app never shows the app-only page |
| No folder | Out of scope — the website opens no folder | Open-a-folder stage titled `forYou.noFolder`; next: choose a folder |
| Reading, first time | Out of scope — no folder | Shared wait; later reads keep the screen until the answer |
| Calm day (zero rows) | Out of scope — no folder | One sentence, `forYou.calm`; no group headings; the privacy line |
| Rows waiting | Out of scope — no folder | `forYou.head`, groups, list and detail; next: the row's action |
| A source not read | Out of scope — no folder | Rows from the rest; `forYou.notRead.*` under the head with its link |
| Folder unreadable, moved or renamed | Out of scope — no folder | Shared failure or missing-folder stage; next: retry or choose again |
| Organization folder | Out of scope — no folder | Today opens with `forYou.organizationRedirect` |
| Bundled example | Out of scope — no folder | Out of scope — the example has no agents; no tile |
| Windows or Linux | Out of scope — no folder | Same page without Claude Code rows; no notice (the platform never had them) |
| Largest measured vault (144 rows, 1 for a person) | Out of scope — no folder | One row; each group draws 40 and **Show 40 more** |

## Copy

All new strings go in `messages/{en,ko}/forYou.json`, except the tile in `navRail.json`; the build slice adds the catalog with its ja and zh files and registers the namespace, since a catalog cannot land before both. The Korean
label of the tile and title is the owner's; the Korean of every key lives only in `messages/ko/`.

| Key | Where | English |
|---|---|---|
| `navRail.forYou` | rail tile | For you |
| `navRail.hints.forYou` | tile hint | What only you can decide, from every agent and screen |
| `navRail.forYouBadge` | tile count, read aloud | {count, plural, one {# thing waits for you} other {# things wait for you}} |
| `forYou.title` | page title | For you |
| `forYou.lede` | under the title | What only you can decide right now. Each row opens where you decide it. |
| `forYou.head` | head line | {count, plural, one {# waits} other {# wait}} · the longest for {age} |
| `forYou.calm` | calm day | Nothing waits for you. When an agent stops for a decision only you can make, it appears here. |
| `forYou.privacy` | page foot | Read on this computer. Nothing is sent and no file is written. |
| `forYou.noFolder` | no-folder stage | Open a folder to see what waits for you |
| `forYou.groupStopped` | group heading | Agents stopped for you |
| `forYou.groupDecisions` | group heading | Decisions waiting |
| `forYou.waited` | row age | waiting {age} |
| `forYou.ask.execute` | Atlas agent row | {agent} wants to run a command |
| `forYou.ask.edit` | Atlas agent row | {agent} wants to change {target} |
| `forYou.ask.delete` | Atlas agent row | {agent} wants to delete {target} |
| `forYou.ask.read` | Atlas agent row | {agent} wants to read outside this folder |
| `forYou.ask.other` | Atlas agent row | {agent} asks before it goes on |
| `forYou.ask.evidence` | detail | Asked while working on: “{request}” |
| `forYou.session.approval` | Claude Code row | Claude Code waits for your approval in {worktree} |
| `forYou.session.answer` | Claude Code row | Claude Code waits for your answer in {worktree} |
| `forYou.session.unread` | Claude Code detail | Atlas does not read what the session asks. Answer it in the terminal or app it runs in. |
| `forYou.kept.title` | kept concept row | {concept} is kept for your decision |
| `forYou.kept.note` | detail | The agent's note: {note} |
| `forYou.kept.noNote` | detail | No note was left with it. |
| `forYou.question.noAdvice` | question detail | The agent left no recommendation with this question. |
| `forYou.harness.title` | Harness row | A change to what Claude Code reads at every session start |
| `forYou.action.conversation` | action | Open the conversation |
| `forYou.action.workshop` | action | Show in Workshop |
| `forYou.action.document` | action | Open the document |
| `forYou.action.unknowns` | action | Answer in Unknowns |
| `forYou.action.improve` | action | Review in Improve |
| `forYou.more` | group foot | Show {count} more |
| `forYou.gone` | toast | This was settled elsewhere, so nothing opened. |
| `forYou.notRead.sessions` | partial line | Claude Code sessions could not be read just now. Workshop shows why. |
| `forYou.notRead.harness` | partial line | Harness proposals could not be read just now. Harness shows why. |
| `forYou.notRead.vault` | partial line | The documents' questions could not be read just now. Unknowns shows why. |
| `forYou.organizationRedirect` | notice on Today | In an organization folder, what waits for you is on Today, so this opened Today. |

A question row's title is the line as written; a Harness row's recommendation and evidence reuse
Improve's own kind and figure strings (`messages/en/harnessImprove.json`).

## Edge cases

- **Zero:** the calm sentence. **One:** the same layout, "1 waits". **Largest measured:** 1 row
  on this vault; nothing larger is measured, so each group draws 40 at a time.
- **A kept concept with open questions:** one row; its questions sit in its detail, not as rows.
- **First run:** the rail shows For you; `/` still opens the map or first-run, unchanged.
- **Hangul:** questions, names and worktrees draw as written, wrap with `break-keep`; Workshop's
  60-character cut never splits a syllable.
- **Moved, renamed or unreadable folder:** the shared stages; no row survives a folder switch.
- **Two edits at once:** another writer settles a question while it shows: the next folder read
  removes it; a press on it before then gets `forYou.gone`.
- **A wait in another folder:** not listed; the OS notification still names it. **Offline:**
  unchanged; nothing here uses the network.

## Out of scope

Each item of Later is out of scope for the reason given there. Beyond them:

- A persistent log of wait time and overrides: a new store beyond local-first promise 3.
- For you in an organization folder: Today already holds its rulings and drafts.
- The bottom bar below `lg` and the bundled example: neither has agents waiting.
- Unknowns' Needs a run and Not read yet lines: a run or a read settles them, not a person.

## Acceptance criteria

1. *Before and after.* Given the owner's installed app after an overnight run with an Atlas
   agent ask, a Claude Code session waiting and an open question, when the morning is captured
   before the build, then it records every screen opened to find them; after the build the same
   walk reaches all three with one press. Check: installed-app walk, captures attached to the PR.
2. *Admission.* Given a folder with a code-changed recheck row, a Needs a run line, a Not read
   yet line, a question line and a `human_decides` document holding two questions, when For you
   reads it, then exactly two rows appear (the question and the kept concept, its questions in its
   detail), and the folder is byte-identical afterwards. Check: a model test beside the gathering
   rule and an e2e spec `tests/e2e/for-you.spec.ts`.
3. *Atlas agent ask.* Given the stand-in agent asking to run a shell command, when For you is
   open, then within 1 s a row "wants to run a command" stands first with its age; its action
   opens the conversation with the card in view; after a reject there the row is gone without a
   reload. Check: `tests/e2e/for-you.spec.ts`.
4. *Claude Code session.* Given a Claude Code session waiting for approval in a worktree of the
   open folder's repository, when For you is visible, then its row appears within 10 s; when
   neither For you nor Work status is visible, `claude agents` is not run. Check: a test beside
   `src-tauri/src/work_status/agent_sessions/tests.rs` and the installed-app walk.
5. *One count.* Given three rows, then For you's tile reads 3 and the Unknowns and Harness tiles
   carry no count. Check: `src/widgets/app-nav-rail/ui/AppNavRail.test.tsx`.
6. *Calm day.* Given zero rows, then the page shows `forYou.calm` and the privacy line and no
   group heading. Check: a component test and a dark-mode capture.
7. *Folder shapes and the website.* In an organization folder `/for-you` opens Today with
   `forYou.organizationRedirect`; in a plain browser `/for-you` is the app-only page. Check: a
   route test.
8. *Recovery.* Given the Harness read failing, when For you opens, then the other rows draw with
   `forYou.notRead.harness`; when the read succeeds again on the next folder read the line goes and
   the proposals appear. Check: a component test with a failing then passing source.

## Risks

1. **It becomes another approval queue.** Rows pile up and the person clears them unread. Slice 1
   action: the admission rule (criterion 2) keeps verifier work out, and the head line shows the
   longest wait. Probe: the owner's seven-day dogfood counts rows per day, the longest wait, and
   answers that went against the agent's request; above 10 rows a day, or most answers matching
   the request, means the rule or the dial must change.
2. **Nobody opens it.** Claude Code's agent view and OS notifications stay the habit. Slice 1
   action: the rail's one count and `g y`. Probe: in the dogfood, which the owner opened first each
   morning; if agent view always wins, For you's value is meaning rows only and its tile moves
   below Map.
3. **Rows without a recommendation.** Questions and Claude Code rows carry none, so the person
   rebuilds context. Probe: the share of rows with a recommendation; under half makes "an ask
   carries its recommendation" a requirement of slice 2's brief, with a field trial.

## Later

1. Answer in place for questions and Atlas asks; next once criterion 1 shows the jump costs presses.
2. Recheck abstentions and verifier disagreements as rows; arrives with slice 2.
3. Deadlines for reversible rows and the dial's policy row; arrives with slice 3, never for 3 and 4.
4. For you as the app's landing when rows wait; next if the dogfood shows it opened first daily.
5. Atlas asks on Today in an organization folder; next when an organization turn waits unseen.
6. Codex waits; next when Codex exposes a session state Atlas can read offline.

## Owner question

Answered yes on 2026-12-19 (decision `37ad7ca2`): Claude Code's session list may also be read while
For you is visible, under the fifth exception's sandbox, fields and denied network. Claude Code rows
stay in slice 1; the exception's When row changes with the build slice's code.

## Revisions

- 2026-12-19: first draft, from the direction spec, decision `eea49c8a` and the owner's request
  for a tab of its own.
- 2026-12-19: the owner answered the session-list question yes (`37ad7ca2`); Claude Code rows
  stay in slice 1.
- 2026-12-19: built (decision `5439c250`). `forYou.ask.delete` reads for both a file deletion and the
  over-budget removal of concepts, since one action covers both. The page's head line counts Claude
  Code sessions; the rail's count leaves them out, since their list is read only while For you or
  Workshop is visible. Motion uses `--motion-base` (180 ms), the ramp's step nearest 200 ms.
- 2026-12-19: design review and criterion 3. Motion stays at `--motion-base` (180 ms), not the
  200 ms of Flow step 6. The calm sentence is hidden while a source failed, since that source may
  hold rows. With only document rows (no start time) the head line is the count alone
  (`forYou.headCount`). `forYou.ask.delete` stays one sentence for a file deletion and a concept
  removal; its Korean names the target as a file, so no particle depends on it. Workshop rows
  open Workshop without selecting the room, since it takes no room address. A question row opens
  Unknowns on its line through a new `?line=<slug>:<line>` address, read once and dropped. Rows
  name concepts as the map does (`display_<locale>`, `display`, title) with the domain's name on
  the second line, read by Rust with the rows. A failed source's line links to the screen that
  shows why. A screen whose conversation waits on a card opens that conversation on arrival, so a
  row's action shows the card (criterion 3).
- 2026-12-19: second design review. The rail glyph is a tray holding one thing that waits, not
  Today's calendar (read as a schedule) and not a person (read as an account, which Atlas has
  none of); no point of its own, since the rail's count badge marks the waiting. The dock opens
  once per folder and door; one the person closes stays closed. Opening it adds the dock at the
  map's right inset without moving the page; the card takes focus on Reject as every card does when
  it appears, so Enter never accepts. The Korean head line matches the page's plain tone
  (`messages/ko/forYou.json`, `headCount`).
- 2026-12-19: merged with the navigation renames (decision `25afd00f`,
  `docs/specs/2026-12-19-nav-names-ade.md`). For you leads the work group (For you, Workshop,
  Review, Git), since that decision set the rail to lead with Map and Harness. Unknowns became
  Review's Unverified tab, so a question row opens `/changes?view=unverified&line=<slug>:<line>`;
  `/unknowns?line=` still redirects there with its line.
- 2026-12-20: rebuilt as a decision stage, renamed Your turn. Flow step 4 now reads:
  For you decides only Not now itself, on a Harness proposal (N or its button, with Undo in a
  toast), through Improve's own dismiss and restore; every other decision still opens where it is
  made. The queue (27rem) holds three groups, Agents stopped for you, Questions to answer and
  Claude Code habit proposals, with each row's age in a right-aligned column weighted by age and a
  stopped agent always strongest; J and K move beside Up and Down. The stage shows one decision:
  who and how long, the ask, the thing that would change, what yes and no each do with each
  button under its own consequence, and one evidence line. The lede and the pinned decision bar
  are gone; the calm page shows working sessions, open questions, the last habit check and
  Improve's recent decisions.
- 2026-12-20: For you presses Improve's Keep itself (decision e454cf78).
- 2026-12-21: `AppNavRail.test.tsx` was removed in the rendered-test trim (decision e8d44581); which tiles carry a count is checked by the browser specs.
- 2026-12-22: labelled Needs you in all four locales (decision `6dbe4b61`) and laid out again. The queue and
  the open item each run the window's full height. A question's stage now shows what its document
  says: definition, what it leaves out, its unverified lines, what it covers and its code path,
  read by Rust with the row (`documents` in `for_you_rows`). A proposal's evidence stands open. A
  short item is one centred card. The item stays beside the queue at every app width. Answering on
  this page is not built; it is the next slice and needs its own decision.
- 2026-12-30: rebuilt around the one question at hand (decision `2026-12-30-needs-you-asks-one-thing-at-a-time`).
  Memory proposals left the page, its count and its queue; the calm page keeps one line that leads to Improve. Every
  item is one column: who asks, the ask, the answer, then what stands behind it. Rows are titled by their document or
  worktree. The Korean label now means "things to answer".
