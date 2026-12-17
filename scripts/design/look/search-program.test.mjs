import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { answerNameSearch, serveNameSearch } from "./search-program.mjs";

/**
 * The client with a stand-in for the program, so this file needs no Rust build. The program itself
 * is proved by `src-tauri/crates/site-data/tests/name_search.rs`, its process and its refusal when
 * missing or stale by `source-text-program.test.mjs`, and both together by
 * `tests/e2e/desktop-runtime-search.spec.ts`.
 */

const MODULE = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "search-program.mjs")).href;

test("a question reaches the program as the page sent it and its answer comes back", async () => {
  const asked = [];
  const answers = [{ ok: { stamp: { openId: 1, revision: 1, request: 1 }, rows: [] } }, { error: "search-malformed" }];
  const ask = async (question) => {
    asked.push(question);
    return answers[asked.length - 1];
  };
  const search = { command: "open_vault_search", snapshot: 1, request: { query: "pay" } };
  const ranking = { command: "open_vault_rank_projects", request: { request: 1 } };
  assert.deepEqual(await answerNameSearch(search, ask), answers[0]);
  assert.deepEqual(await answerNameSearch(ranking, ask), answers[1]);
  assert.deepEqual(asked, [search, ranking]);
});

test("a command that is no name search is refused unasked", async () => {
  const ask = () => assert.fail("the program was asked");
  for (const question of [{ command: "read_source_units" }, { command: "open_vault_snapshot" }, {}, null]) {
    await assert.rejects(answerNameSearch(question, ask), /answers no name command/);
  }
});

test("a refusal the app never gives ends the run that caused it", () => {
  for (const error of ["snapshot-not-held", "request-malformed: missing field"]) {
    const script = `
      import { answerNameSearch } from ${JSON.stringify(MODULE)};
      answerNameSearch({ command: "open_vault_search" }, async () => (${JSON.stringify({ error })})).catch(() => {});`;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 20_000 });
    assert.notEqual(run.status, 0);
    assert.ok(run.stderr.includes(`The faked app could not ask open_vault_search: ${error}`), run.stderr);
  }
});

test("a page is given the bridge once", async () => {
  const exposed = [];
  const page = { exposeFunction: async (name) => void exposed.push(name) };
  await serveNameSearch(page);
  await serveNameSearch(page);
  assert.deepEqual(exposed, ["__askNameSearch"]);
});
