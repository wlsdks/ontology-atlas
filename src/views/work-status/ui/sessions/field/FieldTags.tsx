import { useSurfaceSwap } from '@/shared/lib/render-timing/use-presence';

import { SessionTile } from '../../SessionTile';
import type { TwiceLabel } from './field-tags';

/** The names of files changed twice, over the lights. The list a press opens says the same to the keyboard and to speech. */
export function FieldTags({ labels }: { labels: readonly TwiceLabel[] }) {
  const { leaving } = useSurfaceSwap(labels);
  const stay = new Set(labels.map(label => label.key));
  return (
    <>
      {labels.map(label => <Label key={label.key} label={label} isLeaving={false} />)}
      {(leaving ?? []).filter(label => !stay.has(label.key)).map(label => <Label key={label.key} label={label} isLeaving />)}
    </>
  );
}

function Label({ label, isLeaving }: { label: TwiceLabel; isLeaving: boolean }) {
  const { from, to } = label.lead;
  const line = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  return (
    <span className={isLeaving ? 'motion-swap-out' : 'motion-swap-in'}>
      {/* On a dark edge of its own, so the line shows across the glow it starts in. */}
      <svg className="pointer-events-none absolute left-0 top-0 size-px overflow-visible">
        <line {...line} stroke="var(--color-canvas)" strokeWidth={5} />
        <line {...line} stroke="var(--color-text-primary)" strokeWidth={2} />
      </svg>
      <span data-testid="field-twice-label" className="pointer-events-none absolute flex items-center gap-0.75 rounded-chip bg-[color:var(--color-canvas)] pl-0.75 pr-1.5 font-mono text-label leading-label text-[color:var(--color-text-primary)]" style={{ left: label.x, top: label.y, width: label.w, height: label.h }}>
        {label.owners.map(owner => <SessionTile key={owner.key} number={owner.number} hue={owner.hue} size={16} />)}
        <span className="ml-0.75 whitespace-nowrap">{label.name}</span>
      </span>
    </span>
  );
}
