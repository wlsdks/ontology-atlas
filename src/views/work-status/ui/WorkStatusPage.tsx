import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { FolderGit2, RefreshCw } from 'lucide-react';

import { useHarnessConflicts } from '@/entities/harness-conflicts';
import { useLocalVaultState } from '@/entities/vault-session';
import { useBoundCodeFolder } from '@/features/harness-report';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isUngranted, isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, PageHeaderBar, RouteLoadingFallback, TabBar } from '@/shared/ui';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME_FORM, PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';

import { closeCleanupDialog, confirmCleanup, hideCleanup, putBackRemoved, useCleanup } from '../model/cleanup-run';
import { PLAIN_ADDRESS, searchWith } from '../model/monitor-address';
import type { Monitor, MonitorTab } from '../model/monitor-view';
import { useArrivingSession } from '../model/use-arriving-session';
import { sessionListLine } from '../model/session-list-line';
import { useKeptTab } from '../model/use-kept-tab';
import { useMonitor, type MonitorRead } from '../model/use-monitor';
import { useWorkStatus } from '../model/use-work-status';
import { MonitorSpeech } from './bar/MonitorSpeech';
import { Vitals } from './bar/Vitals';
import { WaitingPill } from './bar/WaitingPill';
import { CleanupDialog, type CleanupDialogActions } from './CleanupDialog';
import { ResourcesTab } from './resources/ResourcesTab';
import { forgetPorts } from './resources/stop-run';
import { SessionsTab } from './sessions/SessionsTab';
import { useAge } from './sessions/use-age';
import { TimelineTab } from './timeline/TimelineTab';
import { FOOT_CLASS } from './work/work-classes';
import { WorkshopPreviewStage } from './WorkshopPreviewStage';
import { WorkStatusReads } from './WorkStatusReads';
import { WorkStatusStage } from './WorkStatusStage';
import type { UnusableFolder } from './work/WorkScreen';
import { WorktreesTab } from './worktrees/WorktreesTab';

const subscribe = () => () => {};
const serverSnapshot = () => false;
const MAIN_CLASS = 'flex min-h-full flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]';
const CLEANUP_ACTIONS: CleanupDialogActions = { onConfirm: confirmCleanup, onHide: hideCleanup, onPutBack: putBackRemoved, onClose: closeCleanupDialog };
/** In place of the Sessions tab on a Mac. Loaded when it is first shown, since it brings the terminal with it. */
const WorkScreen = lazy(() => import('./work/WorkScreen'));
const TABS: readonly MonitorTab[] = ['sessions', 'timeline', 'resources', 'worktrees'];
/** On a Mac the sessions are on Work, which these tabs lead back to. */
const COMPUTER_TABS = TABS.filter(tab => tab !== 'sessions');

