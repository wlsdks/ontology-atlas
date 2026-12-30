import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import type { CleanupPlan } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { RunPulse } from '@/shared/motion/status-glyphs/RunPulse';
import { Button } from '@/shared/ui';
import { basesOf, removedCount, useCommitAge, type CleanupState } from '@/widgets/work-monitor';

import type { HeaderState } from '../../model/clean-up-header';
import { laterRowsOf } from '../../model/clean-up-later';
import { gbOf, sumGb, wholeGb, type CleanUpRow, type CleanUpRows, type ClearableOther } from '../../model/clean-up-rows';
import type { CleanUpRun } from '../../model/clean-up-run';
import { Card, FactList } from '../frame/AreaParts';
import { QUIET } from '../frame/Box';
import { FoldButton } from './FoldButton';
import { RowState, type RowNow } from './RowState';
import type { Others } from './use-others';
import { isAtWork, useRowNow } from './use-row-now';
import { WholeName } from './WholeName';

const NAME = 'text-body-lg leading-body-lg text-[color:var(--color-text-primary)]';
const STRONG = 'font-[var(--font-weight-emphasis)]';
const FIRST = 5;
const KEEP_OF_PATH = 12;

interface Line {
  id: string;
  name: ReactNode;
  title: string;
  aside: string | null;
  now: RowNow;
  /** It goes whole. */
  isRemoval: boolean;
}

/** What came of one line, in the place of its size or age once its turn came. */
function Outcome({ line: { now, isRemoval, aside }, plan }: { line: Line; plan: CleanupPlan | null }) {
  const { standing } = now;
  if (standing.says === null && !standing.isGone) return aside === null ? null : <span className={cn(QUIET, 'flex-none')}>{aside}</span>;
  return (
    <span className="flex max-w-[60%] flex-none items-center gap-1.5">
      {isAtWork(standing) ? <RunPulse /> : standing.isGone && standing.says === null ? <Check aria-hidden className="size-3.5 flex-none text-[color:var(--color-text-secondary)]" /> : null}
      <RowState now={now} isRemoved={isRemoval} plan={plan} />
    </span>
  );
}

/** The first lines of a list, and the rest on a press or once `isRun`. `others` stand whole under them, by a head of their own. */
function Lines({ lines, others = [], isRun, plan }: { lines: readonly Line[]; others?: readonly Line[]; isRun: boolean; plan: CleanupPlan | null }) {
  const t = useTranslations('thisComputer.cleanUp');
  const [isUnfolded, setUnfolded] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const behind = isRun ? 0 : lines.length - FIRST;
  const atWork = [...lines, ...others].find(({ now }) => isAtWork(now.standing))?.id;
  useEffect(() => {
    if (atWork !== undefined) list.current?.querySelector('[data-at-work]')?.scrollIntoView?.({ block: 'nearest' });
  }, [atWork]);
  const drawn = (line: Line) => {
    const { says, isGone } = line.now.standing;
    return (
      <li key={line.id} data-testid="clean-up-named" data-says={says ?? undefined} data-gone={isGone || undefined} data-at-work={isAtWork(line.now.standing) || undefined} className="scroll-my-2">
        <div className="flex min-h-7 items-center justify-between gap-4">
          <span title={line.title} className="flex min-w-0 text-[color:var(--color-text-secondary)]">{line.name}</span>
          <Outcome line={line} plan={plan} />
        </div>
        {line.now.detail ? <p className={cn(QUIET, 'pb-1.5', says === 'failed' && 'text-[color:var(--color-danger-text)]')}>{line.now.detail}</p> : null}
      </li>
    );
  };
  return (
    <ul ref={list} className="pt-1.5">
      {(isUnfolded || behind <= 0 ? lines : lines.slice(0, FIRST)).map(drawn)}
      {behind > 0 ? <li><FoldButton behind={behind} isUnfolded={isUnfolded} onToggle={() => setUnfolded(!isUnfolded)} testId="clean-up-more" /></li> : null}
      {others.length > 0 ? <li data-testid="clean-up-named-others" className={cn(QUIET, 'pb-0.5 pt-2.5 font-[var(--font-weight-emphasis)]', lines.length === 0 && 'pt-0')}>{t('otherProjects')}</li> : null}
      {others.map(drawn)}
    </ul>
  );
}

