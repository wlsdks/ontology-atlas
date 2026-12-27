import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { keepTerminalChoice } from '@/shared/lib/preferences/terminal-preferences';
import { useSettingChanged } from '@/shared/lib/settings/setting-preference';
import type { SettingId } from '@/shared/lib/settings/settings-entry';
import { SettingResetButton } from '@/shared/ui/settings/setting-change';

import { TERMINAL_CATALOG } from '../../model/catalog/terminal';

export const LABEL = 'text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]';

/** A preference as the Terminal pane writes it. */
interface Choice<V> {
  readonly fallback: V;
  read(): V;
  write(value: V): void;
}

export const preferenceOf = (id: SettingId) => TERMINAL_CATALOG.find((entry) => entry.id === id)?.preference;

/** Keeps a choice, and says under the row whose choice storage refused. */
export function useTerminalChoices() {
  const gathered = useTranslations('settingsGathered');
  const [notKept, setNotKept] = useState<SettingId | null>(null);
  const keep = <V,>(id: SettingId, preference: Choice<V>, value: V) => setNotKept(keepTerminalChoice(preference, value) ? null : id);
  return {
    keep,
    reset: <V,>(id: SettingId, preference: Choice<V>, label: string) => <Reset settingId={id} label={label} onReset={() => keep(id, preference, preference.fallback)} />,
    refusal: (id: SettingId) => (notKept === id ? <p role="alert" className="mt-1.5 text-body text-[color:var(--color-text-primary)]">{gathered('kept.notSaved')}</p> : null),
  };
}

export type TerminalChoices = ReturnType<typeof useTerminalChoices>;

function Reset({ settingId, label, onReset }: { settingId: SettingId; label: string; onReset: () => void }) {
  const preference = preferenceOf(settingId);
  return <SettingResetButton settingId={settingId} label={label} preference={preference && { ...preference, reset: onReset }} />;
}

export function ChangedDot() {
  const t = useTranslations('settingsSheet');
  return <span data-setting-changed role="img" aria-label={t('changed')} className="ml-1.5 inline-block size-1.5 rounded-full bg-[color:var(--color-text-secondary)] align-middle" />;
}

/** A label beside its control. The column has no room for the word there, so a changed value is a dot. */
export function Row({ settingId, label, note, isQuiet, reset, refusal, children }: { settingId: SettingId; label: string; note?: string; isQuiet?: boolean; reset: ReactNode; refusal: ReactNode; children: ReactNode }) {
  const isChanged = useSettingChanged(preferenceOf(settingId));
  return (
    <div data-setting-id={settingId}>
      <div className={cn('flex items-center gap-2', note ? 'min-h-13 py-1' : 'min-h-10')}>
        <div className="min-w-0 flex-1">
          <span className={isQuiet ? 'text-body text-[color:var(--color-text-secondary)]' : LABEL}>{label}</span>
          {isChanged ? <ChangedDot /> : null}
          {note ? <span className="block text-body text-[color:var(--color-text-tertiary)]">{note}</span> : null}
        </div>
        {/* The button has room of its own around its icon. */}
        <span className="-mx-1 flex empty:hidden">{reset}</span>
        {children}
      </div>
      {refusal}
    </div>
  );
}
