---
id: 35332ab3-c5e6-4103-9c0f-e570cc9cb26b
date: 2026-12-20
---
## 2026-12-20 — An Obsidian vault arrives as a copy under sources/obsidian/<vault>/, refreshed only when brought again

**Why**: measured on a 13-note test vault: opened in place it gave 0 concepts, 0 Wiki pages and no search hits; a drop would skip four short notes, and a second bring makes `(2)` duplicates. Spec: `docs/specs/2026-12-20-obsidian-vault-import.md`.
**Prior**: extends 2026-09-07 "Markdown under sources/ is a raw source": a vault note stays a raw source. Narrows e4ba7e72 (2026-11-21): "a copy never replaces a file in the sources folder" and the sha256 refusal no longer hold under `sources/obsidian/<vault>/`; elsewhere both stand. It is the record e4ba7e72 left a changed original to, for note vaults only.
**Decision**: the Bring dialog's first tile, Obsidian, or a vault folder dropped on the empty stage, opens a confirm with no folder ticked. Rust reads the vault without writing to it, takes notes at any size, never opens `.obsidian/` or a note only in iCloud, and copies ticked folders with bytes and names unchanged. Bringing it again matches by path: changed notes replace their copies, gone ones stay. Only note-vault scan offers may replace. Atlas parses no link into an edge; Compile reads the notes and **Propose as concept** stays the way into the map.
**Dissent**: from the spec's rejected alternatives: reading the vault in place keeps one version instead of a stale copy and never drops a replaced one, but every Compile and search would read outside the folder. Folders start unticked, against one-click import, because private notes leaving ranks first.
**Falsifier**: a `(2)` file or a changed byte in the vault after any bring; or a wiki where pages roughly equal notes and the person calls it a copy of their vault.
**Owner**: Stark
