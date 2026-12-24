import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import type { SettingPreference } from '@/shared/lib/settings/setting-preference';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import { SettingChangedMark, SettingResetButton } from './setting-change';

export const DETAIL_TOGGLE_CHIP =
  'justify-self-start border-[color:var(--color-border-soft)] hover:border-[color:var(--color-border-strong)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

export const SETTINGS_SECTION_LABEL =
  'font-mono text-label font-[var(--font-weight-signature)] uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-tertiary)]';

export function SettingsGroupHeading({
  label,
  trailing,
  id,
}: {
  label: ReactNode;
  trailing?: ReactNode;
  id?: string;
}) {
  return (
    <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h3 id={id} className={SETTINGS_SECTION_LABEL}>
        {label}
      </h3>
      {trailing ? <div className="flex items-center gap-2">{trailing}</div> : null}
    </div>
  );
}

export function SettingsGroup({
  label,
  trailing,
  children,
  testId,
  as: Card = 'div',
  cardClassName,
}: {
  label?: string;
  trailing?: ReactNode;
  children: ReactNode;
  testId?: string;
  as?: 'div' | 'ul';
  cardClassName?: string;
}) {
  return (
    <section aria-label={label} className="min-w-0" data-testid={testId}>
      {label ? <SettingsGroupHeading label={label} trailing={trailing} /> : null}
      <Card
        className={cn(
          label && 'mt-2',
          'divide-y divide-[color:var(--color-divider)] overflow-hidden rounded-card bg-[color:var(--color-overlay-2)]',
          cardClassName,
        )}
      >
        {children}
      </Card>
    </section>
  );
}


function monogramOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase() ?? '')
    .join('');
}

export function ProductMark({
  icon,
  ink,
  monogram,
}: {
  icon?: string | null;
  ink?: string | null;
  monogram?: string;
}) {
  return (
    <span className="relative flex shrink-0">
      <VendorMark src={icon ?? null} ink={ink ?? null} />
      {!icon && monogram ? (
        <span
          aria-hidden
          data-vendor-mark="monogram"
          className="absolute inset-0 flex items-center justify-center text-label font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]"
        >
          {monogramOf(monogram)}
        </span>
      ) : null}
    </span>
  );
}

export function SettingsRow({
  label,
  caption,
  captionTone = 'neutral',
  captionsByChoice,
  control,
  testId,
  icon,
  iconInk,
  monogram,
  settingId,
  preference,
}: {
  label: string;
  caption?: string;
  captionTone?: 'neutral' | 'warning' | 'danger';
  /** Every caption the row's choices can show: the row keeps the tallest, so a press moves nothing. */
  captionsByChoice?: readonly string[];
  control: ReactNode;
  testId?: string;
  icon?: string | null;
  iconInk?: string | null;
  monogram?: string;
  /** The id in the settings catalog, by which the search opens onto the row. */
  settingId?: string;
  /** The value the row shows; while it is not its default, the row says so and offers the default back. */
  preference?: SettingPreference;
}) {
  const hasMarkSlot = icon !== undefined;
  const reset = <SettingResetButton preference={preference} settingId={settingId} label={label} />;
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-4',
        hasMarkSlot ? 'min-h-16 py-3' : 'min-h-14 py-3',
      )}
      data-testid={testId}
      data-setting-id={settingId}
    >
      {hasMarkSlot ? <ProductMark icon={icon} ink={iconInk} monogram={monogram} /> : null}
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex flex-wrap items-center gap-x-2 text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {label}
          <SettingChangedMark preference={preference} />
        </p>
        {caption ? (
          <p
            className={cn(
              'mt-0.5 break-keep text-body leading-body [overflow-wrap:anywhere]',
              captionsByChoice && 'grid',
              captionTone === 'danger'
                ? 'text-[color:var(--color-status-danger)]'
                : captionTone === 'warning'
                  ? 'text-[color:var(--color-status-warning)]'
                  : 'text-[color:var(--color-text-tertiary)]',
            )}
          >
            {captionsByChoice
              ? captionsByChoice.map((option) => (
                  <span key={option} aria-hidden={option !== caption || undefined} className={cn('col-start-1 row-start-1', option !== caption && 'invisible')}>{option}</span>
                ))
              : caption}
          </p>
        ) : null}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {captionsByChoice ? <span className="flex min-w-7 justify-end">{reset}</span> : reset}
        {control}
      </div>
    </div>
  );
}
