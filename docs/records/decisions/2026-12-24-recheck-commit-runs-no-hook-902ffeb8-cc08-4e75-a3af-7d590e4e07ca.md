---
id: 902ffeb8-cc08-4e75-a3af-7d590e4e07ca
date: 2026-12-24
---
## 2026-12-24 — The recheck's commit and its undo are Atlas's own and start no hook

**Why**: A scheduled recheck commits with nobody at the screen, over files an agent may have changed. As a person's commit it could start programs the repository names, and Git could make up an author.
**Prior**: Overturns "Signed commits and hooks" of `docs/specs/2026-11-27-stale-concept-recheck.md`, where a run's commit started hooks and a failing one refused it. What a recheck may write stands (9a543b1b, b105d2c9). A person's commit still runs their hooks (208cc002).
**Decision**: The commit of a scheduled recheck, of a press on Still true and of either's Undo starts no hook, the repository's or the person's, and no signing program only the repository names: Atlas writes the one line and the message, whoever pressed. Before an agent's turn, and again at the commit, it is held when Git has no name or email, or when commits are signed and the repository names the program; it is never made unsigned on a branch a person works on. A signing program the person's own settings name still signs. A workaround fix also needs a name and an email, and starts no hook of the person's either.
**Dissent**: A person with a formatting hook gets a line it did not format. One with a ticket hook gets a message without the ticket. One whose hook refuses secrets or bad text gets no such check here. A server or CI that asks for any of these may turn the branch down later, away from the press. Someone who trusts the hooks they installed loses them without being asked.
**Falsifier**: A server or CI turns down a branch for a recheck, Still true or undo commit that the repository's hook would have made pass; or people undo or amend these commits by hand to add what a hook adds. Then ask once per repository whether its hooks may run, instead of never.
**Owner**: the lead agent, 2026-12-24; this record does not say that the project owner was asked.
