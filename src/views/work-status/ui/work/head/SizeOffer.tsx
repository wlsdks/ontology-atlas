import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenTerminal } from '@/features/terminal';
import { cn } from '@/shared/lib/cn';
import { requestSettingsOpen } from '@/shared/lib/keyboard/surface-requests';
import { keepTerminalChoice, terminalTextSize } from '@/shared/lib/preferences/terminal-preferences';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Button } from '@/shared/ui/controls/button';
import { IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** `here`: that terminal alone has the size. `everywhere`: every terminal has it, and before it was `before`. */
type Said = { of: OpenTerminal; size: number } & ({ is: 'here' | 'notSaved' } | { is: 'everywhere'; before: number });

/**
 * After a terminal's text was made larger or smaller by its key: one press gives every terminal the size, and
 * the same place then takes that back. It leaves at the next key typed there, or once that terminal is out of sight.
 */
export function SizeOffer({ agent, plain }: { agent: OpenTerminal | null; plain: OpenTerminal | null }) {
  const t = useTranslations('settingsGathered.terminal');
  const kept = useTranslations('settingsGathered.kept');
  const keep = useTranslations('workStatus.startWork.keep');
  const [said, setSaid] = useState<Said | null>(null);
  if (said && said.of !== agent && said.of !== plain) setSaid(null);

  useEffect(() => {
    const stops = [agent, plain].flatMap((of) => {
      if (!of) return [];
      return [
        of.onResizedText(() => setSaid(of.textSize() === terminalTextSize.read() ? null : { of, size: of.textSize(), is: 'here' })),
        of.onKeyTyped(() => setSaid((now) => (now?.of === of ? null : now))),
      ];
    });
    return () => stops.forEach((stop) => stop());
  }, [agent, plain]);
  // Settings may give every terminal a size of its own while this stands.
  const size = terminalTextSize.use();
  if (said && (said.is === 'everywhere' ? size !== said.size : size === said.size)) setSaid(null);

  if (!said) return null;
  const { of, is } = said;
  const keepEverywhere = () => {
    const before = terminalTextSize.read();
    setSaid(keepTerminalChoice(terminalTextSize, said.size) ? { of, size: said.size, is: 'everywhere', before } : { of, size: said.size, is: 'notSaved' });
  };
  const undo = (before: number) => {
    if (!keepTerminalChoice(terminalTextSize, before)) return setSaid({ of, size: said.size, is: 'notSaved' });
    // The key had made this one larger before the press did it for all.
    of.setTextSize(said.size);
    setSaid({ of, size: said.size, is: 'here' });
  };
  return (
    // A press by pointer leaves the keyboard in the terminal.
    <div role="status" data-testid="work-text-size" onMouseDown={(event) => event.preventDefault()} className={cn('motion-swap-in flex h-8 items-center rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] pl-3 pr-px whitespace-nowrap [&>button]:flex-none', is === 'notSaved' ? 'min-w-0' : 'flex-none')}>
      {/* Only the long sentence gives way in a narrow window, before its button. */}
      <span key={is} title={is === 'notSaved' ? kept('notSaved') : undefined} className="motion-swap-in truncate text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]">
        {is === 'notSaved' ? kept('notSaved') : t(is === 'here' ? 'sizeHere' : 'sizeDone', { size: said.size })}
      </span>
      {/* One button through both, so that a keyboard that pressed it stays on it. */}
      <Button variant="ghost" size="xs" data-testid={is === 'everywhere' ? 'work-text-size-undo' : 'work-text-size-everywhere'} onClick={() => (is === 'everywhere' ? undo(said.before) : keepEverywhere())}>
        {is === 'everywhere' ? keep('undo') : t('sizeEverywhere')}
      </Button>
      <IconButton size="md" label={keep('open')} data-testid="work-text-size-settings" onClick={() => requestSettingsOpen({ settingId: 'terminal-text-size' })}>
        <AtlasIcon name="settings" size={ICON_SIZE.md} />
      </IconButton>
    </div>
  );
}
