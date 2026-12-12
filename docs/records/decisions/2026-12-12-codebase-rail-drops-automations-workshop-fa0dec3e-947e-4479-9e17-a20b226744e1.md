---
id: fa0dec3e-947e-4479-9e17-a20b226744e1
date: 2026-12-12
---
## 2026-12-12 — A codebase folder's rail drops Automations and Workshop

**Why**: owner, 2026-12-12 (in Korean): approved the planner review's third fix, to remove for codebase users what does not serve the map's criterion; every feature costs learning time and screen complexity. A codebase folder's rail showed ten destinations; Automations and Workshop (Work status) answer neither "what does this code build" nor "what would a change affect".
**Prior**: narrows 2026-09-06 "The Library stays on every rail", whose decision draws every destination for a map, an empty folder or no folder: the codebase and no-folder rails no longer draw these two. Narrows 2026-11-21 dac7de97 (Work status as a destination with `g w`): its page, route and shortcut stay, its rail tile goes. Wiki and organization rails are unchanged. 2026-09-24 329aa9df (the download page's screens stage in the app rail's order) is left as it is for now and named here as out of step.
**Decision**: the codebase and no-folder rails omit Automations and Workshop. Both pages stay reachable by URL and by `g u` and `g w`; Automations also from Settings, Folder, Schedules and from run doors. On those routes no rail tile is active. While a scheduled run is going or its result is unread, the codebase rail draws the Automations tile with its ring or count until that settles.
**Dissent**: a tile that comes and goes moves the rail's lower tiles while a run is busy, and Workshop has no door but its URL and its shortcut, so someone who used it daily loses a click path.
**Falsifier**: the owner or a walkthrough looks for Workshop or a scheduled run's result and cannot find it, or a scheduled run fails unseen because the rail badge is gone.
**Owner**: the owner approved the change on 2026-12-12 and confirms this record in the pull request.
