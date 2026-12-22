---
id: 6dbe4b61-660b-4b40-9509-1d4c2b69257f
date: 2026-12-22
---
## 2026-12-22 — Needs input reads Needs you, and its Korean label changes with it

**Why**: The owner opened the installed app, read the tile's Korean label and asked what "input needed" was. The Korean was a literal rendering of a coding agent's session state, and it reads as an empty form field. The state also never fitted a memory proposal, which is most of what waited that day.
**Prior**: Overturns the "Needs input" label of `3c3c2560`; its other half was already replaced by `5b83163d`. Keeps `5439c250`: the destination, its route, its key and its count stay.
**Decision**: The tile and page of `/for-you` read Needs you in English and, in Korean, Japanese and Chinese, the words for "my turn", "waiting for a check" and "waiting for you to decide" (`title` of each `messages/<locale>/forYou.json`), wherever the label stands (rail, page title, Running's waiting count, command search, guide, READMEs). The route, `g y` and message keys do not change. The title bar keeps the sentence that says what waits, because the label alone does not separate this page from Review.
**Dissent**: The Korean for "needs checking" won more votes from model readers as the most natural name (24 of 48, against 13 for "my turn"). It lost because the vocabulary gate of 2026-12-20 bans it as a label that blurs with review, and 16 of 16 open answers confused it with Review. "My turn" is no clear winner either: 15 of 16 asked how it differs from Review, and 11 of 16 also heard a queue ticket or a game. No person but the owner has read any of these names.
**Falsifier**: The owner reads the Korean label and asks whose turn it is or for what, or opens it to look over finished code.
**Owner**: Ontology Atlas owner
