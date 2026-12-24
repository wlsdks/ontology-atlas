import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import type { FinishedWork } from '@/shared/contract/git';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { Button, RowButton } from '@/shared/ui';
import type { RecheckRow } from '../../model/recheck';
import { changeOf } from '../../model/recheck-triage';
import { useEvidenceChanges } from '../../model/use-evidence-changes';
import { WorkFileRow } from '../last-work/LastWorkFiles';
import { shortDate, useKindLabel } from './recheck-copy';

/** Commits read in one ask. */
const COMMITS_A_TIME = 3;
const LINE = 'px-3 py-2.5 text-label text-[color:var(--color-text-secondary)]';

/** The changed lines behind the chosen row, newest commit first: what the person reads to answer whether its document still holds. */
export function EvidenceChanges({ row, commits }: { row: RecheckRow; commits: readonly string[] }) {
  const t = useTranslations('changeBriefing.recheck');
  const [asked, setAsked] = useState(1);
  const drawn = commits.slice(0, asked * COMMITS_A_TIME);
  const left = commits.length - drawn.length;
  const batches = Array.from({ length: Math.ceil(drawn.length / COMMITS_A_TIME) }, (_, at) => drawn.slice(at * COMMITS_A_TIME, (at + 1) * COMMITS_A_TIME));
  return <div data-testid="recheck-evidence" className="divide-y divide-[color:var(--color-border-soft)] overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]">
    {batches.map((batch, at) => <CommitBatch key={batch[0]} row={row} commits={batch} isFirst={at === 0} />)}
    {left > 0 ? <RowButton size="sm" hoverInk="strong" hoverSurface="lift" className="min-h-9 px-3 text-label" onClick={() => setAsked(asked + 1)}>{t('moreCommits', { count: left })}</RowButton> : null}
  </div>;
}

function CommitBatch({ row, commits, isFirst }: { row: RecheckRow; commits: readonly string[]; isFirst: boolean }) {
  const t = useTranslations('changeBriefing.recheck');
  const page = useTranslations('changeBriefing');
  const read = useEvidenceChanges(row, commits);
  const [kept, setKept] = useArrivalMemory<readonly string[] | null>(`recheck-evidence:${row.docSlug}:${commits.join(' ')}`, null);
  if (read.kind === 'reading') return <p role="status" className={LINE}>{page('patchLoading')}</p>;
  if (read.kind === 'unread') return <div role="status" className={`${LINE} flex items-center justify-between gap-4`}>
    <p>{t('evidenceUnread')}</p>
    {read.why === 'history-cut' ? null : <Button variant="outline" size="sm" onClick={lookAtGitAgain}>{page('patchRetry')}</Button>}
  </div>;
  if (read.changes.length === 0) return <p className={LINE}>{t('evidenceUntouched')}</p>;
  const first = read.changes[0]!;
  const open = kept ?? (isFirst ? [`${first.tip}:${first.files[0]!.path}`] : []);
  const press = (id: string) => setKept(open.includes(id) ? open.filter((other) => other !== id) : [...open, id]);
  return read.changes.map((work) => <section key={work.tip} data-testid="recheck-evidence-commit">
    <CommitLine work={work} />
    <ul className="border-t border-[color:var(--color-border-soft)]">
      {work.files.map((file) => {
        const id = `${work.tip}:${file.path}`;
        return <WorkFileRow key={id} work={work} file={{ ...file, concepts: [], hint: null }} nameOf={String} isOpen={open.includes(id)} onPress={() => press(id)} />;
      })}
    </ul>
  </section>);
}

function CommitLine({ work }: { work: FinishedWork }) {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const kind = useKindLabel();
  const { title, type } = changeOf(work);
  return <h4 className="px-3 py-2 text-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
    {title} <span className="text-[color:var(--color-text-tertiary)]">· <span className="font-mono">{work.tip.slice(0, 8)}</span> · {t('causeMeta', { kind: kind(type), date: shortDate(locale, new Date(work.committedAt)) })}</span>
  </h4>;
}
