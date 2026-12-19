---
title: "Every screen is compared with the app started anew"
doc_type: improvement
status: current
area: product
date: 2026-12-19
result: "stopped 1 of 8 past defects it was tried on; found one live defect on its first run"
---

# Every screen is compared with the app started anew

## The problem

A screen sometimes showed old text after its file had changed, or lost the person's place after they
left and came back. Nine past defects were of this kind.

## What we did

One test opens the whole app in thirteen places, such as a concept, a wiki page and a conversation.
Three things then happen: another program edits the folder, the person leaves and returns, or another
folder is opened. After each, the screen must read the same as the app started anew on the same files.
Nobody has to write down what each screen should say. The test is
`src/app/router/every-screen-keeps-up.test.tsx`; the app is opened by `tests/helpers/whole-app.tsx`.

## What it saved

On its first run it found that a resumed conversation comes back empty. The test lists that defect until
it is fixed. Put back one at a time or together, it stopped 1 of 8 past defects, and none of the 4 kept
aside until it was finished. It takes 20 s alone (2026-12-19) and up to 58 s on a busy Mac.

## What we compared it with

A browser test per screen. It would also see sizes and colours, but the browser tests do not run on a
pull request.

## What it can miss, and when to go back

It compares words only, after everything has settled. A colour, a short flash of old text, a session's
figures and everything the desktop program does behind the screen stay unseen; those were most of the
defects it missed. Go back to single tests if it fails for reasons nobody can read.

## Where the idea came from

A new start is always right about the files, so it can serve as the answer. We used no tool and no
outside text.

## Commits or pull requests

Commit `15b402d1c0`.
