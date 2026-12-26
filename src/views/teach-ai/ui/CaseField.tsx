import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { holdsCommandKey } from '@/shared/lib/keyboard/command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, Textarea } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import type { JobWork } from '../model/job-work';
import { countCases } from '../model/result-text';
import type { TeachAgent } from '../model/use-teach-folder';
import type { ChangeWork } from './change-work';
import { ConnectAgent, FIELD_GROUND, holdsFocus, TERTIARY, useSentLine } from './teach-parts';

/** How many cases the typed text holds, and whether it can be handed over; `onKey` does it with the command key and Enter. */
export function useHandOver(work: JobWork, agent: TeachAgent, onRun: () => void) {
  const count = countCases(work.field);
  const canRun = count > 0 && agent.state === 'ready';
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !holdsCommandKey(event) || isImeComposing(event)) return;
    event.preventDefault();
    if (canRun) onRun();
  };
  return { count, canRun, onKey };
}

/** One case, or one for each part between blank lines. */
export function SplitChoice({ count, split, onSplit }: { count: number; split: boolean; onSplit: (split: boolean) => void }) {
  const t = useTranslations('teachAi');
  if (count < 2) return null;
  return (
    <SegmentedControl
      ariaLabel={t('case.split')}
      value={split}
      onChange={onSplit}
      options={[{ value: false, label: t('case.one') }, { value: true, label: t('case.many', { count }) }]}
      size="md"
      testId="teach-split"
      className="flex-none tabular-nums"
    />
  );
}

/** Hands the text over, or connects the agent that could take it. */
export function HandOver({ agent, count, canRun, onRun }: { agent: TeachAgent; count: number; canRun: boolean; onRun: () => void }) {
  const t = useTranslations('teachAi');
  return agent.state === 'missing' && count > 0 ? <ConnectAgent />
    : <Button size="sm" className="flex-none" disabled={!canRun} onClick={onRun} data-testid="teach-run">{t('case.run')}</Button>;
}

/** Where real work goes in, over the list it joins. */
export function CaseField({ work, agent, isOpened, intro, change, onSplit, onRun, onClose }: {
  work: JobWork;
  agent: TeachAgent;
  /** A person opened it; else it stands by itself and takes the focus from nothing. */
  isOpened: boolean;
  /** Why it stands there by itself. */
  intro: string | null;
  change: ChangeWork;
  onSplit: (split: boolean) => void;
  onRun: () => void;
  /** Absent while it stands by itself. */
  onClose?: () => void;
}) {
  const t = useTranslations('teachAi');
  const sent = useSentLine(agent, 'case');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = field.current;
    if (!element || !(isOpened || !holdsFocus())) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [isOpened, work.id]);
  const { count, canRun, onKey } = useHandOver(work, agent, onRun);
  const onKeyDown = (event: KeyboardEvent) => {
    onKey(event);
    if (event.key !== 'Escape' || !onClose || isImeComposing(event)) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };
  return (
    <div className={cn('flex min-w-0 flex-col', FIELD_GROUND)} data-testid="teach-field" onKeyDown={onKeyDown}>
      {intro ? <p className="px-1 pb-3 text-body leading-body text-[color:var(--color-text-secondary)]">{intro}</p> : null}
      <Textarea
        ref={field}
        aria-label={t('case.label')}
        rows={3}
        autoGrow
        maxRows={12}
        value={work.field}
        onChange={(event) => {
          const { value } = event.target;
          change((now) => ({ ...now, field: value }));
        }}
        placeholder={t('case.placeholder')}
      />
      {sent ? <p className={cn(TERTIARY, 'px-0.5 pt-2')}>{sent}</p> : null}
      <div className="flex flex-wrap items-center gap-2 pt-3">
        <SplitChoice count={count} split={work.split} onSplit={onSplit} />
        <div className="ml-auto flex flex-none items-center gap-1">
          {onClose ? <Button size="sm" variant="ghost" onClick={onClose}>{t('cancel')}</Button> : null}
          <HandOver agent={agent} count={count} canRun={canRun} onRun={onRun} />
        </div>
      </div>
    </div>
  );
}
