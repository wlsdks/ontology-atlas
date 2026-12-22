import { useSurfaceSwap } from '@/shared/lib/render-timing/use-presence';
import { cn } from '@/shared/lib/cn';

import { sessionColour } from '../../bar/session-colour';
import { SessionTile } from '../../SessionTile';
import type { FieldPointing } from './field-pointing';
import type { Lead, Placed, Tag, TwiceLabel } from './field-tags';

export interface FieldTagsProps {
  placed: Placed;
  /** The one session shown; `null` for all. */
  only: string | null;
  selected: string | null;
  pointing: FieldPointing;
  onPress: (session: string) => void;
}

/** The numbers and names over the lights. The opened row's files say the same to the keyboard and to speech. */
export function FieldTags({ placed, only, selected, pointing, onPress }: FieldTagsProps) {
  const { leaving } = useSurfaceSwap(placed);
  const isShown = (tag: Tag) => only === null || tag.session.key === only;
  const stay = new Set([...placed.tags, ...placed.labels].map(each => each.key));
  const gone = leaving ? { tags: leaving.tags.filter(tag => !stay.has(tag.key) && isShown(tag)), labels: leaving.labels.filter(label => !stay.has(label.key)) } : { tags: [], labels: [] };
  const tag = (each: Tag, isLeaving: boolean) => (
    <TagButton key={each.key} tag={each} isLeaving={isLeaving} isSelected={each.session.key === (only ?? selected)} pointing={pointing} onPress={onPress} />
  );
  return (
    <>
      {only === null ? placed.labels.map(label => <Label key={label.key} label={label} isLeaving={false} />) : null}
      {only === null ? gone.labels.map(label => <Label key={label.key} label={label} isLeaving />) : null}
      {placed.tags.filter(isShown).map(each => tag(each, false))}
      {gone.tags.map(each => tag(each, true))}
    </>
  );
}

/** On a dark edge of its own, so it shows across the glow it starts in. */
function LeadLine({ lead: { from, to }, colour }: { lead: Lead; colour: string }) {
  const line = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  return (
    <svg className="pointer-events-none absolute left-0 top-0 size-px overflow-visible">
      <line {...line} stroke="var(--color-canvas)" strokeWidth={5} />
      <line {...line} stroke={colour} strokeWidth={2} />
    </svg>
  );
}

function Label({ label, isLeaving }: { label: TwiceLabel; isLeaving: boolean }) {
  return (
    <span className={isLeaving ? 'motion-swap-out' : 'motion-swap-in'}>
      <LeadLine lead={label.lead} colour="var(--color-text-primary)" />
      <span data-testid="field-twice-label" className="pointer-events-none absolute flex items-center gap-0.75 rounded-chip bg-[color:var(--color-canvas)] pl-0.75 pr-1.5 font-mono text-label leading-label text-[color:var(--color-text-primary)]" style={{ left: label.x, top: label.y, width: label.w, height: label.h }}>
        {label.owners.map(owner => <SessionTile key={owner.key} number={owner.number} hue={owner.hue} size={16} />)}
        <span className="ml-0.75 whitespace-nowrap">{label.name}</span>
      </span>
    </span>
  );
}

function TagButton({ tag, isLeaving, isSelected, pointing, onPress }: { tag: Tag; isLeaving: boolean; isSelected: boolean; pointing: FieldPointing; onPress: (session: string) => void }) {
  const { session, lead, name } = tag;
  const colour = sessionColour(session.hue);
  const second = session.agent.ask !== null ? 'var(--color-status-warning)' : isSelected ? colour : null;
  const edge = lead
    ? `0 0 0 1px color-mix(in srgb, ${second ?? colour} ${second ? 100 : 70}%, transparent)`
    : `0 0 0 2px var(--color-canvas)${second ? `, 0 0 0 4px ${second}` : ''}`;
  return (
    <span className={isLeaving ? 'motion-swap-out' : 'motion-swap-in'} inert={isLeaving}>
      {lead ? <LeadLine lead={lead} colour={colour} /> : null}
      <button
        type="button"
        tabIndex={-1}
        data-testid="field-tag"
        data-session={session.key}
        data-path={tag.path}
        onClick={event => {
          event.stopPropagation();
          onPress(session.key);
        }}
        onPointerEnter={() => pointing.pointAt(session.key)}
        onPointerLeave={() => pointing.pointAt(null)}
        className={cn('absolute flex items-center whitespace-nowrap font-mono text-body leading-body text-[color:var(--color-text-primary)]', lead ? 'gap-1.75 rounded-card bg-[color:var(--color-canvas)] px-1.25' : 'rounded-chip')}
        style={{ left: tag.x, top: tag.y, width: tag.w, height: tag.h, boxShadow: edge }}
      >
        <SessionTile number={session.number} hue={session.hue} />
        {name}
      </button>
    </span>
  );
}
