---
repeated_fixes_schema: repeated-fixes/v1
title: "Checks fail with nothing broken, because the program or the built site they need is not there"
fixes:
  - "e816523254965a6a67dd2d48fb1439b85f9370af"
  - "b47b0c2580926c659cbd4e570da2733651eab755"
  - "340b9b25c4f676f760a6337a456468eb871099a1"
  - "fd13feac7b7383e0356691e1d3a45a5dbed8f836"
  - "977ecb9592404b52790137ae818a2fe50f58bf14"
  - "af87e13131fc1611bc91176746f6c2380c2c8381"
  - "9d8058af3fbb85d6ec406be7555d8f2539968025"
  - "364705a8fc1f3ed1bd856f140f0f017ef3250584"
  - "dd1ac5f292042e84e0ca9a01274cd0caa753ed93"
  - "bde3cb4e9632bae40df26aa57f87f3c43e25be5d"
---
## What went wrong
Many checks start one of Atlas's own programs, or read the finished website. If that program was missing or old, or only the unfinished site was running, the check failed although the change was good. The message seldom said why.

Those who met it are the people who build Atlas. They looked for faults that did not exist, and some good changes could not be merged. Once every small change failed, beginning with the download page for version 2.17.5.

## Why nothing stopped it
What a check needs is written down by hand, apart from the check itself. As more of Atlas moved into these programs, more checks needed them, and the lists were not extended each time. The shared computers and the maintainers' own computers have separate lists, so a repair in one did not reach the other.

The choosing of checks has tests, but they confirm the lists as written. They cannot notice a check that has just begun to need a program. I found one shared preparation step for the MCP tool server's program; for the program that reads and lays out the folder, the lists still decide.

## Each time
- e816523254965a6a67dd2d48fb1439b85f9370af The regular check of the map of Atlas itself failed whenever nothing else in the same run had built the server program.
- b47b0c2580926c659cbd4e570da2733651eab755 Pushing right after a merge failed, because the program was still being built in the background.
- 340b9b25c4f676f760a6337a456468eb871099a1 A check that reads the finished website was run against the unfinished one, so every change to the Mac app's inner part failed it.
- fd13feac7b7383e0356691e1d3a45a5dbed8f836 The printed list of checks named such a check without its building step, so people ran it by hand and saw false failures.
- 977ecb9592404b52790137ae818a2fe50f58bf14 In a fresh copy of the code, 64 tests failed without naming the missing program.
- af87e13131fc1611bc91176746f6c2380c2c8381 Browser tests on a maintainer's own computer failed because the program that reads the text was not built first.
- 9d8058af3fbb85d6ec406be7555d8f2539968025 The tests of the map's layout failed for the same reason after a change to the layout itself.
- 364705a8fc1f3ed1bd856f140f0f017ef3250584 Another check of the finished website was run against the unfinished one.
- dd1ac5f292042e84e0ca9a01274cd0caa753ed93 Raising the version number made the program count as old, and the check ran before it was built again.
- bde3cb4e9632bae40df26aa57f87f3c43e25be5d Six checks that run for every change had begun to need the program, and every small change failed them.
