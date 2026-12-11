---
title: Linux Release
doc_type: spec
status: draft
area: release
date: 2026-12-11
decisions: [1e60c9fb-8124-496b-afd4-6a44b6d5a295]
---

# Linux Release

## Person and moment

A developer who runs Claude Code or Codex on a Linux x64 workstation opens
`/download`, wants the app that shows what the agent understood, and today is
told there is none (`messages/en/download.json:19`). Next comes someone learning
coding agents on Linux, then someone who wants the ontology without an agent.
Both meet the same page and the same missing app.

Observed: the owner, 2026-12-11, "just ship Linux outright" (translated): Linux as a whole app,
not a beta. Record `ce69837e`'s dissent says Linux visitors keep only the sample
map and the MCP server from source, and its falsifier names "a request for
Linux". Nothing observed exists of a Linux person installing or using Atlas: no
capture, walkthrough or installed Linux build. Capturing that moment is
criterion 1.

## Today

- **No Linux app.** The bundle targets only `app` (`src-tauri/tauri.conf.json:46-48`);
  the release builds macOS (`.github/workflows/release-macos.yml:288`) and an
  unsigned Windows beta (`:595-599`). README says "There is no app for Linux"
  (`README.md:49`, also `:149`), and so do `README.{ko,ja,zh}.md` (`:49`, `:44`, `:44`).
- **The app crate does not compile for Linux yet.** `keyring` is declared only
  for macOS and Windows (`src-tauri/Cargo.toml:219`, `:226`), while
  `src-tauri/src/secrets.rs:5` and `src-tauri/src/jev.rs:9` use it ungated.
  Linux-gated app code "is compiled by neither" CI runner, since Linux would need
  GTK/WebKitGTK headers (`.github/workflows/windows-beta-check.yml:317`,
  `scripts/ci/run-ci-lane.mjs:32-33`). Some Linux arms already exist: single
  instance and deep link (`Cargo.toml:195-201`), reveal in file manager
  (`src-tauri/src/app_shell/mod.rs:88-98`), the managed Node runtime for
  linux-x64 only (`src-tauri/src/acp/install/node.rs:46-60`).
- **Linux MCP programs already ship.** Static musl x86_64 and aarch64 programs
  are built on native runners (`release-macos.yml:140-153`) and packed into the
  `.mcpb` (`:877-903`).
- **Connect writes the sibling of the running executable** (`src-tauri/src/agent_setup.rs:29-36`).
  An AppImage runs from a mount point that changes with each launch, so that path
  would stop working when Atlas quits (inference; the AppImage mount behaviour is
  not yet observed on Atlas).
