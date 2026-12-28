---
id: 632cb111-f562-4e24-8b80-6cc082b14e10
date: 2026-12-28
---
## 2026-12-28 — Atlas Hand is a destination of its own

**Why**: the owner installed 2.18.0, looked for Atlas Hand and could not find it. Releases are built without it; but as the fourth tab of Agents it would have been easy to miss with it too, and it is not agent setup: it says what agents may do on this Mac, and is where a person goes to stop them.
**Prior**: overturns the place, not the content, of the Agents › Atlas Hand tab (`44b705f2`, `docs/specs/2026-12-25-press-the-app-you-build.md`), which no release had. Extends the setup group of `5b83163d`.
**Decision**: add the route `/$locale/atlas-hand/` and its tile after Agents, key `g s`, on every rail that has Agents. The tile, the key and the search row show only where the hand is offered (macOS, in a build with it); elsewhere the address opens Agents. The tab and `?tab=apps` go without a redirect. The app's own talk stands beside the screen. What the hand may do does not change, nor does whether a release has it.
**Dissent**: one more tile on a rail of nine, for a thing most people set once; the switch in the small window on the screen already stops it.
**Falsifier**: in a release with the hand, people who turned it on open this screen once and never again, or a tile no longer fits the smallest window.
**Owner**: the repository owner, 2026-12-28
