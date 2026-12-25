---
title: "An agent program starts directly and not through its installer"
doc_type: improvement
status: current
area: agents
date: 2026-09-28
result: "start from 2.4 to 3.9 s to 0.5 to 0.8 s, with 60 MB less memory"
---

# An agent program starts directly and not through its installer

## The problem

The app starts an agent's adapter with `npx`, which can download it first. Also when it was already
there, the npm program ran, looked around for seconds and then stayed in memory for as long as the
agent lived.

## What we did

When the wanted version is already in npm's own folder on this computer, the app starts it directly.
Otherwise it goes through npm as before. The code is in `src-tauri/crates/agent-hosting/src/acp/launch/npx_cache.rs`. An
agent that nobody uses for ten minutes is ended and continues when it is needed again.

## What it saved

Three runs (2026-09-28): start 2.4 to 3.9 s before, 0.5 to 0.8 s after. Memory of the started
programs 135 to 139 MB before, 75 to 77 MB after.

## What we compared it with

Starting through npm, the state before. On Windows every start still goes that way.

## What it can miss, and when to go back

npm may change how it arranges its folder. The app then finds nothing and starts through npm, slower
and still right.

## Where the idea came from

Our own measurement.

## Commits or pull requests

Commit `96caec839d`; pull requests 2056 and 2133.
