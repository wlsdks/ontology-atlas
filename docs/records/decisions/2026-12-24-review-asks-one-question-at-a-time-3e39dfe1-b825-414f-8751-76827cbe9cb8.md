---
id: 3e39dfe1-b825-414f-8751-76827cbe9cb8
date: 2026-12-24
---
## 2026-12-24 — Review asks one question at a time, and the last work stands on Merged

**Why**: The owner looked at To review and could not tell what it was for. It opened on the last work, went on with a list of what had changed, and left the reader to put the claim, the code and the question together. On an open source map with 69 concepts to check, nobody could answer one without opening the document and the code elsewhere.
**Prior**: Overturns c2e90f5d in part: the last work leaves To review for the top of Merged, whose subject it is, so with nothing to ask Review opens on Merged again, and the last work is in sight there. Replaces the triage list with a side pane that `docs/specs/2026-12-17-recheck-page.md` chose; its write rules (b105d2c9) are untouched.
**Decision**: To review shows one concept: the question, what its document says, the cited lines when it was last checked beside the same lines now, and two answers. Still right writes what it wrote before. No longer right writes nothing: it drafts a request for the person's agent or opens the document. Questions are parted by how much of the cited code changed, and only those Git calls tidy-ups can be answered together.
**Dissent**: A list lets a person see sixty concepts at once and pick; here they see a count and one question. Eight fresh readers understood each of the three directions drawn, so their answers did not single this one out; the choice rests on what an answer needs on screen.
**Falsifier**: Reopen if people are seen to step through questions looking for one they have in mind, or to answer Still right without the code having been in view.
**Owner**: Jinan
