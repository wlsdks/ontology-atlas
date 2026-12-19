---
repeated_fixes_schema: repeated-fixes/v1
title: "Atlas keeps old copies in memory and grows while it is open"
fixes:
  - "6f1db3b8c10f6f07b7ba1d16f26d2fb118c2656f"
  - "64caa55f992484c3cfa4a0735ac14e0253f8b0d5"
  - "c8bfbf5b5852da2bbe73b499d741fe3575dd8bd4"
---
## What went wrong
When a screen is drawn again or another folder is opened, the earlier copy should be let go. In three places something still held on to it. In a trial with a very large folder the Library grew by about 1 GB every 100 seconds and stopped working after some seven minutes. After switching folders, the lists of the earlier folder stayed.

People with small folders would hardly notice. With a large folder the computer becomes slow or the screen stops.

## Why nothing stopped it
Nothing looks wrong on the screen, so an ordinary test stays green. The fault shows only after many repetitions, or with a folder far larger than the samples.

A browser test now counts what is still held after switching folders, and it found one of the three. The list names it for certain files, and the daily full browser run leaves it out. Each repair also added a small test of its own. Another test walks through the screens and looks for leftovers. I found none that leaves a very large folder open for minutes, which is how the Library case showed.

## Each time
- 6f1db3b8c10f6f07b7ba1d16f26d2fb118c2656f The Library's picture kept every earlier version of itself while it checked the sources.
- 64caa55f992484c3cfa4a0735ac14e0253f8b0d5 A folder that arrives in parts left a copy of each part behind.
- c8bfbf5b5852da2bbe73b499d741fe3575dd8bd4 The lists of the first folder stayed in memory after two other folders had been opened.
