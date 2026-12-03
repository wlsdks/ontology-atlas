---
id: 0891a70d-67b2-4ec7-b9a6-1b608cc17dbc
date: 2026-12-03
---
## 2026-12-03 — Automations are created and edited as a When, Do and Then block chain

**Why**: The owner asked on 2026-12-03 for Wiki and document automation built from blocks, n8n-like and refined. The two schedule forms hid which step runs, what it reads and what it may write, and made the person pick a lane before a task.
**Prior**: 2026-09-21 Automations keep schedules and their results in one flow (419e3c34) is narrowed: its one form column for creating and editing becomes the block builder; the schedule list, run history, empty stage and removal flow stand. 2026-09-20 Automations hub schedules (fd3d1a37) and the round authority records (0e82da66, 5e2f4838, 9a543b1b) stand unchanged.
**Decision**: Creating or editing an automation replaces the list, in the same column, with three connected blocks read left to right (When, Do, Then) chosen from a closed set, a palette and settings at the column's right inset, and one sentence saying what a run will do; only the five chains the runner already executes save, each as the exact record the forms wrote, so no saved automation changes its fingerprint or gains any authority.
**Dissent**: A linear step list (Zapier, Shortcuts) would ship the same records with less drawing; it lost because it reads as another form rather than the blocks the owner asked for.
**Falsifier**: After saving, the owner cannot say from the chain and its sentence what the automation will write, or a re-saved automation asks this Mac to allow it again without a change.
**Owner**: Atlas maintainer
