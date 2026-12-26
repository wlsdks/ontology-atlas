import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import { cn } from '@/shared/lib/cn';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { Button } from '@/shared/ui/controls/button';
import { IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { MoruRequest } from '../model/moru-talk';

/** Longer than a hand already on its way takes to stop. */
export const NO_PRESS_YET_MS = 500;
const LINES_SHOWN = 2;

interface MoruRequestCardProps {
  request: MoruRequest;
  onAnswer: (key: string, choice: 'allow_once' | 'reject_once') => void;
  onSeeAll: () => void;
  onPutAway: () => void;
}

/**
 * The open request, answered in place. Allow is drawn only when the whole request is on the card. It
 * never takes focus, so no key answers it until the person goes there. Keyed on the request.
 */
export function MoruRequestCard({ request, onAnswer, onSeeAll, onPutAway }: MoruRequestCardProps) {
  const t = useTranslations('moru');
  const tPermission = useTranslations('acpChat.permission');
  const { ask } = request;
  const raw = ask.kind === 'command' ? ask.command : ask.kind === 'outsideAccess' ? ask.path : null;
  const words = raw === null ? null : spelledOut(raw);
  const wordsRef = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const element = wordsRef.current;
    if (!element) return;
    const line = Number.parseFloat(getComputedStyle(element).lineHeight) || element.clientHeight;
    setFits(element.scrollHeight <= Math.ceil(line * LINES_SHOWN) + 1);
  }, [words]);
  const [takesPress, setTakesPress] = useState(false);
  useEffect(() => holdFor(() => setTakesPress(true), NO_PRESS_YET_MS), []);
  const isAnsweredHere = words !== null && words === raw && fits && request.isWhole;
  const press = (act: () => void) => () => {
    if (takesPress) act();
  };

  return (
    <div className="w-[312px] max-w-full px-4 pt-3.5 pb-4">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-keep font-[var(--font-weight-signature)]">
          {ask.kind === 'command' ? tPermission('commandTitle') : ask.kind === 'outsideAccess' ? tPermission('title') : t('mark.needsYou')}
        </p>
        <IconButton label={t('ask.putAway')} className="size-5 shrink-0" onClick={onPutAway}>
          <X size={ICON_SIZE.md} aria-hidden />
        </IconButton>
      </div>
      {words !== null ? (
        <code ref={wordsRef} data-testid="moru-request-words" className="mt-1.5 line-clamp-2 font-mono text-body leading-body [overflow-wrap:anywhere] whitespace-pre-wrap">
          {words}
        </code>
      ) : null}
      {ask.kind === 'command' ? (
        <p className="mt-2 break-keep text-[color:var(--color-text-secondary)]">
          {ask.folder ? t('ask.where', { folder: ask.folder }) : t('ask.whereUnsaid')}
        </p>
      ) : null}
      <div
        inert={!takesPress}
        data-testid="moru-request-answers"
        className={cn('mt-3.5 grid grid-flow-col auto-cols-fr gap-2 transition-opacity duration-[var(--motion-fast)]', !takesPress && 'opacity-40')}
      >
        {isAnsweredHere ? (
          <>
            <Button variant="outline" size="sm" onClick={press(() => onAnswer(request.key, 'reject_once'))}>{tPermission('reject')}</Button>
            <Button size="sm" onClick={press(() => onAnswer(request.key, 'allow_once'))}>{tPermission('allowOnce')}</Button>
          </>
        ) : (
          <Button size="sm" onClick={press(onSeeAll)}>{words === null ? t('openTalk') : t('ask.whole')}</Button>
        )}
      </div>
    </div>
  );
}
