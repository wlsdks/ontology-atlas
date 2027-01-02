import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import {
  DISCOVERY_MIN_FILE_BYTES,
  discoveryAcceptsDirectory,
  discoveryAcceptsFile,
  discoverySkipReason,
  discoveryExtension,
  discoveryOffersNote,
  discoveryVaultOwns,
} from "./source-discovery-rules";
import type { DiscoverySkipReason } from "../../src/shared/lib/vault-folder/native-vault/source-discovery-protocol";
import type { NoteVaultPick, NoteVaultScan } from "../../src/shared/lib/vault-folder/native-vault/note-vault-protocol";
import type { Analyses, OpenLines, SentLog } from "../../src/shared/contract/vault";
import type { Failed } from "../../src/shared/lib/atlas-client/call";
import type { OperationFakes } from "../helpers/fake-operations";
import { fakeOperations } from "./fake-operations";
import { FIXTURE_VAULT } from "./fixture-vault";
import { seedFirstRunSeen } from "./first-run-seed";
import { answerWithoutAutoPull } from "./no-auto-pull";
import { answerWithoutMacHand } from "./no-mac-hand";
import { dogfoodVaultFiles } from "./map/dogfood-vault-files";
import { serveProjectSource } from "../../scripts/design/look/project-source-program.mjs";
import { RECORD_FILES, serveSourceText, type SourceTextAnswer, type SourceTextRequest } from "../../scripts/design/look/source-text-program.mjs";
import { serveFakeLayoutCommand, type FakeLayoutWindow } from "./fake-layout-command";
import { serveFakeSourceSearch, type FakeSourceSearchWindow } from "./fake-source-search";
import { NAME_SEARCH_COMMANDS, serveFakeNameSearch, type FakeNameSearchWindow } from "./fake-name-search-commands";
import { serveFakeSynthFolder, type FakeSynthFolderWindow } from "./fake-synth-folder";
import { serveFakeOpenFolder, type FakeFolderFile, type FakeOpenFolderWindow } from "./fake-open-folder";
import type { OpenVaultError } from "../../src/shared/lib/open-vault/open-vault-protocol";
import { pickedFolderOpens } from "./picked-folder-opens";
import { answerWorkYear } from "./work-year-fixture";

const recordedByRust = (command: string) =>
  JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen", `${command}.json`), "utf8"));

/** Git's answers as Rust recorded them (`src-tauri/crates/git-review/src/tests/`). */
const GIT_RECORDED = {
  incoming: recordedByRust("git_incoming")[0].answer as Record<string, unknown>,
  repositoryChanges: recordedByRust("git_repository_changes") as { state: string; answer: { total: number } | null }[],
};

/**
 * The faked app runtime: the installed app's native bridge (`window.__TAURI_INTERNALS__`) answered
 * from folders held in the page, so a spec runs the screens the app runs. Every native answer comes
 * on a later task, never in the microtask that asked; a spec that watches the window between the
 * ask and the answer delays it with `latency: NATIVE_LATENCY_MS`. The Tauri runtime signal is
 * injected because the app ships the same export.
 *
 * ## Using it
 *
 * Call `installDesktopRailRuntime(page, extraFiles, undefined, options)` before the first
 * `page.goto`, then open the folder the way a person does: `mountDesktopVault(page)`, or press
 * `first-run-open` / `first-run-starter-open` and then `vault-guide-pick-existing` on the screen
 * under test. `tests/contract/e2e/app-route-runtime.contract.test.ts` fails a spec that visits an
 * app route without installing it.
 *
 * - The folder picker is `pick_vault_directory`; `{ replaceFixture: true }` serves `extraFiles`
 *   instead of the default Storefront fixture folder.
 * - An address with `?synth=<concepts>` is served a synthetic folder of that size
 *   (`fake-synth-folder.ts`); the app itself knows no such address.
 * - Files change through `writeDesktopFile`, `removeDesktopFile` and `renameDesktopFile`, and are
 *   read back with `readDesktopFile`.
 * - The source file picker is `externalFiles` with `chooseSourceFiles` (`pick_source_files`, then
 *   `import_source_files`).
 * - Remembered folders are seeded with `seedKnownDesktopFolders`, which writes the app's records
 *   with `desktopRootPath`.
 * - The app has no permission prompt: a folder it holds no grant for is `ungrantedFolders`, and one
 *   that vanished is a root `folders` does not serve.
 *
 * Seeding: `storefrontFiles()` is the shared fixture folder (Storefront), `storefrontSampleFiles()`
 * the bundled Online Store (`samples/storefront`), `atlasSampleFiles()` the product's own vault
 * (`docs/ontology`), and any `Record<path, text>` is a folder. Texts are
 * served as written: a `{{NOW-<ms>}}` token is not resolved here, so build the text in the spec.
 *
 * Several folders: `options.folders` serves each by its absolute path and makes every command
 * check the `rootPath` it names. `chooseDesktopFolder(page, rootA, rootB)` sets what the next
 * picker presses answer, in order, the last one repeating; `null` is a cancelled dialog.
 *
 * Writing and reload: `options.writable` (implied by `folders`) lets the app write, create,
 * remove and ensure directories, and keeps every change across `page.reload()` and `page.goto()`
 * in the same tab: changes are laid over the seed from this tab's sessionStorage, so the seed
 * never overwrites them. Tests write and read the same store: `writeDesktopFile`,
 * `readDesktopFile`, `readDesktopBytes`, `removeDesktopFile`, `renameDesktopFile`,
 * `listDesktopFiles`; a write after the page opened sends the app's
 * `vault-changed` event, which is how the app notices an outside edit. The app's own writes
 * (`write_vault_text_file`, `create_vault_text_file`, `remove_vault_entry`) send it too, after the
 * watcher's 500ms debounce, as the native watcher does. Every write gives the file a later
 * modification time, which every read then answers: the app rereads only a file whose time moved.
 * `refuseDesktopWrites` makes matching writes fail. `options.binaryFiles` seeds files that hold
 * bytes: an image, or a `.md` that is not UTF-8, which a text read refuses as the disk does.
 *
 * Source pickers: `chooseSourceFolder` answers `pick_source_directory`, `chooseSourceFiles`
 * answers `pick_source_files`; `import_source_files` then copies from `externalFiles` into
 * `sources/`, refusing a repeat of bytes already there and renaming a taken name.
 * Hashes are what the app reads: `hash_vault_files` and every import answer each file's real
 * sha256 (`null` for a file that is not there), never a placeholder.
 *
 * The text of a source: `read_source_units` and `read_source_passage` are
 * answered by the app's own Rust code, through the `site-data serve` program the first such call
 * starts (`scripts/design/look/source-text-program.mjs`), and so is each file a source search
 * (`search_source_units`, `fake-source-search.ts`) looks in. Nothing here reads a source. The map
 * analysis record (`read_map_analysis_record`) and the files of `RECORD_FILES` are read by
 * the same program: only a folder without the file is answered here, as `absent`. Without the
 * program, or with one older than its sources, the test fails with the command that builds it.
 *
 * The map's layouts, Flat, hex board and tree: `open_vault_layout` is answered by the app's own Rust code too, as every
 * fake answers it (`fake-layout-command.ts`). A spec holds every layout (the model a layout is
 * made from still answers) with `holdDesktopReads(page, [FLAT_LAYOUTS])` and makes them fail with
 * `refuseDesktopLayouts`.
 *
 * The open folder: `open_vault_start`, `open_vault_resync` and `open_vault_check` are answered by the app's own Rust
 * code (`fake-open-folder.ts`) from the served folder's files, and every change the watcher reports
 * is handed to that folder first, as Rust's watcher does. A held path holds the whole open, since
 * Rust reads every note before its first rows.
 *
 * Name searches: the palette's, INDEX's, documents tree's and create form's questions are asked of
 * the names the open folder's newest revision made and answered by the app's own Rust code
 * (`fake-name-search-commands.ts`), with the app's rules for an open, a revision and a request
 * number. A spec holds their answers with
 * `holdDesktopReads(page, NAME_SEARCHES)` and makes them fail with `refuseDesktopSearches`.
 *
 * Documents reaching `sources/`: `options.proposeSources` makes `discover_source_candidates`
 * propose the served folder's own documents (its name, depth and size rules, as the native walk
 * applies them) and puts each proposed file outside the folder in `externalFiles`, where the copy
 * reads it. `import_offered_sources` and `import_source_files` copy a proposed or dropped file
 * under the folders it was found in (`sources/<folder>/name`), as the native side does for a path
 * it offered; `options.refuseImportsNamed` makes a copy whose file name starts with it fail as an
 * unwritable destination. `undo_source_import` takes the folder's last import back, keeping a copy
 * whose bytes changed. `arm_source_drop` is accepted. `dropOnApp(page, { files, folder })`
 * reports a window drop as the native side does: the pointer over the window, the walk, the offer.
 * It sends those through `emitNativeEvent(page, "source-drop", payload)`, which delivers any
 * native event (`source-drop`, `vault-changed`) to the handlers the app registered with `listen`.
 *
 * A note vault: `offerNoteVault(page, { pick, scan, bodies })` sets what `pick_note_vault` answers
 * (`null`, the default, is a cancelled panel) and what `scan_note_vault` answers for that vault's
 * key; any other key rejects `note-vault-not-offered`, as Rust does. The scan's files become offers
 * `import_offered_sources` copies from `bodies`, under `sources/obsidian/<vault>/`. `holdScan`
 * keeps the walk reading until `stop_note_vault_scan`, which rejects it `note-vault-scan-stopped`.
 * `dropNoteVaultOnApp(page, vault)` reports a dropped folder holding note-vault settings.
 *
 * Quitting: `emitNativeEvent(page, "quit-asked", null)` is Command Q while the page holds words, and
 * `window.__quitMessages` is what the page told Rust. The app itself never ends here.
 *
 * What it does not do: it has no Git beyond the canned `commits` and `gitDiffSummary`, so
 * `summary_freshness` answers unchecked, as a folder outside a repository does; no agent beyond
 * `runtimeResponses`; `library-work-harness.ts` is the fake for the agent protocol, the Library's
 * wiki writes and search by meaning, with its own small file store.
 */

/**
 * How long each native answer takes for a spec that watches the time between an ask and its answer.
 *
 * Two frames or more, so a screen paints whatever it shows while it waits: a spec that says a
 * loading state, a flash or a stand-in is shown, or never shown, across a folder opening, a
 * re-read or an arrival, or that counts frames across one, passes `latency: NATIVE_LATENCY_MS`.
 * At zero an answer usually lands before the next frame, so such a spec can pass with nothing to
 * see (a folder switch at zero never paints its busy chip), and a screen that asks again on every
 * visit flashes in no frame.
 *
 * Every other spec runs at zero. Opening a folder chains about fourteen answers, so 40 ms each put
 * the rail 790 ms after the press against 88 ms at zero, and most specs open one. A spec that must
 * hold a state on screen for as long as it likes uses `holdDesktopReads`.
 */
export const NATIVE_LATENCY_MS = 40;

export const DESKTOP_VAULT_ROOT = "/Users/probe/atlas-vault";

const COMMITS = [
  {
    shortHash: "a1b2c3d",
    hash: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    subject: "feat: record the settlement boundary",
    relativeTime: "2 hours ago",
    isoTime: "2026-09-12T06:00:00.000Z",
    author: "stark",
    files: [{ path: "capabilities/settlement-report.md", status: "modified", kind: "capability", slug: "capabilities/settlement-report", renamedFrom: null }],
  },
  {
    shortHash: "b2c3d4e",
    hash: "b2c3d4e5f60718293a4b5c6d7e8f90123456789a",
    subject: "docs: explain the order domain",
    relativeTime: "yesterday",
    isoTime: "2026-09-11T06:00:00.000Z",
    author: "stark",
    files: [{ path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null }],
  },
];

const PENDING = [
  { path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null },
];

/**
 * What Rust's `git_diff` answers for `PENDING` beside its files: the predicted subject and the
 * counts by status, written out rather than computed here.
 */
const PENDING_SUMMARY = {
  summary: "ontology snapshot: ~1 updated (domains/order)",
  counts: { added: 0, modified: 1, deleted: 0, renamed: 0, total: 1 },
};

const DIFF = `diff --git a/domains/order.md b/domains/order.md
index 1111111..2222222 100644
--- a/domains/order.md
+++ b/domains/order.md
@@ -1,3 +1,4 @@
 # Order
+One more sentence of meaning.
`;

