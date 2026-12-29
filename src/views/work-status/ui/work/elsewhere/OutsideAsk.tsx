import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { GoesOn, wholeOf } from '../../ask/WaitCard';
import { StateGlyph } from '../StateGlyph';
import { goesOn, useAskQuestion, useAskWhere, type OutsideAsk as Ask } from '../../ask/ask-words';
import { useAge } from '@/widgets/work-monitor';
import { COMMAND_CLASS } from './DoingNow';
import { Said } from './StateSentence';

function Waited({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.outside');
  return <span className="flex-none text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('waitedFor', { age: useAge(sinceMs, nowMs).words })}</span>;
}

/** What an agent in another terminal asks, whole, on a terminal's own dark ground, and where to answer it. No button, and nothing is sent to it. */
export function OutsideAsk({ ask, nowMs }: { ask: Ask; nowMs: number }) {
  const t = useTranslations('workStatus.outside');
  const where = useAskWhere()(ask);
  const line = ask.step?.step.line ?? null;
  // The agent's own words for its command say more than that it wants to run one.
  const question = useAskQuestion()(ask.question === null && ask.push === null ? { ...ask, question: line?.description ?? null } : ask);
  const all = wholeOf(line?.full);
  const command = all ?? line?.words.join(' ');
  return (
    <div className="grid gap-5">
      <Said more={<span data-testid="running-ask-where">{where}</span>}><span className="flex items-center gap-2.5"><span className="grid size-5 flex-none place-items-center *:size-5"><StateGlyph glyph="waits" /></span>{t('waits')}</span></Said>
      <div className="grid gap-2">
        <div className="flex items-baseline gap-4">
          {question === where ? null : <p data-testid="running-ask-question" className="min-w-0 flex-1 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{question}</p>}
          {ask.sinceMs === null ? null : <Waited sinceMs={ask.sinceMs} nowMs={nowMs} />}
        </div>
        {command ? <code data-testid="running-ask-command" className={cn(COMMAND_CLASS, 'block whitespace-pre-wrap bg-[color:var(--color-overlay-2)] font-terminal text-terminal leading-body-lg text-[color:var(--color-text-primary)] [overflow-wrap:anywhere] [font-variant-ligatures:none]')}>{command}</code> : null}
        {line && all === null && goesOn(line) ? <GoesOn /> : null}
      </div>
    </div>
  );
}
