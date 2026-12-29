---
title: "Needs you: answer where you read the question"
doc_type: spec
status: draft
area: product
date: 2026-12-22
decisions: [54419ed3-796f-4c8d-a2b8-3377364c1090]
---

# Needs you: answer where you read the question

Approved by the owner on 2026-12-22. Line numbers were read at `f0f1c60cf6`. The Korean, Japanese and
Chinese copy lives in `messages/`.

## The six decisions

| # | Decision | Criterion | Rejected, and why |
|---|---|---|---|
| 1 | Answered here: a document's question, and an Atlas agent's command or outside-access request. Kept documents, writes, changes to review and Claude Code sessions keep today's button | A row is answered here only if an existing path already answers it and the page shows everything the answer approves | A field for kept documents: no writer may change one, so the page would need a second way to write |
| 2 | The turn runs in the same conversation Review › Unverified uses. This page shows it inside the row's own item, with no dock. **See the conversation** opens Review | The person learns what became of their answer without leaving or watching | A dock here: it takes the width the question and document need, and would hold a second list of the same work |
| 3 | Before: the planned change stands beside the field, and only ⌘↵ or the button sends. After: **Undo** stays with the answered row. An allowed command has no undo, and the card says so before the press | The guard costs nothing on a right answer, and a wrong one can be taken out of the document whole | A confirmation (routine, so it gets pressed unread); a delayed send (each answer pays seconds; undo already restores the files) |
| 4 | After an answer the selection stays on that row. It leaves the counts when the turn starts and leaves the queue once the person went on to the next item and then leaves the page. After Allow or Deny the row goes and the next is selected | The selection moves only when its row leaves, as today | Moving on to the next question: it speeds clearing and hides the result |
| 5 | No field without the document's text. No bulk answer, suggested answer or one-press answer to a question. Enter never sends from the queue | A person cannot answer what they could not read here | A recommended answer from the agent: the question exists because the agent could not decide |
| 6 | Review keeps its field. Both screens use one field, one draft and one turn state per question | The same question is one thing in two places | Removing Review's field: a person settling a whole document there would be sent away, which is today's fault reversed |

## Person and moment

- **Who.** A developer who hands changes to Claude Code or Codex (decision `1c8b10e1`).
- **Moment.** They open Needs you, read one question with its document, know the answer, and want
  to write it before the thought goes.
