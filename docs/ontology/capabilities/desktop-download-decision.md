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

The first screen says what Atlas does with one of four drawn scenes that plays once (`src/views/download/ui/opening/OpeningSection.tsx`), and holds the visitor's own file and what it needs (`src/views/download/ui/files/OwnFile.tsx`). Under it a task ends in the app's own window and its report comes forward (`src/views/download/ui/window/ShownWindow.tsx`). Then five parts of the app show what each does for that task: tickets, the harness, This computer, the menu bar and My constellation (`src/views/download/ui/core/CoreParts.tsx`). Then every file is a button, in the same order whatever computer the visitor uses; only the fill follows the visitor's system (`src/views/download/ui/files/FileButtons.tsx`). Under a button stands what a person must know before the press: the system the file needs, and that the Windows beta is unsigned. How a newer version arrives on each system stands lower on the page (`src/views/download/ui/files/Differences.tsx`).

A phone can run none of the files. There the page tells one story that its finger moves, from an agent's receipt to the app's own report (`src/views/download/ui/phone/PhoneStory.tsx`), and then the same five parts, and a button sends the page to the visitor's computer (`src/views/download/ui/phone/ShareLink.tsx`); the files, the differences and the file check are folded.

## Includes

- The macOS DMG, the Windows x64 installer, and the Linux deb, rpm and AppImage, with sizes and SHA-256 hashes generated from the GitHub release.
- The command that checks a downloaded file against its hash, per system.
- The MCP source guide for a device the app does not run on.
- The steps after the download, up to the first task, beside a picture of the app at that place (`src/views/download/ui/files/NextSteps.tsx`).
- The link-preview card and the structured data of the page, which name the same files.

## Excludes

- Building, signing, notarizing or publishing the files; release scripts and workflows own that.
- The app's other features, which `/overview` names.
- Anything the installed app does after launch; the desktop first run owns that.

## Uncertainty

- The release scripts that generate the published facts were not re-read for this revision.