import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';

/** Pure, so the rules of when to speak up are testable. The user did not ask, so it is easy to dismiss and the dismissal is remembered. */

/** A Linux system package: downloaded and checked by Atlas, installed by the person. */
export type PackageFormat = 'deb' | 'rpm';

/** How this build takes an update, as `src-tauri/src/app_shell/update_install.rs` reads it. */
export type InstallTarget =
  /** The macOS app, or an unmarked build: the updater replaces it. */
  | { kind: 'inPlace' }
  /** The updater replaces this file, which needs its folder to be writable. */
  | { kind: 'appImage'; path: string; writable: boolean }
  | { kind: 'package'; format: PackageFormat };

export const IN_PLACE_TARGET: InstallTarget = { kind: 'inPlace' };

/** What a failed install tells the person to do next, beyond trying again. */
export type InstallRecovery =
  | { kind: 'package'; format: PackageFormat; version: string }
  | { kind: 'appImage'; path: string; version: string };

export type UpdatePhase =
  | { kind: 'idle' }
  /** Checking. This stage is **never drawn** — the user did not ask for it. */
  | { kind: 'checking' }
  /** Up to date. Visible only when the user pressed check themselves. */
  | { kind: 'current' }
  /** With a package format, Atlas offers to download the package rather than install it. */
  | { kind: 'available'; version: string; notes: string | null; packageFormat?: PackageFormat }
  /** Offered, but this Mac runs an older macOS than the version opens on; nothing downloads. */
  | { kind: 'unsupported'; version: string; requiredSystemVersion: string }
  | { kind: 'downloading'; version: string; received: number; total: number | null; packageFormat?: PackageFormat }
  | { kind: 'ready'; version: string }
  /** The checked package is saved; the person installs it with `command`, and nothing restarts. */
  | { kind: 'packageReady'; version: string; format: PackageFormat; path: string; command: string }
  | { kind: 'failed'; operation: 'check' | 'install'; message: string; recovery?: InstallRecovery };

/** An app left open hears about a release within the hour it is published. */
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** How often an open app asks itself whether a check is due; at most one automatic request per tick. */
export const AUTO_CHECK_TICK_MS = 30 * 60 * 1000;

/**
 * A tick may land a little under a full tick after the last request (the entry check runs a few
 * seconds after mount, timers drift); ticks are a full tick apart, so this still allows one per tick.
 */
const TICK_SLACK_MS = 60_000;

/** A feed that never answers must not hold the only check slot; the updater and the race both use it. */
export const CHECK_TIMEOUT_MS = 30_000;

/** After this many automatic failures in a row, a failing feed is asked only once per interval. */
export const FAILURES_BEFORE_BACKOFF = 2;

/** "Later" holds that version back for a day; a newer version speaks at once. */
export const DISMISSED_VERSION_KEY = 'app-update:dismissed-version';
export const DISMISSED_AT_KEY = 'app-update:dismissed-at';
export const DISMISSAL_HOLD_MS = 24 * 60 * 60 * 1000;
export const LAST_CHECK_KEY = 'app-update:last-check';

export type UpdateAutoCheck = 'on' | 'off';

/** On by default; the settings sheet reads its default for the changed mark and reset. */
export const updateAutoCheckPreference = definePreference<UpdateAutoCheck>({
  key: 'app-update:auto-check',
  values: ['on', 'off'],
  fallback: 'on',
});

export function readUpdateAutoCheck(): UpdateAutoCheck {
  return updateAutoCheckPreference.read();
}

export function writeUpdateAutoCheck(value: UpdateAutoCheck): void {
  updateAutoCheckPreference.write(value);
}

export function useUpdateAutoCheck(): UpdateAutoCheck {
  return updateAutoCheckPreference.use();
}

export interface AutomaticDueInput {
  readonly now: number;
  readonly lastSuccessAt: number | null;
  readonly lastAttemptAt: number | null;
  readonly consecutiveFailures: number;
}

/**
 * At most one automatic request per tick whatever the outcome; a failing feed is retried one tick
 * later, then only once per interval after {@link FAILURES_BEFORE_BACKOFF} failures until one
 * succeeds. A clock that went backwards is due, or the next check never comes.
 */
export function isAutomaticCheckDue({ now, lastSuccessAt, lastAttemptAt, consecutiveFailures }: AutomaticDueInput): boolean {
  const attemptGapMs =
    (consecutiveFailures >= FAILURES_BEFORE_BACKOFF ? CHECK_INTERVAL_MS : AUTO_CHECK_TICK_MS) - TICK_SLACK_MS;
  if (lastAttemptAt !== null) {
    const sinceAttempt = now - lastAttemptAt;
    if (sinceAttempt >= 0 && sinceAttempt < attemptGapMs) return false;
  }
  if (consecutiveFailures > 0 || lastSuccessAt === null) return true;
  const sinceSuccess = now - lastSuccessAt;
  return sinceSuccess < 0 || sinceSuccess >= CHECK_INTERVAL_MS;
}

