#!/usr/bin/env node
/**
 * Builds `latest.json`, the single file an installed app checks for updates, at the stable endpoint
 * `https://ontologyatlas.com/update/latest.json` named in `tauri.conf.json`. Pages deployment copies
 * it from the newest published plain release (`stage-hosted-updater-manifest.mjs`); pre-install
 * minisign verification does not change with the publication address.
 * Two signature layers: the Apple certificate attests who built the app, the minisign key that the
 * update package is ours; the app swaps the bundle only after verifying the `.sig` against `pubkey`.
 * A script because the `.sig` is one base64 line and a typo in the platform key (`darwin-aarch64`)
 * fails silently as "no update".
 * Each macOS entry names the oldest macOS its build opens on (`minimum_system_version`), read
 * from `tauri.conf.json`; the app skips an update its macOS could not open
 * (`src-tauri/src/update_offer.rs`). The updater plugin ignores fields it does not know.
 * A release that carries the Linux packages adds one entry per installer, each signed by `sign-linux`.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { parseReleaseTag, updaterManifestVersion } from "../lib/release-tag.mjs";

/** The platform keys Tauri uses on macOS. These are Rust target names, not our arch notation. */
export const PLATFORM_BY_ARCH = {
  aarch64: "darwin-aarch64",
};

export const REQUIRED_ARCHES = ["aarch64"];

/**
 * The Linux packages under the keys tauri-plugin-updater 2.10.1 looks up, `linux-<arch>-<installer>`,
 * with the public name `scripts/release/stage-linux-release-assets.mjs` gives each. A bare
 * `linux-x86_64` is never written: the plugin falls back to it for every installer, so it would hand
 * one format's bytes to another's install.
 */
export const LINUX_UPDATER_PACKAGES = {
  "linux-x86_64-appimage": {
    nameFor: (version) => `ontology-atlas_${version}_amd64.AppImage`,
    pattern: /^ontology-atlas_[^_/]+_amd64\.AppImage$/,
  },
  "linux-x86_64-deb": {
    nameFor: (version) => `ontology-atlas_${version}_amd64.deb`,
    pattern: /^ontology-atlas_[^_/]+_amd64\.deb$/,
  },
  "linux-x86_64-rpm": {
    nameFor: (version) => `ontology-atlas-${version}-1.x86_64.rpm`,
    pattern: /^ontology-atlas-[^-/]+-1\.x86_64\.rpm$/,
  },
};

export const LINUX_UPDATER_PLATFORMS = Object.keys(LINUX_UPDATER_PACKAGES);

const LINUX_PACKAGE_FILE = /\.(?:deb|rpm|AppImage)$/;

/**
 * A release carries all three Linux packages or none (`release-macos.yml` stages them together), so
 * any one of them means its feed must name all three. Checksums and signatures do not count.
 */
export function releaseCarriesLinuxPackages(assetNames) {
  return assetNames.some((name) => typeof name === "string" && LINUX_PACKAGE_FILE.test(name));
}

/**
 * The three Linux packages in one folder, each with its `.sig` from `sign-linux`, or `null` when the
 * folder holds none. One missing, doubled or unknown package fails: the feed would leave that
 * installer's users without updates, silently.
 */
export function findLinuxPackages(directory) {
  if (!directory || !fs.existsSync(directory)) return null;
  const packages = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LINUX_PACKAGE_FILE.test(entry.name))
    .map((entry) => entry.name);
  if (packages.length === 0) return null;
  const found = {};
  for (const [platform, { pattern }] of Object.entries(LINUX_UPDATER_PACKAGES)) {
    const matches = packages.filter((name) => pattern.test(name));
    if (matches.length !== 1) {
      fail(`${directory} holds ${matches.length} packages for ${platform} (${matches.join(", ") || "none"}); a release carries exactly one of each Linux format.`);
    }
    const signaturePath = path.join(directory, `${matches[0]}.sig`);
    const signature = fs.existsSync(signaturePath) ? fs.readFileSync(signaturePath, "utf8").trim() : "";
    if (!signature) {
      fail(`${directory} has ${matches[0]} but no ${matches[0]}.sig: sign-linux signs every package, and an unsigned one is refused by every installed app.`);
    }
    found[platform] = { fileName: matches[0], signature };
  }
  const unknown = packages.filter((name) => !Object.values(found).some((entry) => entry.fileName === name));
  if (unknown.length > 0) fail(`${directory} holds packages no updater key names: ${unknown.join(", ")}.`);
  return found;
}

