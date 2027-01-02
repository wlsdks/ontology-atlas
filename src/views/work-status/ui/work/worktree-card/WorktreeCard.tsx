import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { FileText, Folder, GitBranch, Pin, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { call } from '@/shared/lib/atlas-client/call';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, InlineEditable, Surface } from '@/shared/ui';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import type { RowStanding } from '../../../model/talk/row-standing';
import { isUnderWay } from '../../../model/work/task-folders';
import { isOpen } from '../../../model/work/task-terminals';
import { runsAgent, useAge, TaskAgentMark, useTaskAgentName } from '@/widgets/work-monitor';
import { taskFolders, workDesk } from '../desk';
import { lostPlaceOf, usePlaceWords } from '../use-place-words';
import { useRename } from '../use-rename';
import { isRemovable, RemoveQuestion } from '../removal/RemoveQuestion';
import { Act, Acts, Band, Fact, Head } from './card-parts';
import { useFolderFacts } from './use-folder-facts';
import { usePressWords } from './use-press-words';

const WIDTH = 340;
const GAP = 6;
const MARGIN = 8;

export interface WorktreeCardProps {
  task: StartedTask;
  name: string;
  /** Where its row stands in the window. */
  beside: DOMRect;
  state: RunningAgent['state'] | null;
  /** What its conversation says of it, which its row goes by before `state`. */
  stands: RowStanding | null;
  /** When its agent came to rest, as far as that is known. */
  endedAtMs: number | null;
  isStopping: boolean;
  nowMs: number;
  /** It is put away in the line of its project, or the person keeps it in the list; `null` where neither is so. */
  place: 'away' | 'kept' | null;
  onKeep: (stays: boolean) => void;
  onSeeFiles: () => void;
  onClose: () => void;
}

/** The worktree of one task, beside its row: what is in it, and the presses that end or delete it. */
export function WorktreeCard({ task, name, beside, state, stands, endedAtMs, isStopping, nowMs, place, onKeep, onSeeFiles, onClose }: WorktreeCardProps) {
  const t = useTranslations('workStatus.worktreeCard');
  const card = useRef<HTMLElement | null>(null);
  const [top, setTop] = useState(beside.top);
  const [isRenaming, setIsRenaming] = useState(false);
  const [asksRemoval, setAsksRemoval] = useState(false);
  const rename = useRename(task.id);
  const work = useTranslations('workStatus.startWork');

  // It grows as the folder is read, and never past the window's foot.
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const fit = () => setTop(Math.max(MARGIN, Math.min(beside.top, window.innerHeight - element.offsetHeight - MARGIN)));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(element);
    return () => watch.disconnect();
  }, [beside]);

  const backToRow = () => {
    onClose();
    const name = CSS.escape(task.id);
    // On its way to the line it stands in both places, and stays in the line alone; closed, the line stands for it.
    const row = [`[data-rest-row="${name}"] button`, `[data-row-button="${name}"]`, `[data-holds~="${name}"]`].map((one) => document.querySelector<HTMLElement>(one)).find((one) => one !== null);
    row?.focus({ preventScroll: true });
  };
  useEscapeLayer({ open: true, onEscape: backToRow, within: [card] });
  const close = useEffectEvent(onClose);
  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    const leave = (event: Event) => {
      if (!(event.target instanceof Node && card.current?.contains(event.target))) close();
    };
    const resize = () => close();
    document.addEventListener('pointerdown', leave, true);
    document.addEventListener('focusin', leave);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', leave, true);
      document.removeEventListener('focusin', leave);
      window.removeEventListener('resize', resize);
      // What the last press said was read here.
      taskFolders.forget(task.id);
    };
  }, [task.id]);

  return (
    <Surface
      open
      ref={card}
      origin="left top"
      // eslint-disable-next-line no-restricted-syntax -- it stands beside its row and leaves the list in reach: a Dialog would hold the focus and cover the window
      role="dialog"
      tabIndex={-1}
      aria-label={t('card', { name })}
      data-testid="worktree-card"
      {...transientSurface('anchored')}
      className={cn(menuSurface('raised'), 'fixed z-50 max-h-[calc(100dvh-1rem)] overflow-y-auto p-0 outline-hidden')}
      style={{ left: beside.right + GAP, top, width: WIDTH }}
    >
      {asksRemoval ? <RemoveQuestion task={task} onStay={() => { setAsksRemoval(false); card.current?.focus({ preventScroll: true }); }} /> : <>
      <div className="px-3.5 py-2.5">
        {isRenaming ? (
          <InlineEditable
            value={name}
            editable
            allowEmpty
            startsOpen
            ariaLabel={work('rename')}
            dataTestId="worktree-card-rename"
            onSave={rename.onSave}
            onClosed={() => {
              setIsRenaming(false);
              rename.onClosed();
              card.current?.focus({ preventScroll: true });
            }}
            className="h-7 w-full px-2 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]"
          />
        ) : (
          <div className="flex h-7 items-center gap-2 text-label leading-label text-[color:var(--color-text-secondary)]">
            {task.isWithoutAgent ? <SquareTerminal aria-hidden size={14} className="flex-none" /> : <TaskAgentMark program={task.program} />}
            <span className="min-w-0 flex-1 truncate tabular-nums"><Doing task={task} state={state} stands={stands} endedAtMs={endedAtMs} nowMs={nowMs} /></span>
            <span className="-mr-1.5"><Act testId="worktree-card-rename-press" onPress={() => setIsRenaming(true)}>{work('rename')}</Act></span>
          </div>
        )}
        {rename.refused ? <p role="alert" className="mt-1 text-body leading-body text-[color:var(--color-text-primary)]">{rename.refused}</p> : null}
      </div>
      <Body task={task} isStopping={isStopping} nowMs={nowMs} place={place} onKeep={onKeep} onSeeFiles={onSeeFiles} onRemove={() => setAsksRemoval(true)} />
      </>}
    </Surface>
  );
}

