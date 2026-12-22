// Holds a faked app runtime's open folder with the code the app holds one with: the `site-data serve`
// process the source reads ask too (`source-text-program.mjs`), which keeps the folder in
// `open-folder`. The caller sends each file once, then the files of each saved batch, and gets the
// messages the app's channel carries. No row is made here.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { askLayoutProgram } from "./layout-program.mjs";
import { askServeProgram } from "./source-text-program.mjs";

/**
 * A file of the folder as the program takes it: its path under the folder, its modification time and
 * its bytes; `content: null` in a batch for a file that was deleted.
 * @typedef {{ relativePath: string, mtimeMs: number, content: string | Uint8Array | null }} FolderFile
 * The app's `FolderMessage` lines for one call, the open they belong to, and the number the program
 * holds the newest revision's names under (absent when the call made no revision).
 * @typedef {{ openId: number, messages: Array<{ openId: number, revision: number, type: string }>, snapshot?: number }} FolderTold
 * `ok` is what the program told, `error` the code the app's command fails with.
 * @typedef {{ ok: FolderTold } | { error: string }} FolderAnswer
 */

/**
 * The questions about the folder a window holds, asked as `{ at: { openId, revision }, … }`
 * (`src-tauri/src/open_vault/`). Every faked runtime forwards all of them to the program, so a new
 * one needs a name here and no other change to a fake. A page sends `open_vault_layout` as raw
 * bytes, which a fake in the browser asks through `fake-layout-command.ts`.
 */
export const HELD_FOLDER_QUESTIONS = [
  "open_vault_reach",
  "open_vault_health",
  "open_vault_changes",
  "open_vault_validation",
  "open_vault_line_cite",
  "open_vault_library",
  "open_vault_evidence_states",
  "open_vault_doc_dates",
  "open_vault_tree_facts",
  "open_vault_layout",
];

/** Refusals the app never gives: the fake itself is wrong, so the test must fail with them. */
const isFakeFault = (error) => error.startsWith("request-malformed") || error === "serve-panicked" || error === "file-malformed" || error === "write-failed";

const sent = ({ relativePath, mtimeMs, content }) => ({
  relativePath,
  mtimeMs,
  bytes: content === null ? null : Buffer.from(content).toString("base64"),
});

/**
 * @param {Record<string, unknown>} question
 * @param {(question: Record<string, unknown>) => Promise<FolderAnswer>} ask
 * @returns {Promise<FolderAnswer>}
 */
async function asked(question, ask) {
  const answered = await ask(question);
  if ("error" in answered && isFakeFault(answered.error)) {
    const fault = new Error(`The faked app could not ask ${question.command}: ${answered.error}`);
    // The screen would wait for a folder that never comes; thrown here as well, the test fails with this.
    queueMicrotask(() => {
      throw fault;
    });
    throw fault;
  }
  return answered;
}

/**
 * Opens a folder made of `files`, as `open_vault_start` does: every message up to `ready`.
 * @param {FolderFile[]} files
 * @param {(question: Record<string, unknown>) => Promise<FolderAnswer>} [ask]
 */
export function startOpenFolder(files, ask = askServeProgram) {
  return asked({ command: "open_vault_start", files: files.map(sent) }, ask);
}

/**
 * Applies one saved batch to the open, as the app's watcher hands one on: the `changed` message, or
 * nothing when no row changed.
 * @param {number} openId
 * @param {FolderFile[]} files
 * @param {(question: Record<string, unknown>) => Promise<FolderAnswer>} [ask]
 */
export function changeOpenFolder(openId, files, ask = askServeProgram) {
  return asked({ command: "open_vault_changed", openId, files: files.map(sent) }, ask);
}

/**
 * Sends the open folder again under a new revision, as `open_vault_resync` does.
 * @param {number} openId
 * @param {(question: Record<string, unknown>) => Promise<FolderAnswer>} [ask]
 */
export function resyncOpenFolder(openId, ask = askServeProgram) {
  return asked({ command: "open_vault_resync", openId }, ask);
}

/**
 * Every file under `root` with its time and bytes, for a caller that opens a folder on disk. Hidden
 * entries are left out: the app's walk never reads them.
 * @param {string} root
 * @returns {FolderFile[]}
 */
export function readFolderFiles(root) {
  const files = [];
  const walk = (relative) => {
    for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const relativePath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(relativePath);
      else if (entry.isFile()) {
        const full = path.join(root, relativePath);
        files.push({ relativePath, mtimeMs: Math.trunc(statSync(full).mtimeMs), content: readFileSync(full) });
      }
    }
  };
  walk("");
  return files;
}

