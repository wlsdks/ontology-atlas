---
title: Usability Round
doc_type: spec
status: historical
area: product
date: 2026-12-14
decisions: []
---

# Usability Round

One round that fixes every finding of the joint planner and marketer review of 2.14.1
(main `601a8d50d0`, 2026-12-14), as the owner asked ("do all of it"). Items 1 to 12 below are
the review's joint seven plus the five it had set aside. The lead fixed six choices by the
owner's delegation; they are marked **Lead** and are not reopened here.

## Person and moment

- **B, first.** A tech lead on a 2 to 10 person team who hands changes to Claude Code or Codex.
  The moment is right after the agent says it is done: which features did it touch, and what
  should be checked again (docs/PRODUCT-DIRECTION.md:23-27, :99).
- **A, second.** A planner or marketer who reads the map that B keeps. They are not the first
  buyer. They arrive through B, or through the website sample, and read plain words
  (docs/PRODUCT-DIRECTION.md:137-139).

**For whom, remembered for what.** For B, Atlas should be remembered for one positioning
sentence, the marketer's, which every item is tested against: "After your coding agent says
it's done: what to recheck, by feature, on a Markdown map in your repository."

**What was observed.** Captures at 1440×900 and 1040×720 on the static export with the
faked app runtime:
- the planner's set in `scratchpad/look/` and `scratchpad/planner/`;
- the marketer's website set in `scratchpad/marketer/site/`.

No person was watched, and the installed app was not walked. Acceptance criterion 1 records
both.

## Today

Each item is numbered as below; every line is a cited observation.

1. **First contact.** The promise appears in five forms, two of them false:
   - `messages/en/metadata.json:3` (tagline) and `:4`: "codebase ontology for coding agents".
     PRODUCT-DIRECTION.md:92 says Atlas is not a system for agents.
   - `:42` says "try the browser", but the browser opens no folder (decision ce69837e).
   - `:48` says "you approve before saving", but writes apply without a card (decision
     620eb550; docs/specs/2026-12-13-website-promises-true.md, Today).
   - `README.md:10` and `README.ko.md:10` carry a third sentence.
   - The H1 is two sentences (`messages/en/download.json:21-22`, decision 1c8b10e1) and renders
     in four lines at 1440 (`marketer/site/ko_.png`).
   - The build section is titled "Build a map with Moru" (`download.json:120`) and asks for
     "all three stars" (`:146`, `:167`, `:207`); the mascot game says "Play a mini game with me"
     (`:293`).
2. **Agent first path.**
   - With no key and no ready agent, the map dock's only button is "Add a key in Models"
     (`messages/en/vaultAgentPanel.json:60-63`; `planner/map-agent-dock.png`).
   - Agents opens on Chat agents unless `?tab=` says otherwise
     (`src/views/agents/lib/agents-tab-state.ts:15-19`).
   - The chat lede names ACP (`messages/en/agents.json:213`).
   - The MCP lede states a mechanism, not a benefit (`:318`).
   - "Copy check prompt" (`:81`) and "Jev evidence check" (`:186`) do not say what they do.
3. **What to recheck lives in five places:**
   - the map's Recent toggle (`messages/en/topology.json:205-209`,
     `src/views/home/ui/map-readouts/TopologyCommandChrome.tsx:158`);
   - the index's last-day tab;
   - Overview's To check (`messages/en/projectPages.json:75`,
     `src/views/project-detail/ui/now/ToCheckList.tsx`);
   - the Documents review queue (`messages/en/vaultWidgets.json:272-273`,
     `src/views/docs-vault/ui/sidebar/ReviewQueueSection.tsx`);
   - Merged (`messages/en/changeBriefing.json:2-3`).

   Only Merged ties commits to concepts. With a briefing stub it reads "2 changes changed the
   code of Payment approval on the map; check that the documents still match"
   (`planner/changes-stubbed.png`). It is seventh on the rail and labelled Merged
   (`messages/en/navRail.json:14`). Decision 4ee43750 opens Changes on the merged digest.
4. **Map numbers.**
   - The key reads "the 8 widest of 22 lines shown" (`messages/en/mapDial.json:35`); the corner
     reads "55 dependencies, 32 between domains" (`messages/en/firstRunStarter.json:16`). Both
     come from docs/specs/2026-12-12-map-connections-first.md.
   - The project node says "Evidence not checked" (`mapDial.json:14`;
     `src/widgets/ontology-map/dial/frame/frame.ts:176`) when no concept has a measured state
     (`src/widgets/ontology-map/dial/dial-model.ts:132`). Nothing says what to do about it.