function Step({ number, title, sizeGb, note, children }: { number: number | null; title: string; sizeGb: number; note: string; children: ReactNode }) {
  const t = useTranslations('workStatus.resources');
  return (
    <section aria-label={title} className="flex gap-3.5 py-2.5">
      {number === null ? null : <span aria-hidden className="mt-0.5 flex size-5 flex-none items-center justify-center rounded-full bg-[color:var(--color-overlay-3)] text-label text-[color:var(--color-text-primary)]">{number}</span>}
      <div className="min-w-0 flex-1">
        <p className={cn(NAME, 'flex justify-between gap-4')}>
          <span className={STRONG}>{title}</span>
          {sizeGb > 0 ? <span className="flex-none"><span className={STRONG}>{sizeGb}</span> <span className="text-[color:var(--color-text-tertiary)]">{t('gb')}</span></span> : null}
        </p>
        <p className={cn(QUIET, 'mt-0.5')}>{note}</p>
        {children}
      </div>
    </section>
  );
}

interface PressCardProps {
  rows: CleanUpRows;
  run: CleanUpRun | null;
  /** The removal of `run`. */
  cleanup: CleanupState | null;
  plan: CleanupPlan | null;
  nowMs: number;
  /** Why none of the merged could go, where the head does not say it. */
  failure: string | null;
  /** `null` where nothing removed can come back. */
  onPutBack: (() => void) | null;
}

/** Every folder and branch that the press takes something of: before it, while each has its turn, and what came of it. */
export function PressCard({ rows, run, cleanup, plan, nowMs, failure, onPutBack }: PressCardProps) {
  const t = useTranslations('thisComputer.cleanUp');
  const age = useCommitAge();
  const { mergedNow, cacheNow, branchNow } = useRowNow(run, cleanup);
  const { merged, branches, cache, others } = rows;
  const hasMerged = merged.length + branches.length > 0;
  const hasCache = cache.length + others.length > 0;
  const branchName = (name: string) => <span className="flex min-w-0 font-terminal text-code leading-code"><WholeName name={name} /></span>;
  const committed = (atMs: number | null) => (atMs === null ? null : t('committed', { age: age(nowMs - atMs) }));
  const removed: Line[] = [
    ...merged.map((row) => ({ id: row.id, name: branchName(row.branch ?? row.name), title: row.path, aside: committed(row.lastCommitAtMs), now: mergedNow(row), isRemoval: true })),
    ...branches.map((branch) => ({ id: branch.planKey, name: branchName(branch.name), title: branch.name, aside: committed(branch.lastCommitAtMs), now: branchNow(branch), isRemoval: true })),
  ];
  const isOne = cache.length + others.length === 1;
  const cached = (of: readonly CleanUpRow[]): Line[] => of.map((row) => ({
    id: row.id, name: <span className="flex min-w-0 text-body leading-body"><WholeName name={row.name} /></span>, title: row.path,
    aside: isOne ? null : gbOf(row) > 0 ? t('gb', { size: gbOf(row) }) : t('small'), now: cacheNow(row), isRemoval: false,
  }));
  const cachedOther = (row: ClearableOther): Line => ({
    ...cached([row])[0]!,
    name: <span className="flex min-w-0 items-baseline gap-2 text-body leading-body"><span className="flex min-w-0 flex-none">{row.name}</span><span className="flex min-w-0 font-terminal text-code text-[color:var(--color-text-tertiary)]"><MiddleCut name={row.shownPath} keepEnd={KEEP_OF_PATH} /></span></span>,
  });
  // What came back is told once, by the disk; the sums of the plan are no longer true.
  const sizeOf = (gb: number) => (run?.phase === 'ended' ? 0 : gb);
  const areBoth = hasMerged && hasCache;
  return (
    <Card label={t(run === null ? 'does' : run.phase === 'ended' ? 'did' : 'going')} testId="clean-up-does">
      {hasMerged ? <Step number={areBoth ? 1 : null} title={t('removeStep')} sizeGb={sizeOf(sumGb(merged))} note={t('removeNote')}>{onPutBack ? <PutBackButton cleanup={cleanup} onPutBack={onPutBack} className="mt-2" /> : null}{failure === null ? null : <p data-testid="clean-up-removal-failure" className="mt-1 text-body leading-body text-[color:var(--color-danger-text)]">{failure}</p>}<Lines lines={removed} isRun={run !== null} plan={plan} /></Step> : null}
      {hasCache ? (
        <Step number={areBoth ? 2 : null} title={t('cacheStep')} sizeGb={sizeOf(sumGb(cache) + sumGb(others))} note={t('cacheNote')}>
          <Lines lines={cached(cache)} others={others.map(cachedOther)} isRun={run !== null} plan={plan} />
          {areBoth ? <p className={cn(QUIET, 'pt-1')}>{t('keepsLine')}</p> : null}
        </Step>
      ) : null}
      {hasCache && !hasMerged ? <FactList facts={[{ name: t('keeps'), value: t('keepsValue') }]} /> : null}
    </Card>
  );
}

