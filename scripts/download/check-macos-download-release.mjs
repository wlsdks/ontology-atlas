#!/usr/bin/env node
import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";

import {
  LINUX_UPDATER_PACKAGES,
  LINUX_UPDATER_PLATFORMS,
  releaseCarriesLinuxPackages,
} from "../desktop-release/build-updater-manifest.mjs";
import { LAST_INTEL_VERSION, isAfterLastIntel } from "../lib/last-intel-release.mjs";
import {
  UPDATER_COMMIT_LENGTH,
  isReleaseTag,
  parseReleaseTag,
  splitUpdaterManifestVersion,
} from "../lib/release-tag.mjs";
import { updaterArchiveName } from "./stage-macos-release-assets.mjs";

const DEFAULT_REPO = "wlsdks/ontology-atlas";
const DEFAULT_API_BASE = "https://api.github.com";
const REQUIRED_MACOS_ARCHES = ["aarch64"];
const DMG_NAME_PATTERN = /^ontology-atlas_([^/]+)_(aarch64|x64)\.dmg$/;
const WINDOWS_NAME_PATTERN = /^ontology-atlas_([^/]+)_windows_(x64)-setup\.exe$/;
/** The key an installed Mac app uses to find its own slot in `latest.json`. A Rust target name. */
const MACOS_UPDATER_PLATFORMS = ["darwin-aarch64"];
const MAX_DOWNLOAD_HASH_BYTES = 2 * 1024 * 1024 * 1024;

function printHelp() {
  console.log(`Usage: pnpm desktop:verify-download [--repo=${DEFAULT_REPO}] [--tag=vX.Y.Z] [--allow-draft] [--require-updater [--commit=SHA]]
       pnpm desktop:verify-download -- --tag=vX.Y.Z-beta.N --beta [--allow-draft]

Verifies that a public GitHub Release exposes a reachable Apple Silicon
(aarch64) macOS DMG, exactly one per architecture, and
one Windows x64 setup executable, all with matching .sha256 checksums. A
release that carries any Linux package (.deb, .rpm or .AppImage) must carry
all three for its version, each with a matching .sha256 and a .sig. With
--require-updater it also opens latest.json and
checks that every platform URL points at an archive (and .sig) that actually
exists in this release, that the platforms are exactly darwin-aarch64 plus,
for a release with the Linux packages, linux-x86_64-appimage,
linux-x86_64-deb and linux-x86_64-rpm, and that its version is the release's X.Y.Z, with
--commit also that it ends +<the commit's first ${UPDATER_COMMIT_LENGTH} hex digits>. Draft releases are never accepted because the
hosted landing page cannot serve them as a real user download unless
--allow-draft is explicitly passed for the pre-publish CI gate.
A release GitHub marks as a pre-release is always refused.

--beta verifies a beta release instead, and is the only way to name a
vX.Y.Z-beta.N tag: the release must be a GitHub pre-release, its assets carry
the plain X.Y.Z version, and it must not carry latest.json, so no installed app
is ever offered it. --beta cannot be combined with --require-updater.
`);
}

function parseArgs(argv) {
  const options = {
    repo: DEFAULT_REPO,
    tag: null,
    allowDraft: false,
    requireUpdater: false,
    beta: false,
    commit: null,
  };

  for (const arg of argv) {
    if (arg === "--") {
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
    if (arg === "--allow-draft") {
      options.allowDraft = true;
      continue;
    }
    if (arg === "--require-updater") {
      options.requireUpdater = true;
      continue;
    }
    if (arg === "--beta") {
      options.beta = true;
      continue;
    }
    if (arg.startsWith("--repo=")) {
      options.repo = arg.slice("--repo=".length).trim();
      continue;
    }
    if (arg.startsWith("--tag=")) {
      options.tag = arg.slice("--tag=".length).trim();
      continue;
    }
    if (arg.startsWith("--commit=")) {
      options.commit = arg.slice("--commit=".length).trim();
      continue;
    }
    fail(`unknown argument: ${arg}`);
  }

  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) {
    fail("--repo must use owner/name format.");
  }
  if (options.tag !== null && options.tag.length === 0) {
    fail("--tag must not be empty.");
  }
  if (options.commit !== null) {
    if (!options.requireUpdater) fail("--commit checks latest.json, so it needs --require-updater.");
    if (!/^[0-9a-f]{40}$/.test(options.commit)) fail(`--commit must be a full lowercase 40-hex commit, got ${options.commit}.`);
  }
  if (options.beta) {
    if (options.requireUpdater) {
      fail("--beta and --require-updater ask for opposite things: a beta release carries no latest.json.");
    }
    if (!isReleaseTag(options.tag) || parseReleaseTag(options.tag).channel !== "beta") {
      fail(`--beta needs --tag=vX.Y.Z-beta.N, got ${options.tag ?? "(none)"}.`);
    }
  }
  return options;
}

