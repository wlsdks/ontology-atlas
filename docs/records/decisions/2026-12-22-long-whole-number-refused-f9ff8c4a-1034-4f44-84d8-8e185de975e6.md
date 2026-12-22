---
id: f9ff8c4a-1034-4f44-84d8-8e185de975e6
date: 2026-12-22
---
## 2026-12-22 — A whole number past 2^53 - 1 is refused on write

**Why**: Asked to save `9007199254740993`, `patch_concept` wrote `9007199254740992` and answered `ok: true`. An 18- or 19-digit id, common in chat and ticket systems, changed the same way, and nothing said so. Reads round too: `get_concepts` answers a long number in a note as the nearest double.
**Prior**: `0fee5483-f09d-4000-a70c-1d5b91dd7236` keeps the type of a quoted scalar through a read and an edit. This rests on it: the same digits as text come back exactly.
**Decision**: `patch_concept` refuses a frontmatter value that is or holds a number past 9007199254740991 in either direction, names the key, and says to send the digits as text. No file is touched. The other write tools take no free value from an agent.
**Dissent**: Writing the digits as sent would keep the file right without a refusal. The next read would still answer another number, and an agent that writes back what it read would spoil the note.
**Falsifier**: Agents keep sending such numbers after the refusal instead of text, or a person needs a number that large to stay a number in a note.
**Owner**: Ontology Atlas owner
