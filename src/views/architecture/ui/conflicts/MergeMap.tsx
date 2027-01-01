import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { CleanPair, ConflictPair, UntriedPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { cn } from '@/shared/lib/cn';
import { useRovingRows } from '@/shared/lib/list-rows/use-roving-rows';
import { BRANCH_INK, CutName } from '@/widgets/git-repository';

import { BranchMark } from './BranchMark';
import { isBranch, rowKey, type Hue, type MapRow, type Standing } from './branch-rows';
import { fileName, toolLabel, type ConflictsT } from './conflict-text';
import { BASE_WORDS_FROM_RIGHT, KNOT_RADIUS, LABEL_AFTER_JOINT, mergeMapLayout, pathOf, type Joint, type MapLine } from './merge-lines';
import { useLineMotion } from './use-line-motion';
import { useMapSizes } from './use-map-sizes';

const FOCUS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const LABEL = 'flex h-8 min-w-0 items-center gap-2 rounded-card px-3 text-body whitespace-nowrap transition-colors';
const OVER_LINES = 'absolute -translate-y-1/2 bg-[color:var(--color-canvas)] px-2.5 text-body whitespace-nowrap text-[color:var(--color-text-secondary)]';
/** What tells one branch or file from another stands at its end. */
const NAME_END = 12;
const FILE_END = 8;

/** The round end of the base branch's line, inside the box that scrolls. */
const BASE_LINE_CAP = 2;

type Pointed = { pair: string } | { row: string } | null;

/** Where two lines clash: the ring of Git's own merge drawing, filled once chosen. */
function Knot({ isChosen, className }: { isChosen: boolean; className?: string }) {
  const size = KNOT_RADIUS * 2;
  return (
    <svg aria-hidden width={size} height={size} viewBox={`${-KNOT_RADIUS} ${-KNOT_RADIUS} ${size} ${size}`} className={cn('shrink-0 text-[color:var(--color-status-warning)]', className)}>
      <circle r={8.75} fill={isChosen ? 'currentColor' : 'var(--color-canvas)'} stroke="currentColor" strokeWidth={2.5} className="transition-[fill]" />
      <g className={isChosen ? 'text-[color:var(--color-text-on-accent)]' : undefined}>
        <path d="M0 -4V.6" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />
        <circle cy={4} r={1.3} fill="currentColor" />
      </g>
    </svg>
  );
}

function Files({ files, t }: { files: readonly { path: string }[]; t: ConflictsT }) {
  const [first, ...rest] = files;
  return (
    <>
      <CutName name={first ? fileName(first.path) : ''} title={first?.path} keepEnd={FILE_END} className="font-mono text-[color:var(--color-text-primary)]" />
      {rest.length > 0 ? <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{t('map.more', { count: rest.length })}</span> : null}
    </>
  );
}

/** The files of a pair as one phrase, for a name that is only heard. */
const filesInWords = (files: readonly { path: string }[], t: ConflictsT) =>
  [files[0] ? fileName(files[0].path) : '', files.length > 1 ? t('map.more', { count: files.length - 1 }) : ''].filter(Boolean).join(' ');

function untriedWords(pair: UntriedPair, branch: string, t: ConflictsT): string {
  if (pair.reason === 'limit') return t('untried.waiting');
  if (pair.reason === 'failed') return t('untried.failed');
  return pair.branch === null || pair.branch === branch ? t('untried.uncommitted') : t('untried.uncommittedOn', { branch: pair.branch });
}

/**
 * Every branch as a line on its way to the base branch: one that merges cleanly arrives, two that conflict
 * run into each other. The lines are a picture; what a person presses, and what is read aloud, are the
 * buttons and names over it, and the arrows walk the conflicts from the top.
 */
export function MergeMap({ rows, base, readAtMs, hues, clashes, shared, selected, onSelect, onToggleRest }: {
  rows: readonly MapRow[];
  base: string;
  readAtMs: number;
  hues: ReadonlyMap<string, Hue>;
  clashes: readonly ConflictPair[];
  shared: readonly CleanPair[];
  selected: string | null;
  onSelect: (pair: string) => void;
  onToggleRest: (standing: Standing) => void;
}) {
  const t = useTranslations('harnessConflicts');
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [pointed, setPointed] = useState<Pointed>(null);

  const joined = clashes.length > 0 ? 'conflict' : 'shared';
  const joints = useMemo(
    (): Joint[] => (joined === 'conflict' ? clashes.filter((pair) => !pair.bIsBase).map(({ id, a, b }) => ({ id, a: a.branch, b: b.branch })) : shared.map(({ id, a, b }) => ({ id, a, b }))),
    [joined, clashes, shared],
  );
  const parts = JSON.stringify([rows.map(rowKey), clashes.map(({ id, files }) => [id, files.length, files[0]?.path]), shared.map(({ id, files }) => [id, files.length])]);
  const sizes = useMapSizes(boxRef, parts);
  const layout = useMemo(
    () => mergeMapLayout({ rows, joints, joined, width: sizes.width, nameWidths: sizes.names, labelWidths: sizes.labels }),
    [rows, joints, joined, sizes],
  );
  useLineMotion(svgRef, layout.lines, readAtMs);

  const standing = new Map(rows.map((row) => [rowKey(row), row.standing]));
  const inkOf = (row: string) => (hues.has(row) ? BRANCH_INK[hues.get(row)!] : 'text-[color:var(--color-text-tertiary)]');
  const jointById = useMemo(() => new Map(layout.joints.map((joint) => [joint.id, joint])), [layout]);
  const jointOf = (id: string) => jointById.get(id);

  const isPointed = (line: MapLine) => {
    if (pointed === null) return false;
    if ('row' in pointed) return line.row === pointed.row;
    const joint = jointOf(pointed.pair);
    return line.pair === pointed.pair || (joined === 'shared' && (joint?.a === line.row || joint?.b === line.row));
  };
  const look = (line: MapLine) => {
    if (isPointed(line)) return '[stroke-width:3]';
    const isQuieter = standing.get(line.row) === 'arrives' && !layout.isCalm;
    return cn(line.pair !== null && line.pair === selected && '[stroke-width:3]', pointed ? 'opacity-35' : isQuieter && 'opacity-60');
  };

  const pressable = [
    ...clashes.flatMap((pair) => {
      const joint = jointOf(pair.id);
      const row = rows.findIndex((each) => isBranch(each) && each.baseClash?.id === pair.id);
      return joint ? [{ id: pair.id, y: joint.y, x: joint.x }] : row >= 0 ? [{ id: pair.id, y: layout.ys[row]!, x: layout.baseX }] : [];
    }),
    ...layout.joints.filter(() => joined === 'shared'),
  ].sort((a, b) => a.y - b.y || a.x - b.x);
  const placeOf = new Map(pressable.map(({ id }, index) => [id, index]));
  const listRef = useRef<HTMLUListElement>(null);
  const roving = useRovingRows({ count: pressable.length, listRef });
  const press = (id: string) => {
    const at = placeOf.get(id) ?? -1;
    return {
      type: 'button' as const,
      'data-pair': id,
      'data-row-index': at,
      'aria-current': id === selected ? ('true' as const) : undefined,
      tabIndex: roving.tabIndexOf(at),
      onFocus: () => roving.onRowFocus(at),
      onClick: () => onSelect(id),
      onPointerEnter: () => setPointed({ pair: id }),
      onPointerLeave: () => setPointed(null),
    };
  };
  const labelGround = (id: string) => (id === selected ? 'bg-[color:var(--color-overlay-3)]' : 'group-hover:bg-[color:var(--color-overlay-2)]');

  const clashButton = (pair: ConflictPair): ReactNode => {
    const isChosen = pair.id === selected;
    const isQuiet = pair.quiet.length > 0;
    const name = t('map.clash', { a: pair.a.branch, b: pair.b.branch, files: filesInWords(pair.files, t) });
    const props = { ...press(pair.id), 'data-testid': 'harness-conflicts-pair', 'aria-label': isQuiet ? `${name}. ${t('pair.quiet', { branches: pair.quiet.join(', ') })}` : name };
    const idle = isQuiet ? <span className="shrink-0 text-[color:var(--color-text-tertiary)]">{t('map.idle')}</span> : null;
    if (pair.bIsBase) {
      const row = rows.findIndex((each) => isBranch(each) && each.baseClash?.id === pair.id);
      const words = { base, file: pair.files[0] ? fileName(pair.files[0].path) : '', name: (chunks: ReactNode) => <span className="font-mono text-[color:var(--color-text-primary)]">{chunks}</span> };
      return (
        <button {...props} className={cn('group absolute flex -translate-y-1/2 items-center justify-end rounded-card', FOCUS)} style={{ top: layout.ys[row], right: layout.width - layout.baseX - KNOT_RADIUS, gap: BASE_WORDS_FROM_RIGHT - (layout.width - layout.baseX) - KNOT_RADIUS }}>
          <span className="rounded-card bg-[color:var(--color-canvas)]">
            <span data-map-label={pair.id} className={cn('flex h-7 items-center gap-2 rounded-card px-2.5 text-body whitespace-nowrap text-[color:var(--color-text-secondary)] transition-colors', labelGround(pair.id))}>
              <span>{pair.files.length > 1 ? t.rich('map.clashBaseMore', { ...words, count: pair.files.length - 1 }) : t.rich('map.clashBase', words)}</span>
              {idle}
            </span>
          </span>
          <Knot isChosen={isChosen} className={cn(isQuiet && 'opacity-60')} />
        </button>
      );
    }
    const joint = jointOf(pair.id);
    if (!joint) return null;
    return (
      <button {...props} className={cn('group absolute flex -translate-y-1/2 items-center rounded-card', FOCUS)} style={{ top: joint.y, left: joint.x - KNOT_RADIUS, gap: LABEL_AFTER_JOINT - KNOT_RADIUS }}>
        <Knot isChosen={isChosen} className={cn(isQuiet && 'opacity-60')} />
        <span data-map-label={pair.id} className={cn(LABEL, labelGround(pair.id))} style={{ maxWidth: layout.labelMaxWidth }}>
          <Files files={pair.files} t={t} />
          {idle}
        </span>
      </button>
    );
  };

  return (
    <div data-testid="harness-conflicts-map" className="relative" ref={boxRef}>
      <div className="relative" style={{ height: layout.height, width: layout.width > sizes.width ? layout.width : undefined }}>
        <CutName name={base} keepEnd={NAME_END} className="absolute right-0 -top-7 max-w-1/4 font-mono text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" />
        <svg ref={svgRef} aria-hidden fill="none" className="pointer-events-none absolute inset-0 size-full overflow-visible">
          <path d={`M${layout.baseX} 0V${layout.height - BASE_LINE_CAP}`} stroke="var(--color-text-primary)" strokeWidth={3} strokeLinecap="round" />
          {layout.lines.map((line) => {
            const isUntried = standing.get(line.row) === 'untried';
            return (
              <path
                key={line.key}
                data-line={line.key}
                d={pathOf(line)}
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeDasharray={isUntried ? '0 6' : undefined}
                className={cn('transition-[opacity,stroke-width]', isUntried ? 'text-[color:var(--color-text-tertiary)]' : inkOf(line.row), look(line))}
              />
            );
          })}
          {layout.lines.map((line) =>
            standing.get(line.row) === 'arrives' ? <circle key={line.key} cx={layout.baseX} cy={line.sy} r={5} fill="currentColor" stroke="var(--color-canvas)" strokeWidth={2} className={inkOf(line.row)} /> : null,
          )}
          {joined === 'shared'
            ? layout.joints.map(({ id, x, top, bottom }) => (
                <path key={id} d={`M${x} ${layout.ys[top]! + 6}V${layout.ys[bottom]! - 6}`} stroke="var(--color-text-tertiary)" strokeWidth={2} strokeLinecap="round" strokeDasharray="0 6" />
              ))
            : null}
        </svg>
        <ul ref={listRef} aria-label={t('map.conflicts')} onKeyDown={roving.onKeyDown}>
          {pressable.map(({ id }) => {
            const clash = clashes.find((pair) => pair.id === id);
            if (clash) return <li key={id}>{clashButton(clash)}</li>;
            const joint = jointOf(id)!;
            const { a, b, files } = shared.find((pair) => pair.id === id)!;
            return (
              <li key={id}>
                <button {...press(id)} data-testid="harness-conflicts-shared-pair" aria-label={t('map.sharedName', { a, b, count: files.length })} className={cn('group absolute -translate-y-1/2 rounded-card', FOCUS)} style={{ top: joint.y, left: joint.x + LABEL_AFTER_JOINT }}>
                  <span data-map-label={id} className={cn(LABEL, 'text-[color:var(--color-text-secondary)]', labelGround(id))}>
                    {t('map.shared', { count: files.length })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <ul aria-label={t('map.branches')}>
          {rows.map((row, index) => {
            const key = rowKey(row);
            const top = layout.ys[index];
            const point = { onPointerEnter: () => setPointed({ row: key }), onPointerLeave: () => setPointed(null) };
            if (!isBranch(row)) {
              return (
                <li key={key}>
                  <button
                    type="button"
                    data-map-name={key}
                    data-testid="harness-conflicts-rest"
                    aria-expanded={row.isOpen}
                    onClick={() => onToggleRest(row.standing)}
                    {...point}
                    className={cn('absolute left-0 flex h-6 -translate-y-1/2 items-center rounded-chip text-body whitespace-nowrap text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS)}
                    style={{ top }}
                  >
                    {row.isOpen ? t('map.fewer') : t('map.rest', { count: row.hidden })}
                  </button>
                </li>
              );
            }
            const isLarge = row.standing === 'clash' || layout.isCalm;
            const hue = hues.get(row.branch);
            return (
              <li key={key} data-testid="harness-conflicts-branch" data-branch={row.branch} data-standing={row.standing}>
                <span
                  data-map-name={key}
                  {...point}
                  className="absolute left-0 isolate flex max-w-[34%] -translate-y-1/2 items-center gap-2.5 before:absolute before:-inset-x-2 before:-inset-y-1 before:-z-1 before:rounded-chip before:transition-colors hover:before:bg-[color:var(--color-overlay-2)]"
                  style={{ top }}
                >
                  <CutName name={row.branch} keepEnd={NAME_END} className={cn('font-mono', isLarge ? 'text-body-lg text-[color:var(--color-text-primary)]' : 'text-body text-[color:var(--color-text-secondary)]')} />
                  {row.agent && hue ? (
                    <>
                      <BranchMark tool={row.agent} hue={hue} />
                      <span className="sr-only">{t('holder.live', { tool: toolLabel(row.agent) })}</span>
                    </>
                  ) : null}
                </span>
                {row.standing === 'arrives' ? <span className="sr-only">{t('compared.clean', { base })}</span> : null}
                {row.standing === 'untried' && row.untried ? (
                  <span data-testid="harness-conflicts-untried" title={untriedWords(row.untried, row.branch, t)} className={cn(OVER_LINES, 'truncate')} style={{ top, left: layout.firstJointX - 6, maxWidth: layout.baseX - layout.firstJointX - 6 }}>
                    {untriedWords(row.untried, row.branch, t)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
