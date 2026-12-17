// Answers the open folder's name commands in a faked app runtime from the code the app runs: the
// `site-data serve` process the source reads ask too (`source-text-program.mjs`). What a question
// depends on in its window (which open, revision and number it was asked on, its size limits) is
// kept in the page (`tests/e2e/fake-name-search-commands.ts`). No matcher is written here.
import { askServeProgram } from "./source-text-program.mjs";

/** The commands the program answers from a snapshot or from the cards a request carries. */
const NAME_COMMANDS = new Set([
  "open_vault_snapshot",
  "open_vault_search",
  "open_vault_name_filter",
  "open_vault_similar_title",
  "open_vault_rank_projects",
  "open_vault_rank_documents",
  "open_vault_question_desk",
]);

/**
 * A command as the page sends it: a snapshot body as base64, a change with the number of the
 * snapshot it changes as `base`, or a request with the number the
 * program gave the snapshot it is asked on; a documents ranking carries the text of the files it
 * names in `files`, by position; a question of the desk carries the pages and sources it reads in
 * `files`, by path, each as `{ mtimeMs, bytes }` with the bytes in base64.
 * @typedef {{ command: string, bytes?: string, base?: number, snapshot?: number, request?: unknown, files?: Record<string, string | { mtimeMs: number, bytes: string }> }} NameSearchQuestion
 * `ok` is the command's reply, a name filter's as base64; `error` the code it fails with.
 * @typedef {{ ok: unknown } | { error: string }} NameSearchAnswer
 */

/** Refusals the app never gives: the fake itself is wrong, so the test must fail with them. */
const isFakeFault = (error) => error === "snapshot-not-held" || error.startsWith("request-malformed");

/**
 * @param {NameSearchQuestion} question
 * @param {(question: NameSearchQuestion) => Promise<NameSearchAnswer>} [ask]
 * @returns {Promise<NameSearchAnswer>}
 */
export async function answerNameSearch(question, ask = askServeProgram) {
  if (!NAME_COMMANDS.has(question?.command)) throw new Error(`site-data serve answers no name command ${question?.command}`);
  const answered = await ask(question);
  if ("error" in answered && isFakeFault(answered.error)) {
    const fault = new Error(`The faked app could not ask ${question.command}: ${answered.error}`);
    // The screen would show a failed search; thrown here as well, the test or the look fails with this.
    queueMicrotask(() => {
      throw fault;
    });
    throw fault;
  }
  return answered;
}

const served = new WeakSet();

/**
 * Gives every document of `page` `window.__askNameSearch(question)`, which a faked runtime answers
 * the name commands with. A second call for the same page does nothing.
 * @param {Pick<import("@playwright/test").Page, "exposeFunction">} page
 */
export async function serveNameSearch(page) {
  if (served.has(page)) return;
  served.add(page);
  await page.exposeFunction("__askNameSearch", (question) => answerNameSearch(question));
}
