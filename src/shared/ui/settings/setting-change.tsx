import { flushSync } from 'react-dom';
import { RotateCcw } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSettingChanged, type SettingPreference } from '@/shared/lib/settings/setting-preference';
import { IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export const SETTING_FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

const SETTING_RESET_ATTRIBUTE = 'data-setting-reset';

/**
 * The control a keyboard lands on in a row: the row itself when it is one, else its tab stop. A
 * roving group's other options and the row's reset button are skipped.
 */
export function settingRowFocusTarget(row: HTMLElement): HTMLElement | null {
  if (row.matches(SETTING_FOCUSABLE)) return row;
  const candidates = [...row.querySelectorAll<HTMLElement>(SETTING_FOCUSABLE)];
  return candidates.find((element) => element.tabIndex >= 0 && !element.hasAttribute(SETTING_RESET_ATTRIBUTE)) ?? null;
}

function ChangedMark() {
  const t = useTranslations('settingsSheet');
  return (
    <span
      data-setting-changed
      className="inline-flex shrink-0 items-center gap-1.5 text-label font-normal text-[color:var(--color-text-tertiary)]"
    >
      <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-text-secondary)]" />
      {t('changed')}
    </span>
  );
}

function ResetButton({ settingId, label, onReset }: { settingId?: string; label: string; onReset: () => void }) {
  const t = useTranslations('settingsSheet');
  return (
    <IconButton
      label={t('resetRow', { setting: label })}
      size="md"
      hoverInk="strong"
      hoverSurface="lift"
      {...{ [SETTING_RESET_ATTRIBUTE]: '' }}
      data-testid={`app-settings-reset-${settingId}`}
      onClick={(event) => {
        const row = event.currentTarget.closest<HTMLElement>('[data-setting-id]');
        flushSync(onReset);
        // The button leaves with the changed state, so focus moves to the row's control, now redrawn.
        if (row) settingRowFocusTarget(row)?.focus({ preventScroll: true });
      }}
    >
      <RotateCcw size={ICON_SIZE.md} aria-hidden />
    </IconButton>
  );
}

/** "Changed" beside a row's label while its value differs from the default; nothing otherwise. */
export function SettingChangedMark({ preference }: { preference?: SettingPreference }) {
  return useSettingChanged(preference) ? <ChangedMark /> : null;
}

interface SettingResetProps {
  preference?: SettingPreference;
  settingId?: string;
  label: string;
}

/** The row's reset to its default, shown only while the value differs from it. */
export function SettingResetButton({ preference, settingId, label }: SettingResetProps) {
  const changed = useSettingChanged(preference);
  return changed && preference ? <ResetButton settingId={settingId} label={label} onReset={preference.reset} /> : null;
}

/** The mark and the reset together, for a row whose label and control share one line. */
export function SettingChangeControls({ className, ...row }: SettingResetProps & { className?: string }) {
  if (!useSettingChanged(row.preference)) return null;
  return (
    <span className={cn('flex shrink-0 items-center gap-2', className)}>
      <ChangedMark />
      <SettingResetButton {...row} />
    </span>
  );
}
