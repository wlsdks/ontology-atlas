---
id: 8f761cc3-ec71-44ac-b9c9-3b09da36cea5
date: 2026-12-12
---
## 2026-12-12 — The website's motion graphics come from the product's real UI, not from abstract light

**Why**: The owner asked on 2026-12-11 and 2026-12-12 for two things. First, a website that does not look machine-made: no glowing rings, gradient light or abstract ornament, and real captures and specific copy instead. Second, a website that, being a promo page, has rich and showy motion graphics that are not dizzying. On the Overview, the design verdict of 2026-12-12 measured two ornaments that show nothing of the product: an infinite 7.8 s spark on the three-step line, and a `lighter` glow on the closing map.

**Prior**: narrows 2026-09-08 "The expression bans are lifted" and 23161dc5 (motion allowed broadly), and overturns in part 1a879ed6 ("the download page is a showcase"), for the website's pages only: `/overview`, `/download`, `/guide`, `/changelog` and the gateway chrome. The app, the map and their light layers keep both. The download page's "showcase" sentence in `.claude/rules/design.md` is replaced.

**Decision**: the website's pages carry motion graphics built from the app's real UI and its states. Two examples are a commit landing and a concept turning amber, and two accounts arriving and "Accounts differ" appearing. The pages use no abstract glow, no gradient light and no ambient light. Every loop keeps a visible pause control, a reduced-motion still and the smoothness rule.

**Dissent**: the 2026-09-08 decision judged taste unenforceable and put discipline on tokens. A per-surface rule reintroduces taste that a later owner may not share.

**Falsifier**: either of these reopens the rule:
- the owner, or a recorded first-contact walk, finds a page either flat or dizzying
- the macOS download count for the 14 days after deploy falls more than 30% below the count for the 14 days before; the Overview change ships with it, so this alone reopens both, and the walk decides which

**Owner**: asked for it on 2026-12-11 and 2026-12-12.
