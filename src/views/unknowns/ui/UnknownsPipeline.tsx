import { useLayoutEffect, useRef, useState, type CSSProperties, type ComponentProps, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

import type { TurnDifference } from '../model/turn-difference';
import type { UnknownFigure } from '../model/unknown-figures';
import { OutcomeBin } from './OutcomeBin';
import { pipelineGeometry, type BinKey, type PipelineBox, type PipelineGeometry } from './pipeline-geometry';
import { SettleNode, type SettleNodeState } from './SettleNode';
import { UnknownsField } from './UnknownsField';
import styles from './unknowns-pipeline.module.css';

/** In-flight dots on the funnel at most; the ring counts the rest. */
const FLIGHT_DOTS = 6;

function boxIn(element: Element, origin: DOMRect): PipelineBox {
  const rect = element.getBoundingClientRect();
  return { left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top };
}

/**
 * The lifecycle drawn once: the field of Not read yet lines funnels into the agent, which splits
 * into the three outcome bins. The flows are measured off the boxes after layout and drawn behind
 * them; in the narrow layout the bins stand under the field and no outlet is drawn.
 */
export function UnknownsPipeline({
  field,
  agentLabel,
  settle,
  figure,
  onPickFigure,
  counts,
  freshCounts,
  copy,
}: {
  field: Omit<ComponentProps<typeof UnknownsField>, 'domainsRef' | 'listed' | 'onPickFigure' | 'count'>;
  agentLabel: string;
  settle: SettleNodeState;
  figure: UnknownFigure | null;
  onPickFigure: (figure: UnknownFigure) => void;
  counts: Record<UnknownFigure, number>;
  /** Lines the last turn wrote into each bin, ringed there. */
  freshCounts: { forYou: number; needsRun: number };
  /** The For you bin's action and what the last answer turn left. */
  copy: { count: number; onPress: () => void; outcome: string | null; label: string };
}) {
  const t = useTranslations('unknowns');
  const pipeRef = useRef<HTMLDivElement>(null);
  const domainsRef = useRef<HTMLDivElement>(null);
  const nodeRef = useRef<HTMLDivElement>(null);
  const forYouRef = useRef<HTMLDivElement>(null);
  const needsRunRef = useRef<HTMLDivElement>(null);
  const settledRef = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState<PipelineGeometry | null>(null);
  const lastTurn: TurnDifference | null = settle.progress ? null : settle.lastTurn;
  const batchSize = lastTurn ? 0 : settle.progress ? settle.progress.total - settle.progress.done : settle.batch.length;

  useLayoutEffect(() => {
    const pipe = pipeRef.current;
    if (!pipe) return;
    const measure = () => {
      const node = nodeRef.current;
      const domains = domainsRef.current;
      if (!node || !domains) return;
      const origin = pipe.getBoundingClientRect();
      const nodeBox = boxIn(node, origin);
      const bins: Array<{ key: BinKey; box: PipelineBox }> = [];
      for (const [key, ref] of [['forYou', forYouRef], ['needsRun', needsRunRef], ['settled', settledRef]] as const) {
        if (ref.current) bins.push({ key, box: boxIn(ref.current, origin) });
      }
      // Narrow: the bins stand under the node, where an outlet would cross the field.
      const beside = bins.every(({ box }) => box.left >= nodeBox.right);
      setGeometry(pipelineGeometry({
        field: boxIn(domains, origin),
        node: nodeBox,
        bins: beside ? bins : [],
        batchSize,
        lastTurn: lastTurn ? { forYou: lastTurn.asked, needsRun: lastTurn.run, settled: lastTurn.gone, same: lastTurn.same } : null,
      }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pipe);
    for (const ref of [nodeRef, domainsRef, forYouRef, needsRunRef, settledRef]) {
      if (ref.current) observer.observe(ref.current);
    }
    return () => observer.disconnect();
  }, [batchSize, lastTurn]);

  const flying = settle.progress ? Math.min(FLIGHT_DOTS, settle.progress.total - settle.progress.done) : 0;
  let copyAction: ReactNode = null;
  if (copy.count > 0 || copy.outcome) {
    copyAction = (
      <div className="mt-2 flex min-w-0 flex-col items-start gap-1.5">
        {copy.count > 0 ? (
          <Button
            variant="outline"
            size="sm"
            data-testid="unknowns-copy-questions"
            onClick={copy.onPress}
            className="atlas-touch-floor h-auto min-h-7 max-w-full px-2.5 py-1 whitespace-normal text-balance"
          >
            <span>{copy.label}</span>
          </Button>
        ) : null}
        {copy.outcome ? (
          <p data-testid="unknowns-answer-outcome" role="status" className="text-label leading-label text-[color:var(--color-text-secondary)]">{copy.outcome}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div ref={pipeRef} data-testid="unknowns-band" data-running={settle.progress ? true : undefined} className={styles.pipe}>
      {geometry ? (
        <svg aria-hidden className={styles.flows} width="100%" height="100%">
          {geometry.funnel ? (
            <>
              <path data-testid="unknowns-funnel" d={geometry.funnel.d} fill="var(--color-indigo-accent-a12)" />
              <path d={geometry.funnel.mouth} stroke="var(--color-indigo-accent-a32)" strokeWidth={1} fill="none" />
            </>
          ) : null}
          {geometry.outlets.map((outlet) => (
            <path
              key={outlet.key}
              data-testid="unknowns-outlet"
              data-bin={outlet.key}
              d={outlet.d}
              fill="none"
              stroke={outlet.dashed ? 'var(--color-border-strong)' : 'var(--color-indigo-accent)'}
              strokeOpacity={outlet.dashed ? 1 : 0.55}
              strokeDasharray={outlet.dashed ? '3 4' : undefined}
              className={styles.outlet}
              style={{ strokeWidth: outlet.widthPx }}
            />
          ))}
          {geometry.returnPath ? (
            <path d={geometry.returnPath} fill="none" stroke="var(--color-text-quaternary)" strokeWidth={1} strokeDasharray="2 3" />
          ) : null}
        </svg>
      ) : null}
      {geometry?.flight
        ? Array.from({ length: flying }, (_, order) => (
            <span
              key={order}
              aria-hidden
              className={`${styles.flightDot} pointer-events-none absolute top-0 left-0 size-1.5 rounded-full bg-[color:var(--color-indigo-accent)]`}
              style={{
                offsetPath: `path('${geometry.flight}')`,
                offsetDistance: `${15 + order * 14}%`,
                opacity: 0.4 + (order / FLIGHT_DOTS) * 0.6,
                '--dot-order': order,
              } as CSSProperties}
            />
          ))
        : null}
      <UnknownsField
        {...field}
        count={counts.unread}
        listed={figure === 'unread'}
        onPickFigure={onPickFigure}
        domainsRef={domainsRef}
      />
      <SettleNode agentLabel={agentLabel} state={settle} nodeRef={nodeRef} />
      <div className={styles.bins}>
        <OutcomeBin
          figure="forYou"
          shape="diamond"
          label={t('figureForYou')}
          count={counts.forYou}
          marks={counts.forYou}
          freshMarks={freshCounts.forYou}
          selected={figure === 'forYou'}
          onSelect={() => onPickFigure('forYou')}
          zero={counts.forYou === 0}
          binRef={forYouRef}
        >
          {copyAction}
        </OutcomeBin>
        <OutcomeBin
          figure="needsRun"
          shape="half"
          label={t('figureNeedsRun')}
          count={counts.needsRun}
          marks={counts.needsRun}
          freshMarks={freshCounts.needsRun}
          selected={figure === 'needsRun'}
          onSelect={() => onPickFigure('needsRun')}
          zero={counts.needsRun === 0}
          binRef={needsRunRef}
        />
        <OutcomeBin
          figure="settled"
          shape="check"
          label={t('binSettled')}
          count={lastTurn ? lastTurn.gone : '–'}
          marks={lastTurn ? lastTurn.gone : 0}
          freshMarks={0}
          selected={false}
          onSelect={null}
          zero={false}
          empty={lastTurn ? undefined : t('binNone')}
          binRef={settledRef}
        />
      </div>
    </div>
  );
}
