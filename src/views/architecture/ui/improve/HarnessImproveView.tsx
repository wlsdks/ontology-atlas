import { useState } from 'react';
import { useFormatter, useLocale, useNow, useTranslations } from 'use-intl';

import type { HarnessImprove } from '@/entities/harness-improve';
import {
  harnessImproveWriteError,
  setHarnessImproveEnabled,
  setHarnessImproveInterval,
  type HarnessImproveDismissMode,
  type HarnessImproveKeptRow,
  type HarnessImproveKind,
  type HarnessImproveNotice,
  type HarnessImproveProposal,
  type HarnessImproveState,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { Button, Disclosure } from '@/shared/ui';

import { formatBytes, formatMilliseconds, formatShare, partialLines, repositoryName } from '../../lib/improve-format';
import { ImproveInterval } from './ImproveInterval';
import { ImproveMemoryFolders } from './ImproveMemoryFolders';
import { ImproveInfo } from './ImprovePopover';
import { ImproveProposal, type ProposalOutcome } from './ImproveProposal';
import { ImproveRead } from './ImproveRead';
import { ImproveSince, type KeptUndoResult } from './ImproveSince';
import type { ImproveT } from './improve-text';

const PROSE = 'max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]';
const MINUTE_MS = 60_000;

/** A proposal pressed on this page, held where it stood after the next read drops it. */
interface Pinned {
  proposal: HarnessImproveProposal;
  outcome: ProposalOutcome;
  index: number;
}

function StatusLine({ state, t }: { state: HarnessImproveState; t: ImproveT }) {
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  const { kind, done, total, checkedAtMs } = state.status;
  const time = checkedAtMs === null ? '' : format.relativeTime(new Date(checkedAtMs), now);
  let text: string;
  switch (kind) {
    case 'checked':
      text = t('status.checked', { time });
      break;
    case 'nothing':
      text = t('status.nothing', { time });
      break;
    case 'checking':
    case 'paused':
      text = t(`status.${kind}`, { done, total });
      break;
    case 'unsupported':
      text = t('windows.body');
      break;
    default:
      text = t(`status.${kind}`);
  }
  return (
    <p role="status" data-testid="harness-improve-status" data-status={kind} className="text-body tabular-nums text-[color:var(--color-text-secondary)]">
      {text}
    </p>
  );
}

function NoticeLine({ notice, t }: { notice: HarnessImproveNotice; t: ImproveT }) {
  const locale = useLocale();
  if (notice.kind === 'slowHook') {
    return (
      <li>
        {t('noticed.slowHook', {
          hook: notice.hook,
          average: formatMilliseconds(notice.averageMs, locale),
          runs: notice.runs,
          share: formatShare(notice.share, locale),
        })}
      </li>
    );
  }
  return (
    <li>{t('noticed.overLimit', { lineLimit: notice.lineLimit, byteLimit: formatBytes(notice.byteLimit, locale), line: notice.line })}</li>
  );
}

/** The server's proposals with the ones pressed here put back where they stood. */
function displayed(proposals: HarnessImproveProposal[], pinned: ReadonlyMap<HarnessImproveKind, Pinned>) {
  const list: { proposal: HarnessImproveProposal; outcome: ProposalOutcome | null }[] = proposals.map((proposal) => {
    const held = pinned.get(proposal.kind);
    /* A refused Keep reads the fresh proposal; a kept one keeps its line until the page leaves. */
    return held && held.outcome.state !== 'refused' ? { proposal: held.proposal, outcome: held.outcome } : { proposal, outcome: held?.outcome ?? null };
  });
  const present = new Set(proposals.map((proposal) => proposal.kind));
  const gone = [...pinned.values()].filter((held) => !present.has(held.proposal.kind) && held.outcome.state !== 'refused');
  for (const held of gone.sort((a, b) => a.index - b.index)) {
    list.splice(Math.min(held.index, list.length), 0, { proposal: held.proposal, outcome: held.outcome });
  }
  return list;
}

function ImproveBody({ repoRoot, state, improve }: { repoRoot: string; state: HarnessImproveState; improve: HarnessImprove }) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const { actions } = improve;
  const [pinned, setPinned] = useState<ReadonlyMap<HarnessImproveKind, Pinned>>(new Map());
  const [busy, setBusy] = useState(false);
  const [tableUndo, setTableUndo] = useState<KeptUndoResult | null>(null);

  const pin = (held: Pinned) => setPinned((previous) => new Map(previous).set(held.proposal.kind, held));
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const keep = (proposal: HarnessImproveProposal, index: number) =>
    run(async () => {
      try {
        const row = await actions.keep(proposal.kind, locale);
        pin({ proposal, index, outcome: { state: 'kept', row, undoError: null, undoFailed: false } });
      } catch (error) {
        pin({ proposal, index, outcome: { state: 'refused', error: harnessImproveWriteError(error) } });
      }
    });

  /** Undo answers in the place it was pressed: the kept proposal, or the kept table's row. */
  const undo = (row: HarnessImproveKeptRow, from: 'proposal' | 'table') =>
    run(async () => {
      const held = [...pinned.values()].find((entry) => entry.outcome.state === 'kept' && entry.outcome.row.keepId === row.keepId);
      let error: ReturnType<typeof harnessImproveWriteError> = null;
      let failed = false;
      try {
        await actions.undo(row.keepId);
      } catch (thrown) {
        error = harnessImproveWriteError(thrown);
        failed = error !== 'noteEdited';
      }
      if (held) {
        pin({
          ...held,
          outcome: failed
            ? { state: 'kept', row, undoError: error, undoFailed: true }
            : { state: 'undone', file: row.file, noteEdited: error === 'noteEdited' },
        });
      }
      setTableUndo(from === 'table' && (failed || error === 'noteEdited') ? { keepId: row.keepId, error } : null);
    });

  const dismiss = (kind: HarnessImproveKind, mode: HarnessImproveDismissMode) =>
    run(() => actions.dismiss(kind, mode).catch(() => undefined));

  const needsFolder = state.memoryFolders.length > 1 && !state.memoryFolders.some((folder) => folder.chosen);
  const checked = state.status.checkedAtMs !== null;
  const empty =
    checked && state.read.sessions + state.read.subagents === 0 && state.read.notes === 0 && state.proposals.length === 0;
  const list = displayed(state.proposals, pinned);
  const looked = [...state.read.folders, ...(state.read.memoryPath ? [state.read.memoryPath] : [])];

  return (
    <>
      {state.partial.length > 0 ? (
        <ul className="flex flex-col gap-1" data-testid="harness-improve-partial">
          {partialLines(state.partial).map(({ reason, count }) => (
            <li key={reason} className={PROSE}>{t('partial.body', { count, reason: t(`reason.${reason}`) })}</li>
          ))}
        </ul>
      ) : null}
      {state.managed ? <p className={PROSE} data-testid="harness-improve-managed">{t('managed.body')}</p> : null}

      {empty ? (
        <section className="flex flex-col gap-1.5" data-testid="harness-improve-empty">
          <h3 className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('empty.title')}</h3>
          <p className={PROSE}>{t('empty.body', { paths: new Intl.ListFormat(locale, { type: 'conjunction' }).format(looked) })}</p>
        </section>
      ) : needsFolder ? (
        <ImproveMemoryFolders folders={state.memoryFolders} busy={busy} onChoose={(id) => void run(() => actions.chooseMemoryFolder(id))} />
      ) : list.length > 0 ? (
        <section aria-label={t('stage.title')} className="flex flex-col">
          <ul className="flex flex-col" data-testid="harness-improve-proposals">
            {list.map(({ proposal, outcome }, index) => (
              <ImproveProposal
                key={proposal.kind}
                proposal={proposal}
                outcome={outcome}
                managed={state.managed}
                repoName={repositoryName(repoRoot)}
                defaultOpen={index === 0}
                busy={busy}
                onKeep={() => void keep(proposal, index)}
                onUndo={(row) => void undo(row, 'proposal')}
                onDismiss={(mode) => void dismiss(proposal.kind, mode)}
              />
            ))}
          </ul>
          {state.moreCount > 0 ? (
            <p className="pt-2 text-label text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-more">
              {t('proposal.more', { count: state.moreCount })}
            </p>
          ) : null}
        </section>
      ) : null}

      {state.notices.length > 0 ? (
        <Disclosure summary={t('noticed.title')} summaryTestId="harness-improve-notices">
          <ul className="flex flex-col gap-1 pl-7 pt-2 text-body text-[color:var(--color-text-secondary)]">
            {state.notices.map((notice, index) => (
              <NoticeLine key={`${notice.kind}-${index}`} notice={notice} t={t} />
            ))}
          </ul>
        </Disclosure>
      ) : null}

      {checked && !empty ? (
        <ImproveSince state={state} busy={busy} undoResult={tableUndo} onUndo={(row) => void undo(row, 'table')} />
      ) : null}

      <ImproveRead
        state={state}
        busy={busy}
        showNotice={checked}
        onRestore={(kind) => void run(() => actions.restore(kind).catch(() => undefined))}
        onChooseFolder={(id) => void run(() => actions.chooseMemoryFolder(id).catch(() => undefined))}
      />
    </>
  );
}

