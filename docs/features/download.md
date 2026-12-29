---
title: Download
doc_type: feature
status: current
area: release
routes: [/overview, /download]
---

# Download

### Four site tabs: Overview and Download split (2026-12-11)

`docs/specs/2026-12-11-website-restructure.md`, slice 1. The website's pages
share one bar, `GatewayNav` (`src/widgets/gateway-chrome/`), with four tabs in
this order: Overview, Download, Changelog, Guide. The current tab carries
`aria-current="page"` and a 2px underline; from `md` the tabs sit in the bar's
centre, below it they take a second row of their own. In the installed app the
same bar on `/guide` and `/changelog` shows only Guide and Changelog, since the
app never offers its own download. A tab press is a page load, so the move
between tabs is a cross-document view transition (`app/styles/site.css`): the
page body fades out and the next one in within `--motion-base`, and the
underline travels to the new tab. A browser without view transitions, or
reduced motion, shows the new page at once.

- **`/overview`** is the landing that `/download` used to be, remade on
  2026-12-30 in pictures of the app itself (below). A browser at `/{locale}/` is sent here; it is the
  canonical home and the sitemap's only page at priority 1.
- **`/download`** (remade 2026-12-28) is where many people first meet Atlas, so
  its first screen shows what Atlas does and hands over the file. Top to bottom:
  one of five openings with its own headline, two lines of what the app
  is, the visitor's own file as the one filled button and what it needs; the
  app's own window; every file as a button, under the release line (the tag,
  linked to the GitHub release, its day in UTC and *What changed*, which links
  to that release's changelog entry); three steps after the download; what
  differs per system; the file check, folded. Every name, size, hash and date
  comes from the generated release facts (`lib/release/release-files.ts` reads
  `macos-release.generated.ts`). It carries the `SoftwareApplication` JSON-LD.
- **The five openings** (`ui/opening/`, `lib/scene/openings.ts`) tell one made-up
  job, free shipping in a small store. Four are drawn scenes behind the words: a
  map at night whose left-out part rises as an eclipse, a receipt that prints the
  report, the word "Done." whose shadow says what was not done, and a compass
  whose needle turns to the gap. The fifth is the app's own window, in the
  pictures the Overview shows (`ui/app-picture/WorkWindow.tsx`): it stands under
  the words in the page's flow, and the task still running gives way once to the
  finished one, in 240 ms, by CSS alone. A script in the page picks one before the first paint, never the one
  this browser saw last (kept in its localStorage, never sent); `?scene=map`,
  `receipt`, `word`, `window` or `compass` asks for one. Only that scene's code
  is fetched, and none for the window. A scene plays once, rests on its last frame and then answers the
  pointer; one button stops, goes on or replays it and another shows the next.
  It stops out of sight and in a hidden tab. Under reduced motion it stands on
  its last frame. With scripts off the headline and the file stand
  alone above the app's window; a scene that cannot be fetched leaves them and the
  way to another. The same page in another language keeps the opening.
- **A phone always opens on the app's window** (below 48rem, whatever was asked
  for): a drawn scene's labels need more width and stood there on the page's own
  words. Two cuts, the list of tasks and the finished one's report, follow the
  words. No scene is fetched and no other one offered. A window that becomes as
  narrow turns to it too, and keeps it when it widens again.
- **Whose file** is settled in the browser. The served page holds the Mac's; a
  script marks the visitor's system before the first paint, so on any other
  computer the button's place stays empty until its own file stands there. A
  phone or tablet, Arm Linux and a system the page does not know (ChromeOS, a
  BSD) get a sentence instead of a file.
- **The app's window under a drawn scene** (`WindowSection.tsx`) is the same
  picture, still, and is left out where the page opened on it.
- **Every file is a button, in one order** (`FileButtons.tsx`): Mac, Windows,
  Linux, whatever the guess. Only the fill follows the visitor's computer; the
  static page fills the Mac's. A user agent names no distribution, so on Linux
  the first screen's button leads to the `.deb`, `.rpm` and AppImage, which are
  filled together. A phone, tablet (an iPad too) or Arm Linux gets one sentence
  on the first screen instead of a button, and none filled. A system this release
  has no file for keeps its place with *No {platform} file in this version* and a
  link to the GitHub releases.