/** An agent that answered stays open and rests, which Claude Code's own list may tell later than the conversation does. */
const isWorking = (state: WorktreeCardProps['state'], stands: RowStanding | null): boolean => (stands ? stands.is === 'works' : state === 'working');

/** Whose work it is, and since when it rests. */
function Doing({ task, state, stands, endedAtMs, nowMs }: Pick<WorktreeCardProps, 'task' | 'state' | 'stands' | 'endedAtMs' | 'nowMs'>) {
  const t = useTranslations('workStatus');
  const nameOfAgent = useTaskAgentName();
  const who = task.isWithoutAgent ? t('startWork.terminalOnly') : nameOfAgent(task.program);
  if (task.isWithoutAgent) return who;
  if (stands?.is === 'done') return <Ended who={who} sinceMs={stands.atMs} nowMs={nowMs} />;
  if (stands?.is === 'waits') return t('worktreeCard.doing', { who, what: t('group.needsYou') });
  if (stands?.is === 'failed') return t('worktreeCard.doing', { who, what: t('state.failed') });
  if (stands?.is === 'untold') return t('worktreeCard.doing', { who, what: t(stands.at === 'leftAtOnce' ? 'startWork.notStarted' : stands.at === 'left' ? 'otherAgents.left' : 'otherAgents.untold') });
  if (stands?.is === 'rests') return t('worktreeCard.doing', { who, what: t('group.idle') });
  if (stands?.is === 'stopped') return t('worktreeCard.doing', { who, what: t('startWork.stopped') });
  if (task.terminals.some(runsAgent) && (endedAtMs === null || isWorking(state, stands))) return t('worktreeCard.doing', { who, what: t(isWorking(state, stands) ? 'group.working' : 'startWork.runs') });
  return endedAtMs === null ? who : <Ended who={who} sinceMs={endedAtMs} nowMs={nowMs} />;
}

