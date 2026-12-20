---
title: Website Restructure
doc_type: spec
status: historical
area: product
date: 2026-12-11
decisions: [5a4fcec5-c01e-4fed-8396-46f2eaf3fdd7]
---

# Website Restructure

## Person and moment

A developer who runs Claude Code or Codex follows a README or post link to the
website and wants three answers before installing: what Atlas does, which file
fits this computer, and whether that file is the one the project built. Next
come someone learning coding agents, then someone who wants an ontology without
one.

Observed: only the owner, 2026-12-11, translated: "I want to rebuild the
download page entirely", picking four goals: clear per-platform downloads
(Apple Silicon, Windows x64 beta, Linux x64 deb/rpm/AppImage); a first screen
that explains the product; a rethought film; release facts "the way Orca does"
(version, changes, checksums, verifying the build record). Also "motion
graphics too" and pages "properly separated" by top tabs. No visitor has been
captured; criterion 1 captures one.

## Today

- **One page is the whole site.** A browser at `/{locale}/` goes to
  `/{locale}/download/` (`src/i18n/boot-script.ts:33`), the indexed home
  (`docs/features/gateway.md:16`), which stacks nine sections from hero to
  closing download (`src/views/download/ui/DownloadPage.tsx:50-74`). Its height
  and box count were not measured.
- **Top bar.** Brand, Guide, Changelog, GitHub, X, LinkedIn, language, and no
  Download (`src/widgets/gateway-chrome/ui/GatewayNav.tsx:62-180`); Changelog is
  hidden on `/download` (`:113`) and both links below `sm` (`:105`).
- **Platforms.** `mac`, `windows` or `handheld`; Linux and Android tablets count
  as Macs (`src/views/download/lib/release/visitor-platform.ts:6-9`), and the
  static paint is a Mac's (`:12-14`).
- **Release facts.** v2.10.14 (2026-12-10T21:57Z): one DMG, one EXE with
  `signed: false`, each with its SHA-256
  (`src/views/download/model/macos-release.generated.ts:55-89`), shown cut to
  8…8 characters (`src/views/download/lib/release/release-fact-rows.ts:61-67`).
- **Build record.** Since 2026-12-11 the release attests every DMG, updater
  archive, EXE and `.mcpb` (`.github/workflows/release-macos.yml:978-1010`,
  change `a6e4bd7a`). No tag contains `03979a8745`, so v2.10.14 has none, and no
  `messages/en` string mentions attestation.
- **Downloads, 2026-12-11** (`gh api …/releases`): v2.10.14 DMG 6, EXE 5, each
  `.sha256` 8; the eight releases before it had 6 to 14 installer downloads each.
- **Changelog.** `/changelog` renders the English changelog in every locale
  (`src/views/gateway-doc/model/changelog.ts:6`). Releases are records with a
  version, date and title (`docs/records/releases/v2.10.14.md`, one of 67).
- **The film** draws the bundled vault live (`docs/features/download.md:40`). A
  vault edit failed four film cases, so `494ef7716d` pinned the tests to a
  frozen graph while the page still draws today's vault. A fix is open on
  `fix/film-map-layout-live-vault`; its outcome is unknown.
- **In the app**, `/guide` and `/changelog` render (`docs/ARCHITECTURE.md:315`,
  `:322`) with `GatewayNav` (`src/views/gateway-doc/ui/GatewayDocPage.tsx:100`).
- **Vault.** `capabilities/desktop-download-decision` describes one page.

## Patterns that already worked

