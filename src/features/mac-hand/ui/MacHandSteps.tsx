import { useTranslations } from 'use-intl';

import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';

import type { HandRecord, HandStep } from '../contract';
import { useAppInSentence, useParticle, useStepWords } from '../model/use-hand-words';

/** What the hand did in one app in one turn, or has done so far. `isNamed` where the turn works in another app too. */
export function MacHandSteps({ work, isNamed }: { work: Pick<HandRecord, 'app' | 'steps'>; isNamed: boolean }) {
  const { app } = useAppInSentence()(work.app);
  return (
    <div className="py-1 text-body leading-body">
      {isNamed ? <p className="mb-1.5 text-[color:var(--color-text-tertiary)]">{app}</p> : null}
      <ol aria-label={app} data-testid="mac-hand-steps" className="flex flex-col gap-2">
        {work.steps.map((step) => <Step key={step.n} step={step} />)}
      </ol>
    </div>
  );
}

function Step({ step }: { step: HandStep }) {
  const t = useTranslations('macHandTalk');
  const particle = useParticle();
  const words = useStepWords();
  const { became } = step;
  const what = step.what === null ? null : spelledOutInProse(step.what);
  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-2">
      <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{step.n}</span>
      <span className="truncate text-[color:var(--color-text-primary)]">{words(step)}</span>
      <span className="truncate text-[color:var(--color-text-secondary)]">
        {/* An act on its way has come to nothing yet. */}
        {became === 'sent' ? null : became === 'changed' && what !== null ? t('became.shows', { what, josa: particle(what, 'subject') }) : t(`became.${became}`)}
      </span>
    </li>
  );
}
