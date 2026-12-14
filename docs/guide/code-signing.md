---
title: "Code signing policy"
doc_type: guide
status: current
area: product
---

# Code signing policy

A code signature shows who published a file and that nobody changed it since.
This page says how each Ontology Atlas download is signed, what gets signed and
who approves it.

## How each system's files are signed

- **Windows x64**: not signed yet. [SignPath Foundation](https://signpath.org),
  which signs open-source software for free, has set up signing for this
  project, and a signing run with a test certificate passed on 2026-12-14. The
  release certificate is not issued yet. Until it is, the installer stays
  unsigned and SmartScreen may warn before it runs.
- **macOS**: signed with the project's own Apple Developer ID and notarized by
  Apple.
- **Linux x64**: the `.deb`, `.rpm` and AppImage are signed with Atlas's update
  key, which the app checks before it installs an update.

Once the release certificate is issued and a release is signed with it, this
applies to the Windows files:

> Free code signing provided by [SignPath.io](https://about.signpath.io),
> certificate by [SignPath Foundation](https://signpath.org)

Windows will then show SignPath Foundation as the publisher.

## What gets signed

Only files that GitHub Actions builds from the
[public repository](https://github.com/wlsdks/ontology-atlas). Third-party
programs are not signed in the project's name. Once Windows signing starts, a
person approves every release signing request.

## Team roles

- **Committer and reviewer**: [wlsdks](https://github.com/wlsdks). Changes from
  anyone else are reviewed before they are merged.
- **Approver of signing requests**: [wlsdks](https://github.com/wlsdks).

## Privacy

Atlas has no account, telemetry or backend server, and it does not upload your
folder. [Data, privacy and safety](/guide/trust) lists every connection the app
can make, including the update check you can turn off, and says how to check a
download and remove the app.

## Report a problem

If a signed file looks wrong or behaves like malware, follow
[SECURITY.md](https://github.com/wlsdks/ontology-atlas/blob/main/SECURITY.md).
