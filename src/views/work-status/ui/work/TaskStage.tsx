import { useRef, useState, type KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import type { LeftBehind, StartedTask, StartedWorkRefusal, TaskTerminal } from '@/shared/lib/started-work/started-work-link';
import { Button, IconButton, InlineEditable, TabBar } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { TerminalPane, type OpenTerminal } from '@/widgets/terminal';

import type { SessionHue } from '../../model/monitor-view';
import { agentTerminalOf, hasEnded, isLeftOut, isOpen, runsAgent, shownTerminalOf, type DeskState, type WorkDesk } from '../../model/work/work-desk';
import { WholePath } from '../ask/FolderPath';
import { HeadQuestion } from './HeadQuestion';
import { RestingStage } from './RestingStage';
import type { StageLine } from './StageLines';
import { StageStrip } from './StageStrip';
import { AccountsLink } from './AccountsLink';
import { TaskMark } from './TaskMark';
import { TaskBox } from './TaskBox';
import { lostPlaceOf, offersTakeOff, usePlaceWords } from './use-place-words';
import { isAboutPlace, useAccountWords, useRefusalWords } from './use-refusal-words';
import { useSecondsSince } from './use-seconds-since';

const QUIET_CLASS = 'flex-none text-[color:var(--color-text-secondary)]';

/**
 * Terminals of one kind share a name, so from the second on each says which it is. Claude Code's alone does not: each
 * Continue opens one more, and the others are closed.
 */
function useTabNames(terminals: readonly TaskTerminal[], numberOf: (terminal: string) => number): string[] {
  const t = useTranslations('workStatus');
  const agents = terminals.filter(({ kind }) => kind === 'claude').length;
  return terminals.map(({ id, kind }) => {
    const [name, number] = [kind === 'claude' ? t('tool.claudeCode') : t('startWork.terminal'), kind === 'claude' && agents === 1 ? 1 : numberOf(id)];
    return number === 1 ? name : `${name} ${number}`;
  });
}

export interface TaskStageProps {
  task: StartedTask;
  name: string;
  hue: SessionHue;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
  /** Claude Code's own list names a session in this folder, so its first question was answered. */
  isListed: boolean;
  /** An answer was seen in the conversation its last Claude Code runs. */
  hasAnswered: boolean;
  /** Claude Code runs in its folder, and not in a terminal of Atlas. */
  isElsewhere: boolean;
  nowMs: number;
  /** Opens the system's folder chooser: a folder chosen there may be read again. */
  onChooseFolder: () => void;
  /** The person pressed the key that leaves the terminal. */
  onLeave: () => void;
}

/** One task: its name, its terminals as tabs, and the one that is shown. */
export function TaskStage({ task, name, hue, desk, state, isListed, hasAnswered, isElsewhere, nowMs, onChooseFolder, onLeave }: TaskStageProps) {
  const [asking, setAsking] = useState<'end' | { close: string } | null>(null);
  const [nameRefusal, setNameRefusal] = useState<StartedWorkRefusal | null>(null);
  const wordsOf = useRefusalWords();
  const isStopping = state.stopping.has(task.id);
  const t = useTranslations('workStatus.startWork');
  const placeWords = usePlaceWords();
  const lost = lostPlaceOf(task);
  // The stage itself offers it then, beside the reason.
  const takesOffBelow = lost !== null && offersTakeOff(placeWords(task, lost));
  const agent = agentTerminalOf(task);
  // Claude Code stands first and stays there, or a row of plain terminals would push it out of sight.
  const terminals = agent ? [agent, ...task.terminals.filter((terminal) => terminal !== agent)] : task.terminals;
  const names = useTabNames(terminals, desk.numberOf);
  const shown = shownTerminalOf(task, state.shown);
  const idPrefix = `work-${task.id}`;
  const pressed = useRef<string | null>(null);
  const focusShown = () => {
    if (shown) desk.terminal(shown.id).focus();
  };
  const running = task.terminals.filter(({ isRunning }) => isRunning).map(({ id }) => id);
  const end = async () => {
    if (task.phase.is === 'making' || (await desk.runsNothing(running))) return desk.endTask(task.id);
    setAsking('end');
  };
  const closeTerminal = async (id: string) => {
    if (await desk.runsNothing([id])) return desk.closeTerminal(id);
    setAsking({ close: id });
  };

  return (
    <section aria-label={name} data-testid="work-task" data-task={task.id} className="flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-elevated)]">
      <header className="relative flex h-[var(--page-toolbar-height)] flex-none items-center gap-2.5 bg-[color:var(--color-frame)] pl-3 pr-3 [--page-toolbar-height:--spacing(11)]">
        <TaskMark hue={hue} />
        <TaskName task={task} name={name} desk={desk} onRefused={setNameRefusal} />
        {task.terminals.length > 0 ? (
          // A press goes on into the terminal; the arrow keys only look through the tabs.
          <div
            // A long name gives way before Claude Code's own tab does.
            className={cn('ml-4 flex h-full', terminals.length > 1 ? 'min-w-56' : 'flex-none')}
            onClick={(event) => {
              if ((event.target as Element).closest('[data-tab-close]')) return;
              const id = pressed.current ?? shown?.id;
              pressed.current = null;
              if (id) desk.terminal(id).focus();
            }}
          >
            <TabBar
              ariaLabel={name}
              placement="toolbar"
              idPrefix={idPrefix}
              activeKey={shown?.id ?? ''}
              onSelect={(id) => {
                pressed.current = id;
                desk.showTerminal(task.id, id);
              }}
              items={terminals.map((terminal, index) => {
                const { id, kind } = terminal;
                return {
                key: id,
                label: names[index]!,
                testId: 'work-tab',
                pinned: id === agent?.id,
                ...(kind === 'shell' || !runsAgent(terminal) ? { close: { label: t('closeTerminal'), onClose: () => void closeTerminal(id) } } : null),
                };
              })}
            />
          </div>
        ) : null}
        {task.phase.is === 'ready' && lost === null ? (
          <IconButton label={t('terminal')} title={t('terminal')} data-testid="work-add-terminal" hoverInk="strong" hoverSurface="lift" onClick={() => void desk.openTerminal(task.id)}>
            <Plus size={ICON_SIZE.lg} aria-hidden />
          </IconButton>
        ) : null}
        <span className="min-w-2 flex-1" />
        {isStopping ? (
          <span role="status" data-testid="work-stopping" className="flex-none text-body leading-body text-[color:var(--color-text-secondary)]">{t('stopping')}</span>
        ) : isOpen(task) ? (
          <Button size="sm" variant="ghost" data-testid="work-end" className={QUIET_CLASS} onClick={() => void end()}>{t('end')}</Button>
        ) : takesOffBelow ? null : (
          <Button size="sm" variant="ghost" data-testid="work-take-off" className={QUIET_CLASS} onClick={() => void desk.takeOff(task.id)}>{t('takeOff')}</Button>
        )}
        {asking === 'end' ? (
          <HeadQuestion testId="work-end-ask" yes={t('endNow')} onYes={() => { setAsking(null); void desk.endTask(task.id); }} onStay={() => { setAsking(null); focusShown(); }}>{t('endAsk')}</HeadQuestion>
        ) : asking && running.includes(asking.close) ? (
          <HeadQuestion key={asking.close} testId="work-close-ask" yes={t('closeNow')} onYes={() => { setAsking(null); void desk.closeTerminal(asking.close); }} onStay={() => { setAsking(null); focusShown(); }}>{t('closeAsk')}</HeadQuestion>
        ) : null}
      </header>
      {nameRefusal ? <StageStrip testId="work-name-refused" text={nameRefusal.is === 'tooLong' ? t('nameTooLong', { max: nameRefusal.most, count: nameRefusal.count }) : wordsOf(nameRefusal)} /> : null}
      {isLeftOut(task) ? <StageStrip testId="work-not-kept" text={t('notKept')} /> : null}
      <StageBody key={shown?.id ?? 'none'} task={task} name={name} tab={names[terminals.findIndex(({ id }) => id === shown?.id)] ?? ''} shown={shown} idPrefix={idPrefix} desk={desk} state={state} isListed={isListed} hasAnswered={hasAnswered} isElsewhere={isElsewhere} nowMs={nowMs} onChooseFolder={onChooseFolder} onLeave={onLeave} />
    </section>
  );
}

/** The task's name, changed where it stands. An emptied one gives way to what the task was started with. */
function TaskName({ task, name, desk, onRefused }: { task: StartedTask; name: string; desk: TaskStageProps['desk']; onRefused: (why: StartedWorkRefusal | null) => void }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <div title={task.title || name} className="min-w-24 max-w-1/2 shrink-[2] has-[input]:w-90" onKeyDown={({ key }) => { if (key === 'Escape') onRefused(null); }}>
      <InlineEditable
        as="h2"
        value={name}
        editable={task.phase.is === 'ready'}
        allowEmpty
        ariaLabel={t('rename')}
        dataTestId="work-name"
        className="truncate text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [&>span]:truncate"
        onSave={async (typed) => {
          const why = await desk.rename(task.id, typed);
          onRefused(why);
          if (why) throw new Error(why.is);
        }}
      />
    </div>
  );
}

