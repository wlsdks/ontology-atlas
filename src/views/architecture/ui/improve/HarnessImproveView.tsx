import { createPortal } from 'react-dom';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useFormatter, useLocale, useNow, useTranslations } from 'use-intl';

import type { HarnessImprove } from '@/entities/harness-improve';
import {
  harnessImproveWriteError,
  type HarnessImproveDismissMode,
  type HarnessImproveKeptRow,
  type HarnessImproveKind,
  type HarnessImproveNotice,
  type HarnessImproveProposal,
  type HarnessImproveState,
  type HarnessImproveWriteError,
} from '@/shared/lib/harness-improve/tauri-harness-improve';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { cn } from '@/shared/lib/cn';
import { Button, Disclosure, useToast } from '@/shared/ui';
import { HARNESS_ROWS, HarnessInspector, HarnessListPane, HarnessPanes, InspectorLayout } from '@/widgets/harness-setup';
import { StateDot, type StateTone } from '@/shared/ui/measure';

import { checkedAgoMs, formatBytes, formatMilliseconds, formatShare, nextCheckHours, repositoryName } from '../../lib/improve-format';
import { improveBoard, type Board } from './improve-board';
import { ImproveBoard, rowKey, type BoardKey } from './ImproveBoard';
import { CheckProgress, FirstCheckFacts, LastCheckPanel } from './improve-check-panels';
import { intervalHours } from './ImproveHeaderActions';
import { ImproveKeptDetail } from './ImproveKeptDetail';
import { ImproveMemoryFolders } from './ImproveMemoryFolders';
import { ImproveInfo } from './ImprovePopover';
import { ImproveProposalDetail } from './ImproveProposalDetail';
import { ImproveRead } from './ImproveRead';
import { ImproveWeekly } from './ImproveWeekly';
import { writeErrorText, type ImproveT } from './improve-text';
import { useFocusAfterWrite } from './use-focus-after-write';

const PROSE = 'max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]';
const MINUTE_MS = 60_000;

/** A check at work reads as live; every other state is a settled fact with a filled, quiet dot. */
const STATUS_TONE: Readonly<Record<HarnessImproveState['status']['kind'], StateTone>> = {
  never: 'rest',
  checked: 'rest',
  nothing: 'rest',
  checking: 'live',
  paused: 'rest',
  due: 'rest',
  off: 'rest',
  unsupported: 'rest',
};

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
  return <li>{t('noticed.overLimit', { lineLimit: notice.lineLimit, byteLimit: formatBytes(notice.byteLimit, locale), line: notice.line })}</li>;
}

/** The left column's title with how a check works behind its one (i). */
function Title({ children, t }: { children: ReactNode; t: ImproveT }) {
  return (
    <div className="flex items-center gap-1.5">
      <h2 className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]" data-testid="harness-improve-title">
        {children}
      </h2>
      <ImproveInfo title={t('info.howChecks.title')} testId="harness-improve-info-checks">
        <p>{t('info.howChecks.body')}</p>
      </ImproveInfo>
    </div>
  );
}

/**
 * The status strip: a dot and the facts of the check, `·`-separated. A finished check names when
 * it ended against a clock that ticks once a minute (anything under a minute, or past that clock,
 * reads as just now); the sessions still running and when the next check can start follow in
 * tertiary ink. A running check adds its progress bar. After the first check it is the title bar's
 * fact (`inBar`), in tertiary ink; before it, a line under the tab's lead.
 */
export function ImproveStatusStrip({ state, inBar = false }: { state: HarnessImproveState; inBar?: boolean }) {
  const t = useTranslations('harnessImprove');
  return <StatusStrip state={state} inBar={inBar} t={t} />;
}

