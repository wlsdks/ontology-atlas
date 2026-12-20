#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { parseReleaseTag } from "../lib/release-tag.mjs";
import { APP_VERSION_FILE_LIST, readAppVersions, versionMismatches } from "../lib/release-versions.mjs";

const root = process.cwd();

/**
 * A file's text in the working tree, or at `ref` when given: the release workflow runs main's head
 * and checks the tag's commit, which main may have moved past.
 */
function fileReader(ref) {
  if (!ref) {
    return (relativePath) => {
      const absolute = path.join(root, relativePath);
      return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf8") : null;
    };
  }
  return (relativePath) => {
    const shown = spawnSync("git", ["show", `${ref}:${relativePath}`], { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    return shown.status === 0 ? shown.stdout : null;
  };
}

function printHelp() {
  console.log(`Usage: pnpm desktop:release-tag -- --tag=vX.Y.Z|vX.Y.Z-beta.N [--ref=COMMIT] [--github-output]

Fails unless the release tag is vMAJOR.MINOR.PATCH (a stable release) or
vMAJOR.MINOR.PATCH-beta.N with N from 1 (a beta release), and its X.Y.Z matches
every version declaration: package.json, src-tauri/tauri.conf.json,
src-tauri/Cargo.toml and mcp/package.json (the MCP server ships the app's
version, so the registry takes each release). A beta carries no suffix in those files; only the tag does.
It also fails unless /download still derives its version from package.json.
--ref reads those files at a commit or tag instead of the working tree: the
release checks the tag's commit, which main may have moved past.
--github-output appends channel=stable|beta and version=X.Y.Z to $GITHUB_OUTPUT.
In GitHub Actions the tag can also come from GITHUB_REF_NAME.
`);
}

function fail(message) {
  console.error(`[desktop-release-tag] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  let tag = "";
  let ref = "";
  let githubOutput = false;
  for (const arg of argv) {
    if (arg === "--") {
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
    if (arg === "--github-output") {
      githubOutput = true;
      continue;
    }
    if (arg.startsWith("--tag=")) {
      tag = arg.slice("--tag=".length).trim();
      continue;
    }
    if (arg.startsWith("--ref=")) {
      ref = arg.slice("--ref=".length).trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(ref) || ref.includes("..")) fail(`--ref must name a commit or tag, got ${ref || "(empty)"}.`);
      continue;
    }
    fail(`unknown argument: ${arg}`);
  }
  return { tag: tag || (process.env.GITHUB_REF_NAME ?? "").trim(), ref, githubOutput };
}

const { tag, ref, githubOutput } = parseArgs(process.argv.slice(2));
const read = fileReader(ref && `${ref}^{commit}`);
if (ref && read("package.json") === null) fail(`commit ${ref} holds no package.json in this clone; fetch the history that contains it.`);

/**
 * `/download` derives RELEASE_VERSION from package.json through vite.config.ts; this
 * asserts the derivation still exists, because comparing the value with itself proves nothing.
 */
const releaseFacts = read("src/views/download/lib/release/release-facts.ts") ?? "";
const releaseFactsLiteral = releaseFacts.match(/RELEASE_VERSION\s*=\s*["'`]([^"'`]+)["'`]/)?.[1];
const releaseFactsDerived = /RELEASE_VERSION\s*=\s*import\.meta\.env\.ATLAS_PUBLIC_RELEASE_VERSION/.test(
  releaseFacts,
);
const viteConfig = read("vite.config.ts") ?? "";
const viteConfigFeedsVersion = /["']import\.meta\.env\.ATLAS_PUBLIC_RELEASE_VERSION["']\s*:\s*JSON\.stringify\(packageJson\.version\)/.test(
  viteConfig,
);

if (!tag) {
  fail("release tag is required. Pass --tag=vX.Y.Z or set GITHUB_REF_NAME.");
}

if (!tag.startsWith("v")) {
  fail(`release tag must be v-prefixed, got ${tag}.`);
}

let parsedTag;
try {
  parsedTag = parseReleaseTag(tag);
} catch {
  const suffixed = tag.match(/^v(\d+\.\d+\.\d+)[-+]/);
  if (suffixed) {
    fail(
      `release tag ${tag} has a pre-release or build suffix other than -beta.N (N from 1), so tag v${suffixed[1]} instead, or v${suffixed[1]}-beta.1 for a beta release.`,
    );
  }
  fail(`release tag must be vMAJOR.MINOR.PATCH or vMAJOR.MINOR.PATCH-beta.N, got ${tag}.`);
}

const tagVersion = parsedTag.version;
if (releaseFactsLiteral) {
  fail(
    `src/views/download/lib/release/release-facts.ts declares RELEASE_VERSION as the literal "${releaseFactsLiteral}". It must read import.meta.env.ATLAS_PUBLIC_RELEASE_VERSION so the download page cannot state a version the app does not have.`,
  );
}
if (!releaseFactsDerived || !viteConfigFeedsVersion) {
  fail(
    "the download page's RELEASE_VERSION is no longer fed from package.json through vite.config.ts. Restore that chain rather than typing the version again.",
  );
}

const mismatches = versionMismatches(readAppVersions(root, read), tagVersion);

if (mismatches.length > 0) {
  fail(
    `release tag ${tag} does not match macOS app versions: ${mismatches.join(", ")}. Update ${APP_VERSION_FILE_LIST} together before tagging; the download page follows package.json on its own.`,
  );
}

if (githubOutput) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) fail("--github-output needs GITHUB_OUTPUT to name a file.");
  fs.appendFileSync(outputPath, `channel=${parsedTag.channel}\nversion=${parsedTag.version}\n`);
}

console.log(
  `[desktop-release-tag] ${tag} matches package, Tauri, Cargo and MCP server versions, and /download derives its own from package.json (a ${parsedTag.channel} release)`,
);
