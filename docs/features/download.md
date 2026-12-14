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
  2026-12-14 around one window of the app (below); under the headline
  *All files and checksums* opens `/download`, and a Linux computer is not
  treated as a Mac. A browser at `/{locale}/` is sent here; it is the
  canonical home and the sitemap's only page at priority 1.
- **`/download`** is one release's files and the means to check them. Every
  name, size, hash and date comes from the generated release facts
  (`lib/release/release-files.ts` reads `macos-release.generated.ts`); nothing
  is typed by hand. It holds, top to bottom: the H1; the release line (the tag,
  linked to the GitHub release, and the publish day in UTC), with *What changed
  in {tag}: {title}* linking to that release's changelog entry, the title read
  from `docs/records/releases/<tag>.md` at build time; the lead and *What Atlas
  does*; on a phone or tablet the handheld note; three equal cards in a fixed
  order (macOS, Windows, Linux); the other-computers sentence; and *Check your
  download*. It carries the `SoftwareApplication` JSON-LD.
- **The visitor's card** wears a plain 1px `--color-border-strong` outline and
  the *This computer* label, with no ring, glow or motion. Its Mac or Windows
  button is the page's one filled control; the Windows card states the unsigned
  beta's SmartScreen steps above its button. Linux files show as three equal
  outline buttons (deb, rpm, AppImage), each with its distribution on a second
  line, because a user agent cannot name the distribution. A platform the
  release has no file for shows *{tag} has no {platform} file* with the sample
  map and the MCP server from source, and no status chip. Arm Linux and phones
  get no card marked; every card stays on screen in the same order whatever the
  guess, and the static page marks the Mac card.
- **What each row states**: under the requirement line, what the system says
  when the file is opened, then how a newer version arrives, in that order in
  every row. macOS: signed with a Developer ID and checked by Apple, drag the
  app into Applications; the app offers and installs updates. Windows: the
  unsigned beta's SmartScreen steps and the managed-PC limit; the beta does not
  update itself, since the update feed serves no Windows build. Linux: the
  AppImage's libfuse2, missing menu entry and own WebKitGTK; an AppImage
  replaces its own file, and a `.deb` or `.rpm` install gets the package
  downloaded and the one command shown. A platform the release has no file for
  states neither. From `md` to `xl` the files sit under these facts; from `xl`
  they take a third column.
- **Check your download**: a table of every file with its size, full SHA-256,
  build record and a Copy for the hash (stacked blocks below `md`, the hash in
  two 32-character lines); a macOS/Windows/Linux control set to the visitor's
  system; under it the checksum command for each of that system's files, and the
  `gh attestation verify` command only for files with a build record. The
  release facts generator asks GitHub for each file's record by digest; only
  when GitHub answered "none" for every file does the page say the release
  predates build records, and a record it could not read is shown as unknown,
  never as none.
  Copy becomes Copied; a refused clipboard says to copy the command by hand.
  Commands wrap below `sm` instead of scrolling.
- **A button per file, always in view**: on 2026-12-14 this page led with the
  visitor's one file and listed the rest as quiet links for a few hours; the
  owner put the rows back, because a download page's buttons must be seen to be
  pressed (`docs/records/decisions/2026-12-14-download-buttons-back-aba7b2b1-3622-4dac-866b-ae10565af47e.md`).
- **Code signing**: the Windows row names SignPath Foundation and links the
  code signing policy, which the foundation requires of a project's download
  page. The policy is the guide chapter `docs/guide/code-signing.md`
  (`/guide/code-signing`). Until a release ships a signed installer, the row,
  the chapter and `trust.md` say the file is unsigned; they change together.
- **Old links**: the head boot script forwards a removed section's anchor,
  on `/download` or `/overview`, to the section that holds it now before the
  page paints: `#faq` to `#leaves`; `#screens` and `#demo` to `#open`; `#build`,
  `#start` and `#loop` to `#steps`; `#source` to the top of `/overview`.
- **Linux files**: the release facts generator reads the `.deb`, `.rpm` and
  AppImage from the GitHub Release, all three or none, and refuses a release
  that carries only some of them or whose `.sha256` disagrees with GitHub's
  digest. A release without Linux files keeps the Linux row's missing note;
  the page is also tested against a fixture release that has them
  (`release-files.fixture.ts`).

### `/overview` — what Atlas shows after a commit (remade 2026-12-14)

**This screen's job, in one sentence**: *a developer whose agent just said
"done" sees that fourteen changed files are three features to check, and can
press their download without hunting for it.* Spec:
`docs/specs/2026-12-14-overview-legible.md`.

