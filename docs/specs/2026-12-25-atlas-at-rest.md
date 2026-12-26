---
title: "Atlas at rest: almost no memory and CPU while nobody looks"
doc_type: spec
status: draft
area: agents
date: 2026-12-25
decisions: [a8600513-9149-4ca9-8639-d0f3da2e5048]
---

# Atlas at rest: almost no memory and CPU while nobody looks

## Decision

**Build it as the first part of slice 1 of [the control tower](2026-12-25-menu-bar-control-tower.md), and hold it as a gate.** Atlas opens by itself when the Mac starts, so it has to cost
almost nothing there: one native process, no web page, nothing asked on a clock but one look in 5 minutes. **If a build misses the gate, opening by itself is not shipped**, and neither is staying after the window closes.

## Person and moment

- *Request* (the owner, 2026-12-25): opening with the Mac is right, but background memory and CPU have to be nearly none, or people will complain loudly; it needs extreme optimisation.
- *Moment*: a developer looks into Activity Monitor because the Mac feels slow, sorts by memory, and finds an app they did not open.
- *Belief, not observed*: that people judge by the Memory, CPU and Energy Impact columns there. Users of another app object above all to one that adds itself unasked ([research](../research/2026-12-25-what-an-app-costs-while-nobody-looks.md)).

## The budget

All of Atlas's processes together, the short ones it starts included. Memory is the physical footprint, close to what Activity Monitor shows. CPU is of one core, over 10 minutes, after 3 minutes of rest.
Goals and gates are **proposed before any measurement**; slice 0 may tighten a gate, and only the owner may loosen one.

| State | Processes | Memory: goal, gate | CPU: goal, gate | Wakeups a second: gate | What Activity Monitor then shows |
|---|---|---|---|---|---|
| **At rest**: opened with the Mac or window closed, no agent | 1, no WebKit | 40 MB, **60 MB** | 0.02%, **0.1%** | 1 | CPU 0.0 |
| **Three agents at work**, panel closed | 1, no WebKit | 60 MB, **100 MB** | 0.2%, **0.5%** | 5 | CPU 0.0 to 0.5 |
| **Panel open** | 1 and the panel's page | 200 MB, **250 MB** | 1%, **3%** | none | back to a row above within 60 s of closing |

*Why these.* Atlas's page took 586 MB with 2,000 documents, and two other launchers rest at 380 to 700 MB, one of them on Tauri as Atlas is; so a page kept at rest breaks the first row. 60 MB was a guess; slice 0 read 11 MB with no window yet made, 15 with the icon, and 42 MB after one was closed, so the gate stays and is not loosened. The agents, their builds and
tests are not in the budget: they are the person's work, and the panel names them apart. The open window keeps its own [budget](2026-11-20-performance-strategy.md).

## Today

Read at `cb5e9c1c58`; the places are in the research.

| Part | Now | At rest it has to be |
|---|---|---|
| Start | always makes and shows the window; the page took 586 MB with 2,000 documents | no window, no page, no folder read |
| Closing the window | ends Atlas | the page is given back, Atlas stays |
| Session list | a program started every 10 s while a page asks; about 0.4% of a core for each settings folder of Claude Code in which a session runs | started when a session's state changed |
| Build output, harness check | each looks every minute | one shared, loose clock, or asleep |
| Schedules | the clock runs in the page, so none runs without it | Rust knows the next time |

## How

1. **Two ways to start.** At login Atlas gets an argument and makes the icon, the native menu and the holder of the tower's answer, and nothing else. The window is taken out of the start and made when it is asked for. Folders, the index,
   the search model and the checks of a start wait for the first window or the first agent.
2. **The page is given back.** Closing the window saves the place and the unsent words in Rust, then drops the page and ends WebKit's two helper processes, which otherwise stay for minutes. It stays only while one of Atlas's own chats is at work in it, and goes when that ends. The panel is made on opening
   and dropped 60 s after closing.
