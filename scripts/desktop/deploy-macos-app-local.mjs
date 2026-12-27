#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  compareMacosAppBundleIdentity,
  measureMacosAppBundleIdentity,
} from "../lib/desktop/macos-app-bundle-identity.mjs";
import { MCP_BINARY_NAME } from "../lib/packaging/mcp-binary.mjs";
import { readMacosReleaseNames, resolveMacosExecutable } from "../lib/macos-release-names.mjs";
import { listLocales } from "../i18n/build-messages.mjs";
import { handInside, handProgram } from "../packaging/build-atlas-hand.mjs";
import { verifyMcpExactCase } from "../packaging/verify-mcp-binary.mjs";

const root = process.cwd();
const names = readMacosReleaseNames(root);
const DEFAULT_ROUTE = "/en/topology/";
const DEFAULT_SCREENSHOT = path.join(root, ".tmp", "ontology-atlas-deployed-map.png");
const DEFAULT_WEBVIEW_EVIDENCE = path.join(
  root,
  ".tmp",
  "ontology-atlas-deployed-map.webview.json",
);
const DEFAULT_MIN_WINDOW_SIZE = "1360x840";
const DEFAULT_MIN_WEBVIEW_SIZE = "1400x860";
const DEFAULT_FIXTURE_VAULT = path.join(root, "docs", "ontology");
const PROCESS_EXIT_TIMEOUT_MS = 6000;
const PROCESS_POLL_MS = 250;
const BUNDLE_IDENTIFIER = "dev.jinan.ontology-atlas";

export function clearInstalledWebkitAssetCaches({
  homeDir = os.homedir(),
  bundleIdentifier = BUNDLE_IDENTIFIER,
} = {}) {
  const webkitCacheRoot = path.join(
    homeDir,
    "Library",
    "Caches",
    bundleIdentifier,
    "WebKit",
  );
  const assetCaches = ["NetworkCache", "CacheStorage"].map((name) =>
    path.join(webkitCacheRoot, name),
  );
  const removed = assetCaches.filter((cachePath) => fs.existsSync(cachePath));
  for (const cachePath of removed) {
    fs.rmSync(cachePath, { recursive: true, force: true });
  }
  return removed;
}

