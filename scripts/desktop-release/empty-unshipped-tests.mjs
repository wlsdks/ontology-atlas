#!/usr/bin/env node
/**
 * Empties, in the checkout of a release build, every test file a later commit may change without a new
 * build (`later-changes.mjs`), so no step of the build can put one's words into a shipped file. The
 * files stay, since a Cargo manifest may name one. It changes the checkout, so it runs in CI alone.
 */
import { spawnSync } from "node:child_process";
import { lstatSync, truncateSync } from "node:fs";

import { UNTOUCHED_BY } from "./later-changes.mjs";

export function emptyUnshippedTests() {
  const listed = spawnSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  const files = listed.stdout.split("\0").filter((file) => file && UNTOUCHED_BY.releaseFiles(file) && lstatSync(file).isFile());
  if (files.length === 0) throw new Error("no test file was found, so nothing shows that the build reads none");
  for (const file of files) truncateSync(file);
  return files.length;
}

if (import.meta.main) {
  if (!process.env.CI) throw new Error("this empties the checkout's tests; it runs only in CI");
  console.log(`[empty-unshipped-tests] emptied ${emptyUnshippedTests()} test files`);
}
