---
id: 96d4990a-8cd4-48ef-bf7c-3bd948374d2a
date: 2026-12-11
---
## 2026-12-11 — The first macOS window fills the visible frame; the create size becomes 1440x900

**Why**: The installed app left empty bands above and below its window on 14" and 16" MacBooks and external displays: it opened at a fixed 1512x900 and the fit only clamped down. Every existing install already saved that size, so a first-launch-only fill would never reach them.
**Prior**: Amends 2026-08-24 "The `1512×982` window default was never a window": its sanitizer and state flags stand; its falsifier (2), "if the default reads as maximized, move width to 1440", is now met.
**Decision**: On macOS, no saved state, or a saved 1512x900 (the old default, within half a point), opens the window filling the visible frame (screen minus menu bar and Dock), without native fullscreen. Other saved sizes and a maximized state restore as before; the harness never fills. The create size becomes 1440x900, so leaving zoom lands on a kept size; `check-desktop-readiness.mjs` refuses a create size equal to the unchosen one. Windows and Linux keep the clamp: a Windows outer rect includes invisible borders and would overflow by about 16px.
**Dissent**: Someone may have kept exactly 1512x900 on purpose; refilling it once was judged negligible beside every install keeping the bands.
**Falsifier**: (1) From 2026-08-24: the window opening where the user did not leave it, or a `--min-window-size` failure tracing to the state file; retreat is dropping POSITION, not the clamp. (2) A macOS log line `fit … filled=true` while a band remains above or below the window, or it overlaps the Dock.
**Owner**: not recorded
