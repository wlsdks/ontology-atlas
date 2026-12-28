// Answers the app's source-text commands, its source search and its map analysis record read in a
// faked app runtime from the code the app runs: one `site-data serve` process per Node process (a Playwright worker,
// a `pnpm ui:look` audit), started on the first question and ended when this process ends. No
// reader is written here. The name searches (`search-program.mjs`) ask the same process.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { siteDataProgramPath, siteDataRefusal } from "../../packaging/build-site-data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * A native command and its arguments, with the file itself instead of the folder it is in; the source
 * search is asked one file at a time.
 * @typedef {{ command: string, relativePath: string, anchor?: string, needle?: string, mtimeMs: number, content: string | number[] }} SourceTextRequest
 * `ok` is the command's reply and `error` the string it fails with.
 * @typedef {{ ok: unknown } | { error: string }} SourceTextAnswer
 */

/**
 * Starts the program built in the checkout at `root`, or throws why it must not answer, naming the
 * command that builds it. An idle program never keeps this process alive; its input closes when this
 * process ends, however it ends, and that ends the program.
 */
export function startSourceTextProgram(root) {
  const refusal = siteDataRefusal(root);
  if (refusal) globalThis[Symbol.for("atlas.site-data-refused")]?.();
  if (refusal) throw new Error(`The faked app reads sources and searches names with the app's Rust code, and ${refusal}`);
  const child = spawn(siteDataProgramPath(root), ["serve"], { stdio: ["pipe", "pipe", "inherit"] });
  /** By the number its line starts with: an answer is written when it is ready, not in turn. */
  const waiting = new Map();
  let asked = 0;
  let ended = null;
  let partial = [];

  child.unref();
  child.stdin.unref();
  child.stdout.unref();
  const end = (reason) => {
    ended ??= new Error(`site-data serve ${reason}`);
    for (const { reject } of waiting.values()) reject(ended);
    waiting.clear();
    child.stdout.unref();
  };
  child.on("error", (error) => end(`could not run: ${error.message}`));
  child.on("close", (code, signal) => end(`ended with ${signal ?? `exit ${code}`}`));
  // Writing to a program that has ended fails here too; `close` says how it ended.
  child.stdin.on("error", () => {});
  child.stdout.setEncoding("utf8");
  // Split by hand: `readline` also breaks a line at U+2028, which an answer may hold unescaped.
  child.stdout.on("data", (chunk) => {
    const [rest, ...lines] = chunk.split("\n");
    partial.push(rest);
    for (const next of lines) {
      const answer = partial.join("");
      const numbered = answer.indexOf(" ");
      const number = Number(answer.slice(0, numbered));
      waiting.get(number)?.resolve(JSON.parse(answer.slice(numbered + 1)));
      waiting.delete(number);
      partial = [next];
    }
    if (waiting.size === 0) child.stdout.unref();
  });

  return {
    /**
     * One question, written as its line. Questions take the folder in the order they are asked and
     * are answered as each is ready, as the app's commands are; `content`, when it has any, travels as base64 `bytes`.
     * @param {SourceTextRequest | { command: string, [field: string]: unknown }} request
     * @returns {Promise<SourceTextAnswer>}
     */
    ask({ content, ...request }) {
      if (ended) return Promise.reject(ended);
      const line = content === undefined ? request : { ...request, bytes: Buffer.from(content).toString("base64") };
      child.stdout.ref();
      return new Promise((resolve, reject) => {
        asked += 1;
        waiting.set(asked, { resolve, reject });
        child.stdin.write(`${asked} ${JSON.stringify(line)}\n`);
      });
    },
    /** Resolves once the program has ended. */
    close: () =>
      new Promise((resolve) => {
        if (ended) return resolve();
        child.stdout.ref();
        child.once("close", () => resolve());
        child.stdin.end();
      }),
  };
}

/**
 * The commands about a text a screen holds, which read and write no file: a faked runtime hands each to
 * the program with its arguments as sent.
 */
export const TEXT_COMMANDS = [
  "vault_edit_text",
  "vault_edit_moved_text",
  "vault_edit_slug",
  "vault_edit_description",
  "vault_answered_text",
  "vault_edit_evidence_mark",
  "vault_edit_patch_preview",
  "read_note_texts",
  "read_round_texts",
  "recorded_unknowns_in_texts",
];

