[English](README.md) | [한국어](README.ko.md) | [日本語](README.ja.md) | [简体中文](README.zh.md)

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/lockup-dark@2x.png" />
    <img src="public/brand/lockup-light@2x.png" alt="Ontology Atlas" width="360" />
  </picture>
</h1>

<p align="center"><strong>"Done," says your agent. "Here's what I left out."</strong></p>

<p align="center">
  Ontology Atlas is a desktop app for work you hand to AI agents.<br />
  Type a task and Atlas starts Claude Code in a branch and folder of its own. When it stops, its own report stands above the files it changed: what it left out, what it did not check and what it decided for you.
</p>

<p align="center">
  <a href="https://ontologyatlas.com/en/download/"><strong>Download</strong></a> ·
  <a href="https://ontologyatlas.com/en/guide/">Guide</a> ·
  <a href="https://ontologyatlas.com/en/changelog/">What changed</a>
</p>

<p align="center"><a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-5e6ad2.svg" /></a> <a href="https://github.com/wlsdks/ontology-atlas/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/wlsdks/ontology-atlas?color=5e6ad2" /></a> <a href="https://mcpservers.org/servers/wlsdks/ontology-atlas"><img src="https://mcpservers.org/badge.svg" alt="Listed on mcpservers.org" height="20" /></a> <a href="https://stackmap.shipwithai.xyz/repos/wlsdks/ontology-atlas"><img src="https://img.shields.io/endpoint?url=https%3A%2F%2Fstackmap.shipwithai.xyz%2Fapi%2Fbadge%2Fontology-atlas.json" alt="On StackMap" height="20" /></a> <a href="https://glama.ai/mcp/servers/wlsdks/ontology-atlas"><img src="https://glama.ai/mcp/servers/wlsdks/ontology-atlas/badges/score.svg" alt="wlsdks/ontology-atlas MCP server on Glama" height="20" /></a></p>

![Work in Atlas, on the example code of an online shop. On the left a finished task and three that still run. In the middle the terminal of Claude Code, with the lines it changed and its tests. On the right its report: one thing left out, one not checked, and below it the two changed files](public/gateway/overview/wide-report.en.webp)

<p align="center"><sub>The example is an online shop. The report is written by the agent; Atlas asks for it and shows it, and does not check it.</sub></p>

## Quick start