- **Updates.** One feed, `latest.json` (`tauri.conf.json:81-86`), lists exactly
  `darwin-aarch64` (`scripts/desktop-release/build-updater-manifest.mjs:24-27`).
  Automatic checks run on macOS only (`src/features/app-update/model/update-state.ts:88-91`).
  The pinned updater, tauri-plugin-updater 2.10.1 (`src-tauri/Cargo.lock:5739-5740`),
  tries the key `linux-<arch>-<installer>` before `linux-<arch>` and installs a
  `.deb` with `dpkg -i` or an `.rpm` with `rpm -U` through `pkexec`, then a
  graphical `sudo`
  ([source](https://docs.rs/crate/tauri-plugin-updater/2.10.1/source/src/updater.rs)).
- **Proof of origin.** `attest-release` signs Sigstore build provenance for the
  DMG, the updater archive, the Windows `.exe` and the `.mcpb`
  (`release-macos.yml:975-1000`), and the contract fails when an installer kind
  is uploaded without being attested
  (`tests/contract/release/release-asset-paths.contract.test.ts:237-245`).
- **The website treats Linux as a Mac.** `detectVisitorDesktopPlatform` returns
  `mac` for every non-Windows desktop (`src/views/download/lib/release/visitor-platform.ts:6-9`),
  so a Linux visitor's main button downloads the Apple Silicon DMG.
- **Renderers already degrade.** The light layer returns no layer without
  WebGL2 or on a software renderer (`src/widgets/ontology-map/light/light-layer.ts:131-136`).
  Neural stays on canvas 2D when the renderer is `unaccelerated` (`neural-gl-stage.ts:160`).
  `llvmpipe` counts as software (`src/shared/lib/map-canvas/webgl-probe.ts:1`).
- **Vault.** The census holds 87 nodes, and none of them mentions desktop release
  (`list_concepts`, 2026-12-11).
- **Peer, measured 2026-12-11** (`gh api repos/stablyai/orca/releases`, v1.4.305):
  Linux x64 AppImage 2,761, `.deb` 2,382, `.rpm` 2,118 downloads (7,261 in total);
  Linux arm64 339 across all three formats; Windows x64 `.exe` 7,111.

## Patterns that already worked

| Pattern | Mechanism and why it worked | How it fails | Atlas borrows | New in Atlas |
|---|---|---|---|---|
| Orca's three Linux formats (measured above) | each format meets one install habit, and none dominates: AppImage 38%, deb 33%, rpm 29% of x64 | arm64 builds carry 4.5% of Linux downloads for a doubled matrix | AppImage, deb and rpm from one build | one Tauri build, with WebKitGTK in place of a bundled Chromium |
| Tauri's installer-keyed update targets ([source](https://docs.rs/crate/tauri-plugin-updater/2.10.1/source/src/updater.rs)) | one feed serves each install type its own bytes | a bare `linux-x86_64` key hands AppImage bytes to a deb install, and `dpkg` refuses them | one key per installer and no bare key | the feed refuses to build without all three |
| Tauri's Linux graphics guidance ([source](https://v2.tauri.app/develop/debug/linux-graphics/)) | `WEBKIT_DISABLE_DMABUF_RENDERER=1` cures the blank window on NVIDIA's driver | it gives up the faster path, and some CSS effects degrade | set it only on NVIDIA's proprietary driver, and only when the person has not set it | the map's canvas fallbacks already cover the slower path |
| Build provenance instead of a signing key (Atlas's own `attest-release`) | anyone verifies with `gh attestation verify`, and Atlas guards no long-lived key | people may not know the command | `.sha256` plus attestation for each Linux file | the download page's FAQ names the command |

Flatpak lost (assumption, from Flatpak's documented sandbox): Atlas runs Git,
agent CLIs and the person's shell, and reads folders it is granted. Under
Flatpak that needs host filesystem access and `flatpak-spawn --host`, which
removes the sandbox Flatpak is chosen for, and adds a review cycle that Atlas
does not control.

## Problem and alternatives

The cause is that no Linux build exists, so the gap is not a copy problem. The
problems the owner and records name, ranked by value to the person against cost:

1. **No x64 app** (this slice). This is the whole ability. Its cost is
   compiling the crate, three formats and their gates.
2. **arm64 app** (Later 1). 4.5% of Orca's Linux downloads. It needs a managed
   Node entry (`node.rs:46-60`) and its own smoke.
3. **Package repositories with GPG** (Later 2). They give `apt upgrade`, but add
   a key to guard and a repository to host.

| Option | Value | Usability | Feasibility | Local-first fit | Verdict |
|---|---|---|---|---|---|
| Status quo: sample map plus MCP from source | none for using Atlas | the visitor leaves | free | fine | loses: the owner overturned it |
| AppImage only | one file, updates without a password | deb and rpm users (62% at Orca) must change habit | smallest | fine | loses: drops the majority habit for small savings, since the same build emits all three |
| **AppImage + deb + rpm, x64** | the whole app for three habits | each installs the usual way | one more runner job, plus a smoke for each format | fine: nothing leaves without an action | **chosen** |
| Flatpak on Flathub | store discovery | sandbox prompts | host escape needed | weak | loses (above) |

**Decisions.**

- **Formats.** AppImage, `.deb` and `.rpm`, x64 only. File names are
  `ontology-atlas_<version>_amd64.AppImage`, `ontology-atlas_<version>_amd64.deb`
  and `ontology-atlas-<version>-1.x86_64.rpm`.
- **Updates.** Every format updates in the app. `latest.json` lists
  `linux-x86_64-appimage`, `linux-x86_64-deb` and `linux-x86_64-rpm`, each signed
  with the existing updater key, and never a bare `linux-x86_64`.
  - A deb or rpm install asks for the administrator password through the
    system's prompt.
  - A failed install names its own recovery (Copy).
  - Automatic checks run on Linux.
- **MCP.**
  - The app carries the static musl x86_64 program, the same bytes the
    `.mcpb` carries. One Linux program is built and verified, and it starts on
    any glibc.
  - deb and rpm install it beside the app in `/usr/bin`.
  - The AppImage copies it at launch to `<app data>/bin/ontology-atlas-mcp`,
    replacing the copy when its SHA-256 differs, and Connect writes that path.
    The app data folder is the app-owned location of local-first promise 3.
  - The `.mcpb` is unchanged.
- **Desktop integration.**
  - deb and rpm install a `.desktop` entry: name "Ontology Atlas", category
    Development, the icons already in `src-tauri/icons`, and the
    `ontology-atlas://` scheme as `x-scheme-handler`, the one scheme
    `tauri.conf.json:74-80` declares.
  - The AppImage registers nothing outside itself.
  - No file associations: Atlas opens folders, and macOS declares none either.
- **Renderers.**
  - On NVIDIA's proprietary driver (`/proc/driver/nvidia/version` exists), and
    when the variable is unset, Atlas sets `WEBKIT_DISABLE_DMABUF_RENDERER=1`
    before the webview starts.
  - A software GL keeps today's fallbacks: no light layer, Neural on canvas 2D.
- **Floor.** glibc 2.35 and WebKitGTK 4.1: Ubuntu 22.04 or later, Debian 12 or
  later, and the Fedora releases Fedora supports on the release date. The build
  runs on an Ubuntu 22.04 base.
- **Signing.** No GPG. Each Linux file gets a `.sha256` and build provenance;
  the updater files also get a minisign `.sig`.
- **Channel.** Linux rides decision `6a7d0dc1`. Its first build ships inside a
  `vX.Y.Z-beta.N`, the owner walks it (criterion 1), and promotion publishes the
  same bytes as stable. Linux carries no "beta" label after that.

## Flow

1. When a Linux visitor opens `/download`, Atlas shows the Linux section first.
   It holds `download.primaryCtaLinux` with size and checksum, then
   `download.linuxDebCta` and `download.linuxRpmCta`, under
   `download.trustLineLinux`.
2. When they install the `.deb` with `apt install ./…` or the `.rpm` with
   `dnf install ./…`, the package manager pulls WebKitGTK 4.1, and Atlas appears
   in the application menu.
3. When they start it, Atlas shows the first-run screen. On NVIDIA's driver the
   window paints because the DMABUF variable is set.
4. When they open a folder, the map draws with canvas 2D. Light and Neural GL
   appear only on a hardware renderer.
5. When they press Connect in Agents, Atlas writes `/usr/bin/ontology-atlas-mcp`
   (deb, rpm) or the app-data copy (AppImage). The agent still starts it after
   Atlas quits.
6. When they save an API key and no keyring answers, Atlas shows
   `nativeErrors.keyring-unavailable`. The key stays in the box and nothing is
   stored.
7. When a newer stable exists, Atlas shows `appUpdate.availableTitle` with
   `appUpdate.availableBody` (AppImage) or `appUpdate.availableBodyLinuxPackage`
   (deb, rpm). Install then asks for the password through the system's prompt.
8. When an install fails (a cancelled password prompt, `pkexec` missing, an
   AppImage in a read-only folder), Atlas shows `appUpdate.failedTitle` with
   `appUpdate.failedBodyLinuxPackage` or `appUpdate.failedBodyAppImage`. The
   running version keeps working.
9. When the release CI's smoke for any format fails, Atlas publishes no Linux
   file, and the macOS and Windows files of that tag do not publish either.

## States

| State | Web | macOS app | Linux app |
|---|---|---|---|
| Linux visitor, Linux published | Linux section leads: `primaryCtaLinux`, `linuxDebCta`, `linuxRpmCta`, `trustLineLinux`, `factMinLinux`, `otherComputersWithLinux`; next: download | Out of scope — the app never offers its own download | Out of scope — same |
| Linux not in the newest stable | today's page and `otherComputers`; no Linux button | unchanged | Out of scope — no build exists |
| App address in a browser | `appOnly.otherComputersWithLinux` once Linux is published | Out of scope — never paints in the app | Out of scope — same |
| First launch | Out of scope — website opens no folder | unchanged | first-run screen; next: open a folder |
| Software GL (llvmpipe) | Out of scope | unchanged | map on canvas 2D, Neural `unaccelerated`, no light; next: use the map |
| Connect | Out of scope | unchanged | the path written is stable across launches; next: restart the agent |
| Keyring unavailable | Out of scope | unchanged (`keychain-unavailable`) | `nativeErrors.keyring-unavailable`, key kept; next: start the keyring, save again |
| Update available | Out of scope | unchanged | `availableBody` (AppImage) or `availableBodyLinuxPackage`; next: Install or Not now |
| Update failed | Out of scope | unchanged | `failedBodyLinuxPackage` or `failedBodyAppImage`; next: Try again or download |

## Copy

Written to `messages/{en,ko}/download.json`, `appOnly.json`, `appUpdate.json`
and `nativeErrors.json`. `download.faq.items.linux` also needs `'linux'` in
`FAQ_KEYS` (`src/views/download/model/faq.ts:1`).

| Key | Where it appears | English |
|---|---|---|
| `download.primaryCtaLinux` | main button, Linux visitor | Download AppImage for Linux x64 |
| `download.linuxDebCta` | second button | Download .deb (Ubuntu, Debian) |
| `download.linuxRpmCta` | third button | Download .rpm (Fedora) |
| `download.heroLinuxCta` | hero row, other visitors | Linux x64 |
| `download.trustLineLinux` | under the Linux buttons | Free · No sign-up · Each file has a checksum and a build record GitHub signed |
| `download.factMinLinux` | Requires fact, Linux | Linux x64 with glibc 2.35 or later: Ubuntu 22.04, Debian 12, Fedora |
| `download.otherComputersWithLinux` | under the buttons once Linux is published | The app runs on Apple Silicon Macs, on Linux x64 and, as a beta, on Windows x64. On an Intel Mac, an Arm Linux computer or a phone, `<sample>`see a sample map`</sample>`, or `<guide>`run the MCP server from the source code`</guide>` to connect a coding agent. |
| `appOnly.otherComputersWithLinux` | app-only page | same as above |
| `download.faq.items.linux.q` | FAQ | Which Linux file should I download? |
| `download.faq.items.linux.a` | FAQ | The AppImage runs on any x64 distribution with glibc 2.35 or later and updates itself without a password. The .deb (Ubuntu 22.04 or later, Debian 12 or later) and the .rpm (Fedora) install through your package manager; Atlas updates them too and asks for your administrator password each time. Every file has a .sha256 checksum and a build record you can check with gh attestation verify. |
| `appUpdate.availableBodyLinuxPackage` | update card, deb or rpm | Get it now, or finish what you are doing first. Installing asks for your administrator password, because this package is installed for every account on this computer. |
| `appUpdate.failedBodyLinuxPackage` | update card | Atlas could not install the new {format} package. Download the {format} file for {version} from the download page and install it the way you installed this one. Your folders and settings stay as they are. |
| `appUpdate.failedBodyAppImage` | update card | Atlas could not replace its AppImage file at {path}. Move the file to a folder you can write to, such as ~/Applications, and try again, or download {version} from the download page. |
| `nativeErrors.keyring-unavailable` | key save, Linux | Could not reach a keyring on this computer, so the key was not saved. Start or unlock your desktop's keyring (GNOME Keyring or KDE Wallet) and save again; the key you typed stays in the box. |

The documents change in the same slice:

- `README.md:49` and `:149`, and the matching sentence of each
  `README.{ko,ja,zh}.md` in the same section, say that the app runs on Linux x64
  (AppImage, deb, rpm).
- `docs/FEATURES.md:109` and `:223` read "macOS; Linux x64; Windows x64 beta".
- `docs/features/download.md:26` gains the Linux section.

## Edge cases

- **Counts.** There are zero, one or three Linux files on a release. Zero (a
  release before Linux) shows today's page. Fewer than three refuses the release.
  The largest measured Linux vault is none: the walk opens this repository's
  87-node vault, and the 5,000-node generated vault (`scripts/perf/gen-scale-vault.mjs`)
  is recorded under software GL but gates nothing.
- **First run.** No keyring is a normal state, not a crash. On Wayland, WebKitGTK
  picks its backend itself; Atlas sets nothing.
- **Hangul.** A Hangul folder name and Hangul input in the editor are typed in
  the walk through IBus. The `.desktop` name stays English.
- **Moved, renamed or unreadable things.**
  - An AppImage moved after Connect: the app-data copy still runs.
  - A deleted app-data copy is restored at the next launch.
  - A read-only AppImage folder fails the update with `failedBodyAppImage`.
- **Two edits at once.** Single instance already holds on Linux (`Cargo.toml:195`).
  A second launch focuses the first.
- **Offline.** Everything except the update check works. The check fails quietly,
  as on macOS.
- **Android.** An Android tablet's user agent contains "Linux" and stays
  `handheld`.
- **macOS-only lines.** Abilities that run on macOS only (hosted terminals,
  editors, harness reads) show their existing "macOS only" lines. A line that
  names Windows on Linux is a defect that the walk records.

## Out of scope

- **arm64 Linux.** 4.5% of Orca's Linux downloads. It has no managed Node entry
  yet (Later 1).
- **apt and dnf repositories with GPG.** They need a guarded key and a hosted
  repository (Later 2).
- **Flatpak and Snap.** The sandbox conflicts with Git, agent CLIs and the shell
  (Patterns).
- **AppImage menu and URL registration.** It writes outside the app's own files
  (Later 3).
- **"Keychain" wording in `agents.json`.** Windows already shows it; one wording
  pass covers both (Later 4).
- **Intel Mac.** Record `d7a8ee52` stands, and its falsifier has not fired.
- **openSUSE and Arch.** Their WebKitGTK package names differ and nobody tests
  them; the AppImage serves them.

## Acceptance criteria

1. **The moment, captured first.** Given the first Linux beta, when the owner
   walks it, then the pull request carries the captures. The walk runs in an
   OrbStack Ubuntu 22.04 machine through Xvfb and VNC bound to `127.0.0.1`, once
   with the `.deb` and once with the AppImage. Each frame is one step:
   - `/download` with a Linux user agent
   - install, then first run
   - open `docs/ontology`, then the map
   - Connect for Claude Code, then `tools/list` from the written path
   - quit and relaunch, then `tools/list` again
   - an API key save showing `nativeErrors.keyring-unavailable` with the key
     still typed
   - Hangul typed in the editor

   Checked by the installed-app walk.
2. **Release gate.** Given a tag, when the Linux build runs, then nothing
   publishes unless each of these holds:
   - every binary needs at most `GLIBC_2.35`;
   - the `.deb` installs with `apt` on `ubuntu:22.04` and `debian:12`, the
     `.rpm` with `dnf` on `fedora:latest`, and the AppImage runs extracted on
     `ubuntu:22.04`;
   - each install launches under Xvfb, lives 20 s, and its window capture holds
     more than one colour;
   - the installed MCP program passes `scripts/packaging/verify-mcp-binary.mjs`
     against `docs/ontology` and matches the `.mcpb`'s linux-x64 program by
     SHA-256.

   A planted failure in any one of these stops `stage-macos`. Checked by the
   release workflow and its script tests. This gate cannot prove a hardware
   GPU, Wayland, a desktop keyring, the polkit prompt or the application menu;
   criterion 1 and risk 1 own those.
3. **Feed.** Given a stable stage, when `latest.json` is built, then it holds
   `linux-x86_64-appimage`, `linux-x86_64-deb` and `linux-x86_64-rpm`, each URL
   equal to an uploaded asset, each `.sig` verifying with the `tauri.conf.json`
   key, and no `linux-x86_64`. A missing one refuses. Checked by
   `scripts/desktop-release/build-updater-manifest.test.mjs`.
4. **Provenance.** Given the staged layout, then each `.AppImage`, `.deb` and
   `.rpm` is uploaded with its `.sha256` and attested exactly once, and
   promotion republishes them with equal SHA-256. Leaving one out fails. Checked
   by `tests/contract/release/release-asset-paths.contract.test.ts` and
   `scripts/desktop-release/promote-beta-release.test.mjs`.
5. **Website.** Given a Linux x86_64 Firefox user agent and published Linux
   facts, when `/download` renders, then the Linux section leads with three
   buttons, real sizes and checksums. An Android tablet user agent stays
   handheld. With no Linux facts, the page shows no Linux button and today's
   `otherComputers` sentence. Checked by `visitor-platform.test.ts`,
   `download-choice.test.ts` and `tests/e2e/web-surface-smoke.spec.ts`.
6. **Connect survives.** Given an AppImage launch, when Connect runs, then the
   path written is `<app data>/bin/ontology-atlas-mcp`, never under the AppImage
   mount, and a changed bundled program replaces the copy. Checked by an
   `agent_setup.rs` unit test and criterion 1.
7. **Update and its recovery.** Given Linux, then automatic checks run, and an
   install failure shows `failedBodyLinuxPackage` (deb, rpm) or
   `failedBodyAppImage`, with the running version unchanged and Try again
   offered. Checked by `update-state.test.ts`. On the second Linux stable
   release, an OrbStack walk updates a `.deb` install from the first one.
8. **NVIDIA guard.** Given `/proc/driver/nvidia/version` exists and
   `WEBKIT_DISABLE_DMABUF_RENDERER` is unset, then Atlas sets it to `1` before
   the webview starts. A value the person already set stays as it is. Checked by
   a Rust unit test over an injected file probe and environment.

## Risks

1. **A blank window or crash on real GPUs.** Proprietary NVIDIA, Wayland
   compositors and fractional scaling: CI and OrbStack prove only llvmpipe.
   - Answer: the guard in criterion 8.
   - Probe: the first ten Linux issues are labelled by GPU and session type.
   - Retreat: three blank-window reports with the guard active widen the guard
     to every GPU, at the cost of speed.
2. **deb and rpm updates fail silently in practice.** Causes: no polkit agent,
   a cancelled prompt, a dependency change. People stay on old versions.
   - Answer: installer-keyed feed entries, recovery copy that names the download
     page, and criterion 7's second-release walk.
   - Probe: compare GitHub download counts of the previous `.deb` against the
     current one a week after a release.
3. **First contact breaks before the map.** The AppImage needs FUSE that Ubuntu
   24.04 lacks by default, or the musl program behaves differently from the
   macOS one.
   - Answer: the walk starts the AppImage without `--appimage-extract-and-run`
     on an Ubuntu 24.04 machine. If it fails, the FAQ answer adds the package
     name before stable.
   - The MCP smoke reuses the goldens' program checks.

## Later

1. arm64 AppImage, deb and rpm. Next when one request names Linux arm64, or
   Orca's arm64 share passes 10%.
2. An apt and dnf repository on GitHub Pages with a GPG key. Next when an issue
   asks for `apt upgrade`, or deb and rpm update failures pass 5% of Linux issues.
3. AppImage desktop entry and `ontology-atlas://` registration on a press. Next
   when an "Add to Atlas" link fails for an AppImage user.
4. Platform-true key-store wording ("keyring" on Linux, "Credential Manager" on
   Windows). Next with the first wording report.
5. A Linux GPU lane, such as a self-hosted runner. Next when risk 1's retreat
   fires.

## Owner question

None. arm64 is deferred on Orca's measured 4.5% share and the missing Node
entry. Reversing it adds a matrix row and a Node hash once Later 1's trigger
fires, or at the owner's word.

## Revisions

- 2026-12-11: first draft.
