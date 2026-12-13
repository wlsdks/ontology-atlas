---
title: Overview Two Modes
doc_type: spec
status: superseded
superseded_by: [docs/specs/2026-12-13-overview-developer-first.md]
area: product
date: 2026-12-12
decisions: []
---

# Overview Two Modes

## Person and moment

Two people reach `/{locale}/overview/` from a link and must learn within a
minute whether Atlas is for their folder:

- **Codebase door.** A developer who runs Claude Code or Codex asks what Atlas
  keeps about their code and how the agent reads it
  (`docs/specs/2026-12-11-website-restructure.md`, "Person and moment"); then
  someone learning coding agents, then someone who wants an ontology without one.
- **FDE door.** An engineer inside a customer's organization, for whom "what
  you discover onsite is going to be so different from what was sold"
  (`docs/specs/2026-12-04-organization-folders.md`, "Person and moment"), asks
  whether Atlas keeps who said what and what is late, without code.

Observed: only the owner, 2026-12-12, paraphrased: the rebuilt site still tells
the old story, Atlas now has an FDE mode, and the owner chose one headline for
both and two equal doors, each with a real capture. No visitor of either kind
has been watched; criterion 1 captures one of each.

## Today

Captures named `overview-two-modes/…` were shot on 2026-12-12 from a fresh
`pnpm build` into the session scratchpad.

- **The first screen names only code**: H1 "A Markdown map of your codebase,
  kept by you and your coding agents." (`messages/en/download.json:19-20`,
  `src/views/download/ui/hero/HeroSection.tsx:47-49`) beside the code map
  (`HeroCapture.tsx:17-24`); no catalogue string says "organization", "FDE" or
  "customer" (`today-overview-en-1440-first-screen.png`).
- **Order** (`src/views/download/ui/DownloadPage.tsx:49-76`), measured at
  1440×900 en: hero 65px, `#demo` 1111, `#build` 1914, Harness film 3018,
  `#screens` 3939, `#start` 4977, `#source` 5631, `#faq` 6233, closing 6861,
  end 7655. At 390×844 the hero is 1598px tall (`today-overview-en-390-first-screen.png`).
- **`#screens` shows a retired rail** (Library, Planning, Projects, Changes)
  and a Harness Setup | Architecture switch
  (`today-overview-en-1440-gateway-screens-section.png`); today's code rail is
  Map, Harness, Wiki, Unknowns, Automations, Overview, Agents, Merged, Git,
  Workshop (`codebase/map.en.png`).
- **The lead omits a transfer**: "no account and no backend of its own"
  (`messages/en/download.json:21`), while the app checks
  `ontologyatlas.com/update/latest.json` (`src-tauri/tauri.conf.json:81-85`),
  on by default (`src/features/app-update/model/update-state.ts:66-71`), under
  "Check for updates automatically" (`messages/en/settingsAbout.json:10`).
- **The FDE mode ships** in v2.10.14 (each view's first commit is an ancestor
  of the tag). Its rail: Today, Map, Flow, Organization, Measures,
  Deliverables, Automations, Agents, Git (`src/shared/config/destinations.ts:141`);
  Unknowns is code-only (`:146`). The app calls it "FDE", "A customer
  organization folder. No code is read." (`messages/en/vaultSwitch.json:63-64`).
  No Atlas MCP server attaches; the agent works through "Read the new sources"
  (`docs/features/organization.md:855-860`, `:1488-1500`).
- **FDE captures** on the faked app runtime with the crate's committed answers
  for its fixture folder (`tests/e2e/organization/organization-bridge.ts:8-13`),
  opened from `templates/organization/_template.md` plus one seat:
  `fde/{today,organization-map,flow,organization,measures,deliverables}.{en,ko}.png`,
  `fde/organization-map-refund-threshold.en.png`. The fixture is English, so ko
  mixes Korean chrome with English documents; with no pinned clock, Measures
  drew a value after its Today line. The installed app was not walked.
- **Capture tool**: `--only=hero-map` shoots `map.<locale>.webp`
  (`scripts/download/capture-gateway-screens.mjs:111-119`); its bridge throws on
  every organization command (`gateway-capture/native-bridge.mjs:150-152`).

