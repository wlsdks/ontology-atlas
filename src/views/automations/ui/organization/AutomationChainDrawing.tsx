import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { BookOpen, FilePlus2, MessageCircleQuestion, Play, Repeat, Send, Sparkles, Split, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { Automation, LayoutOrder, StepKind } from '@/shared/lib/automations/automation-listing';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { blockDetail, type ChainWords } from '../../model/organization/block-words';
import { exitHeightRatio, layoutChain, type ChainMetrics, type PlacedBlock } from '../../model/organization/chain-layout';
import styles from './organization-automations.module.css';

const KIND_ICONS: Record<StepKind, LucideIcon> = {
  start: Play,
  read: BookOpen,
  branch: Split,
  forEach: Repeat,
  aiStep: Sparkles,
  make: FilePlus2,
  askMe: MessageCircleQuestion,
  connect: Send,
};

/** The two ways out of a Branch and of a For each, upper first. */
const TWO_EXITS: Partial<Record<StepKind, readonly ['yes' | 'body', 'no' | 'after']>> = {
  branch: ['yes', 'no'],
  forEach: ['body', 'after'],
};

const LARGE: ChainMetrics = { blockWidth: 160, blockHeight: 88, columnGap: 36, rowGap: 20, laneSpacing: 12 };
const SMALL: ChainMetrics = { blockWidth: 26, blockHeight: 20, columnGap: 12, rowGap: 8, laneSpacing: 4 };

/**
 * An automation as its chain of blocks on a grid, left to right in the order Rust laid them out.
 * Large, each block names its kind and what it does, and a Branch or a For each names its two ways
 * beside where each leaves; small, a block is its kind's shape alone. Read only: nothing is pressed.
 */
export function AutomationChainDrawing({ automation, layout, size, label }: {
  automation: Automation;
  layout: LayoutOrder;
  size: 'large' | 'small';
  label: string;
}) {
  const geometry = useMemo(() => layoutChain(automation, layout, size === 'large' ? LARGE : SMALL), [automation, layout, size]);
  const arrowId = useId();
  const stroke = size === 'large' ? 1.5 : 1;
  const frameRef = useRef<HTMLDivElement>(null);
  const hidden = useHiddenSides(frameRef, geometry.width);
  return (
    <div ref={frameRef} className={styles.chainFrame} data-testid="automation-chain-frame" data-hidden={hidden ?? undefined}>
      <div role="img" aria-label={label} data-testid={`automation-chain-${size}`} className={styles.chain} style={{ width: geometry.width, height: geometry.height }}>
        <svg aria-hidden className={styles.wires} width={geometry.width} height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`}>
          {size === 'large' ? (
            <defs>
              <marker id={arrowId} viewBox="0 0 8 8" refX={8} refY={4} markerWidth={8} markerHeight={8} markerUnits="userSpaceOnUse" orient="auto">
                <path d="M0 0.5 L8 4 L0 7.5 Z" fill="var(--color-text-quaternary)" />
              </marker>
            </defs>
          ) : null}
          {geometry.lines.map((line) => (
            <polyline
              key={`${line.from}.${line.exit}>${line.to}`}
              data-testid="automation-chain-line"
              data-exit={line.exit}
              points={line.points.map((point) => `${point.x},${point.y}`).join(' ')}
              fill="none"
              stroke="var(--color-text-quaternary)"
              strokeWidth={stroke}
              strokeLinejoin="round"
              markerEnd={size === 'large' ? `url(#${arrowId})` : undefined}
            />
          ))}
        </svg>
        {geometry.blocks.map((placed) => size === 'large'
          ? <LargeBlock key={placed.id} placed={placed} automation={automation} />
          : <SmallBlock key={placed.id} placed={placed} />)}
      </div>
    </div>
  );
}

type HiddenSides = 'end' | 'start' | 'both' | null;

/** Which sides of a chain wider than its frame are scrolled out of sight, so the frame can fade them. */
function useHiddenSides(frameRef: RefObject<HTMLDivElement | null>, chainWidth: number): HiddenSides {
  const [hidden, setHidden] = useState<HiddenSides>(null);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    const measure = () => {
      const before = frame.scrollLeft > 1;
      const after = frame.scrollLeft + frame.clientWidth < frame.scrollWidth - 1;
      setHidden(before && after ? 'both' : before ? 'start' : after ? 'end' : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    frame.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      frame.removeEventListener('scroll', measure);
    };
  }, [frameRef, chainWidth]);
  return hidden;
}

function LargeBlock({ placed, automation }: { placed: PlacedBlock; automation: Automation }) {
  const t = useTranslations('automations.organization');
  const locale = useLocale();
  const kind = placed.block.step.kind;
  const Icon = KIND_ICONS[kind];
  const exits = TWO_EXITS[kind];
  return (
    <div
      data-testid="automation-chain-block"
      data-kind={kind}
      data-exits={exits ? 'two' : undefined}
      className={styles.block}
      style={{ left: placed.x, top: placed.y, width: placed.width, height: placed.height }}
    >
      <span className={styles.blockHead}>
        <span aria-hidden className={styles.glyph}><Icon size={ICON_SIZE.sm} /></span>
        <span className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{t(`block.${kind}`)}</span>
      </span>
      <span className="line-clamp-2 break-words text-label leading-label text-[color:var(--color-text-primary)]">
        {blockDetail(t as ChainWords, locale, automation, placed.block)}
      </span>
      {exits?.map((exit) => (
        <span key={exit} className={`${styles.exitWord} text-label leading-label`} style={{ top: `${exitHeightRatio(exit) * 100}%` }}>
          {t(`exit.${exit}`)}
        </span>
      ))}
    </div>
  );
}

function SmallBlock({ placed }: { placed: PlacedBlock }) {
  const Icon = KIND_ICONS[placed.block.step.kind];
  return (
    <span aria-hidden className={styles.blockSmall} style={{ left: placed.x, top: placed.y, width: placed.width, height: placed.height }}>
      <Icon size={ICON_SIZE.sm} />
    </span>
  );
}
