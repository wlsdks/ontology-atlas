import { useTranslations } from 'use-intl';
import { RELEASE_MIN_MACOS, RELEASE_MIN_WINDOWS } from '../../lib/release/release-facts';
import type { InstallerFormat, SitePlatform } from '../../lib/release/release-files';

/** What a file is called in a list of files: its extension, or the format's own name. */
export const FORMAT_LABEL: Record<InstallerFormat, string> = { dmg: '.dmg', exe: '.exe', deb: '.deb', rpm: '.rpm', appimage: 'AppImage' };

/** The words on a file's button, and the name its quiet link carries for assistive technology. */
export const FILE_CTA = {
  dmg: 'filesCtaDmg',
  exe: 'filesCtaExe',
  deb: 'linuxDebCta',
  rpm: 'linuxRpmCta',
  appimage: 'linuxAppImageCta',
} as const satisfies Record<InstallerFormat, string>;

/** What each system says when the file is opened, then how a newer version arrives. */
export const PLATFORM_NOTES = {
  mac: { opening: 'macSignedNote', update: 'macUpdateNote' },
  windows: { opening: 'windowsUnsignedNote', update: 'windowsUpdateNote' },
  linux: { opening: 'linuxAppImageNote', update: 'linuxUpdateNote' },
} as const satisfies Record<SitePlatform, { opening: string; update: string }>;

export function useRequirement(): (platform: SitePlatform) => string {
  const t = useTranslations('download.files');
  return (platform) => {
    if (platform === 'mac') return t('macRequires', { min: RELEASE_MIN_MACOS });
    if (platform === 'windows') return t('windowsRequires', { min: RELEASE_MIN_WINDOWS });
    return t('linuxRequires');
  };
}
