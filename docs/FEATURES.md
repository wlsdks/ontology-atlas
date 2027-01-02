---
title: FEATURES — ontology-atlas
doc_type: index
status: current
area: product
---

# FEATURES — ontology-atlas

Ontology Atlas is a desktop app for work you hand to AI agents: you and your
agent keep one Markdown map, of your code (a Code folder) or of a customer's
organization (an FDE folder).

This page is the index of what a person can use in Ontology Atlas. It is for
anyone looking for the file that describes a surface or a destination: each
row names its route and links the feature file that owns its behaviour. Routes
are owned by [`ARCHITECTURE.md`](ARCHITECTURE.md), the product thesis by
[`PRODUCT-DIRECTION.md`](PRODUCT-DIRECTION.md#the-atlas-product-thesis), and
command and tool contracts by their READMEs. When a feature file and the code
disagree, the code wins; a feature file's history is its Git log
(`pnpm doc:history -- <path>`).

The compass identifies Atlas in app/browser icons and gateway chrome. Moru, the gray-and-indigo pixel seal, accompanies existing welcome, pending and verified-work states; see [Brand](design/brand.md).

Compact MCP task handoffs carry whole uncertainty statements, per-document
omissions and project-inclusive full-body recovery; see [MCP server](features/mcp-server.md).
Exact navigation, scope boundaries and runner manifests exclude literal
Markdown examples, HTML blocks/comments and blockquotes from their authored evidence.
Capability selection applies the same authored-block boundary to ownership and
exclusions, preserving genuine legacy fields and refusing unsupported claims.

Initial repository analysis distinguishes authored Markdown from literal examples.
Document excerpts report omitted prose with an exact, hash-bound source read;
truncated evidence requires review and does not authorize meaning writes.

Folder entry uses native-resolution Moru in a bounded space; the Overview draws no Moru.
Folder selection offers a small folder; opening yields to the existing waiting view.
A busy chooser that stays mounted uses quiet stationary poses.
The download invitation has its own welcome. Short hops move only while airborne and finish landing before a pointer/keyboard hold.
Petting Moru plays one finite response after an airborne hop lands. Folder entry
offers 14 reactions, adding nose-star balancing, pup peekaboo and a heart gift;
the download welcome offers 18, including a sparkle sneeze, fish trick, silent
singing and bubble chasing. The four new encounters and redrawn flipper groove
have 32 timed poses. The gentle first pet stays; the second reveals a playful
encounter. A pup also peeks out once per longer idle cycle. A wordless pixel bubble shows a
heart, note or sparkle on touch and a note on occasional return hops. Waiting
uses gentle reactions without bubbles; prop-led encounters keep the extra bubble
out of their headroom. Repeated presses do not queue more reactions. Ambient play combines three
phrases with varied quiet rests; petting avoids the two most recent gestures
while visiting every context-allowed response before refilling its choices. Pause/resume lives in Moru’s context menu (right-click or Shift+F10), with no persistent playback button beside the character.
Pointer/keyboard interaction and hidden/offscreen state suspend ambient motion;
reduced motion answers a pet with a still expression. Large pending fallbacks use
native 128px art. Work and completion poses still require their existing evidence.

Agent setup names the connected vault in its post-change sync guidance, including
when the vault and codebase are separate folders.

MCP meaning checks distinguish a parseable project document changed since
finalization from malformed input. Source and inventory prerequisites remain in
force; the recovery asks for review and explicit finalization without accepting
incomplete answers.

The full Flat map is a force graph lit by attention: each domain is a soft pool
of light around a disc with a large horizontal name and a caption that
counts the domains it depends on and is used by, its capabilities are smaller
discs sized by their element count, and elements are dots beside their
capability. At rest up to eight dependency lines between domains taper wide at
the depending domain, the key gives the total, and the corner counts the whole
map's dependencies. Pointing at a concept lights its reach and sinks the rest;
selecting one lights what depends on it hop by hop, fading with distance.
The view picker offers Flat, Hex and Neural, each with the question it answers.
Hex is the trust board: every code feature is one equal tile, grey where its
description still matches its code, amber where the code changed after it,
hatched where nothing was compared; the legend counts the three, and the five
changed features most depended on are numbered to check first.
Names are admitted per zoom step without overlap and stay inside the free map;
a selected concept and the concept an agent is working on are always named.
The map rests on one neutral ink, and the domain a pointer or selection sits in
takes the project's. Within a session an unchanged domain keeps its place. Stale evidence
carries an amber pip, unknown evidence a dashed hollow disc. Focused areas
keep the domain branch grammar, omit a forced-open root collapse control, and
offer a labelled Full map return that restores the selected root. Concepts
navigation separates selection from tree disclosure. Below 1280 px, selecting a
concept temporarily folds the index to leave room for its map and inspector;
closing the inspector restores the preference, and explicit reopening still works.
Project inspectors show one
source status and remedy, with dated measurement details under Check record; these
presentation changes do not accept meaning or update source receipts.
Inspector headings name recorded membership roles, such as Implementation elements
or Belongs to domain. Directed groups say Depends on only when their complete
relation types support that reading; mixed types remain neutrally labelled.
Saved analysis history separates list failures from selected-artifact failures,
ignores stale reads, and presents a localized remedy with optional technical details.
The full project editor confirms leaving unsaved changes inside the app, so Cancel and Back work in the macOS WebView.

Primary navigation, the G M shortcut, the Map row of search and a document's way
back open the map as it was left when another screen was visited: the selection,
expanded parents, realm, path, recent window, and the lens with the place chosen in
it (`useMapAddress`). From the map itself the same press shows the whole map. The
Concepts search also survives panel and route remounts. Both stay in memory for the same opened folder handle; a different
folder starts a separate reading context. Quitting the app and starting it again
reopens each folder's map where it was left: the selection, expanded parents,
realm, lens, mode and path on the address, and the camera of the view drawn (flat,
Hex or Neural), from the first frame, with no press. It applies once per folder
per run, only while the address is bare; a link, a query or a press made while
the folder opens wins, and the example is never kept. A kept concept the folder
no longer holds is dropped quietly, and a camera that shows nothing fits the
map. Fit returns to the whole map, and the next launch opens there too. Explicit
concept links still open their own target.

Ordinary unsent text in the folder's conversation is kept on this computer until
it is sent or cleared, and stands in its box after a quit. Prepared evidence requests remain within their originating review
context; no request is sent by restoring a draft.

Map entry also completes for empty folders and concepts without relationships,
revealing their start actions without waiting for a canvas that is not mounted.
Before its first concept the Map draws the folder's own folders round the project's
name and offers one press that has an agent build the map; while it reads, the folder
it is in is the bright one.

Step-by-step popup tours and replay entries are retired. Folder opening guidance,
contextual explanations, keyboard help and the Guide documentation remain.
Closing a concept's full reading view returns to its selected map concept and inspector.

## Surfaces

| Surface | Entry | Reference |
|---|---|---|
| Desktop app (macOS; Linux x64; Windows x64 beta) | Installed local workbench over a folder on disk | [`DESKTOP-MACOS.md`](DESKTOP-MACOS.md), [Download](features/download.md) |
| MCP | JSON-RPC server an agent registers against a vault | [`mcp/README.md`](../mcp/README.md); the tool list is the server's `tools/list` answer; optional first-construction discovery exposes 16 existing tools, with full discovery as the default; exact `sourceOnly` continuations reuse bounded evidence without rescanning |
| Website | Static export; `/` is the gateway until a vault is loaded | [Gateway](features/gateway.md) |

Project source-path repair opens the exact affected concept and its recorded
relative path. Missing, stale or out-of-project targets require remeasurement;
copied handoffs keep that target without disclosing the private source root.

The map's agent dock is the conversation alone: it has no review request,
review results or review marks on the map.
A concept's definition, connections and recorded reasons are read in its
panel and full detail, not in the dock. Selecting a relation while the dock is
open shows its card beside the dock.
The agent's own reads leave the selection and the review target as they are
(`docs/features/map/agent-panel.md`).
Escape also dismisses a review during its opening transition, preserving the
map selection and path beneath it; nested search and document surfaces close first.
Analysis requests use the interface language for explanatory prose and findings,
while keeping identifiers, structured fields and exact quotations unchanged.
During meaning and relation inspection the Flat graph stays under the lens as
quiet context; a concept outside the lens draws no disc and answers no pointer,
and relation captions still describe the recorded edges.

The optional companion game and related personal-record screens are retired.
Existing local saves remain untouched; no replacement viewer or export is provided.

Codex's locally configured permission profiles are excluded from the in-app mode picker because their effective approval behavior is not disclosed. Read-only startup stays required; an unsolicited move into a profile is reported as unverified, without claiming the runtime was stopped.

Direct model conversations reject malformed response structures with a bounded
`invalid-provider-response` diagnostic. No tool call from that response executes;
the existing retry flow remains available for cloud and local endpoints. The local conversation stops evidence reads after a strictly verified empty census and explains its limit.

In the desktop app, the API-key (and local-model) conversation uses the bundled MCP server's construction tools plus `get_constellation`, as Claude Code and Codex do; Markdown writes inside the vault apply at once with undo, others wait on a card showing the server's preview or the exact arguments, and every tool reply sent to the provider is recorded in the sent log.

Approved model proposals retain their confirmed saved-file prefix after a write failure, attempt a folder reload, and report reload errors separately. Local Compile failure messages expose that prefix; no automatic rollback is claimed.

Flow history checks current document digests for the latest five matching answers
on its bounded archive page. Unreadable evidence stays unknown, and an obsolete
refresh cannot replace a newer result. The original answers remain dated records.
Flow's exact request remains readable by keyboard, with a named scroll region
and a focus indicator separate from its overflow fade.
The [external reference permission review](design/external-reference-permissions.md)
records the original terms for twelve design resources and the techniques
selected for Atlas's existing design system.

The map finds, for a selected concept or concept set, the sentences whose code
changed after them, and offers three answers: Edit, Still right, or one question
to the guarded agent, which answers in the panel while the chat stays closed.
Opening the map never starts paid analysis. Counts, source freshness, a saved
answer and meaning acceptance are distinct; there is no global completeness
score. See the [map workflow](features/map/README.md#find-what-the-ontology-misses).

The Flat graph refits into the free map when the conversation panel reduces
the available area.

The map's maintenance list offers actions only where the destination can show the
named items; it no longer advertises dusty concepts through the retired global
Analysis repair catalog.

In the installed app, the map's Workarounds lens counts code in the folder's
Git repository that puts a problem off instead of fixing its cause (timers that
only refocus or set state, swallowed errors, lint rules turned off), ranks the
five places with the most, shows 12 weeks of history with a replay, and starts
a fix in a worktree on a new branch: a coding agent fixes the cause there, a
second conversation runs the fix's new check on the old code and the new, and
the count drops only once the fix is merged. Counting sends nothing. See the
[map workflow](features/map/README.md#workarounds).

The map's bottom corner reports one quiet scope count from graph membership.
The generic legend, zoom invitation and sample click hint are removed. The optional frame meter remains available in settings.

## Destinations

The desktop rail's order and hrefs come from
`src/widgets/app-nav-rail/ui/AppNavRail.tsx` and
`src/shared/config/destinations.ts`; the rail itself is described in
[`app-nav-rail.md`](features/cross-cutting/app-nav-rail.md).

| Destination | Route | Feature file |
|---|---|---|
| Map | `/` (with a loaded vault), `/topology`, and its Documents view `/docs` | [`features/map/`](features/map/README.md), [Documents view](features/map/documents-view.md), [first run](features/first-run.md), [gateway](features/gateway.md) |
| Map search (`⌘K`) narrowed by filter pills (Domain, Kind, Review, Created by, Changed, Relations; Project with two or more projects): every value counted before it applies, typed value words offered as a first row, "{shown} of {total}" with Clear filters and Open in Review | `/` (map) | [`search-palettes.md`](features/cross-cutting/search-palettes.md) |
| Harness: what an agent meets in a connected repository, in tabs: Start here (the problem to look at first, and this repository's answer to each of six), Improve (proposals to keep, app only), Context (what each agent reads and what it costs), Guardrails (what stops, asks, or skips asking before an action; in the app, which Claude Code settings let a session skip asking and which file sets each), Checks (what checks the work after) and, with two or more worktrees, Conflicts (branches that will collide, app only) and, once `docs/experiments/` declares a record, Experiments (what earlier tests of the agents found, app only) and, once the rules were saved, Rule versions (which saved rules each model reads, app only) | `/architecture` | [`harness.md`](features/harness.md) |
| Wiki (formerly Library; sources are a place inside it) | `/library` | [Why the code is as it is](features/library/reasons-in-the-code.md) — for each part of a codebase, the reasons its commits gave, for as long as their lines stand. [Pages and sources](features/library/workspace.md) — source import feedback, an Obsidian vault's notes copied in as sources and brought again to update (app), local Wiki questions (by words, and by meaning in the app once set up), cited reports, document export, and optional Jev advice |
| Needs you (formerly For you, Your turn, then Needs input): what only the person decides, in one list from every agent and screen (an agent stopped on a permission, a Claude Code session waiting, a concept kept for a decision, a document's question); each stands in one column, the question and its answer over the document it is in, and is answered there with one undo; with nothing waiting it shows what was settled lately; its tile carries the rail's one count (installed app, code folders) | `/for-you` | [`for-you.md`](features/for-you.md) |
| Review › Unverified: what the folder's concept documents mark as not verified, in three figures (Not checked yet, Needs a run, For you); the person's coding agent checks a batch against the code, a question is answered once, and the questions copy out as a checklist (installed app); a For you question opens it at its line (`&line=`); the retired `/unknowns` and `g q` open it | `/changes?view=unverified` | [`unknowns.md`](features/unknowns.md) |
| Teach the AI: in an organization folder, a person says a job in a sentence, answers what the AI does not know, and has the job done by the same page; the first page of a folder with no typed document (installed app) | `/teach` | [`teach-ai.md`](features/teach-ai.md) |
| Today: the first screen of an organization folder each morning: what might break with the first risk large and the answers it rests on, the open promises on a line of days, what arrived in the last seven days, whom to ask what, drafts waiting and sources not yet read, one field that keeps a sentence just heard as a note, and recording how an open promise ended, with Undo; a calm day is one sentence and the next five days (installed app) | `/today` | [`organization.md`](features/organization.md#today) |
| Organization map: every document of an organization folder as a node shaped by its family and sized by its lines, and every relation between two as a quiet line that shows what it rests on when lit, with where accounts differ, what is past due and what nobody knows yet; moved by hand like the code map, a press opens a compact panel (installed app) | `/organization-map` | [`organization.md`](features/organization.md#map) |
| Flow: one process of an organization folder drawn left to right, a row for each seat or unit that does a step, each arrow in the stroke of what it rests on, a decision as a gate on the way out of a step with its thresholds and who decides, how long a step takes by each account, and the systems it uses; the key holds one account in front, a step opens a compact panel, and a work without steps can ask the person's coding agent to find its flow in the sources (installed app) | `/flow` | [`organization.md`](features/organization.md#flow-the-tab) |
| Organization: how a customer's organization runs, in an organization folder of its own: one drawing of where written, said and seen accounts disagree, what was only passed on, what nobody knows yet and which promise is late; the person rules which account is how it is, and their coding agent reads the new sources under a write judge (installed app) | `/organization` | [`organization.md`](features/organization.md) |
| Measures: for each goal of an organization folder, whether its number has moved and how far the comparison can be trusted; each measure's values as a run chart against its target line, each value marked by how it is known, with the verdict and the cautions under it (installed app) | `/measures` | [`organization.md`](features/organization.md#measures-the-screen) |
| Deliverables: what the engineer sends from an organization folder (a scope, a note to the product team, a weekly update), drafted by their coding agent with each line citing the place in the folder it rests on; every line is marked with what it rests on (paper, said, seen, unsettled, gone, not known yet, unsupported), a number not in the folder or a speaker's words is flagged, and the copy of a customer document is held while a line carries a speaker's words; the computed report is its first row (installed app) | `/deliverables` | [`deliverables.md`](features/deliverables.md) |
| Automations | `/automations` | [`automations.md`](features/automations.md) |
| All projects: the projects chosen in one folder side by side as small maps, who waits first | `/all-projects` | [`all-projects.md`](features/all-projects.md) |
| Domains: the selected project by domain, a block per domain sized by its concepts (the project list when there are several) | `/projects`, `/project/*` | [`projects.md`](features/projects.md) |
| Agent setup | `/agents` (tabs: `src/views/agents/lib/agents-tab-state.ts`) | [`agents.md`](features/agents.md) |
| Atlas Hand: which apps of this Mac an agent may use from behind, the one macOS permission, and Off for all of it (macOS) | `/atlas-hand` | [`atlas-hand.md`](features/atlas-hand.md) |
| My constellation: the days one person worked with agents over a year, and up to six abilities, each its first record beside its best (codebase folders) | `/my-constellation` | [`my-constellation.md`](features/my-constellation.md) |
| Git: plain source control for the whole repository around the open folder, in a sidebar of branches, stashes and tags, a list and a page. Changes commits the ticked files and discards with a way back, History reads past commits, Agent changes takes back what an agent changed by ticket, task or agent, and Ontology reads the same history by concept and document, with one document restored at a time; Fetch, Pull and Push stand over all (installed app) | `/git` | [`git.md`](features/git.md) |
| Review, in the rail's work loop between Work and Git, in three tabs: first To review, a list of what waits beside the chosen concept's document, which asks in it whether the description still holds (changed after review, code changed after its document), with the lines it cites as they were beside what they are now, Still right, and No longer right, which takes what is right and has the agent correct the document with one undo, and which the map's recheck line counts and opens; then Unverified (below); then, under Merged, a digest of what was merged since the person last looked (count, worth a look, concepts, groups by title label), or by date or by release (local tags, Unreleased first, the concepts whose files changed), and the last work that changed code (its files cited on the map, those not cited, and their changed lines in place); PRs, commits and files in Originals | `/changes` | [`change-briefing.md`](features/change-briefing.md) |
| Work (Work status, formerly Monitor, Running, Workshop and Agents). It opens on one sentence: say what should happen in the project, pick the account, the branch and the place on the map, and see whether another task changes that place now. The person's shell in the project's own folder stands at the foot and grows to the page, with tabs and **+** for more terminals, the installed agents and the project's commands. Start hands the task to Claude Code: Atlas makes a folder and a branch for it and starts Claude Code there in a terminal; after Atlas quits the task stays listed, and Continue opens Claude Code again in its folder. One list stays on the left whatever is open beside it: the tasks, every agent the person started in another terminal with the command it runs. A bar at the foot of every screen of the app says how much of each Claude plan is used and, on macOS, how busy this computer is. It opens the worktree board (every worktree at once by who needs the person first, two agents on one file marked, how far each has come and the answer in place; and on one press the merged worktrees and branches removed with Put back) and, over any screen, the panel of this computer (what holds cores, memory, the disk and ports, with a clear of Cargo build output, on a press or by itself under an amount of free space the person picks, and a stop for a server a session started); the panel leads to This computer. An agent of another terminal opens to what it does now, its last steps and the files it left not committed. Beside the open task's agent stand its subagents, who works on what and for how long, and a press reads one's steps in the middle. A waiting row opens its question beside the list (Allow once and Deny for an Atlas conversation, where to answer for an agent started elsewhere) (installed app) | `/work-status` | [`work-status.md`](features/work-status.md) |
| This computer: how full its cores, memory and disk are now, as bars, who uses them, and on one time axis its last 15 minutes with what each session built, tested and committed; which program has a port, by number or name, with a stop for a server of this project; and what can go from the disk, merged worktrees and build cache in one press (installed app, macOS) | `/this-computer` | [`this-computer.md`](features/this-computer.md) |
| Tickets: what each agent set out to do in this repository, beside what it changed, checked and left. Agents write them, a person may write one in a sentence, and Git says where each stands; also the branches no ticket names, and what keeps being left (installed app) | `/tickets` | [`tickets.md`](features/tickets.md) |
| Menu bar (Mac) and taskbar (Windows): a compass that says whether a Claude Code session waits for you, and a panel under it with a row for each one that does and what this Mac spends: CPU, memory, disk, heat and ports, and how much of their plans Claude Code and Codex have used; Moru comes out on the screen for a session that waits a while, failed or ended long work, and for a Mac that runs short, a merge that stands still, a plan near its end and a schedule that ended; at most once a day, after long work, he and his friends put on a show; Atlas stays there once its window is closed and opens there at login. On Windows Moru himself stands beside the clock, comes out over the taskbar for a started task, and keeps Atlas running once its window is closed | the menu bar; the taskbar on Windows | [`menu-bar.md`](features/menu-bar.md) |
| Website home: one window of the app that a visitor plays by hand through six steps, six chapters whose scenes play once in view, the rest of the app by name, and the visitor's own file | `/overview` | [`download.md`](features/download.md) |
| Download: a drawn scene that plays once, a task ending in the app's window, five parts of the app at work, one release's files per platform, each file's full SHA-256 and build record, and the commands to check it | `/download` | [`download.md`](features/download.md) |
| Guide | `/guide`, `/guide/[segment]` | [`guide-and-changelog.md`](features/guide-and-changelog.md) |
| Changelog | `/changelog` | [`guide-and-changelog.md`](features/guide-and-changelog.md) |
| Redirects | `/ontology`, `/ontology/edit`, `/ontology/studio`, `/ontology/insights`, `/mcp` | [`compatibility-redirects.md`](features/compatibility-redirects.md) |

Planning folded into the Wiki on 2026-12-03: plans and design images are wiki sources, added with Add files (from any folder on this computer, copied into `sources/`) or brought in by the service import. `/planning` has no screen any more; a vault's existing `planning/` folder stays on disk and is never moved.

Frontmatter readers preserve quoted mapping keys and nested quoted strings.
Local field edits retain unrelated source; MCP rewrites refuse malformed data
loss and allow explicit whole-field repair when ownership is unambiguous.
In the desktop Git screen, sending already recorded commits never creates a
commit from later file changes; a stale folder or branch is re-read for review.
Pull may change files anywhere in the repository, including outside the selected folder.

## The app and the website

Decided in `docs/DECISIONS.md` (2026-11-27); the enforceable version is
`.claude/rules/surfaces.md`. Atlas opens a folder only in the installed app. The
website introduces it: the gateway, the guide and the changelog; it draws no map
of its own. No page of the website opens, reads or remembers a folder, and every app address opened in a plain browser shows one page
saying Atlas runs in the installed app. The app loads the same static export in a
WebView, so this table lists what the app does, not a parity backlog.

| Capability | Desktop app (macOS · Linux x64 · Windows x64 beta) | Detail |
|---|---|---|
| Open your own markdown folder | ✅ absolute path | up to 100,000 tracked entries, with truncation reported beyond the entry or depth limit |
| Read / edit / create nodes in that folder | ✅ | same parser, same schema, same files |
| Remember the folder between visits | ✅ | the app's IndexedDB holds a convenience record with the folder's absolute path; it is a cache, not the source of truth |
| Resume a single folder on launch | ✅ opens it directly | the recorded absolute path opens without a permission gesture |
| Choose between known folders on launch | ✅ | two or more known folders open a centered, content-sized chooser with Open folder and Create new beside the list heading; the list grows with its contents and scrolls internally only when space runs out; names wrap and paths keep their full value on hover; a folder the system refused to open keeps its row with recovery/removal actions, while folders that no longer exist fold into one quiet line at the end of the list, reviewed in a dialog (in place in the rail switcher) that lists each path and forgets one or all of them only when pressed; constrained height or larger text folds optional guidance into an accessible help dialog so the list stays usable; one folder resumes directly |
| See which folder is open, and leave it | ✅ | the folder's name sits at the top of the rail on every destination and opens the switcher; each row carries the folder's contents, its last opening, and whether it opens now |
| Map entry feedback | ✅ | sidebar and G M map entry mark Map in the rail at once and fade the page to the map's canvas before navigating; the preparation scene appears only when preparation outlasts that fade, the first canvas draw releases the cover, and another destination or the return action can cancel the pending entry |
| Find what the ontology misses | macOS local evidence reader; Windows stays unmeasured | for a concept or a concept set: the sentence whose code changed after it beside the changed lines, and relations no document names; Edit, Still right (with Undo) or Ask an agent answers each; reads the connected code folder on a press, never says that a document is wrong, and needs no agent or service |
| Work offline | ✅ | the folder, the map and MCP need no network; the website has no offline copy |
| Map the rest of the code with one press | ✅ | a row above the map conversation's composer states how many abilities found in the code are on the map and the requests and minutes it expects; Start sends request after request, each in a fresh agent session, and reads progress from the project note's `Not mapped yet` line; it never answers a permission card; the person's own settings of that program say which writes ask, and with Ask before every write on each one does; any Stop, no progress, 100 requests, a usage limit, a folder switch or the person's own message ends it; the work card and the map tile's ring follow it on other screens; one transcript line per request and one History row per run ([spec](specs/2026-11-23-one-press-maps-the-rest.md)) |
| Improve what your agent reads (Harness › Improve) | macOS; Windows does not check | once a repository is connected and its one-line notice has shown, checks Claude Code's memory and that repository's sessions in the background about once a day while the Mac is not busy, keeping numbers only on this computer and sending nothing; proposes at most three habit notes, the rail's Harness item and the Improve tab counting them; Keep writes one note and one index line, Undo puts both back; kept changes are judged once against the sessions before them under Since you started; Settings › Privacy · data sets how long numbers stay, deletes them and turns the check off ([Harness](features/harness.md)) |
| See which branches will collide (Harness › Conflicts) | macOS and Linux | with two or more worktrees of the connected repository, tries the merge of every two branches and of each with the base branch, lists only those that stop with both sides' lines and commit subjects, and copies a note for either branch's agent session on a press; fetches nothing and changes no branch, worktree or file ([Harness](features/harness.md)) |
| Try new rules on one task and go back (Harness › Rule versions) | macOS and Linux, Claude Code tasks | saves what `CLAUDE.md` and `.claude/rules/` say as v1, v2 and so on, starts a new worktree on a model and a version picked for it, keeps a usual version for each model, and puts a model back on the one before in one press; permissions, hooks and settings stay the folder's; the versions stay in Atlas and no rule file of the repository changes ([Harness](features/harness.md)) |
| Search by meaning in the Wiki question desk | ✅ off until set up per folder | finds passages in other words or another language beside word matches, each row labelled Same words, Similar meaning or both; setup downloads bge-m3 (BAAI, MIT) once from huggingface.co, or uses an Ollama embedding model already on this computer; nothing from the folder is sent; the prepared passages sit beside the search index in the OS cache folder; a **Model** chip on the desk line opens one dialog that switches between the built-in model and Ollama models, shows where the model is kept and deletes it in one press; Settings › Privacy · data also deletes the model and the prepared passages ([workspace](features/library/workspace.md)) |
| Git history and snapshots | ✅ | Rust runs Git on your machine; no page runs a program |
| Sent-log count and five recent records | macOS bounded native pulls; other native platforms keep existing reads | changed, failed or expired reads offer Retry without publishing zero or stale rows; original history is preserved |
| API keys / in-app **agent** chat | ✅ native credential store | keys in browser storage leak to a single XSS, and vendors name the direct-call header `…-dangerous-direct-browser-access`, so Atlas keeps keys only in the OS credential store and builds no browser key store |
| Write agent config (`.mcp.json`) into the vault | ✅ | MCP registration needs a real path |
| In-app updates | ✅ | checks after launch and every hour while the app stays open (macOS and Linux); a notice with Moru offers the install, shows the download and asks for the restart (an AppImage replaces its own file, and one in a folder it cannot write names that folder and keeps the running version); a `.deb` or `.rpm` install never installs itself, since that needs the administrator password Atlas never asks for: it downloads the package to the Downloads folder, checks its signature, deletes a file that fails, and shows the one `sudo apt install` or `sudo dnf install` command with a copy button; and Later holds that version back for a day; the automatic check can be turned off in Settings → About, where Check for updates still works; it offers stable releases only, so a beta release (a GitHub pre-release) reaches only someone who installs it by hand, and someone on a beta is offered the stable release of that version |

**Windows**: an unsigned x64 beta carries the same local folder and MCP
surface as the desktop app. `/download` states the SmartScreen unknown-publisher
and managed-PC risk directly under the executable CTA. When that warning or an
organization policy is a blocker there is no browser fallback: the MCP server
can run from a source checkout.

Before a vault is connected, the installed app keeps Wiki, Work (Work status), Review and Agents (agent setup) on the rail, and offers a folder chooser above the rail; its first screen counts the tasks handed to agents and leads to Work; the door also opens the bundled example, read only, without writing anything on the computer ([first run](features/first-run.md)). A folder containing only wiki pages still opens in Library; its loaded-folder navigation remains based on its contents.

Library service imports stage disabled metadata, confirm credential storage, then activate and allow the exact saved definition on this Mac. Pending saves cannot be submitted twice; failed saves can resume the same row. Changed settings and duplicate names require review. An import started while the Library has no sources or wiki pages opens the conversation beside the empty stage, and that conversation keeps its agent session when the first document arrives and the workspace replaces the stage. Service access remains unverified.

Automations' Documents lane shows the run history of document schedules below the list once a pass has run, executed checks by default. A labelled control with a count includes recorded sleep gaps on demand without changing the ledger or schedule permissions.

## Topic files

Destinations are one file each under `features/`; the map and the Library are
a folder each with one file per topic
([`features/map/`](features/map/README.md), `features/library/`). Surfaces that
appear on every page are under [`features/cross-cutting/`](features/cross-cutting/README.md).
Data sources ([`data-sources.md`](features/data-sources.md)), the MCP server
([`mcp-server.md`](features/mcp-server.md)) and keyboard shortcuts
([`keyboard.md`](features/keyboard.md)) have one file each. Start a new one with
`pnpm doc:new -- --type=feature --area=<area> --slug=<slug>`.

Public GitHub PR reading is optional; commit-only explanations remain explicitly limited. Failed refreshes keep previously read PR versions and explanations for the same repository and period with a freshness warning; successful empty responses replace them. Bounded app-owned copies reopen eligible public PR originals after restart with original read times and unchecked current GitHub coverage. Source-independent clear preserves session originals and fences pending saves; failed storage never discards fresh text. Known GitHub rate limits stop lookup and disclose a provider retry time when available; local work remains usable and no retry starts automatically.

Source Git/PR period explanations disclose sequential local-model requests, preserve completed parts in session memory for Stop/Continue, and create a compact overview from selected original passages. Completed-part choices include their first supported theme title; original readers offer a return action at both ends. Processing, uncertain interrupted delivery, citations and overview omissions remain distinct; records that exceed the request limit stay named gaps. Changed source/model/capacity/language requires a fresh plan. These author records do not accept ontology meaning or verify code behavior.