- **First screen** (`HeroSection`): the two-line claim, one sentence, every
  published file as a visible button (the visitor's own one filled), the trust
  line, then the example: one commit of a small online store (`StoreCommit`,
  `gateway-store`). Its files with their line counts stand left; the features
  the app marked for it stand right, named over the app's own map. A path no
  feature's document records is dimmer. Pointing at a feature, or pressing it,
  keeps that feature's files lit and dims the rest.
- **The example is real.** `pnpm gateway:capture -- --only=store` builds the
  store repository, opens it in the app and writes the pictures
  (`public/gateway/store-*.webp`) and the record beside them
  (`src/views/download/model/store-example/<locale>.json`: files, line counts,
  feature names); it fails unless the app marks those features. The two numbers
  in each language's headline are typed text, and `DownloadPage.test.tsx`
  compares them with that record.
- **Open a marked feature** (`OpenFeature`, `#open`): the same map with one
  feature open in the app's panel. **Where the map comes from** (`MapSteps`,
  `#steps`): open a folder, hand it to the agent, commit. **What leaves your
  computer** (`LeavesSection`, `#leaves`): four rows and the link to the Trust
  chapter of `/guide`. **Start** (`ClosingSection`): the same buttons again.
- **Languages**: Korean and English have their own pictures and names; Japanese
  and Chinese show the English ones, and name the features in English so the
  text and the picture agree.
- **Narrow screens**: below 64rem the files stack above the features; below
  30rem each picture is cut to the part the text names, the three marked
  features with their whole names and the open panel.
- **Motion**: the amber marks fade in once over a map that is already there;
  nothing loops, so the page has no pause control. Reduced motion and a page
  without scripts show the marked map at once.
- **A phone, or a system with no file**: the sample map leads, and the source
  is beside it. Links to `/sample` fetch that page's map only once a visitor
  points at, focuses or touches one (`MapLink`).
- **One filled indigo button per release state, and it is the one that works.** Generated GitHub Release facts select the CTA: published assets show their real platform/architecture download and size; an unavailable asset gets honest pending copy instead of a dead release button. The releases link stays at lower weight.
- **Apple Silicon only**: the Mac control is one direct link to the Apple Silicon DMG with its size, and the Requires fact names Apple Silicon. v1.5.0 is the last Intel build and stays on its GitHub Release (decision `apple-silicon-only-macos`).
- **One release-state source**: everything the page may claim about a build comes from `src/views/download/model/macos-release.generated.ts`, and whether Linux shipped from `src/shared/config/site/release-platforms.generated.ts` (`LINUX_SHIPPED`, which the app-only page reads without the download view); `pnpm download:release-facts` writes both out of the real GitHub Release and `--check` compares both. Published macOS → the Apple Silicon DMG; published Windows → the x64 NSIS installer; published Linux → the `.deb`, `.rpm` and AppImage; each carries real byte size, filename, direct URL, and copyable SHA-256. Unpublished → plain pending copy instead of placeholder facts. There is no state where the page shows a size or checksum that does not exist. The page names stable releases only: a beta release (`vX.Y.Z-beta.N`, a GitHub pre-release) is never written into the facts, because `download:release-facts` refuses a beta tag or a pre-release and `--check` compares with the newest stable release (`docs/DESKTOP-MACOS.md`, "Release versions").
- **Computers with no app**: under the download buttons one sentence says the app runs on Apple Silicon Macs and, as a beta, on Windows x64, and sends an Intel Mac, Linux or phone visitor to the sample map or to the guide's "Connect from a source checkout" (`download.otherComputers`); once the release carries Linux files the sentence names Linux among the supported computers instead (`LINUX_SHIPPED`). A user agent cannot tell Apple Silicon from Intel, so every visitor sees it.
- **Live deploy verification**: `pnpm desktop:verify-hosted` checks the deployed `ontologyatlas.com` root/download pages, and that `/en/` and `/en/download/` both canonicalize to `/en/download/` with the hreflang set the live sitemap declares, after the Pages workflow deploys; on a published release it also runs `pnpm desktop:verify-download` for that tag. It asserts only **server-rendered** text: a loaded-vault map hydrates client-side, so its in-app CTAs never reach the static HTML — expecting them is what kept this gate failing on every Pages deploy while the site itself was fine (5/5 runs red, 2026-07-26~27). Expected download copy is read from `messages/ko.json` instead of duplicated in the checker, so the contract is "the page renders its own copy" and cannot drift: title, source-code CTA, both platform headings, the Windows beta trust state, the hosted-site scope note, a stable GitHub Releases href, and no `/releases/latest` dependency.
- **Footer**: a colophon on the closing's grid: the Atlas symbol and name with the trademark notice under it on the left; in the map's column the license and third-party licenses (`/third-party-licenses.txt`, generated by `pnpm notice:build`), the *Code signing policy* (`/guide/code-signing`) and *Privacy* (`/guide/trust`) links and the stack line. Below `sm` the guide and changelog links lead it
