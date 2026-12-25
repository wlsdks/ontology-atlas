---
title: "A round due at night starts though nobody looks at the window"
doc_type: improvement
status: current
area: desktop
date: 2026-12-25
result: "timers of a hidden window stopped after 4 minutes; now they run, for less than 0.5 % of one core"
---

# A round due at night starts though nobody looks at the window

## The problem

A round is work a person schedules for an agent. The page watches the clock for it. macOS lets the page of a
hidden window sleep to save power: in a small program made for the test, its timer went silent after the fourth
minute, in three runs of three. So a round due at two in the morning began when somebody opened the window.

## What we did

One setting of the window tells the system to keep its page awake (`src-tauri/tauri.conf.json`).

## What it saved

The built app with this setting, hidden and with nobody at it, used 0.45 to 0.50 % of one core, over three
times five minutes. That is all the app used, so the setting adds less.

## What we compared it with

Moving the clock into the Rust side, which no window can put to sleep. It is the better home, and the plan
has it with the part that starts the agents. Moving it alone would leave two clocks.

## What it can miss, and when to go back

A Mac that sleeps runs nothing; a round due then begins when it wakes. Measured on one Mac. If the idle cost
grows, look for a timer that works while the window is hidden, before this setting.

## Where the idea came from

The [web view's own setting](https://v2.tauri.app/reference/config/) for hidden pages, in the framework's
documentation.

## Commits or pull requests

Pull request #5207 (`4c813ea96b`).
