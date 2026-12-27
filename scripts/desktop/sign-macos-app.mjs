#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appSigningCommands } from "../lib/macos-artifact/app-signing.mjs";
import { embeddedProfile, entitlementsFor, handSigning, hasHand, profileProblems, readProfile, signedAppProblems } from "../lib/macos-artifact/hand-signing.mjs";
import { MCP_BINARY_NAME } from "../lib/packaging/mcp-binary.mjs";
import { readMacosReleaseNames, resolveMacosExecutable } from "../lib/macos-release-names.mjs";
import { handInside } from "../packaging/build-atlas-hand.mjs";
import { standInProblem } from "../packaging/check-shipped-program.mjs";
import { verifyMcpExactCase } from "../packaging/verify-mcp-binary.mjs";

const root = process.cwd();
const names = readMacosReleaseNames(root);
const { appBundleName } = names;
/**
 * `--dmg` signs **the DMG container itself**.
 *
 * Gatekeeper evaluates the container, so a notarised but unsigned DMG around a
 * signed `.app` is still rejected. Order: sign app → package DMG → sign DMG →
 * notarise → staple.
 *
 * Hardened runtime is not used here. That applies to executing code, and a DMG is a
 * container.
 */
const signDmg = process.argv.includes("--dmg");
const dmgPath = path.join(
  root,
  "src-tauri",
  "target",
  "release",
  "bundle",
  "dmg",
  `${names.releaseAssetName}_${names.version}_${names.arch}.dmg`,
);
const appPath =
  process.env.MACOS_APP_PATH ??
  (signDmg
    ? dmgPath
    : path.join(
        root,
        "src-tauri",
        "target",
        "release",
        "bundle",
        "macos",
        appBundleName,
      ));
const signingIdentity = process.env.APPLE_SIGNING_IDENTITY;

function printHelp() {
  console.log(`Usage: APPLE_SIGNING_IDENTITY="Developer ID Application: ..." pnpm desktop:sign

Signs the helper Atlas Hand, the MCP program and the built macOS .app, with the hardened runtime.

  --adhoc                       Without a certificate.
  --local                       With the certificate ATLAS_LOCAL_SIGNING_IDENTITY names, else ad hoc.

Environment:
  APPLE_SIGNING_IDENTITY        Required codesign identity name or SHA-1 hash.
  ATLAS_LOCAL_SIGNING_IDENTITY  For --local: a certificate you made on this Mac.
  ATLAS_HAND_PROFILE            The provisioning profile, for an app built with ATLAS_MAC_HAND=1.
  MACOS_APP_PATH                Optional .app path. Defaults to the Tauri release bundle.
`);
}

