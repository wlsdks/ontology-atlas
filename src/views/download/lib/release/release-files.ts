/**
 * Every installer file the release names, in one list the download page renders: the cards, the
 * verify table and the commands all read it, so none of them types a name, size or hash by hand.
 */
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { LINUX_RELEASE, MACOS_RELEASE, WINDOWS_RELEASE } from '../../model/macos-release.generated';

export type SitePlatform = 'mac' | 'windows' | 'linux';
/** Product names, the same in every language. */
export const PLATFORM_NAME: Record<SitePlatform, string> = { mac: 'macOS', windows: 'Windows', linux: 'Linux' };

export type InstallerFormat = 'dmg' | 'exe' | 'deb' | 'rpm' | 'appimage';

/** The fields a generated asset carries; `attested` is absent when the generator could not read a build record. */
interface GeneratedAsset {
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly downloadUrl: string;
  readonly attested?: boolean;
}

interface GeneratedPlatformRelease<Asset extends GeneratedAsset> {
  readonly published: boolean;
  readonly tag: string;
  readonly publishedAt: string | null;
  readonly releaseUrl: string;
  readonly assets: readonly Asset[];
}

export interface LinuxGeneratedAsset extends GeneratedAsset {
  readonly format: 'deb' | 'rpm' | 'appimage';
}

export interface ReleaseFile {
  platform: SitePlatform;
  format: InstallerFormat;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
  /** GitHub's build record (artifact attestation) for this file's digest, or `unknown` when unread. */
  record: BuildRecord;
}

export type BuildRecord = 'recorded' | 'none' | 'unknown';

export interface ReleaseFiles {
  published: boolean;
  tag: string;
  publishedAt: string | null;
  releaseUrl: string;
  files: readonly ReleaseFile[];
}

export interface ReleaseSources {
  macos: GeneratedPlatformRelease<GeneratedAsset>;
  windows: GeneratedPlatformRelease<GeneratedAsset>;
  /** Unpublished, with no files, for a release that carries no Linux files. */
  linux?: GeneratedPlatformRelease<LinuxGeneratedAsset>;
}

const FORMAT_ORDER: readonly InstallerFormat[] = ['dmg', 'exe', 'deb', 'rpm', 'appimage'];
/** A file name goes unquoted into the shell commands the page prints, so it may hold nothing a shell expands. */
const COMMAND_SAFE_FILE_NAME = /^[A-Za-z0-9._-]+$/;

function buildRecordOf(attested: boolean | undefined): BuildRecord {
  if (attested === undefined) return 'unknown';
  return attested ? 'recorded' : 'none';
}

function filesOf<Asset extends GeneratedAsset>(
  release: GeneratedPlatformRelease<Asset> | undefined,
  platform: SitePlatform,
  formatOf: (asset: Asset) => InstallerFormat,
): ReleaseFile[] {
  if (!release?.published) return [];
  return release.assets.map((asset) => {
    if (!COMMAND_SAFE_FILE_NAME.test(asset.fileName)) {
      throw new Error(`release file name ${JSON.stringify(asset.fileName)} holds a character a shell would expand`);
    }
    return {
      platform,
      format: formatOf(asset),
      fileName: asset.fileName,
      sizeBytes: asset.sizeBytes,
      sha256: asset.sha256,
      downloadUrl: asset.downloadUrl,
      record: buildRecordOf(asset.attested),
    };
  });
}

/** The release the page names is the macOS one; a platform published under another tag is left out. */
export function releaseFilesOf({ macos, windows, linux }: ReleaseSources): ReleaseFiles {
  const sameTag = <T extends { tag: string }>(release: T | undefined) => (release?.tag === macos.tag ? release : undefined);
  const files = [
    ...filesOf(macos, 'mac', () => 'dmg'),
    ...filesOf(sameTag(windows), 'windows', () => 'exe'),
    ...filesOf(sameTag(linux), 'linux', (asset) => asset.format),
  ].sort((a, b) => FORMAT_ORDER.indexOf(a.format) - FORMAT_ORDER.indexOf(b.format));
  return {
    published: macos.published && files.length > 0,
    tag: macos.tag,
    publishedAt: macos.publishedAt,
    releaseUrl: macos.releaseUrl,
    files,
  };
}

export const RELEASE_FILES: ReleaseFiles = releaseFilesOf({ macos: MACOS_RELEASE, windows: WINDOWS_RELEASE, linux: LINUX_RELEASE });

export function filesFor(release: ReleaseFiles, platform: SitePlatform): readonly ReleaseFile[] {
  return release.files.filter((file) => file.platform === platform);
}

/** The publish day in UTC, so every visitor and the prerender print the same date. */
export function publishedDayUtc(publishedAt: string | null): Date | null {
  if (!publishedAt) return null;
  const date = new Date(publishedAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

const ATTESTATION_REPO = new URL(GITHUB_REPO_URL).pathname.slice(1);

export type ChecksumShell = 'mac' | 'windows' | 'linux';

/** The command that prints a downloaded file's SHA-256 on each system; not translated. */
export function checksumCommand(shell: ChecksumShell, fileName: string): string {
  if (shell === 'windows') return `Get-FileHash "$HOME\\Downloads\\${fileName}" -Algorithm SHA256`;
  if (shell === 'linux') return `sha256sum ~/Downloads/${fileName}`;
  return `shasum -a 256 ~/Downloads/${fileName}`;
}

/** Shown only for a file with a build record, or the command would fail for the visitor. */
export function buildRecordCommand(shell: ChecksumShell, fileName: string): string {
  const path = shell === 'windows' ? `"$HOME\\Downloads\\${fileName}"` : `~/Downloads/${fileName}`;
  return `gh attestation verify ${path} --repo ${ATTESTATION_REPO}`;
}
