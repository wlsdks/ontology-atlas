import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { SITE_DATA_BUILD_COMMAND, siteDataProgramPath } from "../../packaging/build-site-data.mjs";
import { askLayoutProgram, askLayoutProgramSync, serveLayoutProgram } from "./layout-program.mjs";

/**
 * The client against a stand-in program, so this file needs no Rust build: what the real one
 * answers is proved by `src-tauri/crates/site-data/tests/`, and both together, byte for byte over
 * `tests/fixtures/map-wire-cases.json`, by `tests/e2e/desktop-runtime-layout.spec.ts`.
 */

const onWindows = process.platform === "win32" && "the stand-in is a script with a #! line";

/** First request byte to what the stand-in does, as the real program does for such a request. */
const FAILS = 0xff;
const MALFORMED = 0xfe;
const CRASHES = 0xfd;

/**
 * Answers with the request's bytes reversed. It reads as the real program does: the length, then that
 * many bytes, never the end of its input, and exits 4 when that end comes first. Marks each start in
 * `started`, beside the program.
 */
const STAND_IN = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
fs.appendFileSync(path.join(path.dirname(process.argv[1]), "started"), process.argv.slice(2).join(" ") + "\\n");
const read = (count) => {
  const bytes = Buffer.alloc(count);
  for (let at = 0; at < count; ) {
    const got = fs.readSync(0, bytes, at, count - at);
    if (got === 0) process.exit(4);
    at += got;
  }
  return bytes;
};
const request = read(read(4).readUInt32LE());
const refuse = (reason) => { process.stderr.write("site-data: the layout request was refused: " + reason + "\\n"); process.exit(1); };
if (request[0] === ${FAILS}) refuse("no finite picture");
if (request[0] === ${MALFORMED}) refuse("malformed at byte 1: another wire version");
if (request[0] === ${CRASHES}) process.exit(3);
process.stdout.write(Buffer.from(request).reverse());
`;

let root;

function plant(relative, text = "") {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text, { mode: 0o755 });
  return file;
}

const plantStandIn = () => plant(path.relative(root, siteDataProgramPath(root)), STAND_IN);
const started = () => path.join(path.dirname(siteDataProgramPath(root)), "started");
const reversed = (bytes) => Uint8Array.from(bytes).reverse();
const refusedWith = (code) => (error) => error.code === code && error.message.startsWith(`${code}: site-data:`);

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "layout-program-"));
  plant("src-tauri/crates/site-data/src/main.rs");
  plant("src-tauri/crates/site-data/Cargo.toml");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test("a missing or stale program is refused with the command that builds it", async () => {
  const named = (pattern) => (error) => pattern.test(error.message) && error.message.includes(`run \`${SITE_DATA_BUILD_COMMAND}\``);
  await assert.rejects(askLayoutProgram(Uint8Array.of(1), root), named(/is not built/));
  assert.throws(() => askLayoutProgramSync(Uint8Array.of(1), root), named(/is not built/));
  utimesSync(plantStandIn(), 1_000, 1_000);
  await assert.rejects(askLayoutProgram(Uint8Array.of(1), root), named(/is older than/));
  assert.throws(() => askLayoutProgramSync(Uint8Array.of(1), root), named(/is older than/));
  assert.equal(existsSync(started()), false, "a refused program was started");
});

test("every request gets its own reply from its own process, whether asked at once or blocking", { skip: onWindows }, async () => {
  plantStandIn();
  const large = Uint8Array.from({ length: 1024 * 1024 }, (_, at) => at % 251);
  const requests = [Uint8Array.of(1, 2, 3), large, Uint8Array.of(1, 0xea, 0xb0, 0x80)];
  const replies = await Promise.all(requests.map((request) => askLayoutProgram(request, root)));
  assert.deepEqual(replies, requests.map(reversed));
  assert.deepEqual(askLayoutProgramSync(requests[2], root), reversed(requests[2]));
  // A reply that shared Node's pool would hand a decoder reading its `buffer` someone else's bytes.
  for (const reply of [replies[0], askLayoutProgramSync(requests[0], root)]) {
    assert.equal(reply.byteOffset, 0);
    assert.equal(reply.buffer.byteLength, reply.byteLength);
  }
  assert.deepEqual(readFileSync(started(), "utf8").trim().split("\n"), Array(5).fill("layout"));
});

test("a refused request rejects with the code the app's command refuses it with", { skip: onWindows }, async () => {
  plantStandIn();
  await assert.rejects(askLayoutProgram(Uint8Array.of(FAILS), root), refusedWith("layout-failed"));
  assert.throws(() => askLayoutProgramSync(Uint8Array.of(FAILS), root), refusedWith("layout-failed"));
  await assert.rejects(askLayoutProgram(Uint8Array.of(MALFORMED), root), refusedWith("layout-malformed"));
  assert.throws(() => askLayoutProgramSync(Uint8Array.of(MALFORMED), root), refusedWith("layout-malformed"));
});

test("a program that fails any other way is a broken harness, not a refusal", { skip: onWindows }, async () => {
  plantStandIn();
  const broken = (error) => error.code === undefined && /site-data layout ended with exit 3/.test(error.message);
  await assert.rejects(askLayoutProgram(Uint8Array.of(CRASHES), root), broken);
  assert.throws(() => askLayoutProgramSync(Uint8Array.of(CRASHES), root), broken);
});

test("a request over the app's 8 MiB cap is refused as malformed before any program starts", { skip: onWindows }, async () => {
  plantStandIn();
  const cap = 8 * 1024 * 1024;
  const over = new Uint8Array(cap + 1);
  const capped = (error) => error.code === "layout-malformed" && error.message.includes(`larger than ${cap} bytes`);
  await assert.rejects(askLayoutProgram(over, root), capped);
  assert.throws(() => askLayoutProgramSync(over, root), capped);
  assert.equal(existsSync(started()), false, "an oversized request reached the program");
  assert.equal((await askLayoutProgram(new Uint8Array(cap), root)).byteLength, cap);
});

test("the page's side refuses text longer than the cap's base64 before decoding it, and is served once", async () => {
  const exposed = [];
  const page = { exposeFunction: async (name, answer) => exposed.push({ name, answer }) };
  await serveLayoutProgram(page);
  await serveLayoutProgram(page);
  assert.deepEqual(exposed.map(({ name }) => name), ["__askLayoutProgram"]);
  const [{ answer }] = exposed;
  const cap = 8 * 1024 * 1024;
  assert.deepEqual(await answer("A".repeat(Math.ceil(cap / 3) * 4 + 4)), { error: "layout-malformed" });
  assert.deepEqual(await answer({ length: 1 }), { error: "layout-malformed" });
});
