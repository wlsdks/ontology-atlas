---
id: 020abc55-d7fb-46e2-886e-b6498c88cc08
date: 2026-12-12
category: Fixed
---
Atlas no longer runs programs that a folder's own Git settings, or its submodules', name. This matters when you receive a folder with its `.git`: opening it or pulling could start one. A merge program there is replaced by a text merge with conflict markers, except `true`, the usual way to keep your own version of a file. Fetch, Pull and Push stop when the folder's settings could start a program, and say which setting; run that step in your own terminal, or move the setting to your global Git config. Pull no longer stashes unsaved edits (`merge.autoStash`) or updates submodule files (`submodule.recurse`). Programs in your global Git settings, such as Git LFS, keep working.
