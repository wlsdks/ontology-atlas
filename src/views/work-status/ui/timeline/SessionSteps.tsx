import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import type { MonitorSession, StepTrailState } from '../../model/monitor-view';
import { RunningBar } from '../sessions/StateWord';
import { StepLine } from '../sessions/StepLine';
import { useAgeWords } from '../sessions/use-age';
import { STEPS_WIDTH, type TimelineSize } from './timeline-layout';
import { stepsOf } from './timeline-work';
import { clock } from './timeline-words';

/** Past the text edges, the time and the word at the right. */
const SIDES_PX = 130;

/** Everything the charted session did in the last fifteen minutes, newest first. */
export function SessionSteps({ session, trail, size, codeAdvance }: { session: MonitorSession; trail: StepTrailState; size: Exclude<TimelineSize, 's'>; codeAdvance: number }) {
  const t = useTranslations('workStatus');
  const words = useAgeWords();
  const width = STEPS_WIDTH[size];
  const room = Math.floor((width - SIDES_PX) / codeAdvance);
  return (
    <section aria-label={t('reads.live.label')} data-testid="timeline-steps" className="scrollbar-subtle flex-none overflow-y-auto bg-[color:var(--color-elevated)] px-4 py-3 text-label" style={{ width }}>
      <ol>
        {stepsOf([session], trail.hands).map(({ step, subagent, asked }) => {
          const tookMs = step.endedAtMs === null ? null : step.endedAtMs - step.startedAtMs;
          const running = tookMs === null && !asked;
          return (
            <li key={`${subagent ?? 0}:${step.seq}`} className="flex h-6.5 items-center gap-2.5">
              <span className="w-12.5 flex-none tabular-nums text-[color:var(--color-text-tertiary)]">{clock(step.startedAtMs)}</span>
              <span className="min-w-0 flex-1"><StepLine step={step} room={room} ink={running ? 'primary' : 'secondary'} /></span>
              <span className={cn('flex flex-none items-center gap-1.5 tabular-nums', step.failed ? 'text-[color:var(--workshop-act-text)]' : running ? 'text-[color:var(--color-text-primary)]' : asked ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>
                {step.failed ? t('timeline.failed') : null}
                {asked ? t('timeline.wait') : null}
                {running ? <><RunningBar hue={session.hue} small />{t('timeline.running')}</> : null}
                {!step.failed && tookMs !== null && tookMs >= 1000 ? words(stepAgeOf(0, tookMs, 'active').text) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