/** The app's bundle configuration, which also sets the macOS floor its build is signed with. */
export const TAURI_CONFIG_PATH = fileURLToPath(new URL("../../src-tauri/tauri.conf.json", import.meta.url));

/** The oldest macOS the built bundle opens on, as `tauri.conf.json` sets it for the bundler. */
export function readMinimumSystemVersion(configPath = TAURI_CONFIG_PATH) {
  const minimum = JSON.parse(fs.readFileSync(configPath, "utf8"))?.bundle?.macOS?.minimumSystemVersion;
  if (typeof minimum !== "string" || !/^\d+(?:\.\d+){0,2}$/.test(minimum)) {
    fail(
      `${configPath} bundle.macOS.minimumSystemVersion is ${JSON.stringify(minimum)}, not a version like "14.0". ` +
        "Without it the feed cannot tell an older Mac to skip a build it could not open.",
    );
  }
  return minimum;
}

function fail(message) {
  console.error(`[updater-manifest] ${message}`);
  process.exit(1);
}

/**
 * Finds an arch folder or a flattened archive whose filename names that arch.
 * The downloader flattens a sole artifact; signatures and duplicate refusal still apply.
 */
export function resolveArchDir(root, arch) {
  if (!fs.existsSync(root)) return null;
  const exact = path.join(root, arch);
  if (fs.existsSync(exact) && fs.statSync(exact).isDirectory()) return exact;

  const matches = fs
    .readdirSync(root)
    .filter((name) => name.endsWith(`-${arch}`) || name === arch)
    .filter((name) => fs.statSync(path.join(root, name)).isDirectory());

  if (matches.length > 1) {
    fail(`${matches.length} folders match ${arch}: ${matches.join(", ")} — cannot decide which one.`);
  }
  if (matches.length === 1) return path.join(root, matches[0]);
  const flat = fs.readdirSync(root, { withFileTypes: true })
    .some((entry) => entry.isFile() && entry.name.endsWith(`_${arch}.app.tar.gz`));
  return flat ? root : null;
}

/** Collects every `.app.tar.gz` under a folder, at any depth. */
function collectArchives(directory) {
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...collectArchives(full));
    } else if (entry.isFile() && entry.name.endsWith(".app.tar.gz")) {
      found.push(full);
    }
  }
  return found;
}

/**
 * Finds the updater archive at any depth under the arch folder, because the upload
 * step's common-ancestor root decides the depth. Exactly one archive per arch: with
 * several, a wrong-architecture app could ship.
 */
export function findUpdaterArtifacts(directory) {
  if (!directory || !fs.existsSync(directory)) return null;
  const archives = collectArchives(directory);
  if (archives.length === 0) return null;
  if (archives.length > 1) {
    fail(
      `${directory} holds ${archives.length} .app.tar.gz files: ` +
        `${archives.map((file) => path.relative(directory, file)).join(", ")} — cannot decide which one to ship.`,
    );
  }
  const archivePath = archives[0];
  const archive = path.basename(archivePath);
  const signaturePath = `${archivePath}.sig`;
  if (!fs.existsSync(signaturePath)) {
    fail(
      `${directory} has ${archive} but no ${archive}.sig.\n` +
        "Building without TAURI_SIGNING_PRIVATE_KEY produces the archive without its signature — " +
        "shipping it that way makes the app refuse the update (it silently looks like 'no update').",
    );
  }
  return {
    archivePath,
    signaturePath,
    archiveName: archive,
  };
}

/**
 * Builds the manifest. The download URL is **pinned to the tag** — with `latest`,
 * the file this manifest points at changes the moment the next release ships.
 */
