---
id: 8b5cfddc-cd96-48d7-95a3-ed3d9badd218
date: 2026-12-22
---
## 2026-12-22 — The name and email of a repository's commits stand in that repository's own settings

**Why**: The owner works under a different Git account per project. Agents and terminals make most commits, so the choice must stand where every program reads it. Atlas shows no name today, and with no email set Git made one up from the computer's name.
**Prior**: None for writing an identity. The rule in `src-tauri/src/git/runner.rs` that a repository never chooses a program for a network run is unchanged. Signing in with a chosen key or saved login, and the list of accounts, are not part of this record: they come with their own.
**Decision**: The commit form shows the name and email the next commit carries when none is set, when none of the last 200 commits here carries that email, or when this repository sets its own. On a press Atlas writes `user.name` and `user.email` to the repository's own Git config, after a sentence that terminals and agents use them here too, and Undo puts the earlier values back one by one. The settings file must be a plain file inside the common Git folder of the listed repository; else nothing is written and the file is named. Atlas writes nothing to the person's own Git settings, also not through a link. A setting that wins from elsewhere is named, and so is a signing key that comes from another setting than the email.
**Dissent**: `includeIf "gitdir:"` in the person's own settings also covers clones Atlas never opened. It lost because a moved repository falls back to the default account without a word, any clone inside the folder is caught, and it edits a file every project depends on.
**Falsifier**: A commit made by another program after the choice carries another email with no stronger setting. Or a file outside the repository changes on that press. Or an agent commits under the wrong email in a clone Atlas had not opened, and the owner minds.
**Owner**: Ontology Atlas owner
