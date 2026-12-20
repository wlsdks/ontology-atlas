import { useMemo, useState, useSyncExternalStore } from 'react';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useTranslations } from 'use-intl';
import { BrushCleaning, ChevronRight, FolderGit2, RefreshCw } from 'lucide-react';
import { useHarnessConflicts } from '@/entities/harness-conflicts';
import { useLocalVaultState } from '@/entities/vault-session';
import { useHarnessRepository } from '@/features/harness-report';
import { Link } from '@/shared/ui/routing/link';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useFilePulseEnabled, useLoadReadEnabled, useSessionListReadEnabled, useSessionNamesEnabled, workshopArrangement } from '@/shared/lib/preferences/work-status-preferences';
import { isWaitingBlock, sessionBoardOf } from '@/shared/lib/work-status/signals/session-board';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { useAgentSessions, type SessionListWatch } from '@/shared/lib/work-status/use-agent-sessions';
import { buildWorkTracks, folderName, planRooms, withActivity } from '@/shared/lib/work-status/work-tracks';
import { withAgentSessions } from '@/shared/lib/work-status/signals/sessions';
import { loadSessionPids } from '@/shared/lib/work-status/signals/load';
import { waitAgesOf } from '@/shared/lib/work-status/signals/wait-ages';
import { withChangeSigns } from '@/shared/lib/work-status/signals/pulse';
import { listedFolders, sessionsByPidOf } from '@/shared/lib/work-status/signals/session-lines';
import { sessionNameOf } from '@/shared/lib/work-status/signals/session-name';
import { Button, InfoHint, PageHeaderBar, TabBar, buttonVariants } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { controlClass } from '@/shared/ui/control-class';
import { PAGE_FRAME_FORM, PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';
import { ARRANGE_TABS_ID, EmptyRoom, RoomShelf, WorkBuilding, pointToRooms, usePulseClock, type BuildingLive, type RoomAlert } from '@/widgets/work-tracks';
import { ComputerRow, ModelsInUse } from '@/widgets/workshop-tower';
import { useMinuteClock } from '../model/use-minute-clock';
import { useRunningMemory } from '../model/use-running-memory';
import { useSessionIdentity } from '../model/use-session-identity';
import { sessionListLine } from '../model/session-list-line';
import { forgetSessionWatch, noteSessionAnswer } from '../model/session-watch';
import { useFilePulse } from '../model/use-file-pulse';
import { useSessionStateSince } from '../model/use-session-state-since';
import { useWorktreeLoad } from '../model/use-worktree-load';
import { useWorkStatus } from '../model/use-work-status';
import { useWorktreeActivity } from '../model/use-worktree-activity';
import { agentWorktreesOf } from '../model/agent-worktrees';
import { mergedCountKey, useMergedToday } from '../model/use-merged-today';
import { WorkStatusReads } from './WorkStatusReads';
import { WorkStatusStage } from './WorkStatusStage';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';
import { WorkshopPreviewStage } from './WorkshopPreviewStage';
import { WaitingLine } from './WaitingLine';
import { CleanupDialog, type CleanupDialogActions } from './CleanupDialog';
import { isCleanupAvailable } from '@/shared/lib/work-status/tauri-cleanup';
import { closeCleanupDialog, confirmCleanup, hideCleanup, isCleanupBusy, pressCleanup, putBackRemoved, removedCount, useCleanup } from '../model/cleanup-run';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';

const subscribe = () => () => {};
const serverSnapshot = () => false;
/** Only this screen keeps since when it watched; For you asks the same list without it. */
const SESSION_WATCH: SessionListWatch = { noteAnswer: noteSessionAnswer, forget: forgetSessionWatch };
const MAIN_CLASS = 'flex min-h-full flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]';
const BRANCH_CLASS = 'font-mono';
const MERGED_CLASS = 'text-[color:var(--color-text-secondary)] underline-offset-4 hover:text-[color:var(--color-text-primary)] hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const CONFLICTS_SEARCH = { view: 'conflicts' } as const;
const QUIET_CLASS = 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden';
const CLEANUP_ACTIONS: CleanupDialogActions = { onConfirm: confirmCleanup, onHide: hideCleanup, onPutBack: putBackRemoved, onClose: closeCleanupDialog };
const ALERT_CLASS = 'font-[var(--font-weight-emphasis)] text-[color:var(--color-status-warning)] underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/**
 * Agents: the worktrees an agent is in now, with what this computer carries. Worktrees with no
 * agent fold into one line right under the last cards, since no other screen shows a worktree's work.
 */
export function WorkStatusPage() {
  const t = useTranslations('workStatus');
  const git = useTranslations('atlasGit');
  const tAgents = useTranslations('agents');
  const native = useSyncExternalStore(subscribe, isWorkStatusAvailable, serverSnapshot);
  const vault = useLocalVaultState('handle', 'restoreAttempted');
  const [chosen, setChosen] = useArrivalMemory<string | null>('work-status:repository', null);
  const vaultRoot = native && vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const root = native ? chosen ?? vaultRoot : null;
  const [readAttempt, setReadAttempt] = useState(0);
  const { snapshot, failed, readAtMs } = useWorkStatus(root, readAttempt);
  // The preview mounts once its words are known: never before the folder restore has answered, and a read
  // in flight keeps the preview that was already showing (a pick, or a re-grant), so its plate never plays twice.
  const rootKnown = root !== null || vault.restoreAttempted;
  const readPending = root !== null && snapshot === null && !failed;
  const showsPreview = (!root && rootKnown) || snapshot?.status === 'ungranted';
  const [previewHeld, setPreviewHeld] = useState(false);
  if (!readPending && previewHeld !== showsPreview) setPreviewHeld(showsPreview);
  const nowMs = useMinuteClock(readAtMs);
  const readyRoot = snapshot?.status === 'ready' ? snapshot.root : null;
  const sessionListOn = useSessionListReadEnabled();
  const namesOn = useSessionNamesEnabled();
  const pulseOn = useFilePulseEnabled();
  const loadOn = useLoadReadEnabled();
  const sessionList = useAgentSessions(readyRoot, sessionListOn, namesOn, SESSION_WATCH);
  const read = useMemo(() => (snapshot?.status === 'ready' ? withAgentSessions(buildWorkTracks(snapshot), sessionList.rows) : null), [snapshot, sessionList.rows]);
  const allTracks = useSessionIdentity(read);
  const [showWithout, setShowWithout] = useState(false);
  const working = useMemo(() => (allTracks ? agentWorktreesOf(allTracks) : null), [allTracks]);
  const tracks = showWithout ? allTracks : (working?.tracks ?? null);
  const since = useSessionStateSince(
    sessionList.rows,
    sessionList.readAtMs,
    tracks,
    sessionList.status === 'read' || sessionList.status === 'noSession',
  );
  const seenRunningAt = useRunningMemory(tracks, readAtMs);
  const plan = useMemo(() => (tracks ? planRooms(tracks, nowMs, seenRunningAt) : null), [tracks, nowMs, seenRunningAt]);
  const roomKeys = useMemo(() => (plan ? [...plan.stage, ...plan.floors.flatMap(floor => floor.rooms)].map(room => room.key) : []), [plan]);
  const runningKeys = useMemo(
    () => new Set(plan ? [...plan.stage, ...plan.floors.flatMap(floor => floor.rooms)].filter(room => room.track.running).map(room => room.key) : []),
    [plan],
  );
  const pulse = useFilePulse(readyRoot, roomKeys, pulseOn);
  const pulseNowMs = usePulseClock(pulse.worktrees, nowMs);
  const changedAt = useMemo(
    () => new Map([...pulse.worktrees].flatMap(([key, worktree]) => (worktree.lastChangeAtMs === null ? [] : [[key, worktree.lastChangeAtMs] as const]))),
    [pulse.worktrees],
  );
  // A counted change is a sign of work: it keeps a held room from dozing, and promotes none.
  const signsOfWork = useMemo(() => withChangeSigns(seenRunningAt, pulse.worktrees), [seenRunningAt, pulse.worktrees]);
  const arrange = workshopArrangement.use();
  // Row 0 splits memory by agent in both arrangements, so every listed session's pid is sent.
  const sessionPids = useMemo(() => loadSessionPids(true, tracks?.sessions ?? []), [tracks]);
  const load = useWorktreeLoad(readyRoot, loadOn, sessionPids);
  const live = useMemo<BuildingLive>(() => ({
    sessions: { sessionsByPid: sessionsByPidOf(tracks?.sessions ?? []), listedIn: listedFolders(sessionList.rows), since },
    namesByPid: new Map(sessionList.rows.flatMap(row => {
      const name = sessionNameOf(row.name);
      return name ? [[row.pid, name] as const] : [];
    })),
    pulse: { status: pulse.status, worktrees: pulse.worktrees, flashes: pulse.flashes, nowMs: pulseNowMs },
    load: { status: load.status, sample: load.sample },
  }), [tracks, sessionList.rows, since, pulse, pulseNowMs, load.status, load.sample]);
  const activity = useWorktreeActivity(readyRoot, snapshot?.baseBranch ?? null, roomKeys, runningKeys, changedAt);
  const headsKey = useMemo(() => (snapshot?.status === 'ready' ? mergedCountKey(snapshot.worktrees) : null), [snapshot]);
  const mergedToday = useMergedToday(readyRoot, snapshot?.baseBranch ?? null, headsKey, nowMs);
  // Only the repository Harness reads has a Conflicts tab to open; this screen's own watch says when to compare again.
  const harnessRepository = useHarnessRepository(native);
  const conflicts = useHarnessConflicts(readyRoot !== null && readyRoot === harnessRepository ? readyRoot : null, readAtMs).count ?? 0;
  const shownTracks = useMemo(() => (tracks ? withActivity(tracks, activity) : null), [tracks, activity]);
  const sameFolder = tracks ? [...tracks.sessions.flatMap(session => session.tracks), ...tracks.unheld].filter(track => track.running && track.tools.length > 1).length : 0;
  const cleanup = allTracks?.stuck.length ?? 0;
  const reduced = usePrefersReducedMotion();
  const cleanupState = useCleanup();
  const cleanupAvailable = useSyncExternalStore(subscribe, isCleanupAvailable, serverSnapshot);
  const intent = useFocusIntent();
  const allRooms = useMemo(() => (plan ? [...plan.stage, ...plan.floors.flatMap(floor => floor.rooms)] : []), [plan]);
  // By session the header counts sessions that wait, not rooms; any other count names rooms.
  const waitingSessions = useMemo(
    () => (arrange === 'session' && tracks ? sessionBoardOf(allRooms, tracks.sessions, live.sessions).blocks.filter(isWaitingBlock).length : 0),
    [arrange, allRooms, tracks, live.sessions],
  );
  const waiting = arrange === 'session' ? waitingSessions : allRooms.filter(room => room.state.kind === 'waiting').length;
  /** The worktrees whose session is working: the cards the load line's CPU count sits under. */
  const sessionsWorking = allRooms.filter(room => room.state.kind === 'working').length;
  /** Points at the rooms a header count names: the building first, a worktree without an agent its folded line's rooms. */
  const pointTo = (show: () => void, withoutAgent: boolean) => {
    const unfold = withoutAgent && !showWithout;
    if (!unfold && arrange === 'folder') return show();
    if (unfold) setShowWithout(true);
    if (arrange !== 'folder') workshopArrangement.write('folder');
    // The rooms are drawn by the commit the new arrangement or the unfolded line starts; the pointing follows it.
    intent.step(() => {
      show();
      return true;
    });
  };
  const waitAges = useMemo(() => waitAgesOf(since, nowMs), [since, nowMs]);
  const alerts = [
    sameFolder > 0 ? { kind: 'sameFolder' as RoomAlert, label: t('header.sameFolder', { count: sameFolder }) } : null,
    cleanup > 0 ? { kind: 'cleanup' as RoomAlert, label: t('header.cleanup', { count: cleanup }) } : null,
  ].filter(alert => alert !== null);

  /** Choosing the folder already read grants it on this Mac, and the screen reads it again at once. */
  async function chooseRepository() {
    const picked = await pickTauriSourceDirectory(t('choose.title'));
    if (!picked) return;
    if (picked === root) setReadAttempt(attempt => attempt + 1);
    else setChosen(picked);
  }
  const chooseButton = (
    <Button size="sm" variant="ghost" data-testid="work-status-choose" onClick={() => void chooseRepository()}>
      <FolderGit2 size={ICON_SIZE.md} aria-hidden />
      {t('choose.action')}
    </Button>
  );
  // Agent setup has no tile on a codebase rail: the board's header is its door, and the Agents tile
  // stays selected there.
  const setupLink = (
    <Link {...DESTINATION_ADDRESS.agents} data-testid="work-status-agent-setup" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
      <AtlasIcon name="agents" size={ICON_SIZE.md} />
      {tAgents('title')}
    </Link>
  );
  const stagePage = (stage: React.ReactNode) => (
    // Keyed apart from the rooms' <main>: a reused node would carry the rooms' height into the stage's first
    // frame, and under Reduce Motion the global 0.01 ms transition paints that old height once.
    <main key="stage" id="main" data-work-status-surface className={MAIN_CLASS}>
      <PageHeaderBar frame="page" title={t('title')} actions={setupLink} />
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
    return stagePage(<WorkshopPreviewStage ungrantedRoot={root && status === 'ungranted' ? snapshot?.root || root : undefined} onChoose={choose} onChooseOther={choose} />);
  }
  const folder = folderName(snapshot?.root || root);
  if (status === 'git-missing') return stagePage(<WorkStatusStage state="git-missing" title={git('install.title')} body={git('install.body')} />);
  // A read that failed and a folder that is not a repository both end in choosing the folder again.
  const chooseAgain = { label: t('choose.action'), onClick: choose, icon: <FolderGit2 size={ICON_SIZE.md} aria-hidden />, testId: 'work-status-choose' };
  if (status === 'unreadable') {
    return stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="unreadable" title={t('unreadable', { repo: folder })} body={t('unreadableBody')} action={chooseAgain} />);
  }
  if (status === 'git-refused') {
    return stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="git-refused" title={t('gitRefused', { repo: folder })} body={t('gitRefusedBody')}
      action={{ label: t('readAgain'), onClick: () => setReadAttempt(attempt => attempt + 1), icon: <RefreshCw size={ICON_SIZE.md} aria-hidden />, testId: 'work-status-read-again' }} />);
  }
  if (status === 'not-repository') {
    return stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="not-repository" title={t('notRepository', { folder })} body={t('notRepositoryBody')} action={chooseAgain} />);
  }

  const baseBranch = snapshot?.baseBranch ?? 'main';
  const branch = (chunks: React.ReactNode) => <code className={BRANCH_CLASS}>{chunks}</code>;
  // The line names how many of them are merged, which the header's Clean up merged would take; it adds no action of its own.
  const withoutRow = working && working.without > 0 ? (
    <button
      type="button"
      data-testid="agents-without-agent"
      aria-expanded={showWithout}
      onClick={() => setShowWithout(shown => !shown)}
      className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: 'text-body leading-body' })}
    >
      <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('motion-safe:transition-transform', showWithout && 'rotate-90')} />
      {t('withoutAgent', { count: working.without })}
      {working.withoutMerged > 0 ? t('withoutAgentMerged', { merged: working.withoutMerged, branch: baseBranch }) : null}
    </button>
  ) : null;
  // Empty is a repository with no worktree beside main; worktrees folded away for want of an agent
  // still keep the board, its header and the line that opens them.
  const empty = plan !== null && plan.stage.length === 0 && plan.floors.length === 0 && !working?.without;
  const onlyMain = empty && snapshot !== null && snapshot.worktrees.length <= 1;
  // The switch arranges the building's rooms, so it shows only while there are rooms to arrange.
  const building = plan !== null && tracks !== null && !empty;
  const arranged = building ? arrange : 'folder';
  // Only with a worktree besides the main checkout, and only in the macOS app (Windows reads no working folder).
  const canClean = cleanupAvailable && readyRoot !== null && (snapshot?.worktrees.length ?? 0) > 1;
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

  return (
    <main key="rooms" id="main" data-work-status-surface aria-busy={!plan} className="flex h-full min-h-0 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
      <PageHeaderBar
        frame="page"
        title={t('title')}
        className="[&>[data-page-header-row]]:px-10"
        meta={snapshot ? (
          <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-body leading-body text-[color:var(--color-text-tertiary)]">
            {t('repoLine', { repo: snapshot.repository, count: snapshot.worktrees.length })}
            {mergedToday ? (
              <span>
                {' · '}
                <Link {...DESTINATION_ADDRESS.changes} data-testid="work-status-merged-today" title={t('header.mergedTodayOpen')} className={MERGED_CLASS}>
                  {t('header.mergedToday', { count: mergedToday })}
                </Link>
              </span>
            ) : null}
            <WaitingLine count={waiting} ages={waitAges} />
            {conflicts > 0 ? (
              <span>
                {' · '}
                <Link {...DESTINATION_ADDRESS.architecture} search={CONFLICTS_SEARCH} data-testid="work-status-conflicts" className={ALERT_CLASS}>
                  {t('header.conflicts', { count: conflicts })}
                </Link>
              </span>
            ) : null}
            {alerts.map(alert => (
              <span key={alert.kind}>
                {' · '}
                <button
                  type="button"
                  data-testid={`work-status-alert-${alert.kind}`}
                  title={t('header.pointTo')}
                  onClick={() => pointTo(() => pointToRooms(alert.kind, reduced), alert.kind === 'cleanup')}
                  className={ALERT_CLASS}
                >
                  {alert.label}
                </button>
              </span>
            ))}
          </span>
          <WorkStatusReads line={sessionListLine(sessionList.status)} choices={{ names: namesOn, pulse: pulseOn, load: loadOn }} />
          <InfoHint label={t('about.label')} align="left">{arranged === 'session' ? t('bySession.about') : t('about.body')}</InfoHint>
          </span>
        ) : null}
        actions={building ? (
          <span className="flex items-center gap-3">
            <TabBar
              variant="segmented"
              placement="header"
              idPrefix={ARRANGE_TABS_ID}
              ariaLabel={t('arrange.label')}
              testId="work-status-arrange"
              activeKey={arrange}
              onSelect={key => workshopArrangement.write(key === 'session' ? 'session' : 'folder')}
              items={[
                { key: 'folder', label: t('arrange.folder'), testId: 'work-status-arrange-folder' },
                { key: 'session', label: t('arrange.session'), testId: 'work-status-arrange-session' },
              ]}
            />
            {cleanupButton}
            {chooseButton}
            {setupLink}
          </span>
        ) : (
          <span className="flex items-center gap-3">
            {cleanupButton}
            {chooseButton}
            {setupLink}
          </span>
        )}
      />
      <section data-testid="agents-working" className="flex min-h-0 flex-1 flex-col">
      {load.status === 'pending' || load.status === 'read' || load.status === 'failed' ? (
        <ComputerRow status={load.status} sample={load.sample} judgement={load.judgement} working={sessionsWorking} />
      ) : null}
      <ModelsInUse rows={sessionList.rows} />
      {plan === null || tracks === null ? (
        <div className="min-h-0 flex-1" />
      ) : onlyMain ? (
        <div className={QUIET_CLASS}>
          <EmptyRoom className="flex-none py-10" branch={baseBranch} title={t.rich('empty.title', { branch: baseBranch, code: branch })} body={t('empty.body')} />
        </div>
      ) : empty ? (
        <div className={QUIET_CLASS}>
          <EmptyRoom className="flex-none py-10" branch={baseBranch} title={t('quiet.title', { repo: snapshot?.repository ?? folder })} body={t('quiet.body')}>
            <div className="relative h-10">
              <RoomShelf merged={plan.shelf.merged} untouched={plan.shelf.untouched} baseBranch={baseBranch} nowMs={nowMs} />
            </div>
          </EmptyRoom>
        </div>
      ) : (
        <WorkBuilding
          tracks={shownTracks ?? tracks}
          live={live}
          seenRunningAt={signsOfWork}
          baseBranch={baseBranch}
          nowMs={nowMs}
          arrange={arrange}
          onArrange={workshopArrangement.write}
          repo={snapshot?.repository ?? folder}
          foot={withoutRow}
        />
      )}
      </section>
      {cleanupState.phase !== 'idle' ? <CleanupDialog state={cleanupState} actions={CLEANUP_ACTIONS} /> : null}
    </main>
  );
}
