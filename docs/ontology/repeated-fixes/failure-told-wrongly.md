---
repeated_fixes_schema: repeated-fixes/v1
title: "When something cannot be read, the screen gives the wrong reason or says there is nothing"
fixes:
  - "0af5559751dad9d3d4a0b5ce9df37d3d7e1d82c6"
  - "1680ccdde0948755d4906a2bfcdf56f99702229f"
  - "335cae2f88ababb95a16c144e7166b72402e97d6"
  - "6e6773efcf3136cdc2b5d624b21a649ecd13b496"
  - "018863c10951e1e1f1e570ac9c305e6fd6c48cae"
  - "517956620035aa9764655e40972574c3732fb7b0"
  - "ec4fc4b68205e6aafeaa320d3f1a276507637916"
  - "ab85636dfc31f7d3df3c3eb4f00514c4179cbccb"
  - "c0a1daf1c3379aec561343451384f62c36b98c22"
  - "991b259a518f6d34361e13bb1e9f8ac393fb7008"
---
## What went wrong
A folder is not connected, a file is too large, or a search is still running. The screen then said something else: that the file was damaged, that nothing matched, that permissions should be checked. People looked for a fault that did not exist, or pressed "Retry" where it could never help.

It happened in the Library workspace, in search, in Changes, in the Harness screen, in Recorded unknowns and in the list of releases.

## Why nothing stopped it
"Not yet", "not connected", "not allowed", "too large" and "empty" are different answers. On the way to the screen they were folded into one, and the screen wrote one sentence for all of them.

The tests mostly looked at the case that works and at one kind of failure. A check does refuse raw technical error text on the screen, but it cannot know whether a well-written sentence is true. Most repairs added a test for their own screen. I found nothing that asks of every screen whether each different cause gets its own sentence.

## Each time
- 0af5559751dad9d3d4a0b5ce9df37d3d7e1d82c6 Changes told people to check permissions when no code folder was connected at all.
- 1680ccdde0948755d4906a2bfcdf56f99702229f When a folder could not be read, the message promised sample documents that the app does not show.
- 335cae2f88ababb95a16c144e7166b72402e97d6 Recorded unknowns said only that it could not read, without the reason it already knew.
- 6e6773efcf3136cdc2b5d624b21a649ecd13b496 Search said that nothing matched before it had looked inside the documents.
- 018863c10951e1e1f1e570ac9c305e6fd6c48cae The list by release said that the code folder could not be read when the folder merely had no releases or no commits yet.
- 517956620035aa9764655e40972574c3732fb7b0 The Harness screen said that part of the folder could not be read and offered a retry that could never work; the real cause was the saved connection.
- ec4fc4b68205e6aafeaa320d3f1a276507637916 Search by meaning said that it reads 0 files, above the line that the folder could not be read.
- ab85636dfc31f7d3df3c3eb4f00514c4179cbccb A document that Atlas had read only in part was shown as whole, and a passage further down was blamed on a changed file.
- c0a1daf1c3379aec561343451384f62c36b98c22 A healthy large workbook was called damaged.
- 991b259a518f6d34361e13bb1e9f8ac393fb7008 The note about a shortened search gave a reason that was not the true one when a file in the middle held too much text.
