import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { FolderGit2, RefreshCw } from 'lucide-react';

import { useHarnessConflicts } from '@/entities/harness-conflicts';
import { standsIn } from '@/features/projects-folder';
import { cn } from '@/shared/lib/cn';
import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { computerPanel, useIsComputerPanelOpen } from '@/shared/lib/work-status/bar-panels';
import { useWhileClosedPage } from '@/shared/lib/started-work/while-closed';
import { isUngranted, isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, PageHeaderBar, RouteLoadingFallback } from '@/shared/ui';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME_FORM, PAGE_STAGE_FILL } from '@/shared/ui/tokens/page-frame';
import { isCodeWithoutMap } from '@/shared/lib/vault-folder/project-vault-dir';

import { ComputerPanel, forgetPorts, type MonitorRead, PLAIN_ADDRESS, searchWith, sessionListLine, useAge, useArrivingSession, useMonitor, useWorkRepository, useWorkStatus } from '@/widgets/work-monitor';
import { useKeptSession } from '../model/use-kept-session';
import { WorkshopPreviewStage } from './WorkshopPreviewStage';
import { WorkStatusStage } from './WorkStatusStage';
import type { UnusableFolder } from './work/WorkScreen';

const subscribe = () => () => {};
const serverSnapshot = () => false;
const MAIN_CLASS = 'flex min-h-full flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]';
type WorkScreenPart = typeof import('./work/WorkScreen');

let hereAlready: WorkScreenPart['default'] | null = null;
/** It brings the terminal with it, so the route loads it apart, before the page takes the last screen's place. */
export const loadWorkScreen = (): Promise<WorkScreenPart> =>
  import('./work/WorkScreen').then((part) => {
    hereAlready = part.default;
    return part;
  });
/** Reads the started tasks without the screen, so that what runs in them is known from then on. */
export const lookAtTasks = (): Promise<void> => loadWorkScreen().then(({ refreshTasks }) => refreshTasks());

const WorkScreenToCome = lazy(loadWorkScreen);

/** Drawn at once where it is here: a lazy one shows its fallback for a frame even then. */
function WorkScreen(props: ComponentProps<WorkScreenPart['default']>) {
  const [Screen] = useState(() => hereAlready ?? WorkScreenToCome);
  return <Suspense fallback={<RouteLoadingFallback />}><Screen {...props} /></Suspense>;
}

