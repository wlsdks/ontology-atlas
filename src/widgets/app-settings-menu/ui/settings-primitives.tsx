import type { ComponentProps, ComponentType, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import { useNavigate } from '@tanstack/react-router';
import { MOTION, MOTION_EASE } from '@/shared/motion';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { withRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import {
  SettingChangedMark as PreferenceChangedMark,
  SettingResetButton as PreferenceResetButton,
} from '@/shared/ui/settings/setting-change';
import { SettingsRow as PlainSettingsRow } from '@/shared/ui/settings/settings-rows';
import { settingsEntryOf } from '../model/catalog';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';
import type { SettingId } from '@/shared/lib/settings/settings-entry';

export { DETAIL_TOGGLE_CHIP, ProductMark, SETTINGS_SECTION_LABEL, SettingsGroup, SettingsGroupHeading } from '@/shared/ui/settings/settings-rows';

export const PANE_CHIP =
  'shrink-0 border-[color:var(--color-border-soft)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
export const RESET_LINK_INK = 'justify-self-start hover:text-[color:var(--color-text-primary)]';

const LANDING_HOLD_MS = MOTION.choreography.duration * 1000;
const LANDING_FADE_MS = MOTION.slow.duration * 1000;
const LANDING_EASE = `cubic-bezier(${MOTION_EASE.join(', ')})`;
const LANDING_TINT_TOKEN = '--color-overlay-3';
export const SETTING_LANDED_ATTRIBUTE = 'data-setting-landed';

/**
 * Tints the row a search result, the changed list or a deep link opened, holds, then fades it.
 * Reduced motion holds the same tint and drops it without the fade. Returns a cleanup.
 */
export function markLandedRow(row: HTMLElement, reducedMotion: boolean): () => void {
  row.setAttribute(SETTING_LANDED_ATTRIBUTE, '');
  const total = LANDING_HOLD_MS + (reducedMotion ? 0 : LANDING_FADE_MS);
  let animation: Animation | null = null;
  let timer: CancelDelay | undefined;
  const clear = () => {
    timer?.();
    animation?.cancel();
    row.removeAttribute(SETTING_LANDED_ATTRIBUTE);
  };
  const tint = getComputedStyle(row).getPropertyValue(LANDING_TINT_TOKEN).trim();
  if (typeof row.animate !== 'function' || tint === '') {
    timer = deadline(clear, total);
    return clear;
  }
  // No closing keyframe: the fade ends on the row's own background, whatever its ground is.
  animation = row.animate(
    reducedMotion
      ? [{ backgroundColor: tint }, { backgroundColor: tint }]
      : [
          { backgroundColor: tint, offset: 0 },
          { backgroundColor: tint, offset: LANDING_HOLD_MS / total, easing: LANDING_EASE },
        ],
    { duration: total },
  );
  animation.finished.then(clear, () => undefined);
  return clear;
}

const preferenceOf = (id: SettingId | undefined) => (id === undefined ? undefined : settingsEntryOf(id)?.preference);

export function SettingChangedMark({ settingId }: { settingId?: SettingId }) {
  return <PreferenceChangedMark preference={preferenceOf(settingId)} />;
}

type OfSetting<Props> = Omit<Props, 'preference' | 'settingId'> & { settingId?: SettingId };

export function SettingResetButton(row: OfSetting<ComponentProps<typeof PreferenceResetButton>>) {
  return <PreferenceResetButton {...row} preference={preferenceOf(row.settingId)} />;
}

export function SettingsPaneHead({
  title,
  description,
  note,
  testId,
}: {
  title: string;
  description: string;
  note?: ReactNode;
  testId?: string;
}) {
  return (
    <header className="grid min-w-0 gap-1.5" data-testid={testId}>
      <h3 className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        {title}
      </h3>
      <p className="max-w-[var(--measure-stage-column)] text-body leading-body text-pretty text-[color:var(--color-text-secondary)]">
        {description}
      </p>
      {note}
    </header>
  );
}

/** The shared row, with the value of the catalog entry it shows. */
export function SettingsRow(row: OfSetting<ComponentProps<typeof PlainSettingsRow>>) {
  return <PlainSettingsRow {...row} preference={preferenceOf(row.settingId)} />;
}

export function SegmentSwitch({
  ariaLabel,
  value,
  options,
  onChange,
  testId,
}: {
  ariaLabel: string;
  value: boolean;
  options: ReadonlyArray<{ value: boolean; label: string }>;
  onChange: (next: boolean) => void;
  testId?: string;
}) {
  return (
    <SegmentedControl
      ariaLabel={ariaLabel}
      value={value}
      onChange={onChange}
      options={options}
      testId={testId}
    />
  );
}

export function SettingsDoorRow({
  settingId,
  label,
  caption,
  icon: Icon,
  address,
  onLeave,
  testId,
}: {
  settingId: SettingId;
  label: string;
  caption?: string;
  /** A destination's own drawing by name, or another icon for a door that is not a destination. */
  icon?: AtlasIconName | ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>;
  address: AppAddress;
  onLeave: () => void;
  testId?: string;
}) {
  const navigate = useNavigate({ from: '/$locale' });
  return (
    <button
      type="button"
      data-setting-id={settingId}
      data-testid={testId}
      onClick={() => {
        onLeave();
        void navigate(withRouteFocus(address));
      }}
      className={controlClass({
        shape: 'row',
        size: 'md',
        tone: 'muted',
        hoverInk: 'strong',
        hoverSurface: 'lift',
        className: cn('gap-3 rounded-none px-4', caption ? 'min-h-16 py-2.5' : 'min-h-12 py-1.75'),
      })}
    >
      {typeof Icon === 'string' ? (
        <AtlasIcon name={Icon} size={16} className="shrink-0" />
      ) : Icon ? (
        <Icon size={16} aria-hidden className="shrink-0" />
      ) : null}
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{label}</span>
        {caption ? (
          <span className="mt-0.5 block text-body leading-body text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">
            {caption}
          </span>
        ) : null}
      </span>
      <ChevronRight size={16} aria-hidden className="shrink-0 text-[color:var(--color-text-quaternary)]" />
    </button>
  );
}
