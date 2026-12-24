import { useBlocker } from '@tanstack/react-router';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { hasStoredDrafts } from '@/entities/docs-vault';
import { answerQuit, followQuitAsks, tellWordsHeld } from '@/shared/lib/desktop-shell/tauri-quit';
import { dropGrowthReplayRequest } from '@/shared/lib/map-canvas/growth-replay-request';
import { requestSurfacesClose } from '@/shared/lib/keyboard/surface-requests';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import {
  answerAskedClose,
  askedClose,
  askedEnding,
  dropUnsavedText,
  endingLosesWords,
  endKeepingWords,
  hasUnsavedText,
  moveDropsUnsavedText,
  resumeUnsavedText,
  subscribeEndingLosesWords,
  subscribeUnsavedText,
  type MoveEnd,
} from '@/shared/lib/navigation/unsaved-text';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { Button, Dialog } from '@/shared/ui';

const TITLE_ID = 'leave-question-title';

/** Back over a modal closes the modal (`BackClosesLayer`), so no text behind it is at stake. */
const asksAbout = ({ current, next, action }: { current: MoveEnd; next: MoveEnd; action: string }) =>
  !(action === 'BACK' && modalStands()) && moveDropsUnsavedText(current, next);

const WORDS = {
  leave: { title: 'title', body: 'body', stay: 'keepEditing', leave: 'discardAndLeave' },
  quit: { title: 'quitTitle', body: 'quitBody', stay: 'keepWorking', leave: 'discardAndQuit' },
  restart: { title: 'restartTitle', body: 'restartBody', stay: 'keepWorking', leave: 'discardAndRestart' },
} as const;
/** The document editor's words outlive the app, so with some waiting the question does not call every word lost. */
const WORDS_WITH_DRAFTS = {
  leave: WORDS.leave,
  quit: { ...WORDS.quit, body: 'quitBodyDrafts' },
  restart: { ...WORDS.restart, body: 'restartBodyDrafts' },
} as const;

const TEXT_FIELD = 'textarea, input:not([type="checkbox"], [type="radio"], [type="button"]), [contenteditable="true"]';

/** The text field the person last wrote in, wherever focus has gone since. */
function useLastWrittenIn() {
  const field = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const note = ({ target }: Event) => {
      if (target instanceof HTMLElement && target.matches(TEXT_FIELD)) field.current = target;
    };
    document.addEventListener('input', note, true);
    return () => document.removeEventListener('input', note, true);
  }, []);
  return field;
}

/** Rust holds a quit back only while it knows words are held, and asks here before it lets them go. */
function useQuitAsks() {
  useEffect(() => {
    const tell = () => void tellWordsHeld(endingLosesWords);
    tell();
    return subscribeEndingLosesWords(tell);
  }, []);
  useEffect(() => followQuitAsks(() => endKeepingWords('quit', () => answerQuit('quit'), () => answerQuit('stay'))), []);
}

/**
 * Asks before any move of the router that would drop unsaved text (a press in the app, Back, or a link
 * from outside it), before a dialog that holds such text closes (`closeKeepingUnsavedText`), and before the
 * app quits or restarts while any typed words are held (`endKeepingWords`). One question stands above every
 * screen, and a second one while it is open takes the first one's place.
 */
export function LeaveQuestion() {
  const t = useTranslations('leaveQuestion');
  const unsaved = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false);
  const closing = useSyncExternalStore(subscribeUnsavedText, askedClose, () => null);
  const ending = useSyncExternalStore(subscribeUnsavedText, askedEnding, () => null);
  useQuitAsks();
  const move = useBlocker({
    shouldBlockFn: asksAbout,
    withResolver: true,
    // With nothing to lose there is no blocker at all, so a move stays as immediate as it was.
    disabled: !unsaved,
    enableBeforeUnload: false,
  });
  const intent = useFocusIntent();
  const lastWrittenIn = useLastWrittenIn();
  const stay = () => {
    // A press on a link takes focus off the text before the question opens, so the dialog has nothing to give it back to.
    intent.focus(lastWrittenIn, { preventScroll: true });
    // The move they turned back from may have been the way to a replay on the map.
    dropGrowthReplayRequest();
    if (closing) answerAskedClose(false);
    else resumeUnsavedText();
    // Staying in the app also withdraws a move that was waiting under the question about quitting.
    if (!closing || ending) move.reset?.();
  };
  const leave = () => {
    if (closing) {
      answerAskedClose(true);
      return;
    }
    if (move.status !== 'blocked') return;
    dropUnsavedText();
    move.proceed();
    // A link from outside shows a dialog of its own, so the ones it waited behind close now.
    if ('install' in move.next.search) requestSurfacesClose();
  };

  const open = closing !== null || move.status === 'blocked';
  // Held while the dialog leaves, so its words do not change on the way out.
  const asked = useHeldValue(open ? (ending ?? 'leave') : null) ?? 'leave';
  const withDrafts = useHeldValue(open ? (hasStoredDrafts() ? 'some' : 'none') : null) === 'some';
  const words = (withDrafts ? WORDS_WITH_DRAFTS : WORDS)[asked];
  useEffect(() => {
    if (ending === 'quit') answerQuit('shown');
  }, [ending]);

  return (
    <Dialog open={open} onClose={stay} role="alertdialog" labelledBy={TITLE_ID} size="sm" testId="leave-question">
      <h2 id={TITLE_ID} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(words.title)}</h2>
      <p className="mt-3 text-body text-[color:var(--color-text-secondary)]">{t(words.body)}</p>
      {/* The answer that loses nothing stands first, so the keyboard starts on it. */}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={stay}>{t(words.stay)}</Button>
        <Button variant="danger" data-confirm-step onClick={leave}>{t(words.leave)}</Button>
      </div>
    </Dialog>
  );
}