function StageBody({ task, name, tab, shown, idPrefix, desk, state, isListed, hasAnswered, isElsewhere, nowMs, onChooseFolder, onLeave }: Omit<TaskStageProps, 'hue'> & { tab: string; shown: TaskTerminal | null; idPrefix: string }) {
  const t = useTranslations('workStatus.startWork');
  const ofAccount = useTranslations('workStatus.taskAccount');
  const wordsOf = useRefusalWords();
  const placeWords = usePlaceWords();
  const lost = hasEnded(task) ? lostPlaceOf(task) : null;
  const refusal = state.refusal?.task === task.id ? state.refusal.why : null;
  const accountWords = useAccountWords();
  const account = hasEnded(task) && !lost && !isElsewhere ? accountWords(task) : null;
  const isSaid = refusal !== null && ((lost !== null && isAboutPlace(refusal)) || (account !== null && (refusal.is === 'account' || !account.isAtFault)));
  const refused = refusal === null || isSaid ? null : wordsOf(refusal);
  if (task.phase.is === 'failed') return <Failed task={task} phase={task.phase} refused={refused} desk={desk} state={state} nowMs={nowMs} />;
  if (task.phase.is === 'making') return <Making startedAt={task.startedAt} />;
  const isAnswered = isListed || (shown !== null && state.answered.has(shown.id));
  const ended = hasEnded(task);
  const isMissing = shown?.agent?.is === 'notFound';
  const again = (word: string) =>
    task.canContinue && !isElsewhere ? (
      <Button size="xs" variant="primary" data-testid="work-continue" className="flex-none" onClick={() => void desk.continueTask(task.id)}>{word}</Button>
    ) : null;
  const tryAccount = !account?.isAtFault ? null : <span className="flex flex-none gap-2">{again(ofAccount('tryAgain'))}<AccountsLink /></span>;
  const stillRun = state.stillRun[task.id] ?? 0;

  const leftBefore = task.leftBefore.length > 0 && (!isAnswered || ended) ? <StageStrip testId="work-left-before" text={t('leftBefore')} lines={linesOf(task.leftBefore, { folder: t('folder'), branch: t('branch') })} /> : null;

  // Atlas sends the first message only where no agent can have had it. Where one may have, it is there to copy.
  const isWordsLeft = task.unsent !== null && !task.holdsMessage;
  const words = isWordsLeft ? [{ text: task.unsent! }] : undefined;
  const copy = isWordsLeft ? <CopyWords text={task.unsent!} /> : null;
  // The message is forgotten only once its conversation began, but a new run of Atlas never had it.
  const hasBegun = hasAnswered || task.fromEarlierRun === null;
  const endedWords = isElsewhere ? t('runsElsewhere') : task.holdsMessage ? t('agentEndedUnsent') : isWordsLeft ? t('agentEndedUnseen') : shown?.isRunning ? t(hasBegun ? 'agentEnded' : 'agentEndedUnknown') : t('ended');

  const place = lost && placeWords(task, lost);
  const placeAction = !place ? null : place.next === 'copy' ? <CopyWords text={place.lines[0]!.text} word={t('copyCommand')} />
    : place.next === 'chooseFolder' ? <Button size="xs" variant="primary" data-testid="work-choose-folder" className="flex-none" onClick={onChooseFolder}>{t('chooseFolder')}</Button>
    // While a terminal of it is open, End in the head comes first.
    : offersTakeOff(place) && !isOpen(task) ? <Button size="xs" variant={place.next === 'takeOff' ? 'primary' : 'outline'} data-testid="work-take-off-lost" className="flex-none" onClick={() => void desk.takeOff(task.id)}>{t('takeOff')}</Button> : null;

  // Once the work rests a person may look for the other conversation; while the agent works it is only in the way.
  const other = ended && !place ? task.otherConversation : null;
  const otherCommand = other && `claude --resume ${other.session}`;
  const otherConversation = other && otherCommand ? <StageStrip testId="work-other-conversation" text={t(other.hasBegun ? 'otherConversation' : 'otherConversationMaybe')} lines={[{ text: otherCommand }]} action={<CopyWords text={otherCommand} word={t('copyCommand')} />} /> : null;

  if (!shown) {
    const what = [...(task.title && task.title !== name ? [{ text: task.title }] : []), { label: t('folder'), text: task.folder }, { label: t('branch'), text: task.branch }];
    return (
      <>
      {leftBefore}
      {refused && place ? <StageStrip testId="work-refused" text={refused} /> : null}
      <RestingStage
        text={place?.text ?? refused ?? account?.text ?? (isElsewhere || task.fromEarlierRun === null ? (task.holdsMessage && !isElsewhere ? ofAccount('notStarted') : endedWords) : t(task.fromEarlierRun === 'noAgentOpened' ? 'neverBegan' : 'resting'))}
        lines={place?.lines ?? words ?? what}
        action={place ? placeAction : account ? tryAccount : <span className="flex gap-2">{copy}{again(t('continue'))}</span>}
      />
      {otherConversation}
      </>
    );
  }
  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !isImeComposing(event)) desk.enterPressed(shown.id);
  };
  return (
    <>
      {task.conversationNotFound && !hasAnswered && !ended ? <StageStrip testId="work-not-found" text={t(isWordsLeft ? 'notFoundUnsent' : 'notFound')} lines={words} action={copy} /> : null}
      {leftBefore}
      {task.setUp && !isAnswered ? <StageStrip testId="work-set-up" text={t('fail.setup')} lines={[{ text: task.setUp.said.join('\n') }]} /> : null}
      {shown.isRunning && shown.agent && (shown.agent.is === 'starting' || shown.agent.is === 'running') && !isAnswered ? <StageStrip testId="work-trust" text={t('trust')} /> : null}
      {/* Enter is only noticed on its way to the terminal, which takes it itself. */}
      <div role="tabpanel" id={`${idPrefix}-tabpanel-${shown.id}`} data-terminal={shown.id} aria-labelledby={`${idPrefix}-tab-${shown.id}`} onKeyDownCapture={onKeyDownCapture} className="flex min-h-0 flex-1 flex-col">
        <TerminalPane terminal={desk.terminal(shown.id)} name={`${name}, ${tab}`} isEndSaid={ended} onLeave={onLeave} />
      </div>
      {refused ? <StageStrip testId="work-refused" text={refused} /> : null}
      {stillRun > 0 ? <StageStrip testId="work-still-runs" text={t('stillRun', { count: stillRun })} /> : null}
      {otherConversation}
      {place ? <StageStrip testId="work-place" text={place.text} lines={place.lines} action={placeAction} /> : account ? <StageStrip testId="work-agent-ended" text={account.text} lines={words} action={<>{copy}{tryAccount}</>} /> : isMissing ? <StageStrip testId="work-agent-missing" text={t('fail.agent')} action={again(t('again'))} /> : ended && shown.kind === 'claude' ? (
        <StageStrip testId="work-agent-ended" text={endedWords} lines={words} action={<>{copy}{again(t('continue'))}</>} />
      ) : null}
    </>
  );
}

