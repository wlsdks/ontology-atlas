import { useContext } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { TalkGroup } from '../../../model/talk/talk-rows';
import { GapClock } from '../talk/gap-clock';
import { PassingContext } from './passing';
import { PassMenu } from './PassMenu';

function Ended({ at }: NonNullable<TalkGroup['end']>) {
  const t = useTranslations('workStatus.conversation');
  const clock = useClockTime(useContext(GapClock));
  return <span>{t('answered', { time: clock(Date.parse(at)) })}</span>;
}

/** When the answer came, and at the right what a person does with it. Under an older one both come with the pointer or the keyboard. */
export function AnswerFoot({ text, masked, original = masked, end, isNewest }: { /** As it stands on the screen, where a person may have asked for the original. */ text: string; /** As another agent is given it. */ masked: string; original?: string; end: TalkGroup['end']; isNewest: boolean }) {
  const t = useTranslations('workStatus.pass');
  const passing = useContext(PassingContext);
  const { state, copy } = useCopyFeedback();
  return (
    <div data-testid="talk-answer-foot" className={cn('mt-3 flex h-7 items-center gap-2 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]', !isNewest && 'opacity-0 transition-opacity focus-within:opacity-100 group-hover/answer:opacity-100 has-aria-expanded:opacity-100 motion-reduce:transition-none')}>
      {end ? <Ended {...end} /> : null}
      <span className="-mr-1.75 ml-auto flex items-center gap-1">
        {state === 'failed' ? <span role="status" className="text-[color:var(--color-text-secondary)]">{t('copyFailed')}</span> : null}
        <IconButton size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid="talk-answer-copy" label={t(state === 'copied' ? 'copied' : state === 'failed' ? 'copyFailed' : 'copy')} onClick={() => void copy(text)}>
          {state === 'copied' ? <Check size={ICON_SIZE.md} aria-hidden /> : <Copy size={ICON_SIZE.md} aria-hidden />}
        </IconButton>
        {passing ? <PassMenu passing={passing} text={masked} original={original} /> : null}
      </span>
    </div>
  );
}