5. **The review tool lies about three screens.** `pnpm ui:look -- --vault=sample` captures
   Unknowns, Merged and Workshop as "could not read" stages because the faked runtime answers
   none of their native reads (`scripts/design/look/open-vault.mjs:33-41`). The same screens
   draw normally with the e2e stubs:
   - `tests/e2e/unknowns/unknowns-screen-harness.ts`;
   - `tests/e2e/projects/change-briefing-fixture.ts:4-5`;
   - `tests/e2e/work-status-bridge.ts:69-87`.

   Proof captures: `planner/unknowns-rows.png`, `changes-stubbed.png`, `work-status-stubbed.png`.
6. **The sample reads English under Korean.**
   - The vault schema localizes only `display_<locale>` titles. Bodies, the project
     description and review notes are English (`samples/storefront/storefront.md:5-8`;
     `ko_docs`: tab and H1 disagree).
   - The sample records no unknowns (no uncertainty section under `samples/storefront`).
   - Hangul is allowed only in `templates/<x>/<locale>/**` and the other listed exceptions
     (`.claude/rules/documentation.md`, Language; `scripts/quality/markdown-language/inventory.mjs:15`).
   - The Documents tree shows English folder names (`capabilities`, `domains`, `elements`)
     while the map says the kind names.
7. **Rail.**
   - The order is Map, Harness, Wiki, Unknowns, Overview, Agents, Merged, Git
     (`src/widgets/app-nav-rail/ui/AppNavRail.tsx:134-167`).
   - Labels have no meaning on hover (`AppNavRail.tsx:323`).
   - The plain view ("General: folds code elements and uses plain language") lives only in
     Settings › General, as one global `localStorage` key
     (`src/shared/lib/preferences/audience-preference.ts:3`;
     `src/widgets/app-settings-menu/ui/panes/ScreenPane.tsx:56-71`).
8. **No example in the app.**
   - The door offers New (Code, FDE, Empty) and Open only (`messages/en/firstRun.json:1-6`;
     `planner/door-1440.png`).
   - DECISIONS.md:1490 (2026-08-30) keeps bundled samples web-only.
   - `scripts/desktop/check-app-folder.mjs:22-25` fails a build whose app folder holds the
     sample chunks.
   - `/sample` imports `sample-storefront.manifest.json` lazily
     (`src/entities/docs-vault/lib/bundled-vault/load-static-vault-source.ts:5-24`).
9. **Door title.** "See a Markdown folder as a map" / "Atlas draws the concepts written in your
   files." (`firstRun.json:2-3`). It names a file format, and it speaks to neither the FDE door
   nor the Empty door.
10. **Shape.**
    - New project has no title bar (`src/views/project-editor/ui/ProjectEditorPage.tsx`;
      `ko_project_new`).
    - At 1040 the toolbar drops Recent (`planner/narrow-map.png`).
    - Full detail leaves the top right of its modal empty (`planner/map-full-detail.png`).
    - The Automations empty stage spends six lines (`src/views/automations/ui/AutomationsPage.tsx:147`,
      `:200`; `messages/en/automations.json:173`, `:234`).
    - With one project, the projects list starts about 300px down (`ko_projects`).
    - The Overview's last grid card holds only "+2" (`projectPages.json:105`;
      `planner/project-detail.png`).
    - New project asks for a category ("In progress", "Planned") beside a status ("Idea" …
      "Live"); both read as state (`src/entities/category/model/default-categories.ts:4-26`,
      `src/entities/status/model/default-statuses.ts:5-12`).
    - Git mixes the Korean commit word with Latin Push and Pull (`messages/ko/atlasGit.json:21`,
      `:89`, `:170`).
    - The door's left column leaves about 290px empty above its footer (`door-1440.png`).
    - Unknowns leaves about 640×250px empty at the top left, and its grey "Check lines against
      code" explains itself only in small type below (`messages/en/unknowns.json:21-25`;
      `unknowns-rows.png`).
11. **Unknowns names.** Rows show the concept's display name in the locale
    (`src/views/unknowns/model/concept-labels.ts:10-21`). They fall back to the slug's last
    segment only when no document matches (`:24-25`). The slug seen in `unknowns-rows.png`
    came from the planner's stub, whose slugs matched no document. This is not a defect today.
12. **Silent redirects.**
    - A code folder at an organization address moves to the map with no word
      (`src/app/routes/-site/OrganizationOnly.tsx:15-21`).
    - An unknown address explains itself (`messages/en/notFound.json:5-6`).
    - Settings lists a Workshop section (`messages/en/nav.json:82`, `:94`;
      `messages/en/settingsGathered.json:19-26`) for a destination the code rail omits by
      decision fa0dec3e.

## Patterns that already worked

1. **One review inbox.** GitHub collects "review requested" across repositories into one list
   instead of on each repository's page (docs.github.com, "Reviewing proposed changes in a pull
   request", read 2026-12-14). It fails when the inbox mixes signals and is muted.
   - Borrowed: one place answers "what to recheck", and other screens link to it.
   - New in Atlas: the rows are features (concepts), not files.
