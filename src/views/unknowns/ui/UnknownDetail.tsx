import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { Button, controlClass, OntologyMapKindGlyph } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';

import { answerDiff } from '../lib/answer-diff';
import type { AnswerSubject } from '../lib/answer-request';
import { labelOf, type ConceptLabel } from '../model/concept-labels';
import { figureOf, unknownKey } from '../model/unknown-figures';
import { FigureMark } from './state-marks';

const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;
/** A concept's other lines shown beside the selected one; the rest stay in the list. */
const SIBLINGS_SHOWN = 3;

/** Where a Not read yet line stands for the next turn. */
export type UnreadPlace =
  | { kind: 'batch'; batch: readonly RecordedUnknown[] }
  | { kind: 'later'; rank: number }
  | { kind: 'setAside' }
  | { kind: 'reserved' };

const PLACE_SENTENCE = { later: 'queueOutside', setAside: 'queueSetAside', reserved: 'reservedDocument' } as const;

const quiet = 'text-label leading-label text-[color:var(--color-text-tertiary)]';

/** The next turn's slots with this line's own lit and its concept's tinted, and where it stands. */
function QueueBar({ row, batch }: { row: RecordedUnknown; batch: readonly RecordedUnknown[] }) {
  const key = unknownKey(row);
  const position = batch.findIndex((other) => unknownKey(other) === key);
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span aria-hidden className="flex gap-0.5">
        {batch.map((other) => (
          <i
            key={unknownKey(other)}
            className={cn(
              'h-2 w-3.5 rounded-micro',
              unknownKey(other) === key
                ? 'bg-[color:var(--color-indigo-accent)]'
                : other.slug === row.slug
                  ? 'bg-[color:var(--color-indigo-accent-a32)]'
                  : 'bg-[color:var(--color-overlay-3)]',
            )}
          />
        ))}
      </span>
      <span className="font-mono tabular-nums text-[color:var(--color-text-secondary)]">{position + 1} / {batch.length}</span>
    </span>
  );
}

/**
 * The selected unknown in full: its state, the line, its concept and domain with the ways out,
 * then what moves it on. A question or a run line takes the answer, shown as the change it makes
 * to the document as it is typed; a Not read yet line shows its files and its place in the
 * next turn. A reserved document has no field, unless words were typed for it before: no writer may change it.
 */
