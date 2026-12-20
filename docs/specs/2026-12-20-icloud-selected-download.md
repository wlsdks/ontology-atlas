---
title: "Obsidian import: download only the ticked notes that are in iCloud"
doc_type: spec
status: draft
area: library
date: 2026-12-20
decisions: []
---

# Obsidian import: download only the ticked notes that are in iCloud

Verdict: **possible with conditions**: build step 1 proves the download in the signed app;
a decision record, outbound row and `surface-exceptions.md` section land with it; local
notes copy first. No policy brief read; `decisions:find icloud`/`cloud placeholder`: none.

**Person and moment.** This spec's developer, vault in iCloud with Optimize Mac Storage on,
ticks `Projects` and reads "12 notes are only in iCloud … open the vault in Obsidian … bring
the vault again" (`messages/en/libraryImport.json:90`); they want the ticked folders whole.

**Today.** The walk reads `SF_DATALESS` from `lstat`, never opening the file (`walk.rs:39-48`,
`:214-216`; legacy `.Name.md.icloud` at `:32-37`, `:190-196`), into one vault-wide count with
no path, row or size (`walk.rs:86`; Revisions (2)). Minimum macOS 14 (`tauri.conf.json:71`):
iCloud Drive runs on File Provider. `objc2-foundation` 0.3 is a dependency (`Cargo.toml:283`).
Dropbox, OneDrive and Google Drive also leave dataless files, which today's line calls iCloud.

**Reading of "cloud".** Not Obsidian Sync: its desktop client keeps every synced file on
disk (nothing is missing), and its servers would need the person's Obsidian login inside
Atlas. The mechanism below serves every File Provider (Dropbox, OneDrive) at no extra cost.

### Options compared

| Option | Progress / Stop / timeout | Errors | Verdict |
|---|---|---|---|
| Status quo (count and send to Obsidian) | none; a second bring | none | Lost: one press becomes three apps and two brings |
| Plain `read()` (materializes) | blocks a thread; cannot be cancelled; no timeout | a bare `EIO` | Lost: a hung read cannot be stopped |
| `brctl download` | spawns an undocumented Apple tool; output not a contract | text parsing | Lost: a new process surface, iCloud only, may disappear |
| `startDownloadingUbiquitousItemAtURL` + poll | fire and forget; no public cancel | async errors only through iCloud keys | Fallback if step 1 fails: iCloud only |
| **`NSFileCoordinator` coordinated read** | per-file; `cancel` returns the wait; Atlas's own timer | an `NSError` per file | **Chosen**: documented, public, every File Provider, and the copy happens inside the read, so a note Obsidian is saving is never copied half-written |

### Flow

1. When the walk meets a dataless note (or a legacy placeholder), Atlas records its path,
   its folder row and its `lstat` size, never opening it; legacy placeholders count without a size.
2. When the person ticks a row holding cloud-only notes, the confirm shows `cloud.line` with
   count and size for the ticked rows only, and the button reads `cloud.copyButton`.
3. When those notes need more than the free space on the disk, `cloud.noRoom` replaces the
   line and the button is disabled until a folder is unticked.
4. When they press it, the existing copy line copies the notes already on this Mac first.
5. Then Atlas downloads the ticked cloud-only notes four at a time in a coordinated read
   and copies each as it arrives; the band shows `cloud.downloading` and, after 5 notes
   or 10 s, `cloud.left`. Sources stays usable.
6. When a note makes no progress for 60 s, Atlas cancels its read, counts it as timed out
   and continues with the next.
7. When the provider cannot be reached (offline) or the disk fills, the failing notes are
   counted by reason and the others continue; the end line says which and how to finish.
8. When the person presses `cloud.stop`, Atlas cancels the reads waiting and requests no
   more; at most four already-requested notes may still finish on this Mac (`cloud.stopped`).
9. When they bring the vault again, the rest download; unticked rows are never requested.

### States (website: Out of scope — no folder on the website, for every row)

