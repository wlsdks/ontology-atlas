---
id: ecf008f2-c7be-4cff-96fa-65a4c9b237cf
date: 2026-12-12
---
## 2026-12-12 — Merged starts Git in the untracked project above an Atlas-made folder on the person's press

**Why**: The owner asked for a Start Git button (2026-12-12). Merged named the untracked project and showed a `git init` line to copy, since starting Git changes the person's project; a person whose folder Atlas made then had to leave for a terminal to take the one step the page was waiting on. The Git screen already runs `git init` on a press in the folder the person chose (the owner ruling cited in `DesktopBody.tsx`).
**Prior**: Overturns "Atlas never runs it" from commit `e9d76264`, which no record held. Extends `84fd7995`'s project folder (the granted project above `<project>/atlas`) and adds the seventeenth exception in `.claude/rules/surface-exceptions.md`.
**Decision**: One command, `git_init_project(vaultPath, projectSlug)`, runs `git init` and nothing else in the folder `enclosing` names untracked: the granted project above an Atlas-made `<project>/atlas` whose project records no binding (an unreadable binding file counts as one), not the app's `~/Ontology Atlas` container, with no `.git` entry in it or any folder above it, and inside no work tree. The page sends only the open folder's path and the project's slug; Rust takes the folder's parent itself and checks it. Any other answer refuses with `git-init-project-unavailable` and writes nothing. Only the button's press runs it, never mount, focus or refresh, and no add, commit, configuration, remote or push follows.
**Dissent**: A person may want only the map under Git, not the whole project; the Git screen's start inside the folder stays for that, and the stage still offers another repository.
**Falsifier**: `git init` runs in a folder the page names, in an ungranted or already tracked project, or without a press; or anything besides the `.git` folder appears in the project.
**Owner**: Stark (2026-12-12, relayed by another session)
