---
id: a5248290-ba9d-48ff-b4df-d6d713a6cea0
date: 2026-12-11
---
## 2026-12-11 — Harness Improve checks memory and sessions on its own, numbers only; writes wait for Keep

**Why**: The owner, 2026-12-11: improvement runs in the background with no setup, growth must be visible, writes still wait for one Keep. Their 7 days held 315K and 334K-token sessions, 22 tool results over 15,000 characters and a 115-call subagent. Spec: `docs/specs/2026-11-27-harness-self-improvement.md`.
**Prior**: Overturns `d55c209e`'s press and nothing-stored clauses (keeps its folder, file and Never rules) and the tenth exception's "a stored figure"; like `183a2c12`, rewords local-first promise 3. Extends `d73dd377`'s read to this schedule and `aa764ca0` to Atlas's fixed text as a new memory note. Leaves `4919ff56` and `aa764ca0`'s instruction files unbuilt. Unlike `19077fe5`, reads load.
**Decision**: App only, on once a repository is connected, after a one-line notice; off in Improve or Settings. Starts 2 min after launch, 20 h after the last check, on a new idle session or memory change, at normal memory pressure, with 1- and 5-min load under half the cores, or any load once 24 h overdue; background QoS, pauses when busy. Reads `d55c209e`'s fields plus durations, hook and tool names, `run_in_background`, result lengths, typed-or-not and a per-check Bash hash. Keeps numbers per session file in app data, 0700, for 30 days, 120 (default), a year or Off, with Delete in Settings. No notification.
**Dissent**: The widest Harness read yet, with no press; history outlives the session files it came from.
**Falsifier**: Text, a session path or full id stored or shown; a write without Keep; a start under load before 24 h; or 30 days on, nothing kept and Improve unopened.
**Owner**: Stark (2026-12-11, relayed by the lead)
