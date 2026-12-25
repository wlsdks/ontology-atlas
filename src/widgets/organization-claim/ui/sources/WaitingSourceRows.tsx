import { useMemo, useState } from 'react';
import { Check, Inbox } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSourceName } from '@/shared/lib/organization/use-source-name';
import { controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useNoteWords } from '../../model/use-note-words';

/** Where a source stands in a reading: read, for the next one, or neither said yet. */
type SourceState = 'read' | 'next' | 'waits';

/** What a source is called: a file by its name; a note typed by hand by its first words, with its day after them. */
function SourceWords({ source, words }: { source: string; words: string | undefined }) {
  const { name, file } = useSourceName()(source);
  return (
    <>
      {words ? <span data-testid="organization-waiting-words" className="min-w-0 truncate">{words}</span> : null}
      <span className={cn('text-label leading-label', file ? 'min-w-0 truncate font-mono' : 'flex-none tabular-nums text-[color:var(--color-text-tertiary)]')}>{name}</span>
    </>
  );
}

/** A few waiting sources in one line, each opening as the rows do. */
export function WaitingSourceNames({ rootPath, sources, label, onOpen }: { rootPath: string | null; sources: readonly string[]; label: string; onOpen: (path: string) => void }) {
  const noteWords = useNoteWords(rootPath, sources);
  return (
    <ul aria-label={label} className="flex min-w-0 items-center gap-4">
      {sources.map((source) => (
        <li key={source} className="min-w-0">
          <button
            type="button"
            title={source}
            data-testid="organization-waiting-source"
            data-source={source}
            onClick={() => onOpen(source)}
            className={controlClass({ shape: 'link', size: 'md', tone: 'default', hoverInk: 'strong', className: 'max-w-56 min-w-0 gap-1.5 text-left' })}
          >
            <SourceWords source={source} words={noteWords.get(source)} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Sources no agent has read yet; a press opens one to be read inside the app.
 */
export function WaitingSourceRows({ rootPath, sources, label, onOpen, stateOf, shown = 5, isNew, className }: {
  rootPath: string | null;
  sources: readonly string[];
  /** What the list is, for a reader that does not see its heading. */
  label: string;
  onOpen: (path: string) => void;
  /** Marks each source while a reading runs; none is marked without it. */
  stateOf?: (source: string) => SourceState;
  /** Rows drawn before the rest fold under "Show all". */
  shown?: number;
  /** The rows that came while the list stood fade in. */
  isNew?: (source: string) => boolean;
  className?: string;
}) {
  const t = useTranslations('organization');
  const [allShown, setAllShown] = useState(false);
  const drawn = useMemo(() => (allShown ? sources : sources.slice(0, shown)), [allShown, shown, sources]);
  const noteWords = useNoteWords(rootPath, drawn);
  return (
    <div className={cn('flex min-w-0 flex-col items-start', className)}>
      <ul aria-label={label} className="flex w-full min-w-0 flex-col">
        {drawn.map((source) => {
          const state = stateOf?.(source);
          return (
          <li key={source} className={cn('min-w-0', isNew?.(source) && 'motion-row-in')}>
            <button
              type="button"
              title={source}
              data-testid="organization-waiting-source"
              data-source={source}
              data-source-state={state}
              onClick={() => onOpen(source)}
              className={cn(controlClass({ shape: 'row', size: 'md', tone: state && state !== 'read' ? 'default' : 'secondary', hoverSurface: 'lift', hoverInk: 'strong' }), 'w-full min-w-0 text-left')}
            >
              <Inbox size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
              <SourceWords source={source} words={noteWords.get(source)} />
              {state === 'read' || state === 'next' ? (
                <span className="ml-auto flex flex-none items-center gap-1.5 pl-3 text-label leading-label text-[color:var(--color-text-tertiary)]">
                  {state === 'read' ? <Check size={ICON_SIZE.md} aria-hidden /> : null}
                  {t(state === 'read' ? 'start.read' : 'start.readNext')}
                </span>
              ) : null}
            </button>
          </li>
          );
        })}
      </ul>
      {sources.length > shown ? (
        <button
          type="button"
          data-testid="organization-waiting-show-all"
          aria-expanded={allShown}
          onClick={() => setAllShown((open) => !open)}
          className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'mx-2.5 mt-1 text-label tabular-nums' })}
        >
          {allShown ? t('start.showFewer') : t('start.showAll', { count: sources.length })}
        </button>
      ) : null}
    </div>
  );
}
