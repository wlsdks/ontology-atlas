---
title: For you
doc_type: feature
status: current
area: product
routes: [/for-you]
---

# For you

For you lists, in one place, what agents and documents ask the person in the open folder. A document's
question, what the agent of a task asks, and a stopped Atlas agent's command or read outside the folder are
answered here; every other row opens the screen where it is decided. Claude Code memory proposals are not asked here: they wait in
Harness › Improve (decision `2026-12-30-needs-you-asks-one-thing-at-a-time`).
The plans and their acceptance criteria live in
[the page's spec](../specs/2026-12-19-for-you-tab.md) and
[the spec for answering in place](../specs/2026-12-22-needs-you-answers-in-place.md); the route is
decision `5439c250` and answering a question here is `54419ed3`. Its tile and page title read **Needs you** (decision `6dbe4b61`; before 2026-12-22
Needs input); its Korean title means "things to answer" since 2026-12-30, and the waiting count stays on its tile.

## What you can do

- Press the first tile of the rail's work group on a code folder, or `g y`.
  The title bar says in a sentence what waits,
  by kind: stopped agents first, then questions and documents to decide, and how long ago the oldest
  decision began when no agent is stopped and a row's source says when it began.
- On a page under 840px (the agent panel beside it) the item and its answers stay, and the title bar's
  **Waiting** button brings the queue. Where the sentence has no room, a dot on that button says an
  agent is stopped.
- Nothing needs your answer now is said only after the documents and the Claude Code sessions have
  been read. While one is still being read and no row waits, the page shows its reading mark; when one
  could not be read, a line names it and links to the screen that shows why. A failed read of Harness
  holds nothing back here.
- While Review holds something, the page with nothing waiting says how many instead and opens Review;
  the rail's count stays what waits here. Concepts whose cited code could not be compared (a history cut
  short, a connected folder out of reach) keep the calm sentence away too: the page says how many and
  opens Review, which says why.
- From a concept's panel on the map, **Answer** opens this page with that concept's question chosen
  (`?concept=<slug>`, dropped from the address once the row is open).
- Read the queue on the left, from the title bar to the window's foot, under one line that says what it
  holds, in groups with their counts, each counted as the title bar counts it:
  **Stopped agents**, the longest wait first (an agent in one of
  Atlas's docks stopped on a permission card, and a Claude Code session
  waiting for approval or an answer in a worktree of the folder's
  repository; a task Atlas started stands here as soon as its agent asks, in whichever project it is,
  with the first line of what it asks, also where the session list is off or cannot be read); **Questions in documents** (the questions the documents ask, by
  concept); **Documents left for you to decide** (concepts kept for a person, `review_state: human_decides`).
  A document's row is titled by its name, with its question under it on two lines at most; a session's
  by its task's name in Work, or its worktree where Atlas did not start it, with what it waits for; the whole of a cut line is its tooltip. The mark is an amber
  robot for a stopped agent and a dashed amber question mark for a document, grey once it is answered,
  when the row says Written into the document. A stopped agent's age is amber in the queue, every other age is quiet.
  Questions carry no age; the group draws three
  of them, then forty more at each press. While Claude Code sessions work, the queue's foot says how many.
- Move with J and K, Up and Down, or a click. The selected row opens on a grey sheet that fills
  the rest of the window, beside the queue at every app width; each side scrolls on its own. Every item
  is one column of at most 760px in the middle of the sheet: who or what asks, the ask as the headline, why
  it is asked, the answer with its button and what the button does, and then, under a line, what stands behind it.
  Behind a question or a kept document that is the document itself, with its name, its file,
  **Open document** and **Show on map**, and the text whole. Only the document scrolls, so the question and its field stay in
  view. Behind a stopped agent stand the task, the folder and the branch.
