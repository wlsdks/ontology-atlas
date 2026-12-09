import type { KeyboardEvent, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import type { ProblemKinds } from '../lib/file-marks';
import { LOOP_COLUMNS } from '../lib/loop-layout';
import { categorySize, HarnessStageItemRows, optionsOf, type SetupArea, type SetupCategory } from './HarnessItemList';
import type { TranslateFn } from './harness-setup-item';

/**
 * Every item standing under its own stage, for a window wide enough that no list pane is needed:
 * the same columns as the strip, Context's categories in two columns. `renderGroup` replaces a
 * category's rows where the app lists them another way (hooks from every settings file).
 */
export function HarnessStageItems({
  areas,
  selectedItemKey,
  problemKinds,
  showTools,
  showMarks,
  onSelectItem,
  renderGroup,
  onKeyDown,
  t,
}: {
  areas: readonly SetupArea[];
  selectedItemKey: string | null;
  problemKinds: ProblemKinds;
  showTools: boolean;
  showMarks: boolean;
  onSelectItem: (category: SetupCategory, itemKey: string) => void;
  renderGroup: (category: SetupCategory, labelledBy: string) => ReactNode | null;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  t: TranslateFn;
}) {
  return (
    <div
      data-testid="harness-stage-items"
      onKeyDown={onKeyDown}
      className="grid min-h-0 flex-1 overflow-y-auto overscroll-contain"
      style={{ gridTemplateColumns: LOOP_COLUMNS.wide }}
    >
      {areas.map((area, index) => (
        <section
          key={area.id}
          aria-label={t('loop.stageItems', { stage: t(`sections.${area.id}.title`) })}
          data-harness-stage-items={area.id}
          className={cn('min-w-0 content-start', area.id === 'context' ? 'grid grid-cols-2 gap-x-4' : 'flex flex-col')}
          style={{ gridColumn: index * 2 + 1 }}
        >
          {[...area.categories, ...area.aside]
            .filter((category) => categorySize(category) > 0)
            .map((category) => {
              const headingId = `harness-stage-group-${category.key.replace(':', '-')}`;
              return (
                <div key={category.key} className="min-w-0 pb-2.5 pt-1">
                  <h3
                    id={headingId}
                    className="flex justify-between gap-2 px-2.5 pb-1 pt-1.5 text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-tertiary)]"
                  >
                    <span className="truncate">{t(`groups.${category.id}`)}</span>
                    <span className="tabular-nums">{categorySize(category)}</span>
                  </h3>
                  {renderGroup(category, headingId) ?? (
                    <HarnessStageItemRows
                      labelledBy={headingId}
                      options={optionsOf(category.items)}
                      selectedKey={selectedItemKey}
                      problemKinds={problemKinds}
                      showTools={showTools}
                      showMarks={showMarks}
                      onSelect={(key) => onSelectItem(category, key)}
                      t={t}
                    />
                  )}
                </div>
              );
            })}
        </section>
      ))}
    </div>
  );
}
