---
id: cb81a897-745e-4ca9-872f-ccab5750c55a
date: 2026-12-31
---
## 2026-12-31 — Needs you lists the waiting tasks of every project, with what each asks

**Why**: in the hand test of 2.22.0 agents that Atlas had started waited in a second project, and Needs you and its count said nothing. For a task it did list, the page said that it does not read the question, though Work showed that question.
**Prior**: keeps `37ad7ca2` for sessions Atlas did not start: state, worktree and wait, of the repository Work shows. Follows `96a5599f`, by which Work tells of its own tasks in any project. Keeps `54419ed3`: a task is answered in Work and not on this page.
**Decision**: every task Atlas started whose agent asks stands in Needs you and counts on the rail, whichever folder is open. A task of a project outside the open folder and its code folder is named with that project. The page shows the first line of the question, from the request the task's own agent sent to Atlas. No session list, terminal text or further file is read for it.
**Dissent**: a person who opened one folder to think about it alone now sees the waits of the others there.
**Falsifier**: a row names a session Atlas did not start in another project, a row shows words that the agent did not send as its question, or a press on a row opens another task than the one named.
**Owner**: the lead, on the owner's word to fix the small faults of 2.22.0
