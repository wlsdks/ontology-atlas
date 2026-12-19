---
id: 3a148e80-44bb-46f8-b712-88da0c7dff8f
date: 2026-12-19
---
## 2026-12-19 — Harness asks Git one question about each commit a repeated-fixes page names, and searches no history itself

**Why**: An agent's list can name a commit that does not exist, or a repair of something never merged before. By hand, 98 of 230 drawn fixes were of the second sort. The person who reads the list does not read code and cannot tell.
**Prior**: Extends the second exception (`e35a25fe`), which lists files only. `ded93434` already lets Harness read committed content of the same repository through the hardened runner. `1c8b10e1` names the person.
**Decision**: Harness › Checks › Missed may run the hardened Git runner in the connected repository, inside its grant, only for commits a page names (at most 400) and only while Missed is selected: does the commit exist, is it on the main branch and since when, and did the lines it repaired arrive there in an earlier merge. It returns a yes or no and a date per commit. It returns no author and no file text, fetches nothing, writes nothing and starts no other program. It does not list or search the history; the person's agent does, after a press that sends the request. `.claude/rules/surface-exceptions.md` gains the row in the change that builds it.
**Dissent**: The first plan read 2,000 commits and traced the fixes in Rust. It lost to one pasted paragraph, which found 395 fixes in eleven groups in about 12 minutes. The other way, letting the agent trace, stops at a permission card for each `git show` or `git blame`.
**Falsifier**: On two repositories the check takes out fewer than 1 in 20 of the commits an agent names; then the question is not worth asking.
**Owner**: Ontology Atlas owner
