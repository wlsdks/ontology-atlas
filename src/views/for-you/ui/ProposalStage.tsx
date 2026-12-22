import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveProposal, HarnessImproveWriteError } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { forYouWaitingSince, waitAge, type ForYouHarnessRow, type ForYouRow } from '../model/for-you-row';
import { costLineOf, evidenceCountOf, evidenceFigure, formatBytes, keepRefusalOf, kindTitle, MEMORY_INDEX_FILE, problemOf, ruleOf, type ImproveT } from './harness-text';
import { FactRows, KEYED, KeyMark, MONO, PRIMARY, SECONDARY, StageAct, StageAsk, StageCard, StageHead, StageInset, TERTIARY, type Fact } from './stage-parts';

/** The second answer: a filled plane with no edge, so the primary button stays the only one that stands out. */
const QUIET_BUTTON =
  'border-transparent bg-[color:var(--color-overlay-3)] shadow-none hover:border-transparent hover:bg-[color:var(--color-border-strong)] active:shadow-none';

/** A Keep pressed here: which proposal is being kept, and why each refused one was not. */
export interface ForYouKeepState {
  keeping: HarnessImproveKind | null;
  refused: ReadonlyMap<HarnessImproveKind, HarnessImproveWriteError | null>;
}

interface ProposalStageProps {
  row: ForYouHarnessRow;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  /** Not now; absent where the page cannot set a proposal aside. */
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  /** Improve's Keep; absent where Improve would not offer it, so the stage opens Improve. */
  onKeep?: (proposal: HarnessImproveProposal) => void;
  keepState: ForYouKeepState;
  /** Claude Code's memory folder, named on the new file; `null` when Improve has not said. */
  memoryPath: string | null;
}

/** A Claude Code memory note to keep or put off: the note itself, what was found and where, what it costs. */
export function ProposalStage({ row, nowMs, onOpen, onNotNow, onKeep, keepState, memoryPath }: ProposalStageProps) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const locale = useLocale();
  const format = useFormatter();
  const { proposal } = row;
  const { kind } = proposal;
  const since = forYouWaitingSince(row);
  const refused = keepState.refused.has(kind) ? { error: keepState.refused.get(kind) ?? null } : null;
  const { learning } = proposal;
  const facts: Fact[] = [
    { id: 'cost', label: tImprove('board.axis.window'), value: costLineOf(t, tImprove, proposal, locale) },
    {
      id: 'also',
      label: t('fact.also'),
      value: (
        <span data-testid="for-you-bytes" className={TERTIARY}>
          <span className={cn(MONO, SECONDARY)}>{MEMORY_INDEX_FILE}</span> {tImprove('detail.indexLine')} · {t('fact.bytes', { bytes: formatBytes(proposal.bytesAdded, locale) })}
        </span>
      ),
    },
    ...(learning
      ? [{
          id: 'learning',
          label: tImprove('info.startingPoint.title'),
          value: tImprove('learning.hint', { n: Math.max(0, learning.total - learning.count), date: format.dateTime(new Date(learning.afterAtMs), { month: 'short', day: 'numeric' }) }),
        }]
      : []),
  ];
  return (
    <StageCard
      head={
        <StageHead glyph="harness" name={t('groupHarness')}>
          {since === null ? null : <span className="flex-none">{t('ago', { age: waitAge(Math.max(0, nowMs - since), locale) })}</span>}
        </StageHead>
      }
      foot={
        <div className="flex flex-col gap-3">
          <StageAct
            testId="for-you-yes"
            action={
              onKeep ? (
                <Button
                  variant="primary"
                  size="sm"
                  className={KEYED}
                  data-testid="for-you-action"
                  data-action="keep"
                  data-kind={kind}
                  disabled={keepState.keeping !== null}
                  // The press keeps the proposal this button was drawn for; a double click's second press keeps nothing.
                  onClick={(event) => {
                    if (event.detail <= 1) onKeep(proposal);
                  }}
                >
                  {t('action.keep')}
                  <KeyMark>↵</KeyMark>
                </Button>
              ) : (
                <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" data-action="improve" onClick={() => onOpen(row)}>
                  {t('action.improve')}
                  <KeyMark>↵</KeyMark>
                </Button>
              )
            }
          >
            {t(onKeep ? 'consequence.keep' : 'consequence.improve')}
          </StageAct>
          {onNotNow ? (
            <StageAct
              testId="for-you-no"
              action={
                <Button variant="outline" size="sm" className={cn(QUIET_BUTTON, KEYED)} data-testid="for-you-not-now" disabled={keepState.keeping !== null} onClick={() => onNotNow(proposal)}>
                  {t('action.notNow')}
                  <KeyMark>N</KeyMark>
                </Button>
              }
            >
              {t('consequence.notNow')}
            </StageAct>
          ) : null}
          {refused ? (
            <p role="alert" data-testid="for-you-refused" className="break-keep text-body leading-body text-[color:var(--color-status-warning)]">
              {keepRefusalOf(tImprove, refused.error, proposal.file)}
            </p>
          ) : null}
          <p className="sr-only">{t(onKeep ? 'keys' : 'keysOpen')}</p>
        </div>
      }
    >
      <StageAsk>{t('decide.harness', { title: kindTitle(tImprove, kind) })}</StageAsk>
      <StageInset
        className="mb-6"
        label={
          <span data-testid="for-you-new-file" title={memoryPath ?? undefined}>
            <span className="font-mono">{proposal.file}</span> · {t('artifact.newFile')}
          </span>
        }
      >
        <p data-testid="for-you-rule" className={cn('break-keep text-reading leading-prose', PRIMARY)}>{ruleOf(tImprove, kind).body}</p>
      </StageInset>
      <p data-testid="for-you-evidence" className={cn('break-keep text-body leading-body', SECONDARY)}>{problemOf(tImprove, proposal, locale)}</p>
      <EvidenceRows proposal={proposal} t={tImprove} />
      <FactRows facts={facts} ruled className="mt-5" />
    </StageCard>
  );
}

