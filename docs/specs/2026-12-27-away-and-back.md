---
title: "Away and back: Idle says who stands still, and since when"
doc_type: spec
status: current
area: agents
date: 2026-12-27
decisions: []
---

# Away and back: Idle says who stands still, and since when

Slice 3 of [the control tower](2026-12-25-menu-bar-control-tower.md).

## Decision

**Build smaller: one pull request.** Atlas does not keep the Mac awake ([since 2027-01-02 a switch does](../records/decisions/2027-01-02-mac-awake-while-agents-work-ff851189-4b5b-4c47-a58f-ffcf82f9bfa2.md)). When the panel opens, its **Idle** line is already unfolded: the sessions that stopped last on top, each with its time.

| Asked for in slice 3 | Where it went |
|---|---|
| The Mac awake on power while an agent works | **dropped**: Claude Code does it itself where we looked. What brings it back is below |
| **Awake on battery too**, down to 20% | **dropped**: Claude Code holds the Mac on battery too, so Atlas cannot promise either side of that switch |
| Back after 10 minutes: what waits | built: it heads the panel |
| What ended | this slice, from what the tower holds in memory |
| What Atlas did | slice 4, with the engine's report |
| How long the Mac slept | **dropped**: it explains, and changes nothing the person does next |

**Where this departs from what was decided:** the plan was to hold the Mac awake; the recommendation is not to. A hold of Atlas's own would add only Codex, of which Atlas knows that it runs and not whether it works: the one hold that could keep a Mac awake all night by mistake.

## Person and moment

A developer with several Claude Code sessions on a MacBook, who left the desk and presses the compass on the way back in.

- *Request* (the owner, 2026-12-25): things managed by themselves, and a report of the situation.
- *Episode* ([power log](../research/2026-12-27-who-keeps-the-mac-awake.md)): 56 absences of 10 minutes or more in 7 days, 15 over an hour. In up to 46 of them something that had held the Mac awake for a minute or more ended.
- *No episode found* of a Mac that slept for lack of use while an agent worked. It slept twice, both times with its lid closed.
- *Belief*: that the person asks "who needs the next thing from me?" and not only "who asked?". Not observed.

No policy brief was read; `pnpm decisions:find` has no record on keeping awake.

## Today

Read at `874cad02e7`.

- The panel sorts Idle by the last to stop (`src-tauri/src/app_shell/tray/rows.rs:253`) and holds since when (`rows.rs:75`). Both show only after a press on the folded line.
- One idle session alone stands in the line itself, with no time (`tray/panel/layout.rs`, `fn group`).
- A time under a minute and a time Atlas does not know both leave an empty place (`tray/panel/words.rs`, `Length::of_ms`; `layout.rs`, `fn unfolded`).
- The time is when the tower first saw the state, late by one look at most (`crates/control-tower/src/answer.rs`, `since_at`). It is in memory and in no file.
- Work calls the same session "finished" until it is opened (`docs/features/work-status.md`, *Waiting for you*).

## Problem and alternatives

| Way | Gives | Costs | Verdict |
|---|---|---|---|
| As it is | the answer after one press | the press, and knowing that it is there | loses |
| A group "ended since you last looked" | new ones apart from old | a notion of "looked" that is wrong for whoever answered in the terminal; news that has to be cleared; a fourth list | loses |
| **Idle unfolded, with times** | the same rows on top, since the order is the same | up to 204 pt of the panel's height | **chosen** |
| Read the last key or click, and greet after 10 minutes | "while you were away" in words | a new reading, for a sentence the times say already | loses |

**The belief that would sink it:** that the person cannot pick the ones that just stopped out of all that are idle. *Probe:* the states of the list, once: 2 waiting, 2 busy, **0 idle**. So it could not compare the two lists; it only shows that Idle is short here. What decides is the order: whatever a separate group would hold is always the top of Idle. *At size:* the largest case measured is 13 sessions; with 12 idle, 8 stand in sight and half of the ninth, newest first.
**For staying awake:** that a working agent's Mac falls asleep without it. *Probe:* 4 readings, busy sessions held the Mac and waiting ones did not. *One Mac, one version, a display that never turns off.*

### Against the cases that would break it

