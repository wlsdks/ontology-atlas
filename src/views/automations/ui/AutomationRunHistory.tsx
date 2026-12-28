import { useId, useState, type ReactNode } from 'react';
import { FileText } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';
import { checkedNothing, type MapCheckRun, type RoundPassEntry } from '@/entities/library-round';
import { type RoundsRunnerValue, runFileAddress, selectMapCheckOutcome, undoneReasonKey } from '@/features/library-rounds';
import { Link } from '@/shared/ui/routing/link';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { isOfTheAccount } from '@/shared/lib/agent-chat/talk/account-refusal';
import { cn } from '@/shared/lib/cn';
import { isForWantOfName } from '@/shared/lib/git/use-git-hold-sentence';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Chip, CloseButton, Dialog, DialogBody } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { LANDED, useChangedLead, useLandOnce } from '@/widgets/round-ledger';
import { runsNewestFirst } from '../model/run-order';
import { automationDate } from './automation-date';
import listStyles from './automation-list-frame.module.css';
import { useMapCheckSentences } from './map-check/use-map-check-sentences';
import { NameForRuns } from './NameForRuns';
import { RecheckResults, RecheckRunLines, useRecheckLead } from './RecheckRunDetails';

export const WARNING_INK = 'text-[color:var(--color-amber-source-a90)]';

const RUNS_PER_PAGE = 10;

interface RunLead {
  text: string;
  /** `text` for a row's one line, when it has a shorter form. */
  short?: string;
  note: RoundPassEntry['note'] | null;
  warning: boolean;
  /** The failure's own words, for the Details under `text`; a ledger line keeps them as they were thrown. */
  raw?: string | null;
}

/** A run's outcome word; a recheck names its own. */
export function useOutcomeLabel(): (outcome: RoundPassEntry['outcome']) => string {
  const t = useTranslations('automations');
  return (outcome) => (outcome === 'rechecked' ? t('recheck.outcome') : t(`outcome.${outcome}`));
}

export function useRunLead(): (entry: RoundPassEntry) => RunLead & { undone: string | null; noteText: string | null } {
  const t = useTranslations('automations');
  const ledgerText = useTranslations('library.rounds.ledger');
  const recheckLead = useRecheckLead();
  const changedLead = useChangedLead();
  const failureSentence = useFailureSentence();
  return (entry) => {
    if (entry.recheck) {
      const lead = recheckLead(entry, entry.recheck);
      return { text: lead.text, note: null, warning: lead.warning, raw: lead.raw, undone: null, noteText: null };
    }
    const noteText = entry.note === 'no-agent'
      ? entry.kind === 'ontology' ? t('noAgentReview') : ledgerText('noAgent')
      : entry.note === 'stopped' ? t('runStopped') : entry.note === 'cut-short' ? t('runCutShort') : null;
    const undoneLines = (entry.undone ?? []).map((item) =>
      `${item.action === 'left' ? t('leftAsIs', { page: item.path }) : t(`undone.${item.action}`, { page: item.path })} ${ledgerText(`undoneReason.${undoneReasonKey(item.reason)}`, { key: item.key ?? '' })}${item.copy ? ` ${ledgerText('undoneCopy', { copy: item.copy })}` : ''}`);
    const undone = undoneLines.length > 0 ? undoneLines.join(' ') : null;
    const raw = !undone && entry.outcome === 'failed' && entry.summary && entry.summary !== 'no-manifest' ? entry.summary : null;
    const failure = undone
      ?? (raw ? failureSentence(raw, t('failedError'), 'other-program').sentence : null)
      ?? (entry.outcome === 'failed' && entry.summary ? t('failedFolderNotRead') : null);
    const changed = entry.outcome === 'stale' ? changedLead(entry) : null;
    const own = failure ?? changed?.sentence ?? (checkedNothing(entry) ? ledgerText('nothingToCheck') : null) ?? (entry.summary || (entry.checked > 0 ? t('checked', { count: entry.checked }) : ''));
    const noteLeads = !own && noteText !== null;
    const text = own || noteText || (entry.outcome === 'failed' ? t('failedNoResult') : t('noSummary'));
    return {
      text,
      short: failure ? undefined : changed?.short,
      note: noteLeads ? entry.note ?? null : null,
      warning: (noteLeads && entry.note === 'no-agent') || undone !== null,
      raw,
      undone,
      noteText,
    };
  };
}

