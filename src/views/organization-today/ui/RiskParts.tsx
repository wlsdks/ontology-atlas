import { CalendarClock, Copy, MessageCircleQuestion } from 'lucide-react';
import type { Ref } from 'react';

import { cn } from '@/shared/lib/cn';
import type { OrganizationRisk, OrganizationToday } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { ROW, RowItem, RowList } from '@/shared/ui/controls/row-list';
import { NotKnownMark, StepMark } from '@/widgets/organization-claim';

import { partiesOf, riskApart, riskMarkStep } from '../model/today-layout';
import { RiskNumber, TWO_LINES } from './today-parts';
import type { TodayWords } from './today-words';

/** The words "copy what to ask" puts on the clipboard: what it is about, why it matters, what it rests on, and whom to ask. */
export function askText(risk: OrganizationRisk, words: TodayWords): string {
  const reasons = risk.reasons.map((reason) => {
    const said = words.reasonAnswer(reason);
    const step = reason.step ? ` (${words.t(`steps.${reason.step}`)})` : '';
    return `- ${words.says(reason.says)}: ${said}${step}`;
  });
  const why = words.why(risk);
  return [
    `${risk.about[0]?.title ?? ''} · ${words.kind(risk)}`,
    ...(why ? [why] : []),
    ...reasons,
    words.t('today.risks.askTo', { seats: risk.ask.map((seat) => seat.title).join(', ') }),
  ].join('\n');
}

/** How late or how soon, in the past-due hue only when it is past due. */
export function LateWords({ risk, words }: { risk: OrganizationRisk; words: TodayWords }) {
  if (risk.daysLate !== null) {
    return (
      <span data-testid="today-risk-late" className="inline-flex items-center gap-1 tabular-nums text-[color:var(--color-organization-past-due)]">
        <span aria-hidden className="size-2 rounded-micro border-[1.5px] border-current" />
        {words.t('today.risks.late', { days: risk.daysLate })}
      </span>
    );
  }
  if (risk.daysUntil !== null) return <span className="tabular-nums text-[color:var(--color-text-secondary)]">{words.t('today.risks.soon', { days: risk.daysUntil })}</span>;
  return null;
}

/** For a promise, the one line of who and when under its sentence: whose it is, its parties and its day; empty otherwise. */
export function leadLine(risk: OrganizationRisk, today: OrganizationToday, words: TodayWords): string {
  const promise = today.promises.find((entry) => entry.commitment.slug === risk.about[0]?.slug);
  if (promise) {
    const parts = [
      promise.mine ? words.t(`today.promises.${promise.mine}`) : null,
      words.parties(partiesOf(promise.from, today.seat), partiesOf(promise.to, today.seat)),
      promise.due ? words.t('today.risks.due', { date: words.day(promise.due) }) : null,
    ];
    return parts.filter(Boolean).join(' · ');
  }
  return '';
}

/**
 * The first risk, large: its kind and how late, its title, the sentence of why it matters and whom to
 * ask, for a promise one line of who and when, its reasons with their step marks, and two actions: what it rests on (opened in place) and, when there are seats to
 * ask, copying what to ask them; for an open promise, at the far end, recording how it ended.
 */