/** The update feed serves macOS and Linux builds; on Windows every automatic request would be refused. */
export function feedServesPlatform(platformOrUserAgent: string): boolean {
  return hostPlatformFrom(platformOrUserAgent) !== 'windows';
}

/** Whether this is a Linux build, the only one whose install target Rust is asked for. */
export function isLinuxPlatform(platformOrUserAgent: string): boolean {
  return hostPlatformFrom(platformOrUserAgent) === 'linux';
}

/**
 * Rust's answer, or `null` for one it does not recognise. A Linux build must never fall back to the
 * in-place install, which on a deb or rpm would ask for root.
 */
export function installTargetFrom(value: unknown): InstallTarget | null {
  if (!value || typeof value !== 'object') return null;
  const answer = value as Record<string, unknown>;
  if (answer.kind === 'inPlace') return IN_PLACE_TARGET;
  if (answer.kind === 'package' && (answer.format === 'deb' || answer.format === 'rpm')) {
    return { kind: 'package', format: answer.format };
  }
  if (answer.kind === 'appImage' && typeof answer.path === 'string' && typeof answer.writable === 'boolean') {
    return { kind: 'appImage', path: answer.path, writable: answer.writable };
  }
  return null;
}

export function packageFormatOf(target: InstallTarget): PackageFormat | undefined {
  return target.kind === 'package' ? target.format : undefined;
}

/** How copy names a package: its file extension, the same in every language. */
export function packageLabel(format: PackageFormat): string {
  return `.${format}`;
}

/** The OS's words for a file it refused to replace: permission denied (13), read-only file system (30). */
const UNWRITABLE_FILE = /permission denied|read-only file system|os error (?:13|30)\b/i;

/**
 * The failed phase an install moves to. A package names its format; an AppImage that could not be
 * replaced, known before the download or told by the updater's error, names its own path. An
 * unknown target names nothing. The running version keeps working either way: nothing was installed.
 */
export function phaseAfterFailedInstall({
  target,
  version,
  message,
}: {
  target: InstallTarget | null;
  version: string | null;
  message: string;
}): UpdatePhase {
  const failed = { kind: 'failed', operation: 'install', message } as const;
  if (version === null || target === null) return failed;
  if (target.kind === 'package') return { ...failed, recovery: { kind: 'package', format: target.format, version } };
  if (target.kind === 'appImage' && (!target.writable || UNWRITABLE_FILE.test(message))) {
    return { ...failed, recovery: { kind: 'appImage', path: target.path, version } };
  }
  return failed;
}

/** Rust's account of a saved package (`SavedPackage` in `update_install.rs`). */
export interface SavedPackage {
  readonly version: string;
  readonly format: PackageFormat;
  readonly path: string;
  readonly command: string;
}

export type PackageReadyPhase = Extract<UpdatePhase, { kind: 'packageReady' }>;

export function phaseAfterSavedPackage(saved: SavedPackage): PackageReadyPhase {
  return {
    kind: 'packageReady',
    version: releaseVersion(saved.version),
    format: saved.format,
    path: saved.path,
    command: saved.command,
  };
}

export interface CheckPolicyInput extends Partial<Omit<AutomaticDueInput, 'now' | 'lastSuccessAt'>> {
  readonly isDesktop: boolean;
  readonly now: number;
  readonly lastCheckedAt: number | null;
  readonly automatic: boolean;
  /** Did the user press it in settings themselves? Then the interval is ignored. */
  readonly manual?: boolean;
  readonly feedServesPlatform?: boolean;
}

/** Never on the web, where a tab cannot replace itself. A press checks on any platform. */
export function shouldCheckForUpdate({
  isDesktop,
  now,
  lastCheckedAt,
  automatic,
  manual = false,
  lastAttemptAt = null,
  consecutiveFailures = 0,
  feedServesPlatform: servesPlatform = true,
}: CheckPolicyInput): boolean {
  if (!isDesktop) return false;
  if (manual) return true;
  if (!automatic || !servesPlatform) return false;
  return isAutomaticCheckDue({ now, lastSuccessAt: lastCheckedAt, lastAttemptAt, consecutiveFailures });
}

