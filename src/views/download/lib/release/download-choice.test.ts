import { describe, expect, it } from 'vitest';

import { chooseDownload } from './download-choice';
import type { MacosReleaseAsset, WindowsReleaseAsset } from './release-state';

const mac = { arch: 'aarch64' } as MacosReleaseAsset;
const windows = { arch: 'x64' } as WindowsReleaseAsset;
const today = { published: true, primaryAsset: mac, windowsInstaller: windows, linuxAvailable: false };

describe('chooseDownload', () => {
  it('leads with the macOS file for a Mac visitor once it is published', () => {
    expect(chooseDownload({ ...today, visitorPlatform: 'mac' })).toEqual({
      windowsPrimary: false,
      linuxPrimary: false,
      fileWins: true,
    });
  });

  it('puts the Windows installer first only for a Windows visitor who has one', () => {
    expect(chooseDownload({ ...today, visitorPlatform: 'windows' }).windowsPrimary).toBe(true);
    expect(chooseDownload({ ...today, windowsInstaller: null, visitorPlatform: 'windows' }).windowsPrimary).toBe(false);
  });

  it('leads with the browser map on a handheld, which cannot install a file', () => {
    expect(chooseDownload({ ...today, visitorPlatform: 'handheld' }).fileWins).toBe(false);
  });

  it('never hands the DMG to Linux: the map leads until a Linux file ships, then the Linux card', () => {
    const without = chooseDownload({ ...today, visitorPlatform: 'linux' });
    expect(without).toMatchObject({ fileWins: false, linuxPrimary: false });
    const withFiles = chooseDownload({ ...today, linuxAvailable: true, visitorPlatform: 'linux' });
    expect(withFiles).toMatchObject({ fileWins: true, linuxPrimary: true, windowsPrimary: false });
  });

  it('leads Arm Linux with the map even when x64 Linux files exist', () => {
    expect(chooseDownload({ ...today, linuxAvailable: true, visitorPlatform: 'linux-arm' })).toMatchObject({
      fileWins: false,
      linuxPrimary: false,
    });
  });

  it('has no file to lead with before a release is published or without an asset', () => {
    expect(chooseDownload({ ...today, published: false, visitorPlatform: 'mac' }).fileWins).toBe(false);
    expect(chooseDownload({ ...today, primaryAsset: null, visitorPlatform: 'mac' }).fileWins).toBe(false);
  });
});