/** The files that refused a run's record, and when it ended. */
export interface UnrecordedRun {
  endedAt: string;
  files: readonly string[];
}

export function useUnrecordedText(): (unrecorded: UnrecordedRun) => string {
  const t = useTranslations('automations');
  const locale = useLocale();
  return (unrecorded) => unrecorded.files.map((file) =>
    t(file.endsWith('.jsonl') ? 'unrecorded.ledger' : 'unrecorded.schedule', { time: automationDate(locale, unrecorded.endedAt), file })).join(' ');
}

export function AutomationUnrecorded({ unrecorded }: { unrecorded: readonly UnrecordedRun[] }) {
  const text = useUnrecordedText();
  if (unrecorded.length === 0) return null;
  return <p data-testid="automations-unrecorded" role="status" className={cn('break-words text-body', WARNING_INK)}>
    {unrecorded.map(text).join(' ')}
  </p>;
}

export function AutomationHistoryHeading({ name, onShowAll }: { name: string | null; onShowAll: () => void }) {
  const t = useTranslations('automations');
  return <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
    <h2 id="automations-run-ledger-title" className={cn(listStyles.panelTitle, 'min-w-0 break-words')}>
      {t('historyTitle')}
      {name ? <span className="font-normal text-[color:var(--color-text-tertiary)]"> · {name}</span> : null}
    </h2>
    {name ? <Chip size="md" hoverInk="strong" hoverSurface="lift" onClick={onShowAll} data-testid="automations-history-all">{t('showAll')}</Chip> : null}
  </div>;
}

/** A line of Run history: any pass, or a map check, which has its own record. */
export type HistoryRun = RoundPassEntry | MapCheckRun;

/** The Mac slept over a due time: a line of the ledger, and no run. */
export const isGap = (run: HistoryRun) => 'outcome' in run && run.outcome === 'asleep';

const NO_ENTRIES: readonly RoundPassEntry[] = [];

export function AutomationRunHistory({ entries, named, landedRunId = null, ledger = NO_ENTRIES, onUndoRecheck }: {
  entries: readonly HistoryRun[];
  named: boolean;
  landedRunId?: string | null;
  /** The whole ledger, where a recheck run finds the lines that undid it. */
  ledger?: readonly RoundPassEntry[];
  onUndoRecheck?: RoundsRunnerValue['undoRecheck'];
}) {
  const t = useTranslations('automations');
  const recent = runsNewestFirst(entries.filter((entry) => !isGap(entry)));
  const landedIndex = landedRunId ? recent.findIndex((entry) => entry.id === landedRunId) : -1;
  const [shown, setShown] = useState(() => Math.max(RUNS_PER_PAGE, Math.ceil((landedIndex + 1) / RUNS_PER_PAGE) * RUNS_PER_PAGE));
  const landOn = useLandOnce();
  if (recent.length === 0) return <p className="text-body text-[color:var(--color-text-tertiary)]">{t('noRuns')}</p>;
  const more = recent.length - shown;
  const nameless = recent.find((entry) => !('end' in entry) && isForWantOfName(entry.recheck?.hold));
  return (
    <div className="flex flex-col gap-2">
      <ol data-testid="automations-history" className="divide-y divide-[color:var(--color-divider)] border-y border-[color:var(--color-divider)]">
        {recent.slice(0, shown).map((entry, index) => {
          const place = { named, latest: index === 0, landOn: entry.id === landedRunId ? landOn : null };
          return 'end' in entry
            ? <MapCheckRunEntry key={entry.id} run={entry} {...place} />
            : <RunEntry key={entry.id} entry={entry} {...place} ledger={ledger} onUndoRecheck={onUndoRecheck} asksName={entry === nameless} />;
        })}
      </ol>
      {more > 0 ? <div>
        <button type="button" onClick={() => setShown((count) => count + RUNS_PER_PAGE)} data-testid="automations-history-more"
          className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong' })}>
          {t('showMoreRuns', { count: Math.min(more, RUNS_PER_PAGE) })}
        </button>
      </div> : null}
    </div>
  );
}

