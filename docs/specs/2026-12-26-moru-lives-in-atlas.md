---
title: "Moru lives in Atlas: he keeps what you asked for and tells what came of it"
doc_type: spec
status: draft
area: agents
date: 2026-12-26
decisions: [37f63e81-5288-4538-807d-1ba5acc5f622]
---

# Moru lives in Atlas: he keeps what you asked for and tells what came of it

## Decision

**Build, in slices that each stand alone.** The right-hand panel becomes Moru. Hidden, it is a figure that stands where the person put it; a click opens the panel again. The reason to come back: when a task ends, he says what came of what the person asked, what its agent decided for them, and what it left out. What was settled in a talk becomes a task with numbered points, and only what was left out can be sent again in one press.

He is the agent that knows this project's map and works on it. He is no personal assistant.

What the owner asked for on 2026-12-26, in English, and where it went:

| Asked for | Where it went |
|---|---|
| The right panel as Atlas's bot, Moru | Slice 1. Claude is never told to play him |
| Rights follow the service the person already uses | Their own, unmodified Claude Code under their own settings; fixed before the header says so (Today) |
| A click on Moru opens the panel anywhere, except where the terminal is | Slice 1 on the map; slice 4 on every other screen but Work |
| Hide the panel and it turns into Moru; the person drags him to a fixed place; on a click he moves smoothly to the right as the panel opens | Slice 1 |
| His size can be changed; people make him their own | Size and place in slice 1; head piece, colour and a name of their own last |
| An agent like Meta's Muse or Claude Duet, but no personal assistant | He follows up what was asked and acts on a yes. No mail, dates, briefs or reminders |
| Once approved he does the work himself, with permissions the person sets | Slice 3, then 5 and 6 |
| Later, a phone app; no AI runs on the phone | [An idea](../ideas/moru-on-the-phone.md); *What must live in Rust* keeps the way open |

## Person and moment

A developer who hands changes to Claude Code (decision `1c8b10e1`) and has several tasks running. One has just said it is finished. They want to know whether what they asked for is in it, without reading a long summary against their memory of the morning.

- *Episode*, 2026-12-22 to 26, this repository: the owner approved Command+Enter in Review (`54419ed3`). The pull request, #4900, wrote it down as "left for a second pull request". No screen said so again; it landed four days later, as #5379, after a planner's search stumbled on it.
- *Episode*, in others' words ([research](../research/2026-12-26-what-keeps-an-agent-in-daily-use.md)): of 734 closed items one owner read again, at least 34 held a result, a decision or a leftover never shown, and 227 were rightly silent. 15 of 16 developers found agents' decisions hard to piece together.
- *Belief*: that a person who sees a leftover wants it done.

## Today

Read on the branch `feat/panel-over-the-terminal`. No repo-inspector was named; decisions were searched by hand.

- **Work says that a task finished and which files it changed**, not what became of each thing asked. Atlas keeps one line per started work (`kept_lines.rs`): what it was in short, not what was asked.
- **That line goes when the folder and the branch are gone from Git**, which is just what happens once work lands. A point left out would vanish with it.
- **The panel's own talk hands Atlas the agent's last message** at the end of a turn (`talk/report.rs`, `Stop`). A started task has no such report yet.
- **The panel does less than a terminal.** It is told to "Write only inside this folder" (`vault-handoff-prompt.ts:20`), its header names a program nobody installed, "Claude Agent", and `talk-open.ts:29-30` turns the person's own mode into "asks".
- **Acts have a door for the page only** (`act-door`, `caller.rs`). `22feecfa` reopens when a second caller may act: "it needs an offer on a card".
- **The map shows where Claude is** already (`441a86e5`), and three places tell of a waiting agent: notices, the menu bar and Needs you.

## Problem and alternatives

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| Ask Claude Code in a terminal "is it all in?" | the same answer | somebody has to think of asking; for four days nobody did | today's way |
| A morning brief; a line that the map is behind the code; one more notice that an agent waits | a reason to open | Review answers the first, nobody was found asking for the second, three places give the third | loses |
| Many bots with memory and a clock | work unasked | the person's plan, and trust: 4 of 15 accounts of stopping name something unwanted done or trust lost | loses |
| **Keep what was asked, and lay the end of each task against it** | nothing asked for is lost in silence | a small store, one sentence in each task's first message | **chosen** |

