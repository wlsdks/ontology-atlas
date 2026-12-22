---
id: ddd0ea38-c8db-455a-ad17-a67db4e25367
date: 2026-12-22
---
## 2026-12-22 — Push goes only to the remote branch of the same name

**Why**: A branch made with `git switch -c fix/x origin/main` follows `main`. Atlas's Push took its destination from that setting, so one press sent unreviewed commits to the remote's `main`. A test against a scratch remote showed it. On the day of this record four branches of this repository followed `origin/main` this way.
**Prior**: none for the destination of a push. The rule that nothing leaves without a press (`.claude/rules/local-first.md`) is unchanged.
**Decision**: Push, and Commit and push, send the named branch's own commit to the branch of the same name on the remote it follows, or on `origin` for a first send. Commit, remote and branch are named outright, so no push refspec, `push.default`, `pushRemote`, `pushDefault` or mirror setting picks another destination. A branch that follows another name is refused with the command that creates its own remote branch.
**Dissent**: Someone who deliberately sends a local `master` to `origin/main`, or whose `push.default` or `pushRemote` sent to the same name or to a fork, now does that in a terminal.
**Falsifier**: A press moves a remote branch of another name. Or people who keep differing names on purpose report the refusal as a blocker, twice or more.
**Owner**: Ontology Atlas owner
