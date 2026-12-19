---
id: 47796b69-c4c7-4cff-9a1b-155d2d8dd699
date: 2026-12-19
---
## 2026-12-19 — The pages an agent writes about repeated fixes are a public format, `repeated-fixes/v1`, in the ontology folder

**Why**: The answer to "what keeps going wrong here" is lost when the conversation ends, so nobody can correct it and no later look can say what came back. On this repository 80 of 95 problems that got past the checks would not be stopped the next time (`docs/specs/2026-12-19-fixed-later.md`).
**Prior**: Follows the pattern of `architecture-profile/v1` (a Markdown document without `kind:`); none overturned.
**Decision**: One Markdown page per kind of problem and one `overview.md`, in `repeated-fixes/` in the ontology folder. They are found by `repeated_fixes_schema`, carry no `kind:` and so never become a map node, and are documented in `docs/contracts/repeated-fixes.md`. The agent and the person write them; Atlas only reads them. Unknown fields are kept and ignored. The owner has not yet confirmed the place: it is the working assumption.
**Dissent**: The planner's own: these pages are committed, so teammates and anyone with the repository read what kept breaking. The app's private data would avoid that, but then no agent, teammate or Git history has them, and the next look has nothing to read.
**Falsifier**: A second look on the same repository keeps fewer than 8 of the first 10 kinds in their pages (the spec's criterion 2).
**Owner**: Ontology Atlas owner
