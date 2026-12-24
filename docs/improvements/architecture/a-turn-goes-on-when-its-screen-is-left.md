---
title: "The built-in agent goes on when its screen is left"
doc_type: improvement
status: current
area: agents
date: 2026-12-24
result: "not measured; leaving the map no longer ends a turn of up to 24 requests"
---

# The built-in agent goes on when its screen is left

## The problem

A turn is the work an agent does for one message. A turn of Atlas's built-in agent that builds a map from
code sends up to 24 requests. Leaving the map ended it and threw the conversation away. A test even held
this: it was how the page made sure that no turn outlived its permission.

## What we did

The conversation now lives beside the pages, one for each folder
(`src/widgets/vault-agent-panel/model/conversation-store.ts`). A keeper that stands on every screen ends the
turn when its permission goes. Monitor lists the turn, with Stop. A waiting question appears in Needs you.
The built-in agent and the coding agents now wait for each other in one folder.

## What it saved

Not measured. How often a person leaves during such a turn is not known.

## What we compared it with

The plan's first step: a turn that outlives a reload of the page. The app reloads only from the button of an
error, but every visit to another screen ended a turn. So this came first, and it needed no Rust engine.

## What it can miss, and when to go back

A review tried 80 combinations: ten changes at eight moments, against a stand-in for the app. Taking a
permission back ended the turn, with two exceptions, now repaired:

- A write could still land while the tool program was starting. **This was older than the change.**
- "Ask before every write", switched on while a write was being checked, missed that one write.

It also found that coming back to answer a question could cancel it. The map now keeps it until the person
chooses another agent.

**What still ends a turn:** Stop, closing the panel, choosing another agent or model; closing the folder or
taking it off the list; clearing the key; a reload of the page. The installed app with a real key was not
tried.

## Where the idea came from

The plan's own question before each step: what ends a turn in daily use?

## Commits or pull requests

`cc4771237c`, `d9c6feada5`, `aba47881af`, `dacef5f3e6`, `874e296de2`, not on `main` when this was written. The
review's report is not in the repository. First slice of S15.
