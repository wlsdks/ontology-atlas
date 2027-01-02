import { useTranslations } from 'use-intl';

import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { Button } from '@/shared/ui';
import { useAnswerGuard } from '@/widgets/work-monitor';

import type { LimitRest } from '../../../model/talk/limit-rest';
import { LimitMark } from './LimitMark';
import { useTimeLeft } from './use-time-left';

export interface LimitSeatProps {
  rest: LimitRest;
  nowMs: number;
  /** It went on after a limit before, and met the next one. */
  isAgain: boolean;
  /** Sends the sentence the box shows to this agent alone. */
  onGoOn: (words: string) => void;
}

/** The foot of a conversation whose agent met the limit: when it resets, and one press once nothing goes on without it. */
export function LimitSeat({ rest, nowMs, isAgain, onGoOn }: LimitSeatProps) {
  const t = useTranslations('workStatus.conversation.limit');
  const clock = useClockTime(nowMs);
  const timeLeft = useTimeLeft();
  const { ref, press } = useAnswerGuard(rest.is);
  const words = t('words');
  const offersPress = rest.is === 'canGoOn' || rest.is === 'unknown';
  const title = rest.is === 'waits' ? t(isAgain ? 'again' : 'met', { time: clock(rest.untilMs) }) : t(rest.is === 'unknown' ? 'metUnknown' : 'over');
  const under = rest.is === 'waits' ? t(rest.goesOnItself ? 'goesOnItself' : 'thenHere') : rest.is === 'starts' ? t('starts') : t(rest.is === 'unknown' ? 'noTime' : 'sends', { words });
  return (
    <div data-testid="talk-limit" data-is={rest.is} className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-panel bg-[color:var(--color-overlay-2)] px-[var(--card-pad)] py-3 text-body leading-body @sm:flex-nowrap">
      <LimitMark rest={rest} size={28} />
      <div className="min-w-0 flex-1 basis-[calc(100%-3rem)] @sm:basis-0">
        <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</p>
        <p className="text-[color:var(--color-text-secondary)]">{under}</p>
      </div>
      {rest.is === 'waits' ? <span className="ml-auto flex-none tabular-nums text-[color:var(--color-text-secondary)]">{timeLeft(rest.untilMs - nowMs)}</span> : null}
      {offersPress ? (
        <div ref={ref} className="ml-auto flex-none">
          <Button size="sm" variant={rest.is === 'canGoOn' ? 'primary' : 'outline'} data-testid="talk-limit-go-on" {...press(() => onGoOn(words))}>{t(rest.is === 'canGoOn' ? 'goOn' : 'tryIt')}</Button>
        </div>
      ) : null}
    </div>
  );
}
