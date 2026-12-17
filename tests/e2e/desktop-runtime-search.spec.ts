import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import type { OpenVaultIdentity, RankProjectsReply, SearchReply, SimilarTitleReply } from "../../src/shared/lib/open-vault/open-vault-protocol";
import {
  holdDesktopReads,
  installDesktopRailRuntime,
  NAME_SEARCHES,
  refuseDesktopSearches,
  releaseDesktopReads,
} from "./desktop-rail-arrival-harness";

/**
 * The faked runtime's name commands answer as the app's do: the captured questions of
 * `search-parity-fixture.json`, the table the app's own commands are tested against
 * (`src-tauri/src/open_vault/search_tests.rs`), and the commands' refusals by code. The page is
 * blank, so only this spec opens a folder in Rust and numbers requests.
 */

interface ParityPage {
  total: number;
  /** `[position, score, field code, text index]`. */
  rows: [number, number, number | null, number | null][];
}

const FIXTURE = JSON.parse(readFileSync(path.join(process.cwd(), "src/shared/lib/open-vault/search-parity-fixture.json"), "utf8")) as {
  chipKinds: string[];
  resultLimit: number;
  concepts: unknown[];
  documents: unknown[];
  texts: string[];
  queries: { query: string; pages: ParityPage[]; concepts: number[]; documents: number[] }[];
  similar: { title: string; kind: string; found: [number, number] | null }[];
  projectCases: { query: string; layers: { all: [number, number, string, string][] } }[];
  bytesHex: string;
};
const BLANK = "/search-probe";
const DRAWN_KINDS = ["project", "domain", "capability", "element", "other", "unknown"];

type Sent = { command: string; args?: unknown; hex?: string };
type Answered = { ok: unknown } | { refused: unknown };

/**
 * Sends each command in turn through the bridge: `args` as they are and `hex` as bytes. A reply in bytes comes back as a list of numbers.
 */
function send(page: Page, asked: Sent[]): Promise<Answered[]> {
  return page.evaluate(async (commands) => {
    const { invoke } = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
    const answers: ({ ok: unknown } | { refused: unknown })[] = [];
    for (const { command, args, hex } of commands) {
      const body =
        hex !== undefined
          ? Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))
          : args;
      answers.push(
        await invoke(command, body).then(
          (ok) => ({ ok: ok instanceof ArrayBuffer ? [...new Uint8Array(ok)] : ok }),
          (refused: unknown) => ({ refused }),
        ),
      );
    }
    return answers;
  }, asked);
}

async function sendOne(page: Page, asked: Sent): Promise<Answered> {
  return (await send(page, [asked]))[0]!;
}

const snapshot = (): Sent => ({ command: "open_vault_snapshot", hex: FIXTURE.bytesHex });

/** Opens the fixture's folder in the page and answers the identity it is known by. */
async function openFolder(page: Page): Promise<OpenVaultIdentity> {
  const answered = await sendOne(page, snapshot());
  if (!("ok" in answered)) throw new Error(`the snapshot was refused: ${String(answered.refused)}`);
  return answered.ok as OpenVaultIdentity;
}

const search = (identity: OpenVaultIdentity, request: number, query: string, kinds: string[] = DRAWN_KINDS, limit = FIXTURE.resultLimit): Sent => ({
  command: "open_vault_search",
  args: { request: { stamp: { ...identity, request }, query, kinds, projectIds: [], limit } },
});
const filter = (identity: OpenVaultIdentity, request: number, list: string, query: string): Sent => ({
  command: "open_vault_name_filter",
  args: { request: { stamp: { ...identity, request }, list, query } },
});
const similar = (identity: OpenVaultIdentity, request: number, title: string, kind: string): Sent => ({
  command: "open_vault_similar_title",
  args: { request: { stamp: { ...identity, request }, list: "concepts", title, kind } },
});
const ranking = (identity: OpenVaultIdentity, request: number, query: string): Sent => ({
  command: "open_vault_rank_projects",
  args: { request: { stamp: { ...identity, request }, query, limit: FIXTURE.resultLimit } },
});

/** The reply bytes of a filter: the stamp and count as `u32` LE, then a bit per entry. */
function filterReply(identity: OpenVaultIdentity, request: number, count: number, kept: number[]): number[] {
  const head = new Uint8Array(new Uint32Array([identity.openId, identity.revision, request, count]).buffer);
  const bits = new Uint8Array(Math.ceil(count / 8));
  for (const position of kept) bits[position >> 3]! |= 1 << (position & 7);
  return [...head, ...bits];
}

