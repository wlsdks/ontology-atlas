import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { forClosedWindow, subscribeForClosedWindow } from '@/shared/lib/desktop-shell/closed-window';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { runningThings } from '@/shared/lib/navigation/running-things';
import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';
import { closingPreference } from '@/shared/lib/preferences/closing-preference';

/** Rust's word that the person asked to quit while there is something to ask about (`src-tauri/src/app_shell/quit.rs`). */
const QUIT_ASKED_EVENT = 'quit-asked';

/** `shown` stops the wait after which Rust quits without an answer. */
export type QuitAnswer = 'shown' | 'stay' | 'whenDone' | 'quit';

export function answerQuit(answer: QuitAnswer): void {
  void nativeInvoke()?.('quit_question_answered', { answer }).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
}

/**
 * Calls `ask` each time the person asks to quit and Rust was told that ending asks, with whether Rust can tell
 * when the agents are done. Returns the detach.
 */
export function followQuitAsks(ask: (canEndWhenDone: boolean) => void): () => void {
  if (!nativeInvoke()) return () => undefined;
  let stopped = false;
  let unlisten: () => void = () => undefined;
  const start = async () => {
    const { listen } = await import('@tauri-apps/api/event');
    const detach = await listen<boolean | null>(QUIT_ASKED_EVENT, ({ payload }) => ask(payload === true));
    if (stopped) detach();
    else unlisten = detach;
  };
  start().catch((error: unknown) => reportWebviewError('unhandledrejection', error));
  return () => {
    stopped = true;
    unlisten();
  };
}

/** What Rust has to know with nobody looking; `src-tauri/src/app_shell/quit.rs` takes it. */
function newsForRust(held: boolean) {
  const { schedules, isInstalling, isHeld, installedUpdate, tellsOfWaits, tellsOfWorkOverMinutes, tellsOfTaskEnds, noticesSound, keepsAwake, comesOut, language, lastRun } = forClosedWindow();
  const { terminals, chats } = runningThings();
  return {
    held,
    closedWindow: {
      schedules,
      isAtWork: isInstalling || isHeld || folderHolds.read().length > 0,
      kept: { terminals, chats, words: endingLosesWords() },
      installedUpdate,
      endsWithWindow: closingPreference.read() === 'quit',
      tellsOfWaits,
      tellsOfWorkOverMinutes,
      tellsOfTaskEnds,
      noticesSound,
      keepsAwake,
      comesOut,
      language,
      lastRun,
    },
  };
}

/** A page that loads starts from nothing said, on both sides. */
let last = '';
let telling = false;

/**
 * Tells Rust whether a quit must ask here first, so one with nothing to lose or stop never waits for the page, and what it
 * needs once the window is closed. One message at a time, always the
 * newest answer, so two quick changes cannot arrive in the wrong order.
 */
export async function tellQuitAsks(held: () => boolean): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke || telling) return;
  telling = true;
  try {
    for (;;) {
      const now = newsForRust(held());
      const words = JSON.stringify(now);
      if (words === last) return;
      await invoke('quit_words_held', now);
      last = words;
    }
  } catch (error) {
    reportWebviewError('unhandledrejection', error);
  } finally {
    telling = false;
  }
}

/** Calls `tell` whenever something of the above changed but the words held. Returns the detach. */
export function followWhatRustKnows(tell: () => void): () => void {
  const stops = [subscribeForClosedWindow(tell), folderHolds.subscribe(tell), closingPreference.subscribe(tell)];
  return () => stops.forEach((stop) => stop());
}
