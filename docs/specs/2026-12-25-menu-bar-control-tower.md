---
title: "The menu bar as a control tower: which agent waits, where each one works, what Atlas did"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: [a8600513-9149-4ca9-8639-d0f3da2e5048]
---

# The menu bar as a control tower: which agent waits, where each one works, what Atlas did

## Decision

**Build, first slice small and whole.** The menu bar item becomes the place that answers "does anybody wait for me?" without a window. Its panel holds one sentence, what waits, where on the product's map each agent works, and a line each for what Atlas did, what it offers and this Mac. The icon is drawn anew with five states. For it to be true, Atlas has to go on when its window closes.

| Asked for (the owner, 2026-12-25) | Where it went |
|---|---|
| Far more functions in the menu bar item | the panel; six slices |
| Things managed by themselves, a report of the situation | slice 1 (build cache), slice 4 (the engine's three kinds) |
| Live interaction with the computer; a new icon | slice 1 reads it; *The icon* |
| No seam in use; cared for "even when I do not know" | *Unopened, it still works* |
| A control tower no other product can follow | *What is hard to copy*; slices 1 and 5, and what the map must gain first |

## Person and moment

A developer who has given work to several Claude Code or Codex sessions on one Mac and is now in another app.

- *Request*: the table above. *Episode* (record `96a5599f`): a task that waited read as running, so nobody was told.
- *Episode* ([experiment](../experiments/2026-12-24-four-fifths-of-the-time-was-waiting-for-a-press.md)): 5 permission questions in three jobs held 384 of 486 seconds, scripted and run once each. The cure was fewer questions, with no guard loosened. That rule holds here: **an answer is made quick, and a question is made needless; nothing is allowed in the person's place.**
- *Belief*: that this glance keeps Atlas running all day. Not observed. No policy brief was read.

## Today

Read at `c1b7474bdb`.

| Part | Now |
|---|---|
| Menu | Open and Quit (`app_shell/tray.rs:66-87`), macOS only |
| Icon | 32 px, hard-edged, no scale given, so it is drawn 22 pt tall: 32 dots spread over 44 on Retina. The ring has a hole at the lower left, the needle has lost its two halves |
| Closing the window | **ends Atlas and every agent it started** (`lib.rs:1025-1052`) |
| Quitting | asks about unsaved words, never about agents at work (`app_shell/quit.rs`) |
| Who waits | put together in the page, for the open folder (`use-for-you-sources.ts:352`); no Rust answer holds it |
| Claude Code sessions | state from `claude agents --json`, which lists this computer's; Atlas keeps one repository's. Never what is asked. Of Codex only that it runs, and where |
| Which concept a changed file belongs to, and two tasks in one place | Rust, for tasks Atlas started (`task-changes/src/overlap.rs`) |
| CPU, memory, ports, disk, build cache rule | Rust, macOS; off when the page hides |

## Problem and alternatives

Work goes on where nobody looks, the only window that knows must stay open, and a notice is gone once dismissed.

| Way | Gives | Verdict |
|---|---|---|
| A longer native menu | cheap, best with keyboard and VoiceOver | taken in as the fallback: it cannot show a whole command or a map |
| An item for each figure, a moving icon, or a panel round the notch | always seen | loses: many items hide first, one app fell from 10% CPU to 1% by standing still, and only some Macs have a notch |
| **One item, one panel** | an answer in one look, depth on a press | **chosen** |

A crowded bar hides items, so **everything in the panel is also in the window**, and the item can be hidden. **The belief that would sink it:** waits are rare. *Probe, before slice 1:* on the owner's Mac, count in the last 14 days of session files the permission questions that stood for over 2 minutes. *Pass:* 3 or more on at least 7 days. Below it, slice 3 goes first.
*Tried on 2026-12-25: it cannot be counted.* Of 13 days with prompts, one still has all its session files (12-25) and four have some; the rest are gone from the disk. The files say who allowed a
command, and 39 requests were answered by a person. Over 2 minutes stood at most 5 on 12-24 and at most 9 on 12-25, trial folders left out. *At most*, since for a helper agent's command only its end is
written, so the time it ran is in the figure; with the start known it is 1. So the belief is neither held up nor sunk, and slice 1 goes on. The tower keeps this count itself from its first day.

## What is hard to copy

Sixteen tools were read at their own pages ([research](../research/2026-12-25-control-towers-for-agents.md)). Answering from the notch or a phone, keeping the Mac awake and following sessions started elsewhere exist already, and some do them better than Atlas does. None of the sixteen names the part of the product an agent works in, or warns when two agents work on one feature. Smaller tools do single pieces of it.

| What only a map can say | What must be true of the map | Today, measured on 14 days of this repository |
|---|---|---|
| **1. Where and why**: "Review, 12 min", not a branch name | nearly every changed file has one place | of 193 merges with up to 60 app files, 34% touch a file a concept cites, 71% counting its folder. **Good enough to start**; without a place the row names the folder |
| **2. Two agents pull one feature apart**, also in different files | that, and each place holds what was decided there | 281 pairs were under way together; 26 shared a file. For pairs without one, the folder rule was mostly wrong in 12 pairs read by title. 0 of 42 places name a decision. **Not yet** |
| **3. What a finished change touches next** | links between places that say why | by imports alone 147 of 585 pairs "touch", nearly all through shared parts such as the dialog. **Not yet** |

So slice 1 says 1, slice 5 brings 2 for shared files, and the rest waits for two marks: **M1**, 90% of changed app files have one place that a reader calls right; **M2**, places carry decisions ([Start a task from the map](2026-12-25-start-a-task-from-the-map.md)).

## Unopened, it still works

| Test | Rule |
|---|---|
| Does it ask only where it must? | What can be undone is done and listed: a failed reading is tried again, finished tasks fold away, the engine's **Did**. A press is needed for what cannot be undone, costs money or reaches others. An agent's permission question is always the person's |
| Is there nothing to set up? | The first start lists the Claude Code sessions already running on this Mac; a press opens that folder on the map. Leave to send notices is asked at the first wait, not at the start |
| Is the place kept? | A row opens the window at that task, with map, scroll and unsent words as they were left. A question answered in one place goes from the panel, the window and the notice |
| Does a person who never opens it lose anything? | A wait of 5 minutes sends one notice that names the place, once. What was done stays listed until seen, and a session that stopped stays listed with its time while it runs, and **Put back** must not run out before that (asked of the engine's plan) |

**Out of reach:** with notices refused and the item hidden, only the window shows a wait, and it says so. While Atlas is not running, nothing is cared for.

## The panel

At most 800 pt tall, then it scrolls. First stands what costs the person most if missed.

| Part | Says | Slice |
|---|---|---|
| Sentence | who waits; else what runs; and whether the Mac is busy | 1 |
| Waiting | place, agent, since when, **the whole command** and its folder, Allow once, Deny, Open terminal | 1 opens the place, 2 answers |
| Map | the product's areas; a mark where each agent changes files; two marks in one ring when they share files | 1 |
| Working, finished | what was asked, place, state, time; by project if several | 1 |
| Started outside Atlas; this Mac | what Atlas can and cannot read; CPU, memory, disk, whose work it is, and what Atlas itself takes | 1 |
| What Atlas did · Offers | the engine's **Did** and **Offers**, with Put back | 1: build cache; 4: all |
| One line to hand over work | project and place, both shown as a guess to change | 6 |

**Not in it:** charts, Git acts, review of a change, settings, sound, a score, any answer that needs a document read first. Nor dropping a file on the icon: slice 0 looks whether macOS 27 lets it through. **The engine's words** are its own plan's: Did, Offers, Needs you; Watching, Working, Holding back, Stopped itself, Paused, Off. The panel adds no rule.

## The icon

Four directions were drawn at 22 pt on light, dark and tinted bars. **Chosen by the owner: the Atlas compass**, drawn for this size, so the Dock and the menu bar show one thing. Lost: the map (reads as screen brightness), Moru (`docs/design/brand.md`: not a work detector), a tower (reads as a table). Black and clear only.

| State, strongest first | Drawing | When |
|---|---|---|
| Needs you | a dot breaks the ring at the needle's tip; the number from 2 on | anything waits for the person |
| Trouble | "!" in a closed ring | an agent failed, a reading failed twice, or the engine stopped itself |
| Working | filled needle | an agent or Atlas works |
| Paused | two bars | the person paused the engine |
| Quiet | hollow needle | none of these |

It changes only with the state, by one 240 ms turn; none with Reduce Motion. Its spoken name says state and number.

Trouble also stands for an agent whose state Atlas cannot tell. Until every source was read once the icon is not Quiet and its spoken name says so; its drawing is settled with the icon's own pull request.

## The computer: what is possible, what it asks, what it costs

| Signal or act | Permission | Note |
|---|---|---|
| Sessions, processes, load, disk | none | read today |
| What Claude Code asks, and an answer | none of macOS. For tasks Atlas starts: one hook in the settings file Atlas hands over for that run | writes nothing of the person's. For sessions started elsewhere it would change their settings: asked for, shown, removable; later. Codex has such a hook too, which the person must trust there |
| Keep the Mac awake; read battery, heat, Low Power Mode, time since the last key or click | none was asked in a trial | not used: Claude Code holds the Mac itself where it was read, and a closed lid sleeps all the same ([Away and back](2026-12-27-away-and-back.md)). Since 2027-01-02 a switch holds it while an agent works ([decision](../records/decisions/2027-01-02-mac-awake-while-agents-work-ff851189-4b5b-4c47-a58f-ffcf82f9bfa2.md)) |
| Notices; open at login | macOS asks; the person can refuse | at login Atlas opens in the menu bar only; if macOS or the person turned that off, Atlas leaves it off |

**Budget:** at rest one process without a web page, at most 60 MB and 0.1% of one core; with three agents and the panel closed at most 100 MB and 0.5%. It is a gate: [Atlas at rest](2026-12-25-atlas-at-rest.md) holds the table, the way there and the checks. Nothing is asked on a fixed clock; a change in the session files or a hook wakes Atlas.

## Flow

1. When the person closes the window, Atlas stays in the menu bar and its agents go on. The first time, a line under the icon says so, asks nothing and goes by itself; the old way is in it and in Settings. 
2. When an agent waits, the icon shows the dot, without a sound. When they press it, the panel opens; Escape or another app closes it.
3. When they press a row, only its mark stays bright, with **Open**. When they press **Allow once** (slice 2), that one request is answered and the row says what runs.
4. When the same kind of question came 3 times in a week, one line offers the way to make it needless, in Harness.
5. When they come back to the desk (slice 3), the panel shows what waits, then what works, then who stands still and since when, the last to stop on top. Atlas does not keep the Mac awake.
6. When they quit with agents at work, Atlas names them: quit when they are done, now, or not.

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| No folder; quiet | `tower.none` and the sessions found on this Mac; `tower.quiet`, then the last thing Atlas did | open one of them or a folder; hand over work |
| Could not read, or only in part | `tower.stale` or the row says it, with the time of the last picture, which stands dimmed; never "nothing waits" | read again, open the terminals |
| Largest case measured: 13 at once | waiting first, projects as groups, the rest folded | open a group |
| Item hidden; Windows, Linux | no item; the window says the same | Settings; the window. Later: Windows needs light and dark pictures and starts hidden; many Linux desktops give no click, so a menu only |

## Copy

| Key, under `tower` | Where it appears | English (no content-designer has judged it) |
|---|---|---|
| `waits`, `works`, `quiet` | sentence | {count, plural, one {1 place waits for your answer} other {# places wait for your answer}} · Nothing waits right now · All quiet |
| `stale`, `none` | sentence | No reading of your agents for {age}. This is {time}. · No folder is open yet |
| `cannotUndo`, `outside.codex` | request; outside Atlas | In {folder}. A command that ran cannot be undone. · Atlas sees that it runs, not what it does. |
| `closed.title`, `quit.title` | first close; quit | Atlas stays in the menu bar · Quitting now stops {count, plural, one {1 agent} other {# agents}} |

## Architecture

- **Rust holds the tower's answer**, joined from the owners that exist (started tasks, sessions, machine facts, build output). The icon and the native menu live from it with no page. The page is given back when the window closes, except while one of the page's own chats works; that ends with S18.
- **The panel is the system's own views**, made on opening and dropped on closing (2026-12-27; first planned as a second page).
- **The keeper (S20, S21) is not needed**: closing is not quitting. Quit, crash and update still end agents.

## Slices

| Slice | Alone it gives | Ends when |
|---|---|---|
| 0. One day on a Mac with macOS 27, no feature | whether a panel under the item takes the keyboard, closes, and stands over full screen; whether a waiting hook leaves the question open in the terminal; what Atlas costs at rest | written down; if the panel fails, slice 1 uses the native menu |
| 1. **It stays, and it says who waits and where** | the new icon, one look over every granted project, closing without ending, opening when the Mac starts, a quit that names agents | criteria 1 to 5; missed, neither staying nor opening by itself ships |
| 2. Answer here | Allow once and Deny for tasks Atlas started and its own chats | criterion 6 |
| 3. Away and back | who stands still and since when, without a press | [own spec](2026-12-27-away-and-back.md) |
| 4. The engine's report | Did, Offers, Pause for every kind | with the engine's plan |
| 5. Two agents, one feature | shared files, in the feature's name, before the merge; more as M1 and M2 are met | own spec |
| 6. One line from anywhere; Codex; sessions started elsewhere | the tower for all agents | own specs, a decision for each new reading |

### Slice 0, read on 2026-12-25

Figures: [at rest](../research/2026-12-25-what-an-app-costs-while-nobody-looks.md) and [the hook](../research/2026-12-25-control-towers-for-agents.md). Atlas at rest takes 11 MB, 15 with its icon, and 0.0006% of a core; after a closed window it
would take 42 MB, once WebKit's helpers are ended. A page as panel is drawn in 80 ms. A question stays open in the terminal while a hook waits. **Open:** the panel's keyboard, closing and full screen, and a file dropped on the icon, which need the owner's
hand for two minutes. Until then the panel is not built, and the native menu stays possible.

### Slice 1 in pull requests

Each is small and lands alone. What is not whole is not wired into the app, so nobody meets half of it; the house rules allow no build flag (R-FLAG-1, R-FLAG-4 in `docs/architecture/detail/conventions.md`).

| | Holds | Ends when |
|---|---|---|
| 1 | the tower's answer as a crate of its own: what each source last said goes in; one state, one sentence's facts and the rows come out | criteria 1 and 3 as Rust tests |
| 2 | what wakes it: `session-signals` tells when a session's state changed and when a list is due (*Atlas at rest*, 3) | a real write on the disk is told; the times as Rust tests |
| 2b | the two joined over every granted project, with nobody looking, as the crate `tower-watch`. A wait counts once its session's file was still for 1 s, so that one a hook answers never shows. When changes come without a notice twice, it looks every minute | no fixed clock while notices come; criteria 1 and 3 as Rust tests, one of them on a real folder |
| 3 | `pnpm perf:app-open -- --rest` and its rows in `budgets.json` | it fails on a page or a clock put in on purpose |
| 4 | the page given back: its place, its unsent words and the choice to have the session list read kept by Rust, the time of the next schedule in Rust, WebKit's helpers ended, a start with no window | criterion 2 and *Atlas at rest* 1, 2 and 4 |
| 5 | the first use, so it may land before 3 and 4: the app hands 2b its lists and folders, and the compass in five states and the native menu show the answer. With a decision record: today the list is read only while a screen that shows it is visible (`236a2b21`, `a4745bcf`, `surface-exceptions-workshop.md`) | the icon changes only with the state; the second row of the budget on scripted sessions; criterion 1 in the built app |
| 6 | the panel, or a longer menu if the trial by hand fails | keyboard, VoiceOver, light and dark; a `product-designer` that did not draw it |
| 7 | closing without ending, the release check of the first row, the quit that names agents, one notice after 5 minutes | criteria 2 and 5 |
| 8 | opening with the Mac, its line and its switch | criterion 4 on the owner's Mac |

If the first row of the budget is missed after 4, neither 7 nor 8 ships.

## Acceptance criteria

1. **Nobody waits unseen.** Given two granted projects and the window closed, when a session of the one not in front waits, then the icon shows it within 12 s and the row names its project. *Rust test and a walk of the built app, new.*
2. **Closing is not ending.** Given a task at work, when the window closes and opens again, then its terminal is the same one. When the Mac restarts, then Atlas is in the menu bar with no window. *Built app, new.*
3. **Unknown is said.** Given a session list that fails twice, then the icon is Trouble and no text says that nothing waits. *Rust test, new.*
4. **Cheap at rest.** Given the budget above, then the checks of *Atlas at rest* meet it, on the owner's Mac and in the release check. *New.*
5. **Unopened, nothing is lost.** Given the panel never opened, when a wait stands 5 minutes, then one notice went out, not two, and the next opening lists it and all that was done since. *Rust test, new.*
6. **One press, one answer.** Given a request that was answered in the terminal meanwhile, when Allow once is pressed, then nothing is sent and the row says so. *Rust test, new.*

## Risks

1. **A command allowed at a glance.** The whole command shows, one press answers one request, there is no "always".
2. **The lead is short.** The pieces exist apart in other tools; what lasts is the map a team keeps in its repository.

## Forecast

60% that in the second week after slice 1 the owner runs Atlas with its window closed on 4 of 7 days and opens the panel 5 times a day. Read from
the app's own log on that Mac. *Guesses:* 12 s, 5 minutes, 800 pt, the budget; and that the session list holds sessions in plain terminals, as Atlas's reader expects.

## Owner question

None open. Decided by the owner on 2026-12-25 (record `a8600513`), each as recommended:

1. **Closing the window** keeps Atlas in the menu bar. **The icon** is the compass.
2. **When the Mac starts**, Atlas opens by itself, in the menu bar and with no window, only while the budget is met. It turns on with the first work handed to an agent, one line says so, and one switch ends it.
3. **Sessions started outside Atlas**: a hook for them is decided after slice 2 has run for a week. Until then none is added.

## Revisions

- 2026-12-25: first draft; then the owner's decisions; then *Unopened, it still works*, from the owner's words that day; then the cost at rest as a gate.
- 2026-12-25: the probe on waits tried and found not countable; slice 0 read, but for what needs a hand; slice 1 split into eight pull requests.
- 2026-12-25: what the icon and the native menu say is drawn from real sessions and picked, one line for each project; `docs/features/menu-bar.md` owns it. Only the project open in the window can be answered from there, so another project's line says where to answer.
- 2026-12-26: row 4 and most of row 7 stand behind a build flag after all, `ATLAS_PUBLIC_STAYS_AFTER_CLOSING`, since closing reaches into the window's own code and cannot lie beside it unwired. It goes with the pull request that turns staying on.
- 2026-12-26: the line at the first closing has no button in it: it names the menu's Quit and the setting, and goes after 15 seconds. The quit that names agents was there already: the question counts the terminals and chats that would end. *Quit when they are done* is not built.
- 2026-12-25: no build flag. The parts land unwired, and the app is wired to them together with the icon and the menu.
- 2026-12-26: rows 4 and 7 are for everybody on a Mac; the build flag is gone, and `rest-macos` holds each release to the first row of the budget. Left are the panel (row 6) and opening with the Mac (row 8).
- 2026-12-26: each closing on something that runs or waits says so in one line, for six seconds, in place of a question: nothing ends, so there is nothing to decide.
- 2026-12-26: row 8 is built with macOS's own login items (`SMAppService`), told apart by the mark macOS puts on the event that opens the app. It goes on with the first agent or terminal at work. A schedule waits until the window was opened once. Left is the panel (row 6), and criterion 4 on the owner's Mac after a real login.
- 2026-12-26: a schedule runs after a login with no window opened.
- 2026-12-26: *Quit when they are done* is built. It is offered where only agents are at work and Atlas can read what they do. An agent that waits for the person, or whose state is not known, is not done; a program the person started is not waited for. Opening the window ends the plan, so Atlas never quits under a hand.
- 2026-12-26: the owner's hand tried a panel: it opened in 13, 2 and 3 ms, took the keyboard while another program stayed in front, and closed on Escape and on a second press. Not tried: a click on another program, full screen, and a file dropped on the icon.
- 2026-12-27: row 6 is built, of the system's own views and not as a second page. Closing the window ends WebKit's helpers to stay under 60 MB, and a page as panel would bring them back at each opening. So *Architecture*'s second page, its grants and its one-window check are gone. Of the table in *The panel*, slice 1 has who waits, what works and what is idle; the map, this Mac and what Atlas did are not in it yet.
- 2026-12-27: slice 2 is for tasks Atlas started; a conversation in Atlas's own chat keeps Open, since its request is held for the page alone. The whole command stands in the panel up to 12 drawn rows, and a longer one keeps Open. An answer that comes too late is worded so that it holds whether the request is over or stands in the terminal, because Atlas is not told which. The line of the copy table that a command that ran cannot be undone is not drawn: the card shows the task, its folder, the whole command and the agent's note, and says only what is unusual, as a start outside the folder, no sandbox or the background.
- 2026-12-27: slice 3 no longer keeps the Mac awake, and the switch for battery with its 20% is gone. Claude Code holds the Mac awake itself while it works, on battery too, on the one Mac that was read; a hold of Atlas's own would add only Codex, of which Atlas cannot tell work from rest. The account on return needs no 10 minutes and no reading of the last key: Idle opens unfolded, with times. What would bring staying awake back stands in [Away and back](2026-12-27-away-and-back.md).
- 2026-12-27: slice 4 begins with one line, the build cache that Atlas cleared by the person's rule. It is read as the panel opens and from memory, so it costs nothing at rest and waits for no engine. Offers, Pause and the other kinds come with [the engine's plan](2026-12-25-atlas-takes-care-by-itself.md).
- 2026-12-27: Moru stands in the panel's first row. The owner found the same compass twice dull, as one comes to the panel by the compass, and picked him over line drawings from a picture of both on five situations. One figure only: a Moru in each row that waits would be a crowd. The panel is 420 points wide instead of 392, so that no sentence is cut for him.
- 2026-12-28: *This Mac* is built, wider than the table in *The panel* had it: CPU and memory as bars that name who takes the most, the disk, the heat and fans, and the ports. The owner found the panel thin and asked for it. It is read only while the panel is open, so the budget at rest stands. No chart over time: that would need reading while closed.
- 2026-12-28: *Plan use* is built, which the table in *The panel* did not have: what Claude Code and Codex have used of their plans, above *This Mac*. The owner asked for it for every connected agent; Codex is the one other agent whose maker documents a way that could be tried on the Mac at hand. It is asked only while the panel is open.
