import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeftRight, ArrowUpDown, Plus, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { Surface } from '@/shared/ui';
import { menuRow, menuRowNote, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import type { PairForm } from '../panels/panels';
import { FOCUS_CLASS } from '../work-classes';
import { crossKeyWords, splitKeyWords } from './side-keys';

/** One that may stand at the right, or below. */
export interface SplitChoice {
  key: string;
  name: string;
  icon: ReactNode;
  /** What it does now, or since when it waits. */
  note: ReactNode;
  onChoose: () => void;
}

export interface SplitMenuProps {
  formOfTwo: PairForm;
  areTwo: boolean;
  /** How often the key asked for it. */
  asks: number;
  tasks: readonly SplitChoice[];
  terminals: readonly SplitChoice[];
  onNew: () => void;
  onSwap: () => void;
  /** Escape gives the keyboard back to the terminal it was in. */
  onLeave: () => void;
}

/** The window with a line through it: upright for two side by side, level for one over the other. */
function SplitGlyph({ form }: { form: PairForm }) {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 18 18" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.2" y="3.2" width="13.6" height="11.6" rx="2.4" stroke="currentColor" strokeWidth="1.4" />
      <path d={form === 'beside' ? 'M9 3.4v11.2' : 'M2.4 9h13.2'} stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

/** Puts a second terminal at the right, or below where the window is narrow, and changes which one stands there. What stands in the middle already is not offered. */
export function SplitMenu({ formOfTwo, areTwo, asks, tasks, terminals, onNew, onSwap, onLeave }: SplitMenuProps) {
  const t = useTranslations('workStatus.startWork.sides');
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const isBeside = formOfTwo === 'beside';
  const word = t(isBeside ? 'besideEachOther' : 'overEachOther');
  const toggle = useEffectEvent(() => setOpen((before) => !before));
  const asked = useRef(asks);
  useEffect(() => {
    if (asked.current === asks) return;
    asked.current = asks;
    toggle();
  }, [asks]);
  // It mounts a frame after the press.
  useEffect(() => menu?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }), [menu]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return onLeave();
    }
    const item = menuItemForKey(menu, event.key);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    item.focus();
  };
  const choose = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const row = ({ key, name, icon, note, onChoose }: SplitChoice) => (
    <button key={key} type="button" role="menuitem" tabIndex={-1} data-testid="work-split-choice" data-choice={key} title={name} onClick={choose(onChoose)} className={menuRow('app')}>
      <span aria-hidden className="grid size-4 flex-none place-items-center text-[color:var(--color-text-tertiary)]">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {note === null ? null : <span className={cn('max-w-28 flex-none truncate tabular-nums', menuRowNote('app'))}>{note}</span>}
    </button>
  );
  const Swap = isBeside ? ArrowLeftRight : ArrowUpDown;
  return (
    <div ref={ref} className="relative flex-none">
      <button
        type="button"
        data-testid="work-split"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={word}
        title={[`${word} ${splitKeyWords()}`, ...(areTwo ? [`${t('goOver')} ${crossKeyWords(formOfTwo)}`] : []), ...(isBeside ? [] : [t('whyOver')])].join('\n')}
        // A press by pointer leaves the typing where it is, in a terminal most of the time.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen(!open)}
        className={cn('grid size-7 place-items-center rounded-chip transition-colors hover:bg-[color:var(--color-overlay-2)]', open && 'bg-[color:var(--color-overlay-3)]', open || areTwo ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]', FOCUS_CLASS)}
      >
        <SplitGlyph form={formOfTwo} />
      </button>
      <Surface ref={setMenu} open={open} origin="top right" role="menu" aria-label={word} data-testid="work-split-menu" {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'absolute top-[calc(100%+10px)] right-0 z-10 flex max-h-[70vh] w-76 flex-col overflow-y-auto')}>
        <div onKeyDown={onKeyDown}>
          <p className="flex min-h-7 items-center justify-between px-2.5 text-label leading-label text-[color:var(--color-text-secondary)]">
            <span>{t(areTwo ? (isBeside ? 'atTheRight' : 'below') : 'asSecond')}</span>
            <span className="text-[color:var(--color-text-tertiary)]">{splitKeyWords()}</span>
          </p>
          {tasks.map(row)}
          {tasks.length > 0 ? <div role="separator" className={menuRule('app')} /> : null}
          {terminals.map((one) => row({ ...one, icon: one.icon ?? <SquareTerminal size={14} /> }))}
          {row({ key: 'new', name: t('newTerminal'), icon: <Plus size={14} />, note: null, onChoose: onNew })}
          {areTwo ? <div role="separator" className={menuRule('app')} /> : null}
          {areTwo ? row({ key: 'swap', name: t(isBeside ? 'swapSides' : 'swapRows'), icon: <Swap size={14} />, note: null, onChoose: onSwap }) : null}
        </div>
      </Surface>
    </div>
  );
}
