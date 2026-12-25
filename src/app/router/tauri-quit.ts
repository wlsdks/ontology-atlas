import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { pageSchedules } from '@/shared/lib/navigation/page-schedules';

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

/** What Rust was last told; a page that loads again starts from nothing held and no schedule, on both sides. */
let told = { held: false, runs: false, nextAt: null as number | null };
let telling = false;

/**
 * Tells Rust whether a quit must ask here first, so one with nothing to lose or stop never waits for the page, and what the
 * schedules do, for a closed window. One message at a time, always the newest answer, so two quick changes cannot arrive in
 * the wrong order.
 */
export async function tellQuitAsks(held: () => boolean): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke || telling) return;
  telling = true;
  try {
    for (;;) {
      const now = { held: held(), ...pageSchedules() };
      if (now.held === told.held && now.runs === told.runs && now.nextAt === told.nextAt) return;
      await invoke('quit_words_held', { held: now.held, runsSchedule: now.runs, nextScheduleAt: now.nextAt });
      told = now;
    }
  } catch (error) {
    reportWebviewError('unhandledrejection', error);
  } finally {
    telling = false;
  }
}
