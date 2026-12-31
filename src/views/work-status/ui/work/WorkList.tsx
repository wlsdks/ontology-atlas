import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react';
import { AppWindow, Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { newWorktreeKeyWords } from '@/shared/lib/keyboard/new-worktree-key';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { ResizeEdge } from '@/shared/ui/controls/resize-edge';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { RowStanding } from '../../model/talk/row-standing';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import type { LeftInRow } from '../../model/work/left-to-do';
import { inHeldOrder, isOnlyRunning, type ListRow, type Monitor, useFrozen, waitsForPerson, type WorkRow, type WorkRows } from '@/widgets/work-monitor';
import { NEW_TASK } from '../../model/work/start-boxes';
import { isOpen } from '../../model/work/task-terminals';
import type { DeskState } from '../../model/work/work-desk';
import type { RowCame } from './came/what-came';
import { TakenOffRow } from './TakenOffRow';
import type { TaskSpell } from './TaskState';
import { useHandHold } from './use-hand-hold';
import { ListHead } from './list/ListHead';
import { FolderHead } from './list/FolderHead';
import { foldedProjects, hiddenProjects, listGrouping, listShowsOutside, openRestLines, STATE_LINE, taskOrder } from './list/list-view';
import { folderKey } from './list/project-folders';
import { projectGroupsOf, type ProjectGroup } from './list/project-groups';
import { ProjectHead } from './list/ProjectHead';
import { FolderChoices, ProjectChoices } from './list/sort-choices';
import { SortMenu } from './list/SortMenu';
import { useArrangement } from './list/use-arrangement';
import { RestLine } from './list/rests/RestLine';
import type { RestedRow } from './list/rests/RestRow';
import { useRestsInList } from './list/rests/use-rests-in-list';
import type { StemPlace } from './list/Stem';
import type { TaskRest } from '../../model/work/put-away';
import type { TaskProject } from '../../model/work/task-projects';
import type { ListWidth } from './panels/list-width';
import { RAISED_CLASS, rowPressClass } from './work-classes';
import { WorkRowItem } from './WorkRowItem';
import { WorktreeCard } from './worktree-card/WorktreeCard';

/** When an open agent came to rest, as its row says it. */
const restedAtMs = (session: ListRow | null): number | null => (session?.agent.line.kind === 'finished' ? session.agent.line.endedAtMs : null);

export interface WorkListProps {
  monitor: Monitor;
  list: WorkRows;
  /** The agents that run in a tab of a project's own folder. */
  inTabs: readonly ListRow[];
  /** The project an agent works in that is no task's. */
  placeOf: (session: ListRow) => string;
  /** The row whose content is shown beside the list; `null` while the box is. */
  chosen: string | null;
  /** What the conversation beside the list says of its row. */
  standsOf: (row: WorkRow) => RowStanding | null;
  /** What came of a task, for its row. */
  cameOf: (row: WorkRow) => RowCame | null;
  /** Since when nothing goes on in a task; `null` while something does. */
  restOf: (row: WorkRow) => TaskRest | null;
  /** The tasks and who works in them are read. */
  isRead: boolean;
  /** What came of the tasks is read. */
  areEndsTold: boolean;
  isNewShown: boolean;
  width: ListWidth;
  /** While its edge is dragged. */
  onWidth: (width: number) => void;
  /** The projects a task can start in, in their folder's order. */
  projects: readonly TaskProject[];
  /** The one whose own folder fills the page with its terminals, which stand beside no task. */
  openFolder: string | null;
  /** Of a project's own folder; `null` where there is none, `undefined` until it is read. */
  branchOf: (project: string) => string | null | undefined;
  onOpenFolder: (project: string) => void;
  onAddProject: (path: string) => void;
  /** The task whose stage offers Continue itself. */
  continuesThere: string | null;
  state: Pick<DeskState, 'endedAtMs' | 'refusal' | 'stopping' | 'takenOffAtMs' | 'removed' | 'going' | 'notDeleted' | 'removing'>;
  spellOf: (row: WorkRow) => TaskSpell;
  nameOf: (row: WorkRow) => string;
  /** What the project of a repository is called. */
  projectNameOf: (repository: string) => string;
  /** The account of an agent where it has several, else what the agent is called. */
  agentNameOf: (row: WorkRow) => string | null;
  /** Several accounts work here, so a row's mark alone does not say whose agent it is. */
  tellsAccounts: boolean;
  /** What a task's worktree still holds; `null` until it is known. */
  leftOf: (task: StartedTask) => LeftInRow | null;
  changesOf: (task: StartedTask) => TaskChangesRead | null;
  /** What the screen says of its own reads, at the list's foot. */
  notice: ReactNode;
  /** In the project whose own button was pressed. */
  onNew: (project?: string) => void;
  onChoose: (row: WorkRow) => void;
  onContinue: (task: string) => void;
  onPutBack: (task: string) => void;
  /** The rows in the order they stand, after each time they are drawn. */
  onDrawn: (keys: readonly string[]) => void;
  ref: RefObject<HTMLElement | null>;
}

/** Between the boxes of two projects. */
type SortedThing = { kind: 'project'; path: string } | { kind: 'folder'; id: string };
type Drag = Pick<ReturnType<typeof useArrangement>['drag'], 'draggedKey' | 'offsetOf'>;

const shiftOf = ({ offsetOf }: Drag, key: string) => (offsetOf(key) === 0 ? undefined : { transform: `translateY(${offsetOf(key)}px)` });
const draggedClass = ({ draggedKey }: Drag, key: string, raised = 'bg-[color:var(--color-raised)]') =>
  draggedKey === null ? undefined : draggedKey === key ? cn('relative z-1 cursor-grabbing', raised) : 'transition-transform duration-(--motion-fast) motion-reduce:transition-none';
const isMenuKey = ({ key, shiftKey }: KeyboardEvent) => key === 'ContextMenu' || (shiftKey && key === 'F10');

const STANDINGS = ['waits', 'works', 'rests'] as const;

const sessionRow = (session: ListRow): WorkRow => ({ kind: 'session', key: session.key, session });

/** The projects with their tasks, who waits first in each; the agents started elsewhere. */
export function WorkList({ monitor, list, inTabs, placeOf, chosen, standsOf, cameOf, restOf, isRead, areEndsTold, isNewShown, width, onWidth, projects, openFolder, branchOf, onOpenFolder, onAddProject, continuesThere, state, spellOf, nameOf, projectNameOf, agentNameOf, leftOf, changesOf, notice, onNew, onChoose, onContinue, onPutBack, onDrawn, ref, tellsAccounts }: WorkListProps) {
  const t = useTranslations('workStatus.startWork');
  const { nowMs } = monitor;
  const elsewhereId = useId();
  const pane = useRef<HTMLDivElement>(null);
  const held = useHandHold(pane);
  const order = taskOrder.use();
  const startedAt = (row: WorkRow) => (row.kind === 'task' ? row.task.startedAt : 0);
  const listed = order === 'newest' ? list.rows.toSorted((a, b) => startedAt(b) - startedAt(a)) : list.rows;
  const [keys] = useFrozen(listed.map((row) => row.key), held);
  // Under the hand a row says its new state at once, but none moves, leaves or grows: only those that stood in full stay so.
  const [inFull] = useFrozen(list.rows.filter((row) => waitsForPerson(row.session) && row.key !== chosen).map((row) => row.key), held);
  const sessions = [...list.elsewhere, ...list.rows.flatMap((row) => (row.kind === 'session' ? [row.session] : []))];
  // By number, which an agent keeps: a place that followed its state would move at every step.
  const elsewhere = sessions
    .filter((session) => (held ? !keys.includes(session.key) : !waitsForPerson(session)))
    .toSorted((a, b) => a.number - b.number);
  const isInAtlas = ({ agent }: ListRow) => agent.tool === 'atlas' || agent.terminal === 'atlas';
  const [inAtlas, outside] = [[...inTabs, ...elsewhere.filter(isInAtlas)], elsewhere.filter((session) => !isInAtlas(session))];
  const below = new Set(elsewhere.map(({ key }) => key));
  const grouping = listGrouping.use();
  const showsOutside = listShowsOutside.use();
  const folded = foldedProjects.use();
  const standingOf = (row: WorkRow): 'waits' | 'works' | 'rests' => {
    const heard = standsOf(row)?.is;
    if (heard ? heard === 'waits' : waitsForPerson(row.session)) return 'waits';
    const isMaking = row.kind === 'task' && row.task.phase.is === 'making';
    return isMaking || (heard ? heard === 'works' : spellOf(row).doing === 'starts' || row.session?.agent.state === 'working') ? 'works' : 'rests';
  };
  const all = inHeldOrder([...list.rows.filter((row) => row.kind === 'task'), ...sessions.filter(({ key }) => !below.has(key)).map(sessionRow)], held ? keys : listed.map(({ key }) => key));
  const allRows = [...all, ...inAtlas.map(sessionRow)];
  const isByProject = grouping === 'project';
  const hidden = hiddenProjects.use();
  const allGroups = projectGroupsOf(allRows, projects, placeOf, projectNameOf);
  /** The way back from a deletion stands in its row, and so does what went wrong. */
  const hasWord = ({ key }: WorkRow) => state.takenOffAtMs[key] !== undefined || state.notDeleted.has(key) || state.refusal?.task === key;
  const lineOf = (key: string) => {
    const group = isByProject ? allGroups.find(({ rows: ofIt }) => ofIt.some((row) => row.key === key)) : null;
    return { name: group?.path ?? STATE_LINE, rows: group?.rows ?? allRows };
  };
  const { rests, move, openLines, isAway, standsInList, placeOf: placeInList, keep } = useRestsInList({ pane, rows: list.rows, restOf, hasToStand: hasWord, lineOf, chosen, held, nowMs, isRead, areEndsTold });
  // A hidden project is seen while it needs the person, or while they are in it.
  const isSeen = ({ path, rows: ofIt }: ProjectGroup) => !hidden.includes(path) || openFolder === path || ofIt.some((row) => row.key === chosen || hasWord(row) || standingOf(row) === 'waits');
  const arrangement = useArrangement({ all: allGroups, isSeen, pane });
  const { drag, folderDrag } = arrangement;
  const groups = [...arrangement.loose, ...arrangement.folders.flatMap((folder) => folder.groups)];
  const seen = new Set(groups.flatMap((group) => group.rows.map(({ key }) => key)));
  const rows = allRows.filter(({ key }) => seen.has(key));
  const ownFolders = new Set(monitor.worktrees.flatMap(({ id, mainCheckout }) => (mainCheckout ? [id] : [])));
  const isInOwnFolder = (session: ListRow) => session.agent.worktreeId === null || ownFolders.has(session.agent.worktreeId) || placeOf(session) !== monitor.root;
  const stemOf = (row: WorkRow): StemPlace => (row.kind === 'session' && isInOwnFolder(row.session) ? 'own' : 'worktree');
  /** The line passes the project's own folder first, and the worktrees leave it below. */
  const onStemOf = (group: ProjectGroup) => group.rows.map((row) => ({ row, stem: stemOf(row) })).sort((a, b) => Number(a.stem === 'worktree') - Number(b.stem === 'worktree'));
  const drawn = (isByProject ? groups.flatMap((group) => onStemOf(group).map(({ row }) => row)) : STANDINGS.flatMap((standing) => rows.filter((row) => standingOf(row) === standing))).filter((row) => !isAway(row) || row.key === chosen).map(({ key }) => key);
  useEffect(() => onDrawn(drawn));
  useRowGlide(pane, [...rows.filter((row) => !isAway(row)), ...outside].map(({ key }) => `${key}:${inFull.includes(key)}`).join());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ of: SortedThing; at: { left: number; top: number } } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const sorting = useDismissibleMenu({ closeOnFocusAway: true, returnToRef: opener });
  const askAt = (of: SortedThing, element: HTMLElement, at: { left: number; top: number }) => {
    opener.current = element;
    setAsked({ of, at });
    sorting.setOpen(true);
  };
  const under = (element: HTMLElement) => {
    const { left, bottom } = element.getBoundingClientRect();
    return { left, top: bottom + 4 };
  };
  const openMenu = (of: SortedThing, event: ReactMouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    event.preventDefault();
    // The keys ask from the row itself, and a system that also sends a pointer's event for them tells no place.
    const isPointed = 'clientX' in event && (event.clientX !== 0 || event.clientY !== 0);
    askAt(of, event.currentTarget, isPointed ? { left: event.clientX, top: event.clientY } : under(event.currentTarget));
  };
  const openMenuAt = (of: SortedThing, element: HTMLElement) => (sorting.open && opener.current === element ? sorting.setOpen(false) : askAt(of, element, under(element)));
  /** What was chosen says itself where the keyboard goes; else back to what was asked. */
  const choose = (act: () => void) => () => {
    sorting.setOpen(false);
    opener.current?.focus({ preventScroll: true });
    act();
  };
  const [card, setCard] = useState<{ task: string; beside: DOMRect } | null>(null);
  // Put back, the task comes with its row alone, not with the card its deletion was pressed in.
  if (card && state.takenOffAtMs[card.task] !== undefined) setCard(null);
  const cardRow = card && list.rows.find(({ key }) => key === card.task);
  const item = (row: WorkRow, stem?: StemPlace) => (
    <WorkRowItem
      key={row.key}
      row={row}
      stem={stem}
      name={nameOf(row)}
      chosen={row.key === chosen}
      isAskedInFull={waitsForPerson(row.session) && row.key !== chosen && inFull.includes(row.key)}
      held={held}
      project={!isByProject && groups.length > 1 && !outside.some(({ key }) => key === row.key) ? projectNameOf(row.kind === 'task' ? row.task.repository : placeOf(row.session)) : null}
      agentName={agentNameOf(row)}
      isAgentNameSeen={tellsAccounts || row.session?.agent.tool === 'atlas'}
      isStopping={state.stopping.has(row.key)}
      isRemoving={state.removing.has(row.key)}
      stayedListed={state.refusal?.task === row.key && state.refusal.why.is === 'lineStays'}
      isNotDeleted={state.notDeleted.has(row.key)}
      endedAtMs={state.endedAtMs[row.key] ?? null}
      spell={spellOf(row)}
      stands={standsOf(row)}
      came={cameOf(row)}
      left={row.kind === 'task' ? leftOf(row.task) : null}
      changes={row.kind === 'task' ? changesOf(row.task) : null}
      continuesThere={row.key === continuesThere}
      nowMs={nowMs}
      sessionsReadAtMs={monitor.sessionsReadAtMs}
      onChoose={() => onChoose(row)}
      onContinue={() => onContinue(row.key)}
      onCard={row.kind === 'task' && row.task.phase.is === 'ready' ? (element) => setCard({ task: row.key, beside: element.getBoundingClientRect() }) : undefined}
    />
  );
  const rowOf = (row: WorkRow, stem?: StemPlace) => state.takenOffAtMs[row.key] === undefined ? item(row, stem) : (
    <TakenOffRow key={row.key} stem={stem} name={nameOf(row)} atMs={state.takenOffAtMs[row.key]!} removed={state.removed[row.key] ?? null} isGoing={state.going.has(row.key)} onPutBack={() => onPutBack(row.key)} />
  );
  /** The line of the tasks among `among` that are put away, `null` where none is. */
  const restLineOf = (among: readonly WorkRow[], line: string) => {
    const rested = among.filter(isAway);
    if (rested.length === 0) return null;
    const rowWith = (key: string) => rested.find((row) => row.key === key)!;
    const lows = rested.map((row): RestedRow => ({ key: row.key, name: nameOf(row), project: !isByProject && groups.length > 1 && row.kind === 'task' ? projectNameOf(row.task.repository) : null, rest: rests.get(row.key) ?? null, standing: isRead ? standingOf(row) : 'rests', left: row.kind === 'task' ? leftOf(row.task) : null, isChosen: row.key === chosen }));
    return <RestLine key="rests" rows={lows} hasStem={isByProject} isOpen={openLines.includes(line)} move={move} nowMs={nowMs} onToggle={() => openRestLines.toggle(line)} onChoose={(key) => onChoose(rowWith(key))} onCard={(key, element) => setCard({ task: key, beside: element.getBoundingClientRect() })} />;
  };
  /** Grouped by state a project's rows stand elsewhere, so its head folds nothing. */
  const headOf = (group: ProjectGroup, isFolded: boolean) => (
    <ProjectHead
      group={group}
      branch={group.isOpen ? branchOf(group.path) : null}
      // The agent whose tab is in front is the open row then, not the folder.
      isShown={openFolder === group.path && !group.rows.some(({ key }) => key === chosen)}
      isFolded={isFolded}
      holdsOpen={group.rows.some(({ key }) => key === chosen)}
      waiting={group.rows.filter((row) => standingOf(row) === 'waits').length}
      working={group.rows.filter((row) => standingOf(row) === 'works').length}
      moves={isByProject ? {
        ...drag.handlersOf(group.path),
        onContextMenu: (event) => openMenu({ kind: 'project', path: group.path }, event),
        onKeyDown: (event) => {
          if (!arrangement.moveProject(event, group) && isMenuKey(event)) openMenu({ kind: 'project', path: group.path }, event);
        },
      } : undefined}
      onOpen={(event) => {
        if (!drag.endsDrag(event)) onOpenFolder(group.path);
      }}
      onFold={isByProject && group.rows.length > 0 ? () => foldedProjects.toggle(group.path) : undefined}
      onNew={() => onNew(group.path)}
    />
  );
  const boxOf = (group: ProjectGroup, isInFolder: boolean) => {
    const isFolded = folded.includes(group.path);
    const onStem = onStemOf(group);
    return (
      <section
        key={group.path}
        ref={arrangement.refOf(group.path)}
        aria-label={group.name}
        data-testid="work-project-group"
        style={shiftOf(drag, group.path)}
        className={cn('rounded-panel', isInFolder ? 'mb-1' : 'mx-2 mb-2', RAISED_CLASS, draggedClass(drag, group.path))}
      >
        {headOf(group, isFolded)}
        {isFolded || onStem.length === 0 ? null : <ul className="grid pb-1">{onStem.filter(({ row }) => standsInList(row)).map(({ row, stem }) => rowOf(row, stem))}{restLineOf(group.rows, group.path)}</ul>}
      </section>
    );
  };
  const folderBoxOf = ({ folder, groups: inside }: (typeof arrangement.folders)[number]) => {
    const { id, name } = folder;
    const key = folderKey(id);
    const isFolded = arrangement.isFolded(id);
    const insideRows = inside.flatMap((group) => group.rows);
    const menu = { kind: 'folder', id } as const;
    return (
      <section key={key} ref={arrangement.refOfFolder(id)} aria-label={name} data-testid="work-folder-box" style={shiftOf(folderDrag, key)} className={cn('relative mx-1 mb-2 flow-root rounded-page px-1', isFolded && 'py-1', draggedClass(folderDrag, key, ''))}>
        <span aria-hidden style={arrangement.reachOf(id)} className={cn('absolute inset-0 -z-1 rounded-page bg-[color:var(--frame-canvas)]', drag.draggedKey !== null && 'transition-[top,bottom] duration-(--motion-fast) motion-reduce:transition-none')} />
        <FolderHead
          ref={arrangement.refOf(key)}
          style={shiftOf(drag, key)}
          className={draggedClass(drag, key)}
          folder={folder}
          groups={inside}
          isFolded={isFolded}
          holdsOpen={inside.some(({ path }) => path === openFolder) || insideRows.some((row) => row.key === chosen)}
          waiting={insideRows.filter((row) => standingOf(row) === 'waits').length}
          working={insideRows.filter((row) => standingOf(row) === 'works').length}
          isRenaming={renaming === id}
          isMenuOpen={sorting.open && asked?.of.kind === 'folder' && asked.of.id === id}
          acts={{
            ...folderDrag.handlersOf(key),
            onContextMenu: (event) => openMenu(menu, event),
            onKeyDown: (event) => {
              if (arrangement.moveFolder(event, id, name)) return;
              if (event.key === 'F2') setRenaming(id);
              else if (isMenuKey(event)) openMenu(menu, event);
            },
          }}
          onFold={(event) => {
            if (!folderDrag.endsDrag(event)) arrangement.fold(id);
          }}
          onMenu={(opener) => openMenuAt(menu, opener)}
          onRename={(next) => arrangement.rename(id, next)}
          onRenamed={() => {
            setRenaming(null);
            // A press elsewhere closed it too, and has its own focus.
            if (document.activeElement === document.body) pane.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
          }}
        />
        {isFolded ? null : inside.length > 0 ? inside.map((group) => boxOf(group, true)) : <p className="px-2 pb-2.5 pt-0.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('list.folderEmpty')}</p>}
      </section>
    );
  };
  return (
    <nav ref={ref} aria-label={t('screen')} data-testid="work-list" className="relative flex w-(--work-list-w) flex-none flex-col pt-3">
      <div className={cn('mx-2 mb-1.5 flex-none rounded-card transition-colors', RAISED_CLASS, isNewShown ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-3)]')}>
        <button
          type="button"
          data-testid="work-new"
          data-new-worktree
          aria-current={isNewShown || undefined}
          aria-keyshortcuts={isApplePlatform() ? 'Meta+N' : 'Control+Shift+N'}
          data-row-button={NEW_TASK}
          onClick={() => onNew()}
          className={cn('flex h-10 items-center gap-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', rowPressClass)}
        >
          <Plus size={14} aria-hidden className={isNewShown ? undefined : 'text-[color:var(--color-text-tertiary)]'} />
          {t('new')}
          <span aria-hidden className="ml-auto text-label leading-label font-normal text-[color:var(--color-text-tertiary)]">{newWorktreeKeyWords()}</span>
        </button>
      </div>
      <ListHead projects={allGroups} onAdd={onAddProject} onNewFolder={isByProject ? () => setRenaming(arrangement.make(null)) : undefined} />
      <p role="status" className="sr-only">{arrangement.said}</p>
      <div ref={pane} data-testid="work-rows" className="relative isolate min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2 pt-1 [scrollbar-width:none]">
        {isByProject ? (
          <>
            {arrangement.loose.map((group) => boxOf(group, false))}
            {arrangement.folders.map(folderBoxOf)}
          </>
        ) : (
          <>
            {STANDINGS.map((standing) => {
              const standingRows = rows.filter((row) => (isAway(row) ? 'rests' : standingOf(row)) === standing);
              return standingRows.length === 0 ? null : (
                <section key={standing} aria-label={t(`list.${standing}`)} className="pb-2">
                  <h3 className="flex h-8 items-center px-5 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(`list.${standing}`)}</h3>
                  <ul className="grid [&>li:not(:last-child)]:mb-0.5">{standingRows.filter(standsInList).map((row) => rowOf(row))}{restLineOf(standingRows, STATE_LINE)}</ul>
                </section>
              );
            })}
            <div className="pt-2">{groups.filter(({ isOpen }) => isOpen).map((group) => <div key={group.path} className="mx-2">{headOf(group, false)}</div>)}</div>
          </>
        )}
        {showsOutside && outside.length > 0 ? (
          <section aria-labelledby={elsewhereId}>
            <h3 id={elsewhereId} className="flex items-center gap-1.5 px-5 pb-2 pt-5 text-label leading-label text-[color:var(--color-text-secondary)]"><AppWindow aria-hidden size={ICON_SIZE.sm} className="flex-none text-[color:var(--outside-light)]" /><span className="truncate">{t('elsewhere')}</span></h3>
            <ul data-testid="work-elsewhere" className="grid gap-0.5">{outside.map((session) => item(sessionRow(session)))}</ul>
          </section>
        ) : null}
      </div>
      {notice}
      <ResizeEdge side="right" width={width.width} min={width.least} max={width.most} usual={width.usual} label={t('list.resize')} hint={t('list.resizeHint')} testId="work-list-resize" onWidth={onWidth} onCommit={width.keep} />
      {sorting.open && asked ? (
        <SortMenu at={asked.at} surfaceRef={sorting.surfaceRef} label={t('list.sort')}>
          {asked.of.kind === 'project' ? <ProjectChoices path={asked.of.path} arrangement={arrangement} choose={choose} onMade={setRenaming} /> : <FolderChoices id={asked.of.id} arrangement={arrangement} choose={choose} onRename={setRenaming} />}
        </SortMenu>
      ) : null}
      {cardRow?.kind === 'task' && card ? (
        <WorktreeCard
          key={card.task}
          task={cardRow.task}
          name={nameOf(cardRow)}
          beside={card.beside}
          // Its row calls one that is open, with nothing known of its work, no more than running.
          state={cardRow.session && !isOnlyRunning(cardRow.session.agent) ? cardRow.session.agent.state : null}
          stands={standsOf(cardRow)}
          endedAtMs={cameOf(cardRow)?.ageOfMs ?? restedAtMs(cardRow.session) ?? (isOpen(cardRow.task) ? null : (state.endedAtMs[card.task] ?? null))}
          isStopping={state.stopping.has(card.task)}
          nowMs={nowMs}
          place={placeInList(cardRow.task)}
          onKeep={(stays) => keep(cardRow.task, stays)}
          onSeeFiles={() => {
            setCard(null);
            onChoose(cardRow);
          }}
          onClose={() => setCard(null)}
        />
      ) : null}
    </nav>
  );
}
