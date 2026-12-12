#!/usr/bin/env node
/**
 * Fills `/download`'s release facts (each installer's size, SHA-256, build record) from the real
 * published GitHub Release, and the shared Linux-shipped flag the app layout reads. `--check`
 * regenerates both in memory and compares them with the committed modules, since the workflow
 * cannot push to protected `main`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseSha256Checksum } from "../lib/macos-artifact/macos-checksum.mjs";
import { isReleaseTag, parseReleaseTag } from "../lib/release-tag.mjs";
import { LINUX_UPDATER_PACKAGES } from "../desktop-release/build-updater-manifest.mjs";
import { RELEASE_FACTS_FILES } from "./release-facts-files.mjs";

const ROOT = process.cwd();
/** The page's facts, and the Linux flag the app layout reads without the download view's messages. */
const [FACTS_FILE, PLATFORMS_FILE] = RELEASE_FACTS_FILES;
const OUTPUT_PATH = path.join(ROOT, FACTS_FILE);
const REPOSITORY = "wlsdks/ontology-atlas";
const RELEASES_URL = `https://github.com/${REPOSITORY}/releases`;
const DMG_NAME_PATTERN = /^ontology-atlas_(?<version>[^_]+)_(?<arch>aarch64)\.dmg$/;
const WINDOWS_NAME_PATTERN = /^ontology-atlas_(?<version>[^_]+)_windows_(?<arch>x64)-setup\.exe$/;
/** The page's Linux formats, in its order, under the public names the release workflow stages. */
const LINUX_FORMATS = [
  { format: "deb", updaterKey: "linux-x86_64-deb" },
  { format: "rpm", updaterKey: "linux-x86_64-rpm" },
  { format: "appimage", updaterKey: "linux-x86_64-appimage" },
].map(({ format, updaterKey }) => ({ format, ...LINUX_UPDATER_PACKAGES[updaterKey] }));

