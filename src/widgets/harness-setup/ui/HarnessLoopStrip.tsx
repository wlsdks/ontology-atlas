import { Fragment, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import type { ProblemKinds } from '../lib/file-marks';
import { LOOP_COLUMNS, type LoopTier } from '../lib/loop-layout';
import type { SetupSectionId } from '../model/harness-setup';
import type { SetupArea } from './HarnessItemList';
import { HarnessStage } from './HarnessStage';
import type { TranslateFn } from './harness-setup-item';

/** The order an agent meets the stages in: a line and a chevron across the gutter, down when stacked. */
function OrderArrow({ down }: { down: boolean }) {
  return (
    <span aria-hidden className={cn('grid place-items-center text-[color:var(--color-text-quaternary)]', down && 'h-6')}>
      <svg viewBox="0 0 32 14" className={cn('h-3.5 w-full max-w-8', down && 'w-8 rotate-90')} fill="none" stroke="currentColor" strokeWidth="1.25">
        <path d="M2 7h24" />
        <path d="M24 3l5 4-5 4" />
      </svg>
    </span>
  );
}

/**
 * The harness as the loop an agent walks: read, stopped, checked. Three stages in that order, joined
 * by arrows; the cells across all three are one keyboard pane (`harness-categories`).
 */
export function HarnessLoopStrip({
  areas,
  tier,
  selectedKey,
  problemKinds,
  contextLead,
  onSelect,
  onShowProblem,
  onKeyDown,
  t,
}: {
  areas: readonly SetupArea[];
  tier: LoopTier;
  selectedKey: string | null;
  problemKinds: ProblemKinds;
  contextLead: ReactNode;
  onSelect: (key: string) => void;
  onShowProblem: (stage: SetupSectionId) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  t: TranslateFn;
}) {
  const stacked = tier === 'stack';
  return (
    <section data-testid="harness-loop" aria-label={t('loop.aria')} className="min-w-0 shrink-0">
      <div
        data-testid="harness-categories"
        onKeyDown={onKeyDown}
        className={cn('items-stretch', stacked ? 'flex flex-col' : 'grid')}
        style={stacked ? undefined : { gridTemplateColumns: LOOP_COLUMNS[tier] }}
      >
        {areas.map((area, index) => (
          <Fragment key={area.id}>
            {index > 0 ? <OrderArrow down={stacked} /> : null}
            <HarnessStage
              area={area}
              compact={tier === 'compact'}
              selectedKey={selectedKey}
              problemKinds={problemKinds}
              lead={area.id === 'context' ? contextLead : null}
              onSelect={onSelect}
              onShowProblem={() => onShowProblem(area.id)}
              t={t}
            />
          </Fragment>
        ))}
      </div>
    </section>
  );
}

