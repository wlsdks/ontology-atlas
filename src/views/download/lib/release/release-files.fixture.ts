import type { ReleaseSources } from './release-files';

const url = (name: string) => `https://github.com/wlsdks/ontology-atlas/releases/download/v9.0.0/${name}`;
const asset = (fileName: string, hashLetter: string, attested: boolean) => ({
  fileName,
  sizeBytes: 24_800_000,
  sha256: hashLetter.repeat(64),
  downloadUrl: url(fileName),
  attested,
});

/** A release with Linux files whose build records cover only some files: the state today's facts cannot show. */
export const LINUX_RELEASE_SOURCES: ReleaseSources = {
  macos: {
    published: true,
    tag: 'v9.0.0',
    publishedAt: '2026-12-18T23:30:00Z',
    releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases/tag/v9.0.0',
    assets: [asset('ontology-atlas_9.0.0_aarch64.dmg', 'a', true)],
  },
  windows: {
    published: true,
    tag: 'v9.0.0',
    publishedAt: '2026-12-18T23:30:00Z',
    releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases/tag/v9.0.0',
    assets: [asset('ontology-atlas_9.0.0_windows_x64-setup.exe', 'b', false)],
  },
  linux: {
    published: true,
    tag: 'v9.0.0',
    publishedAt: '2026-12-18T23:30:00Z',
    releaseUrl: 'https://github.com/wlsdks/ontology-atlas/releases/tag/v9.0.0',
    assets: [
      { ...asset('ontology-atlas_9.0.0_amd64.AppImage', 'e', true), format: 'appimage' },
      { ...asset('ontology-atlas_9.0.0_amd64.deb', 'c', true), format: 'deb' },
      { ...asset('ontology-atlas-9.0.0-1.x86_64.rpm', 'd', false), format: 'rpm' },
    ],
  },
};