3. **Woken, not asking.** Claude Code writes a small file for each session, `sessions/<pid>.json` in its settings folder, when the session's state changes. macOS tells of the write; Atlas opens no such file, since their form is promised to
   nobody, and asks for the list: once the state stood for 1 s, 5 s after the first change at the latest, and never oftener than every 10 s for one settings folder. While a session runs one list comes every 5 minutes unasked, for a killed session, which leaves its
   file as it was. A list that fails is tried again after 10 s, twice, and then once a minute. Every 5 minutes it
   looks unasked, which also finds an account or a folder that was added, and a first session where none ever ran: where no session left a file, that lists a folder and starts no program. A task Atlas started speaks through its hook and needs no list.
4. **One loose clock.** What still needs time (free disk while a rule for it exists, the next schedule) shares one timer that macOS may move by up to a minute. A schedule that is due makes the page unseen, runs, and gives it back.
5. **Less on battery and in Low Power Mode, or when the Mac is hot.** The list at most every 30 s, no build output cleared, no schedule that starts an agent before power is back unless the person set it so. Agents and their waits are still told.
6. **Atlas watches itself.** Every 10 minutes it reads its own footprint and CPU, which costs one system call for each process. Over a gate twice, it sheds in this order: a kept page, the spacing of the list, outside sessions, which the row then says.
   *This Mac* always shows a line for Atlas itself, also when the figure is bad.

## When it turns on

Not at installation. The first time the person hands an agent some work, one line says that Atlas now opens with the Mac, in the menu bar only, with **Do not open** beside it. The switch is also in Settings. An update never turns it on
again, and a switch that macOS shows as off is left off.

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| At rest | the icon; *This Mac*: Atlas's own memory and CPU, now and when the panel is closed | nothing needed |
| Over a gate, shedding | the same line with what Atlas stopped reading | open Atlas; quit |
| Its own figure could not be read | "could not read", never 0 | nothing needed |

## Slice 0, on a Mac: what only a Mac can tell

One day, with an 8 or 16 GB Mac beside the owner's if there is one. Nothing is shipped. Written into the research file.

1. The footprint and CPU of today's main process, and of a build with the window taken out of the start.
2. Whether dropping a page gives its memory back, how much, how soon; and how long the panel takes to open anew. Over 400 ms, a panel drawn without a page is compared.
3. Whether Claude Code writes when it stops to ask, and how late macOS tells; the cost of one list on that Mac.
4. How a start at login is told from a start by hand, and what macOS shows the person.
5. The three rows of the budget, 10 minutes each, three times, with Activity Monitor's own columns written beside them.

## Acceptance criteria

1. **At rest is one process.** Given a start at login, when 3 minutes have passed, then no WebKit process belongs to Atlas and the first row holds. *`pnpm perf:app-open -- --rest`, new, in the built app.*
2. **Closed is as light as never opened.** Given a window with 2,000 documents, when it is closed and 60 s pass, then the first row holds, and opening it again shows the same place and the same unsent words. *The same run, new.*
3. **At work.** Given three sessions that work for 10 minutes and stop twice each, then the second row holds and each wait shows within 12 s. *Scripted sessions, new.*
4. **A schedule still runs.** Given a schedule due in 5 minutes and no window, then it runs within a minute of its time and the first row holds 60 s later. *Built app, new.* Also after a start at login.
5. **It cannot creep back.** From the pull request that ships staying on, the release check on `macos-15` starts the built app at rest and stops the release over 60 MB, over 0.1% or with a WebKit process; a test on every pull request fails when the start at login makes a page or adds a fixed clock.
   The full table runs on the owner's Mac before a release, as the other budgets do. *New rows in `scripts/perf/budgets.json`.*

## Risks

1. **The page still holds work.** Chats and schedules live there today, so giving it back is the largest part of slice 1. If it takes too long, the window closes as today until it is done.
2. **Claude Code may stop writing these files, or write them otherwise.** Then a wait shows up to 5 minutes late. So a look that shows a change nobody told of is counted,
   and the second one makes Atlas look every minute until it is started again. One may be a single notice that was lost.
