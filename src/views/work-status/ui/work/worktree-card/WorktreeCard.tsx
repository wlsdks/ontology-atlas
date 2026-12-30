import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { FileText, Folder, GitBranch, SquareTerminal, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { NamedPaths, WhyItStays } from '@/shared/contract/task-folders';
import { cn } from '@/shared/lib/cn';
import { call } from '@/shared/lib/atlas-client/call';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import type { StartedTask, StartedWorkRefusal } from '@/shared/lib/started-work/started-work-link';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, InlineEditable, Surface } from '@/shared/ui';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import type { RowStanding } from '../../../model/talk/row-standing';
import { isOpen } from '../../../model/work/work-desk';
import { runsAgent, useAge } from '@/widgets/work-monitor';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { taskFolders, workDesk } from '../desk';
import { lostPlaceOf, usePlaceWords } from '../use-place-words';
import { useRefusalWords } from '../use-refusal-words';
import { FOCUS_CLASS } from '../work-classes';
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
  onSeeFiles: () => void;
  onClose: () => void;
}

/** The worktree of one task, beside its row: what stays and what goes when its folder is cleared away, and the press for it. */
export function WorktreeCard({ task, name, beside, state, stands, endedAtMs, isStopping, nowMs, onSeeFiles, onClose }: WorktreeCardProps) {
  const t = useTranslations('workStatus.worktreeCard');
  const card = useRef<HTMLElement | null>(null);
  const [top, setTop] = useState(beside.top);
  const [isRenaming, setIsRenaming] = useState(false);
  const [refusal, setRefusal] = useState<StartedWorkRefusal | null>(null);
  const work = useTranslations('workStatus.startWork');
  const refusalWords = useRefusalWords();

  // It grows as the folder is read, and never past the window's foot.
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const place = () => setTop(Math.max(MARGIN, Math.min(beside.top, window.innerHeight - element.offsetHeight - MARGIN)));
    place();
    const watch = new ResizeObserver(place);
    watch.observe(element);
    return () => watch.disconnect();
  }, [beside]);

  const backToRow = () => {
    onClose();
    document.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(task.id)}"]`)?.focus({ preventScroll: true });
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
      <div className="px-3.5 pb-3.5 pt-2.5">
        {isRenaming ? (
          <InlineEditable
            value={name}
            editable
            allowEmpty
            startsOpen
            ariaLabel={work('rename')}
            dataTestId="worktree-card-rename"
            onSave={async (typed) => {
              const why = await workDesk.rename(task.id, typed);
              setRefusal(why);
              if (why) throw new Error(why.is);
            }}
            onClosed={() => {
              setIsRenaming(false);
              setRefusal(null);
              card.current?.focus({ preventScroll: true });
            }}
            className="h-7 w-full px-2 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]"
          />
        ) : (
          <div className="flex h-7 items-center gap-2 text-label leading-label text-[color:var(--color-text-secondary)]">
            {task.isWithoutAgent ? <SquareTerminal aria-hidden size={14} className="flex-none" /> : <AgentMark tool="claudeCode" />}
            <span className="min-w-0 flex-1 truncate tabular-nums"><Doing task={task} state={state} stands={stands} endedAtMs={endedAtMs} nowMs={nowMs} /></span>
            <span className="-mr-1.5"><Act testId="worktree-card-rename-press" onPress={() => setIsRenaming(true)}>{work('rename')}</Act></span>
          </div>
        )}
        {refusal ? <p role="alert" className="mt-1 text-body leading-body text-[color:var(--color-text-primary)]">{refusal.is === 'tooLong' ? work('nameTooLong', { max: refusal.most, count: refusal.count }) : refusalWords(refusal)}</p> : null}
      </div>
      <Body task={task} isWorking={isWorking(state, stands)} isStopping={isStopping} nowMs={nowMs} onSeeFiles={onSeeFiles} />
    </Surface>
  );
}

/** An agent that answered stays open and rests, which Claude Code's own list may tell later than the conversation does. */
const isWorking = (state: WorktreeCardProps['state'], stands: RowStanding | null): boolean => (stands ? stands.is === 'works' : state === 'working');

/** Whose work it is, and since when it rests. */
function Doing({ task, state, stands, endedAtMs, nowMs }: Pick<WorktreeCardProps, 'task' | 'state' | 'stands' | 'endedAtMs' | 'nowMs'>) {
  const t = useTranslations('workStatus');
  const who = t(task.isWithoutAgent ? 'startWork.terminalOnly' : 'tool.claudeCode');
  if (task.isWithoutAgent) return who;
  if (stands?.is === 'done') return <Ended who={who} sinceMs={stands.atMs} nowMs={nowMs} />;
  if (stands?.is === 'waits') return t('worktreeCard.doing', { who, what: t('group.needsYou') });
  if (stands?.is === 'failed') return t('worktreeCard.doing', { who, what: t('state.failed') });
  if (stands?.is === 'stopped') return t('worktreeCard.doing', { who, what: t('startWork.stopped') });
  if (task.terminals.some(runsAgent) && state !== 'finished') return t('worktreeCard.doing', { who, what: t(isWorking(state, stands) ? 'group.working' : 'startWork.runs') });
  return endedAtMs === null ? who : <Ended who={who} sinceMs={endedAtMs} nowMs={nowMs} />;
}

