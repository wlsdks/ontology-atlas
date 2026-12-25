---
id: 1b89a189-f147-40bc-b1b9-3ce7df33475b
date: 2026-12-25
---
## 2026-12-25 — The areas cut from the app crate stand side by side, not in a line

**Why**: the planned crates stood in one line, ten of eleven, so a change low in it compiled nearly the whole app again and each area waited for `git`. The edges that made the line were thin: `acp`, `library` and the vault's agent used one function of `git`, and `git/repo.rs` needed 47 files for a check of three lines. Replayed over 175 landed changes, side by side compiles 41,835 of the app's lines again at the median when the app is built, against 130,306 in a line.
**Prior**: replaces the table and the order of `ef256d25`, and keeps its start (`model-calls`) and its refusal of a crate for helpers. Its condition for S40, the owner's word on measured times, was met on 2026-12-25.
**Decision**: the areas stand side by side on `granted-vault` and two small crates, `git-calls` (the runs of Git the app starts) and `connected-code` (checked reads of the connected code folder). The thin shared parts go down first; who hosts agents is passed in by the root. A list that only shrinks holds the edges between areas. Not breaking anything stands above every number.
**Dissent**: counted with every crate of the workspace the median change gains nothing (176,075 against 176,027 lines), and an edit loop that tests one crate is as long as before. Lines are not seconds, and each low crate is built once more for tests.
**Falsifier**: once `git-calls` stands, one changed line in `git/recheck.rs` and a build of the app is not cheaper than before it left; or a build from nothing is more than 5 % dearer than before S38.
**Owner**: Stark
