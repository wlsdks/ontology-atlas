---
title: "Learn from corrections: say it twice, never a third time"
doc_type: spec
status: draft
area: harness
date: 2026-12-25
decisions: [4919ff56-3a5b-474c-a93e-e7b662172b73]
---

# Learn from corrections: say it twice, never a third time

## Decision

**Test first, then build smaller.** When a person has told their agent the same thing in two sessions, Harness › Improve proposes
one line that keeps it, shows their own words beside it, and says where it will be read. Keep writes it, later sessions show
whether the correction came back, and **Take back** removes it in one press. One evening of counting on the owner's Mac decides
whether it is built at all; if not, this file turns `historical` with the counts in it.

Most of it exists or was decided on 2026-11-27: Improve's board, Keep, Undo and history are built, and record `4919ff56` allows the
reading and the sending. This spec takes over point 6 of Later in [Self-improvement in Harness](2026-11-27-harness-self-improvement.md)
and changes one thing: **a correction about one part of the product is kept at that place on the map**, so it is read when work
starts there and costs nothing otherwise.

| Asked for | Where it went |
|---|---|
| Atlas learns, grows stronger, fits its user | Slice 1, from the strongest signal there is: the person's own corrections |
| "Improves itself" | It proposes by itself and applies nothing by itself. Later 3 says what would earn more |
| Shows whether it helped; back in one press | Slice 1: whether the correction came back. It never says "Helped", for the reason under Counting. Take back stands there at any time |

## Person and moment

A developer who hands changes to Claude Code (decision `1c8b10e1`) and hears themselves say it again: not that way, I told you.

- *Request* (the owner, 2026-12-25): a tool that learns and grows stronger like an AI model, improves itself and fits its user.
- *Episode*: the owner has had every view on planning kept by hand, one line each, in the planner's definition
  (`.claude/agents/product-planner.md`, "The owner's planning lenses", 19 lines before today). It is this feature, done by hand.
- *Episode* (2026-11-27, a labelled sample of 50 messages the owner typed): 13 stated a preference
  ([Asked, not done](2026-11-27-missed-requests.md)). How many repeated an earlier one was not counted. No policy brief was read,
  and the planner's three places were not walked (`docs/engineering/agent-team.md`).

## Today

Read at `e38cc368`.

- Improve learns seven habits from counts and never reads what was typed: a message becomes "typed or not"
  (`src-tauri/src/harness_improve/analysis/records.rs:1-6`). A kept note is judged Helped, No change or Worse
  (`src-tauri/src/harness_improve/analysis/verdict.rs`). On 2026-12-12 no judgment had enough sessions yet
  (`docs/ontology/capabilities/harness-self-improvement.md`).
- The corrections run is specified and not built (exception 8, `.claude/rules/surface-exceptions.md`). Its own test, five real
  corrections among the first 50 candidates, is nowhere recorded as run.
- **The easy thing people do instead:** nothing, because Claude Code writes notes from corrections by itself
  ([research](../research/2026-12-21-agent-memory-systems.md), S28). It is free and at the right moment. It is also unseen, for
  one agent on one computer, never counted, and its index line is loaded in every session wherever the work is.

## Problem and alternatives