/** Each folder and branch once: two tries of one sentence can leave the same one. */
const namesOf = (left: readonly LeftBehind[]) => [...new Set(left.flatMap(({ folder, branch }) => [folder, branch]).filter((part) => part !== null))];

const linesOf = (left: readonly LeftBehind[], labels: { folder: string; branch: string }): StageLine[] => {
  const folders = new Set(left.map(({ folder }) => folder));
  return namesOf(left).map((text) => ({ label: folders.has(text) ? labels.folder : labels.branch, text }));
};

const WHY_NO_FOLDER = { failed: 'fail.folder', timedOut: 'fail.timedOut', stopped: 'fail.stopped', busy: 'fail.repositoryBusy' } as const;

/** A start that made nothing: why, what Git said and what is left, over the box with the sentence in it. */
function Failed({ task, phase, refused, desk, state, nowMs }: { task: StartedTask; phase: Extract<StartedTask['phase'], { is: 'failed' }>; refused: string | null; desk: TaskStageProps['desk']; state: DeskState; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const left = namesOf([phase.left, ...task.leftBefore]);
  const why = left.length > 0 ? 'fail.leftover' : WHY_NO_FOLDER[phase.ended];
  return (
    <div data-testid="work-failed" className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 py-10">
      <div className="my-auto grid w-full max-w-170 gap-3 pb-5 text-body leading-body text-[color:var(--color-text-primary)]">
        <p role="alert" className="px-4.5">{refused ?? t(why)}</p>
        {left.length > 0 ? <p className="px-4.5 text-[color:var(--color-text-secondary)]">{left.map((part) => <span key={part} className="block"><WholePath path={part} /></span>)}</p> : null}
        {phase.said.length > 0 ? <pre data-testid="work-failed-said" className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-panel bg-[color:var(--color-panel)] px-4.5 py-3 font-mono text-label leading-label text-[color:var(--color-text-secondary)]">{phase.said.join('\n')}</pre> : null}
        <TaskBox boxKey={task.id} task={task} repositoryPath={task.repository} word={t('again')} presses={0} desk={desk} state={state} nowMs={nowMs} />
      </div>
    </div>
  );
}

function CopyWords({ text, word }: { text: string; word?: string }) {
  const t = useTranslations('workStatus.startWork');
  const { state, copy } = useCopyFeedback();
  return <Button size="xs" variant="outline" data-testid="work-copy-words" className="flex-none" onClick={() => void copy(text)}>{state === 'copied' ? t('copied') : (word ?? t('copy'))}</Button>;
}

function Making({ startedAt }: { startedAt: number }) {
  const t = useTranslations('workStatus.startWork');
  const seconds = useSecondsSince(startedAt);
  return <p data-testid="work-making" className="grid flex-1 place-content-center text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('making', { seconds })}</p>;
}
