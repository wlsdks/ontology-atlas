---
repeated_fixes_schema: repeated-fixes/v1
title: "Controls overlap or get cut off when space is short or text is long"
stopped: past-cases
could_stop_at: pull-request
fixes:
  - "f0701a63688aec52a62c94bb4a0b57e0e4f47797"
  - "79ccc1321212bd42ec673f426f42a01f166e1db8"
---
## What went wrong

When a panel was open, the window was narrow or a word was long, buttons lay on top of each other, left the window or lost their label.

## Why nothing stopped it

Two browser tests visit many screens at several widths. They visit screens at rest, without opening a panel or using long names.

## The smallest check

Widen the browser test of screens by width. Visit each screen with a side panel open and a long name in place, and press the middle of every visible control: that control itself must answer.

## Each time

- f0701a63688aec52a62c94bb4a0b57e0e4f47797 Eight map tools were painted on top of each other when the review panel was open.
- 79ccc1321212bd42ec673f426f42a01f166e1db8 A 48-letter branch name pushed Fetch, Pull and Push out of the window.