function Ended({ who, sinceMs, nowMs }: { who: string; sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus');
  return t('worktreeCard.doing', { who, what: t('row.finished', { age: useAge(sinceMs, nowMs).words }) });
}

function Body({ task, isStopping, nowMs, place, onKeep, onSeeFiles, onRemove }: Pick<WorktreeCardProps, 'task' | 'isStopping' | 'nowMs' | 'place' | 'onKeep' | 'onSeeFiles'> & { onRemove: () => void }) {
  const t = useTranslations('workStatus.worktreeCard');
  const ofRemoval = useTranslations('workStatus.removal');
  const placeWords = usePlaceWords();
  const pressWords = usePressWords();
  const press = useSyncExternalStore(taskFolders.subscribe, taskFolders.read).get(task.id);
  const said = pressWords(press);
  const { tidied } = task;
  const lost = lostPlaceOf(task);
  // Asked again once an agent or a terminal ended, or the folder is back.
  const facts = useFolderFacts(task.id, lost === null && tidied === null ? `${isOpen(task)} ${press?.is ?? ''}` : null);
  const bringBack = (word: string) => <Button size="sm" variant="outline" data-testid="worktree-card-bring-back" busy={press?.is === 'bringsBack'} busyLabel={t('bringingBack')} onClick={() => void taskFolders.bringBack(task.id)}>{word}</Button>;
  const remove = <Button size="sm" variant="outline" data-testid="worktree-card-remove" disabled={isUnderWay(press)} onClick={onRemove}>{ofRemoval('press')}</Button>;
  const branch = <Fact icon={GitBranch} name={task.branch} isCode acts={<Copy text={task.branch} testId="worktree-card-copy-branch">{t('copy')}</Copy>} />;
  const copyFolder = <Copy text={task.folder} testId="worktree-card-copy-folder">{t('copyPath')}</Copy>;
  const folder = <Fact icon={Folder} name={folderName(task.folder)} isCode acts={<><Act testId="worktree-card-show" onPress={() => void call('task_folder_show', { task: task.id })}>{t('fileManager', { app: fileManager() })}</Act>{copyFolder}</>} />;
  const inList = place === null ? null : <Fact icon={Pin} name={t(place === 'kept' ? 'keptInList' : 'putAway')} acts={<Act testId="worktree-card-keep" onPress={() => onKeep(place === 'away')}>{t(place === 'kept' ? 'mayPutAway' : 'keepInList')}</Act>} />;

  if (tidied && lost?.is === 'gone') {
    return (
      <>
        <Head title={t('tidied')} text={<TidiedAgo atMs={tidied.at} nowMs={nowMs} />} said={said} />
        <Band isRaised>
          {tidied.files > 0 ? <Fact icon={FileText} name={t('files', { count: tidied.files })} /> : null}
          {branch}
          {inList}
        </Band>
        <Acts>{bringBack(t('bringBack'))}{remove}</Acts>
      </>
    );
  }
  if (tidied && lost === null) {
    return (
      <>
        <Head title={t('held', { count: tidied.files })} text={t('heldText')} said={press?.is === 'filesHeld' ? t('stillHeld') : said} />
        <Band isRaised>
          <Fact icon={FileText} name={t('files', { count: tidied.files })} note={t('heldName')} acts={<Copy text={tidied.name} testId="worktree-card-copy-held">{t('copyHeldName')}</Copy>} />
          {branch}
          {folder}
          {inList}
        </Band>
        <Acts>{bringBack(t('giveBack'))}</Acts>
      </>
    );
  }
  if (lost !== null) {
    const words = placeWords(task, lost);
    return (
      <>
        <Head title={words.short} text={words.text} said={said} />
        <Band isRaised>
          {tidied && tidied.files > 0 ? <Fact icon={FileText} name={t('files', { count: tidied.files })} /> : null}
          {branch}
          {tidied ? <Fact icon={Folder} name={folderName(task.folder)} isCode acts={copyFolder} />
            // Where the words lead to a place, it stands here whole.
            : words.lines.some(({ text }) => text === task.folder) ? <Fact icon={Folder} name={task.folder} isCode acts={copyFolder} /> : null}
          {inList}
        </Band>
        {isRemovable(task) ? <Acts>{remove}</Acts> : null}
      </>
    );
  }
  const uncommitted = facts.is === 'read' ? facts.facts.uncommitted : null;
  return (
    <>
      <Band isRaised>
        {/* Always there, so the card keeps its height once the files are read. */}
        <Fact icon={FileText} isQuiet={!uncommitted?.files} name={facts.is === 'reads' ? t('reads') : uncommitted === null ? t('stay.untold') : uncommitted.files === 0 ? t('noUncommitted') : t('uncommitted', { count: uncommitted.files })} acts={uncommitted?.files ? <Act testId="worktree-card-see" onPress={onSeeFiles}>{t('see')}</Act> : null} />
        {branch}
        {folder}
        {inList}
      </Band>
      {said ? <p role="alert" data-testid="worktree-card-said" className="px-3.5 pt-3 text-body leading-body text-[color:var(--color-text-primary)]">{said}</p> : null}
      {isOpen(task) ? <Running task={task} isStopping={isStopping}>{remove}</Running> : <Acts>{remove}</Acts>}
    </>
  );
}

/** An agent or a shell runs in it: the presses that end it alone, or with all of the task. */
function Running({ task, isStopping, children }: { task: StartedTask; isStopping: boolean; children: ReactNode }) {
  const t = useTranslations('workStatus.worktreeCard');
  const work = useTranslations('workStatus.startWork');
  const [stopsWhat, setStopsWhat] = useState<'agent' | 'programs' | 'both' | null>(null);
  const what = task.terminals.some(runsAgent) || task.phase.is === 'making' ? 'agent' : 'terminal';
  const end = async () => {
    const stopped = stopsWhat === null ? await workDesk.stoppedByEnding(task) : null;
    if (stopped === null) return workDesk.endTask(task.id);
    setStopsWhat(stopped);
  };
  return (
    <>
      {stopsWhat ? <p role="alert" className="border-t border-[color:var(--color-divider)] px-3.5 pt-3 text-body leading-body text-[color:var(--color-text-primary)]">{work('endAsk', { what: stopsWhat })}</p> : null}
      <Acts isJoined={stopsWhat !== null}>
        <Button size="sm" variant="outline" data-testid="worktree-card-end" busy={isStopping} busyLabel={work('stopping')} onClick={() => void end()}>{stopsWhat ? work('endNow') : t('end', { what })}</Button>
        {children}
      </Acts>
    </>
  );
}

function TidiedAgo({ atMs, nowMs }: { atMs: number; nowMs: number }) {
  return useTranslations('workStatus.worktreeCard')('tidiedText', { age: useAge(atMs, nowMs).words });
}

function Copy({ text, testId, children }: { text: string; testId: string; children: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  const { state, copy } = useCopyFeedback();
  return <Act testId={testId} onPress={() => void copy(text)}>{state === 'copied' ? t('copied') : children}</Act>;
}
