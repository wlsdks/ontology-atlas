---
id: 0b206ee1-2bec-492b-b80f-614721914bce
date: 2026-12-13
---
## 2026-12-13 — The concept panel shows six lines of a definition, not three

**Why**: the panel exists to answer "what is this?", and three lines cut that answer. At the panel's width the first sentence of a definition fits in three lines for an estimated 11 of this vault's 86 concepts and in six for 85. The three-line cut had also never been seen: a refactor the same day it was decided left it without effect, so people have been reading definitions in full, and any over 320 characters were reported as missing.
**Prior**: amends one number in `decisions/2026-11-13-concept-panel-first-screen-86e81a90` ("the definition as written (three lines)"); its other choices stand.
**Decision**: the definition is cut at six lines and a press opens the rest in place. The panel never says a definition is missing when the document holds one, and never offers an edit of text it could not show.
**Dissent**: the cut costs up to three lines of height, so the relations start about 60px lower than the first decision meant.
**Falsifier**: a typical concept's panel scrolls at 1512x949, or people open most cut definitions to learn what the concept is. On 2026-12-13 none of this vault's 85 panels scrolled and 3 were cut.
**Owner**: stark; chosen by the lead with the `spec-writer` as design partner, and reported to the owner.
