import type { ReactNode } from 'react';
import { CircleAlert, FileText, PenLine } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Button } from '@/shared/ui';
import { CONTROL_DISABLED_CLASS } from '@/shared/ui/control-class';
import { BrandWaitingMark } from '@/shared/ui/marks/moru/brand-waiting-mark';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import type {
  Deliverable,
  DeliverableKind,
  DeliverableListed,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { DELIVERABLE_KINDS } from '../../model/deliverables/deliverable-kinds';
import { isFlagged, linesOf } from '../../model/deliverables/deliverable-text';
import { MARK_TICK } from './DeliverableMark';

/** What the right side shows: the report, a deliverable by its path, or nothing chosen yet. */
export type DeliverableSelection = { kind: 'report' } | { kind: 'deliverable'; path: string };

const ROW = cn(
  'flex h-16 w-full min-w-0 flex-col justify-center gap-1 rounded-chip px-2.5 text-left transition-colors',
  'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
);
const ROW_IDLE = 'hover:bg-[color:var(--color-overlay-1)]';
const ROW_SELECTED = 'bg-[color:var(--color-overlay-2)]';
const META = 'flex min-w-0 items-center gap-2 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]';

/** One small tick per line in document order, coloured by its mark; a flagged line's tick carries a dot. */
export function MarkStrip({ deliverable }: { deliverable: Deliverable }) {
  const lines = linesOf(deliverable);
  return (
    <span aria-hidden data-testid="deliverable-strip" data-lines={lines.length} className="flex min-w-0 flex-1 items-end justify-end gap-px overflow-hidden">
      {lines.map((line, index) => (
        <span key={index} data-mark={line.mark ?? 'none'} className="flex h-3.5 w-0.5 flex-none flex-col items-center justify-between">
          {/* The flag keeps a row of its own above the tick, so the two colours never touch. */}
          <span className="flex h-0.5 w-0.5 justify-center">
            {isFlagged(line) ? <span className="size-1 flex-none -translate-y-0.5 rounded-full bg-[color:var(--color-organization-past-due)]" /> : null}
          </span>
          <span className={cn('h-2.5 w-full rounded-full', line.mark ? MARK_TICK[line.mark] : 'bg-[color:var(--color-divider)]')} />
        </span>
      ))}
    </span>
  );
}

function Row({ selected, onSelect, testId, data, children }: {
  selected: boolean;
  onSelect: () => void;
  testId: string;
  data?: Record<string, string | undefined>;
  children: ReactNode;
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        data-testid={testId}
        {...data}
        onClick={onSelect}
        className={cn(ROW, selected ? ROW_SELECTED : ROW_IDLE)}
      >
        {children}
      </button>
    </li>
  );
}

/**
 * The left list: "Where things stand" first, then the deliverables newest first, each with its kind,
 * its date and the strip of its lines' marks. With none written, the three kinds are rows to press.
 */
export function DeliverableList({
  items,
  documents,
  selection,
  onSelect,
  writing,
  writeBlocked,
  onWrite,
  today,
  listRead,
  onReadAgain,
}: {
  items: readonly DeliverableListed[];
  documents: ReadonlyMap<string, Deliverable>;
  selection: DeliverableSelection;
  onSelect: (selection: DeliverableSelection) => void;
  /** The path a write turn is drafting, drawn as a row until its file is read. */
  writing: { path: string; kind: DeliverableKind } | null;
  /** Why the kinds cannot be pressed now, or null. */
  writeBlocked: string | null;
  onWrite: (kind: DeliverableKind) => void;
  today: string;
  /**
   * Whether the folder's deliverables have been read: until then nothing says the folder has none,
   * so the kinds to write are not offered; a failed read says why and reads again.
   */
  listRead: { state: 'reading' } | { state: 'failed'; reason: string | null } | { state: 'read' };
  onReadAgain: () => void;
}) {
  const t = useTranslations('organization');
  const tFailure = useTranslations('agentTalk.trouble');
  const failureSentence = useFailureSentence();
  const listFailure = listRead.state === 'failed' ? failureSentence(listRead.reason, t('deliverables.listFailed')) : null;
  const isSelected = (path: string) => selection.kind === 'deliverable' && selection.path === path;
  const pending = writing && !items.some((item) => item.path === writing.path) ? writing : null;
  return (
    <ul data-testid="deliverable-list" aria-label={t('deliverables.title')} className="flex min-w-0 flex-col gap-1">
      <Row selected={selection.kind === 'report'} onSelect={() => onSelect({ kind: 'report' })} testId="deliverable-row-report">
        <span className="flex min-w-0 items-center gap-2 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          <FileText size={14} strokeWidth={1.75} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span className="min-w-0 truncate">{t('deliverables.report')}</span>
        </span>
        <span className={META}>{today}</span>
      </Row>
      {pending ? (
        <li data-testid="deliverable-row-writing" aria-busy="true" className={cn(ROW, 'bg-[color:var(--color-overlay-1)]')}>
          <span className="flex min-w-0 items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
            <PenLine size={14} strokeWidth={1.75} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
            <span className="min-w-0 truncate">{t('deliverables.writeLine', { kind: t(`deliverables.kinds.${pending.kind}.name`) })}</span>
          </span>
          <span className={META}>{today}</span>
        </li>
      ) : null}
      {items.map((item) => {
        const document = documents.get(item.path);
        const name = item.title ?? item.path.split('/').pop() ?? item.path;
        return (
          <Row
            key={item.path}
            selected={isSelected(item.path)}
            onSelect={() => onSelect({ kind: 'deliverable', path: item.path })}
            testId="deliverable-row"
            data={{ 'data-path': item.path, 'data-problem': item.problem ?? undefined }}
          >
            <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]">{name}</span>
            <span className={META}>
              {item.problem ? (
                <span data-testid="deliverable-row-problem" className="flex min-w-0 items-center gap-1.5 text-[color:var(--color-status-warning)]">
                  <CircleAlert size={12} strokeWidth={1.75} aria-hidden className="flex-none" />
                  <span className="min-w-0 truncate">{t('deliverables.problemShort')}</span>
                </span>
              ) : (
                <span className="flex-none">{item.type ? t(`deliverables.kinds.${item.type}.name`) : ''}</span>
              )}
              <span className="flex-none">{item.written ?? ''}</span>
              {document && !item.problem ? <MarkStrip deliverable={document} /> : null}
            </span>
          </Row>
        );
      })}
      {listRead.state === 'reading' ? (
        <li data-testid="deliverable-list-reading" role="status" className={cn(ROW, 'h-auto items-center gap-1 py-6 text-center')}>
          <BrandWaitingMark active />
          <span className={META}>{t('deliverables.listReading')}</span>
        </li>
      ) : listRead.state === 'failed' ? (
        <li data-testid="deliverable-list-failed" className={cn(ROW, 'h-auto gap-2 py-3')}>
          <div role="alert" className="flex min-w-0 flex-col gap-1">
            <p className="text-body leading-body text-[color:var(--color-text-primary)]">{t('deliverables.listFailed')}</p>
            {listFailure?.code ? <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{listFailure.sentence}</p> : null}
          </div>
          <FailureDetails label={tFailure('details')} raw={listRead.reason} />
          <Button size="sm" variant="outline" data-testid="deliverable-list-read-again" onClick={onReadAgain} className="self-start">
            {t('readAgain')}
          </Button>
        </li>
      ) : null}
      {listRead.state === 'read' && items.length === 0 && !pending ? DELIVERABLE_KINDS.map((kind) => (
        <li key={kind} className="min-w-0">
          <button
            type="button"
            data-testid="deliverable-kind-row"
            data-kind={kind}
            disabled={writeBlocked !== null}
            title={writeBlocked ?? undefined}
            onClick={() => onWrite(kind)}
            className={cn(ROW, ROW_IDLE, 'border border-dashed border-[color:var(--color-border-soft)]', CONTROL_DISABLED_CLASS)}
          >
            <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]">{t(`deliverables.kinds.${kind}.name`)}</span>
            <span className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{t(`deliverables.kinds.${kind}.line`)}</span>
          </button>
        </li>
      )) : null}
    </ul>
  );
}