/** Monitor: the agents at work in the chosen repository, and what this computer does under them, on four tabs. */
export function WorkStatusPage({ search: addressed }: { search: MonitorSearch }) {
  const t = useTranslations('workStatus');
  const git = useTranslations('atlasGit');
  const connect = useTranslations('codeFolder');
  const native = useSyncExternalStore(subscribe, isWorkStatusAvailable, serverSnapshot);
  const vault = useLocalVaultState('handle', 'restoreAttempted');
  const vaultRoot = native && vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const [chosen, setChosen] = useArrivalMemory<string | null>(`work-status:repository:${vaultRoot ?? ''}`, null);
  const search = useKeptTab(addressed, vaultRoot);
  const [readAttempt, setReadAttempt] = useState(0);
  // A folder picked here, then the project's connected code folder, then the open folder's own
  // repository; that one is offered, never read, in place of a connected folder that is gone.
  const bound = useBoundCodeFolder(native, readAttempt);
  const settled = chosen !== null || bound.settled;
  // A session pressed in the menu bar names its repository, which may not be the one connected here.
  const arriving = useArrivingSession();
  const { root: boundRoot, goneProject, settled: isBoundKnown } = bound;
  const isReadUnasked = arriving !== null && (boundRoot === null ? arriving.isOfOpenFolder && goneProject === null : boundRoot === arriving.repository);
  useEffect(() => {
    if (arriving !== null && isBoundKnown) setChosen(isReadUnasked ? null : arriving.repository);
  }, [arriving, isBoundKnown, isReadUnasked, setChosen]);
  const root = native && settled ? chosen ?? bound.root ?? (bound.goneProject === null ? vaultRoot : null) : null;
  const { snapshot, failure, readAtMs } = useWorkStatus(root, readAttempt);
  // The preview mounts once its words are known: never before the folder restore has answered, and a read
  // in flight keeps the preview that was already showing (a pick, or a re-grant), so its plate never plays twice.
  const rootKnown = root !== null || (vault.restoreAttempted && settled);
  const readPending = root !== null && snapshot === null && failure === null;
  // Until then the Work of the last repository, or one whose folder is not read yet, stands here and is replaced.
  const arrivesIn = arriving === null || !isBoundKnown ? null : isReadUnasked ? boundRoot ?? vaultRoot : arriving.repository;
  const isWhereArrived = arrivesIn !== null && root === arrivesIn && !readPending;
  const showsPreview = (!root && rootKnown) || isUngranted(snapshot?.status);
  const [previewHeld, setPreviewHeld] = useState(false);
  if (!readPending && previewHeld !== showsPreview) setPreviewHeld(showsPreview);

  const readyRoot = snapshot?.status === 'ready' ? snapshot.root : null;

  // Another repository starts from the plain address: its sessions, moment and unit were the last one's.
  const replaceSearch = useReplaceSearch<MonitorSearch>();
  const shownRoot = useRef(root);
  useEffect(() => {
    if (root === null || root === shownRoot.current) return;
    if (shownRoot.current !== null) replaceSearch(previous => searchWith(previous, PLAIN_ADDRESS));
    shownRoot.current = root;
  }, [root, replaceSearch]);

  /** Choosing the folder already read grants it on this Mac, and the screen reads it again at once. */
  async function chooseRepository() {
    const picked = await pickTauriSourceDirectory(connect('pickerTitle'));
    if (!picked) return;
    if (picked === root) setReadAttempt(attempt => attempt + 1);
    else setChosen(picked);
  }
  // Beside the shell's own way to open an ontology folder: each names the folder it opens.
  const chooseButton = (
    // One line of text with the icon in it: a flex row would stand the icon, not the words, on the page name's
    // baseline. The margin keeps the button from moving the name off the line it has on other pages.
    <Button size="sm" variant="ghost" data-testid="work-status-choose" className="-my-1" onClick={() => void chooseRepository()}>
      <span><FolderGit2 size={ICON_SIZE.md} aria-hidden className="mr-2 inline-block align-text-bottom" />{connect(root ? 'chooseOtherCode' : 'pickerTitle')}</span>
    </Button>
  );
  const stagePage = (stage: ReactNode, meta?: ReactNode) => (
    // Keyed apart from the list's <main>: a reused node would carry the list's height into the stage's first frame.
    <main key="stage" id="main" data-work-status-surface className={MAIN_CLASS}>
      <PageHeaderBar frame="panes" title={t('title')} meta={meta} />
      <section data-testid="agents-working" className="flex min-h-0 flex-1 flex-col">
        {/* Merged so the stage's bottom breath wins over the form frame's: every stage shares the wait's centre. */}
        <div className={cn(PAGE_FRAME_FORM, PAGE_STAGE_FILL)}>{stage}</div>
      </section>
    </main>
  );

  /** A folder that cannot be read takes the place of a new task alone: the tasks started before stay in reach. */
  const beside = (page: ReactNode, says: string) =>
    search.view === undefined ? <StartedTasks isWhereArrived={isWhereArrived} root={root ?? ''} vaultRoot={vaultRoot} search={search} onChooseFolder={() => void chooseRepository()} unusable={{ says, withoutTasks: page, unknown: stagePage(null) }} /> : page;

  // The exported page and the first client frame hold the header alone; the bridge answers after hydration.
  if (!native || !rootKnown) return stagePage(null);
  const choose = () => void chooseRepository();
  const readAgain = () => setReadAttempt(attempt => attempt + 1);
  const status = failure === 'late' && snapshot === null ? 'late' : failure === 'failed' ? 'unreadable' : snapshot?.status;
  if (!root || isUngranted(status) || (readPending && previewHeld)) {
    return beside(
      stagePage(<WorkshopPreviewStage goneProject={bound.goneProject} ungrantedRoot={root && isUngranted(status) ? snapshot?.root || root : undefined} newerGrants={status === 'ungranted-newer'} onChoose={choose} onChooseOther={choose} onConnected={readAgain} />),
      root ? t('startWork.cannot.ungranted', { folder: folderName(snapshot?.root || root) }) : t('startWork.cannot.none'),
    );
  }
  const folder = folderName(snapshot?.root || root);
  if (status === 'git-missing') return beside(stagePage(<WorkStatusStage state="git-missing" title={git('install.title')} body={git('install.body')} />), t('startWork.cannot.gitMissing'));
  // A read that failed and a folder that is not a repository both end in choosing the folder again.
  const chooseAgain = { label: connect('chooseOther'), onClick: choose, icon: <FolderGit2 size={ICON_SIZE.md} aria-hidden />, testId: 'work-status-choose' };
  if (status === 'unreadable') {
    return beside(stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="unreadable" title={t('unreadable', { repo: folder })} body={t('unreadableBody')} action={chooseAgain} />), t('startWork.cannot.unread', { folder }));
  }
  const againAction = { label: t('readAgain'), onClick: readAgain, icon: <RefreshCw size={ICON_SIZE.md} aria-hidden />, testId: 'work-status-read-again' };
  if (status === 'late') {
    return beside(stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="late" title={t('unreadable', { repo: folder })} body={t('lateBody')} action={againAction} />, chooseButton), t('startWork.cannot.unread', { folder }));
  }
  if (status === 'git-refused') {
    return beside(stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="git-refused" title={t('gitRefused', { repo: folder })} body={t('gitRefusedBody')} action={againAction} />, chooseButton), t('startWork.cannot.unread', { folder }));
  }
  // Nothing was connected or picked, and the open folder holds no repository: the first connection is made here.
  if (status === 'not-repository' && chosen === null && bound.root === null) {
    return beside(stagePage(<WorkshopPreviewStage goneProject={bound.goneProject} onChoose={choose} onChooseOther={choose} onConnected={readAgain} />), t('startWork.cannot.none'));
  }
  if (status === 'not-repository') {
    return beside(stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="not-repository" title={t('notRepository', { folder })} body={t('notRepositoryBody')} action={chooseAgain} />), t('startWork.cannot.notRepository', { folder }));
  }

  return (
    <MonitorScreen
      key={root}
      root={root}
      snapshot={snapshot}
      vaultRoot={vaultRoot}
      codeFolder={bound.root}
      search={search}
      comparedRoot={readyRoot === bound.root ? readyRoot : null}
      readAtMs={readAtMs}
      heldSinceMs={failure === 'late' || failure === 'stopped' ? readAtMs : null}
      isStopped={failure === 'stopped'}
      isChosenHere={chosen !== null}
      isWhereArrived={isWhereArrived}
      chooseButton={chooseButton}
      onChooseFolder={choose}
    />
  );
}

