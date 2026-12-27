import { useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { hasFont, themeNamed } from '@/features/terminal';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import {
  FONT_NAMES,
  keepTerminalChoice,
  TERMINAL_FONTS,
  TERMINAL_TEXT_SIZES,
  TERMINAL_THEMES,
  terminalCopyOnSelect,
  terminalFont,
  terminalTextSize,
  terminalTheme,
  type TerminalFont,
  type TerminalThemeName,
} from '@/shared/lib/preferences/terminal-preferences';
import { useSettingChanged } from '@/shared/lib/settings/setting-preference';
import type { SettingId } from '@/shared/lib/settings/settings-entry';
import { NumberStepper } from '@/shared/ui/fields/number-stepper';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { SettingResetButton } from '@/shared/ui/settings/setting-change';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { settingsEntryOf } from '../../model/catalog';
import { TerminalPreview } from '../pane-settings/TerminalPreview';
import { SettingChangedMark, SettingsPaneHead } from '../settings-primitives';

const LABEL = 'text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]';

/** A preference as this pane writes it. */
interface Choice<V> {
  readonly fallback: V;
  read(): V;
  write(value: V): void;
}

/** Each font's name in its own letters; the wider two stand a step smaller beside D2Coding. */
const FONT_LABEL: Readonly<Record<TerminalFont, string>> = {
  d2coding: "font-[family-name:'Terminal_D2Coding']",
  'jetbrains-mono': "text-code font-[family-name:'JetBrains_Mono_Variable']",
  menlo: 'text-code font-[family-name:Menlo]',
};

/** How every terminal looks and what selecting does, beside a terminal that shows it. */
export default function TerminalSettingsPane() {
  const t = useTranslations('settingsGathered.terminal');
  const gathered = useTranslations('settingsGathered');
  const look = useTranslations('workStatus.startWork.look');
  const section = useTranslations('nav.settingsMenu.section');
  const [notKept, setNotKept] = useState<SettingId | null>(null);
  const [theme, font, size, copies] = [terminalTheme.use(), terminalFont.use(), terminalTextSize.use(), terminalCopyOnSelect.use()];
  const { colours } = themeNamed(theme);

  const keep = <V,>(id: SettingId, preference: Choice<V>, value: V) => setNotKept(keepTerminalChoice(preference, value) ? null : id);
  const reset = <V,>(id: SettingId, preference: Choice<V>, label: string) => <Reset settingId={id} label={label} onReset={() => keep(id, preference, preference.fallback)} />;
  const refusal = (id: SettingId) => (notKept === id ? <p role="alert" className="mt-1.5 text-body text-[color:var(--color-text-primary)]">{gathered('kept.notSaved')}</p> : null);

  return (
    <div data-testid="terminal-settings" className="flex min-h-0 min-w-0 flex-1">
      <div data-testid="terminal-choices" className="flex w-82 flex-none flex-col gap-5 overflow-y-auto bg-[color:var(--color-elevated)] px-5 pt-6 pb-3 shadow-[inset_-1px_0_var(--color-border-soft)] max-[1100px]:w-75 max-[1100px]:px-4">
        <SettingsPaneHead testId="app-settings-pane-head" title={section('terminal')} description={t('lead')} />
        <Group settingId="terminal-theme" label={look('color')} reset={reset('terminal-theme', terminalTheme, look('color'))}>
          <ThemeStrips value={theme} label={look('color')} nameOf={(name) => look(`theme.${name}`)} onChoose={(next) => keep('terminal-theme', terminalTheme, next)} />
          {refusal('terminal-theme')}
        </Group>
        <Group settingId="terminal-font" label={look('font')} reset={reset('terminal-font', terminalFont, look('font'))}>
          <SegmentedControl
            ariaLabel={look('font')}
            testId="terminal-font"
            size="lg"
            fill
            className="[&>button]:flex-auto [&>button]:px-1.5"
            value={font}
            options={TERMINAL_FONTS.map((value) => ({ value, label: <span className={FONT_LABEL[value]}>{FONT_NAMES[value]}</span>, testId: `terminal-font-${value}` }))}
            onChange={(next) => keep('terminal-font', terminalFont, next)}
          />
          {hasFont(font) ? null : <p data-testid="terminal-font-missing" className="mt-1.5 text-body text-[color:var(--color-text-secondary)]">{t('fontMissing', { font: FONT_NAMES[font] })}</p>}
          {refusal('terminal-font')}
        </Group>
        <div>
          <Row settingId="terminal-text-size" label={look('size')} reset={reset('terminal-text-size', terminalTextSize, look('size'))} refusal={refusal('terminal-text-size')}>
            <NumberStepper
              testId="terminal-text-size"
              ariaLabel={look('size')}
              value={size}
              valueText={`${size} px`}
              min={TERMINAL_TEXT_SIZES.smallest}
              max={TERMINAL_TEXT_SIZES.largest}
              decreaseLabel={look('smaller')}
              increaseLabel={look('larger')}
              onChange={(next) => keep('terminal-text-size', terminalTextSize, next)}
            />
          </Row>
          <Row settingId="terminal-copy-on-select" label={t('copyOnSelect')} note={t('copyOnSelectNote')} reset={reset('terminal-copy-on-select', terminalCopyOnSelect, t('copyOnSelect'))} refusal={refusal('terminal-copy-on-select')}>
            <SegmentedControl
              ariaLabel={t('copyOnSelect')}
              testId="terminal-copy-on-select"
              value={copies}
              options={[{ value: true, label: gathered('on') }, { value: false, label: gathered('off') }]}
              onChange={(next) => keep('terminal-copy-on-select', terminalCopyOnSelect, next)}
            />
          </Row>
        </div>
      </div>
      <div data-testid="terminal-stage" className="flex min-w-0 flex-1 flex-col" style={{ backgroundColor: colours.ground }}>
        {/* The band ends 2px early, because the terminal's own padding is that much more than the drawing's. */}
        <p className="h-12.5 flex-none px-6 pt-6.5 text-label leading-label" style={{ color: colours.brightBlack }}>{t('preview')}</p>
        <TerminalPreview name={t('preview')} />
      </div>
    </div>
  );
}

function Reset({ settingId, label, onReset }: { settingId: SettingId; label: string; onReset: () => void }) {
  const preference = settingsEntryOf(settingId)?.preference;
  return <SettingResetButton settingId={settingId} label={label} preference={preference && { ...preference, reset: onReset }} />;
}

/** A label over a control as wide as the column. */
function Group({ settingId, label, reset, children }: { settingId: SettingId; label: string; reset: ReactNode; children: ReactNode }) {
  return (
    <div data-setting-id={settingId}>
      <div className="mb-1 flex h-7 items-center gap-2">
        <span className={LABEL}>{label}</span>
        <SettingChangedMark settingId={settingId} />
        <span className="-mr-1.5 ml-auto flex">{reset}</span>
      </div>
      {children}
    </div>
  );
}

/** A label beside its control. The column has no room for the word there, so a changed value is a dot. */
function Row({ settingId, label, note, reset, refusal, children }: { settingId: SettingId; label: string; note?: string; reset: ReactNode; refusal: ReactNode; children: ReactNode }) {
  const sheet = useTranslations('settingsSheet');
  const isChanged = useSettingChanged(settingsEntryOf(settingId)?.preference);
  return (
    <div data-setting-id={settingId}>
      <div className={cn('flex items-center gap-2', note ? 'min-h-13 py-1' : 'min-h-10')}>
        <div className="min-w-0 flex-1">
          <span className={LABEL}>{label}</span>
          {isChanged ? <span data-setting-changed role="img" aria-label={sheet('changed')} className="ml-1.5 inline-block size-1.5 rounded-full bg-[color:var(--color-text-secondary)] align-middle" /> : null}
          {note ? <span className="block text-body text-[color:var(--color-text-tertiary)]">{note}</span> : null}
        </div>
        {reset}
        {children}
      </div>
      {refusal}
    </div>
  );
}

/** Each theme on its own ground, with the green and the red its changed lines have. The chosen one runs into the preview. */
function ThemeStrips({ value, label, nameOf, onChoose }: { value: TerminalThemeName; label: string; nameOf: (name: TerminalThemeName) => string; onChoose: (name: TerminalThemeName) => void }) {
  const group = useRovingRadioGroup({ value, values: TERMINAL_THEMES, onChange: onChoose });
  return (
    <div {...group.groupProps} aria-label={label} className="grid gap-1">
      {TERMINAL_THEMES.map((name, index) => {
        const item = group.itemProps(index);
        const isChosen = item['aria-checked'];
        const { ground, foreground, green, red } = themeNamed(name).colours;
        return (
          <button
            key={name}
            {...item}
            type="button"
            data-testid={`terminal-theme-${name}`}
            style={{ backgroundColor: ground, color: foreground }}
            className={cn(
              'flex h-9 items-center gap-3 border border-[color:var(--color-border-soft)] pl-3.5 text-left text-body focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
              isChosen
                ? 'w-[calc(100%+20px)] rounded-l-chip border-r-0 pr-8.25 font-[var(--font-weight-emphasis)] max-[1100px]:w-[calc(100%+16px)] max-[1100px]:pr-7.25'
                : 'w-full rounded-chip pr-3 hover:border-[color:var(--color-border-strong)]',
            )}
          >
            <span className="grid size-3.5 flex-none place-items-center">{isChosen ? <Check size={ICON_SIZE.md} aria-hidden /> : null}</span>
            {nameOf(name)}
            <span aria-hidden className="ml-auto whitespace-pre font-terminal text-terminal font-normal"><span style={{ color: green }}>+</span> <span style={{ color: red }}>-</span></span>
          </button>
        );
      })}
    </div>
  );
}
