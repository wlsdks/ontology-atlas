import { createPortal } from 'react-dom';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useFormatter, useNow, useTranslations } from 'use-intl';

import type { ConflictsAnswer, HarnessConflicts } from '@/entities/harness-conflicts';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { ConflictPair, HarnessConflictsRead, UntriedPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { cn } from '@/shared/lib/cn';
import { Disclosure, InfoHint, RowButton } from '@/shared/ui';
import { HARNESS_ROWS, HarnessInspector, HarnessListPane, HarnessPanes, InspectorLayout } from '@/widgets/harness-setup';
import { StateDot } from '@/shared/ui/measure';

import { ComparedBranches } from './ComparedBranches';
import { ConflictPairDetail } from './ConflictPairDetail';
import { pairsCompared, readTime, settledPairs, type ConflictsT } from './conflict-text';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** The app's anti-flash delay: a first read that ends sooner shows no words of its own. */
const READING_REVEAL_MS = 400;
const MINUTE_MS = 60_000;

const PROSE = 'max-w-[var(--measure-prose)] text-pretty text-body text-[color:var(--color-text-secondary)]';
const TITLE = 'flex items-center gap-2 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]';
const ROW = 'border-b border-[color:var(--color-border-soft)]';

/** The heading and sentence of an answer that holds no list: why nothing was compared. */
function stateWords(answer: HarnessConflictsRead, t: ConflictsT): { title: string; body: string } | null {
  switch (answer.state) {
    case 'oneWorktree':
      return { title: t('one.title'), body: t('one.body') };
    case 'oldGit':
      return { title: t('oldGit.title'), body: t('oldGit.body', { version: answer.version }) };
    case 'noBase':
      return { title: t('noBase.title'), body: t('noBase.body', { repository: answer.repository }) };
    case 'failed':
      return { title: t('failed.title'), body: t('failed.body', { repository: answer.repository }) };
    case 'read':
      // `branches` counts those with commits of their own, so at zero nothing was compared.
      return answer.branches === 0 ? { title: t('nothing.title'), body: t('nothing.body', { base: answer.base }) } : null;
  }
}

/** Turns true once `waiting` has lasted `READING_REVEAL_MS`. */
function useRevealed(waiting: boolean): boolean {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = holdFor(() => setRevealed(true), READING_REVEAL_MS);
    return () => {
      timer();
      setRevealed(false);
    };
  }, [waiting]);
  return revealed;
}

/** Pairs that stopped colliding while this tab is open, each named until the person leaves it. */
function useSettled(last: ConflictsAnswer | null): ConflictPair[] {
  const [seen, setSeen] = useState(last);
  const [settled, setSettled] = useState<ConflictPair[]>([]);
  if (last !== null && last !== seen) {
    const gone = seen ? settledPairs(seen, last) : [];
    const open = new Set(last.pairs.map((pair) => pair.id));
    const names = new Set(gone.map((pair) => pair.id));
    setSeen(last);
    setSettled([...settled.filter((pair) => !open.has(pair.id) && !names.has(pair.id)), ...gone]);
  }
  return settled;
}

