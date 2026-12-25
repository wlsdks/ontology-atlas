---
title: "A note saved whole shows at once, without waiting for the folder watcher"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "the last step of a save: a wait of 0.5 to 1.5 s became 4 to 22 ms"
---

# A note saved whole shows at once, without waiting for the folder watcher

## The problem

Pressing **Still right** in "Find what the ontology misses" writes one line into one document. In the
installed app, on a busy Mac, the person waited over 5 s and saw only a pressed button.

Part of that wait was built in. The page wrote the file, and then waited until the folder watcher
noticed it. The watcher collects changes for 0.5 s before it speaks, and the page waited for it for up
to 1.5 s. Saves of single fields did not have this wait: Rust makes them and tells the open folder
itself.

## What we did

After it writes a whole note, the page now asks the open folder to compare itself with the disk, a
check that existed for changes the watcher missed (`open_vault_check` in
`src-tauri/crates/vault-screens/src/open_vault/session.rs`). It answers with the note as it was saved. When the watcher
speaks later, nothing is left to change. The button also says that it saves.

## What it saved

Five saves in each of two runs, on the storefront example with 126 documents, in a build without
optimization, on an 18-core Mac at a load of 16. The steps of one press: the check that the files are
still the ones on screen 70 to 88 ms, the check of the text 0.3 to 7 ms, and the write 0.1 to 2.4 ms.
The check of the folder was measured apart: six changed notes in a folder of 126 took 4 to 22 ms each,
in the same kind of build at a load of about 50. The wait alone was 500 ms or more.

The 5 s were not reproduced, so what else took time on that Mac is not known.

## What we compared it with

- A shorter collecting time of the watcher: every burst of outside changes would then be read in more
  pieces.
- A command that names the one saved note, so only this file is read. It was built first and took 0.9 to
  2 ms, but it was one more command for the page to know, and the check that was already there is fast
  enough.

## What it can miss, and when to go back

If the check fails, the page waits for the watcher as before. Go back if a save ever shows twice.

## Where the idea came from

The saves of single fields, which already worked this way.

## Commits or pull requests

The commit that adds this file.
