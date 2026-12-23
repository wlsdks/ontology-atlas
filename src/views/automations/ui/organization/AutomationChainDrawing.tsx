import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { BookOpen, FilePlus2, MessageCircleQuestion, Play, Repeat, Send, Sparkles, Split, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { Automation, LayoutOrder, StepKind } from '@/shared/lib/automations/automation-listing';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { blockDetail, type ChainWords } from '../../model/organization/block-words';
import {
  blockWidthToFit, exitHeightRatio, layoutChain, metricsAtTextScale, NARROWEST_WORDED_BLOCK_WIDTH, SHAPES_CHAIN, WORDED_CHAIN,
  type PlacedBlock,
} from '../../model/organization/chain-layout';
import styles from './organization-automations.module.css';

export const KIND_ICONS: Record<StepKind, LucideIcon> = {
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

/** The root font size every rem in a block is a multiple of, at the default text size. */
const DEFAULT_ROOT_FONT_PX = 16;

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
  const frameRef = useRef<HTMLDivElement>(null);
  const frame = useFrameMeasure(frameRef);
  const geometry = useMemo(() => {
    const metrics = metricsAtTextScale(size === 'large' ? WORDED_CHAIN : SHAPES_CHAIN, frame.textScale);
    const drawn = layoutChain(automation, layout, metrics);
    if (size !== 'large' || frame.width === 0 || drawn.width <= frame.width) return drawn;
    const narrowest = NARROWEST_WORDED_BLOCK_WIDTH * frame.textScale;
    const blockWidth = blockWidthToFit(drawn.width, drawn.columns, metrics.blockWidth, frame.width, narrowest);
    return layoutChain(automation, layout, { ...metrics, blockWidth });
  }, [automation, layout, size, frame.width, frame.textScale]);
  const arrowId = useId();
  const stroke = size === 'large' ? 1.5 : 1;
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

interface FrameMeasure {
  /** The frame's inner width in px; 0 before it is measured. */
  width: number;
  /** The root font size over its default: the text size the person chose. */
  textScale: number;
}

/** The width a chain has to fit and the text size its blocks hold, measured again when the frame resizes. */
function useFrameMeasure(frameRef: RefObject<HTMLDivElement | null>): FrameMeasure {
  const [measure, setMeasure] = useState<FrameMeasure>({ width: 0, textScale: 1 });
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    const read = () => {
      const width = frame.clientWidth;
      const textScale = (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || DEFAULT_ROOT_FONT_PX) / DEFAULT_ROOT_FONT_PX;
      setMeasure((last) => (last.width === width && last.textScale === textScale ? last : { width, textScale }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(frame);
    observer.observe(document.documentElement);
    return () => observer.disconnect();
  }, [frameRef]);
  return measure;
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
      <span className="line-clamp-3 break-words text-label leading-label text-[color:var(--color-text-primary)]">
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