- **What stands under a button** is only what a person must know before the press:
  the system it needs, that Apple notarized the Mac app and that it adds a login
  item, that the Windows beta is unsigned and may be stopped, that its tasks and chats are not yet tried with
  the real Claude Code or Codex, and that the AppImage needs libfuse2.
- **The three steps** end at a started task: install, open a Git repository with
  **Browse** (not the Code card, which makes a map), and open a new worktree in Work. The
  first is the visitor's system's and names it. *What differs on each computer*
  is a table, each part of the app by system, with how a newer version arrives and
  what signs the file (`Differences.tsx`; a phone lays each part's three answers
  under its name). A changed platform gate in the code changes its row. Under it
  stand how every other system's file is installed, what Linux needs and where to
  turn the login item off. The Windows step sends a
  person whom SmartScreen stops to the file check before *Run anyway*.
- **Check your download**: a macOS/Windows/Linux control set to the visitor's
  system; under it, for each of that system's files, the checksum command, the
  full SHA-256 and the `gh attestation verify` command, each with a Copy. The
  last one shows only for files with a build record. The
  release facts generator asks GitHub for each file's record by digest; only
  when GitHub answered "none" for every file does the page say the release
  predates build records, and a record it could not read is shown as unknown,
  never as none. With scripts off the fold still opens and every system's panel
  is stacked. A refused clipboard says to copy the command by hand.
- **Code signing**: the Windows note under *What differs on each computer* names
  SignPath Foundation and links the code signing policy, which the foundation
  requires of a project's download page. The policy is the guide chapter
  `docs/guide/code-signing.md` (`/guide/code-signing`). Until a release ships a
  signed installer, the page, the chapter and `trust.md` say the file is
  unsigned; they change together.
- **Old links**: the head boot script forwards a removed section's anchor,
  on `/download` or `/overview`, to the section that holds it now before the
  page paints: `#faq` to `#leaves`; `#open`, `#build`, `#start`, `#loop`, `#steps` and `#search`
  to `#map`; `#refund` to `#forYou`; `#overlap` to `#same-part`; `#stock` to `#places`; `#screens`, `#demo`, `#ship` and `#source` to the top of
  `/overview`.
- **Linux files**: the release facts generator reads the `.deb`, `.rpm` and
  AppImage from the GitHub Release, all three or none, and refuses a release
  that carries only some of them or whose `.sha256` disagrees with GitHub's
  digest. A release without Linux files keeps the Linux place with its missing note;
  the page is also tested against a fixture release that has them
  (`release-files.fixture.ts`).

### `/overview` — the app itself, place by place (remade 2026-12-30)

**This screen's job, in one sentence**: *a developer who hands several tasks to
AI agents sees from the first screen that Atlas is an agentic development
environment (ADE) that shows what each task left out, and by scrolling alone
meets every place the installed app has, looking as it looks there.*

