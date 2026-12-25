import { Copy } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { cn } from '@/shared/lib/cn';
import type {
  OrganizationRisk,
  OrganizationToday,
  OverviewAnswer,
  OverviewDocument,
  RiskReason,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, buttonVariants, CloseButton } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { ClaimLine, NotKnownMark, StepMark } from '@/widgets/organization-claim';

import { LateWords, leadLine } from './RiskParts';
import { RiskNumber } from './today-parts';
import type { TodayWords } from './today-words';

/** The overview's answer a reason names: by the target's slug for a link, by the literal otherwise. */
function answerOf(documents: ReadonlyMap<string, OverviewDocument> | null, reason: RiskReason): OverviewAnswer | null {
  if (!documents || reason.answer === null) return null;
  const relation = documents.get(reason.slug)?.relations.find((entry) => entry.says === reason.says);
  const named = reason.to ?? reason.answer;
  return relation?.answers.find((answer) => answer.standing && (answer.to ?? answer.answer) === named) ?? null;
}

/** The reasons of a risk by the document they sit on, in the order they come. */
function byDocument(reasons: readonly RiskReason[]): Array<{ slug: string; reasons: RiskReason[] }> {
  const groups: Array<{ slug: string; reasons: RiskReason[] }> = [];
  for (const reason of reasons) {
    const last = groups.at(-1);
    if (last && last.slug === reason.slug) last.reasons.push(reason);
    else groups.push({ slug: reason.slug, reasons: [reason] });
  }
  return groups;
}

/**
 * One risk opened in place, at the right of the list: its kind, how late, its title, the sentence of why
 * it matters and whom to ask;
 * Open in Organization on the document it is about; then each reason as an answer with its step,
 * and under it the claims and quotes it stands on, drawn by Organization's own claim line. The
 * heading takes the focus when it opens; Escape and Close hand the focus back to the row.
 */
export function RiskDetail({ risk, today, index, documents, words, onClose, onCopy, onRecord }: {
  risk: OrganizationRisk;
  today: OrganizationToday;
  index: number;
  /** The folder's documents with their claims; `null` while they are read. */
  documents: ReadonlyMap<string, OverviewDocument> | null;
  words: TodayWords;
  onClose: () => void;
  onCopy: () => void;
  /** Asks how the promise ended; `null` when the risk is not about an open promise. */
  onRecord: (() => void) | null;
}) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: false });
  }, [index]);
  const subject = risk.about[0];
  const titleOf = (slug: string) => documents?.get(slug)?.title || risk.about.find((about) => about.slug === slug)?.title || slug;
  const sentence = words.whyAndNext(risk, true);
  const line = leadLine(risk, today, words);
  return (
    <section
      data-testid="today-risk-detail"
      data-index={index}
      aria-labelledby="today-risk-detail-title"
      className="flex min-w-0 flex-col gap-5 self-start rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-6 py-5"
    >
      <header className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <RiskNumber value={index + 1} />
            <span>{words.kind(risk)}</span>
            <LateWords risk={risk} words={words} />
          </p>
          <CloseButton label={words.t('today.risks.close')} onClick={onClose} data-testid="today-risk-close" />
        </div>
        <h2
          ref={headingRef}
          id="today-risk-detail-title"
          tabIndex={-1}
          className="break-words text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] outline-none"
        >
          {subject?.title}
        </h2>
        {sentence ? <p data-testid="today-risk-why" className="break-words text-body leading-body text-[color:var(--color-text-secondary)]">{sentence}</p> : null}
        {line ? <p className="break-words text-label leading-label text-[color:var(--color-text-tertiary)]">{line}</p> : null}
        {risk.ask.length === 0 && !risk.mine ? (
          <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{words.t('today.risks.nobodyToAsk')}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {subject ? (
            <Link
              to="/$locale/organization/"
              search={{ document: subject.slug, says: risk.reasons.find((reason) => reason.slug === subject.slug)?.says }}
              data-testid="today-risk-open-organization"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {words.t('today.risks.openInOrganization')}
            </Link>
          ) : null}
          {risk.ask.length > 0 ? (
            <Button size="sm" variant="outline" data-testid="today-risk-detail-copy" onClick={onCopy} className="gap-1.5">
              <Copy size={ICON_SIZE.sm} aria-hidden />
              {words.t('today.risks.copyAsk')}
            </Button>
          ) : null}
          {onRecord ? (
            <Button size="sm" variant="outline" data-testid="today-risk-detail-record" aria-haspopup="dialog" onClick={onRecord} className="ml-auto">
              {words.t('promise.record')}
            </Button>
          ) : null}
        </div>
      </header>
      {byDocument(risk.reasons).map((group) => (
        <div key={group.slug} data-testid="today-risk-reasons" className="flex min-w-0 flex-col gap-3 border-t border-[color:var(--color-divider)] pt-4">
          {/* The panel's own heading already names what the risk is about. */}
          {group.slug === subject?.slug ? null : <h3 className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{titleOf(group.slug)}</h3>}
          {group.reasons.map((reason, at) => {
            const answer = answerOf(documents, reason);
            return (
              <div key={`${reason.says}\u0000${reason.to ?? reason.answer ?? ''}\u0000${at}`} data-testid="today-risk-reason" data-step={reason.step ?? undefined} className="flex min-w-0 flex-col gap-2">
                <p className="grid min-w-0 grid-cols-[0.75rem_minmax(0,9rem)_minmax(0,1fr)] items-baseline gap-x-3 text-body leading-body">
                  <span className="self-center">{reason.step ? <StepMark step={reason.step} /> : <NotKnownMark />}</span>
                  <span className="break-words text-[color:var(--color-text-tertiary)]">{words.says(reason.says)}</span>
                  <span className={cn('break-words', reason.answer === null ? 'text-[color:var(--color-text-tertiary)]' : 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}>
                    {words.reasonAnswer(reason)}
                  </span>
                </p>
                {answer && answer.claims.length > 0 && documents ? (
                  <ul className="ml-6 flex min-w-0 flex-col gap-2.5 border-l border-[color:var(--color-divider)] pl-4">
                    {answer.claims.map((claim, claimAt) => (
                      <ClaimLine key={claimAt} claim={claim} documents={documents} titleOf={titleOf} />
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
