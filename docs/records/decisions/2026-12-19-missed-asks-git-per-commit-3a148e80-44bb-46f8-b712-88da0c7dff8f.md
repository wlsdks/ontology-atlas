---
id: 3a148e80-44bb-46f8-b712-88da0c7dff8f
date: 2026-12-19
---
## 2026-12-19 — Harness asks Git one question about each commit a repeated-fixes page names, and searches no history itself

**Why**: An agent's list can name a commit that does not exist, or a repair of something never merged before. By hand, 98 of 230 drawn fixes were of the second sort. The person who reads the list does not read code and cannot tell.
**Prior**: Extends the second exception (`e35a25fe`), which lists files only. `ded93434` already lets Harness read committed content of the same repository through the hardened runner. `1c8b10e1` names the person.
**Decision**: Harness › Checks › Missed may ask Git, in the connected repository and inside its grant, about the commits that `repeated-fixes/v1` pages name: is the commit on the main branch and since when, and did it change lines that an earlier merge had brought there. The answer per commit is yes, no or "could not tell", and a date.
- *Who supplies what:* Rust takes the repository from the open folder's own binding and reads the hashes from the pages itself; the web view sends neither. Only full hashes of 40 or 64 characters reach Git.
- *When and how much:* only while Missed is selected, stopped when it is left; at most 400 commits a look, 20 files and 2,000 changed lines a commit, 2 s a commit, 60 s a read. Past a bound, and for a shallow edge, a partial clone or a commit that only adds lines, the answer is "could not tell", and the commit stays counted and is said to be unknown.
- *No program of the repository starts:* the trace is `git log -L` with `-s`, or `git blame` only after the guard covers it, with text conversion off and `blame.ignoreRevsFile` treated like `core.attributesFile`. Replacement refs (`GIT_NO_REPLACE_OBJECTS=1`) and grafts are ignored.
- *Never:* an author, file text, a fetch, a write, another commit than those named, a search or listing of the history. The person's agent searches, after a press that sends the request.
- *Gate, in the change that builds it:* a hostile repository in `src-tauri/crates/hardened-git/tests/hostile_repositories.rs`, the spec's criterion 3, and the row in `.claude/rules/surface-exceptions.md`.
**Dissent**: The first plan read 2,000 commits and traced the fixes in Rust. It lost to one pasted paragraph, which named 395 fixes in eleven groups in about 12 minutes. Letting the agent trace stops at a permission card for each `git show` or `git blame`. An independent review showed that `git blame` through today's runner starts a text converter named by the repository's configuration and can hang on a setting; nothing shipped calls it.
**Falsifier**: On two repositories the check takes out fewer than 1 in 20 of the commits an agent names; then the question is not worth asking.
**Owner**: Ontology Atlas owner
