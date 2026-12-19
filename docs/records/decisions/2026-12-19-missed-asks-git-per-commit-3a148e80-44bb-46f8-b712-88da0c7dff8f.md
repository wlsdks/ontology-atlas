---
id: 3a148e80-44bb-46f8-b712-88da0c7dff8f
date: 2026-12-19
---
## 2026-12-19 — Harness asks Git which commits a repeated-fixes page names are on the main branch, and nothing else

**Why**: An agent's list can name a commit that does not exist, and the person who reads the list does not read code and cannot tell. Asked by hand of the 230 commits of a real look, the larger question, whether a commit repaired lines that an earlier merge had brought, contradicted 2, could not tell for 15 and took 94 s.
**Prior**: Extends the second exception (`e35a25fe`), which lists files only. `ded93434` already lets Harness read committed content of the same repository through the hardened runner. `1c8b10e1` names the person.
**Decision**: Harness › Checks › Missed may ask Git, in the connected repository and inside its grant, which of the commits that `repeated-fixes/v1` pages name are on the main branch, and since when. The answer per commit is yes with a date, no, or "not on this computer" for a shallow history.
- *Who supplies what:* Rust takes the repository from the open folder's own binding and reads the hashes from the pages itself; the web view sends neither. Only full hashes of 40 or 64 characters reach Git.
- *When and how much:* only while Missed is selected, stopped when it is left; at most 400 commits a look, 10 s a read. Past a bound the screen says that nobody checked.
- *How:* the hardened runner, with replacement refs (`GIT_NO_REPLACE_OBJECTS=1`) and grafts ignored.
- *Never:* an author, a title, file text, a diff, a trace of lines, a fetch, a write, a search of the history. The person's agent searches, after a press that sends the request.
- *Gate, in the change that builds it:* the spec's criterion 3 and the row in `.claude/rules/surface-exceptions.md`.
**Dissent**: Without the trace, "was merged before" is only the agent's word, and by hand 98 of 230 fixes drawn from titles had repaired their own merge. Both looks ran outside the app, and both agents traced the lines with scripts of their own; inside it, `git show` and `git blame` ask each time. An independent review also showed that `git blame` through today's runner starts a text converter named by the repository's configuration and can hang on a setting, so a trace has a price.
**Falsifier**: A look made inside the app names commits of which a trace by hand contradicts more than 1 in 20; then the question about lines comes back, with a guard for it.
**Owner**: Ontology Atlas owner
