import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { pageSchedules, subscribePageSchedules } from '@/shared/lib/navigation/page-schedules';
import { subscribeWaitsTold, waitsAreTold } from '@/shared/lib/navigation/waits-told';
import { closingPreference } from '@/shared/lib/preferences/closing-preference';

/** Rust's word that the person asked to quit while there is something to ask about (`src-tauri/src/app_shell/quit.rs`). */
const QUIT_ASKED_EVENT = 'quit-asked';

/** `shown` stops the wait after which Rust quits without an answer. */
export type QuitAnswer = 'shown' | 'stay' | 'quit';

export function answerQuit(answer: QuitAnswer): void {
  void nativeInvoke()?.('quit_question_answered', { answer }).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
}

/** Calls `ask` each time the person asks to quit and Rust was told that ending asks. Returns the detach. */
export function followQuitAsks(ask: () => void): () => void {
  if (!nativeInvoke()) return () => undefined;
  let stopped = false;
  let unlisten: () => void = () => undefined;
  const start = async () => {
    const { listen } = await import('@tauri-apps/api/event');
    const detach = await listen(QUIT_ASKED_EVENT, ask);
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
const told = (held: boolean) => ({
  held,
  runsSchedule: pageSchedules().runs,
  nextScheduleAt: pageSchedules().nextAt,
  choices: { endsWithWindow: closingPreference.read() === 'quit', tellsOfWaits: waitsAreTold() },
});

/** A page that loads again starts from nothing held and no schedule, on both sides. */
let last = JSON.stringify({ held: false, runsSchedule: false, nextScheduleAt: null, choices: { endsWithWindow: false, tellsOfWaits: false } });
let telling = false;

/**
 * Tells Rust whether a quit must ask here first, so one with nothing to lose or stop never waits for the page, and what it
 * needs once the window is closed: what the schedules do and what the person chose. One message at a time, always the
 * newest answer, so two quick changes cannot arrive in the wrong order.
 */
export async function tellQuitAsks(held: () => boolean): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke || telling) return;
  telling = true;
  try {
    for (;;) {
      const now = told(held());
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
  const stops = [subscribePageSchedules(tell), subscribeWaitsTold(tell), closingPreference.subscribe(tell)];
  return () => stops.forEach((stop) => stop());
}
