import { lazy, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import type { LeftBehind, RulesUnusable, StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { WordsOnShow } from '@/shared/ui/agent-dock/words-on-show';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import { isStartUntold, OpenTerminal as LookInTerminal, talkBoxes } from '@/features/talk-box';
import { TerminalPane, type OpenTerminal } from '@/features/terminal';

import { isOpen, stageTerminalOf } from '../../model/work/task-terminals';
import { isLeftOut, type DeskState, type WorkDesk } from '../../model/work/work-desk';
import { wordsOfEnded } from '../../model/talk/talk-place';
import { programStartedBy, type TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { agentOf } from '@/shared/lib/started-work/task-agents';
import { agentTerminalOf, hasEnded, pageAsks, runsAgent, StateGlyph, TaskAnswer, useTaskAnswer, useTaskAgentName } from '@/widgets/work-monitor';
import { AgentsLink } from './AgentsLink';
import { RestingRow } from './RestingRow';
import { RestingStage } from './RestingStage';
import type { StageLine } from './StageLines';
import { StageStrip } from './StageStrip';
import { HooksOffStrip } from './talk/HooksOffStrip';
import { SignInStrip } from './talk/SignInStrip';
import type { TaskRests } from './talk/task-rests';
import type { AgentTalk } from './talk/use-agent-talk';
import { useEarlierTalk } from './talk/use-earlier-talk';
import { DeskForm } from './new-worktree/DeskForm';
import { NewWorktreeStage } from './new-worktree/NewWorktreeStage';
import { namesOf } from './left-behind';
import { isFolderAway, lostPlaceOf, offersTakeOff, usePlaceWords } from './use-place-words';
import { isAboutPlace, useAccountWords, useRefusalWords, useRulesRefusalWords } from './use-refusal-words';
import { BeginningTask, WhileBlank } from './BeginningTask';
import { NextStepFoot } from './left/next-step-row';
import { BringBack } from './worktree-card/BringBack';
import { useSecondsSince } from './use-seconds-since';
import { PassedStrip } from './pass/PassedStrip';
import { PlainTerminal } from './terminals/PlainTerminal';
import { STAGE_TAB } from './terminals/TaskTabs';

const Conversation = lazy(() => import('./talk/Conversation'));

const NOBODY: ReadonlySet<string> = new Set();

export interface TaskStageProps {
  task: StartedTask;
  /** The terminal whose tab is chosen in place of the agent's. */
  plain: { id: string; name: string } | null;
  idPrefix: string;
  name: string;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
  /** Claude Code's own list names a session in this folder, so its first question was answered. */
  isListed: boolean;
  /** Claude Code had the time to load, and its list names no session of it yet. */
  isUnheard: boolean;
  /** An answer was seen in the conversation its last Claude Code runs. */
  hasAnswered: boolean;
  /** Claude Code's own list says that it waits for the person, and nothing Atlas was told of does. */
  isAskedInTerminal: boolean;
  /** Claude Code runs in its folder, and not in a terminal of Atlas. */
  isElsewhere: boolean;
  nowMs: number;
  /** Opens the system's folder chooser: a folder chosen there may be read again. */
  onChooseFolder: () => void;
  /** The person pressed the key that leaves the terminal. */
  onLeave: () => void;
  /** The changed file that is open: over the top of the terminal, or above a stage without one. `isAskedAbove`:
   *  what the agent asks has its own row over the file, so the file needs no way to the terminal. */
  file: ((isAskedAbove: boolean) => ReactNode) | null;
  /** The path of that file. */
  filePath: string | null;
  /** Claude Code's own list says that the session waits for nobody. */
  goesOn: boolean;
  /** When that list was read. */
  sessionsReadAtMs: number;
  /** Gives the open file the keyboard; `false` where none is drawn. */
  focusFile: () => boolean;
  /** The conversation of its agent, and which of the two stands in the middle. */
  agentTalk: AgentTalk;
  /** What a subagent did, over the agent itself. */
  record: ReactNode;
  onOpenTask: (task: string) => void;
}

const FAULTS_OF_THE_COPY: ReadonlySet<RulesUnusable> = new Set(['gone', 'damaged']);

/** Whether its stage is a terminal, and not words about it. */
export const holdsTerminal = (task: StartedTask): boolean => task.phase.is === 'ready' && stageTerminalOf(task) !== null;

/** The chosen tab of one task: its agent's terminal and nothing over it but what the screen has to say about it, or one the person opened beside it. */
export function TaskStage({ name, task, plain, idPrefix, ...rest }: TaskStageProps) {
  const t = useTranslations('workStatus.startWork');
  const ofRules = useTranslations('ruleVersions');
  const wordsOf = useRefusalWords(task.program);
  const { desk, state, onLeave } = rest;
  const refusal = state.refusal?.task === task.id ? state.refusal.why : null;
  const ended = plain && task.terminals.some(({ id, isRunning }) => id === plain.id && !isRunning) ? plain.id : null;
  useEffect(() => {
    if (ended) desk.sawEnd(ended);
  }, [desk, ended]);
  return (
    <section aria-label={name} data-testid="work-task" data-task={task.id} className="flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-elevated)]">
      {isLeftOut(task) ? <StageStrip testId="work-not-kept" text={t('notKept')} /> : null}
      {plain ? (
        <>
          {/* The copy stands in the folder while the agent runs, for whatever claude a person starts there. */}
          {task.rules && task.terminals.some(runsAgent) ? <StageStrip testId="work-rules-both" text={ofRules('readsBoth')} /> : null}
          <PlainTerminal key={plain.id} id={plain.id} terminal={desk.terminal(plain.id)} name={`${name}, ${plain.name}`} idPrefix={idPrefix} onLeave={onLeave} />
          {refusal ? <StageStrip testId="work-refused" text={wordsOf(refusal)} /> : null}
        </>
      ) : (
        <div role="tabpanel" id={`${idPrefix}-tabpanel-${STAGE_TAB}`} aria-labelledby={`${idPrefix}-tab-${STAGE_TAB}`} className="flex min-h-0 flex-1 flex-col">
          {holdsTerminal(task) ? null : rest.file?.(false)}
          <StageBody key={stageTerminalOf(task)?.id ?? 'none'} task={task} name={name} {...rest} />
        </div>
      )}
    </section>
  );
}

function StageBody({ task, name, desk, state, isListed, isUnheard, hasAnswered, isAskedInTerminal, isElsewhere: runsInAnother, nowMs, onChooseFolder, onLeave, file, filePath, goesOn, sessionsReadAtMs, focusFile, agentTalk, record, onOpenTask }: Omit<TaskStageProps, 'plain' | 'idPrefix'>) {
  const t = useTranslations('workStatus.startWork');
  const ofAccount = useTranslations('workStatus.taskAccount');
  const ofTalk = useTranslations('workStatus.conversation');
  const ofChat = useTranslations('agentTalk');
  const program = useTaskAgentName()(task.program);
  const facts = agentOf(task.program);
  const wordsOf = useRefusalWords(task.program);
  const placeWords = usePlaceWords();
  const accountWords = useAccountWords();
  const isElsewhere = runsInAnother || task.mayBeHeld;
  const agent = agentTerminalOf(task);
  const lost = hasEnded(task) || isFolderAway(task) ? lostPlaceOf(task) : null;
  const refusal = state.refusal?.task === task.id ? state.refusal.why : null;
  const account = hasEnded(task) && !lost && !isElsewhere ? accountWords(task) : null;
  const isSaid = refusal !== null && ((lost !== null && isAboutPlace(refusal)) || (account !== null && (refusal.is === 'account' || account.door === null)) || (refusal.is === 'rules' && task.rules?.refused != null) || (refusal.is === 'runsElsewhere' && isElsewhere));
  const refused = refusal === null || isSaid ? null : wordsOf(refusal);
  const mayHaveTalk = agent === null && task.phase.is === 'ready' && lost === null && !isElsewhere && !task.holdsMessage && task.fromEarlierRun !== 'noAgentOpened';
  const earlier = useEarlierTalk(mayHaveTalk ? task.id : null);
  const box = useSyncExternalStore(talkBoxes.subscribe, () => talkBoxes.read(task.id));
  const wordsOfAgent = agent !== null && hasEnded(task) ? wordsOfEnded(agentTalk.hears) : null;
  const endedAgent = agent?.id ?? null;
  useEffect(() => {
    if (endedAgent !== null && (wordsOfAgent === 'unheard' || wordsOfAgent === 'untold')) talkBoxes.ended(task.id, endedAgent, wordsOfAgent);
  }, [task.id, endedAgent, wordsOfAgent]);
  const [isStarting, setIsStarting] = useState(false);
  const ofRules = useTranslations('ruleVersions');
  const rulesWords = useRulesRefusalWords();
  /** Why the last start on its version of the rules began nothing. An account that refused did so later. */
  const rulesRefused = hasEnded(task) && !lost && !isElsewhere && account === null ? (task.rules?.refused ?? null) : null;
  // Where the saved copy itself is at fault another try ends the same.
  const needsTheFoldersRules = rulesRefused !== null && FAULTS_OF_THE_COPY.has(rulesRefused);
  const onStart = useCallback(async (message: string) => {
    setIsStarting(true);
    const terminal = await desk.continueTask(task.id, message, needsTheFoldersRules || undefined);
    setIsStarting(false);
    return terminal;
  }, [desk, task.id, needsTheFoldersRules]);
  if (task.phase.is === 'failed') return <Failed task={task} refused={refused} onChooseTask={desk.openTask} nowMs={nowMs} />;
  if (task.phase.is === 'making') return <Making task={task} />;
  if (task.isWithoutAgent && lost === null) return <OwnTerminal task={task} name={name} refused={refused} desk={desk} onLeave={onLeave} file={file} />;
  const isAnswered = isListed || (agent !== null && state.answered.has(agent.id));
  const ended = hasEnded(task);
  // Claude Code asks about a folder once. Whether a task of an earlier run ever got that far is not kept, so
  // the words wait until it is slow to go on.
  const wasTrusted = task.terminals.some(({ id }) => state.begun.has(id));
  const mayAskTrust = !isAnswered && !wasTrusted && (task.fromEarlierRun !== 'agentOpened' || isUnheard);
  const again = (word: string) =>
    task.canContinue && !isElsewhere ? (
      // Over the list one press goes on with this task and the others, which comes first.
      <Button size="xs" variant={task.cutOff === null ? 'primary' : 'outline'} data-testid="work-continue" className="flex-none" onClick={() => void desk.continueTask(task.id)}>{word}</Button>
    ) : null;
  const tryAccount = account?.door ? <span className="flex flex-none gap-2">{again(ofAccount('tryAgain'))}<AgentsLink door={account.door} /></span> : null;
  const unusableRules = task.rules && rulesRefused && rulesWords(task.rules.version, rulesRefused);
  const onFoldersRules = (
    <Button size="xs" variant={needsTheFoldersRules ? 'primary' : 'outline'} data-testid="work-on-folder-rules" className="flex-none" onClick={() => void desk.continueTask(task.id, '', true)}>{ofRules('onFolder')}</Button>
  );
  const tryRules = rulesRefused && task.canContinue ? <span className="flex flex-none gap-2">{needsTheFoldersRules ? null : again(ofRules('tryAgain'))}{onFoldersRules}</span> : null;
  const stillRun = state.stillRun[task.id] ?? 0;

  const leftBefore = task.leftBefore.length > 0 && (!isAnswered || ended) ? <StageStrip testId="work-left-before" text={t('leftBefore')} lines={linesOf(task.leftBefore, { folder: t('folder'), branch: t('branch') })} /> : null;

  // Atlas sends the first message only where no agent can have had it. Where one may have, it is there to copy.
  const isWordsLeft = task.unsent !== null && !task.holdsMessage;
  const words = isWordsLeft ? [{ text: task.unsent! }] : undefined;
  const copy = isWordsLeft ? <CopyWords text={task.unsent!} /> : null;
  /** What was written to the task, where its box is not drawn. */
  const isBoxDrawn = agentTalk.offer === 'both' || (agent !== null && agentTalk.hears === null);
  const isUntold = isStartUntold(box);
  const inBox = isBoxDrawn ? [] : [isUntold ? box.outgoing!.text : '', box.draft].filter((text) => text.trim() !== '').map((text) => ({ text }));
  const copyInBox = inBox.length > 0 ? <CopyWords text={[...(isWordsLeft ? [task.unsent!] : []), ...inBox.map(({ text }) => text)].join('\n\n')} /> : null;
  // The message is forgotten only once its conversation began, but a new run of Atlas never had it.
  const hasBegun = hasAnswered || task.fromEarlierRun === null;
  const endedWords = task.mayBeHeld ? t('mayBeHeld') : isElsewhere ? t('runsElsewhere', { program }) : task.holdsMessage ? t('agentEndedUnsent', { program }) : isWordsLeft ? t('agentEndedUnseen', { program }) : isUntold && !isBoxDrawn ? t('agentEndedUntold', { program }) : agent?.isRunning ? t(hasBegun ? 'agentEnded' : 'agentEndedUnknown', { program }) : t('ended');

  const place = lost && placeWords(task, lost);
  const placeAction = !place ? null : place.next === 'copy' ? <CopyWords text={place.lines[0]!.text} word={t('copyCommand')} />
    : place.next === 'chooseFolder' ? <Button size="xs" variant="primary" data-testid="work-choose-folder" className="flex-none" onClick={onChooseFolder}>{t('chooseFolder')}</Button>
    : place.next === 'bringBack' ? <BringBack task={task.id} />
    // While a terminal of it is open, End comes first.
    : offersTakeOff(place) && !isOpen(task) ? <Button size="xs" variant={place.next === 'takeOff' ? 'primary' : 'outline'} data-testid="work-take-off-lost" className="flex-none" onClick={() => void desk.takeOff(task.id)}>{t('takeOff')}</Button> : null;

  // Atlas offers no Continue while it opens the agent, and the box stays through that.
  const lookThere = <LookInTerminal onPress={() => agentTalk.choose('terminal')} />;
  const { resumes } = agentTalk;
  const rests: TaskRests | null = resumes && !ended ? {
    says: resumes.isSlow ? ofChat('talk.away.unheard', { program }) : t('agentOpens', { program }),
    word: t('continue'),
    more: resumes.isSlow ? lookThere : undefined,
    mark: <StateGlyph glyph={resumes.isSlow ? 'waits' : 'works'} />,
    isStarting: true,
    onStart,
  } : ended && isElsewhere && !copy && !place ? { says: refused ?? endedWords, word: null, isStarting: false, onStart } : !ended || copy || place || isElsewhere || !(task.canContinue || isStarting) ? null : {
    says: refused ?? account?.text ?? unusableRules ?? (isStarting ? t('agentOpens', { program }) : resumes ? endedWords : t('rests')),
    word: account?.door ? ofAccount('tryAgain') : needsTheFoldersRules ? ofRules('onFolder') : rulesRefused ? ofRules('tryAgain') : t('continue'),
    more: account?.door ? <AgentsLink door={account.door} /> : rulesRefused && !needsTheFoldersRules ? onFoldersRules : resumes ? lookThere : undefined,
    isStarting,
    mark: isStarting ? <StateGlyph glyph="works" /> : undefined,
    onStart,
  };

  // Once the work rests a person may look for the other conversation; while the agent works it is only in the way.
  const other = ended && !place ? task.otherConversation : null;
  const otherCommand = other && `claude --resume ${other.session}`;
  const otherConversation = other && otherCommand ? <StageStrip testId="work-other-conversation" text={t(other.hasBegun ? 'otherConversation' : 'otherConversationMaybe')} lines={[{ text: otherCommand }]} action={<CopyWords text={otherCommand} word={t('copyCommand')} />} /> : null;

  if (!agent) {
    const goesOn = account ? tryAccount : rulesRefused ? <span className="flex gap-2">{copy}{tryRules}</span> : copy || (task.canContinue && !isElsewhere) ? <span className="flex gap-2">{copy}{again(t('continue'))}</span> : null;
    if (earlier.is === 'reads' || earlier.is === 'here') {
      return (
        <>
          {leftBefore}
          {earlier.is === 'reads' ? <div data-testid="work-earlier-reads" aria-busy className="flex-1" /> : (
            <SilentSuspense>
              <Conversation is="earlier" program={programStartedBy(task.program)} of={earlier.of} folder={task.folder} talk={earlier.talk} name={`${name}, ${program}`} rests={rests} nowMs={nowMs}>
                <RestingRow text={refused ?? account?.text ?? unusableRules ?? (isWordsLeft ? endedWords : t('rests'))} lines={words}>{goesOn}</RestingRow>
              </Conversation>
            </SilentSuspense>
          )}
          {otherConversation}
          {rests ? null : <NextStepFoot />}
        </>
      );
    }
    return (
      <>
        {leftBefore}
        {refused && place ? <StageStrip testId="work-refused" text={refused} /> : null}
        <RestingStage
          text={place?.text ?? refused ?? account?.text ?? unusableRules ?? (isElsewhere || task.fromEarlierRun === null ? (task.holdsMessage && !isElsewhere ? ofAccount('notStarted') : endedWords) : t(task.fromEarlierRun === 'noAgentOpened' ? 'neverBegan' : earlier.is === 'wordless' ? 'restingWordless' : 'resting', { program }))}
          about={[...(place?.lines ?? words ?? []), ...inBox]}
          what={place ? undefined : [...(task.title && task.title !== name ? [{ text: task.title }] : []), { label: t('folder'), text: task.folder }, { label: t('branch'), text: task.branch }]}
        >
          {copyInBox === null ? (place ? placeAction : goesOn) : <span className="flex gap-2">{copyInBox}{place ? placeAction : goesOn}</span>}
        </RestingStage>
        {otherConversation}
        <NextStepFoot />
      </>
    );
  }
  /** Its conversation stands there, and the box under it says how to go on. */
  const isRestSaid = rests !== null && agentTalk.offer === 'both' && agentTalk.place === 'talk';
  // Beside another Claude Code terminal of the task each says which it is.
  const number = task.terminals.filter(({ kind }) => kind === 'agent').length > 1 ? desk.numberOf(agent.id) : 1;
  return (
    <>
      {task.conversationNotFound && !hasAnswered && !ended ? <StageStrip testId="work-not-found" text={t(isWordsLeft ? 'notFoundUnsent' : 'notFound')} lines={words} action={copy} /> : null}
      {leftBefore}
      {task.setUp && !isAnswered ? <StageStrip testId="work-set-up" text={t('fail.setup')} lines={[{ text: task.setUp.said.join('\n') }]} /> : null}
      {agent.isRunning && agent.agent && (agent.agent.is === 'starting' || agent.agent.is === 'running') && mayAskTrust && agentTalk.offer !== 'both' ? <StageStrip testId="work-trust" text={facts?.asksToTrustHooks ? ofTalk('firstHooks', { program }) : agentTalk.offer === 'first' ? ofTalk('first') : t('trust')} /> : null}
      {agentTalk.offer === 'off' ? <HooksOffStrip task={task} /> : null}
      <AgentTerminal program={programStartedBy(task.program)} task={task.id} folder={task.folder} id={agent.id} terminal={desk.terminal(agent.id)} name={`${name}, ${program}${number > 1 ? ` ${number}` : ''}`} isEndSaid={ended} isAskedInTerminal={isAskedInTerminal} goesOn={goesOn} sessionsReadAtMs={sessionsReadAtMs} onLeave={onLeave} file={file} filePath={filePath} focusFile={focusFile} agentTalk={agentTalk} record={record} rests={rests} beginning={isAnswered || ended ? null : <BeginningTask task={task} says={t('agentOpens', { program })} />} nowMs={nowMs} />
      {facts?.taskPicksAccount && agentTalk.place === 'terminal' && !ended ? <SignInStrip key={agent.id} account={task.account} terminal={agent.id} talk={agentTalk.talk} onFocusTerminal={() => desk.terminal(agent.id).focus()} /> : null}
      {agentTalk.place === 'terminal' ? <PassedStrip talk={agentTalk.talk} hasEnded={ended} onOpenTask={onOpenTask} /> : null}
      {isRestSaid ? null : refused ? <StageStrip testId="work-refused" text={refused} /> : null}
      {stillRun > 0 ? <StageStrip testId="work-still-runs" text={t('stillRun', { count: stillRun })} /> : null}
      {otherConversation}
      {place ? <StageStrip testId="work-place" text={place.text} lines={[...place.lines, ...inBox]} action={copyInBox === null ? placeAction : <span className="flex flex-none gap-2">{copyInBox}{placeAction}</span>} /> : isRestSaid ? null : account ? <StageStrip testId="work-agent-ended" text={account.text} lines={words} action={<>{copy}{tryAccount}</>} /> : unusableRules ? <StageStrip testId="work-rules-refused" text={unusableRules} lines={words} action={<>{copy}{tryRules}</>} /> : agent.agent?.is === 'notFound' ? <StageStrip testId="work-agent-missing" text={t('fail.agent', { program })} action={<span className="flex flex-none gap-2">{again(t('again'))}<AgentsLink door="setUp" /></span>} /> : ended ? (
        <StageStrip testId="work-agent-ended" text={endedWords} lines={[...(words ?? []), ...inBox]} action={<>{copyInBox ?? copy}{again(t('continue'))}</>} />
      ) : null}
      {agentTalk.place === 'terminal' ? <NextStepFoot /> : null}
    </>
  );
}

/** A worktree the person asked a terminal alone for: that terminal, or the way to a new one once it was closed. */
function OwnTerminal({ task, name, refused, desk, onLeave, file }: Pick<TaskStageProps, 'task' | 'name' | 'desk' | 'onLeave' | 'file'> & { refused: string | null }) {
  const t = useTranslations('workStatus.startWork');
  const terminal = stageTerminalOf(task);
  const setUp = task.setUp ? <StageStrip testId="work-set-up" text={t('fail.setup')} lines={[{ text: task.setUp.said.join('\n') }]} /> : null;
  if (!terminal) {
    return (
      <>
        {setUp}
        <RestingStage text={refused ?? t('noTerminalOpen')} what={[{ label: t('folder'), text: task.folder }, { label: t('branch'), text: task.branch }]}>
          <Button size="xs" variant="primary" data-testid="work-open-terminal" onClick={() => void desk.openTerminal(task.id)}>{t('openTerminal')}</Button>
        </RestingStage>
      </>
    );
  }
  return (
    <>
      {setUp}
      <div data-testid="work-own-terminal" data-terminal={terminal.id} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="isolate flex min-h-0 flex-1 flex-col">
          <TerminalPane terminal={desk.terminal(terminal.id)} name={`${name}, ${t('terminal')}`} onLeave={onLeave} />
        </div>
        <div className="pointer-events-none absolute inset-0 z-1">{file?.(false)}</div>
      </div>
      {refused ? <StageStrip testId="work-refused" text={refused} /> : null}
    </>
  );
}

interface AgentTerminalProps extends Pick<TaskStageProps, 'goesOn' | 'sessionsReadAtMs' | 'onLeave' | 'file' | 'filePath' | 'focusFile' | 'agentTalk' | 'record' | 'isAskedInTerminal' | 'nowMs'> {
  program: TalkProgramId;
  task: string;
  folder: string;
  id: string;
  terminal: OpenTerminal;
  name: string;
  isEndSaid: boolean;
  rests: TaskRests | null;
  /** What is said over the terminal until the agent draws in it. */
  beginning: ReactNode;
}

/** The agent's terminal, and over it its conversation, or over its top what the agent asks or the changed file that is open. */
function AgentTerminal({ program, task, folder, id, terminal, name, isEndSaid, goesOn, sessionsReadAtMs, onLeave, file, filePath, focusFile, agentTalk, record, isAskedInTerminal, rests, beginning, nowMs }: AgentTerminalProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  /** Of the card over it: how far the terminal moves down for it, and where the card ends. */
  const [{ shift, end }, setCover] = useState({ shift: 0, end: 0 });
  const onShift = useCallback((px: number, to: number) => setCover((before) => (before.shift === px && before.end === to ? before : { shift: px, end: to })), []);
  const isTalkShown = agentTalk.place === 'talk';
  const [wasTalkShown, setWasTalkShown] = useState(isTalkShown);
  if (isTalkShown && !wasTalkShown) setWasTalkShown(true);
  const answer = useTaskAnswer({ task, goesOn, readAtMs: sessionsReadAtMs, isFileOpen: file !== null && !isTalkShown });
  useLayoutEffect(() => {
    if (filePath !== null && !isTalkShown) pageAsks.makeRoom(task);
  }, [filePath, task, isTalkShown]);
  const focusTerminal = useCallback(() => terminal.focus(), [terminal]);
  const { of, talk, offer, choose } = agentTalk;
  // A command that was sent opened the terminal, and the Enter that sent it is not to choose in its menu too.
  const isSentThere = useRef(false);
  const openForCommand = () => {
    isSentThere.current = true;
    choose('terminal');
  };
  // Whoever turns to the terminal types in it. Where it came forward by itself, only a keyboard the conversation had goes with it.
  const stood = useRef(isTalkShown);
  useEffect(() => {
    const focused = document.activeElement;
    const isTurnedTo = offer === 'both' || offer === 'waits';
    if (stood.current && !isTalkShown && (isTurnedTo || focused === document.body || focused?.closest('[data-work-talk]'))) terminal.focus({ isOnPurpose: isTurnedTo && !isSentThere.current });
    isSentThere.current = false;
    stood.current = isTalkShown;
  }, [isTalkShown, offer, terminal]);
  // Whoever read a subagent's record goes on in the terminal under it.
  const hadRecord = useRef(record !== null);
  useEffect(() => {
    const focused = document.activeElement;
    if (hadRecord.current && record === null && !isTalkShown && (focused === document.body || focused?.closest('[data-subagents]'))) terminal.focus();
    hadRecord.current = record !== null;
  }, [record, isTalkShown, terminal]);
  return (
    <div data-testid="work-agent" data-terminal={id} className={cn('relative flex min-h-0 flex-1 flex-col overflow-hidden', end > 0 && !isTalkShown && 'bg-[color:var(--color-canvas)]')}>
      {/* The library stacks its own layers; none may reach above the file. Under its conversation it stays as large as it is, so the program draws nothing anew. */}
      {/* Beside the result its ground ends 16 px before the cards, as they do before the page's edge. */}
      <div inert={record !== null || (isTalkShown && offer === 'both')} className="isolate flex min-h-0 flex-1 flex-col" style={end > 0 && !isTalkShown ? { transform: `translateY(${shift}px)`, clipPath: `inset(calc(${end - shift}px + 0.5rem) 0 0 0 round var(--radius-panel) var(--radius-panel) 0 0)` } : undefined}>
        <TerminalPane terminal={terminal} name={name} isEndSaid={isEndSaid} onLeave={() => (titleRef.current ? titleRef.current.focus({ preventScroll: true }) : onLeave())} />
      </div>
      {beginning && !isTalkShown ? <WhileBlank terminal={terminal}>{beginning}</WhileBlank> : null}
      {isTalkShown ? null : (
        <>
          {/* The card takes the file's place until it is answered; a row of it that waits stands above the file. */}
          {answer.shows === 'card' ? null : <div className={cn('pointer-events-none absolute inset-x-0 bottom-0 z-1', answer.shows === null || answer.shows === 'said' ? 'top-0' : 'top-9')}>{file?.(answer.shows === 'folded')}</div>}
          <TaskAnswer view={answer} terminal={terminal} focusBelow={focusTerminal} titleRef={titleRef} onShift={onShift} isOverFile={file !== null} focusFile={focusFile} />
        </>
      )}
      {wasTalkShown && of && talk ? (
        <>
          {/* The conversation's own ground, so the terminal never shows for the moment it loads in. */}
          {isTalkShown ? <div aria-hidden className="absolute inset-0 bg-[color:var(--color-elevated)]" /> : null}
          <SilentSuspense>
            {/* A file or a subagent's record over it takes it off the screen too. */}
            <WordsOnShow value={record === null}>
              <Conversation is="task" program={program} of={of} folder={folder} talk={talk} name={name} isShown={isTalkShown} answer={answer} titleRef={titleRef} file={isTalkShown ? file?.(true) : null} focusFile={focusFile} saidIn={agentTalk.resumes?.saidIn} isAskedInTerminal={isAskedInTerminal} onOpenTerminal={() => choose('terminal')} onSentToTerminal={openForCommand} rests={rests} nowMs={nowMs} />
            </WordsOnShow>
          </SilentSuspense>
        </>
      ) : null}
      {record}
    </div>
  );
}

/** Each folder and branch once: two tries of one sentence can leave the same one. */
const linesOf = (left: readonly LeftBehind[], labels: { folder: string; branch: string }): StageLine[] => {
  const folders = new Set(left.map(({ folder }) => folder));
  return namesOf(left).map((text) => ({ label: folders.has(text) ? labels.folder : labels.branch, text }));
};

/** A start that made nothing: the form again, with why over its foot and the sentence in it. */
function Failed({ task, refused, onChooseTask, nowMs }: { task: StartedTask; refused: string | null; onChooseTask: (id: string) => void; nowMs: number }) {
  return (
    <NewWorktreeStage testId="work-failed">
      {refused === null ? null : <p role="alert" className="px-7 pt-7 text-body leading-body text-[color:var(--color-text-primary)]">{refused}</p>}
      <DeskForm task={task} repository={task.repository} projects={null} waiting={NOBODY} presses={0} onTask={onChooseTask} onOutside={() => {}} nowMs={nowMs} />
    </NewWorktreeStage>
  );
}

function CopyWords({ text, word }: { text: string; word?: string }) {
  const t = useTranslations('workStatus.startWork');
  const { state, copy } = useCopyFeedback();
  return <Button size="xs" variant="outline" data-testid="work-copy-words" className="flex-none" onClick={() => void copy(text)}>{state === 'copied' ? t('copied') : (word ?? t('copy'))}</Button>;
}

function Making({ task }: { task: StartedTask }) {
  const t = useTranslations('workStatus.startWork');
  const seconds = useSecondsSince(task.startedAt);
  return <div data-testid="work-making" className="grid flex-1 place-content-center"><BeginningTask task={task} says={t('making', { seconds })} /></div>;
}