function fail(message) {
  console.error(`[desktop-download-verify] ${message}`);
  process.exit(1);
}

function apiBase() {
  return (process.env.OATLAS_GITHUB_API_BASE ?? DEFAULT_API_BASE).replace(/\/+$/, "");
}

function githubToken() {
  return (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim();
}

function userAgentHeaders(extra = {}) {
  return {
    "User-Agent": "ontology-atlas-desktop-download-verify",
    ...extra,
  };
}

function githubApiHeaders(extra = {}) {
  const headers = {
    Accept: "application/vnd.github+json",
    ...userAgentHeaders({
      "X-GitHub-Api-Version": "2022-11-28",
    }),
    ...extra,
  };
  const token = githubToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function githubAssetHeaders() {
  return githubApiHeaders({ Accept: "application/octet-stream" });
}

function headersForRedirect(headers, fromUrl, toUrl) {
  if (new URL(fromUrl).origin === new URL(toUrl).origin) return headers;
  const sensitive = new Set(["authorization", "cookie", "proxy-authorization"]);
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !sensitive.has(name.toLowerCase())),
  );
}

function requestRaw(url, { headers = {}, method = "GET", maxBytes = 1024 * 1024, redirects = 5 } = {}) {
  const parsed = new URL(url);
  const client = parsed.protocol === "http:" ? http : https;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return Promise.reject(new Error(`unsupported URL protocol: ${parsed.protocol}`));
  }

  return new Promise((resolve, reject) => {
    const outgoingRequest = client.request(url, { headers, method }, (response) => {
      const statusCode = response.statusCode ?? 0;
      const location = response.headers.location;
      if (statusCode >= 300 && statusCode < 400 && location) {
        response.resume();
        if (redirects <= 0) {
          reject(new Error(`too many redirects while requesting ${url}`));
          return;
        }
        const nextUrl = new URL(location, url).toString();
        requestRaw(nextUrl, {
          headers: headersForRedirect(headers, url, nextUrl),
          method,
          maxBytes,
          redirects: redirects - 1,
        })
          .then(resolve, reject);
        return;
      }

      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          outgoingRequest.destroy(new Error(`response exceeded ${maxBytes} bytes from ${url}`));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        if (statusCode < 200 || statusCode >= 300) {
          reject(
            new Error(
              `${method} ${url} failed with ${statusCode}: ${Buffer.concat(chunks)
                .toString("utf8")
                .slice(0, 500)}`,
            ),
          );
          return;
        }
        resolve({
          statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    outgoingRequest.on("error", reject);
    outgoingRequest.end();
  });
}

function requestJson(url) {
  return requestRaw(url, { headers: githubApiHeaders(), maxBytes: 1024 * 1024 }).then(({ body }) => {
    try {
      return JSON.parse(body.toString("utf8"));
    } catch (error) {
      throw new Error(`GitHub API returned invalid JSON: ${error.message}`);
    }
  });
}

function requestSha256(url, { headers = {}, maxBytes = MAX_DOWNLOAD_HASH_BYTES, redirects = 5 } = {}) {
  const parsed = new URL(url);
  const client = parsed.protocol === "http:" ? http : https;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return Promise.reject(new Error(`unsupported URL protocol: ${parsed.protocol}`));
  }

  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    let size = 0;
    const outgoingRequest = client.request(url, { headers, method: "GET" }, (response) => {
      const statusCode = response.statusCode ?? 0;
      const location = response.headers.location;
      if (statusCode >= 300 && statusCode < 400 && location) {
        response.resume();
        if (redirects <= 0) {
          reject(new Error(`too many redirects while requesting ${url}`));
          return;
        }
        const nextUrl = new URL(location, url).toString();
        requestSha256(nextUrl, {
          headers: headersForRedirect(headers, url, nextUrl),
          maxBytes,
          redirects: redirects - 1,
        })
          .then(resolve, reject);
        return;
      }

      if (statusCode < 200 || statusCode >= 300) {
        response.resume();
        reject(new Error(`GET ${url} failed with ${statusCode}`));
        return;
      }

      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          outgoingRequest.destroy(new Error(`response exceeded ${maxBytes} bytes from ${url}`));
          return;
        }
        hash.update(chunk);
      });
      response.on("end", () => {
        resolve({
          digest: hash.digest("hex"),
          size,
        });
      });
    });
    outgoingRequest.on("error", reject);
    outgoingRequest.end();
  });
}

