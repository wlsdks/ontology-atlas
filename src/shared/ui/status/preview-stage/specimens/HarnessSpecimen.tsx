import { useMemo, type CSSProperties } from 'react';

import { cn } from '@/shared/lib/cn';
import { ms, runShift, type PreviewRun } from '../preview-clock';
import { usePreviewCopy } from '../preview-copy';
import { tickedCount, useRunClock } from '../use-run-clock';
import { HARNESS_SCENE as SCENE, LANE_PAD_TOP_PX, ROW_BAR_BOX } from './harness-specimen';
import { SpecimenPath } from './SpecimenPath';

/**
 * Harness on sample files: a folder's list of real paths sorted into the three lanes an agent passes
 * through, each lane a line, never a card. Paths never travel: a bar of each one's width carries it.
 */
export function HarnessSpecimen({ run }: { run: PreviewRun }) {
  const t = usePreviewCopy('harness');
  const arriving = run.kind === 'arrive';
  const shift = runShift(run.kind);
  const landings = useMemo(() => SCENE.rows.map(row => row.landAt + shift), [shift]);
  const passed = useRunClock(run, landings);
  return <div className="preview-stage-lanes relative" style={{ height: SCENE.heightPx }}>
    {SCENE.lanes.map(lane => {
      const count = tickedCount(passed, SCENE.rows.flatMap((row, index) => (row.lane === lane.lane ? [landings[index]] : [])));
      return <div key={lane.lane}>
        <span className={cn('preview-stage-lane-line', arriving && 'preview-stage-draw')} style={{ top: lane.top, '--preview-at': ms(lane.lineAt + shift) } as CSSProperties} />
        <div className={cn('preview-stage-gutter', arriving && 'preview-stage-fade')} style={{ top: lane.top + LANE_PAD_TOP_PX, '--preview-at': ms(lane.nameAt + shift) } as CSSProperties}>
          <p className="flex items-baseline gap-2 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {t(`lanes.${lane.lane}.title`)}
            <span data-lane-count={lane.lane} className={cn('min-w-[2ch] font-[var(--font-weight-strong)] tabular-nums', count === 0 && 'opacity-0')}>{count}</span>
          </p>
          <p className="text-label leading-label text-[color:var(--color-text-secondary)]">{t(`lanes.${lane.lane}.caption`)}</p>
        </div>
      </div>;
    })}
    {SCENE.rows.map(row => {
      const aside = <span className={cn('preview-stage-row-aside', arriving && 'preview-stage-fade')} style={{ '--preview-at': ms(row.landAt + shift) } as CSSProperties}>{t(`kinds.${row.kind}`)}</span>;
      if (!arriving || !row.lifts) {
        return <div key={row.path} data-row={row.path} className="preview-stage-row" style={{ top: row.laneY }}>
          <div className="preview-stage-row-body">
            <SpecimenPath path={row.path} className={cn(arriving && 'preview-stage-write')} style={{ '--preview-at': ms(row.writeAt + shift) } as CSSProperties} />
            {aside}
          </div>
        </div>;
      }
      // A lifted row: its text in the list until the lift, a bar of its width in the seam under it (carried if the
      // row moves), its text again in its lane once no bar will pass over it.
      return <div key={row.path} data-row={row.path}>
        <div aria-hidden className="preview-stage-row" style={{ top: row.listY }}>
          <div className="preview-stage-row-body preview-stage-lift-out" style={{ '--preview-at': ms(SCENE.liftAt + shift) } as CSSProperties}>
            <SpecimenPath path={row.path} className="preview-stage-write" style={{ '--preview-at': ms(row.writeAt + shift) } as CSSProperties} />
          </div>
        </div>
        <div aria-hidden className="preview-stage-row" style={{ top: row.laneY }}>
          <span className="preview-stage-bar preview-stage-carry"
            style={{ top: ROW_BAR_BOX.top, width: `${row.path.length}ch`, '--preview-from': `${row.listY - row.laneY}px`, '--preview-at': ms(SCENE.liftAt + shift), '--preview-move-at': ms(row.moveAt + shift) } as CSSProperties}>
            <span className="preview-stage-bar-out" style={{ '--preview-at': ms(row.landAt + shift) } as CSSProperties} />
          </span>
        </div>
        <div className="preview-stage-row" style={{ top: row.laneY }}>
          <div className="preview-stage-row-body">
            <SpecimenPath path={row.path} className="preview-stage-write" style={{ '--preview-at': ms(row.landAt + shift) } as CSSProperties} />
            {aside}
          </div>
        </div>
      </div>;
    })}
    {arriving && <span className="preview-stage-head" style={{ '--preview-from': `${SCENE.head.fromY}px`, '--preview-to': `${SCENE.head.toY}px`, '--preview-at': ms(shift) } as CSSProperties}>
      <span className="preview-stage-head-out" />
    </span>}
  </div>;
}
