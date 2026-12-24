---
id: 7dacc475-1bd6-4af6-9b97-a35953540773
date: 2026-12-24
---
## 2026-12-24 — One search answers ⌘K on every screen

**Why**: The project page had its own palette, which ranked projects and matched documents by summary only. On a trial map of 75 concepts it found nothing for a concept whose name stood on the page behind it, so one key gave two answers and the weaker one was where a person was reading about concepts.
**Prior**: overturns "Search palettes (separate by design)" in `docs/features/cross-cutting/search-palettes.md`, which gave no reason and cited no record.
**Decision**: A project page has no palette of its own. ⌘K there opens the shell's search, the one every other screen opens, and the project palette is deleted. Teaching it to find concepts was rejected: it would keep two rankings of the same names.
**Dissent**: the project palette narrowed by layer and kept recent projects; both are lost on that page.
**Falsifier**: a person on a project page looks for another project and the shell's search does not list it among its first results.
**Owner**: Search.
