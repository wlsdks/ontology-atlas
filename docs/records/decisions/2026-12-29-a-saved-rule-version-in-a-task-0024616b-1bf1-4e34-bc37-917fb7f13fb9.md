---
id: 0024616b-1bf1-4e34-bc37-917fb7f13fb9
date: 2026-12-29
---
## 2026-12-29 — A saved version of the rules may be laid into a task's worktree and named at its start

**Why**: a picked version (`eac1fff5`) reaches a task only by files in its worktree, a model and exclusions at the start, and a store. The trial passed with a real model.
**Prior**: narrows `aa764ca0` for one place; widens the thirteenth exception (`hosted-agent-terminal`) and promise 3 of `local-first.md`. `eac1fff5`, `ffd59b03`, `e47518a9` stand.
**Decision**: (1) Atlas may write a copy of a saved version into `.claude/rules/atlas-version/` of a started task's worktree, with a `.gitignore` of `*`, nowhere else and through no link. It is removed when the agent ends, or after a crash before the task is next shown. (2) Every form of the start line names the picked model, and the run's one settings file lists the folder's own instruction files as left out (`claudeMdExcludes`); permissions, hooks and all else stay the folder's. Where `claude` is not certain to take the settings, a task with a version does not start and says why. (3) Atlas keeps saved versions by project in its app data (`0600`) until deleted, with each model's usual one; a work's line keeps its model and version. No agent saves, picks or changes one. macOS and Linux; not Codex.
**Dissent**: one pick can leave out a prohibition that stands only as a sentence; the choice says so. `claude` started by hand there reads both sets while the agent runs, which Atlas can only say.
**Falsifier**: the copy in a commit, or left after its agent ended; a session that read a rule of the folder; a guard that did not hold; a changed start line or window for a person who saved nothing.
**Owner**: the repository owner, 2026-12-29
