import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { Deliverable, DeliverableLine } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';

import { DELIVERABLE_MARKS } from '../../model/deliverables/deliverable-kinds';
import { isFlagged, marksThatOccur } from '../../model/deliverables/deliverable-text';
import { DeliverableMark, MarkGlyph } from './DeliverableMark';

/** A line's place in the document: its section and its index there. */
export interface LineAddress {
  section: number;
  line: number;
}

export const lineKey = ({ section, line }: LineAddress) => `${section}:${line}`;

const KICKER = 'flex min-w-0 flex-wrap items-center gap-x-2 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]';

/** The quiet line under a flagged line's text: the numbers the folder does not hold, or a speaker's words. */
function FlagLines({ line, forCustomer }: { line: DeliverableLine; forCustomer: boolean }) {
  const t = useTranslations('organization');
  return (
    <>
      {line.numbersNotFound.length > 0 ? (
        <span data-testid="deliverable-line-numbers" className="block text-label leading-label text-[color:var(--color-organization-past-due)]">
          {t('deliverables.numbersNotFound', { numbers: line.numbersNotFound.join(', ') })}
        </span>
      ) : null}
      {forCustomer && line.carriesSpeakerWords ? (
        <span data-testid="deliverable-line-speaker" className="block text-label leading-label text-[color:var(--color-organization-past-due)]">
          {t('deliverables.speakerWords')}
        </span>
      ) : null}
    </>
  );
}

/** The quiet line under a title or heading that holds a speaker's words in a document for the customer. */
function SpeakerFlag() {
  const t = useTranslations('organization');
  return (
    <span data-testid="deliverable-heading-speaker" className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-organization-past-due)]">
      <span aria-hidden className="size-1.5 flex-none rounded-full bg-[color:var(--color-organization-past-due)]" />
      {t('deliverables.speakerWords')}
    </span>
  );
}

/**
 * One deliverable as it will read: the kind and date, the title, the counts of its marks as shapes
 * with numbers, then each section's lines as rows with their mark in the margin. Pressing a line
 * selects it; the page shows what it rests on beside the document.
 */