function Ended({ who, sinceMs, nowMs }: { who: string; sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus');
  return t('worktreeCard.doing', { who, what: t('row.finished', { age: useAge(sinceMs, nowMs).words }) });
}

function Body({ task, isWorking, isStopping, nowMs, onSeeFiles }: Pick<WorktreeCardProps, 'task' | 'isStopping' | 'nowMs' | 'onSeeFiles'> & { isWorking: boolean }) {
  const t = useTranslations('workStatus.worktreeCard');
  const placeWords = usePlaceWords();
  const pressWords = usePressWords();
  const sentenceOf = useFailureSentence();
  const press = useSyncExternalStore(taskFolders.subscribe, taskFolders.read).get(task.id);
  const said = pressWords(press);
  const { tidied } = task;
  const lost = lostPlaceOf(task);
  const isThere = lost === null;
  // Asked again once an agent or a terminal ended, or the folder is back.
  const facts = useFolderFacts(task.id, isThere && tidied === null && !isOpen(task) ? press?.is ?? '' : null);
  const bringBack = (word: string) => <Button size="sm" variant="outline" data-testid="worktree-card-bring-back" busy={press?.is === 'bringsBack'} busyLabel={t('bringingBack')} onClick={() => void taskFolders.bringBack(task.id)}>{word}</Button>;
  const branch = <Fact icon={GitBranch} name={task.branch} isCode acts={<Copy text={task.branch} testId="worktree-card-copy-branch">{t('copy')}</Copy>} />;
  const copyFolder = <Copy text={task.folder} testId="worktree-card-copy-folder">{t('copyPath')}</Copy>;
  const folder = (note?: string) => <Fact icon={Folder} name={folderName(task.folder)} isCode note={note} acts={<><Act testId="worktree-card-show" onPress={() => void call('task_folder_show', { task: task.id })}>{t('fileManager', { app: fileManager() })}</Act>{copyFolder}</>} />;

  if (tidied && lost?.is === 'gone') {
    return (
      <>
        <Head title={t('tidied')} text={<TidiedAgo atMs={tidied.at} nowMs={nowMs} />} said={said}>{bringBack(t('bringBack'))}</Head>
        <Band label={t('kept')} isRaised>
          {tidied.files > 0 ? <Fact icon={FileText} name={t('files', { count: tidied.files })} /> : null}
          {branch}
        </Band>
      </>
    );
  }
  if (tidied && isThere) {
    return (
      <>
        <Head title={t('held', { count: tidied.files })} text={t('heldText')} said={press?.is === 'filesHeld' ? t('stillHeld') : said}>{bringBack(t('giveBack'))}</Head>
        <Band isRaised>
          <Fact icon={FileText} name={t('files', { count: tidied.files })} note={t('heldName')} acts={<Copy text={tidied.name} testId="worktree-card-copy-held">{t('copyHeldName')}</Copy>} />
          {branch}
          {folder()}
        </Band>
      </>
    );
  }
  if (!isThere) {
    const words = placeWords(task, lost);
    return (
      <>
        <Head title={words.short} text={words.text} said={said} />
        <Band isRaised>
          {tidied && tidied.files > 0 ? <Fact icon={FileText} name={t('files', { count: tidied.files })} /> : null}
          {branch}
          {tidied ? <Fact icon={Folder} name={folderName(task.folder)} isCode acts={copyFolder} /> : null}
        </Band>
      </>
    );
  }
  if (isOpen(task)) {
    return (
      <>
        <Running task={task} isWorking={isWorking} isStopping={isStopping} />
        <Band isRaised>{branch}{folder()}</Band>
      </>
    );
  }
  const read = facts.is === 'read' ? facts.facts : null;
  const uncommitted = read?.uncommitted ?? null;
  const files = uncommitted && uncommitted.files > 0 ? <Fact icon={FileText} name={t('uncommitted', { count: uncommitted.files })} note={<Names of={uncommitted.named} />} acts={<Act testId="worktree-card-see" onPress={onSeeFiles}>{t('see')}</Act>} /> : null;
  if (read?.goes.kind === 'nothing' || facts.is === 'failed') {
    return (
      <>
        <Head title={t('stays')} text={read?.goes.kind === 'nothing' ? <Why why={read.goes.why} /> : facts.is === 'failed' ? sentenceOf(facts.failure, t('stay.untold')).sentence : ''} said={said} />
        <Band isRaised>{files}{branch}{folder()}</Band>
      </>
    );
  }
  const ignored = read?.goes.kind === 'folder' ? read.goes.ignored : 0;
  const kept = (uncommitted?.files ?? 0) + ignored;
  const isTidying = press?.is === 'tidies';
  return (
    <>
      <Head title={read === null ? t('reads') : t('goes', { count: kept })} text={read === null ? t('readsText') : t('goesText', { count: kept })} said={said}>
        <Button size="sm" variant="primary" data-testid="worktree-card-tidy" disabled={read === null && !isTidying} busy={isTidying} busyLabel={t('tidying')} onClick={() => void taskFolders.tidy(task.id)}>{t('tidy')}</Button>
      </Head>
      <Band label={t('kept')} isRaised>
        {files}
        {ignored > 0 ? <Fact icon={FileText} name={t('ignored', { count: ignored })} /> : null}
        {branch}
      </Band>
      <Band label={t('gone')}>{folder(t('comesBack'))}</Band>
    </>
  );
}

/** An agent or a shell runs in it: the way to clear it away begins with ending that. */
function Running({ task, isWorking, isStopping }: { task: StartedTask; isWorking: boolean; isStopping: boolean }) {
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
    <Head title={t('running', { what: what === 'agent' && !isWorking && task.phase.is !== 'making' ? 'resting' : what })} text={stopsWhat ? work('endAsk', { what: stopsWhat }) : t('runningText', { what })}>
      <Button size="sm" variant="outline" data-testid="worktree-card-end" busy={isStopping} busyLabel={work('stopping')} onClick={() => void end()}>{stopsWhat ? work('endNow') : t('end', { what })}</Button>
    </Head>
  );
}