/** Work: the tasks and agents of the chosen repository, and what this computer does under them, beside one list. */
export function WorkStatusPage({ search }: { search: MonitorSearch }) {
  const t = useTranslations('workStatus');
  const git = useTranslations('atlasGit');
  const connect = useTranslations('codeFolder');
  const native = useSyncExternalStore(subscribe, isWorkStatusAvailable, serverSnapshot);
  const { root, isRootKnown: rootKnown, vaultRoot, bound, chosen, home, visit, readAttempt, readAgain, choose } = useWorkRepository(native);
  // A session pressed in the menu bar names its repository, which may not be the one connected here; another screen's worktree names a folder of it.
  const arriving = useArrivingSession();
  const { root: boundRoot, goneProject, settled: isBoundKnown } = bound;
  const isReadUnasked = arriving !== null && (boundRoot === null ? arriving.isOfOpenFolder && goneProject === null : boundRoot === arriving.repository || (('worktree' in arriving || 'worktreePath' in arriving) && standsIn(arriving.repository, boundRoot)));
  const showArriving = useEffectEvent(() => visit(isReadUnasked ? null : arriving?.repository ?? null));
  useEffect(() => {
    if (arriving !== null && isBoundKnown) showArriving();
  }, [arriving, isBoundKnown]);
  const { snapshot, failure, readAtMs } = useWorkStatus(root, readAttempt);
  // The preview mounts once its words are known: never before the folder restore has answered, and a read
  // in flight keeps the preview that was already showing (a pick, or a re-grant), so its plate never plays twice.
  const readPending = root !== null && snapshot === null && failure === null;
  // Until then the Work of the last repository, or one whose folder is not read yet, stands here and is replaced.
  const arrivesIn = arriving === null || !isBoundKnown ? null : isReadUnasked ? boundRoot ?? vaultRoot : arriving.repository;
  const isWhereArrived = arrivesIn !== null && root === arrivesIn && !readPending;
  const showsPreview = (!root && rootKnown) || isUngranted(snapshot?.status);
  const [previewHeld, setPreviewHeld] = useState(false);
  if (!readPending && previewHeld !== showsPreview) setPreviewHeld(showsPreview);

  const readyRoot = snapshot?.status === 'ready' ? snapshot.root : null;

  // Another repository starts from the plain address: its sessions were the last one's.
  const replaceSearch = useReplaceSearch<MonitorSearch>();
  // A notice of the disk or a link names this computer: its panel opens over Work, and the address is Work's own again.
  const asksComputer = search.view === 'resources';
  useEffect(() => {
    if (!asksComputer) return;
    computerPanel.open();
    replaceSearch(previous => ({ ...previous, view: undefined }));
  }, [asksComputer, replaceSearch]);
  // Put away, or kept in an address of an earlier run: Work itself stands there.
  const isPageGone = useWhileClosedPage() === null && search.view === 'while-closed';
  useEffect(() => {
    if (isPageGone) replaceSearch(previous => ({ ...previous, view: undefined }));
  }, [isPageGone, replaceSearch]);
  const shownRoot = useRef(root);
  useEffect(() => {
    if (root === null || root === shownRoot.current) return;
    if (shownRoot.current !== null) replaceSearch(previous => searchWith(previous, PLAIN_ADDRESS));
    shownRoot.current = root;
  }, [root, replaceSearch]);

  // Beside the shell's own way to open an ontology folder: each names the folder it opens.
  const chooseButton = (
    // One line of text with the icon in it: a flex row would stand the icon, not the words, on the page name's
    // baseline. The margin keeps the button from moving the name off the line it has on other pages.
    <Button size="sm" variant="ghost" data-testid="work-status-choose" className="-my-1" onClick={() => void choose()}>
      <span><FolderGit2 size={ICON_SIZE.md} aria-hidden className="mr-2 inline-block align-text-bottom" />{connect(root ? 'chooseOtherCode' : 'pickerTitle')}</span>
    </Button>
  );
  const stagePage = (stage: ReactNode, meta?: ReactNode) => (
    // Keyed apart from the list's <main>: a reused node would carry the list's height into the stage's first frame.
    <main key="stage" id="main" data-work-status-surface className={MAIN_CLASS}>
      <PageHeaderBar title={t('title')} meta={meta} />
      <section data-testid="agents-working" className="flex min-h-0 flex-1 flex-col">
        {/* Merged so the stage's bottom breath wins over the form frame's: every stage shares the wait's centre. */}
        <div className={cn(PAGE_FRAME_FORM, PAGE_STAGE_FILL)}>{stage}</div>
      </section>
    </main>
  );

  /** A folder that cannot be read takes the place of a new task alone: the tasks started before stay in reach. */
  const beside = (page: ReactNode, says: string, { isGranted = true, opensTerminal = false } = {}) =>
    <StartedTasks home={home} showsWork={search.view === undefined || search.view === 'while-closed' || asksComputer || (isGranted && search.view !== 'worktrees')} isWhereArrived={isWhereArrived} root={root ?? ''} vaultRoot={vaultRoot} search={search} onChooseFolder={() => void choose()} unusable={{ says, isGranted, opensTerminal, withoutTasks: page, unknown: stagePage(null) }} />;

  // The exported page and the first client frame hold the header alone; the bridge answers after hydration.
  if (!native || !rootKnown) return stagePage(null);
  const status = failure === 'late' && snapshot === null ? 'late' : failure === 'failed' ? 'unreadable' : snapshot?.status;
  if (!root || isUngranted(status) || (readPending && previewHeld)) {
    return beside(
      stagePage(<WorkshopPreviewStage goneProject={bound.goneProject} ungrantedRoot={root && isUngranted(status) ? snapshot?.root || root : undefined} newerGrants={status === 'ungranted-newer'} onChoose={() => void choose()} onChooseOther={() => void choose()} onConnected={readAgain} />),
      root ? t('startWork.cannot.ungranted', { folder: folderName(snapshot?.root || root) }) : t('startWork.cannot.none'),
      { isGranted: false },
    );
  }
  const folder = folderName(snapshot?.root || root);
  if (status === 'git-missing') return beside(stagePage(<WorkStatusStage state="git-missing" title={git('install.title')} body={git('install.body')} />), t('startWork.cannot.gitMissing'));
  // A read that failed and a folder that is not a repository both end in choosing the folder again.
  const chooseAgain = { label: connect('chooseOther'), onClick: () => void choose(), icon: <FolderGit2 size={ICON_SIZE.md} aria-hidden />, testId: 'work-status-choose' };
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
  if (status === 'not-repository' && chosen === null && bound.root === null && !(vaultRoot !== null && isCodeWithoutMap(vaultRoot))) {
    return beside(stagePage(<WorkshopPreviewStage goneProject={bound.goneProject} onChoose={() => void choose()} onChooseOther={() => void choose()} onConnected={readAgain} />), t('startWork.cannot.none'));
  }
  if (status === 'not-repository') {
    return beside(stagePage(<ReadFailedStage data-testid="work-status-stage" data-work-status-state="not-repository" title={t('notRepository', { folder })} body={t('notRepositoryBody')} action={chooseAgain} />), t('startWork.cannot.notRepository', { folder }), { opensTerminal: true });
  }

  return (
    <MonitorScreen
      key={root}
      root={root}
      home={home}
      snapshot={snapshot}
      vaultRoot={vaultRoot}
      codeFolder={bound.root}
      search={search}
      comparedRoot={readyRoot === bound.root ? readyRoot : null}
      ticketsOf={isBoundKnown && goneProject === null ? boundRoot ?? vaultRoot : null}
      isInGit={chosen === null && (boundRoot === null ? vaultRoot !== null : bound.isOfOpenRepository)}
      readAtMs={readAtMs}
      heldSinceMs={failure === 'late' || failure === 'stopped' ? readAtMs : null}
      isStopped={failure === 'stopped'}
      isWhereArrived={isWhereArrived}
      onChooseFolder={() => void choose()}
    />
  );
}

