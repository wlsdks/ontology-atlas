---
title: "An unsteady test is made to fail before it is repaired"
doc_type: improvement
status: current
area: process
date: 2026-12-29
result: "ten unsteady browser specs are repaired at their cause, eight of them after failing on purpose; four causes were faults of the app"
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
