import { useSyncExternalStore } from 'react';

/** `linux-arm` and `unknown` (ChromeOS, a BSD) have no file, so none is offered to them as their own. */
export type VisitorDesktopPlatform = 'mac' | 'windows' | 'linux' | 'linux-arm' | 'handheld' | 'unknown';

/**
 * A handheld cannot install a file, so it gets the browser map first; an Android tablet omits `Mobile`
 * and is one too. iPadOS mostly reports a Mac UA, and then only its touch points, which no Mac has, tell it apart. Chrome's reduced UA says `x86_64` on Arm
 * Linux, so an Arm guess is only as good as the UA; the page keeps every card either way.
 */
export function detectVisitorDesktopPlatform(userAgent: string, touchPoints = 0): VisitorDesktopPlatform {
  if (/iPhone|iPad|iPod|Android|Windows Phone/i.test(userAgent)) return 'handheld';
  if (/Macintosh/i.test(userAgent) && touchPoints > 1) return 'handheld';
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Linux/i.test(userAgent)) return /aarch64|arm/i.test(userAgent) ? 'linux-arm' : 'linux';
  return !userAgent || /Macintosh/i.test(userAgent) ? 'mac' : 'unknown';
}

/**
 * Marks the page with the visitor's system before the first paint, so that the Mac's file, which the
 * served page holds, is never shown as the one for another computer while the page's code is on its way.
 */
export const visitorScript = (): string =>
  `document.documentElement.dataset.visitor=(${detectVisitorDesktopPlatform.toString()})(navigator.userAgent,navigator.maxTouchPoints)`;

const subscribeNever = () => () => {};
const clientSnapshot = () => detectVisitorDesktopPlatform(navigator.userAgent, navigator.maxTouchPoints);
// Static export paints the mac default; the client snapshot splits once after mount.
const serverSnapshot = (): VisitorDesktopPlatform => 'mac';

export function useVisitorDesktopPlatform(): VisitorDesktopPlatform {
  return useSyncExternalStore(subscribeNever, clientSnapshot, serverSnapshot);
}

/** The download card a visitor's computer matches, or none for a computer without its own file. */
export function visitorCardPlatform(platform: VisitorDesktopPlatform): 'mac' | 'windows' | 'linux' | null {
  return platform === 'mac' || platform === 'windows' || platform === 'linux' ? platform : null;
}

/** Why a visitor's device gets no file of its own; the page says it in these words. */
export type NoFileReason = 'handheld' | 'linuxArm' | 'unknown';

const NO_FILE: Partial<Record<VisitorDesktopPlatform, NoFileReason>> = { handheld: 'handheld', 'linux-arm': 'linuxArm', unknown: 'unknown' };

export const noFileReason = (platform: VisitorDesktopPlatform): NoFileReason | null => NO_FILE[platform] ?? null;
