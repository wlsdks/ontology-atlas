import { useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StateGlyph, useAnswerGuard } from '@/widgets/work-monitor';

import { FadingScroller } from '@/shared/ui/layout/fading-scroller';
import { useTroubleWords } from './send-to-agent';
import { BESIDE, Card, Row, WIDE } from './StepFrames';
import type { NotesSend } from './use-notes-send';

const FADES_IN = 'animate-[panelCrossfadeIn_var(--motion-fast)_var(--motion-ease)_both] motion-reduce:animate-none';

/** The notes that wait for the press that sends them, in the place of the next step, and after it that they went. `null` where neither is so. */
export function NotesStep({ form = 'card', notes: { notes, text, stands, send, copied: wasCopied, clear, isSending, sentCount, trouble }, isAtWork, isAsked, program }: { form?: 'card' | 'row'; program: string; notes: NotesSend; isAtWork: boolean; isAsked: boolean }) {
  const t = useTranslations('workStatus.startWork.notes');
  const left = useTranslations('workStatus.left');
  const troubleWords = useTroubleWords(program);
  const [isShown, setIsShown] = useState(false);
  const { state: copied, copy } = useCopyFeedback();
  const { ref: buttons, press } = useAnswerGuard(stands);
  const isRow = form === 'row';
  if (notes.length === 0) {
    // The conversation or the terminal over the row tells that it works.
    if (sentCount === null || isRow) return null;
    return <div key="sent" className={cn('flex-none', FADES_IN)}><Card icon={<StateGlyph glyph={isAsked ? 'waits' : 'works'} />} title={t('sent', { count: sentCount })} says={isAsked ? left('sent.asks') : t('then')} status /></div>;
  }
  const Frame = isRow ? Row : Card;
  const size = isRow ? BESIDE : WIDE;
  const says = stands === 'asked' ? t('answerFirst') : stands === 'too-long' ? t('tooLong') : stands === 'ready' && isAtWork ? t('busy') : null;
  const preview = isShown ? (
    <div data-testid="line-notes-text" className={cn('flex max-h-55 flex-col overflow-hidden rounded-card bg-[color:var(--terminal-ground)]', isRow ? 'mb-2.5' : 'mb-1.5')}>
      <FadingScroller label={t('show')} className="whitespace-pre-wrap p-2.5 font-terminal text-code leading-code wrap-anywhere text-[color:var(--color-text-secondary)] [font-variant-ligatures:none]">{text}</FadingScroller>
    </div>
  ) : null;
  const buttonsOfIt = (
    <div ref={buttons} className={isRow ? 'flex flex-none gap-1.5' : 'grid grid-cols-2 gap-1.5'}>
      <Button variant={isRow ? 'ghost' : 'fill'} size="sm" className={size} aria-expanded={isShown} data-testid="line-notes-show" onClick={() => setIsShown(!isShown)}>{t(isShown ? 'hide' : 'show')}</Button>
      {stands === 'copy' ? (
        <Button variant="primary" size="sm" className={size} data-testid="line-notes-copy" onClick={() => void copy(text).then((is) => is && wasCopied())}>{copied === 'copied' ? left('copied') : copied === 'failed' ? left('notCopied') : t('copy')}</Button>
      ) : (
        <Button variant="primary" size="sm" className={size} waiting={stands !== 'ready'} busy={isSending} busyLabel={left('sending')} data-testid="line-notes-send" {...press(() => send?.())}>{t('post')}</Button>
      )}
      {clear && !isSending ? <Button variant="ghost" size="sm" className={cn(size, !isRow && 'col-span-2')} data-testid="line-notes-clear" onClick={clear}>{t('arrived')}</Button> : null}
    </div>
  );
  const frame = (
    <Frame testId="line-notes-step" icon={<MessageSquarePlus aria-hidden size={ICON_SIZE.lg} />} title={t('unsent', { count: notes.length })} says={says} trouble={trouble && !isSending ? troubleWords(trouble) : null}>
      {isRow ? null : preview}
      {buttonsOfIt}
    </Frame>
  );
  return <div key="unsent" className={cn('flex-none', FADES_IN)}>{isRow ? preview : null}{frame}</div>;
}