test.beforeEach(async ({ page }) => {
  await page.route(`**${BLANK}`, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>search</title>" }));
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto(BLANK);
});

test("every captured question is answered as the app answers it", async ({ page }) => {
  const identity = await openFolder(page);
  expect(identity).toEqual({ openId: 1, revision: 1 });

  const chip = FIXTURE.chipKinds.indexOf("unknown");
  expect(chip, "the fixture lost the unknown chip").toBeGreaterThanOrEqual(0);
  const pages = FIXTURE.queries.flatMap(({ query, pages: byChips }) => [
    { query, kinds: DRAWN_KINDS, expected: byChips[0]! },
    { query, kinds: ["unknown"], expected: byChips[1 << chip]! },
  ]);
  const searched = await send(page, pages.map(({ query, kinds }, at) => search(identity, at + 1, query, kinds)));
  pages.forEach(({ query, kinds, expected }, at) => {
    const reply = (searched[at] as { ok: SearchReply }).ok;
    const rows = reply.rows.map(({ node, score, matched }) => [node, score, matched?.field, matched?.text]);
    const fields = ["name", "summary", "id"];
    expect(rows, `${query} in ${kinds.join(", ")}`).toEqual(
      expected.rows.map(([node, score, field, text]) => [node, score, field === null ? undefined : fields[field], text === null ? undefined : FIXTURE.texts[text]]),
    );
    expect(reply.total, query).toBe(expected.total);
    expect(reply.stamp).toEqual({ ...identity, request: at + 1 });
  });

  for (const [list, entries] of [["concepts", FIXTURE.concepts], ["documents", FIXTURE.documents]] as const) {
    const filtered = await send(page, FIXTURE.queries.map(({ query }, at) => filter(identity, at + 1, list, query)));
    FIXTURE.queries.forEach((captured, at) => {
      expect(filtered[at], `${list}: ${captured.query}`).toEqual({ ok: filterReply(identity, at + 1, entries.length, captured[list]) });
    });
  }

  const near = await send(page, FIXTURE.similar.map(({ title, kind }, at) => similar(identity, at + 1, title, kind)));
  FIXTURE.similar.forEach(({ title, found }, at) => {
    const reply = (near[at] as { ok: SimilarTitleReply }).ok;
    expect(reply.found ? [reply.found.position, reply.found.score] : null, title).toEqual(found);
  });

  const ranked = await send(page, FIXTURE.projectCases.map(({ query }, at) => ranking(identity, at + 1, query)));
  FIXTURE.projectCases.forEach(({ query, layers }, at) => {
    const reply = (ranked[at] as { ok: RankProjectsReply }).ok;
    expect(reply.rows.map((row) => [row.project, row.score, row.source, row.text]), query).toEqual(layers.all);
  });
});

test("an older number is cancelled within its own kind, and an older revision or open is refused", async ({ page }) => {
  const identity = await openFolder(page);
  const answers = await send(page, [
    filter(identity, 2, "concepts", "atlas"),
    filter(identity, 2, "concepts", "atlas"),
    filter(identity, 1, "documents", "atlas"),
    search(identity, 1, "atlas"),
    ranking(identity, 1, "ledger"),
    ranking(identity, 1, "ledger"),
  ]);
  expect(answers.map((answer) => ("ok" in answer ? "answered" : answer.refused))).toEqual([
    "answered", "cancelled", "answered", "answered", "answered", "cancelled",
  ]);

  // Bytes 1 to 4 hold the open a snapshot continues: the same one is its next revision.
  const continued = (openId: number): Sent => ({ command: "open_vault_snapshot", hex: `${FIXTURE.bytesHex.slice(0, 2)}${openId.toString(16).padStart(2, "0")}000000${FIXTURE.bytesHex.slice(10)}` });
  expect(await sendOne(page, continued(1))).toEqual({ ok: { openId: 1, revision: 2 } });
  expect(await sendOne(page, continued(7))).toEqual({ refused: "stale-open" });
  expect(await sendOne(page, search(identity, 2, "atlas"))).toEqual({ refused: "stale-revision" });
  expect(await openFolder(page)).toEqual({ openId: 2, revision: 1 });
  expect(await sendOne(page, search({ openId: 1, revision: 2 }, 3, "atlas"))).toEqual({ refused: "stale-open" });
  // A new open numbers its requests afresh.
  expect(await sendOne(page, search({ openId: 2, revision: 1 }, 1, "atlas"))).toHaveProperty("ok");
});

test("a change makes the next revision of the one it names, and any other is refused with that one whole", async ({ page }) => {
  const shared = JSON.parse(readFileSync(path.join(process.cwd(), "src/shared/lib/open-vault/snapshot-fixture.json"), "utf8")) as {
    bytesHex: string;
    change: { bytesHex: string; after: { nodeIds: string[] } };
  };
  const u32 = (value: number) => `${value.toString(16).padStart(2, "0")}000000`;
  /** The fixtures name open 3; byte 0 is the format, kept from the fixture, then the open, then a change's base revision. */
  const whole = (openId: number): Sent => ({ command: "open_vault_snapshot", hex: `${shared.bytesHex.slice(0, 2)}${u32(openId)}${shared.bytesHex.slice(10)}` });
  const change = (openId: number, revision: number, cut = 0): Sent => {
    const rest = shared.change.bytesHex.slice(18);
    return { command: "open_vault_snapshot", hex: `${shared.change.bytesHex.slice(0, 2)}${u32(openId)}${u32(revision)}${rest.slice(0, rest.length - 2 * cut)}` };
  };
  const found = async (revision: number, request: number) => {
    const answered = await sendOne(page, search({ openId: 1, revision }, request, "ledger"));
    return (answered as { ok: SearchReply }).ok.rows.map((row) => row.node);
  };

  expect(await sendOne(page, change(1, 1))).toEqual({ refused: "stale-open" });
  expect(await sendOne(page, whole(0))).toEqual({ ok: { openId: 1, revision: 1 } });
  expect(await found(1, 1)).toEqual([]);
  expect(await send(page, [change(2, 1), change(1, 2), change(1, 1, 1)])).toEqual([
    { refused: "stale-open" },
    { refused: "stale-revision" },
    { refused: "snapshot-malformed" },
  ]);
  expect(await found(1, 2)).toEqual([]);

  expect(await sendOne(page, change(1, 1))).toEqual({ ok: { openId: 1, revision: 2 } });
  expect(await found(2, 3)).toEqual([shared.change.after.nodeIds.indexOf("elements/ledger")]);
  expect(await sendOne(page, change(1, 1))).toEqual({ refused: "stale-revision" });
});

test("a body or query past its limit is refused as malformed before it takes a number", async ({ page }) => {
  const identity = await openFolder(page);
  const long = "a".repeat(4097);
  expect(
    await send(page, [
      filter(identity, 5, "concepts", long),
      similar(identity, 5, long, "domain"),
      ranking(identity, 5, long),
      { command: "open_vault_snapshot", hex: "030000" },
    ]),
  ).toEqual([
    { refused: "search-malformed" },
    { refused: "search-malformed" },
    { refused: "search-malformed" },
    { refused: "snapshot-malformed" },
  ]);
  const rows = (await send(page, [filter(identity, 1, "concepts", "a"), similar(identity, 1, "a", "domain"), ranking(identity, 1, "a"), search(identity, 1, "", DRAWN_KINDS, 5000)])) as { ok: SearchReply }[];
  expect(rows.map((answer) => "ok" in answer)).toEqual([true, true, true, true]);
  expect(rows[3]!.ok.rows).toHaveLength(Math.min(200, rows[3]!.ok.total));
});

test("a held search waits for its release, and a newer one or a new folder outdates it meanwhile", async ({ page }) => {
  const identity = await openFolder(page);
  await holdDesktopReads(page, NAME_SEARCHES);
  const older = sendOne(page, search(identity, 1, "atlas"));
  const newer = sendOne(page, search(identity, 2, "atlas"));
  const asked = (count: number) =>
    expect
      .poll(() => page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls.filter((call) => call.command === "open_vault_search").length))
      .toBe(count);
  await asked(2);
  await releaseDesktopReads(page);
  expect(await older).toEqual({ refused: "cancelled" });
  expect(await newer).toHaveProperty("ok");

  await holdDesktopReads(page, NAME_SEARCHES);
  const ofOldFolder = sendOne(page, search(identity, 3, "atlas"));
  await asked(3);
  await openFolder(page);
  await releaseDesktopReads(page);
  expect(await ofOldFolder).toEqual({ refused: "cancelled" });
});

test("a refused search fails with the command's code until the refusal is lifted", async ({ page }) => {
  const identity = await openFolder(page);
  await refuseDesktopSearches(page, "search-failed");
  expect(await send(page, [search(identity, 1, "atlas"), filter(identity, 1, "documents", "atlas"), ranking(identity, 1, "ledger")])).toEqual([
    { refused: "search-failed" },
    { refused: "search-failed" },
    { refused: "search-failed" },
  ]);
  await refuseDesktopSearches(page, null);
  expect(await sendOne(page, search(identity, 2, "atlas"))).toHaveProperty("ok");
});
