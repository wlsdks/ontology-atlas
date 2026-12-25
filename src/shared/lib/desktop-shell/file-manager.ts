import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';

const FILE_MANAGER = { macos: 'finder', windows: 'explorer', linux: 'other' } as const;

/** The file manager of the computer the page runs on, as the copy names it. */
export function fileManager(): 'finder' | 'explorer' | 'other' {
  return typeof navigator === 'undefined' ? 'other' : FILE_MANAGER[hostPlatformFrom(navigator.userAgent)];
}
