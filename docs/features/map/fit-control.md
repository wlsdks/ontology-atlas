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
- With no concept chosen the map draws its keyboard focus outline inside the clipped canvas; with one chosen, that concept's own ring is the focus mark and nothing frames the whole map. Picking a search result hands focus to the map after the palette closes; cancellation returns to the opener. Activating a related concept transfers keyboard focus to the replacement inspector's close control. INDEX, detail and realm controls use the shared 44px touch floor.
- The old "map controls" panel (search · "Hubs only" · overlays · depth/force sliders · in-panel shortcuts help) was a dead control board — the v2 canvas engine never read those focus/overlay/force fields — and was demolished (2026-07-21). Physics (force) tuning may return later as a real, wired feature.
