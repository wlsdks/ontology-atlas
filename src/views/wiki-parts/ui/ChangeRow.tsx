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

import { besideRow } from './CodeBesideWords';
import { Words } from './Words';
import { shortPath, wrapOf, type WikiWords } from './use-wiki-words';

const MOST_LETTERS = 20;
const NAME_END = 9;

/** One change of a part: what it is called, why it was made, and, open, all it said and where its lines stand. */
export function ChangeRow({ change, total, isOpen, isPointed, onTurn, words, ref }: {
  change: WikiChange;
  /** The lines of the whole part. */
  total: number;
  isOpen: boolean;
  isPointed: boolean;
  onTurn: () => void;
  words: WikiWords;
  ref?: Ref<HTMLButtonElement>;
}) {
  const t = useTranslations('wikiParts.part');
  const id = useId();
  const file = words.mostIn(change.files);
  const quiet = cn('transition-colors duration-[var(--motion-fast)]', isPointed ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]');
  const close = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !isOpen) return;
    event.preventDefault();
    event.stopPropagation();
    onTurn();
    (event.currentTarget.querySelector('button') as HTMLElement | null)?.focus();
  };
  return (
    <div
      {...besideRow(change.commit, isOpen)}
      data-testid="wiki-change"
      data-commit={change.commit}
      onKeyDown={close}
      className={cn('rounded-r-card transition-colors duration-[var(--motion-fast)]', isPointed ? 'bg-[color:var(--color-overlay-3)]' : 'bg-[color:var(--color-overlay-2)]')}
    >
      <button
        ref={ref}
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={onTurn}
        className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-start rounded-r-card pb-3.25 pl-5 pr-3.5 pt-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] @max-[900px]/wiki:pl-4"
      >
        <span className={cn('min-w-0 text-pretty text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', wrapOf(change.title))}><Words text={change.title} /></span>
        <span className={cn('row-span-2 ml-8 mr-3 flex flex-col items-end pt-px text-body leading-body @max-[900px]/wiki:row-span-1 @max-[900px]/wiki:ml-4.5', quiet)}>
          <span className="whitespace-nowrap tabular-nums">{words.day(change.committedAt)}</span>
          {file && !isOpen ? <MiddleCutName path={file} keepEnd={NAME_END} wholeUpTo={MOST_LETTERS} isSaidAround testId="wiki-change-file" className="mt-0.5 max-w-44 font-mono text-code leading-code @max-[900px]/wiki:hidden" /> : null}
        </span>
        <ChevronDown aria-hidden size={ICON_SIZE.md} className={cn('mt-1', quiet, isOpen && 'rotate-180')} />
        {change.lead !== '' && !isOpen ? (
          // Narrow, only the title shares its line with the day, and the words have the whole row.
          <span className={cn('col-start-1 row-start-2 mt-0.5 line-clamp-3 max-w-160 text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] @max-[900px]/wiki:col-span-3 @max-[900px]/wiki:line-clamp-4', wrapOf(change.lead))}><Words text={change.lead} /></span>
        ) : null}
        <span className="sr-only">{t('linesOf', { count: change.lines, total })}</span>
      </button>
      <RowDisclosure open={isOpen} id={id} className="pb-4 pl-5 pr-3.5 @max-[900px]/wiki:pl-4">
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
