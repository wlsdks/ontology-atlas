---
id: 7d136fac-a441-4d38-a8d4-f7f97a9ecddc
date: 2026-12-23
---
## 2026-12-23 — Bringing a vault again keeps a copy the person edited, and the confirm names what it leaves out

**Why**: read in the code and reproduced in Rust tests: a copy edited here was replaced as if the vault had changed, and a second vault of the same name replaced the first one's copies with one press. Folders that could not be read were dropped without a word and their copies called gone. `CLAUDE.md` landed under the name an agent loads as instructions.
**Prior**: narrows 35332ab3 (2026-12-20): "changed notes replace their copies" now holds only for a copy that still has the bytes Atlas wrote, and "matches by path" only inside the folder recorded for that vault. The rest stands.
**Decision**: `.ontology-atlas/note-vault-copies.json` in the open folder, kept out of Git, records which vault each copy folder came from and the sha256 of every copy. An edited copy is never replaced. One that differs with no record of who changed it, as every copy brought before this version may, stays unless the person ticks replacing those copies, and then only as the scan saw it; a vault the folder of its name cannot be matched to goes to `<vault> (2)/`. Files agents load as instructions, and files and folders named like a secret, are left out. Before the press the confirm names, by reason and count, what is left out, what could not be looked into, which edited copies stay, why a folder is numbered, and which instruction files an earlier bring already copied.
**Dissent**: the secret-name rule also refuses innocent names such as `Design tokens/`. Narrowing it for folders was weighed and refused: a wrong guess copies a password into a folder agents read, while a refusal is now visible before the press and ended by renaming the folder. Asking for each edited copy whether to replace it was left out: deleting the copy brings the note again. Unrecorded copies get one tick for all of them, since a vault brought by 2.17.11 would otherwise need every changed copy deleted by hand; a person may tick it over words they typed there, which the text beside the tick says.
**Falsifier**: a person who loses words typed in a copy after any bring; or people who keep renaming ordinary folders to get past the secret-name rule.
**Owner**: Stark
