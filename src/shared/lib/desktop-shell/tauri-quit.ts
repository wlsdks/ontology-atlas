import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/** Rust's word that the person asked to quit while the page holds words (`src-tauri/src/app_shell/quit.rs`). */
const QUIT_ASKED_EVENT = 'quit-asked';

/** `shown` stops the wait after which Rust quits without an answer. */
export type QuitAnswer = 'shown' | 'stay' | 'quit';

export function answerQuit(answer: QuitAnswer): void {
  void nativeInvoke()?.('quit_question_answered', { answer }).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
}

/** Calls `ask` each time the person asks to quit and Rust was told words are held. Returns the detach. */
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

/** What Rust was last told; a page that loads again starts from nothing held, on both sides. */
let told = false;
let telling = false;

/**
 * Tells Rust whether words are held, so a quit with none never waits for the page. One message at a
 * time, always the newest answer, so two quick changes cannot arrive in the wrong order.
 */
export async function tellWordsHeld(held: () => boolean): Promise<void> {
  const invoke = nativeInvoke();
  if (!invoke || telling) return;
  telling = true;
  try {
    while (held() !== told) {
      const now = held();
      await invoke('quit_words_held', { held: now });
      told = now;
    }
  } catch (error) {
    reportWebviewError('unhandledrejection', error);
  } finally {
    telling = false;
  }
}