function StatusStrip({ state, inBar = false, t }: { state: HarnessImproveState; inBar?: boolean; t: ImproveT }) {
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  const { kind, done, total, checkedAtMs } = state.status;
  const finished = (kind === 'checked' || kind === 'nothing') && checkedAtMs !== null;
  const words = (() => {
    if (finished) {
      const ago = checkedAgoMs(checkedAtMs, now.getTime());
      const checked = ago === null ? t('status.checkedJustNow') : t('status.checked', { time: format.relativeTime(new Date(checkedAtMs), now) });
      return [checked, t('status.read', { count: state.read.sessions })].join(' · ');
    }
    if (kind === 'checking' || kind === 'paused') return t(`status.${kind}`, { done, total });
    if (kind === 'unsupported') return t('windows.body');
    if (kind === 'off' && state.status.offReason === 'newerSettings') return t('status.offNewerSettings');
    if (kind === 'off' && state.status.offReason === 'newerHistory') return t('status.offNewerHistory');
    if (kind === 'off' && state.status.offReason === 'consentNotSaved') return t('status.offConsentNotSaved');
    if (kind === 'off' && state.status.offReason === 'damagedSettings') return t('status.offDamagedSettings');
    if (kind === 'off' && state.status.offReason === 'unreadSettings') return t('status.offUnreadSettings');
    return t(`status.${kind}`);
  })();
  const after = finished
    ? [
        ...(state.read.waitingSessions > 0 ? [t('status.waitingSessions', { count: state.read.waitingSessions })] : []),
        ...(kind === 'nothing' && state.read.enabled ? [t('status.next', { hours: nextCheckHours(checkedAtMs, now.getTime(), intervalHours(state.read.interval)) })] : []),
      ]
    : [];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="harness-improve-status-row">
      <p
        role="status"
        data-testid="harness-improve-status"
        data-status={kind}
        className={cn('min-w-0 text-body tabular-nums', inBar ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-secondary)]')}
      >
        <StateDot tone={STATUS_TONE[kind]}>
          <span>{words}</span>
        </StateDot>
      </p>
      {after.length > 0 ? (
        <>
          <span aria-hidden className="text-body text-[color:var(--color-text-tertiary)]">·</span>
          <p data-testid="harness-improve-waiting" className="min-w-0 text-body tabular-nums text-[color:var(--color-text-tertiary)]">
            {after.join(' · ')}
          </p>
        </>
      ) : null}
      {kind === 'checking' || kind === 'paused' ? <CheckProgress done={done} total={total} className="w-64 max-w-full" /> : null}
    </div>
  );
}

/** The first proposal, or else no selection; a chosen key holds while its row is on the board. */
function resolveSelection(board: Board, chosen: BoardKey | null): BoardKey | null {
  const keys = board.groups.flatMap((group) => group.rows.map(rowKey)).filter((key): key is BoardKey => key !== null);
  if (chosen && keys.includes(chosen)) return chosen;
  return keys.find((key) => key.startsWith('proposal:')) ?? null;
}

