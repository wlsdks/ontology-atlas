import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { Area } from '@/shared/ui/surfaces/area';

import type { Side, Slot } from '../../../model/work/side-by-side';
import type { PairForm } from '../panels/panels';
import { useSidesMotion } from './use-sides-motion';

const SLOTS = [0, 1] as const;

export interface SidesProps {
  /** What each place draws; `null` for one that is empty. */
  contents: readonly [ReactNode, ReactNode];
  /** What tells one content from the next: another one fades in while two stand. */
  keys: readonly [string | null, string | null];
  sideOf: (slot: Slot) => Side;
  /** How the two stand; `null` while one fills the middle. */
  form: PairForm | null;
  /** The lower one's tabs, between the two. */
  between: ReactNode;
  left: 'pane' | 'sheet';
  right: 'pane' | 'sheet';
  /** The keyboard came to a side, by the person's own press or key. */
  onEnter: (slot: Slot) => void;
}

/**
 * The middle of Work with one terminal or two. Each place keeps its element whatever side it stands on, so a swap,
 * a step across or a narrower window moves no terminal out of the page.
 */
export function Sides({ contents, keys, sideOf, form, between, left, right, onEnter }: SidesProps) {
  const box = useRef<HTMLDivElement>(null);
  useSidesMotion(box, { form, first: sideOf(0) === 'first' ? 0 : 1, keys });
  return (
    <div ref={box} data-testid="work-sides" data-form={form ?? 'one'} className={cn('relative isolate flex min-h-0 min-w-0 flex-1', form === 'stacked' && 'flex-col')}>
      {SLOTS.map((slot) => {
        const isFirst = form === null || sideOf(slot) === 'first';
        const isSplit = form === 'beside';
        return (
          <SidePane
            key={slot}
            slot={slot}
            isFirst={isFirst}
            left={isSplit && !isFirst ? 'pane' : left}
            right={isSplit && isFirst ? 'sheet' : right}
            className={cn(form === 'stacked' && (isFirst ? 'mb-0' : 'mt-0'))}
            onFocus={() => onEnter(slot)}
          >
            {contents[slot]}
          </SidePane>
        );
      })}
      {form === 'stacked' ? <div className="relative z-10 order-1 flex h-11 flex-none items-center pl-2 pr-(--area-gap)">{between}</div> : null}
    </div>
  );
}

function SidePane({ slot, isFirst, left, right, className, onFocus, children }: { slot: Slot; isFirst: boolean; left: 'pane' | 'sheet'; right: 'pane' | 'sheet'; className: string; onFocus: (event: FocusEvent) => void; children: ReactNode }) {
  const isThere = children !== null;
  const { mounted, exiting } = usePanelPresence(isThere);
  const [held, setHeld] = useState(children);
  if (isThere && held !== children) setHeld(children);
  if (!mounted && held !== null) setHeld(null);
  const pane = useRef<HTMLDivElement>(null);
  const stood = useRef<{ left: number; top: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const element = pane.current;
    if (!element || exiting) return undefined;
    const measure = () => void (stood.current = { left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    measure();
    return () => observer?.disconnect();
  }, [exiting, mounted, isFirst]);
  // It fades where it stood, and its terminal is drawn at no other size for it.
  useLayoutEffect(() => {
    const [element, at] = [pane.current, stood.current];
    if (!exiting || !element || !at) return undefined;
    Object.assign(element.style, { position: 'absolute', margin: '0', left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px` });
    return () => element.removeAttribute('style');
  }, [exiting]);
  if (!mounted) return null;
  return (
    <Area ref={pane} data-work-side={slot} inert={exiting} left={left} right={right} onFocus={onFocus} className={cn('flex-1 basis-0', isFirst ? 'order-0' : 'order-2', exiting ? 'motion-swap-out z-1' : className)}>
      {isThere ? children : held}
    </Area>
  );
}