/** The file of an open folder each of these commands reads; without it the answer is `{ kind: "absent" }`. */
export const RECORD_FILES = {
  vault_activity_log: ".ontology-atlas/activity.jsonl",
  vault_agent_heartbeat: ".ontology-atlas/agent-activity.json",
  vault_agent_work: ".ontology-atlas/acp-work.jsonl",
  vault_collections: ".ontology-atlas/library-collections.json",
  vault_connectors: ".ontology-atlas/connectors.json",
  vault_finished_check: ".ontology-atlas/map-check-result.json",
  vault_rounds_ledger: ".ontology-atlas/rounds-ledger.jsonl",
};

/**
 * @param {string} command
 * @returns {command is keyof typeof RECORD_FILES}
 */
export const isRecordFetch = (command) => Object.hasOwn(RECORD_FILES, command);

let program = null;

/**
 * Asks the one program of this Node process, starting it on the first question.
 * @param {SourceTextRequest | { command: string, [field: string]: unknown }} request
 * @returns {Promise<SourceTextAnswer>}
 */
export async function askServeProgram(request) {
  try {
    program ??= startSourceTextProgram(ROOT);
    return await program.ask(request);
  } catch (error) {
    // The screen under test would show this as a file it cannot read or a search that failed, and the
    // spec would time out on something else, so it is thrown here as well: the test, or the look,
    // fails with this sentence.
    queueMicrotask(() => {
      throw error;
    });
    throw error;
  }
}

/**
 * What the app's `document_answers` says of the document `slug` of a faked folder, `files` holding
 * its text by path; `null` where the app reads none.
 * @param {Readonly<Record<string, string>>} files
 * @param {string} slug
 * @returns {Promise<import("../../../src/shared/lib/vault-folder/native-vault/tauri-document-answers").DocumentAnswers | null>}
 */
export async function documentAnswersIn(files, slug) {
  const text = Object.hasOwn(files, `${slug}.md`) && !/^(?:sources|wiki)\//.test(slug) ? files[`${slug}.md`] : null;
  if (text === null) return null;
  const answered = await askServeProgram({ command: "document_answers_in_text", text });
  if ("error" in answered) throw new Error(answered.error);
  return answered.ok;
}

/**
 * What the app answers `command` of `RECORD_FILES` for a file of this text, or none.
 * @param {keyof typeof RECORD_FILES} command
 * @param {string | undefined | null} content
 */
export async function recordAnswer(command, content) {
  if (content === undefined || content === null) return { kind: "absent" };
  const answered = await askServeProgram({ command, content });
  if ("error" in answered) throw answered.error;
  return answered.ok;
}

export const ANALYSES = ".ontology-atlas/analyses";

/**
 * What the app answers `vault_analyses` for a folder of these files.
 * @param {Iterable<readonly [path: string, content: string]>} files
 */
export async function analysesAnswer(files) {
  const records = [...files].filter(([path]) => path.startsWith(`${ANALYSES}/`)).map(([path, content]) => [path.slice(ANALYSES.length + 1), content]);
  const answered = await askServeProgram({ command: "vault_analyses", files: Object.fromEntries(records) });
  if ("error" in answered) throw answered.error;
  return answered.ok;
}

/**
 * What the app answers `vault_open_lines` for a folder of these files.
 * @param {Iterable<readonly [path: string, content: string]>} files
 * @param {string} locale
 */
export async function openLinesAnswer(files, locale) {
  const notes = [...files].filter(([path]) => /\.md$/.test(path) && !/^sources\/|(?:^|\/)\./.test(path)).map(([path, content]) => [path.slice(0, -".md".length), content]);
  const answered = await askServeProgram({ command: "open_lines_in_texts", notes, locale });
  if ("error" in answered) throw answered.error;
  return answered.ok;
}

const served = new WeakSet();

/**
 * Gives every document of `page` `window.__readSourceText(request)`, which a faked runtime answers
 * the source-text commands with. A second call for the same page does nothing.
 * @param {Pick<import("@playwright/test").Page, "exposeFunction">} page
 */
export async function serveSourceText(page) {
  if (served.has(page)) return;
  served.add(page);
  await page.exposeFunction("__readSourceText", askServeProgram);
}
