import { knowForClosedWindow } from '@/shared/lib/desktop-shell/closed-window';
import { windowReturns } from '@/shared/lib/desktop-shell/window-returns';
import { useEffect, useSyncExternalStore } from 'react';
import { isDesktopShell } from '@/shared/lib/desktop-shell/desktop-shell';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import {
  AUTO_CHECK_TICK_MS,
  CHECK_TIMEOUT_MS,
  DISMISSED_AT_KEY,
  DISMISSED_VERSION_KEY,
  LAST_CHECK_KEY,
  feedServesPlatform,
  IN_PLACE_TARGET,
  installTargetFrom,
  isLinuxPlatform,
  packageFormatOf,
  phaseAfterCheck,
  phaseAfterFailedCheck,
  phaseAfterFailedInstall,
  phaseAfterSavedPackage,
  readUpdateAutoCheck,
  releaseVersion,
  shouldCheckForUpdate,
  type InstallTarget,
  type PackageFormat,
  type PackageReadyPhase,
  type SavedPackage,
  type UpdatePhase,
} from './update-state';
import { deadline, holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { endAsking } from '@/shared/lib/navigation/unsaved-text';
import { readStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

const FIRST_CHECK_DELAY_MS = 4_000;

/** Blocked storage is treated as no memory: failing to remember beats failing to update. */
function readStored(key: string): string | null {
  return readStoredText(key);
}

function writeStored(key: string, value: string): void {
  writeStoredText(key, value);
}

export interface UpdateSessionState {
  readonly phase: UpdatePhase;
  readonly noticeHidden: boolean;
  readonly pendingVersion: string | null;
  readonly readyVersion: string | null;
  /** A package saved this session: a later check stays silent about its version. */
  readonly savedPackage: PackageReadyPhase | null;
  readonly lastCheckedAt: number | null;
  readonly dismissedVersion: string | null;
  readonly dismissedAt: number | null;
}

const SERVER_STATE: UpdateSessionState = {
  phase: { kind: 'idle' },
  noticeHidden: false,
  pendingVersion: null,
  readyVersion: null,
  savedPackage: null,
  lastCheckedAt: null,
  dismissedVersion: null,
  dismissedAt: null,
};

/*
 * The update state lives for the process, not for a mount: the provider remounts when the locale
 * changes, and a version installed or downloading in this session must survive that.
 */
let session: UpdateSessionState | null = null;
const listeners = new Set<() => void>();
let lastAttemptAt: number | null = null;
let consecutiveFailures = 0;
let checkInFlight: Promise<void> | null = null;
let manualCheckPending = false;
let installing = false;

function readSession(): UpdateSessionState {
  if (!session) {
    const last = Number(readStored(LAST_CHECK_KEY));
    const dismissedAt = Number(readStored(DISMISSED_AT_KEY));
    // The page that installed it may be gone, with its window; the app that runs is still the old one.
    const installed = windowReturns()?.installedUpdate ?? null;
    session = {
      ...SERVER_STATE,
      ...(installed ? { phase: { kind: 'ready', version: installed }, pendingVersion: installed, readyVersion: installed } : {}),
      lastCheckedAt: Number.isFinite(last) && last > 0 ? last : null,
      dismissedVersion: readStored(DISMISSED_VERSION_KEY) || null,
      dismissedAt: Number.isFinite(dismissedAt) && dismissedAt > 0 ? dismissedAt : null,
    };
  }
  return session;
}

function patchSession(patch: Partial<UpdateSessionState>): void {
  session = { ...readSession(), ...patch };
  knowForClosedWindow({ isInstalling: installing, installedUpdate: session.readyVersion });
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function readPlatform(): string {
  return window.navigator.platform || window.navigator.userAgent;
}

async function fetchUpdate() {
  const { check } = await import('@tauri-apps/plugin-updater');
  let timer: CancelDelay | undefined;
  // The plugin's own timeout covers the network; the race also covers a bridge that never answers.
  const unanswered = new Promise<never>((_, reject) => {
    timer = deadline(() => reject(new Error('update check timed out')), CHECK_TIMEOUT_MS);
  });
  try {
    return await Promise.race([check({ timeout: CHECK_TIMEOUT_MS }), unanswered]);
  } finally {
    timer?.();
  }
}

/**
 * The macOS version an offered update needs when this Mac runs an older one. Rust reads the floor
 * from the feed's raw JSON, because the updater drops fields it does not know, and compares it with
 * the system's own version, because WebKit's user agent freezes the macOS number.
 */
async function readRequiredSystemVersion(release: Record<string, unknown>): Promise<string | null> {
  const invoke = nativeInvoke();
  return invoke ? invoke<string | null>('update_required_system_version', { release }) : null;
}

/** A Linux build's format, which never changes while it runs; an AppImage's folder can. */
let buildTarget: InstallTarget | null = null;

/** Only a Linux build asks Rust. An answer that fails or is not understood throws, never installs in place. */
async function readInstallTarget(): Promise<InstallTarget> {
  if (!isLinuxPlatform(readPlatform())) return IN_PLACE_TARGET;
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('update-target-unreadable');
  const target = installTargetFrom(await invoke<unknown>('update_install_target'));
  if (!target) throw new Error('update-target-unreadable');
  buildTarget = target;
  return target;
}

/** For a check, which needs only the format. */
async function readBuildTarget(): Promise<InstallTarget> {
  return buildTarget ?? readInstallTarget();
}

async function requestCheck(manual: boolean): Promise<void> {
  lastAttemptAt = Date.now();
  try {
    const update = await fetchUpdate();
    const version = update ? releaseVersion(update.version) : null;
    const requiredSystemVersion = update ? await readRequiredSystemVersion(update.rawJson) : null;
    const packageFormat = update ? packageFormatOf(await readBuildTarget()) : undefined;
    const now = Date.now();
    consecutiveFailures = 0;
    writeStored(LAST_CHECK_KEY, String(now));
    const state = readSession();
    const next = phaseAfterCheck({
      found: update && version ? { version, notes: update.body ?? null, requiredSystemVersion, packageFormat } : null,
      manual,
      phase: state.phase,
      readyVersion: state.readyVersion,
      savedPackage: state.savedPackage,
      dismissedVersion: state.dismissedVersion,
      dismissedAt: state.dismissedAt,
      now,
    });
    // The feed names another version or none, so "Later" holds nothing back any more.
    const dismissalOver = state.dismissedVersion !== null && state.dismissedVersion !== version;
    if (dismissalOver) {
      writeStored(DISMISSED_VERSION_KEY, '');
      writeStored(DISMISSED_AT_KEY, '');
    }
    patchSession({
      lastCheckedAt: now,
      ...(dismissalOver ? { dismissedVersion: null, dismissedAt: null } : {}),
      // A version this Mac cannot open is never pending: nothing offers to install it.
      pendingVersion: version && !requiredSystemVersion ? version : state.readyVersion,
      ...(next ? { phase: next } : {}),
    });
  } catch (error) {
    consecutiveFailures += 1;
    const next = phaseAfterFailedCheck({
      manual,
      readyVersion: readSession().readyVersion,
      message: error instanceof Error ? error.message : String(error),
    });
    if (next) patchSession({ phase: next });
  }
}

async function runCheck(manual: boolean): Promise<void> {
  const running = requestCheck(manual);
  checkInFlight = running;
  try {
    await running;
  } finally {
    if (checkInFlight === running) checkInFlight = null;
  }
}

async function checkForUpdates(manual = false): Promise<void> {
  const state = readSession();
  if (
    !shouldCheckForUpdate({
      isDesktop: isDesktopShell(),
      now: Date.now(),
      lastCheckedAt: state.lastCheckedAt,
      automatic: readUpdateAutoCheck() === 'on',
      manual,
      lastAttemptAt,
      consecutiveFailures,
      feedServesPlatform: feedServesPlatform(readPlatform()),
    })
  ) {
    return;
  }
  if (!manual) {
    if (!checkInFlight) await runCheck(false);
    return;
  }
  if (state.phase.kind === 'downloading' || installing) {
    // The version being downloaded is the answer; a press brings its card back.
    patchSession({ noticeHidden: false });
    return;
  }
  // One press at a time: a second press while one waits or runs queues nothing.
  if (manualCheckPending) return;
  manualCheckPending = true;
  patchSession({ phase: { kind: 'checking' } });
  try {
    while (checkInFlight) await checkInFlight;
    await runCheck(true);
  } finally {
    manualCheckPending = false;
  }
}

interface PackageProgress {
  readonly received: number;
  readonly total: number | null;
}

/**
 * A deb or rpm is never installed here: Rust asks the feed itself, downloads the package, checks
 * its signature, keeps it in the Downloads folder and returns the command the person runs.
 */
async function downloadPackage(version: string, format: PackageFormat): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('no app runtime');
  const { Channel } = await import('@tauri-apps/api/core');
  const progress = new Channel<PackageProgress>();
  progress.onmessage = ({ received, total }) =>
    patchSession({ phase: { kind: 'downloading', version, received, total, packageFormat: format } });
  patchSession({ phase: { kind: 'downloading', version, received: 0, total: null, packageFormat: format } });
  const saved = await invoke<SavedPackage | null>('update_download_package', { progress });
  if (!saved) {
    patchSession({ noticeHidden: false, phase: { kind: 'idle' } });
    return;
  }
  const ready = phaseAfterSavedPackage(saved);
  patchSession({ noticeHidden: false, savedPackage: ready, phase: ready });
}

async function install(): Promise<void> {
  // Install once only. Pressing twice, or again after a remount, would download twice.
  if (installing) return;
  installing = true;
  patchSession({ noticeHidden: false });
  let target: InstallTarget | null = null;
  let version: string | null = null;
  try {
    target = await readInstallTarget();
    const update = await fetchUpdate();
    if (!update) {
      patchSession({ phase: { kind: 'idle' }, pendingVersion: readSession().readyVersion });
      return;
    }
    version = releaseVersion(update.version);
    const requiredSystemVersion = await readRequiredSystemVersion(update.rawJson);
    if (requiredSystemVersion) {
      patchSession({
        phase: { kind: 'unsupported', version, requiredSystemVersion },
        pendingVersion: readSession().readyVersion,
      });
      return;
    }
    patchSession({ pendingVersion: version });
    if (version === readSession().readyVersion) {
      patchSession({ phase: { kind: 'ready', version } });
      return;
    }
    const { savedPackage } = readSession();
    if (version === savedPackage?.version) {
      patchSession({ phase: savedPackage });
      return;
    }
    if (target.kind === 'package') {
      await downloadPackage(version, target.format);
      return;
    }
    if (target.kind === 'appImage' && !target.writable) {
      // Nothing is downloaded that could not replace the file; the running version keeps working.
      patchSession({ phase: phaseAfterFailedInstall({ target, version, message: 'appimage-folder-unwritable' }) });
      return;
    }

    let received = 0;
    let total: number | null = null;
    const downloading = version;
    patchSession({ phase: { kind: 'downloading', version: downloading, received, total } });

    await update.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        total = event.data.contentLength ?? null;
      } else if (event.event === 'Progress') {
        received += event.data.chunkLength;
        patchSession({ phase: { kind: 'downloading', version: downloading, received, total } });
      }
    });

    patchSession({ readyVersion: downloading, noticeHidden: false, phase: { kind: 'ready', version: downloading } });
  } catch (error) {
    patchSession({
      noticeHidden: false,
      phase: phaseAfterFailedInstall({ target, version, message: error instanceof Error ? error.message : String(error) }),
    });
  } finally {
    installing = false;
    patchSession({});
  }
}

