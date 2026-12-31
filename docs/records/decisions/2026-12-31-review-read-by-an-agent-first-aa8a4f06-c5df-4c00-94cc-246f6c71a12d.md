---
id: aa8a4f06-c5df-4c00-94cc-246f6c71a12d
date: 2026-12-31
---
## 2026-12-31 — An agent may read Review's questions first, and marks go to atlas/recheck while the default branch is checked out

**Why**: Review asked one person 53 questions, most needing no change, and no mark could be saved with `main` checked out, where people read.
**Prior**: Narrows 9a543b1b and b105d2c9: on the remote's default branch a mark is committed elsewhere instead of refused, and a person's commit may hold a correction beside it. Their other conditions stand.
**Decision**: `docs/specs/2026-12-31-review-read-by-an-agent-first.md`. One press has Claude Code read what waits. What it calls accurate is marked, listed a week with its reason and an Undo. What it calls outdated may carry up to three exact replacements, which a second agent tries to disprove; Atlas writes them only on a person's press. With the default branch checked out every such commit and Undo goes to the local branch `atlas/recheck`, without a checkout and never pushed; a branch of that name that is not Atlas's is not written to. Bringing it in is a request the person sends. What an answer covers is compared by its commit, not its date, and a recheck allowed before this asks once more.
**Dissent**: A model's reading clears a question nobody read: of 12 it called accurate in a trial, a blind judge found 5 with a sentence wrong from before the change or another file's. So the heading says only that this change made nothing wrong. A second reader of the same family may share the first one's mistakes. On 38 new concepts it let 27 corrections through, all right, and held back 6 right ones with the 4 false.
**Falsifier**: An agent's run that changes a sentence, or a commit of Atlas on the default branch; or, on questions not used before, more than 5 % of corrections offered for acceptance hold a false statement; or, within 30 days, 3 of 20 marked concepts are outdated by the change they were read against.
**Owner**: jinan
