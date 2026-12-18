import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { SITE_DATA_BUILD_COMMAND, siteDataProgramPath } from "../../packaging/build-site-data.mjs";
import { startSourceTextProgram } from "./source-text-program.mjs";

/**
 * The client against a stand-in program, so this file needs no Rust build: what the real one
 * answers is proved by `src-tauri/crates/site-data/tests/program.rs`, and both together by
 * `tests/e2e/vault-session/app-runtime-fake.spec.ts`.
 */

const MODULE = path.join(path.dirname(fileURLToPath(import.meta.url)), "source-text-program.mjs");
const onWindows = process.platform === "win32" && "the stand-in is a script with a #! line";

/**
 * Answers each line, under its number, with the request it read, its bytes decoded; one that asks to
 * `wait` is answered after the next one. `end` makes it exit 3 unanswered.
 */
const ECHO = `#!${process.execPath}
let held = "";
let waiting = "";
process.stdin.setEncoding("utf8").on("data", (chunk) => {
  held += chunk;
  for (let at = held.indexOf("\\n"); at !== -1; at = held.indexOf("\\n")) {
    const line = held.slice(0, at);
    const numbered = line.indexOf(" ");
    const { bytes, wait, ...request } = JSON.parse(line.slice(numbered + 1));
    held = held.slice(at + 1);
    if (request.command === "end") process.exit(3);
    const answer = line.slice(0, numbered) + " " + JSON.stringify({ ok: { ...request, text: Buffer.from(bytes, "base64").toString("utf8") } }) + "\\n";
    if (wait) { waiting = answer; continue; }
    process.stdout.write(answer + waiting);
    waiting = "";
  }
});
`;

let root;

function plant(relative, text = "") {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text, { mode: 0o755 });
  return file;
}

const request = (content, more = {}) => ({ command: "read_source_units", relativePath: "sources/a.md", mtimeMs: 7, content, ...more });

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "source-text-program-"));
  plant("src-tauri/crates/site-data/src/main.rs");
  plant("src-tauri/crates/site-data/Cargo.toml");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a missing or stale program is refused with the command that builds it", () => {
  const named = (error) => error.message.includes(`run \`${SITE_DATA_BUILD_COMMAND}\``);
  assert.throws(() => startSourceTextProgram(root), (error) => /is not built/.test(error.message) && named(error));
  utimesSync(plant(path.relative(root, siteDataProgramPath(root)), ECHO), 1_000, 1_000);
  assert.throws(() => startSourceTextProgram(root), (error) => /is older than/.test(error.message) && named(error));
});

test("every question gets its own answer, whatever its text holds", { skip: onWindows }, async () => {
  plant(path.relative(root, siteDataProgramPath(root)), ECHO);
  const program = startSourceTextProgram(root);
  const large = "Large line.\n".repeat(100_000);
  const texts = ["# Fees\n", "a b c\r\n", large, "가격"];
  const answers = await Promise.all(texts.map((text) => program.ask(request(text))));
  assert.deepEqual(answers.map(({ ok }) => ok.text), texts);
  const { ok } = await program.ask(request([0xea, 0xb0, 0x80], { anchor: "l1" }));
  assert.deepEqual(ok, { command: "read_source_units", relativePath: "sources/a.md", mtimeMs: 7, anchor: "l1", text: "가" });
  await program.close();
});

test("a question answered late holds no later one back", { skip: onWindows }, async () => {
  plant(path.relative(root, siteDataProgramPath(root)), ECHO);
  const program = startSourceTextProgram(root);
  const answered = [];
  const ask = async (text, more) => {
    const { ok } = await program.ask(request(text, more));
    answered.push(ok.text);
  };
  await Promise.all([ask("first", { wait: true }), ask("second")]);
  assert.deepEqual(answered, ["second", "first"]);
  await program.close();
});

test("a program that ends fails the question it left and every later one", { skip: onWindows }, async () => {
  plant(path.relative(root, siteDataProgramPath(root)), ECHO);
  const program = startSourceTextProgram(root);
  await assert.rejects(program.ask(request("a", { command: "end" })), /site-data serve ended with exit 3/);
  await assert.rejects(program.ask(request("a")), /site-data serve ended with exit 3/);
});

test("an idle program neither keeps its caller alive nor outlives it", { skip: onWindows }, () => {
  const ended = path.join(root, "ended");
  const program = path.relative(root, siteDataProgramPath(root));
  plant(program, `${ECHO}process.on("exit", () => require("node:fs").writeFileSync(${JSON.stringify(ended)}, ""));\n`);
  const caller = `
    import { startSourceTextProgram } from ${JSON.stringify(pathToFileURL(MODULE).href)};
    const { ok } = await startSourceTextProgram(${JSON.stringify(root)}).ask(${JSON.stringify(request("read"))});
    console.log(ok.text);`;
  // The stand-in holds this call's stderr open, so it returns only once the stand-in has ended too.
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", caller], { encoding: "utf8", timeout: 20_000 });
  assert.equal(run.stdout, "read\n", run.stderr);
  assert.equal(run.status, 0);
  assert.ok(existsSync(ended), "the stand-in was still running");
});
