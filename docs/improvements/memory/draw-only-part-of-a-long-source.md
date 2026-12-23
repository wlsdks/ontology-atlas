---
title: "Opening a file with one endless line no longer freezes the app"
doc_type: improvement
status: current
area: library
date: 2026-12-23
result: "60 million characters in one line: from no answer in 45 s and 7.6 GB to 80 ms and 0.3 GB"
---

# Opening a file with one endless line no longer freezes the app

## The problem

In an organization folder, pressing a quote's source opens the file with the quote marked. A 60 MB
text file that is one single line froze the app until it was restarted: its page took 10.4 GB and a
whole processor.

There were two causes. The window drew at most 800 lines, but a line had no limit, so all 60 million
characters were laid out. Before that, finding the quote made a second copy of the text with a
number for every character, which alone peaked at 5.3 GB.

## What we did

The window draws at most 100,000 characters and 800 lines, starting a little above the quote,
wherever in its line the quote stands (`src/shared/lib/library/drawn-part.ts`). The quote is
searched for in the text as it is, and no copy is made
(`src/widgets/organization-claim/lib/quote-in-source.ts`). The Library's cited passage, the small
window beside a citation and the list of headings froze the same way and have the same guard.

## What it saved

The real window in a headless WebKit 2359 on a Mac with 64 GB, one line of 60 million characters.
Before: no answer after 45 seconds, 7.6 GB, one run, and 3.2 seconds for 5 million characters, three
runs. After: 74 to 84 ms and 296 MB, three runs. The Library's cited passage, one line of 5 million
characters: 5.2 seconds before, one run, and 54 to 65 ms after, three runs. Carrying the file into
the page is not in these times. WebKit gives the memory of a closed window back to the system in
neither version, so the gain is that far less is taken.

## What we compared it with

Limiting only what is drawn: the search for the quote would still have taken 5.3 GB. Cutting the
text in Rust would also save carrying it into the page, and is not done.

## What it can miss, and when to go back

The whole file still travels to the page. A note opened as a document is drawn whole, up to 32 MB.
The guard counts the characters drawn, so it does not see a search that grows heavy again.

## Where the idea came from

A usability inspection of the app on 2026-12-23. The code reader already limited its text by lines
and size.

## Commits or pull requests

The branch `fix/walk-org-sources`; the figures are in its commit bodies.
