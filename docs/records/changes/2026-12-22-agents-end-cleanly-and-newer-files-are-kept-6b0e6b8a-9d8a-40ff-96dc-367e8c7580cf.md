---
id: 6b0e6b8a-9d8a-40ff-96dc-367e8c7580cf
date: 2026-12-22
category: Fixed
---
Reloading the window or closing it now ends an agent that was waiting for an answer no screen can give, instead of leaving it waiting forever. A Git read that hangs, or a FIFO in a working tree, no longer silences Running: the read gives up after 10 seconds. Atlas signals a program only after checking it is still the one it started, so a reused process number is never stopped by mistake. A settings file, undo record, recheck journal, last places or project binding written by a newer Atlas is kept as it is and named as such, never overwritten or deleted; a damaged one is set aside, not deleted. On Windows, Running says it cannot read running programs instead of showing nothing, a timeout or End stops every program the agent or Git started, and every vault and library write is checked on the open folder, so a junction swapped in cannot carry it outside the vault.
