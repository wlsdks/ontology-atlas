---
title: Overview return (MapCameraGroup)
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Overview return (MapCameraGroup)

#### `MapCameraGroup` (shared overview return)
- The camera group in the map's bottom-right corner: **Fit** (`0`) fits the
  camera to the graph bounds, then **Shortcuts** (`?`) opens the shortcut sheet.
  Each segment shows its word and the key it already answers to; growth replay
  lives in Settings › Map. Trackpad pinch zoom is an additional path. Fit also
  forgets the view's kept camera, so the next launch opens that view at its
  usual framing (see "Reopening where you left" in [`canvas.md`](canvas.md)); in
  Hex, Fit returns the board to its rest. In Neural, closing a detail panel preserves selection and exposes Fit to clear
  it and return to the overview.
- **The map gives a borrowed place back** (2026-12-23) → a path, a concept set and the
  workarounds lens move the camera for their own view. When the last of them closes, or an open
  set is deleted, the map stands again where it was; where it showed the whole map it fits it
  for the room there is now. A map the person moved meanwhile, or fitted with Fit or `0`, stays.
  Under reduced motion it is there at once.
- **The concept list and the chat** → opening or folding either fits the whole map again only
  while the person has not moved it. The air beside the panels is at most 23 % of the free width,
  so the map fills a small window beside the chat as it fills a wide one.
  A map that comes with the chat open stands beside it from its first frame, before the chat itself
  is drawn; the chat's arrival moves nothing (2026-12-28).
- With no concept chosen the map draws its keyboard focus outline inside the clipped canvas; with one chosen, that concept's own ring is the focus mark and nothing frames the whole map. Picking a search result hands focus to the map after the palette closes; cancellation returns to the opener. Activating a related concept transfers keyboard focus to the replacement inspector's close control. INDEX, detail and realm controls use the shared 44px touch floor.
- The old "map controls" panel (search · "Hubs only" · overlays · depth/force sliders · in-panel shortcuts help) was a dead control board — the v2 canvas engine never read those focus/overlay/force fields — and was demolished (2026-07-21). Physics (force) tuning may return later as a real, wired feature.
