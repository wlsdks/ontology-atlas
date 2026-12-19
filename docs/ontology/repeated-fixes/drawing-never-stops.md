---
repeated_fixes_schema: repeated-fixes/v1
title: "Pictures keep being drawn when nothing moves or nobody can see them"
fixes:
  - "4d005c79036fb998a11b476133fbaededdc57330"
  - "4d05c70a0d832977dbd3bf5d17d26001b274fee4"
  - "5e4b6865e96cd4d6d15e85a39c57f0165a21dcc6"
  - "08da2f5642485949f5d16a5c968fff6e1ac874a1"
  - "0c77ed55ecb893b5608c59e5dbe4cb679e3d256e"
---
## What went wrong
Moving pictures should stop after a while without input, or when they are off the screen. Several kept going. The galaxy view was drawn again and again for as long as it was open, and the Library's moving background while it was scrolled out of sight. The computer works and the battery drains for nothing.

It is in the Map frame loop of the Ontology map and in the Library workspace. It is the mildest group, because nothing on the screen looks wrong.

## Why nothing stopped it
A test cannot see this by looking at the picture, because the picture is right. Someone has to count how often it is drawn. The rule "go to sleep after a pause" existed, but each moving picture had to obey it by itself, and nothing noticed when one did not.

There is now a browser test that counts drawings on a resting map. It is one of the measuring tests that run after a merge. The list that picks tests before a merge does not name it for any file. I found no test that does this count for every moving picture, so a new one can be forgotten again.

## Each time
- 4d005c79036fb998a11b476133fbaededdc57330 The map kept asking for a new picture all the time while it was at rest; it now stops until something happens.
- 4d05c70a0d832977dbd3bf5d17d26001b274fee4 The galaxy view never went to sleep, whatever the size of the folder.
- 5e4b6865e96cd4d6d15e85a39c57f0165a21dcc6 The Library's moving background was drawn on every beat while it was off the screen.
- 08da2f5642485949f5d16a5c968fff6e1ac874a1 With 2,000 groups, the Library's overview never came to rest, because neighbours kept pushing each other.
- 0c77ed55ecb893b5608c59e5dbe4cb679e3d256e Three lists kept refreshing their "minutes ago" texts while the window was hidden.

## Since then
- 2026-12-19: The browser test that counts drawings on a resting map is now named when the map's drawing loop changes, so it can run before a merge. The daily full browser run leaves it out. There is still no such count for every moving picture.