function ImproveBody({
  listSeat,
  isStatusAway,
  repoRoot,
  state,
  improve,
  onNoticeRendered,
}: {
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat: HTMLElement | null;
  /** The title bar has no room for what the last check read, so the list says it. */
  isStatusAway: boolean;
  repoRoot: string;
  state: HarnessImproveState;
  improve: HarnessImprove;
  onNoticeRendered: (() => void) | null;
}) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const { actions } = improve;
  const [chosen, setChosen] = useArrivalMemory<BoardKey | null>(`${repoRoot}:harness-improve-row`, null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<ReadonlyMap<HarnessImproveKind, HarnessImproveWriteError | null>>(new Map());
  const [undoFailed, setUndoFailed] = useState<ReadonlyMap<string, HarnessImproveWriteError | null>>(new Map());
  const [undone, setUndone] = useState<{ file: string; noteEdited: boolean } | null>(null);

  const column = useRef<HTMLDivElement>(null);
  // The list stands first: what is open here was chosen by the page, not by the person.
  const list = useFoldedList(false, HARNESS_ROWS, { readsUnchosen: true });
  const listId = useId();
  const weeklyId = useId();
  const holdFocus = useFocusAfterWrite({ column, state, busy });

  const run = async (action: () => Promise<void>) => {
    holdFocus();
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };
  // A press the app refused says so; the state the hook reads again shows what did happen.
  const toast = useToast();
  const refusedPress = () => {
    toast.show(t('action.refused'), 'warning');
  };
  const checkNow = () => void actions.checkNow().catch(refusedPress);

  const keep = (proposal: HarnessImproveProposal) =>
    run(async () => {
      setUndone(null);
      try {
        const row = await actions.keep(proposal.kind, locale);
        setRefused((previous) => new Map([...previous].filter(([kind]) => kind !== proposal.kind)));
        setChosen(`kept:${row.keepId}`);
      } catch (error) {
        setRefused((previous) => new Map(previous).set(proposal.kind, harnessImproveWriteError(error)));
      }
    });

  const undo = (row: HarnessImproveKeptRow) =>
    run(async () => {
      let error: HarnessImproveWriteError | null = null;
      let failed = false;
      try {
        await actions.undo(row.keepId);
      } catch (thrown) {
        error = harnessImproveWriteError(thrown);
        failed = error !== 'noteEdited';
      }
      if (failed) {
        setUndoFailed((previous) => new Map(previous).set(row.keepId, error));
        return;
      }
      setUndone({ file: row.file, noteEdited: error === 'noteEdited' });
      setChosen(`proposal:${row.kind}`);
    });

  const dismiss = (kind: HarnessImproveKind, mode: HarnessImproveDismissMode) => run(() => actions.dismiss(kind, mode).catch(refusedPress));
  const restore = (kind: HarnessImproveKind) => void run(() => actions.restore(kind).catch(refusedPress));
  const chooseFolder = (id: string) => void run(() => actions.chooseMemoryFolder(id).catch(refusedPress));

  if (state.status.kind === 'unsupported' || state.status.offReason === 'newerHistory') {
    return (
      <HarnessPanes columns="single">
        <HarnessListPane className="gap-4">
          <Title t={t}>{t('stage.title')}</Title>
          <StatusStrip state={state} t={t} />
        </HarnessListPane>
      </HarnessPanes>
    );
  }

  if (state.status.checkedAtMs === null) {
    const running = state.status.kind === 'checking' || state.status.kind === 'paused';
    return (
      <HarnessPanes columns="single">
        <HarnessListPane>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Title t={t}>{running ? t('stage.checking') : t('before.title')}</Title>
              {running ? null : (
                <Button variant="primary" size="md" data-testid="harness-improve-check-now" onClick={checkNow}>
                  {t('action.checkNow')}
                </Button>
              )}
            </div>
            <p className={PROSE}>{running ? t('lead.checking') : t('lead.before')}</p>
          </div>
          {/* The title already says no check has run; every other state says what holds one back or how far it is. */}
          {state.status.kind === 'never' ? null : <StatusStrip state={state} t={t} />}
          <FirstCheckFacts onNoticeRendered={onNoticeRendered} t={t} />
        </HarnessListPane>
      </HarnessPanes>
    );
  }

  const board = improveBoard(state);
  const selected = resolveSelection(board, chosen);
  const needsFolder = state.memoryFolders.length > 1 && !state.memoryFolders.some((folder) => folder.chosen);
  const empty = state.read.sessions + state.read.subagents === 0 && state.read.notes === 0 && state.proposals.length === 0;
  /* Nothing read yet only because every session found is still being written. */
  const onlyRunning = empty && state.read.waitingSessions + state.read.waitingSubagents > 0;
  const looked = [...state.read.folders, ...(state.read.memoryPath ? [state.read.memoryPath] : [])];
  const waiting = needsFolder ? [] : state.proposals;
  const title = onlyRunning
    ? t('empty.waitingTitle')
    : empty
      ? t('empty.title')
      : waiting.length > 0
        ? t('stage.proposals', { count: waiting.length })
        : t('stage.nothing');
  const lead =
    empty || needsFolder ? null
    : state.kept.length > 0 ? t('lead.kept')
    : waiting.length > 0 ? t('lead.proposals')
    : board.groups.some((group) => group.id === 'notProposed') ? t('lead.notProposed')
    : t('lead.nothing');
  const ranks = new Map(waiting.map((proposal, index) => [proposal.kind, index + 1] as const));

  const selectedRow = board.groups.flatMap((group) => group.rows).find((row) => rowKey(row) === selected) ?? null;
  const detail =
    selectedRow?.group === 'proposals' && !needsFolder ? (
      <ImproveProposalDetail
        /* Its open choices belong to this proposal: the next one starts closed under the pointer. */
        key={selectedRow.kind}
        state={state}
        proposal={selectedRow.proposal}
        rank={selectedRow.rank}
        repoName={repositoryName(repoRoot)}
        busy={busy}
        refused={refused.has(selectedRow.kind) ? { error: refused.get(selectedRow.kind) ?? null } : null}
        onKeep={() => void keep(selectedRow.proposal)}
        onDismiss={(mode) => void dismiss(selectedRow.kind, mode)}
        t={t}
      />
    ) : selectedRow?.group === 'kept' ? (
      <ImproveKeptDetail
        row={selectedRow.kept}
        busy={busy}
        undoError={undoFailed.has(selectedRow.kept.keepId) ? { error: undoFailed.get(selectedRow.kept.keepId) ?? null } : null}
        onUndo={() => void undo(selectedRow.kept)}
        t={t}
      />
    ) : (
      <InspectorLayout>
        <LastCheckPanel state={state} t={t} />
      </InspectorLayout>
    );

  const holdsKept = waiting.length === 0 && state.kept.length > 0;

  return (
    <HarnessPanes columns={empty ? 'single' : 'inspector'} list={list}>
      {listSeat && !empty ? createPortal(<PageListButton list={list} controls={listId} name={holdsKept ? 'kept' : 'proposals'} count={holdsKept ? state.kept.length : waiting.length} />, listSeat) : null}
      <HarnessListPane id={listId} ref={column} scrollKey={`${repoRoot}:improve`}>
        <div className="flex flex-col gap-1">
          <Title t={t}>{title}</Title>
          {lead ? <p className={PROSE}>{lead}</p> : null}
        </div>
        {isStatusAway ? <StatusStrip state={state} t={t} /> : null}
        {undone ? (
          <div role="status" data-testid="harness-improve-undone-line" className="flex flex-col gap-1 text-body text-[color:var(--color-text-secondary)]">
            <p>{t('kept.undone', { file: undone.file })}</p>
            {undone.noteEdited ? <p className="text-[color:var(--color-status-warning)]">{writeErrorText(t, 'noteEdited', undone.file)}</p> : null}
          </div>
        ) : null}
        {state.managed ? <p className={PROSE} data-testid="harness-improve-managed">{t('managed.body')}</p> : null}

        {empty ? (
          <p className={PROSE} data-testid="harness-improve-empty">
            {looked.length === 0 ? t('empty.bodyNowhere') : t(onlyRunning ? 'empty.waitingBody' : 'empty.body', { paths: new Intl.ListFormat(locale, { type: 'conjunction' }).format(looked) })}
          </p>
        ) : needsFolder ? (
          <ImproveMemoryFolders folders={state.memoryFolders} busy={busy} onChoose={chooseFolder} />
        ) : (
          <div className="flex flex-col gap-2">
            <ImproveBoard board={board} selected={selected} onSelect={(key) => { setChosen(key); setUndone(null); }} t={t} />
            {state.moreCount > 0 ? (
              <p className="px-2.5 text-label text-[color:var(--color-text-tertiary)]" data-testid="harness-improve-more">
                {t('proposal.more', { count: state.moreCount })}
              </p>
            ) : null}
          </div>
        )}

        {state.weekly.rows.length > 0 && !empty ? (
          <section aria-labelledby={weeklyId} className="flex flex-col gap-2 pt-2">
            <h3 id={weeklyId} className="border-b border-[color:var(--color-border-strong)] px-2.5 pb-2 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
              {t('since.weeklyTitle')}
            </h3>
            <ImproveWeekly state={state} ranks={ranks} labelledBy={weeklyId} t={t} />
          </section>
        ) : null}
        <div className="flex flex-col items-start gap-2 pt-2">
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
      </HarnessListPane>
      {empty ? null : <HarnessInspector>{detail}</HarnessInspector>}
    </HarnessPanes>
  );
}

