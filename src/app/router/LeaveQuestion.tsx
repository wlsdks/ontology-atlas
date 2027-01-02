import { useBlocker } from '@tanstack/react-router';
import { lazy, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { hasStoredDrafts } from '@/entities/docs-vault';
import { answerQuit, followQuitAsks, followWhatRustKnows, tellQuitAsks } from './tauri-quit';
import { knowForClosedWindow } from '@/shared/lib/desktop-shell/closed-window';
import { dropGrowthReplayRequest } from '@/shared/lib/map-canvas/growth-replay-request';
import { goesOnAfterQuit } from '@/shared/lib/desktop-shell/goes-on-after-quit';
import { nothingGoingOn, nothingRunning, runningThings, subscribeRunning, thingsGoingOn } from '@/shared/lib/navigation/running-things';
import { requestSurfacesClose } from '@/shared/lib/keyboard/surface-requests';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import {
  answerAskedClose,
  askedClose,
  askedEnding,
  asksAboutAgents,
  dropUnsavedText,
  endingLosesOnlyPictures,
  endingLosesWords,
  endAsking,
  hasUnsavedText,
  moveDropsUnsavedText,
  resumeUnsavedText,
  subscribeEndingAsks,
  subscribeUnsavedText,
  type MoveEnd,
} from '@/shared/lib/navigation/unsaved-text';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { agentsAfterQuitPreference } from '@/shared/lib/preferences/agents-after-quit-preference';
import { Button, Dialog } from '@/shared/ui';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';

const AgentsAtQuit = lazy(() => import('./AgentsAtQuit').then((module) => ({ default: module.AgentsAtQuit })));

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

/** The text beside a pasted picture outlives the app, so only the picture is called lost, and nothing is discarded. */
const WORDS_WITH_PICTURES = {
  quit: { ...WORDS.quit, body: 'quitBodyPictures', leave: 'quit' },
  restart: { ...WORDS.restart, body: 'restartBodyPictures', leave: 'restart' },
} as const;

const TEXT_FIELD = 'textarea, input:not([type="checkbox"], [type="radio"], [type="button"]), [contenteditable="true"]';

/** The text field the person last wrote in, wherever focus has gone since. */
function useLastWrittenIn() {
  const field = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const note = ({ target }: Event) => {
      if (target instanceof HTMLElement && target.matches(TEXT_FIELD)) field.current = target;
    };
    // A terminal sends its keys on without an `input` event.
    const noteKey = (event: KeyboardEvent) => {
      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) note(event);
    };
    document.addEventListener('input', note, true);
    document.addEventListener('keydown', noteKey, true);
    return () => {
      document.removeEventListener('input', note, true);
      document.removeEventListener('keydown', noteKey, true);
    };
  }, []);
  return field;
}

/**
 * Rust holds a quit back only while it knows there is something to ask about, and asks here first. Answers whether it
 * can also quit once the agents are done, and `goesOnRef`, whether they go on without Atlas once it does.
 */
function useQuitAsks() {
  const language = useLocale();
  const [canEndWhenDone, setCanEndWhenDone] = useState(false);
  const goesOnRef = useRef(false);
  useEffect(() => knowForClosedWindow({ language }), [language]);
  useEffect(() => {
    const tell = () => void tellQuitAsks();
    tell();
    const stops = [subscribeEndingAsks(tell), followWhatRustKnows(tell)];
    return () => stops.forEach((stop) => stop());
  }, []);
  useEffect(() => followQuitAsks((canEnd) => {
    setCanEndWhenDone(canEnd);
    goesOnRef.current = goesOnAfterQuit() && agentsAfterQuitPreference.read() === 'goOn';
    endAsking('quit', () => answerQuit(goesOnRef.current ? 'leaveAtWork' : 'quit'), () => answerQuit('stay'));
  }), []);
  return { canEndWhenDone, goesOnRef };
}