function TidiedAgo({ atMs, nowMs }: { atMs: number; nowMs: number }) {
  return useTranslations('workStatus.worktreeCard')('tidiedText', { age: useAge(atMs, nowMs).words });
}

function Why({ why }: { why: WhyItStays }) {
  const t = useTranslations('workStatus.worktreeCard.stay');
  if (!('named' in why)) return t(why.kind);
  return (
    <>
      {t(why.kind)}
      <span className="mt-2 grid grid-cols-[0.875rem_minmax(0,1fr)] gap-x-2">
        <FileText aria-hidden size={14} className="mt-0.5 text-[color:var(--color-text-tertiary)]" />
        <span className="text-[color:var(--color-text-primary)]"><Names of={why.named} isWhole /></span>
      </span>
    </>
  );
}

/** Files by their last name, or `isWhole` where the person has to go and find them. */
function Names({ of: { paths, more }, isWhole = false }: { of: NamedPaths; isWhole?: boolean }) {
  const t = useTranslations('workStatus.worktreeCard');
  return <><span className="font-terminal text-code leading-code wrap-anywhere">{(isWhole ? paths : paths.map((path) => folderName(path))).join(', ')}</span>{more > 0 ? ` ${t('more', { count: more })}` : ''}</>;
}

function Head({ title, text, said, children }: { title: string; text: ReactNode; said?: string | null; children?: ReactNode }) {
  return (
    <div className="-mt-3 px-3.5 pb-3.5">
      <h2 className="text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h2>
      <div className="mt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]">{text}</div>
      {children ? <div className="mt-3 grid">{children}</div> : null}
      {said ? <p role="alert" data-testid="worktree-card-said" className="mt-2.5 text-body leading-body text-[color:var(--color-text-primary)]">{said}</p> : null}
    </div>
  );
}

/** A group edge to edge. What stays stands on the raised ground, what goes on the card's own. */
function Band({ label, isRaised = false, children }: { label?: string; isRaised?: boolean; children: ReactNode }) {
  return (
    <section aria-label={label} className={cn('border-t border-[color:var(--color-divider)] px-3.5 py-2', isRaised && 'bg-[color:var(--color-overlay-2)]')}>
      {label ? <h3 className="py-1 text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{label}</h3> : null}
      {children}
    </section>
  );
}

/** One thing of the worktree, what can be done with it at the right, and a quieter line under its name. */
function Fact({ icon: Icon, name, isCode = false, note, acts }: { icon: LucideIcon; name: string; isCode?: boolean; note?: ReactNode; acts?: ReactNode }) {
  return (
    <div className="grid grid-cols-[0.875rem_minmax(0,1fr)_auto] grid-rows-[1.75rem_auto] items-center gap-x-2">
      <Icon aria-hidden size={14} className="text-[color:var(--color-text-tertiary)]" />
      <span title={name} className={cn('truncate text-[color:var(--color-text-primary)]', isCode ? 'font-terminal text-code leading-code' : 'text-body leading-body')}>{name}</span>
      <span className="-mr-1.5 flex flex-none items-center">{acts}</span>
      {note ? <span className="col-start-2 -col-end-1 -mt-0.5 pb-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</span> : null}
    </div>
  );
}

function Act({ testId, onPress, children }: { testId: string; onPress: () => void; children: ReactNode }) {
  return <button type="button" data-testid={testId} onClick={onPress} className={cn('h-6 flex-none whitespace-nowrap rounded-chip px-1.5 text-label leading-label text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-3)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>{children}</button>;
}

function Copy({ text, testId, children }: { text: string; testId: string; children: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  const { state, copy } = useCopyFeedback();
  return <Act testId={testId} onPress={() => void copy(text)}>{state === 'copied' ? t('copied') : children}</Act>;
}