/**
 * Put in `holdDesktopReads`' list to hold every layout `open_vault_layout` answers until
 * `releaseDesktopReads`, as a held path holds its reads; a map model is never held. No vault-relative path looks like it.
 */
export const FLAT_LAYOUTS = "<open_vault_layout>";

/**
 * Put in `holdDesktopReads`' list to hold every name search's answer until `releaseDesktopReads`;
 * one of them alone holds that command's. A snapshot still answers, so the folder opens.
 */
export const NAME_SEARCHES: readonly string[] = NAME_SEARCH_COMMANDS.map((command) => `<${command}>`);

/** The codes `open_vault_layout` refuses a request with (`OpenVaultError`). */
export type LayoutRefusalCode = "cancelled" | "layout-malformed" | "layout-failed";

/** When one path last changed, as Git would say. */
type ReadSourceText = (request: SourceTextRequest | { command: string; [field: string]: unknown }) => Promise<SourceTextAnswer>;

export interface StubPathChange {
  exists: boolean;
  isDir: boolean;
  lastChangedAt: string | null;
}

export interface DesktopRuntimeOptions {
  /** What taking each folder, by its path, off the list takes with it; a folder left out takes nothing more. */
  removalTakes?: Record<string, { maps?: string[]; codeFolders?: string[] }>;
  /** Folders the app may read that no row shows, or `null` when it cannot tell; default 0. */
  unlistedGrants?: number | null;
  /**
   * Milliseconds each native answer waits, 0 by default. `NATIVE_LATENCY_MS` for a spec whose
   * verdict depends on the frames between an ask and its answer; see its comment.
   */
  latency?: number;
  /** Serve only `extraFiles`, without the shared fixture vault underneath them. */
  replaceFixture?: boolean;
  /**
   * When each note (by its path under the folder) and each cited path last changed, as Git would say;
   * a path left out was never committed and is not on the disk. Without this the folder is in no
   * repository, and each note is dated by its file.
   */
  gitPathChanges?: Record<string, StubPathChange>;
  /** A longer history than the two default steps, for layouts that only break with a real list. */
  commits?: readonly unknown[];
  /** The patch every diff command answers with, for a reader that shows a whole document. */
  diff?: string;
  /**
   * Per-document patches for `git_document_diff`, keyed by vault-relative path. A path not
   * listed falls back to `diff`. Without it every document read back one document's body.
   */
  documentDiffs?: Record<string, string>;
  /**
   * Answer a path-scoped `git_history` with only the steps that touched that path, as git
   * does. Off by default so existing specs keep their one shared history.
   */
  scopeHistoryByPath?: boolean;
  /**
   * Fields laid over the `git_status` answer, e.g. a saved origin that was never sent
   * (`{ upstream: null, ahead: null, behind: null, hasOrigin: true }`). Without it every spec
   * keeps the tracked `origin/main` it always had.
   */
  gitStatus?: Record<string, unknown>;
  /**
   * The `summary` and `counts` `git_diff` answers beside its files, as Rust's reply carries them.
   * Without it they describe the one default pending change; a spec whose `gitStatus.changes`
   * differ and that reads the subject or the counts sets this too.
   */
  gitDiffSummary?: { summary: string; counts: Record<"added" | "modified" | "deleted" | "renamed" | "total", number> };
  /**
   * The models tab's native answers: Keychain state, local runners, the Jev bridge and the sent log.
   * Each stubbed transfer appends a line to `.ontology-atlas/llm-audit.jsonl` in the served vault.
   */
  models?: ModelsStubOptions;
  /**
   * Let writes land in the served files instead of rejecting as unstubbed: `write_vault_text_file`,
   * `create_vault_text_file`, `remove_vault_entry` and `ensure_vault_directory`. The default
   * folder's files are exposed as `window.__stubFiles`, so a flow that writes (the first-run
   * starter) can be read back from the "disk" rather than from the screen. Writes also survive a
   * reload of the page (see "Reload" in the file's guide). Implied by `folders`.
   */
  writable?: boolean;
  /**
   * More folders than the default one, each served by its absolute path: every native command
   * names the folder it works in (`rootPath`), and the fake answers from that folder's files.
   * With this option a command naming a folder that is not served fails as a vanished folder does
   * (`No such file or directory (os error 2)`); without it every command is answered from the
   * default folder whatever `rootPath` says. `DESKTOP_VAULT_ROOT` stays served (the shared
   * fixture plus `extraFiles`) unless `replaceFixture` is set and it is not listed here.
   */
  folders?: Record<string, Record<string, string>>;
  /**
   * Folders that exist but that the app holds no grant for: every command naming one rejects
   * with `vault-root-not-granted`, as `src-tauri/crates/granted-vault/src/scope.rs` does. The recent list draws
   * such a row as one it cannot vouch for (`unknown`) and the launch counts it as present, not
   * as a vanished folder.
   */
  ungrantedFolders?: readonly string[];
  /**
   * The folder `pick_vault_directory` answers, or `null` for a cancelled dialog. Default
   * `DESKTOP_VAULT_ROOT`. A test changes it later with `chooseDesktopFolder`.
   */
  vaultPick?: string | null;
  /**
   * Files that exist outside every served folder, by absolute path, for `pick_source_files` and
   * `import_source_files` to offer and copy. A value is text, or `{ bytes }` for a binary file.
   */
  externalFiles?: Record<string, string | { bytes: number[] }>;
  /**
   * Files of the default folder that hold bytes, not text, by vault-relative path: an image, or a
   * `.md` that is not UTF-8, which `read_vault_text_file` refuses as the disk does.
   */
  binaryFiles?: Record<string, number[]>;
  /** Answers of `pick_source_directory` (a path, or `null` cancelled) and `pick_source_files`. */
  sourcePick?: { folder?: string | null; files?: string[] };
  /** The answer to `ensure_default_vault_parent_dir` ("Just start"). Unstubbed without it. */
  defaultVaultParent?: string;
  /**
   * Vault-relative paths whose text reads stay pending until `releaseDesktopReads`, so a folder arrives
   * in parts and a spec sees the screen between them; a folder's root holds the read of that folder
   * as one row of the start screen's list. `holdDesktopReads` sets another list later.
   */
  holdReadsUntilReleased?: readonly string[];
  /**
   * Let `discover_source_candidates` propose the default folder's own documents, as the app does
   * for an open folder with no project folder connected. Without it the walk finds nothing.
   * The list is made from the files the folder is installed with, not from later writes.
   */
  proposeSources?: boolean;
  /** A copy into `sources/` whose file name starts with this fails as `import-destination-unwritable`. */
  refuseImportsNamed?: string;
  /**
   * Each folder's last place on the map as `last-places.json` holds it at launch, by root path. The
   * fake keeps what the page writes in this tab's sessionStorage, so a later load reads it back as
   * a relaunch would; every write is logged in `window.__lastPlaceWrites` (`lastPlaceWrites`).
   */
  lastPlaces?: Record<string, unknown>;
  /** Code folders a `project-sources.json` names that are not on this disk, as after a project was moved. */
  goneCodeFolders?: string[];
}

export interface ModelsStubOptions {
  /** Saved keys by provider → their last four characters. */
  keys?: Partial<Record<"anthropic" | "openai" | "gemini", string>>;
  /** The saved Jev key's last four, or nothing saved. */
  jevKey?: string | null;
  /**
   * How each runner address answers `secret_verify` for the local provider. An address not
   * listed answers like nothing is listening (curl exit, no HTTP status).
   */
  runners?: Record<string, { answer: "ok"; models: string[] } | { answer: "unreachable" | "not-compatible" }>;
  /** Existing sent-log lines (JSON objects) the vault starts with. */
  audit?: Record<string, unknown>[];
}

/**
 * Installs the runtime before any application script runs.
 *
 * Everything is defined inside the init script's own scope: `addInitScript` serializes the
 * function, so a reference to a module-level constant here would be `undefined` in the page.
 */
