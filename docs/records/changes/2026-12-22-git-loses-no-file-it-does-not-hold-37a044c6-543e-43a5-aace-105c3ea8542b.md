---
id: 37a044c6-543e-43a5-aace-105c3ea8542b
date: 2026-12-22
category: Fixed
---
The Git screen no longer loses or leaks files in these ways. Pull stops and names every ignored or untracked file it would replace, where Git used to overwrite an ignored one such as .env without a word; when it cannot tell, it does not merge. Commit refuses a file that was taken out of Git and is still on this computer, instead of adding it back, and an edit Git was told not to show. A scheduled recheck no longer commits such an edit, and its undo no longer overwrites one. Comparing branches for conflicts no longer starts a merge program from your own Git settings. A commit that does not finish in time no longer leaves a lock that blocks every later Git command on macOS and Linux. A refused SSH key now reads as a sign-in failure, not as an unreachable remote.
