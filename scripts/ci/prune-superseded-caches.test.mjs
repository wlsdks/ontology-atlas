import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { supersededCaches } from "./prune-superseded-caches.mjs";

const MAIN = "refs/heads/main";
const OLD_HASH = "319f8031";
const NEW_HASH = "4d627bcc";

// The nine Rust families on main as read on 2026-12-15, each with two lockfile generations.
const FAMILIES = [
  ["v0-rust-linux-app-check-Linux-x64-8bc98e90", 1467025820],
  ["v0-rust-test-rust-windows-Windows_NT-x64-190851ae", 717737886],
  ["v0-rust-test-rust-macos-Darwin-arm64-6d25d486", 660680103],
  ["v0-rust-lint-rust-windows-Windows_NT-x64-190851ae", 461105861],
  ["v0-rust-lint-rust-macos-Darwin-arm64-6d25d486", 436626380],
  ["v0-rust-mcp-program-size-linux-Linux-x64-30e4717d", 248889531],
  ["v0-rust-mcp-program-linux-Linux-x64-30e4717d", 245934299],
  ["v0-rust-test-rust-linux-Linux-x64-8b7e8100", 238196536],
  ["v0-rust-windows-goldens-program-Windows_NT-x64-190851ae", 223182461],
];

const row = (id, key, createdAt, { ref = MAIN, sizeInBytes = 1000 } = {}) => ({ id, ref, key, createdAt, sizeInBytes });

const today = [
  ...FAMILIES.map(([family, size], i) => row(100 + i, `${family}-${OLD_HASH}`, "2026-12-13T22:30:00Z", { sizeInBytes: size })),
  ...FAMILIES.map(([family, size], i) => row(200 + i, `${family}-${NEW_HASH}`, "2026-12-14T19:30:00Z", { sizeInBytes: size })),
  row(300, "playwright-chromium-macOS-1.62.0", "2026-12-12T01:03:31Z", { sizeInBytes: 260841402 }),
  row(301, "mcp-program-Linux-X64-lto-false-cgu-16-3911ccf99ce25737f308778e595bf81e8cc1fed4ac918f957b1634e0c9093221", "2026-12-13T22:28:51Z"),
  row(302, "mcp-program-Linux-X64-lto-false-cgu-16-9d625c65995933948ca25fef1085733117b89209226a54e168de56332a64afea", "2026-12-14T23:44:14Z"),
  row(303, "site-data-macOS-ARM64-946801c936b9f0edfd160aa39cfbcfb1e01f3e3860952b754d3f6a7e5f013382", "2026-12-14T20:45:21Z", { ref: "refs/heads/chore/release-2-15-3" }),
];

const ids = (rows) => rows.map((cache) => cache.id).sort((a, b) => a - b);

test("deletes exactly the older generation of each of today's nine Rust families", () => {
  const superseded = supersededCaches(today);
  assert.deepEqual(ids(superseded), FAMILIES.map((_, i) => 100 + i));
  assert.ok(superseded.every((cache) => cache.key.endsWith(`-${OLD_HASH}`)));
});

test("keeps a family's only row", () => {
  assert.deepEqual(supersededCaches([row(1, `v0-rust-test-rust-linux-Linux-x64-8b7e8100-${OLD_HASH}`, "2026-12-13T00:00:00Z")]), []);
});

test("never deletes main's only row of a family beside newer rows of that family on other refs", () => {
  const family = "v0-rust-test-rust-linux-Linux-x64-8b7e8100";
  const rows = [
    row(1, `${family}-${OLD_HASH}`, "2026-12-13T00:00:00Z"),
    row(2, `${family}-${NEW_HASH}`, "2026-12-14T00:00:00Z", { ref: "refs/pull/999/merge" }),
    row(3, `${family}-${NEW_HASH}`, "2026-12-15T00:00:00Z", { ref: "refs/heads/main2" }),
  ];
  assert.deepEqual(supersededCaches(rows), []);
});

test("never deletes a row on another ref, even beside a newer row of its family on main", () => {
  const key = `v0-rust-test-rust-linux-Linux-x64-8b7e8100-${OLD_HASH}`;
  const rows = [
    row(1, key, "2026-12-13T00:00:00Z", { ref: "refs/heads/feat/x" }),
    row(2, `v0-rust-test-rust-linux-Linux-x64-8b7e8100-${NEW_HASH}`, "2026-12-14T00:00:00Z"),
  ];
  assert.deepEqual(supersededCaches(rows), []);
});

