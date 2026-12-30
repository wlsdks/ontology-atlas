import { useEffect, useRef } from 'react';
import { Search } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { CloseButton } from '@/shared/ui/controls/close-button';

const MOST_DIGITS = 5;
const taken = (text: string) => (/^\d+$/.test(text) ? text.slice(0, MOST_DIGITS) : text);

/** Finds a port by its number and a server, an app or a worktree by its name. It stays while the list under it scrolls. */
export function PortField({ text, onText, onDown }: { text: string; onText: (text: string) => void; onDown: () => void }) {
  const t = useTranslations('thisComputer.ports');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Arrows walk along the tabs, and the walk goes on past this one.
    if (!document.activeElement?.matches('[role="tab"]:focus-visible')) field.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="sticky top-0 z-10 flex-none bg-[color:var(--color-canvas)]">
      <div className="relative flex h-10 items-center rounded-panel border border-[color:var(--color-border-strong)] bg-(--frame-canvas) focus-within:border-[color:var(--color-indigo-focus-ring)]">
        <Search aria-hidden className="pointer-events-none absolute left-4 size-4 text-[color:var(--color-text-tertiary)]" />
        <input
          ref={field} data-testid="ports-field" type="text" autoComplete="off" spellCheck={false}
          aria-label={t('field')} placeholder={t('find')} value={text}
          onChange={(event) => onText(taken(event.target.value))}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              onDown();
            } else if (event.key === 'Escape' && text !== '') {
              event.stopPropagation();
              onText('');
            }
          }}
          className={cn('h-full min-w-0 flex-1 rounded-panel bg-transparent pl-10.5 pr-12 text-body-lg leading-body-lg text-[color:var(--color-text-primary)] outline-none placeholder:text-[color:var(--color-text-tertiary)]', /^\d/.test(text) && 'font-terminal text-terminal')}
        />
        {text === '' ? null : (
          <CloseButton label={t('clear')} data-testid="ports-clear" className="absolute right-1.5" onClick={() => {
            onText('');
            field.current?.focus({ preventScroll: true });
          }} />
        )}
      </div>
    </div>
  );
}