function PutBackButton({ cleanup, onPutBack, className }: { cleanup: CleanupState | null; onPutBack: () => void; className?: string }) {
  const t = useTranslations('thisComputer.cleanUp');
  const hasWorktree = cleanup?.rows.some(({ item }) => item.worktree !== null) ?? false;
  return <Button size="sm" variant="fill" className={className} data-testid="clean-up-put-back" onClick={onPutBack}>{t(hasWorktree ? 'putBackTrees' : 'putBackBranches')}</Button>;
}

/** A removal that ended before this visit, while it can still be undone. */
export function PutBackCard({ cleanup, onPutBack }: { cleanup: CleanupState; onPutBack: () => void }) {
  const t = useTranslations('thisComputer.cleanUp');
  // The folder of one whose branch stayed is gone too.
  const count = removedCount(cleanup) + cleanup.rows.filter(({ status }) => status === 'branchLeft').length;
  return <Card label={t('lastRemoval')}><Offer title={t('removedCount', { count })} note={t('putBackNote')}><PutBackButton cleanup={cleanup} onPutBack={onPutBack} /></Offer></Card>;
}

function Offer({ title, note, isBad = false, children }: { title: string; note: string; isBad?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <p className={cn(NAME, STRONG)}>{title}</p>
        <p className={cn(QUIET, isBad && 'text-[color:var(--color-danger-text)]')}>{note}</p>
      </div>
      <div className="flex-none">{children}</div>
    </div>
  );
}

/** What finds more to clear, and clears nothing itself. */
export function MoreCard({ state, others, base, isFresh, onFetch }: { state: Extract<HeaderState, { kind: 'ready' | 'nothing' }>; others: Others | null; base: string; /** The sizes of the others were read just now. */ isFresh: boolean; onFetch: () => void }) {
  const t = useTranslations('thisComputer.cleanUp');
  const git = useTranslations('atlasGit');
  const { canFetch, isFetching, hasFetchFailed } = state;
  const isMeasurable = others?.repositories.some(({ size }) => size.kind !== 'otherDisk') ?? false;
  if (!canFetch && !isMeasurable) return null;
  const isMeasured = others?.repositories.some(({ size }) => size.kind === 'measured' || size.kind === 'unread') ?? false;
  return (
    <Card label={t('moreRoom')} testId="clean-up-more-room">
      {canFetch ? (
        <Offer title={t('findMerged')} note={t(hasFetchFailed ? 'fetchFailed' : 'findMergedNote')} isBad={hasFetchFailed}>
          <Button size="sm" variant={state.kind === 'nothing' ? 'primary' : 'fill'} className="min-w-24" data-testid="clean-up-fetch" busy={isFetching} onClick={onFetch}>{isFetching ? t('checking', { base }) : hasFetchFailed ? t('fetchAgain') : git('remoteFetch')}</Button>
        </Offer>
      ) : null}
      {others && isMeasurable ? (
        <Offer title={t('otherCaches')} note={t(isFresh ? 'otherMeasured' : 'otherCachesNote')}>
          <Button size="sm" variant="fill" className="min-w-24" data-testid="clean-up-measure" busy={others.isMeasuring} onClick={others.measure}>{t(others.isMeasuring ? 'measuringSize' : isMeasured ? 'measureAgain' : 'measure')}</Button>
        </Offer>
      ) : null}
    </Card>
  );
}

/** What stays now and gives something once a condition ends. */
export function LaterCard({ kept, plan }: { kept: readonly CleanUpRow[]; plan: CleanupPlan | null }) {
  const t = useTranslations('thisComputer.cleanUp');
  const later = laterRowsOf(kept);
  if (later.length === 0) return null;
  const { base } = basesOf(plan);
  return (
    <Card label={t('later')} testId="clean-up-later">
      <ul className="grid grid-cols-[minmax(3rem,max-content)_minmax(max-content,1fr)_auto] gap-x-4">
        {later.map(({ row, when, bytes }) => (
          <li key={row.id} className="col-span-3 grid min-h-9 grid-cols-subgrid items-center">
            <span title={row.path} className={cn(NAME, 'flex min-w-0')}><WholeName name={row.name} /></span>
            <span className={cn(QUIET, 'max-w-60 truncate')} title={t(`when.${when}`, { base })}>{t(`when.${when}`, { base })}</span>
            <span className={cn(QUIET, 'text-right')}>{bytes === null ? null : wholeGb(bytes) > 0 ? t('gb', { size: wholeGb(bytes) }) : t('small')}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
