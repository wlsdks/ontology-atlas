import { useContext } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useAgeWords } from '@/widgets/work-monitor';

import type { TalkGroup } from '../../../model/talk/talk-rows';
import { StateGlyph } from '../StateGlyph';
import { GapClock } from '../talk/gap-clock';
import { PassingContext } from './passing';
import { PassMenu } from './PassMenu';

function Ended({ at, tookMs }: NonNullable<TalkGroup['end']>) {
  const t = useTranslations('workStatus.conversation');
  const clock = useClockTime(useContext(GapClock));
  const ageWords = useAgeWords();
  return (
    <>
      <span className="text-[color:var(--color-text-secondary)] group-data-quiet/foot:text-[color:var(--color-text-tertiary)]">{t('answered', { time: clock(Date.parse(at)) })}</span>
      {tookMs === null || tookMs < 1000 ? null : <span className="text-[color:var(--color-text-tertiary)]">{t('took', { duration: ageWords(stepAgeOf(0, tookMs, 'active').text) })}</span>}
    </>
  );
}

/** When the answer came, and at the right what a person does with it. Under an older one that comes with the pointer or the keyboard. */
export function AnswerFoot({ text, masked, original = masked, end, isNewest }: { /** As it stands on the screen, where a person may have asked for the original. */ text: string; /** As another agent is given it. */ masked: string; original?: string; end: TalkGroup['end']; isNewest: boolean }) {
  const t = useTranslations('workStatus.pass');
  const passing = useContext(PassingContext);
  const { state, copy } = useCopyFeedback();
  return (
    <div data-testid="talk-answer-foot" data-quiet={isNewest ? undefined : ''} className="group/foot mt-3 flex h-7 items-center gap-2 text-body leading-body tabular-nums">
      <span className="flex w-5 flex-none"><StateGlyph glyph="done" isQuiet={!isNewest} /></span>
      {end ? <Ended {...end} /> : null}
      <span className={cn('-mr-1.75 ml-auto flex items-center gap-1', !isNewest && 'opacity-0 transition-opacity focus-within:opacity-100 group-hover/answer:opacity-100 has-aria-expanded:opacity-100 motion-reduce:transition-none')}>
        {state === 'failed' ? <span role="status" className="text-[color:var(--color-text-secondary)]">{t('copyFailed')}</span> : null}
        <IconButton size="sm" tone="secondary" hoverInk="strong" hoverSurface="lift" data-testid="talk-answer-copy" label={t(state === 'copied' ? 'copied' : state === 'failed' ? 'copyFailed' : 'copy')} onClick={() => void copy(text)}>
          {state === 'copied' ? <Check size={ICON_SIZE.md} aria-hidden /> : <Copy size={ICON_SIZE.md} aria-hidden />}
        </IconButton>
        {passing ? <PassMenu passing={passing} text={masked} original={original} /> : null}
      </span>
    </div>
  );
}
