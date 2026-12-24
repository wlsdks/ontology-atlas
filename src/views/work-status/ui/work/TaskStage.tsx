import { useRef, type KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { StartedTask, TaskTerminal } from '@/shared/lib/started-work/started-work-link';
import { Button, IconButton, TabBar } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { TerminalPane, type OpenTerminal } from '@/widgets/terminal';

import type { SessionHue } from '../../model/monitor-view';
import { agentTerminalOf, hasEnded, shownTerminalOf, type DeskState, type WorkDesk } from '../../model/work/work-desk';
import { StageStrip } from './StageStrip';
import { TaskMark } from './TaskMark';
import { useSecondsSince } from './use-seconds-since';

/** Terminals of one kind share a name, so from the second on each says which it is. */
function useTabNames(terminals: readonly TaskTerminal[], numberOf: (terminal: string) => number): string[] {
  const t = useTranslations('workStatus');
  return terminals.map(({ id, kind }) => {
    const [name, number] = [kind === 'claude' ? t('tool.claudeCode') : t('startWork.terminal'), numberOf(id)];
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
  /** The person pressed the key that leaves the terminal. */
  onLeave: () => void;
}

/** One task: its name, its terminals as tabs, and the one that is shown. */
export function TaskStage({ task, name, hue, desk, state, isListed, onLeave }: TaskStageProps) {
  const t = useTranslations('workStatus.startWork');
  const agent = agentTerminalOf(task);
  // Claude Code stands first and stays there, or a row of plain terminals would push it out of sight.
  const terminals = agent ? [agent, ...task.terminals.filter((terminal) => terminal !== agent)] : task.terminals;
  const names = useTabNames(terminals, desk.numberOf);
  const shown = shownTerminalOf(task, state.shown);
  const idPrefix = `work-${task.id}`;
  const pressed = useRef<string | null>(null);

  return (
    <section aria-label={name} data-testid="work-task" data-task={task.id} className="flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-elevated)]">
      <header className="flex h-[var(--page-toolbar-height)] flex-none items-center gap-2.5 pl-3 pr-3 [--page-toolbar-height:--spacing(11)]">
        <TaskMark hue={hue} />
        <h2 title={task.title || name} className="max-w-1/2 flex-none truncate text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{name}</h2>
        {task.terminals.length > 0 ? (
          // A press goes on into the terminal; the arrow keys only look through the tabs.
          <div
            className="ml-4 flex h-full min-w-0"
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
              items={terminals.map(({ id, kind }, index) => ({
                key: id,
                label: names[index]!,
                testId: 'work-tab',
                pinned: id === agent?.id,
                ...(kind === 'shell' ? { close: { label: t('closeTerminal'), onClose: () => void desk.closeTerminal(id) } } : null),
              }))}
            />
          </div>
        ) : null}
        {task.phase.is === 'ready' ? (
          <IconButton label={t('terminal')} title={t('terminal')} data-testid="work-add-terminal" hoverInk="strong" hoverSurface="lift" onClick={() => void desk.openTerminal(task.id)}>
            <Plus size={ICON_SIZE.lg} aria-hidden />
          </IconButton>
        ) : null}
      </header>
      <StageBody key={shown?.id ?? 'none'} task={task} name={name} tab={names[terminals.findIndex(({ id }) => id === shown?.id)] ?? ''} shown={shown} idPrefix={idPrefix} desk={desk} state={state} isListed={isListed} onLeave={onLeave} />
    </section>
  );
}

function StageBody({ task, name, tab, shown, idPrefix, desk, state, isListed, onLeave }: Omit<TaskStageProps, 'hue'> & { tab: string; shown: TaskTerminal | null; idPrefix: string }) {
  const t = useTranslations('workStatus.startWork');
  if (task.phase.is === 'making') return <Making startedAt={task.startedAt} />;
  const isAnswered = isListed || (shown !== null && state.answered.has(shown.id));
  const ended = hasEnded(task);
  const isMissing = shown?.agent?.is === 'notFound';
  const again = (word: string) =>
    task.canContinue ? (
      <Button size="xs" variant="primary" data-testid="work-continue" className="flex-none" onClick={() => void desk.continueTask(task.id)}>{word}</Button>
    ) : null;
  const refusal = state.refusal?.task === task.id ? state.refusal.why : null;
  const refused = refusal?.is === 'tooManyTerminals' ? t('fail.limit', { count: refusal.most }) : refusal?.is === 'noTerminal' ? t('fail.shell') : null;

  if (!shown) {
    return (
      <div className="grid flex-1 place-content-center justify-items-center gap-3 p-5 text-center text-body leading-body text-[color:var(--color-text-secondary)]">
        <p>{refused ?? t('ended')}</p>
        {again(t('continue'))}
      </div>
    );
  }
  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !isImeComposing(event)) desk.enterPressed(shown.id);
  };
  return (
    <>
      {task.setUp && !isAnswered ? <StageStrip testId="work-set-up" text={t('fail.setup')} lines={task.setUp.said} /> : null}
      {shown.agent && (shown.agent.is === 'starting' || shown.agent.is === 'running') && !isAnswered ? <StageStrip testId="work-trust" text={t('trust')} /> : null}
      {/* Enter is only noticed on its way to the terminal, which takes it itself. */}
      <div role="tabpanel" id={`${idPrefix}-tabpanel-${shown.id}`} aria-labelledby={`${idPrefix}-tab-${shown.id}`} onKeyDownCapture={onKeyDownCapture} className="flex min-h-0 flex-1 flex-col">
        <TerminalPane terminal={desk.terminal(shown.id)} name={`${name}, ${tab}`} isEndSaid={ended} onLeave={onLeave} />
      </div>
      {refused ? <StageStrip testId="work-refused" text={refused} /> : null}
      {isMissing ? <StageStrip testId="work-agent-missing" text={t('fail.agent')} action={again(t('again'))} /> : ended && shown.kind === 'claude' ? (
        <StageStrip testId="work-agent-ended" text={shown.isRunning ? t('agentEnded') : t('ended')} action={again(t('continue'))} />
      ) : null}
    </>
  );
}

function Making({ startedAt }: { startedAt: number }) {
  const t = useTranslations('workStatus.startWork');
  const seconds = useSecondsSince(startedAt);
  return <p data-testid="work-making" className="grid flex-1 place-content-center text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">{t('making', { seconds })}</p>;
}
