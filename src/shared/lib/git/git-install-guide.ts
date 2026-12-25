/**
 * The primary option per platform needs no extra tooling: macOS `xcode-select --install`, Windows
 * `winget`, Linux apt and dnf with the official page for the rest. Atlas informs; the user runs the
 * command. Pure data so typos are unit-testable.
 */

import type { HostPlatform } from '@/shared/lib/desktop-shell/host-platform';

interface GitInstallOption {
  /** The command to paste; `null` means this option is a link only. */
  command: string | null;
  /** i18n key under `atlasGit.install.*`. */
  labelKey: string;
  /** Official page — the way out when the command does not work. */
  href?: string;
}

export interface GitInstallGuide {
  platform: HostPlatform;
  /** The path that needs no additional tooling. */
  primary: GitInstallOption;
  /** For people already using another tool, or environments without the primary. */
  alternatives: GitInstallOption[];
}

export const GIT_DOWNLOAD_URL = 'https://git-scm.com/downloads';

export function gitInstallGuide(platform: HostPlatform): GitInstallGuide {
  if (platform === 'windows') {
    return {
      platform,
      primary: {
        command: 'winget install --id Git.Git -e',
        labelKey: 'install.winget',
      },
      alternatives: [
        { command: null, labelKey: 'install.download', href: GIT_DOWNLOAD_URL },
      ],
    };
  }
  if (platform === 'linux') {
    return {
      platform,
      primary: { command: 'sudo apt install git', labelKey: 'install.apt' },
      alternatives: [
        { command: 'sudo dnf install git', labelKey: 'install.dnf' },
        { command: null, labelKey: 'install.download', href: GIT_DOWNLOAD_URL },
      ],
    };
  }
  return {
    platform: 'macos',
    primary: { command: 'xcode-select --install', labelKey: 'install.xcode' },
    alternatives: [
      { command: 'brew install git', labelKey: 'install.brew' },
      { command: null, labelKey: 'install.download', href: GIT_DOWNLOAD_URL },
    ],
  };
}
