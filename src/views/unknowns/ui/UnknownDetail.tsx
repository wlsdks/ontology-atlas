import { useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { Button, controlClass, OntologyMapKindGlyph, Textarea } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import type { AnswerSubject } from '../lib/answer-request';
import { domainTitle, labelOf, type ConceptLabel } from '../model/concept-labels';
import { figureOf } from '../model/unknown-figures';

const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;
/** A concept's other lines shown beside the selected one; the rest stay in the list. */
const SIBLINGS_SHOWN = 12;

/** Where a Not read yet line stands for the next check. */
export type UnreadPlace =
  | { kind: 'batch' }
  | { kind: 'later'; ahead: number }
  | { kind: 'setAside' }
  | { kind: 'reserved' };

/**
 * The selected unknown in full: the line, what happens to it next and the one field that moves
 * it on, then its concept, the files it names and the concept's other lines. A reserved document's
 * question has no field: no writer may change it.
 */
export function UnknownDetail({
  row,
  reserved,
  labels,
  siblings,
  unreadPlace,
  answer,
  onAnswerChange,
  answerBlockedReason,
  onAnswer,
  onSelectSibling,
}: {
  row: RecordedUnknown;
  /** The row's document carries `review_state: human_decides`. */
  reserved: boolean;
  labels: ReadonlyMap<string, ConceptLabel>;
  /** The concept's other rows, every state. */
  siblings: readonly RecordedUnknown[];
  /** For a Not read yet row, where it stands for the next check. */
  unreadPlace: UnreadPlace | null;
  /** The text typed for this row, kept by the page until its turn has started. */
  answer: string;
  onAnswerChange: (answer: string) => void;
  /** Why an answer cannot start now, or `null` when it can. */
  answerBlockedReason: string | null;
  onAnswer: (answer: string, subject: AnswerSubject) => void;
  onSelectSibling: (row: RecordedUnknown) => void;
}) {
  const t = useTranslations('unknowns');
  const tKinds = useTranslations('kinds');
  const tMap = useTranslations('branchReview.map');
  const tDetail = useTranslations('fullDetail.handoff');
  const concept = labelOf(labels, row.slug);
  const raised = row.state === 'raised';
  const reservedQuestion = reserved && row.state === 'question';
  const linkClass = cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'atlas-touch-floor');
  const nextSentence = unreadPlace === null
    ? null
    : unreadPlace.kind === 'batch'
      ? t('nextUnreadBatch')
      : unreadPlace.kind === 'later'
        ? t('nextUnreadLater', { count: unreadPlace.ahead })
        : unreadPlace.kind === 'setAside'
          ? t('nextUnreadSetAside')
          : t('nextReserved');
  const shownSiblings = siblings.slice(0, SIBLINGS_SHOWN);
  const heading = 'text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';

  return (
    <section
      aria-live="polite"
      data-testid="unknowns-detail"
      data-unknown-state={row.state}
      className="@container/detail grid min-w-0 gap-x-8 gap-y-6 @[52rem]/detail:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)]"
    >
      <div className="flex min-w-0 flex-col gap-4">
        {raised || reservedQuestion ? (
          <p data-testid="unknowns-detail-reserved" className="text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{t('raised')}</p>
        ) : null}
        {row.statement.trim() ? (
          <p
            data-testid="unknowns-detail-statement"
            className={cn(
              'max-w-[var(--measure-prose)] whitespace-pre-wrap break-words',
              raised ? 'text-body leading-body text-[color:var(--color-text-secondary)]' : 'text-body-lg leading-body-lg text-[color:var(--color-text-primary)]',
            )}
          >
            {row.statement}
          </p>
        ) : null}
        {nextSentence ? (
          <p data-testid="unknowns-detail-next" className="max-w-[var(--measure-prose)] text-body leading-body text-[color:var(--color-text-secondary)]">{nextSentence}</p>
        ) : null}
        {row.state === 'needsRun' && !reserved ? (
          <AnswerField
            subject="run"
            label={t('resultLabel')}
            hint={t('needsRunHow')}
            action={t('resultAction')}
            answer={answer}
            onAnswerChange={onAnswerChange}
            blockedReason={answerBlockedReason}
            onAnswer={onAnswer}
          />
        ) : null}
        {row.state === 'question' && !reserved ? (
          <AnswerField
            subject="question"
            label={t('answerLabel')}
            hint={t('answerWhere', { concept: concept.title })}
            action={t('answerAction')}
            answer={answer}
            onAnswerChange={onAnswerChange}
            blockedReason={answerBlockedReason}
            onAnswer={onAnswer}
          />
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-5 @[52rem]/detail:border-l @[52rem]/detail:border-[color:var(--color-overlay-2)] @[52rem]/detail:pl-8">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex min-w-0 items-center gap-2 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {concept.kind ? <OntologyMapKindGlyph kind={concept.kind} size={14} className="flex-none" /> : null}
            <span className="min-w-0 break-words">{concept.title}</span>
          </p>
          <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">
            {[
              concept.kind ? tKinds(concept.kind === 'domain' || concept.kind === 'capability' || concept.kind === 'element' ? concept.kind : 'unknown') : null,
              concept.domain ? domainTitle(labels, concept.domain) : null,
            ].filter(Boolean).join(' · ')}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            {raised ? null : (
              <Link {...topologyReturnAddress(row.slug)} data-testid="unknowns-show-on-map" className={linkClass}>{tMap('show')}</Link>
            )}
            <Link {...docsVaultAddress({ slug: row.slug })} data-testid="unknowns-open-document" className={linkClass}>{tDetail('openDocument')}</Link>
          </div>
        </div>
        {row.paths.length > 0 && !raised ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className={heading}>{t('pathsHeading')}</p>
            <ul data-testid="unknowns-detail-paths" className="flex min-w-0 flex-col gap-1">
              {row.paths.map((path) => (
                <li key={path} className="break-all font-mono text-label leading-label text-[color:var(--color-text-secondary)]">{path}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {shownSiblings.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className={heading}>{t('siblingsHeading')}</p>
            <ul data-testid="unknowns-detail-siblings" className="-mx-2 flex min-w-0 flex-col">
              {shownSiblings.map((sibling) => (
                <li key={`${sibling.line ?? 'raised'}`} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectSibling(sibling)}
                    className="flex w-full min-w-0 flex-col items-start gap-0.5 rounded-chip px-2 py-1.5 text-left hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
                  >
                    {figureOf(sibling.state) === figureOf(row.state) ? null : (
                      <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t(FIGURE_LABEL[figureOf(sibling.state)])}</span>
                    )}
                    <span className="line-clamp-2 break-words text-body leading-body text-[color:var(--color-text-secondary)]">{sibling.statement.trim() || t('raised')}</span>
                  </button>
                </li>
              ))}
            </ul>
            {siblings.length > shownSiblings.length ? (
              <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('siblingsMore', { count: siblings.length - shownSiblings.length })}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function AnswerField({ subject, label, hint, action, answer, onAnswerChange, blockedReason, onAnswer }: {
  subject: AnswerSubject;
  label: string;
  hint: string;
  action: string;
  answer: string;
  onAnswerChange: (answer: string) => void;
  blockedReason: string | null;
  onAnswer: (answer: string, subject: AnswerSubject) => void;
}) {
  const ready = answer.trim() !== '' && blockedReason === null;
  const submit = () => {
    if (ready) onAnswer(answer, subject);
  };
  return (
    <form
      data-testid="unknowns-answer-form"
      // Held at the column's foot while the line above is long, so the action stays in view.
      className="sticky bottom-0 z-10 flex min-w-0 max-w-[var(--measure-prose)] flex-col gap-3 rounded-panel border border-[color:var(--color-overlay-2)] bg-[color:var(--color-panel)] p-[var(--card-pad)]"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Textarea
        label={label}
        hint={hint}
        data-testid="unknowns-answer"
        value={answer}
        rows={3}
        autoGrow
        maxRows={12}
        onChange={(event) => onAnswerChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
          event.preventDefault();
          submit();
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          size="sm"
          data-testid="unknowns-record-answer"
          disabled={!ready}
          aria-describedby={blockedReason ? 'unknowns-answer-blocked' : undefined}
          className="atlas-touch-floor"
        >
          {action}
        </Button>
        {blockedReason ? (
          <p id="unknowns-answer-blocked" className="text-label leading-label text-[color:var(--color-text-tertiary)]">{blockedReason}</p>
        ) : null}
      </div>
    </form>
  );
}
