#!/usr/bin/env node
/**
 * Whether a signed app fits its hand: where it holds a profile, the entitlement, the profile, the team and the
 * identifier belong together, and the profile has not expired. An app without a profile has no entitlement either.
 * It reads the app and starts nothing, so it is run before such an app is started for the first time.
 *
 *   node scripts/verify-macos/verify-hand-signing.mjs [APP_PATH]      # `pnpm desktop:verify-hand`
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { embeddedProfile, hasHand, signedAppProblems } from "../lib/macos-artifact/hand-signing.mjs";
import { readMacosReleaseNames, resolveMacosExecutable } from "../lib/macos-release-names.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const names = readMacosReleaseNames(root);
const appPath =
  process.argv.slice(2).find((argument) => !argument.startsWith("-")) ??
  path.join(root, "src-tauri", "target", "release", "bundle", "macos", names.appBundleName);

try {
  if (!existsSync(appPath)) throw new Error(`there is no app at ${appPath}`);
  const program = resolveMacosExecutable(appPath, names);
  const problems = signedAppProblems({ appPath, program, identifier: names.bundleIdentifier });
  if (problems.length > 0) throw new Error(problems.join("\n  "));
  const place = existsSync(embeddedProfile(appPath)) ? "out of reach of other programs" : "in the login keychain";
  console.log(`[desktop-verify-hand] ${appPath} ${hasHand(program) ? `keeps the hand's choices ${place}` : "has no hand, no entitlement and no profile"}`);
} catch (error) {
  console.error(`[desktop-verify-hand] ${error.message}`);
  process.exit(1);
}