- **Order** (`OverviewPage`): the claim, the visitor's own file and the whole
  Work window; two tasks and, between them, the part of the map both changed
  (`#same-part`); the twelve places beside the app's own rail (`#places`); what
  stands outside the rail (Moru and All projects in pictures, the menu bar and
  `⌘K` in words until a photograph of the menu bar's panel joins `OUTSIDE`); the
  file once more and what Atlas sends or adds by itself (`#leaves`, `LastSection`).
- **First screen**: the category above the claim, the claim, and the visitor's
  own file (`OwnFile`, the same button and choice as `/download`) with the way to
  every other one. The window shows a finished task and its agent's report. The
  picture of the same task still running lies over it and gives way once, in 240
  ms after 1.4 seconds, by CSS alone: the page's one movement. Under the
  button stand the same terms as on `/download` (`ui/files/Terms.tsx`): free and open source,
  where code and what an agent reads go, and what the system's file needs.
- **The rail is the app's** (`places.ts`): which places, their order, their gaps
  and their icons come from `src/shared/config/destinations.ts`, their names from
  `navRail`. That module reads only types, so none of the app's code reaches the
  website with it. The page adds what a place is shown with; `places.test.ts`
  fails when the app gains or loses a tile and the page does not follow.
- **The rail lights the place in view** (`use-lit-place.ts`); Map and Harness
  share a row and take turns, unless a link asked for one of them. Each place's
  destination id is its address (`#git`, `#forYou`), so the links work by keyboard
  and without scripts. Under 80rem the rail lies over the places instead of beside
  them, and no longer follows.
- **Pictures** are taken from the running app with an example shop
  (`pnpm gateway:capture`) in Korean and in English, which Japanese and Chinese
  visitors see too. They stand in `public/gateway/overview/<name>.<ko|en>.webp`
  with their CSS sizes in `sizes.json`, the one place a size is written
  (`pictures.ts`). Below 48rem a place shows a phone's own cut, small enough to
  read. Each picture keeps its place while it comes; all but the first window
  wait until the reader nears them.
- **What the copy may say**: the agent writes the report and Atlas does not check
  it; a task is handed to Claude Code, and other agents open in a terminal; a
  place that only a Mac has says so beside its name. So does a place of which one
  part lacks a system: waiting Claude Code sessions in Needs you are listed on a
  Mac alone, rule versions and several accounts not on Windows. A task starts from
  Work on all three.
- **Old addresses**: `#git` and `#map` are places now. `#review`, `#wait`,
  `#again`, `#tiles` and the older ones lead to what holds them
  (`OLD_OVERVIEW_SECTIONS`, `src/i18n/boot-script.ts`), and `#teach` to the
  Guide's chapter on organization folders.
- **Reduced motion or no scripts**: the finished task stands from the start, and
  every place, picture and link is there.
- **A phone, an ARM Linux computer or a system the page does not know** reads why
  there is no file for it, beside the way to every file. The Mac's file, which
  the served page holds, is never shown on another computer.
- **One primary button per release state, and it is the one that works.** Generated GitHub Release facts select the CTA: published assets show their real platform/architecture download (its size is on `/download`); an unavailable asset gets honest pending copy instead of a dead release button. The releases link stays at lower weight.
- **Apple Silicon only**: the Mac control is one direct link to the Apple Silicon DMG, and the Requires fact names Apple Silicon. v1.5.0 is the last Intel build and stays on its GitHub Release (decision `apple-silicon-only-macos`).
- **One release-state source**: everything the page may claim about a build comes from `src/views/download/model/macos-release.generated.ts`, and whether Linux shipped from `src/shared/config/site/release-platforms.generated.ts` (`LINUX_SHIPPED`, which the app-only page reads without the download view); `pnpm download:release-facts` writes both out of the real GitHub Release and `--check` compares both. Published macOS → the Apple Silicon DMG; published Windows → the x64 NSIS installer; published Linux → the `.deb`, `.rpm` and AppImage; each carries real byte size, filename, direct URL, and copyable SHA-256. Unpublished → plain pending copy instead of placeholder facts. There is no state where the page shows a size or checksum that does not exist. The page names stable releases only: a beta release (`vX.Y.Z-beta.N`, a GitHub pre-release) is never written into the facts, because `download:release-facts` refuses a beta tag or a pre-release and `--check` compares with the newest stable release (`docs/DESKTOP-MACOS.md`, "Release versions").
- **Live deploy verification**: `pnpm desktop:verify-hosted` checks the deployed `ontologyatlas.com` root/download pages, and that `/en/` and `/en/download/` both canonicalize to `/en/download/` with the hreflang set the live sitemap declares, after the Pages workflow deploys; on a published release it also runs `pnpm desktop:verify-download` for that tag. It asserts only **server-rendered** text: a loaded-vault map hydrates client-side, so its in-app CTAs never reach the static HTML — expecting them is what kept this gate failing on every Pages deploy while the site itself was fine (5/5 runs red, 2026-07-26~27). Expected download copy is read from `messages/ko.json` instead of duplicated in the checker, so the contract is "the page renders its own copy" and cannot drift: title, source-code CTA, both platform headings, the Windows beta trust state, the hosted-site scope note, a stable GitHub Releases href, and no `/releases/latest` dependency.
- **Footer**: a colophon on the closing's grid: the Atlas symbol and name with the trademark notice under it on the left; in the map's column the license and third-party licenses (`/third-party-licenses.txt`, generated by `pnpm notice:build`), the *Code signing policy* (`/guide/code-signing`) and *Privacy* (`/guide/trust`) links and the stack line. Below `sm` the guide and changelog links lead it
