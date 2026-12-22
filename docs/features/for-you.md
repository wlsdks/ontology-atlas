---
title: For you
doc_type: feature
status: current
area: product
routes: [/for-you]
---

# For you

For you lists, in one place, what only the person can decide in the open
folder. A stopped Atlas agent's command or read outside the folder, and a memory
proposal, are answered here; every other row opens the screen where it is decided.
The plan and its acceptance criteria live in
[the spec](../specs/2026-12-19-for-you-tab.md); the route is decision
`5439c250`. Its tile and page title read **Needs you** (decision `6dbe4b61`; before 2026-12-22
Needs input), and the waiting count stays on its tile.

## What you can do

- Press the first tile of the rail's work group on a code folder, or `g y`.
  The title bar says in a sentence what waits,
  by kind: stopped agents first, then questions, documents to decide and
  memory proposals, and how long ago the oldest decision began when no agent
  is stopped and a row's source says when it began.
- Read the queue on the left, from the title bar to the window's foot, in three groups with their
  counts:
  **Agents stopped for you**, the longest wait first (an agent in one of
  Atlas's docks stopped on a permission card, and a Claude Code session
  waiting for approval or an answer in a worktree of the folder's
  repository); **Questions to answer** (concepts kept for a person,
  `review_state: human_decides`, then the questions the documents ask, by
  concept); **Claude Code memory proposals** (Harness › Improve's proposals,
  each titled by its kind with one fact under it, a number with its noun).
  Rows wrap rather than truncate. A right-aligned age column draws a
  week-old row strongest and a row under a day faintest; a stopped agent is
  always the strongest, under a "Stopped" label on its group's line. When
  every proposal came from a check on one day, the group's line says that age
  once and the rows carry none. Questions carry no age; the group draws three
  of them, then forty more at each press. With no agent stopped and Claude
  Code sessions working, the queue's foot says how many work, above the line that the page sends
  nothing off this Mac.
- Move with J and K, Up and Down, or a click. The selected row opens into a grey sheet that fills
  the rest of the window, beside the queue at every app width; each side scrolls on its own and the
  button stays in view. A long question runs from the top of the sheet in columns. Everything
  short (a proposal, a stopped agent, a session, a question whose document holds 1,300 characters
  or fewer) is one centred card with its button inside.
- A question or a kept concept shows what its document says, whole: the definition, what it leaves
  out, its unverified lines, what it covers and the code file it starts in. A part the document
  lacks draws nothing. Its place on the map opens from beside its path.
- A memory proposal shows its note with the file it would go into, then its evidence at once: the
  whole finding, up to five sessions and what the note adds to every session start.
- A stopped Atlas agent shows the whole command and the folder it runs in, or the file it asked
  for, the task it was given and what allowing or rejecting does. Its age moves each minute, in
  amber here and in the queue.
- Allow once or Deny a command, or a read outside the folder, on its card. Each button says what it
  does, and Allow says that a command that ran cannot be undone. One press sends that request's own
  `allow_once` or `reject_once` (`chatWaits.respond`), never `allow_always`: the row leaves, a toast
  says what was answered with no Undo, and focus stands on the next row. Enter on the row only
  focuses Deny, and Esc goes back to the row. For 400 ms after an answer, or after a row leaves by
  itself, and until a held Enter comes up, no press answers. An answer that did not go keeps the row
  and both buttons and says so.
- A command Rust did not read whole (`readCommandLine(command).whole`), a write, or a change to
  review has one button, Open the conversation, where its card answers it.
- A Claude Code session shows its worktree with branch and folder, what it waits for and for how
  long ("over", since Atlas only knows when it first saw it waiting). Atlas does not read what it
  asks.
- Press Enter or Keep on a memory proposal's stage to keep it: Improve's own
  Keep (`harness_improve_keep`, the kind and the locale only) writes the note
  and its index line, the row leaves, and a toast says
  "{title}: kept in {file}." with Undo, which runs Improve's own Undo and
  brings the row back. A Keep Rust refuses (a file changed since the check)
  writes nothing: the row stays with the reason in one line. Where Improve
  itself would show no Keep (several memory folders and none chosen, managed
  settings, or no check yet) the button is Open in Improve, as Enter is.
  Decision `e454cf78`.
- Press Enter or the stage's first button on any other row, or Open the conversation on a
  request's card, to open where it
  is decided: the conversation on the screen that holds the card, the
  document, Review's Unverified tab, or Running. A question's second button shows its
  concept on the map. A row settled elsewhere before the press opens nothing,
  says so in a toast and is read again. A document's row is read again before
  it opens; leaving the page or pressing another row meanwhile cancels it.
- Press N, or Not now on the stage, to set a proposal aside: the row leaves,
  the next row is selected, and a toast offers Undo. Improve records it, so
  Improve shows the same state. N does nothing on other rows, in a text
  field, under a dialog or while an input method is composing; Enter neither.
- Come back after deciding: the row is gone and the selection stands on the
  row after it. A row that arrives or leaves while the page is open opens or
  closes once in height and opacity; nothing pulses.
- When nothing waits the page says so in one sentence and shows what is
  known in three more, each with its figure set stronger: the Claude Code
  sessions working, with each worktree by a dot and its name; no open
  question among the folder's documents; the last check of Claude Code sessions. Beside them,
  Improve's recent decisions, each by a verdict word and one sentence: a
  judged change's figure before and after and which way it went, a watched
  one's sessions left, a put-off one's return. The line under the queue says
  the page sends nothing off this Mac and files change only at a button.

## Where it lives

