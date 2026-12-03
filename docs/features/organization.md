---
title: Organization
doc_type: feature
status: current
area: product
routes: [/organization]
decisions: [4a783c06]
---

# Organization

Organization is the rail destination of an organization folder: a folder that
describes how a customer's organization runs, from the engineer's notes and the
documents the customer hands over, and holds no code. Its documents live under
`organization/`, carry who said or saw each thing, when, and the exact words,
and never carry `kind:`. The plan, its later slices and their acceptance
criteria live in [the spec](../specs/2026-12-04-organization-folders.md); the
shape of a document is [the shape contract](../specs/2026-12-04-organization-shape.md)
and section 12 of the [specification](../ONTOLOGY-ATLAS-SPEC.md). This page
describes what ships today: the door.

## Which folder is which

The folder's own files decide, never a setting (`describeVaultShape`):

- Any concept document makes a folder a codebase folder. Its rail is
  unchanged, whatever else it holds, and never shows Organization.
- A folder with documents under `organization/` (the template alone is
  enough) and no concept is an organization folder. Its rail is Organization,
  Wiki, Automations, Agents and Git; below `lg` the bottom bar shows
  Organization and Wiki. In the installed app `/` opens `/organization`.
- An empty folder, or no folder, shows the codebase rail.

`g o` goes to Organization where the rail shows it.

## Starting one

First run asks what the folder will hold. The fourth choice, **An
organization**, writes `organization/_template.md` (the shape contract every
writer is handed, one English text, from `templates/organization/_template.md`)
and an empty `sources/`. It writes no concept starter, agent guide, agent
skills or MCP configuration: those describe code.

## What the page shows

- **No folder open:** the open-a-folder stage, titled with the page's lede.
- **The folder being read:** the shared wait.
- **No organization documents yet:** the lede and a stage whose one action,
  Open Sources, opens the Wiki's Sources.
- **Documents present:** the lede, how many documents the folder holds, and
  how many of each `type:`.

The page reads only the folder's documents; it calls none of the rules that
judge them.

## Kept apart from code

An organization document never carries `kind:`, so the map, the concept count
and every concept tool already skip it. The validation does not report its
missing `kind:` (the app's count and `validate_vault`), as it does not for a
wiki page.

## Not yet

The drawing of where accounts differ, the list and detail, the settle action,
the read-the-sources turn and the rules that judge each document are the
spec's next slices.
