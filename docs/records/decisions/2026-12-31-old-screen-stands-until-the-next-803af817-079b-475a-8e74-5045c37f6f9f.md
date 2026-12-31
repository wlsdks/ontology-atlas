---
id: 803af817-079b-475a-8e74-5045c37f6f9f
date: 2026-12-31
---
## 2026-12-31 — The old screen stands whole until the next one can be drawn

**Why**: A route change faded the page out, changed the route while the page was bare and faded the next one in, so each press showed a bare sheet; the conversation beside the page blinked with it, and a press on the map laid 180 ms of cover over the old screen before the map's work began. The owner chose the drawing in which no screen goes dark while it waits ("(가)", 2026-12-31).
**Prior**: Overturns the two halves of the live-pane crossfade in `docs/DESIGN-SYSTEM.md` (Motion, item 3), and refines 2026-09-29 map-entry-fades-before-route-change (821b3034-cc96-40c5-88b7-d0fc0193354f): the rail's mark at the press, the paint boundary and the late waiting scene stand; the cover before the route change goes. One screen at a time and no view transition picture stand.
**Decision**: The press asks for the next screen at once. The screen on show stands whole and takes no press until the next one commits; that one is drawn at 0.3 in its first frame and reaches 1 over `--motion-fast`. The conversation beside the page takes no part. To the map, the old screen stands until the map has drawn its first frame: the elements React lets go of are laid over the coming map as they stood, and fade off it.
**Dissent**: A screen that is slow to come shows nothing but the rail's mark for up to 900 ms, where the fade out answered the press in the page itself.
**Falsifier**: A frame between two screens in which the page is bare, people pressing a tile twice because nothing seemed to happen, or a route that takes over 300 ms to commit on a warm app.
**Owner**: jinan
