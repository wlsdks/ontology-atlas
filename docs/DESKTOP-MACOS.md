---
title: macOS Desktop App Track
doc_type: runbook
status: current
area: release
---

# macOS Desktop App Track

This runbook is for the maintainer who builds, verifies, signs, and releases
the **Ontology Atlas** desktop app. It covers local builds, the installed-app
log, release versions, the protected release workflow, Apple signing and
notarization, the Windows beta and the Linux packages. Where a script owns a procedure, the script
wins over this page.

## Shell

The app is a Tauri shell around the same Vite bundle the website ships
(`src-tauri/tauri.conf.json` runs `pnpm build` before packaging and embeds
`src-tauri/target/desktop-frontend`, the app folder that build writes without
the website-only pages and media, `/download` among them). It reads and writes the user's chosen Markdown
vault through a native bridge in `src-tauri/crates/granted-vault/src/`; it is not a backend,
sync layer, or second store. `ontology-atlas` stays the repository, CLI, MCP,
and release-asset name. The surface contract, bridge convention, and routing
live in [ARCHITECTURE.md](ARCHITECTURE.md#surface-contract--the-app-and-the-website).

## Build and verify locally

Local work needs no Apple credentials. Beside Rust (rustup, at the version
`rust-toolchain.toml` pins), the Rust tests need cargo-nextest:
`brew install cargo-nextest` or `cargo install cargo-nextest --locked`.

```bash
pnpm desktop:doctor                       # Tauri CLI, Cargo, rustc, Xcode CLT, vault, MCP handoff
pnpm desktop:check                        # static-export and Tauri scaffold contract
pnpm build && pnpm desktop:smoke          # packaged out/ payload: routes, assets, offline docs
pnpm test:desktop:runtime
pnpm test:desktop:bridge                  # vault shim vs Tauri commands + Rust path guard + manifest from rows = from files
pnpm desktop:dev                          # run the shell against a real vault
pnpm desktop:build                        # unsigned local .app and .dmg
pnpm desktop:verify-app
pnpm desktop:verify-dmg
pnpm desktop:verify-install
pnpm dogfood:walk
pnpm desktop:release-preflight            # local pre-tag gate; its steps are the package.json script
```

- `desktop:doctor` exits 0 as a report; add `-- --require-runtime` to fail on a
  missing prerequisite. An ad-hoc signed local bundle is a warning, not a block.
- `desktop:check` (`scripts/desktop/check-desktop-readiness.mjs`) owns the list of what
  it enforces. The security-relevant parts:
  - `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and
    `mcp/package.json` carry one version, so bundle metadata, DMG filename,
    tag, and the MCP Registry entry agree.
  - No Firebase SDK, Admin, or CLI dependency in the root package.
  - The WebView CSP is enabled; `connect-src` is exactly
    `'self' ipc: http://ipc.localhost` (`'self'` lets the app fetch its own
    bundled files). `scripts/lib/desktop/desktop-csp.mjs` holds the measurement and gates.
    The window loads no page but the app's own (`src-tauri/src/app_shell/own_pages.rs`).
  - `src-tauri/capabilities/default.json` is scoped to the `main` window and
    enumerates permissions by name instead of `core:default`; broad Tauri
    filesystem, shell, HTTP, and opener plugin families are blocked by prefix.
  - `src-tauri/Info.plist` states why the app asks for protected folders and for
    the local network (`NSLocalNetworkUsageDescription`: a program in a
    terminal, or a page of a browser tab, can reach another device on it; this computer's own ports need no permission), lets
    every web view load plain `http`, which only the browser tab does (Atlas's
    own view is held by its CSP and `own_pages.rs`), and declares the app's languages (`CFBundleLocalizations`), without which macOS
    draws its own file panels and menu entries in English.
    `rust-locale-parity.contract.test.ts` holds that list to `src/i18n/locales.ts`.
- The Rust bridge canonicalizes targets and their nearest existing parents, so
  a symlink inside the vault cannot redirect a read, write, mkdir, exists, or
  remove outside the selected root; write parents are checked before
  `create_dir_all`. `test:desktop:bridge` proves it.
- `desktop:verify-app` first reads the languages the built bundle declares to
  macOS, then launches the `.app` for a hold window and fails on
  an early exit; it takes a per-app lock before stale-process cleanup. For a UI
  session, prove a real window through LaunchServices:

  ```bash
  pnpm desktop:verify-app -- --kill-existing --open-app --require-window --require-capturable-window --require-accessibility-window --require-owner-name="Ontology Atlas" --min-window-size=1040x720 --hold-ms=5000
  ```

  Add `--require-accessibility-text="..."` for expected WebView copy,
  `--require-frontmost` for foreground proof, and `--print-window-diagnostics`
  for CoreGraphics, capture, and AX rows on failure.
- `desktop:build` and the release's DMG step write the install window's
  Finder layout without Finder, so they need Python 3.11 or later, the floor of
  both pinned wheels. They take the first fit one of `python3`, `python3.15`
  down to `python3.11`, then what `mise which python3` and
  `uv python find '>=3.11'` name, so a Mac whose own `python3` is 3.9 still
  packages when a version manager holds a newer one. The first run fetches two hash-pinned wheels (`ds_store`, `mac_alias`;
  `scripts/lib/macos-artifact/dmg-ds-store-requirements.txt`) with pip into
  `src-tauri/target/dmg-layout-tool/`, so it needs the network once.
  `desktop:doctor` warns when none of those names is 3.11 or later.
- `desktop:verify-dmg` checks the `.sha256`, runs `hdiutil verify`, mounts
  read-only, and requires `Ontology Atlas.app` plus the `/Applications` symlink.
  It also requires the styled install window: the hidden
  `.background/background.tiff`, a `.DS_Store` holding the window (`bwsp`),
  view (`icvp`, naming the background) and both icon positions (`Iloc`), and
  no other visible entry.
- `desktop:verify-install` copies the app from the mounted DMG to a temporary
  folder, launches it through LaunchServices, runs the bundled
  `ontology-atlas-mcp` against `docs/ontology`, then detaches and cleans up.
- No build makes an updater archive (`createUpdaterArtifacts: false` in
  `tauri.conf.json`), so no build needs the updater private key;
  `desktop:repack-updater` makes and signs the only archive, from the signed app.
  `./script/build_and_run.sh` uses `desktop:build:app:local` and refreshes a
  matching `/Applications/Ontology Atlas.app`.
- `desktop:release-preflight` needs no credentials: it is the fast local proof
  of an unsigned artifact. Source MCP and ontology readiness run separately in
  `pnpm dogfood:release-gate`.
- `desktop:release-artifact` is the credentialed local path;
  `scripts/desktop-release/build-macos-release-artifact.mjs` owns the order: build the
  app folder once, route-smoke it, bundle that same folder, sign the `.app`, repack the updater archive, package the DMG,
  sign the DMG (`desktop:sign:dmg`), notarize and staple,
  `desktop:verify-release-dmg`, then install-smoke the final DMG. The release
  runs `--phase=build` in `build-macos` (`build-release-files-macos.yml`), a job that
  references no secret, and hands the unsigned bundle as a tar archive, through
  `take-release-files`, to `sign-macos`, which
  checks its digest, imports the certificate and runs `--phase=sign`. The
  bundle the build produced is still executed there (the MCP exact-case probe
  and the install smoke). A signing or notarization failure reruns only that
  job. The second job waits for a second macOS runner (5 m 06 s in v2.2.3,
  against 2 m 28 s of work); that wait is the price of keeping third-party
  build code off the runner that holds the signing identity. One exception
  runs there: the DMG layout. Before the certificate import,
  `package-macos-dmg.mjs --prepare` fetches the two hash-pinned
  `ds_store`/`mac_alias` wheels and renders the window background with
  `sharp`; after it, the packaging run executes only those pinned wheels, to
  write the mounted image's `.DS_Store`.

## Installed-app log

A packaged `.app` has no reachable stdout, so the shell writes one rotating
file:

```
~/Library/Logs/dev.jinan.ontology-atlas/ontology-atlas.log
```

Attach it to any installed-app bug report. Its first line stamps the app
version. Rotation keeps one file: at the 5 MiB cap it is replaced.

The log is `Info` level and records what the app did (startup, vault watcher
lifecycle, agent talk events, window-geometry fallbacks), never vault content,
prompts, or secrets. It lives outside the vault, nothing reads it back or
uploads it, and sharing it is the owner's action.
`.ontology-atlas/llm-audit.jsonl` in the vault remains the ledger for opt-in
LLM transfers. Only the Rust side reaches the log: WebView JavaScript errors do
not, so a blank screen with a clean log points at the frontend.

## Release versions

A release tag has one of two shapes, read by `scripts/lib/release-tag.mjs`:

- `vX.Y.Z` is a **stable release**: a normal GitHub release with `latest.json`,
  which installed apps update to and `/download` names.
- `vX.Y.Z-beta.N` (N from 1) is a **beta release**: a GitHub pre-release with no
  `latest.json`. No installed app is offered it and `/download` never names it;
  it reaches only someone who installs its DMG by hand.

`pnpm desktop:release-tag`, the admission job's first check, refuses every other
suffix (`-rc.1`, `-beta.0`, `-beta.1.2`, build metadata). Version files say
`X.Y.Z` on a beta; only the tag carries `-beta.N`, because promotion publishes
the beta's bytes unchanged as `vX.Y.Z` and the updater compares versions.
A stable `latest.json` therefore says `X.Y.Z+<12-hex Git tree>`: a release build
embeds its source tree (`ATLAS_BUILD_TREE`), and the app offers an equal version
only when the trees differ (`src-tauri/src/app_shell/update_offer.rs`), so someone on
an earlier beta of that version is offered the stable. The update card shows
`X.Y.Z` alone.

Each macOS entry in `latest.json` also names `minimum_system_version`, the
oldest macOS its build opens on. Both stable paths copy it from
`bundle.macOS.minimumSystemVersion` in `src-tauri/tauri.conf.json`
(`scripts/desktop-release/build-updater-manifest.mjs`), which refuses a config
without one; nobody types it. The updater plugin ignores fields it does not
know, so the app reads the field from the feed's raw JSON and compares it with
the macOS version it reads from the system, never from the WebView's user agent
(`update_required_system_version` in `src-tauri/src/app_shell/update_offer.rs`). A Mac
below the floor downloads nothing: the update card and the Settings result line
say that the version needs macOS N or later and that the installed version keeps
working, and Later holds that notice as it holds an offer. An entry without the
field, as in every feed before it existed, sets no floor. Raising
`minimumSystemVersion` therefore needs a `Changed` record under
`docs/records/changes/` naming the new floor, the release notes' source,
because older Macs stop receiving updates at that release.

Four places keep a beta off the updater feed and the download page, each with a
test that fails when it is removed: `stage-macos` builds no manifest for a beta
and fails if one appears (`tests/contract/release/beta-release-channel.contract.test.ts`);
`desktop:verify-download -- --beta` refuses a beta that is not a pre-release or
carries `latest.json`; the hosted updater stager
(`scripts/download/stage-hosted-updater-manifest.mjs`, served at the single
endpoint in `src-tauri/tauri.conf.json`) skips pre-releases and beta tags; and
`download:release-facts` refuses a beta tag or a pre-release, with no flag that
accepts one. The app checks the feed automatically
(`src/features/app-update/model/use-app-update.ts`).

A stable release publishes only over a whole green browser run on its own commit:
`pnpm desktop:release-browser-gate -- --sha=<commit> [--tree=<tree>]` passes only when the newest
finished `e2e.yml` run there, among push, schedule and manual runs, ran the
whole suite and passed, and refuses a running, red, partial, expired or absent
run with the dispatch command. A whole run is titled `Browser suite: whole run`,
which outlives its artifacts. It may be a run on an older
commit when only tests of other runners changed since. A beta does not
wait for it, and promotion has no waiting period: it may follow the cut as soon
as that run is green.

## Release runbook

The workflow `.github/workflows/release-macos.yml` is two-stage and dispatched
from `main`; pushing a tag alone starts nothing. An unprivileged admission job
checks `workflow_dispatch` and `refs/heads/main`, then runs main's
`desktop:release-source --mode=admit`: the tag must name the exact head of a
branch `main` merged (the second parent of a merge on `main`'s first-parent
history), or a commit of that history itself. No other commit of a branch is
taken. The commit must contain the newest published stable release, and its `.github/workflows` must
equal those of `main`'s head, whose workflow file runs the release. Every later
job builds, pins and rechecks that tag commit, not `main`'s head, before
signing, draft creation, and publication, so `main` keeps merging during a
release. The jobs that only judge GitHub's state (`require-green-ci`,
`find-release-files`, `take-release-files`) run `main`'s scripts on that
commit's verdicts and files, so a fix to a judge applies to a tag cut before it.
One release or promotion runs at a time (`promote-release.yml` shares the
`desktop-release` concurrency group), and right before a draft becomes public,
`main`'s `desktop:release-source --mode=publish` refuses it when a newer stable
release was published meanwhile or its version is older.