/** The tasks Atlas started, where no repository can be read, and over them this computer where the folder itself is granted. None of the folder's name is said of them. */
function StartedTasks({ home, unusable, showsWork, isWhereArrived, onChooseFolder, ...read }: Pick<MonitorRead, 'root' | 'vaultRoot' | 'search'> & { home: string | null; unusable: UnusableFolder; /** Otherwise what was asked for cannot be shown here, and why is said in its place. */ showsWork: boolean; isWhereArrived: boolean; onChooseFolder: () => void }) {
  const { isGranted } = unusable;
  const isComputerOpen = useIsComputerPanelOpen();
  // Nothing is sampled for what does not stand.
  const isComputerShown = isGranted && isComputerOpen;
  const monitor = useMonitor({ ...read, snapshot: null, codeFolder: null, isUsable: false, computerRoot: isComputerShown ? read.root : null });
  if (!showsWork) return <>{unusable.withoutTasks}<ComputerPanel monitor={monitor} onChooseFolder={isGranted ? undefined : onChooseFolder} /></>;
  return <WorkScreen monitor={monitor} home={home} notice={null} onChooseFolder={onChooseFolder} unusable={unusable} isWhereArrived={isWhereArrived} />;
}

/** How old the board is, said while later reads of it are late or come without the processes. */
function BoardAge({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus');
  const { words } = useAge(sinceMs, nowMs);
  return <span data-testid="work-status-board-age" className="ml-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('trees.read', { age: t('age.ago', { age: words }) })}</span>;
}

/** One repository: its tasks and sessions in the list, and what was chosen of them, or this computer, beside it. */
function MonitorScreen({ home, comparedRoot, ticketsOf, isInGit, readAtMs, isStopped, isWhereArrived, onChooseFolder, ...read }: MonitorRead & { home: string | null; isWhereArrived: boolean; ticketsOf: string | null; isInGit: boolean; comparedRoot: string | null; readAtMs: number; isStopped: boolean; onChooseFolder: () => void }) {
  const t = useTranslations('workStatus');
  const { heldSinceMs = null } = read;
  const monitor = useMonitor({ ...read, isWhereArrived, search: useKeptSession(read.search, read.root) });
  const { address: { tab }, switches, load: { namesGone } } = monitor;
  useEffect(() => {
    if (namesGone || !switches.list || !switches.names || !switches.steps) forgetPorts();
  }, [namesGone, switches.list, switches.names, switches.steps]);
  useEffect(() => forgetPorts, []);
  // Only the repository Harness reads has a Conflicts tab to open, and only Worktrees says what collides:
  // comparing runs Git in every changed worktree. This screen's own watch says when again.
  const conflicts = useHarnessConflicts(tab === 'worktrees' ? comparedRoot : null, readAtMs).count ?? 0;
  const notice = isStopped || heldSinceMs !== null ? (
    <div className="px-4 pb-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
      {isStopped ? <p role="status" data-testid="work-status-stopped">{t('idle.stoppedBody')}</p> : null}
      {heldSinceMs === null ? null : <BoardAge sinceMs={heldSinceMs} nowMs={monitor.nowMs} />}
    </div>
  ) : null;
  return (
    <WorkScreen monitor={monitor} home={home} notice={notice} conflicts={conflicts} readsLine={sessionListLine(monitor.sessionList, isStopped || monitor.processesUnread === 'stopped')} onChooseFolder={onChooseFolder} isWhereArrived={isWhereArrived} ticketsOf={ticketsOf} isInGit={isInGit} />
  );
}