A correction is lost for two reasons: it stays in one conversation, or it is kept somewhere every session loads. Instruction files
did not raise success, their effect on cost is disputed (same research, S21, S22), and models follow fewer instructions as they
grow in number (the older spec's sources). Memory helps when it is right and fits the task, and harms when not (S18, S19).

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| Leave it to Claude Code's notes | no press | the four lacks above | the one to beat; Later 1 shows those notes |
| Every correction becomes a rule | nothing is missed | piles up; one bad day becomes law | loses |
| A button beside each message | exact, no model | Atlas sees no words in a terminal, and people do not press while annoyed | loses; **Add a decision** in [Start a task from the map](2026-12-25-start-a-task-from-the-map.md) covers the person who wants to |
| A model trained on the person | nearest to the owner's picture | needs a server or a large computer; cannot be read or taken back line by line | loses |
| **Twice in two sessions, proposed, kept at its place** | few lines, each earned, each read where it matters | one press to look and one to send; one use of the agent | **chosen** |

**Where this differs from the owner's picture.** A model gets stronger by changing inside, unseen. Atlas would get stronger by a
short list that anyone can read. That is slower and less like magic, and a person can correct it. An agent asked to bring an old map
up to date lost 3 to 11 true statements a run ([experiment](../experiments/2026-12-25-agents-fill-a-stale-map.md)), so Atlas only adds.

**The belief that would sink it:** the same correction really comes twice. **The test, before anything is built**, by a script that
only reads, on the owner's Mac. It first says how many days and sessions are there, since that Mac kept 7 days on 2026-12-11; with
under 20 sessions it waits. Then it prints the newest 50 messages typed right after the agent had used a tool, and the owner marks
them. Nothing leaves the Mac. The marks, fixed now:

- at least 5 of 50 are corrections (the mark of 2026-11-27), and at least 3 say again what one from another session said;
- a third of the corrections followed a change in files of one concept; with fewer, all lines are notes and the map stays out;
- without a mark: how many notes of type `feedback` Claude Code wrote itself in that time.

Below the first this is not built. **Add a decision** stays as the only way to keep a correction, and the result is written here.

## Flow

1. A quiet row under the habits says how many messages were typed right after the agent had done something. The check counts them
   without reading words. A switch in the row, off at first as `4919ff56` asks, names what is read and who would get it.
2. When it is on and the person presses **Look**, Atlas reads those messages on this computer and lists them. A message can be left
   out. **Send {count} to {agent}** sends the listed text, and from the second look the kept lines. Before it nothing leaves.
3. When the answer comes, at most three proposals stand on Improve's board and in Needs you. Each shows the line, the person's own
   words from both times with their dates, and where it goes.
4. Where it goes is filled in. When both corrections followed changes in files of one concept, it is that place on the map; else it
   is a note for the whole repository. The person can switch it and can edit the line.
5. When they press **Keep**, Atlas adds the line: under the concept's `## Decisions`, ending in "(kept from a correction, DATE)", or
   as one new note and one index line, as Improve writes today. It never rewrites or joins lines. **Undo** stands in the toast.
6. When a task starts from that place, the line goes with it, by the other spec. A note is read by Claude Code as any other.
7. When the person looks again, a second, fresh session that did not write the lines says which messages repeat one. The kept row
   counts them and shows each message, and the person can strike a wrong one.
8. When a kept line came back twice, its row puts a request in the chat beside the map, unsent: turn this into a check or a hook.
9. When the agent grouped two things that are not the same, **Not the same thing** drops the proposal and the pair is not shown
   again. A proposal that fails the text checks of `4919ff56` (a command, a link, copied or hidden text) is dropped and counted.

**Counting.** Corrections are rare, so silence proves little. A thing said in 3 of 20 sessions stays away from the next 15 by luck
alone in 9 of 100 cases, and one said in 2 of 20 in 21 of 100. So a row reads "Has not come back" only after enough sessions that
luck would explain it in fewer than 1 of 10 cases: 22 sessions for 2 of 20, 15 for 3, 9 for 5. Only sessions that were looked
through count, and for a place, before and after, only those that changed its files. Until then it reads "Watching", which can
last weeks. The sessions that raised the line are among the 20, so the row says what happened and never what caused it.

## States

Website: none. Improve's own states (off, not checked, folder refused, managed settings, Windows) stay as they are.

| State | What the person sees | What they can do next |
|---|---|---|
| Nothing to look through | no row | nothing |
| No agent connected | the row with `corrections.noAgent` | open Agents; the messages can still be read |
| Reading or sending; nothing said twice | `corrections.asking` with the time; `corrections.none` | Stop; look again later |
| The agent failed or stopped | the reason, the list as it was | send again |
| Proposal | line, both quotes, place, bytes a note adds to every session | Keep, edit, switch the place, Dismiss |
| Kept | `corrections.watching`, `.quiet` or `.back` | Take back |
| The concept or note changed since | Improve's refusal; nothing is written | look again |
| Largest case | 300 messages, 256 KB, the newest first; it says how many were left | send, then look again |

## Copy

Keys under `harnessImprove.corrections`. The Korean is drafted beside this spec, outside `docs/`. Keep, Dismiss and Undo exist.

| Key | English |
|---|---|
| `row` / `switch` / `look` | You wrote {count} messages right after your agent did something. / Find what I said twice / Look |
| `send` / `leaves` | Send {count} to {agent} / Only these texts and the lines you kept go to {agent}, which sends them to its provider. |
| `asking` / `none` / `noAgent` | {agent} is comparing them / Nothing came up twice in {count} messages. / Connect an agent to compare them. |
| `twice` | You said this {count} times, on {dates} |
| `atPlace` / `everywhere` | On the map, at {title}: read when a task starts there / For the whole repository: read at every start |
| `shared` | This line goes into your map's files, which Git shares. |
| `watching` / `quiet` / `back` | Watching, {done} of {needed} sessions / Has not come back in {count} sessions / Came back {count} times |
| `takeBack` / `notSame` | Take back / Not the same thing |

## Mistakes and edge cases

- **A bad line was kept.** Take back removes that one line, whenever. A line the person edited since is theirs and stays, as today.
- **Two kept lines disagree.** The proposal shows the older line of that place beside it; Keep then asks which one holds.
- **A pasted message** can carry an order. Hence the text checks, two sessions, the quotes in view and Keep.
- **A correction about a person, a customer or a secret.** Secret-shaped words are masked before the list is drawn. The rest is for
  the person to leave out, which is why every message stands in the list.
- **Another agent's provider.** Words typed to Claude Code and sent to another agent reach a second provider. The row names it.

## Out of scope

- Codex sessions, which need their own record; and a line in `AGENTS.md`, which `aa764ca0` allows, until notes and places show use.
- A lesson for every project: each belongs to one project, and one for all is not decided yet. Levels have their own plan.

## Acceptance criteria

1. (new) Given planted sessions with one correction in two of them and another in one, when the stand-in agent answers, then one
   proposal stands, with both quotes and dates.
2. (new) With the switch off no message is read. Before Send no byte of one leaves the reader and the page. After it the request
   holds the listed texts, their numbers and the kept lines, and no session name, path or date.
3. (new) Given both corrections after changes in files of one concept, Keep adds one line to that concept, every other byte is the
   same, and Take back a week later removes that line alone, though the person edited another.
4. (new) Given a kept line from 2 of 20 sessions, the row reads Watching at 21 later sessions without a repeat, Has not come back
   at 22, and Came back at the first repeat.
5. The owner keeps at least one of the first three proposals unchanged, and says a week later that they would keep it again.

## Risks

- **It proposes what everybody knows** ("run the tests"). So it needs two sessions, quotes, and at most three at a time.
- **Kept lines pile up and go stale.** A place's line costs nothing elsewhere. A note is counted against the limits Improve has.
- **Claude Code gets better at this by itself.** Then the place on the map, the count and all agents alike are what is left. If the
  test finds that its own notes already hold most repeats, build Later 1 instead.

## Forecast

40% that the test passes both marks; if it does, 50% that criterion 5 holds four weeks after release. The lead reads both.

## Later

1. **Show what the agent wrote down by itself**: Claude Code's own notes in Improve, each with Take back and a place. Nothing is
   sent. Next when the test counts five or more of them; showing a note's text needs a record.
2. **Into a version of the harness.** Once versions exist, a line for the whole repository joins the next version instead of a loose
   note, and going back to the earlier version takes it back. That plan decides how.
3. **Applying by itself.** When 19 of 20 proposals were kept unchanged and none was taken back in 30 days, ask the owner whether
   lines for one place may apply by themselves, shown and undoable. The second error in 20 returns them to Keep (`eea49c8a`).

## Guesses

That the concept of a changed file, as Work finds it, is the place a correction is about. The test's count shows how often there is
one; 59% of merges here marked none, so many lines will be notes. The place depends on the other spec: if its trial fails, decisions
do not go to agents, and all lines are notes. The build brings one decision record: the kept lines in the request, the second
session, the new count in Improve's numbers, and the write under a concept's `## Decisions`.

## Owner question

1. **Run the test on the owner's Mac?** It reads their messages there, and they mark 50. Recommended: yes, first of all.
2. **Send on a press each time, or by itself once allowed?** Recommended: each time, until ten looks have shown what is in them.
3. **Is the place on the map the first choice for a line?** Git then shares it. Recommended: yes, with the note one press away.

## Revisions

- 2026-12-25: first draft.
