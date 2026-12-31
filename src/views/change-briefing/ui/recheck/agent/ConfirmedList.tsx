import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { RecheckReadingOfAgent } from '@/features/library-rounds';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useConceptName } from './use-concept-name';

const FOCUS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** What the agent found no fault with, folded under the questions, for whoever wants to look for themselves. */
export function ConfirmedList({ confirmed, chosen, memoryKey, onChoose }: {
  confirmed: readonly RecheckReadingOfAgent[];
  /** The slug on screen. */
  chosen: string | null;
  memoryKey: string;
  onChoose: (slug: string) => void;
}) {
  const t = useTranslations('changeBriefing.review.confirmed');
  const nameOf = useConceptName();
  const id = useId();
  const [isOpen, setOpen] = useArrivalMemory(memoryKey, false);
  if (confirmed.length === 0) return null;
  return <section data-testid="review-confirmed" className="mt-4 pb-4">
    <button type="button" aria-expanded={isOpen} aria-controls={id} onClick={() => setOpen(!isOpen)} className={cn('flex h-9 w-full items-center gap-2 rounded-card px-3 text-left text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS)}>
      <span className="min-w-0 truncate">{t('title')}</span>
      <span className="font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{confirmed.length}</span>
      <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('ml-auto flex-none transition-transform', isOpen && 'rotate-90')} />
    </button>
    <RowDisclosure id={id} open={isOpen}>
      <ul className="pt-0.5">
        {confirmed.map(({ concept }) => <li key={concept.slug} className="pb-0.5">
          <button type="button" data-testid="review-confirmed-row" aria-current={concept.slug === chosen || undefined} onClick={() => onChoose(concept.slug)}
            className={cn('block w-full truncate rounded-card px-3 py-1.5 text-left text-body transition-colors', FOCUS, concept.slug === chosen ? 'bg-[color:var(--color-raised)] font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-secondary)]')}
          >{nameOf(concept.slug)}</button>
        </li>)}
      </ul>
    </RowDisclosure>
  </section>;
}
