---
title: For you
doc_type: feature
status: current
area: product
routes: [/for-you]
---

# For you

For you lists, in one place, what only the person can decide in the open
folder. A document's question, a stopped Atlas agent's command or read outside the folder, and a
memory proposal are answered here; every other row opens the screen where it is decided.
The plans and their acceptance criteria live in
[the page's spec](../specs/2026-12-19-for-you-tab.md) and
[the spec for answering in place](../specs/2026-12-22-needs-you-answers-in-place.md); the route is
decision `5439c250` and answering a question here is `54419ed3`. Its tile and page title read **Needs you** (decision `6dbe4b61`; before 2026-12-22
Needs input), and the waiting count stays on its tile.

## What you can do

- Press the first tile of the rail's work group on a code folder, or `g y`.
  The title bar says in a sentence what waits,
  by kind: stopped agents first, then questions, documents to decide and
  memory proposals, and how long ago the oldest decision began when no agent
  is stopped and a row's source says when it began.
- On a page under 840px (the agent panel beside it) the item and its answers stay, and the title bar's
  **Waiting** button brings the queue. Where the sentence has no room, a dot on that button says an
  agent is stopped.
- Nothing needs you now is said only after the documents, the Claude Code sessions and Harness have all
  been read. While one is still being read and no row waits, the page shows its reading mark; when one
  could not be read, a line names it and links to the screen that shows why.
- While Review holds something, the page with nothing waiting says how many instead and opens Review;
  the rail's count stays what waits here. Concepts whose cited code could not be compared (a history cut
  short, a connected folder out of reach) keep the calm sentence away too: the page says how many and
  opens Review, which says why.
- From a concept's panel on the map, **Answer** opens this page with that concept's question chosen
  (`?concept=<slug>`, dropped from the address once the row is open).
- Read the queue on the left, from the title bar to the window's foot, in four groups with their
  counts, each counted as the title bar counts it:
  **Agents stopped for you**, the longest wait first (an agent in one of
  Atlas's docks stopped on a permission card, and a Claude Code session
  waiting for approval or an answer in a worktree of the folder's
  repository); **Questions to answer** (the questions the documents ask, by
  concept); **To decide** (concepts kept for a person, `review_state: human_decides`, each titled
  by what its own document leaves open); **Claude Code memory proposals** (Harness › Improve's proposals,
  each titled by its kind with one fact under it, a number with its noun).
  A row is a mark, its title on two lines at most and one quiet line under it; the whole of a cut
  line is its tooltip. The mark is amber for a stopped agent, a dashed amber question mark for a document,
  the Harness glyph for a proposal. A stopped agent's age is amber, every other age is quiet. A
  proposal's age counts from the check that first made it, not the latest
  one. When every proposal reads the same age, the group's line says once how
  long ago they were first proposed and the rows carry none. Questions carry no age; the group draws three
  of them, then forty more at each press. With no agent stopped and Claude
  Code sessions working, the queue's foot says how many work.
- Move with J and K, Up and Down, or a click. The selected row opens into a grey sheet that fills
  the rest of the window, beside the queue at every app width; each side scrolls on its own. A question
  and a kept document open inside their document, as Review does: its name, address, **Open document** and **Show on map**
  over the sheet, the text whole, and the question as a card under the first paragraph, headed by its
  last sentence with why it is asked under it. A stopped agent, a proposal and a change to check are cards of
  their own: who asks, the ask as the headline, and the buttons with what each does.
- Beside the text stand the concepts the question names (two at most), the documents it is tied to
  (three at most, its domain first, then what it depends on and what depends on it, each with the reason
  written for the tie) and the code file the document names. A press opens the document. With fewer than
  two of them, the map around the concept stands there, as in Review, where the sheet has room for it. On a sheet
  under 960px they follow the text.
- A kept document is headed by its agent's note or, without one, its first open question; the rest of
  its questions stand under it. A document that says neither says so.
