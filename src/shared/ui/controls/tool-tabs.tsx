import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { ChevronDown, X } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

import { MiddleCut } from '../middle-cut-name/middle-cut-name';
import { ICON_SIZE } from '../tokens/icon-size';

/** After a press the caller gives what the tab holds the typing focus; the keys only look through the tabs. */
export type ToolTabBy = 'press' | 'key';

export interface ToolTab {
  key: string;
  name: string;
  /** Drawn at 14. */
  icon: ReactNode;
  /** The whole accessible name, where a mark or `said` adds to the name. */
  ariaLabel?: string;
  /** A quiet word after the name. */
  said?: string;
  title?: string;
  testId?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** By its cross, Delete or Backspace. `label` names the act. */
  close?: { label: string; onClose: (by: ToolTabBy) => void };
  /** A press on the tab while it is shown opens the surface `id`, which the caller renders. In the place of the cross. */
  menu?: { isOpen: boolean; id: string; onToggle: () => void };
}

const GLIDE: KeyframeAnimationOptions = { duration: MOTION.base.duration * 1000, easing: `cubic-bezier(${MOTION.base.ease.join(', ')})` };
/** Of a cut name: a word's tail, or a branch's last word. */
const NAME_END = 9;
const NAME_WHOLE = 24;

/** Each tab that was there glides from where it stood when another opens or closes; a new one fades in. O(tabs) a render. */
function useTabGlide(strip: RefObject<HTMLElement | null>, arrangement: string): void {
  const isReduced = usePrefersReducedMotion();
  const stood = useRef(new Map<string, number>());
  const drawn = useRef(arrangement);
  useLayoutEffect(() => {
    const tabs = [...(strip.current?.querySelectorAll<HTMLElement>('[data-tool-tab]') ?? [])];
    const before = stood.current;
    stood.current = new Map(tabs.map((tab) => [tab.dataset.toolTab!, tab.offsetLeft]));
    if (drawn.current === arrangement) return;
    drawn.current = arrangement;
    if (isReduced) return;
    for (const tab of tabs) {
      const from = before.get(tab.dataset.toolTab!);
      if (typeof tab.animate !== 'function' || from === tab.offsetLeft) continue;
      if (from === undefined) tab.animate([{ opacity: 0 }, { opacity: 1 }], GLIDE);
      else tab.animate([{ translate: `${from - tab.offsetLeft}px 0` }, { translate: '0 0' }], GLIDE);
    }
  });
}

/**
 * What stands open in the title bar, each tab a tool that can be closed: a terminal, an agent. For the views of a page: `TabBar`.
 * The caller renders the shown tab's panel as `${idPrefix}-tabpanel-${key}`, and what opens another one after the strip.
 */
