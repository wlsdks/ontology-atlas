import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { CalendarClock, Pause, Play } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';
import { checkedNothing, mayAskAgent, type ScheduleRecord } from '@/entities/library-round';
import { selectMapCheckRow, type MapCheckRow, type RunHistory, type SchedulesRunnerValue } from '@/features/library-rounds';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AutomationAllowHere } from './AutomationAllowHere';
import { AutomationRemoveConfirm, AutomationScheduleActions, useScheduleChange } from './AutomationScheduleActions';
import { useOutcomeLabel, useRunLead, useUnrecordedText, WARNING_INK } from './AutomationRunHistory';
import { linesOf, runsNewestFirst } from '../model/run-order';
import { automationDate } from './automation-date';
import { useCadenceLabel } from './use-cadence-label';
import { MapCheckStatus } from './map-check/MapCheckStatus';
import { useMapCheckSentences } from './map-check/use-map-check-sentences';
import { AUTOMATION_CELL, AUTOMATION_ROW_GRID } from './automation-list-layout';

/** What a row says with no run to show: "none" only when every line of the history was read. */
function noRunWords(history: RunHistory) {
  if (history.status === 'reading') return null;
  if (history.status === 'unread') return { outcome: 'outcome.unread', summary: 'runsUnread' } as const;
  return history.newer + history.damaged > 0
    ? { outcome: 'outcome.unread', summary: 'runsPartlyRead' } as const
    : { outcome: 'outcome.none', summary: 'noRuns' } as const;
}

const ROW_SELECTOR = '[data-schedule-row]';

function onRowKeyDown(event: KeyboardEvent<HTMLDivElement>, select: () => void) {
  if (event.target !== event.currentTarget || isImeComposing(event)) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    select();
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...(event.currentTarget.closest('[role="rowgroup"]')?.querySelectorAll<HTMLElement>(ROW_SELECTOR) ?? [])];
  const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

function RowStrip({ children, testId }: { children: ReactNode; testId?: string }) {
  return <div role="row" data-testid={testId} className="bg-[color:var(--color-overlay-1)]">
    <div role="gridcell" aria-colspan={4} className="px-[var(--card-pad)] py-3">{children}</div>
  </div>;
}

