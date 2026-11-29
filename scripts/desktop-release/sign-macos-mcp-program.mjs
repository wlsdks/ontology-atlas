#!/usr/bin/env node
/**
 * Signs and notarizes a bare macOS MCP program, the way the app's own copy is: Developer ID, hardened
 * runtime and a secure timestamp, then Apple's notary service. The Apple-silicon program is signed and
 * notarized inside the app; the Intel program is built on its own runner and reaches the `.mcpb`
 * bundle through here. A bare program cannot carry a stapled ticket, so Gatekeeper finds the
 * notarization online by the program's hash.
 *
 *   node scripts/desktop-release/sign-macos-mcp-program.mjs <path to the program>
 *
 * Environment: the imported Developer ID certificate in the keychain (`APPLE_SIGNING_IDENTITY` picks
 * one when there are several) and `NOTARYTOOL_KEY_PATH`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { resolveNotaryAuthentication } from "../lib/desktop-release/notary-credentials.mjs";

/** The one Developer ID Application identity `security find-identity` lists, or why there is not one. */
export function developerIdIdentity(findIdentityOutput, requested) {
  if (requested) return requested;
  const identities = findIdentityOutput
    .split("\n")
    .map((line) => line.match(/"(Developer ID Application:[^"]+)"/)?.[1])
    .filter(Boolean);
  if (identities.length === 1) return identities[0];
  throw new Error(
    identities.length === 0
      ? "no Developer ID Application identity in the keychain; import the certificate first, or set APPLE_SIGNING_IDENTITY."
      : `${identities.length} Developer ID identities found; set APPLE_SIGNING_IDENTITY to pick one.`,
  );
}

/** The commands, in order, that sign `program`, check the signature and notarize it from `archive`. */
export function signingCommands(program, identity, archive, authentication) {
  return [
    ["codesign", ["--force", "--options", "runtime", "--timestamp", "--sign", identity, program]],
    ["codesign", ["--verify", "--strict", "--verbose=2", program]],
    ["ditto", ["-c", "-k", "--keepParent", program, archive]],
    ["xcrun", ["notarytool", "submit", archive, "--wait", ...authentication.args]],
  ];
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", stdio: "pipe" });
  if (result.status !== 0) {
    throw new Error(
      [`${command} ${args[0]} failed with exit ${result.status}`, result.stdout?.trim(), result.stderr?.trim()]
        .filter(Boolean)
        .join("\n"),
    );
  }
  return result.stdout;
}

function main(argv, env) {
  const program = argv.find((arg) => !arg.startsWith("-"));
  if (!program || !fs.existsSync(program)) throw new Error("usage: sign-macos-mcp-program.mjs <path to the program>");
  if (process.platform !== "darwin") throw new Error("signing needs macOS because it uses codesign and notarytool.");
  const authentication = resolveNotaryAuthentication(env);
  const found = spawnSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" });
  const identity = developerIdIdentity(found.stdout ?? "", env.APPLE_SIGNING_IDENTITY);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-mcp-notarize-"));
  try {
    for (const [command, args] of signingCommands(program, identity, path.join(folder, "program.zip"), authentication)) {
      run(command, args);
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  console.log(`[mcp-program-sign] signed and notarized ${program}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`[mcp-program-sign] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