## Patterns that already worked

1. **One file, a second mode named by its job.** Rasmussen, "Making Figma
   better for developers with Dev Mode", 2023
   (https://figma.com/blog/introducing-dev-mode/): one design file opens in a
   developer workspace, so no group keeps a copy. Fails when people never learn
   the mode exists. Borrowed: one format, two kinds named for the work. New:
   the folder's files decide the kind, never a switch.
2. **Each companion a section of the same shape with its own picture.**
   Obsidian homepage (https://obsidian.md/, read 2026-12-12): the free app,
   then "Sync securely." and "Publish instantly." in one heading style, each
   with a product image. Fails when companions sit low and go unread.
   Borrowed: one shape per mode, a real picture each. New: both on the first screen.
3. **Split by audience only when exclusive and plainly named.** Sherwin,
   "Audience-Based Navigation: 5 Reasons to Avoid It", NN/g, 2015
   (https://www.nngroup.com/articles/audience-based-navigation/): works when
   groups exclude each other, labels say "For …", content is unique and moving
   between them is easy; fails when a visitor fits both or none. Borrowed: a
   "For …" line, unique content, doors that are not gates. New: the doors name
   folder kinds, not job titles alone.
4. **The templated look as a failure mode.** Krebs, "Scoring Show HN
   submissions for AI design patterns", 2026
   (https://www.adriankrebs.ch/blog/design-slop/): icon-topped equal cards and
   pills read as machine-made. Borrowed: doors are a capture and text, no icon or pill.

## Problem and alternatives

Problems, ranked by value to the visitor against cost: (1) the first screen
hides the FDE mode, so an engineer at a customer leaves; (2) the lead omits
the update check, one sentence; (3) `#screens` shows a retired rail, a recapture
that waits on PR #4358 for Harness; (4) `#start` gives only code steps;
(5) no Korean organization sample. (1) and (2) are this slice: they decide
whether the second person stays, and (2) costs one string. (3) is next.

The cause is the first screen's subject, not missing sections: a lower FDE
section would leave the headline false for half the product. What breaks for a
current visitor: the code loop's three beats leave the hero; their content
moves into the Codebase door, and the download is unchanged.

| Option | Value | Usability | Feasibility | Local-first fit |
|---|---|---|---|---|
| A. One headline, two equal doors with captures (owner's choice) | both people see their folder on the first screen | no press needed; scripts off shows both | one new capture entry, one section | unchanged |
| B. Status quo hero, FDE section lower | code visitors keep today's page | FDE visitor must scroll past a code-only claim | cheapest | unchanged |
| C. A Codebase/FDE switch in the hero | one picture at a time, larger | a self-identification press (pattern 3); scripts off shows one mode | state, motion, two copies of the hero | unchanged |

**Recommended: A.** B keeps a headline that is false for the FDE folder. C
hides one mode behind a press and costs motion. A costs picture size: two side
by side are smaller than one, answered by the legibility floor in criterion 4.

## Flow

1. When a visitor opens `/{locale}/overview/`, Atlas shows the headline, the
   lead and the network sentence, beside their platform's download controls,
   and under them the two doors, Codebase then FDE, both titles in a 1440×900
   first view.
2. When the visitor reads a door, Atlas shows its title, its "For …" line, a
   body sentence, three points, one capture and its caption; both doors are the
   same height in a row.
3. When the visitor presses a download control, Atlas does what it does today.
4. When a phone visitor arrives, Atlas leads with *See a sample map* as today,
   and stacks the doors, Codebase first.
5. When a door's picture fails to load, Atlas keeps the frame's size, its alt
   text and its caption, so the door still says what the screen shows.
6. When a Korean, Japanese or Chinese visitor reads the FDE door, its picture
   is the English sample and the caption says so: no translated sample exists.

Page order after this slice: hero (headline, lead, network line, download) →
doors (`#modes`) → facts strip → `#demo` → `#build` → Harness film (unchanged,
waiting on #4358) → `#screens` → `#start` → `#source` → `#faq` → closing →
footer. Only the hero, the doors and one FAQ sentence change.

Layout: from 64rem the hero is headline, lead and network line in seven
twelfths beside the download controls in five; the doors are two equal columns
whose rows align (titles, bodies, points, pictures). Below 64rem all stacks.
Hierarchy is type only: no icon, pill, glow or gradient, and nothing moves.

Captures to commit (webp by `pnpm gateway:capture`, 1336×860 CSS at scale 2):

| `--only` | File | Shows | Crop of the capture |
|---|---|---|---|
| `hero-map` (exists) | `public/gateway/map.{en,ko}.webp` | the code map with *Meaning write safety* open, marked for a recheck | x 706, y 0, width 630, height 489: the concept, its *MCP tool server* neighbour, the panel to *Used by 2* |
| `door-organization` (new) | `public/gateway/organization-map.en.webp` | the Organization Map with *Refund threshold* open: *Who decides* marked *Accounts differ*, claims team lead on paper, finance lead as said, the three quotes | same 630×489 aspect, holding the open document's mark, one *Accounts differ* line and the panel through its first quote; starting viewport 1100×760 |

The new entry renders the app's own Map from the crate's committed answers for
its fixture folder, nothing typed for the picture, with the clock fixed to the
fixture's day, and fails when the open document's mark falls outside the crop.

## States

| State | Web | macOS app |
|---|---|---|
| Mac visitor | `doors.*` under the hero; download as today (`primaryCtaPublished` filled) | Out of scope — the app never shows the Overview |
| Windows x64 visitor | doors; `heroWindowsCta` filled, `trustLineWindows` | Out of scope — same |
| Linux x64, Linux asset in the release | doors; `heroLinuxCta` filled as today | Out of scope — same |
| Linux x64 without an asset, or Arm Linux | doors; `sampleCta` leads, `otherComputers` as today | Out of scope — same |
| Phone or Android tablet | doors stacked, Codebase first; `sampleCta` filled, `githubCta` outline; pictures at column width, captions carry the meaning | Out of scope — same |
| Scripts off | prerendered Mac state; both doors, pictures and captions present | Out of scope — same |
| Reduced motion | identical to the default: the hero and doors have no motion | Out of scope — same |
| Picture fails to load | frame keeps its aspect ratio; `doors.*.alt` and `doors.*.caption` read | Out of scope — same |
| ko, ja, zh page | code picture in ko for ko, en otherwise; FDE picture en for all, `doors.fde.caption` names the English sample | Out of scope — same |
| Text zoom 200% | doors stack before any line clips | Out of scope — same |

## Copy

Korean, Japanese and Chinese: `pnpm docs:language` keeps them out of `docs/`,
and this branch changes no catalogue, so the Korean draft travels in the pull
request and the building slice writes every key to `messages/{en,ko,ja,zh}/download.json`.
The slice deletes `heroTitleLine1`, `heroTitleLine2`, `heroLead`, `loop.*` and
`heroCapture.*` in all four.

| Key | Where | English |
|---|---|---|
| `hero.titleLine1` / `titleLine2` | H1, one sentence in two lines | One Markdown folder, / kept by you and your coding agents. |
| `hero.lead` | under the H1 | Atlas is a desktop app for a folder of plain Markdown files about your code or about a customer's organization. It draws the folder as maps and screens on your computer, and your coding agent reads and writes the same files. |
| `hero.network` | under the lead, secondary ink | Atlas has no account and no backend of its own. A coding agent you connect talks to its own provider, and the app asks ontologyatlas.com whether a newer version exists unless you turn off Check for updates automatically. |
| `doors.label` | the doors' list name | Two kinds of folder |
| `doors.code.title` | door title | Codebase |
| `doors.code.for` | under it | For a developer who works with Claude Code or Codex |
| `doors.code.body` | body | An atlas folder in your repository holds one Markdown file per concept: what a part of the code does, why it is built that way, and what depends on it. |
| `doors.code.points.map` | point 1 | Map: the concepts drawn on your computer. When code changes after its concept was written, the map marks that concept for a recheck. |
| `doors.code.points.mcp` | point 2 | MCP: Claude Code or Codex reads the same folder while it works, to find which concept a file belongs to and what depends on it. |
| `doors.code.points.decide` | point 3 | You decide what a concept means. Each change is an ordinary Markdown diff you commit with the code. |
| `doors.code.alt` / `caption` | picture | the text of today's `heroCapture.alt` / `heroCapture.caption`, unchanged |
| `doors.fde.title` | door title | FDE |
| `doors.fde.for` | under it | For a forward deployed engineer working inside a customer's organization |
| `doors.fde.body` | body | An organization folder holds how the customer actually works. Your coding agent reads your notes and the documents they hand over and writes claims, each keeping whether it was written, said or seen, when, and the exact words. No code is read. |
| `doors.fde.points.today` | point 1 | Today: what to check first each morning, which promises fall due, and whom to ask what. |
| `doors.fde.points.map` | point 2 | Map, Flow and Organization: who decides, does and promises what, how a piece of work really runs, and where accounts differ or nobody knows yet. You rule which account stands. |
| `doors.fde.points.deliver` | point 3 | Measures and Deliverables: whether each goal's number has moved, and drafts your coding agent writes with each line citing the folder. |
| `doors.fde.alt` | picture | The Atlas Map of a sample organization folder with the Refund threshold decision open. Who decides is marked Accounts differ: the claims team lead on paper and the finance lead as said, each with the quote it rests on. |
| `doors.fde.caption` | under it | A sample organization folder, in English. The claims manual says the claims team lead approves a refund above the threshold; the claims lead said the finance lead signs, so the Map marks the two accounts as differing. |
| `faq.items.privacy.updates` | after `faq.items.privacy.a`, and in the FAQPage JSON-LD | The app also asks ontologyatlas.com whether a newer version exists; turn off Check for updates automatically in Settings to stop that. |

## Edge cases

- **Count**: always two doors; they stay equal at the longest string, the
  Korean `doors.fde.body`. **First run**: a first visit is the default state.
- **Hangul input, moved folder, two edits**: none — the page has no field,
  opens no folder and writes nothing.
- **Offline**: once loaded, a missing picture follows "Picture fails to load".

## Out of scope

- Re-capturing `#screens` and its rail: it waits on #4358 for Harness (Later 1).
- FDE steps in `#start` and a guide chapter on organization folders: neither
  exists to link to yet (Later 2).
- A Korean organization sample folder: no Korean fixture exists (Later 3).
- A browser sample of an organization folder: its screens need the crate,
  which only the app runs (`docs/features/organization.md:38-42`).
- Any platform CTA, trust line or release-fact logic: the brief holds them.

## Acceptance criteria

1. **The moment, captured.** After the build, `pnpm ui:look` style captures of
   `/en/overview/` and `/ko/overview/` at 1440×900 and 390×844; then one
   developer using a coding agent and one engineer who works at customers, both
   new to Atlas, each say which door is theirs and what that folder holds.
   Fails on a wrong answer or over a minute. Checked by a recorded walk on the PR.
2. **Structure.** Given the prerendered `/en/overview/` with scripts off, the H1
   is `hero.titleLine1` + `titleLine2`, and a list named `doors.label` holds
   exactly two doors, Codebase then FDE, each with an `img` with non-empty alt
   and a `figcaption`; no catalogue holds `heroLead` or `loop`. Checked by
   `src/views/download/ui/DownloadPage.test.tsx` and `tests/e2e/gateway/download-still.spec.ts`.
3. **Equal doors on the first screen.** At 1024, 1440 and 1920 wide the doors'
   boxes and pictures differ in height by at most 1px; at 1440×900 both titles
   and the top 200px of both pictures are in the first view. Checked by a new
   `tests/e2e/gateway/overview-doors.spec.ts`.
4. **Legible pictures.** At 1440 each picture is drawn at 0.8 or more of its
   crop's CSS width, and `pnpm gateway:capture -- --only=door-organization`
   exits 1 when the open document's mark is outside the crop. Checked by
   `overview-doors.spec.ts` and `scripts/download/gateway-capture/gateway-capture.test.mjs`.
5. **Honest network line.** On every platform state, `hero.network` is under
   the lead, and the FAQ answer and its JSON-LD include
   `faq.items.privacy.updates`. Checked by `DownloadPage.test.tsx` and
   `FaqSection.test.tsx`.
6. **Platforms unchanged.** For the Mac, Windows, Linux x64 with and without an
   asset, Arm Linux and phone fixtures, the hero's controls equal today's.
   Checked by `download-choice.test.ts` and `visitor-platform.test.ts`, unedited.
7. **Budgets and stills.** `en/overview` first load stays within 462 KB brotli
   (build report); both door pictures together are at most 340 KB;
   `download-text-zoom.spec.ts`, `download-still.spec.ts` (scripts off and
   reduced motion) and `tests/e2e/typography/cjk-locale-sweep.spec.ts` pass.
8. **Recovery.** Given the FDE picture answers 404, the door keeps its height,
   shows its alt text, title, points and caption, and the other door is
   unchanged. Checked by `overview-doors.spec.ts`.

## Risks

1. **Code developers download less** because the first screen now speaks to
   two people. Probe: macOS DMG totals 14 days before and after deploy (517
   across all releases on 2026-12-12, from the 1baf33c8 baseline); at these
   counts the walk in criterion 1 is the real check.
2. **"FDE" reads as jargon** and visitors cannot tell which door is theirs
   (pattern 3). Answer: the "For …" line spells it out; probe: criterion 1's walk.
3. **The FDE picture goes stale** as the Organization Map changes, as
   `#screens` already did. Answer: the picture is shot by the capture tool
   from the crate's committed answers and fails when its crop misses the open
   document; probe: re-run `gateway:capture` in each release walk.

## Later

1. **Re-shoot `#screens` with both rails**, code and organization, once #4358
   lands, because its pictures show a retired rail.
2. **FDE steps in `#start` and a guide chapter**, when the first FDE visitor
   asks how to begin.
3. **A Korean organization sample** for the ko picture, when a Korean FDE
   visitor reads the page.
4. **Harness film re-shot** after #4358, if its Setup screen changes.

## Owner question

None. Two calls are decided and reversible: the FDE picture is the
Organization Map with an open decision, not Today, because it reads at door
size and parallels the code picture (swap the `--only` entry to reverse); the
FDE door names the six tabs its rail shows, and Unknowns stays with code
because the organization rail has no Unknowns (`destinations.ts:141`), while
"nobody knows yet" carries the idea (add a line to reverse).

## Revisions

- 2026-12-12: first draft.
- 2026-12-12: the build went past "only the hero, the doors and one FAQ sentence": the chapter and block rhythm with `SectionRankContext`, `--text-hero-xl`, the Harness tab left out of `#screens`, `step-scenes.tsx` deleted, the HarnessFilm title size, and the `.gateway-facts` engraving removed. The website motion decision (8f761cc3) and the owner's Download readability ask cover them.

- 2026-12-13: Later 1 in part: the six captures `#screens` and the READMEs
  show were re-shot on the current code rail (no Planning tile, no Automations tile),
  and the capture script follows the routes that moved (Overview's project
  detail, the Merged period bar). Organization-rail captures remain.

## Appendix: decision record input

**Why**: owner, 2026-12-12: the website still tells the code-only story though
Atlas ships an organization folder for forward deployed engineers; the owner
chose two modes side by side under one headline.
**Prior**: supersedes in part 1baf33c8 (2026-12-12, Overview hero): its
headline, its hero capture's place and the three loop beats give way to one
headline for both kinds and two doors; its route, CTAs, platform logic and
`#demo` stand. Follows 4a783c06 (a second kind of folder) and 5a4fcec5 (four
site tabs), both unchanged.
**Decision**: the Overview headline is "One Markdown folder, kept by you and
your coding agents.", the lead names both kinds and the update check, and two
equal doors follow, Codebase and FDE, each with a real capture shot by
`pnpm gateway:capture` (`hero-map`, `door-organization`).
**Dissent**: a first screen for two people may convert fewer of the larger
group, the developers; the generic headline is less concrete than "a Markdown
map of your codebase".
**Falsifier**: in the recorded walk a visitor cannot pick their door or say
what its folder holds within a minute; or macOS DMG downloads over the 14 days
after deploy fall below the 14 days before.
**Owner**: asked for the change and chose the layout on 2026-12-12; the walk is
theirs to judge.
