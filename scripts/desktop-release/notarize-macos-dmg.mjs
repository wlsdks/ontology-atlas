#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { readMacosReleaseNames } from "../lib/macos-release-names.mjs";
import { notaryCommands } from "../lib/desktop-release/notary-commands.mjs";
import { resolveNotaryAuthentication } from "../lib/desktop-release/notary-credentials.mjs";
import { formatCommandForLog } from "../lib/desktop-release/redact-command.mjs";
import { releaseChildEnv } from "../lib/desktop-release/release-secret-env.mjs";

const root = process.cwd();
const names = readMacosReleaseNames(root);
const { releaseAssetName, version, arch } = names;
const target =
  process.argv.slice(2).find((arg) => !arg.startsWith("-")) ??
  path.join(
    root,
    "src-tauri",
    "target",
    "release",
    "bundle",
    "dmg",
    `${releaseAssetName}_${version}_${arch}.dmg`,
  );

function printHelp() {
  console.log(`Usage: pnpm desktop:notarize [path/to/file.dmg | path/to/Atlas.app]

Submits the DMG, or an app, to Apple notarization, waits for the result, staples the
ticket, and validates the stapled artifact.

Environment, choose one authentication mode:
  NOTARYTOOL_PROFILE             Stored notarytool keychain profile.

  NOTARYTOOL_KEY_PATH            Path to an App Store Connect .p8 private key.
  APPLE_API_KEY_ID               App Store Connect API key ID.
  APPLE_API_ISSUER_ID            App Store Connect API issuer UUID.

The private key bytes must stay in the 0600 file. Password authentication is
not accepted because notarytool places --password values in process arguments.
`);
}

function fail(message) {
  console.error(`[desktop-notarize] ${message}`);
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    env: releaseChildEnv(process.env),
  });

  if (result.status !== 0) {
    fail(
      [
        `${formatCommandForLog(command, args)} failed with exit ${result.status}`,
        result.stdout?.trim() ? `stdout:\n${result.stdout.trim()}` : null,
        result.stderr?.trim() ? `stderr:\n${result.stderr.trim()}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  return result;
}

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  printHelp();
  process.exit(0);
}

if (process.platform !== "darwin") {
  fail("macOS notarization requires macOS because it uses xcrun notarytool and stapler.");
}

if (!fs.existsSync(target)) {
  fail(`nothing to notarize at ${target}; run pnpm desktop:build first.`);
}

let authentication;
try {
  authentication = resolveNotaryAuthentication(process.env);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-notarize-"));
process.on("exit", () => fs.rmSync(folder, { recursive: true, force: true }));
for (const [command, args] of notaryCommands({ target, archive: path.join(folder, "app.zip"), authentication })) run(command, args);
console.log(`[desktop-notarize] notarized and stapled ${target}`);

if (!target.endsWith(".app")) {
  const checksumPath = `${target}.sha256`;
  const hash = crypto.createHash("sha256").update(fs.readFileSync(target)).digest("hex");
  fs.writeFileSync(checksumPath, `${hash}  ${path.basename(target)}\n`);
  console.log(`[desktop-notarize] refreshed ${checksumPath}`);
}