export function UnknownDetail({
  row,
  reserved,
  fresh,
  labels,
  domainOf,
  siblings,
  unreadPlace,
  onCheckLine,
  today,
  answer,
  onAnswerChange,
  answerBlockedReason,
  answerElsewhere = null,
  answerUnblock = null,
  answerOnArrival = false,
  onAnswer,
  onSelectSibling,
}: {
  row: RecordedUnknown;
  /** The row's document carries `review_state: human_decides`. */
  reserved: boolean;
  /** The last turn wrote this line. */
  fresh: boolean;
  labels: ReadonlyMap<string, ConceptLabel>;
  domainOf: (slug: string) => string | null;
  /** The concept's other rows, every state. */
  siblings: readonly RecordedUnknown[];
  unreadPlace: UnreadPlace | null;
  /** Sends this line alone to the agent; `null` while no turn can start. */
  onCheckLine: (() => void) | null;
  /** `YYYY-MM-DD`, the date the answer is written with. */
  today: string;
  /** The text typed for this row, kept by the page until its turn has started. */
  answer: string;
  onAnswerChange: (answer: string) => void;
  /** Why an answer cannot start now, or `null` when it can. */
  answerBlockedReason: string | null;
  /** No answer can be written here at all (the read-only example): the field is off and this is the way on. */
  answerElsewhere?: { label: string; onPress: () => void } | null;
  /** The press that ends the blocked reason, where one does. */
  answerUnblock?: { label: string; onPress: () => void } | null;
  /** The person came here to answer this row, so the field takes the focus. */
  answerOnArrival?: boolean;
  onAnswer: (answer: string, subject: AnswerSubject, today: string) => void;
  onSelectSibling: (row: RecordedUnknown) => void;
}) {
  const t = useTranslations('unknowns');
  const tMap = useTranslations('branchReview.map');
  const tDetail = useTranslations('fullDetail.handoff');
  const concept = labelOf(labels, row.slug);
  const domain = domainOf(row.slug);
  const figure = figureOf(row.state);
  const raised = row.state === 'raised';
  const reservedQuestion = reserved && row.state === 'question';
  // Words typed before the document was set aside stay readable where they were typed, and go nowhere.
  const [wordsIn, setWordsIn] = useState<string | null>(null);
  if (answer.trim() !== '' && wordsIn !== unknownKey(row)) setWordsIn(unknownKey(row));
  const holdsWords = answer.trim() !== '' || wordsIn === unknownKey(row);
  const subject: AnswerSubject | null = reserved && !holdsWords ? null : row.state === 'needsRun' ? 'run' : row.state === 'question' ? 'question' : null;
  const linkClass = controlClass({ shape: 'link', size: 'sm', tone: 'accent' });
  const shownSiblings = siblings.slice(0, SIBLINGS_SHOWN);
  const lastOpen = !siblings.some((sibling) => sibling.state !== 'raised');

  return (
    <section aria-live="polite" data-testid="unknowns-detail" data-unknown-state={row.state} className="flex min-w-0 flex-col">
      <p className={cn(quiet, 'flex items-center gap-1.5')}>
        <FigureMark figure={figure} size={12} />
        {t(FIGURE_LABEL[figure])}
        {fresh ? (
          <span data-testid="unknowns-detail-fresh" className="text-caption leading-caption text-[color:var(--color-indigo-text-soft)]">· {t('fromLastTurn')}</span>
        ) : null}
      </p>
      <h2
        data-testid={raised ? 'unknowns-detail-reserved' : 'unknowns-detail-statement'}
        className="mt-2 max-w-[72ch] whitespace-pre-wrap break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
      >
        {raised ? row.statement.trim() || t('raised') : <AuthoredText text={row.statement} codeClassName="font-mono text-body-lg text-[color:var(--color-text-secondary)]" />}
      </h2>
      {reservedQuestion || (raised && row.statement.trim()) ? (
        <p data-testid={raised ? undefined : 'unknowns-detail-reserved'} className="mt-2 text-body leading-body text-[color:var(--color-text-secondary)]">{t('raised')}</p>
      ) : null}

      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex min-w-0 items-center gap-1.5 text-body leading-body text-[color:var(--color-text-primary)]">
          {concept.kind ? <OntologyMapKindGlyph kind={concept.kind} size={13} className="flex-none text-[color:var(--color-text-tertiary)]" /> : null}
          <span className="min-w-0 truncate">{concept.title}</span>
        </span>
        {domain ? (
          <span className="flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-quaternary)]">
            <OntologyMapKindGlyph kind="domain" size={11} className="flex-none" />
            <span className="min-w-0 truncate">{domain}</span>
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          {raised ? null : (
            <Link {...topologyReturnAddress(row.slug)} data-testid="unknowns-show-on-map" className={linkClass}>{tMap('show')}</Link>
          )}
          <Link {...docsVaultAddress({ slug: row.slug, via: OPENED_FROM_REVIEW })} data-testid="unknowns-open-document" className={linkClass}>{tDetail('openDocument')}</Link>
        </span>
      </div>

      {subject ? (
        <AnswerField
          key={unknownKey(row)}
          row={row}
          subject={subject}
          today={today}
          lastOpen={lastOpen}
          answer={answer}
          onAnswerChange={onAnswerChange}
          blockedReason={reserved ? t('raised') : answerBlockedReason}
          elsewhere={answerElsewhere}
          unblock={reserved ? null : answerUnblock}
          focusOnMount={answerOnArrival}
          onAnswer={onAnswer}
        />
      ) : null}

      {(row.paths.length > 0 && !raised) || unreadPlace ? (
        <dl className="mt-4.5 grid grid-cols-[72px_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-label leading-label">
          {row.paths.length > 0 && !raised ? (
            <>
              <dt className="text-[color:var(--color-text-tertiary)]">{t('pathsHeading')}</dt>
              <dd data-testid="unknowns-detail-paths" className="flex min-w-0 flex-wrap gap-1.5">
                {row.paths.map((path) => (
                  <span key={path} className="inline-flex h-6 max-w-full items-center truncate rounded-micro bg-[color:var(--color-overlay-2)] px-2 font-mono text-[color:var(--color-text-secondary)]">{path}</span>
                ))}
              </dd>
            </>
          ) : null}
          {unreadPlace ? (
            <>
              <dt className="text-[color:var(--color-text-tertiary)]">{t('nextRead')}</dt>
              <dd data-testid="unknowns-detail-next" data-place={unreadPlace.kind} className="min-w-0">
                {unreadPlace.kind === 'batch' ? (
                  <QueueBar row={row} batch={unreadPlace.batch} />
                ) : (
                  <span className="text-[color:var(--color-text-secondary)]">
                    {t(PLACE_SENTENCE[unreadPlace.kind], { n: unreadPlace.kind === 'later' ? unreadPlace.rank : 0 })}
                  </span>
                )}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {onCheckLine && unreadPlace && unreadPlace.kind !== 'reserved' ? (
        <Button type="button" variant="outline" size="sm" data-testid="unknowns-check-line" onClick={onCheckLine} className="mt-4 self-start">
          {t('checkLine')}
        </Button>
      ) : null}

      {shownSiblings.length > 0 ? (
        <div className="mt-5.5 flex min-w-0 flex-col">
          <p className={quiet}>{t('siblingsHeading', { count: siblings.length })}</p>
          <ul data-testid="unknowns-detail-siblings" className="mt-1 flex min-w-0 flex-col">
            {shownSiblings.map((sibling) => (
              <li key={unknownKey(sibling)} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectSibling(sibling)}
                  className="grid w-full min-w-0 grid-cols-[14px_minmax(0,1fr)] gap-2 rounded-chip py-1.5 pr-2 text-left hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
                >
                  <FigureMark figure={figureOf(sibling.state)} size={12} className="mt-1" />
                  <span className="line-clamp-1 break-all text-body leading-body text-[color:var(--color-text-secondary)]">
                    {sibling.statement.trim() ? <AuthoredText text={sibling.statement} codeClassName="font-mono text-label text-[color:var(--color-text-secondary)]" /> : t('raised')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/**
 * The answer and its press, and once something is typed the change the request asks the agent to
 * make: the line struck from the uncertainty section, the answer with its stamp, and the done item
 * when nothing else stays open. The agent writes it; a contradiction keeps the line instead.
 */
function AnswerField({ row, subject, today, lastOpen, answer, onAnswerChange, blockedReason, elsewhere, unblock, focusOnMount, onAnswer }: {
  row: RecordedUnknown;
  subject: AnswerSubject;
  today: string;
  lastOpen: boolean;
  answer: string;
  onAnswerChange: (answer: string) => void;
  blockedReason: string | null;
  elsewhere: { label: string; onPress: () => void } | null;
  unblock: { label: string; onPress: () => void } | null;
  focusOnMount: boolean;
  onAnswer: (answer: string, subject: AnswerSubject, today: string) => void;
}) {
  const t = useTranslations('unknowns');
  const isEnglish = useLocale() === 'en';
  const diff = answerDiff({ slug: row.slug, statement: row.statement, answer, subject, today, lastOpen });
  const ready = diff.answer !== '' && blockedReason === null;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusOnMount) field.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  const submit = () => {
    if (ready) onAnswer(answer, subject, today);
  };
  return (
    <form
      data-testid="unknowns-answer-form"
      className="mt-4 flex min-w-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {/* What stops the answer is said before it is typed, with the press that ends it. That press is
          the one way on, so the record button waits until it can record. */}
      {blockedReason && unblock ? (
        <div className="mb-3 flex items-center gap-3">
          <Button type="button" size="sm" className="flex-none" data-testid="unknowns-answer-unblock" onClick={unblock.onPress}>{unblock.label}</Button>
          <p id="unknowns-answer-blocked" className="min-w-0 text-body leading-body text-[color:var(--color-text-tertiary)]">{blockedReason}</p>
        </div>
      ) : null}
      <textarea
        ref={field}
        data-testid="unknowns-answer"
        aria-label={t(subject === 'run' ? 'resultLabel' : 'answerLabel')}
        aria-describedby={diff.answer ? 'unknowns-answer-diff' : undefined}
        placeholder={t(subject === 'run' ? 'resultPlaceholder' : 'answerPlaceholder')}
        value={answer}
        disabled={elsewhere !== null}
        onChange={(event) => onAnswerChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
          event.preventDefault();
          submit();
        }}
        className="min-h-19 w-full resize-y rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)] px-3 py-2.5 text-body leading-body text-[color:var(--color-text-primary)] placeholder:text-[color:var(--color-text-quaternary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] disabled:cursor-not-allowed disabled:opacity-55"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {(blockedReason && unblock) || elsewhere ? null : (
          <Button
            type="submit"
            size="sm"
            data-testid="unknowns-record-answer"
            disabled={!ready}
            aria-describedby={blockedReason ? 'unknowns-answer-blocked' : undefined}
          >
            {t(subject === 'run' ? 'resultAction' : 'answerAction')}
          </Button>
        )}
        {blockedReason && !unblock ? (
          <p id="unknowns-answer-blocked" className={quiet}>{blockedReason}</p>
        ) : null}
        {elsewhere ? (
          <button type="button" data-testid="unknowns-answer-elsewhere" onClick={elsewhere.onPress} className={controlClass({ shape: 'link', size: 'sm', tone: 'accent' })}>
            {elsewhere.label}
          </button>
        ) : null}
      </div>
      {diff.answer ? (
        <>
          <p className={cn(quiet, 'mt-4.5 flex min-w-0 items-center gap-2')}>
            <span className="flex-none">{t('diffLabel')}</span>
            <span className="min-w-0 truncate font-mono text-[color:var(--color-text-quaternary)]">{diff.path}</span>
          </p>
          {/* Off: the section around it is live, and the preview changes with every key typed. */}
          <div
            id="unknowns-answer-diff"
            data-testid="unknowns-answer-diff"
            aria-live="off"
            className="mt-2.5 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-3 py-2.5 font-mono text-label leading-body"
          >
            <p className="grid grid-cols-[14px_minmax(0,1fr)] text-[color:var(--color-text-quaternary)]">
              <span aria-hidden>−</span>
              <del data-testid="unknowns-diff-removed" className="break-words">{diff.removed}</del>
            </p>
            <p className="grid grid-cols-[14px_minmax(0,1fr)] text-[color:var(--color-text-primary)]">
              <span aria-hidden className="text-[color:var(--color-indigo-accent)]">+</span>
              <ins data-testid="unknowns-diff-added" className="whitespace-pre-wrap break-words no-underline">
                {diff.answer} {diff.stamp}
              </ins>
            </p>
            {diff.done ? (
              <p className="grid grid-cols-[14px_minmax(0,1fr)] text-[color:var(--color-text-primary)]">
                <span aria-hidden className="text-[color:var(--color-indigo-accent)]">+</span>
                <ins data-testid="unknowns-diff-done" className="break-words no-underline">{diff.done}</ins>
              </p>
            ) : null}
          </div>
          {/* The mark is written in English because Atlas finds the answer again by its exact words (`answer_stamp.rs`). */}
          {isEnglish ? null : (
            <p data-testid="unknowns-diff-means" className={cn(quiet, 'mt-2')}>{t('stampMeans', { subject, date: today })}{diff.done ? ` ${t('doneMeans', { subject, date: today })}` : null}</p>
          )}
          <p data-testid="unknowns-diff-contradiction" className={cn(quiet, 'mt-2')}>{t('diffContradiction', { subject })}</p>
        </>
      ) : null}
    </form>
  );
}
