import { describe, expect, it } from 'vitest';
import { LINUX_RELEASE, MACOS_RELEASE, WINDOWS_RELEASE } from '../../model/macos-release.generated';
import { checksumCommand, filesFor, RELEASE_FILES, releaseFilesOf } from './release-files';
import { LINUX_RELEASE_SOURCES } from './release-files.fixture';

describe('releaseFilesOf', () => {
  it('lists the generated release facts in full, with all three Linux files or none', () => {
    const sameTag = <T extends { published: boolean; tag: string }>(release: T) => release.published && release.tag === MACOS_RELEASE.tag;
    expect(RELEASE_FILES.tag).toBe(MACOS_RELEASE.tag);
    expect(RELEASE_FILES.files.map((file) => file.sha256)).toEqual([
      ...MACOS_RELEASE.assets.map((asset) => asset.sha256),
      ...(sameTag(WINDOWS_RELEASE) ? WINDOWS_RELEASE.assets.map((asset) => asset.sha256) : []),
      ...(sameTag(LINUX_RELEASE) ? LINUX_RELEASE.assets.map((asset) => asset.sha256) : []),
    ]);
    expect(filesFor(RELEASE_FILES, 'linux')).toHaveLength(LINUX_RELEASE.published ? 3 : 0);
  });

  it('orders Linux files deb, rpm, AppImage after the DMG and EXE, and keeps each record', () => {
    const release = releaseFilesOf(LINUX_RELEASE_SOURCES);
    expect(release.files.map((file) => file.format)).toEqual(['dmg', 'exe', 'deb', 'rpm', 'appimage']);
    expect(filesFor(release, 'linux').map((file) => file.record)).toEqual(['recorded', 'none', 'recorded']);
  });

  it('keeps a build record the facts do not state as unknown, never as none', () => {
    const { attested: _unread, ...unread } = LINUX_RELEASE_SOURCES.windows.assets[0]!;
    const release = releaseFilesOf({ ...LINUX_RELEASE_SOURCES, windows: { ...LINUX_RELEASE_SOURCES.windows, assets: [unread] } });
    expect(filesFor(release, 'windows').map((file) => file.record)).toEqual(['unknown']);
  });

  it('refuses a file name a shell would expand inside the printed commands', () => {
    const linux = LINUX_RELEASE_SOURCES.linux!;
    const planted = { ...linux.assets[1]!, fileName: 'ontology-atlas_$(id)_amd64.deb' };
    expect(() => releaseFilesOf({ ...LINUX_RELEASE_SOURCES, linux: { ...linux, assets: [planted] } })).toThrow(/\$\(id\)/);
  });

  it('leaves out a platform published under another tag than the one the page names', () => {
    const release = releaseFilesOf({ ...LINUX_RELEASE_SOURCES, windows: { ...LINUX_RELEASE_SOURCES.windows, tag: 'v8.9.9' } });
    expect(filesFor(release, 'windows')).toEqual([]);
  });
});

describe('checksumCommand', () => {
  it('names the downloaded file in the command of each system', () => {
    expect(checksumCommand('mac', 'a.dmg')).toBe('shasum -a 256 ~/Downloads/a.dmg');
    expect(checksumCommand('windows', 'a.exe')).toBe('Get-FileHash "$HOME\\Downloads\\a.exe" -Algorithm SHA256');
    expect(checksumCommand('linux', 'a.deb')).toBe('sha256sum ~/Downloads/a.deb');
  });
});
