// Answers the connected-code commands of a faked app runtime from the code the app runs: the
// `site-data serve` process the source reads ask too (`source-text-program.mjs`). The fake keeps its
// one copy of its files and says what a walk of a code folder finds. No receipt is judged here.
import { askServeProgram } from "./source-text-program.mjs";

const STATE_FILE = ".ontology-atlas/project-sources.json";

const COMMANDS = ["read_project_source_bindings", "read_project_source", "propose_project_source", "measure_project_source"];

/**
 * The fake's folder: `readText` answers `null` for a file that is not there, and `inspect` answers
 * what `inspect_project_source` does, or `null` for a folder it cannot walk. `gone` names the code
 * folders that are not on the disk, and `unreadable` those there that the app may not read.
 * @typedef {{ gone?: string[], unreadable?: string[], readText(path: string): Promise<string | null>, writeText?(path: string, text: string): Promise<unknown>, inspect(rootPath: string): Promise<unknown>, measuredAt?: string }} ProjectSourceFolder
 * @typedef {{ vaultPath: string, projectSlug?: string, scope?: { documents: { slug: string }[] }, rootPath?: string | null }} ProjectSourceArgs
 */

async function ask(request) {
  const answer = await askServeProgram(request);
  // The app never gives these: the fake itself is wrong, so the test must fail with them.
  if ("error" in answer) throw new Error(`The faked app could not ask ${request.command}: ${answer.error}`);
  return answer.ok;
}

/**
 * One command's reply. A measurement leaves the binding file in the folder, as the app's does.
 * @param {string} command
 * @param {ProjectSourceArgs} args
 * @param {ProjectSourceFolder} folder
 * @returns {Promise<unknown>}
 */
export async function answerProjectSource(command, { vaultPath, projectSlug, scope, rootPath = null }, folder) {
  const paths = [STATE_FILE, ...(scope?.documents ?? []).map((document) => `${document.slug}.md`)];
  const texts = await Promise.all(paths.map((path) => folder.readText(path)));
  const files = Object.fromEntries(
    paths.flatMap((path, at) => (texts[at] === null ? [] : [[path, Buffer.from(texts[at]).toString("base64")]])),
  );
  const { gone = [], unreadable = [] } = folder;
  const bindings = await ask({ command: "read_project_source_bindings", files, gone });
  if (command === "read_project_source_bindings") return bindings;
  const held = [...bindings.bindings, ...bindings.gone].filter((binding) => binding.projectSlug === projectSlug);
  const bound = held.length === 1 ? held[0].rootPath : null;
  const walked = command === "propose_project_source" ? vaultPath : (rootPath ?? bound);
  const isWalked = walked !== null && !gone.includes(walked) && !unreadable.includes(walked);
  const inspection = isWalked ? await folder.inspect(walked) : null;
  const about = { command, files, projectSlug, scope, inspection, gone, unreadable };
  if (command !== "measure_project_source") return ask(about);
  const measuredAt = folder.measuredAt ?? new Date().toISOString();
  const { reply, state } = await ask({ ...about, rootPath, measuredAt });
  if (state !== null) await folder.writeText?.(STATE_FILE, state);
  return reply;
}

const served = new WeakSet();

/**
 * Answers the connected-code commands of the faked runtime a page holds, over the files and the
 * walk the runtime itself serves. Call it after the script that installs the runtime, and again
 * after one that changes what the runtime serves.
 * @param {Pick<import("@playwright/test").Page, "exposeBinding" | "addInitScript">} page
 * @param {string[]} [gone] The recorded code folders that are not on the fake's disk.
 */
export async function serveProjectSource(page, gone = []) {
  if (!served.has(page)) await exposeAnswers(page, gone);
  served.add(page);
  await page.addInitScript((commands) => {
    const runtime = window.__TAURI_INTERNALS__;
    const invoke = runtime.invoke.bind(runtime);
    window.__projectSourceFolder = invoke;
    runtime.invoke = (command, args, options) =>
      commands.includes(command) ? window.__answerProjectSource(command, args) : invoke(command, args, options);
  }, COMMANDS);
}

async function exposeAnswers(page, gone) {
  await page.exposeBinding("__answerProjectSource", ({ frame }, command, args) => {
    const inner = (name, input) =>
      frame.evaluate(([asked, sent]) => window.__projectSourceFolder(asked, sent), [name, input]);
    const rootPath = args.vaultPath;
    return answerProjectSource(command, args, {
      gone,
      readText: async (relativePath) => {
        const file = await inner("read_vault_text_file", { rootPath, relativePath }).catch(() => null);
        return file?.text ?? null;
      },
      writeText: async (relativePath, content) => {
        const there = await inner("read_vault_text_file", { rootPath, relativePath }).catch(() => null);
        const over = there === null ? "newFile" : { text: there.text };
        return inner("write_vault_text_file", { rootPath, relativePath, content, over });
      },
      inspect: (folder) => inner("inspect_project_source", { rootPath: folder, vaultRoot: rootPath }).catch(() => null),
    });
  });
}