- **Observed.** The button leaves the page (`messages/en/forYou.json`, `action.unknowns`, "Go and
  answer"). Nobody has been watched making the jump; criterion 1 captures it before the build.
- **Remembered for.** I answered it where I read it, and saw the document take it.
- **First visit / every day.** The planned change explains itself / Enter, type, ⌘↵.

## Today

- The question, its definition, exclusions and unverified lines are already on the page; the
  field is only in Review (`src/views/unknowns/ui/UnknownDetail.tsx:263`, where plain Enter sends).
- Running already answers a command or outside access with that request's own `allow_once` or
  `reject_once`, and offers Allow only when Rust read the command whole
  (`src/shared/lib/work-status/signals/running-board.ts:397`).
- This repository's documents hold one question and no kept document.
- `messages/en/forYou.json:165` says the screen sends nothing off this Mac.
- Undo returns file names and the kind of change, never text
  (`src/shared/lib/agent-undo/tauri-agent-undo.ts`); records are kept 14 days.

**Two faults found while reading. Both must be fixed in this slice.**

1. **An answer kept under its question makes the question vanish.** The agent is told to keep a
   contradicted question and add the answer beneath it (`answer-request.ts:149`). The reader folds an
   indented or nested line into the item and calls it a question only if the text ends in `?`
   (`uncertainty_items.rs:92`). I ran the reader: with the answer indented or nested beneath, it
   returned no question; as a separate item or paragraph it returned the question. Review then
   reports "Written" (`UnknownsPage.tsx:353`), and the open question is on neither list.
2. **Opening a second conversation ends a stopped one.** Seating a conversation removes any
   other unseated busy one of the same folder, unless that one only reads or holds the folder
   (`kept-panels.ts:83`). Reproduced on 2026-12-22: nobody answers the card, the agent stops and the
   newcomer starts. It was a recorded choice (`387a3c17`), overturned here for a conversation that waits.

## Patterns that already worked

| Pattern | Why it works, how it fails | Borrowed |
|---|---|---|
| GitHub comments: Command+Enter submits ([docs](https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts)). Atlas's concept description already saves this way (`node-explanation-edit.tsx:157`) | Text that is kept needs line breaks and a deliberate send. Fails if the key is not shown | ⌘↵, printed on the button |
| Undo over confirmation ([NN/g](https://www.nngroup.com/articles/confirmation-dialog/)): no dialogs for routine actions | Repeated prompts are pressed unread. Fails where undo is partial | Undo for answers; a plain sentence for commands |
| Gmail Undo Send ([help](https://support.google.com/mail/answer/2819488?hl=en)): 5 to 30 seconds to cancel | Catches the instant regret. Fails after the window | Cancel until the agent starts; undo afterwards has no window |

New here: the result is judged from the document itself, not from the agent saying it is done.

## Problem and alternatives

**Problem (inference).** The page gathers the context for an answer and then makes the person carry
the answer elsewhere. The place for reading and the place for deciding were built apart.

**Ranking.** Stopped agents hurt most, but Running already answers them. Questions are rarer and can
be answered in only one place, so they lead this slice; requests come along because their path exists.
Next is what the simulated readers of the last round stumbled on: they could not tell which line of the document
bears on the question (Later 1).

| Option | Cost | Verdict |
|---|---|---|
| Status quo | Two screens and a search for the same text again | Lost |
| Open Review's dock over this page | Covers the question below 1280 px | Lost |
| Write the answer into the file directly, no agent | A second writer; the answer would not be placed in the body | Lost |
| Field in the item, same conversation behind it | A shared draft and turn state; one small document read | **Chosen** |

## Flow

**A question**

1. When the person selects a question, Atlas shows it, its document, the answer field and the
   planned change. The cursor stays in the queue.
2. When they press Enter or click the field, the cursor goes into the field. With it there at
   1440×900, the definition is still in view.
3. When they type, the planned change shows their words, and one line under those words says the answer goes in
   the document's language. Enter breaks the line. Esc returns to the
   row and keeps the text.
4. When they press ⌘↵ or **Record the answer**, Atlas re-reads the question. If it is gone,
   nothing is sent and the text stays. Otherwise the agent connects; until it starts, **Cancel**
   puts the text back.
5. While it writes, the item shows the agent's last real steps and the time, with **Stop**. The
   person may move on, or leave: the turn goes on and its result waits here.
6. When it ends, Atlas reads the document and says which of four things is true (States).
7. When they press **Undo**, only that turn's writes go back, newest first. The question reopens
   with their answer in the field, ready to correct.
   What the agent already sent to its provider cannot be called back.

**A second question while the first is being written.** They can type; the text stays; sending waits
until the first ends. The same holds while any Atlas agent works or is stopped in this folder. A send
queue lost: a second answer would leave after a first that may have failed, unseen.

**A command or outside access**

8. When they press Enter on the row, focus moves to **Deny**; nothing is pressed. A held Enter does
   nothing. The card shows the whole command, its folder, the task, and that a command that ran
   cannot be undone.
9. When they press **Allow once** or **Deny**, that request gets that one answer. The row leaves, a
   message says what was answered with no Undo, and focus goes to the next row, never to a button.
   For 400 ms, and until the key is up, a second press answers nothing.
10. When Running would not offer Allow (a command cut or masked, a write, a change to review), the only button is
    **Open the conversation**.

**The answer turn itself asks permission.** Its request is a row in the first group, answered by step 9. The question's item says so and selects that row.

### Keys and mouse

| Where | Enter | ⌘↵ | Esc | J / K, ↑ / ↓ | N |
|---|---|---|---|---|---|
| Question row | Cursor into the field | Nothing | Nothing | Move | Nothing |
| Request row | Focus on Deny | Nothing | Nothing | Move | Nothing |
| Memory proposal row | Keep, as today | Nothing | Nothing | Move | Not now, as today |
| Kept document, session, write request | Opens, as today | Nothing | Nothing | Move | Nothing |
| In the answer field | Line break | Send | Back to the row, text kept | Type | Types |
| On Allow or Deny | Presses that button | Nothing | Back to the row | J / K move | Nothing |

A click on a row selects it and never focuses the field. An input method still composing sends nothing.

### Queue and counts

- The answered row keeps its place, marked with its state. When the turn starts it leaves the title
  bar's and the rail's counts; a question still open after the turn returns to both.
- A written answer offers **Next item**, which does what J does. On the last row **Done** stands there
  with J: the result goes at once and the row above opens, or the calm page. Nothing moves on by itself.
- With only answered rows left, the group heading reads **Answered**, and the calm page waits until
  they leave.
- While the turn runs, the ring is on this tile and the turn's card opens this row. A turn started in
  Review keeps Review's.

## States

The website shows the app-only page here, so every web cell reads: Out of scope — app-only page.

| State | Web | macOS app: what they see, what they can do |
|---|---|---|
| Question, nothing typed | Out of scope — app-only page | Field, planned change, send button off |
| Typed, not sent | Same | Button on; row marked **Draft**, selected or not |
| Connecting | Same | `turn.connecting`; Cancel |
| Writing | Same | `turn.writing`, steps, time; Stop |
| Agent needs permission | Same | `turn.asking`; See the request |
| **Written**: question gone, dated answer found | Same | `turn.written`, the passage as it stands in the document, and **Your answer** beside it as typed (under it at 1040), the same whether or not it was translated; Undo, Open the document, See the conversation |
| **Still open, answer under it** (contradicts code or document) | Same | `turn.keptOpen`, the passage written under the question, **Your answer** as typed below that passage, an empty field for another answer, the agent's closing words quoted as its reason; Undo, or another answer |
| **Not written**: question open, no dated answer | Same | `turn.notWritten`, text back in the field, the agent's words; send again |
| **Question gone, no dated answer found** | Same | `turn.lost`; Undo, Open the document |
| Stopped or failed, nothing changed | Same | `turn.unchanged`, text back in the field |
| Stopped or failed after a write | Same | `turn.partly`; Undo, Open the document |
| Undone | Same | `turn.undone`, answer back in the field as typed |
| Undo refused (edited since, or later write) | Same | `agentUndo.refused` or `refusedLaterWrite`; Open the document |
| No undo for this turn | Same | `agentUndo.turnUnavailable` before anything is written; each write asks in the conversation |
| Another agent working in this folder | Same | Field takes text; button off with `blocked.working` |
| An agent stopped on a request in this folder | Same | Button off with `blocked.stopped`; its row is in the first group |
| No agent connected | Same | Field takes text; button reads `connectAgent`, opens Agents, text kept |
| Document text not read | Same | No field; Open the document |
| Left the page midway | Same | On return the row shows writing or its result |
| Folder switched midway | Same | Nothing said in the other folder; the result waits in this one |
| App closed midway | Same | The question returns if it is still in the document; the typed text is gone from Atlas |
| Request answered in its conversation first | Same | `workStatus.ask.answeredThere`; the row leaves |
| Answer to a request did not go | Same | `acpChat.permission.answered.failed`; both buttons stay |
| Reading / folder unreadable / calm / 40+ rows | Same | As today |

## Copy

New keys are under `forYou`. Reused unchanged: `unknowns.answerAction` (Record the answer), `answerLabel`, `answerPlaceholder`,
`diffLabel`, `diffContradiction`; `acpChat.permission.allowOnce`, `reject`, `answered.*`; `agentUndo.undo`.

| Key | English |
|---|---|
| `answer.does` | {agent} writes it into the document. You can undo it. |
| `answer.language` | It is written in the document's language. |
| `answer.yours` | Your answer |
| `turn.connecting` / `turn.cancel` | Connecting to {agent} / Cancel |
| `turn.writing` / `turn.stop` | {agent} is writing it into the document / Stop |
| `turn.meanwhile` | You can look at other items meanwhile. |
| `turn.asking` / `turn.seeRequest` | {agent} needs your permission / See the request |
| `turn.written` / `writtenUnder` | Written into the document / Written under “{list}”, the list as the document half names it |
| `turn.keptOpen` | The question is still open. Your answer is under it. |
| `turn.said` / `answer.again` | {agent} said / Write here to answer again |
| `turn.notWritten` | Your answer was not written. Send it again. |
| `turn.lost` | The question is gone, but Atlas could not find your answer. Check the document. |
| `turn.unchanged` | {agent} did not finish. The document did not change. |
| `turn.partly` | This is not finished. The document was partly changed. |
| `turn.undoDoes` | Undo opens the question again. |
| `turn.next` / `done` | Next item / Done |
| `turn.leaves` / `undoHere` / `undoUntilDone` | The question is gone from the document. / You can undo it here until you go on to the next item. / You can undo it here until you press Done. |
| `turn.undone` | Undone. The question is open again. |
| `turn.conversation` | See the conversation |
| `blocked.working` | You can send when the agent finishes. Your text stays. |
| `blocked.stopped` | Answer the stopped agent first. Your text stays. |
| `connectAgent` | Connect an agent |
| `mark.draft` / `writing` / `asking` | Draft / Writing / Needs permission |
| `mark.written` / `keptOpen` | Written / Still open |
| `groupAnswered` | Answered |
| `consequence.allow.command` | {agent} runs this command once and goes on. A command that ran cannot be undone. |
| `consequence.reject.command` | {agent} does not run this command. |
| `privacy` (changed) | When you send an answer, your agent sends it and the files it reads to its provider. This screen sends nothing else. |

Removed: `action.unknowns`, `consequence.answer`; `askInCard` stays only for requests opened there.

## What the slice needs that does not exist

- Rust: an item whose question is followed by a dated answer stays a question; and one read of a
  document's passages that carry the dated answer. The four outcomes come from these two facts, counted before and after the turn.
- The answer request, shared with Review, says: write the answer in the language the document is written in,
  keep its meaning, add nothing; the same for an answer kept under its question. Today it names no language
  for English or Korean (`src/i18n/answer-language.ts`). Rejected: keeping the typed language, since the owner
  writes Korean and this repository's documents must be English (`pnpm docs:language`).
- No language detector. The page always says the document's language is used, and always keeps the person's
  words beside the written passage, so it never claims to know whether a translation happened.
- One app-session holder for drafts and answer turns, so leaving a screen loses neither. Memory only; no draft is written to disk.
- Sending is refused while another Atlas conversation of the folder is busy or waiting, on whichever screen.

## Edge cases

- **Two answers the same day in one document:** passages are counted before and after, so an older one is never shown as this one.
- **A person edits the document during the turn:** the result reports the document as it is; undo keeps later edits.
- **The question's wording changed since it was drawn:** nothing is sent; the row is read again.
- **Hangul:** ⌘↵ while composing sends nothing. **Long answer:** the field scrolls; the button stays in view.
- **Offline:** the agent's own failure, shown as not written. **1040 wide:** the field stands above the planned change, and only the definition's first lines are in view under it.

## Out of scope

- Kept documents: only the document's review controls clear them.
- Writes and changes to review: they need their full card. Claude Code sessions: Atlas neither reads nor answers them (`37ad7ca2`).
- Always allow, and any change of permission mode, from this page.
- Results for Needs a run lines: they are not on this page.

## Acceptance criteria

1. *Fewer steps.* Given the owner's one real question, when they answer it in today's app and then in
   the new build, then the second takes no screen change. Check: installed-app walk, both captured.
2. *Nothing sends by accident.* Given a kept draft, when Enter is pressed twice, held, or pressed while
   Hangul is composing, then no request starts; ⌘↵ starts exactly one. Check: `ForYouView.test.tsx`.
3. *The document decides the result.* Given a stand-in agent that says "done" while it writes nothing,
   removes only the question, or adds the answer indented beneath it, then the page shows not written, lost
   and still open, never Written, and the last keeps its row and count. Check: a reader test in
   `uncertainty_items.rs`; `tests/e2e/for-you.spec.ts`.
4. *Undo.* Given two answers written in one conversation, when the second is undone here, then the files
   equal their bytes from before that turn, the first answer stands, and the second is back in its
   field. Check: e2e and installed-app walk.
5. *No agent is ended.* Given another Atlas agent stopped in this folder's map conversation, when an
   answer is typed, then it cannot be sent, and that agent's request is still open. Check: e2e.
6. *Requests.* Given a command Rust read whole, then Enter only focuses Deny, one press sends that
   request's one answer, and a double click answers no second request; given a cut command, Allow is
   absent. Check: `ForYouView.test.tsx`.
7. *One state everywhere.* Given an answer being written, when the person opens the map and returns, then the
   row shows its state or result; given text typed here, Review's field for that question holds it, and
   neither screen can send a question already being written. Check: e2e.
8. *The document's language.* Given a Korean answer to a question in an English document, when a real agent
   writes it, then the passage holds no Hangul, `pnpm docs:language` passes, the typed Korean stands beside it,
   and the owner reads the same meaning in both. Check: `answer-request.test.ts` for the request;
   installed-app walk for the rest.

## Risks

1. **Answers are given to empty the list.** Action: no advance after sending, no count reward, no field
   without the document. Probe: the owner's first ten answers; three undone or corrected because the
   document was not read means the field moves below the document.
2. **The agent places or translates a right answer wrongly.** Action: the written passage is shown beside
   the person's own words, not a claim.
   Probe: how often Undo follows Written.
3. **Too few questions to matter.** This vault holds one. Probe: questions met in 14 days; under five
   means Later 1 and 2 wait and work moves to what stops agents.

## Later

1. Why the question was asked: who, when, and the line it bears on. Next, because readers stalled there.
2. Send queue for several answers; next when two or more questions often wait together.
3. Kept documents decided here; next when one real vault holds some.
4. A true before-and-after of the document from the undo store; next if the passage alone does not let the owner judge.

## Owner's answers

Approved on 2026-12-22, seen as pictures with these named: Command+Enter replaces Enter as send in Review
too; the page's promise that nothing leaves this Mac changes to what an answer sends; Allow and Deny ship
in this slice; both faults under Today are fixed with it.

## Revisions

- 2026-12-22: first draft; layout settled with the product-designer (the field under the question, the document below).
- 2026-12-22: the lead overturned "keep the typed language"; answers go in the document's language, with the typed words beside them.
- 2026-12-22: the product-designer's layout for the passage and the typed answer was adopted, side by side when written, one under the other when still open.
- 2026-12-22: the owner approved it; the second fault was reproduced and found to be a recorded choice, now overturned.
- 2026-12-22: split into two pull requests, because other work on Review's page was not ready to land. First: Needs you
  whole, the two faults, and Review's dock joined to the shared conversation with nothing visible changed. Second:
  Review's field, Command+Enter there, its copy, and the half of criterion 7 about a draft shown on both screens.
- 2026-12-22: a real agent was given the request on three practice folders, once each: a Korean answer went into an
  English document in English, an English one into a Korean document in Korean, and an answer that contradicts the
  document was kept beneath its question with the reason said. An answer written on the question's own line now
  reads as partly done, never as written.
- 2026-12-22: used by hand with a real agent, two rules were wrong. A seen result left with the page, so a person who
  opened the document to check it came back to no result and no Undo: now leaving forgets nothing, and a result goes
  only after Next item and then leaving, or when the app closes. The passage stood without its list, so "no judge of
  its own" written under Excludes read as a yes: the result now names the list.
- 2026-12-22: See the conversation led to a screen with its dock closed. It now goes through the run card's door and
  reopens the answer's own conversation, and is absent where that cannot be done.
- 2026-12-22: a review found that link could end a turn running on the map, and show another answer's conversation
  when a panel was parked on it. It is now absent while another agent works or waits here, read again at the press,
  and moves the parked panel. The last row had no way to let its result go: Done.
- 2026-12-26: the second part landed. Review's field is the shared one, Command+Enter or the button sends, and plain
  Enter breaks the line. It had been left out for four days with no screen saying so.
- 2026-12-30: the question left its document's text and stands over it: the ask, why, the field and the button stay in
  view while the document scrolls under a line. The map and the documents beside it are gone from this page. A written
  answer's passage stands where the field stood, and the row says it was written.
