import { useId, useMemo } from 'react';
import { useFormatter, useLocale, useNow, useTranslations } from 'use-intl';
import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useOntologyInsight } from '@/features/vault-ontology';
import type { FinishedWork } from '@/shared/contract/git';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { controlClass } from '@/shared/ui/control-class';
import { titleWithoutHead } from '../../model/change-digest';
import { listedFiles, pressed, readingOf, type WorkFiles, type WorkReading } from '../../model/last-work';
import type { LastWorkState } from '../../model/use-last-work';
import type { RecheckBoard } from '../../model/use-recheck-board';
import { LastWorkFiles } from './LastWorkFiles';
import { LastWorkPane } from './LastWorkPane';

const LINE = 'pt-6 text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]';

/** The last work that changed code: which of its files concepts on the map touch and why, which none does, and the changed lines in place. */
export function LastWorkSection({ last, board, saysCodeUnreached, older, onSeeOlder }: {
  last: LastWorkState;
  board: RecheckBoard;
  /** The list below already says that the code folder cannot be read. */
  saysCodeUnreached: boolean;
  /** How many places the list below holds; `null` until they are known. */
  older: number | null;
  onSeeOlder: () => void;
}) {
  const t = useTranslations('changeBriefing.lastWork');
  const line = (words: string) => <p role="status" data-testid="last-work-line" className={LINE}>{words}</p>;
  switch (last.kind) {
    case 'no-folder':
      return null;
    case 'reading':
      return line(t('reading'));
    case 'failed':
      return line(t('unreadable'));
    case 'no-code':
      return last.passedOver > 0 ? line(t('noCode', { count: last.passedOver })) : null;
    case 'unread':
      switch (last.why) {
        case 'no-history':
          return null;
        case 'history-cut':
          return line(t('historyCut'));
        case 'code-unreached':
          return saysCodeUnreached ? null : line(t('codeUnreached'));
        case 'unreadable':
          return line(t('unreadable'));
      }
      break;
    case 'found':
      return <FoundWork work={last.work} files={last.files} board={board} older={older} onSeeOlder={onSeeOlder} />;
  }
}

function FoundWork({ work, files, board, older, onSeeOlder }: { work: FinishedWork; files: WorkFiles; board: RecheckBoard; older: number | null; onSeeOlder: () => void }) {
  const t = useTranslations('changeBriefing.lastWork');
  const headingId = useId();
  const when = useMoment();
  const { insight } = useOntologyInsight();
  const nodes = useMemo(() => new Map((insight?.nodes ?? []).map((node) => [node.id, node])), [insight]);
  const nameOf = (id: string) => nodes.get(id)?.display ?? nodes.get(id)?.title ?? id;
  const [kept, setKept] = useArrivalMemory<WorkReading | null>(`${useVaultSessionIdentityScope()}:last-work`, null);
  const reading = readingOf(kept, work.tip, files);
  const chosen = listedFiles(files).find((file) => file.path === reading.chosen) ?? null;
  const cited = files.cited.length;
  const uncited = files.near.length + files.uncited.length;
  const listed = listedFiles(files).length;
  const total = listed + work.filesLeftOut;
  return <section aria-labelledby={headingId} data-testid="last-work" className="space-y-5 pt-6">
    <header>
      <div className="flex items-baseline justify-between gap-6">
      <p className="min-w-0 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">
        {[t('eyebrow'), when(work.committedAt), work.branch, work.commitsAhead === null ? null : t('commits', { count: work.commitsAhead })].filter(Boolean).join(' · ')} · <span className="font-mono">{work.tip.slice(0, 8)}</span>
      </p>
      {older ? <button type="button" data-testid="last-work-older" onClick={onSeeOlder} className={controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong', className: 'flex-none' })}>{t('older', { count: older })}</button> : null}
      </div>
      <h2 id={headingId} data-testid="last-work-title" className="mt-1 text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
        {titleWithoutHead(work.subject, work.message)}
      </h2>
      <p data-testid="last-work-sentence" className="mt-1.5 text-body-lg text-[color:var(--color-text-primary)] [word-break:keep-all]">
        {work.filesLeftOut > 0 || files.notLookedAt.length > 0 ? t('mostChanged', { total, listed, cited, uncited })
          : cited === 0 ? t('noneCited', { total }) : uncited === 0 ? t('allCited', { total }) : t('someCited', { total, cited, uncited })}
        {work.passedOver > 0 ? <span data-testid="last-work-passed-over" className="text-[color:var(--color-text-tertiary)]"> {t('passedOver', { count: work.passedOver })}</span> : null}
      </p>
    </header>
    <div className="grid items-start gap-6 grid-cols-[minmax(0,1fr)_18.75rem] xl:grid-cols-[minmax(0,1fr)_22.5rem]">
      <LastWorkFiles work={work} files={files} reading={reading} nameOf={nameOf}
        onPress={(path) => setKept(pressed(reading, path))} onShowAll={(group) => setKept({ ...reading, whole: [...reading.whole, group] })} />
      {chosen ? <LastWorkPane file={chosen} nameOf={nameOf} notLookedAt={files.notLookedAt.includes(chosen)} nodes={nodes} board={board} /> : null}
    </div>
  </section>;
}

/** "today 15:33", or the day and the time. */
function useMoment(): (iso: string) => string {
  const t = useTranslations('changeBriefing.lastWork');
  const format = useFormatter();
  const locale = useLocale();
  const now = useNow();
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'short' });
  return (iso) => {
    const at = new Date(iso);
    const clock = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
    return day.format(at) === day.format(now) ? t('today', { time: format.dateTime(at, clock) }) : format.dateTime(at, { month: 'short', day: 'numeric', ...clock });
  };
}
