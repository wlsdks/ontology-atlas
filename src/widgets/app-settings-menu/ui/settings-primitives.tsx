import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import type { AtlasIconName } from '@/shared/ui/atlas-icon/atlas-glyphs';
import { useNavigate } from '@tanstack/react-router';
import { cn } from '@/shared/lib/cn';
import { MOTION, MOTION_EASE } from '@/shared/motion';
import { controlClass } from '@/shared/ui/control-class';
import { Chip, IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { withRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { settingsEntryOf } from '../model/catalog';
import type { SettingId } from '../model/catalog/settings-catalog-entry';
import { useSettingChanged } from '../model/setting-preference';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

export const DETAIL_TOGGLE_CHIP =
  'justify-self-start border-[color:var(--color-border-soft)] hover:border-[color:var(--color-border-strong)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

export const RESET_LINK_INK = 'justify-self-start hover:text-[color:var(--color-text-primary)]';

export const SETTINGS_SECTION_LABEL =
  'font-mono text-label font-[var(--font-weight-signature)] uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-tertiary)]';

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
  let timer = 0;
  const clear = () => {
    window.clearTimeout(timer);
    animation?.cancel();
    row.removeAttribute(SETTING_LANDED_ATTRIBUTE);
  };
  const tint = getComputedStyle(row).getPropertyValue(LANDING_TINT_TOKEN).trim();
  if (typeof row.animate !== 'function' || tint === '') {
    timer = window.setTimeout(clear, total);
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

function useSettingChangedById(settingId: SettingId | undefined): boolean {
  return useSettingChanged(settingId === undefined ? undefined : settingsEntryOf(settingId)?.preference);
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

function ResetButton({ settingId, label }: { settingId: SettingId; label: string }) {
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
        flushSync(() => settingsEntryOf(settingId)?.preference?.reset());
        // The button leaves with the changed state, so focus moves to the row's control, now redrawn.
        if (row) settingRowFocusTarget(row)?.focus({ preventScroll: true });
      }}
    >
      <RotateCcw size={ICON_SIZE.md} aria-hidden />
    </IconButton>
  );
}

/** "Changed" beside a row's label while its value differs from the default; nothing otherwise. */
export function SettingChangedMark({ settingId }: { settingId?: SettingId }) {
  return useSettingChangedById(settingId) ? <ChangedMark /> : null;
}

/** The row's reset to its default, shown only while the value differs from it. */
export function SettingResetButton({ settingId, label }: { settingId?: SettingId; label: string }) {
  const changed = useSettingChangedById(settingId);
  return changed && settingId !== undefined ? <ResetButton settingId={settingId} label={label} /> : null;
}

/** The mark and the reset together, for a row whose label and control share one line. */
export function SettingChangeControls({
  settingId,
  label,
  className,
}: {
  settingId?: SettingId;
  label: string;
  className?: string;
}) {
  const changed = useSettingChangedById(settingId);
  if (!changed || settingId === undefined) return null;
  return (
    <span className={cn('flex shrink-0 items-center gap-2', className)}>
      <ChangedMark />
      <ResetButton settingId={settingId} label={label} />
    </span>
  );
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
  settingId?: SettingId;
}) {
  const hasMarkSlot = icon !== undefined;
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
          <SettingChangedMark settingId={settingId} />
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
        {captionsByChoice ? (
          <span className="flex min-w-7 justify-end"><SettingResetButton settingId={settingId} label={label} /></span>
        ) : (
          <SettingResetButton settingId={settingId} label={label} />
        )}
        {control}
      </div>
    </div>
  );
}

export function Slider({
  label,
  value,
  range,
  format,
  onChange,
  testId,
  settingId,
}: {
  label: string;
  value: number;
  range: { min: number; max: number; step: number };
  format: (v: number) => string;
  onChange: (v: number) => void;
  testId: string;
  settingId?: SettingId;
}) {
  const filled = ((value - range.min) / (range.max - range.min)) * 100;
  return (
    <label className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-2 py-2 sm:flex" data-setting-id={settingId}>
      <span className="col-span-2 shrink-0 text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] sm:w-28">{label}</span>
      <input
        type="range"
        data-testid={testId}
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          background: `linear-gradient(to right, var(--color-indigo-accent) ${filled}%, var(--color-overlay-3) ${filled}%)`,
        }}
        className="h-1 w-full min-w-0 flex-1 cursor-pointer appearance-none rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] sm:w-auto [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[color:var(--color-indigo-accent)]"
      />
      <span className="w-12 shrink-0 text-right font-mono text-label text-[color:var(--color-text-tertiary)]">
        {format(value)}
      </span>
    </label>
  );
}

export function Choice<T extends string | boolean>({
  label,
  value,
  options,
  onChange,
  testId,
  optionTestId,
  settingId,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  testId: string;
  optionTestId?: (value: T) => string;
  settingId?: SettingId;
}) {
  return (
    <div className="flex min-h-11 flex-col items-stretch gap-3 px-2 py-2 sm:flex-row sm:items-center" data-setting-id={settingId}>
      <span className="shrink-0 text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] sm:w-28">{label}</span>
      <SegmentedControl
        ariaLabel={label}
        value={value}
        onChange={onChange}
        options={options.map((option) => ({
          value: option.value,
          label: option.label,
          testId: optionTestId?.(option.value),
        }))}
        testId={testId}
      />
      <SettingChangeControls settingId={settingId} label={label} className="justify-end sm:ml-auto" />
    </div>
  );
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

const ARM_MS = 3000;
const CONFIRM_GUARD_MS = 400;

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
        className: 'min-h-14 gap-3 px-4 py-3',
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

export function ArmedChip({
  label,
  armedLabel,
  onConfirm,
  testId,
  ariaLabel,
}: {
  label: string;
  armedLabel: string;
  onConfirm: () => void | Promise<void>;
  testId: string;
  ariaLabel?: string;
}) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<number | null>(null);
  const armedAt = useRef(0);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  return (
    <Chip
      size="lg"
      tone={armed ? 'danger' : 'secondary'}
      hoverInk={armed ? 'none' : 'strong'}
      hoverBorder={armed ? 'none' : 'strong'}
      data-testid={testId}
      aria-label={ariaLabel ? `${ariaLabel} · ${armed ? armedLabel : label}` : undefined}
      onClick={() => {
        if (!armed) {
          armedAt.current = Date.now();
          setArmed(true);
          timer.current = window.setTimeout(() => setArmed(false), ARM_MS);
          return;
        }
        if (Date.now() - armedAt.current < CONFIRM_GUARD_MS) return;
        if (timer.current !== null) window.clearTimeout(timer.current);
        setArmed(false);
        void onConfirm();
      }}
      className={cn(
        'shrink-0 border-[color:var(--color-border-soft)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset',
        armed ? 'border-[color:var(--color-danger-a32)] hover:bg-[color:var(--color-danger-a10)]' : null,
      )}
    >
      {armed ? armedLabel : label}
    </Chip>
  );
}
