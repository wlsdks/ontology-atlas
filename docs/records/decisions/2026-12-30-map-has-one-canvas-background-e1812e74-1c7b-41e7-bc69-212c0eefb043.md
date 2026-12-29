---
id: e1812e74-1c7b-41e7-bc69-212c0eefb043
date: 2026-12-30
---
## 2026-12-30 — The map has one canvas background, the dot grid

**Why**: The owner asked for it: this kind of canvas background choice looks unneeded, so throw away everything but the default.
**Prior**: overturns, in the 2026-07-29 entry "Finalize the background 3-option choice", the part that kept more than one background. The dot grid stays as it was drawn.
**Decision**: Delete the proximity constellation (`web`) and depth dots (`depth`), their painters, the choice in Settings and the tokens only they read (`--canvas-bg-ink-max`, `--canvas-bg-particle-rgb`, `--map-canvas-bg-parallax`). The stored choice `ontology-atlas:canvas-background:v1` is retired and removed when Atlas opens.
**Dissent**: A person who chose one of the removed backgrounds sees the dot grid after the update.
**Falsifier**: A person asks for one of the removed backgrounds back.
**Owner**: owner.