/** Work's own way to another folder, a line at its list's foot. */
function ChooseLine({ hasFolder, onChoose }: { hasFolder: boolean; onChoose: () => void }) {
  const t = useTranslations('codeFolder');
  return <button type="button" data-testid="work-status-choose" onClick={onChoose} className={FOOT_CLASS}>{t(hasFolder ? 'chooseOtherCode' : 'pickerTitle')}</button>;
}

/** The tasks Atlas started, where no repository can be read. Nothing else is read, and none of the folder's name is said of them. */
function StartedTasks({ unusable, isWhereArrived, onChooseFolder, ...read }: Pick<MonitorRead, 'root' | 'vaultRoot' | 'search'> & { unusable: UnusableFolder; isWhereArrived: boolean; onChooseFolder: () => void }) {
  const monitor = useMonitor({ ...read, snapshot: null, codeFolder: null, isUsable: false });
  return <Suspense fallback={<RouteLoadingFallback />}><WorkScreen monitor={monitor} notice={null} chooseRepository={<ChooseLine hasFolder={read.root !== ''} onChoose={onChooseFolder} />} onChooseFolder={onChooseFolder} unusable={unusable} isWhereArrived={isWhereArrived} /></Suspense>;
}

/** The system whose missing reads leave this tab with nothing to draw but that fact. */
function unreadHere({ platform, address: { tab } }: Monitor): 'windows' | 'linux' | null {
  if (platform === 'windows') return tab === 'worktrees' ? null : 'windows';
  return platform === 'linux' && (tab === 'timeline' || tab === 'resources') ? 'linux' : null;
}

