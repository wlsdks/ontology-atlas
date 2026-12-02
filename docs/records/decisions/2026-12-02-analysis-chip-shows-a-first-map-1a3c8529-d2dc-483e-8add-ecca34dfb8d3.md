---
id: 1a3c8529-d2dc-483e-8add-ecca34dfb8d3
date: 2026-12-02
---
## 2026-12-02 — The analysis chip shows a first map as it is built, and a small repository gets a share

**Why**: The owner, 2026-12-02: the map's top was to show how much was analyzed once an analysis starts, and it showed nothing. Replayed on a five-file repository: no chip until the project was written, then "Analysis 1 · today" with no share, because only a repository listed as areas was measured.
**Prior**: Extends 2026-11-24 `4f94c421` (the map analysis record). Its note line still wins over the record, and its running window stands.
**Decision**: A write's record line counts a repository without areas by its surveyed abilities: `total` is all of them and `offMap` those no node places, names or excludes; none surveyed stays `null`. The chip reads "Analysis N · analyzing now" while a run writes with no share yet, and "Analyzing the code now" while an in-app turn runs in a folder with no concept or record (its heartbeat is fresh and not complete). Map the rest is offered only from the note's line, which that run reads.
**Dissent**: A folder with no concept could also hold a question-only turn, which the chip would call analyzing. It lost: on an empty map nearly every turn builds the first one, a folder with concepts never shows it, and the chip leaves when the turn ends.
**Falsifier**: A first map built from the start card shows no chip while it runs, a small repository's finished map shows no share, or Map the rest is offered where its run finds no line.
**Owner**: Stark