export function ToolTabs({ tabs, shown, onChoose, label, idPrefix, testId, isQuiet = false }: { tabs: readonly ToolTab[]; shown: string; onChoose: (key: string, by: ToolTabBy) => void; label: string; idPrefix: string; testId?: string; /** Another strip on the page has the keyboard: the shown tab stands a step back. */ isQuiet?: boolean }) {
  const strip = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const movesFocus = useRef(false);
  const [hidden, setHidden] = useState({ left: false, right: false });
  const arrangement = tabs.map(({ key }) => key).join(' ');
  useTabGlide(strip, arrangement);

  const measure = useCallback(() => {
    const box = strip.current;
    const last = box?.lastElementChild as HTMLElement | null | undefined;
    if (!box || !last) return;
    // Not `scrollWidth`, which counts a tab where its glide draws it.
    const end = last.offsetLeft + last.offsetWidth;
    const [left, right] = [box.scrollLeft > 1, box.scrollLeft < end - box.clientWidth - 1];
    setHidden((before) => (before.left === left && before.right === right ? before : { left, right }));
  }, []);
  const bringInSight = useCallback(() => {
    const [box, tab] = [strip.current, buttons.current.get(shown)?.parentElement];
    if (!box || !tab) return;
    const fade = Number.parseFloat(getComputedStyle(box).getPropertyValue('--tabbar-edge-fade')) || 0;
    const [from, to] = [tab.offsetLeft - fade, tab.offsetLeft + tab.offsetWidth + fade];
    if (from < box.scrollLeft) box.scrollLeft = from;
    else if (to > box.scrollLeft + box.clientWidth) box.scrollLeft = to - box.clientWidth;
    measure();
  }, [measure, shown]);
  useLayoutEffect(bringInSight, [bringInSight, arrangement]);
  useEffect(() => {
    const box = strip.current!;
    box.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(bringInSight);
    observer?.observe(box);
    return () => {
      box.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [bringInSight, measure]);
  useEffect(() => {
    if (movesFocus.current) buttons.current.get(shown)?.focus();
    movesFocus.current = false;
  }, [shown, arrangement]);

  const onKeyDown = (event: KeyboardEvent, at: number) => {
    const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      movesFocus.current = true;
      onChoose(tabs[to]!.key, 'key');
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && tabs[at]!.close) {
      event.preventDefault();
      movesFocus.current = true;
      tabs[at]!.close!.onClose('key');
    }
  };

  const fade = 'var(--tabbar-edge-fade)';
  const mask = hidden.left || hidden.right ? `linear-gradient(to right, ${hidden.left ? `transparent 0, black ${fade}` : 'black 0'}, ${hidden.right ? `black calc(100% - ${fade}), transparent 100%` : 'black 100%'})` : undefined;
  return (
    <div ref={strip} role="tablist" aria-label={label} data-testid={testId} data-scroll-x="true" className="relative flex min-w-0 gap-0.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none]" style={{ maskImage: mask, WebkitMaskImage: mask }}>
      {tabs.map(({ key, name, icon, ariaLabel, said, title, testId: tabTestId, buttonRef, close, menu }, at) => {
        const isShown = key === shown;
        return (
          <div key={key} role="presentation" data-tool-tab={key} className={cn('group/tab relative flex h-(--control-h-md) max-w-65 flex-none rounded-card transition-colors', isShown ? (isQuiet ? 'bg-[color:var(--color-overlay-2)]' : 'bg-[color:var(--color-overlay-3)] shadow-[inset_0_1px_0_var(--color-overlay-2)]') : 'hover:bg-[color:var(--color-overlay-2)]')}>
            <button
              ref={(element) => {
                if (element) buttons.current.set(key, element);
                else buttons.current.delete(key);
                if (buttonRef) buttonRef.current = element;
              }}
              type="button"
              // eslint-disable-next-line no-restricted-syntax -- ToolTabs is a tab primitive and owns the arrow keys
              role="tab"
              id={`${idPrefix}-tab-${key}`}
              aria-selected={isShown}
              aria-controls={isShown ? `${idPrefix}-tabpanel-${key}${menu?.isOpen ? ` ${menu.id}` : ''}` : undefined}
              aria-label={ariaLabel ?? (said ? `${name}, ${said}` : undefined)}
              aria-haspopup={isShown && menu ? 'menu' : undefined}
              aria-expanded={isShown && menu ? menu.isOpen : undefined}
              aria-keyshortcuts={close ? 'Delete' : undefined}
              title={title ?? name}
              tabIndex={isShown ? 0 : -1}
              data-testid={tabTestId}
              onClick={(event) => {
                if (close && (event.target as Element).closest('[data-tab-close]')) return close.onClose('press');
                // The second half of a double click on a tab that was not shown opens no menu.
                if (isShown && menu && event.detail < 2) menu.onToggle();
                else onChoose(key, 'press');
              }}
              onAuxClick={(event) => {
                if (event.button === 1) close?.onClose('press');
              }}
              onKeyDown={(event) => onKeyDown(event, at)}
              className={cn(
                'flex min-w-0 items-center gap-2 rounded-[inherit] pl-3 text-body leading-body transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
                isShown && !isQuiet ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]',
                !close ? 'pr-3' : isShown ? 'pr-2' : 'pr-7.5',
              )}
            >
              <span aria-hidden className="grid size-3.5 flex-none place-items-center">{icon}</span>
              <span aria-hidden className="flex min-w-0"><MiddleCut name={name} keepEnd={NAME_END} wholeUpTo={NAME_WHOLE} /></span>
              <span className="sr-only">{name}</span>
              {said ? <span aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]">{said}</span> : null}
              {isShown && menu ? <ChevronDown aria-hidden size={ICON_SIZE.sm} className="flex-none text-[color:var(--color-text-tertiary)]" /> : null}
              {close ? (
                // Hidden from the reader: a tab holds no second control there, and Delete does the same.
                <span
                  aria-hidden
                  data-tab-close
                  title={close.label}
                  className={cn('grid size-6 flex-none place-items-center rounded-chip text-[color:var(--color-text-tertiary)] hover:bg-[color:var(--color-overlay-3)] hover:text-[color:var(--color-text-primary)]', isShown ? '-ml-0.5' : 'absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover/tab:opacity-100 group-focus-within/tab:opacity-100')}
                >
                  <X size={13} />
                </span>
              ) : null}
            </button>
          </div>
        );
      })}
    </div>
  );
}