| Case | What stands there |
|---|---|
| Panel never opened since Atlas started | the same: the times do not depend on a look |
| Answered in the terminal, or seen in Work | still idle, which is still true. Nothing claims to be new, so nothing is to be cleared |
| Ended and closed | gone from the list, so from Idle, within 12 s. Whoever closed it knows |
| Began again | under Working; when it stops, its time starts anew |
| 12 stopped | the 8 newest in sight; the rest scrolls |
| Nobody pressed anything, but it stopped by Escape or gave up | "Idle" is true of both |

## Flow

1. When the person presses the compass, the panel opens as today: what waits first, then Working, then **Idle, unfolded**, the last to stop on top, each with its time.
2. When exactly one session is idle, or works, its line shows its time at the right, as a row does.
3. When they press a row, Work opens at that session, as today.
4. When they press the Idle line, it folds, and stays folded until the panel closes. The next opening starts unfolded.
5. When the list cannot be read, Idle is not shown and the panel says that Atlas cannot tell, as today.

**Tasks that Atlas started.** Their hooks tell answered, stopped and failed apart. This slice does not use them: "idle" is true of the first two, and a second source would need its own rule for when the two disagree. The cost is known: a started task whose answer failed may stand under Idle in the panel while Work says **failed**. That is the first of *Later*, and there it works with session status off too, since Atlas holds those hooks itself. With session status off, Idle is empty today and stays so.

## States

Website: none

| State | What the person sees | What they can do next |
|---|---|---|
| None idle | no Idle line, as today | nothing needed |
| One idle | its line with project and time | open it |
| Several | the line, and the rows under it | open one; fold |
| Stood still before Atlas could see it | `Earlier` in place of a time, below the others | open it |
| Largest measured | 8 rows and half of the ninth; it scrolls | scroll |
| List lost, off, no folder | as today, with no Idle | Read again; the button there |

**To be drawn** by a `product-designer`, on the owner's real project names: (a) three idle and nothing waits; (b) one card with a command of 12 lines, two working, 12 idle, in the height of a 13-inch MacBook; (c) one idle alone; (d) `JustNow` and `Earlier` beside "40 min". Each in en and ko, light and dark. The question to settle: does Idle, open, take the eye from what waits? If it does, it starts folded whenever something waits.

## Copy

The panel's words stand in Rust (`tray/panel/words.rs`) in four languages, not in `messages/`. Two are new. The exact Korean is here by reference, since this file is English; no content-designer has judged either.

| Key | Where | English | Korean, Japanese, Chinese |
|---|---|---|---|
| `Said::JustNow` | in place of a time under a minute | just now | the strings of `vaultSwitch` ending in `justNow` (`messages/*/vaultSwitch.json:32`) |
| `Said::Earlier` | in place of a time Atlas does not know | earlier | the time word that opens `Said::Waits(_, Waited::Unseen)` in each language, alone |
| `Said::Idle`, `Said::Age`, unchanged | line, row | 3 idle, 40 min | as now |

No word for "finished" or for a turn that ended: Atlas saw a session stop working, and "Idle" says that, in the word Work uses in each language. No setting.

## Mistakes and edge cases

- A row pressed by accident opens a window and changes nothing. Folding is taken back by the same press.
- While the panel is open no row moves; one that stops joins below the others, and the next opening sorts it.
- A Mac that slept: the times go on by the clock, so "4 h" includes it.
- A list lost and found again: a session that did not change keeps its time; one that did says `Earlier`.
- A stop shorter than the time between two looks is not seen, so a time can be older than the last answer by that one.
- Sessions of one project in its own folder read alike, since the menu bar holds no session name (`3c8614d6`, `96bb23b0`). The time tells them apart; Open shows which.

## What it reads, keeps and costs

It reads nothing new, keeps nothing new, and sends nothing: `.claude/rules/local-first.md` and `docs/architecture/` need no line. With the panel closed nothing is added: no timer, no notice of macOS, no wakeup, so the budget at rest of [Atlas at rest](2026-12-25-atlas-at-rest.md) (60 MB, 0.1% of a core, 1 wakeup a second) stands as it is measured. With it open, the minute clock that runs today redraws the times.

## Out of scope

- **A notice or an icon for a session that stopped.** The icon calls only where an answer is needed.
- **Staying awake, on power or battery**, and any sentence saying that something else does it: that is Claude Code's to change.
- **The time since the last key or click.** No row needs it.

### If staying awake comes back

**What brings it back:** the power log of a Mac on power reads `Idle Sleep` between two looks that saw a Claude Code session at work. It cannot happen on the owner's Mac while its display never turns off. So it comes from another person's report, or from 20 minutes with one Claude Code and one Codex task on a Mac with macOS's own settings.