export async function installDesktopRailRuntime(
  page: Page,
  extraFiles: Record<string, string> = {},
  runtimeResponses?: { fast: unknown[]; probed: unknown[] },
  options: DesktopRuntimeOptions = {},
): Promise<void> {
  await seedFirstRunSeen(page);
  await serveSourceText(page);
  await serveFakeSourceSearch(page);
  await serveFakeLayoutCommand(page);
  await serveFakeNameSearch(page);
  await serveFakeOpenFolder(page);
  await serveFakeSynthFolder(page);
  const served = options.replaceFixture ? { ...extraFiles } : { ...FIXTURE_VAULT, ...extraFiles };
  const proposed = options.proposeSources ? documentsTheWalkProposes(served) : [];
  const externalFiles = {
    ...Object.fromEntries(proposed.map((document) => [`${DESKTOP_VAULT_ROOT}/${document.relativePath}`, served[document.relativePath]!])),
    ...options.externalFiles,
  };
  await page.addInitScript(
    (input: {
      root: string;
      recordFiles: typeof RECORD_FILES;
      latency: number;
      files: Record<string, string>;
      commits: unknown[];
      pending: unknown[];
      diff: string;
      documentDiffs?: Record<string, string>;
      scopeHistoryByPath?: boolean;
      gitStatus?: Record<string, unknown>;
      gitRecorded: typeof GIT_RECORDED;
      gitDiffSummary: { summary: string; counts: Record<string, number> };
      runtimeResponses?: { fast: unknown[]; probed: unknown[] };
      gitPathChanges?: Record<string, { exists: boolean; isDir: boolean; lastChangedAt: string | null }>;
      models?: {
        keys?: Record<string, string>;
        jevKey?: string | null;
        runners?: Record<string, { answer: string; models?: string[] }>;
        audit?: Record<string, unknown>[];
      };
      writable?: boolean;
      folders?: Record<string, Record<string, string>>;
      ungrantedFolders?: string[];
      removalTakes?: DesktopRuntimeOptions['removalTakes'];
      unlistedGrants?: number | null;
      vaultPick: string | null;
      externalFiles?: Record<string, string | { bytes: number[] }>;
      binaryFiles?: Record<string, number[]>;
      sourcePick?: { folder?: string | null; files?: string[] };
      defaultVaultParent?: string;
      holdReadsUntilReleased?: string[];
      sourceCandidates: { relativePath: string; name: string; extension: string; size: number }[];
      refuseImportsNamed: string;
      lastPlaces?: Record<string, unknown>;
      layoutHold: string;
    }) => {
      const { root, latency, files, commits, pending, diff } = input;
      let held = new Set(input.holdReadsUntilReleased ?? []);
      let heldReads = Promise.withResolvers<void>();
      (window as unknown as { __releaseHeldReads: () => void }).__releaseHeldReads = () => heldReads.resolve();
      (window as unknown as { __holdReads: (paths: string[]) => void }).__holdReads = (paths) => {
        held = new Set(paths);
        heldReads = Promise.withResolvers<void>();
      };
      const afterHeldReads = <T>(paths: string[], read: () => Promise<T>): Promise<T> =>
        paths.some((path) => held.has(path)) ? heldReads.promise.then(read) : read();
      if (input.writable) (window as unknown as { __stubFiles: typeof files }).__stubFiles = files;

      /**
       * The served folders. A folder is its text files, its binary files (bytes, by path) and the
       * directories that hold no file. `files` above is the default folder's text map, shared with
       * `window.__stubFiles` and the sent-log helpers.
       */
      interface Folder {
        files: Record<string, string>;
        binaries: Record<string, number[]>;
        dirs: Set<string>;
        /** The modification time of each file written since the page loaded; the rest keep `mtime`. */
        stamps: Map<string, number>;
      }
      const folders = new Map<string, Folder>([
        [root, { files, binaries: { ...(input.binaryFiles ?? {}) }, dirs: new Set(), stamps: new Map() }],
      ]);
      for (const [folderRoot, seed] of Object.entries(input.folders ?? {})) {
        if (folderRoot === root) Object.assign(files, seed);
        else folders.set(folderRoot, { files: { ...seed }, binaries: {}, dirs: new Set(), stamps: new Map() });
      }
      /** The default folder's files give way to the ones `?synth=` asks for, before any command is answered. */
      let synthServed = (window as unknown as FakeSynthFolderWindow).__synthFolder?.then((synth) => {
        for (const path of Object.keys(files)) delete files[path];
        Object.assign(files, synth.files);
        if (Object.keys(synth.changes).length > 0) input.gitPathChanges = synth.changes;
        synthServed = null;
      }) ?? null;
      const strictRoots = input.folders !== undefined;
      const persist = Boolean(input.writable) || strictRoots;
      const external = new Map<string, string | { bytes: number[] }>(Object.entries(input.externalFiles ?? {}));
      const enoent = (path: string) => new Error(`No such file or directory (os error 2): ${path}`);

      /**
       * Everything a test changed after the page loaded, kept in this tab's sessionStorage and laid
       * over the seed on every load, so a reload shows the writes without seeding over them.
       */
      const STATE_KEY = "__desktopFake:v1";
      interface Overlay {
        folders: Record<string, { files: Record<string, string | null>; binaries: Record<string, number[] | null>; dirs: Record<string, boolean> }>;
        vaultPicks?: (string | null)[];
        sourceFolder?: string | null;
        sourceFiles?: string[];
        external?: Record<string, string | { bytes: number[] } | null>;
      }
      let overlay: Overlay = { folders: {} };
      try {
        overlay = JSON.parse(window.sessionStorage.getItem(STATE_KEY) ?? "null") ?? overlay;
      } catch {
        /* private mode: writes live for this document only */
      }
      const overlayOf = (folderRoot: string) =>
        (overlay.folders[folderRoot] ??= { files: {}, binaries: {}, dirs: {} });
      const save = () => {
        if (!persist) return;
        try {
          window.sessionStorage.setItem(STATE_KEY, JSON.stringify(overlay));
        } catch {
          /* private mode */
        }
      };
      for (const [folderRoot, changes] of Object.entries(overlay.folders)) {
        let folder = folders.get(folderRoot);
        if (!folder) folders.set(folderRoot, (folder = { files: {}, binaries: {}, dirs: new Set(), stamps: new Map() }));
        for (const [path, text] of Object.entries(changes.files)) {
          if (text === null) delete folder.files[path];
          else folder.files[path] = text;
        }
        for (const [path, bytes] of Object.entries(changes.binaries)) {
          if (bytes === null) delete folder.binaries[path];
          else folder.binaries[path] = bytes;
        }
        for (const [path, present] of Object.entries(changes.dirs)) {
          if (present) folder.dirs.add(path);
          else folder.dirs.delete(path);
        }
      }
      for (const [path, value] of Object.entries(overlay.external ?? {})) {
        if (value === null) external.delete(path);
        else external.set(path, value);
      }
      const vaultPicks: (string | null)[] = overlay.vaultPicks ?? [input.vaultPick];
      let sourceFolder: string | null | undefined =
        overlay.sourceFolder !== undefined ? overlay.sourceFolder : input.sourcePick?.folder;
      let sourceFiles: string[] | undefined = overlay.sourceFiles ?? input.sourcePick?.files;
      /** The note vault the panel answers and its walk; set by `offerNoteVault`, never kept across a reload. */
      type FakeNoteVaultFile = { path: string; relativePath: string };
      let noteVault: {
        pick: { vaultKey: string; name: string } | null;
        scan: { rows: { files: FakeNoteVaultFile[] }[] } | null;
        bodies: Record<string, string>;
        holdScan: boolean;
        progress: number[];
      } = { pick: null, scan: null, bodies: {}, holdScan: false, progress: [] };
      const heldNoteVaultScans = new Map<string, (reason: string) => void>();
      /** The modification time of every file the page loaded with. */
      const mtime = Date.now();
      let lastStamp = mtime;
      /**
       * Gives a written file a later modification time, as a disk does. The app keeps what it parsed
       * of a file whose time has not moved, so one time for every file hid each write from every
       * reread. Strictly later than the last stamp, because the clock alone repeats within a millisecond.
       */
      const stampWrite = (folder: Folder, path: string) => {
        lastStamp = Math.max(Date.now(), lastStamp + 1);
        folder.stamps.set(path, lastStamp);
      };
      const lastModifiedOf = (folder: Folder, path: string) => folder.stamps.get(path) ?? mtime;

      const hasEntry = (folder: Folder, path: string) => path in folder.files || path in folder.binaries;
      const isDirectory = (folder: Folder, path: string) =>
        path === "" ||
        folder.dirs.has(path) ||
        [...Object.keys(folder.files), ...Object.keys(folder.binaries), ...folder.dirs].some((entry) =>
          entry.startsWith(`${path}/`),
        );
      const exists = (folder: Folder, path: string) => hasEntry(folder, path) || isDirectory(folder, path);
      const putText = (folderRoot: string, folder: Folder, path: string, text: string) => {
        delete folder.binaries[path];
        folder.files[path] = text;
        stampWrite(folder, path);
        const changes = overlayOf(folderRoot);
        changes.files[path] = text;
        changes.binaries[path] = null;
        save();
      };
      const putBytes = (folderRoot: string, folder: Folder, path: string, bytes: number[]) => {
        delete folder.files[path];
        folder.binaries[path] = bytes;
        stampWrite(folder, path);
        const changes = overlayOf(folderRoot);
        changes.binaries[path] = bytes;
        changes.files[path] = null;
        save();
      };
      const dropEntry = (folderRoot: string, folder: Folder, path: string) => {
        delete folder.files[path];
        delete folder.binaries[path];
        folder.stamps.delete(path);
        const changes = overlayOf(folderRoot);
        changes.files[path] = null;
        changes.binaries[path] = null;
        save();
      };
      const dropDirectory = (folderRoot: string, folder: Folder, path: string) => {
        for (const entry of [...Object.keys(folder.files), ...Object.keys(folder.binaries)]) {
          if (entry.startsWith(`${path}/`)) dropEntry(folderRoot, folder, entry);
        }
        for (const dir of [...folder.dirs]) {
          if (dir === path || dir.startsWith(`${path}/`)) {
            folder.dirs.delete(dir);
            overlayOf(folderRoot).dirs[dir] = false;
          }
        }
        save();
      };
      const addDirectory = (folderRoot: string, folder: Folder, path: string) => {
        if (!path || isDirectory(folder, path)) return;
        folder.dirs.add(path);
        overlayOf(folderRoot).dirs[path] = true;
        save();
      };
      const decodeText = (bytes: number[]): string | null => {
        try {
          return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
        } catch {
          return null;
        }
      };
      const bytesOf = (folder: Folder, path: string): number[] | null =>
        path in folder.binaries
          ? folder.binaries[path]
          : path in folder.files
            ? [...new TextEncoder().encode(folder.files[path])]
            : null;
      /** A file as the watcher reports it: the stamp a read of it then answers, and its size. */
      const fileChange = (folder: Folder, path: string) => ({
        path,
        kind: "file",
        lastModified: lastModifiedOf(folder, path),
        size: bytesOf(folder, path)?.length ?? 0,
      });
      let failWrites: RegExp[] = [];
      const refusedWrite = (path: string): Promise<never> | null =>
        failWrites.some((pattern) => pattern.test(path)) ? Promise.reject(new Error(`QA write denied: ${path}`)) : null;
      /** The app's own check: a write or a removal states what is at the name, and anything else there is a conflict. */
      const conflictWith = (folder: Folder, path: string, over: unknown): Promise<never> | null => {
        const held = hasEntry(folder, path);
        const stated = over as { text?: string; readAt?: number } | string | undefined;
        if (stated === undefined) return Promise.reject(new Error("invalid args: missing required key over"));
        const asStated =
          stated === "uncheckedAppRecord" ? [".ontology-atlas/agent-activity.json", ".ontology-atlas/map-check-result.json"].includes(path)
          : stated === "newFile" ? !held
          : typeof stated === "string" ? false
          : stated.text !== undefined ? folder.files[path] === stated.text
          : held && lastModifiedOf(folder, path) === stated.readAt;
        if (asStated) return null;
        return Promise.reject(`Vault conflict: "${path}" was modified externally (changed on disk) between read and write. expectedMtime=null currentMtime=${held ? lastModifiedOf(folder, path) : "null"}.`);
      };
      const folderRootOf = (args: Record<string, unknown>) => (typeof args.rootPath === "string" ? args.rootPath : root);

      /** What a test drives from the Playwright side; see the exported helpers below the install. */
      (window as unknown as { __desktopFake: unknown }).__desktopFake = {
        roots: () => [...folders.keys()],
        read: (folderRoot: string, path: string) => {
          const folder = folders.get(folderRoot);
          if (!folder || !hasEntry(folder, path)) return null;
          return path in folder.files ? folder.files[path] : decodeText(folder.binaries[path]);
        },
        readBytes: (folderRoot: string, path: string) => {
          const folder = folders.get(folderRoot);
          return folder ? bytesOf(folder, path) : null;
        },
        write: (folderRoot: string, path: string, value: string | { bytes: number[] }) => {
          let folder = folders.get(folderRoot);
          if (!folder) folders.set(folderRoot, (folder = { files: {}, binaries: {}, dirs: new Set(), stamps: new Map() }));
          if (typeof value === "string") putText(folderRoot, folder, path, value);
          else putBytes(folderRoot, folder, path, value.bytes);
          reportChange(folderRoot, [fileChange(folder, path)]);
        },
        remove: (folderRoot: string, path: string) => {
          const folder = folders.get(folderRoot);
          if (!folder) return;
          if (hasEntry(folder, path)) {
            dropEntry(folderRoot, folder, path);
            reportChange(folderRoot, [{ path, kind: "missing" }]);
          } else {
            dropDirectory(folderRoot, folder, path);
            reportChange(folderRoot, [], true);
          }
        },
        rename: (folderRoot: string, from: string, to: string) => {
          const folder = folders.get(folderRoot);
          if (!folder || !hasEntry(folder, from)) throw enoent(from);
          if (exists(folder, to)) throw new Error(`File exists (os error 17): ${to}`);
          if (from in folder.files) putText(folderRoot, folder, to, folder.files[from]);
          else putBytes(folderRoot, folder, to, folder.binaries[from]);
          dropEntry(folderRoot, folder, from);
          reportChange(folderRoot, [fileChange(folder, to), { path: from, kind: "missing" }]);
        },
        list: (folderRoot: string) => {
          const folder = folders.get(folderRoot);
          return folder ? [...Object.keys(folder.files), ...Object.keys(folder.binaries)].sort() : null;
        },
        pickVault: (picks: (string | null)[]) => {
          vaultPicks.splice(0, vaultPicks.length, ...picks);
          overlay.vaultPicks = [...picks];
          save();
        },
        pickSourceFolder: (path: string | null) => {
          sourceFolder = path;
          overlay.sourceFolder = path;
          save();
        },
        pickSourceFiles: (paths: string[]) => {
          sourceFiles = paths;
          overlay.sourceFiles = paths;
          save();
        },
        addExternal: (path: string, value: string | { bytes: number[] }) => {
          external.set(path, value);
          (overlay.external ??= {})[path] = value;
          save();
        },
        failWrites: (patterns: string[]) => {
          failWrites = patterns.map((pattern) => new RegExp(pattern));
        },
        offer: (offered: { path: string; relativePath: string }[]) => {
          for (const file of offered) rememberOffer(file.path, file.relativePath);
        },
        emit: (event: string, payload: unknown) => emitEvent(event, payload),
        noteVault: (next: typeof noteVault) => {
          noteVault = next;
        },
      };
      const AUDIT = ".ontology-atlas/llm-audit.jsonl";
      const keys: Record<string, string> = { ...(input.models?.keys ?? {}) };
      let jevKey: string | null = input.models?.jevKey ?? null;
      if (input.models?.audit?.length) {
        files[AUDIT] = input.models.audit.map((line) => JSON.stringify(line)).join("\n") + "\n";
      }
      /** What left, as the page would see it recorded: one finished line per transfer. */
      const recordTransfer = (line: Record<string, unknown>) => {
        files[AUDIT] = (files[AUDIT] ?? "") + JSON.stringify({ v: 1, at: new Date().toISOString(), ...line }) + "\n";
      };
      const sentJevPayloads: string[] = [];
      (window as unknown as { __jevPayloads: string[] }).__jevPayloads = sentJevPayloads;
      const savedTextFiles: { fileName: string; text: string }[] = [];
      (window as unknown as { __savedTextFiles: typeof savedTextFiles }).__savedTextFiles = savedTextFiles;
      const keyStatus = (provider: string) => ({ provider, stored: provider in keys, last4: keys[provider] ?? null });
      const callbacks = new Map<number, (event: { event: string; payload: unknown }) => void>();
      let nextCallback = 1;
      /** A `Channel` of `@tauri-apps/api`, by the key it is serialized under. */
      const isChannel = (value: unknown): value is { id: number } =>
        typeof value === "object" && value !== null && "__TAURI_TO_IPC_KEY__" in value;
      /** The handlers the app registered through `listen`, by event name. */
      const listeners = new Map<string, Set<number>>();
      const emitEvent = (event: string, payload: unknown) => {
        for (const id of listeners.get(event) ?? []) {
          (callbacks.get(id) as ((event: unknown) => void) | undefined)?.({ event, id, payload });
        }
      };
      type FolderChange = { path: string; kind: string; lastModified?: number; size?: number };
      /**
       * The folder Rust holds for this window (`fake-open-folder.ts`), the root it opened and every
       * path it was handed, so a rescan can tell it which files went.
       */
      const openFolder = (window as unknown as FakeOpenFolderWindow).__fakeOpenFolder;
      let opened: { root: string; paths: Set<string> } | null = null;
      /** The folder served at `rootPath`; unless roots are strict, a path that is not served stands for the one that is. */
      const servedAt = (rootPath: string): Folder | null => folders.get(rootPath) ?? (strictRoots ? null : (folders.get(root) ?? null));
      const isHidden = (path: string) => path.split("/").some((part) => part.startsWith("."));
      const folderFileOf = (folder: Folder, path: string): FakeFolderFile | null => {
        if (path in folder.files) return { mtimeMs: lastModifiedOf(folder, path), content: folder.files[path] };
        if (path in folder.binaries) return { mtimeMs: lastModifiedOf(folder, path), content: folder.binaries[path] };
        return null;
      };
      const folderFilesOf = (folder: Folder): Record<string, FakeFolderFile> => {
        const all: Record<string, FakeFolderFile> = {};
        for (const path of [...Object.keys(folder.files), ...Object.keys(folder.binaries)]) {
          if (!isHidden(path)) all[path] = folderFileOf(folder, path)!;
        }
        return all;
      };
      /** The status names a note from the repository's top; under the folder it is one of these. */
      const uncommittedNotes = (): string[] =>
        (status.changes as { path: string }[]).flatMap(({ path }) => path.split("/").map((_, at, parts) => parts.slice(at).join("/")));
      /** Rust's watcher hands a batch to the folder it holds before it tells the page. */
      const tellHeldFolder = async (folderRoot: string, changes: FolderChange[], rescan: boolean, own = false): Promise<void> => {
        const folder = servedAt(folderRoot);
        if (!opened || opened.root !== folderRoot || !folder) return;
        const paths = rescan ? [...new Set([...opened.paths, ...Object.keys(folderFilesOf(folder))])] : changes.map((change) => change.path);
        const batch: Record<string, FakeFolderFile> = {};
        for (const path of paths) {
          if (isHidden(path)) continue;
          const file = folderFileOf(folder, path);
          batch[path] = file ?? { mtimeMs: 0, content: null };
          if (file) opened.paths.add(path);
          else opened.paths.delete(path);
        }
        if (Object.keys(batch).length > 0) await openFolder.saved(batch, own);
      };
      /** What the native watcher reports when a file changes outside the app. */
      const reportChange = (folderRoot: string, changes: FolderChange[], rescan = false) => {
        void tellHeldFolder(folderRoot, changes, rescan);
        emitEvent("vault-changed", { root: folderRoot, changes: rescan ? [] : changes, rescan });
      };
      /**
       * The native watcher sees the whole folder, so it reports the app's own writes as well, once
       * its 500ms debounce has passed (`start_vault_watch`, `src-tauri/crates/granted-vault/src/watch.rs`): after
       * the write has answered and the app has marked the file as its own.
       */
      const WATCH_DEBOUNCE_MS = 500;
      const echoAppWrite = (folderRoot: string, changes: FolderChange[], rescan = false) => {
        setTimeout(() => reportChange(folderRoot, changes, rescan), WATCH_DEBOUNCE_MS);
      };
      /** An editor command tells the held folder its saves before it answers (`tell_held`, `src-tauri/crates/vault-screens/src/open_vault/edit.rs`). */
      const tellOwnSave = (folderRoot: string, changes: FolderChange[]): Promise<void> => {
        echoAppWrite(folderRoot, changes);
        return tellHeldFolder(folderRoot, changes, false, true);
      };

      /**
       * `last-places.json`: seeded once per tab, then what the page wrote, so a load after a write
       * reads what a relaunch would.
       */
      const LAST_PLACES_KEY = "__desktopFake:lastPlaces";
      let lastPlaces: Record<string, unknown> = input.lastPlaces ?? {};
      try {
        const kept = window.sessionStorage.getItem(LAST_PLACES_KEY);
        if (kept !== null) lastPlaces = JSON.parse(kept) as Record<string, unknown>;
      } catch {
        /* private mode: the seed alone */
      }
      const lastPlaceWrites: { at: number; rootPath: string; record: unknown }[] = [];
      (window as unknown as { __lastPlaceWrites: typeof lastPlaceWrites }).__lastPlaceWrites = lastPlaceWrites;

      /** Counts what the arriving screen asked the native side for, per command. */
      const calls: { command: string; at: number; view?: number; asks?: string; args?: { relativePath?: string; probeLogin?: boolean } }[] = [];
      (window as unknown as { __nativeCalls: typeof calls }).__nativeCalls = calls;

      /** What the page told Rust about quitting: each change in whether words are held, and each answer. The same message carries what a closed window needs, so it also comes with neither. */
      const quitMessages: unknown[] = [];
      let toldHeld = false;
      (window as unknown as { __quitMessages: unknown[] }).__quitMessages = quitMessages;

      const relative = (value: unknown): string =>
        String(value ?? "").replace(/^\/+/, "").replace(/\/+$/, "");

      const slow = <T>(value: T): Promise<T> =>
        new Promise((resolve) => setTimeout(() => resolve(value), latency));

      const sha256Of = async (bytes: number[]): Promise<string> => {
        const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
        return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      };

      /**
       * The folder each offered file is found in, as the native side records it when it proposes or
       * is dropped a path: a copy lands under `sources/<folder>/`, and a path never offered lands
       * directly under `sources/`.
       */
      const offeredFolder = new Map<string, string>();
      const rememberOffer = (path: string, relativePath: string) => {
        const at = relativePath.lastIndexOf("/");
        if (at > 0) offeredFolder.set(path, relativePath.slice(0, at));
      };
      const sourceName = (sourcePath: string) => sourcePath.slice(sourcePath.lastIndexOf("/") + 1);
      const failedCopy = (pickedName: string, reason: string) => ({
        pickedName,
        status: "failed",
        relativePath: null,
        sha256: null,
        size: null,
        reason,
      });

      /** Copies each path in order, as `import_sources` does: a repeat of bytes is refused, a taken name is renumbered. */
      const copyIntoFolder = async (
        folderRoot: string,
        target: Folder,
        sourcePaths: string[],
        onCopied?: (done: number) => void,
      ) => {
        const sameBytes = (left: number[], right: number[] | null) =>
          right !== null && left.length === right.length && left.every((byte, at) => byte === right[at]);
        const results: Record<string, unknown>[] = [];
        for (const sourcePath of sourcePaths) {
          const pickedName = sourceName(sourcePath);
          const source = external.get(sourcePath);
          const into = offeredFolder.has(sourcePath) ? `sources/${offeredFolder.get(sourcePath)}` : "sources";
          if (source === undefined) {
            results.push(failedCopy(pickedName, "source-not-found"));
          } else if (input.refuseImportsNamed !== "" && pickedName.startsWith(input.refuseImportsNamed)) {
            results.push(failedCopy(pickedName, "import-destination-unwritable"));
          } else {
            const bytes = typeof source === "string" ? [...new TextEncoder().encode(source)] : source.bytes;
            const prefix = `${into}/`;
            const duplicate = [...Object.keys(target.files), ...Object.keys(target.binaries)].some(
              (path) => path.startsWith(prefix) && sameBytes(bytes, bytesOf(target, path)),
            );
            if (duplicate) {
              results.push({ pickedName, status: "duplicate", relativePath: null, sha256: null, size: bytes.length, reason: null });
            } else {
              const dot = pickedName.lastIndexOf(".");
              const stem = dot > 0 ? pickedName.slice(0, dot) : pickedName;
              const extension = dot > 0 ? pickedName.slice(dot) : "";
              let name = pickedName;
              for (let suffix = 2; exists(target, `${into}/${name}`); suffix += 1) name = `${stem} (${suffix})${extension}`;
              const relativePath = `${into}/${name}`;
              if (typeof source === "string") putText(folderRoot, target, relativePath, source);
              else putBytes(folderRoot, target, relativePath, source.bytes);
              results.push({
                pickedName,
                status: name === pickedName ? "added" : "renamed",
                relativePath,
                sha256: await sha256Of(bytes),
                size: bytes.length,
                reason: null,
              });
            }
          }
          onCopied?.(results.length);
        }
        return results;
      };

      /** What each folder's last import wrote, which `undo_source_import` takes back (`import_undo.rs`). */
      const lastImports = new Map<string, { id: string; copies: { path: string; from: string; sha256: string }[] }>();
      const rememberImport = async (args: Record<string, unknown>, results: Record<string, unknown>[]) => {
        const from = (args.sourcePaths as string[]) ?? [];
        const copies = results.flatMap((row, index) =>
          row.status === "added" || row.status === "renamed" ? [{ path: row.relativePath as string, from: from[index], sha256: row.sha256 as string }] : [],
        );
        if (copies.length > 0) lastImports.set(folderRootOf(args), { id: String(args.importId), copies });
        return slow(results);
      };
      const undoImport = async (args: Record<string, unknown>, target: Folder) => {
        const root = folderRootOf(args);
        const last = lastImports.get(root);
        if (last?.id !== args.importId) throw "import-not-undoable";
        lastImports.delete(root);
        const removed: string[] = [];
        const kept: { relativePath: string; reason: string }[] = [];
        for (const { path, from, sha256 } of last!.copies) {
          const held = bytesOf(target, path);
          const reason = !external.has(from) ? "original-gone" : held === null ? "gone" : (await sha256Of(held)) !== sha256 ? "changed" : null;
          if (reason) {
            kept.push({ relativePath: path, reason });
            continue;
          }
          dropEntry(root, target, path);
          removed.push(path);
        }
        return slow({ removed, kept });
      };

      /** `open_vault_layout` (`fake-layout-command.ts`), held with the paths and slowed as every answer is. */
      const layOut = (args: unknown): Promise<ArrayBuffer> =>
        (window as unknown as FakeLayoutWindow).__fakeLayoutCommand.layOut(args, (ask) =>
          afterHeldReads([input.layoutHold], ask).then(async (answered) => {
            await slow(null);
            return answered;
          }),
        );

      /** The name commands (`fake-name-search-commands.ts`), each held by `<command>`. */
      const nameSearch = (window as unknown as FakeNameSearchWindow).__fakeNameSearch;
      /**
       * The question desk reads its pages and sources from the folder in Rust; here every file of the
       * folder it names goes with the request, as the app would find it on disk.
       */
      const withDeskFiles = (command: string, args: unknown): unknown => {
        if (command !== "open_vault_question_desk") return args;
        const asked = args as { request: Record<string, unknown> };
        const folder = folders.get(folderRootOf(asked.request));
        if (!folder) return args;
        const files: Record<string, { mtimeMs: number; bytes: string }> = {};
        for (const path of [...Object.keys(folder.files), ...Object.keys(folder.binaries)]) {
          const bytes = bytesOf(folder, path);
          if (bytes) files[path] = { mtimeMs: lastModifiedOf(folder, path), bytes: btoa(String.fromCharCode(...bytes)) };
        }
        return { ...asked, files };
      };
      const searchNames = (command: string, args: unknown): Promise<unknown> =>
        nameSearch.invoke(command, withDeskFiles(command, args), (ask) =>
          afterHeldReads([`<${command}>`], ask).then(async (answered) => {
            // The program's answer is a later task already; a timer would wait on a paused page clock.
            if (latency > 0) await slow(null);
            return answered;
          }),
        );

      const status = {
        ok: true,
        initialized: true,
        repoRoot: root,
        branch: "main",
        upstream: "origin/main",
        changedCount: pending.length,
        changes: pending,
        ahead: 0,
        behind: 0,
        stagedOutsideVault: [],
        ...(input.gitStatus ?? {}),
      };
      /** The recorded list of changed files whose repository stands as this `git_status` says. */
      const recordedChanges = () => {
        const { operation, detached } = status as { operation?: string | null; detached?: boolean };
        const state = operation ?? (detached ? "no branch" : status.changedCount > 0 ? "every kind" : "nothing changed");
        return input.gitRecorded.repositoryChanges.find((recorded) => recorded.state === state)!.answer!;
      };

      /**
       * The editor's saves, made by the app's own Rust (`site-data serve`, `serve/vault_edit.rs`):
       * a line carries the note and, for a rename or a kind change, the folder's notes; the answer
       * names what to write, which lands here as the app's writer would land it.
       */
      type EditSaved = { texts: Record<string, string>; removed: string | null; reply: { written: string[]; referrers: { slug: string; failed: boolean }[] } };
      const askEdit = async (request: Record<string, unknown>): Promise<unknown> => {
        const answered = await (window as unknown as { __readSourceText: (line: unknown) => Promise<SourceTextAnswer> }).__readSourceText(request);
        if ("ok" in answered) return answered.ok;
        throw answered.error;
      };
      const notesOf = (folder: Folder) =>
        Object.fromEntries(
          Object.entries(folder.files).filter(([path]) => path.endsWith(".md") && !path.split("/").some((part) => part.startsWith("."))),
        );
      const editNote = (command: string, args: Record<string, unknown>, target: Folder | null): Promise<unknown> => {
        if (command === "vault_edit_new_file" && args.preview === true) {
          return askEdit({ command, node: args.node, uid: crypto.randomUUID() });
        }
        const of = args.of as { seenAt: number } | "preview" | undefined;
        const preview = of === "preview";
        if (command !== "vault_edit_new_file" && command !== "vault_edit_body" && of === undefined) {
          return Promise.reject(new Error("invalid args: missing required key of"));
        }
        const expectedModifiedMs = typeof of === "object" ? of.seenAt : null;
        if (!persist && !preview) return Promise.reject(new Error(`read-only fake: ${command}`));
        if (!target) return Promise.reject(enoent(String(args.rootPath)));
        const folderRoot = folderRootOf(args);
        if (command === "vault_edit_new_file") {
          return askEdit({ command, node: args.node, uid: crypto.randomUUID() }).then(async (made) => {
            const { slug, text } = made as { slug: string; text: string };
            const path = `${slug}.md`;
            if (hasEntry(target, path)) throw new Error(`already-exists: Document already exists: "${slug}"`);
            const refused = refusedWrite(path);
            if (refused) return refused;
            putText(folderRoot, target, path, text);
            await tellOwnSave(folderRoot, [fileChange(target, path)]);
            return made;
          });
        }
        const slug = String(command === "vault_edit_rename" ? args.oldSlug : args.slug);
        const path = `${slug}.md`;
        if (path in target.binaries) return Promise.reject(new Error("stream did not contain valid UTF-8"));
        if (!(path in target.files)) return Promise.reject(new Error(`Local vault: no file for "${slug}"`));
        const note = { text: target.files[path], modifiedMs: lastModifiedOf(target, path), uid: crypto.randomUUID() };
        const line =
          command === "vault_edit_body"
            ? { command, slug, ...note, body: args.body, expectedText: args.expectedText, files: notesOf(target) }
            : command === "vault_edit_rename"
              ? { command, oldSlug: slug, newSlug: args.newSlug, ...note, taken: hasEntry(target, `${String(args.newSlug)}.md`), updates: args.updates ?? [], expectedModifiedMs, moveReferrers: args.moveReferrers === true, files: notesOf(target), preview }
              : { command, slug, ...note, updates: args.updates ?? [], expectedModifiedMs, moveReferrers: args.moveReferrers === true, files: args.moveReferrers === true ? notesOf(target) : {}, relation: args.relation ?? null, heading: args.heading ?? null, preview };
        return askEdit(line).then(async (answered) => {
          const saved = answered as EditSaved;
          const own = command === "vault_edit_rename" ? `${String(args.newSlug)}.md` : path;
          const refused = refusedWrite(own);
          if (refused) return refused;
          const changes: FolderChange[] = [];
          for (const [written, text] of Object.entries(saved.texts)) {
            const writtenPath = `${written}.md`;
            if (writtenPath !== own && refusedWrite(writtenPath)) {
              const referrer = saved.reply.referrers.find((entry) => entry.slug === written);
              if (referrer) referrer.failed = true;
              saved.reply.written = saved.reply.written.filter((entry) => entry !== written);
              continue;
            }
            putText(folderRoot, target, writtenPath, text);
            changes.push(fileChange(target, writtenPath));
          }
          if (saved.removed !== null) {
            dropEntry(folderRoot, target, `${saved.removed}.md`);
            changes.push({ path: `${saved.removed}.md`, kind: "missing" });
          }
          if (changes.length > 0) await tellOwnSave(folderRoot, changes);
          return saved.reply;
        });
      };

      /** One log of a vault, read by the app's own Rust code from the file this page holds. */
      const readLog = async <Log>(command: keyof OperationFakes, vaultPath: string, path: string, whenAbsent: Log): Promise<Log | { refused: Failed<"vault-root-not-granted" | "vault-missing"> }> => {
        if ((input.ungrantedFolders ?? []).includes(vaultPath)) return { refused: { code: "vault-root-not-granted", class: "not-allowed", retry: { kind: "never" } } };
        const vault = servedAt(vaultPath);
        if (!vault) return { refused: { code: "vault-missing", class: "outside", retry: { kind: "ask" } } };
        if (!(path in vault.files)) return whenAbsent;
        const answered = await (window as unknown as { __readSourceText: ReadSourceText }).__readSourceText({ command, content: vault.files[path] });
        return ("ok" in answered ? answered.ok : { refused: answered.error }) as Log;
      };
      const records: OperationFakes = Object.fromEntries((Object.keys(input.recordFiles) as (keyof typeof RECORD_FILES)[])
        .map((command) => [command, ({ vaultPath }: { vaultPath: string }) => readLog(command, vaultPath, input.recordFiles[command], { kind: "absent" })]));
      const operations: OperationFakes = {
        acts_cut_off: () => [],
        last_work: () => ({ kind: "unread", why: "no-history" }),
        ...records,
        vault_analyses: async ({ vaultPath }) => {
          const vault = servedAt(vaultPath);
          if (!vault) return { refused: { code: "vault-missing", class: "outside", retry: { kind: "ask" } } };
          const archive = ".ontology-atlas/analyses/";
          const files = Object.fromEntries(Object.entries(vault.files).flatMap(([path, text]) => (path.startsWith(archive) ? [[path.slice(archive.length), text]] : [])));
          const answered = await (window as unknown as { __readSourceText: ReadSourceText }).__readSourceText({ command: "vault_analyses", files });
          return ("ok" in answered ? answered.ok : { refused: answered.error }) as Analyses;
        },
        vault_open_lines: async ({ vaultPath, locale }) => {
          const vault = servedAt(vaultPath);
          if (!vault) return { refused: { code: "vault-missing", class: "outside", retry: { kind: "ask" } } };
          const notes = Object.entries(vault.files).flatMap(([path, text]) => (path.endsWith(".md") && !/^sources\/|(?:^|\/)\./.test(path) ? [[path.slice(0, -3), text]] : []));
          const answered = await (window as unknown as { __readSourceText: ReadSourceText }).__readSourceText({ command: "open_lines_in_texts", notes, locale });
          return ("ok" in answered ? answered.ok : { refused: answered.error }) as OpenLines;
        },
        vault_removals_told: ({ removals }) => {
          const takes = input.removalTakes ?? {};
          const unionOf = (removed: string[], field: "maps" | "codeFolders") => [...new Set(removed.flatMap((path) => takes[path]?.[field] ?? []))].filter((path) => !removed.includes(path));
          return {
            removals: removals.map((removed) => ({ maps: unionOf(removed, "maps"), codeFolders: unionOf(removed, "codeFolders"), unchecked: false })),
            unlisted: input.unlistedGrants === undefined ? 0 : input.unlistedGrants,
            undoLeft: false,
          };
        },
        vault_sent_log: ({ vaultPath }) => readLog<SentLog>("vault_sent_log", vaultPath, AUDIT, { rows: [], total: 0, newer: 0, damaged: 0 }),
      };

      const answer = (command: string, args: Record<string, unknown>): Promise<unknown> | null => {
        if (Object.hasOwn(operations, command)) {
          const answerOf = (operations as Record<string, (input: unknown) => object | Promise<object>>)[command]!;
          return Promise.resolve(answerOf(args))
            .then((said) => ("refused" in said ? Promise.reject(said.refused) : slow(said)));
        }
        /** The folder a command works in; `null` when it names one that is not served (strict mode). */
        const target: Folder | null =
          folders.get(folderRootOf(args)) ?? (strictRoots && typeof args.rootPath === "string" ? null : (folders.get(root) as Folder));
        const gone = (): Promise<never> => Promise.reject(enoent(String(args.rootPath)));
        if (typeof args.rootPath === "string" && (input.ungrantedFolders ?? []).includes(args.rootPath)) {
          return Promise.reject(new Error("vault-root-not-granted"));
        }
        // A question about the folder held, answered by the app's own Rust code.
        if (openFolder.answers(command) && !ArrayBuffer.isView(args) && "at" in args) {
          const changes = input.gitPathChanges;
          const history = args.history ?? (changes && { documents: changes, cited: changes, uncommitted: uncommittedNotes() });
          return openFolder.invoke(command, { ...args, history }, () => Promise.resolve({})).then(slow);
        }
        if (openFolder.answersUnopened(command)) {
          return openFolder
            .invoke(command, args, async (rootPath) => {
              // A held folder root holds the start screen's own read of a listed folder.
              if (held.has(rootPath)) await heldReads.promise;
              const folder = servedAt(rootPath);
              if (!folder) throw enoent(rootPath);
              return folderFilesOf(folder);
            })
            .then(slow);
        }
        switch (command) {
          case "open_vault_start":
          case "open_vault_resync":
          case "open_vault_check":
            return openFolder.invoke(
              command,
              args,
              async (rootPath) => {
                const folder = servedAt(rootPath);
                if (!folder) throw enoent(rootPath);
                const files = folderFilesOf(folder);
                opened = { root: rootPath, paths: new Set(Object.keys(files)) };
                return slow(files);
              },
              // A held path is read last: the open shows the rest read and arrives once it is released.
              (paths) => (paths.some((path) => held.has(path)) ? heldReads.promise : null),
            );
          // The fake sends a folder's row parts at once, so a taken part paces nothing.
          case "open_vault_part_taken":
            return Promise.resolve(null);
          case "git_probe":
            return slow({ installed: true, version: "git version 2.49.0", path: "/usr/bin/git" });
          case "git_status":
            return slow(status);
          case "git_incoming":
            return slow({
              ...input.gitRecorded.incoming,
              ...(status.behind ? {} : { commits: [], shared: [] }),
              upstream: status.upstream,
              lastCheck: status.upstream ? Date.now() - 12 * 60_000 : null,
              total: status.behind,
              inFolder: status.behind,
            });
          case "git_changed_file_count":
            return slow(recordedChanges().total);
          case "git_repository_changes":
            return slow(recordedChanges());
          case "git_history": {
            const path = typeof args.path === "string" ? args.path : null;
            if (!path || !input.scopeHistoryByPath) return slow(commits);
            return slow(
              commits.filter((commit) =>
                ((commit as { files?: { path: string }[] }).files ?? []).some((file) => file.path === path),
              ),
            );
          }
          case "git_diff":
            return slow({ count: status.changedCount, files: status.changes, diff, truncated: false, ...input.gitDiffSummary });
          case "git_document_diff":
            return slow({
              path: args.relativePath,
              diff: input.documentDiffs?.[String(args.relativePath)] ?? diff,
              untracked: false,
              tooLarge: false,
            });
          case "git_commit_diff":
            return slow({ diff, tooLarge: false });
          // A browser has no Git to ask, as a folder outside a repository answers.
          case "summary_freshness":
            return slow({ checked: false, verdicts: [], unavailable: [], cutShort: [] });
          case "pick_vault_directory": {
            // The last answer stays until a test sets another, so a second press opens the same folder.
            const picked = vaultPicks.length > 1 ? (vaultPicks.shift() as string | null) : (vaultPicks[0] ?? null);
            overlay.vaultPicks = [...vaultPicks];
            save();
            return slow(picked);
          }
          // The person takes the name the save panel offers; `savedTextFiles` reads what was saved.
          case "save_text_file":
            savedTextFiles.push({ fileName: args.fileName as string, text: args.text as string });
            return slow(args.fileName);
          case "pick_source_directory":
            return sourceFolder === undefined ? null : slow(sourceFolder);
          case "pick_source_files":
            return sourceFiles === undefined ? null : slow(sourceFiles);
          case "import_source_files": {
            if (!target) return gone();
            return copyIntoFolder(folderRootOf(args), target, (args.sourcePaths as string[]) ?? []).then((results) => rememberImport(args, results));
          }
          case "import_offered_sources": {
            if (!target) return gone();
            const paths = (args.sourcePaths as string[]) ?? [];
            const progress = args.progress as { onmessage?: (message: { done: number; total: number }) => void } | undefined;
            return copyIntoFolder(folderRootOf(args), target, paths, (done) =>
              progress?.onmessage?.({ done, total: paths.length }),
            ).then((results) => rememberImport(args, results));
          }
          case "undo_source_import":
            return target ? undoImport(args, target) : gone();
          case "arm_source_drop":
            return Promise.resolve(null);
          case "pick_note_vault":
            return slow(noteVault.pick);
          case "scan_note_vault": {
            const { pick, scan } = noteVault;
            if (!pick || !scan || args.vaultKey !== pick.vaultKey) return Promise.reject("note-vault-not-offered");
            const progress = args.progress as { onmessage?: (message: { files: number }) => void } | undefined;
            for (const files of noteVault.progress) progress?.onmessage?.({ files });
            for (const row of scan.rows) {
              for (const file of row.files) {
                rememberOffer(file.path, file.relativePath);
                if (file.path in noteVault.bodies) external.set(file.path, noteVault.bodies[file.path]);
              }
            }
            if (noteVault.holdScan) {
              return new Promise((_resolve, reject) => heldNoteVaultScans.set(String(args.scanId), reject));
            }
            return slow(scan);
          }
          case "stop_note_vault_scan": {
            const stop = heldNoteVaultScans.get(String(args.scanId));
            heldNoteVaultScans.delete(String(args.scanId));
            stop?.("note-vault-scan-stopped");
            return slow(stop !== undefined);
          }
          case "vault_path_exists": {
            if (!target) return gone();
            const path = relative(args.relativePath);
            if (args.kind === "directory") return slow(isDirectory(target, path));
            return slow(hasEntry(target, path));
          }
          case "list_vault_directory": {
            if (!target) return gone();
            const directory = relative(args.relativePath);
            // A folder that is gone cannot be listed; a writable fake answers as the disk does.
            if (persist && !isDirectory(target, directory)) return Promise.reject(enoent(directory));
            const prefix = directory ? `${directory}/` : "";
            const entries = new Map<string, "file" | "directory">();
            for (const file of [...Object.keys(target.files), ...Object.keys(target.binaries), ...target.dirs]) {
              if (!file.startsWith(prefix)) continue;
              const rest = file.slice(prefix.length);
              if (!rest) continue;
              const [name, child] = rest.split("/");
              const isDirectoryEntry = child !== undefined || target.dirs.has(file);
              entries.set(name, isDirectoryEntry ? "directory" : "file");
            }
            return slow([...entries].map(([name, kind]) => ({ name, kind })));
          }
          case "read_vault_text_file": {
            if (!target) return gone();
            const path = relative(args.relativePath);
            if (path in target.binaries) {
              const decoded = decodeText(target.binaries[path]);
              if (decoded === null) return Promise.reject(new Error("stream did not contain valid UTF-8"));
              return afterHeldReads([path], () => slow({ text: decoded, lastModified: lastModifiedOf(target, path) }));
            }
            if (!(path in target.files)) return Promise.reject(enoent(path));
            return afterHeldReads([path], () => slow({ text: target.files[path], lastModified: lastModifiedOf(target, path) }));
          }
          case "read_vault_binary_file": {
            if (!target) return gone();
            const path = relative(args.relativePath);
            const body = bytesOf(target, path);
            if (body === null) return Promise.reject(enoent(path));
            const stamped = new Uint8Array(8 + body.length);
            new DataView(stamped.buffer).setBigUint64(0, BigInt(lastModifiedOf(target, path)), true);
            stamped.set(body, 8);
            return slow(stamped.buffer);
          }
          case "read_source_units":
          case "read_source_passage": {
            if (!target) return gone();
            const path = relative(args.relativePath);
            return afterHeldReads([path], async () => {
              // A command fails with a string, not an Error, as the native bridge delivers it.
              if (!hasEntry(target, path)) return Promise.reject("No such file or directory (os error 2)");
              const answered = await (window as unknown as { __readSourceText: ReadSourceText }).__readSourceText({
                command,
                relativePath: String(args.relativePath),
                anchor: args.anchor as string | undefined,
                mtimeMs: lastModifiedOf(target, path),
                content: path in target.files ? target.files[path] : target.binaries[path],
              });
              return "ok" in answered ? slow(answered.ok) : Promise.reject(answered.error);
            });
          }
          case "search_source_units": {
            if (!target) return gone();
            return (window as unknown as FakeSourceSearchWindow).__fakeSourceSearch.search(args, (asked) => {
              const path = relative(asked);
              return afterHeldReads([path], async () => {
                if (!hasEntry(target, path)) return Promise.reject("No such file or directory (os error 2)");
                return slow({ mtimeMs: lastModifiedOf(target, path), content: path in target.files ? target.files[path] : target.binaries[path] });
              });
            });
          }
          case "close_source_search":
            (window as unknown as FakeSourceSearchWindow).__fakeSourceSearch.close(args);
            return slow(null);
          case "open_vault_layout":
            return layOut(args);
          case "widest_mapped_share":
            return (window as unknown as { __readSourceText: ReadSourceText })
              .__readSourceText({ command, lines: args.lines })
              .then((answered) => ("ok" in answered ? slow(answered.ok) : Promise.reject(answered.error)));
          case "read_map_analysis_record": {
            if (!target) return gone();
            // The one fixed file Rust reads (`map_analysis_record::RECORD_FILE`); the page names no path.
            const path = ".ontology-atlas/map-analysis.jsonl";
            return afterHeldReads([path], async () => {
              if (!hasEntry(target, path)) return slow({ kind: "absent" });
              const answered = await (window as unknown as { __readSourceText: ReadSourceText }).__readSourceText({
                command,
                relativePath: path,
                mtimeMs: lastModifiedOf(target, path),
                content: path in target.files ? target.files[path] : target.binaries[path],
              });
              return "ok" in answered ? slow(answered.ok) : Promise.reject(answered.error);
            });
          }
          case "write_library_collections": {
            const key = ".ontology-atlas/library-collections.json";
            const current = files[key] ?? null;
            if (current !== (args.expectedContent ?? null)) return slow(false);
            files[key] = String(args.content);
            return slow(true);
          }
          case "hash_vault_files": {
            if (!target) return gone();
            return Promise.all(
              ((args.relativePaths as string[]) ?? []).map(async (relativePath) => {
                const bytes = bytesOf(target, relative(relativePath));
                return { relativePath, sha256: bytes === null ? null : await sha256Of(bytes) };
              }),
            ).then(slow);
          }
          case "wiki_judge_page_write": {
            // The page, sources and concepts are read from the served folder by the app's own Rust.
            const asked = args.request as Record<string, unknown>;
            const folder = folders.get(folderRootOf(asked));
            if (!folder || (input.ungrantedFolders ?? []).includes(String(asked.rootPath))) return Promise.reject("vault-root-not-granted");
            const paths = [...Object.keys(folder.files), ...Object.keys(folder.binaries)];
            const isSource = (path: string) => path.startsWith("sources/");
            const files = Object.fromEntries(Object.entries(folder.files).filter(([path]) => path.endsWith(".md") && !isSource(path)));
            return (window as unknown as { __readSourceText: ReadSourceText })
              .__readSourceText({ command, request: asked, files, sources: paths.filter(isSource) })
              .then((answered) => ("ok" in answered ? slow(answered.ok) : Promise.reject(answered.error)));
          }
          case "plugin:event|listen": {
            const id = Number(args.handler);
            const name = String(args.event);
            if (!listeners.has(name)) listeners.set(name, new Set());
            listeners.get(name)?.add(id);
            return Promise.resolve(id);
          }
          case "plugin:event|unlisten":
            for (const handlers of listeners.values()) handlers.delete(Number(args.eventId));
            callbacks.delete(Number(args.eventId));
            return Promise.resolve(null);
          case "acp_detect_runtimes":
            return slow(input.runtimeResponses ? (args.probeLogin ? input.runtimeResponses.probed : input.runtimeResponses.fast) : []);
          case "discover_mcp_connectors":
            return slow({ servers: [], problems: [] });
          case "discover_source_candidates": {
            // Only the open folder is walked, as with no project folder connected.
            const imported = new Set(Object.keys(files).filter((path) => path.startsWith("sources/")).map((path) => path.split("/").at(-1)));
            const candidates = input.sourceCandidates
              .filter((file) => !imported.has(file.name))
              .map((file) => ({ ...file, rootPath: String(args.vaultPath), rootLabel: String(args.label), mtime: 1_700_000_000_000 }));
            for (const candidate of candidates) rememberOffer(`${candidate.rootPath}/${candidate.relativePath}`, candidate.relativePath);
            return slow({ candidates, truncated: false, unreadableRoots: [], walkedRoots: [] });
          }
          case "mcp_bundled_server":
            return slow({ path: `${root}/ontology-atlas-mcp`, available: true, reason: null });
          case "secret_status":
            if (!input.models) return slow({ provider: args.provider, stored: false, last4: null });
            return slow(keyStatus(String(args.provider)));
          case "secret_set": {
            if (!input.models) return null;
            keys[String(args.provider)] = String(args.secret).trim().slice(-4);
            return slow(keyStatus(String(args.provider)));
          }
          case "secret_clear": {
            if (!input.models) return null;
            delete keys[String(args.provider)];
            return slow(keyStatus(String(args.provider)));
          }
          case "secret_verify": {
            if (!input.models) return null;
            const provider = String(args.provider);
            if (provider === "local") {
              const baseUrl = String(args.baseUrl ?? "").replace(/\/+$/, "");
              const host = baseUrl.split("://")[1]?.split("/")[0] ?? baseUrl;
              const runner = input.models.runners?.[baseUrl];
              const base = { provider, denied: false, durationMs: 9, loggedAt: new Date().toISOString() };
              let result: Record<string, unknown>;
              if (!runner || runner.answer === "unreachable") {
                result = { ...base, ok: false, httpStatus: null, message: "curl exit 7: connection refused", body: null };
              } else if (runner.answer === "not-compatible") {
                result = { ...base, ok: false, httpStatus: 404, message: null, body: null };
              } else {
                result = {
                  ...base,
                  ok: true,
                  httpStatus: 200,
                  message: null,
                  body: JSON.stringify({ data: (runner.models ?? []).map((id) => ({ id })) }),
                };
              }
              recordTransfer({
                provider,
                host,
                model: null,
                purpose: "verify",
                question: null,
                scope: { nodes: [], promptChars: 0, vaultChars: 0 },
                payloadSha256: "0".repeat(64),
                outcome: result.ok ? "ok" : "error",
                httpStatus: result.httpStatus,
                responseChars: 0,
                durationMs: 9,
              });
              return slow(result);
            }
            const ok = provider in keys;
            recordTransfer({
              provider,
              host: `api.${provider}.com`,
              model: null,
              purpose: "verify",
              question: null,
              scope: { nodes: [], promptChars: 0, vaultChars: 0 },
              payloadSha256: "0".repeat(64),
              outcome: ok ? "ok" : "denied",
              httpStatus: ok ? 200 : 401,
              responseChars: 0,
              durationMs: 9,
            });
            return slow({ provider, ok, denied: !ok, httpStatus: ok ? 200 : 401, message: null, durationMs: 9, loggedAt: new Date().toISOString(), body: null });
          }
          case "jev_secret_status":
            if (!input.models) return null;
            return slow({ stored: jevKey !== null, last4: jevKey });
          case "jev_secret_set":
            if (!input.models) return null;
            jevKey = String(args.secret).trim().slice(-4);
            return slow({ stored: true, last4: jevKey });
          case "jev_secret_clear":
            if (!input.models) return null;
            jevKey = null;
            return slow({ stored: false, last4: null });
          case "jev_judge": {
            if (!input.models) return null;
            const payload = String(args.payload);
            sentJevPayloads.push(payload);
            const parsed = JSON.parse(payload) as { state: { claim: string; evidence: string } };
            recordTransfer({
              provider: "jev",
              host: "api.typesafe.ai",
              model: "jev-latest",
              purpose: "judgment",
              question: null,
              scope: { nodes: [], promptChars: [...parsed.state.claim].length + [...parsed.state.evidence].length, vaultChars: 0 },
              payloadSha256: "0".repeat(64),
              outcome: "ok",
              httpStatus: 200,
              responseChars: 180,
              durationMs: 420,
            });
            return slow({
              choice: "contradicted",
              confidence: 0.91,
              probabilities: { supported: 0.04, contradicted: 0.91, insufficient: 0.05 },
              responseModel: "jev-1.13.0",
              loggedAt: new Date().toISOString(),
            });
          }
          case "start_vault_watch":
            return Promise.resolve(typeof args.rootPath === "string" ? args.rootPath : null);
          case "ensure_vault_directory": {
            if (persist && target) addDirectory(folderRootOf(args), target, relative(args.relativePath));
            return persist && !target ? gone() : Promise.resolve(null);
          }
          case "ensure_default_vault_parent_dir":
            return input.defaultVaultParent ? slow(input.defaultVaultParent) : null;
          case "write_vault_text_file": {
            if (!persist) return null;
            if (!target) return gone();
            const path = relative(args.relativePath);
            const refused = refusedWrite(path) ?? conflictWith(target, path, args.over);
            if (refused) return refused;
            putText(folderRootOf(args), target, path, String(args.content ?? ""));
            echoAppWrite(folderRootOf(args), [fileChange(target, path)]);
            return slow(null);
          }
          case "create_vault_text_file": {
            if (!persist) return null;
            if (!target) return gone();
            const path = relative(args.relativePath);
            const refused = refusedWrite(path);
            if (refused) return refused;
            if (hasEntry(target, path)) return slow(false);
            putText(folderRootOf(args), target, path, String(args.content ?? ""));
            echoAppWrite(folderRootOf(args), [fileChange(target, path)]);
            return slow(true);
          }
          case "remove_vault_entry": {
            if (!persist) return null;
            if (!target) return gone();
            const path = relative(args.relativePath);
            if (path === "") return Promise.reject(new Error("refusing to remove the selected vault root"));
            if (isDirectory(target, path)) return Promise.reject("a folder is not removed, only a file");
            if (!hasEntry(target, path)) return Promise.reject(enoent(path));
            const changed = conflictWith(target, path, args.over);
            if (changed) return changed;
            dropEntry(folderRootOf(args), target, path);
            echoAppWrite(folderRootOf(args), [{ path, kind: "missing" }]);
            return slow(null);
          }
          case "vault_edit_frontmatter":
          case "vault_edit_body":
          case "vault_edit_rename":
          case "vault_edit_new_file":
            return editNote(command, args, target);
          // No screen waits on the background index pass, and this folder keeps no index.
          case "vault_index_sync":
            return slow(null);
          case "last_place_read":
            if (!target) return gone();
            return slow(lastPlaces[String(args.rootPath)] ?? null);
          case "last_place_write": {
            if (!target) return gone();
            const rootPath = String(args.rootPath);
            const record = { ...(args.record as Record<string, unknown>), savedAt: Date.now() };
            lastPlaces[rootPath] = record;
            lastPlaceWrites.push({ at: performance.now(), rootPath, record });
            try {
              window.sessionStorage.setItem(LAST_PLACES_KEY, JSON.stringify(lastPlaces));
            } catch {
              /* private mode */
            }
            return slow(null);
          }
          // No Claude Code session is seen: Git's bar then says nothing about an agent.
          case "git_agents_here":
          // No task was started here.
          case "agent_sign_in": {
            // What a program says of its account is what the list that asks it says.
            const state = (input.runtimeResponses?.probed as { id: string; state: string }[] | undefined)?.find(({ id }) => id === `${String(args.tool)}-acp`)?.state;
            return slow(state === undefined ? { is: "noProgram" } : { is: "program", path: null, version: null, signIn: { is: state === "ready" ? "signedIn" : "signedOut", address: null }, before: null, sameAs: null });
          }
          // No agent went on without Atlas.
          case "task_while_closed":
            return slow({ whileClosed: null });
          case "started_work_list":
          case "started_work_lost":
            return Promise.resolve({ is: "done", value: [] });
          case "work_status_set_agent_sessions_read":
          case "work_status_set_session_names":
          case "work_status_set_steps_read":
            return slow(null);
          case "quit_words_held":
            if (args.held !== toldHeld) quitMessages.push(args.held);
            toldHeld = args.held === true;
            return slow(null);
          case "quit_question_answered":
            quitMessages.push(args.answer);
            return slow(null);
          default:
            return null;
        }
      };

      (window as unknown as { isTauri?: boolean }).isTauri = true;
      (
        window as unknown as {
          __TAURI_INTERNALS__: {
            transformCallback(callback: (event: { event: string; payload: unknown }) => void): number;
            unregisterCallback(id: number): void;
            invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__ = {
        transformCallback(callback) {
          const id = nextCallback++;
          callbacks.set(id, callback);
          return id;
        },
        unregisterCallback: (id) => void callbacks.delete(id),
        invoke(command, args = {}) {
          /** The view a map request asks for (`fake-layout-command.ts`): 4 Flat, 5 Hex, 6 the model both are drawn from. */
          const view = command === "open_vault_layout" && ArrayBuffer.isView(args) ? new Uint8Array(args.buffer, args.byteOffset, 1)[0] : undefined;
          /** Which question of a command that takes several (`open_vault_validation`'s `counts`). */
          const { question, ask } = args as { question?: { ask?: string; list?: string }; ask?: { type?: string } };
          calls.push({ command, at: Math.round(performance.now()), view, asks: question?.ask ?? question?.list ?? ask?.type, args: { relativePath: (args as { relativePath?: unknown }).relativePath as string | undefined, probeLogin: (args as { probeLogin?: boolean }).probeLogin } });
          const handle = () => {
            const handled = nameSearch.answers(command) ? searchNames(command, args) : answer(command, args);
            // An unknown command must reject rather than hang: a pending promise would be
            // indistinguishable from a slow machine and would make every measurement below a lie.
            return handled ?? Promise.reject(new Error(`unstubbed native command: ${command}`));
          };
          const answered = synthServed ? synthServed.then(handle) : handle();
          // Rust drops a command's channel when the command ends and the page then forgets its handler, so
          // nothing the handler closes over outlives it. The fake sends to the channel itself, never here.
          const channels = ArrayBuffer.isView(args) ? [] : Object.values(args).filter(isChannel);
          if (channels.length > 0) {
            const forget = () => channels.forEach(({ id }) => callbacks.delete(id));
            void answered.then(forget, forget);
          }
          return answered;
        },
      };
      (
        window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener(): void } }
      ).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    },
    {
      root: DESKTOP_VAULT_ROOT,
      recordFiles: RECORD_FILES,
      latency: options.latency ?? 0,
      files: served,
      commits: [...(options.commits ?? COMMITS)],
      pending: PENDING,
      diff: options.diff ?? DIFF,
      documentDiffs: options.documentDiffs,
      scopeHistoryByPath: options.scopeHistoryByPath,
      gitStatus: options.gitStatus,
      gitRecorded: GIT_RECORDED,
      gitDiffSummary: options.gitDiffSummary ?? PENDING_SUMMARY,
      runtimeResponses,
      gitPathChanges: options.gitPathChanges,
      models: options.models,
      writable: options.writable,
      folders: options.folders,
      removalTakes: options.removalTakes,
      unlistedGrants: options.unlistedGrants,
      ungrantedFolders: options.ungrantedFolders ? [...options.ungrantedFolders] : undefined,
      vaultPick: options.vaultPick === undefined ? DESKTOP_VAULT_ROOT : options.vaultPick,
      externalFiles,
      binaryFiles: options.binaryFiles,
      sourcePick: options.sourcePick,
      defaultVaultParent: options.defaultVaultParent,
      holdReadsUntilReleased: options.holdReadsUntilReleased ? [...options.holdReadsUntilReleased] : undefined,
      sourceCandidates: proposed.map(({ relativePath, name, extension, size }) => ({ relativePath, name, extension, size })),
      refuseImportsNamed: options.refuseImportsNamed ?? "",
      lastPlaces: options.lastPlaces,
      layoutHold: FLAT_LAYOUTS,
    },
  );
  await fakeOperations(page, {
    panel_talks: () => ({ talks: [], unreadable: 0 }),
    agent_work_year: answerWorkYear,
    agent_work_year_so_far: () => null,
    // The folder is in no repository, so the Wiki opens on its pages and sources.
    wiki_recent: () => ({ kind: "unread", why: "no-repository" }),
    project_start: () => ({ kind: "unread", why: "not-supported-here" }),
  });
  await answerWithoutMacHand(page);
  await answerWithoutAutoPull(page);
  await pickedFolderOpens(page);
  await serveProjectSource(page, options.goneCodeFolders);
}

interface ProposedDocument {
  relativePath: string;
  name: string;
  extension: string;
  size: number;
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** The documents the native walk would propose from a folder: its own name, depth and size rules. */
function documentsTheWalkProposes(files: Record<string, string>): ProposedDocument[] {
  return Object.entries(files).flatMap(([filePath, text]) => {
    const parts = filePath.split("/");
    const name = parts[parts.length - 1]!;
    const size = byteLength(text);
    const walked = parts.slice(0, -1).every((_, at) => discoveryAcceptsDirectory(parts.slice(0, at + 1).join("/")));
    if (!walked || discoveryVaultOwns(filePath) || !discoveryOffersNote(filePath, text) || !discoveryAcceptsFile(name) || size < DISCOVERY_MIN_FILE_BYTES) return [];
    return [{ relativePath: filePath, name, extension: discoveryExtension(name), size }];
  });
}

/** Where a window drop's files sit: outside every served folder, so the copy reads them from there. */
const DROP_ROOT = "/Users/probe/Desktop";

/** Every `last_place_write` the page sent since this document loaded, oldest first. */
export async function lastPlaceWrites(page: Page): Promise<{ at: number; rootPath: string; record: LastPlaceRecordShape }[]> {
  return page.evaluate(() => (window as unknown as { __lastPlaceWrites?: [] }).__lastPlaceWrites ?? []);
}

/** A `last-places.json` record as the page writes it (`src/shared/lib/navigation/last-place.ts`). */
export interface LastPlaceRecordShape {
  v: number;
  place: Record<string, string>;
  cameras: {
    flat?: { x: number; y: number; scale: number };
    hex?: { bx: number; by: number; zoom: number };
    neural?: { x: number; y: number; scale: number; yaw: number; pitch: number };
  };
}

/**
 * Reports files, and optionally one folder, dropped on the window as the native side does: the pointer
 * over the window, the walk, then the offer (what would be copied, and what the walk skipped by reason).
 * A file dropped by itself is always offered; a folder is walked with the name rules of discovery.
 * The offered files are placed outside the folder; the copy keeps each under the folders it was found in.
 */
export async function dropOnApp(
  page: Page,
  { files = [], folder }: { files?: { name: string; body: string }[]; folder?: { name: string; files: Record<string, string> } },
): Promise<void> {
  const offered: { path: string; relativePath: string; size: number; body: string }[] = files.map((file) => ({
    path: `${DROP_ROOT}/${file.name}`,
    relativePath: file.name,
    size: byteLength(file.body),
    body: file.body,
  }));
  const skipped: { relativePath: string; reason: DiscoverySkipReason }[] = [];
  for (const [filePath, body] of Object.entries(folder?.files ?? {})) {
    const relativePath = `${folder!.name}/${filePath}`;
    const reason = discoverySkipReason(filePath.slice(filePath.lastIndexOf("/") + 1));
    if (reason) skipped.push({ relativePath, reason });
    else offered.push({ path: `${DROP_ROOT}/${relativePath}`, relativePath, size: byteLength(body), body });
  }
  const skippedCounts = { secretName: 0, licence: 0, notDocument: 0, agentInstructions: 0, unread: 0 };
  for (const entry of skipped) skippedCounts[entry.reason] += 1;
  const offer = {
    files: offered.map(({ path: offeredPath, relativePath, size }) => ({ path: offeredPath, relativePath, size })),
    skipped,
    skippedCounts,
    totalBytes: offered.reduce((sum, file) => sum + file.size, 0),
    truncated: false,
    holdsOpenFolder: [],
  };
  for (const file of offered) await addExternalFile(page, file.path, file.body);
  await page.evaluate((files) => (window as unknown as DesktopFakeWindow).__desktopFake.offer(files), offer.files);
  await emitNativeEvent(page, "source-drop", { phase: "over" });
  await emitNativeEvent(page, "source-drop", { phase: "reading" });
  await emitNativeEvent(page, "source-drop", { phase: "offered", offer });
}

/** What the note-vault panel and its walk answer; see the header. `bodies` are by absolute path. */
export interface NoteVaultOffer {
  pick: NoteVaultPick | null;
  scan?: NoteVaultScan | null;
  bodies?: Record<string, string>;
  holdScan?: boolean;
  /** Running file counts the walk streams before it answers. */
  progress?: number[];
}

export async function offerNoteVault(page: Page, offer: NoteVaultOffer): Promise<void> {
  const next = { pick: offer.pick, scan: offer.scan ?? null, bodies: offer.bodies ?? {}, holdScan: offer.holdScan ?? false, progress: offer.progress ?? [] };
  await page.evaluate((value) => (window as unknown as DesktopFakeWindow).__desktopFake.noteVault(value), next);
}

/** A folder holding note-vault settings dropped on the window: Rust offers the vault, not its files. */
export async function dropNoteVaultOnApp(page: Page, vault: NoteVaultPick): Promise<void> {
  await emitNativeEvent(page, "source-drop", { phase: "over" });
  await emitNativeEvent(page, "source-drop", { phase: "noteVault", vault });
}

/**
 * Delivers a native event (`source-drop`, `vault-changed`) to the handlers the app registered with
 * `listen`, as the native side emits it. An event nobody listens to is dropped, as it is natively.
 */
export async function emitNativeEvent(page: Page, event: string, payload: unknown): Promise<void> {
  await page.evaluate(
    ({ name, body }) => (window as unknown as DesktopFakeWindow).__desktopFake.emit(name, body),
    { name: event, body: payload },
  );
}

/**
 * Opens the installed-app entry point and mounts the fixture vault through the native picker,
 * leaving the rail on screen with a settled workbench.
 */
export async function mountDesktopVault(page: Page, locale: string = "en"): Promise<void> {
  await page.goto(`/${locale}/?guides=off`);
  // The press waits until the door is actionable; a quiet network is no condition of the door's.
  await page.getByTestId("first-run-open").click();
  await page.getByTestId("app-nav-rail").waitFor({ timeout: 60_000 });
}

/**
 * Holds every read of these vault-relative paths until `releaseDesktopReads`, so a folder arrives
 * in parts. It replaces an earlier hold, so a spec that opens several folders arms each in turn.
 */
export async function holdDesktopReads(page: Page, paths: readonly string[]): Promise<void> {
  await page.evaluate((held) => (window as unknown as { __holdReads: (paths: string[]) => void }).__holdReads(held), [...paths]);
}

/** Lets every held read answer, and every read after it. */
export async function releaseDesktopReads(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __releaseHeldReads: () => void }).__releaseHeldReads());
}

