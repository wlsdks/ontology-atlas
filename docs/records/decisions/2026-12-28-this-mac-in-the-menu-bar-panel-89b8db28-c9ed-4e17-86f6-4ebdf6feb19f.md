---
id: 89b8db28-c9ed-4e17-86f6-4ebdf6feb19f
date: 2026-12-28
---
## 2026-12-28 — The menu bar panel shows what this Mac spends, and reads its sensors while it is open

**Why**: the owner found the panel thin: it says who waits, and nothing of the computer those agents work on. One press should also tell CPU, memory, disk, ports, heat and fans.
**Prior**: `a8600513` (the panel; *This Mac* was in its spec and not built), `43842310`, `e161d909`, `c7fa3bb3`, `05d8f261` and `f3b4bb8a` (what the load read may take and name). Keeps their names rule: an app, a folder, a script, never a path, an argument or an environment. Keeps the budget at rest of the atlas-at-rest spec.
**Decision**: the load read, until now only while Work is visible, also runs while the panel stands open, under the same switch, every 5 s, and ends as it closes. New in it: the free room of the home folder's disk, the hottest sensor, the fans and macOS's own state of heat. The switch's yes or no is kept in a file, since the panel opens with no page. Two readers, two switches in Rust: closing one never ends the other. Amber stands only for what a source calls bad: macOS's memory pressure, macOS's state of heat, and one rule for a disk that runs low, now in Rust for Work and the panel alike. Refused: a figure in the menu bar itself, since it would read at rest; a judgement from degrees, which differ by chip, so macOS's own state stands beside them; Work's *Overloaded*, which needs a minute of readings from before the panel opened; Stop in the panel; a chart over time, which needs reading while closed.
**Dissent**: the sensors have no documented interface, so a macOS update may change them; the row then goes and nothing else does. Six more rows also stand between a person and the one that waits for them, though below it.
**Falsifier**: any reading once the panel is closed or the switch is off; the budget at rest missed; a session that waits pushed out of the first sight; or the owner still opening Activity Monitor for what the panel shows.
**Owner**: the repository owner (what to show); its bounds set by the session that built it
