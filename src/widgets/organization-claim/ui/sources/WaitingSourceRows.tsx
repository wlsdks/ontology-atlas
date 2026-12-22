import { useState } from 'react';
import { Inbox } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** Rows drawn before the rest fold under "Show all". */
const ROWS_SHOWN = 5;

/** Sources no agent has read yet, by file name; a press opens one to be read inside the app. */
export function WaitingSourceRows({ sources, label, onOpen, className }: {
  sources: readonly string[];
  /** What the list is, for a reader that does not see its heading. */
  label: string;
  onOpen: (path: string) => void;
  className?: string;
}) {
  const t = useTranslations('organization');
  const [allShown, setAllShown] = useState(false);
  const shown = allShown ? sources : sources.slice(0, ROWS_SHOWN);
  return (
    <div className={cn('flex min-w-0 flex-col items-start', className)}>
      <ul aria-label={label} className="flex w-full min-w-0 flex-col">
        {shown.map((source) => (
          <li key={source} className="min-w-0">
            <button
              type="button"
              title={source}
              data-testid="organization-waiting-source"
              data-source={source}
              onClick={() => onOpen(source)}
              className={cn(controlClass({ shape: 'row', size: 'md', tone: 'secondary', hoverSurface: 'lift', hoverInk: 'strong' }), 'w-full min-w-0 text-left')}
            >
              <Inbox size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
              <span className="min-w-0 truncate font-mono text-label leading-label">{source.split('/').pop()}</span>
            </button>
          </li>
        ))}
      </ul>
      {sources.length > ROWS_SHOWN ? (
        <button
          type="button"
          data-testid="organization-waiting-show-all"
          aria-expanded={allShown}
          onClick={() => setAllShown((open) => !open)}
          className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'mx-2 mt-1 text-label tabular-nums' })}
        >
          {allShown ? t('start.showFewer') : t('start.showAll', { count: sources.length })}
        </button>
      ) : null}
    </div>
  );
}