| Pattern | Mechanism and why it worked | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| Orca's split site ([orca.dev](https://orca.dev/), [/download](https://orca.dev/download), [/changelog](https://orca.dev/changelog), read 2026-12-11) | Home, Download and Changelog are separate pages. The bar names Docs and Changelog and keeps Download at the right. Changelog entries carry a date, a title, a version link and 2-3 bullets. | No OS detection. Five equal buttons, and no checksum or verification anywhere: the owner's "the way Orca does" is true only for version and changes. | separate pages; a dated, titled release entry | checksums and the build record, which Orca does not show |
| Zed download and releases ([zed.dev/download](https://zed.dev/download), [/releases/stable](https://zed.dev/releases/stable), read 2026-12-11) | The download page shows version, channel, date and "View changelog". Each release entry carries its own per-OS files. | Linux gets only a `curl \| sh` line; no checksum. | version and date beside the buttons; one link to that release's changes | the release title from the committed record |
| KeePassXC download ([keepassxc.org/download](https://keepassxc.org/download/), read 2026-12-11) | Every primary file links its SHA-256 digest and signature, plus a "Verifying Signatures" page. | Links without steps; most people skip them. | a digest beside every file, one place for checking | the full hash shown with a copyable command for the visitor's OS |
| GitHub artifact attestations ([docs](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations), 2026) | `gh attestation verify <file> -R owner/repo` ties a file to the workflow run and commit that built it. | It needs the GitHub CLI, and a release made before attesting has none. | the command, shown only for a file that has a record | the page says plainly when a release predates records |
| Ghostty's ghost ([flaviocopes.com/ghostty](https://flaviocopes.com/ghostty/), 2026) | The homepage animation is a fixed sequence of frames; the same frames play as `ghostty +boo`. Assumption: it is authored once, not computed from live data. | It shows the brand, not the product. | motion drawn from fixed, reviewed input | applied to the film, not to the download (Later 1) |

Obsidian ([obsidian.md/download](https://obsidian.md/download), read 2026-12-11)
labels a lesser-supported build ("Community maintained"); Atlas's "Beta" chip
borrows that. No peer's wording, layout, art or brand is reused.

## Problem and alternatives

The owner's four goals, ranked by value to the person against cost:

1. **Per-platform files**: highest value (Linux slice B waits on it; a Linux
   visitor gets the DMG today), medium cost.
2. **Separate pages**: carries 1 and 3, asked for by name; medium cost.
3. **Release facts and checks**: medium value, low cost; the data exists.
4. **First-screen explanation**: high value, but no one has seen which words
   fail, so it starts with a capture (Later 1).
5. **Film**: fragile and costly; it joins 4.

Slice 1 is 1 to 3. It moves today's landing whole and gives downloads a page of
their own. The four goals share one cause: one page serves both "what is it"
and "get the file". Each new platform or fact lengthens the scroll between
them, which is what the falsifier of 2026-07-28 watches (`docs/DECISIONS.md:4568`).

| Option | Value | Usability | Feasibility | Local-first | Verdict |
|---|---|---|---|---|---|
| **A. Four top tabs: Overview, Download, Changelog, Guide** | each goal gets a page; the file is one press from anywhere | the owner's own model; a tab always says where you are | one `_site` route, the bar, the canonical | static, nothing new leaves | **chosen** |
| B. Status quo plus an anchored bar on `/download` | no route or link changes | anchors scroll inside a long page, which is not the separation asked for | cheapest | same | lost: goal 2 unmet; the page stays as long as today |
| C. Product landing, Download as a button at the bar's right (Orca, Zed) | same route map as A | Overview is the brand mark, not a tab | same as A | same | lost: a filled button in the bar is a second filled control on every page (2026-08-08, `docs/DECISIONS.md:5054`) |

**Layouts for mockups.** The bar is 64px at 1440 and 56px at 390; pages fill a
1040px column at 1440.

- **A, 1440.** Bar: compass and "Ontology Atlas" left; four tabs centred, the
  current one underlined 2px; GitHub with its committed star count and the
  language switch right. `/download`: H1; release line (tag · date · "What
  changed in v2.10.14"); one-line lead; one row of three equal cards (macOS,
  Windows, Linux: name, status chip, requirement line, file buttons), the
  visitor's card ringed "This computer"; "Check your download": a file table
  (name, size, full SHA-256, Copy), a macOS/Windows/Linux segmented control set
  to the visitor's OS over two command blocks; one line of other ways in;
  footer. At most 2000px tall. `/overview` is today's landing, unchanged.
- **A, 390.** Bar: compass, language, GitHub; a sticky second row of four equal
  tab segments (about 86px). `/download`: the handheld note leads on a phone;
  cards stack in fixed order; each file is a block whose hash wraps as 2 × 32
  characters; commands scroll sideways inside their block.
- **B, 1440 and 390.** Today's bar with Product, Download, Releases and FAQ as
  anchors; cards and checks become `/download`'s second section, films after.
  At 390 the anchors scroll sideways.
- **C, 1440 and 390.** A's pages; the bar holds the compass, Guide, Changelog
  and a filled "Download" button at the right. At 390 the links fold into a
  menu and the button stays.

**Route map (A and C).** No route on `.claude/rules/forbidden.md`'s retired
list returns. The builder updates `docs/ARCHITECTURE.md` and its feature files
in the slice's own commit.

| Address | Today | After slice 1 |
|---|---|---|
| `/{locale}/` in a browser | sent to `/download/` | sent to `/overview/` |
| `/{locale}/overview` | none | new `_site` route: today's landing; the indexed home at priority 1; FAQ JSON-LD |
| `/{locale}/download` | the landing | the download page; `SoftwareApplication` JSON-LD; indexed |
| `/download#faq`, `#screens`, `#demo`, `#source` | sections | forwarded to `/overview#…` |
| `/changelog`, `/guide`, `/guide/[segment]`, `/sample`, app-only page, 404 | `GatewayNav` | the tab bar; no address changes |

The landing cannot sit at the bare `/{locale}/`: that address is the app's
`_app` index (`src/app/routes/$locale/_app/index.tsx:18`).

**Prior decisions.**

- **Overturned: 2026-07-28 "the map is the page"** (`docs/DECISIONS.md:4568`):
  the download is its own page and draws no map; its 2000px falsifier is
  criterion 6.
- **Kept, narrowed: 2026-07-28 "gateway-style landing"** (`:4595`): top bar, no
  rail, one filled control per page; "the hero holds the CTA" holds on
  `/overview`, the visitor's card holds it on `/download`. Falsifier: a visitor
  cannot find their file from either page.
- **Kept: c5fa907d**, moved to `/overview` unchanged with its falsifier; and
  ce69837e, b00a0928, 36af7b02 and 1a879ed6, the last now covering both pages.
- **Overturned: 2026-10-03 canonical `/download`** (`docs/features/gateway.md:16`):
  the home is `/overview`.

**Film direction (Later 1, decided now for mockups).** The film draws a
committed graph snapshot a person refreshes on purpose, so its label and line
tests judge exactly what ships (c5fa907d's committed-count pattern). Rejected:
the live vault, which breaks on vault edits (`494ef7716d`), and a video, which
loses crisp text in four languages and the reduced-motion still.

## Flow

1. When a browser opens `/{locale}/`, Atlas sends it to `/{locale}/overview/`,
   today's landing, with Overview the current tab.
2. When the visitor presses Download, the underline travels there. Their card
   wears the "This computer" ring and holds the page's one filled button; on
   Linux, three equal outline buttons in the order deb, rpm, AppImage.
3. When they reach "Check your download", their OS's commands sit under the file
   table; Copy puts one on the clipboard and says Copied.
4. When a file has no build record, its row reads `check.recordNone`, and the
   block names the release instead of a command that would fail.
5. When detection guesses wrong (Chrome's reduced user agent says `x86_64` on
   Arm Linux; iPadOS reports a Mac), every card is still on screen in the same
   order. Nothing hides behind the guess.
6. When release facts are missing or older than the newest release, the release
   check fails the deploy; a page that ships unpublished says
   `download.factUnpublished` on each card and keeps the sample and source links.

## States

| State | Web | macOS app |
|---|---|---|
| Mac visitor | macOS card ringed; `filesCtaDmg` filled; the others outline | Out of scope — the app offers no download |
| Windows visitor, EXE present | Windows card ringed; `windowsUnsignedNote` above the filled `filesCtaExe`; `statusBeta` chip | Out of scope — same |
| Windows asset absent | Windows card: `notInRelease`; sample and source links | Out of scope — same |
| Linux x64 visitor, Linux asset present | Linux card ringed; `linuxDebCta`, `linuxRpmCta`, `linuxAppImageCta` equal and outline; `linuxAppImageNote`; FAQ `linux` on `/download` | Out of scope — same |
| Linux x64 visitor, no Linux asset | `download.otherComputers` leads with the sample map; Linux card: `notInRelease`; Mac and Windows outline | Out of scope — same |
| Arm Linux visitor | `otherComputersWithLinux` once a Linux asset exists, else `download.otherComputers`; no card ringed | Out of scope — same |
| Phone or Android tablet | `downloadFiles.handheld` leads; all cards outline, none ringed | Out of scope — same |
| Release has no build record | the file rows read `check.recordNone`; the block shows `check.recordMissing` | Out of scope — same |
| Unpublished release | each card `download.factUnpublished`; no hash rows | Out of scope — same |
| Scripts off | prerendered Mac ring, all cards, full hashes; the commands show the macOS tab | Out of scope — same |
| `/overview` hero | Mac and Windows as today; Linux x64 with an asset: filled `download.heroLinuxCta` opens `/download`'s Linux card; Linux without one, Arm or handheld: the sample map leads; `heroAllFiles` under every CTA | Out of scope — same |
| Tab bar | four tabs; current has `aria-current="page"` | on `/guide` and `/changelog`: Guide and Changelog only, never Overview or Download |

## Copy

English only: `pnpm docs:language` keeps Hangul out of `docs/`, so the Korean
draft travels in the pull request, and the rendering slice writes every key to
`messages/{en,ko,ja,zh}/`. The Linux keys keep their English from
`docs/specs/2026-12-11-linux-release.md`, "Copy".

| Key | Where | English |
|---|---|---|
| `gatewayNav.overview` | tab | Overview |
| `gatewayNav.download` | tab | Download |
| `gatewayNav.tabsLabel` | the tab row's accessible name | Site pages |
| `downloadFiles.title` | H1 | Download Ontology Atlas |
| `downloadFiles.release` | release line | {tag} · released {date} |
| `downloadFiles.releaseChanges` | link after it | What changed in {tag}: {title} |
| `downloadFiles.lead` | under the H1 | Free and open source, with no account. Pick the file for your computer; you can check each file below before you open it. |
| `downloadFiles.thisComputer` | ring label | This computer |
| `downloadFiles.statusRelease` / `statusBeta` | chip | Release / Beta |
| `downloadFiles.macRequires` | macOS card | Apple Silicon (M1 or later) · {min} or later |
| `downloadFiles.windowsRequires` | Windows card | x64 · {min} or later |
| `downloadFiles.filesCtaDmg` / `filesCtaExe` | buttons | Download .dmg / Download .exe |
| `downloadFiles.windowsUnsignedNote` | above the EXE button | This beta is not signed yet, so SmartScreen may warn. Choose More info, then Run anyway. |
| `downloadFiles.notInRelease` | card without a file | {tag} has no {platform} file. Until one ships, <sample>see a sample map</sample> or <guide>run the MCP server from the source code</guide>. |
| `downloadFiles.handheld` | lead note on a phone or tablet | The app installs on a computer, not on this device. Here you can <sample>see a sample map</sample>; the files below are for your computer. |
| `downloadFiles.overviewLink` | under the lead | What Atlas does |
| `downloadFiles.check.title` | section H2 | Check your download |
| `downloadFiles.check.lead` | under it | Both checks are optional. The checksum shows the file arrived unchanged. The build record shows that GitHub built it from this repository's release workflow. |
| `downloadFiles.check.columns` | table head | File · Size · SHA-256 · Build record |
| `downloadFiles.check.recordYes` / `recordNone` | table cell | Recorded / None |
| `downloadFiles.check.checksumStep` | block 1 | 1. Run this in {shell} and compare the result with the SHA-256 in the table. |
| `downloadFiles.check.shell.mac` / `.windows` / `.linux` | {shell} | Terminal / PowerShell / a terminal |
| `downloadFiles.check.recordStep` | block 2 | 2. With the GitHub CLI installed, run this. It prints the workflow run and commit that built the file, and fails for a file changed since. |
| `downloadFiles.check.recordMissing` | block 2 without records | {tag} was published before each file got a build record, so only the checksum applies to it. |
| `downloadFiles.copy` / `copied` | button | Copy / Copied |
| `downloadFiles.copyFailed` | after a refused clipboard | Could not copy. Select the command and copy it by hand. |
| `download.heroAllFiles` | `/overview` hero, under the CTA | All files and checksums |

Commands are not translated:

- macOS: `shasum -a 256 ~/Downloads/<file>`
- Windows: `Get-FileHash "$HOME\Downloads\<file>" -Algorithm SHA256`
- Linux: `sha256sum ~/Downloads/<file>`
- Build record: `gh attestation verify ~/Downloads/<file> --repo wlsdks/ontology-atlas`

`<file>` is the file name from the generated release facts.

## Motion

| What moves | Why | Token | Reduced motion |
|---|---|---|---|
| The tab underline travels to the new tab and the page below cross-fades, as a cross-document view transition where the browser has one | the four pages are siblings, and the eye follows the press | `--motion-base` on `--motion-ease` (the route-transition limit) | the new page appears at once |
| The "This computer" ring: one light circles the card's edge by `transform` and sleeps off-screen | marks the card without a second filled button; the showcase motion asked for | one turn per `calc(var(--motion-expressive) * 10)`; light from a new `--site-ring-*` token | the ring is drawn whole and still |
| The OS control's indicator slides between segments | the command blocks change with it | `SPRING.control` | jumps |
| Copy becomes Copied by cross-fade, then returns | confirms the clipboard | `--motion-fast` in, back after `--motion-choreography` | swaps at once |

`/download` has no entrance motion: its first frame is its final frame. The
footer's pause stops the ring, and `/overview` keeps today's motion.

## Edge cases

- **Counts.** 2 files today, 5 once Linux ships: at most 5 rows, no paging.
- **First visit.** No state is kept; the OS guess is fresh on every load.
- **Hangul.** Four tabs fit as equal segments at 320px in every locale, or the
  row scrolls sideways. Hashes and commands stay `font-mono`.
- **Moved address.** Old `/download#faq`-style links forward; other hashes stay.
- **Unreadable release facts.** No runtime read: the build fails (Flow 6).
- **Two edits at once.** Not applicable; the site takes no input.
- **Offline.** No offline copy (`docs/FEATURES.md:233`); a saved page keeps its
  hashes and commands.
- **Clipboard refused.** `copyFailed` shows; the command stays selectable.

## Out of scope

- **The Overview's first screen and the film** (Later 1) and **the changelog by
  release** (Later 2).
- **Package managers, Arm Linux and Intel Mac:** Linux spec Later 1 and 2;
  record `d7a8ee52`.
- **The `.mcpb` bundle on `/download`:** the guide owns MCP setup.
- **A live star count or release check from the browser:** c5fa907d forbids a
  third-party call before the visitor chooses.

## Acceptance criteria

1. **The moment, captured.** Before building, `pnpm ui:look` captures
   `/download` at 1440×900 and 390×844 for Mac, Windows and Linux user agents;
   afterwards `/overview` and `/download` the same way. One developer who has
   not seen Atlas then says what it does, which file fits their computer and how
   to check it. Fails when an answer is wrong or takes over a minute. Checked
   by the captures and a recorded walk on the pull request.
2. **Routes.** Given a browser at `/en/`, then it lands on `/en/overview/`;
   `/en/download/` is the download page; the sitemap lists `/overview` at
   priority 1 as the canonical home; `/download#faq` forwards to
   `/overview#faq`. Checked by `tests/e2e/gateway/site-prerender.spec.ts` and
   `pnpm seo:check`.
3. **Tabs.** Given any site page, then four tabs show and the current one has
   `aria-current="page"`; given the installed app at `/guide`, only Guide and
   Changelog show. Checked by `GatewayNav.test.tsx`.
4. **Platforms.** Given each user agent and release fixture: Mac fills the DMG;
   Windows fills the EXE with `windowsUnsignedNote` before it; Linux x64 with a
   Linux asset shows three equal outline buttons (deb, rpm, AppImage) and no
   filled DMG, and the `/overview` hero shows `heroLinuxCta`; Linux x64
   without one leads with `download.otherComputers` on both pages; Arm
   Linux rings no card; an Android tablet gets `downloadFiles.handheld`; FAQ
   `linux` exists only with a Linux asset. Checked by `visitor-platform.test.ts`
   and `download-choice.test.ts`.
5. **Release facts.** Given v2.10.14, then the page shows the tag, the date, the
   release record's title linked to its changelog entry, full hashes equal to
   the generated module, `recordNone` on every row and `recordMissing`. Given a
   fixture with records, the command shows only for recorded files. Checked by
   `release-fact-rows.test.ts` and the release-facts generator's test.
6. **Size.** `/download` at 1440×900 is at most 2000px tall and its first load
   within 462 KB brotli (a6840418). Checked by a new
   `tests/e2e/gateway/download-files.spec.ts` and the build budget.
7. **Motion.** The tab transition stays within `--motion-base`; the ring pauses
   off-screen and under the footer's pause and stands still under reduced
   motion; scrolling either page drops at most 2% of frames, none over 50 ms.
   Checked by the `reduced-motion-equivalent` contract and
   `download-scroll-budget.spec.ts`.
8. **Recovery.** Given a wrong guess (Arm Linux reporting `x86_64`), then every
   card and file stays reachable in the same order; with scripts off, all cards
   and full hashes are present. Checked by `download-still.spec.ts`.

## Risks

1. **Inbound links and search land on a page without the story.** Answer:
   `overviewLink` under the lead; the canonical home moves explicitly. Probe:
   Search Console impressions for both pages, 14 days before and after.
2. **Downloads fall once story and button sit on two pages.** Answer: the
   Overview hero keeps its detected button. Probe: installer downloads for three
   releases after deploy against the eight before (6-14 each); at these counts
   only a drop to zero signals, so criterion 1's walk is the real check.
3. **A build-record command fails for a visitor**, for example when promotion
   changed a file's bytes. Answer: the generator looks attestations up by the
   file's digest, not its name, and shows the command only on a match. Probe:
   run it on each published file during the release walk.

## Later

1. **Overview first screen and film:** capture a first-contact walk, rewrite the
   hero as the loop in three beats, move the film to a committed snapshot. Next
   once slice 1 lands.
2. **Changelog by release** with each release's files and hashes. Next when a
   visitor asks for an older file.
3. **Arm Linux card** and 4. **package-manager lines:** with Linux spec Later 1
   and Later 2.

## Owner question

None. The choice among A, B and C goes to the lead's mockup review. A is
recommended: it is the owner's own model and keeps one filled control per page.
Reversing to C changes only the bar; to B, it drops the `/overview` route.

## Revisions

- 2026-12-11: first draft. It takes over the website part of the Linux spec's
  slice B (criterion B3 and its website States rows).
- 2026-12-11: the owner chose option A. Mockups measured the corrections that
  follow, and they override the text above:
  - Tabs are content-width segments sharing the row (`flex: 1 1 auto`, 6px
    side padding), not equal ones. English overflows an equal segment at 320
    and Japanese already at 390.
  - Each Linux button puts its distribution hint on a second `text-label` line,
    at least `--touch-target-min` tall, so all three stay equal and none clips.
  - The Linux card sets the row height; the Mac and Windows cards keep the
    space below their button.
  - Below `sm`, commands wrap (`pre-wrap`, `overflow-wrap: anywhere`) instead
    of scrolling, because the varying part is the file name at the end.
  - Linux shows one checksum line and one build-record line per file, each
    with its own Copy.
  - The release line prints the GitHub release's `publishedAt` day in UTC. The
    bar's star count reuses `repo-facts.generated.ts`. A platform card shows
    no status chip when the release has no file for it.
- 2026-12-11: the owner asked that the site read less machine-generated. This
  overrides the motion and decoration above:
  - No travelling light and no glow. The visitor's card is marked by a plain
    1px `--color-border-strong` outline and the "This computer" label; no
    `--site-ring-*` tokens are added. Criterion 7 drops its ring clause.
  - No ambient gradient behind the hero or the page; flat surface colours only.
  - Show the real product, not abstractions: the Overview hero uses a real
    capture of the app's map on Atlas's own vault, with crisp text, and no
    decorative icon grid.
  - Copy states specific facts (file names, sizes, versions, what Atlas reads
    and writes) and avoids generic claims ("powerful", "seamless", "supercharge").
  - Hierarchy comes from type, spacing and alignment. Not every block is a
    card: the release line, the verify table and the other-ways line sit on the
    page surface.
  - Motion is limited to what carries state: the tab underline, the OS
    control's indicator and Copy → Copied.
- 2026-12-11: craft rules from public references. Krebs, "Scoring Show HN
  submissions for AI design patterns", 2026
  (https://www.adriankrebs.ch/blog/design-slop/), measured the templated
  look; ghostty-org/website (MIT) and SQLite's download page show the
  fact-first alternative. The builder follows these on every page:
  - Download is generated from the release manifest: per file the name,
    version, date, size, full SHA-256 and minimum OS. Nothing is typed by hand.
  - Monospace is only for facts (versions, dates, sizes, hashes, paths,
    commands). No all-caps or monospace eyebrow labels above sections.
  - Body text is high-contrast, not mid-grey on dark. Indigo marks links and
    the one primary action only.
  - Prose runs at most `65ch`.
  - Overview avoids the measured tells: a centred hero with a pill badge, a
    stats banner, icon-topped equal feature cards, coloured card edges, glass
    and large glows. It uses one dominant real capture in an uneven split
    (about 5/12 text, 7/12 capture).
  - Nothing animates on load. Interaction motion stays under 300 ms, and
    keyboard actions do not animate.
  - Missing states are designed: no file for this platform yet, scripts off,
    and the 404 page.
  - Before launch, run Krebs's public scanner against a preview, and fix what it
    flags.
- 2026-12-11: the owner asked that the site follow December 2026 practice.
  Public trend and platform sources were reconciled with the craft rules above.
  Main sources: Bubble, "Web Design Trends 2026", 2026-07
  (https://bubble.io/blog/web-design-trends/); Webflow, "8 web design trends to
  watch in 2026", 2025-12 (https://webflow.com/blog/web-design-trends-2026);
  web.dev, "Interop 2026" (https://web.dev/blog/interop-2026).
  - Adopted:
    - Each Guide step and each changed-UI Changelog entry carries an
      uncropped real capture.
    - TL;DR-first copy.
    - Pretendard Variable at chosen weights.
    - `text-wrap: balance` on headings and `pretty` on body.
    - Cross-document View Transitions between the four tabs: under 300 ms,
      progressive, with the reduced-motion opt-out. This is the tab cross-fade
      above, using `@view-transition`.
    - Layout rows of varied widths.
    - `@starting-style` with `popover` or `<dialog>` for user-opened
      disclosures.
    - The Changelog as a dated, anchored product page.
  - Skipped:
    - Indigo in any gradient or gradient text.
    - A centred hero followed by icon cards and a stats strip.
    - Scroll-reveal fades. A thin reading-progress line in Guide is the only
      scroll-driven motion allowed.
    - Glass, `backdrop-filter` chrome and bento grids.
    - Brutalist, Y2K or 3D styling.
  - Not relied on: anchor positioning (not Baseline in December 2026).
- 2026-12-12: Later 1 built without its first-contact walk
  (`docs/records/decisions/2026-12-12-overview-hero-sentence-and-capture-1baf33c8-6036-407e-b302-51a24a43c0a8.md`).
  - The hero is one sentence, the platform's download and a still capture of
    the map on this repository (`pnpm gateway:capture -- --only=hero-map`),
    with the loop in three beats under it.
  - The film direction above is overturned: the drawn film is removed and the
    committed 37-second recording takes its place as `#demo`, with a pause
    beside its heading. The still capture carries the crisp text.
  - Prose columns are capped at `40rem`, not `65ch`: under reduced motion a
    `ch` width changes when the web font loads, and that change counts as a
    transition.
- 2026-12-19: status set to historical. Built: option A shipped and Later 1 built 2026-12-12; cited by docs/features/download.md.
- 2026-12-21: `GatewayNav.test.tsx` was removed in the rendered-test trim (decision e8d44581); the navigation criterion is checked by the website browser specs.