function fail(message) {
  console.error(`[download-release-facts] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  let tag = "";
  let unpublished = false;
  let allowDraft = false;
  let allowMissingWindows = false;
  let check = false;
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      console.log(
        `Usage: pnpm download:release-facts [-- --tag=vX.Y.Z] [--unpublished] [--allow-draft] [--allow-missing-windows] [--check]\n\n` +
          `--check writes nothing. It regenerates the module for the newest published\n` +
          `stable release (or --tag) and fails when the committed file differs, so a release\n` +
          `whose facts were never applied cannot ship quietly.\n\n` +
          `The page names stable releases only: a vX.Y.Z-beta.N tag or a release GitHub marks\n` +
          `as a pre-release is refused, and no flag accepts one.\n`,
      );
      process.exit(0);
    }
    if (arg === "--unpublished") {
      unpublished = true;
      continue;
    }
    if (arg === "--allow-draft") {
      allowDraft = true;
      continue;
    }
    if (arg === "--allow-missing-windows") {
      allowMissingWindows = true;
      continue;
    }
    if (arg === "--check") {
      check = true;
      continue;
    }
    if (arg.startsWith("--tag=")) {
      tag = arg.slice("--tag=".length).trim();
      continue;
    }
    fail(`unknown argument: ${arg}`);
  }
  return { tag, unpublished, allowDraft, allowMissingWindows, check };
}

function defaultTag() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  return `v${pkg.version}`;
}

function isStableTag(tagName) {
  return isReleaseTag(tagName) && parseReleaseTag(tagName).channel === "stable";
}

/**
 * The newest published stable release. Drafts, GitHub pre-releases and beta tags are skipped, so a
 * beta published after the last stable release changes nothing this check compares. `--check`
 * cannot default to the package version, because between a version bump and its release the
 * repository is ahead of every published build.
 */
function newestStableTag(releases) {
  if (!Array.isArray(releases)) return "";
  const stable = releases.find(
    (release) => release?.draft === false && release?.prerelease === false && isStableTag(release?.tag_name),
  );
  return stable?.tag_name ?? "";
}

function latestPublishedTag() {
  const listed = gh([
    "api",
    `repos/${REPOSITORY}/releases?per_page=50`,
    "--jq",
    "[.[] | {tag_name, draft, prerelease}]",
  ]);
  let releases;
  try {
    releases = JSON.parse(listed);
  } catch (error) {
    fail(`the release list is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const tagName = newestStableTag(releases);
  if (!tagName) {
    fail(`${REPOSITORY} has no published stable release to compare against.`);
  }
  return tagName;
}

function gh(args) {
  try {
    return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  } catch (error) {
    const stderr = typeof error?.stderr === "string" ? error.stderr.trim() : "";
    fail(`gh ${args.join(" ")} failed${stderr ? `: ${stderr}` : ""}`);
    return "";
  }
}

/**
 * The workflow uploads `<dmg>.sha256` beside every DMG, in `shasum` output
 * form (`<hash>  <filename>`). Taking the hash from that published asset —
 * rather than recomputing it locally — means the page shows exactly the
 * checksum a user verifies against.
 */
function sha256FromChecksumAsset(assetId, expectedFilename) {
  const body = gh([
    "api",
    `repos/${REPOSITORY}/releases/assets/${assetId}`,
    "-H",
    "Accept: application/octet-stream",
  ]);
  try {
    return parseSha256Checksum(body, { expectedFilename }).checksum;
  } catch (error) {
    fail(
      `checksum asset ${assetId} is invalid: ${error instanceof Error ? error.message : String(error)}`,
    );
    return "";
  }
}

/**
 * The published `.sha256` hash, refused when GitHub's own digest of the uploaded file disagrees: the
 * page would send every visitor's check to a false alarm. A macOS or Windows asset GitHub gives no
 * digest for keeps the `.sha256` alone, since releases before GitHub kept digests have none; a
 * Linux file, first shipped after, must have one (`requireDigest`).
 */
function verifiedSha256(asset, checksumAsset, { requireDigest = false } = {}) {
  const sha256 = sha256FromChecksumAsset(checksumAsset.id, asset.name);
  const digest = typeof asset.digest === "string" && asset.digest.startsWith("sha256:") ? asset.digest.slice("sha256:".length) : "";
  if (!digest && requireDigest) {
    fail(`GitHub holds no sha256 digest for ${asset.name}, so its .sha256 cannot be checked against the uploaded file.`);
  }
  if (digest && digest !== sha256) {
    fail(`${asset.name}.sha256 says ${sha256}, but GitHub's digest of ${asset.name} is ${digest}.`);
  }
  return sha256;
}

/**
 * Whether GitHub holds a build record (artifact attestation) for a file's digest: true or false
 * from the API's own answer, where 404 means none exists; null when the lookup itself failed, so
 * the page claims neither a record nor its absence.
 */
function readBuildRecord(sha256) {
  try {
    const answer = execFileSync("gh", ["api", `repos/${REPOSITORY}/attestations/sha256:${sha256}`, "--jq", ".attestations | length"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const count = Number(answer.trim());
    return Number.isInteger(count) ? count > 0 : null;
  } catch (error) {
    const stderr = typeof error?.stderr === "string" ? error.stderr : "";
    return /\(HTTP 404\)/.test(stderr) ? false : null;
  }
}

/** One asset's facts plus its build record, failing a check whose record could not be read. */
function withBuildRecord(asset) {
  const attested = readBuildRecord(asset.sha256);
  if (attested === null) {
    if (check) fail(`could not read GitHub's build record for ${asset.fileName}; run the check again.`);
    console.warn(`[download-release-facts] build record for ${asset.fileName} unreadable; the page will not state one`);
    return asset;
  }
  return { ...asset, attested };
}

function attestedLine(asset, label) {
  if (asset.attested === undefined) return "";
  if (typeof asset.attested !== "boolean") fail(`${label} must be a boolean.`);
  return `\n      attested: ${asset.attested},`;
}

function stringLiteral(value, label) {
  if (typeof value !== "string") {
    fail(`${label} must be a string.`);
  }
  return JSON.stringify(value);
}

function sizeLiteral(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail(`${label} must be a non-negative safe integer.`);
  }
  return String(value);
}

function renderModule(release) {
  const assets = release.assets
    .map(
      (asset) => `    {
      arch: ${stringLiteral(asset.arch, "macOS asset architecture")},
      fileName: ${stringLiteral(asset.fileName, "macOS asset filename")},
      sizeBytes: ${sizeLiteral(asset.sizeBytes, "macOS asset size")},
      sha256: ${stringLiteral(asset.sha256, "macOS asset checksum")},
      downloadUrl: ${stringLiteral(asset.downloadUrl, "macOS asset download URL")},${attestedLine(asset, "macOS asset build record")}
    },`,
    )
    .join("\n");
  const windowsAssets = release.windowsAssets
    .map(
      (asset) => `    {
      arch: ${stringLiteral(asset.arch, "Windows asset architecture")},
      fileName: ${stringLiteral(asset.fileName, "Windows asset filename")},
      sizeBytes: ${sizeLiteral(asset.sizeBytes, "Windows asset size")},
      sha256: ${stringLiteral(asset.sha256, "Windows asset checksum")},
      downloadUrl: ${stringLiteral(asset.downloadUrl, "Windows asset download URL")},${attestedLine(asset, "Windows asset build record")}
      signed: false,
    },`,
    )
    .join("\n");
  const linuxAssets = release.linuxAssets
    .map(
      (asset) => `    {
      format: ${stringLiteral(asset.format, "Linux asset format")},
      fileName: ${stringLiteral(asset.fileName, "Linux asset filename")},
      sizeBytes: ${sizeLiteral(asset.sizeBytes, "Linux asset size")},
      sha256: ${stringLiteral(asset.sha256, "Linux asset checksum")},
      downloadUrl: ${stringLiteral(asset.downloadUrl, "Linux asset download URL")},${attestedLine(asset, "Linux asset build record")}
    },`,
    )
    .join("\n");

  return `// Generated by \`pnpm download:release-facts\` — do not edit by hand.
//
// Source of truth: the published GitHub Release for the tag below. The
// generator reads each desktop asset's real byte size and download URL, and
// its real SHA-256 from the sibling \`.sha256\` asset that the release workflow
// uploads, and whether GitHub holds a build record for that digest. Nothing
// here is hand-typed, so \`/download\` can state a size, a checksum and a
// build record without inventing any of them.
//
// \`published: false\` is the honest pre-release state: the page then says the
// build is not out yet instead of rendering placeholder facts. Re-run the
// generator after the release publishes and commit the result.

export interface MacosReleaseAsset {
  readonly arch: 'aarch64';
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly downloadUrl: string;
  /** Whether GitHub holds a build record for this digest; absent when the lookup failed. */
  readonly attested?: boolean;
}

export interface MacosRelease {
  readonly published: boolean;
  /**
   * Whether this release is a **candidate** rather than a final one. The page says
   * so rather than hiding it: that a build passed the same signing and
   * notarisation path but has not been widely used yet is something the person
   * downloading needs to know beforehand.
   */
  readonly prerelease: boolean;
  readonly tag: string;
  readonly publishedAt: string | null;
  readonly releaseUrl: string;
  readonly assets: readonly MacosReleaseAsset[];
}

export interface WindowsReleaseAsset {
  readonly arch: 'x64';
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly downloadUrl: string;
  /** Whether GitHub holds a build record for this digest; absent when the lookup failed. */
  readonly attested?: boolean;
  /** Authenticode status verified by the Windows release job. */
  readonly signed: false;
}

export interface WindowsRelease {
  readonly published: boolean;
  readonly prerelease: boolean;
  readonly tag: string;
  readonly publishedAt: string | null;
  readonly releaseUrl: string;
  readonly assets: readonly WindowsReleaseAsset[];
}

export interface LinuxReleaseAsset {
  readonly format: 'deb' | 'rpm' | 'appimage';
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly downloadUrl: string;
  /** Whether GitHub holds a build record for this digest; absent when the lookup failed. */
  readonly attested?: boolean;
}

export interface LinuxRelease {
  readonly published: boolean;
  readonly prerelease: boolean;
  readonly tag: string;
  readonly publishedAt: string | null;
  readonly releaseUrl: string;
  readonly assets: readonly LinuxReleaseAsset[];
}

export const MACOS_RELEASE: MacosRelease = {
  published: ${release.published},
  prerelease: ${release.prerelease === true},
  tag: ${stringLiteral(release.tag, "release tag")},
  publishedAt: ${release.publishedAt === null ? "null" : stringLiteral(release.publishedAt, "release publication time")},
  releaseUrl: ${stringLiteral(release.releaseUrl, "release URL")},
  assets: [${assets ? `\n${assets}\n  ` : ""}],
};

export const WINDOWS_RELEASE: WindowsRelease = {
  published: ${release.published && release.windowsAssets.length > 0},
  prerelease: ${release.prerelease === true},
  tag: ${stringLiteral(release.tag, "release tag")},
  publishedAt: ${release.publishedAt === null ? "null" : stringLiteral(release.publishedAt, "release publication time")},
  releaseUrl: ${stringLiteral(release.releaseUrl, "release URL")},
  assets: [${windowsAssets ? `\n${windowsAssets}\n  ` : ""}],
};

export const LINUX_RELEASE: LinuxRelease = {
  published: ${linuxShipped(release)},
  prerelease: ${release.prerelease === true},
  tag: ${stringLiteral(release.tag, "release tag")},
  publishedAt: ${release.publishedAt === null ? "null" : stringLiteral(release.publishedAt, "release publication time")},
  releaseUrl: ${stringLiteral(release.releaseUrl, "release URL")},
  assets: [${linuxAssets ? `\n${linuxAssets}\n  ` : ""}],
};
`;
}

function linuxShipped(release) {
  return release.published && release.linuxAssets.length > 0;
}

function renderPlatformsModule(release) {
  return `// Generated by \`pnpm download:release-facts\` — do not edit by hand.
//
// Whether the release the website names carries Linux files, from the same GitHub Release as
// \`src/views/download/model/macos-release.generated.ts\`. It sits here so the app's locale layout
// can tell the app-only page without importing the download view.

export const LINUX_SHIPPED: boolean = ${linuxShipped(release)};
`;
}

const RENDERERS = new Map([
  [FACTS_FILE, renderModule],
  [PLATFORMS_FILE, renderPlatformsModule],
]);

/** Every file in `RELEASE_FACTS_FILES`, each with the text this release renders into it. */
function renderedModules(release) {
  return RELEASE_FACTS_FILES.map((file) => {
    const render = RENDERERS.get(file);
    if (!render) fail(`no renderer writes ${file}.`);
    return { file, outputPath: path.join(ROOT, file), text: render(release) };
  });
}

function assetCounts(release) {
  return `${release.assets.length} DMG asset(s), ${release.windowsAssets.length} Windows asset(s), ${release.linuxAssets.length} Linux asset(s)`;
}

/** The tag the committed module currently advertises, for a message worth reading. */
function committedTag() {
  if (!fs.existsSync(OUTPUT_PATH)) return "nothing committed";
  const text = fs.readFileSync(OUTPUT_PATH, "utf8");
  const match = text.match(/MACOS_RELEASE[\s\S]*?tag:\s*"([^"]+)"/);
  return match ? match[1] : "unreadable";
}

/**
 * Byte comparison, not tag comparison: a re-cut release keeps its tag while assets and checksums
 * change, and a stale checksum is worse than an old version.
 */
function compareModule(release) {
  const stale = renderedModules(release)
    .filter(({ outputPath, text }) => (fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf8") : "") !== text)
    .map(({ file }) => file);
  if (stale.length === 0) {
    console.log(
      `[download-release-facts] ${RELEASE_FACTS_FILES.join(" and ")} match the published ${release.tag} — ${assetCounts(release)}`,
    );
    return;
  }
  fail(
    `the committed release facts do not describe the newest published release.\n` +
    stale.map((file) => `  stale: ${file}\n`).join("") +
      `  committed: ${committedTag()}\n` +
      `  published: ${release.tag}\n` +
      `The release workflow uploads ${RELEASE_FACTS_FILES.join(" and ")} as an artifact because its token\n` +
      `cannot push to main. Apply every file in it, or regenerate locally:\n` +
      `  pnpm download:release-facts -- --tag=${release.tag}`,
  );
}

function writeModule(release) {
  for (const { outputPath, text } of renderedModules(release)) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, text, "utf8");
  }
  const written = RELEASE_FACTS_FILES.join(" and ");
  if (release.published) {
    console.log(
      `[download-release-facts] wrote ${written} — ${release.tag}, ${assetCounts(release)}`,
    );
    for (const asset of release.assets) {
      console.log(
        `[download-release-facts]   ${asset.fileName} · ${asset.sizeBytes} bytes · ${asset.sha256}`,
      );
    }
    for (const asset of [...release.windowsAssets, ...release.linuxAssets]) {
      console.log(
        `[download-release-facts]   ${asset.fileName} · ${asset.sizeBytes} bytes · ${asset.sha256}`,
      );
    }
  } else {
    console.log(`[download-release-facts] wrote ${written} — pre-release state for ${release.tag}`);
  }
}

const { tag: tagArg, unpublished, allowDraft, allowMissingWindows, check } =
  parseArgs(process.argv.slice(2));

if (check && unpublished) {
  fail("--check and --unpublished ask for opposite things: one compares, the other rewrites.");
}

const tag = tagArg || (check ? latestPublishedTag() : defaultTag());

const emit = check ? compareModule : writeModule;

if (!/^v/.test(tag)) {
  fail(`release tag must be v-prefixed, got ${tag}.`);
}

/** The beta channel never reaches `/download`: its tag is refused before any release is read. */
if (isReleaseTag(tag) && parseReleaseTag(tag).channel === "beta") {
  fail(
    `${tag} is a beta release. The download page names stable releases only; promote the beta to ${parseReleaseTag(tag).stableTag} and generate the facts for that tag.`,
  );
}

if (unpublished) {
  emit({
    published: false,
    prerelease: false,
    tag,
    publishedAt: null,
    releaseUrl: RELEASES_URL,
    assets: [],
    windowsAssets: [],
    linuxAssets: [],
  });
  process.exit(0);
}

const release = JSON.parse(
  gh([
    "api",
    `repos/${REPOSITORY}/releases/tags/${tag}`,
    "--jq",
    "{draft, prerelease, published_at, html_url, assets: [.assets[] | {id, name, size, digest, browser_download_url}]}",
  ]),
);

if (release.draft && !allowDraft) {
  fail(
    `release ${tag} is still a draft — publish it first, or pass --allow-draft to record draft facts.`,
  );
}

if (release.prerelease) {
  fail(
    `release ${tag} is a GitHub pre-release; the download page names stable releases only, and no flag accepts one.`,
  );
}

const checksumAssets = new Map(
  release.assets
    .filter((asset) => asset.name.endsWith(".dmg.sha256"))
    .map((asset) => [asset.name.replace(/\.sha256$/, ""), asset]),
);
const windowsChecksumAssets = new Map(
  release.assets
    .filter((asset) => asset.name.endsWith('.exe.sha256'))
    .map((asset) => [asset.name.replace(/\.sha256$/, ''), asset]),
);
const assetsByName = new Map(release.assets.map((asset) => [asset.name, asset]));

const assets = release.assets
  .filter((asset) => DMG_NAME_PATTERN.test(asset.name))
  .map((asset) => {
    const match = asset.name.match(DMG_NAME_PATTERN);
    if (match.groups.version !== tag.slice(1)) {
      fail(`release ${tag} has mismatched macOS asset version: ${asset.name}.`);
    }
    const checksumAsset = checksumAssets.get(asset.name);
    if (!checksumAsset) {
      fail(`release ${tag} has ${asset.name} but no ${asset.name}.sha256 beside it.`);
    }
    return {
      arch: match.groups.arch,
      fileName: asset.name,
      sizeBytes: asset.size,
      sha256: verifiedSha256(asset, checksumAsset),
      downloadUrl: asset.browser_download_url,
    };
  });

if (assets.length === 0) {
  fail(`release ${tag} has no ontology-atlas_<version>_aarch64.dmg asset.`);
}

const windowsAssets = release.assets
  .filter((asset) => WINDOWS_NAME_PATTERN.test(asset.name))
  .map((asset) => {
    const match = asset.name.match(WINDOWS_NAME_PATTERN);
    if (match.groups.version !== tag.slice(1)) {
      fail(`release ${tag} has mismatched Windows asset version: ${asset.name}.`);
    }
    const checksumAsset = windowsChecksumAssets.get(asset.name);
    if (!checksumAsset) {
      fail(`release ${tag} has ${asset.name} but no ${asset.name}.sha256 beside it.`);
    }
    return {
      arch: match.groups.arch,
      fileName: asset.name,
      sizeBytes: asset.size,
      sha256: verifiedSha256(asset, checksumAsset),
      downloadUrl: asset.browser_download_url,
    };
  });

if (windowsAssets.length !== 1 && !(allowMissingWindows && windowsAssets.length === 0)) {
  fail(`release ${tag} must have exactly one ontology-atlas_<version>_windows_x64-setup.exe asset, found ${windowsAssets.length}.`);
}

/**
 * Each Linux format by its exact public name for this version. All three or none: the release
 * workflow ships them together, so one or two means a broken upload, never a smaller release.
 */
const linuxAssets = LINUX_FORMATS.flatMap(({ format, nameFor, pattern }) => {
  const fileName = nameFor(tag.slice(1));
  const misnamed = release.assets.find((asset) => pattern.test(asset.name) && asset.name !== fileName);
  if (misnamed) fail(`release ${tag} has mismatched Linux asset version: ${misnamed.name}.`);
  const asset = assetsByName.get(fileName);
  if (!asset) return [];
  const checksumAsset = assetsByName.get(`${fileName}.sha256`);
  if (!checksumAsset) fail(`release ${tag} has ${fileName} but no ${fileName}.sha256 beside it.`);
  return [
    {
      format,
      fileName,
      sizeBytes: asset.size,
      sha256: verifiedSha256(asset, checksumAsset, { requireDigest: true }),
      downloadUrl: asset.browser_download_url,
    },
  ];
});

if (linuxAssets.length > 0 && linuxAssets.length !== LINUX_FORMATS.length) {
  const missing = LINUX_FORMATS.filter(({ format }) => !linuxAssets.some((asset) => asset.format === format));
  fail(
    `release ${tag} carries ${linuxAssets.length} of the ${LINUX_FORMATS.length} Linux files; missing ${missing
      .map(({ nameFor }) => nameFor(tag.slice(1)))
      .join(", ")}.`,
  );
}

emit({
  published: true,
  prerelease: release.prerelease === true,
  tag,
  publishedAt: release.published_at ?? null,
  releaseUrl: release.html_url ?? RELEASES_URL,
  assets: assets.map(withBuildRecord),
  windowsAssets: windowsAssets.map(withBuildRecord),
  linuxAssets: linuxAssets.map(withBuildRecord),
});