| State | macOS app |
|---|---|
| Ticked rows hold cloud-only notes | `cloud.line` above `cloud.copyButton`; untick or press |
| Not enough space | `cloud.noRoom`; button disabled; untick a folder |
| Unticked rows only hold them | no line; button `copy` as today; nothing is downloaded |
| Downloading N of M | `cloud.downloading` (+ `cloud.left`); `cloud.stop`; Sources usable |
| Stopped | `cloud.stopped`; bring again finishes |
| Offline | `cloud.offline`; local notes already copied; bring again |
| Timed out | `cloud.timedOut`; bring again |
| Some failed (disk full, provider error) | `cloud.failed`, the provider's message folded under the existing reason line |
| Done | existing done line plus `cloud.done` |
| Windows | Out of scope — Windows keeps today's `icloud` count (Later 2) |

### Copy (`libraryImport.noteVault.cloud.*`; `{place}` is `icloud` under Mobile Documents, else `other`)

| Key | English |
|---|---|
| `line` | {count, plural, one {# of these notes is only in {place, select, icloud {iCloud} other {the cloud}} ({size}). Pressing the button downloads it to this Mac, then copies it. It stays downloaded afterwards, as if you had opened it in Obsidian.} other {# of these notes are only in {place, select, icloud {iCloud} other {the cloud}} ({size}). Pressing the button downloads them to this Mac, then copies them. They stay downloaded afterwards, as if you had opened them in Obsidian.}} |
| `copyButton` | {count, plural, one {Download and copy # note} other {Download and copy # notes}} |
| `noRoom` | This Mac has {free} free, and these notes need {size}. Free some space, or untick a folder. |
| `downloading` | Downloading from {place, select, icloud {iCloud} other {the cloud}}: {done} of {total} notes ({doneSize} of {size}) |
| `left` | {minutes, plural, one {about # minute left} other {about # minutes left}} |
| `stop` | Stop downloading |
| `stopped` | Stopped after {done} of {total} notes were downloaded and copied. Notes already downloading may still finish on this Mac. Bring the vault again to copy the rest. |
| `offline` | {count, plural, one {# note was not copied because {place, select, icloud {iCloud} other {the cloud}} could not be reached.} other {# notes were not copied because {place, select, icloud {iCloud} other {the cloud}} could not be reached.}} Every note already on this Mac was copied. Connect to the internet, then bring the vault again. |
| `timedOut` | {count, plural, one {# note did not finish downloading within a minute, so it was not copied.} other {# notes did not finish downloading within a minute each, so they were not copied.}} Bring the vault again to try them again. |
| `failed` | {count, plural, one {# note could not be downloaded, so it was not copied.} other {# notes could not be downloaded, so they were not copied.}} The other notes were copied. Bring the vault again to try them again. |
| `done` | {count, plural, one {# note was downloaded from {place, select, icloud {iCloud} other {the cloud}} and copied.} other {# notes were downloaded from {place, select, icloud {iCloud} other {the cloud}} and copied.}} |
| `settingsPrivacy` path `cloud-notes-download` | Downloading notes only in iCloud or another cloud folder, when you bring a vault |
| `settingsPrivacy` host `your-cloud-storage` | Your iCloud Drive or cloud folder's provider |

### What leaves and arrives; trust

- Atlas opens no connection and holds no Apple or provider login. macOS's own sync client
  asks the person's provider for their own files; the note's bytes arrive on this Mac. Atlas
  sends nothing from the open folder (`carries: 'no-folder-content'`).
- Disk change, said before the press: the requested notes become downloaded on this Mac;
  no byte, name or mtime changes, and Atlas never evicts, moves or writes in the vault.
- Outbound row in `outbound-paths.ts`: `{ id: 'cloud-notes-download', trigger: 'press',
  hosts: ['your-cloud-storage'], carries: 'no-folder-content', recordedIn: null }`, with
  `your-cloud-storage` added to `OUTBOUND_DESTINATION_PLACEHOLDERS`; `docs/guide/trust.md`
  lists it. It is a press, so `local-first.md`'s "only the update check runs unasked" holds.
- `surface-exceptions.md` section "Bringing a note vault: downloading ticked cloud-only
  notes": may make a coordinated read of files the walk listed as dataless in ticked rows
  of the folder the person picked; nothing else; no evict or write; gate: the Copy press.
- Decision record "A bring may ask macOS to download the ticked notes only in the cloud";
  falsifier: a request outside the ticked rows, or a vault byte, name or mtime changed.
  Spec criterion 3 then reads: only `SF_DATALESS` clears, on ticked cloud-only notes.

### Build steps (behaviour order; files and builders: `work-splitter`)

1. Probe first, in the signed installed app on macOS 14 and 15: a coordinated read of a
   note made cloud-only (Finder › Remove Download) downloads it, `cancel` returns the wait,
   offline gives an `NSError`; else `startDownloadingUbiquitousItemAtURL` + `lstat` polling.
2. Walk: keep each cloud-only note's path, row and size (stays unopened); counts per row.
3. Rust downloader behind a trait (`objc2-foundation` features `NSFileCoordinator`,
   `NSFileManager`; no new crate): window of 4, 60 s no-progress timeout, cancel on Stop,
   reasons offline / no room / timed out / other; copy inside the accessor through the
   existing note-vault offer, so re-bring rules stay one path.
4. Confirm and band copy above; free-space check from the volume before enabling the button.
5. Outbound row, placeholder, Settings copy, trust page, surface-exception section, record.

### Acceptance criteria

1. Given the installed app and a real iCloud vault where `Projects/Alpha.md` and
   `Archive/Old.md` are removed from this Mac (`ls -lO` shows `dataless`), When only
   `Projects` is ticked and the button pressed, Then `cloud.line` showed "1 … (size)",
   the copy's sha256 equals the vault's `Alpha.md`, and `Archive/Old.md` is still
   `dataless`. Installed-app walk; captures of the confirm and band on the PR.
2. Given a fake downloader, When rows are ticked, Then the requested paths equal exactly the
   cloud-only paths under ticked rows, and none is requested before the press. Rust test.
3. Given the fake reporting offline for every note, Then every local note is copied,
   `cloud.offline` counts the rest, and nothing else is written. Rust test plus e2e state.
4. Recovery: Given Stop after 2 of 10, Then at most 4 more requests were made, and bringing
   again finishes with no `(2)` file. Rust test.
5. Given one note with no progress for 60 s (fake clock), Then it counts as `timedOut`
   and the other notes finish. Rust test.
6. Given ticked cloud-only notes larger than free space, Then `cloud.noRoom` shows and the
   button is disabled; unticking enables it. Rust test plus e2e.
7. Given the walk of criterion 1, Then the vault's (path, size, mtime, sha256) tree is
   equal before and after (hashed after download). Walk script output on the PR.
8. `outbound-inventory.contract.test.ts` passes with the new row, and Settings › Privacy
   shows `cloud-notes-download`. Contract test plus capture.

### Risks (assume it shipped and failed)

1. **The read hangs or does not download unsandboxed** (undocumented). Action: build step 1
   before any UI; timeout and cancel turn a hang into a counted failure.
2. **Surprise that a copy downloaded files** (space, metered network). Action: "Download and
   copy", count and size before the press, `noRoom`; probe: ask walkers afterwards.
3. **Thousands of evicted notes look stuck** (throttling). Action: N of M, size, minutes
   left, local notes first; probe: a walk with 1,000 cloud-only notes records the minutes.

Later: (1) evict downloaded notes again after copying, if walkers ask; (2) Windows
hydration (`CfHydratePlaceholder`) with the same states.

Owner question: None. Departure: Atlas does not "connect to the cloud" itself; macOS
downloads through the person's own iCloud, so Atlas holds no login.

## Parked

The owner parked this on 2026-12-20 to save effort; nothing here is built. It extends
`docs/specs/2026-12-20-obsidian-vault-import.md`. Korean copy was drafted beside the planner's
working notes and is not kept; translate from the English when this is built.

## Revisions

- 2026-12-20: first draft, written as an addendum to the Obsidian import spec and parked.
