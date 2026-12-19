---
title: Linux Release
doc_type: spec
status: historical
area: release
date: 2026-12-11
decisions: [1e60c9fb-8124-496b-afd4-6a44b6d5a295]
---

# Linux Release

## Person and moment

A developer runs Claude Code or Codex on a Linux x64 workstation and opens
`/download`. They want the app that shows what the agent understood. Today the
main button downloads the Apple Silicon DMG, and a sentence says there is no
Linux app (`messages/en/download.json:20`). Next comes someone learning coding
agents on Linux, then someone who wants the ontology without an agent.

Observed: the owner, 2026-12-11, "just ship Linux outright" (translated): the
whole app, not a beta. Record `ce69837e`'s falsifier names "a request for Linux".
No Linux person has been captured installing Atlas; criterion A1 captures one.

## Today

- **No Linux release.** The bundle targets only `app` (`src-tauri/tauri.conf.json:46-48`),
  and the release builds macOS and an unsigned Windows beta (`.github/workflows/release-macos.yml:288`, `:595`).
  `README.md:49` and `:149` say there is no Linux app, and so do the localized
  READMEs.
- **Measured by the lead, 2026-12-11, on main `ada198c1c4`.** The machine was an
  OrbStack Ubuntu 24.04 arm64 machine, not x64 22.04.
  - `cargo check -p ontology-atlas` fails with exactly 16 errors, all from
    `keyring` in `src/jev.rs`, `src/secrets.rs` and `src/connectors/secrets.rs`.
    `keyring` is declared only for macOS and Windows (`src-tauri/Cargo.toml:219`, `:226`).
  - With a Linux `keyring = { version = "3", features = ["async-secret-service", "tokio", "crypto-rust"] }`,
    the crate compiles cleanly.
  - The build script needs `binaries/ontology-atlas-mcp-<triple>` to exist.
  - `tauri build --bundles deb,appimage` produced a `.deb`. The AppImage step
    failed until `xdg-utils` was installed, because `xdg-mime` was missing.
  - On arm64, `gemm-f16` (through `candle-core`) does not compile without
    `-C target-feature=+fp16`.
  - The debug app, under Xvfb and `dbus-run-session`, rendered the first-run
    screen and the example map canvas correctly on WebKitGTK. Capture:
    `/private/tmp/claude-501/s/441250401776/scratchpad/linux-first-run.png`.
  - That screen's footer said "Your files stay on this Mac"
    (`firstRun.trustSentence`). "this Mac" appears on 39 lines of `messages/en`.
- **No CI compiles Linux app code** ("compiled by neither": `.github/workflows/windows-beta-check.yml:317`).
  The release reads only Checks and Windows verdicts (`release-macos.yml:129`).
- **Linux MCP programs already ship** in the `.mcpb`: static musl x86_64 and
  aarch64 builds (`release-macos.yml:140-153`, `:877-903`).
- **Connect writes the sibling of the running executable** (`src-tauri/src/agent_setup.rs:29-36`).
  An AppImage runs from a mount point that changes with each launch.
- **Signing is split from building.** Build jobs reference no secret
  (`release-macos.yml:284-286`). The credentials check holds every secret and
  runs no install or build (`:395-404`). `sign-macos` signs in `release-signing`
  after the build (`:429-433`). This follows records (63), (64) and (65)
  (`docs/DECISIONS.md:2417-2443`). The updater key is repository-scope and
  irreplaceable (65).
- **The update feed is macOS-only in three places.**
  - `build-updater-manifest.mjs:24-27` builds the feed for macOS alone.
  - `scripts/download/check-macos-download-release.mjs:21` and `:645-651`
    require exactly `darwin-aarch64`.
  - `scripts/download/stage-hosted-updater-manifest.mjs:76-80` throws on any
    other key. `deploy-pages.yml:78-79` runs it.
  - Automatic checks run on macOS only (`src/features/app-update/model/update-state.ts:88-91`).
- **The pinned updater can install a package with root.** tauri-plugin-updater
  2.10.1 tries `linux-<arch>-<installer>` before `linux-<arch>`. For a `.deb`
  or `.rpm` it falls back from `pkexec` to collecting the password inside the
  app, and installs from a user-writable temp path after verifying
  (`updater.rs:1106-1202`).