export function DeliverableDocument({
  deliverable,
  selectedLine,
  onSelectLine,
  actions,
  evidence = null,
}: {
  deliverable: Deliverable;
  selectedLine: LineAddress | null;
  onSelectLine: (address: LineAddress) => void;
  actions: React.ReactNode;
  /**
   * What the pressed line rests on, drawn under it while the page's slot has no room for the side
   * column (`@container/deliverables` below 64rem): beside a docked conversation the slot narrows
   * and a column after the document would stand far below the line.
   */
  evidence?: React.ReactNode;
}) {
  const t = useTranslations('organization');
  const counts = marksThatOccur(deliverable.counts, DELIVERABLE_MARKS);
  const selected = selectedLine ? lineKey(selectedLine) : null;
  const titleHeld = deliverable.forCustomer && deliverable.titleCarriesSpeakerWords;
  return (
    <article data-testid="deliverable-document" data-path={deliverable.path} aria-labelledby="deliverable-title" className="flex min-w-0 max-w-[var(--measure-doc-column)] flex-col gap-6 pb-6">
      <header className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <p className={KICKER}>
              <span>{deliverable.type ? t(`deliverables.kinds.${deliverable.type}.name`) : ''}</span>
              {deliverable.written ? <span>{deliverable.written}</span> : null}
            </p>
            <h2 id="deliverable-title" tabIndex={-1} data-testid="deliverable-title" data-flagged={titleHeld || undefined} className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {deliverable.title ?? deliverable.path}
            </h2>
            {titleHeld ? <SpeakerFlag /> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
        {counts.length > 0 ? (
          <ul data-testid="deliverable-counts" aria-label={t('deliverables.countsLabel')} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            {counts.map(([mark, count]) => (
              <li key={mark} data-mark={mark} className="flex items-center gap-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">
                <MarkGlyph mark={mark} />
                <span>{t(`deliverables.marks.${mark}`)}</span>
                <span className="tabular-nums text-[color:var(--color-text-primary)]">{count}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </header>
      {deliverable.sections.map((section, sectionIndex) => (
        <section key={sectionIndex} aria-labelledby={`deliverable-section-${sectionIndex}`} className="flex min-w-0 flex-col gap-1">
          <h3
            id={`deliverable-section-${sectionIndex}`}
            tabIndex={-1}
            data-testid="deliverable-heading"
            data-flagged={(deliverable.forCustomer && section.carriesSpeakerWords) || undefined}
            className="pb-1 pl-8 text-body-lg leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
          >
            {section.heading}
          </h3>
          {deliverable.forCustomer && section.carriesSpeakerWords ? <span className="-mt-1 pb-1 pl-8"><SpeakerFlag /></span> : null}
          <ol className="flex min-w-0 flex-col">
            {section.lines.map((line, lineIndex) => {
              const address = { section: sectionIndex, line: lineIndex };
              const key = lineKey(address);
              const flagged = isFlagged(line) && (line.numbersNotFound.length > 0 || deliverable.forCustomer);
              // A line with no mark cites nothing: pressing it would show nothing, so it is text.
              if (!line.mark && line.cites.length === 0) {
                return (
                  <li key={lineIndex} className="min-w-0">
                    <div tabIndex={flagged ? -1 : undefined} data-testid="deliverable-line-plain" data-line={key} data-flagged={flagged || undefined} className="grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3 px-2 py-1.5">
                      <span aria-hidden className="flex h-[var(--leading-body)] items-center justify-center pt-0.5">
                        {flagged ? <span className="size-1.5 flex-none rounded-full bg-[color:var(--color-organization-past-due)]" /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="block break-words text-body leading-body text-[color:var(--color-text-primary)]">{line.text}</span>
                        {flagged ? <FlagLines line={line} forCustomer={deliverable.forCustomer} /> : null}
                      </span>
                    </div>
                  </li>
                );
              }
              return (
                <li key={lineIndex} className="min-w-0">
                  <button
                    type="button"
                    data-testid="deliverable-line"
                    data-line={key}
                    data-mark={line.mark ?? 'none'}
                    data-flagged={flagged || undefined}
                    aria-pressed={selected === key}
                    onClick={() => onSelectLine(address)}
                    className={cn(
                      controlClass({ shape: 'row', size: 'sm' }),
                      'grid h-auto w-full min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-3 py-1.5 text-left',
                      selected === key ? 'bg-[color:var(--color-overlay-2)]' : 'hover:bg-[color:var(--color-overlay-1)]',
                    )}
                  >
                    <span className="flex h-[var(--leading-body)] items-center justify-center pt-0.5">
                      {line.mark ? <DeliverableMark mark={line.mark} flagged={flagged} /> : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words text-body leading-body text-[color:var(--color-text-primary)]">{line.text}</span>
                      {flagged ? <FlagLines line={line} forCustomer={deliverable.forCustomer} /> : null}
                    </span>
                  </button>
                  {selected === key && evidence ? (
                    <div data-testid="deliverable-evidence-inline" className="mb-2 ml-8 mt-1 border-l border-[color:var(--color-divider)] pl-4 @[64rem]/deliverables:hidden">
                      {evidence}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </article>
  );
}

/** A file that breaks a deliverable's shape: why, and its text as it is. */
export function DeliverableProblem({ deliverable, actions }: { deliverable: Deliverable; actions: React.ReactNode }) {
  const t = useTranslations('organization');
  const reason = deliverable.problem && t(`deliverables.problemReasons.${deliverable.problem.code}`, {
    keys: deliverable.problem.values[0] ?? '',
    count: deliverable.problem.values[0] ?? '',
    expected: deliverable.problem.values[1] ?? '',
    kind: deliverable.type ? t(`deliverables.kinds.${deliverable.type}.name`) : '',
  });
  return (
    <article data-testid="deliverable-problem" data-path={deliverable.path} className="flex min-w-0 max-w-[var(--measure-doc-column)] flex-col gap-4 pb-6">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">{deliverable.path}</p>
          <h2 className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{deliverable.title ?? deliverable.path.split('/').pop()}</h2>
          <p data-testid="deliverable-problem-reason" className="text-body leading-body text-[color:var(--color-status-warning)]">
            {deliverable.problem?.code === 'unreadable' ? reason : t('deliverables.problem', { reason: reason ?? '' })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </header>
      <pre className="atlas-scroll-quiet min-w-0 overflow-x-auto whitespace-pre-wrap break-words rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-3 font-mono text-label leading-label text-[color:var(--color-text-secondary)]">
        {deliverable.text ?? ''}
      </pre>
    </article>
  );
}
