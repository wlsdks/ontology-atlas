import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import type { HarnessImprove } from '@/entities/harness-improve';
import {
  harnessImproveWriteError,
  type HarnessImproveDismissMode,
  type HarnessImproveKeptRow,
  type HarnessImproveKind,
  type HarnessImproveNotice,
  type HarnessImproveProposal,
  type HarnessImproveState,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { Button, Disclosure } from '@/shared/ui';

import { HARNESS_COLUMNS } from '../harness-frame';
import { formatBytes, formatMilliseconds, formatShare, repositoryName } from '../../lib/improve-format';
import { ImproveBefore, ImproveLooksFor } from './ImproveBefore';
import { ImproveMemoryFolders } from './ImproveMemoryFolders';
import { ImproveInfo } from './ImprovePopover';
import { ImproveProposal, type ProposalOutcome } from './ImproveProposal';
import { ImproveRead } from './ImproveRead';
import { ImproveSince, ImproveSinceBefore, type KeptUndoResult } from './ImproveSince';
import { ImproveStatus } from './ImproveStatus';
import type { ImproveT } from './improve-text';

const PROSE = 'max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]';

/** A proposal pressed on this page, held where it stood after the next read drops it. */
interface Pinned {
  proposal: HarnessImproveProposal;
  outcome: ProposalOutcome;
  index: number;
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

/** The left column's title with how a check works behind its (i). */
function Title({ children, t }: { children: ReactNode; t: ImproveT }) {
  return (
    <div className="flex items-center gap-1.5">
      <h2 className="text-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" data-testid="harness-improve-title">
        {children}
      </h2>
      <ImproveInfo title={t('info.howChecks.title')} testId="harness-improve-info-checks">
        <p>{t('info.howChecks.body')}</p>
      </ImproveInfo>
    </div>
  );
}

function ImproveBody({
  repoRoot,
  state,
  improve,
  onNoticeRendered,
}: {
  repoRoot: string;
  state: HarnessImproveState;
  improve: HarnessImprove;
  onNoticeRendered: (() => void) | null;
}) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const { actions } = improve;
  const [pinned, setPinned] = useState<ReadonlyMap<HarnessImproveKind, Pinned>>(new Map());
  const [busy, setBusy] = useState(false);
  const [tableUndo, setTableUndo] = useState<KeptUndoResult | null>(null);
  /* Opened or closed by a press; otherwise the first proposal still waiting is the open one. */
  const [opened, setOpened] = useState<ReadonlySet<HarnessImproveKind>>(new Set());
  const [closed, setClosed] = useState<ReadonlySet<HarnessImproveKind>>(new Set());

  const pin = (held: Pinned) => setPinned((previous) => new Map(previous).set(held.proposal.kind, held));
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const list = displayed(state.proposals, pinned);
  const waiting = list.filter((entry) => entry.outcome === null || entry.outcome.state === 'refused');
  const firstWaiting = waiting[0]?.proposal.kind ?? null;
  const isOpen = (kind: HarnessImproveKind) => opened.has(kind) || (kind === firstWaiting && !closed.has(kind));
  const toggle = (kind: HarnessImproveKind, open: boolean) => {
    setOpened((previous) => {
      const next = new Set(previous);
      if (open) next.delete(kind);
      else next.add(kind);
      return next;
    });
    setClosed((previous) => {
      const next = new Set(previous);
      if (open) next.add(kind);
      else next.delete(kind);
      return next;
    });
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

  /** Undo answers in the place it was pressed: the kept proposal, or the kept list's row. */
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

  const status = (bare: boolean) => (
    <ImproveStatus state={state} bare={bare} t={t} onChanged={actions.reload} onCheckNow={() => void actions.checkNow().catch(() => undefined)} />
  );
  const restore = (kind: HarnessImproveKind) => void run(() => actions.restore(kind).catch(() => undefined));
  const chooseFolder = (id: string) => void run(() => actions.chooseMemoryFolder(id).catch(() => undefined));

  if (state.status.kind === 'unsupported') {
    return (
      <div className="flex flex-col gap-4">
        <Title t={t}>{t('stage.title')}</Title>
        {status(false)}
      </div>
    );
  }

  if (state.status.checkedAtMs === null) {
    return (
      <>
        <div className="flex min-w-0 flex-col gap-4">
          <Title t={t}>{t('before.title')}</Title>
          <ImproveBefore status={status(true)} onNoticeRendered={onNoticeRendered} t={t} />
        </div>
        <ImproveSinceBefore />
      </>
    );
  }

  const needsFolder = state.memoryFolders.length > 1 && !state.memoryFolders.some((folder) => folder.chosen);
  const empty = state.read.sessions + state.read.subagents === 0 && state.read.notes === 0 && state.proposals.length === 0;
  /* Nothing read yet only because every session found is still being written. */
  const onlyRunning = empty && state.read.waitingSessions + state.read.waitingSubagents > 0;
  const looked = [...state.read.folders, ...(state.read.memoryPath ? [state.read.memoryPath] : [])];
  const nothing = !empty && !needsFolder && waiting.length === 0;
  /* The rank each proposal still waiting shows under, for the weekly row it stands on. */
  const ranks = new Map(
    list.flatMap(({ proposal, outcome }, index) => (outcome === null || outcome.state === 'refused' ? [[proposal.kind, index + 1] as const] : [])),
  );
  /* What keeping the top proposal still waiting would add to the memory read at session start. */
  const top = waiting[0];
  const topRank = top ? ranks.get(top.proposal.kind) : undefined;
  const next = top && topRank !== undefined && !state.managed && !needsFolder ? { rank: topRank, bytes: top.proposal.bytesAdded } : null;
  const title = onlyRunning ? t('empty.waitingTitle') : empty ? t('empty.title') : waiting.length > 0 ? t('stage.proposals', { count: waiting.length }) : t('stage.nothing');

  return (
    <>
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Title t={t}>{title}</Title>
          {waiting.length > 0 && !needsFolder ? <p className={PROSE}>{t('stage.lead')}</p> : null}
        </div>
        {status(false)}

        {state.managed ? <p className={PROSE} data-testid="harness-improve-managed">{t('managed.body')}</p> : null}

        {empty ? (
          <p className={PROSE} data-testid="harness-improve-empty">
            {t(onlyRunning ? 'empty.waitingBody' : 'empty.body', {
              paths: new Intl.ListFormat(locale, { type: 'conjunction' }).format(looked),
            })}
          </p>
        ) : needsFolder ? (
          <ImproveMemoryFolders folders={state.memoryFolders} busy={busy} onChoose={chooseFolder} />
        ) : list.length > 0 ? (
          <section aria-label={t('stage.title')} className="flex flex-col gap-3">
            <ol className="flex flex-col border-t border-[color:var(--color-border-soft)]" data-testid="harness-improve-proposals">
              {list.map(({ proposal, outcome }, index) => {
                const open = isOpen(proposal.kind);
                return (
                  <ImproveProposal
                    key={proposal.kind}
                    proposal={proposal}
                    rank={index + 1}
                    outcome={outcome}
                    managed={state.managed}
                    repoName={repositoryName(repoRoot)}
                    open={open}
                    busy={busy}
                    onToggle={() => toggle(proposal.kind, open)}
                    onKeep={() => void keep(proposal, index)}
                    onUndo={(row) => void undo(row, 'proposal')}
                    onDismiss={(mode) => void dismiss(proposal.kind, mode)}
                  />
                );
              })}
            </ol>
            {state.moreCount > 0 ? (
              <p className="text-label text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-more">
                {t('proposal.more', { count: state.moreCount })}
              </p>
            ) : null}
          </section>
        ) : null}

        {nothing ? <div className="pt-4"><ImproveLooksFor t={t} /></div> : null}

        <div className="flex flex-col items-start gap-3 pt-4">
          {state.notices.length > 0 ? (
            <Disclosure summary={t('noticed.title')} summaryTestId="harness-improve-notices">
              <ul className="flex flex-col gap-1 pl-7 pt-2 text-body text-[color:var(--color-text-secondary)]">
                {state.notices.map((notice, index) => (
                  <NoticeLine key={`${notice.kind}-${index}`} notice={notice} t={t} />
                ))}
              </ul>
            </Disclosure>
          ) : null}
          <ImproveRead state={state} busy={busy} onRestore={restore} onChooseFolder={chooseFolder} />
        </div>
      </div>
      {empty ? null : (
        <ImproveSince
          state={state}
          ranks={needsFolder ? new Map() : ranks}
          next={next}
          busy={busy}
          undoResult={tableUndo}
          onUndo={(row) => void undo(row, 'table')}
        />
      )}
    </>
  );
}

/**
 * Improve: what the background check found in this repository's Claude Code memory and sessions,
 * up to three changes to keep on the left, and what kept changes did since the first check on the
 * right. It draws no page header and no scroller of its own: the Harness tab panel around it is
 * the one scroller, and the right column sticks in it while it fits. A check's end re-reads this
 * view and nothing else: no toast, card or notification announces it. `onNoticeRendered` is called
 * once the not-checked block has painted the first-check notice, which lets the first check start.
 */
export function HarnessImproveView({
  repoRoot,
  improve,
  onNoticeRendered = null,
}: {
  repoRoot: string;
  improve: HarnessImprove;
  onNoticeRendered?: (() => void) | null;
}) {
  const th = useTranslations('harness');
  const { load, actions } = improve;
  return (
    <div data-testid="harness-improve" data-load={load.status} className={HARNESS_COLUMNS}>
      {load.status === 'failed' ? (
        <div className="flex flex-col items-start gap-3" data-testid="harness-improve-failed">
          <p className={PROSE}>{th('failedBody', { path: repoRoot })}</p>
          <Button variant="outline" size="sm" onClick={actions.reload}>{th('retry')}</Button>
        </div>
      ) : load.status === 'ready' ? (
        <ImproveBody repoRoot={repoRoot} state={load.state} improve={improve} onNoticeRendered={onNoticeRendered} />
      ) : null}
    </div>
  );
}