function fail(message) {
  console.error(`[desktop-sign] ${message}`);
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
  });

  if (result.status !== 0) {
    fail(
      [
        `${command} ${args.join(" ")} failed with exit ${result.status}`,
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
  fail("macOS app signing requires macOS because it uses codesign.");
}

if (!fs.existsSync(appPath)) {
  fail(
    signDmg
      ? `missing DMG at ${appPath}; run node scripts/desktop/package-macos-dmg.mjs first.`
      : `missing app bundle at ${appPath}; run pnpm desktop:build:app first.`,
  );
}

/**
 * The identity name is printed on the certificate we just imported, so asking
 * an operator to also type it into a secret is a second chance to get it wrong
 * for no information gained. Derive it, and only fall back to the env var when
 * the keychain holds more than one Developer ID (or none, so the error says
 * what is actually missing).
 */
function resolveSigningIdentity() {
  if (signingIdentity) return signingIdentity;

  const found = spawnSync("security", ["find-identity", "-v", "-p", "codesigning"], {
    encoding: "utf8",
  });
  const identities = (found.stdout ?? "")
    .split("\n")
    .map((line) => line.match(/"(Developer ID Application:[^"]+)"/)?.[1])
    .filter(Boolean);

  if (identities.length === 1) {
    console.log(`[desktop-sign] using the imported identity: ${identities[0]}`);
    return identities[0];
  }
  if (identities.length === 0) {
    fail(
      "no Developer ID Application identity in the keychain — import the certificate first, " +
        "or set APPLE_SIGNING_IDENTITY explicitly.",
    );
  }
  fail(
    `${identities.length} Developer ID identities found; set APPLE_SIGNING_IDENTITY to pick one:\n` +
      identities.map((id) => `  ${id}`).join("\n"),
  );
}

/**
 * `--adhoc` means signing without an identity, not skipping the signature. Tauri's bundle is
 * linker-signed on the binary only, which macOS judges "damaged" (no "Open Anyway") instead of
 * "unidentified developer".
 *
 * `--local` signs with the certificate `ATLAS_LOCAL_SIGNING_IDENTITY` names, one its owner made on this
 * Mac, and ad hoc without one. Atlas and its helper know each other by that certificate, so an app
 * signed ad hoc presses nothing. macOS also keeps the helper's permission over a rebuild only with it.
 */
const localIdentity = process.argv.includes("--local") ? process.env.ATLAS_LOCAL_SIGNING_IDENTITY || "-" : null;
const adhoc = process.argv.includes("--adhoc") || localIdentity === "-";
const identity = adhoc ? "-" : (localIdentity ?? resolveSigningIdentity());

/**
 * Puts the profile into an app that was built with the hand and writes the entitlements it allows, before
 * the app is signed, since the signature covers the profile. Null for every other app, which is signed as it
 * always was.
 */
function handEntitlements() {
  const program = resolveMacosExecutable(appPath, names);
  const { problem, profilePath } = handSigning({
    isInApp: hasHand(program),
    env: process.env,
    isAdhoc: adhoc,
    isTrial: adhoc || localIdentity !== null,
  });
  if (problem) fail(problem);
  // One of an earlier signature would name an entitlement this one does not have.
  if (!profilePath) {
    fs.rmSync(embeddedProfile(appPath), { force: true });
    return null;
  }
  try {
    const bytes = fs.readFileSync(profilePath);
    const profile = readProfile(bytes);
    const problems = profileProblems(profile, names.bundleIdentifier);
    if (problems.length > 0) fail(problems.join("\n  "));
    // Written anew, so that no mark of a download comes along.
    fs.writeFileSync(embeddedProfile(appPath), bytes, { mode: 0o644 });
    const template = fs.readFileSync(path.join(root, "src-tauri", "atlas-with-hand.entitlements"), "utf8");
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-entitlements-"));
    process.on("exit", () => fs.rmSync(folder, { recursive: true, force: true }));
    const file = path.join(folder, "atlas.entitlements");
    fs.writeFileSync(file, entitlementsFor(template, profile, names.bundleIdentifier));
    return file;
  } catch (error) {
    fail(`the provisioning profile at ${profilePath} cannot be used: ${error.message}`);
  }
}

if (!signDmg) {
  const handPath = handInside(appPath);
  if (!fs.existsSync(handPath)) fail(`missing ${handPath}; run pnpm hand:build and build the app again.`);
  const standIn = [path.join(appPath, "Contents"), resolveMacosExecutable(appPath, names)].map(standInProblem).find(Boolean);
  if (standIn) fail(standIn);
}
const entitlements = signDmg ? null : handEntitlements();
const commands = signDmg
  ? // Container signature — the hardened runtime applies to a program, not to a container.
    [["--force", "--timestamp", "--sign", identity, appPath]]
  : appSigningCommands(appPath, identity, { timestamp: !adhoc && localIdentity === null, entitlements });
for (const command of commands) run("codesign", command);
run("codesign", signDmg
  ? ["--verify", "--strict", "--verbose=2", appPath]
  : ["--verify", "--deep", "--strict", "--verbose=2", appPath]);

if (entitlements) {
  const problems = signedAppProblems({ appPath, program: resolveMacosExecutable(appPath, names), identifier: names.bundleIdentifier });
  if (problems.length > 0) fail(`the signed app does not fit what its hand needs:\n  ${problems.join("\n  ")}`);
}

if (!signDmg) {
  const bundledMcp = path.join(appPath, "Contents", "MacOS", MCP_BINARY_NAME);
  try {
    const exactCase = await verifyMcpExactCase({ binaryPath: bundledMcp });
    console.log(
      `[desktop-sign] signed MCP exact-case source address: ` +
        `readme.md ${exactCase.lowercaseAddresses}, README.md ${exactCase.uppercaseAddresses}`,
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

console.log(
  signDmg
    ? `[desktop-sign] signed and verified the DMG container ${appPath} — Gatekeeper needs this in addition to the app signature`
    : adhoc
    ? `[desktop-sign] ad-hoc signed and verified ${appPath} (no Developer ID — Gatekeeper will report an unidentified developer, which is the path the download page documents)`
    : `[desktop-sign] signed and verified ${appPath}`,
);