**The belief that would sink it:** people lose things they asked for, and want them done when shown. **Its probe, running:** for three evenings from 2026-12-26 the lead keeps the owner's asks by hand, five lines an evening. Pass: on two of three evenings the owner says of a line he had lost, "do it". If it fails, the kept points and slice 3's button for leftovers are not built; the figure, the ended line, **Make this a task** and the start on a yes stay. It tests the wish, not whether an agent reports truly; the forecast tests that.

## Flow

**Slice 1: he stands there, and says what came of a task**

1. When the person opens the panel, its header shows Moru's face, his name, and one line that says which program answers.
2. When they press **Hide**, the panel folds and Moru goes to his place, at first the foot of the left rail, above Settings, with **Talk** under him. The first time, one line says how to open it again. Nothing that runs is ended.
3. When they drag him, he stays exactly where they let go, also after a restart, and never moves by himself. Let go on a control, he stands at the nearest clear spot. What opens later at that spot lies over him.
4. When Claude reads or changes something in his talk, his line says it: "Reading *Refunds*". After 60 seconds without a step it says so instead. A press on a name in the line goes there. Nothing else changes the screen, selection or camera.
5. When Claude asks for something in his talk, a card stands beside him with the whole request. **Allow once** and **Deny** stand there when all of it fits; otherwise **Open the talk** alone. The first answer counts; a late press says it was answered.
6. When a started task ends, one card beside him says what came of it: what its agent did, what it decided, what it left out and did not check. Each line leads to the concept or file it names. Under it stands what Git shows. When nothing was decided, left out or unchecked, only his letter and a dot appear.
7. The card waits while the person types, and does not come when they already looked at that task in Work. Several ended: the newest, and "2 more". An × puts it away; the same words stay on the task's row in Work, so no result depends on a visit to the map.
8. When they press him, or Command+J, he moves smoothly to the right while the panel opens, and stands in its header. A press on him always does this.
9. His menu holds three sizes, four places, whether results open as a card or stay a dot, and **Take Moru off the screen**. Then his face stands in the map toolbar with the same mark.

To get step 6, Atlas adds one sentence to a task's first message, in sight under Work's box and removable there: end with what you did, decided, left out and did not check, and name the files. Nothing is asked of an agent later, so nothing runs unasked.

**Slice 2: Make this a task, in numbers**

10. When an answer has ended, **Make this a task** stands under it. The press sends one visible request in the same talk: what must stay true, and what was settled as numbered points, nine at most.
11. When that text has come, **Open in Work** puts it in Work's box, after any words there. The person can change it. **Start** starts it, and the lines numbered 1 to 9 in the box are the points Atlas keeps; so a list typed by hand counts too.
12. When the task ends, its agent has said **Done**, **Left out** or **Not checked** for each number, and the card and the row in Work show it. A number it did not speak of is **Not said**.
13. When a number is not plainly done, it stays under **Left over** at the top of the panel, and on the panel of the concept it touches, until the person presses **Not needed** or a later task does it.

**Slice 3: he starts it, and does only what was left out**

14. When the person says "do it", or Claude proposes it, a card shows the whole text with all its numbers, the project and the branch. An × takes one number out. **Start** makes the task, as Work does. **Not now** tells Claude no.
15. When they press **Do only what was left out**, a task starts with those numbers alone, whole in sight above the button, each with the reason given. It begins on the earlier task's branch while that is not merged, else on the project's.
16. When they ask in the talk "is everything in?", Claude reads the kept points of this project from Atlas instead of searching. It cannot change them.

## What is kept, where, how long

**On Atlas's line for the started work, not in the vault.** The points are what one person asked of one task. In the vault they would travel with Git to everybody and turn up as changes in the map. A decision that lasts is written on its concept by the person, under `## Decisions` ([that spec](2026-12-25-start-a-task-from-the-map.md)).

- **Kept:** the points, at most nine of 300 characters; how the task ended, at most 2,000; what the person settled. Secrets are masked as in the line's words today. Not the talk and not the rest of the message.
- **How long:** as long as the line. **One change:** a line with a number still open outlives its folder and its branch. After 14 days an open number folds under "Older"; it is never dropped in silence.
- **Who may delete:** only the person. **Not needed** ends one number, with Undo. **Take off the list** says how many open numbers go with it, and **Put back** brings them back. No agent, Moru included, can close, change or delete one: it only reports.
- `local-first.md`, promise 3, then reads: "a line per started work (repository, …, start time, the numbered points it was started with, how it ended and what the person settled) until taken off the list, or gone from the disk and Git with no point open". `workStatus.reads`, which says Atlas keeps nothing of a terminal, says the same in the same change.

