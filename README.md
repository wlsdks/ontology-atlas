[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>Your agent did the work. See on the map what changed and what is yours to decide.</strong></p>

<p align="center">
  Ontology Atlas is a desktop app for work you hand to AI agents.<br />
  You and your agent keep a map of your code, or of a client's teams and systems when you work inside their company, as Markdown files in a folder on your computer. Each dependency on the map can say why it is there.
</p>

<p align="center">
  <a href="https://ontologyatlas.com/en/download/"><strong>Download</strong></a> ·
  <a href="https://ontologyatlas.com/en/guide/">Guide</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![A nine-second loop of the Atlas map: the Vault validation capability is selected, the lines to what it depends on and what uses it light up, and a panel opens naming them](docs/assets/readme/map-select.gif)

## Why

Coding agents now change code faster than a team can keep a picture of it in
their heads. Atlas keeps that picture beside the code: what each part is for,
which files implement it, what depends on what, and what nobody knows yet. Your
agent reads it before a task and proposes updates after; you keep, correct or
reject each change as a Markdown diff.

- **Your agent starts with context.** Claude Code, Codex, Cursor and Antigravity read the concepts, code paths, dependencies and open questions a task touches, over MCP.
- **You own the record.** One Markdown file per concept in an `atlas/` folder, versioned and reviewed in Git® like the code.
- **You decide what is true.** Every agent edit is a Markdown diff you keep, correct or revert; in the app's own chat an agent asks as your settings of it say, and Undo takes back the Markdown files it changed in the folder and most other files it edited there.
- **It says what it does not know.** A line on the map is a declared relationship, not proof of runtime impact; missing evidence shows as unknown, never as safe.

How is this different from a code graph, a wiki, Obsidian or `CLAUDE.md`? See
[Atlas compared](docs/guide/atlas-compared.md), which also says when those are the better choice.

## Quick start

1. **Install** the app from the [download page](https://ontologyatlas.com/en/download/).
2. **Open a folder.** Atlas reads its Markdown in place, or starts an `atlas/` folder in your repository, and shows the path before it writes anything.
3. **Connect your agent.** In **Agent setup**, open the **MCP** tab, press **Connect** for your tool, restart the agent, and ask about your next task.

macOS (Apple Silicon) is signed and notarized and carries the MCP server inside the app. Linux x64 comes as a `.deb`, an `.rpm` and an AppImage, for glibc 2.35 or later (Ubuntu 22.04, Debian 12, Fedora). Windows x64 is an unsigned beta. There is no app for an Intel Mac or Arm Linux: run the [MCP server from a source checkout](mcp/README.md#1-register-with-an-agent) to connect a coding agent; it is a Rust program that the Git hooks build after each pull. [Releases](https://github.com/wlsdks/ontology-atlas/releases) list each version's files and checksums. Releases marked **Pre-release** on GitHub are betas: the Mac and Linux apps offer only stable updates, so a beta reaches only someone who installs it by hand. The Windows beta does not update itself.

## See it

Atlas has two kinds of folder: **Code**, a map of your code, and **FDE**, a map of a customer's organization. The files in the folder decide which screens you see.

### Code: a map of your code

After you commit your agent's work, the map marks each feature whose document names a file that changed since it was written.

![The Atlas map of this repository's own ontology with the Vault validation capability selected: lit lines run to what it depends on and to the MCP tool server that uses it, and a panel on the right lists the four it depends on and the one that uses it](docs/assets/readme/topology-overview.png)

**Map** — select a concept and the lines to what it depends on and what uses it light up; the panel names each one. Flat and Neural are two views of the same concepts. [Map](docs/features/map/README.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/neural.png" alt="Map, Neural view: the ontology drawn as a volume of lit clusters with one capability selected, and a panel naming what it depends on and what uses it" /><br /><b>Map · Neural</b> — the same concepts as a volume you can turn; select one to see what it depends on and what uses it.</td>
<td width="50%"><img src="public/gateway/projects.en.webp" alt="Domains: a project’s domains as blocks holding their capabilities and elements, the documents to check on the right, and what changed in the last seven days" /><br /><b>Domains</b> — what each domain of a project holds, which documents were written before their code last changed, and what changed this week.</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/library.en.webp" alt="Wiki: sources, records and pages on the left, a search box in the middle, and the latest wiki pages below it" /><br /><b>Wiki</b> — documents in, cited wiki pages out; find a passage, then check it in the source.</td>
<td width="50%"><img src="public/gateway/harness.en.webp" alt="Harness: the files an agent reads in this repository with their sizes, and one skill file open beside the list" /><br /><b>Harness</b> — what an agent reads in your repository, what stops it before it acts, and what checks its work.</td>
</tr>
<tr>
<td width="50%"><img src="public/gateway/changes.en.webp" alt="Merged: one day of merged work with its count, the concept on the map it touched, and the changes no concept records" /><br /><b>Merged</b> — what was merged in a period, which concepts on the map it touched, and the commits and files behind it.</td>
<td width="50%"><img src="public/gateway/git.en.webp" alt="Git: a commit form over the uncommitted files, three of four ticked, and the commit history on the left; the changed lines of a concept, its code and its test on the right" /><br /><b>Git</b> — source control for the whole repository: read every changed line, choose the files, commit them. A second tab reads the same history by concept.</td>
</tr>
</table>

Also in a code folder:

- **Review**’s Unverified tab gathers every open question the concept documents record; your agent settles what the code can answer, and the rest waits for you. [Unverified](docs/features/unknowns.md)
- **Agent setup** connects coding agents over MCP, and holds the app's own chat and the models you set up. [Agent setup](docs/features/agents.md)
- **Fill in the code features missing from the map** sends your agent request after request until the features found in the code are on the map, or you stop it.
- **Automations** runs checks on a schedule and shows what each run found; open it from **Settings** › **Ontology folder** › **Automations**. [Automations](docs/features/automations.md)
- **Harness** also has **Improve**, up to three proposed notes from how your Claude Code sessions went, and **Conflicts**, branches in your worktrees that will collide. Both run on macOS. [Harness](docs/features/harness.md)
- **Search by meaning** in the Wiki finds passages in other words or another language, with a model on your computer; it is off until you set it up. [Wiki](docs/features/library/workspace.md)
- **Needs you** lists what only you decide in one place: an agent stopped on a permission, a Claude Code session waiting, and open decisions; each row opens where it is decided. Press `g` then `y`. [Needs you](docs/features/for-you.md)
- **Work** is where you hand a task to Claude Code in a folder and branch of its own (on macOS and Linux), and see which agent needs you, what each one is doing and in which files, what keeps this computer busy, and what is not merged yet. Press `g` then `w`. [Work](docs/features/work-status.md)

### FDE: a map of a customer's organization

For a forward deployed engineer, or anyone placed inside a customer's organization. An organization folder holds no code. You add your notes and the documents the customer hands over; your coding agent reads them and writes records, each keeping whether it was written, said or seen, when, and the exact words. You rule which account stands. Start one with **New** › **FDE**. What your agent reads goes to that agent's provider. Agents, Automations and Git are here too. The pictures show a sample folder. [Organization](docs/features/organization.md)

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-today.webp" alt="Today: the first thing to check with its reason, the promises on a line of days, and the questions to ask" /><br /><b>Today</b> — what to check first, which promises fall due, and whom to ask what.</td>
<td width="50%"><img src="docs/assets/readme/fde-map.webp" alt="Map: units, seats, systems, decisions and promises joined by lines, with differing accounts and a late promise marked" /><br /><b>Map</b> — who decides, does and promises what, where accounts differ, and what nobody knows yet.</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-flow.webp" alt="Flow: one process drawn across the people who do it, with solid lines for what was seen and dashed lines for what is on paper" /><br /><b>Flow</b> — how a piece of work really runs, through whose hands, and whether each step was seen or is only on paper.</td>
<td width="50%"><img src="docs/assets/readme/fde-organization.webp" alt="Organization: the org chart with who decides, owns and does what, and the decisions nobody holds" /><br /><b>Organization</b> — who sits where and holds what, and a brief to prepare each meeting.</td>
</tr>
<tr>
<td width="50%"><img src="docs/assets/readme/fde-measures.webp" alt="Measures: goals with their numbers, one drawn against its target, and what keeps the comparison from being certain" /><br /><b>Measures</b> — whether each goal’s number has moved, and how far the comparison can be trusted.</td>
<td width="50%"><img src="docs/assets/readme/fde-deliverables.webp" alt="Deliverables: a findings report that sets what paper says beside what people do, with its sources" /><br /><b>Deliverables</b> — the report, weekly updates and scopes your agent drafts, each line checked against the folder.</td>
</tr>
</table>

## How it works

```text
your-repo/
├── src/
└── atlas/                 ← cloned, branched and reviewed with the code
    ├── project.md
    ├── domains/  capabilities/  elements/
    ├── sources/           documents kept exactly as they arrived
    └── wiki/              pages written from those sources, every fact cited
```

An FDE folder keeps its records under `organization/`, the originals under `sources/` and the drafts under `deliverables/`, also as plain Markdown.

A Markdown file whose frontmatter has `kind:` is one concept: a **project**, a
**domain** (a lasting responsibility), a **capability** (something the system
does) or an **element** (a part two or more capabilities share). Its `uid` never
changes, its `slug` is its current address, and its `path` names the code it
describes. This one is abridged from this repository's own map, in
[`docs/ontology/`](docs/ontology/capabilities/vault-graph-query.md):

```markdown
---
uid: 7c451ebd-9cd0-41a9-bc37-044affac786a
slug: capabilities/vault-graph-query
kind: capability
title: Vault graph query
domain: domains/meaning-layer
path: src-tauri/crates/mcp-server/src/tools/query_ontology.rs
dependencies: [capabilities/analysis-archive, elements/graph-compiler, elements/graph-engine, elements/project-meaning-receipt, elements/vault-file-store]
---

## Definition
Compiles the folder of Markdown files into one typed graph and answers
structural questions over it, so a person or agent can ask what a node touches
without opening every file.

## Excludes
- Writing anything back to the vault.

## Uncertainty
- The operation modules of the graph engine were read only at their headers.
```

The map, documents, Wiki and Git screens all read these files, and so does
your agent. These MCP tools answer the questions an agent asks most:

| Before or after a task, the agent asks | Tool |
|---|---|
| What is this part for, and what does it exclude? | `get_concepts` |
| What points at it, before I rename or delete it? | `find_backlinks` |
| How are these two concepts connected? | `query_ontology` with `path` |
| What may this change affect? | `query_ontology` with `impact` |
| Where is this mentioned? | `list_concepts({ mentions })` |
| Record what I just built or changed | `add_concepts`, `add_relations`, `patch_concept` |
| Is the folder still consistent? | `validate_vault` |

Register the server read-only and it offers only the tools that read
([MCP reference](mcp/README.md#read-only-registration-oatlas_read_only)).

Your agent reaches the folder two ways:

- **MCP:** the agent starts the Atlas MCP server, which reads and writes the folder on disk, even with the app closed. [Connect an agent](docs/guide/connect-agent.md) · [MCP reference](mcp/README.md)
- **Chat:** Claude Code and Codex also run in the app's own chat, with your settings and sign-in of that program. What changed in the folder is listed with Undo. [Agents](docs/features/agents.md)

## What stays on your computer, and what leaves

- No account, no Atlas server and no telemetry. Your map stays plain Markdown in a folder you choose: an `atlas/` folder Atlas creates inside your project once you confirm, a new folder under `~/Ontology Atlas`, or any folder you pick.
- Model calls with your API key or a local model are opt-in, and each records its destination in `.ontology-atlas/llm-audit.jsonl`.
- A connected coding agent may send your prompt and what it reads to its own provider; Atlas's log does not cover those transfers.
- To see whether a newer version exists, the app reads one public file from ontologyatlas.com. The request carries no file, folder name or account; turn it off in Settings › About.

[Trust](docs/guide/trust.md) · [Security](SECURITY.md)

## Limits

- **In the app's chat, an agent writes as far as your settings let it, and you can undo the Markdown files it changed in the folder and most other files it edited there.** Claude Code and Codex ask as your own settings of each say; an agent on an API key or a local model writes the folder's Markdown without asking. Deleting or merging concepts with Atlas's map tools always asks. Turn on **Ask before every write** in Settings to be asked for every write, except commands that your own or the project's settings of that agent allow. An agent connected over MCP writes under its own tool's permission rules. [Agents](docs/features/agents.md)
- **Atlas works only in the installed app,** which exists for Apple Silicon Macs, Linux x64 and, as a beta, Windows x64. A browser opens no folder, and the website draws no map. [Download](docs/features/download.md)
- **Merged reads public GitHub pull requests only,** after you ask, and the list may be incomplete; private pull requests are not read. [Change briefing](docs/features/change-briefing.md)
- **Git's Pull can change files anywhere in the repository,** not only in the open folder. [Git](docs/features/git.md)

## Status

Atlas is early. Our benchmark has not yet shown better answers with Atlas, and
Atlas was slower ([the correction](docs/benchmark/README.md#current-measurement-status)).
Construction trials, their failures and limits are in
[the construction measurements](docs/benchmark/CONSTRUCTION.md).

## Documentation

[What is Atlas?](docs/guide/what-is-atlas.md) · [Atlas compared](docs/guide/atlas-compared.md) · [First five minutes](docs/guide/first-five-minutes.md) · [Build the first map from your code](docs/guide/from-your-repo.md) · [Map a customer's organization (FDE)](docs/guide/organization-folder.md) · [What becomes a node?](docs/guide/what-becomes-a-node.md) · [Relations](docs/guide/relations.md) · [Specification](docs/ONTOLOGY-ATLAS-SPEC.md) · [Features](docs/FEATURES.md) · [Architecture](docs/ARCHITECTURE.md)

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md); external pull requests come from forks.
[AGENTS.md](AGENTS.md) is the contract for people and agents alike.

```bash
pnpm install
pnpm desktop:dev
pnpm checks:changed -- --run
```

`pnpm desktop:dev` runs the app and needs the Rust toolchain ([Desktop](docs/DESKTOP-MACOS.md)). `pnpm dev` serves only the website's pages in a browser; every app address there shows the page that says Atlas runs in the installed app.

Installs refuse a version published with less trust evidence than an earlier
release of the same package, and a dependency fetched from Git or a URL;
[SECURITY.md](SECURITY.md#dependency-installs) explains the install settings
and how an urgent security fix is taken.

[Development checks](docs/DEVELOPMENT-CHECKS.md) covers choosing checks,
pre-push and CI, merging, lane budgets, and every repository command.

## Moru

Moru is Atlas's pixel seal companion; the compass is the app identity. The
repository includes [73 motions, 16 poses and their sources](assets/brand/moru/README.md),
with where Moru appears in the app and every drawn motion.

<p>
<img src="assets/brand/moru/animated/gif/authored/moru-wave.gif" width="128" height="128" alt="Moru greeting" />
<img src="assets/brand/moru/animated/gif/authored/moru-source-read.gif" width="128" height="128" alt="Moru reading source" />
<img src="assets/brand/moru/animated/gif/authored/moru-laptop-code.gif" width="128" height="128" alt="Moru coding on a laptop" />
<img src="assets/brand/moru/animated/gif/authored/moru-nose-balance.gif" width="128" height="128" alt="Moru balancing a star" />
<img src="assets/brand/moru/animated/gif/authored/moru-heart-gift.gif" width="128" height="128" alt="Moru offering a heart" />
<img src="assets/brand/moru/animated/gif/authored/moru-dance.gif" width="128" height="128" alt="Moru dancing" />
<img src="assets/brand/moru/animated/gif/authored/moru-pup-peek.gif" width="128" height="128" alt="Moru playing with a pup" />
</p>

## License

[MIT](LICENSE). Third-party notices are in [NOTICE.md](NOTICE.md), and the full license texts in [public/third-party-licenses.txt](public/third-party-licenses.txt). The pixel mascot and its sources are described in [Brand](docs/design/brand.md).
