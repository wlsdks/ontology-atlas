// Lays out the map's views outside the app with the app's own Rust code: one `site-data layout` process
// per request, its bytes in and the reply's bytes out, for Vitest, the faked app runtime's
// `open_vault_layout` and `pnpm ui:look`. No layout is written here.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { siteDataProgramPath, siteDataRefusal } from "../../packaging/build-site-data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/** `map_layout::wire::LAYOUT_REQUEST_BYTES_MAX`: a longer body is refused before any process starts. */
const LAYOUT_REQUEST_BYTES_MAX = 8 * 1024 * 1024;

/** The bytes of the length the program reads before a request (`site-data`'s `layout.rs`). */
const LENGTH_BYTES = 4;

/** The program's sentence for a request with no finite picture (`WireError::Failed`). */
const NO_FINITE_PICTURE = "no finite picture";

/** Exit 1: the program refused the request and said why on stderr (`site-data`'s `lib.rs`). */
const REFUSED_EXIT = 1;

/**
 * A request the app's command would refuse, with the code it would refuse it with:
 * `layout-malformed` or `layout-failed` (`OpenVaultError`).
 */
class LayoutRefusal extends Error {
  /** @param {"layout-malformed" | "layout-failed"} code @param {string} detail */
  constructor(code, detail) {
    super(`${code}: ${detail}`);
    this.name = "LayoutRefusal";
    this.code = code;
  }
}

const checkedPrograms = new Map();

/**
 * The program built in the checkout at `root`, or a throw naming the command that builds it. Its
 * sources are compared with it once per process, one stat per source.
 */
function layoutProgramPath(root) {
  if (!checkedPrograms.has(root)) {
    const refusal = siteDataRefusal(root);
    if (refusal) throw new Error(`The map is laid out by the app's Rust code, and ${refusal}`);
    checkedPrograms.set(root, siteDataProgramPath(root));
  }
  return checkedPrograms.get(root);
}

function refusedAboveTheCap(request) {
  if (request.byteLength <= LAYOUT_REQUEST_BYTES_MAX) return null;
  return new LayoutRefusal("layout-malformed", `the request is larger than ${LAYOUT_REQUEST_BYTES_MAX} bytes`);
}

/**
 * What the program reads: the request's length, then the request, so it never waits for the end of
 * its input.
 */
function withItsLength(request) {
  const sent = Buffer.alloc(LENGTH_BYTES + request.byteLength);
  sent.writeUInt32LE(request.byteLength);
  sent.set(request, LENGTH_BYTES);
  return sent;
}

/**
 * The reply, or why the program gave none: a refusal by code, anything else as a plain error. The
 * reply is copied out of Node's shared pool, so its `buffer` holds the reply alone.
 */
function settled({ status, signal, stdout, stderr }) {
  if (status === 0) return new Uint8Array(stdout);
  const said = stderr.trim();
  if (status === REFUSED_EXIT) {
    throw new LayoutRefusal(said.includes(NO_FINITE_PICTURE) ? "layout-failed" : "layout-malformed", said);
  }
  throw new Error(`site-data layout ended with ${signal ?? `exit ${status}`}: ${said}`);
}

/**
 * The reply bytes the app's `open_vault_layout` gives for `request`, its duration measured on this
 * computer. Rejects with a `LayoutRefusal` where the command refuses the request, and with a plain
 * error when the program is missing, older than its sources, or cannot run.
 * @param {Uint8Array} request
 * @param {string} [root] the checkout whose program answers
 * @returns {Promise<Uint8Array>}
 */
export async function askLayoutProgram(request, root = ROOT) {
  const refused = refusedAboveTheCap(request);
  if (refused) throw refused;
  const program = layoutProgramPath(root);
  return new Promise((resolve, reject) => {
    const child = spawn(program, ["layout"], { stdio: ["pipe", "pipe", "pipe"] });
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => reject(new Error(`site-data layout could not run: ${error.message}`)));
    // A program that ends before reading everything fails the write too; `close` says how it ended.
    child.stdin.on("error", () => {});
    child.on("close", (status, signal) => {
      try {
        resolve(settled({ status, signal, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString("utf8") }));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(withItsLength(request));
  });
}

/**
 * `askLayoutProgram` for a caller that cannot wait: the same reply or the same refusal, this thread
 * blocked until the program ends.
 *
 * The program must not wait for the end of its input. `spawnSync` ends it with `shutdown` on a Unix
 * socket it then keeps open until the program exits, and macOS (seen on 26.6) can leave a `read`
 * asleep through a `shutdown`: the kernel holds the end, the read is never woken, and both sides
 * wait forever. Bytes and a closed socket woke it in every one of 1.8 million rounds each, so
 * `askLayoutProgram`, whose socket Node closes, never hung.
 * @param {Uint8Array} request
 * @param {string} [root]
 * @returns {Uint8Array}
 */
export function askLayoutProgramSync(request, root = ROOT) {
  const refused = refusedAboveTheCap(request);
  if (refused) throw refused;
  const run = spawnSync(layoutProgramPath(root), ["layout"], {
    input: withItsLength(request),
    maxBuffer: Number.MAX_SAFE_INTEGER,
  });
  if (run.error) throw new Error(`site-data layout could not run: ${run.error.message}`);
  return settled({ status: run.status, signal: run.signal, stdout: run.stdout, stderr: run.stderr.toString("utf8") });
}

/**
 * A reply as base64, or the code the app's command refuses the request with.
 * @typedef {{ ok: string } | { error: "layout-malformed" | "layout-failed" | "stale-open" | "stale-revision" }} LayoutAnswer
 */

/**
 * The faked runtime's side of one layout request: its bytes as base64 in, a `LayoutAnswer` out.
 * @param {string} body
 * @returns {Promise<LayoutAnswer>}
 */
async function answerLayout(body) {
  // A page could call this with any text: one longer than the cap's base64 is refused unread.
  if (typeof body !== "string" || body.length > Math.ceil(LAYOUT_REQUEST_BYTES_MAX / 3) * 4) {
    return { error: "layout-malformed" };
  }
  try {
    return { ok: Buffer.from(await askLayoutProgram(Buffer.from(body, "base64"))).toString("base64") };
  } catch (error) {
    if (error instanceof LayoutRefusal) return { error: error.code };
    // The map would wait for a layout that never comes and the spec would time out on something
    // else, so it is thrown here as well: the test, or the look, fails with this sentence.
    queueMicrotask(() => {
      throw error;
    });
    throw error;
  }
}

const served = new WeakSet();

/**
 * Gives every document of `page` `window.__askLayoutProgram(base64)`, which a faked runtime answers
 * `open_vault_layout` with. A second call for the same page does nothing.
 * @param {Pick<import("@playwright/test").Page, "exposeFunction">} page
 */
export async function serveLayoutProgram(page) {
  if (served.has(page)) return;
  served.add(page);
  await page.exposeFunction("__askLayoutProgram", answerLayout);
}
