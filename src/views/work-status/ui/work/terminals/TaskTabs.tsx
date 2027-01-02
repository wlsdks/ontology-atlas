import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { ChevronDown, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { IconButton, InlineEditable, Surface } from '@/shared/ui';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Startable } from '../../../model/work/started-programs';
import { isOpen, plainTerminalsOf } from '../../../model/work/task-terminals';
import type { DeskState } from '../../../model/work/work-desk';
import { runsAgent, StateGlyph } from '@/widgets/work-monitor';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { startedPrograms, workDesk } from '../desk';
import { HeadQuestion } from '../head/HeadQuestion';
import { isRemovable, RemoveQuestion } from '../removal/RemoveQuestion';
import { lostPlaceOf } from '../use-place-words';
import { useRename } from '../use-rename';
import { FOCUS_CLASS, HANGING_CLASS, NAME_CLASS } from '../work-classes';
import { useTerminalTab } from './ProjectTabs';
import type { Startables } from './use-startables';
import type { PlaceWebTabs } from './use-web-tabs';
import { WorkTabs } from './WorkTabs';

const ITEM_CLASS = `flex min-h-7.5 w-full items-center rounded-chip px-2.25 text-left text-body leading-body text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-overlay-2)] ${FOCUS_CLASS}`;

/** The tab of a task's agent, or of the terminal alone that the person asked for. */
export const STAGE_TAB = 'stage';

export interface TaskTabsProps {
  task: StartedTask;
  name: string;
  /** The terminal whose tab is chosen beside the agent's; `null` while that is. */
  shownPlain: string | null;
  /** The agent waits for the person's answer. */
  isAsking: boolean;
  /** Its browser tabs. */
  web: PlaceWebTabs;
  state: Pick<DeskState, 'stopping' | 'seenEnds'>;
  agents: Startables['agents'];
  idPrefix: string;
  /** The stage under it offers to take the task off, beside the reason. */
  isTakenOffBelow: boolean;
  /** Gives what the shown tab holds the typing focus; also once the question was answered with staying, or another name was given or let go. */
  onFocus: () => void;
  /** Of the task's own tab. */
  nameRef: RefObject<HTMLButtonElement | null>;
  /** Where two terminals stand in the middle: whether this one has the keyboard, and the tab of the same task at the other side (`null` its agent's), which has no tab here. */
  side?: { hasKeyboard: boolean; tabOpposite: string | null | undefined };
}

