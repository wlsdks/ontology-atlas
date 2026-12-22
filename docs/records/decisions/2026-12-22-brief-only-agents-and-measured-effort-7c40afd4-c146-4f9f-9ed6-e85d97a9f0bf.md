---
id: 7c40afd4-c146-4f9f-9ed6-e85d97a9f0bf
date: 2026-12-22
---
## 2026-12-22 — An agent reads only its own brief, and effort levels follow a measurement on Opus 5.6

**Why**: Opus 5.6 recalibrated its effort levels, and the owner asked for the harness to follow it and to drop what it does not need. Every brief began by naming `docs/engineering/agent-team.md` as the charter the agent holds, but only 1 of 35 implementer runs since 2026-12-20 opened that 28.5 KB file. On the planted-fault bars the code-reviewer caught 6 of 6 at `high` as at `xhigh`, and the implementer left no more faults at `medium` than at `high`.
**Prior**: narrows `19fa36a9`, whose charter "binds every role": it now binds an agent whose brief names a verifier, a task folder or a peer, and every other run needs only its own brief. Keeps the rest of `19fa36a9` (one writer, one reviewer for a one-way change, qualified votes, no peer approval) and follows `c5947a29`, which moved the harness to the guidance for Opus 5.5.
**Decision**: the Claude briefs no longer name the charter, and `agent-team.md` holds only what crosses roles. `code-reviewer` runs at `high` instead of `xhigh`, `implementer` at `medium` instead of `high`; the lead passes `high` for a slice whose mistake is costly or whose design is open. No prompt snippet from the Opus 5.6 guide is added, because the guide says Claude Code does not need them.
**Dissent**: the trimmed briefs left the double save in 8 of 9 scored runs and the original ones, with the leaked answer removed, in 2 of 3. That is too few to call, and the trim may have cost some care.
**Falsifier**: a returned slice needs a second fix round more often in the 30 implementer runs after this lands than in the 35 before it; or the code-reviewer passes a one-way change whose defect a rerun at `xhigh` finds.
**Owner**: Stark, 2026-12-22.
