---
id: db037c97-d5e9-45ab-b9f1-7a29e7a6c4ff
date: 2027-01-02
---
## 2027-01-02 — On a press Git deletes the names of merged branches, and brings them back

**Why**: agents leave a branch for each task, so a list fills with branches whose work is in the default branch, and a person clears them one by one in a terminal. `git branch -d` measures against the branch's own upstream or `HEAD`, and `-D` against nothing, so neither answers whether the default branch has the work.
**Prior**: extends `7e2f7689`, which names every Git command a press on branches may run. Its rules stand: one press each, no hook, no `--force`, no lock deleted, each loss named first.
**Decision**: one question lists the merged branches, and the press runs one `update-ref --no-deref --stdin` with `delete` and the hash each was shown at, and `verify` for the default branch. Merged means that the fetched default branch reaches the tip, or the local one where there is no remote or it is ahead; the question names which. Atlas judges that again at the press. A branch that moved, that a worktree has or rebases, the default branch, a name that stands for another ref, and one that shares its file with another on a disk that folds case stay and are named. A worktree that takes one during the press gets it back. The `config` of a name stays, so that Undo, the same transaction with `create`, gives back what it followed; it never writes over a name in use. The act log holds each name with its hash. No remote branch goes and no command joins MCP. An agent at work in the folder holds nothing back, for no file changes.
**Dissent**: a squash-merged branch is never offered, though its work is in, so some lists stay long. Its commits are in no other branch, and Git cannot prove the squash. The reflog of a deleted branch goes with it, and the settings left behind stay in `.git/config` where nobody undoes.
**Falsifier**: a branch deleted here had a commit the default branch lacks, or a worktree loses its branch. Or people mostly delete in a terminal what stays here as not merged.
**Owner**: Ontology Atlas owner
