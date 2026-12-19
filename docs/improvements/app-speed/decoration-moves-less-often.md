---
title: "Small animated figures were made to cost less processor time"
doc_type: improvement
status: historical
area: desktop
date: 2026-11-27
result: "from 13.5 % to 9.5 % of a processor in one step, with more steps after it"
---

# Small animated figures were made to cost less processor time

## The problem

A screen that shows agents at work had small animated figures. It is open all day. The app used 13.5
% of a processor while nobody touched it.

## What we did

Several causes, found one after another. A moving background picture made the browser work out
styles 120 times a second although the figure changed every 120 ms; one shared clock now stepped all
figures. The check of what each agent does read every process on the computer, every second; it then
read only the agents' own and slowed down while nothing changed. A room flashed at every save; it
then flashed at most once in 15 seconds.

## What it saved

In the installed app 13.5 % before and 9.5 % after the second step; 1.2 % with the figures switched
off, and 0.5 % with the window hidden (2026-11-23). The rarer flash cost 325 to 337 ms a minute in
place of 600 to 664 (2026-11-27).

## What we compared it with

The same screen with the figures switched off, which cost 1.2 %. The rooms have been drawn without
the figures since 2026-11-27.

## What it can miss, and when to go back

Decoration on a screen that stays open has a price all day. Measure the installed app, not only a
test browser: they differed.

## Where the idea came from

Our own profiles.

## Commits or pull requests

Commits `9bdd44fbb5`, `5940dca75d` and `deb7b43e2d`.