3. **60 MB may be out of reach** for the main process as built. Then what it loads at the start is cut before the gate is talked about.

## Forecast

55% that the first row holds at the first full try in slice 1; 85% after one round of cuts. Read from criterion 1.

## Owner question

None open. The owner set the aim on 2026-12-25; the figures come back to the owner with slice 0's measurements.

## Revisions

- 2026-12-25: first draft.
- 2026-12-25: slice 0 read ([figures](../research/2026-12-25-what-an-app-costs-while-nobody-looks.md)). The first row can be met; WebKit's helpers have to be ended by Atlas. A start at login and the second row are still to read.
- 2026-12-25: *Woken, not asking* rewritten. Claude Code's own state file tells of a wait at once, and asking after silence would have cost 0.58% of a core with 2 or 3 sessions, over the gate. Asked on a change it was 0.05% over 15 minutes of real work, and 0.16% with scripted sessions beside.
- 2026-12-25: a look every 5 minutes also with no session, in place of a list of signs that a folder or an account was added. It starts no program there.
- 2026-12-26: `pnpm perf:app-open -- --rest` reads the first row. The release check waits for the pull request that ships staying, since no person can bring Atlas into this state yet. Two things a planted page showed: an app
  started from a terminal hides its WebKit processes from the count, so the command opens it as Finder does; and Atlas without a page never reads the session list, because only the page keeps the person's choice and tells it.
  Rust has to keep that choice before the window may close without ending Atlas.
- 2026-12-26: Rust keeps the choice to have the session list read, as the page last said it, and has it at the next start before any page.
- 2026-12-26: the page is given back, in builds with `ATLAS_PUBLIC_STAYS_AFTER_CLOSING=on` and in no release. It differs from *How* 2 and 4 in two ways. **A page that holds unsent words, a chat at work, an open terminal or a running schedule is hidden and kept**,
  and goes 5 seconds after the last of them ends; the words are not yet saved in Rust, so while some stand unsent the first row does not hold. **The page tells Rust when the next schedule is due**, and Rust makes the page unseen for it: read in the built
  app with a folder of one document, a schedule started 2 seconds after its time, no window came on the screen, and the page was gone 5 seconds later. 17 seconds after closing, one process of 28 MB was left. Only the folder that was open has its schedules run, as today.
- 2026-12-26: a review found ways to lose work, and each is closed. Atlas now ends **only the WebKit processes that the page itself names**, since macOS also holds Atlas answerable for those of an app started from a terminal in Atlas. A page that has not read its folder yet
  no longer counts as one without schedules. The turn of the built-in agent, its open card and an update being installed keep the page. A schedule that does not start is tried after 30 minutes, then after twice as long each time, up to 8 hours.
- 2026-12-26: staying after closing is for everybody on a Mac, and the build switch is gone. The release check stands in `build-release-files.yml` as `rest-macos`: it opens a folder of 2,000 documents in the app a release ships, closes the window, waits
  until the page was seen to go, settles for 3 minutes and reads for 5, not 10, since a release waits for it. The menu bar icon is not made in that run (3.4 MB). The test against a start at login comes with opening by itself.
- 2026-12-26: a review before it went to everybody found that closing cut off Teach the AI and a local compile and dropped uncopied results. What only the page holds now says so (`holdPage`) and keeps it. A terminal's end is counted at once, so it no longer keeps a page nobody looks at.
- 2026-12-26: a start at login is told by macOS (`keyAELaunchedAsLogInItem`), not by an argument, since the app itself is the login item. It takes the same way as the measured start with no window.
- 2026-12-26: Rust keeps the time of the next schedule across a restart, beside the two choices it kept already, so a start at login makes the page for it unseen. One that passed meanwhile waits a minute, since a Mac is busy as a person logs in. The folder is the one that was open last, as before.
