#!/usr/bin/env node
/**
 * Checks what the build jobs reported before anything is signed: each job may name only the files it
 * builds, each of them once. Reads GitHub's `needs` context from `NEEDS` and writes the lines to
 * attest as `subjects` to `$GITHUB_OUTPUT`; any other report exits 1, so nothing is attested.
 *
 *   NEEDS='<toJSON(needs)>' node scripts/desktop-release/release-files/bind-release-digests.mjs --workflow=<file of the build>
 */
import { appendFileSync, readFileSync } from "node:fs";

import { BUILDS, boundSubjects, parseOptions } from "./release-files.mjs";

const version = process.env.RELEASE_FILES_VERSION || JSON.parse(readFileSync("package.json", "utf8")).version;
const { workflow } = parseOptions(process.argv.slice(2), { workflow: { pattern: /^[\w.-]+$/ } });
const build = Object.values(BUILDS).find(({ file }) => file === workflow);
if (!build) throw new Error(`${workflow} builds no release files`);
const { problems, lines } = boundSubjects(build, JSON.parse(process.env.NEEDS ?? "{}"), version);
if (problems.length > 0) {
  console.error(problems.map((problem) => `[bind-release-digests] ${problem}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `subjects<<SUBJECTS\n${lines.join("\n")}\nSUBJECTS\n`);
}