/** How old the board is, said while later reads of it are late or come without the processes. */
function BoardAge({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { words } = useAge(sinceMs, nowMs);
  return <span data-testid="work-status-board-age" className="ml-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('trees.read', { age: t('age.ago', { age: words }) })}</span>;
}

/** One repository: Work where Atlas runs terminals, and the tabs under one toolbar. */
function MonitorScreen({ comparedRoot, readAtMs, isStopped, isChosenHere, isWhereArrived, chooseButton, onChooseFolder, ...read }: MonitorRead & { isWhereArrived: boolean; comparedRoot: string | null; readAtMs: number; isStopped: boolean; isChosenHere: boolean; chooseButton: ReactNode; onChooseFolder: () => void }) {
  const t = useTranslations('workStatus');
  const { heldSinceMs = null } = read;
  const monitor = useMonitor(read);
  const cleanup = useCleanup();
  useScreenEscape(monitor.selected !== null, () => monitor.go.select(null));
  const { address: { tab }, sessions, switches, load: { namesGone } } = monitor;
  useEffect(() => {
    if (namesGone || !switches.list || !switches.names || !switches.steps) forgetPorts();
  }, [namesGone, switches.list, switches.names, switches.steps]);
  useEffect(() => forgetPorts, []);
  const running = sessions.filter(session => session.endedAtMs === null).length;
  const unread = unreadHere(monitor);
  const startsWork = monitor.platform !== 'windows';
  const isWork = tab === 'sessions' && startsWork;
  // Only the repository Harness reads has a Conflicts tab to open, and only the tabs say what collides: Work
  // shows none of it, and comparing runs Git in every changed worktree. This screen's own watch says when again.
  const conflicts = useHarnessConflicts(isWork ? null : comparedRoot, readAtMs).count ?? 0;
  if (isWork) {
    const notice = isStopped || heldSinceMs !== null ? (
      <div className="px-4 pb-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
        {isStopped ? <p role="status" data-testid="work-status-stopped">{t('idle.stoppedBody')}</p> : null}
        {heldSinceMs === null ? null : <BoardAge sinceMs={heldSinceMs} nowMs={monitor.nowMs} />}
      </div>
    ) : null;
    return <Suspense fallback={<RouteLoadingFallback />}><WorkScreen monitor={monitor} notice={notice} chooseRepository={isChosenHere ? <ChooseLine hasFolder onChoose={onChooseFolder} /> : null} onChooseFolder={onChooseFolder} isWhereArrived={isWhereArrived} /></Suspense>;
  }
  return (
    <main
      key="monitor"
      id="main"
      data-work-status-surface
      aria-busy={monitor.reading}
      className="topology-ui-scale flex h-full min-h-0 flex-col bg-[color:var(--color-panel)] [&>[data-page-toolbar]]:pr-5 text-[color:var(--color-text-primary)]"
    >
      <PageHeaderBar
        frame="panes"
        title={startsWork ? t('startWork.computer') : t('title')}
        parent={startsWork ? { label: t('startWork.screen'), testId: 'monitor-to-work', onOpen: () => monitor.go.openTab('sessions') } : undefined}
        meta={heldSinceMs === null ? chooseButton : <>{chooseButton}<BoardAge sinceMs={heldSinceMs} nowMs={monitor.nowMs} /></>}
        tabsTestId="monitor-tabs"
        tabs={(
          <>
            <TabBar
              ariaLabel={t('tab.label')}
              placement="toolbar"
              idPrefix="monitor"
              activeKey={tab}
              onSelect={key => {
                const next = TABS.find(candidate => candidate === key);
                if (next) monitor.go.openTab(next);
              }}
              items={(startsWork ? COMPUTER_TABS : TABS).map(key => ({
                key,
                label: t(`tab.${key}`),
                testId: `monitor-tab-${key}`,
                count: key === 'sessions' && !monitor.reading && monitor.processesUnread === null ? running : undefined,
                ...(key === 'worktrees' && conflicts > 0 ? { warning: true, ariaLabel: `${t('tab.worktrees')}, ${t('header.conflicts', { count: conflicts })}` } : null),
              }))}
            />
            {tab === 'sessions' ? null : <WaitingPill monitor={monitor} />}
          </>
        )}
        actions={(
          <>
            <Vitals monitor={monitor} />
            <WorkStatusReads line={sessionListLine(monitor.sessionList, isStopped || monitor.processesUnread === 'stopped')} choices={switches} />
          </>
        )}
      />
      {/* Apart from the board's age, which shares one line with the toolbar and has no room for it. */}
      {isStopped ? <p role="status" data-testid="work-status-stopped" className="max-w-prose px-5 pt-3 text-body leading-body text-[color:var(--color-text-secondary)] md:px-10 min-[1800.02px]:px-16.5">{t('idle.stoppedBody')}</p> : null}
      <div
        role="tabpanel"
        id={`monitor-tabpanel-${tab}`}
        aria-labelledby={`monitor-tab-${tab}`}
        data-testid="agents-working"
        className="flex min-h-0 flex-1 flex-col"
      >
        {unread ? (
          <p data-testid="monitor-platform" className="max-w-prose px-5 pt-6 text-body leading-body text-[color:var(--color-text-secondary)] md:px-10 min-[1800.02px]:px-16.5">{t(`platform.${unread}`)}</p>
        ) : (
          <>
            {tab === 'sessions' ? <SessionsTab monitor={monitor} /> : null}
            {tab === 'timeline' ? <TimelineTab monitor={monitor} /> : null}
            {tab === 'resources' ? <ResourcesTab monitor={monitor} /> : null}
            {tab === 'worktrees' ? <WorktreesTab monitor={monitor} conflicts={conflicts} /> : null}
          </>
        )}
      </div>
      <MonitorSpeech monitor={monitor} />
      {cleanup.phase !== 'idle' ? <CleanupDialog state={cleanup} actions={CLEANUP_ACTIONS} /> : null}
    </main>
  );
}
