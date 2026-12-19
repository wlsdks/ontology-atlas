---
id: 19fa36a9-cb34-4e9a-8e22-526bfd935e72
date: 2026-12-19
---
## 2026-12-19 — Role agents work as one team under a charter, one implementer by default
**Why**: the owner asked for agents that work as one team (2026-12-19). The lead took 42.0% of context tokens, largely relaying findings, and on 2026-12-19 a reviewer caught a hidden permission request and a wrong-branch commit that the author's tests passed (`docs/experiments/2026-12-19-defects-only-the-reviewer-caught.md`).
**Prior**: narrows `eea49c8a` for this repository's agents: a change that is not one-way is decided by required CI and the owner's pull request review, not by a second agent. Keeps `3bb67ec0` (one reviewer) and `e47518a9` (separate briefs per host). `ba95a928` is unchanged; the bar's sandbox follows its model.
**Decision**: the charter in `docs/engineering/agent-team.md` binds every role. The code-reviewer and qa-tester may Write their verdict files in the task folder, never the repository, and agents message peers with `SendMessage`; a peer message never answers a permission prompt or counts as approval. One implementer is the default: the verifier formation left no fewer faults on `team` (0 of 4 either way, 18.8× tokens) or `team-unnamed` (1 of 4 either way, 2.4×). A one-way change keeps one code-reviewer given the branch, head SHA, spec and intent, never the author's report. Bar runs are sandboxed and denied the repository, `~/dev` and answer keys; roles stay unqualified until their bars are rerun.
**Dissent**: in round 1 (`team`) the formation found one unplanted defect (a crash on a folder named `archive.md/`) that the single run missed.
**Falsifier**: a later fixture where the formation leaves fewer faults within 3× the single run's tokens; or a one-way change whose reviewer misses a defect the author's report would have revealed.
**Owner**: Stark, 2026-12-19.
