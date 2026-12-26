---
id: ce944fa5-e0f9-49b7-b13b-e1d36d66fdce
date: 2026-12-26
---
## 2026-12-26 — The browser suite runs on Linux

**Why**: owner, 2026-12-26: the browser check must not wait for a Mac again. From 2026-12-22 to 26, 86 of 234 macOS browser jobs were cancelled without ever getting a machine; none were before. The specs run in Chromium with a stand-in for the app, so nothing in them needs a Mac. The reason for macOS was that a fault seen only with Linux fonts did not matter, because Atlas did not ship there; since 1e60c9fb it does.
**Prior**: overturns the `macos-15` half of 62a3deef and narrows 29c6a102's three macOS slots; keeps their schedule, titles, release gate and quarantine.
**Decision**: every browser job of `e2e.yml` runs on `ubuntu-24.04`, the journeys on four shards. Chromium starts there with `--font-render-hinting=none`, so letters are as wide as on a Mac. A spec presses the keys of the system it runs on (`tests/e2e/system-keys.ts`, `ControlOrMeta`) and names the browser's system where the page guesses from it. Authors go on running the mapped specs on their own computer before a merge.
**Dissent**: a red run may not repeat on a Mac; the image `mcr.microsoft.com/playwright` repeats it, but the source text program has to be built for Linux first. A fault only Chromium on a Mac shows is seen by the author or by nobody.
**Falsifier**: a browser fault on a Mac reaches a release that a macOS run would have stopped; three red runs in two weeks whose only cause is Linux; a Linux job waits more than 10 minutes for a machine.
**Owner**: Stark