**When the agent and Git disagree, he says both and settles nothing.** "Its agent says done. Git shows no change in `a.ts`." The number stays open. Git is asked only whether a file named for a number is among the task's changed files. A number done with no file named is the agent's word, under the heading *Its agent says*.

**Merged is not done.** "Merged" stands in the row *Git shows*, never beside a number, and changes none.

**Words said elsewhere he does not know, and says so.** What was typed in a terminal outside Atlas, or later in a task's own terminal, is no point. One line under **Left over** says this.

## What he may do

Each act is a tool of Atlas's server, offered to Moru's session alone and reaching the app through the act door as a second kind of caller. The run's settings name it under `permissions.ask`, which Claude Code puts before any `allow`, the person's own included. The person sets each: **Ask me each time** (first), **Without asking**, **Never**. *Without asking* keeps the tool under `ask` and Atlas answers within the bound, so a changed setting holds at once.

| Act | May be set to | Bound without asking | Cost, and what gives it back | Slice |
|---|---|---|---|---|
| Start a task | all three, *Without asking* later | 1 of his at a time, 3 a day, this project, in a turn the person sent | plan use, a folder; Stop, then Remove | 3 |
| Message a task he started | all three, *Without asking* later | 3 between two messages of the person; never while it asks something | plan use; Stop | 5 |
| Stop a task he started | all three | only his; its folder and talk stay | the step under way; Continue | 5 |
| Bring a finished task in | ask, or never | — | the person's branch; Take back, until it is pushed or built on | 6 |

- **No tool to commit or push.** Claude Code can already do both, under the person's rules. A second road would let one be forbidden while the other stays open, so the setting names Atlas and says that commands follow Claude Code.
- **Never his:** another agent's question, these settings, closing a point, starting Claude on a clock or because something ended.
- ***Without asking* for start and message** comes once somebody has read what Anthropic allows and written it down ([why](2026-12-25-atlas-takes-care-by-itself.md)); then the person decides.
- **A file may talk him into a start.** Nothing stops that for certain. So the person reads the whole text; without asking, he still asks when the turn read the web or another server's tool.

## States

Website: none.

| State | What the person sees | What they can do next |
|---|---|---|
| At rest / working / no step for 60 s | the first frame of `blink`, still / the rows `WorkRunMoru.tsx` plays, and the line / `doing.quiet` | open; look at the terminal |
| His talk needs an answer / his answer is unread | `await-permission` and the card / `reply-ready` and a dot | answer; open |
| His talk or a task stopped before its end | a still pose, `mark.stopped` or `ended.stopped`, and what Git shows | open; Continue in Work |
| Its agent gave no report / Git cannot answer | `ended.noReport`, every number *Not said* / `ended.noGit`, the agent's words alone | open the task |
| Folder and branch gone, a number open | the number under *Left over*, `points.gone` | do it, or Not needed |
| Earlier task has uncommitted files | `points.uncommitted` above **Do only what was left out** | open the task and commit |
| No agent connected, or a model without Claude Code answers | today's setup card; the header names that model; no acts | set up |
| Start refused / Claude Code set to refuse what it would ask | Work's own sentence, the text kept / `act.refusedByMode` | as Work says / **Make this a task** |
| Reduced motion / Small | still poses, no travel / a still face, the mark speaks | — |

While he stands, the map's talk chip, its agent status chip and the work card's own Moru leave: one figure, one place. At 64 px only the letter, the laptop and closed eyes can be told apart, so nothing that needs the person rests on a pose alone.

## Copy

Every string stands in `messages/<locale>/moru.json`; a later slice adds its own. No content-designer has judged them; they are provisional until a picture is picked. The ones that carry a promise:

| Key | English |
|---|---|
| `runs` | Moru runs on the Claude Code installed on this computer. What it reads goes to the provider your Claude Code uses; Atlas's log does not cover it. |
| `ended.ask` | Atlas asks the agent to end with what it did, decided, left out and did not check. |
| `points.noChange` | Its agent says done. Git shows no change in {file}. |
| `points.scope` | Only what was in a task when it started here. Moru does not know what you said in other terminals, or later in a task's own. |

## The slices, and what each is worth alone