export function AutomationScheduleRow({ round, runner, selected, tabbable, onSelect, onEdit, arrival }: {
  round: ScheduleRecord;
  runner: SchedulesRunnerValue;
  selected: boolean;
  tabbable: boolean;
  onSelect: () => void;
  onEdit: () => void;
  arrival?: { className?: string; style?: CSSProperties };
}) {
  const t = useTranslations('automations');
  const cadenceLabel = useCadenceLabel();
  const ledgerText = useTranslations('library.rounds.ledger');
  const locale = useLocale();
  const runLead = useRunLead();
  const outcomeLabel = useOutcomeLabel();
  const unrecordedText = useUnrecordedText();
  const mapCheckSentences = useMapCheckSentences();
  const change = useScheduleChange();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const mapCheck = round.kind === 'mapCheck' ? selectMapCheckRow(runner, round.id) : null;
  const recorded = runsNewestFirst(linesOf(runner.ledger).filter((entry) => entry.roundId === round.id && !entry.recheck?.undoOf))[0];
  const unrecorded = runner.unrecorded.get(round.id);
  const lastIsUnrecorded = unrecorded !== undefined && (!recorded || Date.parse(unrecorded.endedAt) >= Date.parse(recorded.endedAt));
  const last = lastIsUnrecorded ? unrecorded : recorded;
  const lead = !lastIsUnrecorded && recorded ? runLead(recorded) : null;
  const noRun = noRunWords(runner.ledger);
  const summary = lastIsUnrecorded ? unrecordedText(unrecorded) : lead ? lead.text : noRun ? t(noRun.summary) : '';
  const running = runner.running?.roundId === round.id;
  const cadence = cadenceLabel(round.cadence);
  const notHere = runner.notAllowedHere.has(round.id);
  const onHere = round.enabled && !notHere;
  const startsOnPress = mayAskAgent(round);
  const allowSentenceId = `automation-allow-${round.id}`;
  const StateIcon = running ? Play : onHere && !startsOnPress ? CalendarClock : Pause;

  const closeConfirm = () => {
    setConfirmRemove(false);
    menuTrigger.current?.focus();
  };

  return (
    <div role="presentation" style={arrival?.style} className={cn('min-w-0 border-t border-[color:var(--color-divider)]', arrival?.className)}>
      <div role="row" aria-selected={selected} tabIndex={tabbable ? 0 : -1} data-schedule-row data-testid={`automation-${round.id}`}
        onClick={onSelect} onKeyDown={(event) => onRowKeyDown(event, onSelect)}
        className={cn(AUTOMATION_ROW_GRID, 'cursor-pointer py-3.5 transition-[background-color] motion-reduce:transition-none',
          'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
          selected ? 'bg-[color:var(--color-overlay-2)]' : 'hover:bg-[color:var(--color-overlay-1)]')}>
        <div role="gridcell" data-automation-col="name" className={AUTOMATION_CELL.name}>
          <span title={round.name} className="block truncate text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{round.name}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-body text-[color:var(--color-text-tertiary)]">
            <StateIcon size={ICON_SIZE.sm} aria-hidden className="flex-none" />
            <span className="truncate">
              {running ? mapCheck ? t('state.running') : `${t('state.running')} · ${ledgerText(runner.running?.phase === 'agent' ? 'phaseAgent' : 'phaseChecking')}`
                : onHere ? t(startsOnPress ? 'state.onPress' : 'state.on') : round.enabled ? t('allowHere.state') : t('state.paused')}
            </span>
          </span>
        </div>
        <div role="gridcell" data-automation-col="cadence" className={AUTOMATION_CELL.cadence}>
          <span className="block truncate text-body text-[color:var(--color-text-secondary)]">{cadence}</span>
          <span className="mt-0.5 block break-keep text-label text-[color:var(--color-text-tertiary)]">
            {mapCheck?.now === 'waiting' ? null : onHere ? startsOnPress ? t('startsOnPress') : t('nextRunAt', { time: automationDate(locale, round.nextDueAt) })
              : notHere ? (round.kind === 'recheck' ? null : t('allowHere.noNextRun')) : t('noNextRun')}
          </span>
        </div>
        {mapCheck ? <MapCheckResultCell row={mapCheck} outcome={mapCheck.last ? mapCheckSentences(mapCheck.last.outcome).outcome : noRun && t(noRun.outcome)} />
          : <div role="gridcell" data-automation-col="outcome" className={AUTOMATION_CELL.outcome}>
          <span className="block truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {last ? !lastIsUnrecorded && recorded && checkedNothing(recorded) ? t('outcome.nothing') : outcomeLabel(last.outcome) : noRun ? t(noRun.outcome) : null}
          </span>
          <span data-testid="automation-summary" title={summary} data-run-note={lead?.note ?? undefined}
            className={cn('mt-0.5 block truncate text-body', lead?.warning || lastIsUnrecorded ? WARNING_INK : 'text-[color:var(--color-text-secondary)]')}>
            {lead?.note === 'no-agent' ? t('noAgentShort') : lead?.short ?? summary}
          </span>
          <span className="mt-0.5 block min-h-[var(--leading-label)] truncate text-label text-[color:var(--color-text-tertiary)]">
            {last ? <time dateTime={last.endedAt}>{automationDate(locale, last.endedAt)}</time> : null}
            {lastIsUnrecorded ? <span className={WARNING_INK}> · {t('unrecorded.short')}</span> : null}
          </span>
        </div>}
        <div role="gridcell" className={AUTOMATION_CELL.actions} onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}>
          <AutomationScheduleActions ref={menuTrigger} round={round} runner={runner} change={change}
            notAllowedSentenceId={notHere ? allowSentenceId : null} onEdit={onEdit} onRemove={() => setConfirmRemove(true)} />
        </div>
      </div>
      {mapCheck ? <RowStrip><MapCheckStatus row={mapCheck} /></RowStrip> : null}
      {notHere && round.kind === 'recheck' && !runner.changedSinceAllowed.has(round.id) ? (
        <RowStrip testId="automation-recheck-off-here">
          {/* A folder cannot hand this Mac a schedule that commits, so there is no Allow here. */}
          <p id={allowSentenceId} role="status" className="break-words text-body text-[color:var(--color-status-warning)]">{t('recheck.offHere')}</p>
        </RowStrip>
      ) : notHere ? (
        <RowStrip>
          <AutomationAllowHere round={round} runner={runner} cadence={cadence}
            changed={runner.changedSinceAllowed.has(round.id)} sentenceId={allowSentenceId} />
        </RowStrip>
      ) : null}
      {confirmRemove ? (
        <RowStrip>
          <AutomationRemoveConfirm round={round} runner={runner} change={change} onClose={closeConfirm} />
        </RowStrip>
      ) : null}
      {change.failed ? (
        <RowStrip>
          <p role="alert" className="text-body text-[color:var(--color-danger-text)]">{t('changeFailed')}</p>
        </RowStrip>
      ) : null}
    </div>
  );
}

/** The outcome's word and time alone: its sentence is under the row, where it is never cut. As tall as a result of three lines. */
function MapCheckResultCell({ row, outcome }: { row: MapCheckRow; outcome: string | null }) {
  const t = useTranslations('automations');
  const locale = useLocale();
  return (
    <div role="gridcell" data-automation-col="outcome"
      className={cn(AUTOMATION_CELL.outcome, 'flex min-h-[calc(2*var(--leading-body)+var(--leading-label)+0.25rem)] flex-col justify-center')}>
      <span className="block truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{outcome}</span>
      <span className="mt-0.5 block min-h-[var(--leading-label)] truncate text-label text-[color:var(--color-text-tertiary)]">
        {row.last ? <time dateTime={row.last.endedAt}>{automationDate(locale, row.last.endedAt)}</time> : null}
        {row.unrecordedFiles.length > 0 ? <span className={WARNING_INK}> · {t('unrecorded.short')}</span> : null}
      </span>
    </div>
  );
}
