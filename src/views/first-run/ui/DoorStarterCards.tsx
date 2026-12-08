import type { RefObject } from 'react';
import { useTranslations } from 'use-intl';

import type { NewFolderPlacedKind } from '@/widgets/new-folder';
import { cn } from '@/shared/lib/cn';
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
 * key that presses it. `lead` marks Code as the screen's way in on a true first run.
 */
export function DoorStarterCards({
  busy,
  codeChoosing,
  lead,
  cardRefs,
  onStart,
}: {
  busy: boolean;
  /** The code project picker is up: Code says so. */
  codeChoosing: boolean;
  lead: boolean;
  /** Back from a location step lands on the card that led there. */
  cardRefs: RefObject<Partial<Record<DoorStarter, HTMLButtonElement | null>>>;
  onStart: (starter: DoorStarter) => void;
}) {
  const t = useTranslations('vaultSwitch.new');
  return (
    <div className="grid grid-cols-3 auto-rows-fr gap-2" aria-busy={busy} data-testid="door-starters">
      {DOOR_STARTERS.map((starter, index) => {
        const copy = STARTER[starter];
        const isLead = lead && starter === 'code';
        return (
          <button
            key={starter}
            ref={(node) => {
              cardRefs.current[starter] = node;
            }}
            type="button"
            data-testid={copy.testId}
            data-lead={isLead || undefined}
            aria-keyshortcuts={String(index + 1)}
            disabled={busy}
            onClick={() => onStart(starter)}
            className={controlClass({
              shape: 'card',
              className: cn(
                'flex-col items-stretch gap-0 bg-[color:var(--color-elevated)] p-3.5 text-left',
                isLead
                  ? 'border-[color:var(--color-text-quaternary)] hover:border-[color:var(--color-text-tertiary)]'
                  : 'border-[color:var(--color-divider)] hover:border-[color:var(--color-border-strong)]',
              ),
            })}
          >
            <span className="flex items-start justify-between text-[color:var(--color-text-secondary)]">
              <AtlasIcon name={copy.icon} size={22} />
              <DoorKey>{index + 1}</DoorKey>
            </span>
            <span className="mt-2.5 text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {starter === 'code' && codeChoosing ? t('busy') : t(copy.title)}
            </span>
            <span className="mt-0.5 break-keep text-label text-[color:var(--color-text-tertiary)]">{t(copy.body)}</span>
          </button>
        );
      })}
    </div>
  );
}
