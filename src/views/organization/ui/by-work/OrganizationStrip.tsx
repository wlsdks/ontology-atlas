import { Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { STRIP_PRESS } from '@/shared/ui/surfaces/banded-body';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AddByHandLink } from '@/widgets/organization-claim';

import { isAccountPair, type OrganizationCounts, type Selection } from '../../model/organization-lists';

/** Beside the open conversation the strip's acts keep their marks only, so the chips keep one line. */
const ACT_LABEL = '@max-[60rem]/bands:sr-only';

type Chip = { selection: Selection; testId: string; word: string; count?: number };

/** The chips a folder has: its work, each kind of finding it holds, every document, and what was set aside. */
export function useOrganizationChips(counts: OrganizationCounts | null, problems: number, hasWork: boolean, selection: Selection): Chip[] {
  const t = useTranslations('organization');
  if (!counts) return [];
  const chips: (Chip & { isDrawn: boolean })[] = [
    { selection: 'work', testId: 'organization-work', word: t('chips.work'), isDrawn: hasWork },
    { selection: 'differ', testId: 'organization-differ', word: t('chips.differ'), count: counts.differ, isDrawn: counts.differ > 0 },
    { selection: 'pastDue', testId: 'organization-figure-pastDue', word: t('pastDue'), count: counts.pastDue, isDrawn: counts.pastDue > 0 },
    { selection: 'paper', testId: 'organization-figure-paper', word: t('paperOutOfDate'), count: counts.paper, isDrawn: counts.paper > 0 },
    { selection: 'secondhand', testId: 'organization-figure-secondhand', word: t('secondhand'), count: counts.secondhand, isDrawn: counts.secondhand > 0 },
    { selection: 'notKnown', testId: 'organization-figure-notKnown', word: t('chips.toAsk'), count: counts.notKnown, isDrawn: counts.notKnown > 0 },
    { selection: 'everything', testId: 'organization-everything', word: t('chips.type'), isDrawn: true },
    { selection: 'problems', testId: 'organization-set-aside', word: t('setAsideList'), count: problems, isDrawn: problems > 0 },
  ];
  // The one a person is on stays until they leave it, also once it holds nothing.
  return chips.filter((chip) => chip.isDrawn || isPressed(chip.selection, selection));
}

/** One pair's places are among the places answers differ. */
export const isPressed = (chip: Selection, selection: Selection) => chip === selection || (chip === 'differ' && isAccountPair(selection));

/** What the body shows, as chips over it, and the two acts on the whole of it. */
export function OrganizationStrip({ chips, selection, onSelect, rootPath, canCopy, onCopy }: {
  chips: readonly Chip[];
  selection: Selection;
  onSelect: (selection: Selection) => void;
  rootPath: string | null;
  canCopy: boolean;
  onCopy: () => void;
}) {
  const t = useTranslations('organization');
  return (
    <div className="flex min-h-12 flex-none items-start gap-1 border-b border-[color:var(--color-divider)] bg-[color:var(--color-frame)] py-2 pr-4 pl-3.5">
      <div role="group" aria-label={t('chips.label')} data-testid="organization-chips" className="flex min-w-0 flex-1 flex-wrap gap-1">
        {chips.map(({ selection: chip, testId, word, count }) => {
          const pressed = isPressed(chip, selection);
          return (
            <button
              key={chip}
              type="button"
              data-testid={testId}
              aria-pressed={pressed}
              onClick={() => onSelect(chip)}
              className={cn(
                controlClass({ shape: 'segment', size: 'lg', tone: pressed ? 'strong' : 'secondary', hoverInk: 'strong', hoverSurface: 'lift' }),
                'min-h-8 gap-1.75 px-2.5 whitespace-nowrap',
                pressed && 'bg-[color:var(--color-overlay-3)] hover:bg-[color:var(--color-overlay-3)]',
              )}
            >
              {word}
              {count === undefined ? null : <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" data-testid="organization-copy-ask" title={t('copyAsk')} disabled={!canCopy} onClick={onCopy} className={STRIP_PRESS}>
        <Copy size={ICON_SIZE.sm} aria-hidden />
        <span className={ACT_LABEL}>{t('copyAsk')}</span>
      </button>
      <AddByHandLink rootPath={rootPath} kind="unit" look="ghost" testId="organization-add-by-hand" labelClassName={ACT_LABEL} />
    </div>
  );
}