function isDmgAsset(asset) {
  return (
    asset &&
    typeof asset.name === "string" &&
    DMG_NAME_PATTERN.test(asset.name) &&
    typeof asset.browser_download_url === "string"
  );
}

function isAnyDmgAsset(asset) {
  return (
    asset &&
    typeof asset.name === "string" &&
    asset.name.endsWith(".dmg")
  );
}

function parseDmgName(name) {
  const match = name.match(DMG_NAME_PATTERN);
  if (!match) return null;
  return { version: match[1], arch: match[2] };
}

function isWindowsInstallerAsset(asset) {
  return (
    asset &&
    typeof asset.name === "string" &&
    WINDOWS_NAME_PATTERN.test(asset.name) &&
    typeof asset.browser_download_url === "string"
  );
}

function parseWindowsInstallerName(name) {
  const match = name.match(WINDOWS_NAME_PATTERN);
  if (!match) return null;
  return { version: match[1], arch: match[2] };
}

/** A beta tag's assets carry the plain X.Y.Z, because the promoted release reuses the same bytes. */
function releaseVersionFromTag(tagName) {
  if (typeof tagName !== "string") return null;
  if (isReleaseTag(tagName)) return parseReleaseTag(tagName).version;
  const match = tagName.match(/^v(.+)$/);
  return match ? match[1] : null;
}

function isChecksumFor(asset, artifactName) {
  return (
    asset &&
    typeof asset.name === "string" &&
    asset.name === `${artifactName}.sha256` &&
    typeof asset.browser_download_url === "string"
  );
}

/** A draft is found by its tag in the release list, because the tag endpoint does not return drafts. */
export function isRequestedDraft(release, tag) {
  return release?.tag_name === tag && release?.draft === true;
}

