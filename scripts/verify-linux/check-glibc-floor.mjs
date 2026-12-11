#!/usr/bin/env node
/**
 * Refuses a Linux release whose programs need a newer glibc than the oldest system it names.
 * Every ELF file under the given folders (the unpacked .deb, .rpm and AppImage) is read with
 * `objdump -T`; an undefined symbol tagged `GLIBC_x.y` is a version that file needs at load time.
 * A static program (the musl MCP program) needs none, and a folder without one ELF file fails,
 * since an empty walk would pass anything.
 *
 *   node scripts/verify-linux/check-glibc-floor.mjs --max=2.35 <folder>...
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);

/** Numeric glibc versions this `objdump -T` listing needs; defined symbols and GLIBC_PRIVATE are not needs. */
function neededGlibcVersions(objdumpText) {
  const versions = new Set();
  for (const line of objdumpText.split("\n")) {
    if (!line.includes("*UND*")) continue;
    for (const match of line.matchAll(/\bGLIBC_(\d+(?:\.\d+)+)\b/g)) versions.add(match[1]);
  }
  return [...versions];
}

function compareVersions(left, right) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

/** One line per file that needs a glibc newer than `max`, naming the newest version it needs. */
export function glibcFloorProblems(listings, max) {
  const problems = [];
  for (const { file, objdumpText } of listings) {
    const newest = neededGlibcVersions(objdumpText).sort(compareVersions).at(-1);
    if (newest && compareVersions(newest, max) > 0) problems.push(`${file} needs GLIBC_${newest}, newer than GLIBC_${max}`);
  }
  return problems;
}

function isElf(file) {
  const descriptor = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(4);
    return fs.readSync(descriptor, head, 0, 4, 0) === 4 && head.equals(ELF_MAGIC);
  } finally {
    fs.closeSync(descriptor);
  }
}

function elfFilesUnder(root) {
  const found = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    if (isElf(file)) found.push(file);
  }
  return found;
}

function readListing(file) {
  const result = spawnSync("objdump", ["-T", file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Error(`could not run objdump: ${result.error.message}`);
  // A static program has no dynamic symbol table, and objdump says so on stderr with status 1.
  if (result.status !== 0 && !/not a dynamic object|no dynamic symbols/i.test(result.stderr)) {
    throw new Error(`objdump -T ${file} failed: ${result.stderr.trim()}`);
  }
  return { file, objdumpText: result.stdout };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const max = argv.find((arg) => arg.startsWith("--max="))?.slice("--max=".length);
  const roots = argv.filter((arg) => !arg.startsWith("--"));
  try {
    if (!max || !/^\d+(?:\.\d+)+$/.test(max)) throw new Error("--max=<glibc version> is required, such as --max=2.35");
    if (roots.length === 0) throw new Error("name at least one unpacked package folder");
    const listings = [];
    for (const root of roots) {
      const files = elfFilesUnder(root);
      if (files.length === 0) throw new Error(`${root} holds no ELF file, so nothing was checked`);
      listings.push(...files.map(readListing));
      console.log(`[glibc-floor] ${root}: ${files.length} ELF files`);
    }
    const problems = glibcFloorProblems(listings, max);
    if (problems.length > 0) {
      for (const problem of problems) console.error(`[glibc-floor] ${problem}`);
      process.exitCode = 1;
    } else {
      console.log(`[glibc-floor] no file needs a glibc newer than ${max}`);
    }
  } catch (error) {
    console.error(`[glibc-floor] ${error.message}`);
    process.exitCode = 1;
  }
}
