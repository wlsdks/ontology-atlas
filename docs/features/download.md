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

- **`/overview`** is the landing that `/download` used to be, rebuilt on
  2026-12-27 around four example tasks (below). A browser at `/{locale}/` is sent here; it is the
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
  page paints: `#faq` to `#leaves`; `#screens` and `#demo` to `#ship`; `#open`,
  `#build`, `#start`, `#loop` and `#steps` to `#search`; `#source` to the top of
  `/overview`.
- **Linux files**: the release facts generator reads the `.deb`, `.rpm` and
  AppImage from the GitHub Release, all three or none, and refuses a release
  that carries only some of them or whose `.sha256` disagrees with GitHub's
  digest. A release without Linux files keeps the Linux place with its missing note;
  the page is also tested against a fixture release that has them
  (`release-files.fixture.ts`).

### `/overview` — what your agent left out (remade 2026-12-27)

**This screen's job, in one sentence**: *a developer who hands several tasks to
Claude Code says within ten seconds that the agent itself wrote what it left
out, and can answer the task that waits.* Decision:
`docs/records/decisions/2026-12-27-introduced-by-the-report-*.md`.

- **First screen** (`ReportSection`, `#ship`): the headline in two halves, each
  over a piece of the app: what the agent said when it stopped, and the report
  it wrote of what it left out and did not check. Below: every published file as
  a button (the visitor's own one filled), the trust line and one sentence of
  what Atlas does. A phone reads the same in one column.
- **The list** (`TaskList`): the app's own task list, a `nav` whose rows link to
  each task's part. It stays beside the reader from 48rem, its picture is the
  list as it stands after the visitor's answer, and it stands on the task whose
  part has reached the middle of the window.
- **The waiting task** (`WaitingTask`, `#refund`): the app's question with real
  *Allow once* and *Deny* buttons over the drawn ones. The answer shows what the
  app shows next, is announced, moves the focus to *Ask me again*, and moves
  nothing below it: all three states share one box of a fixed shape. While the
  task waits, one line under the card says the two buttons work here.
- **The other tasks** (`OtherTasks`): two that changed the same part, beside the
  map with that part selected in the app (`#search`); then one that needs
  nothing (`#stock`), where the list ends.
- **After the tasks**, across the whole column: teaching an organization's work,
  **What leaves your computer** (`LeavesSection`, `#leaves`) and the same
  buttons again (`ClosingSection`).
- **The pictures are the app's.** `pnpm gateway:capture -- --only=work` answers
  the built app's question for real, cuts each piece from its window and writes
  where the rows and buttons stand (`src/views/download/model/work-pieces/`), so
  a press on the page lands where the app draws it. It fails when a piece lacks
  the words it is there to show.
- **Languages**: Korean and English have their own pictures; Japanese and
  Chinese show the English ones.
- **Narrow screens**: under 64rem the question, the quiet task, the map and the
  teaching question, and under 48rem the first piece, have a narrower shot so
  their words stay readable. No name on the map is drawn under 10.5px.
- **Motion**: nothing moves by itself. Without scripts every part is there and
  the question stays unanswered.
- **A phone, or a system with no file**: the source on GitHub is the one
  filled action.
- **One filled indigo button per release state, and it is the one that works.** Generated GitHub Release facts select the CTA: published assets show their real platform/architecture download (its size is on `/download`); an unavailable asset gets honest pending copy instead of a dead release button. The releases link stays at lower weight.
- **Apple Silicon only**: the Mac control is one direct link to the Apple Silicon DMG, and the Requires fact names Apple Silicon. v1.5.0 is the last Intel build and stays on its GitHub Release (decision `apple-silicon-only-macos`).
- **One release-state source**: everything the page may claim about a build comes from `src/views/download/model/macos-release.generated.ts`, and whether Linux shipped from `src/shared/config/site/release-platforms.generated.ts` (`LINUX_SHIPPED`, which the app-only page reads without the download view); `pnpm download:release-facts` writes both out of the real GitHub Release and `--check` compares both. Published macOS → the Apple Silicon DMG; published Windows → the x64 NSIS installer; published Linux → the `.deb`, `.rpm` and AppImage; each carries real byte size, filename, direct URL, and copyable SHA-256. Unpublished → plain pending copy instead of placeholder facts. There is no state where the page shows a size or checksum that does not exist. The page names stable releases only: a beta release (`vX.Y.Z-beta.N`, a GitHub pre-release) is never written into the facts, because `download:release-facts` refuses a beta tag or a pre-release and `--check` compares with the newest stable release (`docs/DESKTOP-MACOS.md`, "Release versions").
- **Computers with no app**: under the download buttons one sentence says the app runs on Apple Silicon Macs and, as a beta, on Windows x64, and sends an Intel Mac or Linux visitor to the guide's "Connect from a source checkout" (`download.otherComputers`); once the release carries Linux files the sentence names Linux among the supported computers instead (`LINUX_SHIPPED`). A user agent cannot tell Apple Silicon from Intel, so every visitor sees it.
- **Live deploy verification**: `pnpm desktop:verify-hosted` checks the deployed `ontologyatlas.com` root/download pages, and that `/en/` and `/en/download/` both canonicalize to `/en/download/` with the hreflang set the live sitemap declares, after the Pages workflow deploys; on a published release it also runs `pnpm desktop:verify-download` for that tag. It asserts only **server-rendered** text: a loaded-vault map hydrates client-side, so its in-app CTAs never reach the static HTML — expecting them is what kept this gate failing on every Pages deploy while the site itself was fine (5/5 runs red, 2026-07-26~27). Expected download copy is read from `messages/ko.json` instead of duplicated in the checker, so the contract is "the page renders its own copy" and cannot drift: title, source-code CTA, both platform headings, the Windows beta trust state, the hosted-site scope note, a stable GitHub Releases href, and no `/releases/latest` dependency.
- **Footer**: a colophon on the closing's grid: the Atlas symbol and name with the trademark notice under it on the left; in the map's column the license and third-party licenses (`/third-party-licenses.txt`, generated by `pnpm notice:build`), the *Code signing policy* (`/guide/code-signing`) and *Privacy* (`/guide/trust`) links and the stack line. Below `sm` the guide and changelog links lead it
