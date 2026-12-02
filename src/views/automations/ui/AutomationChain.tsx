import { forwardRef, useId, type CSSProperties, type ReactNode } from "react";
import { Unlink2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { CHAIN_SLOTS, type AutomationChain as Chain, type ChainBlock, type ChainProblem, type ChainSlot } from '../model/automation-chain';
import { AutomationBlockGlyph } from './AutomationBlockGlyph';
import styles from './automation-builder.module.css';

type Joint = 'joined' | 'broken' | 'open';

/** One trip of the run light along both connectors, in `--motion-settle` beats, as the work trail paces it. */
const TRIP_BEATS = 9;
const runLightDelay = (index: number): CSSProperties => ({
  animationDelay: `calc(var(--motion-settle) * ${((index / 2 - 1) * TRIP_BEATS).toFixed(3)})`,
});

function jointAfter(slot: ChainSlot, chain: Chain, problem: ChainProblem | null): Joint {
  const next = slot === 'when' ? 'do' : 'then';
  if (chain[slot] === null || chain[next] === null) return 'open';
  return slot === 'do' && problem?.kind === 'follow' ? 'broken' : 'joined';
}

/**
 * When → Do → Then as three blocks joined by connectors. A Then that cannot follow its Do breaks
 * the connector between them; while a run lasts a light travels the connectors.
 */
export const AutomationChain = forwardRef<HTMLButtonElement, {
  chain: Chain;
  name: string;
  problem: ChainProblem | null;
  selected: ChainSlot | null;
  running: boolean;
  summaries: Record<ChainSlot, string | null>;
  onSelect: (slot: ChainSlot) => void;
}>(function AutomationChain({ chain, name, problem, selected, running, summaries, onSelect }, doRef) {
  const t = useTranslations('automations.builder');
  const joints = { when: jointAfter('when', chain, problem), do: jointAfter('do', chain, problem) };
  return (
    <div role="group" aria-label={t('chainAria', { name })} data-testid="automation-chain" className={styles.chain}>
      {CHAIN_SLOTS.map((slot, index) => (
        <ChainCell key={slot} slot={slot} block={chain[slot]} summary={summaries[slot]} selected={selected === slot}
          broken={slot === 'then' && joints.do === 'broken'}
          joinedIn={slot === 'when' ? null : joints[slot === 'do' ? 'when' : 'do']}
          joinedOut={slot === 'then' ? null : joints[slot]}
          onSelect={() => onSelect(slot)} ref={slot === 'do' ? doRef : undefined}
          connector={slot === 'then' ? null : <Connector joint={joints[slot]} index={index} running={running} drawKey={`${chain[slot]}>${chain[slot === 'when' ? 'do' : 'then']}`} />} />
      ))}
    </div>
  );
});

const ChainCell = forwardRef<HTMLButtonElement, {
  slot: ChainSlot;
  block: ChainBlock | null;
  summary: string | null;
  selected: boolean;
  broken: boolean;
  joinedIn: Joint | null;
  joinedOut: Joint | null;
  connector: ReactNode;
  onSelect: () => void;
}>(function ChainCell({ slot, block, summary, selected, broken, joinedIn, joinedOut, connector, onSelect }, ref) {
  const t = useTranslations('automations.builder');
  const labelId = useId();
  const nameId = useId();
  const emptyKey = slot === 'when' ? 'slot.emptyWhen' : slot === 'do' ? 'slot.emptyDo' : 'slot.emptyThen';
  return (
    <>
      <div className={styles.slot}>
        <span id={labelId} className={styles.slotLabel}>{t(`slot.${slot}`)}</span>
        <button ref={ref} type="button" aria-pressed={selected} aria-labelledby={`${labelId} ${nameId}`}
          data-testid={`automation-block-${slot}`} data-block={block ?? 'empty'} data-empty={block === null || undefined}
          data-broken={broken || undefined} onClick={onSelect}
          className={cn(controlClass({ shape: 'card' }), styles.block)}>
          {joinedIn ? <span aria-hidden data-joined={joinedIn === 'open' ? undefined : joinedIn === 'broken' ? 'broken' : 'true'} className={cn(styles.port, styles.portIn)} /> : null}
          {joinedOut ? <span aria-hidden data-joined={joinedOut === 'open' ? undefined : joinedOut === 'broken' ? 'broken' : 'true'} className={cn(styles.port, styles.portOut)} /> : null}
          {block ? (
            <span key={block} className={cn('flex min-w-0 flex-col gap-2.5', styles.placed)}>
              <AutomationBlockGlyph block={block} />
              <span id={nameId} className="line-clamp-3 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] break-keep">
                {t(`block.${block}.name`)}
              </span>
              {summary ? <span className="line-clamp-3 break-words text-label leading-label text-[color:var(--color-text-tertiary)]">{summary}</span> : null}
            </span>
          ) : (
            <span id={nameId} className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t(emptyKey)}</span>
          )}
        </button>
      </div>
      {connector}
    </>
  );
});

function Connector({ joint, index, running, drawKey }: { joint: Joint; index: number; running: boolean; drawKey: string }) {
  const ink = joint === 'broken' ? 'var(--color-amber-source-a90)' : joint === 'joined' ? 'var(--color-text-quaternary)' : 'var(--color-border-strong)';
  return (
    <div aria-hidden data-testid={`automation-connector-${index}`} data-joint={joint} className={styles.connector}>
      <svg key={`${drawKey}:${joint}`} viewBox="0 0 36 100" preserveAspectRatio="none" className={cn(styles.wire, styles.wireDraw)}>
        <line x1={0} y1={50} x2={36} y2={50} stroke={ink} strokeWidth={1.5} vectorEffect="non-scaling-stroke"
          strokeDasharray={joint === 'joined' ? undefined : '3 3'} />
        {running && joint === 'joined' ? (
          <line x1={0} y1={50} x2={36} y2={50} stroke="var(--color-indigo-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke"
            strokeLinecap="round" className="motion-work-hop" style={runLightDelay(index)} data-testid="automation-run-light" />
        ) : null}
      </svg>
      {joint === 'broken' ? <span className={styles.break}><Unlink2 size={ICON_SIZE.sm} /></span> : null}
    </div>
  );
}