/** The chosen task in the title bar: its agent, by the task's name, and the terminals beside it. Under the name is what is done once a task: its branch, another name, its end. */
export function TaskTabs({ task, name, shownPlain, isAsking, web, state, agents, idPrefix, isTakenOffBelow, onFocus, nameRef, side }: TaskTabsProps) {
  const t = useTranslations('workStatus.startWork');
  const tool = useTranslations('workStatus.tool');
  const ofCard = useTranslations('workStatus.worktreeCard');
  const ofRemoval = useTranslations('workStatus.removal');
  const { open, setOpen, ref: box } = useDismissibleMenu({ closeOnFocusAway: true });
  const [step, setStep] = useState<'rename' | 'end' | 'remove' | null>(null);
  const [stopsWhat, setStopsWhat] = useState<'agent' | 'programs' | 'both'>('agent');
  const rename = useRename(task.id);
  const tabOf = useTerminalTab();
  const isRenaming = step === 'rename';
  const shown = web.shown?.id ?? shownPlain ?? STAGE_TAB;
  const asksUnseen = isAsking && (shown !== STAGE_TAB || side?.hasKeyboard === false);
  const isStopping = state.stopping.has(task.id);
  const desk = workDesk;
  const isStageOpposite = side?.tabOpposite === null;
  const terminals = plainTerminalsOf(task).filter(({ id }) => id !== side?.tabOpposite);
  const choose = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const end = async () => {
    const stopped = task.phase.is === 'making' ? null : await desk.stoppedByEnding(task);
    if (stopped === null) return desk.endTask(task.id);
    setStopsWhat(stopped);
    setStep('end');
  };
  const openTab = async (program?: Startable) => {
    const terminal = await desk.openTerminal(task.id);
    if (terminal === null || !program) return;
    startedPrograms.start(terminal, program);
    if (!(await desk.terminal(terminal).run(program.line))) startedPrograms.forget(terminal);
  };
  return (
    <div ref={box} className="flex min-w-0">
      <WorkTabs
        label={name}
        idPrefix={idPrefix}
        shown={shown}
        hasKeyboard={side?.hasKeyboard}
        tabs={[
          ...(isRenaming || isStageOpposite ? [] : [{
            key: STAGE_TAB,
            name,
            icon: asksUnseen ? <StateGlyph glyph="waits" /> : task.isWithoutAgent ? <SquareTerminal size={ICON_SIZE.md} /> : <AgentMark tool="claudeCode" />,
            ariaLabel: asksUnseen ? `${name}, ${t('tabs.asks')}` : undefined,
            title: asksUnseen ? `${name} · ${t('tabs.asks')}` : undefined,
            testId: 'work-name',
            buttonRef: nameRef,
            isClosable: false,
            menu: { isOpen: open, id: `${idPrefix}-menu`, onToggle: () => setOpen(!open) },
          }]),
          ...terminals.map((terminal) => {
            const { id, kind, isRunning } = terminal;
            const number = desk.numberOf(id);
            // Claude Code left it, whatever the shell in it does now: beside the agent that runs only their numbers would differ.
            const isLeft = kind === 'claude' && !runsAgent(terminal);
            const isOver = isLeft || (!isRunning && id !== shownPlain && !state.seenEnds.has(id));
            return {
              ...tabOf(id, number),
              ...(kind === 'claude' ? { name: number === 1 ? tool('claudeCode') : `${tool('claudeCode')} ${number}`, icon: <AgentMark tool="claudeCode" /> } : null),
              testId: 'work-tab',
              said: isOver ? t('programFinished') : undefined,
              isClosable: true,
            };
          }),
          ...web.row,
        ]}
        onChoose={(key) => (web.has(key) ? web.show(key) : desk.showTerminal(task.id, key === STAGE_TAB ? null : key))}
        onFocus={onFocus}
        runsNothing={async (id) => web.has(id) || desk.runsNothing([id])}
        onClose={async (id) => {
          if (web.has(id)) return web.close(id);
          startedPrograms.forget(id);
          await desk.closeTerminal(id);
        }}
        add={task.phase.is === 'ready' && lostPlaceOf(task) === null ? { branch: task.branch, name, place: task.id, agents, isProjectFolder: false, onOpen: (program) => void openTab(program), onBrowse: web.add } : null}
        hanging={
          <>
            {rename.refused ? <p role="alert" data-testid="work-name-refused" className={cn(HANGING_CLASS, 'left-0 top-full mt-2.5 px-3 py-2 text-body leading-body text-[color:var(--color-text-primary)]')}>{rename.refused}</p> : null}
            <Menu id={`${idPrefix}-menu`} isOpen={open} name={name}>
              <Branch branch={task.branch} />
              {task.phase.is === 'ready' && !isRenaming ? <Item testId="work-rename-press" onChoose={choose(() => setStep('rename'))}>{t('rename')}</Item> : null}
              <div role="separator" className="mx-0 my-1.25 h-px bg-[color:var(--color-divider)]" />
              {isStopping ? (
                <p role="status" data-testid="work-stopping" className="flex min-h-7.5 items-center px-2.25 text-body leading-body text-[color:var(--color-text-secondary)]">{t('stopping')}</p>
              ) : isOpen(task) ? (
                <Item testId="work-end" onChoose={choose(() => void end())}>{ofCard('end', { what: task.terminals.some(runsAgent) || task.phase.is === 'making' ? 'agent' : 'terminal' })}</Item>
              ) : isTakenOffBelow ? null : (
                <Item testId="work-take-off" onChoose={choose(() => void desk.takeOff(task.id))}>{t('takeOff')}</Item>
              )}
              {isRemovable(task) && !isStopping ? <Item testId="work-remove-press" onChoose={choose(() => setStep('remove'))}>{ofRemoval('press')}</Item> : null}
            </Menu>
            {step === 'end' ? (
              <HeadQuestion testId="work-end-ask" className="left-0 top-full mt-2.5" yes={t('endNow')} onYes={() => { setStep(null); void desk.endTask(task.id); }} onAway={() => setStep(null)} onStay={() => { setStep(null); onFocus(); }}>{t('endAsk', { what: stopsWhat })}</HeadQuestion>
            ) : null}
            {step === 'remove' ? <RemoveQuestion task={task} className={cn(HANGING_CLASS, 'left-0 top-full mt-2.5 p-0')} onAway={() => setStep(null)} onStay={() => { setStep(null); onFocus(); }} /> : null}
          </>
        }
      >
        {isRenaming ? (
          <div className="mr-0.5 flex min-w-0 items-center gap-1">
            <InlineEditable
              value={name}
              editable
              allowEmpty
              startsOpen
              ariaLabel={t('rename')}
              dataTestId="work-rename"
              onSave={rename.onSave}
              onClosed={() => {
                setStep(null);
                rename.onClosed();
                // A press elsewhere closed it too, and has its own focus.
                if (document.activeElement === document.body) onFocus();
              }}
              className={cn(NAME_CLASS, 'w-72')}
            />
            {/* End stays one press away; the press leaves the focus in the field until the menu takes it. */}
            <IconButton label={name} data-testid="work-name-menu" aria-haspopup="menu" aria-expanded={open} onMouseDown={(event) => event.preventDefault()} onClick={() => setOpen(!open)}>
              <ChevronDown aria-hidden size={ICON_SIZE.sm} />
            </IconButton>
          </div>
        ) : null}
      </WorkTabs>
    </div>
  );
}

function Menu({ id, isOpen: isShown, name, children }: { id: string; isOpen: boolean; name: string; children: ReactNode }) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  // It mounts a frame after the press; from then on the arrow keys walk it.
  useEffect(() => box?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }), [box]);
  const walk = (event: KeyboardEvent) => {
    const item = menuItemForKey(box, event.key);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    item.focus();
  };
  return (
    <Surface ref={setBox} open={isShown} origin="top left" id={id} role="menu" aria-label={name} data-testid="work-menu" {...transientSurface('anchored')} className={cn(HANGING_CLASS, 'left-0 top-full mt-2.5 p-1.25')}>
      <div onKeyDown={walk}>{children}</div>
    </Surface>
  );
}

function Item({ testId, onChoose, children }: { testId: string; onChoose: () => void; children: ReactNode }) {
  return <button type="button" role="menuitem" tabIndex={-1} data-testid={testId} onClick={onChoose} className={ITEM_CLASS}>{children}</button>;
}

function Branch({ branch }: { branch: string }) {
  const t = useTranslations('workStatus.startWork');
  const { state, copy } = useCopyFeedback();
  const press = useCallback(() => void copy(branch), [copy, branch]);
  return (
    <button type="button" role="menuitem" tabIndex={-1} data-testid="work-copy-branch" onClick={press} className={cn(ITEM_CLASS, 'gap-3')}>
      <span className="min-w-0 flex-1 py-1.5 font-terminal text-code leading-code wrap-anywhere">{branch}</span>
      <span className="flex-none text-[color:var(--color-text-tertiary)]">{t(state === 'copied' ? 'copied' : 'copy')}</span>
    </button>
  );
}
