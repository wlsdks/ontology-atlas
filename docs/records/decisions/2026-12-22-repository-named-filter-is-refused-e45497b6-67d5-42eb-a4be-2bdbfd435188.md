---
id: e45497b6-67d5-42eb-a4be-2bdbfd435188
date: 2026-12-22
---
## 2026-12-22 — A document whose filter only the repository names is refused, not passed on

**Why**: Atlas replaced a clean or smudge filter that only a repository's own config names with `cat`, so that a planted repository cannot run a program. A tool that encrypts files in Git registers its filter in that same place. Atlas's Commit then stored the plain text and Push would have sent it; Pull and Restore wrote the encrypted form over the document. Tests through Atlas's own commands showed each of these with a filter that shifts letters.
**Prior**: No record covers filters. The rule that a program named only by a repository never runs stays as it is.
**Decision**: A run that would store or write such a file does not start. The check sits where every hardened Git run is built, and a Git verb it does not know counts as writing. A commit of a folder is refused whole and names the documents; it does not record the rest. Status names a document it cannot compare instead of calling it changed or unchanged.
**Dissent**: A person with an unlocked repository cannot commit from Atlas while one such document in the folder is edited, although their terminal can. Leaving that document out and saying so would let the rest through. A press that trusts one repository's filter would serve them better, and is left for a decision of its own because it starts a program a repository chose.
**Falsifier**: Any Atlas command stores a filtered document's plain text or writes its stored form. Or two or more people with encrypted repositories report the refusal of the whole folder as a blocker.
**Owner**: Ontology Atlas owner
