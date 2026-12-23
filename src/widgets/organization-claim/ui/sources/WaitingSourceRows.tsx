import { useMemo, useState } from 'react';
import { Inbox } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSourceName } from '@/shared/lib/organization/use-source-name';
import { controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useNoteWords } from '../../model/use-note-words';

/** Rows drawn before the rest fold under "Show all". */
const ROWS_SHOWN = 5;

/**
 * Sources no agent has read yet; a press opens one to be read inside the app. A file goes by its
 * name; a note typed by hand by its first words, with its day after them.
 */
export function WaitingSourceRows({ rootPath, sources, label, onOpen, className }: {
  rootPath: string | null;
  sources: readonly string[];
  /** What the list is, for a reader that does not see its heading. */
  label: string;
  onOpen: (path: string) => void;
  className?: string;
}) {
  const t = useTranslations('organization');
  const [allShown, setAllShown] = useState(false);
  const shown = useMemo(() => (allShown ? sources : sources.slice(0, ROWS_SHOWN)), [allShown, sources]);
  const nameOf = useSourceName();
  const noteWords = useNoteWords(rootPath, shown);
  return (
    <div className={cn('flex min-w-0 flex-col items-start', className)}>
      <ul aria-label={label} className="flex w-full min-w-0 flex-col">
        {shown.map((source) => {
          const { name, file } = nameOf(source);
          const words = noteWords.get(source);
          return (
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
              {words ? <span data-testid="organization-waiting-words" className="min-w-0 flex-1 truncate">{words}</span> : null}
              <span className={cn('text-label leading-label', file ? 'min-w-0 truncate font-mono' : 'flex-none tabular-nums text-[color:var(--color-text-tertiary)]')}>{name}</span>
            </button>
          </li>
          );
        })}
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