2. **A sandbox beside your own work.** Obsidian's Help › Sandbox vault opens a prepared vault
   without touching the person's own (help.obsidian.md, "Sandbox vault"). It fails when the
   sandbox is mistaken for real work.
   - Borrowed: one press, clearly labelled, no setup.
   - New in Atlas: read only, nothing written to disk, so nothing is left to clean up.
3. **Labels plus meaning on icon navigation.** Icons without text are misread (Harley, "Icon
   Usability", NN/g, 2014). The rail already has text; the tooltip adds the job in one line.
   It fails when the tooltips repeat the label. Borrowed: the `termHints` pattern
   (`messages/en/termHints.json`).

## Problem and alternatives

**Ranking.** Items are ranked by value to B against cost, under the positioning sentence:
- 3 (the recheck answer) and 4 (the map's entry to it), together;
- then 2, 7, 5, 1;
- then 6, 8, 9, 12, 10, 11.

Item 11 is a verification only.

**What to recheck (3).** Three ways to answer it:

| Option | Value | Cost | Verdict |
|---|---|---|---|
| A. Status quo: five places | none new | the person chooses where to look | rejected |
| B. A new "Recheck" screen | one answer | a sixth place and a route | rejected (Lead: no route, no sixth place) |
| C. Changes becomes the hub; the others link to it | one answer, built from parts that exist | the review queue moves out of Documents and Overview | **chosen** |

Choosing C narrows decision 4ee43750: Changes opens on "To recheck" above the merged digest.

**Spec decision on the Recent toggle.** The Recent toggle is a lens over the canvas (it keeps
recent concepts bright), not a list. It moves into the map's View menu. Its toolbar seat goes
to the one-line entry. Reverse this by putting the toggle back in the toolbar.

**Example folder (8).**

| Option | Verdict |
|---|---|
| A. Status quo | rejected: a person without a folder never sees a connected map |
| B. Copy the sample into the app's data folder | rejected: promise 3 does not list it (`.claude/rules/local-first.md`) |
| C. Copy the sample to a place the person picks | rejected: it writes the person's disk, and the Lead asked for read only |
| D. Open the bundled sample from memory, read only | **chosen**: nothing on disk, nothing in IndexedDB |

Choosing D overturns DECISIONS.md:1490 and changes the `check-app-folder` guard. That makes it
one way, so it needs a decision record (below).

**Sample in Korean (6).**

| Option | Verdict |
|---|---|
| A. Translate in place | rejected: Hangul under `samples/` breaks the language rule |
| B. `display_<locale>` body fields | rejected: a schema change for a sample |
| C. A Korean overlay `samples/storefront/ko/` | **chosen** |

The overlay holds only the translated files under the same `uid`s. The ko build of `/sample`
and the app's example read it. The language rule gains one exception, as with
`templates/<x>/<locale>/`.

### The changes

1. **First contact (one way).** Tagline, home title, README first line and the hero carry the
   positioning sentence. The H1 shrinks to two lines. The two false descriptions are corrected
   in en, ko, ja and zh. The game copy becomes a one-minute trial.
   - Builds on website-promises-true (its write promise stands) and overview-developer-first:
     `titleLine1` and the lead stand, `titleLine2` is replaced.
   - Leaves `hero.network` and `doors.*` alone.
   - The H1 may drop one existing display step; it does not change sentence count or order.
2. **Agent first path.**
   - Dock, no key: the primary button connects the first detected coding agent (Claude Code,
     then Codex; Claude Code when none), and the key is secondary.
   - Agents, with a folder open and 0 MCP connections and no `?tab=`: opens on MCP.
   - The MCP lede states the benefit.
   - The chat lede drops ACP (its ⓘ hint stays).
   - Two labels say what they do.
3. **Changes hub (Lead).**
   - The rail label and page title become Changes, second on the rail. The route `/changes` is
     unchanged.
   - The page opens on To recheck, in three groups. Each row has Open document and Show on map.
     - Needs a decision (`review_state: human_decides`).
     - Changed after review (reviewed digest differs).
     - Code changed after its document (evidence stale).
   - The merged digest follows under the heading Merged, unchanged.
   - Overview's To check and the Documents review queue each become one link row to the hub.
   - Uncommitted files stay on Git (Lead).
   - The index's last-day tab stays: it filters the index and gives no verdict.
4. **Map entry and numbers.**
   - One line in the map's top chrome, where the Recent toggle sat, opens the hub.
   - It hides when nothing is due and evidence is measured.
   - When evidence is unmeasured, it says so and offers Connect code folder (the existing source
     picker). The canvas label "Evidence not checked" is removed.
   - The key keeps `mapDial.keyDomainLines` only. The corner says every number in one sentence.
     This narrows map-connections-first's copy only.
5. **Review tool.** `open-vault.mjs` answers `recorded_unknowns` and `recorded_unknown_counts`
   from the sample's recorded unknowns with real slugs, the briefing reads, and the work-status
   reads. Each answer is reused from the e2e fixtures named in Today, not a second copy.
6. **Sample.**
   - A ko overlay for `storefront.md`, the 9 domains, `capabilities/account-closure.md` and
     `capabilities/refund.md` (the two review rows).
   - Three new recorded unknowns, in English and ko, under an "Open questions" section:
     - `capabilities/refund-review.md`, a question: "Does a partial refund give back the points
       earned on the refunded items?";
     - `capabilities/order-partial-cancel.md`, needs a run: "- [ ] Check whether cancelling one
       item re-checks the coupon's minimum amount.";
     - `domains/inventory.md`, unread: "How long a reserved item stays held when payment never
       completes."
   - Documents tree folder rows read the kind name, then the folder in code type.
7. **Rail (Lead).**
   - Order: Map · Changes · Unknowns · Overview · Wiki, a group gap, then Agents · Harness · Git.
   - Each item has a one-line meaning on hover and focus.
   - View mode appears in the map's View menu and is remembered per folder, keyed by the
     folder's absolute path. The default is Developer; the example opens in General.
   - Settings › View mode edits the open folder's value.
   - Nothing is asked on first run (Lead; PRODUCT-DIRECTION.md:94-95). Decision fa0dec3e stands.
8. **Example (Lead, one way).**
   - The door's Open group gains one row. It opens the bundled sample in memory, read only,
     labelled Example everywhere the folder name would show.
   - Rail while it is open: Map · Changes · Unknowns · Overview.
   - Edits show `topology.editNeedsVault`. Unknowns answers are disabled with a reason.
   - Changes shows To recheck from the sample, and in place of the digest, a no-history line.
   - It is never added to known folders or written to IndexedDB. The data chunk loads on the
     press only.
9. **Door title (Lead).** It is an action sentence that covers Code, FDE, Empty and Open, with
   no promotion and no file format.
10. **Shape.**
    - New project gets the shared title bar (folder chip / Overview / New project).
    - The Recent lens moves to View, which fixes 1040.
    - Full detail puts the relation lists beside the body from a 1200px modal.
    - The Automations empty stage is two sentences.
    - The projects list starts at the frame's top.
    - The Overview's overflow domains become one full-width text line under the grid, not a card.
    - New project drops the category field: status says where it stands. The category stays the
      default and remains editable in project settings.
    - Git's three action buttons read Git's verbs in Latin script in every locale (Commit, Push,
      Pull; `scripts/lib/i18n/keep-terms.mjs`); prose keeps the local word.
    - The door's left column centres its groups between header and footer.
    - Unknowns' band takes its tallest column's height. With no agent, its button is enabled,
      says it needs an agent, and opens Agents.
11. **Unknowns names.** Verification only. Criterion 8 proves display names with real slugs.
12. **Redirects and Settings.**
    - Arriving at an organization-only address in a code folder still opens the map, and a toast
      names why.
    - Settings › Workshop gains a first row with Open Workshop and its `g w` key.

## Flow

1. When B's agent finishes and B opens Atlas on their repository's folder, the map shows the
   line "3 to recheck · 1 changed after review · 1 needs a decision". Pressing it opens Changes
   on To recheck.
2. When B presses a row's Show on map, the map focuses that concept with its compact panel.
   Open document opens it in Documents.
3. When B scrolls Changes, the merged digest says which concepts the merged commits touched,
   as today.
4. When the evidence is unmeasured (no code folder connected), the line reads "Code not compared
   yet · Connect code folder". Pressing it opens the source picker. After a pick, the line
   recounts.
5. **The agent is wrong.** When the agent's summary says it changed nothing, but a commit changed
   a cited file, the concept still appears under "Code changed after its document". The line
   states the file change, not the agent's claim.
6. When A has no folder and presses Open the example, the map draws the online store. The
   folder chip says Example · Online store, and View shows General.
7. When A presses a concept and tries to edit it, Atlas shows the existing sample notice. Its
   action opens the folder picker.
8. When anyone hovers or focuses a rail item, a one-line meaning shows within the motion ramp.
   It goes away on leave or Escape.
9. When a code folder opens `/measures`, Atlas opens the map and a toast says "Measures is only
   in an organization folder, so this opened the map of {folder}."
10. When the example's data chunk fails to load, the door keeps its place and says so, with Try
    again. The person's open folder, if any, is untouched.

## States

| State | Web | macOS app |
|---|---|---|
| Map line, items due | Out of scope — `/sample` keeps its read-only stage; no hub there | `topology.recheckLine.due`; next: open Changes |
| Map line, none due, evidence measured | Out of scope — as above | Line hidden; the map is calm |
| Map line, evidence unmeasured | Out of scope — as above | `topology.recheckLine.unmeasured`; next: Connect code folder |
| Changes, To recheck has rows | Out of scope — app only | `changeBriefing.recheck.title` with groups `vaultWidgets.parts.sidebar.review.raisedHeader`, `.changedHeader`, `changeBriefing.recheck.staleHeader`; next: Open document / Show on map |
| Changes, nothing to recheck | Out of scope — app only | `changeBriefing.recheck.empty`; digest below as today |
| Changes, no repository | Out of scope — app only | To recheck above; the existing no-repository stage becomes the digest section; next: Connect a Git repository |
| Changes, loading or read failed | Out of scope — app only | Existing digest states (`changeBriefing.failed.*`) inside the digest section only |
| Example open | `/sample` unchanged | Chip `firstRun.example.chip`; rail Map · Changes · Unknowns · Overview; next: Open my folder |
| Example, load failed | Out of scope — `/sample` has `sampleMap.loadFailed` | `firstRun.example.loadFailed` with Try again; door stays |
| Example, edit attempted | Out of scope — `/sample` keeps `editNeedsVault` | `topology.editNeedsVault`; next: Open ontology folder |
| Example, Unknowns answer | Out of scope — `/sample` has no Unknowns | Field disabled, `unknowns.exampleReadOnly`; next: Open my folder |
| Example, Changes digest | Out of scope — app only | `changeBriefing.recheck.exampleNoHistory` |
| Dock, no key, no agent ready | Out of scope — the website has no dock | `vaultAgentPanel.degraded.noKeyTitle`, primary `noKeyConnectAction`, secondary `noKeyAction` |
| Agents, 0 MCP connections | Out of scope — app only | Opens on MCP with `agents.mcp.lede`; next: Connect |
| Rail hint | Out of scope — the website has no rail | `navRail.hints.<id>` on hover or focus |
| Organization address in a code folder | Not-found page, unchanged | Map plus toast `notFound.organizationOnlyRedirect` |
| Settings › Workshop | Out of scope — no settings on the website | First row `settingsGathered.workshop.openLabel`; next: Open Workshop |
| Largest measured vault | `/sample` 125 concepts, 22 domain pairs | Same sample; dogfood map 87 concepts; the line counts distinct concepts |

## Copy

English below. Korean is not written in `docs/` (`pnpm docs:language`). The lead carries the
Korean for every key in the PR body, from the product-planner's hand-back, and the building slice
writes `messages/{en,ko}`. The slice that touches each catalogue adds ja and zh under criterion
7. Website-facing keys need all four locales before release.

| Key | Where | English |
|---|---|---|
| `metadata.siteTagline` | site tagline | After your coding agent says it's done: what to recheck, by feature, on a Markdown map in your repository. |
| `metadata.homeTitle` | `<title>` of `/overview` and browser `/` | Ontology Atlas: what to recheck after your coding agent's work, by feature |
| `metadata.descriptions.firstFiveMinutes` | guide meta | Getting started with Ontology Atlas: download the app, open or create an ontology folder, and connect Claude Code or Codex. A browser shows the sample map only. |
| `metadata.descriptions.fromYourRepo` | guide meta | Build a first codebase ontology from your repository: a coding agent reads the code over MCP and writes concepts and relations in one run; undo any change in the app, or leave it out of your commit. |
| README.md line 10 (all four READMEs) | README lead | After your coding agent says it's done: what to recheck, by feature, on a Markdown map in your repository. |
| `download.hero.titleLine2` | H1, second sentence | See what to recheck, by feature. |
| `download.build.title` | build section | Try it in one minute: build a first map |
| `download.build.moru.closed` | build section | A small shop app. Press the button: Claude Code reads the repository and writes the first map, then you fix what Atlas finds. |
| `download.build.actions.retry` | build section | Try again |
| `download.build.stars.count` | build section | Step {count} of 3 |
| `download.playground.entryAction` | mascot game entry | One-minute game |
| `vaultAgentPanel.degraded.noKeyTitle` | map dock | Connect a coding agent to ask about this map |
| `vaultAgentPanel.degraded.noKeyBody` | map dock | If you use Claude Code or Codex, connect it and it answers here with no key. Without one, add an AI service key once; it stays in this computer's keychain. |
| `vaultAgentPanel.degraded.noKeyConnectAction` (new) | dock primary | Connect {agent} |
| `vaultAgentPanel.degraded.noKeyAction` | dock secondary | Add a key instead |
| `agents.chat.lede` | Agents, Chat | Choose the agent you talk to beside the map, and get it ready. |
| `agents.mcp.lede` | Agents, MCP | Connect once and your coding agent reads this map before it works, from its own terminal. |
| `agents.board.server.copyProof` | MCP header | Copy a question that tests the connection |
| `agents.models.jev.name` | Models | Check a sentence against its source (Jev) |
| `navRail.changes`, `changeBriefing.title`, `changeBriefing.navLabel`, `gitBriefing.title` | rail, page title | Changes |
| `changeBriefing.digestTitle` (new) | digest heading | Merged |
| `changeBriefing.recheck.title` (new) | hub section | To recheck |
| `changeBriefing.recheck.staleHeader` (new) | hub group | Code changed after its document · {count} |
| `changeBriefing.recheck.empty` (new) | hub, none | Nothing to recheck. Reviewed documents and their code have not changed since. |
| `changeBriefing.recheck.unmeasured` (new) | hub, unmeasured | Code not compared yet. Connect the code folder and Atlas marks each concept whose code changed after its document. |
| `changeBriefing.recheck.exampleNoHistory` (new) | example | The example has no Git history. Open your folder to see merged changes here. |
| `topology.recheckLine.due` (new) | map line | {total, plural, one {# to recheck} other {# to recheck}} · {changed, number} changed after review · {raised, plural, one {# needs a decision} other {# need a decision}} |
| `topology.recheckLine.unmeasured` (new) | map line | Code not compared yet · Connect code folder |
| `projectPages.detail.toCheckLink`, `vaultWidgets.parts.sidebar.review.hubLink` (new) | Overview, Documents | {count, plural, one {# to recheck} other {# to recheck}} · open in Changes |
| `firstRunStarter.readout.scopeDependencies` | map corner | Whole map · {dependencies, plural, one {# dependency} other {# dependencies}}, {between, number} between domains, drawn as the {shown, number} widest of {pairs, plural, one {# domain pair} other {# domain pairs}} |
| `navRail.hints.map` … `.git` (new) | rail hover | Map: What the code does, drawn as connected concepts · Changes: What to recheck after an agent's work, and what was merged · Unknowns: What the documents say is not known yet · Overview: One page per project: its parts and what to check · Wiki: Your own files, turned into cited pages · Agents: Coding agents that read and write this folder · Harness: What your agent reads, what stops it, what checks it · Git: Files not committed yet, and sending them |
| `searchWidgets.hint.viewMenuWords` (new) | View menu section | Words |
| `searchWidgets.hint.viewMenuRecent` (new) | View menu toggle | Keep recent changes bright |
| `firstRun.title` | door | Start with a folder |
| `firstRun.subtitle` | door | Make one for your code, for a customer's organization or from scratch, or open one you have. Atlas draws its documents as a map. |
| `firstRun.example.row` (new) | door, Open | Open the example · Online store |
| `firstRun.example.hint` (new) | door, Open | Read only. Nothing is created on this computer. |
| `firstRun.example.chip` (new) | folder chip | Example · Online store |
| `firstRun.example.openMine` (new) | chip menu | Open my folder |
| `firstRun.example.loadFailed` (new) | door | The example did not load. Try again, or open your own folder. |
| `unknowns.exampleReadOnly` (new) | Unknowns answer | The example is read only. Answers are written in your own folder. |
| `unknowns.settleNeedsAgent` (new) | Unknowns band | Connect an agent to check against the code |
| `automations.stageBody` (new) | empty stage | Your coding agent rereads, on a schedule, each concept whose code changed after its document, and leaves only what to recheck. |
| `automations.stageNote` (new) | empty stage | A check changes nothing; a recheck's edits are listed under Run history, where one press undoes them. |
| `projectPages.detail.moreDomains` (new) | Overview, under grid | {count, plural, one {# more domain} other {# more domains}}: {names} |
| `atlasGit.confirmButton` (ko only) | Git | Commit (Latin script, as Push and Pull) |
| `docsVault.tree.kindFolder` (new) | Documents tree | {kind} {folder} |
| `notFound.organizationOnlyRedirect` (new) | toast | {screen} is only in an organization folder, so this opened the map of {folder}. |
| `settingsGathered.workshop.openLabel` (new) | Settings › Workshop | Open Workshop |
| `settingsGathered.workshop.openCaption` (new) | same | A code folder's rail has no Workshop. Open it here or with g w. |

Deleted once unread: `mapDial.evidenceUnmeasured`, `mapDial.keyDomainLinesCut`,
`topology.controls.spotlightLabel`, `projectPages.detail.plusCount`; the empty stage stops reading `automations.recheck.facts.*`
(the keys stay for the sheet and lane facts).

## Edge cases

- **Counts.**
  - Zero due: the line is hidden; Changes shows `recheck.empty`.
  - One due: the singular forms.
  - Largest measured: the sample has 2 review rows and its stale count is 0 (unmeasured). The
    synthetic 20,000-file fixture must render the line and the hub within its existing budget.
  - The line counts distinct concepts: a concept both raised and stale counts once in `total`.
- **First run.**
  - Door with no known folders: the Open group shows the example row first.
  - With known folders, the example row comes after them.
- **Hangul.** The ko overlay titles and bodies render in Pretendard. The Unknowns answer field
  keeps typed Hangul on a failed write (existing).
- **Moved or unreadable folder.** The per-folder view mode stays keyed by the old path. A
  reopened path finds it, and an unreachable one falls back to Developer.
- **Two edits at once.** The example writes nothing. The hub reads review state the same way
  Documents does today.
- **Offline.** Everything here is local. The example chunk ships in the app folder.
- **No agent installed.** The dock's primary button names Claude Code and opens Agents on its
  install row.

## Out of scope

- The index's last-day tab: it is a filter, not a verdict (see 3).
- A route for the hub, or a rename of `/changes`: the Lead fixed both.
- Translating the other 112 sample documents: only the first-read set is translated (Later 2).
- Asking about view mode on first run: Lead, PRODUCT-DIRECTION.md:94-95.
- Putting Automations or Workshop back on the code rail: decision fa0dec3e stands.
- FDE door wording beyond the door title: overview-developer-first covers the website's FDE
  section.

## Acceptance criteria

1. **Observed walk (recovery proof).** The PR attaches an installed-app walk by a B and an A on
   the sample and on a real repository.
   - It fails if B cannot say where to recheck within one minute of opening the folder.
   - It fails if A cannot open the example.
   - It fails if, after closing the example, the person's folder list or files changed (byte
     compare of the known-folders store and a watched folder).
2. **Hub.** Given the sample, `/changes` shows To recheck before Merged, with Needs a decision 1
   and Changed after review 1. Show on map focuses the concept.
   - With no repository, the digest section shows the no-repository stage and To recheck stays.
   - Checked by `src/views/change-briefing/ui/ChangeBriefingPage.test.tsx` and
     `tests/e2e/projects/briefing-first-entry.spec.ts`.
3. **Map line.** Given due items, the line renders at 1440 and at 1040×720. Given zero due and
   measured evidence, no line renders. Given unmeasured evidence, it reads
   `recheckLine.unmeasured`, and the canvas draws no "Evidence not checked".
   - Checked by `TopologyCommandChrome.test.tsx`, a `frame.test.ts` case and a
     `pnpm ui:look -- --widths=1040,1440` capture.
4. **Rail.** Given a codebase folder, the rail order is Map, Changes, Unknowns, Overview, Wiki,
   Agents, Harness, Git, with a gap before Agents. Each item exposes its hint on focus.
   - Checked by `AppNavRail.test.tsx`; `docs/features/cross-cutting/app-nav-rail.md` is updated.
5. **Review tool.** `pnpm ui:look -- --vault=sample --route=/ko/unknowns --route=/ko/changes
   --route=/ko/work-status` writes three captures, none showing a read-failed stage
   (`data-briefing-failure`, `data-work-status-state="unreadable"`, `unknowns.readFailed`).
   - Checked by a new `scripts/design/look/open-vault.test.mjs` that asserts each command is
     answered.
6. **Example.** Pressing Open the example draws the online store with the chip, and editing
   shows `editNeedsVault`.
   - The known-folders list is unchanged, and no IndexedDB store gains a record.
   - The sample chunk is fetched only after the press.
   - `check-app-folder.mjs` allows the two sample chunks and nothing else new.
   - Checked by a new e2e `tests/e2e/first-run/example-folder.spec.ts`.
7. **First contact and catalogues.**
   - The four `metadata` keys, `titleLine2` and the README line match the Copy table in en, and
     have translations in ko, ja and zh.
   - `message-catalog-rules.contract.test.ts` and `check-translation-coverage.mjs` pass.
   - At 1440×900 the H1 is at most two lines in en and ko (`tests/e2e/gateway/overview-doors.spec.ts`).
   - A one-time search finds no "approve before saving" or "try the browser" in any locale.
8. **Sample, names and shape.**
   - Given `/ko/sample` and the ko example, `storefront.md`, the 9 domains and the two review
     documents show Korean bodies.
   - Unknowns lists 3 rows titled by display name, never by slug.
   - The Documents tree shows kind names.
   - The shape items of 10 are each visible in `pnpm ui:look` captures attached to the PR.
   - `pnpm docs:language` passes with the new `samples/storefront/ko/` exception
     (`scripts/quality/markdown-language/inventory.test.mjs` case).

## Risks

1. **The stalled `integration/download-readme-2026-12-11` branch rewrites the same files.**
   It touches `README.md`, `README.ko.md`, `messages/{en,ko}/download.json` (about 360 lines
   each) and deletes the Moru build and play code. Whichever lands second must redo item 1.
   Answer: the lead decides its fate before the item-1 slice starts. If it lands first, item 1
   drops the game copy and re-applies only the tagline, H1 and README line.
2. **The hub hides what Documents users relied on.** A person who triaged from the Documents
   queue now takes one more press.
   - Probe: criterion 1's walk.
   - Answer: the link row names the count. If the walk shows people miss the in-place list,
     restore it as a list that also links to the hub.
3. **The example is taken for real work, or bloats the app.**
   - Answer: the chip and the read-only notices; the chunk (about 430 KB) loads only on the
     press.
   - Probe: cold-start time and app folder size against 2.14.1. More than 1% on either reopens
     a download-on-press design.

## Later

1. Translate the rest of the sample bodies; next when ko visitors open non-first documents
   (walk or analytics).
2. Merged count in the map line; next when the digest has a cheap cached count.
3. ja and zh sample overlays; next when those locales' sample traffic is measured.
4. Rename Overview, Harness and FDE plainly (website-promises-true Later 6); next after this
   round's walk.

## One-way changes, records and reviewers

**Decision records for the lead to write:**
- **First-contact positioning (item 1).** Supersedes in part 1c8b10e1 (`titleLine2`) and
  narrows d2752fdd and 320d9a63. One way: public promise.
- **Example in the app (item 8).** Overturns DECISIONS.md:1490 (2026-08-30, "Bundled samples
  are web-only"), whose falsifier names "explicitly ask for an in-app sandbox". The evidence is
  this review, not observed installers; criterion 1 is the check. One way: it changes what the
  app ships.
- **Changes hub (item 3).** Narrows 4ee43750.
- **Rail order and names (item 7).** Narrows docs/features/cross-cutting/app-nav-rail.md's
  order. fa0dec3e stands.
- **Language exception (item 6).** `samples/<name>/<locale>/**` joins the Hangul exceptions in
  `.claude/rules/documentation.md` and `AGENTS.md`. A rule change.

**Reviews:**
- `code-reviewer`:
  - the map line's distinct-concept count (a set union across evidence and review state);
  - the `check-app-folder.mjs` guard change;
  - the sample overlay build in `scripts/docs-vault/`;
  - the per-folder preference store;
  - `open-vault.mjs`'s reuse of the e2e fixtures.
- `design-reviewer`: the rail gap and hint, the map line, the hub, and the shape items of 10.

## Slicing notes

These groups are proposed to share no file. The `work-splitter` decides.

- **S1, website and README:** item 1. Files: `messages/*/metadata.json`,
  `messages/*/download.json`, `README*.md`. Blocked by Risk 1.
- **S2, Changes hub and map line:** items 3 and 4.
  - `src/views/change-briefing/`, `src/views/home/ui/map-readouts/`,
    `src/widgets/ontology-map/dial/`;
  - `src/views/project-detail/ui/now/`, `src/views/docs-vault/ui/sidebar/ReviewQueueSection.tsx`;
  - `messages/*/{changeBriefing,topology,mapDial,firstRunStarter,projectPages,vaultWidgets}.json`.
- **S3, rail and view mode:** item 7 and the View-menu part of 10.
  - `src/widgets/app-nav-rail/`, `src/shared/config/destinations.ts`;
  - `src/shared/lib/preferences/audience-preference.ts`, `src/widgets/search-hint/ui/View3dMenu.tsx`;
  - `messages/*/{navRail,searchWidgets}.json`.
  - It conflicts with S2 only on `navRail.json` (`changes` label). Give that key to S3.
- **S4, agents path:** item 2. `src/views/agents/`, `src/widgets/vault-agent-panel/`,
  `messages/*/{agents,vaultAgentPanel}.json`.
- **S5, sample and example:** items 6, 8 and 9.
  - `samples/storefront/`, `scripts/docs-vault/`, `src/entities/docs-vault/`,
    `src/views/first-run/`;
  - `scripts/desktop/check-app-folder.mjs`, `scripts/quality/markdown-language/`,
    `.claude/rules/documentation.md`;
  - `messages/*/{firstRun,unknowns}.json`.
  - It must land before S6's sample stubs.
- **S6, review tool:** item 5, with item 11's check. `scripts/design/look/`. It reads S5's
  unknowns.
- **S7, shape and redirects:** items 10 (minus View) and 12.
  - `src/views/project-editor/`, `src/views/project-selector/`, the project-detail grid;
  - `src/views/automations/ui/AutomationsPage.tsx`, `src/views/unknowns/ui/`;
  - `src/app/routes/-site/OrganizationOnly.tsx`, the settings Workshop pane;
  - `messages/*/{automations,atlasGit,notFound,settingsGathered}.json`.
  - It conflicts with S2 on `projectPages.json`, so it lands after S2.

## Owner question

None. The Lead holds the owner's delegation for the six choices above. The remaining calls are
the lead's: Risk 1's branch, and the records listed above.

## Revisions

<!-- One line per change, newest last: what changed and why. An owner decision after the draft is a revision. A reversal of the spec's core is a new spec that names this one in `supersedes`. -->

- 2026-12-14: first draft.
- 2026-12-19: status set to historical. Built: landed as #4514 (usability round: recheck hub, example folder, agent-first path).
- 2026-12-21: `AppNavRail.test.tsx` was removed in the rendered-test trim (decision e8d44581); the rail is checked by the browser specs.
