---
id: 4bc6e789-1f07-41c7-adf2-a7e76858eeca
date: 2026-12-25
---
## 2026-12-25 — Each project chosen in a picked folder is granted alone, and the choice is kept beside the grants

**Why**: a grant of a folder covers everything below it, so opening a folder of projects as one would let Atlas and its agents into every project in it, also those the person left out. And a folder that opens as it was left (`8706b03b`) needs the choice on the disk, with enough to know a moved project and a new one.
**Prior**: carries out `8706b03b`; stands on `8f1d16f6`, by which a look grants nothing. A grant itself is what it was: recorded, restored at a launch, and taken with its row.
**Decision**: (1) opening grants each chosen project alone, never the picked folder, and only one that a look found, the person showed in the system's own panel, or an earlier choice holds. (2) `chosen-projects.json` in the app's data keeps, for each picked folder, every project known at the choice: its place, a hash of its Git log's first line, and whether it is open. A later one is new, is offered, and is never opened by itself. (3) A project that is gone from its place is followed, with a grant, to the one other place in the picked folder that has its hash. Where it still stands, or two places have the hash, nothing is followed. (4) Opening and closing is an act, with a line in the log. (5) Closing a project keeps its grant, as its tasks may still run. Taking the picked folder off the app's list takes the choice and the grants of all projects opened from it, but not of one with a row of its own or open in another picked folder.
**Dissent**: one grant for the folder is one line instead of forty, and needs no follow-up when a project moves. Following without a question opens a folder nobody pressed Open on; it was kept because the hash, the place and the absence must all agree, and because the page says so in one line.
**Falsifier**: a project the person did not choose becomes readable or writable; or a move is followed to a copy; or the launch with forty projects takes more than 0.2 seconds longer for their grants.
**Owner**: the repository owner, 2026-12-25