function readMacosAppleLanguages() {
  const result = spawnSync("defaults", ["read", "-g", "AppleLanguages"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return result.status === 0 ? result.stdout : "";
}

const DEFAULT_ROUTE_LOCALE = "en";
const TRADITIONAL_CHINESE_SUBTAG = /^(?:hant|tw|hk|mo)$/;

function localeOfTag(tag, locales) {
  const [primary, ...rest] = String(tag).toLowerCase().split(/[-_.@]/);
  if (primary === "zh" && rest.some((part) => TRADITIONAL_CHINESE_SUBTAG.test(part))) return null;
  return locales.includes(primary) ? primary : null;
}

export function resolveDefaultDeployRoute({
  env = process.env,
  appleLanguagesRaw = readMacosAppleLanguages(),
  locales = listLocales(),
} = {}) {
  const others = locales.filter((locale) => locale !== DEFAULT_ROUTE_LOCALE);
  const preferred = String(appleLanguagesRaw || "")
    .toLowerCase()
    .match(/[a-z]{2,3}(?:[-_][a-z0-9]+)*/g) ?? [];
  const preferredLocale = preferred
    .map((tag) => localeOfTag(tag, others))
    .find(Boolean);
  if (preferredLocale) return `/${preferredLocale}/topology/`;

  const envLocale = [
    env.LC_ALL,
    env.LC_MESSAGES,
    env.LANG,
  ].find(Boolean);
  const fromEnv = envLocale ? localeOfTag(envLocale, others) : null;
  return fromEnv ? `/${fromEnv}/topology/` : DEFAULT_ROUTE;
}

function regexEscape(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseDeployMacosAppArgs(argv, defaultRouteOptions = {}) {
  const option = (prefix) => {
    const arg = argv.find((entry) => entry.startsWith(prefix));
    return arg ? arg.slice(prefix.length).trim() : null;
  };

  return {
    skipBuild: argv.includes("--skip-build"),
    leaveRunning: !argv.includes("--no-leave-running"),
    requireScreenshot: argv.includes("--require-screenshot"),
    visualEvidence: !argv.includes("--no-visual-evidence"),
    route: option("--route=") || resolveDefaultDeployRoute(defaultRouteOptions),
    holdMs: Number(option("--hold-ms=") || 12000),
    minWindowSize: option("--min-window-size=") || DEFAULT_MIN_WINDOW_SIZE,
    minWebviewSize: option("--min-webview-size=") || DEFAULT_MIN_WEBVIEW_SIZE,
    screenshotPath: option("--screenshot=") || DEFAULT_SCREENSHOT,
    webviewEvidencePath: option("--webview-evidence=") || DEFAULT_WEBVIEW_EVIDENCE,
    fixtureVaultPath: option("--webview-fixture-vault=") || DEFAULT_FIXTURE_VAULT,
    installPath:
      option("--install-path=") || path.join("/Applications", names.appBundleName),
    builtAppPath:
      option("--built-app=") ||
      path.join(root, "src-tauri", "target", "release", "bundle", "macos", names.appBundleName),
  };
}

export function buildDeployMacosAppPlan(options) {
  const baseVerifyArgs = [
    "desktop:verify-app",
    options.installPath,
    "--kill-existing",
    `--hold-ms=${options.holdMs}`,
    `--require-webview-route=${options.route}`,
    `--webview-fixture-vault=${options.fixtureVaultPath}`,
  ];
  const verifyArgs = [...baseVerifyArgs];
  if (options.visualEvidence || options.requireScreenshot) {
    verifyArgs.push(
      "--require-window",
      `--require-owner-name=${names.appName}`,
      `--min-window-size=${options.minWindowSize}`,
    );
  }
  if (options.visualEvidence && !options.requireScreenshot) {
    verifyArgs.push(`--try-window-screenshot=${options.screenshotPath}`);
  }
  verifyArgs.push(
    `--min-webview-size=${options.minWebviewSize}`,
    `--webview-evidence=${options.webviewEvidencePath}`,
  );
  if (options.requireScreenshot) {
    verifyArgs.splice(
      4,
      0,
      "--require-capturable-window",
      `--window-screenshot=${options.screenshotPath}`,
    );
  }
  if (options.leaveRunning) verifyArgs.push("--leave-running");

  const fallbackVerifyArgs = [
    ...baseVerifyArgs,
    `--min-webview-size=${options.minWebviewSize}`,
    `--webview-evidence=${options.webviewEvidencePath}`,
  ];
  if (options.leaveRunning) fallbackVerifyArgs.push("--leave-running");

  return {
    build: options.skipBuild ? null : ["pnpm", ["desktop:build:app:local"]],
    sign: options.skipBuild ? null : ["pnpm", ["desktop:sign:local"]],
    checkSeal: ["codesign", ["--verify", "--deep", "--strict", options.builtAppPath]],
    quit: ["osascript", ["-e", `tell application "${names.appName}" to quit`]],
    removeInstalled: ["rm", ["-rf", options.installPath]],
    copyInstalled: ["ditto", [options.builtAppPath, options.installPath]],
    verify: ["pnpm", verifyArgs],
    fallbackVerify:
      options.requireScreenshot || (!options.visualEvidence && !options.requireScreenshot)
        ? null
        : ["pnpm", fallbackVerifyArgs],
  };
}

export function summarizeDeployMacosAppEvidence(
  options,
  {
    screenshotExists = fs.existsSync(options.screenshotPath),
    usedFallback = false,
  } = {},
) {
  const screenshot = options.requireScreenshot
    ? screenshotExists
      ? options.screenshotPath
      : `missing-required:${options.screenshotPath}`
    : options.visualEvidence
      ? screenshotExists
        ? options.screenshotPath
        : usedFallback
          ? `unavailable-after-window-fallback:${options.screenshotPath}`
          : `attempted-no-file:${options.screenshotPath}`
      : "not requested";
  const visualEvidence = options.visualEvidence
    ? screenshotExists
      ? options.screenshotPath
      : usedFallback
        ? "unavailable; window/capture verification failed and deterministic WebView fallback passed"
        : "attempted; no screenshot artifact saved"
    : "disabled";
  return {
    screenshot,
    visualEvidence,
    webviewEvidence: options.webviewEvidencePath,
  };
}

function run(command, args, { allowFailure = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0 && !allowFailure) {
    process.exit(result.status ?? 1);
  }
  return result.status ?? 0;
}

function requireInstalledBundleIdentity(expected, installPath, phase) {
  const comparison = compareMacosAppBundleIdentity(expected, installPath);
  if (!comparison.match) {
    console.error(
      `[desktop-deploy-app] ${phase} bundle identity mismatch: ` +
        `${comparison.expectedDigest} != ${comparison.actualDigest}`,
    );
    for (const mismatch of comparison.mismatches.slice(0, 20)) {
      console.error(`  - ${mismatch}`);
    }
    if (comparison.mismatches.length > 20) {
      console.error(`  - +${comparison.mismatches.length - 20} more mismatch(es)`);
    }
    process.exit(1);
  }
  console.log(
    `[desktop-deploy-app] ${phase} bundle identity ${comparison.actualDigest} ` +
      `(${expected.entries.length} entries)`,
  );
}

async function requireInstalledMcpExactCase(installPath, phase) {
  const binaryPath = path.join(installPath, "Contents", "MacOS", MCP_BINARY_NAME);
  try {
    const result = await verifyMcpExactCase({ binaryPath });
    console.log(
      `[desktop-deploy-app] ${phase} installed MCP exact-case source address: ` +
        `readme.md ${result.lowercaseAddresses}, README.md ${result.uppercaseAddresses}`,
    );
  } catch (error) {
    console.error(
      `[desktop-deploy-app] ${phase} installed MCP exact-case probe failed: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function installedProcessPatterns(installPath) {
  const executablePath = resolveMacosExecutable(installPath, names);
  const executableName = path.basename(executablePath);
  return [...new Set([
    executablePath,
    `${installPath}/Contents/MacOS/${executableName}`,
    `\\.app/Contents/MacOS/${regexEscape(executableName)}$`,
    // Only this copy's helper: another copy of Atlas may be working an app with its own.
    regexEscape(handProgram(handInside(installPath))),
  ])];
}

function anyProcessMatches(patterns) {
  return patterns.some((pattern) => {
    const result = spawnSync("pgrep", ["-f", pattern], { stdio: "ignore" });
    return result.status === 0;
  });
}

function waitForNoInstalledProcess(installPath, timeoutMs = PROCESS_EXIT_TIMEOUT_MS) {
  const patterns = installedProcessPatterns(installPath);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!anyProcessMatches(patterns)) return true;
    sleepSync(PROCESS_POLL_MS);
  }
  return !anyProcessMatches(patterns);
}

function forceKillInstalledProcess(installPath) {
  for (const pattern of installedProcessPatterns(installPath)) {
    spawnSync("pkill", ["-f", pattern], { stdio: "ignore" });
  }
}

async function main() {
  const options = parseDeployMacosAppArgs(process.argv.slice(2));
  const plan = buildDeployMacosAppPlan(options);

  if (plan.build) {
    // Chained after a separate build this builds the app a second time.
    console.log("[desktop-deploy-app] building the app first; after a separate build, pass --skip-build.");
    run(plan.build[0], plan.build[1]);
    run(plan.sign[0], plan.sign[1]);
  }
  if (!fs.existsSync(options.builtAppPath)) {
    console.error(`[desktop-deploy-app] missing built app: ${options.builtAppPath}`);
    console.error("[desktop-deploy-app] run without --skip-build or build the app first.");
    process.exit(1);
  }
  // The build signs the program only, and macOS calls such a bundle damaged.
  if (run(plan.checkSeal[0], plan.checkSeal[1], { allowFailure: true }) !== 0) {
    console.error("[desktop-deploy-app] the built app is not sealed; run pnpm desktop:sign:local first.");
    process.exit(1);
  }
  const builtIdentity = measureMacosAppBundleIdentity(options.builtAppPath);

  if (options.visualEvidence || options.requireScreenshot) {
    fs.mkdirSync(path.dirname(options.screenshotPath), { recursive: true });
    fs.rmSync(options.screenshotPath, { force: true });
  }
  run(plan.quit[0], plan.quit[1], { allowFailure: true });
  if (!waitForNoInstalledProcess(options.installPath)) {
    forceKillInstalledProcess(options.installPath);
    if (!waitForNoInstalledProcess(options.installPath)) {
      console.error(
        `[desktop-deploy-app] ${options.installPath} is still running; refusing to replace the app bundle.`,
      );
      process.exit(1);
    }
  }
  const clearedCaches = clearInstalledWebkitAssetCaches();
  if (clearedCaches.length > 0) {
    console.log(
      `[desktop-deploy-app] cleared stale WebKit asset caches: ${clearedCaches.join(", ")}`,
    );
  }
  run(plan.removeInstalled[0], plan.removeInstalled[1]);
  run(plan.copyInstalled[0], plan.copyInstalled[1]);
  requireInstalledBundleIdentity(builtIdentity, options.installPath, "post-copy");
  await requireInstalledMcpExactCase(options.installPath, "post-copy");
  const verifyStatus = run(plan.verify[0], plan.verify[1], {
    allowFailure: plan.fallbackVerify !== null,
  });
  let usedFallback = false;
  if (verifyStatus !== 0) {
    if (!plan.fallbackVerify) process.exit(verifyStatus);
    usedFallback = true;
    console.warn(
      "[desktop-deploy-app] visual/window verification failed; retrying deterministic WebView route verification without macOS window-capture requirements.",
    );
    run(plan.fallbackVerify[0], plan.fallbackVerify[1]);
  }
  requireInstalledBundleIdentity(builtIdentity, options.installPath, "post-launch");
  await requireInstalledMcpExactCase(options.installPath, "post-launch");
  const evidence = summarizeDeployMacosAppEvidence(options, { usedFallback });

  console.log(
    `[desktop-deploy-app] deployed ${options.installPath} and verified ${options.route}; screenshot=${evidence.screenshot}; visualEvidence=${evidence.visualEvidence}; webviewEvidence=${evidence.webviewEvidence}`,
  );
}

if (import.meta.main) {
  await main();
}
