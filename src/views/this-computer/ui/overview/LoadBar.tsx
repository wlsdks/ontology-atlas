import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { MOTION } from '@/shared/motion';
import { sessionColour, SessionTile } from '@/widgets/work-monitor';

import { roomFor, type Measure, type Split, type SplitPart } from '../../model/split';
import { useBox } from '../chart/Drawing';

const SEAM = 2;
const START = 10;
const GAP = 8;
const TILE = 18;
/** Two digits and one decimal, so a figure that gains a digit moves no name. */
const FIGURE = 34;
const LEFT_ROOM = 96;

const EMPHASIS = 'font-[var(--font-weight-emphasis)]';

/** How wide each of `words` is drawn, and the element that measures them; `null` before. */
function useWidths(words: readonly string[]): [ReadonlyMap<string, number> | null, ReactNode] {
  const ruler = useRef<HTMLSpanElement>(null);
  const [widths, setWidths] = useState<ReadonlyMap<string, number> | null>(null);
  const key = words.join('\0');
  useLayoutEffect(() => {
    setWidths(new Map([...(ruler.current?.children ?? [])].map((child) => [child.textContent, child.getBoundingClientRect().width])));
  }, [key]);
  return [widths, <span key="ruler" ref={ruler} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 h-0 overflow-hidden whitespace-nowrap">{words.map((word) => <span key={word} className="absolute">{word}</span>)}</span>];
}

/** What of one thing this computer has is in use: its name, the figure, and a bar as wide as all of it. */
export function BarLine({ id, name, used, total, left, leftInk, dim = false, children }: {
  id: Measure | 'disk';
  name: string;
  /** `null`: it is still being read. */
  used: string | null;
  total: string;
  left: string | null;
  leftInk?: string;
  dim?: boolean;
  children?: ReactNode;
}) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer.bar');
  return (
    <section data-testid={`computer-bar-${id}`} aria-label={name} className={cn('flex h-10 items-center gap-4 whitespace-nowrap text-body leading-body tabular-nums', dim && 'opacity-55')}>
      <div className="flex w-47 flex-none items-baseline">
        <h2 className={cn('w-15 flex-none text-body-lg text-[color:var(--color-text-primary)]', EMPHASIS)}>{name}</h2>
        {used === null ? <span className="text-[color:var(--color-text-tertiary)]">{t('computer.verdict.first')}</span> : (
          <>
            <b data-testid="computer-bar-used" className={cn('text-question leading-question text-[color:var(--color-text-primary)]', EMPHASIS)}>{used}</b>
            <span className="ml-2 text-[color:var(--color-text-tertiary)]">/ {total}</span>
          </>
        )}
      </div>
      <div className="relative flex h-10 min-w-0 flex-1 overflow-hidden rounded-chip bg-[color:var(--color-overlay-1)]">
        {children}
        {left === null ? null : (
          <span data-testid="computer-bar-left" className="ml-auto flex items-center gap-2 pl-3 pr-3.5">
            <span className="text-[color:var(--color-text-tertiary)]">{own('left')}</span>
            <b className={cn(EMPHASIS, leftInk ?? 'text-[color:var(--color-text-secondary)]')}>{left}</b>
          </span>
        )}
      </div>
    </section>
  );
}

/** Who holds what of the cores or of the memory, in the order of the rows beneath: every part slides to its new width as a reading comes. */
export function LoadBar({ measure, split, dim, lit }: { measure: Measure; split: Split | null; dim: boolean; /** The part whose row the pointer or the keyboard is on. */ lit: string | null }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const isStill = useReducedMotion();
  const ground = useRef<HTMLDivElement>(null);
  const width = useBox(ground)?.width ?? 0;
  const [rooms, setRooms] = useState<Readonly<Record<string, number>>>({});

  const total = split?.total ?? 1;
  const wordsOf = ({ what: { is } }: SplitPart) => (is === 'session' || is === 'unnamed' ? '' : is === 'programs' ? t('resources.programs') : is === 'quiet' ? own('quietSessions') : is === 'system' ? t('resources.macos') : own('bar.elsewhere'));
  const parts = (split?.parts ?? []).map((part) => ({ ...part, words: wordsOf(part) }));
  const [widths, ruler] = useWidths([...new Set(parts.map(({ words }) => words))]);
  // A new name is measured before the next paint; the parts stay meanwhile, or none of them would slide.
  const isDrawn = width > 0 && widths !== null;
  const isMeasured = isDrawn && parts.every(({ words }) => widths.has(words));
  const placed = parts.map((part) => {
    const word = widths?.get(part.words) ?? 0;
    const limits = part.what.is === 'session' ? [TILE + 4, START + TILE + GAP + FIGURE] : part.what.is === 'unnamed' ? [] : [START + FIGURE, START + word + GAP + FIGURE + GAP];
    return { ...part, room: roomFor((part.amount / total) * width - SEAM, limits, isMeasured ? rooms[part.key] : undefined) };
  });
  if (isMeasured && (Object.keys(rooms).length !== placed.length || placed.some(({ key, room }) => rooms[key] !== room))) setRooms(Object.fromEntries(placed.map(({ key, room }) => [key, room])));

  const unit = t(measure === 'cores' ? 'resources.cores' : 'resources.gb');
  const slide = isStill ? { duration: 0 } : MOTION.slow;
  return (
    <BarLine id={measure} name={t(measure === 'cores' ? 'resources.cpu' : 'resources.memory')} dim={dim}
      used={split?.used.toFixed(1) ?? null} total={`${Math.round(total)} ${unit}`}
      left={split && (split.left / total) * width >= LEFT_ROOM ? split.left.toFixed(1) : null}>
      {ruler}
      <div ref={ground} className="pointer-events-none absolute inset-0" />
      {isDrawn ? (
        <AnimatePresence initial={false}>
          {placed.map(({ key, what, amount, words, room }) => {
            const session = what.is === 'session' ? what.session : null;
            const figure = amount.toFixed(1);
            const isLit = lit === key || (lit === 'system' && what.is === 'unnamed');
            return (
              <motion.div key={key} data-testid="computer-part" data-part={key} data-lit={isLit || undefined} title={`${session?.name ?? (words || t('resources.system'))} ${figure} ${unit}`} className="relative h-full flex-none"
                initial={{ width: '0%' }} animate={{ width: `${(amount / total) * 100}%` }} exit={{ width: '0%' }} transition={slide}>
                <div
                  className={cn('absolute inset-y-0 left-0 right-0.5 flex items-center gap-2 overflow-hidden rounded-chip text-[color:var(--color-text-secondary)]', room < 2 ? 'justify-center' : 'pl-2.5', !session && 'bg-[color:var(--work-part-unheld)]', isLit && 'outline-[1.5px] -outline-offset-[1.5px] outline-[color:var(--color-text-primary)]')}
                  style={session ? { background: `color-mix(in srgb, ${sessionColour(session.hue)} var(--work-part-tint), var(--color-canvas))` } : undefined}
                >
                  {session && room > 0 ? <SessionTile number={session.number} hue={session.hue} /> : null}
                  {!session && room > 1 ? <span>{words}</span> : null}
                  {room > (session ? 1 : 0) ? <b className={cn(EMPHASIS, 'text-[color:var(--color-text-primary)]')}>{figure}</b> : null}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      ) : null}
    </BarLine>
  );
}