The release builds nothing. The unsigned files come from two workflows that
finish before the tag exists (step 2): `build-release-files.yml` for Windows and
Linux and `build-release-files-macos.yml` for macOS, apart so that a fault on
Windows never throws a finished macOS app away. `take-release-files` is the one
door their files pass. It requires one run of each, on a commit in the release's
history after which only merges and changes to tests nothing ships from came
(`scripts/desktop-release/later-changes.mjs`; a beta takes only its exact tree),
both of one Git tree, and for every file an attestation GitHub signed for that
workflow, commit and run over that run's whole list of files. The programs name
the tree they were built from, and so does `latest.json`, which is why two trees
are refused. Before a build is attested, its binding job lets each build job
name only the files it builds. Files that fail are never signed.

Before a signing key is used, `require-green-ci` reads the finished verdicts
(Rust on Windows and Linux, Rust on macOS, the full-set Checks and, for a stable
release, the whole browser suite) and the two dependency audits pass. One macOS
runner then signs the app and the Intel MCP program. Before staging, each file
is compared once more, with the digest the job that verified or signed it
reported: an artifact can be replaced by any job of the run, a job's output only
by that job.

Three paths use it. **Beta, then promotion**: cut `vX.Y.Z-beta.N`, install it by
hand, then promote the same bytes to `vX.Y.Z` (steps 1 to 3, then step 7).
**Direct stable cut**: cut `vX.Y.Z` (steps 1 to 6) with the one command below.
A fix found while using a beta merges to `main` and is cut as the next
`-beta.N`; a promotion is never patched.