1. **Install** the app from the [download page](https://ontologyatlas.com/en/download/). You need [Claude Code](https://code.claude.com/docs/en/overview), installed and signed in, and a Git repository.
2. **Open your repository.** Press **Browse** and choose it. It needs no map: if Atlas offers to create an `atlas` folder, choose **Open … as it is**.
3. **Open Work, type a task and press Start.** Atlas makes a branch and a folder beside your repository, and starts Claude Code there. The files you have open stay as they are.
4. **Read what came of it.** The agent's report starts with what it left out. The changed files are below it. A press on a file shows its changed lines.

Tasks and the chat run on macOS, Linux and Windows. On Windows neither has been tried with a real agent yet: automated tests have run them with a stand-in. See [what works where](#what-works-where).

Tools like this are often called agentic development environments (ADEs). Atlas gives tasks to Claude Code, and to GitHub Copilot, OpenCode and Antigravity, which show less: the changed files and what they report themselves, no checks and no report. Codex runs in its chat, the other agents you have installed start in a terminal inside Work, and any agent can reach the map over MCP.

## What you do with it

### Hand over several tasks, and see which one waits

![A task that waits: above its terminal stands the command it wants to run, with Allow once, Deny and a field for what it should do instead](public/gateway/overview/wide-asks.en.webp)

- **Work** gives every task its own branch and folder, and lists them with what each agent does now. One that needs you turns amber and moves to the top with the command it wants to run; you allow it once, deny it, or say what to do instead. The changed files stand under the part of your map they belong to, or their folder, and say when another task changed the same part. Terminals and a board of every worktree stand beside the tasks. [Work](docs/features/work-status.md)
- **Tickets** keeps what each agent set out to do beside what it changed, checked and left. Agents write them, and Git says where each one stands. [Tickets](docs/features/tickets.md)
- **The menu bar**, on a Mac, shows whether a Claude Code session waits for you, also with the Atlas window closed. A command a task asks to run can be answered there. Its panel also shows what the Mac spends and how much of their plans Claude Code and Codex have used. [Menu bar](docs/features/menu-bar.md)
- **Needs you** gathers what only you can decide in the open folder: stopped agents and open questions in your documents. You write the answer under the question, and your agent records it. [Needs you](docs/features/for-you.md)
- **Several projects** open together: pick a folder that holds them, and one screen shows each project and which one waits. [All projects](docs/features/all-projects.md)
- **This computer**, on a Mac, shows which session or program uses the processor, the memory and the ports, and clears merged worktrees and build cache. [This computer](docs/features/this-computer.md)
- **Atlas Hand**, on a Mac, lets an agent use the Mac apps you pick, once macOS allows it. [Atlas Hand](docs/features/atlas-hand.md)

### Check the work before you keep it

<table>
<tr>
<td width="50%"><img src="docs/assets/readme/review.webp" alt="Review: the question whether a part's description still holds, the lines of code it cites, and two answers" /><br /><b>Review</b> — after code changed, asks about one part at a time: does its description still hold? It shows the lines the document cites, before and after.</td>
<td width="50%"><img src="public/gateway/git.en.webp" alt="Git: the uncommitted files with a commit form, and the changed lines of the chosen file" /><br /><b>Git</b> — every changed line of the whole repository. Choose the files, commit, pull and push. It works without a map.</td>
</tr>
</table>

Review also has **Unverified**, the lines your documents mark as not checked, and **Merged**, what landed since you last looked. [Review](docs/features/change-briefing.md) · [Git](docs/features/git.md)

### Keep a map of what the code is for

Ask your agent to build the map once, and it writes one Markdown file for each part of the product: what the part is for, what it leaves out, which code implements it, what it depends on and what nobody knows yet. The files live in your repository, so you review them in Git like code.

![The map of this repository with one capability selected: lines run to what it depends on and what uses it, and a panel names each one](docs/assets/readme/topology-overview.png)

- **Map** — select a part to see what it depends on and what uses it. A line is a relationship somebody wrote down, not proof of what happens at run time. [Map](docs/features/map/README.md)
- **The chat** beside the map runs the Claude Code or Codex on your computer, with your own settings and sign-in. What it changed in the folder is listed with Undo. [Chat](docs/features/map/agent-panel.md)
- **Wiki** shows why each part of the code is as it is, from what the commits behind today's lines said; nobody writes it. It also turns documents you add into pages that cite them, line by line. [Wiki](docs/features/library/reasons-in-the-code.md)
- **Harness** shows what an agent reads in your repository, what stops it before it acts, and what checks its work; on macOS and Linux also which branches will collide. [Harness](docs/features/harness.md)
- **Automations** checks the map and the wiki on a schedule and says what it found. Open it in **Settings** › **Ontology folder** › **Automations**. [Automations](docs/features/automations.md)
- **Agent setup** lists the coding agents on your computer, connects them over MCP, and shows how much of each Claude account's plan is used. [Agent setup](docs/features/agents.md)
- **My constellation** shows the days you worked with agents over a year, and how far you got beyond your own first record. [My constellation](docs/features/my-constellation.md)

How is this different from a code graph, a wiki, Obsidian or `CLAUDE.md`? [Atlas compared](docs/guide/atlas-compared.md) also says when those are the better choice.

### Work inside a customer's organization (FDE)

For a forward deployed engineer, or anyone placed in a customer's organization. This kind of folder holds no code.

- **Teach the AI** — say a job in one sentence, such as writing quotes. Claude tries it on made-up cases, asks what it does not know, and you use the taught job on the same page or in another AI. [Teach the AI](docs/features/teach-ai.md)
- **Organization** — add your notes and the customer's documents, and your agent writes records that keep whether something was written, said or seen, by whom, when and in which words. You rule which account stands. [Organization](docs/features/organization.md)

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

## What works where

| | macOS (Apple Silicon) | Linux (x64) | Windows (x64, beta) |
|---|---|---|---|
| Needs | macOS 14 or later, M1 or later | glibc 2.35 or later (Ubuntu 22.04, Debian 12, Fedora) | Windows 10 or later |
| Tasks in Work, with Claude Code | Yes | Yes | Yes, but not tried with the real one yet |
| Chat with your Claude Code or Codex | Yes | Yes | Yes, but not tried with the real ones yet |
| Status in the menu bar, and waiting Claude Code sessions from outside Atlas | Yes | No | No |
| Map, Wiki, Tickets, Git, and your agent over MCP | Yes | Yes | Yes |
| Review and Map reading a connected code folder | Yes | Yes | No |
| Several Claude accounts, plan use, and rule versions | Yes | Yes | No |
| This computer, Atlas Hand | Yes | No | No |
| Signed | Signed and notarized by Apple | Checksums and an update signature | Not yet: SmartScreen may warn you, and a work PC or Smart App Control may block it |
| Updates itself | Yes | AppImage yes; `.deb` and `.rpm` show one command | No |

The [download page](https://ontologyatlas.com/en/download/) compares every part. On a Mac, Atlas adds itself to your login items; Settings › General turns that off. The AppImage also needs libfuse2 (libfuse2t64 on Ubuntu 24.04) and adds no menu entry. There is no app for an Intel Mac or Arm Linux: [run the MCP server from source](mcp/README.md#1-register-with-an-agent) to connect a coding agent. [Releases](https://github.com/wlsdks/ontology-atlas/releases) lists every file and checksum; a release marked **Pre-release** is a beta that the app never offers by itself.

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
does), an **element** (a part two or more capabilities share) or a **document**
(a written account). Its `uid` never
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

- **Atlas has no server, account or telemetry.** The map is Markdown in a folder you choose, and Atlas does not upload it.
- **Your agent talks to its own provider.** What Claude Code or Codex reads, and what you write to it, goes there, as it does in a terminal. Atlas's log does not cover it.
- **One request goes out by itself:** the app reads a public file on ontologyatlas.com to see whether a newer version exists. It carries no file, folder name or account, and Settings › About turns it off.
- **Auto-pull asks your Git remote by itself too, once you turn it on** for a repository: every ten minutes, for new commits. It is off until then.
- **Everything else waits for a press or for your agent:** downloads, Git push and pull, a model on your own API key, a connector you added. Opening Usage or the menu bar panel has Codex ask OpenAI how much of your plan is used. Calls to a model are written to `.ontology-atlas/llm-audit.jsonl`.

[Data, privacy and safety](docs/guide/trust.md) · [Security](SECURITY.md)

## Limits

- **The report is the agent's own account.** An agent that does not notice what it missed cannot report it. Read the changed lines of anything that matters.
- **An agent writes as far as your settings of it allow.** Turn on **Ask before every write** in Settings to be asked in the chat before it writes; work tickets and commands you already allowed are not asked about. Undo takes back the Markdown files it changed in the open folder and most other files it wrote there with its file tools; a file of another kind that only a command changed stays. [Agents](docs/features/agents.md)
- **A task you end leaves its folder and branch.** **Delete task** removes both: it names first what goes, and **Put back** stands for ten seconds after. On Windows you remove them yourself.
- **Git's Pull can change files anywhere in the repository,** not only in the open folder. [Git](docs/features/git.md)
- **Atlas opens folders only in the installed app.** The website opens none.

## Status

Atlas is early and changes often. We have not shown that agents answer better with the map: in our benchmark they did not, and they were slower ([the correction](docs/benchmark/README.md#current-measurement-status)). In a trial of 12 tasks the map did not help an agent find the files to change, and it cost more ([what was measured](docs/specs/2026-12-24-after-the-feature-review.md#what-was-measured)). What building a map costs, and where it failed, is in [the construction measurements](docs/benchmark/CONSTRUCTION.md).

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
repository includes [76 motions, 16 poses and their sources](assets/brand/moru/README.md),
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
