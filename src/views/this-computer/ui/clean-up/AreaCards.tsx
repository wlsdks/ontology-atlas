import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { CleanupPlan } from '@/shared/contract/work-status';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { basesOf, useCommitAge, useRowWords, type CleanupState } from '@/widgets/work-monitor';

import type { HeaderState } from '../../model/clean-up-header';
import { laterRowsOf } from '../../model/clean-up-later';
import { gbOf, sumGb, wholeGb, type CleanUpRow, type CleanUpRows } from '../../model/clean-up-rows';
import { Card, FactList } from '../frame/AreaParts';
import { QUIET } from '../frame/Box';
import { FoldButton } from './FoldButton';
import type { Others } from './use-others';

const NAME = 'text-body-lg leading-body-lg text-[color:var(--color-text-primary)]';
const STRONG = 'font-[var(--font-weight-emphasis)]';
const FIRST = 5;
const KEEP_OF_NAME = 14;

interface Line {
  id: string;
  name: ReactNode;
  title: string;
  aside: string | null;
}

/** The first lines of a list, and the rest on a press. `always` stand whole under them. */
function Lines({ lines, always = [] }: { lines: readonly Line[]; always?: readonly Line[] }) {
  const [isUnfolded, setUnfolded] = useState(false);
  const behind = lines.length - FIRST;
  return (
    <ul className="pt-1.5">
      {[...(isUnfolded || behind <= 0 ? lines : lines.slice(0, FIRST)), ...always].map(({ id, name, title, aside }) => (
        <li key={id} data-testid="clean-up-named" className="flex min-h-7 items-center justify-between gap-4">
          <span title={title} className="flex min-w-0 text-[color:var(--color-text-secondary)]">{name}</span>
          {aside === null ? null : <span className={cn(QUIET, 'flex-none')}>{aside}</span>}
        </li>
      ))}
      {behind > 0 ? <li><FoldButton behind={behind} isUnfolded={isUnfolded} onToggle={() => setUnfolded(!isUnfolded)} testId="clean-up-more" /></li> : null}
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

/** Every folder and branch that the press takes something of, before it is pressed. */
export function PressCard({ rows, nowMs }: { rows: CleanUpRows; nowMs: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  const age = useCommitAge();
  const { merged, branches, cache, others } = rows;
  const hasMerged = merged.length + branches.length > 0;
  const hasCache = cache.length + others.length > 0;
  const branchName = (name: string) => <span className="flex min-w-0 font-terminal text-code leading-code"><MiddleCut name={name} keepEnd={KEEP_OF_NAME} /></span>;
  const committed = (atMs: number | null) => (atMs === null ? null : t('committed', { age: age(nowMs - atMs) }));
  const removed: Line[] = [
    ...merged.map(({ id, name, branch, path, lastCommitAtMs }) => ({ id, name: branchName(branch ?? name), title: path, aside: committed(lastCommitAtMs) })),
    ...branches.map(({ planKey, name, lastCommitAtMs }) => ({ id: planKey, name: branchName(name), title: name, aside: committed(lastCommitAtMs) })),
  ];
  const isOne = cache.length + others.length === 1;
  const cached = (of: readonly CleanUpRow[]): Line[] => of.map((row) => ({
    id: row.id, name: <span className="flex min-w-0 text-body leading-body"><MiddleCut name={row.name} keepEnd={KEEP_OF_NAME} /></span>, title: row.path,
    aside: isOne ? null : gbOf(row) > 0 ? t('gb', { size: gbOf(row) }) : t('small'),
  }));
  const areBoth = hasMerged && hasCache;
  return (
    <Card label={t('does')} testId="clean-up-does">
      {hasMerged ? <Step number={areBoth ? 1 : null} title={t('removeStep')} sizeGb={sumGb(merged)} note={t('removeNote')}><Lines lines={removed} /></Step> : null}
      {hasCache ? (
        <Step number={areBoth ? 2 : null} title={t('cacheStep')} sizeGb={sumGb(cache) + sumGb(others)} note={t('cacheNote')}>
          <Lines lines={cached(cache)} always={cached(others)} />
          {areBoth ? <p className={cn(QUIET, 'pt-1')}>{t('keepsLine')}</p> : null}
        </Step>
      ) : null}
      {hasCache && !hasMerged ? <FactList facts={[{ name: t('keeps'), value: t('keepsValue') }]} /> : null}
    </Card>
  );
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
  if (!canFetch && others === null) return null;
  const isMeasured = others?.repositories.some(({ size }) => size.kind !== 'unmeasured' && size.kind !== 'measuring') ?? false;
  return (
    <Card label={t('moreRoom')} testId="clean-up-more-room">
      {canFetch ? (
        <Offer title={t('findMerged')} note={t(hasFetchFailed ? 'fetchFailed' : 'findMergedNote')} isBad={hasFetchFailed}>
          <Button size="sm" variant={state.kind === 'nothing' ? 'primary' : 'fill'} className="min-w-24" data-testid="clean-up-fetch" busy={isFetching} onClick={onFetch}>{isFetching ? t('checking', { base }) : hasFetchFailed ? t('fetchAgain') : git('remoteFetch')}</Button>
        </Offer>
      ) : null}
      {others ? (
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
      <ul className="grid grid-cols-[fit-content(45%)_minmax(0,1fr)_auto] gap-x-4">
        {later.map(({ row, when, bytes }) => (
          <li key={row.id} className="col-span-3 grid min-h-9 grid-cols-subgrid items-center">
            <span title={row.path} className={cn(NAME, 'flex min-w-0')}><MiddleCut name={row.name} keepEnd={KEEP_OF_NAME} /></span>
            <span className={QUIET}>{t(`when.${when}`, { base })}</span>
            <span className={cn(QUIET, 'text-right')}>{bytes === null ? null : wholeGb(bytes) > 0 ? t('gb', { size: wholeGb(bytes) }) : t('small')}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What a removal or Put back left undone, each with what the person can do. */
export function UndoneCard({ cleanup }: { cleanup: CleanupState }) {
  const wordsOf = useRowWords();
  const undone = cleanup.rows.flatMap((row) => {
    const { text, needsRead } = wordsOf(row);
    return needsRead ? [{ key: row.item.key, name: row.item.branch ?? row.item.worktree ?? '', text }] : [];
  });
  if (undone.length === 0) return null;
  return (
    <Card testId="clean-up-undone">
      <ul className="flex flex-col gap-2 py-2">
        {undone.map(({ key, name, text }) => (
          <li key={key}>
            <p className="flex min-w-0 font-terminal text-code leading-code text-[color:var(--color-text-primary)]" title={name}><MiddleCut name={name} keepEnd={KEEP_OF_NAME} /></p>
            <p className={QUIET}>{text}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
