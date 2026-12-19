---
id: 25fbd2c5-1ad4-4808-ae26-ab8719571673
date: 2026-12-19
---
## 2026-12-19 — The pages an agent writes about repeated fixes live in the ontology folder, as the public format `repeated-fixes/v1`

**Why**: The answer to "what do the checks keep missing" is lost when the conversation ends, so nobody can correct it and no later look can say what came back. In the ontology folder Git keeps the pages, a person can correct them, and the next agent and a teammate read them. Two looks on this repository on 2026-12-19 bore that out: the second kept all 12 pages of the first, added to them and left a person's sentence alone (`docs/specs/2026-12-19-fixed-later.md`, criterion 2).
**Prior**: Follows the pattern of `architecture-profile/v1`, a Markdown document without `kind:`; overturns none. `3a148e80` covers what Atlas asks Git about the commits these pages name.
**Decision**: One page per kind of problem and one `overview.md`, in `repeated-fixes/` in the ontology folder, found by `repeated_fixes_schema`, without `kind:` and so never a map node, in the form of the spec and its contract page. The agent and the person write them; Atlas only reads them and reports no missing kind. A later look changes no sentence: it adds fixes, pages and dated lines under "Since then". The pages suggest no check: three checks built for a kind stopped 5 of 28 past defects on 2026-12-19. A problem that let someone read, change or run what they should not, or that skipped a question for permission, is told in the conversation and stays out of the pages. On 2026-12-19 the owner said the pages belong in the ontology folder and asked whether the lead agreed; the lead agreed, gave the reasons and the dissent below, and went on. The rest is the planner's.
**Dissent**: The pages say what nothing stops, to everyone who can read the repository, and a public repository has many readers. Leaving security out is a request to an agent, not a guarantee. The app's own data would keep them private, but then no teammate, later agent or Git history has them.
**Falsifier**: A page is found to name a weakness that somebody could use, or a later look changes a person's words.
**Owner**: Ontology Atlas owner
