---
uid: 168503ae-09a5-4461-bbf6-04d83682bc5a
slug: capabilities/mac-app-use
kind: capability
title: Mac app use
display_en: Mac app use
display_ko: Mac 앱 대신 쓰기
domain: domains/agent-access
elements: []
path: src-tauri/crates/mac-hand/src/calls.rs
created_by: "agent:ontology-atlas-scripts"
dependencies: [capabilities/in-app-coding-agent]
relation_notes: { capabilities/in-app-coding-agent: "The hand answers only calls of an open turn of a conversation: decides in src-tauri/crates/mac-hand/src/calls.rs refuses a call once is_over finds no turn, and the turn comes from the in-app conversation." }
---

Lets an agent in an Atlas conversation read and press the apps of this Mac that the person allowed, from behind the window they are working in. People know it as Atlas Hand.

Each call is decided before anything is touched: an app that always stays shut is refused, an app nobody allowed is asked about, and an act needs a look in the same turn (`src-tauri/crates/mac-hand/src/calls.rs:L76-L130`).

## Includes
- Picking apps, or allowing every app that is not shut, and turning all of it off at once. With every app allowed, one of an unknown maker or one known to run commands is still asked about.
- The question before an app is used, the strip while it is used, and the record afterwards.
- The one macOS permission, held by a helper program and not by Atlas.

## Excludes
- Whatever is picked: the terminals, code editors, password apps, AI apps, browsers and system apps Atlas knows by identifier, and apps that declare scripts, web pages or developer tools (`src-tauri/crates/hand-rules/src/shut.rs:L155-L171`).
- Windows and Linux, and a build made without the hand.

## Uncertainty
- The list of shut apps is not complete: a password or AI app missing from it can be picked.
- The pressing itself is the separate crate `quiet-hand`, which was not read here.