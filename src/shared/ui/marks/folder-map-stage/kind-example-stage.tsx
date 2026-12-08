import { MAP_SUMMARY_KINDS, type MapSummaryKind } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { STAGE_NODE_HALF } from './stage-picture';
import { StageSilhouette } from './stage-kind-mark';

/** One example file: its name and its frontmatter lines, `kind:` first. */
export interface KindExampleFile {
  name: string;
  lines: readonly (readonly [key: string, value: string])[];
}

const ROW_HEIGHT_PX = 66;
const ROW_GAP_PX = 44;
const SHAPE_CELL_PX = 32;
const EDGE_GAP_PX = 4;

/**
 * How files become a map, for a person who has opened none yet: four Markdown files, each with
 * the `kind:` that gives it its shape, led to that shape, and the shapes joined as the map joins
 * them. `files` and `kindLabels` follow `MAP_SUMMARY_KINDS` order.
 */
export function KindExampleStage({ files, kindLabels }: { files: readonly KindExampleFile[]; kindLabels: Record<MapSummaryKind, string> }) {
  return (
    <ol
      data-testid="kind-example-stage"
      className="grid w-full max-w-[640px] list-none grid-cols-[minmax(0,232px)_minmax(24px,1fr)_32px_minmax(0,max-content)] items-center gap-x-3 p-0"
      style={{ rowGap: ROW_GAP_PX, gridAutoRows: ROW_HEIGHT_PX }}
    >
      {MAP_SUMMARY_KINDS.map((kind, index) => {
        const file = files[index];
        const next = MAP_SUMMARY_KINDS[index + 1];
        const centre = ROW_HEIGHT_PX / 2;
        return (
          <li key={kind} className="contents">
            <div className="flex h-full min-w-0 flex-col justify-center rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-3.5">
              <span className="truncate text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{file?.name}</span>
              {file?.lines.map(([key, value], line) => (
                <span key={key} className={`truncate font-mono text-label ${line === 0 ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]'}`}>
                  {key}: {value}
                </span>
              ))}
            </div>
            <span aria-hidden className="h-px border-t border-dashed border-[color:var(--door-stage-edge)]" />
            <svg aria-hidden width={SHAPE_CELL_PX} height={ROW_HEIGHT_PX} viewBox={`${-SHAPE_CELL_PX / 2} ${-centre} ${SHAPE_CELL_PX} ${ROW_HEIGHT_PX}`} className="overflow-visible">
              {next ? (
                <line
                  y1={STAGE_NODE_HALF[kind].halfHeight + EDGE_GAP_PX}
                  y2={ROW_HEIGHT_PX + ROW_GAP_PX - STAGE_NODE_HALF[next].halfHeight - EDGE_GAP_PX}
                  stroke="var(--door-stage-edge-main)"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              ) : null}
              <StageSilhouette kind={kind} hub={kind === 'project'} />
            </svg>
            <span className="text-label text-[color:var(--color-text-tertiary)]">{kindLabels[kind]}</span>
          </li>
        );
      })}
    </ol>
  );
}
