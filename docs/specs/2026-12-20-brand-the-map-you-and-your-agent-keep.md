---
title: "Brand: the map you and your AI agent keep"
doc_type: spec
status: draft
area: product
date: 2026-12-20
decisions: [4ec978df-65b5-46ff-baad-e83b2334ed8a]
---

# Brand: the map you and your AI agent keep

Status: the owner chose direction B and its Korean copy on 2026-12-20. This spec
sets the words and every surface that introduces Atlas. It changes copy,
metadata and one picture; it adds no route and no feature. Korean, Japanese and
Chinese strings cannot live in `docs/` prose (`.claude/rules/documentation.md`,
`pnpm docs:language`), so this spec names them by copy ID (`C1`...) and the
builder takes the exact text from the localized copy sheet the planner handed
over with this spec; once built, the catalogues and localized READMEs hold it.

## Person and moment

A developer who hands changes to Claude Code or Codex, often several runs at
once, reads an agent's "done" and must decide what to recheck and what is
theirs to decide (decision 1c8b10e1, the marketer's brief). Second, equal in
words but not in the first screen: a forward deployed engineer (FDE) keeping a
map of a customer's organization (4a783c06). They meet the brand in the README,
the Overview, `/download`, the GitHub page, link previews, MCP directories and
`llms.txt`, before they install anything. Nobody has been watched reading these
surfaces (1c8b10e1 Dissent); acceptance criterion 1 is that observation.

Who it is for: people who hand work to an AI agent. What Atlas should be
remembered for: **the map you and your agent keep together, where every line
says what it rests on.**

## Today

No policy brief was read: no repo-inspector was named, so the planner ran
`pnpm decisions:find` (8cdaec46, codebase ontology, brand, tagline,
positioning, local-first, footer). Binding items:

- 8cdaec46 (2026-12-14) fixes the tagline, home title and every README's first
  line as "After your coding agent says it's done: what to recheck, by feature,
  on a Markdown map in your repository." It is live at `README.md:10`,
  `messages/en/metadata.json:3,17`, `public/manifest.webmanifest:6`,
  `src/shared/lib/public-pages/site-metadata.ts:6-7`, `scripts/web/site/llms.ts:15`,
  `docs/design/brand.md:20`.
- `docs/DECISIONS.md:1958` (2026-08-25) names the category "a local-first
  codebase ontology workbench"; 4a783c06 overturned only its "no organizational
  knowledge" sentence; Product Direction v12 repeats the category
  (`docs/PRODUCT-DIRECTION.md:30-35`).
- 34be4f90 (2026-10-02) keeps "local-first" among the README's mandated facts.
- 1c8b10e1 and b34ee519 fix the Overview hero ("The agent changed 14 files. / 3
  features to check.", `messages/en/download.json:15-17`); `check-seo-surface.mjs`
  fails unless the home page's h1 carries `download.hero.titleLine1`, and
  `tests/e2e/gateway/overview-legible.spec.ts:33` pins the first view at 1440x900.
- "Local-first" is shown in `README.md:169` (and `README.ko.md:168`,
  `README.ja.md:157`, `README.zh.md:157`), `messages/{en,ko,ja,zh}/footer.json:5`,
  `src-tauri/tauri.conf.json:67-68`, `src-tauri/Cargo.toml:4`, the GitHub
  description and topic `local-first` (`gh repo view`, 2026-12-20), and the MCP
  bundle keyword at `scripts/lib/packaging/mcp-bundle.mjs:136`.
- The README lockup image carries "Understand your codebase." under the name
  (`public/brand/lockup-light@2x.png`, from `scripts/brand/build-brand-assets.mjs:6`
  and the `true` tagline flags at `scripts/brand/build-brand-raster.mjs:78-81`),
  in English on all four READMEs.
- The facts behind the label are true and already written: no backend, account
  or telemetry, plain Markdown, and a connected agent sends what it reads to its
  own provider (`docs/guide/trust.md:17-23`, `:87-93`); the app checks
  ontologyatlas.com for updates unless turned off (`docs/guide/trust.md:78-79`,
  `messages/en/download.json:121-123`). The MCP server makes no network request
  (`docs/guide/trust.md:87-88`).
- Folder kinds on the door are Code, FDE and Empty
  (`messages/en/firstRun.json:76-87`); the README still says "Codebase"
  (`README.md:52,54`).
- The guide has 14 chapters and none for FDE
  (`src/views/gateway-doc/model/guide-pages.ts:12-27`); its landing is chapter
  one, code-only (`docs/guide/what-is-atlas.md:10-14`).
- Every new `depends_on` must carry a `why`; older ones without one stay
  readable as review debt (`mcp/README.md:673`).

## Patterns that already worked

1. **A plain disclosure instead of a label.** Apple's App Store privacy labels
   (December 2020) replaced "we respect your privacy" with rows of what data
   goes where. It works because a reader can check one row. It fails when rows
   are not verified: studies found many labels inaccurate (CMU CyLab, 2022;
   Khandelwal et al., arXiv 2306.17063). Atlas borrows the rows; new is that its
   rows are already tested against the code (`tests/contract/security/outbound-inventory.contract.test.ts`).
2. **Position against what people do instead.** April Dunford's method (*Obviously
   Awesome*, 2019; assumption: not re-read this session) starts from the
   alternative, then the attribute only you have. Atlas's alternatives are reading
   the diff file by file or asking the agent to summarise itself; its attribute is
   "every line says what it rests on". It fails when chosen without customers,
   which is why criterion 1 watches three.
3. **The name-swap ("onliness") test.** Marty Neumeier, *Zag* (2006; assumption:
   not re-read): a positioning line a competitor could sign is no position. The
   brief ran it: "local-first" and "ADE" fail, "which features" and "what it
   rests on" pass. It fails when the unique word is too abstract to recall, so
   the after-run scene stays beside "map" on every first screen.

## Problem and alternatives

The first contact says three different things: "local-first" (not what Atlas is:
connected agents send what they read to their providers, and the term's source,
Kleppmann et al., Ink & Switch 2019, also means sync and collaboration Atlas
lacks), "a codebase ontology" (false since the FDE folder shipped), and an
after-run sentence that is true but code-only. One brand must cover both folder
kinds and still open on the developer's moment.

| Way | Value | Usability | Feasibility | Fit | Verdict |
|---|---|---|---|---|---|
| Status quo | none new | three stories | free | keeps a false label | lost: the owner rejected it |
| A, the after-run map (code only) | most provable | concrete | small | FDE stays an afterthought | kept as the first screen's scene, not the brand |
| **B, the map you and your agent keep** | covers Code and FDE with one trait | "map" alone is soft | small, copy and one picture | survives if FDE goes | **chosen by the owner** |
| C, where agent work happens (ADE) | matches the 2026-12-17 direction | crowded word, promises an editor | no captures yet | says nothing of FDE | long-copy proof only |

Departures, each with its evidence and falsifier:

- From the owner's idea: none in substance. The English tagline adds "on the
  map" because the Korean says it; the Code scene line says "after you commit"
  instead of the brief's "after your agent's run", because marks follow commits
  (8cdaec46 Dissent). Falsifier: a reader who takes the English tagline to promise
  less than the Korean.
- From the marketer's brief §6 ("FDE not a closing afterthought"): the Overview's
  first view gets no new line, because b34ee519 and the 1440x900 test fix its
  height, and its h1 already is the tagline in numbers. FDE becomes an equal
  sentence in the closing and in every text surface. Falsifier: in criterion 1's
  walk an FDE reader cannot tell from the Overview that Atlas serves them.

## Flow

1. When a developer opens the README, Atlas shows the compass and name, then the
   tagline (C1), then the one-liner (C2): what it is, for whom, and its trait.
2. When they read on, the two folder kinds read **Code** and **FDE**, each with
   its map (C4, C5), and the Code section opens on the scene line (C3).
3. When they ask whether their code leaves the computer, the README section
   "What stays on your computer, and what leaves" answers in four rows (C7).
4. When they open the Overview, the hero is unchanged; the page title and link
   preview carry the tagline (C1), and the closing names both kinds (C9, C10).
5. When an FDE reader opens the guide, chapter 7 "Map a customer's organization
   (FDE)" says how to start one and what leaves the computer (C12).
6. When a reader takes "no Atlas server" for "nothing leaves my computer", the
   same row says the agent sends what it reads to its own provider (C6).
7. When a code map line has no recorded reason (an older dependency), nothing
   here claims one: the trait is a promise of the format, and that line is
   review debt the map already marks (Risk 1).

## States

| State | Web | macOS app |
|---|---|---|
| First contact: Overview first view | Hero unchanged (`download.hero.*`); tab title `metadata.homeTitle` (C8); next: Download | Out of scope: the app opens on first run or the map, not the Overview |
| Overview closing | `download.closing.title` (C9), `download.closing.organization` (C10), the download buttons | Out of scope: website page |
| `/download` | `download.files.lead` opens with the category (C11); next: pick a file | Out of scope: the app offers no download of itself (AGENTS.md) |
| Link preview, search result | `metadata.siteTagline` (C1), `descriptions.home` (C2 short), `descriptions.download` | Out of scope: no link previews in the app |
| Footer | `footer.stack` (C15) | Out of scope: the app has no site footer |
| Guide landing | `gatewayNav.guideLead` (C13) over chapter one's new lead (C14) | Out of scope: the guide is a website page |
| Guide FDE chapter, en and ko | Body from `docs/guide/organization-folder.md` and its ko translation | Out of scope |
| Guide FDE chapter, ja and zh | Body from `docs-i18n/guide/{ja,zh}/organization-folder.md` | Out of scope |
| OS package listing (Linux `.deb`/`.rpm` summary) | Out of scope: not a website | `bundle.shortDescription`/`longDescription` (C16) |
| App window title on `/` | Out of scope | `metadata.homeTitle` (C8) |

## Copy

C-IDs are the brand words. English is below; ko, ja, zh are in the localized
copy sheet. **C1 and C2 in Korean are the owner's approved text, used exactly.**
Japanese and Chinese follow the register those locales use today (the polite
desu/masu form in ja, plain written Chinese in zh).

| ID | Key or place | English |
|---|---|---|
| C0 | Category line | A desktop app for work you hand to AI agents. |
| C1 | Tagline: `metadata.siteTagline`, README hero, `manifest.webmanifest`, `site-metadata.ts` fallback, `llms.txt` quote | Your agent did the work. See on the map what changed and what is yours to decide. |
| C2 | One-liner: README sub-hero, `llms.txt`, guide chapter one | Ontology Atlas is a desktop app for work you hand to AI agents. You and your agent keep a map of your code, or of a client's teams and systems when you work inside their company, as Markdown files in a folder on your computer. Each dependency on the map can say why it is there. |
| C2s | `metadata.descriptions.home` (25-160 chars; ko uses the full C2) | For work you hand to AI agents: you and your agent keep a Markdown map of your code or a client's teams and systems, and each dependency can say why it exists. |
| C3 | Code scene line, first line of README's Code section | After you commit your agent's work, the map marks the features to recheck. |
| C4 | README folder kinds | Atlas has two kinds of folder: **Code**, a map of your code, and **FDE**, a map of a customer's organization. The files in the folder decide which screens you see. |
| C5 | README headings | `### Code: a map of your code` · `### FDE: a map of a customer's organization` |
| C6 | Plain facts (replaces "local-first") | No account, no Atlas server and no telemetry. Your map stays plain Markdown in your folder. An agent you connect sends what it reads to its own provider. |
| C7 | README section heading + new fourth row | `## What stays on your computer, and what leaves` · The app asks ontologyatlas.com whether a newer version exists; turn it off in Settings › About. |
| C8 | `metadata.homeTitle` | Ontology Atlas: a desktop app for work you hand to AI agents |
| C9 | `download.closing.title` | Start with one folder: your code, or a customer's organization. |
| C10 | `download.closing.organization` | An FDE folder maps a customer's organization from your notes and their documents. Every record keeps whether it was written, said or seen, when, and the exact words. |
| C11 | `download.files.lead` (prepend) | A desktop app for work you hand to AI agents. *(then the current lead, unchanged)* |
| C12 | `gatewayNav.guidePages.organizationFolder` · `metadata.guideDescriptions.organizationFolder` | Map a customer's organization (FDE) · Map a customer's organization from your notes and their documents with your agent: who said what and when, where accounts differ, and which one you ruled. |
| C13 | `gatewayNav.guideLead` | From one folder to a map you and your agent keep. |
| C14 | `docs/guide/what-is-atlas.md:10-14` | C2, then: "A **Code** folder holds a map of what your code builds and why; Claude Code, Codex, Cursor and Antigravity read and update it over MCP (Model Context Protocol). An **FDE** folder holds a map of how a customer's organization runs, read from your notes and their documents. You see either as a map on screen." |
| C15 | `footer.stack` | Rust · React · TypeScript · Canvas 2D · MCP |
| C16 | `tauri.conf.json` short / long | Ontology Atlas: a desktop app for work you hand to AI agents · Ontology Atlas is a desktop app for work you hand to AI agents. You and your agent keep a Markdown map of your code or of a customer's organization, and every line on the map says what it rests on. There is no account and no Atlas server. The repository, CLI, and release assets remain under the ontology-atlas project name. |
| C17 | `metadata.descriptions.download` | Download Ontology Atlas, a desktop app for work you hand to AI agents. macOS (signed), Linux x64, Windows beta. Free, MIT, no account and no Atlas server. |
| C18 | `metadata.keywords` | AI agents, coding agents, Claude Code, Codex, MCP server, Markdown map, codebase ontology, knowledge graph, forward deployed engineer, ontology |

**Words.** Use: map, folder, Code, FDE, For you, "what it rests on", "your
agent's own provider". Drop from every shown or public surface: "local-first"
(and its ko, ja, zh forms), "codebase ontology workbench" as the category,
"Understand your codebase.", "vault" in public text, "nothing is uploaded"
standing alone, "impact analysis", "safe", "ADE" or "AI development
environment". "Codebase ontology" stays only as the name of what a Code folder
holds (the Code guide chapters and their descriptions keep it). Claims this
copy must not make (brief §6): better or faster agent answers
(`README.md:186-187`); runtime impact or safety (`README.md:37`); automatic
checking by an independent agent (v13 is a direction); teaching your agent
beyond Harness › Improve; an editor or a terminal.

## Surfaces

Action R = rewrite, X = removed outright, A = added. Line numbers are from
`main` at 308e969261; the builder re-checks them.

| # | Surface (file:line) | Act | Replacement | Reason |
|---|---|---|---|---|
| S1 | `README.md:10`; `README.{ko,ja,zh}.md:10` | R | C1 | 8cdaec46 superseded |
| S2 | `README.md:13-14`; `README.{ko,ja,zh}.md:13-14` | R | C2, split after its first sentence with `<br />` | umbrella, both kinds |
| S3 | `README.md:52,54,85`; `README.ko.md:52,54,85`; `README.{ja,zh}.md:47,49,80` | R | C4, C5; insert C3 as the first line under the Code heading | door says Code; row 1 moves down |
| S4 | `README.md:169` and `:171`, add a row after `:173`; `README.ko.md:168`; `README.{ja,zh}.md:157` | X label, R row, A row | heading C7; first row C6's first two sentences; rows `:172-173` stay; new row C7 | label false, facts kept (34be4f90 amended) |
| S5 | `README.md:83`, add a bullet (and the localized lists) | A | **For you** lists what only you decide in one place: an agent stopped on a permission, a Claude Code session waiting, and open decisions; each row opens where it is decided. Press `g` then `y`. `[For you](docs/features/for-you.md)` | C's pieces as long-copy proof (`docs/FEATURES.md:192`) |
| S6 | `README.md:193` (and localized) | A | add a link "Map a customer's organization (FDE)" to the new chapter | FDE equal in the docs row |
| S7 | `public/brand/lockup{,@2x,-light@2x,-dark@2x}.png` via `build-brand-assets.mjs:6`, `build-brand-raster.mjs:78-81` | X | lockups carry the compass and name only: set the four tagline flags `false`, delete `BRAND_TAGLINE` if nothing else reads it; sizes stay 1040x192 / 520x96 | "Understand your codebase." in English on every README |
| S8 | `messages/{en,ko,ja,zh}/metadata.json:3,4,6,17,18` | R | C1, C8, C18, C2s (ko: full C2), C17 | link previews, JSON-LD (`download.tsx:46`) |
| S9 | `messages/*/metadata.json` `guideDescriptions`, `messages/*/gatewayNav.json` `guidePages`, `:10` | A, R | C12; C13 | new chapter; guide lead |
| S10 | `messages/*/download.json:60,133-134` | R | C11 prepended; C9; C10 | `/download` names the category; FDE equal, not "No code?" |
| S11 | `messages/{en,ko,ja,zh}/footer.json:5` | X label | C15 | label false; adds Rust (AGENTS.md) |
| S12 | `src/shared/lib/public-pages/site-metadata.ts:6-7,17`; `public/manifest.webmanifest:6` | R | C1; keywords array from C18 plus `Ontology Atlas`, `ontology-atlas` (drop `topology`, a renderer name) | defaults every page inherits |
| S13 | `scripts/web/site/llms.ts:15,19,21`, add a bullet; `:53` | R, A | `:15` C1 + C2; `:19` C3 + "so you know what to recheck."; `:21` "Free and MIT licensed. No account, no Atlas server and no telemetry; a coding agent you connect talks to its own provider."; new bullet: "FDE folder: a map of a customer's organization from your notes and their documents; every record keeps whether it was written, said or seen, by whom, when, and the exact words, and you rule which account stands."; `:53` "...the full guide of Ontology Atlas, a desktop app for work you hand to AI agents..." | answer engines read it first |
| S14 | `mcp/package.json:4` | R | Gives your AI agent 24 tools (13 read + 11 write) to read and update the Markdown map Ontology Atlas keeps of your code: what it builds, why, and what a change affects. The server makes no network request; your agent sends what it reads to its own provider. | "nothing is uploaded" alone overstates; stays over 100 chars (`mcp-bundle.test.mjs:208`) |
| S15 | `scripts/lib/packaging/mcp-bundle.mjs:123-129,136,171`; `mcp/Dockerfile:55` | R | long: "Ontology Atlas keeps a Markdown map of what a codebase builds, why its boundaries exist, and what a change affects, inside the repository. This server lets an agent read a concept, follow backlinks, find a path between two things, see what may be affected from written dependencies only, and write changes that land as Markdown and a Git diff a person reviews. It makes no network request; the agent sends what it reads to its own provider. No account is involved."; keyword `local-first` becomes `ai-agent`; registry and Docker label: "Lets your AI agent read and update the Markdown map of your code that Ontology Atlas keeps." (91 chars) | registry and directories |
| S16 | `src-tauri/tauri.conf.json:67-68`; `src-tauri/Cargo.toml:4`; `scripts/desktop/check-desktop-readiness.mjs:1389-1394` | R | C16; Cargo: "Ontology Atlas desktop app: a Markdown map you and your AI agent keep"; the readiness check pins "work you hand to AI agents", "no account and no Atlas server" and "ontology-atlas project name" instead of the old phrases | OS package metadata; the check pins the old text |
| S17 | GitHub repository | R, X | `gh repo edit wlsdks/ontology-atlas --description "A desktop app for work you hand to AI agents. You and your agent keep a Markdown map of your code or of a customer's organization, and every line says what it rests on. macOS, Linux and Windows (beta), with an MCP server for Claude Code, Codex and Cursor. No account, no Atlas server. Open source (MIT)." --remove-topic local-first --remove-topic impact-analysis --add-topic ai-agents --add-topic linux --add-topic windows --add-topic forward-deployed-engineering` (303 chars, 17 topics) | "macOS app" and "Local-first" are wrong; impact-analysis overclaims |
| S18 | `AGENTS.md:7-8` | R | "Ontology Atlas is a desktop app for work handed to AI agents: people and agents keep one Markdown map, of a codebase (what code builds, why it is structured that way, what changes affect) or of a customer's organization (FDE)." The rest of the paragraph stays | product sentence; keep the 20,000-byte budget |
| S19 | `docs/design/brand.md:20-22` | R, X | "Category: a desktop app for work you hand to AI agents. Idea: the map you and your AI agent keep together, where every line says what it rests on. Tagline: **Your agent did the work. See on the map what changed and what is yours to decide.** Code is a map of your code; FDE a map of a customer's organization. Words and surfaces: [the brand spec](../specs/2026-12-20-brand-the-map-you-and-your-agent-keep.md)." then the compass sentence from `:22-24` | "Understand your codebase." removed |
| S20 | `docs/ontology/ontology-atlas.md:17,25` through `/ontology-sync` (`patch_concept`) | R | Definition: "Ontology Atlas is a desktop app for work handed to AI agents. For this codebase it keeps one reviewable Markdown record of what the code builds, why it has its current boundaries, and what a change would affect, shared by the people who own the system and the agents that change its code; an organization folder keeps a customer's organization apart from the code map." Excludes `:25`: "Knowledge unrelated to a codebase or a customer's organization; organization documents never join the code map (4a783c06)." | the app shows this node to visitors (`messages/en/docsVault.json:142-143`) |
| S21 | `docs/PRODUCT-DIRECTION.md:2,8`; prepend before `:10` | R, A | title "PRODUCT DIRECTION — The map you and your AI agent keep"; block "**[v14 Brand: the map you and your AI agent keep, 2026-12-20]** Atlas is a desktop app for work people hand to AI agents. The person and their agent keep one Markdown map together, of their code (a Code folder) or of a customer's organization (an FDE folder), and every line on it says what it rests on. Every first screen opens on the moment after an agent's run. 'Local-first' is no longer a public label; its facts are said plainly. 'Codebase ontology' names the Code folder; 'ADE' is internal. v14 supersedes the category of v11 and v12; v12's measure of value and v13's direction stand." v11-v13 untouched | the authority names the category |
| S22 | `docs/FEATURES.md:10` | A | new first sentence: "Ontology Atlas is a desktop app for work you hand to AI agents: you and your agent keep one Markdown map, of your code (a Code folder) or of a customer's organization (an FDE folder)." | inventory intro |
| S23 | `docs/guide/what-is-atlas.md:10-14,45-47`; `docs-i18n/guide/{ko,ja,zh}/what-is-atlas.md:3-8` | R | C14; `:45-47` rail names as shipped: Wiki, Domains, Harness, Review, Merged, Git, For you, Workshop (`messages/en/navRail.json`); add after "What you see": `## For a customer's organization (FDE)` with C10 and a link to chapter 7 | guide landing, code-only today |
| S24 | New `docs/guide/organization-folder.md`, `docs-i18n/guide/ko/organization-folder.md`; `guide-pages.ts`, entry after `from-your-repo` (`segment: 'organization-folder'`, `titleKey: 'organizationFolder'`) | A | outline below | the guide lacks FDE |

### FDE chapter outline (S24)

Headings and lead sentences in English; the ko headings and leads are in the
copy sheet. Facts: `docs/features/organization.md:24-45,64-71,448-472,496-530,
596-599`, `README.md:87,100`. ja and zh bodies, titles and
descriptions ship now.

1. `# Map a customer's organization (FDE)`: This chapter is for a forward
   deployed engineer, or anyone placed inside a customer: you and your agent
   keep a map of how the organization really runs, from your notes and the
   documents the customer hands over.
2. `## What an FDE folder holds`: No code: records under `organization/`, the
   originals under `sources/` and drafts under `deliverables/`, all plain Markdown.
3. `## Start one`: Press **New** › **FDE**, or turn a folder of notes into one
   with **Use as an organization folder**; Atlas adds only
   `organization/_template.md` and an empty `sources/`, and moves or deletes none
   of your files.
4. `## Add what you heard and read`: Type what you just heard on **Today** and
   press Enter to keep it as a note, or add files with **Add sources**; files
   are copied and the originals stay where they are.
5. `## Let your agent read the sources`: **Read the new sources** starts one
   turn of your agent over up to eight new sources; each record it writes keeps
   whether it was written, said or seen, who and when, and the exact words, and
   a quote not found in its source is refused.
6. `## Where accounts differ, you rule`: The map marks records that disagree;
   **This is how it is** keeps the answer you choose and rules the others out,
   with Undo.
7. `## The screens`: Today says what to check first; Map, Flow and Organization
   show who decides, does and promises what; Measures shows whether each goal's
   number moved; Deliverables holds what your agent drafts, each line checked
   against the folder.
8. `## What leaves your computer`: Notes and files stay in the folder; what your
   agent reads goes to that agent's own provider ([Data, privacy and safety](/guide/trust)).
9. `## When it helps, and when it does not`: It helps across weeks of interviews
   and documents where accounts conflict; for a few days of notes a plain
   document is quicker.

## Edge cases

- Lengths: every `siteTagline`, `descriptions.*` and `guideDescriptions.*` in
  four locales stays within 25-160 characters (`page-metadata.test.ts:167`); C2s
  is 151 in English, the Korean C2 111. The registry text stays at or under 100
  (91); GitHub's description under 350 (303); topics under 20 (17).
- Hangul: the Korean C1 and C2 are used exactly as approved, with no added
  spaces or particles; `korean-register` and `korean-particle-*` contracts run
  on the catalogues. The README's Korean hero wraps on GitHub's width; the
  `<br />` sits after the first sentence so no line breaks inside a word.
- Zero, one, largest: a folder with zero concepts or one is unaffected; no
  count is claimed except the MCP's 24 tools, which `docs/.generated/mcp-surface.json`
  confirms.
- A moved or renamed folder, two edits at once, offline: not affected; copy only.
  `llms.txt` and the prerendered pages carry the new words with scripts off.
- A cached link preview may show the old tagline until the platform refetches.

## Out of scope

- Frozen history: `docs/records/**`, `docs/DECISIONS.md`, `docs/CHANGELOG.md`,
  `docs/PO-PILOT.md`, `docs/experiments/**`, and earlier `docs/specs/**`, whose
  "local-first" columns and citations are dated reasoning.
- Internal engineering mentions that name the storage rule or the architecture:
  `.claude/rules/local-first.md` and every citation of it (`AGENTS.md:109`,
  `docs/engineering/agent-instructions.md:40`, code comments),
  `docs/ARCHITECTURE.md:11`, `docs/FOUNDATIONS.md:93`,
  `docs/ONTOLOGY-ATLAS-SPEC.md:73,801`, `docs/PRODUCT-DIRECTION.md` old blocks.
- Test fixtures that hold old text as input, not as a pin:
  `tests/contract/analysis/meaning-findings-parity.contract.test.ts:203`,
  `src/views/project-selector/**` description fixtures,
  `src/views/docs-vault/ui/DocsVaultPage.desktop-welcome.test.tsx:17`,
  `scripts/ci/rust-impact.test.mjs:48,85` (a recorded diff),
  `src/shared/lib/open-vault/search-parity-fixture.json`,
  `src-tauri/crates/agent-file-scan/tests/fixtures/recorded-scans.json`, and a
  third-party agent's own text in `src-tauri/src/acp-registry.json:775`.
- The Overview hero and OG cards: they already show the after-run scene
  (`public/og-image.png`, `public/og/*.png`).
- New captures of chat, For you or Workshop; an Overview first screen for FDE.
- **Renaming `.claude/rules/local-first.md`.** Recommendation: keep the name.
  It is an internal rule about where data may live, read by agents, not a
  product label; immutable records and specs cite its path (more than 40 lines
  under `docs/specs/` alone), so a rename leaves dead links in history that may
  not be edited, and the always-loaded byte budget and loader lists name it.
  Rename only if a contributor or agent is shown to read the rule's name as the
  product's positioning; then rename to a name such as data-on-disk with a
  one-line stub at the old path.

## Acceptance criteria

1. **Observed (first).** Given three developers who hand work to Claude Code or
   Codex and have not seen Atlas, when each reads the README hero (lockup, C1, C2)
   for ten seconds and then is asked whether their code leaves the computer,
   then at least two say it is for work they hand to an agent and that the map is
   Markdown they keep, and all three find the answer in "What stays on your
   computer, and what leaves" within 30 seconds, including that the agent sends
   what it reads to its provider. Checked by: walk notes in the pull request.
2. Given the built branch, when `rg -i -n 'local-first|local first|\x{B85C}\x{CEEC} \x{C6B0}\x{C120}|\x{30ED}\x{30FC}\x{30AB}\x{30EB}\x{30D5}\x{30A1}\x{30FC}\x{30B9}\x{30C8}|\x{672C}\x{5730}\x{4F18}\x{5148}' README.md README.ko.md README.ja.md README.zh.md messages/en messages/ko messages/ja messages/zh docs-i18n docs/guide docs/design/brand.md docs/ontology/ontology-atlas.md docs/FEATURES.md scripts/web src/views/download src/shared/lib/public-pages public/manifest.webmanifest mcp/package.json mcp/Dockerfile scripts/lib/packaging/mcp-bundle.mjs src-tauri/tauri.conf.json src-tauri/Cargo.toml` runs, then it prints only the example ADR title at `docs/guide/what-becomes-a-node.md:22` and `docs-i18n/guide/{ko,ja,zh}/what-becomes-a-node.md:15`; and `gh repo view wlsdks/ontology-atlas --json description,repositoryTopics` shows neither "Local-first" nor the topics `local-first` and `impact-analysis`.
3. Given the same tree, when `rg -n -F` searches for "says it's done", "Understand your codebase", "codebase ontology workbench" and "nothing is uploaded" outside the Out-of-scope paths, then it finds nothing.
4. Given the catalogues and READMEs, when `rg -F` searches for the Korean C1 and C2 from the copy sheet, then C1 is in `README.ko.md:10` and `messages/ko/metadata.json` `siteTagline`, and C2 in `README.ko.md` and `descriptions.home`, byte for byte.
5. Given the metadata, when `pnpm vitest run src/shared/lib/public-pages/page-metadata.test.ts`, `node scripts/web/check-seo-surface.mjs` (after the site build) and `tests/e2e/gateway/overview-legible.spec.ts` run, then all pass with no change to the hero or its spec.
6. Given the rebuilt lockups, when `public/brand/lockup-light@2x.png` and `lockup-dark@2x.png` are opened, then they show the compass and "Ontology Atlas" with no line under the name, and `tests/contract/brand/brand-assets-present.contract.test.ts` passes at the same sizes.
7. Given the guide, when the site is built, then `/en/guide/organization-folder/` and `/ko/guide/organization-folder/` render with the outline's headings, the sidebar lists it right after "Build the first map from your code" in four languages, ja and zh show the English-body note, and `llms.txt` and `sitemap.xml` list it; `src/views/gateway-doc/model/guide-pages.test.ts` and the guide keys contract pass.
8. Given the pins, when `node scripts/desktop/check-desktop-readiness.mjs`, `node --test scripts/packaging/mcp-bundle.test.mjs`, `node scripts/packaging/build-server-json.mjs --check`, `pnpm docs:language` and `rules-path-scope.contract.test.ts` run, then all pass with the new text.

## Risks

1. **"Every line says what it rests on" meets a line that says nothing.** Older
   `depends_on` lines may have no reason (`mcp/README.md:673`), and "what is yours
   to decide" lives in For you and Review beside the map. Action in this slice:
   before merge, run `validate_vault` on `samples/storefront` (the Overview's
   example) and `docs/ontology`, put the count of dependencies without a reason in
   the pull request, and give the storefront sample's lines their reasons if any
   lack one. The README names For you (S5) so the second half has its feature.
2. **Dropping "local-first" loses people who search for it, or makes readers think
   data now leaves.** Design choice: the plain facts sit where the label was, under
   a heading that names both directions (S4, C6, C7). Probe: decision falsifier's
   14-day DMG download window and GitHub referrers.
3. **FDE drifts or is removed.** 4a783c06's week-two test may remove the folder
   kind. Design choice: FDE is never in the tagline or the category, only one
   sentence per surface and one chapter, so removal deletes those lines and the
   brand stands. ja and zh copy may drift from en; the localized READMEs follow
   `README.md` section for section (34be4f90 Falsifier).

## Later

1. One capture of the after-run moment with chat, For you or Workshop for the
   README; next when those screens have captures (brief row 9).
2. One Korean FDE reader reads the ko chapter; next once one is available.
3. Re-check directory listings (mcpservers.org, Glama, StackMap) against S14-S15;
   next right after the release that carries them.
4. JSON-LD `operatingSystem` omits Linux (`structured-data.ts:31`); next with any
   `/download` change.
5. An Overview first screen for FDE; next after 4a783c06's week-two test passes.

## Owner question

None. The lockup loses its English tagline instead of getting a new one: the
README shows the tagline as text right under it in each language, and a line in
the picture cannot be translated. Reverse by setting the flags back to `true`
with a new `BRAND_TAGLINE`.

## Decision fragment

`pnpm record:new -- --kind=decision --date=2026-12-20 --slug=brand-map-you-and-your-agent-keep --input=<file>` with this body (8 lines, 1,841 bytes):

```markdown
## 2026-12-20 — Atlas is the map you and your AI agent keep, for work handed to agents

**Why**: the owner, 2026-12-20: "local-first" is not what Atlas is; old copy that blurs the brand goes; with the FDE folder Atlas is no longer for a codebase alone. Of three directions the owner chose B with its Korean copy as written.
**Prior**: supersedes 8cdaec46's Decision sentence (tagline, home title, README first line); the 2026-08-25 category sentence in `docs/DECISIONS.md` ("a local-first codebase ontology workbench"), whose not-a-code-index rule stands; Product Direction v11 and v12's category; `docs/design/brand.md`'s category and "Understand your codebase.". Amends 34be4f90: the README keeps the facts the local-first label stood for, without the label. Keeps 1c8b10e1 and b34ee519 (the Overview hero) and 4a783c06.
**Decision**: category "a desktop app for work you hand to AI agents"; idea "the map you and your AI agent keep together, where every line says what it rests on"; tagline "Your agent did the work. See on the map what changed and what is yours to decide." Every first screen leads with the moment after an agent's run. "Local-first" leaves every shown or public surface; its facts are said plainly. "Codebase ontology" names the Code folder only; "ADE" is never shown.
**Dissent**: "map" is soft without the scene; older dependencies may carry no reason, so "every line" can be read as stronger than it is; the FDE sentence rests on a folder kind 4a783c06 may remove; some developers search for "local-first".
**Falsifier**: of three developers new to Atlas who read the README hero for ten seconds, fewer than two say it is for work they hand to an agent and that the map is Markdown they keep; or one reads "no Atlas server" as "nothing leaves my computer"; or macOS DMG downloads in the 14 days after deploy fall more than 30% below the 14 days before.
**Owner**: Stark, 2026-12-20 ("B, with that copy").
```

## Sources

- Kleppmann, Wiggins, van Hardenberg, McGranaghan, "Local-first software", Ink & Switch, 2019: https://www.inkandswitch.com/essay/local-first/
- CMU CyLab, "Study reveals iOS privacy labels miss the mark", 2022: https://www.cylab.cmu.edu/news/2022/07/25-ios-privacy-labels-miss-mark.html
- "Honesty is the Best Policy: On the Accuracy of Apple Privacy Labels Compared to Apps' Privacy Policies", arXiv 2306.17063: https://arxiv.org/abs/2306.17063
- April Dunford, *Obviously Awesome*, 2019; Marty Neumeier, *Zag*, 2006 (not re-read this session).
- Stack Overflow, 2025 Developer Survey results: https://stackoverflow.blog/2025/07/29/developers-remain-willing-but-reluctant-to-use-ai-the-2025-developer-survey-results-are-here/

## Revisions

- 2026-12-20: first draft, after the owner chose direction B and approved its Korean one-liner and tagline.
- 2026-12-20: the FDE chapter ships ja and zh bodies now, because `tests/contract/routes/gateway-routes.contract.test.ts` requires every locale's body for each guide page; "Merged" leaves S23's rail list, since it is a Review tab, not a rail item; the rename recommendation names no file path.
- 2026-12-20: C2 and C2s reworded in all four languages on the owner's word (fix every point the walk found, now), after a proxy walk of acceptance criterion 1 (three AI readers, notes on PR #4769): all three asked what "a customer's organization" meant and what "every line says what it rests on" meant, and none could say where the map lives. C2 now names the FDE case, where the Markdown files sit, and says each connection states why it is there. The README's trust section also says where the map folder is and what the update check sends. C1 is unchanged. The observed walk with developers is still open.
- 2026-12-20: The C2 claim narrowed to dependencies after review: containment and element-use lines carry no reason, and a relation's `why` is optional, so "every connection" was untrue.
- 2026-12-21: `DocsVaultPage.desktop-welcome.test.tsx`, a fixture this spec lists, was removed in the rendered-test trim (decision e8d44581).
