---
id: 020abc55-d7fb-46e2-886e-b6498c88cc08
date: 2026-12-12
category: Fixed
---
Pull no longer runs a merge program that a folder's own Git settings name: a folder received with its `.git` could bring one, and it could drop the other side's lines without a conflict. Those files now merge as Git merges text, with conflict markers; a merge program in your global Git settings still runs. Hooks, editors and helper aliases that a folder's Git settings name no longer start on Fetch, Pull or Push either.
