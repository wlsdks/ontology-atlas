import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { Deliverable, DeliverableLine } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass, InfoHint } from '@/shared/ui';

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

/** The seven shapes, once, quiet, beside the counts. */
function MarkLegend() {
  const t = useTranslations('organization');
  return (
    <InfoHint label={t('deliverables.legend')} className="flex-none">
      <ul data-testid="deliverable-legend" className="flex flex-col gap-2">
        {DELIVERABLE_MARKS.map((mark) => (
          <li key={mark} className="flex min-w-0 items-center gap-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">
            <span className="flex w-4 flex-none justify-center"><MarkGlyph mark={mark} /></span>
            <span className="min-w-0">{t(`deliverables.marks.${mark}`)}</span>
          </li>
        ))}
        <li className="flex min-w-0 items-center gap-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">
          <span className="relative flex w-4 flex-none justify-center">
            <span className="size-1.5 rounded-full bg-[color:var(--color-organization-past-due)]" />
          </span>
          <span className="min-w-0">{t('deliverables.flagged')}</span>
        </li>
      </ul>
    </InfoHint>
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
}: {
  deliverable: Deliverable;
  selectedLine: LineAddress | null;
  onSelectLine: (address: LineAddress) => void;
  actions: React.ReactNode;
}) {
  const t = useTranslations('organization');
  const counts = marksThatOccur(deliverable.counts, DELIVERABLE_MARKS);
  const selected = selectedLine ? lineKey(selectedLine) : null;
  return (
    <article data-testid="deliverable-document" data-path={deliverable.path} aria-labelledby="deliverable-title" className="flex min-w-0 max-w-[var(--measure-doc-column)] flex-col gap-6 pb-6">
      <header className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <p className={KICKER}>
              <span>{deliverable.kind ? t(`deliverables.kinds.${deliverable.kind}.name`) : ''}</span>
              {deliverable.written ? <span>{deliverable.written}</span> : null}
            </p>
            <h2 id="deliverable-title" data-testid="deliverable-title" className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {deliverable.title ?? deliverable.path}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
        {counts.length > 0 ? (
          <div className="flex min-w-0 items-center justify-between gap-4">
            <ul data-testid="deliverable-counts" aria-label={t('deliverables.countsLabel')} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
              {counts.map(([mark, count]) => (
                <li key={mark} data-mark={mark} className="flex items-center gap-1.5 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
                  <DeliverableMark mark={mark} />
                  <span>{count}</span>
                </li>
              ))}
            </ul>
            <MarkLegend />
          </div>
        ) : null}
      </header>
      {deliverable.sections.map((section, sectionIndex) => (
        <section key={sectionIndex} aria-labelledby={`deliverable-section-${sectionIndex}`} className="flex min-w-0 flex-col gap-1">
          <h3 id={`deliverable-section-${sectionIndex}`} className="pb-1 pl-8 text-body-lg leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {section.heading}
          </h3>
          <ol className="flex min-w-0 flex-col">
            {section.lines.map((line, lineIndex) => {
              const address = { section: sectionIndex, line: lineIndex };
              const key = lineKey(address);
              const flagged = isFlagged(line) && (line.numbersNotFound.length > 0 || deliverable.forCustomer);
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
  return (
    <article data-testid="deliverable-problem" data-path={deliverable.path} className="flex min-w-0 max-w-[var(--measure-doc-column)] flex-col gap-4 pb-6">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">{deliverable.path}</p>
          <h2 className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{deliverable.title ?? deliverable.path.split('/').pop()}</h2>
          <p data-testid="deliverable-problem-reason" className="text-body leading-body text-[color:var(--color-status-warning)]">
            {t('deliverables.problem', { detail: deliverable.problem?.detail ?? '' })}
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
