import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';
import { BrushCleaning, FolderGit2, RefreshCw } from 'lucide-react';

import { useLocalVaultState } from '@/entities/vault-session';
import { chatWaits, type ChatWait } from '@/features/agent-attention';
import { useWaitsStage } from '@/features/work-run';
import { useHarnessConflicts } from '@/entities/harness-conflicts';
import { useBoundCodeFolder } from '@/features/harness-report';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useFilePulseEnabled, useLoadReadEnabled, useSessionListReadEnabled, useSessionNamesEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { computerRowsOf, worktreeTableOf } from '@/shared/lib/work-status/signals/computer-table';
import {
  boardAgents,
  commandsToRead,
  EMPTY_RUNNING_MEMORY,
  rememberLoad,
  runningSeen,
  stepStartsOf,
  type RunningBoardInput,
  type RunningChoice,
  type RunningWait,
} from '@/shared/lib/work-status/signals/running-board';
import { isCleanupAvailable } from '@/shared/lib/work-status/tauri-cleanup';
import { isWorkStatusAvailable, type WorktreePulse } from '@/shared/lib/work-status/tauri-work-status';
import { useAgentSessions } from '@/shared/lib/work-status/use-agent-sessions';
import { useStepsReadEnabled, useStepsReadSwitch } from '@/shared/lib/work-status/use-steps-read';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, PageHeaderBar } from '@/shared/ui';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';
import { PAGE_FRAME_FORM, PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { ComputerPanel } from '@/widgets/workshop-tower';

import { closeCleanupDialog, confirmCleanup, hideCleanup, isCleanupBusy, pressCleanup, putBackRemoved, removedCount, useCleanup } from '../model/cleanup-run';
import { sessionListLine } from '../model/session-list-line';
import { useCommandReads } from '../model/use-command-reads';
import { useNoAgentHere } from '../model/use-no-agent-here';
import { useFilePulse } from '../model/use-file-pulse';
import { useRunningBoard } from '../model/use-running-board';
import { usePageVisible, useReadClock } from '../model/use-visible-clock';
import { useWorkStatus } from '../model/use-work-status';
import { useWorktreeActivity } from '../model/use-worktree-activity';
import { useWorktreeLoad, type LoadSampleEvent } from '../model/use-worktree-load';
import type { AskAnswer } from './ask/AskBlock';
import { answersStillOpen } from '../model/answers-still-open';
import { useRunFigure } from './clock/run-figure';
import type { MapOfRepository } from './detail/FilesOnMap';
import type { RowActions } from './list/AgentRow';
import { nameOf, RunningList } from './list/RunningList';
import { CleanupDialog, type CleanupDialogActions } from './CleanupDialog';
import { WorkshopPreviewStage } from './WorkshopPreviewStage';
import { WorkStatusReads } from './WorkStatusReads';
import { WorkStatusStage } from './WorkStatusStage';

const subscribe = () => () => {};
const serverSnapshot = () => false;
const MAIN_CLASS = 'flex min-h-full flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]';
const COUNT_CLASS = 'whitespace-nowrap tabular-nums';
const CLEANUP_ACTIONS: CleanupDialogActions = { onConfirm: confirmCleanup, onHide: hideCleanup, onPutBack: putBackRemoved, onClose: closeCleanupDialog };
const NO_WAITS: readonly RunningWait[] = [];
const CONFLICTS_SEARCH = { view: 'conflicts' } as const;
const ALERT_CLASS = 'font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)] underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const NO_KEYS: ReadonlySet<string> = new Set();
const NO_WAIT_KEYS: readonly string[] = [];

const waitsOf = (waits: ReadonlyMap<string, ChatWait>): readonly RunningWait[] =>
  waits.size === 0
    ? NO_WAITS
    : [...waits].map(([key, wait]) => ({ key, agent: wait.agent, since: wait.since, folderRoot: wait.folderRoot ?? null, ask: wait.ask ?? null, answer: wait.answer ?? null, agentPid: wait.agentPid ?? null }));

const trimSlash = (path: string) => path.replace(/[\\/]+$/, '');
/** Whether the open map is of this repository: the open folder, or the code folder connected to it, lies in one of its worktrees. */
function mapOfRepository(vaultRoot: string | null, codeFolder: string | null, worktreePaths: readonly string[]): MapOfRepository {
  if (!vaultRoot) return 'none';
  const folders = [vaultRoot, ...(codeFolder ? [codeFolder] : [])].map(trimSlash);
  return worktreePaths.some(path => {
    const root = trimSlash(path);
    return folders.some(folder => folder === root || folder.startsWith(`${root}/`));
  })
    ? 'same'
    : 'other';
}

/** Whether a request may take focus now: nothing else holds it, so the person was not about to type or press elsewhere. */
const focusIsFree = () => {
  const active = document.activeElement;
  return active === null || active === document.body || active.id === 'main';
};

/**
 * Running: every agent at work in the chosen repository on one 15-minute clock, grouped by what it
 * needs from the person, then This computer with every worktree Git lists. Answerable requests are
 * answered in place; the rest say where.
 */
export function WorkStatusPage() {
  const t = useTranslations('workStatus');
  const git = useTranslations('atlasGit');
  const connect = useTranslations('codeFolder');
  const navigate = useNavigate({ from: '/$locale' });
  const native = useSyncExternalStore(subscribe, isWorkStatusAvailable, serverSnapshot);
  const vault = useLocalVaultState('handle', 'restoreAttempted');
  const [chosen, setChosen] = useArrivalMemory<string | null>('work-status:repository', null);
  const vaultRoot = native && vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const [readAttempt, setReadAttempt] = useState(0);
  // A folder picked here, then the project's connected code folder, then the open folder's own
  // repository; that one is offered, never read, in place of a connected folder that is gone.
  const bound = useBoundCodeFolder(native, readAttempt);
  const settled = chosen !== null || bound.settled;
  const root = native && settled ? chosen ?? bound.root ?? (bound.goneProject === null ? vaultRoot : null) : null;
  const { snapshot, failed, readAtMs } = useWorkStatus(root, readAttempt);
  // The preview mounts once its words are known: never before the folder restore has answered, and a read
  // in flight keeps the preview that was already showing (a pick, or a re-grant), so its plate never plays twice.
  const rootKnown = root !== null || (vault.restoreAttempted && settled);
  const readPending = root !== null && snapshot === null && !failed;
  const showsPreview = (!root && rootKnown) || snapshot?.status === 'ungranted';
  const [previewHeld, setPreviewHeld] = useState(false);
  if (!readPending && previewHeld !== showsPreview) setPreviewHeld(showsPreview);

  const visible = usePageVisible();
  const nowMs = useReadClock();
  const readyRoot = snapshot?.status === 'ready' ? snapshot.root : null;
  // Only the repository Harness reads has a Conflicts tab to open; this screen's own watch says when to compare again.
  const conflicts = useHarnessConflicts(readyRoot !== null && readyRoot === bound.root ? readyRoot : null, readAtMs).count ?? 0;
  const worktrees = useMemo(() => (snapshot?.status === 'ready' ? snapshot.worktrees : []), [snapshot]);
  const worktreeIds = useMemo(() => worktrees.map(worktree => worktree.id), [worktrees]);

  const sessionListOn = useSessionListReadEnabled();
  const namesOn = useSessionNamesEnabled();
  const pulseOn = useFilePulseEnabled();
  const loadOn = useLoadReadEnabled();
  const stepsOn = useStepsReadEnabled();
  useStepsReadSwitch(stepsOn);
  const sessionList = useAgentSessions(readyRoot, sessionListOn, namesOn, undefined, stepsOn);
  const claudeAbsent = sessionList.status === 'notFound';
  const noAgentHere = useNoAgentHere(claudeAbsent);
  const pulse = useFilePulse(readyRoot, worktreeIds, pulseOn);
  const pulseRecord = useMemo<Readonly<Record<string, WorktreePulse>> | null>(
    () => (pulse.status === 'read' ? Object.fromEntries(pulse.worktrees) : null),
    [pulse.status, pulse.worktrees],
  );
  const changedAt = useMemo(
    () => new Map([...pulse.worktrees].flatMap(([key, worktree]) => (worktree.lastChangeAtMs === null ? [] : [[key, worktree.lastChangeAtMs] as const]))),
    [pulse.worktrees],
  );
  const heldWorktrees = useMemo(
    () => new Set(worktrees.filter(worktree => worktree.agentProcesses.length > 0 || worktree.acpPids.length > 0).map(worktree => worktree.id)),
    [worktrees],
  );
  const activity = useWorktreeActivity(readyRoot, snapshot?.baseBranch ?? null, worktreeIds, heldWorktrees, changedAt);
  const chatWaitMap = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  const waits = useMemo(() => waitsOf(chatWaitMap), [chatWaitMap]);
  // NUL never occurs in a command, so a heredoc's own lines survive the round trip.
  const commandsKey = commandsToRead(waits, sessionList.rows).join('\0');
  const commands = useMemo(() => (commandsKey ? commandsKey.split('\0') : []), [commandsKey]);
  const commandReads = useCommandReads(commands, visible);
  const seen = useSyncExternalStore(runningSeen.subscribe, runningSeen.read, runningSeen.read);
  const [openFolds, setOpenFolds] = useState<ReadonlySet<string>>(NO_KEYS);
  const input = useMemo<RunningBoardInput>(
    () => ({ nowMs, worktrees, sessions: sessionList.rows, activity, pulse: pulseRecord, waits, commandReads, seen, openFolds }),
    [nowMs, worktrees, sessionList.rows, activity, pulseRecord, waits, commandReads, seen, openFolds],
  );
  const [loadMemory, setLoadMemory] = useState(EMPTY_RUNNING_MEMORY);
  const [held, setHeld] = useState(false);
  const board = useRunningBoard(input, loadMemory.hands, held);
  const agents = useMemo(() => boardAgents(board), [board]);
  // An Atlas request on the board is answered here: the work card asking the same steps aside.
  const shownWaitKeys = useMemo(() => agents.flatMap(agent => (agent.ask?.kind === 'atlas' ? [agent.ask.waitKey] : [])), [agents]);
  useWaitsStage(visible ? shownWaitKeys : NO_WAIT_KEYS);
  const pids = useMemo(() => [...new Set(agents.flatMap(agent => (agent.pid === null ? [] : [agent.pid])))].sort((a, b) => a - b), [agents]);
  const pidsKey = pids.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the same pids in a new array ask nothing new
  const stablePids = useMemo(() => pids, [pidsKey]);
  const stepStarts = useMemo(() => stepStartsOf(sessionList.rows), [sessionList.rows]);
  const onSample = useCallback((sample: LoadSampleEvent) => setLoadMemory(memory => rememberLoad(memory, sample)), []);
  const load = useWorktreeLoad(readyRoot, loadOn, stablePids, stepStarts, onSample);
  const computerRows = useMemo(() => computerRowsOf(load.sample, agents), [load.sample, agents]);
  const worktreeTable = useMemo(() => worktreeTableOf(worktrees, activity, pulseRecord, agents), [worktrees, activity, pulseRecord, agents]);
  const agentNames = useMemo(() => new Map(agents.map(agent => [agent.key, nameOf(agent)] as const)), [agents]);

  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const figure = useRunFigure(panel);
  const [opened, setOpened] = useState<string | null>(null);
  const [worktreesOpen, setWorktreesOpen] = useState(false);
  const [answers, setAnswers] = useState<ReadonlyMap<string, AskAnswer>>(() => new Map());
  // A press is kept while its request is open or its row still shows what came of it; then it leaves.
  const openAnswers = answersStillOpen(answers, chatWaitMap, shownWaitKeys);
  if (openAnswers !== answers) setAnswers(openAnswers);
  const claimed = useRef(new Set<string>());
  const claimFocus = useCallback((waitKey: string) => {
    if (claimed.current.has(waitKey)) return false;
    claimed.current.add(waitKey);
    return focusIsFree();
  }, []);
  const actions = useMemo<RowActions>(() => ({
    answers,
    claimFocus,
    onAnswer: (waitKey: string, choice: RunningChoice) => {
      const response = chatWaits.respond(waitKey, choice);
      setAnswers(current => new Map(current).set(waitKey, { choice, response }));
    },
    onOpenThere: (waitKey: string) => {
      const door = chatWaits.read().get(waitKey)?.door;
      if (door) void navigate(door);
    },
    onToggleOpen: (key: string) => setOpened(current => (current === key ? null : key)),
    onToggleFold: (key: string) => setOpenFolds(current => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    }),
    onSeen: runningSeen.mark,
  }), [answers, claimFocus, navigate]);
  const hold = useMemo(() => ({ onHold: setHeld }), []);
  const map = useMemo(() => mapOfRepository(vaultRoot, bound.root, worktrees.map(worktree => worktree.path)), [vaultRoot, bound.root, worktrees]);
  const cleanupState = useCleanup();
  const cleanupAvailable = useSyncExternalStore(subscribe, isCleanupAvailable, serverSnapshot);

  /** Choosing the folder already read grants it on this Mac, and the screen reads it again at once. */
  async function chooseRepository() {
    const picked = await pickTauriSourceDirectory(connect('pickerTitle'));
    if (!picked) return;
    if (picked === root) setReadAttempt(attempt => attempt + 1);
    else setChosen(picked);
  }
  const chooseButton = (
    <Button size="sm" variant="ghost" data-testid="work-status-choose" onClick={() => void chooseRepository()}>
      <FolderGit2 size={ICON_SIZE.md} aria-hidden />
      {connect('chooseOther')}
    </Button>
  );
  const stagePage = (stage: ReactNode) => (
    // Keyed apart from the list's <main>: a reused node would carry the list's height into the stage's first frame.
    <main key="stage" id="main" data-work-status-surface className={MAIN_CLASS}>
      <PageHeaderBar frame="page" title={t('title')} />
      <section data-testid="agents-working" className="flex min-h-0 flex-1 flex-col">
        {/* Merged so the stage's bottom breath wins over the form frame's: every stage shares the wait's centre. */}
        <div className={cn(PAGE_FRAME_FORM, PAGE_STAGE_FILL)}>{stage}</div>
      </section>
    </main>
  );

  // The exported page and the first client frame hold the header alone; the bridge answers after hydration.
  if (!native || !rootKnown) return stagePage(null);
  const choose = () => void chooseRepository();
  const status = failed ? 'unreadable' : snapshot?.status;
  if (!root || status === 'ungranted' || (readPending && previewHeld)) {
    return stagePage(<WorkshopPreviewStage goneProject={bound.goneProject} ungrantedRoot={root && status === 'ungranted' ? snapshot?.root || root : undefined} onChoose={choose} onChooseOther={choose} onConnected={() => setReadAttempt(attempt => attempt + 1)} />);
  }
  const folder = folderName(snapshot?.root || root);
  if (status === 'git-missing') return stagePage(<WorkStatusStage state="git-missing" title={git('install.title')} body={git('install.body')} />);
  // A read that failed and a folder that is not a repository both end in choosing the folder again.
  const chooseAgain = { label: connect('chooseOther'), onClick: choose, icon: <FolderGit2 size={ICON_SIZE.md} aria-hidden />, testId: 'work-status-choose' };
  if (status === 'unreadable') {
    return stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="unreadable" title={t('unreadable', { repo: folder })} body={t('unreadableBody')} action={chooseAgain} />);
  }
  if (status === 'git-refused') {
    return stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="git-refused" title={t('gitRefused', { repo: folder })} body={t('gitRefusedBody')}
      action={{ label: t('readAgain'), onClick: () => setReadAttempt(attempt => attempt + 1), icon: <RefreshCw size={ICON_SIZE.md} aria-hidden />, testId: 'work-status-read-again' }} />);
  }
  // Nothing was connected or picked, and the open folder holds no repository: the first connection is made here.
  if (status === 'not-repository' && chosen === null && bound.root === null) {
    return stagePage(<WorkshopPreviewStage goneProject={bound.goneProject} onChoose={choose} onChooseOther={choose} onConnected={() => setReadAttempt(attempt => attempt + 1)} />);
  }
  if (status === 'not-repository') {
    return stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="not-repository" title={t('notRepository', { folder })} body={t('notRepositoryBody')} action={chooseAgain} />);
  }

  const baseBranch = snapshot?.baseBranch ?? 'main';
  // Only with a worktree besides the main checkout, and only in the macOS app (Windows reads no working folder).
  const canClean = cleanupAvailable && readyRoot !== null && worktrees.length > 1;
  const cleanupHidden = isCleanupBusy(cleanupState) && !cleanupState.open;
  const cleanupButton = canClean || cleanupHidden ? (
    <Button
      size="sm"
      variant="ghost"
      data-testid="work-status-cleanup"
      title={t('cleanup.buttonHint', { base: baseBranch })}
      aria-description={t('cleanup.buttonHint', { base: baseBranch })}
      className="tabular-nums"
      onClick={() => (readyRoot ? void pressCleanup(readyRoot) : undefined)}
    >
      <BrushCleaning size={ICON_SIZE.md} aria-hidden />
      {cleanupHidden && cleanupState.phase === 'removing'
        ? t('cleanup.header.running', { done: removedCount(cleanupState), total: cleanupState.rows.length })
        : t('cleanup.button')}
    </Button>
  ) : null;
  const { counts } = board;
  const count = (key: 'agents' | 'subagents' | 'worktrees', value: number) => (
    <span data-testid={`running-count-${key}`} data-count={value} className={COUNT_CLASS}>{t(`head.${key}`, { count: value })}</span>
  );
  const figureStyle = { '--work-run-figure-w': `${figure.width}px` } as CSSProperties;

  return (
    <main
      key="running"
      id="main"
      data-work-status-surface
      aria-busy={snapshot === null}
      className="flex h-full min-h-0 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]"
      style={figureStyle}
    >
      <PageHeaderBar
        frame="page"
        title={t('title')}
        className="[&>[data-page-header-row]]:px-3"
        meta={snapshot ? (
          <span className="ml-6 flex min-w-0 items-center gap-6 text-body leading-body text-[color:var(--color-text-tertiary)]">
            {count('agents', counts.agents)}
            {counts.subagents > 0 ? count('subagents', counts.subagents) : null}
            {count('worktrees', worktrees.length)}
            <WorkStatusReads line={sessionListLine(sessionList.status)} choices={{ names: namesOn, pulse: pulseOn, load: loadOn, steps: stepsOn }} />
          </span>
        ) : null}
        actions={chooseButton}
      />
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-3 px-3 pb-3">
        <RunningList
          board={board}
          nowMs={nowMs}
          figure={figure}
          panelRef={setPanel}
          opened={opened}
          actions={actions}
          activity={activity}
          map={map}
          hold={hold}
          repo={snapshot?.repository ?? folder}
          reading={snapshot === null || sessionList.status === 'pending' || (claudeAbsent && noAgentHere === null)}
          noAgentHere={noAgentHere === true}
          noProcessSource={snapshot?.agentProcessesRead.kind === 'unknown'}
        />
        <ComputerPanel
          status={load.status}
          sample={load.sample}
          judgement={load.judgement}
          cpu={load.cpu}
          rows={computerRows}
          nowMs={nowMs}
          figureWidth={figure.width}
          worktrees={worktreeTable}
          worktreesOpen={worktreesOpen}
          onToggleWorktrees={() => setWorktreesOpen(open => !open)}
          agentNames={agentNames}
          actions={(
            <>
              {conflicts > 0 ? (
                <Link {...DESTINATION_ADDRESS.architecture} search={CONFLICTS_SEARCH} data-testid="work-status-conflicts" className={ALERT_CLASS}>
                  {t('header.conflicts', { count: conflicts })}
                </Link>
              ) : null}
              {worktreesOpen || cleanupHidden ? cleanupButton : null}
            </>
          )}
        />
      </div>
      {cleanupState.phase !== 'idle' ? <CleanupDialog state={cleanupState} actions={CLEANUP_ACTIONS} /> : null}
    </main>
  );
}
