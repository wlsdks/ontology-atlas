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
centre. On a phone the website's bar is one row, the mark and a menu
(`PhoneMenu.tsx`) that holds the four pages, the language and the links out; it
opens without scripts too. The installed app keeps its tabs in a second row. In the installed app the
same bar on `/guide` and `/changelog` shows only Guide and Changelog, since the
app never offers its own download. A tab press is a page load, so the move
between tabs is a cross-document view transition (`app/styles/site.css`): the
page body fades out and the next one in within `--motion-base`, and the
underline travels to the new tab. A browser without view transitions, or
reduced motion, shows the new page at once.

- **`/overview`** is the website's home, remade on 2026-12-30 as one window of the
  app that a visitor plays by hand (below). A browser at `/{locale}/` is sent here;
  it is the canonical home and the sitemap's only page at priority 1.
- **`/download`** (remade 2026-12-28) is where many people first meet Atlas, so
  its first screen shows what Atlas does and hands over the file. Top to bottom:
  one of four openings with its own headline, two lines of what the app is, the
  visitor's own file as the one filled button and what it needs; the app's own
  window, where a task ends, with a link to the same step of the Overview's
  window (`/overview#step-3`); five parts of the app at work (below); every file as a button, under the release line (the tag,
  linked to the GitHub release, its day in UTC and *What changed*, which links
  to that release's changelog entry); three steps after the download; what
  differs per system; the file check, folded. Every name, size, hash and date
  comes from the generated release facts (`lib/release/release-files.ts` reads
  `macos-release.generated.ts`). It carries the `SoftwareApplication` JSON-LD.
- **The four openings** (`ui/opening/`, `lib/scene/openings.ts`; gone for a day
  and back on 2026-12-31) tell one made-up job, free shipping in a small store,
  with the same facts as the window under them: a map at night whose left-out
  part rises as an eclipse, a receipt that prints the report, the word "Done."
  whose shadow says what was not done, and a compass whose needle turns to the
  gap. A script in the page picks one before the first paint, never the one this
  browser saw last (kept in its localStorage, never sent); `?scene=map`,
  `receipt`, `word` or `compass` asks for one. Only that scene's code is
  fetched. A scene plays once when most of it is seen, rests on its last frame
  and then answers the pointer; one button stops, goes on or replays it and
  another shows the next. It stops out of sight and in a hidden tab. Under
  reduced motion it stands on its last frame. With scripts off the words stand
  without a picture. Under 48rem wide neither the openings nor the window under
  them are shown or fetched: a phone has its own story (below).
- **The window under it** (`ui/window/ShownWindow.tsx`) lies back in the dark
  and stands up once 45% of it is seen, or at once where a link to the files jumps
  over it. The Overview's own pictures then play a
  task to its end: the terminal is written line by line and moves up as its text
  runs out of room (`lib/play/writing.ts`; the lines are in `task-pictures.ts`,
  and a test reads them again from the pictures). The agent's report comes
  forward in the amber light of the scenes, which rests on what was left out. It
  plays once, rests there and offers *Play again*. Under reduced motion it stands at the report;
  with scripts off the report's picture stands there.
- **Five parts of the app** (`ui/core/CoreParts.tsx`): tickets, the harness, This
  computer, the menu bar and My constellation, each with what it is for and a picture
  of the app with the example shop. A scene has two pictures, whole and without what
  comes in, and the capture measures where each of those pieces stands
  (`lib/core/places.<ko|en>.json`); `lib/core/scenes.ts` says in which order and how
  they come. From 48rem up each plays once when 55% of it is seen, one at a time, and
  offers *Play again*. Under 48rem the five are one picture that stays: the finger
  brings each part in and then its pieces (`lib/core/deck.ts`), a picture higher than
  its place moves up, and once the page rests the picture goes on to a moment at which
  nothing is half in. Under reduced motion, on a phone on its side and with scripts off
  each stands whole. The menu bar's panel is drawn by macOS, so its pictures come from
  a hidden app on made-up data (`pnpm gateway:panel`).
- **On a phone** (under 48rem; `ui/phone/`) one picture stays while the finger moves
  the page under it (`lib/phone/story.ts`): the receipt is pulled out of its
  machine, what was left out burns amber, and the slip flies to a computer and
  turns over into the app's own report. The slip's first item comes out by
  itself; everything after follows the finger both ways, and as evenly as the finger
  moves: it sets how much paper is out, not the printer's clock. The page's scroll is
  never caught, and nothing is drawn while it rests. A button stays under the
  thumb: on a phone or tablet *Share link* opens the system's share sheet with the
  address of the page it is on, copies it where there is none, as inside many chat
  and social apps, and shows it where neither works; in a narrow window on a computer it is the visitor's own
  file. Then the steps, the first of which opens the link, and three folds: the
  files, what differs, the file check. An address that points into a fold opens
  it. The bar, the words, the buttons and the foot of the page share one left edge,
  16 px in, and no text shows through the bar or its open menu. Under reduced motion, on a phone on its side and with scripts off the same
  parts stand one under the other. Apps' own browsers differ in two more ways: some
  count their bars into the height, so the pinned part follows the height that is
  there (`dvh`), and Android's enlarge every letter by the phone's setting, so words
  take the lines they need and the picture takes what is left.
- **After a release** a browser may keep the older page for ten minutes, and that
  page's files are gone. A script in every page's head sees one of them fail, asks
  for the page anew and opens it when it is a newer one, once
  (`src/app/document/newer-page.ts`). A picture that still does not come gives its
  place up, and *Another scene* stays under the words.
- **Whose file** is settled in the browser. The served page holds the Mac's; a
  script marks the visitor's system before the first paint, so on any other
  computer the button's place stays empty until its own file stands there. A
  phone or tablet, Arm Linux and a system the page does not know (ChromeOS, a
  BSD) get a sentence instead of a file.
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
- **What a shared link and a search engine get** (`src/app/routes/-site/`,
  `src/shared/lib/public-pages/`): `/download` and `/overview` each have a card of
  their own per language, `public/og/<page>-<locale>.png`, the lit receipt and the
  app's window with the report in front; every other page shares
  `public/og/<locale>.png`. `pnpm og:build` takes all of them from the built site,
  in the page's own words. The JSON-LD names every file and system of the release
  facts, and `llms.txt` lists the same files with their sizes.
- **The three steps** stand beside the app at the place where the last one ends: a
  task is written and *Start* waits (`NextSteps.tsx`; on a phone the picture is under
  them). They end at a started task: install, open a Git repository with
  **Browse** (not the Code card, which makes a map), and open a new worktree in Work. The
  first is the visitor's system's and names it. *What differs on each computer*
  is a table: six rows that decide whether to install Atlas on a system, with how a
  newer version arrives and what signs the file, and the other nine parts folded
  under them (`Differences.tsx`; a phone lays each part's three answers
  under its name, and answers in words one under the other). A changed platform gate in the code changes its row. Under it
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
- **Old links**: the head boot script forwards a removed section's anchor, on
  `/download` or `/overview`, to what holds it now, before the page paints
  (`OLD_OVERVIEW_SECTIONS`, `src/i18n/boot-script.ts`): `#faq` to the Guide's
  chapter on trust, `#teach` to its chapter on organization folders, the others to
  a chapter of `/overview`, its `#rest` or its top.
- **Linux files**: the release facts generator reads the `.deb`, `.rpm` and
  AppImage from the GitHub Release, all three or none, and refuses a release
  that carries only some of them or whose `.sha256` disagrees with GitHub's
  digest. A release without Linux files keeps the Linux place with its missing note;
  the page is also tested against a fixture release that has them
  (`release-files.fixture.ts`).

### `/overview` — one window, played by hand (remade 2026-12-30)

**This screen's job, in one sentence**: *a developer who hands several tasks to
AI agents presses through one job in the app's own window, finds what an agent
left out, and leaves knowing what each part of Atlas does for that.*

- **Order** (`OverviewPage`): the claim, the visitor's file and the played window
  (`ui/play/`); six chapters, one to a view (`ui/chapters/`); the rest of the app
  by name (`#rest`); the file once more.
- **The played window** (`Player.tsx`). Each moment is a picture of the real app
  with a real button over the one thing to press there. Six steps: hand a task
  over, answer an agent, read its report, find the overlap, drag a branch onto
  main, start a task on another account. A press shows what the app does next and
  the headline says why it matters. Where an agent works, the app goes on by
  itself for under two seconds and stops at the visitor's turn. A press beside the
  right place changes nothing and the needle taps the place once. A step's name,
  or `#step-1` to `#step-6`, goes straight there. The branch is dragged or, with a
  press or a key, carries itself. What a press does is `lib/play/story.ts`, which
  knows no page and no clock.
- **The glass** (`lib/play/glass.ts`): pictures that give way to one another, task
  rows that travel, and the light that rests on what to press or read. The played
  story and the chapters' scenes both drive it, and it alone draws them.
- **Chapters**: worktrees, waiting questions, the report, overlaps, a merge,
  accounts. Words, three things to look at, one limit, and a scene of three beats:
  a part of the window comes forward at its own size. It plays once when 60% of it
  is in view and the page rests, then stands on its last beat with *Play again*;
  each of the three can be pressed. Only one scene moves at a time; one that is
  left stands on its last beat. The page only watches the scroll
  (`use-turns.ts`, `IntersectionObserver`) and never catches it.
- **Three forms**: the app at 1488x800, at 1488x680 where the visitor's window is
  under 980 high, and under 1100 wide the app's real parts at a phone's width.
  A window of the browser 700 px high or higher shows the played window and its
  steps whole. From 720 to 1100 wide the download stands beside the headline and
  each chapter's part beside its words.
- **On a phone** (under 48rem; `ui/phone/PhoneDay.tsx`) the page is another one,
  made for a phone: what Atlas is, and one window of the app that stays while the
  page moves. Five steps of one day with five tasks pass under it, and each
  changes what the window shows: a task handed over, a question answered, a
  report with something left out, two tasks on one part, a merge. *Start*, *Allow
  once* and *Merge* in the window do what they do in the app, with the way back
  of a merge; the steps' names go there at once. The window is drawn in real
  letters (`PhoneWindow.tsx`, words in `lib/phone/window-words.<ko|en>.json`), as a
  picture of a computer's window cannot be read there, and the page's end says so.
  What stands in the list at each step is `lib/phone/day.ts`. Then the real Work
  screen, moved aside by the finger, each feature by itself (below), the rest of the
  app by name, and the way to a computer. *Send to computer* stays in the bar beside the menu (`ShareLink`): it
  opens the phone's own sheet, or copies the address. A computer whose window is
  as narrow gets its file at the end instead. An address of a chapter or a step
  opens the step that tells it. On its side a phone has the window beside the words.
- **Each feature on a phone** (`PhoneParts.tsx`, order in
  `lib/phone/part-names.ts`): a list says what each is for and leads there, and Back
  returns to it. Tickets, Git, Wiki, Harness, the map, Review, This computer and the
  menu bar each say what they are and, where there is one, the moment to turn to
  them, beside a screen of the app. Nothing is folded away. Git has the most: in the
  app's own *Agent changes* screen a finger undoes what an agent changed, sees first
  which lines go and which file stays, and brings it back (`PhoneUndo.tsx`). The
  screens are the running app laid out at a phone's width, from `pnpm gateway:capture --
  --only=phone`, `--only=core` and `--only=site`. The wide page names the same features
  in its closing list, and the systems a feature is limited to come from there.
- **Pictures** come from `pnpm gateway:capture -- --only=site`: the running app
  with an example shop, in Korean and in English, which Japanese and Chinese
  visitors see too, as the page says. `lib/play/places.<ko|en>.json` holds where
  each thing to press and to light stands, measured on the app in the same run and
  never typed. A picture that differs from another in under half of itself is kept
  as that rectangle alone. A run fails when the app no longer shows what is to be
  pressed, and refuses a window that names this computer (`work/example-only.ts`).
- **What loads**: the first picture with the page, the next ones when a visitor
  reaches for the window, a chapter's when the reader nears it.
- **What the copy may say**: these are app screens with an example, and no agent
  runs on the page. The agent writes the report and Atlas does not check it; a
  task is handed to Claude Code, and other agents open in a terminal; what only
  some systems have says so.
- **Reduced motion**: pictures and light change at once and every scene stands on
  its last beat. **No scripts**: the first picture, every word and each chapter's
  last part are there, and nothing asks for a press.
- **A phone, an ARM Linux computer or a system the page does not know** reads why
  there is no file for it, beside the way to every file. On the Overview a Mac's
  button downloads; Windows and Linux go to `/download`, where their terms stand. The Mac's file, which
  the served page holds, is never shown on another computer.
- **One primary button per release state, and it is the one that works.** Generated GitHub Release facts select the CTA: published assets show their real platform/architecture download (its size is on `/download`); an unavailable asset gets honest pending copy instead of a dead release button. The releases link stays at lower weight.
- **Apple Silicon only**: the Mac control is one direct link to the Apple Silicon DMG, and the Requires fact names Apple Silicon. v1.5.0 is the last Intel build and stays on its GitHub Release (decision `apple-silicon-only-macos`).
- **One release-state source**: everything the page may claim about a build comes from `src/views/download/model/macos-release.generated.ts`, and whether Linux shipped from `src/shared/config/site/release-platforms.generated.ts` (`LINUX_SHIPPED`, which the app-only page reads without the download view); `pnpm download:release-facts` writes both out of the real GitHub Release and `--check` compares both. Published macOS → the Apple Silicon DMG; published Windows → the x64 NSIS installer; published Linux → the `.deb`, `.rpm` and AppImage; each carries real byte size, filename, direct URL, and copyable SHA-256. Unpublished → plain pending copy instead of placeholder facts. There is no state where the page shows a size or checksum that does not exist. The page names stable releases only: a beta release (`vX.Y.Z-beta.N`, a GitHub pre-release) is never written into the facts, because `download:release-facts` refuses a beta tag or a pre-release and `--check` compares with the newest stable release (`docs/DESKTOP-MACOS.md`, "Release versions").
- **Live deploy verification**: `pnpm desktop:verify-hosted` checks the deployed `ontologyatlas.com` root/download pages, and that `/en/` and `/en/download/` both canonicalize to `/en/download/` with the hreflang set the live sitemap declares, after the Pages workflow deploys; on a published release it also runs `pnpm desktop:verify-download` for that tag. It asserts only **server-rendered** text: a loaded-vault map hydrates client-side, so its in-app CTAs never reach the static HTML — expecting them is what kept this gate failing on every Pages deploy while the site itself was fine (5/5 runs red, 2026-07-26~27). Expected download copy is read from `messages/ko.json` instead of duplicated in the checker, so the contract is "the page renders its own copy" and cannot drift: title, source-code CTA, both platform headings, the Windows beta trust state, the hosted-site scope note, a stable GitHub Releases href, and no `/releases/latest` dependency.
- **Footer**: a colophon on the closing's grid: the Atlas symbol and name with the trademark notice under it on the left; in the map's column the license and third-party licenses (`/third-party-licenses.txt`, generated by `pnpm notice:build`), the *Code signing policy* (`/guide/code-signing`) and *Privacy* (`/guide/trust`) links and the stack line. Below `sm` the guide and changelog links lead it