/**
 * A dismissal means "not now": it expires a day later or when the version goes up. One without a
 * time (stored before the hold existed) or from a clock that went backwards has expired.
 */
export function shouldSurfaceVersion(
  version: string,
  dismissedVersion: string | null,
  dismissedAt: number | null,
  now: number,
): boolean {
  if (!version) return false;
  if (version !== dismissedVersion || dismissedAt === null) return true;
  const held = now - dismissedAt;
  return held < 0 || held >= DISMISSAL_HOLD_MS;
}

/**
 * An automatic result never moves the state backwards or sideways: it may replace only a
 * phase that shows no work in progress and no answer waiting for the person.
 */
export function canAutomaticResultReplace(phase: UpdatePhase): boolean {
  return (
    phase.kind === 'idle' ||
    phase.kind === 'current' ||
    (phase.kind === 'failed' && phase.operation === 'check')
  );
}

export interface FoundUpdate {
  readonly version: string;
  readonly notes: string | null;
  /** The macOS version the update needs when this Mac runs an older one. */
  readonly requiredSystemVersion?: string | null;
  /** Set on a deb or rpm build, which downloads the package for the person to install. */
  readonly packageFormat?: PackageFormat;
}

export interface CheckResultInput {
  readonly found: FoundUpdate | null;
  readonly manual: boolean;
  readonly phase: UpdatePhase;
  readonly readyVersion: string | null;
  /** The package saved in this session, which the person installs themselves. */
  readonly savedPackage?: PackageReadyPhase | null;
  readonly dismissedVersion: string | null;
  readonly dismissedAt: number | null;
  readonly now: number;
}

/**
 * The phase a finished check moves to, or `null` to leave the screen alone. A version already
 * installed or saved as a package in this session is never offered for download again: asked
 * for, it shows the restart or the install command; unasked, it stays silent.
 */
export function phaseAfterCheck({
  found,
  manual,
  phase,
  readyVersion,
  savedPackage = null,
  dismissedVersion,
  dismissedAt,
  now,
}: CheckResultInput): UpdatePhase | null {
  // A running download is the answer; not even a press replaces it.
  if (phase.kind === 'downloading') return null;
  const newerOnScreen =
    (phase.kind === 'available' || phase.kind === 'unsupported') && found !== null && found.version !== phase.version;
  if (!manual && !canAutomaticResultReplace(phase) && !newerOnScreen) return null;
  if (!found) return manual ? { kind: 'current' } : null;
  if (found.version === readyVersion) return manual ? { kind: 'ready', version: found.version } : null;
  if (found.version === savedPackage?.version) return manual ? savedPackage : null;
  if (!manual && !shouldSurfaceVersion(found.version, dismissedVersion, dismissedAt, now)) return null;
  if (found.requiredSystemVersion) {
    return { kind: 'unsupported', version: found.version, requiredSystemVersion: found.requiredSystemVersion };
  }
  return {
    kind: 'available',
    version: found.version,
    notes: found.notes,
    ...(found.packageFormat ? { packageFormat: found.packageFormat } : {}),
  };
}

/** A failed check never hides a restart that is waiting; an automatic failure changes nothing. */
export function phaseAfterFailedCheck({
  manual,
  readyVersion,
  message,
}: {
  manual: boolean;
  readyVersion: string | null;
  message: string;
}): UpdatePhase | null {
  if (!manual) return null;
  if (readyVersion) return { kind: 'ready', version: readyVersion };
  return { kind: 'failed', operation: 'check', message };
}

const BYTES_PER_MEGABYTE = 1024 * 1024;

/**
 * The feed's version is `X.Y.Z+<source tree>` so the app can tell two builds of one version apart
 * (`src-tauri/src/app_shell/update_offer.rs`). A person reads `X.Y.Z`, and Later remembers that.
 */
export function releaseVersion(feedVersion: string): string {
  return feedVersion.split('+', 1)[0] ?? feedVersion;
}

export function formatMegabytes(bytes: number): string {
  return (Math.max(0, bytes) / BYTES_PER_MEGABYTE).toFixed(1);
}

export { formatDownloadProgress } from '@/shared/lib/locale-text/progress-format';

/** One paragraph of release notes is enough. A popover that becomes reading material goes unread. */
export function summarizeNotes(notes: string | null | undefined, maxChars = 220): string | null {
  if (!notes) return null;
  const firstBlock = notes.trim().split(/\n{2,}/)[0]?.replace(/\s+/g, ' ').trim();
  if (!firstBlock) return null;
  if (firstBlock.length <= maxChars) return firstBlock;
  return `${firstBlock.slice(0, maxChars - 1).trimEnd()}…`;
}