/**
 * Improve: what the background check found in this repository's Claude Code memory and sessions,
 * up to three changes to keep, and what kept changes did since the first check. A check's end
 * re-reads this page and nothing else: no toast, card or notification announces it.
 */
export function HarnessImproveView({ repoRoot, improve }: { repoRoot: string; improve: HarnessImprove }) {
  const t = useTranslations('harnessImprove');
  const th = useTranslations('harness');
  const { load, actions } = improve;
  const state = load.status === 'ready' ? load.state : null;
  const unsupported = state?.status.kind === 'unsupported';
  const canCheck = state !== null && !unsupported && state.status.kind !== 'checking';
  return (
    <div data-testid="harness-improve" data-load={load.status} className="flex flex-col gap-8 pb-4">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('stage.title')}</h2>
          <ImproveInfo title={t('info.howChecks.title')} testId="harness-improve-info-checks">
            <p>{t('info.howChecks.body')}</p>
          </ImproveInfo>
        </div>
        {state ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <StatusLine state={state} t={t} />
            {unsupported ? null : (
              <ImproveInterval
                interval={state.read.interval}
                enabled={state.read.enabled}
                canCheck={canCheck}
                onSwitch={async (enabled) => {
                  try {
                    await setHarnessImproveEnabled(enabled);
                  } finally {
                    actions.reload();
                  }
                }}
                onChoose={async (interval) => {
                  try {
                    await setHarnessImproveInterval(interval);
                  } finally {
                    actions.reload();
                  }
                }}
                onCheckNow={() => void actions.checkNow().catch(() => undefined)}
              />
            )}
          </div>
        ) : null}
      </header>
      {load.status === 'failed' ? (
        <div className="flex flex-col items-start gap-3" data-testid="harness-improve-failed">
          <p className={PROSE}>{th('failedBody', { path: repoRoot })}</p>
          <Button variant="outline" size="sm" onClick={actions.reload}>{th('retry')}</Button>
        </div>
      ) : state && !unsupported ? (
        <ImproveBody repoRoot={repoRoot} state={state} improve={improve} />
      ) : null}
    </div>
  );
}