export function RiskLead({ risk, today, words, onOpen, onCopy, onRecord, openRef }: {
  risk: OrganizationRisk;
  today: OrganizationToday;
  words: TodayWords;
  onOpen: () => void;
  onCopy: () => void;
  /** Asks how the promise ended; `null` when the risk is not about an open promise. */
  onRecord: (() => void) | null;
  openRef: Ref<HTMLButtonElement>;
}) {
  const line = leadLine(risk, today, words);
  const sentence = words.whyAndNext(risk, true);
  return (
    <article
      data-testid="today-risk-lead"
      data-kind={risk.kind}
      aria-labelledby="today-risk-lead-title"
      className="flex min-w-0 flex-col gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-5 py-4"
    >
      <p className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
        <RiskNumber value={1} />
        <span>{words.kind(risk)}</span>
        <LateWords risk={risk} words={words} />
      </p>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id="today-risk-lead-title" className="break-words text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">
          {risk.about[0]?.title}
        </h3>
        {sentence ? <p data-testid="today-risk-why" className="break-words text-body leading-body text-[color:var(--color-text-secondary)]">{sentence}</p> : null}
        {line ? <p className="break-words text-label leading-label text-[color:var(--color-text-tertiary)]">{line}</p> : null}
      </div>
      {risk.reasons.length > 0 ? (
        <ul aria-label={words.t('today.risks.restsOn')} className="flex min-w-0 flex-wrap gap-x-5 gap-y-1.5">
          {risk.reasons.map((reason, index) => (
            <li key={`${reason.slug}\u0000${reason.says}\u0000${index}`} className="flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
              {reason.step ? <StepMark step={reason.step} /> : <NotKnownMark />}
              <span className="min-w-0 break-words">
                {words.says(reason.says)}
                {': '}
                <span className="text-[color:var(--color-text-secondary)]">
                  {words.reasonAnswer(reason)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button ref={openRef} size="sm" data-testid="today-risk-row" data-index={0} aria-haspopup="true" onClick={onOpen}>
          {words.t('today.risks.restsOn')}
        </Button>
        {risk.ask.length > 0 ? (
          <Button size="sm" variant="outline" data-testid="today-risk-copy" onClick={onCopy} className="gap-1.5">
            <Copy size={ICON_SIZE.sm} aria-hidden />
            {words.t('today.risks.copyAsk')}
          </Button>
        ) : null}
        {onRecord ? (
          <Button size="sm" variant="outline" data-testid="today-risk-record" aria-haspopup="dialog" onClick={onRecord} className="ml-auto">
            {words.t('promise.record')}
          </Button>
        ) : null}
      </div>
    </article>
  );
}

/** How many seats a row names before it counts the rest; the open risk names them all. */
const SEATS_NAMED = 2;

/**
 * Whom to ask, with the mark of the kind of next move, or that the move is the person's own: a clock for a promise, a question for a seat.
 * Two seats by name and the rest as a count, so the cell never cuts a name; every seat is in its title.
 */
function AskCell({ risk, words }: { risk: OrganizationRisk; words: TodayWords }) {
  // Only the person can move it: the cell says so rather than standing empty.
  if (risk.ask.length === 0) return risk.mine ? <span className="text-label leading-label text-[color:var(--color-text-secondary)]">{words.next(risk)}</span> : <span />;
  const Icon = risk.kind === 'blocked' ? CalendarClock : MessageCircleQuestion;
  const named = risk.ask.slice(0, SEATS_NAMED).map((seat) => seat.title).join(', ');
  const rest = risk.ask.length - SEATS_NAMED;
  return (
    <span title={risk.ask.map((seat) => seat.title).join(', ')} className="flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
      <Icon size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
      <span className={TWO_LINES}>{rest > 0 ? words.t('today.risks.askMore', { seats: named, count: rest }) : named}</span>
    </span>
  );
}

/**
 * The risks after the first, one row each: number, the step mark, its kind over the one sentence of
 * why it matters (whole, so the row grows with it), and whom to ask. A row opens the risk in place.
 */
export function RiskRows({ risks, offset, words, onOpen }: {
  risks: readonly OrganizationRisk[];
  /** The number of the first row, less one: the first risk stands above them on an ordinary day. */
  offset: number;
  words: TodayWords;
  onOpen: (index: number) => void;
}) {
  return (
    <RowList label={words.t('today.risks.listLabel')} testId="today-risk-rows">
      {risks.map((risk, at) => {
        const index = at + offset;
        const step = riskMarkStep(risk);
        const why = words.why(risk);
        return (
          <RowItem key={`${risk.kind}\u0000${risk.about.map((about) => about.slug).join('|')}`}>
            <button
              type="button"
              data-row
              data-testid="today-risk-row"
              data-index={index}
              data-kind={risk.kind}
              onClick={() => onOpen(index)}
              className={cn(ROW, 'min-h-14 grid-cols-[1rem_0.75rem_minmax(0,1fr)_minmax(0,9rem)] items-start py-2.5 [&>*:nth-child(-n+2)]:mt-1')}
            >
              <RiskNumber value={index + 1} />
              {step ? <StepMark step={step} /> : <NotKnownMark />}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={cn('text-label leading-label', risk.daysLate !== null ? 'text-[color:var(--color-organization-past-due)]' : 'text-[color:var(--color-text-tertiary)]')}>{words.kind(risk)}</span>
                <span data-testid="today-risk-why" className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-primary)]">{why || risk.about[0]?.title}</span>
              </span>
              <AskCell risk={risk} words={words} />
            </button>
          </RowItem>
        );
      })}
    </RowList>
  );
}

/** Every risk as a short row beside an open one: the list stays at the left while its detail is read. */
export function RiskCompactList({ risks, open, words, onOpen }: {
  risks: readonly OrganizationRisk[];
  open: number;
  words: TodayWords;
  onOpen: (index: number) => void;
}) {
  return (
    <RowList label={words.t('today.risks.listLabel')} testId="today-risk-list">
      {risks.map((risk, index) => {
        const step = riskMarkStep(risk);
        const apart = riskApart(risk, risks, words.says, words.all);
        return (
          <RowItem key={`${risk.kind}\u0000${risk.about.map((about) => about.slug).join('|')}`}>
            <button
              type="button"
              data-row
              data-testid="today-risk-row"
              data-index={index}
              aria-current={index === open ? 'true' : undefined}
              onClick={() => onOpen(index)}
              className={cn(ROW, 'h-12 grid-cols-[1rem_0.75rem_minmax(0,1fr)]', index === open && 'bg-[color:var(--color-overlay-2)] hover:bg-[color:var(--color-overlay-2)]')}
            >
              <RiskNumber value={index + 1} />
              {step ? <StepMark step={step} /> : <NotKnownMark />}
              <span className={cn(TWO_LINES, 'text-body leading-body')}>
                <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{risk.about[0]?.title}</span>
                {risk.daysLate !== null
                  ? <span className="ml-2 text-label tabular-nums text-[color:var(--color-organization-past-due)]">{words.t('today.risks.late', { days: risk.daysLate })}</span>
                  : <span className="ml-2 text-label text-[color:var(--color-text-tertiary)]">{words.kind(risk)}</span>}
                {apart ? <span className="text-label text-[color:var(--color-text-secondary)]">, {apart}</span> : null}
              </span>
            </button>
          </RowItem>
        );
      })}
    </RowList>
  );
}
