import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDayWords } from '@/shared/lib/organization/use-day-words';
import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { holderOf, ownSummary, standingAnswers } from '@/widgets/organization-claim';

import type { ListRow } from '../model/organization-lists';
import { missingLine } from '../model/what-to-ask';
import { todayStamp } from '../model/use-organization-overview';
import { problemReasonKey } from '@/shared/lib/organization/problem-reason';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';

const DAY_MS = 86_400_000;

/** Whole days from `due` to today, both `YYYY-MM-DD` in the person's calendar. */
function daysSince(due: string, today = todayStamp()): number {
  const from = Date.parse(`${due}T00:00:00Z`);
  const to = Date.parse(`${today}T00:00:00Z`);
  return Number.isNaN(from) || Number.isNaN(to) ? 0 : Math.max(0, Math.round((to - from) / DAY_MS));
}

const DIM = 'text-label text-[color:var(--color-text-tertiary)]';

function DocumentLine({ document, fallback }: { document: OverviewDocument | undefined; fallback: string }) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${DIM}`}>
      {document ? <OrganizationTypeGlyph type={document.type} /> : null}
      <span className="min-w-0 truncate">{document?.title || fallback}</span>
    </span>
  );
}

/** The document a record was set aside in and which of its statements it is; a file that is no document keeps its path. */
function ProblemPlace({ where, document }: { where: string; document: OverviewDocument | undefined }) {
  const t = useTranslations('organization');
  if (!document?.title) return <span className={`break-all font-mono ${DIM}`}>{where}</span>;
  const claim = / claim (\d+)$/.exec(where)?.[1];
  return <span title={where} className={`break-words ${DIM}`}>{claim ? t('setAsideClaim', { title: document.title, n: claim }) : document.title}</span>;
}

/** One list row in words: what the selection is about, short; the detail beside it has the rest. */
export function OrganizationRow({
  row,
  documents,
  titleOf,
  relationLabel,
  holderUnread,
}: {
  row: ListRow;
  /** Documents whose holder's file could not be read. */
  holderUnread: ReadonlySet<string>;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
  relationLabel: (says: string) => string;
}) {
  const t = useTranslations('organization');
  const dayWords = useDayWords();
  const answerText = (value: string) => (documents.has(value) ? titleOf(value) : dayWords(value));
  switch (row.kind) {
    case 'differ': {
      const answers = standingAnswers(documents.get(row.slug), row.says);
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={DIM}>{relationLabel(row.says)}</span>
          <span className="flex min-w-0 items-baseline gap-2">
            {answers.map((answer, index) => (
              <span key={`${answer.to ?? answer.answer}\u0000${index}`} className="flex min-w-0 items-baseline gap-2">
                {index > 0 ? <span aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]">≠</span> : null}
                <span className="min-w-0 truncate">{dayWords(answer.answer)}</span>
              </span>
            ))}
          </span>
        </span>
      );
    }
    case 'paper':
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={DIM}>{relationLabel(row.says)}</span>
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate text-[color:var(--color-text-tertiary)] line-through">{answerText(row.paper)}</span>
            <span className="min-w-0 truncate">{row.now.map(answerText).join(', ')}</span>
          </span>
        </span>
      );
    case 'secondhand':
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="min-w-0 truncate">{titleOf(row.slug)}</span>
          <span className={cn(DIM, 'line-clamp-2 break-words')}>
            {t('stance', { speaker: row.saidBy.map(titleOf).join(', '), subject: titleOf(row.about), says: row.says })}
          </span>
        </span>
      );
    case 'question':
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="line-clamp-2 break-words">{row.text}</span>
          <DocumentLine document={documents.get(row.slug)} fallback={row.slug} />
        </span>
      );
    case 'missing':
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="line-clamp-2 break-words">
            {missingLine(documents.get(row.slug), row, holderUnread.has(row.slug), {
              relationLabel,
              nobodySaid: (says) => t('nobodySaidOf', { says, relation: relationLabel(says) }),
              holderUnread: t('unread.holder'),
              ruledOut: (date) => t('ruledOut', { date: dayWords(date) }),
              namesGone: (_says, values) => t('paperNamesGone', { title: values.map(answerText).join(', ') }),
            })}
          </span>
          <DocumentLine document={documents.get(row.slug)} fallback={row.slug} />
        </span>
      );
    case 'pastDue': {
      const promisedBy = standingAnswers(documents.get(row.slug), 'promised_by').map((answer) => answer.answer).join(', ');
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="min-w-0 truncate">{titleOf(row.slug)}</span>
          <span className={`flex min-w-0 flex-wrap gap-x-2 ${DIM}`}>
            <span className="tabular-nums">{t('due', { date: dayWords(row.due) })}</span>
            <span className="tabular-nums text-[color:var(--color-organization-past-due)]">{t('daysLate', { count: daysSince(row.due) })}</span>
            {promisedBy ? <span className="min-w-0 truncate">{promisedBy}</span> : null}
          </span>
        </span>
      );
    }
    case 'document': {
      const document = documents.get(row.slug);
      const summary = document ? ownSummary(document) : null;
      const holder = document?.type === 'role' ? holderOf(documents, row.slug) : '';
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="min-w-0 truncate">{document?.title || row.slug}{holder ? <span className="text-[color:var(--color-text-tertiary)]"> · {holder}</span> : null}</span>
          {summary ? <span className={`line-clamp-1 break-words ${DIM}`}>{summary}</span> : null}
        </span>
      );
    }
    case 'problem':
      return (
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="break-words">{t(problemReasonKey(row.problem.code), { key: row.problem.code.split(':')[1] ?? '' })}</span>
          <ProblemPlace where={row.problem.where} document={row.slug ? documents.get(row.slug) : undefined} />
        </span>
      );
    default:
      return null;
  }
}
