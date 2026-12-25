---
id: c4f71fa1-e555-4d86-ac39-136f99ad8cf6
date: 2026-12-25
---
## 2026-12-25 — All open projects stand together on a screen of their own

**Why**: several projects chosen in a folder had no place where they stand together. The first one opened and the others were out of sight, so nothing said which of them waits for the person.
**Prior**: carries out point (2) of `8706b03b` (all projects as small maps). Stands beside `5439c250`: Needs you lists what waits, this screen says in which project. `/projects`, the domains of one folder's projects, is unchanged.
**Decision**: a screen of its own at `/all-projects`, reached after choosing and from the crumb before a project's name; it has no tile, and Map's tile stays lit on it. It belongs to no folder, so it stands whichever project is in front, while one opens, and with none. Rust reads one project at a time, places at most 14 domains and 5 capabilities of each, and lets the project go: the page holds a few lines of drawing for each and no note. Who waits comes first. Where the pressed project is not in front and an agent works in the open conversation, it asks before that ends. Choosing again leaves the project in front where it is one of the chosen. The address and its code are in no build that people get until tasks can be started in each project.
**Dissent**: a person with one project can reach an address that shows nothing for them, and a map without names says little about an unknown project. A tile would be found sooner than a crumb.
**Falsifier**: in the first two weeks after it ships the owner goes from project to project through the folder menu more often than through this screen; or 40 projects add more than 20 MB at rest.
**Owner**: the repository owner, who approved the drawn design and the start of slice 1 on 2026-12-25
