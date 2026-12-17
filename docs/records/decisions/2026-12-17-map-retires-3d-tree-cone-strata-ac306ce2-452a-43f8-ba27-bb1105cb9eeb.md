---
id: ac306ce2-452a-43f8-ba27-bb1105cb9eeb
date: 2026-12-17
---
## 2026-12-17 — The map keeps Flat, Hex and Neural; the 3D tree, Cone and Strata leave the source

**Why**: owner, 2026-12-17 (in Korean): "the tree map is probably a feature that can go" and "let's just keep improving the core map's quality"; then "Flat, Hex and Neural, these three are good to have. Things like the cone-shaped 3D and the tree are not needed, so remove them cleanly from the source with no trace at all." The 3D tree had been off the view switch since 1b909278, yet `?view=3d` and a stored choice still opened it; Neural's 3D engine still carried the Cone and Strata arrangements, which nothing on screen could reach any more.
**Prior**: narrows 2026-12-12 1b909278 (its open question, whether the removed renderers are deleted or kept behind a setting, is answered for the 3D tree: deleted; Hex is kept, working, off the switch). Overturns 2026-11-15 069e83f7 (3D becomes a tree) and the Strata and Cone parts of 2026-09-25 090e33d4; Neural keeps the cone layout's bearings only as its seed (`model/dome-view/dome-seed.ts`). Keeps 2026-11-15 a2d8e1f4 (Neural as its own view) and three.js as Neural's painter.
**Decision**: delete the 3D tree's renderer, layout (Rust `map-layout` `tree/`, wire view byte 3, retired and never given again), settings option, copy, tokens, tests and docs, and the Cone and Strata arrangements, their rings, tier names, level-of-detail sheets and hidden-dependency count. A stored 3D or Strata choice and the addresses `?view=3d` and `?view=strata` open the flat map. No change record: nothing on the view switch changes, and the only reachable difference is that those links and stored choices open Flat.
**Dissent**: someone who reached the 3D tree by an old link loses a picture of proportion that no kept view draws the same way; nothing is collected, so there is no count of such people.
**Falsifier**: the owner asks for the 3D tree or a Cone or Strata arrangement back, or a codebase question is found that only one of them answered.
**Owner**: the owner asked for the removal on 2026-12-17.
