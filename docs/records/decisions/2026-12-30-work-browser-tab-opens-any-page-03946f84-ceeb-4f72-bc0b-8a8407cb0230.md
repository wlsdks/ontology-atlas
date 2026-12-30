---
id: 03946f84-ceeb-4f72-bc0b-8a8407cb0230
date: 2026-12-30
---
## 2026-12-30 — A tab in Work opens any web page, not only this computer's

**Why**: What an agent builds is looked at in a browser, and so are the documentation, the pull request and the deployed page beside it. A person leaves Atlas for each of them, and first has to find out on which port the task answers.
**Prior**: Overturns one limit of `bb8b6127` (2026-12-25): "a second view, without Tauri's bridge, opens pages of this computer only". Keeps its engine, the system's own, and that the view has no bridge. Changes its spec (`docs/specs/2026-12-25-press-the-page-and-prove-it.md`): sign-ins were to be kept per project; each tab now has a private store that goes with the tab. Press to map, the pictures and the agents' tools stay undecided by this.
**Decision**: The + menu over the terminals has Browser. Its tab opens any http or https address and offers the ports that this task or folder serves. The page is a native view made outside Tauri: no command, no custom scheme, no permission, no download, no window of its own. Closing the tab ends its process and forgets its data. Atlas writes no address down, and Settings lists the tab among what leaves the computer. On Linux and Windows the row opens the person's own browser and says so.
**Dissent**: A page from anywhere now draws inside the app that holds the person's folder, so a fault in the system's engine reaches further than before, and only the missing bridge stands between. A private store asks for a sign-in in every new tab, which a browser does not. Four other tools have a browser; this one adds nothing they lack but the ports.
**Falsifier**: The page of `scripts/walk/hostile-page.mjs` reaches any command, scheme or permission of Atlas; or people who try the tab go on opening the same pages in their own browser because they have to sign in again.
**Owner**: Stark