/** Where the finding showed: each case with its figure as a bar against the largest listed. */
function EvidenceRows({ proposal, t }: { proposal: HarnessImproveProposal; t: ImproveT }) {
  const tForYou = useTranslations('forYou');
  const locale = useLocale();
  const format = useFormatter();
  const { evidence, kind } = proposal;
  if (evidence.length === 0) return null;
  const largest = Math.max(...evidence.map((row) => row.figure));
  return (
    <section className="mt-4">
      <h3 className={cn('mb-2 text-label leading-label font-[var(--font-weight-emphasis)]', SECONDARY)}>
        {t('evidence.title')}
        <span data-testid="for-you-evidence-count" className={cn('ml-2 font-normal tabular-nums', TERTIARY)}>
          {evidenceCountOf(tForYou, proposal)} · {t(`evidence.figure.${kind}`)}
        </span>
      </h3>
      <ul data-testid="for-you-evidence-sessions" className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] gap-x-5">
        {evidence.map((row) => (
          <li key={`${row.session8}-${row.atMs}-${row.agent ?? ''}`} className="col-span-4 grid grid-cols-subgrid items-center py-1.5">
            <span className={cn('text-body leading-body [overflow-wrap:anywhere]', SECONDARY, !row.agent && 'font-mono')}>{row.agent ?? row.session8}</span>
            <span className={cn('text-label leading-label whitespace-nowrap tabular-nums', TERTIARY)}>
              {format.dateTime(new Date(row.atMs), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
            </span>
            <span aria-hidden data-evidence-bar="" className="block h-1.25 rounded-micro bg-[color:var(--color-text-quaternary)]" style={{ width: `${largest > 0 ? (row.figure / largest) * 100 : 0}%` }} />
            <span className={cn('text-right text-body leading-body whitespace-nowrap tabular-nums', SECONDARY)}>{evidenceFigure(t, kind, row.figure, locale)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
