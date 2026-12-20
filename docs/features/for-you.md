---
title: For you
doc_type: feature
status: current
area: product
routes: [/for-you, /work-status]
---

# For you

Since 2026-12-20 For you is the **Needs input** group at the top of Agents
(`/work-status`; decision "Agents gathers waiting and working sessions"). It has
no rail tile; `/for-you` and `g y` open Agents with Needs input in view, and in
an organization folder Today. Its count rides the Agents tile.

Needs input lists, in one place, what only the person can decide in the open
folder, and opens the screen where each is decided. It decides nothing itself.
The plan and its acceptance criteria live in
[the spec](../specs/2026-12-19-for-you-tab.md); the route is decision
`5439c250`.

## What you can do

- Press Agents on a code folder's rail, or `g w`; `g y` scrolls to Needs input.
  Its heading says how many rows wait.
- Read two groups. **Agents stopped for you**, the longest wait first: an
  agent in one of Atlas's docks stopped on a permission card, and a Claude Code
  session waiting for approval or an answer in a worktree of the folder's
  repository. **Decisions waiting**: concepts kept for a person
  (`review_state: human_decides`) with their open questions folded into the
  row, then the questions the documents ask, by concept, then Harness ›
  Improve's proposals.
- Move with Up and Down or a click; the selected row's detail says what is
  asked, the recommendation its source holds (an agent's own request, a kept
  concept's note, a proposal's kind) or the fixed line that says it holds
  none, at most five lines of evidence with the rest counted, and one action.
  From 1100 px of the page's width the detail stands beside the list; below,
  it opens under its row.
- Press the action or Enter to open where the row is decided: the
  conversation on the screen that holds the card, the document, Review's
  Unverified tab, Improve, or Workshop. A row settled elsewhere before the press opens nothing,
  says so in a toast and is read again. A document's row is read again before
  it opens; leaving the page or pressing another row meanwhile cancels it.
- Come back after deciding: the row is gone and the selection stands on the
  row after it. A row that arrives or leaves while the page is open opens or
  closes once in height and opacity (`--motion-base`); nothing pulses.
- On a calm day the page says nothing waits, in one sentence, and the line
  under the list says everything was read on this computer.

## Where it lives

- Route: `src/app/routes/$locale/_app/for-you.tsx`; in an organization folder
  it opens Today with a toast (`ForYouUnlessOrganization`), and the website
  shows the app-only page there, as at every app address.
- Page and rows: `src/views/for-you/` (`model/for-you-row.ts` orders the
  groups, `model/use-for-you-sources.ts` reads each source, `ui/ForYouView.tsx`
  draws them).
- Atlas asks: `chatWaits` (`src/features/agent-attention/model/chat-waits.ts`),
  published by each dock's conversation panel; only waits of the open folder
  are listed.
- Documents' rows: `for_you_rows` and the counts-only `for_you_row_count`
  (`src-tauri/crates/vault-document/src/for_you.rs`), read again when the
  folder changes on disk.
- Claude Code sessions: `useAgentSessions`
  (`src/shared/lib/work-status/use-agent-sessions.ts`), asked only while the
  page is visible and the session-list switch is on, under the fifth exception
  of `.claude/rules/surface-exceptions-workshop.md` (decision `37ad7ca2`). For
  you takes a session's state, its worktree and when it first saw it waiting.
- Improve's proposals: `useHarnessImprove` on `useHarnessRepository`, read again
  on every Improve change and every folder read.
- The rail: `AppNavRail` draws one count on For you's tile, the open asks and
  documents' rows (`useForYouCount`) plus Improve's proposals. Review and
  Harness draw none; Harness still opens Improve while proposals wait.

## Limits

- A Claude Code row has only the age since this page first saw it waiting,
  and that clock is For you's own: Workshop's wait clock (`session-watch.ts`)
  does not continue across the two pages. Atlas never reads what the session
  asks.
- The rail's count leaves Claude Code sessions out, since their list is read
  only while For you or Workshop is visible; the page's head counts them.
- Sessions open Workshop without pointing at the room: Workshop takes no
  address for one yet. A question opens Review's Unverified tab at its line
  (`/changes?view=unverified&line=<slug>:<line>`, see [unknowns.md](unknowns.md)).
- An agent card in the Agents page's API-key panel publishes no wait, so it
  is not listed.
- When no row's source says when it began (only documents' rows), the title
  bar draws no head line.
- Not on the bundled example's rail, a wiki folder's rail, an organization
  folder's rail, or the bottom bar below `lg`.

## Verified by

- `src/views/for-you/model/for-you-row.test.ts`: group order, a kept
  document's questions folded into its row, the head, asks of other folders
  left out, the sessions' first-seen age.
- `src/views/for-you/ui/ForYouView.test.tsx`: the calm day, the head, each
  source's fixed lines, Up/Down and Enter, a failed Harness read and its
  recovery, the selection after a row leaves, forty rows a group.
- `src/views/for-you/model/use-latest-press.test.ts`: a press answered only
  while the page is mounted and no later press came in.
- `src/views/for-you/ui/ForYouUnlessOrganization.test.tsx`: Today in an
  organization folder, the app screen on the website.
- `src/widgets/app-nav-rail/ui/AppNavRail.test.tsx`: one count on For you,
  none on Review or Harness.
- `tests/e2e/for-you.spec.ts`: two rows admitted with no write; an agent's ask
  first, opening its conversation, gone after a reject.
