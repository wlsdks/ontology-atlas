import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import type { StartedTask, StartedWorkRefusal } from '@/shared/lib/started-work/started-work-link';
import { IconButton, InlineEditable, Surface } from '@/shared/ui';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { isOpen } from '../../../model/work/work-desk';
import { FOCUS_CLASS, HANGING_CLASS } from '../work-classes';
import { useRefusalWords } from '../use-refusal-words';
import { HeadQuestion } from './HeadQuestion';

/** The name stands here whichever panel is open, on the line of the agent's letters beside the list. */
export const NAME_CLASS = 'h-7 min-w-24 max-w-80 px-2 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const ITEM_CLASS = `flex min-h-7.5 w-full items-center rounded-chip px-2.25 text-left text-body leading-body text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-overlay-2)] ${FOCUS_CLASS}`;

export interface TaskHeadProps {
  task: StartedTask;
  name: string;
  isStopping: boolean;
  /** The stage under it offers to take the task off, beside the reason. */
  isTakenOffBelow: boolean;
  /** Whether nothing but shells is known to run in it, so that End needs no question. */
  runsNothing: () => Promise<boolean>;
  /** Why the name was not taken; the list says it as it was kept. */
  onRename: (name: string) => Promise<StartedWorkRefusal | null>;
  onEnd: () => void;
  onTakeOff: () => void;
  /** The question was answered with staying, or another name was given or let go. */
  onStay: () => void;
  ref: Ref<HTMLButtonElement>;
}

/** The chosen task's name in the title bar, and under it what is done once a task: its branch, another name, its end. */
export function TaskHead({ task, name, isStopping, isTakenOffBelow, runsNothing, onRename, onEnd, onTakeOff, onStay, ref }: TaskHeadProps) {
  const t = useTranslations('workStatus.startWork');
  const { open, setOpen, ref: box } = useDismissibleMenu({ closeOnFocusAway: true });
  const [step, setStep] = useState<'rename' | 'end' | null>(null);
  const [refusal, setRefusal] = useState<StartedWorkRefusal | null>(null);
  const wordsOf = useRefusalWords();
  const isRenaming = step === 'rename';
  const choose = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const end = async () => {
    if (task.phase.is === 'making' || (await runsNothing())) return onEnd();
    setStep('end');
  };
  return (
    <div ref={box} className="relative flex min-w-24 flex-initial">
      {isRenaming ? (
        <div className="flex min-w-0 items-center gap-1">
          <InlineEditable
            value={name}
            editable
            allowEmpty
            startsOpen
            ariaLabel={t('rename')}
            dataTestId="work-rename"
            onSave={async (typed) => {
              const why = await onRename(typed);
              setRefusal(why);
              if (why) throw new Error(why.is);
            }}
            onClosed={() => {
              setStep(null);
              setRefusal(null);
              // A press elsewhere closed it too, and has its own focus.
              if (document.activeElement === document.body) onStay();
            }}
            className={cn(NAME_CLASS, 'w-72')}
          />
          {/* End stays one press away; the press leaves the focus in the field until the menu takes it. */}
          <IconButton label={name} data-testid="work-name-menu" aria-haspopup="menu" aria-expanded={open} onMouseDown={(event) => event.preventDefault()} onClick={() => setOpen(!open)}>
            <ChevronDown aria-hidden size={ICON_SIZE.sm} />
          </IconButton>
        </div>
      ) : (
        <button
          ref={ref}
          type="button"
          data-testid="work-name"
          aria-haspopup="menu"
          aria-expanded={open}
          title={name}
          onClick={() => setOpen(!open)}
          className={cn(NAME_CLASS, 'flex items-center gap-1.5 rounded-chip transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}
        >
          <span className="truncate">{name}</span>
          <ChevronDown aria-hidden size={ICON_SIZE.sm} className="flex-none text-[color:var(--color-text-tertiary)]" />
        </button>
      )}
      {refusal ? <p role="alert" data-testid="work-name-refused" className={cn(HANGING_CLASS, 'left-0 top-full mt-1 px-3 py-2 text-body leading-body text-[color:var(--color-text-primary)]')}>{refusal.is === 'tooLong' ? t('nameTooLong', { max: refusal.most, count: refusal.count }) : wordsOf(refusal)}</p> : null}
      <Menu isOpen={open} name={name}>
        <Branch branch={task.branch} />
        {task.phase.is === 'ready' && !isRenaming ? <Item testId="work-rename-press" onChoose={choose(() => setStep('rename'))}>{t('rename')}</Item> : null}
        {isStopping ? (
          <p role="status" data-testid="work-stopping" className="flex min-h-7.5 items-center px-2.25 text-body leading-body text-[color:var(--color-text-secondary)]">{t('stopping')}</p>
        ) : isOpen(task) ? (
          <Item testId="work-end" onChoose={choose(() => void end())}>{t('end')}</Item>
        ) : isTakenOffBelow ? null : (
          <Item testId="work-take-off" onChoose={choose(onTakeOff)}>{t('takeOff')}</Item>
        )}
      </Menu>
      {step === 'end' ? (
        <HeadQuestion testId="work-end-ask" className="left-0 top-full mt-1" yes={t('endNow')} onYes={() => { setStep(null); onEnd(); }} onStay={() => { setStep(null); onStay(); }}>{t('endAsk')}</HeadQuestion>
      ) : null}
    </div>
  );
}

function Menu({ isOpen: isShown, name, children }: { isOpen: boolean; name: string; children: ReactNode }) {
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
    <Surface ref={setBox} open={isShown} origin="top left" role="menu" aria-label={name} data-testid="work-menu" {...transientSurface('anchored')} className={cn(HANGING_CLASS, 'left-0 top-full mt-1 p-1.25')}>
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
