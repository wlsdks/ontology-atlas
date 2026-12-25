---
id: d048ad3e-6bc9-458c-b8fa-8b6a8a5fb6cb
date: 2026-12-25
---
## 2026-12-25 — Harness reads a code folder opened as it is

**Why**: "Open as is" on a code folder leaves the repository itself as the open folder. Harness then answered with a sample and "Create the first project" beside that folder's own `AGENTS.md`, the state aaad627f removed for `<project>/atlas`. Reproduced on 2026-12-25 in the app, on a small repository holding `AGENTS.md`, one rule and one skill.
**Prior**: extends aaad627f by one root. Its other terms stand: a connection record, even an empty or damaged one, ends this reading; a project concept ends it in the page; only the file scan does it; nothing is written.
**Decision**: with no connection record and no project named, the scan takes the project around the map, else the vault the page names when that folder is code itself (`opened_code`). The same refusals hold for both: home and folders holding it, system folders and app bundles, the folder the app makes maps in, and a folder below a dot or secret-named one. The page still sends no source path, but in this case the vault it names is the root, so any code folder inside a granted vault can be read this way. That adds no reach: the page already reads files of a granted vault, and the scan returns fewer of them.
**Dissent**: a record covers only the folder it lies in, so a package inside a connected repository, named as the vault, is read despite that record. Requiring the vault to be a granted root itself would refuse a person who opens such a package under an earlier grant.
**Falsifier**: a scan with no project returns a file that the page could not already read in that vault, or a folder opened as it is shows files that are not its own.
**Owner**: Ontology Atlas owner
