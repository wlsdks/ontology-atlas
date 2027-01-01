---
title: AppNavRail
doc_type: feature
status: current
area: design-system
routes: []
---

# AppNavRail

### `AppNavRail` (left side, on every page)
- By default the rail is 52px wide and draws icons alone; Settings › General › Left menu keeps the names under them, at
  64px, live and after a restart (`atlas.appearance.rail-names`, `src/shared/lib/preferences/rail-names.ts`). The boot script
  plants a rail with names on `<html>` before first paint (`data-rail-names`), and `--app-nav-rail-*` follow it, so the
  frame that waits for a folder, the map's overlay and the rail itself never differ in width. Arithmetic that runs before
  layout reads `useRailWidth()`. An entry's press height (`--app-nav-rail-entry-height`)
  is 44px with icons alone and 58px with names, 54px in a window under 768px.
- With icons alone, pointing at a tile for 200 ms, or moving to it with the keyboard, shows one label beside it
  (`RailTileLabel`): one line, the name and the keys that open it. The next tile's label follows at once; leaving the tile,
  Escape or a press puts it away, and presses go through it to the page. Settings has the same label. A screen reader hears
  the tile's name as before, and what the place is for as its description.
- A count stands on the top edge of its icon, over no stroke of it, up to `99+`.
- Destinations of a codebase folder's rail, in `RAIL_ORDER` (`src/shared/config/destinations.ts`)
  with the hrefs of `src/widgets/app-nav-rail/ui/AppNavRail.tsx`: first what an agent works from,
  Map (`/`, `/topology`, its Documents view `/docs`, and Domains, `/projects` or `/project/*`,
  which its View menu opens) · Harness (`/architecture`) · Wiki (`/library`); after a gap the loop of one piece of work,
  For you (`/for-you`, the rail's one count of what waits; [`for-you.md`](../for-you.md)) ·
  Work (`/work-status`) · Tickets (`/tickets`, `g k`, [`tickets.md`](../tickets.md)) · Review (`/changes`) · Git (`/git`); after another gap Agents
  (`/agents`, agent setup only, with the count of finished installs not seen yet), Atlas Hand
  (`/atlas-hand`, [`atlas-hand.md`](../atlas-hand.md), on every rail with Agents, on macOS in a build with the hand alone:
  `useDestinationsHere`), This computer
  (`/this-computer`, `g x`, [`this-computer.md`](../this-computer.md), on macOS alone: `useDestinationsOnThisSystem`) and Automations
  while a run is going or unread; after a last gap My constellation
  (`/my-constellation`, [`my-constellation.md`](../my-constellation.md), codebase folders only). Work and Agents are two tiles
  (decision `5b83163d`, 2026-12-21). Since 2026-12-19
  (`docs/specs/2026-12-19-nav-names-ade.md`) Unknowns has no tile: it is Review's Unverified tab,
  and `/unknowns` and `g q` open it; a running Unverified check rings the Review tile. `rail` in `DESTINATIONS` names the group and `railGroupStarts` places the gaps:
  a tool group of one tile joins the next, so no tile stands alone between two gaps, but for My constellation, whose own
  gap stays after a lone Agents. Each of these
  tiles has a one-line meaning (`navRail.hints.<id>`), shown to its right on hover and keyboard focus where the
  rail draws names, and only spoken where it does not; leaving or Escape puts it away. Proposals waiting in Harness › Improve
  count on no tile. MCP is a tab of Agents; `/mcp` redirects
  there and has no tile. Automations (`/automations`, `g u`) has no tile on this rail while no run
  is going or unread: it opens by address, its `G` key, Settings › Folder › Automations and a
  run's doors, and on its page no tile is active. While a run is going or its result is unread its
  tile draws last, so its coming and going moves no other tile.
  Library's tabs are the `LibraryTab` type in
  `src/app/library-workspace/index.tsx`, described in
  [`library/workspace.md`](../library/workspace.md). The concept documents moved to the map's
  Documents view ([`map/documents-view.md`](../map/documents-view.md)), which reuses the Markdown
  reader/editor and preserves `/docs/?slug=…` links, fragments, local drafts,
  and conflict protection.
  Relation writing stays on the map, in the contextual meaning editor
  ([`meaning-editor.md`](../map/meaning-editor.md)).
- Bottom utility tier: the `settingsSlot`.
  `AppShell` supplies the app-wide settings trigger by default; a page can
  override the slot for a surface-specific control.
- Active-item detection: shared `resolveActiveNavDestination`
  (`src/shared/lib/navigation/nav-destination.ts`), so a route has one
  destination.

The rail draws only the destinations the folder earns (`railDestinationsForVaultShape`):
a wiki without a map shows Library and Map (an empty map offers a first one from the folder's documents), then after a gap Git, Agents and Automations (the Library holds
`sources/` for any folder); an organization folder shows Teach the AI, Today, Map (its own graph at
`/organization-map`, under the code map's label and icon), Flow, Organization, Measures,
Deliverables, then after a gap Git, Agents and Automations, with no Library, since its files are added on
Organization, and until its first typed document only Teach the AI, Organization, Git and Agents
(Automations also while a run is going or unread); a map, an empty folder, or no folder shows the codebase rail above.
The `G` keys and the shortcut sheet read `destinationsForVaultShape`, which keeps Automations
for a codebase folder and every screen of an organization folder; the phone tabs read it too and never held it or Work.
In the installed app with no folder open, a page that opens without one (Library, Work,
Review, Agents) keeps a rail of Library, then Work and Review, then Agents
(`FOLDER_OPTIONAL_RAIL_DESTINATIONS`).
