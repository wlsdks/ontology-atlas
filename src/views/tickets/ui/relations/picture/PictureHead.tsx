import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { TextPress } from '@/shared/ui/controls/text-press';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { hangingTab } from '../../../model/relations/picture/paper-outline';

export type HeadSays = 'why' | 'none' | 'reading' | 'gitUnread' | 'laterNotAsked' | 'stale' | null;

interface LeftBehind {
  forPerson: number;
  /** Something several tickets left. */
  hasRepeated: boolean;
}

interface PictureHeadProps {
  says: HeadSays;
  onReadAgain: () => void;
  /** The picture does not begin now: a press leads back there. */
  onNewest: (() => void) | null;
  /** What is behind the press; `null` while nothing is told. */
  left: LeftBehind | null;
  isOpen: boolean;
  panelId: string;
  onLeft: () => void;
}

/** The one line over the picture, and the one press beside it. */
export function PictureHead({ says, onReadAgain, onNewest, left, isOpen, panelId, onLeft }: PictureHeadProps) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations');
  return (
    <div className="flex h-11 flex-none items-center justify-between gap-5 pl-6 pr-5">
      <p data-testid="tickets-picture-says" data-says={says ?? undefined} className="flex min-w-0 items-center gap-2.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
        {says === 'why' ? <LineSample /> : null}
        <span className="min-w-0 truncate">{says === 'stale' ? all('stale') : says ? t(`picture.${says}`) : null}</span>
        {says === 'stale' || says === 'gitUnread' ? <TextPress onClick={onReadAgain}>{all('unread.again')}</TextPress> : null}
      </p>
      <span className="flex flex-none items-center gap-3">
        {onNewest ? <TextPress data-testid="tickets-picture-newest" onClick={onNewest}>{t('picture.newest')}</TextPress> : null}
        {left ? <LeftPress left={left} isOpen={isOpen} panelId={panelId} onPress={onLeft} /> : null}
      </span>
    </div>
  );
}

function LeftPress({ left: { forPerson, hasRepeated }, isOpen, panelId, onPress }: { left: LeftBehind; isOpen: boolean; panelId: string; onPress: () => void }) {
  const again = useTranslations('tickets.again');
  const scopes = useTranslations('topology.outside');
  const t = useTranslations('tickets.relations.panel');
  return (
    <button type="button" data-testid="tickets-for-person" aria-expanded={isOpen} aria-controls={isOpen ? panelId : undefined} onClick={onPress} className={cn('flex h-7 items-center gap-2 whitespace-nowrap rounded-chip px-2.5 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)] outline-none transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]', isOpen && 'bg-[color:var(--color-overlay-2)]')}>
      {forPerson > 0 ? <PersonTab /> : null}
      {forPerson > 0 ? <span>{t.rich('forPersonCounted', { n: forPerson, b: (count) => <b className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{count}</b> })}</span> : hasRepeated ? again('title') : scopes('title')}
      <ChevronDown aria-hidden size={ICON_SIZE.sm} className="text-[color:var(--color-text-quaternary)]" />
    </button>
  );
}

/** What hangs under a ticket for each thing left for a person. */
export const PersonTab = ({ isPerson = true }: { isPerson?: boolean }) => (
  <svg aria-hidden width={8} height={8} className={cn('flex-none', isPerson ? 'fill-[var(--color-status-warning)]' : 'fill-[var(--color-text-tertiary)]')}><path d={hangingTab(0, 0)} /></svg>
);

/** A line of the picture, drawn beside the words that say what it means. */
const LineSample = () => (
  <svg aria-hidden width={62} height={18} className="flex-none fill-[var(--ticket-paper-rest)]">
    <rect y={1} width={18} height={16} rx={3} />
    <rect x={44} y={1} width={18} height={16} rx={3} />
    <path d="M18 9H40" className="stroke-[var(--color-indigo-accent)] [stroke-width:2.5]" />
    <circle cx={44} cy={9} r={5} className="fill-[var(--color-canvas)]" />
    <path d="M37.5 4.5L46.5 9L37.5 13.5z" className="fill-[var(--color-indigo-accent)]" />
  </svg>
);