/**
 * Asks before any move of the router that would drop unsaved text (a press in the app, Back, or a link
 * from outside it), before a dialog that holds such text closes (`closeKeepingUnsavedText`), and before the
 * app quits or restarts while typed words are held or something runs in it (`endAsking`). One question stands above every
 * screen, and a second one while it is open takes the first one's place.
 */
export function LeaveQuestion() {
  const t = useTranslations('leaveQuestion');
  const unsaved = useSyncExternalStore(subscribeUnsavedText, hasUnsavedText, () => false);
  const closing = useSyncExternalStore(subscribeUnsavedText, askedClose, () => null);
  const ending = useSyncExternalStore(subscribeUnsavedText, askedEnding, () => null);
  const { canEndWhenDone, goesOnRef } = useQuitAsks();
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
  const running = useSyncExternalStore(subscribeRunning, runningThings, nothingRunning);
  const stops = useHeldValue(ending ? running : null) ?? nothingRunning();
  const losesWords = useHeldValue(open ? (!ending || endingLosesWords() ? 'some' : 'none') : null) !== 'none';
  const picturesOnly = useHeldValue(ending ? (endingLosesOnlyPictures() ? 'yes' : 'no') : null) === 'yes';
  const goingOn = useSyncExternalStore(subscribeRunning, thingsGoingOn, nothingGoingOn);
  const agents = useHeldValue(open ? (ending === 'quit' && asksAboutAgents() ? goingOn : nothingGoingOn()) : null) ?? nothingGoingOn();
  // What goes on without Atlas is no reason to stay.
  const endsTerminals = stops.terminals > 0 && !(goesOnAfterQuit() && (asked === 'restart' || agentsAfterQuitPreference.read() !== 'stop'));
  const offersWhenDone = canEndWhenDone && asked === 'quit' && !losesWords && stops.agents + stops.chats > 0;
  const quitWhenDone = () => {
    stay();
    answerQuit('whenDone');
  };
  const words = picturesOnly && asked !== 'leave' ? WORDS_WITH_PICTURES[asked] : (withDrafts ? WORDS_WITH_DRAFTS : WORDS)[asked];
  useEffect(() => {
    if (ending === 'quit') answerQuit('shown');
  }, [ending]);

  const stopped = (
    <>
      {endsTerminals ? <p>{t('terminals', { count: stops.terminals })}</p> : null}
      {stops.chats > 0 ? <p>{t('chats', { count: stops.chats })}</p> : null}
      {endsTerminals ? <p>{t('staysOnDisk')}</p> : null}
      {stops.notKept > 0 ? <p>{t('notKept', { count: stops.notKept })}</p> : null}
      {losesWords ? <p>{t(words.body)}</p> : null}
    </>
  );
  if (agents.length > 0) {
    return (
      <Dialog open={open} onClose={stay} role="alertdialog" labelledBy={TITLE_ID} size="md" initialFocus="none" testId="leave-question">
        <SilentSuspense>
          <AgentsAtQuit
            titleId={TITLE_ID}
            rows={agents}
            onStay={stay}
            onEnd={(goOn) => {
              goesOnRef.current = goOn;
              leave();
            }}
          >
            {stopped}
          </AgentsAtQuit>
        </SilentSuspense>
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onClose={stay} role="alertdialog" labelledBy={TITLE_ID} size="sm" testId="leave-question">
      <h2 id={TITLE_ID} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(words.title)}</h2>
      <div className="mt-3 grid gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
        {stopped}
        {offersWhenDone ? <p>{t('whenDone')}</p> : null}
      </div>
      {/* The answer that loses nothing stands first, so the keyboard starts on it. */}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={stay}>{t(words.stay)}</Button>
        {offersWhenDone ? <Button variant="outline" onClick={quitWhenDone}>{t('quitWhenDone')}</Button> : null}
        <Button variant="danger" data-confirm-step onClick={leave}>{t(losesWords ? words.leave : asked === 'restart' ? 'restart' : 'quit')}</Button>
      </div>
    </Dialog>
  );
}
