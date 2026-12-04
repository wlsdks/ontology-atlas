---
title: AppNavRail
doc_type: feature
status: current
area: design-system
routes: []
---

# AppNavRail

### `AppNavRail` (desktop, `lg:` and up — left side, on every page)
- Destinations, in the order and with the hrefs of
  `src/widgets/app-nav-rail/ui/AppNavRail.tsx` and
  `src/shared/config/destinations.ts`: Map (`/`, `/topology`, and its Documents view `/docs`) · Harness
  (`/architecture`) · Library (`/library`) · Automations (`/automations`) ·
  Projects (`/projects` or `/project/*`) ·
  Agents (`/agents`) · Changes (`/changes`) · Git (`/git`). MCP is a tab of Agents; `/mcp` redirects
  there and has no tile.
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

The rail draws only the destinations the folder earns (`destinationsForVaultShape`):
a wiki without a map shows Library, Automations, Agents and Git (the Library holds
`sources/` for any folder); an organization folder shows Map (its own graph at
`/organization-map`, under the code map's label and icon), Organization, Automations,
Agents and Git, with no Library, since its files are added on Organization; a map,
an empty folder, or no folder shows every destination except those two.
The phone tabs and the `G` keys read the same verdict.
