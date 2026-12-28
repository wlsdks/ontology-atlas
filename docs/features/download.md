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
  2026-12-28 as one story in moving scenes (below). A browser at `/{locale}/` is sent here; it is the
  canonical home and the sitemap's only page at priority 1.
- **`/download`** (remade 2026-12-28) is where many people first meet Atlas, so
  its first screen shows what Atlas does and hands over the file. Top to bottom:
  one of five moving pictures with its own headline, two lines of what the app
  is, the visitor's own file as the one filled button and what it needs; the
  app's window at work; every file as a button, under the release line (the tag,
  linked to the GitHub release, its day in UTC and *What changed*, which links
  to that release's changelog entry); three steps after the download; what
  differs per system; the file check, folded. Every name, size, hash and date
  comes from the generated release facts (`lib/release/release-files.ts` reads
  `macos-release.generated.ts`). It carries the `SoftwareApplication` JSON-LD.
- **The five openings** (`ui/opening/`, `lib/scene/openings.ts`) tell one made-up
  job, free shipping in a small store: a map at night whose left-out part rises
  as an eclipse, a receipt that prints the report, the word "Done." whose shadow
  says what was not done, the app's window, and a compass whose needle turns to
  the gap. A script in the page picks one before the first paint, never the one
  this browser saw last (kept in its localStorage, never sent); `?scene=map`,
  `receipt`, `word`, `window` or `compass` asks for one. Only that picture's code
  is fetched. It plays once, rests on its last frame and then answers the
  pointer; one button stops, goes on or replays it and another shows the next.
  It stops out of sight and in a hidden tab. Under reduced motion it stands on
  its last frame. With scripts off the headline and the file stand
  alone; a picture that cannot be fetched leaves them and the way to another, and
  the app's window below is then left out. The same page in another language keeps
  the picture.
- **Whose file** is settled in the browser. The served page holds the Mac's; a
  script marks the visitor's system before the first paint, so on any other
  computer the button's place stays empty until its own file stands there. A
  phone or tablet, Arm Linux and a system the page does not know (ChromeOS, a
  BSD) get a sentence instead of a file.
- **The app's window** (`WindowSection.tsx`) is the window opening again, played
  when half of it is on the screen, and left out when the page opened on it.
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
  **Browse** (not the Code card, which makes a map), and press Start in Work. The
  first is the visitor's system's and names it. *What differs on each computer*
  says how every other system's file is installed, what works there, how a newer
  version arrives, and where to turn the login item off. The Windows step sends a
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
- **Code signing**: the Windows line of *What differs on each computer* names
  SignPath Foundation and links the code signing policy, which the foundation
  requires of a project's download page. The policy is the guide chapter
  `docs/guide/code-signing.md` (`/guide/code-signing`). Until a release ships a
  signed installer, the page, the chapter and `trust.md` say the file is
  unsigned; they change together.
- **Old links**: the head boot script forwards a removed section's anchor,
  on `/download` or `/overview`, to the section that holds it now before the
  page paints: `#faq` to `#leaves`; `#open`, `#build`, `#start`, `#loop` and `#steps`
  to `#map`; `#refund` to `#wait`; `#search` and `#overlap` to `#map`; `#stock` to
  `#every-day`; `#screens`, `#demo`, `#ship` and `#source` to the top of
  `/overview`.
- **Linux files**: the release facts generator reads the `.deb`, `.rpm` and
  AppImage from the GitHub Release, all three or none, and refuses a release
  that carries only some of them or whose `.sha256` disagrees with GitHub's
  digest. A release without Linux files keeps the Linux place with its missing note;
  the page is also tested against a fixture release that has them
  (`release-files.fixture.ts`).

### `/overview` — several tasks, told in moving scenes (remade 2026-12-28)

**This screen's job, in one sentence**: *a developer who hands several tasks to
AI agents understands from the first screen that Atlas is an agentic development
environment (ADE), and by scrolling alone that it shows what each task left out,
which one waits and where two of them overlap.*

- **One axis**: every part is a headline, one line and one scene on the page's
  middle (`OverviewPage`, `SceneSection`). In order: the first screen; the waiting
  task's terminal (`#wait`); sending the left-out work back (`#again`); the map of
  the shop, where two tasks changed the same part and three others use it (`#map`); choosing what to commit (`#git`); a
  description whose code changed (`#review`); nine small scenes for every day
  (`#every-day`), of which teaching work without code keeps the address `#teach`
  and a link to its Guide chapter; whether code leaves the computer and that Atlas
  is free (`#leaves`), and the file once more (`LastSection`).
- **First screen**: the category spelled out above the claim, the claim, one
  sentence of what sets Atlas apart, the visitor's own file (`OwnFile`, the same
  button and choice as `/download`) with the way to every other one, and three
  short facts on which agents take a task, a chat and the map today. Around and
  under the words, four terminals stand on the floor of the example shop's map:
  one task has reported what it left out, one asks to run a command, two work,
  and each saved file lights the part it belongs to; two of them meet at
  Payments. The whole of it, with its control, fits 1728x1085, 1920x1050,
  1440x900, 1024x768 and 820x1180. `scenes/start/layout.ts` places it in one of
  three shapes (`wide`, `flat`, `tall`) that the stylesheet chooses. On Windows
  the line under the button says the beta is unsigned and which agents work; under
  1600px it takes the place of the three facts.
