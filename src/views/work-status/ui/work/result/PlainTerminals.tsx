import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { StartedTask, TaskTerminal } from '@/shared/lib/started-work/started-work-link';
import { IconButton, TabBar } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { TerminalPane, type OpenTerminal } from '@/features/terminal';

import { plainTerminalsOf, programStateOf, runsAgent, shownPlainOf, type DeskState, type ProgramState, type WorkDesk } from '../../../model/work/work-desk';
import { HeadQuestion } from '../head/HeadQuestion';
import { StateGlyph } from '../StateGlyph';
import { RAISED_CLASS } from '../work-classes';
import { lostPlaceOf } from '../use-place-words';

export interface PlainTerminalsProps {
  task: StartedTask;
  name: string;
  desk: WorkDesk<OpenTerminal>;
  state: DeskState;
  onLeave: () => void;
}

/** What a terminal out of sight has to say of its program: nothing where only the terminal itself is known to run. */
function useProgramSaid(): (state: ProgramState) => string | null {
  const t = useTranslations('workStatus.startWork');
  return (state) => ({ runs: t('runs'), finished: t('programFinished'), failed: t('programFailed'), unknown: null })[state];
}

/** The terminals beside the agent: one in sight, the others as names over it. */
export function PlainTerminals({ task, name, desk, state, onLeave }: PlainTerminalsProps) {
  const t = useTranslations('workStatus.startWork');
  const tool = useTranslations('workStatus.tool');
  const ofRules = useTranslations('ruleVersions');
  const saidOf = useProgramSaid();
  const [asking, setAsking] = useState<string | null>(null);
  const pressed = useRef<string | null>(null);
  const terminals = plainTerminalsOf(task);
  const shown = shownPlainOf(task, state.shown);
  const idPrefix = `work-plain-${task.id}`;
  const nameOf = ({ id, kind }: TaskTerminal) => {
    const [word, number] = [kind === 'claude' ? tool('claudeCode') : t('terminal'), desk.numberOf(id)];
    return number === 1 ? word : `${word} ${number}`;
  };
  const focusShown = () => {
    if (shown) desk.terminal(shown.id).focus();
  };
  const ended = shown && !shown.isRunning ? shown.id : null;
  useEffect(() => {
    if (ended) desk.sawEnd(ended);
  }, [desk, ended]);
  const close = async (id: string) => {
    if (await desk.runsNothing([id])) return desk.closeTerminal(id);
    setAsking(id);
  };
  const isAsking = asking !== null && terminals.some(({ id, isRunning }) => id === asking && isRunning);
  return (
    <div data-testid="work-terminals" className={cn('flex min-h-0 flex-col rounded-panel', RAISED_CLASS, shown && 'flex-1')}>
      <div className="relative flex h-10 flex-none items-stretch pl-1.5 pr-2">
        {terminals.length === 0 ? <span className="flex items-center px-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t('terminal')}</span> : (
          // A press goes on into the terminal; the arrow keys only look through the tabs.
          <div
            className="flex min-w-0"
            onClick={(event) => {
              if ((event.target as Element).closest('[data-tab-close]')) return;
              const id = pressed.current ?? shown?.id;
              pressed.current = null;
              if (id) desk.terminal(id).focus();
            }}
          >
            <TabBar
              ariaLabel={name}
              placement="pane"
              idPrefix={idPrefix}
              activeKey={shown?.id ?? ''}
              onSelect={(id) => {
                pressed.current = id;
                desk.showTerminal(task.id, id);
              }}
              items={terminals.map((terminal) => {
                // Claude Code left it, whatever the shell in it does now: beside the agent that runs only their numbers would differ.
                const isLeft = terminal.kind === 'claude' && !runsAgent(terminal);
                const program = isLeft ? 'finished' : terminal.id === shown?.id || state.seenEnds.has(terminal.id) ? 'unknown' : programStateOf(terminal);
                const said = saidOf(program);
                return {
                  key: terminal.id,
                  label: nameOf(terminal),
                  ariaLabel: said ? `${nameOf(terminal)}, ${said}` : undefined,
                  testId: 'work-tab',
                  lead: program === 'runs' ? <StateGlyph glyph="works" /> : undefined,
                  trail: said && program !== 'runs' ? <span className={program === 'failed' ? 'text-[color:var(--terminal-red)]' : 'text-[color:var(--color-text-tertiary)]'}>{said}</span> : undefined,
                  close: { label: t('closeTerminal'), onClose: () => void close(terminal.id) },
                };
              })}
            />
          </div>
        )}
        {task.phase.is === 'ready' && lostPlaceOf(task) === null ? (
          <IconButton label={t('terminal')} title={t('terminal')} data-testid="work-add-terminal" hoverInk="strong" hoverSurface="lift" className="ml-auto self-center" onClick={() => void desk.openTerminal(task.id)}>
            <Plus size={ICON_SIZE.md} aria-hidden />
          </IconButton>
        ) : null}
        {isAsking ? (
          <HeadQuestion key={asking} testId="work-close-ask" className="left-1.5 top-full mt-1" yes={t('closeNow')} onYes={() => { setAsking(null); void desk.closeTerminal(asking); }} onStay={() => { setAsking(null); focusShown(); }}>{t('closeAsk')}</HeadQuestion>
        ) : null}
      </div>
      {/* The copy stands in the folder while the agent runs, for whatever claude a person starts there. */}
      {task.rules && task.terminals.some(runsAgent) ? <p data-testid="work-rules-both" className="flex-none break-keep px-4 pb-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">{ofRules('whileRuns', { number: task.rules.version })}</p> : null}
      {shown ? (
        <div key={shown.id} role="tabpanel" data-terminal={shown.id} id={`${idPrefix}-tabpanel-${shown.id}`} aria-labelledby={`${idPrefix}-tab-${shown.id}`} className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-panel [--terminal-inset:16px]">
          <TerminalPane terminal={desk.terminal(shown.id)} name={`${name}, ${nameOf(shown)}`} onLeave={onLeave} />
        </div>
      ) : null}
    </div>
  );
}
