import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import type { ConflictPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { BRANCH_INK, CutName } from '@/widgets/git-repository';

import { branchHues, branchRows, type ReadAnswer } from '../conflicts/branch-rows';
import { fileName } from '../conflicts/conflict-text';
import { mapWords } from '../conflicts/conflict-words';
import { BrokenKnot, StartHeroFrame } from './StartHeroFrame';

const NAME_END = 12;
const NAME = 'max-w-[14rem] font-mono text-body text-[color:var(--color-text-primary)]';

/** Two branches that run into each other on the way to the base branch, at the first file both changed. */
function ClashPicture({ pair, base, inkOf }: { pair: ConflictPair; base: string; inkOf: (branch: string) => string }) {
  const t = useTranslations('harnessConflicts');
  const [first, ...rest] = pair.files;
  return (
    <div data-testid="harness-start-clash" className="flex h-28 items-center gap-4">
      <span className="flex h-20 shrink-0 flex-col justify-between">
        <CutName name={pair.a.branch} keepEnd={NAME_END} className={NAME} />
        <CutName name={pair.b.branch} keepEnd={NAME_END} className={NAME} />
      </span>
      <svg aria-hidden viewBox="0 0 100 80" preserveAspectRatio="none" className="h-20 min-w-16 flex-[3] overflow-visible" fill="none" strokeWidth={3} strokeLinecap="round">
        <path d="M0 10H72C88 10 86 40 100 40" vectorEffect="non-scaling-stroke" stroke="currentColor" className={inkOf(pair.a.branch)} />
        <path d="M0 70H72C88 70 86 40 100 40" vectorEffect="non-scaling-stroke" stroke="currentColor" className={inkOf(pair.b.branch)} />
      </svg>
      <span className="-ml-6 shrink-0"><BrokenKnot /></span>
      {first ? (
        <span className="flex h-8 max-w-[18rem] min-w-0 items-center gap-2 rounded-card bg-[color:var(--color-elevated)] px-3 text-body">
          <CutName name={fileName(first.path)} title={first.path} keepEnd={NAME_END} className="font-mono text-[color:var(--color-text-primary)]" />
          {rest.length > 0 ? <span className="shrink-0 tabular-nums text-[color:var(--color-text-tertiary)]">{t('map.more', { count: rest.length })}</span> : null}
        </span>
      ) : null}
      <span aria-hidden className="h-0 min-w-8 flex-[2] border-t-2 border-dashed border-[color:var(--color-border-strong)]" />
      <span aria-hidden className="h-24 w-0.75 shrink-0 rounded-full bg-[color:var(--color-text-primary)]" />
      <CutName name={base} keepEnd={NAME_END} className={cn(NAME, 'shrink-0')} />
    </div>
  );
}

export function ConflictHero({ read, pair, titleId, onOpen }: { read: ReadAnswer; pair: ConflictPair; titleId: string; onOpen: () => void }) {
  const t = useTranslations('harnessConflicts');
  const start = useTranslations('harnessStart');
  const rows = useMemo(() => branchRows(read), [read]);
  const hues = useMemo(() => branchHues(rows.map(({ branch }) => branch), new Map()), [rows]);
  const { title, body } = mapWords(read, rows, t);
  const inkOf = (branch: string) => (hues.has(branch) ? BRANCH_INK[hues.get(branch)!] : BRANCH_INK.trunk);
  return (
    <StartHeroFrame kind="conflict" titleId={titleId} title={title} lead={body} picture={<ClashPicture pair={pair} base={read.base} inkOf={inkOf} />}>
      <Button variant="primary" size="md" data-testid="harness-start-open-conflicts" onClick={onOpen}>{start('conflicts.open')}</Button>
    </StartHeroFrame>
  );
}
