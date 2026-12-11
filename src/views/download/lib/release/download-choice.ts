import type { MacosReleaseAsset, WindowsReleaseAsset } from './release-state';
import type { VisitorDesktopPlatform } from './visitor-platform';

export interface DownloadChoice {
  /** The Windows installer leads the page's controls, for a Windows visitor with an installer. */
  windowsPrimary: boolean;
  /** A Linux x64 visitor whose release has Linux files is sent to the Linux card. */
  linuxPrimary: boolean;
  /** The page leads with a file to download; otherwise it leads with the browser map. */
  fileWins: boolean;
}

/**
 * The page's one platform decision, taken once so the hero, the trust line, the facts and the
 * closing section agree. A handheld cannot install a file, an unpublished release has none, and a
 * Linux computer without a Linux file must not be handed the DMG.
 */
export function chooseDownload({
  published,
  primaryAsset,
  windowsInstaller,
  linuxAvailable,
  visitorPlatform,
}: {
  published: boolean;
  primaryAsset: MacosReleaseAsset | null;
  windowsInstaller: WindowsReleaseAsset | null;
  linuxAvailable: boolean;
  visitorPlatform: VisitorDesktopPlatform;
}): DownloadChoice {
  const linuxPrimary = published && visitorPlatform === 'linux' && linuxAvailable;
  const ownFile = visitorPlatform === 'mac' || visitorPlatform === 'windows' || linuxPrimary;
  return {
    windowsPrimary: visitorPlatform === 'windows' && windowsInstaller !== null,
    linuxPrimary,
    fileWins: published && primaryAsset !== null && ownFile,
  };
}
