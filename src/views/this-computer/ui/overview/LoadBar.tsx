import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { MOTION } from '@/shared/motion';
import { gigabytes, sessionColour, SessionTile, type MonitorSession } from '@/widgets/work-monitor';

import { placesUnder, roomFor, splitOf, type Measure, type SplitPart } from '../../model/split';
import { programKey } from '../../model/glance';
import { useBox } from '../chart/Drawing';
import { useProgramName } from './program-name';

const SEAM = 2;
const START = 12;
const GAP = 8;
const TILE = 18;
/** Two digits and one decimal, so a figure that gains a digit moves no name. */
const FIGURE = 34;
/** A program of this width stands out by its own name. */
const STANDS_OUT = 92;
const TILE_FITS = TILE + 4;

interface Held {
  rooms: Readonly<Record<string, number>>;
  standing: readonly string[];
}
const NOTHING_HELD: Held = { rooms: {}, standing: [] };
const isSame = (a: Held, b: Held) =>
  a.standing.join('\0') === b.standing.join('\0') && Object.keys(a.rooms).length === Object.keys(b.rooms).length && Object.entries(b.rooms).every(([key, room]) => a.rooms[key] === room);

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

/** What of the cores or of the memory is used, and by whom: every part slides to its new width as a reading comes. */
export function LoadBar({ measure, sample, sessions, dim }: { measure: Measure; sample: LoadRead | null; sessions: readonly MonitorSession[]; dim: boolean }) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer.bar');
  const nameOf = useProgramName();
  const isStill = useReducedMotion();
  const ground = useRef<HTMLDivElement>(null);
  const width = useBox(ground)?.width ?? 0;
  const [held, setHeld] = useState(NOTHING_HELD);

  const mac = sample?.mac ?? null;
  const total = mac === null ? 1 : measure === 'cores' ? mac.coreCount : gigabytes(mac.memoryTotalBytes);
  const toPx = (amount: number) => (amount / total) * width;
  const split = sample && splitOf(sample, sessions, measure, (key, amount) => roomFor(toPx(amount), [STANDS_OUT], held.standing.includes(key) ? 1 : 0) === 1);

  const kindOf = ({ agent }: MonitorSession) => {
    const weightOf = (group: { cpuCores: number | null; memoryBytes: number }) => (measure === 'cores' ? (group.cpuCores ?? 0) : group.memoryBytes);
    const largest = (agent.pid === null ? [] : [...(sample?.sessions[agent.pid]?.groups ?? [])]).sort((a, b) => weightOf(b) - weightOf(a))[0];
    return largest === undefined ? '' : largest.tool === 'agent' ? t(`tool.${agent.tool}`) : t(`load.tool.${largest.tool}`);
  };
  const wordsOf = ({ what }: SplitPart) => (what.is === 'session' ? kindOf(what.session) : what.is === 'program' ? nameOf(what.program) : own(what.is));
  const parts = (split?.parts ?? []).map((part) => ({ ...part, words: wordsOf(part) }));
  const [widths, ruler] = useWidths([...new Set(parts.map(({ words }) => words))]);
  // A new name is measured before the next paint; the parts stay meanwhile, or none of them would slide.
  const isDrawn = width > 0 && widths !== null;
  const isMeasured = isDrawn && parts.every(({ words }) => widths.has(words));

  const placed = parts.map((part) => {
    const wide = toPx(part.amount);
    const word = widths?.get(part.words) ?? 0;
    const limits = part.what.is === 'session'
      ? [TILE_FITS, START + TILE + GAP + FIGURE, START + TILE + GAP + FIGURE + GAP + word + GAP]
      : [START + FIGURE, START + word + GAP + FIGURE];
    return { ...part, word, room: roomFor(wide - SEAM, limits, isMeasured ? held.rooms[part.key] : undefined) };
  });
  if (isMeasured) {
    const next: Held = {
      rooms: Object.fromEntries(placed.map(({ key, room }) => [key, room])),
      standing: placed.flatMap(({ what }) => (what.is === 'program' ? [programKey(what.program)] : [])),
    };
    if (!isSame(held, next)) setHeld(next);
  }

  // What has no room in its part stands under it; a part whose figure reads 0.0 says nothing.
  const under = placed.filter(({ what, room, amount }) => amount >= 0.05 && room < (what.is === 'session' ? 1 : 2));
  const starts = placesUnder(under.map(({ what, from, word, room }) => ({ from: toPx(from), width: what.is === 'session' ? TILE : word + (room === 0 ? GAP + FIGURE : 0) })), START);
  const shiftOf = new Map(under.map(({ key, from }, index) => [key, starts[index]! - toPx(from)]));

  const name = t(measure === 'cores' ? 'resources.cpu' : 'resources.memory');
  const unit = t(measure === 'cores' ? 'resources.cores' : 'resources.gb');
  const slide = isStill ? { duration: 0 } : MOTION.slow;
  return (
    <section data-testid={`computer-bar-${measure}`} aria-label={name} className={cn('relative whitespace-nowrap text-body leading-body tabular-nums text-[color:var(--color-text-primary)]', dim && 'opacity-55')}>
      <div className="flex h-7 items-baseline gap-3">
        <h2 className="text-body-lg font-[var(--font-weight-emphasis)]">{name}</h2>
        {split === null ? <span className="text-[color:var(--color-text-tertiary)]">{t('computer.verdict.first')}</span> : (
          <span>
            <b data-testid="computer-bar-used" className="text-question leading-question font-[var(--font-weight-emphasis)]">{split.used.toFixed(1)}</b>
            <span className="text-[color:var(--color-text-tertiary)]"> / {Math.round(split.total)} {unit}</span>
          </span>
        )}
      </div>
      {ruler}
      {/* The line under the bar is always kept, so a name that moves there moves nothing else. */}
      <div ref={ground} className="mb-9 mt-1.5 flex h-12 rounded-chip bg-[color:var(--color-overlay-2)]">
        {isDrawn ? (
          <AnimatePresence initial={false}>
            {placed.map(({ key, what, amount, words, room }) => {
              const session = what.is === 'session' ? what.session : null;
              const figure = amount.toFixed(1);
              const label = session ? session.name : words;
              return (
                <motion.div key={key} data-testid="computer-part" data-part={key} title={`${label} ${figure} ${unit}`} className="relative h-full flex-none"
                  initial={{ width: '0%' }} animate={{ width: `${(amount / total) * 100}%` }} exit={{ width: '0%' }} transition={slide}>
                  <div
                    className={cn('absolute inset-y-0 left-0 right-0.5 flex items-center gap-2 overflow-hidden rounded-chip', session ? (room === 1 ? 'justify-center' : 'pl-3') : 'bg-[color:var(--work-part-unheld)] pl-3')}
                    style={session ? { background: `color-mix(in srgb, ${sessionColour(session.hue)} var(--work-part-tint), var(--color-canvas))`, boxShadow: `inset 0 -3px 0 ${sessionColour(session.hue)}` } : undefined}
                  >
                    {session && room > 0 ? <SessionTile number={session.number} hue={session.hue} /> : null}
                    {!session && room > 1 ? <span>{words}</span> : null}
                    {room > (session ? 1 : 0) ? <b className="text-body-lg font-[var(--font-weight-strong)]">{figure}</b> : null}
                    {session && room > 2 ? <span>{words}</span> : null}
                  </div>
                  {shiftOf.has(key) ? (
                    <span data-testid="computer-part-under" className="absolute left-0 top-full flex h-5.5 items-center gap-2 pt-1" style={{ transform: `translateX(${shiftOf.get(key)}px)` }}>
                      {session ? <SessionTile number={session.number} hue={session.hue} /> : <span>{words}</span>}
                      {!session && room === 0 ? <b className="font-[var(--font-weight-strong)]">{figure}</b> : null}
                    </span>
                  ) : null}
                </motion.div>
              );
            })}
          </AnimatePresence>
        ) : null}
        {split && isDrawn ? (
          <span data-testid="computer-bar-left" className="flex min-w-0 items-center gap-2 overflow-hidden pl-3.5">
            <span className="text-[color:var(--color-text-secondary)]">{own('left')}</span>
            <b className="text-body-lg font-[var(--font-weight-emphasis)]">{split.left.toFixed(1)}</b>
          </span>
        ) : null}
      </div>
    </section>
  );
}