- What the agent of a task asks is answered here on the card Work shows for it, whole, with the same buttons, the
  same field for what to do instead and one list of both: a half-written answer begun here stands in Work too. Enter
  on the row goes to the card and Escape back to the row; the item's head leads to the task in Work. A question Claude
  Code draws only in its terminal, and a session Atlas did not start, are answered there, and the item says so.
- A question that holds none of the letters of the reader's language says that it stands as the document
  has it, and that an answer in the reader's language is written in the document's.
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
  the passage where the field stood, and set apart in the document's own text; still open, with the answer
  under it and the agent's reason quoted; not written, with the words back in the field; gone with no
  answer found; not finished, with or without a change; or the document could not be read. A question
  its document still asks counts. When every question left has its answer the group's heading carries no
  number, and reads Questions to check when one went without an answer Atlas could find.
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
- A stopped Atlas agent shows the whole command and the folder it runs in, or that the agent did not
  say which folder (Claude Code never does, and Atlas does not guess), or the file it asked for, the
  task it was given and what allowing or rejecting does. Its age moves each minute.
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
- Press Enter or the stage's first button on a kept document that could not be read or on a session, or Open the conversation on a
  request's card, to open where it
  is decided: the conversation on the screen that holds the card, the
  document, or Work. The way to a question's concept on the map stands beside its path. A row settled elsewhere before the press opens nothing,
  says so in a toast and is read again. A document's row is read again before
  it opens; leaving the page or pressing another row meanwhile cancels it.
- No key acts in a text field, under a dialog or while an input method is composing.
- Come back after deciding: the row is gone and the selection stands on the
  row after it. The open item stays open from the moment it is shown: a row that arrives above it
  never takes its place, the cursor or a key. A row that arrives or leaves while the page is open opens or
  closes once in height and opacity; nothing pulses.
- When nothing waits the page says so alone in the middle, with at most two lines under it: how many Claude Code
  sessions are working, with the way to Work, and how many memory proposals wait in Harness, with the way to
  Improve. The proposals are read only for that line and are in no count here. Where the folder's documents hold answers, the list holds
  **Settled lately**: the newest eight, each with its day. J, K
  and a press open an answer where it stands in its document, over the next document something was settled in.

## Where it lives

- Route: `src/app/routes/$locale/_app/for-you.tsx`; in an organization folder
  it opens Today with a toast (`ForYouUnlessOrganization`), and the website
  shows the app-only page there, as at every app address.
