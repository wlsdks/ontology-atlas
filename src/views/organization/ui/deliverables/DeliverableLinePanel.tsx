import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSourceName } from '@/shared/lib/organization/use-source-name';
import type { DeliverableAnswer, DeliverableCite, DeliverableLine, OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { CloseButton, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { BasisMark, SourceQuoteDialog } from '@/widgets/organization-claim';
import { DeliverableMark } from './DeliverableMark';

const DIM = 'text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]';


/** The standing claims behind one answer of a cited place, read from the folder's overview. */
export type ClaimsBehind = (cite: DeliverableCite, answer: DeliverableAnswer) => readonly OverviewClaim[];

/**
 * One source behind an answer, by file name: pressing it opens the file with the quote marked, as
 * a claim's source does in Organization. Several claims from one file are one press.
 */
function AnswerSources({ claims, rootPath }: { claims: readonly OverviewClaim[]; rootPath: string | null }) {
  const [open, setOpen] = useState<OverviewClaim | null>(null);
  const nameOf = useSourceName();
  const bySource = new Map<string, OverviewClaim>();
  for (const claim of claims) if (!bySource.has(claim.source)) bySource.set(claim.source, claim);
  if (bySource.size === 0) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
      {[...bySource.values()].map((claim) => (
        <button
          key={claim.source}
          type="button"
          data-testid="deliverable-cite-source"
          title={claim.source}
          aria-haspopup="dialog"
          onClick={() => setOpen(claim)}
          className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent' }), 'text-label', nameOf(claim.source).file && 'font-mono')}
        >
          {nameOf(claim.source).name}
        </button>
      ))}
      {open ? <SourceQuoteDialog open onClose={() => setOpen(null)} rootPath={rootPath} source={open.source} quote={open.quote} /> : null}
    </span>
  );
}

/** One cited place: the document and relation, its standing answers with their basis counted, and the way into it. */
function CitedPlace({ cite, placeLabel, claimsBehind, rootPath }: {
  cite: DeliverableCite;
  placeLabel: (cite: DeliverableCite) => string;
  claimsBehind: ClaimsBehind;
  rootPath: string | null;
}) {
  const t = useTranslations('organization');
  return (
    <li data-testid="deliverable-cite" data-place={cite.place} data-state={cite.state} className="flex min-w-0 flex-col gap-2 border-t border-[color:var(--color-divider)] pt-3 first:border-t-0 first:pt-0">
      <p className="flex min-w-0 items-start gap-2 text-body leading-body text-[color:var(--color-text-primary)]">
        <span className="flex h-[var(--leading-body)] flex-none items-center"><DeliverableMark mark={cite.state} /></span>
        <span className="min-w-0 break-words">{placeLabel(cite)}</span>
      </p>
      {cite.answers.length > 0 ? (
        <ul className="flex min-w-0 flex-col gap-1.5 pl-6">
          {cite.answers.map((answer, index) => (
            <li key={`${answer.to ?? answer.answer}\u0000${index}`} data-testid="deliverable-cite-answer" className="flex min-w-0 flex-col gap-0.5">
              <span className="break-words text-body leading-body text-[color:var(--color-text-secondary)]">{answer.answer}</span>
              <span className={cn(DIM, 'flex flex-wrap items-center gap-x-2.5 gap-y-0.5')}>
                {answer.written > 0 ? <span className="flex items-center gap-1"><BasisMark basis="written" size={12} />{answer.written}</span> : null}
                {answer.said > 0 ? <span className="flex items-center gap-1"><BasisMark basis="said" size={12} />{answer.said}</span> : null}
                {answer.seen > 0 ? <span className="flex items-center gap-1"><BasisMark basis="seen" size={12} />{answer.seen}</span> : null}
                <span>{answer.latest}</span>
              </span>
              <AnswerSources claims={claimsBehind(cite, answer)} rootPath={rootPath} />
            </li>
          ))}
        </ul>
      ) : null}
      {cite.state === 'unsettled' ? (
        <p data-testid="deliverable-cite-unsettled" className="pl-6 text-label leading-label text-[color:var(--color-organization-tension)]">{t('deliverables.ruleInOrganization')}</p>
      ) : null}
      {cite.state !== 'gone' ? (
        <Link
          to="/$locale/organization/"
          search={{ view: 'list', document: cite.slug, says: cite.says }}
          data-testid="deliverable-cite-open"
          className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent' }), 'ml-6 self-start')}
        >
          {t('deliverables.openInOrganization')}
        </Link>
      ) : null}
    </li>
  );
}

/** What the pressed line rests on, beside the document: each place it cites, as the folder answers it now. */
export function DeliverableLinePanel({ line, placeLabel, claimsBehind = () => [], rootPath = null, onClose }: {
  line: DeliverableLine;
  placeLabel: (cite: DeliverableCite) => string;
  claimsBehind?: ClaimsBehind;
  rootPath?: string | null;
  onClose: () => void;
}) {
  const t = useTranslations('organization');
  return (
    <aside data-testid="deliverable-line-panel" aria-label={t('deliverables.restsOn')} className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <h3 className="pt-1 text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-tertiary)]">{t('deliverables.restsOn')}</h3>
        <CloseButton label={t('sourceQuote.close')} onClick={onClose} data-testid="deliverable-line-panel-close" className="-mr-1 -mt-1 flex-none" />
      </div>
      {line.cites.length > 0 ? (
        <ul className="flex min-w-0 flex-col gap-3">
          {line.cites.map((cite) => <CitedPlace key={cite.place} cite={cite} placeLabel={placeLabel} claimsBehind={claimsBehind} rootPath={rootPath} />)}
        </ul>
      ) : (
        <p data-testid="deliverable-line-no-cite" className="text-body leading-body text-[color:var(--color-text-tertiary)]">
          {line.mark === 'unsupported' ? t('deliverables.noCiteStates') : t('deliverables.noCiteProposes')}
        </p>
      )}
    </aside>
  );
}