async function restart(): Promise<void> {
  const { relaunch } = await import('@tauri-apps/plugin-process');
  endAsking('restart', () => void relaunch());
}

function dismiss(): void {
  const { phase } = readSession();
  if (phase.kind === 'downloading') {
    patchSession({ noticeHidden: true });
    return;
  }
  if (phase.kind === 'available' || phase.kind === 'unsupported') {
    const now = Date.now();
    writeStored(DISMISSED_VERSION_KEY, phase.version);
    writeStored(DISMISSED_AT_KEY, String(now));
    patchSession({ dismissedVersion: phase.version, dismissedAt: now, phase: { kind: 'idle' } });
    return;
  }
  patchSession({ phase: { kind: 'idle' } });
}

function hide(): void {
  patchSession({ noticeHidden: true });
}

function showNotice(): void {
  patchSession({ noticeHidden: false });
}

const readServerState = () => SERVER_STATE;

/** Every judgement is in `update-state.ts`. The plugin is dynamically imported so a desktop-only module stays out of the web bundle. Mount it once: its timers are the automatic checks. */
export function useAppUpdate() {
  const state = useSyncExternalStore(subscribe, readSession, readServerState);

  useEffect(() => {
    if (!isDesktopShell()) return;
    const evaluate = () => void checkForUpdates(false);
    const evaluateWhenShown = () => {
      if (document.visibilityState === 'visible') evaluate();
    };
    // A beat after entry, so it does not compete with the first screen.
    const firstCheck = holdFor(evaluate, FIRST_CHECK_DELAY_MS);
    const tick = window.setInterval(evaluate, AUTO_CHECK_TICK_MS);
    document.addEventListener('visibilitychange', evaluateWhenShown);
    window.addEventListener('focus', evaluate);
    return () => {
      firstCheck();
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', evaluateWhenShown);
      window.removeEventListener('focus', evaluate);
    };
  }, []);

  return { ...state, check: checkForUpdates, install, restart, dismiss, hide, showNotice };
}

const readPendingVersion = () => readSession().pendingVersion;
const readReadyVersion = () => readSession().readyVersion;
const readNothing = () => null;

export function usePendingUpdate(): { pendingVersion: string | null; readyVersion: string | null } {
  return {
    pendingVersion: useSyncExternalStore(subscribe, readPendingVersion, readNothing),
    readyVersion: useSyncExternalStore(subscribe, readReadyVersion, readNothing),
  };
}