- **The map** fills the window under its own words. It starts at the part both
  tasks changed and rises until every part that uses it is in sight; a card says
  what the app says in the second task's list. Pointing at another part, or
  reaching it by keyboard, lights what uses it, and a card names every user and
  which of its concepts do, also those outside the picture. A part that the
  words, the card or the edge would cut is not drawn and cannot be pressed.
- **The Git scene** is the released Git screen with its own example repository:
  every file starts ticked, the version file is left out, and the visitor may
  change the ticks and commit. It is laid out again for each width instead of
  drawn smaller.
- **A scene** is drawn by code (`ui/overview/scenes/<name>/`), never filmed or
  captured: `mount(stage, surroundings)` builds it once and `draw(ms)` is a pure
  function of time, so any instant can be drawn again. The first scene and the map
  take the page's whole width; the others are built at their own size and scaled.
  `scenes/shared/` holds the pieces they share. A scene is fetched when its part
  comes near the window, plays once when it is seen, and has one control: pause,
  then play again.
- **Four scenes answer**: *Allow once* and *Deny* in the waiting task, and
  *Still right* and *No longer right* under the questioned description, are real
  buttons that play what the app does next, as are the ticks and the *Commit*
  button of the Git scene; the map lights up what uses the part under the
  pointer or the keyboard.
- **The nine small scenes** begin when seen, at most three at once, in the page's
  order (`lib/scene/tile-play.ts`), with one control for all.
- **Languages**: every word is in `messages/<locale>/overview.json`, the scenes'
  too, so Japanese and Chinese have their own scenes. File names, commands and
  code of the example shop stay as they are.
- **Reduced motion**: every scene stands on its last picture. **Without
  scripts** the headlines, lines and the way to the files stand, and no empty
  stage keeps a place.
- **A phone, an ARM Linux computer or a system the page does not know** reads why
  there is no file for it, beside the way to every file. The Mac's file, which
  the served page holds, is never shown on another computer.
- **A scene that cannot be fetched** takes its stage and what is said of it away;
  its headline and line stay.
- **One primary button per release state, and it is the one that works.** Generated GitHub Release facts select the CTA: published assets show their real platform/architecture download (its size is on `/download`); an unavailable asset gets honest pending copy instead of a dead release button. The releases link stays at lower weight.
- **Apple Silicon only**: the Mac control is one direct link to the Apple Silicon DMG, and the Requires fact names Apple Silicon. v1.5.0 is the last Intel build and stays on its GitHub Release (decision `apple-silicon-only-macos`).
- **One release-state source**: everything the page may claim about a build comes from `src/views/download/model/macos-release.generated.ts`, and whether Linux shipped from `src/shared/config/site/release-platforms.generated.ts` (`LINUX_SHIPPED`, which the app-only page reads without the download view); `pnpm download:release-facts` writes both out of the real GitHub Release and `--check` compares both. Published macOS → the Apple Silicon DMG; published Windows → the x64 NSIS installer; published Linux → the `.deb`, `.rpm` and AppImage; each carries real byte size, filename, direct URL, and copyable SHA-256. Unpublished → plain pending copy instead of placeholder facts. There is no state where the page shows a size or checksum that does not exist. The page names stable releases only: a beta release (`vX.Y.Z-beta.N`, a GitHub pre-release) is never written into the facts, because `download:release-facts` refuses a beta tag or a pre-release and `--check` compares with the newest stable release (`docs/DESKTOP-MACOS.md`, "Release versions").
- **Live deploy verification**: `pnpm desktop:verify-hosted` checks the deployed `ontologyatlas.com` root/download pages, and that `/en/` and `/en/download/` both canonicalize to `/en/download/` with the hreflang set the live sitemap declares, after the Pages workflow deploys; on a published release it also runs `pnpm desktop:verify-download` for that tag. It asserts only **server-rendered** text: a loaded-vault map hydrates client-side, so its in-app CTAs never reach the static HTML — expecting them is what kept this gate failing on every Pages deploy while the site itself was fine (5/5 runs red, 2026-07-26~27). Expected download copy is read from `messages/ko.json` instead of duplicated in the checker, so the contract is "the page renders its own copy" and cannot drift: title, source-code CTA, both platform headings, the Windows beta trust state, the hosted-site scope note, a stable GitHub Releases href, and no `/releases/latest` dependency.
- **Footer**: a colophon on the closing's grid: the Atlas symbol and name with the trademark notice under it on the left; in the map's column the license and third-party licenses (`/third-party-licenses.txt`, generated by `pnpm notice:build`), the *Code signing policy* (`/guide/code-signing`) and *Privacy* (`/guide/trust`) links and the stack line. Below `sm` the guide and changelog links lead it
