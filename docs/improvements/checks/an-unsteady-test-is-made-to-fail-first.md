---
title: "An unsteady test is made to fail before it is repaired"
doc_type: improvement
status: current
area: process
date: 2026-12-29
result: "unsteady browser specs are repaired at their cause, most after failing on purpose; of the first ten causes four were faults of the app"
---

# An unsteady test is made to fail before it is repaired

## The problem

CI gives a browser spec two more tries. Ten specs had lately passed only on such a try, or failed once,
and nobody had asked why. The most frequent, a chat stopped in Work, needed a retry in 6 of the last
30 full runs. A retry hides two different things: a spec that did not wait, and an app that loses a
person's press while its screen settles.

## What we did

We made eight of them fail on a Mac before touching them, in one of three ways:

- slow the page's processor 4 to 16 times (`Emulation.setCPUThrottlingRate`);
- answer the page's requests late, or hold back one piece of its code;
- press at a chosen animation frame after the thing appears.

The other two, Changes and the hidden window, we read from what CI kept of the failure. A guess that
did not fail was dropped. Two of ours were: a work card blamed on a late effect,
and a map blamed on its camera's clock.

## What it found

| Spec | Cause | Repaired in |
|---|---|---|
| Work, a stopped chat | the arrived screen took the cursor out of the box being written in | app |
| Organization map, `/` | the shortcut answered a frame or two after the map showed | app |
| Model picker | Stop connecting went away and moved the picker 71 px under the press | app |
| A star closing on the map | with frames over 50 ms, members drew over their domain's larger disc | app, and a rule of its judge |
| Tickets by keyboard | a row was focused under the launch cover, which takes no focus | spec |
| Work card, presses in place | the first measure came before Moru stood | spec |
| Work card, caught gliding | the press aimed at the end the card was leaving | spec |
| Changes, reading place | the press scrolled the page it was measuring | spec |
| Harness, connect | Tab was pressed before the offer stood | spec |
| Hidden window | the offer to clear build cache arrived in the measured minute | spec |

The star's judge no longer limits how far a radius steps in a frame over 50 ms: that limit and "no two
marks overlap" cannot both hold once the camera has gone on. The limit per millisecond stays.

## What it saved

On a page slowed 12 times the star spec failed 4 of 4 runs before and passed 8 of 8 after. The other
specs passed every one of 3 to 6 runs on a page slowed 4 to 6 times; the hidden window was not
repeated this way, only run as CI runs it. How many retries CI still needs is not measured yet.

## What we have not tried

Other specs also needed a retry in those 30 runs, among them `gray-area`, `reopen-where-you-left`,
`library-turn-background`, `monitor-tabs` and `map-neural-entry`. The throttled copies were made by hand;
no command makes them.

The full Linux run of this repair showed two more, both older than it. A spec pressed a domain where it
had stood before an expansion moved it (48 px away by the press), and another pressed `g m` once the
address said Work while the map was still on show. Each failed on a page 20 times slower (1 of 4 and
6 of 6), and passed 6 of 6 there once it waited for the map to rest or for the screen to change.

## Follow-up: five more

Five specs still passed only on a retry in the full Linux runs of the repair above.

| Spec | What failed | Whose |
|---|---|---|
| `monitor-tabs` | a menu press waits for the pane to fade out, and opened its screen over Worktrees, pressed after it | app |
| `agent-turn-survives-navigation` | Moru was pressed once the address said Wiki, over the map still on show | spec |
| `camera-transition` | a late frame at each end counted as part of the move: about 210 ms read as 530 | the spec's judge |
| `map-neural-lit` | each pose was read a frame late, so half the flight read as 1% of it | the spec's judge |
| `code-reader-motion` | the toolbar's chat button, which stands in for Moru, left while the reader's opening was measured | spec |

The first four failed on a Mac before the repair (5 of 5, 2 of 4, 1 of 8, 2 of 5) and passed 6 of 6,
4 of 4, 8 of 8 and 5 of 5 under the same conditions after it.

The last was first written off as gone, because the toolbar as a whole kept its width when Moru's drawing
came late. The next full run failed on the buttons inside it. With the talk's code held back instead,
they went from 189 px to 114 px, the numbers CI had printed. The browser did not count that as a shift
on the Mac, so there the spec did not fail; what was checked is that the buttons now stay still while
the spec measures.

The neural judge needed a second repair: the next full run read 56% at half time, under its 60%. It wrote
down the clock where the map moves by the frame's own time, and it measured to a landing that a late
frame puts off. It now compares the dome's speed before and after the middle of its turn, at the frame's
own time, and leaves the landing out. The flight reads 3.44 times with steady frames and 1.81 to 3.40
with frames up to 500 ms late, 13 of 13 over the bar of 1.2. A flight made linear on purpose was refused
12 of 12, and read 1.00 each time it had frames enough to judge. The pan is no longer judged there.

The camera rule was compared by calculation only, on moves of known length; five attempts to slow the arrow key's own move in
the app did not reach it. With steady frames both rules agree. With frames up to 200 ms late the old
one refused 34% of good 420 ms moves and the new one none, but the new one then catches 36% of 700 ms
moves, where the old one caught all.

## Follow-up: the whole runs of 1 January 2027

We read which tests needed a retry in 16 whole runs. One, a fade of My constellation, needed it in 9.

| Spec | What failed | Whose |
|---|---|---|
| `my-constellation`, no frame with two of him | the judge took the fade's start from the page's clock, and the browser starts it before the page looks again | the spec's judge |
| `map-documents-view` | Enter before the rows of the typed words opened the first row of the earlier words | app |
| `map-documents-view`, again | Search opened under the launch cover got no cursor, and the words went nowhere | app |
| `download-files`, Send | a press before the page's code ran was lost | app |
| `download-files`, a window that plays | the test scrolled before the page had settled | spec |
| `git-side` | the picture of the screen that left holds the same rows | spec |
| `harness-conflicts` | a label measured late draws the lines' old ends once more | spec |
| `reopen-where-you-left` | the empty ground was chosen while concepts still moved, so the press took one and dragged it in place of the map | spec |
| `work-line-notes` | on a quick drag the release came before the page knew the last line | app, not repaired here |

Failing on purpose, then after the repair: the fade 3 of 60, then 0 of 60; the finder 6 of 6 and, for
the cursor, 2 of 9, then 0 of 48, all on a page slowed 6 to 9 times; `git-side` 4 of 6 at full speed,
then 0 of 12. For Send the test now holds the code back itself. The playing window and
`harness-conflicts` never failed here: their causes are read from what CI kept, and not proved.

`reopen-where-you-left` passed 30 runs on the development server at 1 to 12 times slower. It failed only
on the built app with several pages at once: 4 of 60 at 4 times slower, 0 of 80 after. A test that will
not fail is tried the way CI runs it before its cause is called unknown.