Then these rules hold. In *Quit when agents finish* the unknown counts as work, because the mistake there cuts work off. **Here the unknown counts as rest**, because the mistake burns a night.

| Case | The Mac |
|---|---|
| Busy, in a list read just now, on power | held, by `PreventUserIdleSystemSleep`: the display may turn off |
| Waits for the person; idle; failed | not held: nothing moves until they come |
| State unknown, list lost; Codex and others, of which only the run is known | not held |
| A command left behind an ended turn | not held: Atlas does not see it, and says so |
| Lid closed; low battery; Apple menu | sleeps: no hold stops these |
| On battery; Low Power Mode; hot (`serious` or worse) | not held, or let go at the notice |
| One session busy for 4 hours with no change of state | let go |

**What bounds a mistake:** each hold is given for 10 minutes and macOS itself drops it then. Only a look that saw work renews it, at the look every 5 minutes that exists. So a crash, a hang or a lost list costs 10 minutes, and one stuck session 4 hours and 10 minutes. The calls and their sources are in [the research](../research/2026-12-27-who-keeps-the-mac-awake.md).

## Acceptance criteria

1. **No press.** Given three sessions that stopped 200, 5 and 40 minutes ago, when the panel opens, then three rows stand under Idle in the order 5 min, 40 min, 3 h. *Rust test of the layout, new.*
2. **A wait keeps its place.** Given one waiting session, one working and 12 idle in 800 pt, when the panel opens, then the wait is first and whole, and the 8 newest idle rows are in sight. *Rust test of the layout, new.*
3. **No empty time.** Given a session idle since 20 s, one idle at Atlas's first look, and one alone, then they say `JustNow`, `Earlier` and its time, also to VoiceOver. *Rust test, new.*
4. **True with a real agent.** Given a real Claude Code session with the panel never opened, when it answers, is left for 3 minutes, gets a second prompt and answers again, then the panel shows it as Idle for 3 min, as Working, and as Idle anew; and it is gone within 12 s of its end. *The lead in the built app, before it lands; without that walk it does not land.*
5. **Nothing at rest.** Given the panel closed, then `pnpm perf:app-open -- --rest` holds its limits, and the change adds no timer and writes no file. *The command exists; the second half is read in the review.*

## Slices

One pull request, `feat(menu-bar)`: the four files under `tray/`, their tests, `docs/features/menu-bar.md` (*The panel*: Idle opens unfolded; what `Earlier` means) and a change record. The drawing comes before it.

## Risks

1. **It is noise to someone who only looks for waits.** So Idle stands last, under them, and the drawing may decide that it starts folded while something waits.
2. **It reads as "done".** So no word says finished, and `Earlier` says what Atlas did not see.

## Forecast

65% that the owner leaves Idle unfolded two weeks after the release that carries it. Shown by: no word from them that it is in the way, and that they have opened a session from it at least once. The lead asks on 2027-01-17. The parent's own forecast is not due yet.

## Later

1. **A started task that failed stands with those to look at**, from its hook, also with session status off. Next once a failed task is seen under Idle.
2. **What Atlas did**: slice 4.
3. **Work and the panel use one word.** Work says "finished" of a session that only the list tells of. Next with the next change to Work's list.

## Guesses

8 rows and 204 pt are the panel's own limits today. 10 minutes and 4 hours above are guesses and bind nobody until staying awake is built.

## Owner question

None. Nothing here costs money, sends anything or breaks a promise. To take the decision on staying awake back, name the case in *If staying awake comes back*.

## Revisions

- 2026-12-27: first draft. Staying awake was planned first and dropped after the readings; a group of its own for what ended was dropped for the order Idle has already.
- 2026-12-27: built. The pictures of the product's own drawing settle the question of *States*: the raised cards of who waits lead, and Idle, flat and below them, stays unfolded also then. A session alone names its worktree in the line, or two lines of one project would read alike. Chinese says `Earlier` in a word of its own, since the opening of its waiting sentence cannot stand alone.
- 2027-01-02: staying awake came back, as a switch that is off at first, since the owner asked for it and Atlas now hears each turn of Codex. What differs from *If staying awake comes back* (12 hours, no pause for heat or Low Power Mode, a look every 30 seconds) stands in [the decision](../records/decisions/2027-01-02-mac-awake-while-agents-work-ff851189-4b5b-4c47-a58f-ffcf82f9bfa2.md).
