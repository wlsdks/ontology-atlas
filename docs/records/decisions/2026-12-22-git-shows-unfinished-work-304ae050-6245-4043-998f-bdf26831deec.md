---
id: 304ae050-6245-4043-998f-bdf26831deec
date: 2026-12-22
---
## 2026-12-22 — Git shows the unfinished work of the repository around the open folder

**Why**: On 2026-12-22 the owner asked for a Git screen that manages the repository. The screen showed one folder's commits; in this repository nine branches held commits `main` lacked and nothing said so.
**Prior**: Replaces Part 2 of the 2026-12-05 Git spec. Extends `d86ff6b1`: "Restore this version" keeps its name, and a second door, "Restore the text before this change", stands beside a drawn change. `019004eb`, `ddd0ea38` (#4891), `1607f967` and Monitor's `e2222feb` stand, and `ded93434` but for its When, which a later record widens: worktrees and bulk clean-up stay there.
**Decision**: While Git is visible, Atlas reads the repository around the open folder: branches, commits, changed file names and, on a press, one file's lines, as its two blobs, from the merge base of branch and base; and the uncommitted text of a listed worktree, the main checkout included, that points back and where Git itself answers that folder. A file whose old or new name is secret is named and its text never returned, by any Git command; an untracked link is not followed. Part 1 makes this true of the commands that exist. The base is named or said to be unknown. "Nothing to add" is never called merged. From Part 3 Git, Monitor and Harness share one read per repository. Atlas never force-pushes, deletes a remote branch or rewrites history.
**Dissent**: Code from other branches appears on a screen that showed only documents. People who want a graph or create and switch still need another program at first.
**Falsifier**: A line of a secret-named file, or of a folder other than the listed worktree, reaches a payload. Or in the first week the owner opens another Git program to learn what a branch changed.
**Owner**: Ontology Atlas owner
