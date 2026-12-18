import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  FLAT_LAYOUTS,
  holdDesktopReads,
  installDesktopRailRuntime,
  refuseDesktopLayouts,
  releaseDesktopReads,
} from "./desktop-rail-arrival-harness";

/**
 * The faked runtime's `open_vault_layout` answers as the app's command does: the wire table's
 * replies byte for byte from the app's own Rust layout, and the command's refusals by code. The
 * page is blank, so only this spec numbers layout requests; the map's own requests are its specs'.
 */

interface WireCase {
  name: string;
  hex: string;
  reply?: { hex: string };
}

const CASES = JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/map-wire-cases.json"), "utf8")) as {
  requests: (WireCase & { request: { view: string; held: object | null }; reply: { hex: string } })[];
  malformedRequests: WireCase[];
};

/** Bytes 6 to 9 of a reply: its duration in microseconds, which the table writes as 0. */
const DURATION_BYTES = [6, 10] as const;
const BLANK = "/layout-probe";
/** No folder is open on the blank page, so its requests carry their graph. */
const CARRIED = CASES.requests.filter(({ request }) => request.held === null);
const NUMBERED = CARRIED.find(({ request }) => request.view !== "model")!;

/** Sends one body through the bridge and settles with the reply's hex, durations zeroed, or the refusal. */
function sendLayout(page: Page, hex: string): Promise<{ reply: string } | { refused: unknown }> {
  return page.evaluate(
    async ({ body, duration }) => {
      const bytes = Uint8Array.from(body.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
      const runtime = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args: unknown): Promise<ArrayBuffer> } })
        .__TAURI_INTERNALS__;
      try {
        const reply = new Uint8Array(await runtime.invoke("open_vault_layout", bytes));
        reply.fill(0, duration[0], duration[1]);
        return { reply: [...reply].map((byte) => byte.toString(16).padStart(2, "0")).join("") };
      } catch (refused) {
        return { refused };
      }
    },
    { body: hex, duration: DURATION_BYTES },
  );
}

/** The same body under another request number, which a reply repeats and nothing else reads. */
function renumbered(hex: string, number: number): string {
  const bytes = Buffer.from(hex, "hex");
  bytes.writeUInt32LE(number, 1);
  return bytes.toString("hex");
}

test.beforeEach(async ({ page }) => {
  await page.route(`**${BLANK}`, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>layout</title>" }));
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto(BLANK);
});

test("every request of the wire table is answered with its reply, byte for byte", async ({ page }) => {
  expect(CARRIED.length, "the wire table lost its requests").toBeGreaterThan(3);
  for (const { name, hex, reply } of CARRIED) {
    // A reload forgets the page's numbers, as the app does, so each case may reuse a number.
    await page.reload();
    expect(await sendLayout(page, hex), name).toEqual({ reply: reply.hex });
  }
});

/** Well formed for the app, which refuses it by another code: the page has no folder open. */
const NO_FOLDER = "a folder no caller holds";

test("every malformed request of the wire table, and a body over 8 MiB, is refused as malformed", async ({ page }) => {
  expect(CASES.malformedRequests.length, "the wire table lost its malformed requests").toBeGreaterThan(3);
  for (const { name, hex } of CASES.malformedRequests) {
    await page.reload();
    expect(await sendLayout(page, hex), name).toEqual({ refused: name === NO_FOLDER ? "stale-open" : "layout-malformed" });
  }
  await page.reload();
  const oversized = await page.evaluate(() => {
    const body = new Uint8Array(8 * 1024 * 1024 + 1);
    body.set([4, 1, 0, 0, 0]);
    return (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args: unknown): Promise<unknown> } }).__TAURI_INTERNALS__
      .invoke("open_vault_layout", body)
      .then(() => "answered", (refused: unknown) => refused);
  });
  expect(oversized).toBe("layout-malformed");
});

test("a number at or below one the page already sent is refused as cancelled", async ({ page }) => {
  const first = NUMBERED;
  expect(await sendLayout(page, renumbered(first.hex, 2))).toEqual({ reply: renumbered(first.reply.hex, 2) });
  expect(await sendLayout(page, renumbered(first.hex, 2))).toEqual({ refused: "cancelled" });
  expect(await sendLayout(page, renumbered(first.hex, 1))).toEqual({ refused: "cancelled" });
  expect(await sendLayout(page, renumbered(first.hex, 3))).toEqual({ reply: renumbered(first.reply.hex, 3) });
});

test("a held layout waits for its release, and a newer request outdates an older one meanwhile", async ({ page }) => {
  const first = NUMBERED;
  await holdDesktopReads(page, [FLAT_LAYOUTS]);
  const older = sendLayout(page, renumbered(first.hex, 1));
  const newer = sendLayout(page, renumbered(first.hex, 2));
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.filter((call) => call.command === "open_vault_layout").length))
    .toBe(2);
  await releaseDesktopReads(page);
  expect(await older).toEqual({ refused: "cancelled" });
  expect(await newer).toEqual({ reply: renumbered(first.reply.hex, 2) });
});

test("a refused layout fails with the command's code until the refusal is lifted", async ({ page }) => {
  const first = NUMBERED;
  await refuseDesktopLayouts(page, "layout-failed");
  expect(await sendLayout(page, renumbered(first.hex, 1))).toEqual({ refused: "layout-failed" });
  await refuseDesktopLayouts(page, null);
  expect(await sendLayout(page, renumbered(first.hex, 2))).toEqual({ reply: renumbered(first.reply.hex, 2) });
});
