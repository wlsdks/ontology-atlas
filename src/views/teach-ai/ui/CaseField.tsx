import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, Textarea } from '@/shared/ui';

import type { JobWork } from '../model/job-work';
import { countCases } from '../model/result-text';
import type { TeachAgent } from '../model/use-teach-folder';
import type { ChangeWork } from './change-work';
import { ConnectAgent, isTyping, TERTIARY, useSentLine } from './teach-parts';

/** Where real work goes in. It leads while nothing else does: no results, or only made-up ones. */
export function CaseField({ work, agent, leads, takesFocus, change, onRun }: {
  work: JobWork;
  agent: TeachAgent;
  leads: boolean;
  takesFocus: boolean;
  change: ChangeWork;
  onRun: () => void;
}) {
  const t = useTranslations('teachAi');
  const sent = useSentLine(agent, 'case');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // It may open by itself once nothing is left to ask, and takes no words from another field then.
    if (takesFocus && !isTyping()) field.current?.focus({ preventScroll: true });
  }, [takesFocus, work.id]);
  const count = countCases(work.field);
  const canRun = count > 0 && agent.state === 'ready';
  const run = () => {
    // The text is gone from the field, so the next question may take the focus.
    field.current?.blur();
    onRun();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !event.metaKey || isImeComposing(event)) return;
    event.preventDefault();
    if (canRun) run();
  };
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="teach-field">
      <Textarea
        ref={field}
        leads={leads || count > 0}
        aria-label={t('case.label')}
        rows={count > 0 ? 3 : 1}
        autoGrow
        maxRows={12}
        value={work.field}
        onChange={(event) => {
          const { value } = event.target;
          change((now) => ({ ...now, field: value }));
        }}
        onKeyDown={onKeyDown}
        placeholder={t('case.placeholder')}
      />
      {leads || count > 0 ? (
        <div className="flex min-w-0 items-center justify-between gap-6">
          <p className={cn(TERTIARY, 'min-w-0')}>{count > 0 ? sent : null}</p>
          {agent.state === 'missing' && count > 0 ? <ConnectAgent /> : (
            <Button size="sm" disabled={!canRun} onClick={run} className="flex-none tabular-nums" data-testid="teach-run">
              {count > 0 ? t('case.runMany', { count }) : t('case.run')}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