- Answer a kept document in the same field, with the same keys. No agent writes in one, so Atlas puts the
  words in as typed, with the same dated mark, and nothing leaves this Mac: Markdown marks and line breaks in
  them are written so that the document shows what was typed; only a tag typed right against a web address
  (`https://a.b/c<i>`) is left as the document's own. A document that changed after it was shown takes
  nothing, and the words stay in the field. The document is read again: only then does the card say it is in the
  document. Until the person goes on to its next question or Atlas quits,
  Undo gives the file back as it was, unless it changed since, and puts the words back
  in the field; a `uid` the save gave a file without one stays. Taking back Mark as decided brings the answer back with
  its Undo, and so does coming back from another folder; the newest twenty answers keep theirs. A save goes on when the page is left. The document stays kept until the person presses
  **Mark as decided**, which no agent can; its notice says that agents may write there now. Decision
  `2026-12-28-answers-are-written-where-they-are-asked`.
- Answer a question under its own words. Enter on its row puts the cursor in the field, Enter in the
  field breaks the line, Esc goes back to the row, and only Command+Enter or Record the answer sends.
  The question's own line is left out of the text while the card asks it; from the first typed letter
  it stands there struck through, over the words that recording removes it. Beside the button Atlas says that the agent writes
  the answer into the document, which line goes, that it can be undone, and where the answer and the files the agent reads go.
  The dated mark stays in English in the file, because Atlas finds the answer again by its exact words; the
  button's tooltip shows it, and the page says the day in the reader's language. A half-written answer stays while the app
  runs, its row says Draft, and that row is never behind the button for more. When its question is
  reworded, removed or set aside for a person's decision meanwhile, a row under the old words keeps
  the answer, to go on writing and to copy, and says why it cannot be sent. While the same document
  asks other questions, the item lists them, and Move the answer here puts the words under one whose
  field is empty. Discard answer lets them go; Undo in its toast brings them back. A field the cursor
  stands in keeps its item the same way before anything is typed. The same holds after an answer that
  was undone or not written. A question whose document could not be read has no field, only Open the document.
- Without a connected agent, **Copy answer** stands beside Connect an agent, so the words can be put in
  the document by hand.
- Nothing is sent while another Atlas agent works or waits in the folder, without a connected agent,
  when the question has left its document, or when the document cannot be read first; the page says
  which, and the words stay.
- A sent answer runs in the conversation Review › Unverified docks, never in the one the folder
  chat shows beside this page: the chat keeps what it shows and waits until the answer is written. A
  command the chat's agent left running holds the answer, named with its Stop. See the conversation
  opens that dock on the answer's own conversation, though the folder has a later one;
  the link is absent before the agent starts, and once Atlas talks to another tool in this folder. The
  card keeps the words, and shows the agent's step at hand and the time, with Cancel until the agent starts and Stop
  after; the person may move on or leave. An agent that asks in its own terminal before it begins, such as
  whether the folder is trusted, stands here as a stopped agent whose button opens that terminal, and the
  card says that it waits. The question leaves the title bar's and the rail's counts at once.
  While that question, or the request its agent waits on, is open here, the page is that run's notice
  and the run card stays away; beside another item, or on another screen, the card stands.
- What became of the answer is read from the document, never from what the agent says: written, naming
  the document's list the line went into (Covers, Leaves out, unverified lines) when it is in one, with
  the passage over the words as typed, and set apart in the document's own text; still open, with the answer
  under it and the agent's reason quoted; not written, with the words back in the field; gone with no
  answer found; not finished, with or without a change; or the document could not be read. A question
  its document still asks stays under Questions to answer and counts; when every question left has its
  answer the group reads Answered, and Questions to check when one went without an answer Atlas could
  find.
- Undo takes back that answer's writes alone and puts the words back in the field. When the turn wrote
  other files too, a line beside Undo names them before it is pressed. An undo that stops short says
  beside the button why, which file held it back and whether part went back; pressing again goes on.
  While an agent works or waits in the folder, Undo cannot be pressed and a line says what it waits for.
- Leaving the page forgets no result: the row they left is open on return, with its Undo. A result goes
  once the person went on from it with Next item (J) and then leaves the page, or when the app closes.
  On the last row Done (J) stands there instead: it lets the result go at once and shows the row above,
  or the calm page. An arrow, a held J, and a turn or an undo still running clear nothing.
  The page holds the latest 64 answers sent. Open the document shows the section the line went into.
  Words Atlas could not find in the document stay as the question's draft.
