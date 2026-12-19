---
repeated_fixes_schema: repeated-fixes/v1
title: "A file name with special signs is read as a pattern and touches other files"
fixes:
  - "15c204fb57699de01f8329b78cafa6c4d0cf7813"
  - "df2a5763b41acd46cd63aabf04054e28d657d7f3"
  - "5b47c15eb082ef14d289f812b0617edf1511c7a7"
  - "434c27125f23d2a1ac1f67c280ba2812192d095f"
---
## What went wrong
Git can read a name as a pattern that matches many files. Atlas passed names from the person's folder to Git without saying "this is one exact name". A file whose name looks like a pattern therefore stood for other files too.

The worst result was in Vault Git history: restoring one document also restored every other document its name matched, and threw away changes in them that were not yet recorded in Git. In Git evidence dating, one odd path could hide the dates of other concepts, so their "out of date" marks disappeared. The same gap existed three times, in the desktop app, in the MCP tool server and in the command line tool.

## Why nothing stopped it
The tests used ordinary names, where an exact name and a pattern give the same answer. One part of the app, the document history reader, already had the right setting, but nothing compared the other Git calls with it.

The setting is now the default in all three places, and each place has a test that plants a name that looks like a pattern. Those tests check the shared way of calling Git. I found no check that refuses a new Git call that goes around it.

## Each time
- 15c204fb57699de01f8329b78cafa6c4d0cf7813 The walk that dates the evidence read a path as a pattern, so one document could remove the change dates of others.
- df2a5763b41acd46cd63aabf04054e28d657d7f3 Restoring one document in the desktop app could also restore others and discard their edits; every Git call in the app now takes names exactly.
- 5b47c15eb082ef14d289f812b0617edf1511c7a7 The same walk in the MCP tool server still read patterns, so an agent and the app disagreed about what was out of date.
- 434c27125f23d2a1ac1f67c280ba2812192d095f The command line tool could pick other files when it saved a snapshot of a folder whose name looks like a pattern.

## Since then
- 2026-12-19: The three places are now two: the command line tool was removed on 2026-11-29. The app and the MCP tool server now start Git through one shared part that always takes names exactly, and the parts built around it may not start a program by themselves. I found no new case since the last look.
