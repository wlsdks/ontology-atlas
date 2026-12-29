---
id: f2f67f52-994d-4ec4-8949-71a7d1846a08
date: 2026-12-29
---
## 2026-12-29 — A release tags the commit that was prepared, and one command carries it to publication

**Why**: a release tagged the merge commit of its version, so any other merge during the 1 to 2 hours of preparation changed the Git tree and voided every finished check and build. A person had to remember about ten steps.
**Prior**: overturns one part of `b8536310-d987-452e-b513-d2a053d26927`: "a commit main had" as the only one a tag may name. Its other parts stand. Narrows `fa353794-acae-4581-8312-b3f1315442ed`: from the release after 2.20.0 on, "used on the owner's Mac" is met by the release's own signed draft, used before its approval; no separate trial build.
**Decision**: admission also takes the second parent of a merge on main's first-parent history, the exact head of a branch main merged; no commit inside a branch, no third parent, no other ancestor. `desktop:release` goes in one order: cheap refusals, preparation, landing, the tag, admission, the run. The tag names the merge commit when that holds the prepared Git tree, and the prepared commit when main moved meanwhile. It asks what admission asks before it pushes the tag, never moves or deletes one, and stops at the `release` approval, which it never gives.
**Dissent**: when main moved, what is released was never main's own head and lacks what merged meanwhile. It was itself fully checked; the merge commit was not. A merge that changes a workflow still voids the whole preparation, and 26 did in the four days before. The tag then leaves main's first-parent line, so Atlas's own list By release shows it beside the branch.
**Falsifier**: a release from a commit that is no merged branch's exact head and that main never had; one whose workflow files differ from those of the main that ran it; a tag that was moved.
**Owner**: Stark, asked 2026-12-29 for one right order and fewest macOS runners