### One command

A direct stable cut is one command, from the version branch to publication:

```bash
pnpm desktop:release -- --ref=<version branch>
```

Before it, the version branch contains `main` and its own last commit, is pushed
and has a draft pull request. Run the command in the background: it takes hours.
It asks GitHub and Git how far the release is and does the next step:

| What is true | What it does next |
|---|---|
| The pull request is open, nothing asked yet | What `pr:land` refuses at once, a red whole browser or Rust run of `main` whose commit the branch holds, and `desktop:release-github`: secrets, environments, version files, a free tag and Release |
| Nothing refuses it | `pr:ci`, so the landing's own checks run beside the others, then `desktop:release-prepare`: every check and every file of the branch's head |
| The head is prepared | `pr:land`. A head that moved is prepared again first |
| The pull request is merged, no tag yet | `desktop:release-source --mode=candidate` and `desktop:release-tag` on the merged head; when this process did not prepare that commit, also the release's own verdicts on it |
| The release would admit it | Pushes `vX.Y.Z` of `package.json`: on the merge commit when it holds the prepared files unchanged, else on the prepared commit |
| The tag is pushed | `desktop:release-source --mode=admit`, and `desktop:release-prepare` on the tag when this process did not prepare it |
| No release run exists | Dispatches it |
| The run is going | Watches it |
| The run waits at the `release` environment | Stops with exit 0 and prints what to check and the approval command (step 4) |
| The release is public | Opens the `/download` facts pull request, lands it, then `desktop:release-status` |

It writes nothing down between the steps, so after a failure, an interruption or
the approval the same command goes on; `--tag=vX.Y.Z` does the same once the tag
is pushed. It never approves, and never moves or deletes a tag: a tag of that
version on another commit stops it. A red run is named with its rerun command
and never dispatched a second time. It works in checkouts of its own under the
system's temporary folder; the landing clears the version branch's worktree.

### The same steps by hand

**1. Check GitHub prerequisites.** `desktop:release-github` checks `gh` auth,
the active workflow, the `release-signing` policy, secret names at their scopes,
absence of repository copies of environment secrets, tag/version alignment, and
clean tag and Release slots. It cannot read values; the workflow runs
`desktop:release-secrets` before signing.

```bash
pnpm desktop:release-github -- --tag=<tag>
```

