---
id: 0688d1ee-f603-4fef-91b3-e1f90f6f1785
date: 2026-12-02
---
## 2026-12-02 — A code folder picked to open gets its map in `<project>/atlas`, after the same confirm as Build from code

**Why**: The owner's first-run walk on 2026-12-02 opened a fresh repository through the rail's Open another folder. The root became the vault, so the first build wrote `capabilities/`, `domains/`, `elements/` and `projects/` among the code, and in the Atlas repository the root's sample and fixture vaults joined the map as 174 concepts the person never made. Only the first-run Build from code door followed 2026-09-06 "One vault folder… `atlas/` by default in a repository".
**Prior**: Applies 2026-09-06 "One vault folder with a fixed inside; `atlas/` by default in a repository" to every open door. Narrows 2026-12-02 `fb019286` ("the open folder, whose code is never written"): a code folder with no map is no longer opened as the vault. The existing redirect to an `atlas/` that holds Markdown stands.
**Decision**: When the picked folder's root holds a build manifest (`package.json`, `Cargo.toml`, `go.mod`, `pyproject.toml`, Gradle, Maven and the like) and no map entry (`project.md`, `domains/`, `capabilities/`, `elements/`, `.ontology-atlas/`), `open()` opens nothing and the app shell shows the Build from code confirm with the exact `<project>/atlas` path; Create makes the folder, opens it and asks the agent for the first map. A bare Git repository or a folder of Markdown opens as before. The open map also stays drawn while the picker is up.
**Dissent**: Opening the root keeps one fewer press; rejected because the press is the consent to create a folder in the person's tree (`local-first.md`) and the root mixes the map into the code's diff.
**Falsifier**: A folder that already holds concepts is offered `atlas/`; a code folder is opened as the vault from any door; something is written before Create is pressed.
**Owner**: Stark
