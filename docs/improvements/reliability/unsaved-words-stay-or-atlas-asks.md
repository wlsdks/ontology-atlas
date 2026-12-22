---
title: "Unsaved words stay, or Atlas asks before they go"
doc_type: improvement
status: current
area: desktop
date: 2026-12-19
result: "not measured; five ways to lose typed or finished text without a word are closed"
---

# Unsaved words stay, or Atlas asks before they go

## The problem

A read of the app by a person who was told nothing of its code found four places where text vanished
without a word: the project form when the rail was pressed, a document renamed with unsaved text, a
half-written answer on Unknowns when a second one was started, and a finished Wiki report when the
person looked at another screen. On 2026-12-22 a walk of the real app found the fifth: Command Q
ended the app at once, and with it a half-written explanation or answer.

## What we did

Each kind of text got the smallest place that outlives the press. An answer is kept under its
question's own words (`src/features/question-answer/model/answer-drafts.ts`). A renamed document takes its
draft along, and Rust makes the same change in the draft as in the file, so the save still knows
what it replaces. The Wiki's question desk stays with its folder until the app closes
(`src/views/library/model/turns/kept-desk-state.ts`). Where the text must go, the one question on
leaving asks first: the keyboard starts on "Keep editing", and the button that discards is red.

Quitting asks the same question. macOS's own Quit item ends the app without telling it, so Atlas
puts its own in the same place. The page tells Rust when it starts and stops holding words, so a
quit with nothing to lose is as quick as before (`src-tauri/src/app_shell/quit.rs`).

Drafts stay in memory. Nothing unsaved is written to disk.

## What it saved

Not measured. Each case has a test that failed before the change.

## What we compared it with

Asking every time: a finished report has nothing to decide, so it is kept. Storing drafts on disk:
the local-first rule allows no second store of a person's writing.

## What it can miss, and when to go back

The Dock's Quit and a log out still drop drafts, and any quit drops the desk. A report still being
written ends with its screen. A new screen with a text field must call `useUnsavedText`, or
`useTypedWords` when a move need not ask; nothing fails when it does not. A page that shows no
question within three seconds loses its words, so that a stuck page never keeps the app open.

## Where the idea came from

Our own read of the app. No outside source.

## Commits or pull requests

`64634d9d0e`, `357d2866fe`, `c6ca5d3ade` and `b85dec9e7f`; the failing tests are `2bd42c5511`.
