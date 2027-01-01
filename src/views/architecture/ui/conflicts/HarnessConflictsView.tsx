import { useEffect, useId, useMemo, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'use-intl';

import type { ConflictsAnswer, HarnessConflicts } from '@/entities/harness-conflicts';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { openWorktreeInWork } from '@/shared/lib/navigation/session-arrival';
import type { CleanPair, ConflictPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { cn } from '@/shared/lib/cn';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { HarnessListPane, HarnessPanes } from '@/widgets/harness-setup';
import { StateDot } from '@/shared/ui/measure';

import { branchHues, branchRows, foldedRows, sharedPairs, type BranchRow, type Hue, type Standing } from './branch-rows';
import { pairsCompared, readTime, settledPairs, type ConflictsT } from './conflict-text';
import { mapWords, stateWords } from './conflict-words';
import { FacingSides } from './FacingSides';
import { MergeMap } from './MergeMap';
import { GUTTER } from './page-gutter';

/** The app's anti-flash delay: a first read that ends sooner shows no words of its own. */
const READING_REVEAL_MS = 400;
const MINUTE_MS = 60_000;

const PROSE = 'text-pretty text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]';
const SHEET = '@container/conflict gap-0 p-0 @max-fold/page:pr-0';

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

/** Pairs that stopped conflicting while this tab is open, each named until the person leaves it. */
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

const NO_HUES: ReadonlyMap<string, Hue> = new Map();

/** Each branch's hue, kept from one comparison to the next. */
function useHues(rows: readonly BranchRow[]): ReadonlyMap<string, Hue> {
  const [held, setHeld] = useState(() => ({ rows, hues: branchHues(rows.map(({ branch }) => branch), NO_HUES) }));
  if (held.rows === rows) return held.hues;
  const hues = branchHues(rows.map(({ branch }) => branch), held.hues);
  setHeld({ rows, hues });
  return hues;
}

function SharedFiles({ pair, t }: { pair: CleanPair; t: ConflictsT }) {
  return (
    <section data-testid="harness-conflicts-shared" aria-label={t('pair.name', { a: pair.a, b: pair.b })} className={cn('mt-auto border-t border-[color:var(--color-divider)] bg-[color:var(--color-panel)] py-5', GUTTER.x)}>
      <h3 className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('shared.head')}</h3>
      <p className={cn(PROSE, 'mt-1')}>{t('shared.line')}</p>
      <ul className="mt-3.5">
        {pair.files.map((path) => (
          <li key={path} className="border-t border-[color:var(--color-border-soft)] py-2.5 font-mono text-body text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
            {path}
          </li>
        ))}
      </ul>
    </section>
  );
}

const NO_ROWS: readonly BranchRow[] = [];

/**
 * Conflicts: every branch as a line on its way to the base branch, and under the map both versions of the
 * lines that clash in the chosen pair. It settles nothing and writes nowhere but the clipboard, on a press.
 * A failed read keeps the last map under it, named with its time.
 */
export function HarnessConflictsView({ repoRoot, openFolder, conflicts }: { repoRoot: string | null; openFolder: string | null; conflicts: HarnessConflicts; listSeat?: HTMLElement | null }) {
  const t = useTranslations('harnessConflicts');
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  const titleId = useId();
  const { answer, last, again } = conflicts;
  const reading = useRevealed(answer === null);
  const settled = useSettled(last);
  const [chosen, setChosen] = useArrivalMemory<string | null>(repoRoot && `${repoRoot}:harness-conflict`, null);
  const [opened, setOpened] = useState<ReadonlySet<Standing>>(new Set());
  const branches = useMemo(() => (last ? branchRows(last) : NO_ROWS), [last]);
  const hues = useHues(branches);
  const rows = useMemo(() => foldedRows(branches, opened), [branches, opened]);
  const shared = useMemo(() => {
    const shown = new Set(rows.map((row) => ('branch' in row ? row.branch : null)));
    return last ? sharedPairs(last).filter(({ a, b }) => shown.has(a) && shown.has(b)) : [];
  }, [last, rows]);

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

  const why = stateWords(answer, t);
  const map = last !== null && last.branches > 0 && branches.length > 0 ? last : null;
  const words = why ?? mapWords(last!, branches, t);
  const pairs = map?.pairs ?? [];
  /* The choice stays while its pair exists; then the first conflict takes it. */
  const clash = pairs.find(({ id }) => id === chosen) ?? pairs.find(({ quiet }) => quiet.length === 0) ?? pairs[0] ?? null;
  const common = clash || !map ? null : (shared.find(({ id }) => id === chosen) ?? shared[0] ?? null);
  const toggleRest = (standing: Standing) =>
    setOpened((open) => {
      const next = new Set(open);
      if (!next.delete(standing)) next.add(standing);
      return next;
    });

  const openWork = (worktreePath: string) => {
    if (repoRoot !== null && openFolder !== null) openWorktreeInWork({ worktreePath }, { repository: repoRoot, openFolder });
  };

  return (
    <section data-testid="harness-conflicts" data-state={answer.state} aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col">
      <HarnessPanes columns="single">
        <HarnessListPane className={SHEET} scrollKey={repoRoot && `${repoRoot}:conflicts`}>
          <header className={cn('flex flex-col gap-1.5', GUTTER.x, map ? 'pt-6' : 'my-auto items-center py-7 text-center')}>
            <h2 id={titleId} data-testid="harness-conflicts-title" className="text-title leading-title font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">
              {words.title}
            </h2>
            <p className="max-w-[56rem] text-pretty text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{words.body}</p>
            <p role="status" data-testid="harness-conflicts-status" className={cn('text-body tabular-nums text-[color:var(--color-text-tertiary)] empty:hidden', !(why && last) && 'sr-only')}>
              {again ? t('status.reading') : why && last ? t(pairsCompared(last).compared === 0 ? 'status.tried' : 'status.checked', { time: readTime(format, last.readAtMs, now) }) : null}
            </p>
            <div role="status" data-testid="harness-conflicts-settled" className="flex flex-col gap-1 empty:hidden">
              {settled.map((pair) => (
                <p key={pair.id} className={PROSE}>{t('settled', { a: pair.a.branch, b: pair.b.branch })}</p>
              ))}
            </div>
          </header>
          {map ? (
            <div data-testid="harness-conflicts-map-scroll" className={cn('-mt-1 max-h-[55%] overflow-auto pt-7', GUTTER.x, !clash && !common && 'mb-6')}>
              <MergeMap
                rows={rows}
                base={map.base}
                readAtMs={map.readAtMs}
                hues={hues}
                clashes={pairs}
                shared={shared}
                selected={clash?.id ?? common?.id ?? null}
                onSelect={setChosen}
                onToggleRest={toggleRest}
              />
            </div>
          ) : null}
          {clash ? <FacingSides key={clash.id} pair={clash} isOnly={pairs.length === 1} hues={hues} onOpenWork={openWork} /> : null}
          {common ? <SharedFiles pair={common} t={t} /> : null}
        </HarnessListPane>
      </HarnessPanes>
    </section>
  );
}
