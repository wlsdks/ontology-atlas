import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { canBeChosen, type BranchChoice } from '../../../model/work/branch-choices';
import { BranchName } from './BranchName';
import { useStandWords } from './StandWords';
import type { BranchList, ListRow } from './use-branch-list';
import { useWhen } from './use-when';

/** Four rows and a part of the fifth, which says that there is more. */
const HEIGHT = 199;
const LEAST_HEIGHT = 116;
const BELOW = 24;
const EDGE = 1;
const ABOVE_ROWS = 8;
const ROW = 44;

export interface BranchRowsProps {
  list: BranchList;
  /** What a new branch of the typed name starts from. */
  base: string | null;
  remote: string | null;
  fetchedAtMs: number | null;
  /** The changed files in a worktree, by its folder, as far as the screen around knows them. */
  uncommittedOf?: (folder: string) => number | null;
  nowMs: number;
}

/** The branches, in the place of the window's foot and out to its edges. */
export function BranchRows({ list, base, remote, fetchedAtMs, uncommittedOf, nowMs }: BranchRowsProps) {
  const t = useTranslations('workStatus.startWork');
  const box = useRef<HTMLUListElement>(null);
  const [height, setHeight] = useState(HEIGHT);
  useLayoutEffect(() => {
    const measure = () => setHeight(Math.max(LEAST_HEIGHT, Math.min(HEIGHT, window.innerHeight - BELOW - (box.current?.getBoundingClientRect().top ?? 0))));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const inSight = height - EDGE;
  // The first row in sight is always a whole one, also at the end of the list.
  const below = ABOVE_ROWS + list.rows.length * ROW > inSight ? inSight % ROW : 0;
  useEffect(() => {
    const { current } = box;
    if (current === null || list.active < 0) return;
    const top = ABOVE_ROWS + list.active * ROW;
    if (top < current.scrollTop) current.scrollTop = list.active === 0 ? 0 : top;
    else if (top + ROW > current.scrollTop + inSight) current.scrollTop = ABOVE_ROWS + Math.ceil(list.active + 1 - inSight / ROW) * ROW;
  }, [list.active, inSight]);
  return (
    <ul
      ref={box}
      id={list.listId}
      role="listbox"
      aria-label={t('branches.find')}
      data-testid="new-worktree-branches"
      style={{ height, paddingBottom: below }}
      // A press on a row keeps the caret where the name is typed.
      onMouseDown={(event) => event.preventDefault()}
      className="motion-swap-in -mx-7 -mb-7 mt-3 overflow-y-auto overscroll-contain rounded-b-panel border-t border-[color:var(--color-divider)] px-4 pt-2 motion-reduce:[animation:none]"
    >
      {list.rows.map((row, index) => (
        <Row key={row.is === 'branch' ? row.choice.reference : row.is} id={list.rowId(index)} row={row} isActive={index === list.active} onPoint={() => list.point(index)} onPress={() => list.press(index)}>
          {row.is === 'branch' ? (
            <BranchWords choice={row.choice} found={list.typed.trim()} uncommitted={row.choice.stand.is === 'worktree' ? (uncommittedOf?.(row.choice.stand.folder) ?? null) : null} nowMs={nowMs} />
          ) : row.is === 'makeNew' ? (
            <TwoLines first={t.rich('branches.makeNew', { name: row.name, branch: (name) => <span className="font-mono">{name}</span> })} second={base === null ? null : t('branches.startsFrom', { base })} />
          ) : (
            <FetchWords fetching={list.fetching} remote={remote ?? ''} fetchedAtMs={fetchedAtMs} nowMs={nowMs} />
          )}
        </Row>
      ))}
    </ul>
  );
}

function Row({ id, row, isActive, onPoint, onPress, children }: { id: string; row: ListRow; isActive: boolean; onPoint: () => void; onPress: () => void; children: React.ReactNode }) {
  const canPress = row.is !== 'branch' || canBeChosen(row.choice);
  return (
    <li
      id={id}
      role="option"
      aria-selected={isActive}
      aria-disabled={!canPress || undefined}
      data-testid="new-worktree-branch-row"
      onMouseMove={canPress && !isActive ? onPoint : undefined}
      onClick={canPress ? onPress : undefined}
      className={cn('flex h-11 items-center gap-3 rounded-chip px-3 [contain-intrinsic-size:auto_44px] [content-visibility:auto]', isActive && 'bg-[color:var(--color-overlay-3)]', canPress ? 'cursor-pointer' : 'cursor-default opacity-55')}
    >
      {children}
    </li>
  );
}

function TwoLines({ first, second }: { first: React.ReactNode; second: React.ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-body leading-body text-[color:var(--color-text-primary)]">{first}</span>
      <span className="flex gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{second}</span>
    </span>
  );
}

function BranchWords({ choice, found, uncommitted, nowMs }: { choice: BranchChoice; found: string; uncommitted: number | null; nowMs: number }) {
  const t = useTranslations('workStatus.startWork.branchIs');
  const standWords = useStandWords();
  const when = useWhen(nowMs);
  return (
    <>
      <TwoLines
        first={<BranchName name={choice.name} found={found} />}
        second={<><span className="min-w-0 truncate">{choice.subject}</span>{choice.committedAtMs === null ? null : <span className="flex-none">{when(choice.committedAtMs)}</span>}</>}
      />
      <span className="flex-none text-label leading-label text-[color:var(--color-text-secondary)]">{choice.remote === null ? standWords(choice, uncommitted) : <span className="text-[color:var(--color-text-tertiary)]">{t('remoteOnly', { remote: choice.remote })}</span>}</span>
    </>
  );
}

function FetchWords({ fetching, remote, fetchedAtMs, nowMs }: { fetching: BranchList['fetching']; remote: string; fetchedAtMs: number | null; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const when = useWhen(nowMs);
  const second = fetching === 'runs' ? t('branches.fetching') : fetching === 'failed' ? <span role="alert" className="text-[color:var(--color-danger-text)]">{t('branches.fetchFailed')}</span> : fetchedAtMs === null ? t('neverFetched') : t('fetchedAgo', { when: when(fetchedAtMs) });
  return <TwoLines first={t('branches.fetch', { remote })} second={second} />;
}
