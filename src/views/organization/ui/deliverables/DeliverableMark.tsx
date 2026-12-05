import { Circle, CircleHelp, CircleSlash } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { DeliverableMark as Mark } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { BASIS_ICON } from '@/widgets/organization-claim';

/** The basis marks the drawing already uses, then the four that say what a line does not rest on. */
const MARK_ICON = {
  paper: BASIS_ICON.written,
  said: BASIS_ICON.said,
  seen: BASIS_ICON.seen,
  unknown: CircleHelp,
  gone: CircleSlash,
  unsupported: Circle,
} as const;

/** Each mark's ink: the three bases neutral, the places that do not hold in the organization's warning hues. */
export const MARK_INK: Readonly<Record<Mark, string>> = {
  paper: 'text-[color:var(--color-text-secondary)]',
  said: 'text-[color:var(--color-text-tertiary)]',
  seen: 'text-[color:var(--color-text-tertiary)]',
  unsettled: 'text-[color:var(--color-organization-tension)]',
  unknown: 'text-[color:var(--color-text-quaternary)]',
  gone: 'text-[color:var(--color-organization-past-due)]',
  unsupported: 'text-[color:var(--color-organization-past-due)]',
};

/** Each mark's tick in a list row's strip. */
export const MARK_TICK: Readonly<Record<Mark, string>> = {
  paper: 'bg-[color:var(--color-text-secondary)]',
  said: 'bg-[color:var(--color-text-tertiary)]',
  seen: 'bg-[color:var(--color-text-tertiary)]',
  unsettled: 'bg-[color:var(--color-organization-tension)]',
  unknown: 'bg-[color:var(--color-text-quaternary)]',
  gone: 'bg-[color:var(--color-organization-past-due)]',
  unsupported: 'bg-[color:var(--color-organization-past-due)]',
};

/** The shape alone, for the legend and the counts line; named by its caller. */
export function MarkGlyph({ mark, size = 14 }: { mark: Mark; size?: number }) {
  if (mark === 'unsettled') {
    return (
      <span aria-hidden className={cn('inline-flex flex-none items-center justify-center text-body leading-body font-[var(--font-weight-strong)]', MARK_INK.unsettled)} style={{ width: size, height: size }}>
        ≠
      </span>
    );
  }
  const Icon = MARK_ICON[mark];
  return <Icon size={size} strokeWidth={1.75} aria-hidden className={cn('flex-none', MARK_INK[mark])} />;
}

/** A line's mark in the margin, named for assistive technology; a flag is a small dot on it. */
export function DeliverableMark({ mark, flagged = false, size = 14 }: { mark: Mark; flagged?: boolean; size?: number }) {
  const t = useTranslations('organization');
  const name = t(`deliverables.marks.${mark}`);
  const label = flagged ? `${name} · ${t('deliverables.flagged')}` : name;
  return (
    <span role="img" aria-label={label} title={label} data-mark={mark} data-flagged={flagged || undefined} className="relative inline-flex flex-none">
      <MarkGlyph mark={mark} size={size} />
      {flagged ? (
        <span aria-hidden className="absolute -right-1 -top-0.5 size-1.5 rounded-full bg-[color:var(--color-organization-past-due)] ring-2 ring-[color:var(--color-canvas)]" />
      ) : null}
    </span>
  );
}
