import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, Textarea } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import type { JobWork } from '../model/job-work';
import { countCases } from '../model/result-text';
import type { TeachAgent } from '../model/use-teach-folder';
import type { ChangeWork } from './change-work';
import { ConnectAgent, FIELD_GROUND, holdsFocus, TERTIARY, useSentLine } from './teach-parts';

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
    if (isOpened || !holdsFocus()) field.current?.focus({ preventScroll: true });
  }, [isOpened, work.id]);
  const count = countCases(work.field);
  const canRun = count > 0 && agent.state === 'ready';
  const onKeyDown = (event: KeyboardEvent) => {
    if (isImeComposing(event)) return;
    if (event.key === 'Enter' && event.metaKey) {
      event.preventDefault();
      if (canRun) onRun();
    } else if (event.key === 'Escape' && onClose) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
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
        {count > 1 ? (
          <SegmentedControl
            ariaLabel={t('case.split')}
            value={work.split}
            onChange={onSplit}
            options={[{ value: false, label: t('case.one') }, { value: true, label: t('case.many', { count }) }]}
            size="md"
            testId="teach-split"
            className="flex-none tabular-nums"
          />
        ) : null}
        <div className="ml-auto flex flex-none items-center gap-1">
          {onClose ? <Button size="sm" variant="ghost" onClick={onClose}>{t('cancel')}</Button> : null}
          {agent.state === 'missing' && count > 0 ? <ConnectAgent /> : <Button size="sm" disabled={!canRun} onClick={onRun} data-testid="teach-run">{t('case.run')}</Button>}
        </div>
      </div>
    </div>
  );
}