- **AppImage tools are fetched unpinned.** tauri-bundler 2.11.4 downloads
  linuxdeploy, AppRun and plugins at bundle time, and skips a file already in
  its tool cache (`linuxdeploy.rs:222-262`).
- **Deep link.** The handler registers in `setup` (`src-tauri/src/lib.rs:233-243`),
  after the single-instance and deep-link plugins (`:136-140`).
- **The installed-app check exists.** `ONTOLOGY_ATLAS_VERIFY_WEBVIEW`
  (`src-tauri/src/webview_verify/mod.rs:9-20`) reports route arrival and map
  pixels. `validateWebviewVerifyPayload` judges that report
  (`scripts/lib/verify-macos/payload-contract.mjs:120-145`). The Windows smoke
  sleeps 10 s instead (`release-macos.yml:723`).
- **The website treats Linux and Android tablets as Macs** (`src/views/download/lib/release/visitor-platform.ts:6-9`).
- **Peer, measured 2026-12-11.** stablyai/orca v1.4.305 had these downloads:
  Linux x64 AppImage 2,761, `.deb` 2,382, `.rpm` 2,118; Linux arm64 339 in all;
  Windows x64 7,111.

## Patterns that already worked

| Pattern | Mechanism | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| Orca's three Linux formats (above) | each format meets one install habit; none dominates | arm64 doubles the matrix for 4.5% | AppImage, deb, rpm | one Tauri build on system WebKitGTK |
| Tauri installer-keyed feed ([source](https://docs.rs/crate/tauri-plugin-updater/2.10.1/source/src/updater.rs)) | each install type gets its own bytes | a bare `linux-x86_64` key hands AppImage bytes to a deb | one key per installer | the deb and rpm entries feed a download, not an install |
| Browsers' downloaded installers | the browser verifies the file and the person runs the installer | people skip the step | download, verify, show one command | the command is exact and copyable |
| Tauri's Linux graphics guidance ([source](https://v2.tauri.app/develop/debug/linux-graphics/)) | `WEBKIT_DISABLE_DMABUF_RENDERER=1` fixes NVIDIA's blank window | slower path, some CSS effects lost | set only on NVIDIA's proprietary driver, only if the variable is unset | map fallbacks already cover it |

Flatpak lost on an assumption from its documented sandbox. Atlas runs Git, agent
CLIs and the person's shell, so it would need host access and
`flatpak-spawn --host`, which removes the sandbox Flatpak is chosen for.

## Problem and alternatives

The cause is a missing build, not missing copy. Ranked by value to the person
against cost:

1. An x64 app: slices A and B.
2. arm64: Later 1.
3. An apt or dnf repository: Later 2.

| Choice | Options weighed | Chosen and why |
|---|---|---|
| Formats | status quo; AppImage only; three formats; Flatpak | three formats: the same build emits all three, and deb plus rpm were 62% of Orca's Linux x64 |
| deb/rpm updates | (a) download, verify, show the command; (b) the plugin's privileged install | (a): (b) collects a root password inside a WebView app and installs from a user-writable path; (a) keeps root out of Atlas |
| Signing | GPG; `.sha256` plus attestation, with the updater key in a separate job | the second: no new key to guard; the updater key stays out of every job that runs third-party build code, as on macOS |
| Linux buttons | AppImage first; deb first; three equal | three equal, ordered deb, rpm, AppImage. A user agent cannot name the distribution. Tauri's AppImage carries its own WebKitGTK, which is only as new as the last Atlas release, needs libfuse2 on 22.04 and 24.04, and registers no menu entry or URL. A single primary would guess wrong for most visitors |
| Keyring | Secret Service; a file in app data | Secret Service (measured to compile). It has no per-app access control: any process running as the person, an agent Atlas starts included, reads the key without a prompt. The copy says so. Changing the backend later loses stored keys, so this is one-way |

## Flow

1. When a Linux x64 visitor opens `/download` before Linux is stable, Atlas
   leads with the sample map, as for a phone. The Mac and Windows buttons sit
   below, with today's `otherComputers` sentence.
2. Once Linux is stable, the visitor sees three equal buttons: `linuxDebCta`,
   `linuxRpmCta` and `linuxAppImageCta`. Under them come `linuxAppImageNote`,
   `trustLineLinux` and `factMinLinux`.
3. When they install with `apt install ./…` or `dnf install ./…` and start
   Atlas, the first-run screen says "this computer".
4. When they open a folder, the map draws on canvas 2D. Light and Neural GL
   appear only on a hardware renderer. On NVIDIA's driver the DMABUF variable
   is set.
5. When they press Connect, Atlas writes `/usr/bin/ontology-atlas-mcp` for deb
   and rpm, or `<app data>/bin/ontology-atlas-mcp` for the AppImage. The agent
   still starts it after Atlas quits.
6. When they save an API key, the box shows `models.pasteSafetyLinux`. If no
   keyring answers, Atlas shows `nativeErrors.keyring-unavailable`, the key stays
   typed, and nothing is stored.
7. When a stable update exists, a deb or rpm install shows
   `availableBodyLinuxPackage` with `downloadPackage`. Atlas saves the verified
   file to the Downloads folder and shows `packageReadyTitle`, `packageReadyBody`
   and the command with `copyCommand`. An AppImage shows the macOS card and
   replaces its own file.
8. When the agent is wrong or the evidence is missing, the release refuses. A
   download whose signature fails is deleted and shows `failedBodyLinuxPackage`.
   An unwritable AppImage shows `failedBodyAppImage`. A failed smoke publishes no
   file for that tag.

## States

| State | Web | macOS app | Linux app |
|---|---|---|---|
| Linux x64 visitor, Linux not stable | sample map leads; Mac and Windows buttons outline; `otherComputers` | Out of scope — no download in the app | Out of scope — same |
| Linux x64 visitor, Linux stable | three equal buttons, `linuxAppImageNote`, `trustLineLinux`, `factMinLinux`, `otherComputersWithLinux`, FAQ `linux` | Out of scope | Out of scope |
| Android or arm64 Linux user agent | handheld or other-computer path: sample first | Out of scope | Out of scope |
| App address in a browser | `appOnly.otherComputersWithLinux` once stable, else today's | Out of scope — never paints | Out of scope — never paints |
| First run | Out of scope | "this computer" wording | "this computer" wording; next: open a folder |
| Software GL | Out of scope | unchanged | canvas 2D, Neural `unaccelerated`, no light |
| Key save | Out of scope | `models.pasteSafety` | `models.pasteSafetyLinux`; on failure `keyring-unavailable`, key kept |
| Update available | Out of scope | unchanged | AppImage: `availableBody`; deb/rpm: `availableBodyLinuxPackage`, `downloadPackage` |
| Package downloaded | Out of scope | Out of scope — macOS installs in place | `packageReadyTitle`, `packageReadyBody`, command, `copyCommand` |
| Update failed | Out of scope | unchanged | `failedBodyLinuxPackage` or `failedBodyAppImage`; next: Try again |

## Copy

Written to `messages/{en,ko}/` in `download.json`, `appOnly.json`,
`appUpdate.json`, `agents.json` and `nativeErrors.json`.

| Key | Where | English |
|---|---|---|
| `download.linuxDebCta` / `linuxRpmCta` / `linuxAppImageCta` | three equal buttons | Download .deb (Ubuntu, Debian) / Download .rpm (Fedora) / Download AppImage (other distributions) |
| `download.linuxAppImageNote` | under the buttons | The AppImage needs libfuse2 (on Ubuntu 24.04, libfuse2t64), adds no menu entry, and carries its own WebKitGTK, updated with each Atlas release. |
| `download.heroLinuxCta` | hero row | Linux x64 |
| `download.trustLineLinux` | trust line | Free · No sign-up · Each file has a checksum and a build record GitHub signed |
| `download.factMinLinux` | Requires fact | Linux x64 with glibc 2.35 or later: Ubuntu 22.04, Debian 12, Fedora |
| `download.otherComputersWithLinux`, `appOnly.otherComputersWithLinux` | under the buttons, app-only page | The app runs on Apple Silicon Macs, on Linux x64 and, as a beta, on Windows x64. On an Intel Mac, an Arm Linux computer or a phone, … (links as today) |
| `download.faq.items.linux` | FAQ, only when a Linux asset exists | Which Linux file should I download? / Pick the .deb on Ubuntu 22.04 or later and Debian 12 or later, the .rpm on Fedora, and the AppImage elsewhere with glibc 2.35 or later. … |
| `appUpdate.availableBodyLinuxPackage` | update card | Atlas downloads the new {format} file to your Downloads folder and checks its signature. You then install it with one command, because a package installed for every account needs your administrator password. |
| `appUpdate.downloadPackage` | button | Download {format} |
| `appUpdate.packageReadyTitle` / `packageReadyBody` | card | {version} is in your Downloads folder / Install it in a terminal with the command below. The new version starts the next time you open Atlas; your folders and settings stay as they are. |
| command (not translated) | card, monospace | `sudo apt install '<path>'` or `sudo dnf install '<path>'` |
| `appUpdate.copyCommand` | button | Copy command |
| `appUpdate.failedBodyLinuxPackage` | card | Atlas could not download or check the new {format} file, so nothing was saved. Try again, or download {version} from the download page. |
| `appUpdate.failedBodyAppImage` | card | Atlas could not replace its AppImage file at {path}. Move the file to a folder you can write to, such as ~/Applications, and try again, or download {version} from the download page. |
| `agents.models.pasteSafetyLinux` | key box, Linux | Your key is stored in this computer's keyring. Any program running under your account can read it there without asking, including agents Atlas starts. … |
| `agents.models.jev.pasteSafetyLinux` | Jev key box, Linux | Your key is stored in this computer's keyring, where any program running under your account can read it without asking. Atlas sends it to {host} only when you send a check. |
| `nativeErrors.keyring-unavailable` | key save | Could not reach a keyring on this computer, so the key was not saved. Start or unlock your desktop's keyring (GNOME Keyring or KDE Wallet) and save again; the key you typed stays in the box. |

**"this Mac" (slice A).** Slice A rewords 32 keys on every platform, which
also corrects Windows:

- In English, "this Mac" becomes "this computer" and "This Mac" becomes
  "This computer".
- In Korean, the same keys replace the Mac phrase with the word for "this
  computer"; every particle that follows is unchanged.

The keys by namespace:

- `automations`: `allowHere.{waiting,changed,paused,state,button}`,
  `unrecorded.schedule`, `editWidens`, `noAgentReview`,
  `recheck.{noAgent,offHere}`, `builder.{noAgent,kindChanges}`.
- `connectors`: `waitingHere`, `waitingChanged`, `allowHere`.
- `docsVault.desktopWelcome.body`, `firstRun.trustSentence`,
  `firstRunStarter.codeExplainTrust`, `gitBriefing.startUngrantedBody`,
  `harness.grantBody` and `harnessImprove.managed.body`.
- `library`: `questionDesk.jev.noKey`, `rounds.ledger.noAgent`.
- `libraryImport`: `connectTokenWho`, `secretSaveFailed`, `noAgentBodyRuntime`.
- `nav.settingsMenu.sectionPurpose.workshop`, `prBriefing.githubNotReady` and
  `settingsGathered.workshop.readsCaption`.
- `workStatus`: `repoLine`, `reads.promise`, `preview.ungrantedBody`.

Surfaces that render only on macOS keep "this Mac": `hostedSessions.*`,
`openIn.*` and `workStatus.load.{status,mac,macNoGpu,gpuMissing}`.

The catalogues are not changed in this draft.
`tests/e2e/harness/automations-workspace.spec.ts:198`, `:267`, `:271` and `:282`
pin the old automation strings, so the builder changes the copy and those
assertions in one commit.

The documents change in slice B:

- `README.md:49` and `:149`, and the matching sentences of the localized
  READMEs, section for section.
- `docs/FEATURES.md:109` and `:223`.
- `docs/features/download.md:26`.

## Edge cases

- **Counts.** A release carries zero Linux files (before slice A) or three.
  Fewer than three refuses the release. The largest measured Linux vault is none:
  the walk opens the 87-node `docs/ontology`.
- **First run without a keyring.** The save fails with `keyring-unavailable`;
  it is not a crash.
- **Hangul.** Typed through IBus in the walk.
- **Moved or replaced program.**
  - A moved AppImage still has its app-data MCP copy.
  - The copy is written as a temp file in the same folder, set to mode 0755,
    fsynced, then renamed over the old one.
  - A copy of a newer version is never replaced by an older bundle.
  - A rename while an agent runs the old copy leaves that process running.
- **Downloads.** A missing Downloads folder falls back to the home folder. An
  existing file of the same name gets a numbered name.
- **Two instances.** Single instance holds (`Cargo.toml:195`).
- **Offline.** All work continues except the update check.
- **Visitors.** Chrome's reduced user agent says `x86_64` on arm64, so such a
  visitor sees x64 buttons. The buttons and `factMinLinux` say x64. Android
  tablets become handheld: that is a new rule, since today they count as a Mac.

## Out of scope

- **arm64.** 4.5% at Orca, no managed Node entry (`src-tauri/src/acp/install/node.rs:46-60`),
  and `gemm-f16` needs `+fp16` (Later 1).
- **GPG repositories** (Later 2). **Flatpak and Snap** (see Patterns).
- **The AppImage menu entry and URL registration** (Later 3).
- **Intel Mac.** Record `d7a8ee52` stands.

## Acceptance criteria

### Slice A: build, gates, beta

The slice holds the keyring fix, the Linux check lane, the three formats, the
smoke, `sign-linux`, attestation and a beta release.

1. **The moment, at beta.** Given the first `vX.Y.Z-beta.N`, the owner installs
   it by hand from its GitHub pre-release page in OrbStack Ubuntu 22.04, through
   Xvfb and VNC bound to `127.0.0.1`. The walk runs once with the `.deb` and once
   with the AppImage. Each step is captured on the pull request:
   - the release page, install, and the first run saying "this computer";
   - open `docs/ontology`, then the map;
   - Connect for Claude Code, then `tools/list`, quit and relaunch, then
     `tools/list` again;
   - one in-app agent (ACP) turn answered beside the map;
   - a key save without a keyring showing `keyring-unavailable` with the key
     kept, then a save that works with `gnome-keyring-daemon`;
   - Hangul typed in the editor;
   - `xdg-open 'ontology-atlas://…'` with Atlas closed, then again with it open.

   If the closed case fails, the `.desktop` files ship without the scheme and
   this spec gains a Revisions line. Checked by the installed-app walk.
2. **Compiles, with a lane.** Given a change under `src-tauri/**`, then
   `cargo check` and clippy run in `container: ubuntu:22.04`, and
   `require-green-ci` refuses a tag without a green verdict. Checked by
   `scripts/desktop/check-release-ci-runs.test.mjs`.
3. **Build floor and pinned tools.** Given a tag, the build runs in
   `container: ubuntu:22.04` and has no updater key. Each linuxdeploy, AppRun and
   plugin file is pre-seeded into Tauri's tool cache and pinned by SHA-256, with
   the reason written in the workflow. A changed pin fails, and so does any
   binary that needs more than `GLIBC_2.35`. Checked by the release workflow and
   a workflow contract test.
4. **Smoke.** Each file runs on containers pinned by digest: the `.deb` on
   `ubuntu:22.04` and `debian:12`, the `.rpm` on Fedora, and the AppImage on
   Ubuntu 22.04 and 24.04, Debian 12 and Fedora. Each launch, under Xvfb and
   `dbus-run-session`, passes `validateWebviewVerifyPayload`: the route arrives,
   and the map canvas reports pixels. The installed MCP program passes
   `verify-mcp-binary.mjs` and equals the `.mcpb`'s linux-x64 program by SHA-256.
   A planted failure stops staging. Checked by the release workflow and
   `verify-macos-app-launch.payload-contract.test.mjs`.
5. **Sign after smoke.** Given passing smoke, then `sign-linux` runs in
   `release-signing`, receives `TAURI_SIGNING_PRIVATE_KEY`, and signs only the
   AppImage, `.deb` and `.rpm` that passed. It runs no install and no build.
   Checked by `tests/contract/security/workflow-security.contract.test.ts`.
6. **Provenance.** Each Linux file is uploaded with its `.sha256` and `.sig`
   and attested exactly once; promotion keeps equal SHA-256. Checked by
   `release-asset-paths.contract.test.ts` and `promote-beta-release.test.mjs`.
7. **Stable MCP path and NVIDIA guard.** On an AppImage, Connect writes
   `<app data>/bin/ontology-atlas-mcp`. Replacing that copy while the old one
   runs leaves the old process answering and the new copy at the new version,
   and an older bundle never replaces a newer copy. Separately, with
   `/proc/driver/nvidia/version` present and the variable unset, Atlas sets
   `WEBKIT_DISABLE_DMABUF_RENDERER=1`. Checked by Rust unit tests.

8. **Neutral wording.** After slice A, the 32 keys listed under Copy say "this
   computer" on every platform. The three macOS-only surfaces keep "this Mac".
   Checked by criterion A1's first-run frame and the updated
   `automations-workspace.spec.ts`.

### Slice B: feed, updates, website, promotion

1. **Feed and validators.** A stable `latest.json` holds `darwin-aarch64`,
   `linux-x86_64-appimage`, `linux-x86_64-deb` and `linux-x86_64-rpm`, and never
   a bare `linux-x86_64`.
   - `check-macos-download-release.mjs` and `stage-hosted-updater-manifest.mjs`
     accept exactly that set and refuse a missing or extra key.
   - `deploy-pages.yml` stages it.

   Checked by their tests and `build-updater-manifest.test.mjs`.
2. **Updates and recovery.** On Linux, automatic checks run.
   - A deb or rpm install downloads, verifies and saves the file and shows the
     exact command; it never asks for a password.
   - A tampered file is deleted and shows `failedBodyLinuxPackage`.
   - An AppImage in a read-only folder shows `failedBodyAppImage`, and the
     running version keeps working.

   Checked by `update-state.test.ts` and a Rust test that verifies, saves and
   deletes. On the second stable Linux release, a walk updates a `.deb` with the
   copied command.
3. **Website.** Moved to `docs/specs/2026-12-11-website-restructure.md`,
   criterion 4, which keeps these facts: a Linux x86_64 user agent sees the
   sample map first until a Linux asset exists and three equal buttons (deb,
   rpm, AppImage) once it does, never the DMG as primary; Android and arm64
   Linux take the sample path; FAQ `linux` appears only with a Linux asset.
4. **Promotion.** The first Linux beta becomes stable with the same bytes, and
   the README and feature documents name Linux x64. Checked by
   `promote-beta-release.test.mjs` and `pnpm docs:links`.

## Risks

1. **Real GPUs blank or crash.** CI and OrbStack render only with llvmpipe, so
   proprietary NVIDIA, Wayland and fractional scaling are unseen.
   - Answer: the NVIDIA guard.
   - Probe: label the first ten Linux issues by GPU and session type.
   - Retreat: three reports with the guard active widen it to every GPU.
2. **deb and rpm users never run the command** and stay on old versions.
   - Probe: compare previous and current `.deb` downloads a week after each
     release.
   - Answer: the command is one copy away. Later 2 gives `apt upgrade`.
3. **First contact breaks.** An AppImage without libfuse2, or a cold-start
   deep link lost before the handler registers (`lib.rs:233-243`).
   - Answer: `linuxAppImageNote` states libfuse2 and lists the deb first.
   - Criterion A1 tests the cold link and drops the scheme if it fails.

## Later

1. **arm64.** Next when one request names Linux arm64. It first needs `+fp16`
   for `gemm-f16` or a `candle` build without it, and a linux-arm64 Node entry.
2. **apt and dnf repositories with GPG.** Next when an issue asks for
   `apt upgrade`, or risk 2's probe shows half of deb users a release behind.
3. **AppImage menu and URL registration on a press.** Next when an "Add to
   Atlas" link fails for an AppImage user.
4. **A Linux GPU lane.** Next when risk 1's retreat fires.

## Owner question

None. arm64 is deferred on measured cost: `gemm-f16`, the Node entry, and a 4.5%
share. Reversing it is Later 1.

## Revisions

- 2026-12-11: first draft.
- 2026-12-11: applied the code-reviewer's "fix the spec first".
  - deb and rpm update by download and an exact command, never a privileged
    install.
  - `sign-linux` is split from the build, and AppImage tools are pinned.
  - The keyring backend was measured; its shared access is stated as one-way.
  - The macOS-only feed validators are in scope.
  - A Linux CI lane was added.
  - The smoke reuses the webview verify payload.
  - Buttons are three equal; "this Mac" rewording is specified for slice A; the lead's
    OrbStack measurements are recorded.
  - Split into slices A and B.
- 2026-12-11: the website part of slice B (criterion B3, the "Linux x64 visitor"
  and "Android or arm64" States rows, and the `download.*` and `appOnly.*` Linux
  copy) moved to `docs/specs/2026-12-11-website-restructure.md`, which owns the
  website; its facts are unchanged.
- 2026-12-19: status set to historical. Shipped: release-macos.yml builds Linux x64 and arm64, linux-check.yml runs, /download lists Linux files.
