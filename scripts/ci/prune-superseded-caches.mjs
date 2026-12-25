#!/usr/bin/env node
/**
 * Deletes the Rust caches on `main` that a newer entry of the same job has replaced, so GitHub's
 * 10 GB cache limit never makes its own least-recently-used choice about what to evict (it may take
 * an entry a job still wants). Only `main` saves Rust caches (`checks.yml`), and a lockfile or
 * toolchain change leaves the old generation behind beside the new one.
 *
 *   node scripts/ci/prune-superseded-caches.mjs [--repo=owner/name] [--apply]
 *
 * Without `--apply` it prints what it would delete and the space that would free, and deletes
 * nothing. With `--apply` it deletes each superseded cache by id, counts one already deleted (HTTP
 * 404) as gone, and exits non-zero when the list cannot be read or another deletion fails (after
 * trying the rest). A generation whose environment hash went stale is left to GitHub's 7-day expiry. `.github/workflows/cache-prune.yml`
 * runs it on a schedule.
 */
import { spawnSync } from "node:child_process";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
export const MAIN_REF = "refs/heads/main";

/**
 * A Rust cache key: `v0-rust-<name>-<environment hash8>-<lockfile hash8>`. The family, the first
 * capture, is rust-cache's own restore key, which holds the environment hash: only a newer row of
 * the same environment can serve the job. Our own crates (`compiled-crates-<system>-<commit>`) are the
 * same: a pull request takes the newest. Every other key shape is never touched.
 */
export const RUST_CACHE_KEY = /^(v0-rust-.+-[0-9a-f]{8}(?=-[0-9a-f]{8}$)|compiled-crates-.+(?=-[0-9a-f]{40}$))-[0-9a-f]+$/;

/**
 * The rows on `main` whose Rust family holds a newer row on `main`, each id once. In each family the
 * newest row by `createdAt` stays; a row tied with the newest, or whose date does not parse, also
 * stays. One pass groups rows into families, then each family is scanned once for its newest time: O(n).
 *
 * @param {Array<{ id: number, ref: string, key: string, createdAt: string, sizeInBytes: number }>} caches
 * @returns {typeof caches}
 */
export function supersededCaches(caches) {
  const newestByFamily = new Map();
  const familyOf = new Map();
  for (const row of caches) {
    if (row.ref !== MAIN_REF) continue;
    const family = RUST_CACHE_KEY.exec(row.key)?.[1];
    if (family === undefined) continue;
    familyOf.set(row, family);
    const time = Date.parse(row.createdAt);
    if (Number.isNaN(time)) continue;
    newestByFamily.set(family, Math.max(newestByFamily.get(family) ?? -Infinity, time));
  }
  const seenIds = new Set();
  return caches.filter((row) => {
    const family = familyOf.get(row);
    if (family === undefined || seenIds.has(row.id)) return false;
    const time = Date.parse(row.createdAt);
    if (Number.isNaN(time) || time >= newestByFamily.get(family)) return false;
    seenIds.add(row.id);
    return true;
  });
}

function parseArgs(argv) {
  const options = { repo: DEFAULT_REPO, apply: false };
  for (const arg of argv) {
    if (arg.startsWith("--repo=")) options.repo = arg.slice("--repo=".length);
    else if (arg === "--apply") options.apply = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) throw new Error("--repo must use owner/name format.");
  return options;
}

function gh(args) {
  const result = spawnSync(process.env.OATLAS_GH_BIN || "gh", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) {
    throw new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${(result.error?.message ?? result.stderr ?? "").trim()}`);
  }
  return result.stdout;
}

function listCaches(repo) {
  return gh(["api", "--paginate", `repos/${repo}/actions/caches?per_page=100`, "--jq", ".actions_caches[]"])
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line))
    .map((row) => ({ id: row.id, ref: row.ref, key: row.key, createdAt: row.created_at, sizeInBytes: row.size_in_bytes }));
}

const mib = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
const describe = (row) => `${row.key} (id ${row.id}, ${mib(row.sizeInBytes)}, created ${row.createdAt})`;

function main() {
  let options;
  let superseded;
  try {
    options = parseArgs(process.argv.slice(2));
    superseded = supersededCaches(listCaches(options.repo));
  } catch (error) {
    console.error(`[prune-superseded-caches] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }
  if (!options.apply) {
    for (const row of superseded) console.log(`would delete ${describe(row)}`);
    const bytes = superseded.reduce((sum, row) => sum + row.sizeInBytes, 0);
    console.log(`would free ${mib(bytes)} (${bytes} bytes) across ${superseded.length} caches; nothing deleted without --apply`);
    return;
  }
  let freed = 0;
  let deleted = 0;
  let failed = 0;
  for (const row of superseded) {
    try {
      gh(["api", "-X", "DELETE", `repos/${options.repo}/actions/caches/${row.id}`]);
      freed += row.sizeInBytes;
      deleted += 1;
      console.log(`deleted ${describe(row)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // gh prints `(HTTP 404)` for a cache already deleted by another run or by GitHub's eviction.
      if (/\(HTTP 404\)/.test(message)) {
        console.log(`already gone ${row.key} (id ${row.id})`);
        continue;
      }
      failed += 1;
      console.error(`[prune-superseded-caches] could not delete ${row.key} (id ${row.id}): ${message}`);
    }
  }
  console.log(`freed ${mib(freed)} (${freed} bytes) across ${deleted} caches`);
  if (failed > 0) {
    console.error(`[prune-superseded-caches] ${failed} of ${superseded.length} deletions failed`);
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main();
}
