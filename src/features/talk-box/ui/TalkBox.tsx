import { useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { nameOfProgram, wordsAbout, type TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import type { TalkView } from '@/shared/contract/task-asks';
import { useComposerSizing } from '@/shared/lib/agent-chat/use-composer-sizing';
import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { StrayKey } from '@/shared/lib/keyboard/stray-key';
import { chatSendKey } from '@/shared/lib/preferences/agent-default-preferences';
import { Button } from '@/shared/ui';
import { CHAT_COMPOSER_CARD_CLASS } from '@/shared/ui/agent-dock/chat-composer-card';
import { focusMessageField } from '@/shared/ui/agent-dock/focus-message-field';
import { ComposerSend, ComposerStop, ComposerText } from '@/shared/ui/agent-dock/chat-composer';

import type { BoxNotice } from '../model/talk-boxes';
import { OpenTerminal } from './OpenTerminal';
import type { TalkBoxHandle } from './use-talk-box';

/** Refusals that nothing but a look in the terminal helps. */
const HELPED_IN_TERMINAL = ['talk-send-agent-gone', 'talk-send-half-typed', 'talk-send-line-not-found', 'talk-send-menu-stands', 'talk-send-no-talk', 'talk-send-not-heard', 'talk-stop-line-not-found', 'talk-stop-agent-gone', 'talk-stop-menu-stands', 'talk-stop-no-talk'];
const KNOWN = /^talk-(send|stop)-/;

export const ANSWER_FIRST: BoxNotice = { is: 'refused', what: 'send', code: 'talk-send-agent-asks' };

export const isAnswerFirst = (notice: BoxNotice | null): boolean => notice?.is === 'refused' && notice.code === 'talk-send-agent-asks';

export const needsTerminal = (notice: BoxNotice): boolean =>
  notice.is === 'stop-not-told' || (notice.is === 'refused' && (HELPED_IN_TERMINAL.includes(notice.code) || !KNOWN.test(notice.code)));

export function useNoticeWords(program: TalkProgramId): (notice: BoxNotice) => string {
  const t = useTranslations('talkBox');
  const sentenceOf = useFailureSentence();
  return (notice) => {
    switch (notice.is) {
      case 'returned': return `${t(`why.${notice.why}`, { program: nameOfProgram(program) })} ${t('isBack')}`;
      case 'stop-not-told': return t('stopNotConfirmed');
      case 'refused': return wordsAbout(program, sentenceOf(notice.code, t(notice.what === 'send' ? 'notSent' : 'notStopped')).sentence);
    }
  };
}

export interface BoxRests {
  /** That nothing runs, or why it could not go on. */
  says: string;
  /** What the button says; `null` where the work cannot go on from here now, and what was written waits. */
  word: string | null;
  isStarting: boolean;
  /** Before what it says. */
  mark?: ReactNode;
  /** Beside the button. */
  more?: ReactNode;
}

export interface TalkBoxProps {
  box: TalkBoxHandle;
  /** Whom the words go to. */
  program: TalkProgramId;
  view: Pick<TalkView, 'stands' | 'stopping'>;
  /** A question of the agent waits for the person here, so neither Send nor Stop acts. */
  isAsked: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** The box grows to a share of its height. */
  panelRef: RefObject<HTMLElement | null>;
  /** What can be done without writing, over the box. */
  above?: ReactNode;
  /** Set while no agent runs, so the box goes on with the work. */
  rests?: BoxRests | null;
  /** Knows an Enter or Escape that was meant for what had the keyboard before the box. */
  strayKey: StrayKey;
}

/** Where the person writes to the agent of a terminal, and stops it. */
export function TalkBox({ box, program, view: { stands, stopping }, isAsked, inputRef, panelRef, above, rests = null, strayKey }: TalkBoxProps) {
  const t = useTranslations('talkBox');
  const wordsOf = useNoticeWords(program);
  const mirrorRef = useRef<HTMLTextAreaElement>(null);
  const { draft, isStopping: isStopSent, notice: ownNotice } = box.state;
  useComposerSizing({ draft, inputRef, mirrorRef, panelRef, composerFocusRequest: 0, minRows: 1 });

  const isHeld = isAsked || stands === 'asks' || stands === 'asks-elsewhere';
  const isWorking = stands === 'works';
  const isStopping = isStopSent || stopping === 'asked';
  const isEmpty = draft.trim() === '';
  const sendKey = chatSendKey.use();
  const [isEnterRefused, setIsEnterRefused] = useState(false);
  if (isEnterRefused && !isHeld) setIsEnterRefused(false);
  // The box itself says so once the end is known, and its button goes on with these words.
  const isToldByRest = rests !== null && ownNotice?.is === 'refused' && ownNotice.code === 'talk-send-agent-gone';
  const notice: BoxNotice | null = isEnterRefused ? ANSWER_FIRST : (isToldByRest ? null : ownNotice) ?? (stopping === 'not-told' ? { is: 'stop-not-told' } : null);

  const send = () => {
    if (rests ? rests.isStarting || rests.word === null : isEmpty) return;
    if (isHeld) return setIsEnterRefused(true);
    box.send();
    inputRef.current?.focus({ preventScroll: true });
  };
  const stop = () => {
    if (isStopping || isHeld) return;
    box.stop();
    inputRef.current?.focus({ preventScroll: true });
  };
  const takesKey = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const isEnter = event.key === 'Enter' && !event.shiftKey;
    if (event.key !== 'Escape' && !isEnter) return false;
    if (isImeComposing(event)) return true;
    if (strayKey.takes(event)) {
      event.preventDefault();
      return true;
    }
    if (isEnter) return false;
    if (!isWorking || isHeld || event.defaultPrevented) return false;
    event.preventDefault();
    if (!event.repeat) stop();
    return true;
  };

  return (
    <div data-testid="talk-box" data-toast-wall="bottom" onMouseDown={focusMessageField} className={cn(CHAT_COMPOSER_CARD_CLASS, 'rounded-panel border-[color:var(--color-border-strong)] bg-[color:var(--color-raised)] py-2 pl-2.25 pr-2')}>
      {above ? <div className="-ml-2.25 -mr-2 -mt-2 mb-2 border-b border-[color:var(--color-border-soft)] py-2 pl-3.75 pr-2 empty:hidden">{above}</div> : null}
      <div role="status" className={cn('flex min-w-0 items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]', (notice ?? rests) && 'pb-1.5 pl-1.5 pt-0.5')}>
        {rests && !notice ? rests.mark : null}
        {rests && !notice ? <p data-testid="talk-box-rests" className="min-w-0 break-keep">{rests.says}</p> : null}
        {notice ? <p data-testid="talk-box-notice" className="min-w-0 break-keep">{wordsOf(notice)}</p> : null}
        {notice && needsTerminal(notice) ? <OpenTerminal onPress={box.openTerminal} /> : null}
      </div>
      <div className="flex min-w-0 items-end gap-2">
        <div className="min-w-0 flex-1">
          <ComposerText
            inputRef={inputRef}
            mirrorRef={mirrorRef}
            mirrorTestId="talk-box-mirror"
            testId="talk-box-text"
            label={rests ? t('goOn') : t('label', { program: nameOfProgram(program) })}
            placeholder={t(isHeld ? 'answerFirst' : isWorking ? 'readsNext' : 'goOn')}
            text={draft}
            isLine
            onWrite={box.write}
            takesKey={takesKey}
            onSubmit={send}
          />
        </div>
        <span className="flex flex-none items-center gap-1.5">
          {isWorking ? <ComposerStop label={t(isStopping ? 'stopping' : 'stop')} testId="talk-box-stop" isDisabled={isStopping || isHeld} onStop={stop} /> : null}
          {rests && rests.word !== null ? <>{rests.more}<Button size="sm" variant={isEmpty ? 'fill' : 'primary'} data-testid="work-continue" disabled={rests.isStarting} onClick={({ detail }) => { if (detail <= 1) send(); }}>{rests.word}</Button></> : null}
          {/* It stands also while there is nothing to send, so a second click after sending is never on Stop. */}
          {rests ? null : <ComposerSend isWord label={t('send')} hint={isHeld ? t('sendWhenAnswered') : sendKey === 'enter' ? t('hint') : t('hintCommand', { key: commandKey() })} testId="talk-box-send" isDisabled={isEmpty || isHeld} onSend={send} />}
        </span>
      </div>
    </div>
  );
}