- Route: `src/app/routes/$locale/_app/for-you.tsx`; in an organization folder
  it opens Today with a toast (`ForYouUnlessOrganization`), and the website
  shows the app-only page there, as at every app address.
- Page and rows: `src/views/for-you/` (`model/for-you-row.ts` orders the
  groups, `model/use-for-you-sources.ts` reads each source, `model/use-whole-commands.ts` asks Rust
  which commands show whole, `model/use-press-guard.ts` holds a press off the item that replaced the
  one it was meant for, `ui/AskStage.tsx` draws a request, `ui/ForYouView.tsx`
  holds the queue, the stage and the keys, `ui/ForYouQueue.tsx`,
  `ui/ForYouStage.tsx` and `ui/ForYouCalm.tsx` draw them, and
  `ui/harness-text.ts` reads Improve's catalogue as Improve does).
- Atlas asks: `chatWaits` (`src/features/agent-attention/model/chat-waits.ts`),
  published by each dock's conversation panel; only waits of the open folder
  are listed.
- Documents' rows: `for_you_rows` and the counts-only `for_you_row_count`
  (`src-tauri/crates/vault-document/src/for_you.rs`), read again when the
  folder changes on disk. What a row's document says comes with the rows, once per document
  (`row_document.rs`); the count reads none of it.
- Claude Code sessions: `useAgentSessions`
  (`src/shared/lib/work-status/use-agent-sessions.ts`), asked only while the
  page is visible and the session-list switch is on, under the fifth exception
  of `.claude/rules/surface-exceptions-workshop.md` (decision `37ad7ca2`). For
  you takes a session's state, its worktree and when it first saw it waiting.
- Improve's proposals, kept changes, Not now list and last check:
  `useHarnessImprove` on `useHarnessRepository`, read again on every Improve
  change and every folder read. Not now, Keep and their Undos are Improve's
  own `dismiss`, `restore`, `keep` and `undo`; whether Keep is offered is
  Improve's own condition (`improveOffersKeep`). The quoted note is Improve's
  `rules.<key>.body`, the text Keep writes (a Rust test holds the two equal).
- The rail: `AppNavRail` draws one count on For you's tile, the open asks and
  documents' rows (`useForYouCount`) plus Improve's proposals. Review and
  Harness draw none; Harness still opens Improve while proposals wait.

## Limits

- A question is not answered here yet: the button opens Review, where the answer is written and
  the agent puts it in the document.
- A Claude Code row has only the age since this page first saw it waiting,
  and that clock is For you's own: Running's wait clock
  does not continue across the two pages. Atlas never reads what the session
  asks.
- The rail's count leaves Claude Code sessions out, since their list is read
  only while For you or Running is visible; the page's head counts them.
- Sessions open Running without pointing at the row: Running takes no
  address for one yet. A question opens Review's Unverified tab at its line
  (`/changes?view=unverified&line=<slug>:<line>`, see [unknowns.md](unknowns.md)).
- An agent card in the Agents page's API-key panel publishes no wait, so it
  is not listed.
- When no row's source says when it began (only documents' rows), the title
  bar gives the count alone; questions carry no age until their lines' Git
  dates are read.
- Never (stop proposing a kind) stays on Improve.
- Open in Improve opens Improve on its first proposal, not on the one
  selected here: Improve takes no proposal address yet.
- Not on the bundled example's rail, a wiki folder's rail, an organization
  folder's rail, or the bottom bar below `lg`.

## Verified by

- `src/views/for-you/model/for-you-row.test.ts`: group order, a kept
  document's questions folded into its row, the head by kind, a group's
  shared start, asks of other folders
  left out, the sessions' first-seen age, the working worktrees.
- `src/views/for-you/ui/ForYouView.test.tsx`: the head and the age weights,
  three proposals with three titles and facts and one shared age, a
  proposal's stage, N with
  Undo, Keep by Enter with its toast and Undo, a refused Keep's reason, Open
  in Improve where Keep is not offered, no key in a field or mid-composition, J/K and Enter, the watch line,
  a failed Harness read and its recovery, the selection after a row leaves,
  what a session's age may claim, the head line over a failed read, three questions then
  forty more, the calm sentences and the ledger's
  verdict words and sentences; Enter only focusing Deny, one answer per press, none for a held Enter,
  a double click or a request that replaced another, no Allow for a cut command, a failed answer.
- `src/views/for-you/model/improve-offers-keep.test.ts`: Keep offered only
  as Improve offers it.
- `src-tauri/src/harness_improve/memory/tests.rs`
  (`the_note_your_turn_quotes_is_the_note_keep_writes`): the note the stage
  quotes is the note Keep writes, in every kind and language.
- `src/views/for-you/model/for-you-copy.test.ts`: the Korean copy never
  uses the translated second-person pronoun, and the head line is a sentence.
- `src/views/for-you/model/use-latest-press.test.ts`: a press answered only
  while the page is mounted and no later press came in.
- `tests/e2e/for-you.spec.ts`: two rows admitted with no write; an agent's ask
  first, opening its conversation, gone after a reject; a proposal's stage at
  1440×900 with both answers in view; N, Undo and Improve's matching state,
  with no key in a field or mid-composition; Keep by Enter sending only the
  kind and the locale, its toast and Undo; a refused Keep; a command denied on its card by the
  keyboard, and a cut one offering no Allow; with
  `FOR_YOU_SHOTS`, captures of the four states (a proposal, a question,
  stopped agents, nothing waiting) in both languages at 1440 and 2400, and a
  Keep's toast at 1440.