1. **He stands there and tells what came of a task.** No result ends unseen; the hidden talk is one press away.
2. **Make this a task, in numbers.** What was settled is typed once, and what was left out stays in sight. Its kept points wait for the probe.
3. **He starts it; only what was left out.** From "do it" to a running task without leaving the talk.
4. **One talk on every screen but Work,** open or hidden as it was left, the figure and his cards too. The chosen thing goes with a message as a chip with an ×. The panel pushes the page, which keeps 540 px; below about 1284 px it takes turns with a page's own right panel. A fix, a Teach job and a library or organization run stay apart in a row under the header.
5. **Message and stop his tasks; look at a finished change,** in a turn the person sent; and a fresh talk when one has grown long.
6. **Bring in,** offered only when all is committed and Git reports no conflict; the card says who checked what, since a producing agent never checks its own work. Then *Without asking*, all projects, head piece, colour and name.

## What must live in Rust

A second screen could then show the same Moru: which talk is his in each folder; his state and since when; what the newest call names; each open question with a lasting id and the one answer that counted (today in the page, `chat-waits.ts`); the points, reports and what Git showed; which results were read; the settings of his acts and which tasks are his. Only the page's: his place, size and motion, whether the panel is open, unsent words.

## Out of scope

- Points typed in without a task, dates, reminders: that is a to-do list, and he is no secretary.
- One list of everything not checked, over all tasks: unsorted, one day here gave some 50 lines. The person can ask for it in the talk, where Claude can group it.
- A verdict of Atlas's own on whether a point is truly done: it would need a second agent, which costs the person's plan.
- Walking about, petting, rewards (`e9cdf138` retired the game). Codex as Moru: later, by the same talk.

## Acceptance criteria

1. *(new, slice 1)* Given him dropped at a clear spot at 1040 by 720, when a turn runs, a concept panel opens and Atlas is opened again, then he is at that spot in that size, no turn changed the address, selection or camera, and in 20 s at rest he asks for no animation frame.
2. *(new, slice 1)* Given the stand-in for Claude Code, when his talk asks to run a short command, then the card shows all of it and two presses on **Allow once** send one answer; when it does not fit, no **Allow once** is drawn.
3. *(new, slice 2)* Given a task of three numbers whose stand-in ends with 1 done in `a.ts`, 2 left out "for a second pull request" and no word of 3, and `a.ts` unchanged, then 1 shows the agent's word and Git's, 2 its reason, 3 *Not said*. When the branch is then merged and deleted, the folder removed and Atlas opened again, all three are still open.
4. *(new, slice 3)* Given settings that allow every tool of Atlas's server, when the stand-in calls the start tool, then nothing is made before **Start** and after it one task is, with exactly the card's text. **Do only what was left out** pressed twice makes one task, with the left-out numbers alone.
5. *(by hand, slice 3)* The owner, in his own Claude Code in auto mode, once: the start tool still brings the card. Claude Code's pages do not say so. If it does not, the app refuses every start that no card approved.

## Risks

- **The agent says "done" and it is not.** So its words stand under its name, Git beside them, and Atlas never says done by itself.
- **The list of leftovers grows until nobody reads it.** So it holds only what a started task was asked, folds after 14 days, and takes one press to end.
- **Every ended task speaks and he is taken off.** So a plain receipt is a dot, several share one card, and the menu can make all of them dots.

## Forecast

- 60% that the probe passes, read by the lead after the third evening.
- 80% that of the first 20 numbered reports at most one says done for a point a reader finds missing. The lead compares them by hand with the change; at three, a number is no longer called Done but "said done".
- 65% that he is still on the owner's screen two weeks after slice 1, and that one leftover was sent again from him. The lead writes the results here.

## Left to the picture, guesses, owner question

How the panel folds into him and he travels; the marks and the card's tail, dark and light; the ended card with nine numbers of real length at 1040 px, and what it folds; the three words of a number told apart without colour; *Left over* above a long talk; the start card at the longest text.

Guesses: 60 seconds, 14 days, nine points. Assumed, to prove first in slice 1: a started task can report its last message by the hook the panel's run has, beside the person's own (`hand_over.rs`). Owner question: none.

## Revisions

- 2026-12-28: the sentence of step 6 stands behind a question mark beside its tick, no longer in full under
  Work's box. The owner called the full text under the box messy. It is still what the agent gets, word for word.
- 2026-12-26: first draft, from the owner's messages of that day. The hidden panel became the figure, the walking figure one that stays where it is put, and acts on approval came in.
- 2026-12-26: joined with a second plan and two researches. The need it answers became what came of a task (that this brings people back is not shown); a task carries numbered points; the daily line about the map, "since you last looked" and notices of other waiting agents fell; every screen moved from slice 5 to 4. Criterion 3 replaces the one about the words in Work's box, which the test of returned text covers; 4 gained the leftovers.