export function buildManifest({
  version,
  pubDate,
  notes,
  repo,
  tag,
  platforms,
  linux = null,
  minimumSystemVersion = readMinimumSystemVersion(),
}) {
  const missing = REQUIRED_ARCHES.filter((arch) => !platforms[arch]);
  if (missing.length > 0) {
    fail(
      `Architectures with no updater artifact: ${missing.join(", ")}.\n` +
        "Shipping only one leaves that architecture's users without updates forever — silently, with no error.",
    );
  }

  const releaseVersion = version.split("+", 1)[0];
  const linuxEntries = linux
    ? LINUX_UPDATER_PLATFORMS.map((platform) => {
        const expected = LINUX_UPDATER_PACKAGES[platform].nameFor(releaseVersion);
        if (linux[platform]?.fileName !== expected) {
          fail(`${platform} names ${linux[platform]?.fileName ?? "no package"}, not ${expected} for ${releaseVersion}.`);
        }
        return [
          platform,
          {
            signature: linux[platform].signature,
            url: `https://github.com/${repo}/releases/download/${tag}/${expected}`,
          },
        ];
      })
    : [];

  return {
    version,
    notes: notes ?? "",
    pub_date: pubDate,
    platforms: Object.fromEntries([
      ...REQUIRED_ARCHES.map((arch) => [
        PLATFORM_BY_ARCH[arch],
        {
          signature: platforms[arch].signature,
          url: `https://github.com/${repo}/releases/download/${tag}/${platforms[arch].archiveName}`,
          minimum_system_version: minimumSystemVersion,
        },
      ]),
      ...linuxEntries,
    ]),
  };
}

function parseArgs(argv) {
  const flag = (name) => {
    const hit = argv.find((arg) => arg.startsWith(`--${name}=`));
    return hit ? hit.slice(`--${name}=`.length).trim() : undefined;
  };
  return {
    dir: flag("dir") ?? "release-assets",
    out: flag("out") ?? "release-assets/latest.json",
    tag: flag("tag") ?? process.env.GITHUB_REF_NAME,
    tree: flag("tree"),
    repo: flag("repo") ?? process.env.GITHUB_REPOSITORY ?? "wlsdks/ontology-atlas",
    pubDate: flag("pub-date"),
    notes: flag("notes"),
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.tag) fail("--tag or GITHUB_REF_NAME is required.");
  let version;
  try {
    const parsed = parseReleaseTag(options.tag);
    if (parsed.channel !== "stable") fail(`${options.tag} is a beta release, which never carries latest.json.`);
    version = updaterManifestVersion(parsed.version, options.tree);
  } catch (error) {
    fail(`${error.message} Pass --tree=<the release commit's Git tree> with a stable --tag.`);
  }

  const platforms = {};
  for (const arch of REQUIRED_ARCHES) {
    // The downloader retains an arch folder or flattens the sole named archive.
    const found = findUpdaterArtifacts(resolveArchDir(options.dir, arch));
    if (!found) continue;
    platforms[arch] = {
      archiveName: found.archiveName,
      signature: fs.readFileSync(found.signaturePath, "utf8").trim(),
    };
  }

  const manifest = buildManifest({
    version,
    pubDate: options.pubDate ?? new Date().toISOString(),
    notes: options.notes,
    repo: options.repo,
    tag: options.tag,
    platforms,
    // The stage job downloads the signed Linux packages into `linux/` beside the macOS folders.
    linux: findLinuxPackages(path.join(options.dir, "linux")),
  });

  fs.mkdirSync(path.dirname(options.out), { recursive: true });
  fs.writeFileSync(options.out, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`[updater-manifest] wrote ${options.out} for ${options.tag}`);
  for (const key of Object.keys(manifest.platforms)) {
    const entry = manifest.platforms[key];
    const floor = entry.minimum_system_version ? ` (macOS ${entry.minimum_system_version} or later)` : "";
    console.log(`[updater-manifest]   ${key} → ${entry.url}${floor}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