/**
 * Improve: the seven habits a background check measures in this repository's Claude Code sessions
 * on one board against the 2% bar, and in the docked inspector the selected proposal, the selected
 * kept change, or what the last check did. It draws no page header (Auto check and Check
 * now are `ImproveHeaderActions` in the toolbar, the status in the title bar's fact). A check's end re-reads
 * this view and nothing else. `onNoticeRendered` is called once the page before a check has
 * painted its four facts, which lets the first check start.
 */
export function HarnessImproveView({
  listSeat,
  isStatusAway,
  repoRoot,
  improve,
  onNoticeRendered = null,
  onReadAgain,
  another,
}: {
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat: HTMLElement | null;
  /** The title bar has no room for what the last check read, so the list says it. */
  isStatusAway: boolean;
  repoRoot: string;
  improve: HarnessImprove;
  onNoticeRendered?: (() => void) | null;
  /** Reads the connection again too: a folder gone since the page read it is not one to read once more. */
  onReadAgain: () => void;
  /** Connects another folder in place of one that cannot be read. */
  another: ReactNode;
}) {
  const th = useTranslations('harness');
  const { load, actions } = improve;
  return (
    <div data-testid="harness-improve" data-load={load.status} className="flex min-h-0 flex-1 flex-col">
      {load.status === 'failed' ? (
        <HarnessPanes columns="single">
          <HarnessListPane className="items-start gap-3" data-testid="harness-improve-failed">
            <p className={PROSE}>{th('failedBody', { path: repoRoot })}</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  actions.reload();
                  onReadAgain();
                }}
              >
                {th('retry')}
              </Button>
              {another}
            </div>
          </HarnessListPane>
        </HarnessPanes>
      ) : load.status === 'ready' ? (
        <ImproveBody listSeat={listSeat} isStatusAway={isStatusAway} repoRoot={repoRoot} state={load.state} improve={improve} onNoticeRendered={onNoticeRendered} />
      ) : null}
    </div>
  );
}
