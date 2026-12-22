import { useBlocker } from '@tanstack/react-router';
import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { requestSurfacesClose } from '@/shared/lib/keyboard/surface-requests';
import { answerAskedClose, askedClose, dropUnsavedText, hasUnsavedText, moveDropsUnsavedText, subscribeUnsavedText, type MoveEnd } from '@/shared/lib/navigation/unsaved-text';
import { Button, Dialog } from '@/shared/ui';

const TITLE_ID = 'leave-question-title';

const asksAbout = ({ current, next }: { current: MoveEnd; next: MoveEnd }) => moveDropsUnsavedText(current, next);

/**
 * Asks before any move of the router that would drop unsaved text (a press in the app, Back, or a link
 * from outside it), and before a dialog that holds such text closes (`closeKeepingUnsavedText`). One question stands above every screen, and a second move while it is open takes the
 * first one's place. Closing the window is the browser's own warning, which a form sets itself.
 */
export function LeaveQuestion() {
  const t = useTranslations('leaveQuestion');
  const unsaved = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false);
  const closing = useSyncExternalStore(subscribeUnsavedText, askedClose, () => null);
  const move = useBlocker({
    shouldBlockFn: asksAbout,
    withResolver: true,
    // With nothing to lose there is no blocker at all, so a move stays as immediate as it was.
    disabled: !unsaved,
    enableBeforeUnload: false,
  });
  const stay = () => {
    if (closing) answerAskedClose(false);
    else move.reset?.();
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

  return (
    <Dialog open={closing !== null || move.status === 'blocked'} onClose={stay} role="alertdialog" labelledBy={TITLE_ID} size="sm" testId="leave-question">
      <h2 id={TITLE_ID} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</h2>
      <p className="mt-3 text-body text-[color:var(--color-text-secondary)]">{t('body')}</p>
      {/* The answer that loses nothing stands first, so the keyboard starts on it. */}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={stay}>{t('keepEditing')}</Button>
        <Button variant="danger" data-confirm-step onClick={leave}>{t('discardAndLeave')}</Button>
      </div>
    </Dialog>
  );
}
