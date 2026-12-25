import type { KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import type { LeftBehind, StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { TerminalPane, type OpenTerminal } from '@/widgets/terminal';

import { agentTerminalOf, hasEnded, type DeskState, type WorkDesk } from '../../model/work/work-desk';
import { homeShort, WholePath } from '../ask/FolderPath';
import { StageStrip } from './StageStrip';
import { TaskBox } from './TaskBox';
import { useRefusalWords } from './use-refusal-words';
import { useSecondsSince } from './use-seconds-since';

export interface TaskStageProps {
  task: StartedTask;
  name: string;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
  /** Claude Code's own list names a session in this folder, so its first question was answered. */
  isListed: boolean;
  /** Claude Code runs in its folder, and not in a terminal of Atlas. */
  isElsewhere: boolean;
  nowMs: number;
  /** The person pressed the key that leaves the terminal. */
  onLeave: () => void;
}

/** One task's agent: its terminal and nothing over it but what the screen has to say about it. */
export function TaskStage({ name, task, ...rest }: TaskStageProps) {
  return (
    <section aria-label={name} data-testid="work-task" data-task={task.id} className="flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-canvas)]">
      <StageBody key={agentTerminalOf(task)?.id ?? 'none'} task={task} name={name} {...rest} />
    </section>
  );
}

function StageBody({ task, name, desk, state, isListed, isElsewhere, nowMs, onLeave }: TaskStageProps) {
  const t = useTranslations('workStatus.startWork');
  const tool = useTranslations('workStatus.tool');
  const wordsOf = useRefusalWords();
  const agent = agentTerminalOf(task);
  const refused = state.refusal?.task === task.id ? wordsOf(state.refusal.why) : null;
  if (task.phase.is === 'failed') return <Failed task={task} phase={task.phase} refused={refused} desk={desk} state={state} nowMs={nowMs} />;
  if (task.phase.is === 'making') return <Making startedAt={task.startedAt} />;
  const isAnswered = isListed || (agent !== null && state.answered.has(agent.id));
  const ended = hasEnded(task);
  const isMissing = agent?.agent?.is === 'notFound';
  const again = (word: string) =>
    task.canContinue ? (
      <Button size="xs" variant="primary" data-testid="work-continue" className="flex-none" onClick={() => void desk.continueTask(task.id)}>{word}</Button>
    ) : null;
  const stillRun = state.stillRun[task.id] ?? 0;

  const leftBefore = task.leftBefore.length > 0 && (!isAnswered || ended) ? <StageStrip testId="work-left-before" text={t('leftBefore')} lines={namesOf(task.leftBefore).map(homeShort)} /> : null;

  if (!agent) {
    return (
      <>
      {leftBefore}
      <div className="grid flex-1 place-content-center justify-items-center gap-3 p-5 text-center text-body leading-body text-[color:var(--color-text-secondary)]">
        <p data-testid="work-stopped-here" className="max-w-prose">{refused ?? t(stoppedWords(task, isElsewhere))}</p>
        {isElsewhere ? null : again(t('continue'))}
      </div>
      </>
    );
  }
  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !isImeComposing(event)) desk.enterPressed(agent.id);
  };
  return (
    <>
      {task.conversation === 'notFound' ? <StageStrip testId="work-not-found" text={t(task.unsent ? 'notFoundUnsent' : 'notFound')} lines={task.unsent ? [task.unsent] : undefined} action={task.unsent ? <CopyWords text={task.unsent} /> : undefined} /> : null}
      {leftBefore}
      {task.setUp && !isAnswered ? <StageStrip testId="work-set-up" text={t('fail.setup')} lines={task.setUp.said} /> : null}
      {agent.agent && (agent.agent.is === 'starting' || agent.agent.is === 'running') && !isAnswered ? <StageStrip testId="work-trust" text={t('trust')} /> : null}
      {/* Enter is only noticed on its way to the terminal, which takes it itself. */}
      <div data-testid="work-agent" onKeyDownCapture={onKeyDownCapture} className="flex min-h-0 flex-1 flex-col">
        <TerminalPane terminal={desk.terminal(agent.id)} name={`${name}, ${tool('claudeCode')}`} isEndSaid={ended} onLeave={onLeave} />
      </div>
      {refused ? <StageStrip testId="work-refused" text={refused} /> : null}
      {stillRun > 0 ? <StageStrip testId="work-still-runs" text={t('stillRun', { count: stillRun })} /> : null}
      {isMissing ? <StageStrip testId="work-agent-missing" text={t('fail.agent')} action={again(t('again'))} /> : ended ? (
        <StageStrip testId="work-agent-ended" text={agent.isRunning ? t(task.holdsMessage ? 'agentEndedUnsent' : 'agentEnded') : t('ended')} action={again(t('continue'))} />
      ) : null}
    </>
  );
}

/** Where nothing of the task is open: what became of it. */
function stoppedWords(task: StartedTask, isElsewhere: boolean) {
  if (isElsewhere) return 'runsElsewhere';
  if (task.conversation === 'neverBegan') return 'neverBegan';
  return 'stoppedHere';
}

/** Each folder and branch once: two tries of one sentence can leave the same one. */
const namesOf = (left: readonly LeftBehind[]) => [...new Set(left.flatMap(({ folder, branch }) => [folder, branch]).filter((part) => part !== null))];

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

function CopyWords({ text }: { text: string }) {
  const t = useTranslations('workStatus.startWork');
  const { state, copy } = useCopyFeedback();
  return <Button size="xs" variant="outline" data-testid="work-copy-words" className="flex-none" onClick={() => void copy(text)}>{t(state === 'copied' ? 'copied' : 'copy')}</Button>;
}

function Making({ startedAt }: { startedAt: number }) {
  const t = useTranslations('workStatus.startWork');
  const seconds = useSecondsSince(startedAt);
  return <p data-testid="work-making" className="grid flex-1 place-content-center text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('making', { seconds })}</p>;
}
