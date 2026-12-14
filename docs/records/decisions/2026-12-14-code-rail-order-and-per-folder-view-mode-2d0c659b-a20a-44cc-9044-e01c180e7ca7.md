---
id: 2d0c659b-a20a-44cc-9044-e01c180e7ca7
date: 2026-12-14
---
## 2026-12-14 — The code rail reads first, then works, and view mode is per folder

**Why**: the 2026-12-14 usability review (docs/specs/2026-12-14-usability-round.md, item 7). After an agent's work a developer looks for what to recheck, and Merged sat seventh of eight, under a label that named only half of it. Rail labels had no meaning on hover. View mode lived only in Settings as one value for every folder, though one person reads their own repository as a developer and a customer's folder in plain words.
**Prior**: narrows docs/features/cross-cutting/app-nav-rail.md's codebase order (Map, Harness, Wiki, Unknowns, Overview, Agents, Merged, Git). Decision fa0dec3e (no Automations or Workshop tile on the code rail) stands. 329aa9df (the download page's screens in the rail's order) and the shortcut sheet keep `DESTINATION_IDS` order for now and are named here as out of step.
**Decision**: the code rail reads Map, Changes, Unknowns, Overview, Wiki, then after a gap Agents, Harness, Git (`RAIL_ORDER`, `RAIL_WORK_GROUP`). Merged is renamed Changes; `/changes` keeps its route. Each code-rail tile shows a one-line meaning on hover and keyboard focus. View mode (Developer or General) is kept per folder on this computer, keyed by the folder's absolute path; the map's View menu and Settings edit the open folder's value. A folder never set starts from the single value kept before, which stays the value with no folder. Nothing is asked on first run. The Recent lens lives in the View menu at every width.
**Dissent**: people who learned the old order lose muscle memory for every tile below Map, and a moved folder starts again from the unkeyed value.
**Falsifier**: the round's observed walk shows a developer who cannot find what to recheck within a minute, or someone who expects a view mode set in one folder to follow them into another.
**Owner**: the lead decided under the owner's delegation for this round; the owner confirms this record in the pull request.
