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
  with the hrefs of `src/widgets/app-nav-rail/ui/AppNavRail.tsx`: Map (`/`, `/topology`, and its
  Documents view `/docs`) · Changes (`/changes`) · Unknowns (`/unknowns`) · Overview (`/projects`
  or `/project/*`) · Wiki (`/library`), then after a gap (`RAIL_WORK_GROUP`) Agents (`/agents`) ·
  Harness (`/architecture`) · Git (`/git`). Each of these tiles shows a one-line meaning
  (`navRail.hints.<id>`) to its right on hover and keyboard focus; leaving or Escape puts it
  away. MCP is a tab of Agents; `/mcp` redirects
  there and has no tile. Automations (`/automations`, `g u`) and Workshop (`/work-status`, `g w`)
  have no tile on this rail: both open by address and by their `G` keys, Automations also from
  Settings › Folder › Scheduled checks and from a run's doors, and on either page no tile is active.
  So a running or unseen scheduled run puts no ring or count on a codebase folder's rail.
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
  (`src/shared/lib/navigation/nav-destination.ts`) — `BottomTabBar` uses the same semantic
  resolver, so a route has one destination even when mobile intentionally
  omits its button.

The rail draws only the destinations the folder earns (`railDestinationsForVaultShape`):
a wiki without a map shows Library, Automations, Agents and Git (the Library holds
`sources/` for any folder); an organization folder shows Today, Map (its own graph at
`/organization-map`, under the code map's label and icon), Flow, Organization, Measures,
Deliverables, Automations, Agents and Git, with no Library, since its files are added on
Organization; a map, an empty folder, or no folder shows the codebase rail above.
The `G` keys and the shortcut sheet read `destinationsForVaultShape`, which keeps Automations
and Workshop for a codebase folder; the phone tabs read it too and never held either.
In the installed app with no folder open, a page that opens without one (Library, Agents,
Changes, Workshop) keeps a rail of Changes, Library and Agents
(`FOLDER_OPTIONAL_RAIL_DESTINATIONS`).
