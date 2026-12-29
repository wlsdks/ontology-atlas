---
title: Deployment
doc_type: runbook
status: current
area: release
---

# Deployment

The website is a folder of static files with no server runtime, so any static
host can carry it. The live site is `https://ontologyatlas.com/`, on GitHub
Pages.

## Build

```bash
pnpm install
pnpm build          # the site folder → out/, and the app folder for the desktop shell
```

This produces an `out/` directory with HTML/JS/CSS only. No server runtime.

## Deploy

`.github/workflows/deploy-pages.yml` is the only web-deploy workflow. It:

- runs with `main`'s checks, at most once an hour (`main-checks.yml`), and at once on
  `release: published`, after a landing of a release's download facts, and on manual
  `workflow_dispatch`
- builds the root-path static export, disables Jekyll, and uploads/deploys the
  Pages artifact
- verifies the deployed download surface with
  `pnpm desktop:verify-hosted -- --base-url="https://ontologyatlas.com"`,
  and on a release event also runs
  `pnpm desktop:verify-download -- --tag=<published tag>` so the website deploy
  record includes the public DMG/checksum asset proof
- builds but does not deploy while `/download` offers an older release than the pages
  describe (`DESCRIBED_RELEASE` in the workflow), so that a landing never introduces an
  app that nobody can download; the landing of that release's download facts deploys it

No deploy secrets are required — Pages uses the workflow's `GITHUB_TOKEN` via
OIDC. The macOS tag release workflow (`.github/workflows/release-macos.yml`, with
`build-release-files.yml` and `build-release-files-macos.yml` for the unsigned files) is
intentionally app-only and separate: it publishes signed/notarized DMGs and does
not deploy the website. `.github/workflows/hand-trial.yml` signs one app for a trial
of the hand and publishes nothing (`docs/DESKTOP-MACOS.md`).

Another static host needs only the contents of `out/`, served with
directory-style URLs (`out/en/topology/index.html` at `/en/topology/`). There is
one route tree per locale, and `/` is the gateway.

## Verification

```bash
pnpm test:run        # unit + component
pnpm typecheck
pnpm lint
pnpm build
```

Then preview locally:

```bash
node scripts/web/serve-built-folder.mjs --port=4173
# visit http://localhost:4173
```

A browser shows the website's pages (the gateway, the guide, the changelog); every app address shows the page that says Atlas runs in the
installed app.

## Desktop release paths

A release goes out on one of three paths. `docs/DESKTOP-MACOS.md` ("Release
versions", "Release runbook") explains each gate; these are the commands.

**Beta, then promotion.** A beta release is a GitHub pre-release: no
`latest.json`, so no installed app is offered it, and `/download` never names
it. The cut also starts the whole browser suite on the tag, unless its commit
already passed a whole run, whose verdict stands. Promotion needs no
waiting period, only that browser run green on the beta's commit; it publishes
the beta's bytes unchanged.

```bash
pnpm desktop:release-github -- --tag=v2.5.0-beta.1 && pnpm desktop:release-preflight
git fetch origin main --tags && git tag v2.5.0-beta.1 origin/main && git push origin v2.5.0-beta.1
pnpm desktop:release-run -- --tag=v2.5.0-beta.1 --ref=main       # cut; also starts e2e.yml on the tag
# install the DMG from the pre-release page; promote whenever the browser run is green
git tag v2.5.0 "v2.5.0-beta.1^{commit}" && git push origin v2.5.0
pnpm desktop:release-run -- --tag=v2.5.0 --promote-from=v2.5.0-beta.1   # promote, registry listing, facts PR
```

**Direct stable cut**, for example a same-day fix. It publishes only once the
browser run on its commit is green.

```bash
pnpm desktop:release-github -- --tag=v2.5.1 && pnpm desktop:release-preflight
git fetch origin main --tags && git tag v2.5.1 origin/main && git push origin v2.5.1
pnpm desktop:release-run -- --tag=v2.5.1 --ref=main
```

**The hard rule**: a `vX.Y.Z-beta.N` tag never writes `latest.json` and never
writes the download page. A fix found in a beta merges to `main` and is cut as
the next `-beta.N`.

**Versions in `latest.json`.** Both stable paths write `version` as
`X.Y.Z+<first 12 hex digits of the release's Git tree>`, and
`desktop:verify-download -- --require-updater --tree=<tree>` refuses anything
else. A release build embeds its source tree (`ATLAS_BUILD_TREE`), and the app
offers an equal version only when the trees differ
(`src-tauri/src/app_shell/update_offer.rs`): someone on `v2.5.0-beta.1` is offered a
`v2.5.0` promoted from `-beta.2`, and the promoted build is not offered itself.
The update card shows `X.Y.Z` alone. A local build embeds no tree and compares
versions alone.

## macOS release — rehearse before protected dispatch

```bash
pnpm desktop:release-rehearsal --list   # what would run, and what cannot run here
pnpm desktop:release-rehearsal          # walk the runner's steps on this machine
# after creating and pushing the tag at main HEAD:
pnpm desktop:release-rehearsal --tag=vX.Y.Z
```

Run the untagged rehearsal before creating every `v*` tag. It walks the
`admit-release`, `build-macos` and `sign-macos` jobs of
`.github/workflows/release-macos.yml` and `build-release-files-macos.yml` **in job order** on your machine, so a
step that would stop the runner stops you first — for free.

No other workflow runs these gates, and a developer's machine has tools the
runner lacks, so without it a missing step shows only after the tag exists.

The rehearsal reads the workflow instead of copying its step list, so a new
step is picked up automatically. Steps it cannot run are printed as `SKIP`
**with the reason**, never passed over silently:

| Cannot run locally | Why | Where it is first proved |
| --- | --- | --- |
| Protected dispatch context | GitHub owns the event/ref/workflow SHA context | the `main` workflow_dispatch run |
| Tag version and source admission | needs an existing remote tag; `--tag` rehearses both against current HEAD | the tagged rehearsal, then `admit-release` |
| Signing credentials / `Import Apple Developer ID certificate` | protected environment secrets | the runner |
| `Sign and notarize release artifact` | `codesign` with a real identity + `notarytool` | the runner |
| `Stage Draft Desktop Release` / `Publish Desktop Release` jobs | a real draft release and the `release` environment gate | the dispatched run |

In place of the signed build the rehearsal runs
`desktop:release-artifact:unsigned` end to end — build, route smoke, app
bundle, ad-hoc signing, updater-archive repack, DMG, checksum, and the
mounted-DMG install smoke. The two paths differ only in signing and
notarization.

If you have no `TAURI_SIGNING_PRIVATE_KEY` in your environment the rehearsal
mints a **throwaway** updater key so the repack step can run. That proves the
archive is rebuilt and signed; it does not prove it was signed with *our* key —
only the protected dispatched run can.

### Tagging rules the rehearsal cannot enforce

- **Tag what was prepared:** the merge when it holds the same files, else the prepared commit. `desktop:release-source` admits the exact head of
  a branch the default branch merged (the second parent of that merge), or a
  commit on the default branch's first-parent history. It must contain the
  newest stable release and hold the same `.github/workflows` as the dispatched
  head.
- **Dispatch from `main`.** After admission, every job pins the admitted SHA;
  later merges to `main` do not invalidate the release.
- **A rerun needs a clean release slot.** `desktop:release-slot` fails closed if
  a release (including a draft) already exists for the tag, so delete the draft
  from a failed attempt before dispatching again.