- A memory proposal shows its note with the file it would go into, then its evidence at once: the
  whole finding, up to five sessions and what the note adds to every session start.
- A stopped Atlas agent shows the whole command and the folder it runs in, or that the agent did not
  say which folder (Claude Code never does, and Atlas does not guess), or the file it asked for, the
  task it was given and what allowing or rejecting does. Its age moves each minute, in amber here
  and in the queue.
- A change to check is one that Atlas has no ending for: it closed before it could record how the
  change ended. The row says which change, on what and when, and leads to where the person can look;
  for a change Atlas no longer has, or a line of a newer Atlas, it says so in general words and leads
  nowhere. The log holds no path, but a mark by which Atlas knows a repository again: a row of
  another folder than the open one, or of this one before it was moved, says so and has no button, and one an older Atlas wrote says
  that it may be of another. It never says that the change had begun or that nothing was changed. Dismiss (N) takes it
  off the list for good and changes nothing else. A log that could not be read is said above the list.
- Allow once or Deny a command, or a read outside the folder, on its card. Each button says what it
  does, and Allow says that a command that ran cannot be undone. One press sends that request's own
  `allow_once` or `reject_once` (`chatWaits.respond`), never `allow_always`: the row leaves, a toast
  says what was answered with no Undo, and focus stands on the next row. Enter on the row only
  focuses Deny, and Esc goes back to the row. For 400 ms after an answer, or after an item the
  person did not go to comes up, and until a held Enter comes up, no press answers; Command coming up counts as Enter coming up,
  since macOS may not report a key let go under Command. An answer that did not go keeps the row
  and both buttons and says so.
- A command Rust did not read whole (`readCommandLine(command).whole`: one that runs a script, joins
  several commands, or is cut or shortened), a write, or a change to review has one button, Open the
  conversation, where its card answers it. The card still shows the command as the agent sent it.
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
- Press Enter or the stage's first button on a kept document that could not be read or on a session, or Open the conversation on a
  request's card, to open where it
  is decided: the conversation on the screen that holds the card, the
  document, or Work. The way to a question's concept on the map stands beside its path. A row settled elsewhere before the press opens nothing,
  says so in a toast and is read again. A document's row is read again before
  it opens; leaving the page or pressing another row meanwhile cancels it.
- Press N, or Not now on the stage, to set a proposal aside: the row leaves,
  the next row is selected, and a toast offers Undo. Improve records it, so
  Improve shows the same state. N does nothing on other rows, in a text
  field, under a dialog or while an input method is composing; Enter neither.
- Come back after deciding: the row is gone and the selection stands on the
  row after it. The open item stays open from the moment it is shown: a row that arrives above it
  never takes its place, the cursor or a key. A row that arrives or leaves while the page is open opens or
  closes once in height and opacity; nothing pulses.
- When nothing waits the list says so and holds **Settled lately**: the newest answers the folder's
  documents hold, each with its day, and Improve's recent decisions, each with its verdict word, eight in all. J, K
  and a press open an answer where it stands in its document, over the next document something was settled in; a decision
  about a proposal opens Harness. With nothing settled the page is that sentence alone in the middle, with how many
  Claude Code sessions are working and the way to Work.

## Where it lives

- Route: `src/app/routes/$locale/_app/for-you.tsx`; in an organization folder
  it opens Today with a toast (`ForYouUnlessOrganization`), and the website
  shows the app-only page there, as at every app address.
