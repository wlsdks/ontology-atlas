import { useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { isTightAsNormal } from '@/features/terminal';
import { cn } from '@/shared/lib/cn';
import {
  CURSOR_SHAPES,
  FONT_NAMES,
  LINE_SPACINGS,
  SCROLLBACK_LINES,
  terminalCursor,
  terminalCursorBlinks,
  terminalLineSpacing,
  terminalScrollback,
  type TerminalFont,
} from '@/shared/lib/preferences/terminal-preferences';
import { useChangedSettingIds } from '@/shared/lib/settings/setting-preference';
import { Button } from '@/shared/ui/controls/button';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { Select } from '@/shared/ui/fields/select';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { TERMINAL_CATALOG } from '../../model/catalog/terminal';
import { ChangedDot, Row, type TerminalChoices } from './terminal-choice';

export const MORE_SETTINGS = ['terminal-line-spacing', 'terminal-cursor', 'terminal-cursor-blinks', 'terminal-scrollback'] as const;
const MORE_CATALOG = TERMINAL_CATALOG.filter((entry) => MORE_SETTINGS.some((id) => id === entry.id));

/** Three words beside a label: the usual padding leaves a changed row no room for the label on one line. */
const CLOSE_CHOICES = '[&>button]:px-1.5';

/** Whether the letters of `font` leave tight lines no closer than normal ones; `false` until it is measured. */
function useTightAsNormal(font: TerminalFont, size: number): boolean {
  const [isSame, setIsSame] = useState(false);
  useEffect(() => {
    let isHere = true;
    void isTightAsNormal(font, size).then((same) => isHere && setIsSame(same));
    return () => {
      isHere = false;
    };
  }, [font, size]);
  return isSame;
}

/** What few people change, folded away each time the pane opens unless a search led to one of them. */
export function TerminalMore({ choices, font, size, isOpenAtFirst }: { choices: TerminalChoices; font: TerminalFont; size: number; isOpenAtFirst: boolean }) {
  const t = useTranslations('settingsGathered.terminal');
  const gathered = useTranslations('settingsGathered');
  const [isOpen, setIsOpen] = useState(isOpenAtFirst);
  const bodyId = useId();
  const hasChanges = useChangedSettingIds(MORE_CATALOG).length > 0;
  const { keep, reset, refusal } = choices;
  const [spacing, cursor, blinks, lines] = [terminalLineSpacing.use(), terminalCursor.use(), terminalCursorBlinks.use(), terminalScrollback.use()];
  const isTightAlready = useTightAsNormal(font, size);

  return (
    <div className="border-t border-[color:var(--color-divider)] pt-2.5">
      <Button variant="ghost" size="xs" data-testid="terminal-more" aria-expanded={isOpen} aria-controls={bodyId} onClick={() => setIsOpen(!isOpen)} className="-ml-3.25 gap-1.5 text-body font-normal text-[color:var(--color-text-secondary)]">
        <span>{t('more')}{hasChanges && !isOpen ? <ChangedDot /> : null}</span>
        <ChevronDown aria-hidden size={ICON_SIZE.md} className={cn('transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none', isOpen && 'rotate-180')} />
      </Button>
      <RowDisclosure open={isOpen} id={bodyId}>
        <Row isQuiet settingId="terminal-line-spacing" label={t('lineSpacing')} reset={reset('terminal-line-spacing', terminalLineSpacing, t('lineSpacing'))} refusal={refusal('terminal-line-spacing')}>
          <SegmentedControl
            ariaLabel={t('lineSpacing')}
            testId="terminal-line-spacing"
            className={CLOSE_CHOICES}
            value={spacing}
            options={LINE_SPACINGS.map((value) => ({ value, label: t(value) }))}
            onChange={(next) => keep('terminal-line-spacing', terminalLineSpacing, next)}
          />
        </Row>
        {spacing === 'tight' && isTightAlready ? <p data-testid="terminal-tight-as-normal" className="mt-0.5 mb-2 text-balance text-body text-[color:var(--color-text-tertiary)]">{t('tightAsNormal', { font: FONT_NAMES[font] })}</p> : null}
        <Row isQuiet settingId="terminal-cursor" label={t('cursor')} reset={reset('terminal-cursor', terminalCursor, t('cursor'))} refusal={refusal('terminal-cursor')}>
          <SegmentedControl
            ariaLabel={t('cursor')}
            testId="terminal-cursor"
            className={CLOSE_CHOICES}
            value={cursor}
            options={CURSOR_SHAPES.map((value) => ({ value, label: t(value) }))}
            onChange={(next) => keep('terminal-cursor', terminalCursor, next)}
          />
        </Row>
        <Row isQuiet settingId="terminal-cursor-blinks" label={t('blink')} reset={reset('terminal-cursor-blinks', terminalCursorBlinks, t('blink'))} refusal={refusal('terminal-cursor-blinks')}>
          <SegmentedControl
            ariaLabel={t('blink')}
            testId="terminal-cursor-blinks"
            value={blinks}
            options={[{ value: true, label: gathered('on') }, { value: false, label: gathered('off') }]}
            onChange={(next) => keep('terminal-cursor-blinks', terminalCursorBlinks, next)}
          />
        </Row>
        <p className="mt-0.5 mb-2 text-balance text-body text-[color:var(--color-text-tertiary)]">{t('cursorNote')}</p>
        {/* An open terminal is never cut shorter, so fewer lines hold from the next one. */}
        <Row isQuiet settingId="terminal-scrollback" label={t('scrollback')} note={lines < terminalScrollback.fallback ? t('fromNext') : t('scrollbackNote')} reset={reset('terminal-scrollback', terminalScrollback, t('scrollback'))} refusal={refusal('terminal-scrollback')}>
          <Select
            ariaLabel={t('scrollback')}
            data-testid="terminal-scrollback"
            size="md"
            value={String(lines)}
            options={SCROLLBACK_LINES.map((value) => ({ value: String(value), label: t('scrollbackLines', { lines: value }) }))}
            onChange={(next) => keep('terminal-scrollback', terminalScrollback, Number(next))}
          />
        </Row>
      </RowDisclosure>
    </div>
  );
}