The legacy names `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and
`APPLE_TEAM_ID` are refused at repository scope; delete any that reappear.

**2. Prepare, land, then tag what was prepared.** The tag names the merge commit
when its Git tree is the prepared one, which keeps the tag on `main`'s own line.
When `main` moved meanwhile it names the head of the version branch, the commit
that was prepared; what landed beside it changes nothing about that commit.

The version pull request changes `package.json`, so its CI run executes every
lane. Land repairs and features first, wait for `main`'s whole browser and Rust
runs to be green, then cut the version alone on a branch of its own. From the
merge of its last change to publication v2.23.0 took 103 minutes this way, 60 of
them from the release's first check. v2.21.1 and v2.22.0, whose version shared a
branch with last changes, took 172 and 202 from their first check. That is one
release, and it got its Macs at once; measure the next ones from both. When a last
change cannot wait, put the version commit on that change's branch. Land it
with `pnpm pr:land <version>`. Other pull requests keep landing meanwhile and
while the release runs: the release builds the tagged commit, not `main`'s head.
A run that fails is dispatched again with the same tag at the same commit; a fix
it needs lands on `main` and is cut as the next version or `-beta.N`.

Prepare the version branch as soon as it contains all of `main` and its own last
commit is pushed, and leave it running in the background. It starts all of this
at once (`scripts/desktop-release/release-files/release-checks.mjs`):

- the full-set `checks.yml` and the whole browser suite;
- the Rust tests on Windows and Linux, and those on macOS;
- the Windows and Linux files and the macOS files, each built, scanned, installed
  and opened, the macOS app also measured with its window closed.

The macOS work waits for nothing else: a hosted macOS runner can take over an
hour to come, so asking for it last put that wait at the end of every release.
The pull request's own run belongs here too: `pnpm pr:ci <number>` starts it, and
without that the landing would wait for it at the end.

It starts only what is missing. When a run is red it stops and names every red
one, with the command that reruns the failed jobs alone, and what is still going:
repair at once, but push once those have ended too, since each push starts the
checks again. It exits 0 only when the release lacks nothing. Run it again after
any stop. It starts nothing on a branch whose `.github/workflows` are not
`main`'s, which admission would refuse, nor before the release facts pass the
check that admission repeats on the tag; it reads your checkout, which must hold
the branch as pushed. Anything else that lands on `main` meanwhile costs nothing.
A change of a workflow, or a stable release published meanwhile, costs the whole
preparation, so hold such merges back until the release is out. When a workflow
changes in the minutes of the landing itself, the version is on `main` without a
tag: prepare `main`'s head (`--ref=main`) and put the tag on that.

The release then takes the files and counts those runs, because its tag holds the
same Git tree. After a repair only what it could have changed runs again
(`scripts/desktop-release/later-changes.mjs`):

| What the repair changed | Built files | Rust tests | Browser suite | Checks |
|---|---|---|---|---|
| A browser spec | stand | stand | again | again |
| A contract test | stand | stand | stands | again |
| A unit test in `src/` or `scripts/`, or a Rust test in a file of its own | stand | again | stands | again |
| Test data of a crate | stand | again | again | again |
| A workflow other than `windows-beta-check.yml` | again | stand | again | again |
| Anything else, a Rust test inside a product file too | again | again | again | again |

The files can stand because a release build empties all of those tests before it
builds. Prepared files are kept seven days. A job that no runner took is asked for
again up to six times (`rerun-lost-jobs.yml`).

GitHub offers a waiting macOS job a runner at once and then only about every five
minutes, and drops it after fifteen. So while the preparation or
`pnpm desktop:release` watches a run whose macOS job has had none for a minute, it
cancels the run and reruns its unfinished jobs (`ask-for-mac-again.mjs`), never
while another job of that run works, and up to 40 attempts. Finished jobs stay. A
run with many short attempts is therefore no fault. Interrupted between the two, it
is a cancelled run: `gh run rerun <run> --failed` goes on with it.

```bash
pnpm desktop:release-prepare -- --ref=<version branch>
PREPARED="$(git rev-parse origin/<version branch>)"
pnpm pr:land <version pull request>
git fetch origin main
COMMIT="$(git rev-parse origin/main)"   # its merge, when `git diff --quiet "$PREPARED" "$COMMIT"` finds nothing
                                        # and "$PREPARED" otherwise
pnpm desktop:release-source -- --mode=candidate --tag=<tag> --sha="$COMMIT" --main-sha="$(git rev-parse origin/main)"
git switch --detach "$COMMIT"   # the push hook refuses a commit that is not checked out
git push origin "$COMMIT:refs/tags/<tag>"
pnpm desktop:release-source -- --mode=admit --tag=<tag> --main-sha="$(git rev-parse origin/main)"
```

**3. Dispatch and watch.** This dispatches with `--ref main`, finds the
`workflow_dispatch` run by its title and dispatch time on `main`, and runs
`gh run watch --exit-status` on it. It starts no check and no build: those are
`desktop:release-prepare`'s, which also takes the tag as `--ref`. A beta
cut ends here: the release is published as a pre-release and the command prints
the promotion commands.

```bash
pnpm desktop:release-run -- --tag=<tag> --ref=main
```

The run signs, notarizes and install-smokes the prepared Apple Silicon macOS app
(Intel builds stopped after v1.5.0), signs the Linux x64 `.deb`, `.rpm` and
AppImage (see Linux packages below), and takes the Windows x64 installer as it
was built. The macOS lane writes the DMG's filename, size and SHA-256 to the step
summary. The run also ships the MCP bundle and lists the
server in the official MCP Registry (the `list-mcp-registry` job), so a
dispatch publishes outside GitHub Releases. `scripts/desktop-release/check-macos-release-slot.mjs` refuses a
tag that already has any Release. Assets are staged
(`scripts/download/stage-macos-release-assets.mjs`) and uploaded as a draft, then
verified with `pnpm desktop:verify-download -- --allow-draft --require-updater`.
The `attest-release` job then records a build provenance attestation for the
DMG, the updater archive, the Windows installer, the three Linux packages and the MCP bundle, and publish
waits for it. That job runs no checkout and no `run:` step, only the official
download and attestation actions, because it holds the OIDC token that signs.

Admission refuses a tag whose `.github/workflows` differ from `main`'s head at
dispatch, because the workflow file that runs is `main`'s: tag a commit that holds the
same files. GitHub refused `GITHUB_TOKEN` a release
whose target commit's workflow files differed from the default branch's, which
blocked v1.5.0's staging. The draft release therefore names no
`target_commitish`; the tag, pushed by a person, pins the commit and
`desktop:release-source --mode=pin` rechecks it before staging and publish. A
workflow change landing while a run goes has not been tried since; if staging
or publication is refused for it, cut the next version.

The `attest-release` attestation names the workflow that signed: `main`'s head
at dispatch, which may be newer than the tag's commit. The unsigned files'
attestations name the build workflow and the commit they were built from.

**4. Check the draft, then approve it.** The run pauses at the `release`
environment. The owner or, by the owner's standing instruction of 2026-12-12,
the agent running a release the owner asked for gives this approval. Before it:

- for v2.20.0, the first release with Atlas Hand: an app signed by
  `hand-trial.yml` was used on the owner's Mac (record `fa353794`). From the
  release after it on, the app of the release's own draft is that proof, and no
  separate trial build is made;
- every earlier job of the run succeeded, and the draft holds every asset of
  all three platforms with its checksum;
- for a stable release, someone installed those exact bytes on a real Mac,
  launched the app and opened a folder. The agent may do this itself. In a
  promotion the published beta's DMG is those bytes. A beta's approval may come
  without an install.

When a check fails, do not approve; report it. An agent approves through the
API and says so in the comment, since GitHub records the owner's account:

```bash
RUN=<run id>; REPO=wlsdks/ontology-atlas
ENV_ID=$(gh api "repos/$REPO/actions/runs/$RUN/pending_deployments" \
  --jq '.[] | select(.environment.name == "release") | .environment.id')
