import { useMemo, type CSSProperties } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { BEAT, ms, runShift, type PreviewRun } from '../preview-clock';
import { tickedCount, useRunClock } from '../use-run-clock';
import type { SpecimenLayer } from './specimen-layer';
import { HARNESS_SCENE as SCENE, LANE_PAD_TOP_PX } from './harness-specimen';
import { SpecimenPath } from './SpecimenPath';

/**
 * Harness on sample files: a folder's list of real paths sorted into the three lanes an agent passes
 * through, each lane a line, never a card.
 */
export function HarnessSpecimen({ run, layer = 'whole' }: { run: PreviewRun; layer?: SpecimenLayer }) {
  const t = useTranslations('previewStage.harness');
  const arriving = run.kind === 'arrive';
  const moving = run.kind !== 'still';
  const shift = runShift(SCENE, run.kind);
  const landings = useMemo(() => SCENE.rows.map(row => row.landAt + shift), [shift]);
  const passed = useRunClock(run, run.kind === 'replay' ? [BEAT.fast, ...landings] : landings);
  return <div className="preview-stage-lanes relative" style={{ height: SCENE.heightPx }}>
    {layer === 'whole' && SCENE.lanes.map(lane => {
      const count = tickedCount(run, passed, SCENE.rows.flatMap((row, index) => (row.lane === lane.lane ? [landings[index]] : [])));
      return <div key={lane.lane}>
        <span className={cn('preview-stage-lane-line', arriving && 'preview-stage-draw')} style={{ top: lane.top, '--preview-at': ms(lane.lineAt + shift) } as CSSProperties} />
        <div className={cn('preview-stage-gutter', arriving && 'preview-stage-fade')} style={{ top: lane.top + LANE_PAD_TOP_PX, '--preview-at': ms(lane.nameAt + shift) } as CSSProperties}>
          <p className="flex items-baseline gap-2 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {t(`lanes.${lane.lane}.title`)}
            <span data-lane-count={lane.lane} className="font-[var(--font-weight-strong)] tabular-nums">{count}</span>
          </p>
          <p className="text-label leading-label text-[color:var(--color-text-secondary)]">{t(`lanes.${lane.lane}.caption`)}</p>
        </div>
      </div>;
    })}
    {SCENE.rows.map(row => <div key={row.path} data-row={row.path}
      className={cn('preview-stage-row', moving && 'preview-stage-move', run.kind === 'replay' && 'preview-stage-return')}
      style={{ top: row.laneY, '--preview-from': `${row.listY - row.laneY}px`, '--preview-at': ms(row.moveAt + shift), '--preview-return-at': ms(BEAT.fast) } as CSSProperties}>
      <div className={cn('preview-stage-row-body', moving && 'preview-stage-lean')} style={{ '--preview-lean': `${row.leanPx}px` } as CSSProperties}>
        <SpecimenPath path={row.path} className={cn(arriving && 'preview-stage-write')} style={{ '--preview-at': ms(row.writeAt + shift) } as CSSProperties} />
        <span className={cn('preview-stage-row-aside', moving && 'preview-stage-fade')} style={{ '--preview-at': ms(row.landAt + shift) } as CSSProperties}>{t(`kinds.${row.kind}`)}</span>
      </div>
    </div>)}
    {arriving && <span className="preview-stage-head" style={{ '--preview-from': `${SCENE.head.fromY}px`, '--preview-to': `${SCENE.head.toY}px`, '--preview-at': ms(shift) } as CSSProperties}>
      <span className="preview-stage-head-out" />
    </span>}
  </div>;
}