- Page and rows: `src/views/for-you/` (`model/for-you-row.ts` orders the
  groups, `model/use-for-you-sources.ts` reads each source, `src/shared/lib/work-status/use-whole-commands.ts` asks Rust
  which commands show whole, `model/use-press-guard.ts` holds a press off the item that replaced the
  one it was meant for, `ui/AskStage.tsx` draws a request,
  `ui/DocumentBehind.tsx` draws the document an item is about in the reader Review uses
  (`src/widgets/docs-vault/ui/asked/AskedDocument.tsx`), `ui/question/` draws a question with its answer, `model/answer-turn.ts` says what its item shows and
  where it stands, `model/use-answers.ts` sends, follows and undoes it, `model/use-shown-work.ts` keeps the
  run card off what the page shows, `model/sent-answers.ts` keeps
  an answered question on the page after its document let it go, `ui/ForYouView.tsx`
  holds the queue, the stage and the keys, `ui/ForYouQueue.tsx`,
  `ui/ForYouStage.tsx`, `ui/stage-parts.tsx` and `ui/calm/` draw them, and
  `model/use-memory-proposal-count.ts` reads Improve's count for the calm page alone).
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
  They are those of the repository Work shows: the connected code folder's, else the open folder's
  (`agentsFolderOf`). Where the connected one is not granted on this computer the page says so and
  lets the person choose it there. A task Atlas started is listed from any project, named where it is of neither folder
  (`waitingTaskRowsOf`, decision `cb81a897`).
- The rail: `AppNavRail` draws one count on For you's tile, the open asks and
  documents' rows less the answered questions (`useForYouCount`), each task Atlas
  started whose agent asks (`useWaitingTaskRows`), and the Claude Code sessions that wait: those
  For you lists while it is open (`useListedSessionCount`), else those the menu bar item already knows
  of in the same repository (`waiting_agents`, `src-tauri/src/app_shell/control_tower/waits_here.rs`). Review and
  Harness draw none.

## Limits

- A kept document is answered one question at a time, and only by the person's own words. No answer is
  suggested, and none is given to several questions at once.
- The typed words of a sent answer are gone from Atlas when the app closes; the conversation keeps
  them.
- A Claude Code row has only the age since this page first saw it waiting,
  and that clock is For you's own: Work's wait clock
  does not continue across the two pages. Atlas never reads what the session
  asks.
- While For you is closed, the rail counts Claude Code sessions outside Atlas only as the menu bar item
  knows them, on macOS with that item and the session list on: no list is read for the rail, and a change
  shows up to ten seconds late. The sessions of a code folder connected just now count from the item's next
  look, five minutes later at most. Without the item, and on Linux and Windows, they are left out; the tile's
  hint says so, on screen where the rail shows names and spoken where it draws icons alone. While For you
  is open, the rail and the page's head count the same rows.
- With a code folder of another repository connected, a Claude Code session that Atlas did not start in the
  map's own repository is not listed, as in Work.
- A session Atlas did not start opens Work on itself, held in memory and in no address. A task Atlas started opens as itself. See the conversation opens Review's Unverified tab at the question's line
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
- Not on the bundled example's rail, a wiki folder's rail, an organization
  folder's rail, or the bottom bar below `lg`.

## Verified by

- `src/views/for-you/model/for-you-row.test.ts`: group order, a kept
  document's questions folded into its row, the head by kind, asks of other folders
  left out, the sessions' first-seen age, the working worktrees.
- `src/views/for-you/model/reader-script.test.ts`: which questions hold the letters of the reader's language.
- `src/views/for-you/ui/ForYouView.test.tsx`: the head and the age weights, what each row is titled by,
  no key in a field or mid-composition, J/K and Enter, the foot line,
  the selection after a row leaves,
  what a session's age may claim, the head line over a failed read, three questions then
  forty more, the calm page with its line to Improve and no count of it, the list of what was settled; Enter only focusing Deny, one answer per press, none for a held Enter,
  a double click or a request that replaced another, no Allow for a cut command, a failed answer.
- The same file, "Answering a question": the keys above, one send per press and none by Enter twice,
  held or mid-composition, each outcome's words, and both sides of a partly changed document.
- `src/views/for-you/model/use-for-you-sources.test.tsx`: a repository that could not be read is a failed
  read, and one that is not there is nothing waiting.
- `src/views/for-you/model/answered-rows.test.ts` and `sent-answers.test.ts`: an answered question
  keeps its row and leaves the counts, and the draft leaves the field only when the document took it.
- `tests/e2e/for-you-answers.spec.ts`: a stand-in agent that always says it is done while the
  document takes, loses or refuses the answer; an undo of the second of two answers; no send while
  another agent is stopped; a result that waits for a person who left, with its Undo, and goes once
  they moved on; the document opened at the line written; the line struck out while an answer is typed; the conversation opened from its link.
- `src/views/for-you/model/for-you-copy.test.ts`: the Korean copy never
  uses the translated second-person pronoun, and the head line is a sentence.
- `src/views/for-you/model/use-latest-press.test.ts`: a press answered only
  while the page is mounted and no later press came in.
- `tests/e2e/for-you.spec.ts`: two rows admitted with no write; an agent's ask
  first, opening its conversation, gone after a reject; at four window sizes who asks and the question as
  the first two texts, the field's button in view, no map, and a badge of 1 beside three memory proposals; the calm page with
  its way to Improve and no badge; a command denied on its card by the
  keyboard, and a cut one offering no Allow; with
  `FOR_YOU_SHOTS`, captures of every state in both languages at four window sizes.
