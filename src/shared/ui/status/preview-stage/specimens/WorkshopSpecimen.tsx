import type { CSSProperties } from 'react';

import { cn } from '@/shared/lib/cn';
import { BEAT, ms, runShift, type PreviewRun } from '../preview-clock';
import { usePreviewCopy } from '../preview-copy';
import { LANE_PAD_TOP_PX } from './harness-specimen';
import { WORKTREES, WORKSHOP_SCENE as SCENE } from './workshop-specimen';
import { SpecimenPath } from './SpecimenPath';

/** Workshop on a sample repository: a lane per worktree, its branch and state, and the files its agent changed. */
export function WorkshopSpecimen({ run }: { run: PreviewRun }) {
  const t = usePreviewCopy('workshop');
  const arriving = run.kind === 'arrive';
  const moving = run.kind !== 'still';
  const shift = runShift(run.kind);
  return <div className="preview-stage-lanes relative" style={{ height: SCENE.heightPx }}>
    {SCENE.lanes.map((lane, index) => {
      const tree = WORKTREES[index];
      return <div key={lane.branch}>
        <>
          <span className={cn('preview-stage-lane-line', arriving && 'preview-stage-draw')} style={{ top: lane.top, '--preview-at': ms(lane.lineAt + shift) } as CSSProperties} />
          <div className={cn('preview-stage-gutter', arriving && 'preview-stage-fade')} style={{ top: lane.top + LANE_PAD_TOP_PX, '--preview-at': ms(lane.nameAt + shift) } as CSSProperties}>
            <p className="font-mono text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{lane.branch}</p>
            <p className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
              <span data-state={tree.state} className={cn('preview-stage-state', arriving && 'preview-stage-settle')} />
              {tree.state === 'done' ? t('done', { hours: tree.minutes / 60 }) : t(tree.state, { minutes: tree.minutes })}
            </p>
          </div>
        </>
        {lane.files.map(file => <div key={file.path} className="preview-stage-row" style={{ top: file.y }}>
          <div className="preview-stage-row-body">
            <SpecimenPath path={file.path} className={cn(moving && 'preview-stage-wipe')} style={{ '--preview-at': ms(file.writeAt + shift) } as CSSProperties} />
            {/* A diff count lands whole once its path is written, never wiped through its digits. */}
            <span className={cn('preview-stage-row-aside font-mono tabular-nums', moving && 'preview-stage-fade')} style={{ '--preview-at': ms(file.writeAt + BEAT.base + shift) } as CSSProperties}>
              {file.removed > 0 ? `+${file.added} −${file.removed}` : `+${file.added}`}
            </span>
          </div>
        </div>)}
      </div>;
    })}
  </div>;
}