async function findRelease(options) {
  const base = `${apiBase()}/repos/${options.repo}`;
  if (options.tag) {
    try {
      return await requestJson(`${base}/releases/tags/${encodeURIComponent(options.tag)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!options.allowDraft || !/\b404\b/.test(message)) {
        throw error;
      }
      for (let page = 1; page <= 5; page += 1) {
        const releases = await requestJson(`${base}/releases?per_page=20&page=${page}`);
        if (!Array.isArray(releases)) {
          fail("GitHub releases response was not an array.");
        }
        const draftRelease = releases.find((release) => isRequestedDraft(release, options.tag));
        if (draftRelease) return draftRelease;
        if (releases.length < 20) break;
      }
      throw error;
    }
  }
  const releases = await requestJson(`${base}/releases?per_page=20`);
  if (!Array.isArray(releases)) {
    fail("GitHub releases response was not an array.");
  }
  return releases.find((release) => !release?.prerelease && (options.allowDraft || !release?.draft));
}

function assetRequestTarget(asset, release) {
  if (release?.draft && typeof asset.url === "string") {
    return {
      url: asset.url,
      headers: githubAssetHeaders(),
      isDraftApiAsset: true,
    };
  }
  return {
    url: asset.browser_download_url,
    headers: userAgentHeaders(),
    isDraftApiAsset: false,
  };
}

async function verifyReachableAsset(asset, label, release) {
  const target = assetRequestTarget(asset, release);
  if (target.isDraftApiAsset) {
    return;
  }

  const { headers } = await requestRaw(target.url, {
    method: "HEAD",
    headers: target.headers,
    maxBytes: 0,
  }).catch((error) => {
    throw new Error(`${label} asset URL is not reachable: ${error.message}`);
  });

  const contentLength = headers["content-length"];
  if (typeof contentLength === "string" && Number.parseInt(contentLength, 10) === 0) {
    throw new Error(`${label} asset URL returned an empty file.`);
  }

  const contentType = String(headers["content-type"] ?? "").toLowerCase();
  if (label === "DMG" && contentType && !/application\/(x-apple-diskimage|octet-stream)|binary\/octet-stream/.test(contentType)) {
    throw new Error(`${label} asset URL returned unexpected content-type: ${contentType}.`);
  }
  if (
    label === "Windows installer" &&
    contentType &&
    !/application\/(octet-stream|x-msdownload|vnd\.microsoft\.portable-executable)|binary\/octet-stream/.test(contentType)
  ) {
    throw new Error(`${label} asset URL returned unexpected content-type: ${contentType}.`);
  }
  if (label === "checksum" && contentType && !/text\/plain|application\/octet-stream/.test(contentType)) {
    throw new Error(`${label} asset URL returned unexpected content-type: ${contentType}.`);
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function verifyChecksumAsset(checksum, artifactName, release) {
  const target = assetRequestTarget(checksum, release);
  const { body } = await requestRaw(target.url, {
    headers: target.headers,
    maxBytes: 4096,
  });
  const text = body.toString("utf8");
  const expectedLine = new RegExp(`^([a-fA-F0-9]{64})\\s+${escapeRegExp(artifactName)}$`);
  const matchingLine = text
    .split(/\r?\n/)
    .map((line) => line.trim().match(expectedLine))
    .find(Boolean);
  if (!matchingLine) {
    throw new Error(`${checksum.name} does not contain a SHA-256 line for ${artifactName}.`);
  }
  return matchingLine[1].toLowerCase();
}

async function verifyArtifactHash(asset, expectedDigest, release) {
  const target = assetRequestTarget(asset, release);
  const { digest, size } = await requestSha256(target.url, { headers: target.headers });
  if (size === 0) {
    throw new Error(`${asset.name} downloaded as an empty file.`);
  }
  if (digest !== expectedDigest) {
    throw new Error(`${asset.name} SHA-256 ${digest} does not match checksum ${expectedDigest}.`);
  }
}

const options = parseArgs(process.argv.slice(2));
let release;
try {
  release = await findRelease(options);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (options.tag && /\b404\b/.test(message)) {
    fail(
      `release tag ${options.tag} was not found for ${options.repo}. Push the v-prefixed tag and let .github/workflows/release-macos.yml publish the signed, notarized Apple Silicon DMG before running desktop:verify-download.`,
    );
  }
  if (/rate limit exceeded/i.test(message) || /\b403\b/.test(message)) {
    fail(
      "GitHub API request failed or hit a rate limit. Set GITHUB_TOKEN or GH_TOKEN, then rerun desktop:verify-download.",
    );
  }
  fail(message);
}

if (!release) {
  fail(`no ${options.allowDraft ? "release" : "public release"} found for ${options.repo}.`);
}

if (release.draft && !options.allowDraft) {
  fail(`release ${release.tag_name ?? "(unknown tag)"} is a draft and is not downloadable from the hosted landing page.`);
}
const assets = Array.isArray(release.assets) ? release.assets : [];
const releaseChannel = isReleaseTag(release.tag_name) ? parseReleaseTag(release.tag_name).channel : null;

if (options.beta) {
  if (release.tag_name !== options.tag || releaseChannel !== "beta") {
    fail(`release ${release.tag_name ?? "(unknown tag)"} is not the beta release ${options.tag}.`);
  }
  if (release.prerelease !== true) {
    fail(
      `release ${release.tag_name} is not marked as a pre-release on GitHub. A beta release must be one: the hosted updater and the download page skip only pre-releases.`,
    );
  }
  if (assets.some((asset) => asset?.name === "latest.json")) {
    fail(
      `release ${release.tag_name} carries latest.json. A beta release never carries the updater manifest, so no installed app can be offered it; delete the asset and fix the stage that uploaded it.`,
    );
  }
} else {
  if (release.prerelease) {
    fail(
      `release ${release.tag_name ?? "(unknown tag)"} is marked as a pre-release on GitHub. The updater and the download page serve stable releases only; verify a beta release with --beta.`,
    );
  }
  if (releaseChannel === "beta") {
    fail(`release ${release.tag_name} is a beta release; verify it with --beta.`);
  }
}
const unsupportedDmgs = assets
  .filter(isAnyDmgAsset)
  .filter((asset) => !isDmgAsset(asset))
  .map((asset) => asset.name);
if (unsupportedDmgs.length > 0) {
  fail(
    `release ${release.tag_name ?? "(unknown tag)"} has unsupported macOS DMG asset names: ${unsupportedDmgs.join(", ")}. Expected ontology-atlas_<version>_<aarch64|x64>.dmg.`,
  );
}
const dmgs = assets.filter(isDmgAsset);
if (dmgs.length === 0) {
  fail(`release ${release.tag_name ?? "(unknown tag)"} has no supported ontology-atlas_*.dmg asset.`);
}
const parsedDmgs = dmgs.map((dmg) => ({ asset: dmg, ...parseDmgName(dmg.name) }));
const arches = new Set(parsedDmgs.map((dmg) => dmg.arch).filter(Boolean));
const missingArches = REQUIRED_MACOS_ARCHES.filter((arch) => !arches.has(arch));
if (missingArches.length > 0) {
  fail(
    `release ${release.tag_name ?? "(unknown tag)"} is missing macOS DMG assets for: ${missingArches.join(", ")}.`,
  );
}
const duplicateArches = REQUIRED_MACOS_ARCHES
  .map((arch) => ({
    arch,
    assets: parsedDmgs.filter((dmg) => dmg.arch === arch).map((dmg) => dmg.asset.name),
  }))
  .filter((entry) => entry.assets.length > 1);
if (duplicateArches.length > 0) {
  fail(
    `release ${release.tag_name ?? "(unknown tag)"} has duplicate macOS DMG assets for: ${duplicateArches
      .map((entry) => `${entry.arch}=${entry.assets.join("|")}`)
      .join(", ")}. Keep exactly one DMG per architecture.`,
  );
}
const releaseVersion = releaseVersionFromTag(release.tag_name);
if (!releaseVersion) {
  fail(`release ${release.tag_name ?? "(unknown tag)"} must use a v-prefixed tag so DMG versions can be verified.`);
}
if (parsedDmgs.some((dmg) => dmg.arch === "x64") && isAfterLastIntel(releaseVersion)) {
  fail(
    `release ${release.tag_name} carries an Intel (x64) DMG, but v${LAST_INTEL_VERSION.join(".")} was the last Intel build.`,
  );
}
const mismatchedReleaseVersions = parsedDmgs
  .filter((dmg) => dmg.version !== releaseVersion)
  .map((dmg) => `${dmg.arch}=${dmg.version}`);
if (mismatchedReleaseVersions.length > 0) {
  fail(
    `release ${release.tag_name} has macOS DMG versions that do not match the tag version ${releaseVersion}: ${mismatchedReleaseVersions.join(", ")}.`,
  );
}

const windowsInstallers = assets.filter(isWindowsInstallerAsset);
if (windowsInstallers.length !== 1) {
  fail(
    `release ${release.tag_name} must have exactly one ontology-atlas_<version>_windows_x64-setup.exe asset, found ${windowsInstallers.length}.`,
  );
}
const windowsInstaller = windowsInstallers[0];
const parsedWindowsInstaller = parseWindowsInstallerName(windowsInstaller.name);
if (parsedWindowsInstaller.version !== releaseVersion) {
  fail(
    `release ${release.tag_name} has a Windows installer version that does not match the tag version ${releaseVersion}: ${windowsInstaller.name}.`,
  );
}

/**
 * A release carries all three Linux packages or none; whichever it carries decides the feed's
 * platform set. Each package is named for the release version and has its checksum and signature.
 */
const carriesLinux = releaseCarriesLinuxPackages(assets.map((asset) => asset?.name));
const linuxPackages = [];
if (carriesLinux) {
  const expected = LINUX_UPDATER_PLATFORMS.map((platform) => LINUX_UPDATER_PACKAGES[platform].nameFor(releaseVersion));
  const present = assets
    .map((asset) => asset?.name)
    .filter((name) => typeof name === "string" && /\.(?:deb|rpm|AppImage)$/.test(name))
    .sort();
  if (present.join(",") !== [...expected].sort().join(",")) {
    fail(
      `release ${release.tag_name} must carry exactly the three Linux packages ${expected.join(", ")}, or none; found ${present.join(", ")}.`,
    );
  }
  for (const name of expected) {
    const linuxPackage = assets.find((asset) => asset?.name === name);
    const checksum = assets.find((asset) => isChecksumFor(asset, name));
    if (!checksum) fail(`release ${release.tag_name} is missing ${name}.sha256.`);
    if (!assets.some((asset) => asset?.name === `${name}.sig`)) {
      fail(`release ${release.tag_name} is missing ${name}.sig; every installed Linux app refuses an unsigned package.`);
    }
    linuxPackages.push({ asset: linuxPackage, checksum });
  }
}

try {
  for (const dmg of dmgs) {
    const checksum = assets.find((asset) => isChecksumFor(asset, dmg.name));
    if (!checksum) {
      fail(`release ${release.tag_name ?? "(unknown tag)"} is missing ${dmg.name}.sha256.`);
    }
    await verifyReachableAsset(dmg, "DMG", release);
    await verifyReachableAsset(checksum, "checksum", release);
    const expectedDigest = await verifyChecksumAsset(checksum, dmg.name, release);
    await verifyArtifactHash(dmg, expectedDigest, release);
  }
  const windowsChecksum = assets.find((asset) => isChecksumFor(asset, windowsInstaller.name));
  if (!windowsChecksum) {
    fail(`release ${release.tag_name} is missing ${windowsInstaller.name}.sha256.`);
  }
  await verifyReachableAsset(windowsInstaller, "Windows installer", release);
  await verifyReachableAsset(windowsChecksum, "checksum", release);
  const expectedWindowsDigest = await verifyChecksumAsset(
    windowsChecksum,
    windowsInstaller.name,
    release,
  );
  await verifyArtifactHash(windowsInstaller, expectedWindowsDigest, release);
  for (const { asset, checksum } of linuxPackages) {
    await verifyReachableAsset(asset, "Linux package", release);
    await verifyReachableAsset(checksum, "checksum", release);
    await verifyArtifactHash(asset, await verifyChecksumAsset(checksum, asset.name, release), release);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

/**
 * Checks that a file exists where `latest.json` points: a URL off by one character raises no error
 * in the app, the user just sees "up to date" (GitHub replaces spaces in asset names with dots).
 * The platform keys must be exactly the required ones: an extra key is an entry nothing verified,
 * and a bare `linux-x86_64` would hand one Linux format's bytes to another's install.
 */
async function verifyUpdaterManifest() {
  const manifestAsset = assets.find((asset) => asset?.name === "latest.json");
  if (!manifestAsset) {
    fail(
      `release ${release.tag_name ?? "(unknown tag)"} has no latest.json asset. The installed app looks for exactly that file; without it every user silently stays on the old build.`,
    );
  }

  const target = assetRequestTarget(manifestAsset, release);
  const { body } = await requestRaw(target.url, { headers: target.headers, maxBytes: 64 * 1024 });
  let manifest;
  try {
    manifest = JSON.parse(body.toString("utf8"));
  } catch (error) {
    fail(`latest.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }

  let manifestVersion;
  try {
    manifestVersion = splitUpdaterManifestVersion(manifest?.version);
  } catch (error) {
    fail(`latest.json ${error instanceof Error ? error.message : String(error)}`);
  }
  if (manifestVersion.version !== releaseVersion) {
    fail(`latest.json says version ${manifest.version}, not ${release.tag_name}'s ${releaseVersion}.`);
  }
  if (options.commit !== null) {
    const expected = `${releaseVersion}+${options.commit.slice(0, UPDATER_COMMIT_LENGTH)}`;
    if (manifest.version !== expected) {
      fail(
        `latest.json says version ${manifest.version}, not ${expected}: without the release commit an app built from another commit of ${releaseVersion}, such as an earlier beta, is never offered this release.`,
      );
    }
  }

  const assetNames = new Set(assets.map((asset) => asset?.name).filter(Boolean));
  const requiredPlatforms = [...MACOS_UPDATER_PLATFORMS, ...(carriesLinux ? LINUX_UPDATER_PLATFORMS : [])];
  const platformKeys = Object.keys(manifest?.platforms ?? {}).sort();
  if (platformKeys.join(",") !== [...requiredPlatforms].sort().join(",")) {
    fail(
      `latest.json platforms must be exactly ${requiredPlatforms.join(", ")}; found ${platformKeys.join(", ") || "none"}.`,
    );
  }
  const archives = [];
  for (const platform of requiredPlatforms) {
    const entry = manifest?.platforms?.[platform];
    if (!entry?.url || !entry?.signature) {
      fail(`latest.json is missing a url/signature pair for ${platform}.`);
    }
    const archiveName =
      platform in LINUX_UPDATER_PACKAGES
        ? LINUX_UPDATER_PACKAGES[platform].nameFor(releaseVersion)
        : updaterArchiveName(releaseVersion, platform.replace(/^darwin-/, ""));
    const expectedUrl = `https://github.com/${options.repo}/releases/download/${release.tag_name}/${archiveName}`;
    if (entry.url !== expectedUrl) {
      fail(`latest.json ${platform} url is not pinned to ${release.tag_name} as ${expectedUrl}: ${entry.url}`);
    }
    if (!assetNames.has(archiveName)) {
      fail(
        `latest.json ${platform} url points at ${archiveName}, which is not an asset of ${release.tag_name}. GitHub rewrites spaces in asset names, so an archive named with a space never matches the manifest.`,
      );
    }
    if (!assetNames.has(`${archiveName}.sig`)) {
      fail(`release ${release.tag_name} is missing ${archiveName}.sig; the app refuses unsigned update packages.`);
    }
    archives.push(archiveName);
  }
  return archives;
}

let updaterArchives = [];
if (options.requireUpdater) {
  try {
    updaterArchives = await verifyUpdaterManifest();
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

console.log(
  [
    `[desktop-download-verify] ${options.repo} ${release.tag_name} exposes reachable ${release.draft ? "draft" : "public"} ${options.beta ? "beta " : ""}macOS download assets and Windows installer${carriesLinux ? " and Linux packages" : ""}`,
    ...(options.beta ? ["Beta: GitHub pre-release with no latest.json"] : []),
    `DMGs: ${dmgs.map((dmg) => dmg.browser_download_url).join(", ")}`,
    `Windows: ${windowsInstaller.browser_download_url}`,
    ...(carriesLinux ? [`Linux: ${linuxPackages.map(({ asset }) => asset.browser_download_url).join(", ")}`] : []),
    ...(options.requireUpdater ? [`Updater: latest.json → ${updaterArchives.join(", ")}`] : []),
  ].join("\n"),
);
