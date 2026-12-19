#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  LINUX_UPDATER_PACKAGES,
  LINUX_UPDATER_PLATFORMS,
  releaseCarriesLinuxPackages,
} from '../desktop-release/build-updater-manifest.mjs';
import { isAfterLastIntel } from '../lib/last-intel-release.mjs';
import { isReleaseTag, parseReleaseTag, splitUpdaterManifestVersion } from '../lib/release-tag.mjs';
import { updaterArchiveName } from './stage-macos-release-assets.mjs';

const DEFAULT_REPO = 'wlsdks/ontology-atlas';
const DEFAULT_API_BASE = 'https://api.github.com';

function fail(message) {
  throw new Error(`[hosted-updater] ${message}`);
}

/** A beta release is a GitHub pre-release and carries `-beta.N`; either one keeps it off the feed. */
function isStableRelease(entry) {
  return (
    entry?.draft !== true &&
    entry?.prerelease !== true &&
    isReleaseTag(entry?.tag_name) &&
    parseReleaseTag(entry.tag_name).channel === 'stable'
  );
}

export function pickPublishedRelease(releases, requestedTag = null) {
  if (!Array.isArray(releases) || releases.length === 0) {
    fail('GitHub returned no releases.');
  }
  const published = releases.filter(isStableRelease);
  const release = requestedTag
    ? published.find((entry) => entry?.tag_name === requestedTag)
    : published.reduce((newest, entry) => {
        if (!newest) return entry;
        const newestAt = Date.parse(newest.published_at ?? newest.created_at ?? '');
        const entryAt = Date.parse(entry.published_at ?? entry.created_at ?? '');
        if (!Number.isFinite(entryAt)) return newest;
        if (!Number.isFinite(newestAt) || entryAt > newestAt) return entry;
        return newest;
      }, null);
  if (!release) {
    fail(
      requestedTag
        ? `no published stable release matches ${requestedTag}; drafts, GitHub pre-releases and beta tags are never staged`
        : 'no published stable release is available',
    );
  }
  return release;
}

/** The installed app's platform key → the arch its staged archive name carries. */
const ARCH_BY_PLATFORM = { 'darwin-aarch64': 'aarch64', 'darwin-x86_64': 'x64' };

function updaterFileName(platform, version) {
  return platform in LINUX_UPDATER_PACKAGES
    ? LINUX_UPDATER_PACKAGES[platform].nameFor(version)
    : updaterArchiveName(version, ARCH_BY_PLATFORM[platform]);
}

/**
 * Exactly `darwin-aarch64`, plus the three Linux installer keys when the release carries the Linux
 * packages. `releaseAssetNames` decides that; a caller that read only the feed, without the release,
 * accepts either whole set and still refuses part of the Linux set or a bare `linux-x86_64`.
 */
export function validateHostedUpdaterManifest(value, releaseTag, repo = DEFAULT_REPO, { releaseAssetNames } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('latest.json must be an object');
  }
  // `X.Y.Z+<source tree>` since releases name their source; a release cut before that says `X.Y.Z`.
  let version;
  try {
    version = splitUpdaterManifestVersion(value.version).version;
  } catch {
    version = null;
  }
  const expectedVersion = releaseTag.replace(/^v/, '');
  if (version !== expectedVersion) {
    fail(`latest.json version ${String(value.version)} does not match ${releaseTag}`);
  }
  const platforms = value.platforms;
  if (!platforms || typeof platforms !== 'object' || Array.isArray(platforms)) {
    fail('latest.json has no platforms object');
  }
  const entries = Object.entries(platforms);
  if (!Object.hasOwn(platforms, 'darwin-aarch64')) fail('latest.json has no darwin-aarch64 entry');
  const carriesLinux = releaseAssetNames
    ? releaseCarriesLinuxPackages(releaseAssetNames)
    : LINUX_UPDATER_PLATFORMS.some((platform) => Object.hasOwn(platforms, platform));
  const linux = carriesLinux ? LINUX_UPDATER_PLATFORMS : [];
  const allowed = [...(isAfterLastIntel(version) ? ['darwin-aarch64'] : ['darwin-aarch64', 'darwin-x86_64']), ...linux];
  const missingLinux = linux.filter((platform) => !Object.hasOwn(platforms, platform));
  if (missingLinux.length > 0) {
    fail(`latest.json has no ${missingLinux.join(', ')} entry, though ${releaseTag} carries the Linux packages`);
  }
  for (const [platform, entry] of entries) {
    if (!allowed.includes(platform)) {
      fail(`latest.json platform ${platform} is not one of ${allowed.join(', ')} for ${releaseTag}`);
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      fail(`${platform} updater entry is not an object`);
    }
    if (typeof entry.signature !== 'string' || entry.signature.trim() === '') {
      fail(`${platform} updater entry has no signature`);
    }
    const expectedUrl = `https://github.com/${repo}/releases/download/${releaseTag}/${updaterFileName(platform, version)}`;
    if (entry.url !== expectedUrl) {
      fail(`${platform} updater URL is not pinned to ${releaseTag} as ${expectedUrl}`);
    }
  }
  return value;
}

function headers(token, accept = 'application/vnd.github+json') {
  return {
    Accept: accept,
    'User-Agent': 'ontology-atlas-hosted-updater',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readJson(response, label) {
  if (!response.ok) fail(`${label} returned HTTP ${response.status}`);
  try {
    return await response.json();
  } catch (error) {
    fail(`${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function stageHostedUpdaterManifest({
  repo = DEFAULT_REPO,
  requestedTag = null,
  apiBase = DEFAULT_API_BASE,
  out,
  token = null,
  fetchImpl = fetch,
}) {
  if (!out) fail('an output path is required');
  const releasesUrl = `${apiBase.replace(/\/$/, '')}/repos/${repo}/releases?per_page=20`;
  const releases = await readJson(
    await fetchImpl(releasesUrl, { headers: headers(token) }),
    'GitHub releases',
  );
  const release = pickPublishedRelease(releases, requestedTag);
  const asset = Array.isArray(release.assets)
    ? release.assets.find((entry) => entry?.name === 'latest.json')
    : null;
  if (!asset?.browser_download_url) {
    fail(`release ${release.tag_name} has no latest.json asset`);
  }
  const manifest = await readJson(
    await fetchImpl(asset.browser_download_url, {
      headers: headers(token, 'application/octet-stream'),
    }),
    `${release.tag_name} latest.json`,
  );
  validateHostedUpdaterManifest(manifest, release.tag_name, repo, {
    releaseAssetNames: release.assets.map((entry) => entry?.name),
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { tag: release.tag_name, version: manifest.version, out };
}

function parseArgs(argv) {
  const options = {
    repo: DEFAULT_REPO,
    requestedTag: process.env.PUBLISHED_RELEASE_TAG?.trim() || null,
    apiBase: DEFAULT_API_BASE,
    out: 'out/update/latest.json',
    token: process.env.GITHUB_TOKEN?.trim() || null,
  };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg.startsWith('--repo=')) options.repo = arg.slice('--repo='.length);
    else if (arg.startsWith('--tag=')) options.requestedTag = arg.slice('--tag='.length) || null;
    else if (arg.startsWith('--api-base=')) options.apiBase = arg.slice('--api-base='.length);
    else if (arg.startsWith('--out=')) options.out = arg.slice('--out='.length);
    else fail(`unknown argument: ${arg}`);
  }
  return options;
}

async function main() {
  const report = await stageHostedUpdaterManifest(parseArgs(process.argv.slice(2)));
  console.log(`[hosted-updater] ${report.tag} (${report.version}) -> ${report.out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
