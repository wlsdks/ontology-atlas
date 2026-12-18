---
id: dd593fac-1813-4e47-b4d0-ab8e8e1236da
date: 2026-12-17
---
## 2026-12-17 — The website's sample map is removed: the website draws no map

**Why**: the owner, 2026-12-17, in Korean: "Shall we remove all the sample map code too? It is not needed; it is a playground", and "remove the sample link on the download page too, and remove it all, cleanly".
**Prior**: narrows ce69837e (2026-11-27), which kept `/sample` as the website's one map and sent visitors without an app to it; they now get the MCP server run from source alone. Narrows 1b68d199 (2026-11-19) where it applies: without a file for the visitor's computer the download page ends on the GitHub source alone, as it did on a phone. bb055948 stands: `samples/storefront` stays for the app's example, the store tour and `ui:look`.
**Decision**: `/$locale/sample`, `src/views/sample-map/`, `pnpm sample:graph` and `sample:layout`, `site-data graph` and `measure`, and `map-model`'s sample graph go, with their tests, messages and every link (gateway, download, app-only page, sitemap, `llms.txt`, guide, READMEs). The website keeps `/overview`, `/download`, `/guide` and `/changelog`.
**Dissent**: a visitor without an app, or one who wants to see Atlas before installing, has no map to move; the store tour is a still picture.
**Falsifier**: visitors ask to try or see the map before installing, or visitors without an app keep arriving while downloads stay near zero; then a read-only map returns as a decided page.
**Owner**: stark (owner, direct instruction, 2026-12-17)
