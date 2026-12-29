import { useId, type KeyboardEvent, type Ref } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { WikiChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { MiddleCutName } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { Link } from '@/shared/ui/routing/link';
import { CONNECT_STAGE_LINK_CLASS } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { Words } from './Words';
import { shortPath, wrapOf, type WikiWords } from './use-wiki-words';

const MOST_LETTERS = 20;
const NAME_END = 9;

/** The columns of the page: how much of the code, why, when, and the mark of an opened row. */
export const PART_COLUMNS = 'grid grid-cols-[132px_minmax(0,1fr)_auto_14px] gap-x-7 @max-[900px]/wiki:grid-cols-[120px_minmax(0,1fr)_auto_14px] @max-[900px]/wiki:gap-x-5';
/** A row that is pressed whole: its wash and its ring stand out past the words on both sides. */
export const PART_ROW_PRESS = '-mx-3 w-[calc(100%+1.5rem)] rounded-chip px-3 text-left outline-none transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
export const PART_LINES = 'whitespace-nowrap text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]';
const LEAST_BAR = 3;
const QUIET = 'text-[color:var(--color-text-tertiary)]';

/** One change of a part: how many of its lines stand, what it is called, why it was made, and, open, all it said. */
export function ChangeRow({ change, most, isOpen, onTurn, words, ref }: {
  change: WikiChange;
  /** The lines of the largest change on the page. */
  most: number;
  isOpen: boolean;
  onTurn: () => void;
  words: WikiWords;
  ref?: Ref<HTMLButtonElement>;
}) {
  const t = useTranslations('wikiParts.part');
  const id = useId();
  const file = words.mostIn(change.files);
  const close = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !isOpen) return;
    event.preventDefault();
    event.stopPropagation();
    onTurn();
    (event.currentTarget.querySelector('button') as HTMLElement | null)?.focus();
  };
  return (
    <div data-testid="wiki-change" data-commit={change.commit} onKeyDown={close} className="border-t border-[color:var(--color-divider)]">
      <button ref={ref} type="button" aria-expanded={isOpen} aria-controls={id} onClick={onTurn} className={cn(PART_COLUMNS, PART_ROW_PRESS, 'items-start pt-3.5', isOpen ? 'pb-1.5' : 'pb-4')}>
        <span data-testid="wiki-change-lines" className="min-w-0">
          <span className={cn('block', PART_LINES)}>{t('lines', { count: change.lines })}</span>
          <span aria-hidden className="mt-[7px] block h-1 rounded-micro bg-[color:var(--color-text-quaternary)] opacity-(--opacity-stepped-back)" style={{ width: `${Math.max(LEAST_BAR, (change.lines / most) * 100)}%` }} />
        </span>
        <span className="min-w-0 max-w-160 text-pretty text-body-lg leading-body-lg">
          <span className={cn('block font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', wrapOf(change.title))}><Words text={change.title} /></span>
          {change.lead !== '' && !isOpen ? <span className={cn('mt-0.5 line-clamp-3 text-[color:var(--color-text-secondary)]', wrapOf(change.lead))}><Words text={change.lead} /></span> : null}
        </span>
        <span className={cn('flex flex-col items-end text-body leading-body', QUIET)}>
          <span className="whitespace-nowrap tabular-nums">{words.day(change.committedAt)}</span>
          {file && !isOpen ? <MiddleCutName path={file} keepEnd={NAME_END} wholeUpTo={MOST_LETTERS} isSaidAround testId="wiki-change-file" className="mt-0.5 max-w-44 font-mono text-code leading-code @max-[900px]/wiki:hidden" /> : null}
        </span>
        <ChevronDown aria-hidden size={ICON_SIZE.md} className={cn('mt-1', QUIET, isOpen && 'rotate-180')} />
      </button>
      <RowDisclosure open={isOpen} id={id} className="ml-40 pb-4 @max-[900px]/wiki:ml-35">
        <Said paragraphs={change.paragraphs} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-0.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
          {change.files.map(({ path, lines }) => (
            <div key={path} className="contents">
              <dt title={path} className="min-w-0 font-mono text-code leading-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{shortPath(path)}</dt>
              <dd className="tabular-nums">{t('lines', { count: lines })}</dd>
            </div>
          ))}
        </dl>
        {change.moreFiles > 0 ? <p className="mt-0.5 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('files', { count: change.moreFiles })}</p> : null}
        <p className="mt-3.5 flex items-baseline gap-2.5">
          <Link to="/$locale/git/" search={{ tab: 'history', commit: change.commit }} data-testid="wiki-change-git" className={CONNECT_STAGE_LINK_CLASS}>{t('git')}</Link>
          <code className="font-mono text-code leading-code text-[color:var(--color-text-tertiary)]">{change.commit.slice(0, 9)}</code>
        </p>
      </RowDisclosure>
    </div>
  );
}

const BULLET = /^[-*•]\s+/;

/** The words of a commit as they were written: its lists stay lists, and `code` stands in mono. */
function Said({ paragraphs }: { paragraphs: readonly string[] }) {
  if (paragraphs.length === 0) return null;
  return (
    <div data-testid="wiki-change-said" className="mb-3.5 max-w-160 space-y-2.5 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
      {paragraphs.map((text, at) =>
        BULLET.test(text) ? (
          <p key={at} className={cn("relative pl-4 before:absolute before:left-1 before:content-['•']", wrapOf(text))}><Words text={text.replace(BULLET, '')} /></p>
        ) : (
          <p key={at} className={wrapOf(text)}><Words text={text} /></p>
        ),
      )}
    </div>
  );
}