gh api -X POST "repos/$REPO/actions/runs/$RUN/pending_deployments" \
  -F "environment_ids[]=$ENV_ID" -f state=approved \
  -f comment="Approved by the agent on the owner's instruction: <what was checked>"
```

Publication rechecks the
admitted source; a stable release then requires the browser gate, publishes, runs
`pnpm desktop:verify-download -- --tag="${RELEASE_TAG}" --require-updater`
(a reachable Apple Silicon DMG, one Windows x64 installer, matching
checksums, `latest.json` pointing at real archives), writes the public URL and
asset hashes to the step summary, and uploads an
`ontology-atlas-release-facts-<tag>` artifact. The workflow token cannot push to
`main`.

**5. Land the download facts.** After a successful run, `desktop:release-run`
regenerates the `/download` facts in a checkout of its own, re-reads the
repository's star and fork counts for the same page, and opens a PR with the
operator's credentials. Land it with `pnpm pr:land <number>`; if that part
failed, retry it alone, and it goes on where it stopped:

```bash
pnpm desktop:release-run -- --tag=<tag> --refresh-only
```

Until it lands, `desktop:release-preflight` and the next release's admission
fail at `download:release-facts:check`.
A release cut while `main` carries a newer generator (v1.5.0 was cut before
the Apple Silicon-only generator) is regenerated locally on `main` with
`pnpm download:release-facts -- --tag=<tag>`, not applied from the artifact,
which the older generator wrote.

**6. Audit completion.**

```bash
pnpm desktop:release-status -- --pr=<number> --tag=<tag>
pnpm desktop:goal-audit -- --pr=<number> --tag=<tag>
```

`--pr` is the version pull request: its head, or the commit that merged it, is
what the tag names. `desktop:release-status` reports blockers split into local and external, with
copyable `commands[]` and, for signing, `missingSecrets[]`. It supports
`--json`, `--json-file=<path>`, and `--markdown-file=<path>`. Run standalone,
it records `local_preflight` as skipped; `desktop:goal-audit` runs the
preflight first and passes `OATLAS_RELEASE_STATUS_LOCAL_PREFLIGHT=1`. The
hosted website deploys separately (`.github/workflows/deploy-pages.yml`);
check it with `pnpm desktop:verify-hosted`.

**7. Promote a beta.** Push the stable tag at the beta's commit, then dispatch
`.github/workflows/promote-release.yml` through the watcher:

```bash
git fetch origin --tags
git switch --detach "vX.Y.Z-beta.N^{commit}"   # the push hook refuses a commit that is not checked out
git tag vX.Y.Z && git push origin vX.Y.Z
pnpm desktop:release-run -- --tag=vX.Y.Z --promote-from=vX.Y.Z-beta.N
```

`admit-promotion` (no write token) requires both tags at one commit, a
published, complete beta pre-release without `latest.json` or assets uploaded
after publication, no newer beta of that version, no stable release at or
above it, no release holding `vX.Y.Z`, the browser gate on that commit, and current download facts.
`stage-promotion` runs `pnpm desktop:release-promote -- --from=vX.Y.Z-beta.N
--mode=stage`: it downloads every beta asset, checks each against the SHA-256
GitHub recorded and its `.sha256` sibling, builds `latest.json` pinned to
`vX.Y.Z` with the beta's source tree in its version, creates the draft from exactly
those files, and runs `desktop:verify-download -- --allow-draft
--require-updater --tree=<tree>`. No job builds or
signs. `publish-promotion` waits for the `release` approval, pins both tags
again, compares the draft's digests with the beta's (`--mode=verify`),
publishes, pins both tags once more, and verifies. The watcher then starts the MCP Registry listing
and opens the `/download` facts pull request, as in step 5.

## Signing and notarization

Public downloads are Developer ID direct-download artifacts (not App Store).
The workflow fails closed unless seven hosted secrets are present and
structurally valid; `desktop:release-github` checks their scopes before
dispatch:

| Secret | Scope | Value |
|---|---|---|
| `APPLE_CERTIFICATE_P12_BASE64` | repository | base64 Developer ID Application `.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | repository | password for that `.p12` |
| `APPLE_API_KEY_P8_BASE64` | `release-signing` env | base64 of the whole App Store Connect `.p8` |
| `APPLE_API_KEY_ID` | `release-signing` env | App Store Connect API key ID |
| `APPLE_API_ISSUER_ID` | `release-signing` env | App Store Connect issuer UUID |
| `TAURI_SIGNING_PRIVATE_KEY` | repository | `~/.ontology-atlas-signing/tauri-updater.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | repository | password chosen for the updater key |

`APPLE_KEYCHAIN_PASSWORD` and `APPLE_SIGNING_IDENTITY` are never hosted
secrets: the job generates the keychain password with `openssl rand -base64 24`
and masks it with `::add-mask::`, and derives the identity from the imported
certificate. An `always()` step deletes the temporary keychain and decoded
`.p12` after the per-arch handoff, even on failure.
`scripts/desktop-release/check-macos-release-secrets.mjs` rejects a missing, blank, or
structurally unusable secret (including base64 that is not PKCS#12 DER) twice.
`check-release-credentials` runs it on a Linux runner as soon as the release is
admitted, beside the build, so a bad secret fails in about a minute and not
after the build; that job installs nothing and runs only this script.
`sign-macos` runs it again on its own runner before the certificate is
imported. The `.p8` is written to a `0600` temporary file only for notarization.

A release is built with the hand (`ATLAS_MAC_HAND=1` in `build-release-files-macos.yml`)
and needs no provisioning profile: the hand then keeps its choices in the login
keychain. `APPLE_HAND_PROFILE_BASE64` is optional and moves them out of reach of
other programs: the base64 of a Developer ID provisioning profile for
`dev.jinan.ontology-atlas`. The signing puts it into the app with the entitlement
for its keychain group, and refuses one that is expired or does not fit. For a build on your own Mac, `ATLAS_HAND_PROFILE` names
the file. An app without the hand uses neither.

`.github/workflows/hand-trial.yml` is a manual run on `main` that makes one signed
app with the hand, as a release is, and publishes nothing. With `with_profile` its
first job finds the App ID, the Developer ID certificate and a fitting profile through App Store Connect's
API and makes a missing App ID or the profile "Atlas Hand"; it never deletes or
changes anything there, and never makes a certificate. Where Apple lists several
certificates it stops and names their serial numbers, and `certificate_serial` picks
the one in `APPLE_CERTIFICATE_P12_BASE64`.

The app is not notarized and is built without link-time optimization, so it says
nothing of Atlas's speed or size. `gh run download` sets no quarantine mark, so
macOS starts the app you took from the run and stops a copy from a browser.

The repository is public, so anyone signed in to GitHub can download what a run
uploads. The signed app is therefore uploaded only encrypted, for one day, and only
the private key you make here opens it. Never put `key.pem` into a run. In your
clone, `profile_only` stops before the build and needs no certificate:

```bash
gh workflow run hand-trial.yml --ref main -f profile_only=true
```

For the app, make the pair in a private folder and start the run with the certificate:

```bash
T="$HOME/atlas-hand-trial"; mkdir -p "$T" && chmod 700 "$T"
(umask 077; /usr/bin/openssl req -x509 -newkey rsa:4096 -nodes -sha256 -days 7 \
  -subj "/CN=atlas-hand-trial" -keyout "$T/key.pem" -out "$T/certificate.pem")