/** The Storefront folder: the shared fixture vault every install serves unless `replaceFixture` is set. */
export function storefrontFiles(): Record<string, string> {
  return { ...FIXTURE_VAULT };
}

/** The bundled Online Store (`samples/storefront`) as a folder, for specs that measured that sample. */
export function storefrontSampleFiles(): Record<string, string> {
  const sample = path.resolve(import.meta.dirname, "../../samples/storefront");
  const files: Record<string, string> = {};
  for (const entry of readdirSync(sample, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const absolute = path.join(entry.parentPath, entry.name);
    files[path.relative(sample, absolute).split(path.sep).join("/")] = readFileSync(absolute, "utf8");
  }
  return files;
}

/** The product's own vault (`docs/ontology`) as a folder, for specs that measured the Atlas sample. */
export function atlasSampleFiles(): Record<string, string> {
  return dogfoodVaultFiles();
}

interface DesktopFakeWindow {
  __desktopFake: {
    roots(): string[];
    read(root: string, path: string): string | null;
    readBytes(root: string, path: string): number[] | null;
    write(root: string, path: string, value: string | { bytes: number[] }): void;
    remove(root: string, path: string): void;
    rename(root: string, from: string, to: string): void;
    list(root: string): string[] | null;
    pickVault(picks: (string | null)[]): void;
    pickSourceFolder(path: string | null): void;
    pickSourceFiles(paths: string[]): void;
    addExternal(path: string, value: string | { bytes: number[] }): void;
    failWrites(patterns: string[]): void;
    offer(files: { path: string; relativePath: string }[]): void;
    emit(event: string, payload: unknown): void;
    noteVault(next: Required<NoteVaultOffer> & { scan: NoteVaultScan | null }): void;
  };
}

type FileBody = string | { bytes: number[] };

const bodyOf = (content: string | Uint8Array): FileBody => (typeof content === "string" ? content : { bytes: [...content] });

/** What the next presses of the folder picker answer, in order; the last one repeats. `null` cancels. */
export async function chooseDesktopFolder(page: Page, ...picks: (string | null)[]): Promise<void> {
  await page.evaluate((answers) => (window as unknown as DesktopFakeWindow).__desktopFake.pickVault(answers), picks);
}

/** What `pick_source_directory` (the connected code folder dialog) answers; `null` cancels. */
export async function chooseSourceFolder(page: Page, path: string | null): Promise<void> {
  await page.evaluate((answer) => (window as unknown as DesktopFakeWindow).__desktopFake.pickSourceFolder(answer), path);
}

/** What `pick_source_files` (the add-documents dialog) answers: absolute paths, as `externalFiles` names them. */
export async function chooseSourceFiles(page: Page, paths: string[]): Promise<void> {
  await page.evaluate((answer) => (window as unknown as DesktopFakeWindow).__desktopFake.pickSourceFiles(answer), paths);
}

/** A file that lives outside every served folder, for `chooseSourceFiles` to offer. */
export async function addExternalFile(page: Page, path: string, content: string | Uint8Array): Promise<void> {
  await page.evaluate(
    ({ at, body }) => (window as unknown as DesktopFakeWindow).__desktopFake.addExternal(at, body),
    { at: path, body: bodyOf(content) },
  );
}

/** Creates or replaces one file as an outside editor would; text, or raw bytes for a binary file. */
export async function writeDesktopFile(
  page: Page,
  path: string,
  content: string | Uint8Array,
  root: string = DESKTOP_VAULT_ROOT,
): Promise<void> {
  await page.evaluate(
    ({ folder, at, body }) => (window as unknown as DesktopFakeWindow).__desktopFake.write(folder, at, body),
    { folder: root, at: path, body: bodyOf(content) },
  );
}

/** The text of one file in a served folder, or `null` when it is absent or is not UTF-8. */
export async function readDesktopFile(page: Page, path: string, root: string = DESKTOP_VAULT_ROOT): Promise<string | null> {
  return page.evaluate(
    ({ folder, at }) => (window as unknown as DesktopFakeWindow).__desktopFake.read(folder, at),
    { folder: root, at: path },
  );
}

/** The bytes of one file in a served folder, or `null` when it is absent. */
export async function readDesktopBytes(page: Page, path: string, root: string = DESKTOP_VAULT_ROOT): Promise<number[] | null> {
  return page.evaluate(
    ({ folder, at }) => (window as unknown as DesktopFakeWindow).__desktopFake.readBytes(folder, at),
    { folder: root, at: path },
  );
}

/** Removes a file, or a folder with everything under it. */
export async function removeDesktopFile(page: Page, path: string, root: string = DESKTOP_VAULT_ROOT): Promise<void> {
  await page.evaluate(
    ({ folder, at }) => (window as unknown as DesktopFakeWindow).__desktopFake.remove(folder, at),
    { folder: root, at: path },
  );
}

/** Moves one file to a new path; fails when the source is absent or the target exists. */
export async function renameDesktopFile(page: Page, from: string, to: string, root: string = DESKTOP_VAULT_ROOT): Promise<void> {
  await page.evaluate(
    ({ folder, source, target }) => (window as unknown as DesktopFakeWindow).__desktopFake.rename(folder, source, target),
    { folder: root, source: from, target: to },
  );
}

/** Every file path of a served folder, sorted; `null` when the folder is not served. */
export async function listDesktopFiles(page: Page, root: string = DESKTOP_VAULT_ROOT): Promise<string[] | null> {
  return page.evaluate((folder) => (window as unknown as DesktopFakeWindow).__desktopFake.list(folder), root);
}

/** Makes every write and create whose vault-relative path matches one of `patterns` fail; none lifts it. */
export async function refuseDesktopWrites(page: Page, patterns: readonly RegExp[]): Promise<void> {
  await page.evaluate(
    (sources) => (window as unknown as DesktopFakeWindow).__desktopFake.failWrites(sources),
    patterns.map((pattern) => pattern.source),
  );
}

/**
 * Makes every later layout of `open_vault_layout` fail with `code`, as the app's command fails, until
 * a call with `null`; numbering, holds and latency stay as they are.
 */
export async function refuseDesktopLayouts(page: Page, code: LayoutRefusalCode | null): Promise<void> {
  await page.evaluate((refusal) => (window as unknown as FakeLayoutWindow).__fakeLayoutCommand.refuse(refusal), code);
}

/**
 * Makes every later name search (`NAME_SEARCHES`) fail with `code`, as the app's commands fail,
 * until a call with `null`; numbering, holds and latency stay as they are.
 */
export async function refuseDesktopSearches(page: Page, code: OpenVaultError | null): Promise<void> {
  await page.evaluate((refusal) => (window as unknown as FakeNameSearchWindow).__fakeNameSearch.refuse(refusal), code);
}

/** One folder the app has opened before, as its recent list records it. */
export interface KnownDesktopFolder {
  /** The absolute path; the app probes it with `vault_path_exists`, so serve it or it reads as gone. */
  path: string;
  /** Hours since the folder was last opened; default 0. */
  hoursAgo?: number;
  /** Document and concept counts the row shows; omit for a folder never counted. */
  counts?: { documents: number; concepts: number; organizationDocuments?: number; taughtJobs?: number; sources?: number };
  /** The taught jobs' names; omit for a record from before they were kept. */
  jobNames?: readonly string[];
  /** What the last read called the folder. */
  kind?: "code" | "fde";
  /** The door's map picture from the last read (`summarizeVaultMap`); omit for an older record. */
  mapSummary?: unknown;
}

/**
 * Seeds the app's recent-folder records (`desktopRootPath` records; the first listed is the
 * current one) before any script runs, once per tab: a page that already holds records keeps them.
 * Serve every path that should read as present.
 */
export async function seedKnownDesktopFolders(page: Page, known: readonly KnownDesktopFolder[]): Promise<void> {
  await page.addInitScript((folders: readonly KnownDesktopFolder[]) => {
    const now = Date.now();
    const records = folders.map((folder) => {
      const name = folder.path.split("/").pop();
      return {
        id: "current",
        handle: { name },
        desktopRootPath: folder.path,
        name,
        createdAt: now - 90 * 24 * 3600_000,
        lastAccessedAt: now - (folder.hoursAgo ?? 0) * 3600_000,
        ...(folder.counts ? { docCount: folder.counts.documents, conceptCount: folder.counts.concepts, organizationDocumentCount: folder.counts.organizationDocuments, taughtJobCount: folder.counts.taughtJobs, sourceCount: folder.counts.sources, countedAt: now - (folder.hoursAgo ?? 0) * 3600_000 } : {}),
        ...(folder.jobNames ? { taughtJobNames: folder.jobNames } : {}),
        ...(folder.kind ? { folderKind: folder.kind } : {}),
        ...(folder.mapSummary ? { mapSummary: folder.mapSummary } : {}),
      };
    });
    const request = indexedDB.open("demo-kv", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("kv");
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("kv", "readwrite");
      const store = tx.objectStore("kv");
      const existing = store.get("docs-vault:fs-handle:recent");
      existing.onsuccess = () => {
        if (existing.result) return;
        store.put(records, "docs-vault:fs-handle:recent");
        if (records[0]) store.put(records[0], "docs-vault:fs-handle:current");
      };
      tx.oncomplete = () => db.close();
    };
  }, known);
}

/** The absolute paths of the folders the app remembers, in the app's order. */
export async function knownDesktopFolderPaths(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open("demo-kv", 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction("kv", "readonly").objectStore("kv").get("docs-vault:fs-handle:recent");
          get.onsuccess = () => {
            db.close();
            resolve(((get.result ?? []) as { desktopRootPath: string }[]).map((entry) => entry.desktopRootPath));
          };
        };
      }),
  );
}
