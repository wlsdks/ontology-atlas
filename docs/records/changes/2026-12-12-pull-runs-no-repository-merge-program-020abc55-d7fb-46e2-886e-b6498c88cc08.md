---
id: 020abc55-d7fb-46e2-886e-b6498c88cc08
date: 2026-12-12
category: Fixed
---
Atlas no longer runs programs that a folder's own Git settings, or its submodules', name. This matters when you receive a folder with its `.git`: opening it or pulling could start one, and a merge program could drop the other side's lines without a conflict. Those files now merge as text, with conflict markers. Fetch, Pull and Push stop when the folder's settings name a program to connect, sign in or sign with, and say which one; run that step in your own terminal, or move the setting to your global Git config. Pull no longer updates submodule files, even with `submodule.recurse` on; run `git submodule update` for that. Programs in your global Git settings, such as Git LFS, keep working.