/**
 * A folder of this repository as `readFolderFiles` reads it.
 * @param {string} relative
 */
export function readRepositoryFolderFiles(relative) {
  return readFolderFiles(path.join(import.meta.dirname, "../../..", relative));
}

/**
 * What the recent-folder list keeps of a folder made of `files`, as `read_listed_folder` answers.
 * @param {FolderFile[]} files
 * @returns {Promise<{ contents: { docCount: number, conceptCount: number, folderKind: "code" | "fde" | null }, mapSummary: import("../../../src/shared/lib/open-vault/tree-facts-protocol").VaultMapSummary }>}
 */
export async function readListedFolder(files) {
  const answered = await asked({ command: "read_listed_folder", files: files.map(sent) }, askServeProgram);
  if ("error" in answered) throw new Error(String(answered.error));
  return answered.ok;
}

/**
 * What a picked folder made of `files` is, as `read_picked_folder` answers.
 * @param {FolderFile[]} files
 * @returns {Promise<import("../../../src/shared/lib/open-vault/tree-facts-protocol").OpenedFolder>}
 */
export async function readPickedFolder(files) {
  const answered = await asked({ command: "read_picked_folder", files: files.map(sent) }, askServeProgram);
  if ("error" in answered) throw new Error(String(answered.error));
  return { projectRoot: null, ...answered.ok };
}

/**
 * The folders of a project made of `files`, as `read_project_outline` answers.
 * @param {FolderFile[]} files
 * @param {"source" | "notes"} of
 * @returns {Promise<import("../../../src/shared/lib/open-vault/tree-facts-protocol").ProjectOutline>}
 */
export async function readProjectOutline(files, of) {
  const answered = await asked({ command: "read_project_outline", files: files.map(sent), of }, askServeProgram);
  if ("error" in answered) throw new Error(String(answered.error));
  return answered.ok;
}

/** Where a map request says its graph is (`src-tauri/crates/map-model/src/wire/mod.rs`): 0 for the folder held. */
const GRAPH_SOURCE_AT = 5;
const HELD_GRAPH = 0;

/**
 * The reply bytes the app's `open_vault_layout` gives for `body`: about the folder `startOpenFolder`
 * opened when the body names one, else about the graph it carries. Throws the command's code for a
 * request it refuses.
 * @param {Uint8Array} body
 * @returns {Promise<Uint8Array>}
 */
async function askMapLayout(body) {
  if (body[GRAPH_SOURCE_AT] !== HELD_GRAPH || body.byteLength < GRAPH_SOURCE_AT + 9) {
    return askLayoutProgram(body).catch((error) => {
      throw error.code ?? error;
    });
  }
  const read = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const at = { openId: read.getUint32(GRAPH_SOURCE_AT + 1, true), revision: read.getUint32(GRAPH_SOURCE_AT + 5, true) };
  const answered = await askServeProgram({ command: "open_vault_layout", at, body: Buffer.from(body).toString("base64") });
  if ("error" in answered) throw answered.error;
  return new Uint8Array(Buffer.from(answered.ok, "base64"));
}

/**
 * The app's reply to one of `HELD_FOLDER_QUESTIONS`, for a runtime faked in Node: the map's reply
 * bytes for `open_vault_layout`, whose `args` are the request's bytes. Throws the code the command
 * fails with.
 * @param {string} command
 * @param {Uint8Array | Record<string, unknown>} args
 * @returns {Promise<unknown>}
 */
export async function askHeldFolder(command, args) {
  if (args instanceof Uint8Array) return askMapLayout(args);
  const answered = await asked({ ...args, command }, askServeProgram);
  if ("error" in answered) throw answered.error;
  return answered.ok;
}

const served = new WeakSet();

/**
 * Gives every document of `page` `window.__askOpenFolder(question)`, which a faked runtime answers
 * the open folder's commands with (`tests/e2e/fake-open-folder.ts`). Both travel as
 * one JSON text, as the app's bridge sends them: Playwright checks every entry of an object it
 * carries, and the changes question's baseline of 20,000 concepts held all other answers for 180 ms.
 * A second call does nothing.
 * @param {Pick<import("@playwright/test").Page, "exposeFunction">} page
 */
export async function serveOpenFolder(page) {
  if (served.has(page)) return;
  served.add(page);
  await page.exposeFunction("__askOpenFolder", async (question) => JSON.stringify(await asked(JSON.parse(question), askServeProgram)));
}
