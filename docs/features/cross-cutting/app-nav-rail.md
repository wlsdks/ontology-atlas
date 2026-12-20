---
title: AppNavRail
doc_type: feature
status: current
area: design-system
routes: []
---

# AppNavRail

### `AppNavRail` (desktop, `lg:` and up — left side, on every page)
- Destinations of a codebase folder's rail, in `RAIL_ORDER` (`src/shared/config/destinations.ts`)
  with the hrefs of `src/widgets/app-nav-rail/ui/AppNavRail.tsx`: first what an agent works from,
  Map (`/`, `/topology`, and its Documents view `/docs`) · Harness (`/architecture`) · Domains
  (`/projects` or `/project/*`) · Wiki (`/library`); after a gap the loop of one piece of work,
  For you (`/for-you`, the rail's one count of what waits; [`for-you.md`](../for-you.md)) ·
  Agents (`/work-status`) · Review (`/changes`) · Git (`/git`); Automations after another gap
  while a run is going or unread. Agent setup (`/agents`) has no tile here: the Agents tile stands
  for it (decision "Agent setup returns to Agents", 2026-12-21). It shows as selected while
  `/agents` is open, the board's header has an Agent setup action, and the tile opens `/agents`
  instead of the board while this computer has no coding agent installed or a finished install has
  not been seen, carrying that install's count; otherwise it opens the board. Since 2026-12-19
  (`docs/specs/2026-12-19-nav-names-ade.md`) Unknowns has no tile: it is Review's Unverified tab,
  and `/unknowns` and `g q` open it; a running Unverified check rings the Review tile. `RAIL_GROUP` names the groups and `railGroupStarts` places the gaps:
  a tool group of one tile joins the next, so no tile stands alone between two gaps. Each of these
  tiles shows a one-line meaning (`navRail.hints.<id>`) to its right on hover and keyboard focus;
  leaving or Escape puts it away. With proposals waiting in Harness › Improve, the Harness tile counts
  them and names the count "N proposals waiting in Improve". MCP is a tab of Agents; `/mcp` redirects
  there and has no tile. Automations (`/automations`, `g u`) has no tile on this rail while no run
  is going or unread: it opens by address, its `G` key, Settings › Folder › Scheduled checks and a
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
  destination; the rail's `resolveActiveNavRailItem` marks the Agents tile for `/agents` on a rail
  that draws no Agent setup tile.

The rail draws only the destinations the folder earns (`railDestinationsForVaultShape`):
a wiki without a map shows Library, then after a gap Git, Agents and Automations (the Library holds
`sources/` for any folder); an organization folder shows Today, Map (its own graph at
`/organization-map`, under the code map's label and icon), Flow, Organization, Measures,
Deliverables, then after a gap Git, Agents and Automations, with no Library, since its files are added on
Organization; a map, an empty folder, or no folder shows the codebase rail above.
The `G` keys and the shortcut sheet read `destinationsForVaultShape`, which keeps Automations
for a codebase folder; the phone tabs read it too and never held it or Workshop.
In the installed app with no folder open, a page that opens without one (Library, Agent setup,
Review, Agents) keeps a rail of Library, then Agents and Review
(`FOLDER_OPTIONAL_RAIL_DESTINATIONS`); Agent setup there is reached as on the codebase rail.
