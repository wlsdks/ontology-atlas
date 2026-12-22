---
id: 080ffabb-faf2-47c3-863b-8bdde9b01822
date: 2026-12-22
---
## 2026-12-22 — Monitor's field lists the main checkout with no session at work

**Why**: With no session at work the spec still draws the field, and a list read only for worktrees with a session would leave it empty.
**Prior**: Widens `d1ed501c`, whose file names come from worktrees with a session. Keeps every limit and never-list of it.
**Decision**: Git's tracked names are read for the main checkout too, session or not, on the same terms: while Monitor is visible, in Rust memory, with the page getting only the names `d1ed501c` allows.
**Dissent**: The names of a repository nobody is working in are read to draw a picture of grey dots.
**Falsifier**: The main checkout's names are read while Monitor is hidden, or stay in memory more than 10 seconds after its last ask.
**Owner**: Lead, 2026-12-22; not put to the owner on its own