test("never deletes a key of another shape", () => {
  const rows = [
    row(1, "playwright-chromium-macOS-1.62.0", "2026-12-12T00:00:00Z"),
    row(2, "playwright-chromium-macOS-1.62.0", "2026-12-13T00:00:00Z"),
    row(3, "site-data-macOS-ARM64-aaaaaaaa-bbbbbbbb", "2026-12-12T00:00:00Z"),
    row(4, "site-data-macOS-ARM64-aaaaaaaa-cccccccc", "2026-12-13T00:00:00Z"),
    row(5, "v0-rust-test-rust-linux-Linux-x64-8b7e8100", "2026-12-12T00:00:00Z"),
    row(6, "v0-rust-test-rust-linux-Linux-x64-8b7e8100-4D627BCC", "2026-12-13T00:00:00Z"),
    row(7, "v0-rust-test-rust-linux-Linux-x64-8b7e8100-4d627bc", "2026-12-14T00:00:00Z"),
    row(8, "v0-rust-test-rust-linux-Linux-x64-8b7e8100-aaaaaaaa", "2026-12-15T00:00:00Z"),
  ];
  assert.deepEqual(ids(supersededCaches([...rows, ...today.filter((cache) => cache.id >= 300)])), []);
});

test("deletes our compiled crates that a newer commit replaced on main, for the same system alone", () => {
  const [older, newer] = ["1".repeat(40), "2".repeat(40)];
  const rows = [
    row(1, `compiled-crates-Linux-X64-${older}`, "2026-12-24T00:00:00Z"),
    row(2, `compiled-crates-Linux-X64-${newer}`, "2026-12-25T00:00:00Z"),
    row(3, `compiled-crates-macOS-ARM64-${older}`, "2026-12-24T00:00:00Z"),
    row(4, `compiled-crates-Linux-X64-${older}`, "2026-12-24T00:00:00Z", { ref: "refs/pull/999/merge" }),
  ];
  assert.deepEqual(ids(supersededCaches(rows)), [1]);
});

test("deletes the two older rows of a family with three generations", () => {
  const family = "v0-rust-lint-rust-macos-Darwin-arm64-6d25d486";
  const rows = [
    row(1, `${family}-11111111`, "2026-12-11T00:00:00Z"),
    row(2, `${family}-22222222`, "2026-12-12T00:00:00Z"),
    row(3, `${family}-33333333`, "2026-12-13T00:00:00Z"),
  ];
  assert.deepEqual(ids(supersededCaches(rows)), [1, 2]);
});

test("keeps a row whose environment hash no newer row shares, since it is another restore key", () => {
  const rows = [
    row(1, `v0-rust-test-rust-macos-Darwin-arm64-6d25d486-${OLD_HASH}`, "2026-12-13T00:00:00Z"),
    row(2, `v0-rust-test-rust-macos-Darwin-arm64-abcdef01-${NEW_HASH}`, "2026-12-14T00:00:00Z"),
  ];
  assert.deepEqual(supersededCaches(rows), []);
});

test("returns a superseded row once when the list repeats it", () => {
  const family = "v0-rust-mcp-program-linux-Linux-x64-30e4717d";
  const older = row(1, `${family}-${OLD_HASH}`, "2026-12-13T00:00:00Z");
  const rows = [older, { ...older }, row(2, `${family}-${NEW_HASH}`, "2026-12-14T00:00:00Z")];
  assert.deepEqual(ids(supersededCaches(rows)), [1]);
});

test("keeps both rows when they were created at the same time", () => {
  const family = "v0-rust-mcp-program-linux-Linux-x64-30e4717d";
  const rows = [row(1, `${family}-${OLD_HASH}`, "2026-12-14T00:00:00Z"), row(2, `${family}-${NEW_HASH}`, "2026-12-14T00:00:00.000Z")];
  assert.deepEqual(supersededCaches(rows), []);
});

test("keeps a row whose date does not parse, and still judges the others by theirs", () => {
  const family = "v0-rust-mcp-program-linux-Linux-x64-30e4717d";
  const rows = [
    row(1, `${family}-11111111`, "not a date"),
    row(2, `${family}-22222222`, "2026-12-12T00:00:00Z"),
    row(3, `${family}-33333333`, "2026-12-13T00:00:00Z"),
  ];
  assert.deepEqual(ids(supersededCaches(rows)), [2]);
  assert.deepEqual(supersededCaches([row(1, `${family}-11111111`, "not a date"), row(2, `${family}-22222222`, "2026-12-12T00:00:00Z")]), []);
});

