---
uid: de739ff1-9bfd-49e3-ac86-54427a5f5840
slug: capabilities/desktop-download-decision
kind: capability
title: Desktop download decision
display_en: Desktop download decision
display_ko: 데스크톱 내려받기 안내
domain: domains/human-workbench
elements: []
path: src/views/download/ui/files/DownloadFilesPage.tsx
created_by: "agent:unknown"
---

## Definition

Lets a visitor of the website compare the macOS, Windows and Linux files of one release, read what each needs and how far it is trusted, and decide whether to install the desktop app, on one page. The website opens no folder; the app is the only place Atlas works on a person's files.

The page leads with the one file for the visitor's system, or with the sample map and the reason where no file of the release runs (`src/views/download/ui/files/LeadFile.tsx:L31-L42`). Below it every file stands in one list whose order never depends on that guess (`src/views/download/ui/files/DownloadFilesPage.tsx:L16`). Each system's row opens in place to what the system says when the file is opened, how a newer version arrives and how to check the file; the Windows row says its beta is unsigned while still closed.

## Includes

- The macOS DMG, the Windows x64 installer, and the Linux deb, rpm and AppImage, with sizes and SHA-256 hashes generated from the GitHub release.
- The command that checks a downloaded file against its hash, per system.
- A sample map and the MCP source guide for a device the app does not run on.

## Excludes

- Building, signing, notarizing or publishing the files; release scripts and workflows own that.
- The product introduction, which `/overview` serves.
- Anything the installed app does after launch; the desktop first run owns that.

## Uncertainty

- The release scripts that generate the published facts were not re-read for this revision.