- Page and rows: `src/views/for-you/` (`model/for-you-row.ts` orders the
  groups, `model/use-for-you-sources.ts` reads each source, `src/shared/lib/work-status/use-whole-commands.ts` asks Rust
  which commands show whole, `model/use-press-guard.ts` holds a press off the item that replaced the
  one it was meant for, `ui/AskStage.tsx` draws a request,
  `ui/AskedSheet.tsx` sets a question in its document with what stands beside it
  (`src/widgets/docs-vault/ui/asked/`, shared with Review; Rust picks the documents beside in
  `src-tauri/crates/folder-answers/src/validation/beside.rs`), `ui/question/` draws a question with its answer, `model/answer-turn.ts` says what its item shows and
  where it stands, `model/use-answers.ts` sends, follows and undoes it, `model/use-shown-work.ts` keeps the
  run card off what the page shows, `model/sent-answers.ts` keeps
  an answered question on the page after its document let it go, `ui/ForYouView.tsx`
  holds the queue, the stage and the keys, `ui/ForYouQueue.tsx`,
  `ui/ForYouStage.tsx` and `ui/calm/` draw them, and
  `ui/harness-text.ts` reads Improve's catalogue as Improve does).
- Atlas asks: `chatWaits` (`src/shared/lib/agent-chat/chat-waits.ts`),
  published by each dock's conversation panel; only waits of the open folder
  are listed.
- The answer: `answerTurns` and `useUnverifiedConversation` (`src/widgets/agent-talk-panel/`) hold the
  conversation and the turn; `src/features/question-answer/` holds the request, the
  draft, the planned change and the reading of the result.
- Documents' rows: `for_you_rows` and the counts-only `for_you_row_count`
  (`src-tauri/crates/vault-document/src/for_you.rs`), read again when the
  folder changes on disk. What a row's document says comes with the rows, once per document
  (`row_document.rs`); the count reads none of it.
- Settled answers: `vault_settled_answers` (`src-tauri/crates/vault-document/src/settled_answers.rs`), asked
  only while nothing waits.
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
  documents' rows less the answered questions (`useForYouCount`) plus Improve's proposals, and while
  For you is open the Claude Code sessions it lists (`useListedSessionCount`). Review and
  Harness draw none; Harness still opens Improve while proposals wait.

## Limits

- A kept document is answered one question at a time, and only by the person's own words. No answer is
  suggested, and none is given to several questions at once.
- The typed words of a sent answer are gone from Atlas when the app closes; the conversation keeps
  them.
- A Claude Code row has only the age since this page first saw it waiting,
  and that clock is For you's own: Work's wait clock
  does not continue across the two pages. Atlas never reads what the session
  asks.
- While For you is closed, the rail's count leaves Claude Code sessions outside
  Atlas out, since their list is read only for a visible page (`37ad7ca2`); the
  tile's hint says so, on screen where the rail shows names and spoken where
  it draws icons alone. While it is open, the rail and the page's head count the
  same rows.
- Sessions open Work without pointing at the row: Work takes no
  address for one yet. See the conversation opens Review's Unverified tab at the question's line
  (`/changes?view=unverified&line=<slug>:<line>`, see [unknowns.md](unknowns.md)). The link is absent
  while any other agent of Atlas works or waits in the folder, because a dock opened there would end that
  turn; it returns when the work ends. A dock that holds another conversation moves to this one, and
  keeps the words typed in its composer. While the answer is written, another chat of the folder names Needs
  you, where it was sent, and a request on the way still opens Review, whose dock holds the whole card.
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
  forty more, the calm page, the list of what was settled and the ledger's
  verdict words; Enter only focusing Deny, one answer per press, none for a held Enter,
  a double click or a request that replaced another, no Allow for a cut command, a failed answer.
- The same file, "Answering a question": the keys above, one send per press and none by Enter twice,
  held or mid-composition, each outcome's words, and both sides of a partly changed document.
- `src/views/for-you/model/use-for-you-sources.test.tsx`: a repository that could not be read is a failed
  read, one that is not there is nothing waiting, and Harness waits for the connected folder.
- `src/views/for-you/model/answered-rows.test.ts` and `sent-answers.test.ts`: an answered question
  keeps its row and leaves the counts, and the draft leaves the field only when the document took it.
- `tests/e2e/for-you-answers.spec.ts`: a stand-in agent that always says it is done while the
  document takes, loses or refuses the answer; an undo of the second of two answers; no send while
  another agent is stopped; a result that waits for a person who left, with its Undo, and goes once
  they moved on; the document opened at the line written; the line struck out while an answer is typed; the conversation opened from its link.
- `src/views/for-you/model/improve-offers-keep.test.ts`: Keep offered only
  as Improve offers it.
- `src-tauri/crates/agent-harness/src/harness_improve/memory/tests.rs`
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