/**
 * Runs the CLI against a fake `gh` that lists `caches`, fails to delete the ids in `failIds`, and
 * answers HTTP 404 as gh does for the ids in `goneIds`.
 */
function runCli(args, { caches, failIds = [], goneIds = [], listFails = false }) {
  const dir = mkdtempSync(join(tmpdir(), "prune-superseded-caches-"));
  try {
    const listing = join(dir, "caches.jsonl");
    const calls = join(dir, "calls.log");
    writeFileSync(listing, caches.map((cache) => JSON.stringify({
      id: cache.id, ref: cache.ref, key: cache.key, created_at: cache.createdAt, size_in_bytes: cache.sizeInBytes,
    })).join("\n") + "\n");
    writeFileSync(calls, "");
    const gh = join(dir, "gh");
    writeFileSync(gh, [
      "#!/bin/sh",
      `echo "$*" >> '${calls}'`,
      `if [ "$3" = "DELETE" ]; then`,
      ...failIds.map((id) => `  case "$4" in */${id}) echo 'gh: Server Error (HTTP 500)' >&2; exit 1;; esac`),
      ...goneIds.map((id) => `  case "$4" in */${id}) echo 'gh: Not Found (HTTP 404)' >&2; exit 1;; esac`),
      "  exit 0",
      "fi",
      listFails ? "echo 'HTTP 403' >&2; exit 1" : `cat '${listing}'`,
      "",
    ].join("\n"));
    chmodSync(gh, 0o755);
    const result = spawnSync(process.execPath, ["scripts/ci/prune-superseded-caches.mjs", ...args], {
      encoding: "utf8",
      env: { ...process.env, OATLAS_GH_BIN: gh },
    });
    const deleted = readFileSync(calls, "utf8").split("\n").filter((line) => line.startsWith("api -X DELETE "));
    return { ...result, deleted };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const OLD_BYTES = FAMILIES.reduce((sum, [, size]) => sum + size, 0);

test("a dry run lists what it would delete and the bytes it would free, and deletes nothing", () => {
  const result = runCli(["--repo=owner/name"], { caches: today });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.deleted, []);
  const lines = result.stdout.trim().split("\n");
  assert.equal(lines.filter((line) => line.startsWith("would delete ")).length, 9);
  assert.match(lines.at(-1), new RegExp(`\\(${OLD_BYTES} bytes\\) across 9 caches`));
});

test("--apply deletes each superseded cache by id and reports the total freed", () => {
  const result = runCli(["--repo=owner/name", "--apply"], { caches: today });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.deleted, FAMILIES.map((_, i) => `api -X DELETE repos/owner/name/actions/caches/${100 + i}`));
  assert.match(result.stdout.trim().split("\n").at(-1), new RegExp(`^freed .*\\(${OLD_BYTES} bytes\\) across 9 caches$`));
});

test("--apply tries every deletion after one fails, then exits non-zero", () => {
  const result = runCli(["--repo=owner/name", "--apply"], { caches: today, failIds: [101] });
  assert.equal(result.status, 1);
  assert.equal(result.deleted.length, 9);
  assert.match(result.stderr, /could not delete .*id 101/);
  assert.match(result.stderr, /1 of 9 deletions failed/);
  assert.match(result.stdout, /across 8 caches/);
});

test("--apply counts a cache already gone as neither a failure nor freed space", () => {
  const result = runCli(["--repo=owner/name", "--apply"], { caches: today, goneIds: [101] });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.deleted.length, 9);
  assert.match(result.stdout, /^already gone \S+ \(id 101\)$/m);
  const freedBytes = OLD_BYTES - FAMILIES[1][1];
  assert.match(result.stdout.trim().split("\n").at(-1), new RegExp(`\\(${freedBytes} bytes\\) across 8 caches$`));
});

test("--apply deletes a cache the list repeats only once", () => {
  const result = runCli(["--repo=owner/name", "--apply"], { caches: [...today, today[0]] });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.deleted.length, 9);
});

test("exits non-zero and deletes nothing when the list cannot be read", () => {
  const result = runCli(["--repo=owner/name", "--apply"], { caches: today, listFails: true });
  assert.equal(result.status, 1);
  assert.deepEqual(result.deleted, []);
  assert.match(result.stderr, /HTTP 403/);
});

test("refuses a repository that is not owner/name", () => {
  const result = runCli(["--repo=owner/name/extra", "--apply"], { caches: today });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--repo must use owner\/name format/);
});