gh workflow run hand-trial.yml --ref main \
  -f recipient_certificate="$(base64 -i "$T/certificate.pem" | tr -d '\n')"
gh run list --workflow hand-trial.yml --limit 1
```

Once it is green, download the file, decrypt it, and compare both digests with the
run's summary before you open the app:

```bash
gh run download <run-id> -n hand-trial-app -D "$T"
/usr/bin/openssl cms -decrypt -binary -inform DER -in "$T/ontology-atlas-hand-trial.zip.cms" \
  -recip "$T/certificate.pem" -inkey "$T/key.pem" -out "$T/ontology-atlas-hand-trial.zip"
shasum -a 256 "$T/ontology-atlas-hand-trial.zip.cms" "$T/ontology-atlas-hand-trial.zip"
ditto -x -k "$T/ontology-atlas-hand-trial.zip" "$T"
rm "$T/key.pem"
```

In the workflow, `scripts/desktop/sign-macos-app.mjs` signs the helper Atlas Hand, the MCP
program and then the `.app`, each with hardened runtime, and verifies with strict deep `codesign`, and with `--dmg`
signs the DMG before notarization;
`scripts/desktop-release/notarize-macos-dmg.mjs` submits via `xcrun notarytool`, waits,
staples, validates, refreshes the `.sha256` (stapling changes the bytes), and
redacts credential arguments from failure logs.
`pnpm desktop:verify-release-dmg` adds strict `codesign` on the mounted app, a
valid stapled ticket, and `spctl` assessment of both app and DMG.

### GitHub environments

- `release-signing`: one custom deployment branch rule for `main`, no tag
  rule, administrator bypass disabled, no required reviewer. Environment values
  reach a job only after it enters this environment.
- `release`: the same branch rule and bypass setting, and it **keeps** a
  required reviewer, the owner's account: the approval in step 4 of the runbook.

The code does not change environment policies; `desktop:release-github` checks
them.

### Create a Developer ID certificate

Needed about once per certificate validity period (five years).
`scripts/desktop-release/apple-signing-setup.mjs` (`pnpm desktop:signing-setup`) owns the
procedure; if this page disagrees, the script is right. People handle only the
credential moments: Apple login with 2FA, and generating and downloading the
App Store Connect API key `.p8` once.

1. **Keypair and CSR.**

   ```bash
   node scripts/desktop-release/apple-signing-setup.mjs csr \
     --name="Legal Full Name" --email="Apple Account Email"
   ```

   `--name` must be the Apple account's legal full name. Output goes to
   `~/.ontology-atlas-signing/` (directory `0700`, key `0600`), outside the
   repository. The script asks for a password to lock the private key; input is
   hidden, and pressing Enter creates an **unlocked** key, so type one. Only a
   person knows it. The script stops rather than overwrite an existing key.
   Check the lock from the key file's first line:

   ```
   -----BEGIN ENCRYPTED PRIVATE KEY-----   ← Locked
   -----BEGIN PRIVATE KEY-----             ← Unlocked
   ```

   The updater key must also be locked: base64-decode its first line and it
   must read `rsign encrypted secret key`.

   This path avoids the Keychain Access export trap, where exporting from
   "Certificates" instead of "My Certificates" silently drops the private key
   and fails only later in CI `codesign`.

2. **Issue the certificate (manual).** At
   https://developer.apple.com/account/resources/certificates/add choose
   **Developer ID Application**, upload the `.certSigningRequest`, and download
   the `.cer`.

3. **Assemble the `.p12`.**

   ```bash
   node scripts/desktop-release/apple-signing-setup.mjs bundle --cer=~/Downloads/developerID_application.cer
   ```

   It combines the `.cer` with the private key into a `.p12`, writes
   `APPLE_CERTIFICATE_P12_BASE64` and `APPLE_CERTIFICATE_PASSWORD` to `0600`
   files outside the repository, and prints the `gh secret set ... < file`
   commands. It never prints a value and never changes GitHub. Pass secrets on
   stdin, never as arguments, which appear in the process list.

4. **Register the remaining secrets.** Without arguments, `gh` reads the value
   with input masked.

   ```bash
   gh secret set APPLE_CERTIFICATE_P12_BASE64 < /path/to/APPLE_CERTIFICATE_P12_BASE64
   gh secret set APPLE_CERTIFICATE_PASSWORD < /path/to/APPLE_CERTIFICATE_PASSWORD
   gh secret set APPLE_API_KEY_P8_BASE64 --env release-signing
   gh secret set APPLE_API_KEY_ID --env release-signing
   gh secret set APPLE_API_ISSUER_ID --env release-signing
   gh secret set TAURI_SIGNING_PRIVATE_KEY
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
   ```

5. **Verify.**

   ```bash
   node scripts/desktop-release/apple-signing-setup.mjs verify
   ```

   Once all seven are registered, the next dispatched tag takes the signing
   path with no code change.

### Back up the originals

Saved GitHub secrets cannot be read back. The originals in
`~/.ontology-atlas-signing/` are the only recovery:

| File | If leaked | If lost |
|---|---|---|
| `developer-id.key` | Apps can be signed in the owner's name | Reissuable after revocation by Apple |
| `AuthKey_*.p8` | Notarization requests with the owner's API permissions | Reissuable after revoking the key |
| `tauri-updater.key` | Fake updates can reach installed apps | **Irrecoverable**: installed apps never update again |

The `.certSigningRequest` and `.pub` are not backup targets. Lock every backup
with a password and store passwords apart from the files. The updater public
key is embedded in the app, so changing the updater key after a release cuts
existing installs off from updates.

## Windows beta

The unsigned Windows x64 beta is an NSIS installer built by
`pnpm desktop:build:windows`. The user-facing `.exe` comes only from the
`build-windows` job in `build-release-files.yml`.
To check an installer alone, dispatch that workflow on your branch.
`.github/workflows/windows-beta-check.yml` is the early warning: every four
hours it tests and lints all Rust on Windows, and the app on Linux, on `main`;
macOS is left to a release's preparation. A pull request only lints on Windows and compiles and
lints the app on Linux; `gh workflow run
windows-beta-check.yml --ref <branch> -f systems=windows` runs those of one
system on a branch. It builds no installer.

`.github/workflows/windows-signing-check.yml` is a manual run on `main` that
proves the SignPath setup: it builds the installer, has SignPath sign it under
the `test-signing` policy and the `windows-installer` artifact configuration,
then checks the signature and installs the result. It publishes nothing, and
the released installer stays unsigned until SignPath issues the release
certificate. Its token is the `SIGNPATH_API_TOKEN` secret of the
`release-signing` environment.

Test signing runs that passed, kept here because GitHub deletes a run and its
log when the repository's retention ends. It was one day until 2026-12-19, which
is why the first run's page is gone, and is 30 days since:

| Date | Commit | SignPath request | Run | Signed installer (SHA-256) |
|---|---|---|---|---|
| 2026-12-14 | `3e34e4395c` | not kept | 49290520269, deleted | not kept |
| 2026-12-19 | `90c7ffa97a` | `0f317072-2164-4d7f-8544-898675164b54`, completed | [50450278113](https://github.com/wlsdks/ontology-atlas/actions/runs/50450278113) | `efa08baab0461e2727e28cb526ea3cb23a3d2801c194466bfa8e000782a08bf7` (2.17.5) |

On 2026-12-19 the signer was `CN=Test certificate for 'Ontology Atlas [OSS]'`,
whose root Windows does not trust, as expected of a test certificate; the
signature was intact and the installer installed the app.

## Linux packages

Three jobs make the Linux x64 `.deb`, `.rpm` and AppImage, the first two in
`build-release-files.yml` and the last in `release-macos.yml`,
split like the macOS build and signature (records (63), (64) and (65) in
`docs/DECISIONS.md`):

- `build-linux` runs in `ubuntu:22.04` pinned by digest, with no secret and no
  updater key: a program links to the glibc of the system it is built on, so
  glibc 2.35 is the oldest the release supports. It embeds the static musl MCP
  program the `.mcpb` carries, seeds Tauri's AppImage tool cache with
  linuxdeploy, AppRun, the appimage plugin and the AppImage runtime, each pinned
  by SHA-256 at the place the installed Tauri CLI looks (it would download them
  itself otherwise, and the build fails if it did), runs `pnpm tauri build --bundles appimage,deb,rpm -- --locked`, then packs
  the AppImage again with the same pinned plugin and runtime without
  libwayland's client, cursor and egl libraries: bundled, they stop a host with
  a newer Mesa from creating an EGL display (Fedora 45 aborts with
  `EGL_BAD_PARAMETER`), and every desktop's GTK brings them. AppRun first runs
  `scripts/release/appimage/name-missing-libraries.sh`, which names any library the
  computer lacks and the command that installs it, instead of ending in silence. It renames the
  files (`scripts/release/stage-linux-release-assets.mjs`), and refuses any ELF
  file in the three packages that needs a symbol newer than `GLIBC_2.35`
  (`scripts/verify-linux/check-glibc-floor.mjs`). Its job outputs carry each
  package's SHA-256 and the MCP program's.
- `smoke-linux` installs each package the way its users do, on containers
  pinned by digest: the `.deb` on Ubuntu 22.04 and Debian 12, the `.rpm` on
  Fedora 45, the AppImage on Ubuntu 22.04 and 24.04, Debian 12 and Fedora 45.
  `scripts/verify-linux/verify-linux-app-launch.mjs` starts Xvfb and
  `dbus-run-session`, launches the app with its WebView verifier on
  `/en/topology/`, and judges the report with `validateWebviewVerifyPayload`,
  waiting on conditions, never a fixed sleep. The installed MCP program must
  pass `verify-mcp-binary.mjs` and equal the `.mcpb`'s linux-x64 program by
  SHA-256. A container has no FUSE, so the AppImage runs extracted
  (`APPIMAGE_EXTRACT_AND_RUN=1`). Each AppImage cell then hides
  libEGL and libGLESv2 in turn and requires the app to name the file.
- `sign-linux` runs in `release-signing` after the smoke. It checks each
  package against the digest `build-linux` reported, fetches Tauri's signer
  (`cargo-tauri` 2.11.4) pinned by SHA-256, writes a `.sig` per package with
  `TAURI_SIGNING_PRIVATE_KEY`, and writes each `.sha256`. It checks out no
  repository code, installs nothing, builds nothing, and has no token
  permissions (`permissions: {}`); `build-linux` and `smoke-linux` read the
  repository only (`contents: read`).

Memory on Linux, measured on 2026-12-25 with this repository's map (Ubuntu 24.04
on Arm, WebKitGTK 2.52.6, a 1440 by 900 window on a virtual display, one run a
row; resident memory of the web view's process):

| Page | Drawn through the software graphics driver | Drawn without it (`WEBKIT_DISABLE_DMABUF_RENDERER=1`) |
|---|---|---|
| A blank page, not ours | 263 MB | 131 MB |
| First screen | 511 MB | 288 MB |
| Wiki | 655 MB | 465 MB |
| Map | 737 MB, 721 after a minute | 425 and 437 MB |

A computer with no graphics card keeps every picture of the page in this
process, so the first column is the most a person can see. With a card those
pictures lie in the card's memory, so the process should stand near the second
column; no such computer was measured. No single cause stands out: the web view
itself takes 131 MB, and the map and the wiki take about the same.

Staging requires all three jobs, rechecks the digests, signatures and
checksums, verifies each `.sig` against the updater public key in
`tauri.conf.json` with no secret (`scripts/release/verify-updater-signature.mjs`),
so a release signed with the wrong secret fails before any app is offered it,
requires the `.mcpb`'s linux-x64 program to be the one the packages
embed, uploads each package with its `.sha256` and `.sig`, and hands the three
packages to `attest-release`.

A stable release with the Linux packages feeds each installer under its own
key, `linux-x86_64-appimage`, `linux-x86_64-deb` and `linux-x86_64-rpm`, with
the `.sig` `sign-linux` wrote; never a bare `linux-x86_64`, which
tauri-plugin-updater 2.10.1 falls back to for every installer, so it would hand
one format's bytes to another. `build-updater-manifest.mjs` writes them after
staging has verified the signatures. `desktop:verify-download` and the hosted
updater stager decide from the release's assets: one with any `.deb`, `.rpm` or
`.AppImage` must carry all three and a feed of exactly `darwin-aarch64` plus the
three keys, and one without them, as every release before Linux, keeps
`darwin-aarch64` alone. Promotion carries the beta's packages, checksums and
signatures over byte for byte and adds the three keys.

On Linux the app reads how it was installed from the bundler's mark
(`src-tauri/src/app_shell/update_install.rs`). An AppImage updates in place; in a folder
it cannot write, asked again at each install, it downloads nothing and names
the folder. A `.deb` or `.rpm` is never installed by the app, which asks for no
password and runs nothing elevated: `capabilities/default.json` lets the page
only check, and Rust grants the plugin's download-and-install at start only to
a build that replaces its own file, so a page that cannot tell its build fails
rather than installs. Rust asks the feed again, downloads one package at a
time, only from this project's release files and GitHub's file hosts, into the
Downloads folder (the home folder when there is none), checks it through its
open file against the updater key in `tauri.conf.json`, deletes it if the
check fails, and returns the `sudo apt install` or `sudo dnf install` command
the update card shows. A later check in the same session stays silent about
that version; a press shows the command again.

## If it fails

| Symptom | Next step |
|---|---|
| `desktop:smoke` reports a missing route, asset, or offline doc | Rebuild with `pnpm build`; if only copy or a component marker differs, compare the product and `scripts/desktop/desktop-smoke.mjs` before rebuilding once |
| `desktop:verify-app` exits early or finds no window | Rerun with `--kill-existing --print-window-diagnostics`; a stale `/Applications` copy shares the bundle id |
| `build-linux` fails on an AppImage tool's checksum | Upstream replaced a pinned file; read what changed, then update the URL and SHA-256 in the seeding step together |
| `build-linux` refuses a glibc symbol | A dependency or the build image moved past glibc 2.35; build on `ubuntu:22.04` and find the file it names |
| `smoke-linux` fails on one system | Rerun that cell's container locally (`docker run` the pinned image), install the package, and run `node scripts/verify-linux/verify-linux-app-launch.mjs --app=<path> --vault=$PWD/docs/ontology` |
| `check-release-credentials` or `sign-macos` fails on secrets | `pnpm desktop:release-github -- --tag=<tag>`, then `node scripts/desktop-release/apple-signing-setup.mjs verify`; set values with the commands above |
| Admission fails: version | Align the four version files at the tagged commit; `pnpm desktop:release-tag -- --tag=<tag> --ref=<tag>` |
| Admission fails: release facts | The previous release's facts PR has not landed; land it or `pnpm desktop:release-run -- --tag=<previous tag> --refresh-only` |
| Admission fails: the tag names neither a commit of `main`'s first-parent history nor the head of a branch it merged | The tag stays; cut the next version, whose tag names the head of its merged branch. `desktop:release-source -- --mode=candidate` asks this before a tag is pushed |
| Admission fails: tag lacks the newest stable release | Tag a commit after that release's, such as `main`'s head |
| Admission fails: workflows differ from `main`'s head | A workflow change landed after the tagged commit: cut the next version from a branch that contains it |
| `find-release-files` finds no finished run | It prints why each run was passed over: the tag names another tree, the run failed, or its files were older than seven days. `pnpm desktop:release-prepare -- --ref=<tag>` from a checkout of that tag, then dispatch the release again |
| `take-release-files` fails because GitHub did not answer | Rerun the job: it has already asked three times, and nothing is proven against the files |
| `take-release-files` names a mismatch | Do not rerun over it: delete the run it names, prepare the tag again as above, then dispatch the release again |
| `bind-release-digests` or `bind-macos-digests` refuses a report | A build job named a file it does not build. Read that job's log before running anything again |
| `build-macos` fails to open the app | Read its log before a rerun, which builds the app again: "document is hidden" is about the runner's display, anything else about the app. A signed copy can be opened with `pnpm desktop:verify-app` |
| `build-macos` fails with the window closed | The table in its log names the row over its limit. A row a little over on one run may be the runner: rerun the job. The same row twice is Atlas: read it on a Mac with `pnpm perf:app-open -- --rest --closed --check`, and do not raise the limit ([`atlas-at-rest`](specs/2026-12-25-atlas-at-rest.md)). "No page was seen" is about the check, not the app's cost |
| Release slot check fails | A Release already exists for the tag; use the next version |
| `desktop:verify-download` hits the API rate limit | Set `GITHUB_TOKEN` or `GH_TOKEN` |
| `desktop:verify-download` reports a missing Release | The tag produced no run; dispatch `release-macos.yml` |
| `/download` facts are stale | Land the release-facts PR (step 5) |
| Hosted `/download/` is missing or 404 | `gh workflow run deploy-pages.yml --repo wlsdks/ontology-atlas`, then `pnpm desktop:verify-hosted` |
| Installed app misbehaves | Read the installed-app log above |
