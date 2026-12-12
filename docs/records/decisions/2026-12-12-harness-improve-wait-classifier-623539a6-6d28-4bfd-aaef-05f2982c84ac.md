---
id: 623539a6-6d28-4bfd-aaef-05f2982c84ac
date: 2026-12-12
---
## 2026-12-12 — Harness Improve counts a command that only waits, decided in memory from the text it already hashes

**Why**: Spec `docs/specs/2026-12-12-shared-machine-resources.md` Risk 1: the text-free waiting rule counted 187 waiting turns on the owner's last 3 days against 924 by a text pattern, under half, because a polling command whose sleep or run id changes never repeats its hash. Re-measured over the same files on 2026-12-12: 190 by that rule, 599 with this one, 1,039 by the pattern.
**Prior**: Extends `a5248290`'s read (the sixteenth exception), whose per-check keyed Bash hash already holds each command's text in memory; its fields, store and Never rules stand. Builds the spec's Later 8 without a stored bit: nothing per call is kept.
**Decision**: Where the check hashes a Bash command, it also decides in memory whether the command only waits or checks status: every part a `sleep` or `wait`, a `gh run view|list|watch` or `gh pr checks|view|status` that reads no log or comments, or output shaping; one part a wait or a status check; no write to a file; an `until`, `while` or `if` condition may probe. Such a call counts as checking again, so a turn of only such calls, status tools and unchanged reruns is a waiting turn. Per session file the ledger keeps, as before, the waiting turns' number (as figure and count), the context tokens those turns re-read and the first waiting turn's time, and now the rule number it was counted under; the answer per call is dropped with the text. A row counted under the earlier rule is read once more; a waiting-turn Keep frozen under it reads Not enough history, and a gone file's earlier-rule row leaves its waiting figure unknown.
**Dissent**: The read now looks at what a command says, not only whether it repeats; a list of programs can drift from how agents poll, and a status read made to fix a failure counts as waiting.
**Falsifier**: Any command text, or a per-call waiting class, leaving memory: stored, logged, sent to the page or shown.
**Owner**: Stark (2026-12-12, delegated to the lead)
