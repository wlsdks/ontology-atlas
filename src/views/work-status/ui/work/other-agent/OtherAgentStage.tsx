import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { TerminalPane, type OpenTerminal } from '@/features/terminal';
import type { OtherAgent, StartedTask } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';
import { agentTerminalOf, hasEnded } from '@/widgets/work-monitor';

import { toldStanding } from '../../../model/talk/told-standing';
import type { WorkDesk } from '../../../model/work/work-desk';
import { BeginningTask, WhileBlank } from '../BeginningTask';
import { CopyWords } from '../CopyWords';
import { NextStepFoot } from '../left/next-step-row';
import { RestingStage } from '../RestingStage';
import { StageStrip } from '../StageStrip';
import type { PlaceWords } from '../use-place-words';

export interface OtherAgentStageProps {
  task: StartedTask;
  agent: OtherAgent;
  name: string;
  desk: WorkDesk<OpenTerminal>;
  /** Why the last press did nothing. */
  refused: string | null;
  /** Its folder is not where it was, and what to do about it. */
  place: PlaceWords | null;
  placeAction: ReactNode;
  file: ReactNode;
  /** What is said of how the task was made. */
  above: ReactNode;
  nowMs: number;
  onLeave: () => void;
}

/** A task of an agent that only its terminal tells of: the terminal, and what the person has to know to go on in it. */
export function OtherAgentStage({ task, agent, name, desk, refused, place, placeAction, file, above, nowMs, onLeave }: OtherAgentStageProps) {
  const t = useTranslations('workStatus.otherAgents.stage');
  const ofStart = useTranslations('workStatus.startWork');
  const of = { agent: agent.name };
  const terminal = agentTerminalOf(task);
  const { unsent } = task;
  const copy = unsent === null ? null : <CopyWords text={unsent} word={t('copyWords')} />;
  // The words of a start that came to nothing go with it once more.
  const open = (word: 'again' | 'continue', message = '', variant: 'primary' | 'outline' = 'primary') => (task.canContinue ? <Button size="xs" variant={variant} data-testid="work-continue" className="flex-none" onClick={() => void desk.continueTask(task.id, message)}>{t(word)}</Button> : null);
  const beside = (act: ReactNode) => <span className="flex flex-none gap-2">{copy}{act}</span>;

  if (terminal === null) {
    const isNew = task.fromEarlierRun === 'noAgentOpened' || task.holdsMessage;
    return (
      <>
        {above}
        {refused && place ? <StageStrip testId="work-refused" text={refused} /> : null}
        <RestingStage
          text={place?.text ?? refused ?? t(task.holdsMessage ? 'endedUnsent' : isNew ? 'neverBegan' : 'rests', of)}
          about={place?.lines}
          what={place ? undefined : [{ label: ofStart('folder'), text: task.folder }, { label: ofStart('branch'), text: task.branch }]}
        >
          {place ? placeAction : open('continue')}
        </RestingStage>
        <NextStepFoot />
      </>
    );
  }

  const stands = toldStanding(task, nowMs);
  const begins = stands?.is === 'untold' && stands.at === 'begins';
  const waitsForSignIn = stands?.is === 'waits' && stands.told === 'signIn';
  const ended = () => {
    if (place) return <StageStrip isUnder testId="work-place" text={place.text} lines={place.lines} action={placeAction} />;
    if (terminal.agent?.is === 'notFound') return <StageStrip isUnder testId="work-agent-missing" text={t('missing', of)} action={beside(open('again'))} />;
    if (stands?.is === 'untold' && stands.at === 'leftAtOnce') return <StageStrip isUnder testId="work-left-at-once" text={t(agent.id === 'opencode' ? 'leftAtOnceOpenCode' : 'leftAtOnce')} action={beside(open('again', unsent ?? ''))} />;
    return <StageStrip isUnder testId="work-agent-ended" text={t(task.holdsMessage ? 'endedUnsent' : stands?.is === 'untold' ? 'endedUntold' : 'ended', of)} action={open('continue', '', task.holdsMessage ? 'primary' : 'outline')} />;
  };
  return (
    <>
      {above}
      <div data-testid="work-agent" data-terminal={terminal.id} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="isolate flex min-h-0 flex-1 flex-col">
          <TerminalPane terminal={desk.terminal(terminal.id)} name={`${name}, ${agent.name}`} isEndSaid={hasEnded(task)} onLeave={onLeave} />
        </div>
        {hasEnded(task) ? null : <WhileBlank terminal={desk.terminal(terminal.id)}><BeginningTask task={task} says={t('opens', of)} /></WhileBlank>}
        <div className="pointer-events-none absolute inset-0 z-1">{file}</div>
      </div>
      {begins ? <StageStrip isUnder testId="work-trust" text={t(agent.opened?.hasWords === false ? 'writeThere' : 'trust')} /> : null}
      {waitsForSignIn ? <StageStrip isUnder testId="work-sign-in" text={t('signIn')} action={copy} /> : null}
      {stands?.is === 'rests' && copy && !hasEnded(task) ? <StageStrip isUnder testId="work-signed-in" text={t('signedIn')} action={copy} /> : null}
      {refused ? <StageStrip isUnder testId="work-refused" text={refused} /> : null}
      {hasEnded(task) || place ? ended() : null}
      <NextStepFoot />
    </>
  );
}
