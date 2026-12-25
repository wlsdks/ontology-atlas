---
id: bb8b6127-db6e-46df-a1e8-2869e4d602df
date: 2026-12-25
---
## 2026-12-25 — The page a person develops opens in Atlas in the system's own engine; no browser is shipped, fetched or needed

**Why**: the owner, 2026-12-25: agents need a browser inside Atlas, also for people without Chrome, on Linux and with other agents, with no licence or policy issue. The first choice, an installed Chrome or else a downloaded open-source Chromium, fell on review the same day: the project's own builds do not update themselves, and Google's testing build is not open source. The owner then took the engine Atlas already draws itself with.
**Prior**: narrows the rule of `src-tauri/src/app_shell/own_pages.rs` that the window shows the app's own pages and nothing else: that holds for Atlas's own view. Keeps `ce69837e` (Atlas opens a folder only in the installed app) and v13 of the direction (a producing agent never verifies its own work).
**Decision**: a second view, without Tauri's bridge, opens pages of this computer only, when asked for, and is gone when nobody looks. A press leads to the file and the place on the map. The pictures before and after are taken by Atlas, not by the agent. Agents reach the page only through Atlas's MCP server, after one permission per project. Building starts after a day of measuring on a Mac. Plan: `docs/specs/2026-12-25-press-the-page-and-prove-it.md`.
**Dissent**: on a Mac it draws as Safari does, while most users of the page have Chrome; and a second native view is a part Tauri still calls unstable.
**Falsifier**: scrolling, Korean typing or opening a local page fails on a Mac; the place shown first is wrong in more than 12 of 40; or a build with Chromium inside becomes stable and small enough.
**Owner**: the repository owner, 2026-12-25
