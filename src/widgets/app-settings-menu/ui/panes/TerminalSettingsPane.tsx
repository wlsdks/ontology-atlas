import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { hasFont, themeNamed } from '@/features/terminal';
import { cn } from '@/shared/lib/cn';
import { useRovingRadioGroup } from '@/shared/lib/keyboard/use-roving-radio-group';
import {
  FONT_NAMES,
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
import type { SettingId } from '@/shared/lib/settings/settings-entry';
import { NumberStepper } from '@/shared/ui/fields/number-stepper';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { SettingChangedMark } from '@/shared/ui/settings/setting-change';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { LABEL, preferenceOf, Row, useTerminalChoices } from '../pane-settings/terminal-choice';
import { MORE_SETTINGS, TerminalMore } from '../pane-settings/TerminalMore';
import { TerminalPreview } from '../pane-settings/TerminalPreview';

/** Each font's name in its own letters; the wider two stand a step smaller beside D2Coding. */
const FONT_LABEL: Readonly<Record<TerminalFont, string>> = {
  d2coding: "font-[family-name:'Terminal_D2Coding']",
  'jetbrains-mono': "text-code font-[family-name:'JetBrains_Mono_Variable']",
  menlo: 'text-code font-[family-name:Menlo]',
};

/** How every terminal looks and what selecting does, beside a terminal that shows it. The menu hands in its own head, so that this file asks for none of the menu's code. */
export default function TerminalSettingsPane({ head, landsOn }: { head: ReactNode; landsOn: SettingId | null }) {
  const t = useTranslations('settingsGathered.terminal');
  const gathered = useTranslations('settingsGathered');
  const look = useTranslations('settingsGathered.terminal.look');
  const [theme, font, size, copies] = [terminalTheme.use(), terminalFont.use(), terminalTextSize.use(), terminalCopyOnSelect.use()];
  const choices = useTerminalChoices();
  const { keep, reset, refusal } = choices;
  const { colours } = themeNamed(theme);


  return (
    <div data-testid="terminal-settings" className="flex min-h-0 min-w-0 flex-1">
      <div data-testid="terminal-choices" className="flex w-82 flex-none flex-col gap-5 overflow-y-auto bg-[color:var(--color-elevated)] px-5 pt-6 pb-3 shadow-[inset_-1px_0_var(--color-border-soft)] max-[1100px]:w-75 max-[1100px]:px-4">
        {head}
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
        <TerminalMore choices={choices} font={font} size={size} isOpenAtFirst={MORE_SETTINGS.some((id) => id === landsOn)} />
      </div>
      <div data-testid="terminal-stage" className="flex min-w-0 flex-1 flex-col" style={{ backgroundColor: colours.ground }}>
        {/* The band ends 2px early, because the terminal's own padding is that much more than the drawing's. */}
        <p className="h-12.5 flex-none px-6 pt-6.5 text-label leading-label" style={{ color: colours.brightBlack }}>{t('preview')}</p>
        <TerminalPreview name={t('preview')} />
      </div>
    </div>
  );
}

/** A label over a control as wide as the column. */
function Group({ settingId, label, reset, children }: { settingId: SettingId; label: string; reset: ReactNode; children: ReactNode }) {
  return (
    <div data-setting-id={settingId}>
      <div className="mb-1 flex h-7 items-center gap-2">
        <span className={LABEL}>{label}</span>
        <SettingChangedMark preference={preferenceOf(settingId)} />
        <span className="-mr-1.5 ml-auto flex">{reset}</span>
      </div>
      {children}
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