/** Pairs, one row each: its two branches, how many files, and the branches with no commit lately. */
function PairList({ pairs, selected, onSelect, labelledBy, t }: { pairs: readonly ConflictPair[]; selected: string | null; onSelect: (id: string) => void; labelledBy: string; t: ConflictsT }) {
  return (
    <ul aria-labelledby={labelledBy} data-testid="harness-conflicts-pairs" className="flex flex-col border-t border-[color:var(--color-border-soft)]">
      {pairs.map((pair) => {
        const active = pair.id === selected;
        return (
          <li key={pair.id} className={ROW}>
            <RowButton
              size="lg"
              active={active}
              hoverSurface="lift"
              aria-current={active ? 'true' : undefined}
              data-testid="harness-conflicts-pair"
              data-shows-row=""
              data-pair={pair.id}
              className="items-start justify-between gap-3"
              onClick={() => onSelect(pair.id)}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={cn('text-body [overflow-wrap:anywhere]', active ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
                  {t('pair.name', { a: pair.a.branch, b: pair.b.branch })}
                </span>
                {pair.quiet.length > 0 ? (
                  <span className="text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{t('pair.quiet', { branches: pair.quiet.join(', ') })}</span>
                ) : null}
              </span>
              <span className="flex-none text-label leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{t('pair.files', { count: pair.files.length })}</span>
            </RowButton>
          </li>
        );
      })}
    </ul>
  );
}

function untriedReason(pair: UntriedPair, t: ConflictsT): string {
  if (pair.reason === 'uncommitted') return t('untried.uncommitted', { branch: pair.branch ?? pair.a });
  return t('untried.failed');
}

/** Two branches and the files both changed, without lines: a pair with nothing to settle. */
function QuietPair({ a, b, files, reason, t }: { a: string; b: string; files: readonly string[]; reason?: string; t: ConflictsT }) {
  return (
    <li className="flex min-w-0 flex-col gap-0.5">
      <span className="text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{t('pair.name', { a, b })}</span>
      {reason ? <span className="text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{reason}</span> : null}
      {files.length > 0 ? <span className="font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{files.join(', ')}</span> : null}
    </li>
  );
}

/**
 * Conflicts: the pairs of branches whose merge really stops, on the left, and the selected pair on
 * the right with both sides' lines, their reasons and the note to copy for either session. It
 * settles nothing and writes nowhere but the clipboard, on a press. It is `HarnessPanes` with the
 * reading on the wide side: the pairs in the narrow list pane, the selected pair's lines in the
 * docked pane. A failed read keeps the last list under it, named with its time.
 */
export function HarnessConflictsView({ repoRoot, conflicts, listSeat }: { listSeat: HTMLElement | null; repoRoot: string | null; conflicts: HarnessConflicts }) {
  const t = useTranslations('harnessConflicts');
  const th = useTranslations('harness');
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  // The list stands first: what is open here was chosen by the page, not by the person.
  const list = useFoldedList(false, HARNESS_ROWS, { readsUnchosen: true });
  const idPrefix = useId();
  const { answer, last, again } = conflicts;
  const reading = useRevealed(answer === null);
  const settled = useSettled(last);
  const [chosen, setChosen] = useArrivalMemory<string | null>(repoRoot && `${repoRoot}:harness-conflict`, null);

  if (answer === null) {
    return (
      <HarnessPanes columns="single">
        <HarnessListPane>
          <p role="status" data-testid="harness-conflicts-reading" className="text-body text-[color:var(--color-text-secondary)]">
            {reading ? <StateDot tone="live">{t('status.reading')}</StateDot> : null}
          </p>
        </HarnessListPane>
      </HarnessPanes>
    );
  }

  const words = stateWords(answer, t);
  const pairs = last?.pairs ?? [];
  /* The tab counts the live pairs and the heading all of them, so the quiet ones stand apart. */
  const live = pairs.filter((pair) => pair.quiet.length === 0);
  const quiet = pairs.filter((pair) => pair.quiet.length > 0);
  /* The selection stays while its pair exists; then the first pair takes it. */
  const selected = pairs.find((pair) => pair.id === chosen) ?? live[0] ?? quiet[0] ?? null;
  const listTitle = last === null || pairs.length === 0 ? null : t('title', { count: pairs.length });
  const none = last !== null && pairs.length === 0 && words === null;
  /* Pairs past the limit of one read can be hundreds, and all say the same: a count, not rows. */
  const waiting = last?.untried.filter((pair) => pair.reason === 'limit').length ?? 0;
  const untried = last?.untried.filter((pair) => pair.reason !== 'limit') ?? [];
  const tried = last === null ? null : pairsCompared(last);
  /* No pair got a verdict, so the read says nothing about a collision and must not sound like it. */
  const unknown = none && tried !== null && tried.compared === 0;
  const partial = none && last.untried.length > 0;
  const title = words?.title ?? listTitle ?? t(unknown ? 'notCompared.title' : partial ? 'none.soFar' : 'none.title');
  const body =
    words?.body ??
    (!none || tried === null
      ? t('lead')
      : unknown
        ? t('notCompared.body', { total: tried.total })
        : partial
          ? t('none.bodyPart', tried)
          : t('none.body', { count: last.branches, base: last.base }));
  const titleId = `${idPrefix}-title`;
  const quietTitleId = `${idPrefix}-quiet`;
  const detailTitleId = `${idPrefix}-pair`;

  const header = (
    <header className="flex flex-col gap-1.5">
      <h2 id={titleId} data-testid="harness-conflicts-title" className={TITLE}>
        {title}
        <InfoHint label={th('info.label')} align="left">
          <p className="text-label text-[color:var(--color-text-secondary)]">{t('about')}</p>
        </InfoHint>
      </h2>
      <p className={cn(PROSE, '[overflow-wrap:anywhere]')}>{body}</p>
    </header>
  );
  /* One worktree has nothing to compare again: a second one is picked up by itself. Compare again
     itself is `ConflictsHeaderActions`, in the page header. */
  const status =
    answer.state === 'oneWorktree' ? null : (
      <p role="status" data-testid="harness-conflicts-status" className="text-body tabular-nums text-[color:var(--color-text-tertiary)] empty:hidden">
        {again ? (
          <StateDot tone="live">
            <span className="text-[color:var(--color-text-secondary)]">{t('status.reading')}</span>
          </StateDot>
        ) : last ? (
          t(tried?.compared === 0 ? 'status.tried' : 'status.checked', { time: readTime(format, last.readAtMs, now) })
        ) : null}
      </p>
    );
  const compared = none && last.compared.length > 0 ? <ComparedBranches branches={last.compared} base={last.base} untried={last.untried} t={t} /> : null;

  const settledLines = (
    <div role="status" data-testid="harness-conflicts-settled" className="flex flex-col gap-1 empty:hidden">
      {settled.map((pair) => (
        <p key={pair.id} className={cn(PROSE, '[overflow-wrap:anywhere]')}>{t('settled', { a: pair.a.branch, b: pair.b.branch })}</p>
      ))}
    </div>
  );

  const rest: ReactNode = last ? (
    <>
      {last.clean.length > 0 ? (
        <Disclosure summary={t('clean.title', { count: last.clean.length })} summaryTestId="harness-conflicts-clean">
          <ul className="flex flex-col gap-2.5 pl-7 pt-2">
            {last.clean.map((pair) => <QuietPair key={pair.id} a={pair.a} b={pair.b} files={pair.files} t={t} />)}
          </ul>
        </Disclosure>
      ) : null}
      {last.untried.length > 0 ? (
        <section data-testid="harness-conflicts-untried" aria-labelledby={`${idPrefix}-untried`} className="flex flex-col gap-2">
          <h3 id={`${idPrefix}-untried`} className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {t('untried.title', { count: last.untried.length })}
          </h3>
          {untried.length > 0 ? (
            <ul className="flex flex-col gap-2.5">
              {untried.map((pair) => <QuietPair key={pair.id} a={pair.a} b={pair.b} files={pair.files} reason={untriedReason(pair, t)} t={t} />)}
            </ul>
          ) : null}
          {waiting > 0 ? <p className={PROSE}>{t('untried.limit', { count: waiting })}</p> : null}
        </section>
      ) : null}
    </>
  ) : null;

  return (
    <section data-testid="harness-conflicts" data-state={answer.state} aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col">
      {listSeat && selected ? createPortal(<PageListButton list={list} controls={`${idPrefix}-list`} name="conflicts" count={live.length + quiet.length} />, listSeat) : null}
      <HarnessPanes columns={selected ? 'reading' : 'single'} list={list}>
        <HarnessListPane id={`${idPrefix}-list`} className="gap-6" scrollKey={repoRoot && `${repoRoot}:conflicts`}>
          <div className="flex flex-col gap-4">
            {header}
            {status}
            {settledLines}
          </div>
          {selected ? (
            <div className="flex min-w-0 flex-col gap-5">
              {words && listTitle ? <h3 className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{listTitle}</h3> : null}
              {live.length > 0 ? <PairList pairs={live} selected={selected.id} onSelect={setChosen} labelledBy={titleId} t={t} /> : null}
              {quiet.length > 0 ? (
                <section data-testid="harness-conflicts-quiet" className="flex flex-col gap-2">
                  <h3 id={quietTitleId} className="text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">{t('pair.quietTitle')}</h3>
                  <PairList pairs={quiet} selected={selected.id} onSelect={setChosen} labelledBy={quietTitleId} t={t} />
                </section>
              ) : null}
              {rest}
            </div>
          ) : (
            <div className="flex flex-col gap-5 empty:hidden">
              {compared}
              {rest ? <div className="flex flex-col items-start gap-5 empty:hidden">{rest}</div> : null}
            </div>
          )}
        </HarnessListPane>
        {selected ? (
          <HarnessInspector aria-labelledby={detailTitleId} data-testid="harness-conflicts-pane" className="@container/conflict">
            <InspectorLayout>
              <ConflictPairDetail key={selected.id} pair={selected} titleId={detailTitleId} />
            </InspectorLayout>
          </HarnessInspector>
        ) : null}
      </HarnessPanes>
    </section>
  );
}
