---
id: 36c040da-82da-433c-b8f0-da3facf67277
date: 2026-12-22
---
## 2026-12-22 — One Escape and an open list in every map view, and after an arrow walk

**Why**: in Hex and Neural the first Escape closed only the concept's panel and left the concept chosen and the camera shifted, and choosing a concept folded the concept list away from under the pointer. On Flat, letting go after an arrow-key walk left the camera where the walk ended while a mouse selection returned. One key and one gesture meant different things by view and by device.
**Prior**: narrows the sentence "Other views keep it, and keep INDEX folding for a selection" of `decisions/2026-10-15-flat-click-selects-f4310914-5d7b-4586-b605-489c6388a921.md`, which gave no reason for the difference, and the sentence on arrow-key walks of `decisions/2026-11-13-flat-deselect-returns-untouched-view-a047a703-57e7-4c34-86f1-ad1b512625be.md`. The rest of both stands. The first also names 1024 px for the list; the build has used 1280 px, and this record keeps that number.
**Decision**: in Flat, Hex and Neural one Escape lets the chosen concept and its panel go together and returns the camera the selection moved from, unless the reader moved it since; arrow keys return the same way. Above the selection Escape still closes one layer a press. The list stays open for a selection from 1280 px wide in every view. Below that it folds in every view: at 1040x720 the list and the panel leave Hex and Neural 276 px, and two of four domains stand under a panel.
**Dissent**: a reader who walked with the arrow keys to travel is carried back on letting go, and Neural's panel no longer closes alone from the keyboard; its close button still does that.
**Falsifier**: reopen if one Escape with a concept chosen and nothing over it leaves a panel or a selection, or lands more than 4 px from an untouched earlier camera, in any view; or if at 1280x800 the map between list and panel measures under 480 px.
**Owner**: Stark
