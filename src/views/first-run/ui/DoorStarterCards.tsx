import type { RefObject } from 'react';
import { useTranslations } from 'use-intl';

import type { NewFolderPlacedKind } from '@/widgets/new-folder';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import { controlClass } from '@/shared/ui/control-class';

import { DoorKey } from './DoorKey';

export type DoorStarter = 'code' | NewFolderPlacedKind;

/** In key order: 1 is Code, 2 FDE, 3 Empty. */
export const DOOR_STARTERS: readonly DoorStarter[] = ['code', 'organization', 'empty'];

const STARTER = {
  code: { icon: 'code', title: 'codeTitle', body: 'codeBody', testId: 'first-run-code-project' },
  organization: { icon: 'organization', title: 'organizationTitle', body: 'organizationBody', testId: 'first-run-organization' },
  empty: { icon: 'empty', title: 'emptyTitle', body: 'emptyBody', testId: 'first-run-empty' },
} as const satisfies Record<DoorStarter, { icon: AtlasIconName; title: string; body: string; testId: string }>;

/**
 * New, as three starter cards of one height (Don'ts, content-decided card height), each with the
 * key that presses it; pressing one opens its creation step, whose stage plays what the starter
 * becomes. The three share one border: none reads as already chosen. Where the text is too large for
 * three columns they lie as three rows, or their lines of a word or two push Browse off the window.
 */
export function DoorStarterCards({
  busy,
  codeChoosing,
  cardRefs,
  onStart,
}: {
  busy: boolean;
  /** The code project picker is up: Code says so. */
  codeChoosing: boolean;
  /** Back from a location step lands on the card that led there. */
  cardRefs: RefObject<Partial<Record<DoorStarter, HTMLButtonElement | null>>>;
  onStart: (starter: DoorStarter) => void;
}) {
  const t = useTranslations('vaultSwitch.new');
  return (
    <div className="grid grid-cols-3 auto-rows-fr gap-2 @max-[22rem]/door:grid-cols-1" aria-busy={busy} data-testid="door-starters">
      {DOOR_STARTERS.map((starter, index) => {
        const copy = STARTER[starter];
        return (
          <button
            key={starter}
            ref={(node) => {
              cardRefs.current[starter] = node;
            }}
            type="button"
            data-testid={copy.testId}
            aria-keyshortcuts={String(index + 1)}
            disabled={busy}
            onClick={() => onStart(starter)}
            className={controlClass({
              shape: 'card',
              className:
                'grid h-full grid-cols-[1fr_auto] content-start items-start justify-stretch gap-0 border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] p-3.5 text-left hover:border-[color:var(--color-border-strong)] @max-[22rem]/door:grid-cols-[auto_1fr_auto] @max-[22rem]/door:gap-x-3 @max-[22rem]/door:content-center @max-[22rem]/door:py-2',
            })}
          >
            <span className="text-[color:var(--color-text-secondary)]"><AtlasIcon name={copy.icon} size={22} /></span>
            <span className="@max-[22rem]/door:col-start-3"><DoorKey>{index + 1}</DoorKey></span>
            <span className="col-span-2 mt-2.5 @max-[22rem]/door:col-span-1 @max-[22rem]/door:col-start-2 @max-[22rem]/door:row-start-1 @max-[22rem]/door:mt-0 text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {starter === 'code' && codeChoosing ? t('busy') : t(copy.title)}
              {starter === 'organization' ? <>{' '}<span className="inline-block break-keep text-label font-normal text-[color:var(--color-text-tertiary)]">{t('organizationMeaning')}</span></> : null}
            </span>
            <span className="col-span-2 mt-0.5 break-keep text-label text-[color:var(--color-text-tertiary)] @max-[22rem]/door:col-start-2">{t(copy.body)}</span>
          </button>
        );
      })}
    </div>
  );
}
