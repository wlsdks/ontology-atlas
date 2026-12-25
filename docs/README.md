---
title: Documentation Guide
doc_type: index
status: current
area: process
---

# Documentation Guide

This folder is the engineering and product record for Ontology Atlas. For the
product itself, open the map; for live behavior, trust code over prose.

This page lists folders and root authorities only. It changes when one appears
or leaves, never when a single document is added; the Library tree in the app
lists every document.

## Root authorities

These stay at the root because a frozen link, an app default, an external URL,
or a test that parses them pins their path.

| Need | Source |
|---|---|
| Product direction and shipping behavior | `PRODUCT-DIRECTION.md`, `FEATURES.md` (index of `features/`), `../README.md` |
| Product and design decisions | `PRODUCT-OWNER-OPERATING-SYSTEM.md`, `PRODUCT-DESIGN-OPERATING-SYSTEM.md`, `records/decisions/` (`pnpm decisions:find`) |
| Architecture and routes | `ARCHITECTURE.md`, then `package.json`, `vite.config.ts`, and `src/app/routes/` |
| Ontology model and quality | `ONTOLOGY-ATLAS-SPEC.md`, `ONTOLOGY-QUALITY.md`, `FOUNDATIONS.md`, `GLOSSARY.md` |
| Agent surfaces | `../mcp/README.md`, `AGENT-GRAPH-WORKFLOW.md` |
| Verification and release | `DEVELOPMENT-CHECKS.md`, `DESKTOP-MACOS.md`, `TROUBLESHOOTING.md` |
| Visual rules | `DESIGN-SYSTEM.md` |

## Folders

| Folder | Holds | Ships in the app |
|---|---|---|
| `guide/` | user guide pages shown on the public site | yes |
| `features/` | the feature inventory, one file per destination or topic | yes |
| `ideas/` | features nobody has decided yet, one file each ([how](ideas/README.md)) | no |
| `contracts/` | on-disk formats and their boundaries | yes |
| `design/` | design rules beyond `DESIGN-SYSTEM.md` | yes |
| `engineering/` | build, deploy, stack and testability | yes |
| `improvements/` | what we made faster, lighter or more reliable and how, one file each (`pnpm improvements:index` lists them) | no |
| `specs/` | dated feature design specs | yes |
| `research/` | answered questions, each source with its terms | no |
| `ontology/` | the project's dogfood ontology vault | yes |
| `records/` | decision, change, release and pilot fragments | `records/README.md` only |
| `benchmark/` | the agent benchmark protocol, tasks and rubric | no |
| `assets/readme/` | images the root README shows | no |

The vault's frontmatter is graph data; use the MCP server rather than manually
guessing graph facts. Folders that do not ship still open from an in-app link,
which resolves to their GitHub page.

## Historical material

`DECISIONS.md`, `CHANGELOG.md` and `PO-PILOT.md` are frozen history; new decisions, changes and
pilot runs are fragments under `records/` written by `pnpm record:new`
([how](records/README.md)); the PO pilot is closed and its records are frozen. Dated plans, findings,
launch drafts and prototypes are not kept in the tree; Git history recovers
them when a specific historical question requires it.

## Updating documentation

Update the authority that owns the change: public behavior in `README.md` and
`features/`; MCP and init contracts in their own READMEs; routes in
`ARCHITECTURE.md`; decisions and user-visible changes as `records/` fragments
(`pnpm record:new`); and new ontology meaning through the ontology-sync workflow.

Start a new living document with `pnpm doc:new -- --type=<kind> --area=<area>
--slug=<slug>`: it copies the kind's template from `.templates/` to the path the
kind decides. Every living document carries `title`, `doc_type`, `status` and
`area` in frontmatter, which `pnpm docs:meta` checks together with the paths
the frontmatter points at. A document's version is its Git history: the app
shows the date and revision derived at build time, and `pnpm doc:history --
<path>` lists the commits across moves. Nobody writes a version number by hand;
the one exception is a contract's `contract_version`, whose change needs a
decision record that cites the contract.

A document that moves is listed in `.moved.json`; `pnpm docs:move` moves it and
rewrites every reference, and a branch started before the move runs it again
after merging main.

For documentation work, run the relevant focused checks, then every command
recommended by `pnpm checks:changed -- --run`. Generated docs-vault output comes
only from `pnpm docs-vault:build`; never edit it directly.