interface RunPlace {
  named: boolean;
  latest: boolean;
  landOn: ((element: HTMLElement | null) => void) | null;
}

function RunFrame({ run, outcome, named, latest, landOn, children }: RunPlace & {
  run: Pick<HistoryRun, 'id' | 'roundName' | 'endedAt'>;
  outcome: string;
  children: ReactNode;
}) {
  const locale = useLocale();
  return (
    <li data-testid={latest ? 'automations-last-run' : undefined} data-run-id={run.id} ref={landOn ?? undefined}
      tabIndex={landOn ? -1 : undefined} data-landed={landOn ? '' : undefined} className={cn('py-4', landOn && cn(LANDED, '-mx-3 px-3'))}>
      <div className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {named && run.roundName ? <span className="min-w-0 truncate text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{run.roundName}</span> : null}
        <span className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{outcome}</span>
        <time dateTime={run.endedAt} className="text-label text-[color:var(--color-text-tertiary)]">{automationDate(locale, run.endedAt)}</time>
      </div>
      {children}
    </li>
  );
}

function MapCheckRunEntry({ run, ...place }: RunPlace & { run: MapCheckRun }) {
  const tFailure = useTranslations('agentTalk.trouble');
  const said = useMapCheckSentences()(selectMapCheckOutcome(run));
  return (
    <RunFrame run={run} outcome={said.outcome} {...place}>
      <p className="break-words text-body text-[color:var(--color-text-secondary)]">{said.result}</p>
      <FailureDetails label={tFailure('details')} raw={said.raw} className="mt-1" />
      {said.notes.map((note) => <p key={note} className="mt-1 break-words text-body text-[color:var(--color-text-tertiary)]">{note}</p>)}
    </RunFrame>
  );
}

function RunEntry({ entry, named, latest, landOn, ledger, onUndoRecheck, asksName }: RunPlace & {
  entry: RoundPassEntry;
  asksName: boolean;
  ledger: readonly RoundPassEntry[];
  onUndoRecheck?: RoundsRunnerValue['undoRecheck'];
}) {
  const t = useTranslations('automations');
  const tFailure = useTranslations('agentTalk.trouble');
  const locale = useLocale();
  const outcomeLabel = useOutcomeLabel();
  const lead = useRunLead()(entry);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsTitleId = useId();
  const tools = entry.refused.length > 0 || entry.called.length > 0;
  return (
    <RunFrame run={entry} outcome={outcomeLabel(entry.outcome)} named={named} latest={latest} landOn={landOn}>
      <p data-run-note={lead.note ?? undefined} className={cn('break-words text-body', lead.warning ? WARNING_INK : 'text-[color:var(--color-text-secondary)]')}>{lead.text}</p>
      <FailureDetails label={tFailure('details')} raw={lead.raw} className="mt-1" />
      {asksName ? <NameForRuns /> : null}
      {entry.recheck ? <RecheckRunLines recheck={entry.recheck} /> : null}
      {entry.recheck && onUndoRecheck ? <RecheckResults entry={entry} recheck={entry.recheck} ledger={ledger} onUndo={onUndoRecheck} /> : null}
      {entry.leftAsIs?.length ? <p data-testid="automations-left-as-is" className="mt-2 break-words text-body text-[color:var(--color-text-tertiary)]">
        {entry.leftAsIs.map((page) => t('leftAsIs', { page })).join(' ')}
      </p> : null}
      {entry.stale.length > 0 || entry.written.length > 0 ? <dl className="mt-3 space-y-2">
        {entry.stale.length > 0 ? <FileGroup label={t('staleLabel')} paths={entry.stale} /> : null}
        {entry.written.length > 0 ? <FileGroup label={t('writtenLabel')} paths={entry.written} /> : null}
      </dl> : null}
      {lead.noteText && !lead.note ? <p data-run-note={entry.note} className={cn('mt-2 break-words text-body', entry.note === 'no-agent' ? WARNING_INK : 'text-[color:var(--color-text-tertiary)]')}>{lead.noteText}</p> : null}
      {latest && (entry.note === 'no-agent' || isOfTheAccount(entry.summary)) ? <div className="mt-2">
        <Link {...DESTINATION_ADDRESS.agents} className={controlClass({ shape: 'link', size: 'lg', tone: 'accent' })}>{t('openAgents')}</Link>
      </div> : null}
      {entry.refused.length > 0 ? <p className="mt-2 text-body text-[color:var(--color-text-secondary)]">{t('blockedActions', { count: entry.refused.length })}</p> : null}
      {tools ? <div className="mt-2">
        <Chip size="md" hoverInk="strong" hoverSurface="lift" onClick={() => setToolsOpen(true)} data-testid="automations-tool-activity">
          {t('toolActivity')}
        </Chip>
        <Dialog open={toolsOpen} onClose={() => setToolsOpen(false)} labelledBy={toolsTitleId} size="md" testId="automations-tool-activity-dialog">
          <DialogHeading id={toolsTitleId} onClose={() => setToolsOpen(false)}
            subtitle={`${entry.roundName ? `${entry.roundName} · ` : ''}${automationDate(locale, entry.endedAt)}`}>
            {t('toolActivity')}
          </DialogHeading>
          <DialogBody className="mt-4 space-y-2">
            {entry.refused.length > 0 ? <p className="break-words text-body text-[color:var(--color-text-secondary)]">{t('refused', { tools: entry.refused.join(', ') })}</p> : null}
            {entry.called.length > 0 ? <p className="break-words text-body text-[color:var(--color-text-tertiary)]">{t('called', { tools: entry.called.join(', ') })}</p> : null}
          </DialogBody>
        </Dialog>
      </div> : null}
    </RunFrame>
  );
}

function DialogHeading({ id, subtitle, onClose, children }: { id: string; subtitle: string; onClose: () => void; children: ReactNode }) {
  const t = useTranslations('automations');
  return <div className="flex items-start gap-3">
    <div className="min-w-0 flex-1">
      <h2 id={id} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{children}</h2>
      <p className="mt-1 break-words text-body text-[color:var(--color-text-tertiary)]">{subtitle}</p>
    </div>
    <CloseButton label={t('close')} onClick={onClose} className="-mr-1 -mt-1 flex-none" />
  </div>;
}

function FileGroup({ label, paths }: { label: string; paths: readonly string[] }) {
  const pageText = useTranslations('library.rounds');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <dt className="text-body text-[color:var(--color-text-tertiary)]">{label}</dt>
      {paths.map((path) => {
        const isSource = path.startsWith('sources/');
        const name = isSource ? path : path.replace(/\.md$/, '').replace(/^wiki\//, '');
        return <dd key={path} className="min-w-0 max-w-full">
          <Link {...runFileAddress(path)}
            aria-label={isSource ? pageText('ledger.openSource', { source: name }) : path.startsWith('wiki/') ? pageText('since.openPage', { page: name }) : undefined}
            className={controlClass({ shape: 'chip', size: 'lg', tone: 'secondary', hoverInk: 'strong', hoverSurface: 'lift', hoverBorder: 'strong', className: 'max-w-full break-all' })}>
            <FileText size={ICON_SIZE.sm} className="flex-none" aria-hidden />{name}
          </Link>
        </dd>;
      })}
    </div>
  );
}
